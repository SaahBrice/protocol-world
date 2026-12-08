// Checks the SPI timeline against mode 0 rules with a decoder that only looks at the wires.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accelRead, decodeMiso, decodeMosi, accelG, displayWrite } from '../js/protocols/spi.js';

test('the MCU sends the read command, then dummies; the IMU answers 0x40 0x00 = 1 g', () => {
  const r = accelRead();
  assert.deepEqual(decodeMosi(r.ticks), [0xbf, 0x00, 0x00]);
  assert.deepEqual(r.read, [0x40, 0x00]);
  assert.equal(accelG(r.read), 1);
  assert.equal(r.result.big, '1.000 g');
});

test('data lines only change while SCK is low (mode 0)', () => {
  const r = accelRead();
  for (let i = 1; i < r.ticks.length; i++) {
    const a = r.ticks[i - 1];
    const b = r.ticks[i];
    if (a.cs === 0 && b.cs === 0) {
      if (a.mosi !== b.mosi) assert.equal(b.sck, 0, `MOSI changed with SCK high at tick ${i}`);
      if (a.miso !== b.miso && b.misoOn) assert.equal(b.sck, 0, `MISO changed with SCK high at tick ${i}`);
    }
  }
});

test('CS is low exactly while the clock runs, and idles high', () => {
  const r = accelRead();
  assert.equal(r.ticks[0].cs, 1);
  assert.equal(r.ticks.at(-1).cs, 1);
  for (const t of r.ticks) if (t.sck === 1) assert.equal(t.cs, 0);
  const edges = r.ticks.filter((t, i) => i && t.sck === 1 && r.ticks[i - 1].sck === 0).length;
  assert.equal(edges, 24);
});

test('an unplugged IMU reads 0xFF 0xFF', () => {
  const r = accelRead({ mode: 'unplugged' });
  assert.deepEqual(r.read, [0xff, 0xff]);
  assert.ok(r.result.bad);
});

test('wrong clock mode shifts every bit one place', () => {
  const r = accelRead({ mode: 'wrong-mode' });
  // 0x40 0x00 sampled one bit early: the first bit is the line's previous level (high)
  assert.deepEqual(r.read, [0xa0, 0x00]);
  assert.notEqual(accelG(r.read), 1);
});



test('the display gets the Memory Write command with D/C low, then pixels with D/C high', () => {
  const tl = displayWrite();
  assert.deepEqual(decodeMosi(tl.ticks), [0x2c, 0x07, 0xe0, 0x00, 0x1f]);
  const dcAtEdges = tl.ticks.filter((t, i) => i && t.cs === 0 && tl.ticks[i - 1].sck === 0 && t.sck === 1).map((t) => t.dc);
  assert.deepEqual(dcAtEdges, [...Array(8).fill(0), ...Array(32).fill(1)]);
  assert.ok(tl.ticks.every((t) => !('miso' in t)), 'the display has no MISO');
});
