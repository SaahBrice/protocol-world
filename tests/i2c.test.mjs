// Checks the I2C timeline against the rules of the bus, with an independent decoder that only
// looks at the two wires (like a real logic analyzer would).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerRead, temperature } from '../js/protocols/i2c.js';

/** Decode SCL/SDA samples: START/STOP conditions and bytes sampled on SCL rising edges. */
function decode(ticks) {
  const out = [];
  let bits = [];
  for (let i = 1; i < ticks.length; i++) {
    const a = ticks[i - 1];
    const b = ticks[i];
    if (a.scl === 1 && b.scl === 1 && a.sda === 1 && b.sda === 0) { out.push('S'); bits = []; }
    else if (a.scl === 1 && b.scl === 1 && a.sda === 0 && b.sda === 1) out.push('P');
    else if (a.scl === 0 && b.scl === 1) {
      bits.push(b.sda);
      if (bits.length === 9) {
        const value = bits.slice(0, 8).reduce((v, x) => (v << 1) | x, 0);
        out.push({ byte: value, ack: bits[8] === 0 });
        bits = [];
      }
    }
  }
  return out;
}

test('a register read decodes to the right bytes, ACKs and conditions', () => {
  const r = registerRead({ address: 0x48, register: 0x00, data: [0x19, 0x60] });
  assert.deepEqual(decode(r.ticks), [
    'S',
    { byte: 0x90, ack: true },   // 0x48 << 1 | write
    { byte: 0x00, ack: true },   // register
    'S',                         // repeated start
    { byte: 0x91, ack: true },   // 0x48 << 1 | read
    { byte: 0x19, ack: true },   // MSB, MCU acks
    { byte: 0x60, ack: false },  // LSB, MCU nacks the last byte
    'P',
  ]);
});

test('SDA only changes while SCL is low, except START and STOP', () => {
  const r = registerRead();
  const conditions = r.steps.filter((s) => s.kind === 'start' || s.kind === 'stop');
  for (let i = 1; i < r.ticks.length; i++) {
    const a = r.ticks[i - 1];
    const b = r.ticks[i];
    if (a.sda !== b.sda && a.scl === 1 && b.scl === 1) {
      assert.ok(conditions.some((s) => i >= s.t0 && i < s.t1), `SDA changed with SCL high at tick ${i}`);
    }
  }
});

test('the bus idles high and the right side talks', () => {
  const r = registerRead();
  assert.deepEqual(r.ticks[0], { scl: 1, sda: 1, talker: null });
  assert.deepEqual(r.ticks.at(-1), { scl: 1, sda: 1, talker: null });
  const by = (name) => r.fields.filter((f) => f.name === name).map((f) => f.by);
  assert.deepEqual(by('ACK'), ['sensor', 'sensor', 'sensor', 'mcu']);
  assert.deepEqual(by('Data MSB'), ['sensor']);
  assert.deepEqual(by('Address'), ['mcu', 'mcu']);
});

test('a missing sensor gives a NACK after the address, then STOP', () => {
  const r = registerRead({ present: false });
  assert.deepEqual(decode(r.ticks), ['S', { byte: 0x90, ack: false }, 'P']);
  assert.equal(r.result, null);
});

test('every step lasts whole ticks and steps cover each bit once', () => {
  const r = registerRead();
  const bitSteps = r.steps.filter((s) => s.kind !== 'start' && s.kind !== 'stop');
  assert.equal(bitSteps.length, 5 * 9);
  for (let i = 1; i < r.steps.length; i++) assert.ok(r.steps[i].t0 >= r.steps[i - 1].t1);
});

test('temperature conversion', () => {
  assert.equal(temperature([0x19, 0x60]), 25.375);
  assert.equal(temperature([0xff, 0x00]), -1);
});
