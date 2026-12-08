// SPI (mode 0) as it really happens on the four wires. Pure data, no drawing.
//
// One bit lasts 4 ticks: tick 0-1 SCK low (each side puts its next bit on its data line),
// tick 2-3 SCK high (each side samples the other's line on the rising edge). Full-duplex:
// MOSI (MCU → sensor) and MISO (sensor → MCU) carry a bit at the same time. CS is active-low.

import { hex } from './i2c.js';

export const TICKS_PER_BIT = 4;

/**
 * MCU A reads the IMU's vertical acceleration: register 0x3F (ACCEL_Z, high byte first).
 * The first byte on MOSI is the register with bit 7 set (= read). During it MISO is not
 * driven; during the two data bytes the MCU sends dummy 0x00 and the IMU answers on MISO.
 *
 * mode: 'ok' | 'unplugged' (MISO floats high: reads 0xFF) | 'wrong-mode' (the IMU changes MISO
 * one half-clock late, so the MCU samples every bit one position too early).
 */
export function accelRead({ register = 0x3f, data = [0x40, 0x00], mode = 'ok' } = {}) {
  const tl = spiRead({
    cmd: 0x80 | register, cmdMeaning: `read register ${hex(register)} (bit 7 = read)`,
    data, dataMeanings: ['acceleration Z, high byte', 'acceleration Z, low byte'], dataNames: ['Data MSB', 'Data LSB'], device: 'IMU', mode,
  });
  tl.result = accelResult(tl.read, mode);
  return tl;
}

/**
 * A generic SPI read: one command byte on MOSI, then `data.length` bytes answered on MISO while
 * the MCU clocks out dummy 0x00. `device` names the chip in the explanations.
 */
export function spiRead({ cmd, cmdMeaning, data, dataMeanings, device = 'device', mode = 'ok', dataNames }) {
  const ticks = [];
  const steps = [];
  const fields = [];
  const s = { cs: 1, sck: 0, mosi: 0, miso: 1, mosiOn: false, misoOn: false, busy: false };
  const put = () => ticks.push({ ...s });
  const now = () => ticks.length;

  for (let i = 0; i < 4; i++) put(); // idle: CS high, clock low

  // CS falls: the IMU is selected
  const csLow = { name: 'CS↓', kind: 'start', by: 'mcu', t0: now(), bits: [], meaning: `chip select: talk to the ${device}`, display: '' };
  fields.push(csLow);
  s.cs = 0; s.busy = true; put(); put();
  csLow.t1 = now();
  steps.push({ t0: csLow.t0, t1: now(), kind: 'start', field: 0, by: 'mcu', short: 'CS low', text: `CS goes low: the MCU selects the ${device}. Only this device listens now.` });

  const byte = (name, tag, mosiByte, misoByte, by, meaning) => {
    const f = { name, kind: 'byte', row: true, tag, by, t0: now(), bits: [], mosiBits: [], misoBits: [], value: by === 'mcu' ? mosiByte : misoByte, meaning };
    f.display = hex(f.value);
    fields.push(f);
    let prevMiso = s.miso;
    for (let i = 7; i >= 0; i--) {
      const t0 = now();
      const mo = (mosiByte >> i) & 1;
      const mi = misoByte === null ? 1 : (misoByte >> i) & 1;
      s.mosiOn = true;
      s.misoOn = misoByte !== null && mode !== 'unplugged';
      s.sck = 0; s.mosi = mo;
      if (mode !== 'wrong-mode' || misoByte === null) s.miso = mi; else s.miso = prevMiso;
      put(); put();
      s.sck = 1; put();                         // rising edge: both sides sample
      if (mode === 'wrong-mode' && misoByte !== null) s.miso = mi; // too late
      put();
      prevMiso = mi;
      f.bits.push(by === 'mcu' ? mo : mi);
      f.mosiBits.push(mo);
      f.misoBits.push(mi);
      const both = misoByte === null
        ? `MOSI bit ${i} = ${mo}. MISO is not driven yet.`
        : `MISO bit ${i} = ${mi} from the ${device}, while the MCU sends a dummy ${mo} on MOSI.`;
      steps.push({ t0, t1: now(), kind: 'bit', field: fields.length - 1, by, value: by === 'mcu' ? mo : mi,
        short: by === 'mcu' ? `${tag} · MOSI bit ${i} = ${mo}` : `${tag} · MISO bit ${i} = ${mi}`,
        text: `${both} Both sides sample on the rising edge of SCK.` });
    }
    f.t1 = now();
  };

  byte('Command', 'CMD', cmd, null, 'mcu', cmdMeaning);
  data.forEach((d, k) => byte(dataNames?.[k] ?? `Data ${k + 1}`, 'DATA', 0x00, mode === 'unplugged' ? 0xff : d, 'sensor', dataMeanings[k] ?? `byte ${k + 1}`));

  s.sck = 0; s.mosiOn = false; s.misoOn = false; put();
  const csHigh = { name: 'CS↑', kind: 'stop', by: 'mcu', t0: now(), bits: [], meaning: `release the ${device}`, display: '' };
  fields.push(csHigh);
  s.cs = 1; put(); put();
  s.busy = false;
  csHigh.t1 = now();
  steps.push({ t0: csHigh.t0, t1: now(), kind: 'stop', field: fields.length - 1, by: 'mcu', short: 'CS high', text: `CS goes high: the transfer is over and the ${device} lets go of MISO.` });
  for (let i = 0; i < 4; i++) put();

  // what the MCU actually reads (it samples MISO at each rising edge)
  const got = decodeMiso(ticks).slice(1);
  return { ticks, steps, fields, duration: ticks.length, read: got };
}

/** Bytes the MCU sees on MISO (sampled on SCK rising edges while CS is low). */
export function decodeMiso(ticks) { return decode(ticks, 'miso'); }
export function decodeMosi(ticks) { return decode(ticks, 'mosi'); }
function decode(ticks, line) {
  const out = [];
  let bits = [];
  for (let i = 1; i < ticks.length; i++) {
    if (ticks[i].cs === 0 && ticks[i - 1].sck === 0 && ticks[i].sck === 1) {
      bits.push(ticks[i][line]);
      if (bits.length === 8) { out.push(bits.reduce((v, b) => (v << 1) | b, 0)); bits = []; }
    }
  }
  return out;
}

/** Signed 16-bit reading at ±2 g full scale: 16384 counts per g. */
export function accelG([msb, lsb]) {
  let raw = (msb << 8) | lsb;
  if (raw & 0x8000) raw -= 0x10000;
  return raw / 16384;
}

function accelResult(bytes, mode) {
  const g = accelG(bytes);
  const raw = `${hex(bytes[0])} ${hex(bytes[1])}`;
  if (mode === 'unplugged') return { bad: 'No answer', calc: `${raw}: MISO floated high` };
  if (mode === 'wrong-mode') return { bad: `${g.toFixed(3)} g?`, calc: `${raw}: every bit read one place early` };
  return { big: `${g.toFixed(3)} g`, calc: `${raw} → ${(bytes[0] << 8) | bytes[1]} / 16384` };
}

/**
 * MCU A draws on a colour TFT display (ILI9341-style) over 4-wire SPI: SCK, MOSI, D/C, CS.
 * There is no MISO: the display only listens. D/C low = the byte is a command, D/C high = data.
 * The MCU sends the command 0x2C (Memory Write), then two pixels in RGB565, high byte first.
 *
 * mode: 'ok' | 'dc-low' (D/C stuck low: the pixel bytes are taken as commands)
 *       | 'no-cs' (CS never goes low: the display ignores the clock).
 */
export function displayWrite({ mode = 'ok', pixels = [0x07e0, 0x001f] } = {}) {
  const ticks = [];
  const steps = [];
  const fields = [];
  const s = { cs: 1, dc: 1, sck: 0, mosi: 0, mosiOn: false, busy: false };
  const put = () => ticks.push({ ...s });
  const now = () => ticks.length;
  const csOk = mode !== 'no-cs';

  for (let i = 0; i < 4; i++) put();

  const csLow = { name: 'CS↓', kind: 'start', by: 'mcu', t0: now(), bits: [], meaning: 'chip select: talk to the display', display: '' };
  fields.push(csLow);
  s.busy = true;
  if (csOk) s.cs = 0;
  put(); put();
  csLow.t1 = now();
  steps.push({ t0: csLow.t0, t1: now(), kind: 'start', field: 0, by: 'mcu', short: csOk ? 'CS low' : 'CS stays high',
    text: csOk ? 'CS goes low: the MCU selects the display.' : 'CS is not connected, so it stays high: the display is never selected and ignores the clock.' });

  const byte = (name, tag, value, isData, meaning) => {
    const f = { name, kind: 'byte', row: true, tag, by: 'mcu', t0: now(), bits: [], value, meaning, display: hex(value) };
    fields.push(f);
    s.dc = isData && mode !== 'dc-low' ? 1 : 0;
    for (let i = 7; i >= 0; i--) {
      const t0 = now();
      const b = (value >> i) & 1;
      s.mosiOn = true; s.sck = 0; s.mosi = b;
      put(); put();
      s.sck = 1; put(); put();
      f.bits.push(b);
      const dcText = s.dc ? 'D/C is high, so the display stores it as data.' : isData ? 'D/C is stuck low, so the display wrongly takes it as a command.' : 'D/C is low, so the display reads it as a command.';
      steps.push({ t0, t1: now(), kind: 'bit', field: fields.length - 1, by: 'mcu', value: b, short: `${tag} · MOSI bit ${i} = ${b}`,
        text: `MOSI bit ${i} = ${b}, read by the display on the rising edge of SCK. ${dcText}` });
    }
    f.t1 = now();
  };

  byte('Command', 'CMD', 0x2c, false, '0x2C: Memory Write, "pixels follow"');
  const names = ['Pixel 1 high', 'Pixel 1 low', 'Pixel 2 high', 'Pixel 2 low'];
  pixels.flatMap((p) => [p >> 8, p & 0xff]).forEach((v, k) =>
    byte(names[k] ?? `Data ${k + 1}`, 'DATA', v, true, `pixel ${(k >> 1) + 1}, ${k % 2 ? 'low' : 'high'} byte (RGB565)`));

  s.sck = 0; s.mosiOn = false; put();
  const csHigh = { name: 'CS↑', kind: 'stop', by: 'mcu', t0: now(), bits: [], meaning: 'release the display', display: '' };
  fields.push(csHigh);
  s.cs = 1; s.dc = 1; put(); put();
  s.busy = false;
  csHigh.t1 = now();
  steps.push({ t0: csHigh.t0, t1: now(), kind: 'stop', field: fields.length - 1, by: 'mcu', short: 'CS high', text: 'CS goes high: the transfer is over.' });
  for (let i = 0; i < 4; i++) put();

  const result = mode === 'no-cs' ? { bad: 'Nothing drawn', calc: 'CS never went low, so the display ignored every byte' }
    : mode === 'dc-low' ? { bad: 'Garbage on screen', calc: 'D/C stuck low: the pixel bytes were taken as commands' }
    : { big: '2 pixels drawn', calc: pixels.map((p) => `0x${p.toString(16).toUpperCase().padStart(4, '0')}`).join(' ') + ' · green, blue in RGB565' };
  return { ticks, steps, fields, duration: ticks.length, result };
}
