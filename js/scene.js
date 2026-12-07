// Draws the isometric world in SVG: floor, links with direction arrows, devices, labels.
// Devices can be dragged; the picture is rebuilt around them. Each frame only the travelling
// waves on the live link and the "who is talking" arrow change.

import { iso, world, pt, box, floorCircle, UNIT } from './iso.js';
import { DEVICES, LINKS, PROTOCOLS, device } from './world.js';

const NS = 'http://www.w3.org/2000/svg';
const COS30 = Math.cos(Math.PI / 6);
const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};

/** How far a signal travels along the wire, in ticks (4 ticks = 1 bit). */
export const TRAVEL = 18;
const WAVE_H = 0.3;      // height of a "1" above its wire (world units): small, the wire stays visible
const LINE_GAP = 0.2;    // distance between parallel wires
const LIVE_GAP = 0.26;
const HEAD = 9;          // arrowhead length (px)

const centre = (d) => { const [x, y] = world(d.at); return [x, y, d.lift ?? 0]; };
const radius = (d) => (d.kind === 'cloud' ? 1.7 : Math.max(d.size[0], d.size[1]) * 0.72);

function linkGeometry(l) {
  const a = device(l.from);
  const b = device(l.to);
  const A = centre(a);
  const B = centre(b);
  const dx = B[0] - A[0];
  const dy = B[1] - A[1];
  const len = Math.max(1e-3, Math.hypot(dx, dy));
  const at = (u, off = 0, z = 0.02) => iso(
    A[0] + dx * u - (dy / len) * off,
    A[1] + dy * u + (dx / len) * off,
    A[2] + (B[2] - A[2]) * u + z,
  );
  return { A, B, len, at, u0: Math.min(0.45, radius(a) / len), u1: Math.max(0.55, 1 - radius(b) / len) };
}

// ---- tiny 2D geometry for keeping labels clear of everything
const inflate = (r, m) => ({ x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m });
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
function segHitsRect([x1, y1], [x2, y2], r) {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  for (const [p, q] of [[-dx, x1 - r.x], [dx, r.x + r.w - x1], [-dy, y1 - r.y], [dy, r.y + r.h - y1]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return true;
}

export class Scene {
  constructor(svg, { onPick, onMoved }) {
    this.svg = svg;
    this.onPick = onPick;
    this.onMoved = onMoved;
    this.selected = null;
    this.waves = new Map();
    this.heads = new Map();
    this.drag = null;
    this.build(true);
    this.listen();
    // text can only be measured once it is laid out: place the labels again when it is
    const again = () => { this.build(true); this.onMoved?.(false); };
    (document.fonts?.ready ?? Promise.resolve()).then(() => requestAnimationFrame(again));
  }

  build(fit) {
    const svg = this.svg;
    if (!this.defs) {
      this.defs = el('defs', {}, svg);
      const blur = el('filter', { id: 'soft', x: '-50%', y: '-50%', width: '200%', height: '200%' }, this.defs);
      el('feGaussianBlur', { stdDeviation: '5' }, blur);
      this.floor = el('g', { class: 'floor' }, svg);
      for (let col = -8; col <= 30; col += 1.3) {
        for (let row = -10; row <= 10; row += 1.3) {
          const p = iso(...world([col, row]), 0);
          el('circle', { cx: p[0].toFixed(1), cy: p[1].toFixed(1), r: 1.1, class: 'dot' }, this.floor);
        }
      }
    }
    this.root?.remove();
    this.root = el('g', {}, svg);
    this.waves.clear();
    this.heads.clear();
    const links = el('g', { class: 'links' }, this.root);
    this.waveLayer = el('g', { class: 'waves' }, this.root);
    const devices = el('g', { class: 'devices' }, this.root);
    this.labelLayer = el('g', { class: 'labels' }, this.root);

    this.segments = [];      // every line on screen, for label placement
    this.linkTags = [];
    for (const l of LINKS) this.drawLink(l, links);
    const depth = (d) => { const [x, y] = world(d.at); return x + y; };
    for (const d of [...DEVICES].sort((p, q) => depth(p) - depth(q))) this.drawDevice(d, devices);
    this.placeLabels();
    if (this.selected) this.select(this.selected);

    if (fit) this.fit();
  }

  fit() {
    const bb = this.root.getBBox();
    const pad = 48;
    this.svg.setAttribute('viewBox', `${bb.x - pad} ${bb.y - pad} ${bb.width + pad * 2} ${bb.height + pad * 2}`);
  }

  // ---------------------------------------------------------------- links
  drawLink(l, parent) {
    const p = PROTOCOLS[l.protocol];
    const g = el('g', { class: `link ${l.live ? 'live' : 'idle'} ${p.kind}`, 'data-id': l.id, tabindex: 0, role: 'button', 'aria-label': `${p.name} link` }, parent);
    g.style.setProperty('--c', p.color);
    const geo = linkGeometry(l);
    const wired = p.kind === 'wired';
    const z = wired ? 0.02 : 0.3;
    const line = (off, cls) => {
      const a = geo.at(geo.u0, off, z);
      const b = geo.at(geo.u1, off, z);
      el('path', { d: `M${pt(a)} L${pt(b)}`, class: cls }, g);
      this.segments.push([a, b]);
      return [a, b];
    };
    el('path', { d: `M${pt(geo.at(geo.u0, 0, z))} L${pt(geo.at(geo.u1, 0, z))}`, class: 'hit' }, g);

    const gap = l.live ? LIVE_GAP : LINE_GAP;
    let offs;
    if (wired) offs = l.lines.map((_, i) => (i - (l.lines.length - 1) / 2) * gap);
    else offs = l.duplex === 'full' ? [-0.12, 0.12] : [0];
    const drawn = offs.map((o) => line(o, wired ? 'wire' : 'air'));

    // direction: arrowheads at the receiving end(s)
    const head = ([a, b], atEnd, cls) => {
      const [from, tip] = atEnd ? [a, b] : [b, a];
      const dx = tip[0] - from[0];
      const dy = tip[1] - from[1];
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const w = HEAD * 0.55;
      const pts = [tip, [tip[0] - ux * HEAD + uy * w, tip[1] - uy * HEAD - ux * w], [tip[0] - ux * HEAD - uy * w, tip[1] - uy * HEAD + ux * w]];
      el('polygon', { points: pts.map(pt).join(' '), class: `head ${cls}` }, g);
    };
    const centreLine = [geo.at(geo.u0, 0, z), geo.at(geo.u1, 0, z)];
    if (l.duplex === 'simplex') head(centreLine, true, 'to-dest');
    else if (l.duplex === 'half') {
      head(centreLine, true, 'to-dest');
      head(centreLine, false, 'to-src');
    } else {
      head(drawn[0], true, 'to-dest');
      head(drawn[drawn.length - 1], false, 'to-src');
    }
    this.heads.set(l.id, g);

    if (!l.quiet) this.linkTags.push({ l, p, geo, z });
    g.addEventListener('click', (e) => this.onPick({ type: 'link', id: l.id }, e));
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.onPick({ type: 'link', id: l.id }, e); } });

    if (l.live) this.makeWave(l, geo, offs);
  }

  makeWave(l, geo, offs) {
    const g = el('g', { class: 'wave' }, this.waveLayer);
    g.style.setProperty('--c', PROTOCOLS[l.protocol].color);
    this.waves.set(l.id, {
      geo, offs,
      clock: el('path', { class: 'trace clock' }, g),
      fromSide: el('path', { class: 'trace from' }, g),
      toSide: el('path', { class: 'trace to' }, g),
    });
  }

  // ---------------------------------------------------------------- devices
  drawDevice(d, parent) {
    const [x, y, z] = centre(d);
    const [w, dp, h] = d.size;
    const g = el('g', { class: `device ${d.kind}`, 'data-id': d.id, tabindex: 0, role: 'button', 'aria-label': d.name }, parent);
    const faces = (b, cls) => {
      el('polygon', { points: b.left, class: `${cls} l` }, g);
      el('polygon', { points: b.right, class: `${cls} r` }, g);
      el('polygon', { points: b.top, class: `${cls} t` }, g);
    };
    if (d.kind !== 'cloud') el('polygon', { points: floorCircle(x + 0.15, y + 0.15, Math.max(w, dp) * 0.62, 0, 20), class: 'shadow', filter: 'url(#soft)' }, g);

    if (d.kind === 'mcu') {
      faces(box(x, y, w, dp, 0.14), 'board');
      faces(box(x, y, w * 0.6, dp * 0.6, 0.22, 0.14), 'chip');
      const s = w * 0.3;
      for (let i = -2; i <= 2; i++) {
        const o = i * s * 0.36;
        for (const [px, py] of [[x + s + 0.08, y + o], [x - s - 0.08, y + o], [x + o, y + s + 0.08], [x + o, y - s - 0.08]]) faces(box(px, py, 0.12, 0.12, 0.09, 0.14), 'pin');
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
      el('polygon', { points: floorCircle(x + w * 0.38, y + dp * 0.5 - 0.001, 0.05, h * 0.5, 8), class: 'led' }, g);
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
    g.addEventListener('pointerdown', (e) => this.startDrag(e, d));
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.onPick({ type: 'device', id: d.id }, e); } });
  }

  // ---------------------------------------------------------------- labels that never touch a line
  placeLabels() {
    const placed = [];
    const devBoxes = [];
    for (const g of this.root.querySelectorAll('.device')) {
      const b = g.getBBox();
      devBoxes.push({ id: g.dataset.id, r: { x: b.x, y: b.y, w: b.width, h: b.height } });
    }
    // how many things a label rectangle would touch (0 = perfectly clear)
    const hits = (r) => {
      const rr = inflate(r, 4);
      return this.segments.filter(([a, b]) => segHitsRect(a, b, rr)).length
        + devBoxes.filter((d) => overlap(inflate(r, 1), d.r)).length * 2
        + placed.filter((p) => overlap(inflate(r, 6), p)).length * 3;
    };
    const put = (text, cls, candidates, extra = {}) => {
      const t = el('text', { class: cls, 'text-anchor': 'middle', ...extra }, this.labelLayer);
      t.textContent = text;
      let best = candidates[0];
      let bestHits = Infinity;
      for (const c of candidates) {
        t.setAttribute('x', c[0].toFixed(1));
        t.setAttribute('y', c[1].toFixed(1));
        const b = t.getBBox();
        const h = hits({ x: b.x, y: b.y, w: b.width, h: b.height });
        if (h < bestHits) { best = c; bestHits = h; }
        if (h === 0) break;
      }
      t.setAttribute('x', best[0].toFixed(1));
      t.setAttribute('y', best[1].toFixed(1));
      const b = t.getBBox();
      placed.push({ x: b.x, y: b.y, w: b.width, h: b.height });
      return t;
    };

    for (const d of DEVICES) {
      const r = devBoxes.find((b) => b.id === d.id).r;
      const cx = r.x + r.w / 2;
      const half = d.tag.length * 3.8;
      const t = put(d.tag, 'label', [
        [cx, r.y + r.h + 14], [r.x + r.w + 6 + half, r.y + r.h / 2 + 4], [r.x - 6 - half, r.y + r.h / 2 + 4],
        [cx, r.y - 6], [cx + 34, r.y + r.h + 14], [cx - 34, r.y + r.h + 14], [cx, r.y + r.h + 30],
      ], { 'data-id': d.id });
      t.addEventListener('pointerdown', (e) => this.startDrag(e, d));
    }
    for (const { l, p, geo, z } of this.linkTags) {
      const cands = [];
      for (const u of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74]) {
        const k = geo.u0 + (geo.u1 - geo.u0) * u;
        const a = geo.at(k, 0, z);
        const b = geo.at(k + 0.01, 0, z);
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const n = Math.hypot(dx, dy) || 1;
        for (const dist of [16, 26, 38]) for (const s of [1, -1]) cands.push([a[0] - (dy / n) * dist * s, a[1] + (dx / n) * dist * s + 4]);
      }
      const t = put(p.name, 'link-tag', cands, { 'data-id': l.id });
      t.style.setProperty('--c', p.color);
      t.addEventListener('click', (e) => this.onPick({ type: 'link', id: l.id }, e));
    }
  }

  // ---------------------------------------------------------------- dragging
  toLayout(e) {
    const m = this.svg.getScreenCTM().inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return [p.x / (COS30 * UNIT), p.y / UNIT];
  }

  startDrag(e, d) {
    if (e.button !== 0) return;
    e.preventDefault();
    try { this.svg.setPointerCapture(e.pointerId); } catch { /* synthetic events have no real pointer */ }
    this.drag = { d, start: [e.clientX, e.clientY], grab: this.toLayout(e), at0: [...d.at], moved: false };
  }

  listen() {
    let pending = false;
    this.svg.addEventListener('pointermove', (e) => {
      const g = this.drag;
      if (!g) return;
      if (!g.moved && Math.hypot(e.clientX - g.start[0], e.clientY - g.start[1]) < 4) return;
      g.moved = true;
      this.svg.classList.add('dragging');
      const p = this.toLayout(e);
      g.d.at = [g.at0[0] + p[0] - g.grab[0], g.at0[1] + p[1] - g.grab[1]];
      if (!pending) {
        pending = true;
        requestAnimationFrame(() => { pending = false; this.build(false); this.onMoved?.(false); });
      }
    });
    const end = (e) => {
      const g = this.drag;
      if (!g) return;
      this.drag = null;
      this.svg.classList.remove('dragging');
      if (g.moved) this.onMoved?.(true);
      else this.onPick({ type: 'device', id: g.d.id }, e);
    };
    this.svg.addEventListener('pointerup', end);
    this.svg.addEventListener('pointercancel', end);
  }

  select(sel) {
    this.selected = sel;
    for (const e of this.svg.querySelectorAll('.selected')) e.classList.remove('selected');
    if (!sel) return;
    for (const e of this.svg.querySelectorAll(`[data-id="${sel.id}"]`)) e.classList.add('selected');
  }

  /** Screen rectangle of a device or link, to open the inspector next to it. */
  rectOf(sel) {
    const e = this.root.querySelector(`.${sel.type === 'device' ? 'device' : 'link'}[data-id="${sel.id}"]`);
    return e?.getBoundingClientRect();
  }

  // ---------------------------------------------------------------- live signals
  /**
   * Draw the signals on a live link at time T (ticks). Each tick leaves the side that is
   * talking and travels to the other side; SCL always comes from the controller.
   * `talking` ('from' | 'to' | '') lights the arrow of the current direction.
   */
  drawWave(linkId, tl, T, talking) {
    const w = this.waves.get(linkId);
    if (!w) return;
    const { geo, offs } = w;
    const point = (fromStart, f, off, level) => {
      const u = fromStart ? geo.u0 + f * (geo.u1 - geo.u0) : geo.u1 - f * (geo.u1 - geo.u0);
      return geo.at(u, off, 0.03 + level * WAVE_H);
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
    w.clock.setAttribute('d', path(0, true, (t) => t.scl, (t) => t.talker !== null));
    w.fromSide.setAttribute('d', path(1, true, (t) => t.sda, (t) => t.talker === 'mcu'));
    w.toSide.setAttribute('d', path(1, false, (t) => t.sda, (t) => t.talker === 'sensor'));
    const g = this.heads.get(linkId);
    if (g && g.dataset.talking !== talking) g.dataset.talking = talking;
  }
}
