// Every live link's protocol, described the same way so playback, the wire animation and the
// inspector work for any of them:
//   make(options)        -> timeline { ticks, steps, fields, duration }
//   scenarios            -> the Errors tab: [{ id, label, tag, options }]
//   signals(tl, talking) -> one entry per wire of the link (same order as world.js `wires`):
//                           { level(tick), driver(tick) -> 'from' | 'to' | null, active(), clock? }
//   rows                 -> logic analyzer rows: { name, level(tick), who(tick) -> 'mcu'|'sensor'|'clock'|null }
//   result(tl)           -> { big, calc } | { bad, calc }
//   key                  -> colour legend: who is 'from' / 'to'

import { registerRead, hex } from './i2c.js';
import { accelRead } from './spi.js';

// ---------------------------------------------------------------- I2C
function i2cMake(opts) {
  const tl = registerRead({ register: 0x00, data: [0x19, 0x60], ...opts });
  // describe rows for the inspector: each byte starts a row, R/W and ACK bits join it
  let row = null;
  for (const f of tl.fields) {
    if (f.kind === 'address' || f.kind === 'register' || f.kind === 'data') {
      f.row = true;
      f.tag = { address: 'ADDR', register: 'REG', data: 'DATA' }[f.kind];
      f.display = hex(f.value);
      row = f;
    } else if (f.kind === 'rw') {
      if (row) row.display += f.value ? ' R' : ' W';
    }
    f.label = { start: f.name, stop: 'P', address: 'Address', rw: 'R/W', ack: f.value ? 'NACK' : 'ACK', register: 'Register', data: f.name.replace('Data ', '') }[f.kind];
    f.short = f.kind === 'rw' ? (f.value ? 'R' : 'W') : f.kind === 'ack' ? (f.value ? 'N' : 'A') : f.kind === 'start' || f.kind === 'stop' ? f.name : hex(f.value);
  }
  return tl;
}

const I2C = {
  make: i2cMake,
  scenarios: [
    { id: 'ok', label: 'Normal read', tag: 'ACK', good: true, options: { present: true, address: 0x48 } },
    { id: 'unplugged', label: 'Sensor unplugged', tag: 'NACK', options: { present: false, address: 0x48 } },
    { id: 'wrong', label: 'Wrong address 0x49', tag: 'NACK', options: { present: false, address: 0x49 } },
  ],
  signals: (tl, talking) => [
    { level: (t) => t.scl, driver: (t) => (t.talker ? 'from' : null), active: () => '', clock: true },
    { level: (t) => t.sda, driver: (t) => (t.talker === 'mcu' ? 'from' : t.talker === 'sensor' ? 'to' : null), active: () => talking },
  ],
  rows: [
    { name: 'SCL', level: (t) => t.scl, who: () => 'clock' },
    { name: 'SDA', level: (t) => t.sda, who: (t) => (t.talker === 'sensor' ? 'sensor' : 'mcu') },
  ],
  result(tl) {
    if (tl.result === null) return { bad: 'No answer', calc: 'nobody pulled SDA low (NACK)' };
    const [msb, lsb] = tl.fields.filter((f) => f.kind === 'data').map((f) => f.value);
    const raw = (msb << 4) | (lsb >> 4);
    return { big: `${tl.result} °C`, calc: `${hex(msb)} ${hex(lsb)} → 0x${raw.toString(16).toUpperCase()} × 0.0625` };
  },
  key: { from: 'MCU', to: 'Sensor' },
};

// ---------------------------------------------------------------- SPI
function spiMake(opts) {
  const tl = accelRead(opts);
  for (const f of tl.fields) {
    f.label = f.kind === 'byte' ? f.tag : f.name;
    f.short = f.kind === 'byte' ? f.display : f.name;
  }
  return tl;
}

const SPI = {
  make: spiMake,
  scenarios: [
    { id: 'ok', label: 'Normal read', tag: '1 g', good: true, options: { mode: 'ok' } },
    { id: 'unplugged', label: 'IMU unplugged', tag: '0xFF', options: { mode: 'unplugged' } },
    { id: 'wrong-mode', label: 'Wrong clock mode', tag: 'SHIFT', options: { mode: 'wrong-mode' } },
  ],
  // wires: SCK, MOSI, MISO, CS
  signals: () => [
    { level: (t) => t.sck, driver: (t) => (t.busy ? 'from' : null), active: () => '', clock: true },
    { level: (t) => t.mosi, driver: (t) => (t.mosiOn ? 'from' : null), active: () => '' },
    { level: (t) => t.miso, driver: (t) => (t.misoOn ? 'to' : null), active: () => '' },
    { level: (t) => t.cs, driver: (t) => (t.busy || t.cs === 0 ? 'from' : null), active: () => '' },
  ],
  rows: [
    { name: 'CS', level: (t) => t.cs, who: () => 'mcu' },
    { name: 'SCK', level: (t) => t.sck, who: () => 'clock' },
    { name: 'MOSI', level: (t) => t.mosi, who: (t) => (t.mosiOn ? 'mcu' : null) },
    { name: 'MISO', level: (t) => t.miso, who: (t) => (t.misoOn ? 'sensor' : null) },
  ],
  result: (tl) => tl.result,
  key: { from: 'MCU', to: 'IMU' },
};

export const SPECS = { i2c: I2C, spi: SPI };
export { hex };
