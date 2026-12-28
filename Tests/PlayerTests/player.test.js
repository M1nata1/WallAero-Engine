'use strict';
// Tests of the scene player's parts that do not draw: run with `node --test Tests/PlayerTests`
// (also from `swift test`, by PlayerScriptTests, where node is installed).
const test = require('node:test');
const assert = require('node:assert');
const { load, shaderFiles } = require('./player.js');

const engine = load();

test('video textures invalidate their users only when a decoded frame arrives', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const source = fs.readFileSync(path.join(__dirname, '../../Sources/WallpaperCore/Player/textures.js'), 'utf8');
  const makeTextures = vm.runInNewContext(source + '\nmakeTextures');
  let uploaded = false, invalidations = 0, loops = 0;
  const gl = {
    createTexture() { return {}; }, bindTexture() {}, texParameteri() {}, pixelStorei() {},
    texImage2D() { return uploaded; }
  };
  const ctx = { gl, stale() { invalidations++; } };
  const { showFilms } = makeTextures(ctx);
  const video = { currentTime: 0, readyState: 4, videoWidth: 64 };
  const film = { video, seen: true, shown: 1, picture: { ready: false }, layer: {}, users: [{}], ended: [() => loops++] };
  ctx.films.push(film);
  assert.strictEqual(showFilms(), false);
  assert.strictEqual(film.picture.ready, false);
  assert.strictEqual(invalidations, 0);
  // A seek can finish while currentTime stays the same. WebGL returns undefined on success.
  uploaded = undefined;
  assert.strictEqual(showFilms(), true);
  assert.strictEqual(film.picture.ready, true);
  assert.strictEqual(showFilms(), false);
  assert.strictEqual(invalidations, 1);
  assert.strictEqual(loops, 1);
});

test('the player loads and offers what the app calls', () => {
  for (const name of ['play', 'translate', 'mend', 'numbers']) {
    assert.strictEqual(typeof engine[name], 'function', name);
  }
});

test('the player answers what the app asks it, as PlayerBridge.swift names it', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const bridge = fs.readFileSync(path.join(__dirname, '../../Sources/WallpaperCore/PlayerBridge.swift'), 'utf8');
  const list = /public static let names: Set<String> = \[([^\]]*)\]/.exec(bridge);
  assert.ok(list, 'PlayerQueries.names is not found in PlayerBridge.swift');
  const names = list[1].match(/"[^"]+"/g).map((each) => JSON.parse(each)).sort();
  assert.deepStrictEqual(Object.keys(engine.api).sort(), names);
  for (const name of names) assert.strictEqual(typeof engine.api[name], 'function', name);
});

test('an animation without handles goes straight from moment to moment', () => {
  const loop = { c0: [{ frame: 0, value: 0 }, { frame: 30, value: 10 }], options: { fps: 30, length: 30, mode: 'loop' } };
  assert.deepStrictEqual([0, 0.25, 0.5, 0.75].map((t) => engine.api.curveValue(loop, t, [0])[0]), [0, 2.5, 5, 7.5]);
  // A loop starts over at its length.
  assert.strictEqual(engine.api.curveValue(loop, 1, [0])[0], 0);
  assert.strictEqual(engine.api.curveValue(loop, 1.5, [0])[0], 5);
});

test('an animation played once stays at its end', () => {
  const once = { c0: [{ frame: 0, value: 0 }, { frame: 30, value: 10 }], options: { fps: 30, length: 30, mode: 'single' } };
  assert.deepStrictEqual([0, 0.5, 1, 2].map((t) => engine.api.curveValue(once, t, [0])[0]), [0, 5, 10, 10]);
});

test('a relative animation adds to the value it is given', () => {
  const relative = { c0: [{ frame: 0, value: 0 }, { frame: 30, value: 10 }], options: { fps: 30, length: 30, mode: 'loop' }, relative: true };
  assert.deepStrictEqual([0, 0.5].map((t) => engine.api.curveValue(relative, t, [5])[0]), [5, 10]);
});

test('curves come out as the shared cases say (Tests/Fixtures/we-format/curves.json)', () => {
  // curves.js alone, as the app runs it for the editor (WallpaperEngineCurves.swift).
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');
  const page = {};
  vm.createContext(page);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'Sources', 'WallpaperCore', 'Player', 'curves.js'), 'utf8'), page);
  const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'Fixtures', 'we-format', 'curves.json'), 'utf8'));
  for (const each of fixture.cases) {
    const curve = page.curveOf(fixture.animations[each.animation]);
    const got = 'frame' in each ? curve.atFrame(each.frame, each.base) : curve(each.seconds, each.base);
    got.forEach((value, index) => assert.ok(Math.abs(value - each.expected[index]) < 1e-6, `${each.animation} ${JSON.stringify(each)}: ${got}`));
    // The whole player works them out the same way.
    if ('seconds' in each) assert.deepStrictEqual(engine.api.curveValue(fixture.animations[each.animation], each.seconds, each.base), got);
  }
});

test('the table of values left unsaid is plain JSON, as the app reads it (WallpaperEngineDefaults.swift)', () => {
  const fs = require('fs');
  const path = require('path');
  const script = fs.readFileSync(path.join(__dirname, '..', '..', 'Sources', 'WallpaperCore', 'Player', 'defaults.js'), 'utf8');
  const start = script.indexOf('var defaults = ') + 'var defaults = '.length;
  const table = JSON.parse(script.slice(start, script.lastIndexOf(';')));
  assert.strictEqual(table.particles.operators.turbulence.speedmax, 1000);
  assert.strictEqual(table.particles.emitter.rate, 5);
});

test('names are known as the shared cases say (Tests/Fixtures/we-format/names.json)', () => {
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');
  const page = {};
  vm.createContext(page);
  // values.js alone: it opens nothing and needs nothing.
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'Sources', 'WallpaperCore', 'Player', 'values.js'), 'utf8'), page);
  const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'Fixtures', 'we-format', 'names.json'), 'utf8'));
  for (const each of fixture.cases) assert.strictEqual(page.key(each.name), each.key, each.name);
});

test('values are read as the shared cases say (Tests/Fixtures/we-format/values.json)', () => {
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');
  const page = {};
  vm.createContext(page);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'Sources', 'WallpaperCore', 'Player', 'values.js'), 'utf8'), page);
  const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'Fixtures', 'we-format', 'values.json'), 'utf8'));
  for (const each of fixture.cases) {
    vm.runInContext('properties = {};', page);
    const written = page.plain(each.value);
    assert.deepStrictEqual(written === undefined ? null : written, each.written, JSON.stringify(each.value));
    if (each.settings) {
      page.__settings = each.settings;
      vm.runInContext('properties = __settings;', page);
      assert.deepStrictEqual(page.plain(each.value), each.playing, JSON.stringify(each));
    }
  }
});

test('numbers are read from text, one number or none', () => {
  assert.deepStrictEqual(Array.from(engine.numbers('1 2', 3, 7)), [1, 2, 7]);
  assert.deepStrictEqual(Array.from(engine.numbers(4, 3, 0)), [4, 4, 4]);
  assert.deepStrictEqual(Array.from(engine.numbers(undefined, 2, 9)), [9, 9]);
});

test('a script is checked without being run', () => {
  assert.strictEqual(engine.api.checkScript('export function update(value) { return value + 1; }'), null);
  const refused = engine.api.checkScript('export function update( {');
  assert.ok(refused && typeof refused.message === 'string');
});

test('the settings a script declares are read', () => {
  const declared = engine.api.scriptDeclares('export var scriptProperties = createScriptProperties()' +
    '.addSlider({ name: "speed", label: "Speed", value: 2, min: 0, max: 5 }).finish();' +
    'export function update(v) { return v; }');
  // (made in the player's own context, so compared as JSON)
  assert.deepStrictEqual(JSON.parse(JSON.stringify(declared)), [{ name: 'speed', label: 'Speed', value: 2, min: 0, max: 5, kind: 'slider' }]);
});

test('Wallpaper Engine\'s own shaders are translated to GLSL ES 3.00', (t) => {
  const files = shaderFiles();
  if (!files) return t.skip('Wallpaper Engine is not installed in ~/Documents/Personalization/WallPaperEngine');
  let count = 0;
  for (const name of Object.keys(files)) {
    // The HLSL folder holds Direct3D's own, not shaders of scenes.
    if (!/\.(frag|vert)$/.test(name) || name.startsWith('shaders/HLSL/')) continue;
    const text = engine.translate(files[name], name.endsWith('.vert') ? 'vertex' : 'fragment', {}, files);
    assert.match(text, /^#version 300 es\n/, name);
    assert.match(text, /void main\s*\(/, name);
    count++;
  }
  assert.ok(count > 50, `only ${count} shaders found`);
});

test('disablepropagation blocks clicks below a solid layer even when it has no script', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const page = vm.createContext({});
  for (const file of ['values.js', 'script-math.js', 'scene-scripts.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../../Sources/WallpaperCore/Player', file), 'utf8'), page);
  }
  const layer = () => ({ solid: true, state: {}, size: [100, 100] });
  const low = layer(), blocker = layer(), high = layer(), clicks = [];
  blocker.disablepropagation = true;
  const ctx = {
    things: [low, blocker, high], sceneWidth: 100, sceneHeight: 100, pointer: [0.5, 0.5],
    view: () => ({ x: 0, y: 0, zoom: 1 }), spot: () => [0, 0],
    scripts: [low, high].map(owner => ({ owner, made: { cursorClick: () => clicks.push(owner) } })),
  };
  const { tellPointer } = page.makeSceneScripts(ctx);
  tellPointer('down');
  tellPointer('up');
  assert.deepStrictEqual(clicks, [high]);
  blocker.solid = false;
  tellPointer('down');
  tellPointer('up');
  assert.deepStrictEqual(clicks, [high, low, high]);
});

function scriptScene() {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const page = vm.createContext({ editorClock: { on: false }, editorView: { free: false }, note: assert.fail });
  for (const file of ['values', 'defaults', 'curves', 'placing', 'camera', 'script-math', 'scripts', 'model-data', 'scene-scripts', 'live-values', 'player-api']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../../Sources/WallpaperCore/Player', file + '.js'), 'utf8'), page);
  }
  const ctx = { scripts: [], editions: 0, things: [], general: {}, changed() {} };
  Object.assign(ctx, { shared: {}, objects: ctx.things, byId: {}, viewOnce: { frame: -1 }, frames: 1,
    isSet: x => x != null, settleIn() {} }, page.makePlacing(ctx));
  Object.assign(ctx, page.makeCamera(ctx));
  ctx.m4mul = ctx.times;
  Object.assign(ctx, page.makeSceneScripts(ctx), page.makeLiveValues(ctx));
  page.makePlayerApi(ctx);
  return ctx;
}

test('Workshop visibility scripts see settings changed after initialization under both spellings', () => {
  for (const name of ['wallpaperPluginProps', 'wallpaperPpluginProps']) {
    const ctx = scriptScene();
    const value = ctx.live({ value: true, user: 'show_day',
      script: 'const settings = ' + name + '; export function update() { return settings.show_day; }' }, 1, true, null, 'flag');
    assert.equal(value.read(), true);
    for (const show_day of [false, true, false, true, false]) {
      ctx.player.setProperties({ show_day });
      assert.equal(value.read(), show_day);
    }
    assert.equal(Object.keys(ctx.scriptErrors).length, 0);
  }
});

test('Workshop slider metadata is read as data and preserves the particle override', () => {
  const ctx = scriptScene();
  const script = "// Asset reference\r\nexport let __workshopId = '123';\n" +
    '"properties": {"amount": {"type":"slider","min":0,"max":200,"value":100,"text":"Amount"}}';
  const value = ctx.live({ value: 0.41, script, user: 'speed', scriptproperties: { amount: 80 } }, 1, 1);
  assert.equal(value.read()[0], 0.41);
  assert.equal(value.script.made.scriptProperties.amount, 80);
  assert.equal(engine.api.checkScript(script), null);
  assert.deepEqual(JSON.parse(JSON.stringify(engine.api.scriptDeclares(script))),
    [{ name: 'amount', label: 'Amount', value: 100, min: 0, max: 200, kind: 'slider' }]);
  ctx.player.setProperties({ speed: 0 });
  assert.equal(value.read()[0], 0);
  assert.ok(engine.api.checkScript(script + '\nthrow new Error();'));
  assert.ok(engine.api.checkScript(script.replace('100', 'bad')));
  assert.ok(engine.api.checkScript(script.replace('slider', 'unknown')));
});

function scriptLayers() {
  const ctx = scriptScene();
  for (const [id, name, origin] of [[1, 'parent', [10, 20, 0]], [2, 'child', [40, 60, 0]]]) {
    const state = { origin, angles: [0, 0, 0], scale: [1, 1, 1], alpha: [1] };
    ctx.things.push(ctx.byId[id] = { name, id, state, said: { origin: origin.join(' ') } });
  }
  ctx.live({ value: true, script: `export function init() {
    shared.child = thisLayer;
    shared.parent = thisScene.getLayer("parent");
  }` }, 1, true, ctx.byId[2], 'flag').read();
  return ctx;
}

function checkVector(actual, x, y, z) {
  for (const [key, expected] of Object.entries({ x, y, z })) {
    assert.ok(Math.abs(actual[key] - expected) < 0.001, key + ': ' + actual[key] + ' vs ' + expected);
  }
}

// Angles read back from a text layer running the same calls in Wallpaper Engine 2.8.42.
test('layer facing uses positive Z, the given up axis and local coordinates', () => {
  const { child, parent } = scriptLayers().shared;
  child.lookAt({ x: 41, y: 62, z: -3 });
  checkVector(child.angles, 147.688, 18.435, 180);
  child.lookAtYaw({ x: 41, y: 62, z: -3 });
  checkVector(child.angles.abs(), 180, 18.435, 180);
  const up = { x: 0, y: 0, z: 1 };
  child.lookAt({ x: 41, y: 62, z: -3 }, up);
  checkVector(child.angles, 143.301, 0, 153.435);
  child.lookAtYaw({ x: 41, y: 62, z: -3 }, up);
  checkVector(child.angles, 90, 0, 153.435);
  child.lookAt(child.origin);
  checkVector(child.angles, 90, 0, 153.435);
  child.angles = { x: 15, y: 30, z: 50 };
  child.rotateObjectSpace({ x: 10, y: 20, z: 40 });
  checkVector(child.angles, -131.430, 34.018, -169.749);
  parent.angles = { z: 90 };
  parent.scale = 2;
  child.angles = 0;
  child.setParent(parent, true);
  checkVector(child.origin, 20, -15, 0);
  checkVector(child.angles, 0, 0, -90);
  checkVector(child.scale, 0.5, 0.5, 0.5);
  child.lookAt({ x: 1, y: 2, z: -3 });
  checkVector(child.angles, 138.530, -81.027, 180);
  child.setParent(undefined, true);
  checkVector(child.origin, 40, 60, 0);
});

test('setParent follows attachment motion, rejects cycles and detaches without a jump', () => {
  const ctx = scriptLayers();
  const { child, parent } = ctx.shared;
  let offset = 12;
  ctx.byId[1].puppet = { attachmentNames: ['hand'],
    attachment: name => name === 'hand' ? [1, 0, 0, 1, offset, 5] : null };
  child.setParent('parent', 0, true);
  checkVector(child.origin, 18, 35, 0);
  parent.setParent(child);
  assert.equal(parent.getParent(), null);
  offset += 4;
  checkVector(child.getTransformMatrix().translation(), 44, 60, 0);
  child.setParent(undefined, true);
  checkVector(child.origin, 44, 60, 0);
  parent.scale = 0;
  child.setParent(1, true);
  assert.equal(child.getParent(), null);
  parent.scale = 1;
  child.setParent(1, false);
  checkVector(child.getTransformMatrix().translation(), 54, 80, 0);
  ctx.byId[1].attachmentNames = ['tip'];
  ctx.byId[1].attachmentMatrix = name => name === 'tip' ?
    ctx.matrixOf([2, 3, 4], [0, Math.PI / 4, 0], [1, 1, 1]) : null;
  checkVector(parent.getAttachmentAngles('tip'), 0, 45, 0);
  checkVector(parent.getAttachmentOrigin(0), 2, 3, 4);
  child.setParent(parent, 'tip', true);
  checkVector(child.getTransformMatrix().translation(), 54, 80, 0);
});

test('init publishes layer values before the first update and preserves explicit writes', () => {
  const ctx = scriptLayers();
  const owner = ctx.byId[2];
  owner.lives = {};
  function start(name, raw, script, kind) {
    const value = owner.lives[name] = ctx.live({ value: raw, script }, 1, raw, owner, kind);
    owner.state[name] = value.now;
    value.now = ctx.readyScript(value.script, value.now);
    return value;
  }
  start('text', 'ready', 'export function init() { return "measured"; }', 'text');
  assert.equal(ctx.shared.child.text, 'measured');
  const alpha = start('alpha', 1, `
    export function init() { return thisLayer.text === "measured" ? 0.25 : 0; }
    export function update(value) { return value * 2; }`, 'numbers');
  assert.equal(ctx.shared.child.alpha, 0.25);
  assert.equal(ctx.runScript(alpha.script, owner.state.alpha)[0], 0.5);
  start('visible', true, 'export function init() { thisLayer.visible = false; }', 'flag');
  assert.equal(ctx.shared.child.visible, false);
});

test('HDR targets stay separate from masks and fall back to RGBA8 without renderable half floats', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const source = fs.readFileSync(path.join(__dirname, '../../Sources/WallpaperCore/Player/targets.js'), 'utf8');
  const makeTargets = vm.runInNewContext(source + '\nmakeTargets', {
    flag: (v) => v, defaults: { general: { hdr: false } }
  });
  for (const extension of [null, 'EXT_color_buffer_half_float', 'EXT_color_buffer_float']) {
    const formats = [];
    const gl = {
      RGBA8: 1, RGBA16F: 2, UNSIGNED_BYTE: 3, HALF_FLOAT: 4,
      getExtension: (name) => name === extension ? {} : null,
      createFramebuffer: () => ({}), bindFramebuffer() {}, framebufferTexture2D() {},
      texImage2D(...args) { formats.push([args[2], args[7]]); }
    };
    const ctx = { gl, general: { hdr: true }, newTexture: () => ({}) };
    const { acquire, release } = makeTargets(ctx);
    const color = acquire(8, 8);
    assert.strictEqual(color.hdr, !!extension);
    release(color);
    const mask = acquire(8, 8, false);
    assert.strictEqual(mask.hdr, false);
    release(mask);
    ctx.general.hdr = false;
    assert.strictEqual(acquire(8, 8), mask);
    assert.deepStrictEqual(formats, extension ? [[2, 4], [1, 3]] : [[1, 3]]);
  }
});
