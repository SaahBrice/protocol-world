// I2C as it really happens on the two wires. Pure data, no drawing: the scene, the logic
// analyzer and the explanations all read the same timeline.
//
// Time is counted in ticks; one bit lasts 4 ticks:
//   tick 0: SCL falls          tick 1: SDA may change (only while SCL is low)
//   tick 2: SCL rises (the receiver samples SDA)   tick 3: SCL stays high
// SDA is open-drain: a 0 is pulled low by whoever is talking, a 1 means "let go" and the
// pull-up resistor makes the line high.

export const TICKS_PER_BIT = 4;

const hex = (v) => '0x' + v.toString(16).toUpperCase().padStart(2, '0');

/**
 * The MCU reads a register from a sensor: the most common I2C conversation.
 * Returns { ticks, steps, fields, duration, result }.
 *   ticks[i]  = { scl, sda, talker }   talker: 'mcu' | 'sensor' | null (bus idle)
 *   steps[i]  = { t0, t1, kind, field, value?, text }   one thing to explain
 *   fields[i] = { name, kind, by, t0, t1, value?, bits[], meaning }
 */
export function registerRead({ address = 0x48, register = 0x00, data = [0x19, 0x60], present = true, quantity = 'temperature' } = {}) {
  const ticks = [];
  const steps = [];
  const fields = [];
  let scl = 1;
  let sda = 1;
  let talker = null;
  const put = () => ticks.push({ scl, sda, talker });
  const now = () => ticks.length;

  const field = (name, kind, by, extra, body) => {
    const f = { name, kind, by, t0: now(), bits: [], ...extra };
    fields.push(f);
    body(f);
    f.t1 = now();
    return f;
  };

  // one bit: `who` drives a 0 or lets go for a 1
  const bit = (f, value, who, text) => {
    const t0 = now();
    talker = who;
    scl = 0; put();                      // SCL falls
    sda = value; put();                  // SDA changes while SCL is low
    scl = 1; put(); put();               // SCL high: the other side reads SDA
    const n = f.kind === 'address' ? 7 : 8;
    const name = who === 'mcu' ? 'MCU' : 'sensor';
    const short = f.kind === 'ack' ? `${value ? 'NACK' : 'ACK'} · ${name}`
      : f.kind === 'rw' ? (value ? 'Read' : 'Write')
      : `${f.name} · bit ${n - 1 - f.bits.length} = ${value}`;
    f.bits.push(value);
    steps.push({ t0, t1: now(), kind: f.kind, field: fields.length - 1, value, text, short, by: who });
  };

  const byte = (name, kind, by, value, meaning, textOf) =>
    field(name, kind, by, { value, meaning }, (f) => {
      for (let i = 7; i >= 0; i--) bit(f, (value >> i) & 1, by, textOf(i, (value >> i) & 1));
    });

  const ack = (who, isAck, text) =>
    field(isAck ? 'ACK' : 'NACK', 'ack', who, { value: isAck ? 0 : 1, meaning: isAck ? 'acknowledge' : 'not acknowledged' }, (f) => bit(f, isAck ? 0 : 1, who, text));

  const start = (repeated) =>
    field(repeated ? 'Sr' : 'S', 'start', 'mcu', { meaning: repeated ? 'repeated start' : 'start' }, () => {
      const t0 = now();
      talker = 'mcu';
      if (repeated) {
        scl = 0; put();                  // clock low
        sda = 1; put();                  // let SDA go high
        scl = 1; put();                  // clock high
      }
      sda = 0; put(); put();             // SDA falls while SCL is high: START
      steps.push({
        t0, t1: now(), kind: 'start', field: fields.length - 1, by: 'mcu', short: repeated ? 'Repeated START' : 'START',
        text: repeated
          ? 'Repeated START: the MCU starts again without freeing the bus, this time to read.'
          : 'START: the MCU pulls SDA low while SCL is still high. Every device on the bus starts listening.',
      });
    });

  const stop = (text) =>
    field('P', 'stop', 'mcu', { meaning: 'stop' }, () => {
      const t0 = now();
      talker = 'mcu';
      scl = 0; put();
      sda = 0; put();                    // hold SDA low...
      scl = 1; put();                    // ...clock goes high...
      sda = 1; put();                    // ...then SDA rises while SCL is high: STOP
      steps.push({ t0, t1: now(), kind: 'stop', field: fields.length - 1, text, short: 'STOP', by: 'mcu' });
    });

  // address byte = 7-bit address + R/W bit
  const addressAndRw = (rw) => {
    field('Address', 'address', 'mcu', { value: address, meaning: `${hex(address)}: which device should answer` }, (f) => {
      for (let i = 6; i >= 0; i--) {
        const v = (address >> i) & 1;
        bit(f, v, 'mcu', `Address bit ${i} = ${v}. ${v ? 'The MCU lets SDA go and the pull-up resistor makes it high.' : 'The MCU pulls SDA low.'} Devices read it when SCL rises.`);
      }
    });
    field('R/W', 'rw', 'mcu', { value: rw, meaning: rw ? 'read' : 'write' }, (f) =>
      bit(f, rw, 'mcu', rw ? 'R/W = 1 (read): the sensor will now send data back.' : 'R/W = 0 (write): the MCU will tell the sensor which register it wants.'));
  };

  for (let i = 0; i < 4; i++) put();     // idle: both lines high

  start(false);
  addressAndRw(0);
  if (!present) {
    ack('mcu', false, `No answer: nobody pulls SDA low, so it stays high (NACK). No device lives at ${hex(address)}.`);
    stop('STOP: the MCU gives up and frees the bus.');
  } else {
    ack('sensor', true, `ACK: the sensor at ${hex(address)} pulls SDA low. "I'm here, go on."`);
    byte('Register', 'register', 'mcu', register, `${hex(register)}: the ${quantity} register`, (i, v) =>
      `Register bit ${i} = ${v}. The MCU says which register it wants: ${hex(register)} holds the ${quantity}.`);
    ack('sensor', true, 'ACK: the sensor got the register number.');
    start(true);
    addressAndRw(1);
    ack('sensor', true, 'ACK: the sensor is ready to send.');
    data.forEach((d, k) => {
      const last = k === data.length - 1;
      byte(k === 0 ? 'Data MSB' : 'Data LSB', 'data', 'sensor', d, `${hex(d)}: ${k === 0 ? 'high' : 'low'} byte of the ${quantity}`, (i, v) =>
        `${quantity[0].toUpperCase() + quantity.slice(1)} bit ${i} = ${v}, sent by the sensor. The MCU still drives the clock.`);
      if (last) ack('mcu', false, 'NACK from the MCU: "that is all I need."');
      else ack('mcu', true, 'ACK from the MCU: "got it, send the next byte."');
    });
    stop(`STOP: SDA rises while SCL is high. The bus is free; the MCU now knows the ${quantity}.`);
  }

  talker = null;
  for (let i = 0; i < 4; i++) put();     // idle again

  const result = present ? temperature(data) : null;
  return { ticks, steps, fields, duration: ticks.length, result };
}

/** TMP102-style 12-bit reading: (MSB << 4 | LSB >> 4) * 0.0625 °C. */
export function temperature([msb, lsb]) {
  let raw = (msb << 4) | (lsb >> 4);
  if (raw & 0x800) raw -= 0x1000;
  return raw * 0.0625;
}

export { hex };
