// Checks the new building blocks used by the project systems.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { antPowerMessage, antChecksum, blePowerPackets } from '../js/protocols/radio.js';
import { spiRead, decodeMosi } from '../js/protocols/spi.js';
import { transfer, receive } from '../js/protocols/uart.js';
import { bridgeSignal, ultrasonicPing } from '../js/protocols/signals.js';

test('ANT+ power page 0x10: layout and XOR checksum', () => {
  const m = antPowerMessage({ power: 250, cadence: 85 });
  assert.deepEqual(m.head, [0xa4, 0x09, 0x4e, 0x00]);
  assert.equal(m.data.length, 8);
  assert.equal(m.data[0], 0x10);
  assert.equal(m.data[3], 85);
  assert.equal(m.data[6] | (m.data[7] << 8), 250);
  assert.equal(antChecksum([...m.head, ...m.data, m.checksum]), 0);
});

test('BLE cycling power notification carries 250 W', () => {
  const [p] = blePowerPackets();
  const power = p.fields.find((f) => f.name === 'Power').bytes;
  assert.equal(power[0] | (power[1] << 8), 250);
  const header = p.fields.find((f) => f.name === 'Header').bytes[1];
  const after = p.fields.slice(3).filter((f) => f.name !== 'CRC').reduce((n, f) => n + f.bytes.length, 0);
  assert.equal(header, after);
});

test('a generic SPI read sends the command and reads N bytes', () => {
  const r = spiRead({ cmd: 0x10, cmdMeaning: 'read data', data: [0x01, 0x2c, 0x4a], dataMeanings: [], device: 'ADC' });
  assert.deepEqual(decodeMosi(r.ticks), [0x10, 0, 0, 0]);
  assert.deepEqual(r.read, [0x01, 0x2c, 0x4a]);
});

test('UART carries raw byte frames', () => {
  const frame = [0xaa, 0x02, 0x10, 0x64, 0xaa ^ 0x02 ^ 0x10 ^ 0x64];
  const r = transfer([{ key: 'tx', bytes: frame, start: 4, by: 'mcu', tag: 'TX' }]);
  assert.deepEqual(receive(r.ticks, 'tx').map((c) => c.code), frame);
});

test('bridge output swings symmetrically, and stays flat when broken', () => {
  const ok = bridgeSignal();
  assert.ok(ok.ticks.some((t) => t.pos > 0.8));
  for (const t of ok.ticks) assert.ok(Math.abs(t.pos + t.neg - 1) < 1e-9);
  assert.ok(bridgeSignal({ broken: true }).ticks.every((t) => t.pos === 0.5));
});

test('ultrasonic echo length matches the distance', () => {
  const r = ultrasonicPing({ echoUs: 1160 });
  const high = r.ticks.filter((t) => t.echo).length;
  assert.equal(high * 40, 1160);
  assert.equal(Math.round(1160 / 58), 20);
});
