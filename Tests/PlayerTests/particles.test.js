'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Exercise the same emitter, initializers and simulation as both renderers. The
// probe values below are from WE 2.8.42's particle shader, before rasterization.
const folder = path.join(__dirname, '../../Sources/WallpaperCore/Player');
const page = { note: assert.fail, Math: Object.assign(Object.create(Math), { random: () => 0.5 }) };
vm.createContext(page);
for (const file of ['values.js', 'defaults.js', 'noise.js', 'builtin-pictures.js', 'script-math.js', 'placing.js', 'particles.js']) {
  vm.runInContext(fs.readFileSync(path.join(folder, file), 'utf8'), page, { filename: file });
}
const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const burst = { name: 'boxrandom', instantaneous: 1, rate: 0, distancemax: 0 };
const fixed = (name, value) => ({ name, min: value, max: value });
function build(spec, instanceoverride = {}, files = {}, renderer = {}) {
  const scene = { emitter: [burst], ...spec };
  const ctx = {
    gl: new Proxy({}, { get: () => () => {} }), link: () => ({}), texture: () => ({}),
    json: file => file === 'root' ? scene : files[file], materialPass() {}, hearing() {},
    ...page.makePlacing({}), standing: () => ({ matrix: identity }),
    isSet: value => value != null, sceneVersion: 5, general: {}, ...renderer,
  };
  return page.makeParticles(ctx).buildParticles({ particle: 'root' }, { name: 'probe', said: { instanceoverride }, state: {}, lives: {} });
}
function close(actual, expected, epsilon = 1e-6) {
  assert.ok(Math.abs(actual - expected) < epsilon, actual + ' vs ' + expected);
}

test('movement applies gravity, displacement and drag in that order at 60 and 25 Hz', () => {
  for (const [dt, keep] of [[1/60, 59/60], [0.04, 0.97121435]]) {
    const system = build({ initializer: [fixed('velocityrandom', '100 0 0')],
      operator: [{ name: 'movement', gravity: '0 -50 0', drag: 1 }] });
    system.step(dt);
    const p = system.particles[0];
    close(p.x, 100 * dt);
    close(p.y, -50 * dt * dt);
    close(p.vx, 100 * keep, 0.001);
    close(p.vy, -50 * dt * keep, 0.001);
  }
});

test('initializers take missing bounds independently and quantize HSV hue', () => {
  const system = build({ initializer: [{ name: 'sizerandom' }, { name: 'alpharandom' },
    { name: 'colorrandom', min: '255 0 0' }, { name: 'velocityrandom', max: '100 100 0' }] });
  system.step(0.02);
  const p = system.particles[0];
  close(p.size, 27.5);
  close(p.alpha, 0.525);
  close(p.green, 0.5);
  close(p.vx, 34);
  const hsv = build({ initializer: [{ name: 'hsvcolorrandom', huesteps: 3, saturationmin: 1, valuemin: 1 }] });
  hsv.step(0.02);
  close(hsv.particles[0].green, 1);
  close(hsv.particles[0].blue, 0);
});

test('oscillation integrates the displacement in seconds, independent of lifespan', () => {
  for (const life of [2, 4]) {
    const system = build({ initializer: [fixed('lifetimerandom', life)], operator: [{
      name: 'oscillateposition', frequencymin: 3, frequencymax: 3, phasemin: 1, phasemax: 1,
      scalemin: 50, scalemax: 50, mask: '1 0 1',
    }] });
    system.step(0.0176318);
    close(system.particles[0].x, -2.61, 0.01);
    close(system.particles[0].z, -2.61, 0.01);
  }
});

test('the attraction weakens with distance, the vortex turns clockwise around its axis', () => {
  const system = build({ emitter: [{ ...burst, origin: '100 0 0' }], operator: [
    { name: 'controlpointattract', threshold: 200, scale: 100 },
    { name: 'vortex', speedinner: 10 }, { name: 'vortex_v2', axis: '0 1 0', speedinner: 20 },
  ] });
  system.step(0.02);
  const p = system.particles[0];
  close(p.vx, -1);
  close(p.vy, -0.2);
  close(p.vz, 0.4);
});

test('turbulence samples the three cyclic permutations of the same field', () => {
  const system = build({ emitter: [{ ...burst, origin: '-20 0 0' }], operator: [
    { name: 'turbulence', timescale: 0, speedmin: 1000, mask: '1 1 1' },
  ] });
  system.step(0.02);
  const p = system.particles[0];
  close(p.vx / p.age, -629.41, 0.1);
  close(p.vy, 0, 0.00001);
  close(p.vz / p.age, 618.61, 0.1);
  close(page.particleNoise2(0.02, 0), 0.11271521);
  close(page.particleNoise2(0, 0.03), -0.08419850);
});

test('remaps use shader size units, pre-step age, vector components and output clamping', () => {
  const remap = { name: 'remapvalue', output: 'size', operation: 'remap', outputrangemax: 10 };
  const system = build({ initializer: [fixed('lifetimerandom', 2), fixed('sizerandom', 0)],
    operator: [{ ...remap, transformfunction: 'sine', transforminputscale: 1 }] });
  system.step(0.5);
  close(system.particles[0].sizeNow, 0);
  system.step(0.1);
  close(system.particles[0].sizeNow / 2, 1.46446609);
  const vector = build({ initializer: [fixed('velocityrandom', '30 40 0'),
    { name: 'remapinitialvalue', input: 'speed', output: 'size', operation: 'remap', flags: 0 }],
    operator: [{ ...remap, input: 'velocity', inputcomponent: 'sum', operation: 'add', outputrangemax: 1, flags: 0 },
      { ...remap, input: 'size', output: 'opacity', flags: 2 },
      { ...remap, input: 'speed', output: 'velocity', outputcomponent: 'x', flags: 0, outputrangemax: 1 }] });
  vector.step(0.02);
  vector.step(0.02);
  const p = vector.particles[0];
  close(p.size / 2, 50);
  close(p.sizeNow / 2, 140);
  close(p.alphaNow, 1);
  close(p.vy, 40);
});

test('remap blend windows use the fraction of life at the start of each step', () => {
  const system = build({ initializer: [fixed('sizerandom', 20)], operator: [
    { name: 'remapvalue', input: 'maxlifetime', operation: 'remap', outputrangemax: 5,
      blendinstart: 0.25, blendinend: 0.5, blendoutstart: 0.6, blendoutend: 0.8 },
  ] });
  for (const [dt, radius] of [[0.375, 10], [0.125, 7.5], [0.2, 5], [0.2, 7.5], [0.01, 10]]) {
    system.step(dt);
    close(system.particles[0].sizeNow / 2, radius);
  }
});

test('periodic bursts have a per-emitter limit and restart flagged sequences', () => {
  const system = build({
    emitter: [{ ...burst, flags: 4, minperiodicdelay: 0.3, maxperiodicdelay: 0.3,
      minperiodicduration: 0.2, maxperiodicduration: 0.2, instantaneous: 8, maxtoemitperperiod: 2 }],
    initializer: [{ name: 'mapsequencebetweencontrolpoints', count: 5, flags: 32 }],
    controlpoint: [{ id: 0, offset: '-100 0 0' }, { id: 1, offset: '100 0 0' }],
  });
  system.step(0.1);
  system.step(0.25);
  assert.equal(system.particles.length, 2);
  system.step(0.15);
  assert.deepEqual(Array.from(system.particles, p => p.x), [-100, -50, -100, -50]);
});

test('sequences follow an arc, taper at the ends and rotate about a control point', () => {
  const arc = build({
    emitter: [{ ...burst, instantaneous: 3, origin: '10 0 0' }],
    initializer: [fixed('sizerandom', 20), { name: 'mapsequencebetweencontrolpoints', count: 3, flags: 12, arcamount: 0.25 }],
    controlpoint: [{ id: 0, offset: '-100 0 0' }, { id: 1, offset: '100 0 0' }],
  });
  arc.step(0.02);
  close(arc.particles[0].size, 2);
  close(arc.particles[1].size, 20);
  close(arc.particles[1].y, 50);
  close(arc.particles[2].x, 100);
  const circle = build({ emitter: [{ ...burst, instantaneous: 4, origin: '50 0 20' }],
    initializer: [{ name: 'mapsequencearoundcontrolpoint', count: 4, speedmin: '10 20 30', speedmax: '10 20 30' }] });
  circle.step(0.02);
  const p = circle.particles[1];
  close(p.x, 0);
  close(p.y, 50);
  close(p.z, 20);
  close(p.vx, 10);
  close(p.vy, 20);
  close(p.vz, 30);
});

test('a child limit counts copies, each with its own burst and inherited values', () => {
  const child = {
    emitter: [{ ...burst, instantaneous: 2 }], maxcount: 2,
    initializer: [fixed('sizerandom', 8), { name: 'inheritinitialvaluefromevent', input: 'multiplysize' },
      { name: 'inheritinitialvaluefromevent', input: 'setopacity' }],
  };
  for (const type of ['eventspawn', 'eventdeath', 'eventfollow']) {
    const system = build({
      emitter: [{ ...burst, instantaneous: 6 }],
      initializer: [fixed('sizerandom', 20), fixed('alpharandom', 0), fixed('lifetimerandom', 0.1)],
      children: [{ type, name: 'child', maxcount: 3 }, { type, name: 'never', probability: 0 }],
    }, {}, { child, never: child });
    system.step(0.1);
    if (type === 'eventdeath') system.step(0.1);
    const [first, second] = system.children;
    assert.equal(first.instances.length, 3, type);
    assert.equal(first.particles.length, 6, type);
    close(first.particles[0].size, 80);
    close(first.particles[0].alpha, 0);
    assert.equal(second.particles.length, 0);
  }
});

test('system flags selectively disable overrides, including child lifetime', () => {
  const override = { size: 3, speed: 2, lifetime: 0.5, count: 0.5, colorn: '0.2 0.4 0.6' };
  const child = { emitter: [{ ...burst, instantaneous: 2 }], initializer: [fixed('lifetimerandom', 2)] };
  const system = build({ ...child, flags: 8 | 16 | 32 | 64 | 128, children: [{ name: 'child' }] }, override, { child });
  system.step(0.02);
  const c = system.children[0];
  assert.equal(system.particles.length, 2);
  assert.equal(c.particles.length, 1);
  close(c.particles[0].life, 1);
  close(system.particles[0].life, 2);
  close(c.speedBy, 2);
  close(system.speedBy, 1);
  close(c.sizeBy, 3);
  close(system.sizeBy, 1);
  assert.equal(system.recolor, null);
  close(c.recolor[0], 0.2);
});

test('child angles are radians and an event preserves the offset from the parent particle', () => {
  const system = build({
    emitter: [{ ...burst, origin: '100 0 0' }],
    children: [{ name: 'child', type: 'eventfollow', angles: '0 0 0.5', scale: '2 2 2', origin: '0 30 0' }],
  }, {}, { child: { emitter: [{ ...burst, origin: '5 0 0' }] } });
  system.step(0.02);
  const child = system.children[0], p = child.particles[0], m = child.placement(true).matrix;
  close(m[0] * p.x + m[4] * p.y + m[12], 100 + 10 * Math.cos(0.5));
  close(m[1] * p.x + m[5] * p.y + m[13], 30 + 10 * Math.sin(0.5));
});

test('delete on contact retires a particle and starts its death event', () => {
  const system = build({
    emitter: [{ ...burst, origin: '0 1 0' }], initializer: [fixed('velocityrandom', '0 -100 0')],
    operator: [{ name: 'movement' }, { name: 'collisionplane', distance: 0, collisionbehavior: 'delete' }],
    children: [{ name: 'child', type: 'eventdeath' }],
  }, {}, { child: { emitter: [burst] } });
  system.step(0.02);
  system.step(0.02);
  assert.equal(system.particles.length, 0);
  assert.equal(system.children[0].particles.length, 1);
});

test('drag and particle forces shorten long frames before the instance rate is applied', () => {
  // WE 2.8.42, captured at 16.461 and 40.09 ms, with a 3x rate in the first case.
  for (const [dt, rate, impulse] of [[0.0164614, 3, 0.049384], [0.04009, 1, 0.02881]]) {
    const system = build({ emitter: [{ ...burst, origin: '100 0 0' }], operator: [
      { name: 'controlpointattract', scale: 200, threshold: 200 },
      { name: 'vortex', speedinner: 100, speedouter: 100 },
    ] }, { rate });
    system.step(dt);
    const p = system.particles[0];
    close(p.age, dt * rate);
    close(p.vx, -100 * impulse, 0.001);
    close(p.vy, -100 * impulse, 0.001);
    const drag = build({ initializer: [fixed('velocityrandom', '100 0 0')],
      operator: [{ name: 'movement', drag: 1, gravity: 0 }] }, { rate });
    drag.step(dt);
    close(drag.particles[0].vx, 100 * (1 - impulse), 0.001);
    close(drag.particles[0].x, 100 * dt * rate);
  }
});

test('instance speed scales spin and forces, while vortex_v2 alone respects the blend window', () => {
  for (const speed of [0, 0.5, 1, 2]) {
    const system = build({ emitter: [{ ...burst, origin: '100 0 0' }],
      initializer: [fixed('angularvelocityrandom', '0 0 3')], operator: [
        { name: 'angularmovement', force: '0 0 10', drag: 0 },
        { name: 'controlpointattract', scale: 200, threshold: 200 },
        { name: 'vortex', speedinner: 100, blendinstart: 0.25, blendinend: 0.5 },
        { name: 'vortex_v2', speedinner: 100, blendinstart: 0.25, blendinend: 0.5 },
      ] }, { speed });
    system.step(0.02);
    const p = system.particles[0];
    close(p.angle, 3.2 * speed * 0.02);
    close(p.vx, -2 * speed);
    close(p.vy, -2 * speed);
  }
});

test('turbulence uses one fixed phase offset across axes and frames', () => {
  for (const [low, high, width] of [[5, 6, 1], [2, 8, 6], [1, 1, 0], [2, 1, 0]]) {
    const system = build({ operator: [{ name: 'turbulence', timescale: 0, speedmin: 1000,
      phasemin: low, phasemax: high, mask: '1 0.5 -1' }] }, { speed: 2 });
    system.step(0.04);
    system.step(0.02);
    const p = system.particles[0];
    const u = width * 0.5 * 0.01;
    close(p.vx, 2000 * (0.02878565 + 0.02) * page.particleNoise3(u, u, u), 0.001);
    close(p.vy, p.vx / 2);
    close(p.vz, -p.vx);
  }
});

test('position oscillation keeps its birth offset across uneven frames and scales frequency with speed', () => {
  const frames = [0.031676, 0.015320, 0.015201, 0.018357, 0.018034, 0.015322, 0.013995, 0.014358, 0.018253, 0.014342];
  for (const speed of [0, 1, 2]) {
    const system = build({ operator: [{ name: 'oscillateposition', mask: '1 0 0',
      frequencymin: 3, frequencymax: 3, phasemin: 0, phasemax: 0, scalemin: 50, scalemax: 50 }] }, { speed });
    for (const dt of frames) system.step(dt);
    const p = system.particles[0];
    close(p.x, 50 * (Math.sin((p.age - frames[0]) * 3 * speed) + Math.sin(frames[0] * 3 * speed)));
    if (speed === 1) close(p.x, 25.567, 0.002);
  }
});

test('sequence flag 2 tapers velocity already assigned at the time of initialization', () => {
  const seq = { name: 'mapsequencebetweencontrolpoints', flags: 2, count: 5 };
  const velocity = fixed('velocityrandom', '100 20 5');
  for (const first of [true, false]) {
    const system = build({ emitter: [{ ...burst, instantaneous: 5, origin: '0 50 0' }],
      initializer: first ? [velocity, seq] : [seq, velocity],
      controlpoint: [{ id: 0, offset: '-100 0 0' }, { id: 1, offset: '100 0 0' }] });
    system.step(0.016);
    assert.deepEqual(Array.from(system.particles, p => p.vx), first ? [0, 75, 100, 75, 0] : [100, 100, 100, 100, 100]);
    close(system.particles[1].y, 50);
    close(system.particles[1].vz, first ? 3.75 : 5);
  }
});

test('distance limits clamp along the beam and preserve perpendicular scatter', () => {
  for (const [end, origin, expected] of [
    ['200 0 0', '250 50 0', [200, 50]], ['200 0 0', '-50 50 0', [0, 50]],
    ['200 0 0', '100 50 0', [100, 50]], ['0 0 0', '100 50 0', [100, 50]],
    ['100 100 0', '250 150 0', [150, 50]],
  ]) {
    const system = build({ emitter: [{ ...burst, origin }], controlpoint: [{ id: 1, offset: end }],
      operator: [{ name: 'maintaindistancebetweencontrolpoints' }] });
    system.step(0.016);
    const p = system.particles[0];
    close(p.x, expected[0]);
    close(p.y, expected[1]);
  }
});

test('distance to one point locks immediately unless a strength is specified', () => {
  for (const [options, expected] of [[{}, 200], [{ distance: 50 }, 50], [{ variablestrength: 2 }, 104],
    [{ variablestrength: -1 }, 100], [{ blendinstart: 0.2, blendinend: 0.5 }, 100]]) {
    const system = build({ emitter: [{ ...burst, origin: '100 0 0' }],
      operator: [{ name: 'maintaindistancetocontrolpoint', ...options }] });
    system.step(0.02);
    close(system.particles[0].x, expected);
  }
});

test('turbulence matches WE velocity probes on a line, a plane and in space after uneven frames', () => {
  // Each probe stayed at the same position while velocity accumulated over
  // these seven frames. Positions and velocities are decoded from the shader.
  const frames = [0.032190814, 0.014930953, 0.015611887, 0.031238079, 0.017371443, 0.029638027, 0.016781825];
  for (const [origin, vx, vy, vz] of [
    ['93.37252 0 0', -117.67269, 93.84616, 6.98393],
    ['-172.89326 -250.26944 0', -13.33028, 28.59077, -64.22754],
    ['-189.31344 -271.46117 36.5655', 75.83514, -6.11563, -33.18117],
  ]) {
    const system = build({ emitter: [{ ...burst, origin }], operator: [
      { name: 'turbulence', speedmin: 1000, speedmax: 1000, mask: '1 1 1', timescale: 0 },
    ] });
    for (const dt of frames) system.step(dt);
    const p = system.particles[0];
    close(p.vx, vx, 0.02);
    close(p.vy, vy, 0.02);
    close(p.vz, vz, 0.02);
  }
});

// Capture the triangle strip submitted to the GPU. A 256 x 256 texture with a
// ramp in each channel exposes both coordinates in WE's rendered image.
function ropeStrip(rate, subdivision) {
  let strip;
  const uniforms = new Proxy({}, { get: () => ({ location: 0 }) });
  const gl = new Proxy({
    bufferSubData(target, offset, data) { strip = data.slice(); },
  }, { get: (obj, key) => obj[key] || (() => {}) });
  const system = build({
    emitter: [{ ...burst, instantaneous: 0, rate }], maxcount: 100, starttime: 0,
    initializer: [fixed('lifetimerandom', 2), fixed('sizerandom', 80), fixed('velocityrandom', '500 0 0')],
    operator: [{ name: 'movement', gravity: '0 0 0', drag: 0 }],
    renderer: [{ name: 'rope', subdivision }],
  }, {}, {}, {
    gl, link: () => ({ uniforms }), CHANNELS: {}, texture: () => ({ layers: [{}] }),
    sceneWidth: 1280, sceneHeight: 800, surface: { width: 1280, height: 800, left: 0, bottom: 0 },
    standing: () => ({ matrix: identity, visible: true, alpha: 1 }),
  });
  system.state.color = [1, 1, 1];
  return steps => {
    for (let i = 0; i < steps; i++) system.step(1 / 64);
    system.draw();
    return strip;
  };
}

test('rope UVs follow the emission clock after warmup and keep the same orientation as WE', () => {
  const draw = ropeStrip(2, 0);
  const growing = draw(104);
  close(growing[3], 1);
  close(growing[35], 0);
  const full = draw(32);
  assert.ok(full[1] > full[9]);
  close(full[2], 1);
  close(full[10], 0);
  close(full[3], 1.125);
  close(full[51], -0.375);
  // The same world position keeps its V as another particle enters the band.
  const zero = data => data[0] - data[3] * (data[0] - data[16]) / (data[3] - data[19]);
  close(zero(draw(12)), zero(full));
  close(zero(draw(20)), zero(full));
});

test('rope texture length matches the six WE ramps and subdivision follows the spline parameter', () => {
  for (const [rate, width] of [[2, 500], [2.5, 600], [3.25, 692.31], [5, 800], [10, 900], [20, 950]]) {
    const strip = ropeStrip(rate, 3)(152);
    const segment = strip[3] - strip[67];
    close(500 / rate / segment, width, 0.01);
    close((strip[3] - strip[19]) / segment, 0.15625, 0.00001);
  }
});

function drawTrail(inDepth, segments, subdivision) {
  let strip;
  const uniforms = new Proxy({}, { get: () => ({ location: 0 }) });
  const gl = new Proxy({
    bufferData(target, data) { if (data.length) strip = data.slice(); },
  }, { get: (obj, key) => obj[key] || (() => {}) });
  const system = build({
    starttime: 0, initializer: [fixed('lifetimerandom', 4), fixed('sizerandom', 10), fixed('velocityrandom', '64 0 0')],
    operator: [{ name: 'movement', gravity: '0 0 0', drag: 0 }],
    renderer: [{ name: 'ropetrail', length: 1, segments, subdivision }],
  }, {}, {}, {
    gl, inDepth, link: () => ({ uniforms }), CHANNELS: {}, texture: () => ({ layers: [{}] }),
    surface: { width: 1280, height: 800, left: 0, bottom: 0, target: { width: 1280, height: 800 } },
    standing: () => ({ matrix: identity, visible: true, alpha: 1 }),
    cameraLook: () => ({ center: [0, 0, 0], up: [0, 1, 0] }), activeCamera: () => null, freeLook: () => null,
    m4invert: () => identity, eyePlace: () => [0, 0, 800], sheetFrames: () => null, depthOf() {}, viewProjection: () => identity,
  });
  system.state.color = [1, 1, 1];
  return steps => {
    for (let i = 0; i < steps; i++) system.step(1 / 64);
    system.draw();
    return strip;
  };
}

test('rope trails keep the authored history and scroll the partial segment after filling', () => {
  const draw = drawTrail(false, 4, 0);
  const young = draw(24);
  assert.equal(young.length, 3 * 16);
  close(young[0], 0);
  close(young[3], 1);
  close(young[19], 1 / 3);
  const full = draw(48);
  assert.equal(full.length, 5 * 16);
  close(full[0], 16);
  close(full[3], 1 + 0.5 / 3);
  close(full[64], 72);
  close(full[67], 0);
  assert.deepEqual(Array.from(drawTrail(false, undefined, 0)(72)), Array.from(full));
  assert.equal(drawTrail(false, 8, 3)(72).length, (8 * 4 + 1) * 16);
});

test('3D trails use the same crosswise texture direction and subdivision as the Windows ramp', () => {
  const strip = drawTrail(true, 4, 3)(72);
  assert.equal(strip.length, 4 * 4 * 6 * 9);
  assert.ok(strip[1] < strip[10]);
  close(strip[3], 0);
  close(strip[12], 1);
  close(strip[4], 1 + 0.5 / 3);
  close(strip[22], strip[4] - 0.15625 / 3);
});

test('angular movement scales, integrates and damps all three spin components', () => {
  const system = build({
    initializer: [fixed('rotationrandom', '0.7 -0.6 0.4'), fixed('angularvelocityrandom', '1 2 -3')],
    operator: [{ name: 'angularmovement', force: '4 -5 6', drag: 2 }],
  }, { speed: 0.5 });
  system.step(0.02);
  const p = system.particles[0];
  close(p.angleX, 0.7 + 0.54 * 0.02);
  close(p.angleY, -0.6 + 0.95 * 0.02);
  close(p.angle, 0.4 - 1.44 * 0.02);
  close(p.spinX, 0.54 * 0.96);
  close(p.spinY, 0.95 * 0.96);
  close(p.spin, -1.44 * 0.96);
});

// Capture one instanced quad per renderer in 2D, or its six vertices in 3D.
function spriteDraws(renderer, { angle = '0 0 0', velocity = '0 0 0', inDepth = false, roll = 0 } = {}) {
  const draws = [];
  const uniforms = new Proxy({}, { get: () => ({ location: 0 }) });
  const gl = new Proxy({
    bufferSubData(target, offset, data) { draws.push(Array.from(data)); },
    bufferData(target, data) { if (data.length) draws.push(Array.from(data)); },
  }, { get: (obj, key) => obj[key] || (() => {}) });
  const rotation = z => page.makePlacing({}).matrixOf([0, 0, 0], [0, 0, z], [1, 1, 1]);
  const system = build({
    renderer, maxcount: 1, starttime: 0,
    initializer: [fixed('sizerandom', 2), fixed('rotationrandom', angle), fixed('velocityrandom', velocity)],
  }, {}, {}, {
    gl, inDepth, link: () => ({ uniforms }), CHANNELS: {}, texture: () => ({ layers: [{}] }),
    surface: { width: 1280, height: 800, left: -640, bottom: -400, target: { width: 1280, height: 800 } },
    standing: () => ({ matrix: rotation(roll), visible: true, alpha: 1 }),
    cameraLook: () => ({ center: [0, 0, 0], up: [0, 1, 0] }), activeCamera: () => null, freeLook: () => null,
    m4invert: () => rotation(-roll), eyePlace: () => [0, 0, 800], sheetFrames: () => null, depthOf() {}, viewProjection: () => identity,
  });
  system.state.color = [1, 1, 1];
  system.step(1 / 60);
  system.draw();
  assert.equal(system.particles.length, 1);
  return draws;
}

test('tilt foreshortens sprites and flips the texture beyond a quarter turn', () => {
  const sprite = { name: 'sprite' };
  const [flat] = spriteDraws([sprite], { angle: '1 1 0' });
  close(flat[12], Math.cos(1));
  close(flat[13], 0);
  close(flat[14], Math.sin(1) ** 2);
  close(flat[15], Math.cos(1));
  const [back] = spriteDraws([sprite], { angle: '2 0 0' });
  close(back[15], Math.cos(2));
  const [deep] = spriteDraws([sprite], { angle: '1 1 0', inDepth: true });
  close(deep[9] - deep[0], flat[12]);
  close(deep[11] - deep[2], Math.sin(1));
  close(deep[0] - deep[18], flat[14]);
  close(deep[1] - deep[19], flat[15]);
});

test('sprite axes follow renderer orientation and the camera alignment flag', () => {
  const [fixedZ, uprightX, rolled, aligned] = spriteDraws([
    { name: 'sprite', orientation: 'fixed', axis: '0 0 1' },
    { name: 'sprite', orientation: 'upright', axis: '1 0 0' },
    { name: 'sprite' }, { name: 'sprite', flags: 1 },
  ], { roll: 0.7 });
  close(fixedZ[12], Math.cos(0.7));
  close(uprightX[14], Math.cos(0.7));
  close(rolled[13], Math.sin(0.7));
  close(aligned[12], 1);
  close(aligned[13], 0);
});

test('sprite and sprite trail render the same particle in the declared order', () => {
  const sprite = { name: 'sprite' }, trail = { name: 'spritetrail', length: 0.03 };
  for (const inDepth of [false, true]) {
    const options = { velocity: '100 0 0', inDepth };
    const first = spriteDraws([sprite, trail], options);
    const second = spriteDraws([trail, sprite], options);
    assert.equal(first.length, 2);
    assert.deepEqual(first, second.reverse());
    if (inDepth) {
      close(first[0][0] - first[0][18], 0);
      close(first[1][0] - first[1][18], 3);
    } else {
      close(first[0][14], 0);
      close(first[1][14], 3);
    }
  }
});
