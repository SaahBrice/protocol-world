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
import { transfer, receive, asText, TICKS_PER_BIT } from './uart.js';
import { blePackets, wifiPackets, loraPackets, schedule } from './radio.js';
import { mqttPackets, httpPackets, forwarderPackets } from './internet.js';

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

// ---------------------------------------------------------------- UART
const BIT = TICKS_PER_BIT;
const idleOr = (who) => (on) => (on ? who : 'idle');

/** What the receiver of `key` gets, given the scenario. */
function heard(tl, key, opts) {
  if (opts.crossed === false) return null;
  return asText(receive(tl.ticks, key, opts.receiverBit ?? BIT));
}

function uartResult(parts, opts) {
  if (opts.crossed === false) return { bad: 'Nothing received', calc: 'TX was wired to the other TX, so no RX pin heard it' };
  const wrong = parts.some((p) => p.got !== p.sent);
  const calc = parts.map((p) => `${p.who} got "${p.got}"`).join(', ');
  if (wrong) return { bad: 'Garbage', calc: `${calc}: the receiver samples at the wrong times` };
  return { big: parts.map((p) => `"${p.got}"`).join('  '), calc: `${calc} · 8N1, 9600 baud` };
}

const UART_GPS = {
  make(opts) {
    const tl = transfer([{ key: 'tx', text: '$GPGLL', start: 4, by: 'mcu', tag: 'TX' }]);
    tl.opts = opts;
    return tl;
  },
  scenarios: [
    { id: 'ok', label: 'Both at 9600 baud', tag: '$GPGLL', good: true, options: {} },
    { id: 'baud', label: 'MCU set to 4800 baud', tag: 'GARBAGE', options: { receiverBit: BIT * 2 } },
    { id: 'crossed', label: 'TX wired to TX', tag: 'NOTHING', options: { crossed: false } },
  ],
  signals: () => [{ level: (t) => t.tx, driver: (t) => (t.txOn ? 'from' : null), active: () => '' }],
  rows: [{ name: 'TX', level: (t) => t.tx, who: (t) => idleOr('mcu')(t.txOn) }],
  result: (tl) => uartResult([{ who: 'MCU A', sent: '$GPGLL', got: heard(tl, 'tx', tl.opts) }], tl.opts),
  key: { from: 'GPS', to: 'MCU A' },
};

const UART_AB = {
  make(opts) {
    const tl = transfer([
      { key: 'tx', text: '25.4', start: 4, by: 'mcu', tag: 'TX' },
      { key: 'rx', text: 'OK', start: 4 + 2 * 11 * BIT, by: 'sensor', tag: 'RX' },
    ]);
    tl.opts = opts;
    return tl;
  },
  scenarios: [
    { id: 'ok', label: 'Both at 9600 baud', tag: 'OK', good: true, options: {} },
    { id: 'baud', label: 'MCU B set to 14400 baud', tag: 'GARBAGE', options: { receiverBit: (BIT * 9600) / 14400 } },
    { id: 'crossed', label: 'TX wired to TX', tag: 'NOTHING', options: { crossed: false } },
  ],
  // wires: TX (A → B), RX (B → A)
  signals: () => [
    { level: (t) => t.tx, driver: (t) => (t.txOn ? 'from' : null), active: () => '' },
    { level: (t) => t.rx, driver: (t) => (t.rxOn ? 'to' : null), active: () => '' },
  ],
  rows: [
    { name: 'TX', level: (t) => t.tx, who: (t) => idleOr('mcu')(t.txOn) },
    { name: 'RX', level: (t) => t.rx, who: (t) => idleOr('sensor')(t.rxOn) },
  ],
  result: (tl) => uartResult([
    { who: 'MCU B', sent: '25.4', got: heard(tl, 'tx', tl.opts) },
    { who: 'MCU A', sent: 'OK', got: heard(tl, 'rx', { ...tl.opts, receiverBit: undefined }) },
  ], tl.opts),
  key: { from: 'MCU A', to: 'MCU B' },
};

// ---------------------------------------------------------------- radio links: packets, not bits
const BLE = {
  radio: true,
  make(opts) {
    const ps = blePackets();
    if (opts.lost) ps[2].lost = true;
    return schedule(ps);
  },
  scenarios: [
    { id: 'ok', label: 'Phone close by', tag: 'NOTIFIED', good: true, options: {} },
    { id: 'range', label: 'Phone out of range', tag: 'LOST', options: { lost: true } },
  ],
  result: (tl) => (tl.packets.at(-1).lost
    ? { bad: 'Lost', calc: 'out of range: the notification never reached the phone' }
    : { big: '25.40 °C', calc: 'the phone got the notification (0x09EC = 2540)' }),
  key: { from: 'MCU B', to: 'Phone' },
};

const WIFI = {
  radio: true,
  make: (opts) => schedule(wifiPackets({ retry: !!opts.retry })),
  scenarios: [
    { id: 'ok', label: 'Good signal', tag: 'ACK', good: true, options: {} },
    { id: 'weak', label: 'Weak signal', tag: 'RETRY', options: { retry: true } },
  ],
  result: (tl) => (tl.packets.some((p) => p.lost)
    ? { big: 'Delivered', calc: 'the first frame was lost; the retry got through and was acknowledged' }
    : { big: 'Published', calc: 'home/temp = "25.4", acknowledged by the router' }),
  key: { from: 'MCU B', to: 'Router' },
};

const LORA = {
  radio: true,
  make: (opts) => schedule(loraPackets({ lost: !!opts.lost }), { fly: 60 }),
  scenarios: [
    { id: 'ok', label: 'Gateway in range', tag: 'RECEIVED', good: true, options: {} },
    { id: 'far', label: 'Too far from the gateway', tag: 'LOST', options: { lost: true } },
  ],
  result: (tl) => (tl.packets[0].lost
    ? { bad: 'Lost', calc: 'the signal faded before reaching the gateway (low RSSI / SNR)' }
    : { big: 'Received', calc: 'uplink 42 forwarded to the network server' }),
  key: { from: 'MCU B', to: 'Gateway' },
};

// ---------------------------------------------------------------- internet to the cloud
const NET_ROUTER = {
  radio: true,
  make: (opts) => schedule(mqttPackets({ refused: !!opts.refused }), { fly: 26, gap: 8 }),
  scenarios: [
    { id: 'ok', label: 'Right password', tag: 'PUBACK', good: true, options: {} },
    { id: 'auth', label: 'Wrong password', tag: 'REFUSED', options: { refused: true } },
  ],
  result: (tl) => (tl.packets.length === 2
    ? { bad: 'Refused', calc: 'CONNACK return code 5: not authorized, so nothing was published' }
    : { big: 'Published', calc: 'home/temp = "25.4", confirmed with PUBACK (QoS 1)' }),
  key: { from: 'Router', to: 'Cloud' },
};

const NET_PHONE = {
  radio: true,
  make: (opts) => schedule(httpPackets({ token: !opts.noToken }), { fly: 30 }),
  scenarios: [
    { id: 'ok', label: 'With access token', tag: '201', good: true, options: {} },
    { id: 'token', label: 'Token missing', tag: '401', options: { noToken: true } },
  ],
  result: (tl) => (tl.packets[1].name === '401'
    ? { bad: '401 Unauthorized', calc: 'the request had no access token, so the server refused it' }
    : { big: '201 Created', calc: 'POST /api/readings {"temp":25.4} was saved' }),
  key: { from: 'Phone', to: 'Cloud' },
};

const NET_LORA = {
  radio: true,
  make: (opts) => schedule(forwarderPackets({ offline: !!opts.offline }), { fly: 30 }),
  scenarios: [
    { id: 'ok', label: 'Internet up', tag: 'PUSH_ACK', good: true, options: {} },
    { id: 'offline', label: 'Gateway offline', tag: 'LOST', options: { offline: true } },
  ],
  result: (tl) => (tl.packets[0].lost
    ? { bad: 'Lost', calc: 'no internet: the forwarded uplink never reached the network server' }
    : { big: 'Forwarded', calc: 'RSSI -97 dBm, SNR 7.5 dB, acknowledged with PUSH_ACK' }),
  key: { from: 'Gateway', to: 'Cloud' },
};

export const SPECS = {
  i2c: I2C, spi: SPI, 'uart-gps': UART_GPS, 'uart-ab': UART_AB, ble: BLE, wifi: WIFI, lora: LORA,
  'net-router': NET_ROUTER, 'net-phone': NET_PHONE, 'net-lora': NET_LORA,
};
export { hex };
