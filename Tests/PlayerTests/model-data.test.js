'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function modelScene() {
  const page = vm.createContext({ editorClock: { on: false }, note: assert.fail, Float32Array, Uint16Array, Uint32Array });
  for (const name of ['values', 'defaults', 'script-math', 'scripts', 'scene-scripts', 'model-data', 'models']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../../Sources/WallpaperCore/Player', name + '.js'), 'utf8'), page);
  }
  const live = new Set(), updates = [], allocations = [];
  function make() { const item = {}; live.add(item); return item; }
  function remove(item) { assert.ok(live.delete(item), 'double deletion'); }
  const gl = {
    createBuffer: make, deleteBuffer: remove, createVertexArray: make, deleteVertexArray: remove,
    bindVertexArray() {}, bindBuffer() {}, enableVertexAttribArray() {}, vertexAttribPointer() {},
    bufferData(target, data) { allocations.push(data.slice()); },
    bufferSubData(target, offset, data) { updates.push(data.slice()); },
    UNSIGNED_INT: 5125, UNSIGNED_SHORT: 5123,
  };
  const ctx = {
    scripts: [], general: {}, objects: [], things: [], shared: {}, byId: {}, gl,
    link: () => ({}), changed() {}, settleIn() {}, workshopAsset: name => name, materialPass: () => ({}),
    add(said) {
      const thing = { name: said.name, said, id: said.id, state: { origin: said.origin.split(' ').map(Number) } };
      ctx.objects.push(thing);
      ctx.things.push(thing);
      ctx.byId[thing.id] = thing;
      return ctx.buildModel(said, thing);
    },
  };
  Object.assign(ctx, page.makeSceneScripts(ctx), page.makeModels(ctx));
  const script = { kind: 'flag', said: { script: `
    export function init() {
      shared.scene = thisScene;
      shared.mesh = thisScene.createModelData({ shapes: [{
        vertexFormat: [IModelData.POSITION], vertexBuffer: new Float32Array([0,0,0, 2,0,0, 0,4,0]),
        indexBuffer: new Uint16Array([0,1,2]), isVertexBufferDynamic: true
      }] });
    }
    export function update() {
      try { shared.mesh.replaceData({ indexBuffer: null }); }
      catch (e) { shared.error = e.message; }
      shared.mesh.applyData({ vertexBuffer: new Float32Array([0,0,0, 4,0,0, 0,4,0]) });
    }
  ` } };
  ctx.readyScript(script, true);
  return { ctx, script, live, updates, allocations, ...ctx.shared };
}

test('one dynamic mesh updates both layers and lives until its last layer is removed', () => {
  const { ctx, script, scene, mesh, live, updates, allocations } = modelScene();
  const first = scene.createLayer(mesh);
  const second = scene.createLayer({ name: 'copy', origin: '10 20 30', model: mesh });
  assert.equal(String(first.origin), '0 0 0');
  assert.equal(first.name, '');
  assert.equal(second.name, 'copy');
  assert.equal(live.size, 3);
  assert.equal(allocations.length, 2);
  assert.deepEqual(Array.from(allocations[0].slice(0, 8)), [0, 0, 0, 0, 0, 1, 0, 0]);
  ctx.runScript(script, true);
  assert.match(ctx.shared.error, /replaceData/);
  assert.equal(updates.length, 1);
  assert.equal(updates[0][8], 4);
  assert.equal(allocations.length, 2);
  for (const obj of ctx.objects) assert.deepEqual(Array.from(obj.bounds.middle), [2, 2, 0]);
  mesh.replaceData({ indexBuffer: null });
  assert.equal(live.size, 2);
  scene.destroyModelData(mesh);
  assert.throws(() => scene.createLayer(mesh), /destroyed/);
  scene.destroyLayer(second);
  assert.equal(live.size, 2);
  scene.destroyLayer(first);
  assert.equal(live.size, 0);
});

test('invalid multi-shape updates leave all buffers unchanged and replacement can remove shapes', () => {
  const { scene, mesh, live, updates } = modelScene();
  mesh.replaceData([{}, { vertexFormat: ['position'], vertexBuffer: new Float32Array(9) }]);
  assert.equal(live.size, 5);
  assert.throws(() => mesh.applyData([{ vertexBuffer: new Float32Array(9) }, { vertexBuffer: new Float32Array(18) }]), /layout/);
  assert.throws(() => mesh.applyData({ indexBuffer: new Uint16Array([1, 2, 3]) }), /bounds/);
  assert.throws(() => mesh.applyData({ indexBuffer: new Uint32Array(3) }), /index buffer/);
  assert.throws(() => mesh.replaceData({ vertexFormat: ['position', 'uv', 'normal'] }), /order/);
  assert.throws(() => mesh.replaceData({ vertexBuffer: new Float32Array(8) }), /whole/);
  assert.equal(updates.length, 0);
  mesh.replaceData([null, { indexBuffer: new Uint32Array([0, 1, 2]) }]);
  assert.equal(live.size, 3);
  mesh.applyData({ indexBuffer: new Uint32Array([2, 1, 0]) });
  assert.equal(updates.length, 1);
  scene.destroyModelData(mesh);
  assert.equal(live.size, 0);
});

test('applyData copies the supplied data and honors the optional bounding box', () => {
  const { scene, ctx } = modelScene();
  const vertices = new Float32Array(3 * 16);
  const model = scene.createModelData({ shapes: [{
    vertexFormat: ['position', 'normal', 'tangentSigned', 'uv', 'color'], vertexBuffer: vertices,
  }], boundingBoxMins: { x: -2, y: -2, z: -2 }, boundingBoxMaxs: { x: 2, y: 2, z: 2 } });
  scene.createLayer(model);
  vertices[0] = 3;
  model.applyData({ vertexBuffer: vertices });
  vertices[0] = 10;
  assert.equal(ctx.scriptModels.get(model).parts[0].vertices[0], 3);
  assert.equal(ctx.objects[0].bounds.radius, Math.hypot(2, 2, 2));
});
