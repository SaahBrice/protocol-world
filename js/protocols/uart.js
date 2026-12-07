// UART (8N1) as it really happens on the wires. Pure data, no drawing.
//
// No clock: the line idles high; a character is a start bit (low), 8 data bits, least
// significant first, and a stop bit (high). One bit lasts 4 ticks at the sender's baud rate.
// Two lines can run at the same time (TX and RX: full-duplex).

import { hex } from './i2c.js';

export const TICKS_PER_BIT = 4;

const printable = (c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : '·');

/** The 10 bits of one 8N1 frame, in the order they go on the wire. */
export function frame(code) {
  const bits = [0];
  for (let i = 0; i < 8; i++) bits.push((code >> i) & 1);
  bits.push(1);
  return bits;
}

/**
 * Send text on one or two lines.
 *   lines: [{ key: 'tx' | 'rx', text, start (ticks), by: 'mcu' | 'sensor', tag }]
 * `by` is the side that sends on that line ('mcu' = the link's `from` side, drawn in ink;
 * 'sensor' = the `to` side, drawn in the link's colour).
 */
export function transfer(lines) {
  // a line carries text, or raw bytes (custom binary frames)
  const items = (l) => (l.bytes ? l.bytes.map((code) => ({ code, ch: null })) : [...l.text].map((ch) => ({ code: ch.charCodeAt(0), ch })));
  const ends = lines.map((l) => l.start + items(l).length * 11 * TICKS_PER_BIT);
  const total = Math.max(...ends) + 8;
  const ticks = Array.from({ length: total }, () => ({ tx: 1, rx: 1, txOn: false, rxOn: false }));
  const steps = [];
  const fields = [];

  lines.forEach((l, li) => {
    let t = l.start;
    items(l).forEach(({ code, ch: c }, idx) => {
      const ch = c ?? hex(code);
      const what = l.names?.[idx];
      const q = c ? `'${ch}'` : ch;
      const bits = frame(code);
      const f = {
        name: c ? `'${ch}'` : ch, kind: 'byte', row: true, tag: l.tag, by: l.by, line: li, value: code, bits,
        bitKinds: ['startbit', 'data', 'data', 'data', 'data', 'data', 'data', 'data', 'data', 'stopbit'],
        display: c ? `'${ch}' ${hex(code)}` : hex(code), label: l.tag, short: c ? ch : hex(code).slice(2),
        meaning: what ?? (c ? `the character '${ch}' (${hex(code)}), least significant bit first` : `byte ${hex(code)}`), t0: t,
      };
      fields.push(f);
      bits.forEach((b, i) => {
        const t0 = t;
        for (let k = 0; k < TICKS_PER_BIT; k++, t++) {
          ticks[t][l.key] = b;
          ticks[t][`${l.key}On`] = true;
        }
        const name = l.by === 'mcu' ? 'sender' : 'other side';
        const short = i === 0 ? `${q} · start bit` : i === 9 ? `${q} · stop bit` : `${q} · bit ${i - 1} = ${b}`;
        const text = i === 0
          ? `Start bit: the line drops low. The receiver starts its stopwatch here for ${q}.`
          : i === 9
            ? `Stop bit: the line goes back high. ${q}${c ? ` (${hex(code)})` : ''} is complete.`
            : `Data bit ${i - 1} = ${b}. UART sends the least significant bit first, so ${hex(code)} goes out backwards.`;
        steps.push({ t0, t1: t, kind: 'bit', field: fields.length - 1, by: l.by, value: b, short, text, who: name });
      });
      // one idle bit between characters
      for (let k = 0; k < TICKS_PER_BIT; k++, t++) ticks[t][`${l.key}On`] = true;
      f.t1 = t - TICKS_PER_BIT;
    });
  });
  steps.sort((a, b) => a.t0 - b.t0);
  return { ticks, steps, fields, duration: total };
}

/**
 * What a receiver reads from a line when its own bit time is `bitTicks` (4 = same baud as
 * the sender). It waits for a falling edge, then samples in the middle of each bit.
 */
export function receive(ticks, key, bitTicks = TICKS_PER_BIT) {
  const out = [];
  let i = 1;
  while (i < ticks.length) {
    if (ticks[i - 1][key] === 1 && ticks[i][key] === 0) {
      const at = (k) => ticks[Math.min(ticks.length - 1, Math.floor(i + bitTicks * (k + 0.5)))][key];
      let code = 0;
      for (let b = 0; b < 8; b++) code |= at(b + 1) << b;
      out.push({ code, framing: at(9) !== 1 });
      i = Math.floor(i + bitTicks * 9.5);
    } else i++;
  }
  return out;
}

export const asText = (chars) => chars.map((c) => printable(c.code)).join('');
