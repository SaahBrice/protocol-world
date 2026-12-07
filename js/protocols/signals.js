// Signals that are not bytes: the analog output of a strain-gauge bridge, and the TRIG/ECHO
// pulses of an ultrasonic distance sensor. Same timeline shape as the other protocols.

/**
 * Strain-gauge bridge on a crank spindle: the differential output rises and falls with each
 * pedal stroke (two strokes per crank turn). Levels are 0..1 for drawing; SIG+ and SIG- move
 * in opposite directions around the bridge's mid point.
 */
export function bridgeSignal({ strokes = 4, ticksPerStroke = 40, broken = false } = {}) {
  const ticks = [];
  const steps = [];
  const fields = [];
  const total = strokes * ticksPerStroke;
  for (let i = 0; i < total; i++) {
    const phase = (i % ticksPerStroke) / ticksPerStroke;
    const force = Math.max(0, Math.sin(phase * Math.PI)) ** 1.6;      // push of one leg
    const d = broken ? 0 : 0.38 * force;
    ticks.push({ pos: 0.5 + d, neg: 0.5 - d, on: true });
  }
  for (let k = 0; k < strokes; k++) {
    const t0 = k * ticksPerStroke;
    fields.push({ name: `Stroke ${k + 1}`, kind: 'stroke', by: 'mcu', t0, t1: t0 + ticksPerStroke, bits: [], short: k % 2 ? 'left' : 'right', label: 'Stroke', meaning: 'one pedal stroke' });
    steps.push({ t0, t1: t0 + ticksPerStroke, kind: 'stroke', field: k, by: 'mcu', short: broken ? 'no signal' : `${k % 2 ? 'Left' : 'Right'} pedal stroke`,
      text: broken
        ? 'The bridge output stays flat at the mid point: a broken gauge or wire, so no torque is measured.'
        : 'The rider pushes the pedal, the spindle twists by a tiny amount, the gauges stretch, and the bridge output swings away from its mid point.' });
  }
  return { ticks, steps, fields, duration: total, broken };
}

/**
 * Ultrasonic ranging: the MCU sends a 10 µs TRIG pulse, the sensor answers with an ECHO pulse
 * whose length is the sound's round trip. 1 tick = 40 µs here; distance = echo µs / 58 (cm).
 */
export function ultrasonicPing({ echoUs = 1160, blocked = false } = {}) {
  const ticks = [];
  const steps = [];
  const fields = [];
  const put = (trig, echo, n = 1) => { for (let i = 0; i < n; i++) ticks.push({ trig, echo, on: true }); };
  put(0, 0, 4);
  const t0 = ticks.length;
  put(1, 0, 2);                                   // TRIG: 10 µs (drawn wide enough to see)
  fields.push({ name: 'TRIG', kind: 'trig', by: 'mcu', t0, t1: ticks.length, bits: [], short: 'TRIG', label: 'TRIG', meaning: '10 µs start pulse from the MCU' });
  steps.push({ t0, t1: ticks.length, kind: 'trig', field: 0, by: 'mcu', short: 'TRIG pulse', text: 'The ESP32 raises TRIG for 10 µs: the sensor fires eight 40 kHz bursts toward the waste.' });
  put(0, 0, 6);                                   // the bursts leave, the sensor gets ready
  const e0 = ticks.length;
  const echoTicks = blocked ? 95 : Math.round(echoUs / 40);
  put(0, 1, echoTicks);
  fields.push({ name: 'ECHO', kind: 'echo', by: 'sensor', t0: e0, t1: ticks.length, bits: [], short: blocked ? 'timeout' : `${echoUs} µs`, label: 'ECHO', meaning: 'high for as long as the sound took to come back' });
  steps.push({ t0: e0, t1: ticks.length, kind: 'echo', field: 1, by: 'sensor', short: blocked ? 'ECHO never ends: timeout' : `ECHO high for ${echoUs} µs`,
    text: blocked
      ? 'No echo comes back (the sensor is covered or the bin is empty and too deep): ECHO stays high until the sensor times out.'
      : `ECHO stays high while the sound travels to the waste and back: ${echoUs} µs, so the waste is ${Math.round(echoUs / 58)} cm below the sensor.` });
  put(0, 0, 8);
  return { ticks, steps, fields, duration: ticks.length, echoUs, blocked };
}
