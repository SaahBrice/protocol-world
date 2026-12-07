// Wires everything together: scene, playback, panel, controls. Animates only while playing,
// and pauses when the tab is hidden, so the laptop stays cool.

import { Scene } from './scene.js';
import { Sim } from './sim.js';
import { Panel } from './panel.js';
import { registerRead } from './protocols/i2c.js';

const sim = new Sim((opts) => registerRead({ address: 0x48, register: 0x00, data: [0x19, 0x60], ...opts }));
const $ = (s) => document.querySelector(s);

let selection = null;
const pick = (sel) => {
  selection = sel;
  scene.select(sel);
  panel.open(sel);
  document.body.classList.toggle('panel-open', !!sel);
};

const scene = new Scene($('#world'), pick);
const panel = new Panel($('#panel'), {
  onPick: pick,
  getSim: () => sim,
  onOption: (opts) => {
    Object.assign(sim.options, opts);
    sim.reset();
    panel.open(selection);
    render();
  },
});

const playBtn = $('#play');
const nowText = $('#now-text');
const count = $('#count');
let lastIdx = -2;

function render() {
  scene.drawWave('i2c', sim.tl, sim.t);
  panel.update();
  const { idx, step } = sim.current();
  if (idx !== lastIdx) {
    lastIdx = idx;
    nowText.textContent = step ? step.text : 'Bus idle. Click any wire or device to look inside.';
    count.textContent = step ? `I2C · step ${idx + 1} of ${sim.tl.steps.length}` : 'I2C · idle';
  }
  playBtn.setAttribute('aria-pressed', String(sim.playing && sim.stopAt === null));
  playBtn.querySelector('span').textContent = sim.playing && sim.stopAt === null ? 'Pause' : 'Play';
}

let raf = 0;
let last = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  sim.advance(dt);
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
for (const b of document.querySelectorAll('[data-speed]')) {
  b.addEventListener('click', () => {
    sim.speed = b.dataset.speed;
    for (const o of document.querySelectorAll('[data-speed]')) o.setAttribute('aria-pressed', String(o === b));
  });
}
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, button, [role="button"]') && e.key !== 'ArrowRight') return;
  if (e.key === ' ') { e.preventDefault(); playBtn.click(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); $('#step').click(); }
  else if (e.key === 'Escape') pick(null);
});
document.addEventListener('visibilitychange', () => { if (document.hidden && sim.playing) { sim.pause(); render(); } });

// start moving straight away, unless the visitor asked for less motion
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) sim.play();
kick();
