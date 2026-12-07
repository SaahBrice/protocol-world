// Draws the isometric world in SVG: floor, links, devices, labels. The static picture is built
// once; each frame only the travelling waves on the live link are updated.

import { iso, world, pt, box, floorCircle, UNIT } from './iso.js';
import { DEVICES, LINKS, PROTOCOLS, device } from './world.js';

const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};

/** How far a signal travels along the wire, in ticks (4 ticks = 1 bit). */
export const TRAVEL = 18;
const WAVE_H = 0.95;     // height of a "1" above the wire (world units)
const LINE_GAP = 0.2;
const LIVE_GAP = 0.42;  // the live link's wires sit further apart so both waves read    // distance between parallel wires
const INK = '#1C2430';

function centre(d) {
  const [x, y] = world(d.at);
  return [x, y, d.lift ?? 0];
}

function radius(d) {
  return d.kind === 'cloud' ? 0.4 : Math.max(d.size[0], d.size[1]) * 0.62;
}

/** Geometry of a link: endpoints on the floor, visible span, sideways direction for parallel wires. */
function linkGeometry(l) {
  const a = device(l.from);
  const b = device(l.to);
  const A = centre(a);
  const B = centre(b);
  const dx = B[0] - A[0];
  const dy = B[1] - A[1];
  const len = Math.hypot(dx, dy);
  const side = [-dy / len, dx / len];
  return { A, B, len, side, u0: radius(a) / len, u1: 1 - radius(b) / len };
}

export class Scene {
  constructor(svg, onPick) {
    this.svg = svg;
    this.onPick = onPick;
    this.selected = null;
    this.waves = new Map();
    this.build();
  }

  build() {
    const svg = this.svg;
    svg.textContent = '';
    const defs = el('defs', {}, svg);
    const shadow = el('filter', { id: 'soft', x: '-50%', y: '-50%', width: '200%', height: '200%' }, defs);
    el('feGaussianBlur', { stdDeviation: '6' }, shadow);

    this.root = el('g', {}, svg);
    const floor = el('g', { class: 'floor' }, this.root);
    const links = el('g', { class: 'links' }, this.root);
    this.waveLayer = el('g', { class: 'waves' }, this.root);
    const devices = el('g', { class: 'devices' }, this.root);
    const labels = el('g', { class: 'labels' }, this.root);

    // a faint dotted floor, like grid paper seen at an angle
    for (let col = -2; col <= 23; col += 1.3) {
      for (let row = -6; row <= 6; row += 1.3) {
        const [x, y] = world([col, row]);
        const p = iso(x, y, 0);
        el('circle', { cx: p[0].toFixed(1), cy: p[1].toFixed(1), r: 1.1, class: 'dot' }, floor);
      }
    }

    for (const l of LINKS) this.drawLink(l, links);
    const order = [...DEVICES].sort((p, q) => world(p.at)[0] + world(p.at)[1] - (world(q.at)[0] + world(q.at)[1]));
    for (const d of order) this.drawDevice(d, devices, labels);

    // frame the picture
    const bb = this.root.getBBox();
    const pad = 40;
    svg.setAttribute('viewBox', `${bb.x - pad} ${bb.y - pad} ${bb.width + pad * 2} ${bb.height + pad * 2}`);
  }

  drawLink(l, parent) {
    const p = PROTOCOLS[l.protocol];
    const g = el('g', { class: `link ${l.live ? 'live' : 'idle'} ${p.kind}`, 'data-id': l.id, tabindex: 0, role: 'button', 'aria-label': `${p.name} link` }, parent);
    g.style.setProperty('--c', p.color);
    const geo = linkGeometry(l);
    const at = (u, off = 0, z = 0.02) => {
      const x = geo.A[0] + (geo.B[0] - geo.A[0]) * u + geo.side[0] * off;
      const y = geo.A[1] + (geo.B[1] - geo.A[1]) * u + geo.side[1] * off;
      const zz = geo.A[2] + (geo.B[2] - geo.A[2]) * u + z;
      return iso(x, y, zz);
    };
    // wide invisible stroke: easy to click
    el('path', { d: `M${pt(at(geo.u0))} L${pt(at(geo.u1))}`, class: 'hit' }, g);
    if (p.kind === 'wired') {
      const n = l.lines.length;
      l.lines.forEach((name, i) => {
        const off = (i - (n - 1) / 2) * (l.live ? LIVE_GAP : LINE_GAP);
        el('path', { d: `M${pt(at(geo.u0, off))} L${pt(at(geo.u1, off))}`, class: 'wire' }, g);
      });
    } else {
      el('path', { d: `M${pt(at(geo.u0, 0, 0.3))} L${pt(at(geo.u1, 0, 0.3))}`, class: 'air' }, g);
    }
    // protocol name on the link
    const mid = at(p.kind === 'internet' ? 0.36 : 0.5, 0, p.kind === 'wired' ? 0.02 : 0.3);
    const tag = el('g', { class: 'link-tag', transform: `translate(${pt(mid)})` }, g);
    if (l.quiet) tag.setAttribute('display', 'none');
    const text = el('text', { y: -10, 'text-anchor': 'middle' }, tag);
    text.textContent = p.name;
    g.addEventListener('click', () => this.onPick({ type: 'link', id: l.id }));
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.onPick({ type: 'link', id: l.id }); } });

    if (l.live) this.makeWave(l, geo, at);
  }

  makeWave(l, geo, at) {
    const p = PROTOCOLS[l.protocol];
    const g = el('g', { class: 'wave' }, this.waveLayer);
    g.style.setProperty('--c', p.color);
    const n = l.lines.length;
    const offs = l.lines.map((_, i) => (i - (n - 1) / 2) * LIVE_GAP);
    const wave = {
      geo, at, offs,
      clock: el('path', { class: 'trace clock' }, g),
      fromSide: el('path', { class: 'trace from' }, g),
      toSide: el('path', { class: 'trace to' }, g),
      bits: Array.from({ length: 10 }, () => el('text', { class: 'bit', 'text-anchor': 'middle' }, g)),
    };
    // wire names at the MCU end
    l.lines.forEach((name, i) => {
      const q = at(geo.u1 - 0.02, offs[i]);
      const t = el('text', { x: q[0] + 8, y: q[1] + 4, class: 'wire-name', 'text-anchor': 'start' }, this.waveLayer);
      t.textContent = name;
    });
    this.waves.set(l.id, wave);
  }

  drawDevice(d, parent, labels) {
    const [x, y, z] = centre(d);
    const [w, dp, h] = d.size;
    const g = el('g', { class: `device ${d.kind}`, 'data-id': d.id, tabindex: 0, role: 'button', 'aria-label': d.name }, parent);
    const faces = (b, cls) => {
      el('polygon', { points: b.left, class: `${cls} l` }, g);
      el('polygon', { points: b.right, class: `${cls} r` }, g);
      el('polygon', { points: b.top, class: `${cls} t` }, g);
    };
    // soft contact shadow (the cloud floats: its shadow is drawn below)
    if (d.kind !== 'cloud') el('polygon', { points: floorCircle(x + 0.15, y + 0.15, Math.max(w, dp) * 0.62, 0, 20), class: 'shadow', filter: 'url(#soft)' }, g);

    if (d.kind === 'mcu') {
      faces(box(x, y, w, dp, 0.14), 'board');
      faces(box(x, y, w * 0.6, dp * 0.6, 0.22, 0.14), 'chip');
      // pins along the chip's four sides
      const s = w * 0.3;
      for (let i = -2; i <= 2; i++) {
        const o = i * s * 0.36;
        for (const [px, py] of [[x + s + 0.08, y + o], [x - s - 0.08, y + o], [x + o, y + s + 0.08], [x + o, y - s - 0.08]]) {
          faces(box(px, py, 0.12, 0.12, 0.09, 0.14), 'pin');
        }
      }
      el('polygon', { points: floorCircle(x - s * 0.55, y - s * 0.55, 0.07, 0.37, 10), class: 'dot1' }, g);
    } else if (d.kind === 'sensor') {
      faces(box(x, y, w, dp, h), 'body');
      el('polygon', { points: floorCircle(x, y, w * 0.22, h + 0.001), class: 'eye' }, g);
    } else if (d.kind === 'router') {
      faces(box(x, y, w, dp, h), 'body');
      for (const ax of [x - w * 0.32, x + w * 0.32]) {
        const a = iso(ax, y - dp * 0.3, h);
        const b = iso(ax, y - dp * 0.3, h + 1.1);
        el('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: 'antenna' }, g);
      }
      for (let i = 0; i < 3; i++) el('polygon', { points: floorCircle(x + w * 0.38, y + dp * 0.5 - 0.001, 0.05, h * 0.5 - i * 0.0, 8), class: 'led' }, g);
    } else if (d.kind === 'gateway') {
      faces(box(x, y, w, dp, h), 'body');
      const a = iso(x, y, h);
      const b = iso(x, y, h + 1.4);
      el('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: 'antenna thick' }, g);
    } else if (d.kind === 'phone') {
      faces(box(x, y, w, dp, h), 'body');
      faces(box(x, y, w * 0.82, dp * 0.86, 0.01, h), 'screen');
    } else if (d.kind === 'cloud') {
      el('polygon', { points: floorCircle(x, y, 0.9, 0, 24), class: 'shadow faint', filter: 'url(#soft)' }, g);
      const c = iso(x, y, z);
      const puffs = [[-34, 6, 22], [-12, -8, 28], [16, -4, 26], [36, 8, 20], [0, 12, 26]];
      for (const [dx, dy, r] of puffs) el('circle', { cx: c[0] + dx, cy: c[1] + dy, r, class: 'puff' }, g);
      el('rect', { x: c[0] - 52, y: c[1] + 6, width: 104, height: 26, rx: 13, class: 'puff' }, g);
      for (const [dx, dy, r] of puffs) el('circle', { cx: c[0] + dx, cy: c[1] + dy, r: r - 2, class: 'puff-in' }, g);
      el('rect', { x: c[0] - 50, y: c[1] + 8, width: 100, height: 22, rx: 11, class: 'puff-in' }, g);
    }

    // label under the device's front corner
    const front = d.kind === 'cloud' ? iso(x, y, z) : iso(x + w / 2, y + dp / 2, 0);
    const ly = d.kind === 'cloud' ? front[1] + 56 : front[1] + 20;
    const t = el('text', { x: front[0], y: ly, class: 'label', 'text-anchor': 'middle', 'data-id': d.id }, labels);
    t.textContent = d.tag;

    const pick = () => this.onPick({ type: 'device', id: d.id });
    g.addEventListener('click', pick);
    t.addEventListener('click', pick);
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
  }

  select(sel) {
    this.selected = sel;
    for (const e of this.svg.querySelectorAll('.selected')) e.classList.remove('selected');
    if (!sel) return;
    for (const e of this.svg.querySelectorAll(`[data-id="${sel.id}"]`)) e.classList.add('selected');
  }

  /**
   * Draw the signals on a live link at time T (ticks). Each tick of the timeline leaves the
   * side that is talking and travels along the wire, so you see who is speaking.
   */
  drawWave(linkId, tl, T) {
    const w = this.waves.get(linkId);
    if (!w) return;
    const { geo, at, offs } = w;
    const point = (fromStart, f, off, level) => {
      const u = fromStart ? geo.u0 + f * (geo.u1 - geo.u0) : geo.u1 - f * (geo.u1 - geo.u0);
      return at(u, off, 0.03 + level * WAVE_H);
    };
    const path = (lineIdx, fromStart, levelOf, use) => {
      const segs = [];
      const k0 = Math.max(0, Math.floor(T - TRAVEL) - 1);
      const k1 = Math.min(tl.ticks.length - 1, Math.floor(T));
      for (let k = k0; k <= k1; k++) {
        const tk = tl.ticks[k];
        if (!use(tk)) continue;
        const a = Math.max(0, (T - k - 1) / TRAVEL);
        const b = Math.min(1, (T - k) / TRAVEL);
        if (b > a) segs.push([a, b, levelOf(tk)]);
      }
      segs.sort((p, q) => p[0] - q[0]);
      let d = '';
      let end = -1;
      for (const [a, b, l] of segs) {
        d += (Math.abs(a - end) < 1e-6 ? ' L' : ' M') + pt(point(fromStart, a, offs[lineIdx], l));
        d += ' L' + pt(point(fromStart, b, offs[lineIdx], l));
        end = b;
      }
      return d.trim();
    };
    // SCL always comes from the controller; SDA from whoever is talking
    w.clock.setAttribute('d', path(0, true, (t) => t.scl, (t) => t.talker !== null));
    w.fromSide.setAttribute('d', path(1, true, (t) => t.sda, (t) => t.talker === 'mcu'));
    w.toSide.setAttribute('d', path(1, false, (t) => t.sda, (t) => t.talker === 'sensor'));

    // each bit's value rides above its own pulse
    let n = 0;
    for (const s of tl.steps) {
      if (n >= w.bits.length) break;
      const mid = s.kind === 'start' || s.kind === 'stop' ? (s.t0 + s.t1) / 2 : s.t0 + 2.5;
      const f = (T - mid) / TRAVEL;
      if (f < 0 || f > 1) continue;
      const field = tl.fields[s.field];
      const fromStart = field.by === 'mcu';
      const q = point(fromStart, f, offs[1], 1);
      const t = w.bits[n++];
      t.setAttribute('x', q[0].toFixed(1));
      t.setAttribute('y', (q[1] - 7).toFixed(1));
      t.setAttribute('class', `bit ${fromStart ? 'from' : 'to'} ${s.kind}`);
      t.textContent = s.kind === 'start' || s.kind === 'stop' ? field.name : String(s.value);
    }
    for (; n < w.bits.length; n++) w.bits[n].textContent = '';
  }
}

export { UNIT, INK };
