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
for (const file of ['values.js', 'defaults.js', 'noise.js', 'placing.js', 'particles.js']) {
  vm.runInContext(fs.readFileSync(path.join(folder, file), 'utf8'), page, { filename: file });
}
const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const burst = { name: 'boxrandom', instantaneous: 1, rate: 0, distancemax: 0 };
const fixed = (name, value) => ({ name, min: value, max: value });
function build(spec, instanceoverride = {}, files = {}) {
  const scene = { emitter: [burst], ...spec };
  const ctx = {
    gl: new Proxy({}, { get: () => () => {} }), link: () => ({}), texture: () => ({}),
    json: file => file === 'root' ? scene : files[file], materialPass() {}, hearing() {},
    ...page.makePlacing({}), standing: () => ({ matrix: identity }),
    isSet: value => value != null, sceneVersion: 5, general: {},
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
