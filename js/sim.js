// Time and playback: play, pause, step. The timeline comes from a protocol module.

import { TRAVEL } from './scene.js';

export const SPEEDS = { slow: 3, normal: 10, fast: 32 }; // ticks per second (4 ticks = 1 bit)

export class Sim {
  constructor(make) {
    this.make = make;
    this.options = { present: true };
    this.speed = 'normal';
    this.playing = false;
    this.stopAt = null;
    this.reset();
  }

  reset() {
    this.tl = this.make(this.options);
    this.t = 0;
    this.stopAt = null;
  }

  /** Time at which the last pulse has left the wire. */
  get end() {
    return this.tl.duration + TRAVEL;
  }

  /** Advance by dt seconds. */
  advance(dt) {
    if (!this.playing) return;
    this.t += dt * SPEEDS[this.speed];
    if (this.stopAt !== null && this.t >= this.stopAt) {
      this.t = this.stopAt;
      this.stopAt = null;
      this.playing = false;
    }
    if (this.t >= this.end) this.t = 0; // the MCU reads the sensor again
  }

  play() { this.stopAt = null; this.playing = true; }
  pause() { this.playing = false; this.stopAt = null; }

  /** Run until the next bit (or START/STOP) has been put on the wire, then pause. */
  step() {
    const next = this.tl.steps.find((s) => s.t1 > this.t + 1e-3);
    if (!next) { this.t = 0; return this.step(); }
    this.stopAt = next.t1;
    this.playing = true;
  }

  /** The step most recently put on the wire, and its index. */
  current() {
    let idx = -1;
    this.tl.steps.forEach((s, i) => { if (s.t0 <= this.t) idx = i; });
    return { idx, step: this.tl.steps[idx] ?? null };
  }
}
