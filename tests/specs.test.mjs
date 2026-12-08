// Every live link of every system builds a timeline and a result in every scenario.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPECS } from '../js/protocols/index.js';
import { SYSTEMS } from '../js/systems.js';

test('every live link in the project systems has a spec', () => {
  for (const [name, sys] of Object.entries(SYSTEMS)) {
    for (const l of sys.links.filter((x) => x.live)) assert.ok(SPECS[l.id], `${name}: ${l.id} has no spec`);
  }
});

test('every spec builds every scenario and finishes with a result', () => {
  for (const [id, spec] of Object.entries(SPECS)) {
    for (const sc of spec.scenarios) {
      const tl = spec.make({ ...sc.options });
      tl.opts ??= { ...sc.options };
      assert.ok(tl.duration > 0 && tl.steps.length > 0, `${id}/${sc.id}: empty timeline`);
      const r = spec.result(tl);
      assert.ok(r && (r.big || r.bad), `${id}/${sc.id}: no result`);
    }
  }
});

test('the SPI bus: one CS low at a time, the display never drives MISO, every piece in step', () => {
  const tl = SPECS.spi.make({});
  for (const t of tl.ticks) if (t.cs === 0) assert.ok(['imu', 'baro', 'lcd'].includes(t.dev));
  assert.deepEqual([...new Set(tl.ticks.filter((t) => t.cs === 0).map((t) => t.dev))], ['imu', 'baro', 'lcd']);
  assert.ok(tl.ticks.filter((t) => t.dev === 'lcd').every((t) => !t.misoOn), 'the display only listens');
  const cs = SPECS['cs-baro'].signals(tl)[0];
  assert.ok(tl.ticks.filter((t) => t.dev !== 'baro').every((t) => cs.level(t) === 1), 'pressure CS stays high while others talk');
  assert.match(SPECS.spi.result(tl).big, /g · 1013\.25 hPa · 2 pixels drawn/);
});

test('the I2C bus reads three sensors in turn, by address, and every segment plays the same signals', () => {
  const segs = ['i2c', 'i2c-bus', 'i2c-hum', 'i2c-temp', 'i2c-light'].map((id) => SPECS[id].make({}));
  const addr = segs[0].fields.filter((f) => f.kind === 'address').map((f) => f.value);
  assert.deepEqual(addr, [0x48, 0x48, 0x40, 0x40, 0x44, 0x44]); // write register, then read, per sensor
  for (const s of segs) assert.deepEqual(s.ticks.map((t) => [t.scl, t.sda]), segs[0].ticks.map((t) => [t.scl, t.sda]));
  assert.match(SPECS.i2c.result(segs[0]).big, /°C · 50\.0 % RH · 88\.8 lux/);
});
