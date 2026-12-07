// Checks the UART timeline with a receiver that only looks at the wire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frame, transfer, receive, asText } from '../js/protocols/uart.js';

test('an 8N1 frame is start, 8 bits least significant first, stop', () => {
  // 'A' = 0x41 = 0100 0001 -> on the wire: 0, 1 0 0 0 0 0 1 0, 1
  assert.deepEqual(frame(0x41), [0, 1, 0, 0, 0, 0, 0, 1, 0, 1]);
});

test('a receiver at the same baud reads the text back', () => {
  const r = transfer([{ key: 'tx', text: '$GPGLL', start: 4, by: 'mcu', tag: 'TX' }]);
  const got = receive(r.ticks, 'tx');
  assert.equal(asText(got), '$GPGLL');
  assert.ok(got.every((c) => !c.framing));
});

test('TX and RX run at the same time (full-duplex) without disturbing each other', () => {
  const r = transfer([
    { key: 'tx', text: '25.4', start: 4, by: 'mcu', tag: 'TX' },
    { key: 'rx', text: 'OK', start: 50, by: 'sensor', tag: 'RX' },
  ]);
  assert.equal(asText(receive(r.ticks, 'tx')), '25.4');
  assert.equal(asText(receive(r.ticks, 'rx')), 'OK');
  const overlap = r.ticks.some((t) => t.txOn && t.rxOn);
  assert.ok(overlap, 'both lines should be busy at some point');
});

test('the line idles high and steps are in time order', () => {
  const r = transfer([{ key: 'tx', text: 'Hi', start: 4, by: 'mcu', tag: 'TX' }]);
  assert.equal(r.ticks[0].tx, 1);
  assert.equal(r.ticks.at(-1).tx, 1);
  for (let i = 1; i < r.steps.length; i++) assert.ok(r.steps[i].t0 >= r.steps[i - 1].t0);
  assert.equal(r.steps.length, 20);
});

test('a receiver at the wrong baud reads garbage', () => {
  const r = transfer([{ key: 'tx', text: '$GPGLL', start: 4, by: 'mcu', tag: 'TX' }]);
  const wrong = asText(receive(r.ticks, 'tx', 4 * 9600 / 14400));
  assert.notEqual(wrong, '$GPGLL');
});
