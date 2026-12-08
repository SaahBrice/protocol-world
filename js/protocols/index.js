// Every live link's protocol, described the same way so playback, the wire animation and the
// inspector work for any of them:
//   make(options)        -> timeline { ticks, steps, fields, duration }
//   scenarios            -> the Errors tab: [{ id, label, tag, options }]
//   signals(tl, talking) -> one entry per wire of the link (same order as world.js `wires`):
//                           { level(tick), driver(tick) -> 'from' | 'to' | null, active(), clock? }
//   rows                 -> logic analyzer rows: { name, level(tick), who(tick) -> 'mcu'|'sensor'|'clock'|null }
//   result(tl)           -> { big, calc } | { bad, calc }
//   key                  -> colour legend: who is 'from' / 'to'

import { registerRead, temperature, hex } from './i2c.js';
import { accelRead } from './spi.js';
import { transfer, receive, asText, TICKS_PER_BIT } from './uart.js';
import { blePackets, wifiPackets, loraPackets, schedule } from './radio.js';
import { mqttPackets, httpPackets, forwarderPackets } from './internet.js';
import { antPowerPackets, blePowerPackets, mqttPublish, str } from './radio.js';
import { spiRead, displayWrite } from './spi.js';
import { bridgeSignal, ultrasonicPing } from './signals.js';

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

// ---------------------------------------------------------------- shared buses on MCU A
// The I2C bus is one pair of wires: MCU A reads the three sensors one after the other, calling
// each by its address. Every segment of the bus carries the same signals; `down` lists the
// addresses beyond a segment (on its `to` side), so an answer is drawn coming from that side.
const I2C_READS = [
  { name: 'temperature', address: 0x48, register: 0x00, data: [0x19, 0x60], quantity: 'temperature' },
  { name: 'humidity', address: 0x40, register: 0x01, data: [0x80, 0x00], quantity: 'humidity' },
  { name: 'light', address: 0x44, register: 0x00, data: [0x34, 0x56], quantity: 'light level' },
];

function i2cBusMake(opts) {
  const ticks = [];
  const steps = [];
  const fields = [];
  const reads = [];
  for (const r of I2C_READS) {
    const o = opts[r.name] ?? {};
    const tl = i2cMake({ address: r.address, register: r.register, data: r.data, quantity: r.quantity, present: true, ...o });
    const at = ticks.length;
    const f0 = fields.length;
    const target = o.address ?? r.address;
    tl.ticks.forEach((t) => ticks.push({ ...t, addr: r.address }));
    tl.fields.forEach((f) => fields.push({ ...f, t0: f.t0 + at, t1: f.t1 + at, read: r.name }));
    tl.steps.forEach((st) => steps.push({ ...st, t0: st.t0 + at, t1: st.t1 + at, field: st.field + f0, addr: r.address }));
    reads.push({ ...r, target, result: tl.result, data: tl.fields.filter((f) => f.kind === 'data').map((f) => f.value) });
  }
  return { ticks, steps, fields, duration: ticks.length, reads };
}

const READING = {
  temperature: (d) => ({ text: `${temperature(d)} °C`, calc: `${hex(d[0])} ${hex(d[1])} × 0.0625` }),
  humidity: (d) => { const raw = (d[0] << 8) | d[1]; return { text: `${((raw / 65536) * 100).toFixed(1)} % RH`, calc: `${raw} / 65536 × 100` }; },
  light: (d) => { const e = d[0] >> 4; const r = ((d[0] & 0x0f) << 8) | d[1]; return { text: `${(0.01 * 2 ** e * r).toFixed(1)} lux`, calc: `0.01 × 2^${e} × ${r}` }; },
};

function i2cBusSpec(down) {
  return {
    ...I2C,
    make: i2cBusMake,
    scenarios: [
      { id: 'ok', label: 'Read all three sensors', tag: 'ACK', good: true, options: {} },
      { id: 'unplugged', label: 'Humidity sensor unplugged', tag: 'NACK', options: { humidity: { present: false } } },
      { id: 'wrong', label: 'Temperature at wrong address 0x49', tag: 'NACK', options: { temperature: { present: false, address: 0x49 } } },
    ],
    signals: (tl, talking, T = 0) => {
      const from = (t) => (t.talker === 'sensor' && !down.has(t.addr) ? 'from' : t.talker === 'sensor' ? 'to' : t.talker ? 'from' : null);
      return [
        { level: (t) => t.scl, driver: (t) => (t.talker ? 'from' : null), active: () => '', clock: true },
        { level: (t) => t.sda, driver: from, active: () => (talking ? from(tl.ticks[Math.min(tl.ticks.length - 1, Math.floor(T))]) ?? '' : '') },
      ];
    },
    result(tl) {
      const missing = tl.reads.filter((r) => !r.data.length);
      if (missing.length) return { bad: 'No answer', calc: missing.map((r) => `nobody answered at ${hex(r.target)} (NACK)`).join(', ') };
      const v = tl.reads.map((r) => READING[r.name](r.data));
      return { big: v.map((x) => x.text).join(' · '), calc: 'three reads on one bus: 0x48, 0x40, 0x44' };
    },
    key: { from: 'MCU', to: 'Sensor' },
  };
}

const ALL = [0x48, 0x40, 0x44];
const I2C_SEGMENTS = {
  i2c: i2cBusSpec(new Set(ALL)),
  'i2c-bus': i2cBusSpec(new Set([0x48, 0x44])),
  'i2c-hum': i2cBusSpec(new Set([0x40])),
  'i2c-temp': i2cBusSpec(new Set([0x48])),
  'i2c-light': i2cBusSpec(new Set([0x44])),
};

function baroMake(opts) {
  const tl = spiRead({
    cmd: 0x80 | 0x28, cmdMeaning: 'read from register 0x28 (bit 7 = read), the address goes up by itself', data: [0x00, 0x54, 0x3f],
    dataMeanings: ['pressure, low byte (XL)', 'pressure, middle byte (L)', 'pressure, high byte (H)'], dataNames: ['Data XL', 'Data L', 'Data H'], device: 'pressure sensor', mode: opts.mode,
  });
  for (const f of tl.fields) { f.label = f.kind === 'byte' ? f.tag : f.name; f.short = f.kind === 'byte' ? f.display : f.name; }
  const [xl, l, h] = tl.read;
  const raw = (h << 16) | (l << 8) | xl;
  tl.result = opts.mode === 'unplugged' ? { bad: 'No answer', calc: '0xFF 0xFF 0xFF: MISO floated high' }
    : opts.mode === 'wrong-mode' ? { bad: 'Wrong value', calc: 'every bit read one place early' }
    : { big: `${(raw / 4096).toFixed(2)} hPa`, calc: `${hex(h)} ${hex(l)} ${hex(xl)} → ${raw} / 4096` };
  return tl;
}

function lcdMake(opts) {
  const tl = displayWrite(opts);
  for (const f of tl.fields) { f.label = f.kind === 'byte' ? f.tag : f.name; f.short = f.kind === 'byte' ? f.display : f.name; }
  return tl;
}

// The SPI bus: SCK, MOSI and MISO are shared by the IMU, the pressure sensor and the display;
// each has its own CS line from MCU A (the display also has D/C). There are no addresses: MCU A
// pulls one CS low, and only that device listens; the others leave MISO alone. One timeline for
// the whole bus: MCU A talks to the three devices one after the other.
const SPI_DEVS = [
  { id: 'imu', name: 'IMU', make: (o) => spiMake({ mode: 'ok', ...o }) },
  { id: 'baro', name: 'pressure sensor', make: (o) => baroMake({ mode: 'ok', ...o }) },
  { id: 'lcd', name: 'display', make: (o) => lcdMake({ mode: 'ok', ...o }) },
];

function spiBusMake(opts) {
  const ticks = [];
  const steps = [];
  const fields = [];
  const results = [];
  for (const d of SPI_DEVS) {
    const tl = d.make(opts[d.id] ?? {});
    const at = ticks.length;
    const f0 = fields.length;
    tl.ticks.forEach((t) => ticks.push({ miso: 1, misoOn: false, dc: 1, ...t, dev: d.id }));
    tl.fields.forEach((f) => fields.push({ ...f, t0: f.t0 + at, t1: f.t1 + at, dev: d.id, tag: f.tag ? `${f.tag}` : f.tag }));
    tl.steps.forEach((st) => steps.push({ ...st, t0: st.t0 + at, t1: st.t1 + at, field: st.field + f0, dev: d.id }));
    results.push({ dev: d.name, r: tl.result });
  }
  return { ticks, steps, fields, duration: ticks.length, results };
}

const csOf = (id) => (t) => (t.dev === id ? t.cs : 1);
const SPI_ROWS = [
  { name: 'CS IMU', level: csOf('imu'), who: () => 'mcu' },
  { name: 'CS PRS', level: csOf('baro'), who: () => 'mcu' },
  { name: 'CS DSP', level: csOf('lcd'), who: () => 'mcu' },
  { name: 'SCK', level: (t) => t.sck, who: () => 'clock' },
  { name: 'MOSI', level: (t) => t.mosi, who: (t) => (t.mosiOn ? 'mcu' : null) },
  { name: 'MISO', level: (t) => t.miso, who: (t) => (t.misoOn ? 'sensor' : null) },
];

/** One piece of the SPI bus. `wires` lists what it carries; `down` the devices beyond it. */
function spiBusSpec(wires, down = new Set()) {
  const sig = {
    SCK: { level: (t) => t.sck, driver: (t) => (t.busy ? 'from' : null), active: () => '', clock: true },
    MOSI: { level: (t) => t.mosi, driver: (t) => (t.mosiOn ? 'from' : null), active: () => '' },
    MISO: { level: (t) => t.miso, driver: (t) => (t.misoOn ? (down.has(t.dev) ? 'to' : 'from') : null), active: () => '' },
    CS: (id) => ({ level: csOf(id), driver: (t) => (t.busy ? 'from' : null), active: () => '' }),
    DC: { level: (t) => (t.dev === 'lcd' ? t.dc : 1), driver: (t) => (t.busy && t.dev === 'lcd' ? 'from' : null), active: () => '' },
  };
  return {
    make: spiBusMake,
    scenarios: [
      { id: 'ok', label: 'Talk to all three devices', tag: 'OK', good: true, options: {} },
      { id: 'imu-unplugged', label: 'IMU unplugged', tag: '0xFF', options: { imu: { mode: 'unplugged' } } },
      { id: 'baro-mode', label: 'Pressure sensor: wrong clock mode', tag: 'SHIFT', options: { baro: { mode: 'wrong-mode' } } },
      { id: 'lcd-dc', label: 'Display: D/C stuck low', tag: 'CMD?', options: { lcd: { mode: 'dc-low' } } },
    ],
    signals: () => wires.map((w) => (typeof w === 'string' ? sig[w] : sig.CS(w.cs))),
    rows: wires.some((w) => w === 'DC') ? [...SPI_ROWS.slice(0, 3), { name: 'D/C', level: (t) => (t.dev === 'lcd' ? t.dc : 1), who: () => 'mcu' }, ...SPI_ROWS.slice(3, 5)] : SPI_ROWS,
    result(tl) {
      const bad = tl.results.find((x) => x.r.bad);
      if (bad) return { bad: `${bad.r.bad} (${bad.dev})`, calc: bad.r.calc };
      return { big: tl.results.map((x) => x.r.big).join(' · '), calc: 'three devices on one bus, picked by their CS line' };
    },
    key: { from: 'MCU', to: 'Device' },
  };
}

const ALL_SPI = new Set(['imu', 'baro', 'lcd']);
const SPI_SEGMENTS = {
  spi: spiBusSpec(['SCK', 'MOSI', 'MISO'], ALL_SPI),
  'spi-bus': spiBusSpec(['SCK', 'MOSI', 'MISO'], new Set(['imu', 'baro'])),
  'spi-imu': spiBusSpec(['SCK', 'MOSI', 'MISO'], new Set(['imu'])),
  'spi-baro': spiBusSpec(['SCK', 'MOSI', 'MISO'], new Set(['baro'])),
  'spi-lcd': spiBusSpec(['SCK', 'MOSI'], new Set(['lcd'])),
  'cs-imu': spiBusSpec([{ cs: 'imu' }]),
  'cs-baro': spiBusSpec([{ cs: 'baro' }]),
  'ctl-lcd': spiBusSpec(['DC', { cs: 'lcd' }]),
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

// ================================================================ project systems
const xor = (bytes) => bytes.reduce((x, b) => x ^ b, 0);
const withXor = (bytes) => [...bytes, xor(bytes)];

/** A UART link built from lines of text or bytes, with a result telling what each side received. */
function uartLink({ lines, key, check }) {
  const tl0 = () => transfer(lines);
  return {
    make(opts) { const tl = tl0(); tl.opts = opts; return tl; },
    scenarios: [
      { id: 'ok', label: 'Same baud rate', tag: 'OK', good: true, options: {} },
      { id: 'baud', label: 'Receiver at the wrong baud', tag: 'GARBAGE', options: { receiverBit: (BIT * 9600) / 14400 } },
    ],
    signals: () => lines.map((l) => ({ level: (t) => t[l.key], driver: (t) => (t[`${l.key}On`] ? (l.by === 'mcu' ? 'from' : 'to') : null), active: () => '' })),
    rows: lines.map((l) => ({ name: l.key.toUpperCase(), level: (t) => t[l.key], who: (t) => (t[`${l.key}On`] ? l.by : 'idle') })),
    result(tl) {
      const got = lines.map((l) => receive(tl.ticks, l.key, tl.opts.receiverBit ?? BIT).map((c) => c.code));
      const sent = lines.map((l) => l.bytes ?? [...l.text].map((c) => c.charCodeAt(0)));
      const ok = got.every((g, i) => g.length === sent[i].length && g.every((b, k) => b === sent[i][k]));
      return ok ? check(got) : { bad: 'Garbage', calc: 'sampled at the wrong times: the frame is corrupted' };
    },
    key,
  };
}

const M31_ANALOG = {
  analog: true,
  make: (opts) => bridgeSignal({ broken: !!opts.broken }),
  scenarios: [
    { id: 'ok', label: 'Rider pedalling', tag: 'TORQUE', good: true, options: {} },
    { id: 'broken', label: 'Broken gauge wire', tag: 'FLAT', options: { broken: true } },
  ],
  signals: () => [
    { level: (t) => t.pos, driver: () => 'from', active: () => '' },
    { level: (t) => t.neg, driver: () => 'from', active: () => '' },
  ],
  rows: [{ name: 'SIG+', level: (t) => t.pos, who: () => 'mcu' }, { name: 'SIG-', level: (t) => t.neg, who: () => 'mcu' }],
  result: (tl) => (tl.broken ? { bad: 'No torque', calc: 'the bridge output stays at its mid point' } : { big: 'Torque signal', calc: 'the ADC measures SIG+ minus SIG-, a few millivolts' }),
  key: { from: 'Gauges', to: 'ADC' },
};

function adcMake(opts) {
  const tl = spiRead({
    cmd: 0x10, cmdMeaning: 'read the latest conversion', data: [0x01, 0x2c, 0x4a],
    dataMeanings: ['result, high byte', 'result, middle byte', 'result, low byte'], dataNames: ['Data MSB', 'Data MID', 'Data LSB'], device: 'ADC', mode: opts.mode,
  });
  for (const f of tl.fields) { f.label = f.kind === 'byte' ? f.tag : f.name; f.short = f.kind === 'byte' ? f.display : f.name; }
  const raw = (tl.read[0] << 16) | (tl.read[1] << 8) | tl.read[2];
  tl.result = opts.mode === 'unplugged' ? { bad: 'No answer', calc: '0xFF 0xFF 0xFF: MISO floated high' }
    : opts.mode === 'wrong-mode' ? { bad: 'Wrong value', calc: 'every bit read one place early' }
    : { big: `${raw} counts`, calc: `${tl.read.map((b) => hex(b)).join(' ')} → 24-bit result` };
  return tl;
}
const M31_ADC = { ...SPI, make: adcMake, key: { from: 'nRF54', to: 'ADC' },
  scenarios: [
    { id: 'ok', label: 'Normal read', tag: 'OK', good: true, options: { mode: 'ok' } },
    { id: 'unplugged', label: 'ADC not answering', tag: '0xFF', options: { mode: 'unplugged' } },
    { id: 'wrong-mode', label: 'Wrong clock mode', tag: 'SHIFT', options: { mode: 'wrong-mode' } },
  ] };
const M31_IMU = { ...SPI, key: { from: 'nRF54', to: 'IMU' } };

const M31_ANT = {
  radio: true,
  make(opts) { const ps = antPowerPackets(); if (opts.lost) ps[1].lost = true; return schedule(ps); },
  scenarios: [
    { id: 'ok', label: 'Bike computer in range', tag: '250 W', good: true, options: {} },
    { id: 'lost', label: 'A message lost', tag: 'LOST', options: { lost: true } },
  ],
  result: (tl) => (tl.packets.some((p) => p.lost)
    ? { big: '250 W', calc: 'the next message was lost; the bike computer keeps the last value until the next one' }
    : { big: '262 W · 86 rpm', calc: 'ANT+ power page 0x10, shown on the bike computer' }),
  key: { from: 'nRF54', to: 'Bike computer' },
};

const M31_BLE = {
  radio: true,
  make(opts) { const ps = blePowerPackets(); if (opts.lost) ps[0].lost = true; return schedule(ps); },
  scenarios: [
    { id: 'ok', label: 'Phone close by', tag: '250 W', good: true, options: {} },
    { id: 'lost', label: 'Phone out of range', tag: 'LOST', options: { lost: true } },
  ],
  result: (tl) => (tl.packets[0].lost ? { bad: 'Lost', calc: 'out of range: the notification never reached the phone' } : { big: '250 W', calc: 'Cycling Power Measurement (0x2A63) on the phone' }),
  key: { from: 'nRF54', to: 'Phone' },
};

const ST_POWER = uartLink({
  lines: [
    { key: 'tx', bytes: withXor([0xaa, 0x02, 0x10, 0x64]), start: 4, by: 'mcu', tag: 'TX', names: ['start of frame', 'length', 'command: set motor speed', 'value: 100', 'checksum (XOR)'] },
    { key: 'rx', bytes: withXor([0xaa, 0x01, 0x90]), start: 4 + 6 * 11 * BIT, by: 'sensor', tag: 'RX', names: ['start of frame', 'length', 'acknowledge', 'checksum (XOR)'] },
  ],
  key: { from: 'STM32', to: 'Power board' },
  check: () => ({ big: 'Frame OK', calc: 'command and acknowledge, checksums match (example frame)' }),
});

const ST_LINK = uartLink({
  lines: [
    { key: 'tx', bytes: withXor([0xaa, 0x03, 0x21, 0x02, 0x5a]), start: 4, by: 'mcu', tag: 'TX', names: ['start of frame', 'length', 'command: status', 'state: mowing', 'battery: 90 %', 'checksum (XOR)'] },
    { key: 'rx', bytes: withXor([0xaa, 0x01, 0xa1]), start: 4 + 7 * 11 * BIT, by: 'sensor', tag: 'RX', names: ['start of frame', 'length', 'acknowledge', 'checksum (XOR)'] },
  ],
  key: { from: 'STM32', to: 'ESP32' },
  check: () => ({ big: 'Status delivered', calc: 'status frame and acknowledge, checksums match (example frame)' }),
});

const ST_GPS = uartLink({
  lines: [{ key: 'tx', text: '$GNRMC', start: 4, by: 'mcu', tag: 'TX' }],
  key: { from: 'GPS', to: 'ESP32' },
  check: () => ({ big: '"$GNRMC"', calc: 'the start of a position sentence (NMEA)' }),
});

const ST_MODEM = uartLink({
  lines: [
    { key: 'tx', text: 'AT+CSQ', start: 4, by: 'mcu', tag: 'TX' },
    { key: 'rx', text: 'OK', start: 4 + 7 * 11 * BIT, by: 'sensor', tag: 'RX' },
  ],
  key: { from: 'ESP32', to: '2G modem' },
  check: () => ({ big: 'AT+CSQ → OK', calc: 'the ESP32 asks the modem for its signal quality' }),
});

const ST_WIFI = {
  ...WIFI,
  make: (opts) => schedule(wifiPackets({ retry: !!opts.retry, sender: 'ESP32', app: { name: 'MQTT', bytes: mqttPublish('mower/status', 'mowing'), meaning: 'PUBLISH mower/status = "mowing"', port: 1883 } })),
  result: (tl) => (tl.packets.some((p) => p.lost) ? { big: 'Delivered', calc: 'the retry got through and was acknowledged' } : { big: 'Status sent', calc: 'mower/status = "mowing"' }),
  key: { from: 'ESP32', to: 'Router' },
};

const ST_NET = {
  ...NET_ROUTER,
  make: (opts) => schedule(mqttPackets({ refused: !!opts.refused, topic: 'mower/status', payload: 'mowing', client: 'mower', sender: 'The ESP32', what: 'the mower status' }), { fly: 26, gap: 8 }),
  result: (tl) => (tl.packets.length === 2 ? { bad: 'Refused', calc: 'CONNACK return code 5: not authorized' } : { big: 'Published', calc: 'mower/status = "mowing", confirmed with PUBACK' }),
};

const WS_SONAR = {
  pulse: true,
  make: (opts) => ultrasonicPing({ blocked: !!opts.blocked }),
  scenarios: [
    { id: 'ok', label: 'Normal reading', tag: '80 %', good: true, options: {} },
    { id: 'blocked', label: 'No echo', tag: 'TIMEOUT', options: { blocked: true } },
  ],
  signals: () => [
    { level: (t) => t.trig, driver: () => 'from', active: () => '' },
    { level: (t) => t.echo, driver: () => 'to', active: () => '' },
  ],
  rows: [{ name: 'TRIG', level: (t) => t.trig, who: () => 'mcu' }, { name: 'ECHO', level: (t) => t.echo, who: () => 'sensor' }],
  result: (tl) => (tl.blocked ? { bad: 'No reading', calc: 'no echo before the timeout' } : { big: '80 % full', calc: `echo ${tl.echoUs} µs → ${Math.round(tl.echoUs / 58)} cm of a 100 cm bin left empty` }),
  key: { from: 'ESP32', to: 'Sensor' },
};

const BIN_HTTP = (() => {
  const body = '{"fill":80}';
  const text = `POST /api/bins/7 HTTP/1.1\r\nHost: api.example.com\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\n\r\n${body}`;
  return { name: 'HTTP', bytes: str(text), meaning: 'POST the fill level of bin 7', port: 80 };
})();

const WS_WIFI = {
  ...WIFI,
  make: (opts) => schedule(wifiPackets({ retry: !!opts.retry, sender: 'ESP32', app: BIN_HTTP })),
  result: (tl) => (tl.packets.some((p) => p.lost) ? { big: 'Delivered', calc: 'the retry got through' } : { big: 'Sent', calc: 'fill level 80 % for bin 7' }),
  key: { from: 'ESP32', to: 'Router' },
};

const WS_NET = {
  ...NET_PHONE,
  make: (opts) => schedule(httpPackets({ token: !opts.noToken, body: '{"fill":80}', path: '/api/bins/7', sender: 'the bin', what: 'the fill level' }), { fly: 30 }),
  result: (tl) => (tl.packets[1].name === '401' ? { bad: '401 Unauthorized', calc: 'no access token' } : { big: '201 Created', calc: 'the server stored the fill level' }),
  key: { from: 'Router', to: 'Server' },
};

export const SPECS = {
  'm31-analog': M31_ANALOG, 'm31-adc': M31_ADC, 'm31-imu': M31_IMU, 'm31-ant': M31_ANT, 'm31-ble': M31_BLE,
  'st-power': ST_POWER, 'st-link': ST_LINK, 'st-gps': ST_GPS, 'st-modem': ST_MODEM, 'st-wifi': ST_WIFI, 'st-net': ST_NET,
  'ws-sonar': WS_SONAR, 'ws-wifi': WS_WIFI, 'ws-net': WS_NET,
  ...I2C_SEGMENTS, ...SPI_SEGMENTS, 'uart-gps': UART_GPS, 'uart-ab': UART_AB, ble: BLE, wifi: WIFI, lora: LORA,
  'net-router': NET_ROUTER, 'net-phone': NET_PHONE, 'net-lora': NET_LORA,
};
export { hex };
