// Wires everything together: scene, playback, inspector, toolbar. Animates only while playing,
// pauses when the tab is hidden, and remembers where you dragged the devices.

import { Scene } from './scene.js';
import { Sim } from './sim.js';
import { Inspector } from './inspector.js';
import { SPECS } from './protocols/index.js';
import { DEVICES, HOME } from './world.js';

const $ = (s) => document.querySelector(s);
const STORE = 'protocol-world.layout';

// where the devices were left last time
try {
  const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}');
  for (const d of DEVICES) if (Array.isArray(saved[d.id])) d.at = saved[d.id];
} catch { /* a broken save just means the default layout */ }
const saveLayout = () => localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(DEVICES.map((d) => [d.id, d.at]))));

// one playback per live link; they all play together
const sims = new Map(Object.entries(SPECS).map(([id, spec]) => {
  const sim = new Sim(spec.make);
  sim.scenario = 'ok';
  sim.options = { ...spec.scenarios[0].options };
  sim.reset();
  return [id, sim];
}));
const all = () => [...sims.values()];
const anyPlaying = () => all().some((s) => s.playing);
/** The link that Step and Restart act on: the one being inspected, else I2C. */
const focus = () => sims.get(scene.selected?.type === 'link' && sims.has(scene.selected.id) ? scene.selected.id : 'i2c');

const pick = (sel) => {
  scene.select(sel);
  inspector.open(sel, sel ? scene.rectOf(sel) : null);
};

const scene = new Scene($('#world'), {
  onPick: pick,
  onMoved: (done) => { render(); if (done) saveLayout(); },
});

const inspector = new Inspector($('#inspector'), {
  getSim: (id) => sims.get(id),
  onClose: () => pick(null),
  onPick: pick,
  onScenario: (linkId, id) => {
    const sim = sims.get(linkId);
    sim.scenario = id;
    sim.options = { ...SPECS[linkId].scenarios.find((s) => s.id === id).options };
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
  for (const [id, sim] of sims) {
    const { step } = sim.current();
    const live = sim.t < sim.tl.duration && step && step.t1 > sim.t - 2;
    const talking = live ? (step.by === 'mcu' ? 'from' : 'to') : '';
    if (SPECS[id].radio) scene.drawPackets(id, sim.tl, sim.t);
    else scene.drawWave(id, sim.tl, sim.t, SPECS[id].signals(sim.tl, talking));
  }
  inspector.update();
  const playing = all().some((s) => s.playing && s.stopAt === null);
  playBtn.setAttribute('aria-pressed', String(playing));
  playBtn.title = playing ? 'Pause (space)' : 'Play (space)';
}

let raf = 0;
let last = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  for (const s of all()) s.advance(dt);
  last = now;
  render();
  raf = anyPlaying() ? requestAnimationFrame(frame) : 0;
}
function kick() {
  render();
  if (!raf && anyPlaying()) {
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
}

playBtn.addEventListener('click', () => {
  const playing = all().some((s) => s.playing && s.stopAt === null);
  for (const s of all()) if (playing) s.pause(); else s.play();
  kick();
});
$('#step').addEventListener('click', () => { for (const s of all()) s.pause(); focus().step(); kick(); });
$('#restart').addEventListener('click', () => { focus().t = 0; kick(); });
speedBtn.addEventListener('click', () => {
  const next = SPEED_ORDER[(SPEED_ORDER.indexOf(focus().speed) + 1) % SPEED_ORDER.length];
  for (const s of all()) s.speed = next;
  speedBtn.dataset.speed = next;
  speedBtn.title = `Speed: ${next}`;
});
$('#fit').addEventListener('click', () => scene.fit());
$('#zoom-in').addEventListener('click', () => scene.zoom(1.25));
$('#zoom-out').addEventListener('click', () => scene.zoom(0.8));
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
  else if (e.key === '+' || e.key === '=') scene.zoom(1.25);
  else if (e.key === '-') scene.zoom(0.8);
  else if (e.key === '0') scene.fit();
});
document.addEventListener('visibilitychange', () => { if (document.hidden && anyPlaying()) { for (const s of all()) s.pause(); render(); } });

if (!matchMedia('(prefers-reduced-motion: reduce)').matches) for (const s of all()) s.play();
kick();

// handy from the browser console: protocolWorld.sims.get('spi').t = 40; protocolWorld.render()
window.protocolWorld = { sims, render, scene };
