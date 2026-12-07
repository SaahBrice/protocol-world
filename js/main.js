// Wires everything together: scene, playback, inspector, toolbar. Animates only while playing,
// pauses when the tab is hidden, and remembers where you dragged the devices.

import { Scene } from './scene.js';
import { Sim } from './sim.js';
import { Inspector, SCENARIOS } from './inspector.js';
import { registerRead } from './protocols/i2c.js';
import { DEVICES, HOME } from './world.js';

const $ = (s) => document.querySelector(s);
const STORE = 'protocol-world.layout';

// where the devices were left last time
try {
  const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}');
  for (const d of DEVICES) if (Array.isArray(saved[d.id])) d.at = saved[d.id];
} catch { /* a broken save just means the default layout */ }
const saveLayout = () => localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(DEVICES.map((d) => [d.id, d.at]))));

const sim = new Sim((opts) => registerRead({ register: 0x00, data: [0x19, 0x60], ...opts }));
Object.assign(sim.options, SCENARIOS[0].options);
sim.reset();

const pick = (sel) => {
  scene.select(sel);
  inspector.open(sel, sel ? scene.rectOf(sel) : null);
};

const scene = new Scene($('#world'), {
  onPick: pick,
  onMoved: (done) => { render(); if (done) saveLayout(); },
});

const inspector = new Inspector($('#inspector'), {
  getSim: () => sim,
  scenario: 'ok',
  onClose: () => pick(null),
  onPick: pick,
  onScenario: (id) => {
    Object.assign(sim.options, SCENARIOS.find((s) => s.id === id).options);
    sim.reset();
    inspector.render();
    if (!sim.playing) sim.play();
    kick();
  },
});

// ------------------------------------------------------------------ toolbar
const SPEED_ORDER = ['slow', 'normal', 'fast'];
const playBtn = $('#play');
const speedBtn = $('#speed');

function render() {
  const { step } = sim.current();
  const live = sim.t < sim.tl.duration && step && step.t1 > sim.t - 2;
  const talking = live ? (step.by === 'mcu' ? 'from' : 'to') : '';
  // I2C wires: SCL is always driven by MCU A; SDA by whoever is talking
  scene.drawWave('i2c', sim.tl, sim.t, [
    { level: (t) => t.scl, driver: (t) => (t.talker ? 'from' : null), active: () => '', clock: true },
    { level: (t) => t.sda, driver: (t) => (t.talker === 'mcu' ? 'from' : t.talker === 'sensor' ? 'to' : null), active: () => talking },
  ]);
  inspector.update();
  const playing = sim.playing && sim.stopAt === null;
  playBtn.setAttribute('aria-pressed', String(playing));
  playBtn.title = playing ? 'Pause (space)' : 'Play (space)';
}

let raf = 0;
let last = 0;
function frame(now) {
  sim.advance(Math.min(0.1, (now - last) / 1000));
  last = now;
  render();
  raf = sim.playing ? requestAnimationFrame(frame) : 0;
}
function kick() {
  render();
  if (!raf && sim.playing) {
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
}

playBtn.addEventListener('click', () => { if (sim.playing && sim.stopAt === null) sim.pause(); else sim.play(); kick(); });
$('#step').addEventListener('click', () => { sim.step(); kick(); });
$('#restart').addEventListener('click', () => { sim.t = 0; kick(); });
speedBtn.addEventListener('click', () => {
  sim.speed = SPEED_ORDER[(SPEED_ORDER.indexOf(sim.speed) + 1) % SPEED_ORDER.length];
  speedBtn.dataset.speed = sim.speed;
  speedBtn.title = `Speed: ${sim.speed}`;
});
$('#fit').addEventListener('click', () => scene.fit());
$('#reset').addEventListener('click', () => {
  for (const d of DEVICES) d.at = [...HOME[d.id]];
  localStorage.removeItem(STORE);
  scene.build(true);
  render();
});

document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea')) return;
  if (e.key === ' ' && !e.target.closest('button, [role="button"]')) { e.preventDefault(); playBtn.click(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); $('#step').click(); }
  else if (e.key === 'Escape') pick(null);
});
document.addEventListener('visibilitychange', () => { if (document.hidden && sim.playing) { sim.pause(); render(); } });

if (!matchMedia('(prefers-reduced-motion: reduce)').matches) sim.play();
kick();

// handy from the browser console: protocolWorld.sim.t = 40; protocolWorld.render()
window.protocolWorld = { sim, render, scene };
