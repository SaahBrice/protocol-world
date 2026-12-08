// The device icon set: isometric artwork defined once as SVG <symbol>s and placed with <use>.
// Each icon is drawn around its footprint centre (0, 0) on the floor. `reach` is how far (px)
// a link stops short of the icon's centre, so arrows end at the device's edge.

const C30 = Math.cos(Math.PI / 6);
const U = 14; // icon pixels per unit
const P = (x, y, z = 0) => [(x - y) * C30 * U, ((x + y) * 0.5 - z) * U];
const pts = (list) => list.map((p) => p.map((v) => v.toFixed(2)).join(',')).join(' ');
const poly = (list, fill, stroke = 'none', sw = 0.7) => `<polygon points="${pts(list)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"/>`;

/** Visible faces of a box: top, left (+y side), right (+x side). */
function box(cx, cy, w, d, h, z0, [top, left, right], stroke = 'none') {
  const [x0, x1, y0, y1, zb, zt] = [cx - w / 2, cx + w / 2, cy - d / 2, cy + d / 2, z0, z0 + h];
  return poly([P(x0, y1, zb), P(x1, y1, zb), P(x1, y1, zt), P(x0, y1, zt)], left, stroke)
    + poly([P(x1, y0, zb), P(x1, y1, zb), P(x1, y1, zt), P(x1, y0, zt)], right, stroke)
    + poly([P(x0, y0, zt), P(x1, y0, zt), P(x1, y1, zt), P(x0, y1, zt)], top, stroke);
}

function ellipse(cx, cy, z, r, fill, stroke = 'none') {
  const list = [];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    list.push(P(cx + Math.cos(a) * r, cy + Math.sin(a) * r, z));
  }
  return poly(list, fill, stroke);
}

const shadow = (w, d) => `<ellipse cx="0" cy="${(U * 0.25).toFixed(1)}" rx="${((w + d) * C30 * U * 0.55).toFixed(1)}" ry="${((w + d) * U * 0.3).toFixed(1)}" fill="rgba(28,36,48,0.06)"/>`;

// palette
const BOARD = ['#33455f', '#26344a', '#1d283a'];
const BREAKOUT = ['#3f5c8a', '#2f4870', '#263c5e'];
const CHIP = ['#1b222c', '#12171e', '#0c1015'];
const METAL = ['#e4e8ee', '#c3cad3', '#a9b2bd'];
const GOLD = '#d9b44a';
const SHELL = ['#f6f8fa', '#dde2e8', '#c6cdd6'];
const EDGE = '#9aa5b2';

/** Header strip with gold pin tips along x at row y. */
function header(cx, y, len, n, z) {
  let s = box(cx, y, len, 0.28, 0.2, z, ['#20262f', '#14191f', '#0f1318']);
  for (let i = 0; i < n; i++) {
    const x = cx - len / 2 + (i + 0.5) * (len / n);
    s += poly([P(x - 0.06, y - 0.06, z + 0.2), P(x + 0.06, y - 0.06, z + 0.2), P(x + 0.06, y + 0.06, z + 0.2), P(x - 0.06, y + 0.06, z + 0.2)], GOLD);
  }
  return s;
}

/** A QFP chip with silver legs on all four sides. */
function qfp(cx, cy, s, z) {
  let out = '';
  const legs = 6;
  for (let i = 0; i < legs; i++) {
    const o = -s / 2 + (i + 0.5) * (s / legs);
    out += box(cx + o, cy + s / 2 + 0.07, 0.07, 0.14, 0.04, z, METAL);
    out += box(cx + s / 2 + 0.07, cy + o, 0.14, 0.07, 0.04, z, METAL);
  }
  out += box(cx, cy, s, s, 0.14, z, CHIP);
  out += ellipse(cx - s * 0.3, cy - s * 0.3, z + 0.141, 0.06, '#3a4452');
  return out;
}

/** A round white badge with a symbol, floating above the device (screen space). */
function badge(x, y, glyph) {
  return `<g transform="translate(${x.toFixed(1)},${y.toFixed(1)})"><circle r="10" fill="#fff" stroke="#c5cdd6" stroke-width="1"/>`
    + `<g fill="none" stroke="#1c2430" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${glyph}</g></g>`;
}
const GLYPH = {
  thermo: '<path d="M0-5.5v6.3"/><circle cx="0" cy="3" r="2.6" fill="#e03131" stroke="#1c2430"/><path d="M-2.2-5.5a2.2 2.2 0 0 1 4.4 0v6"/>',
  axes: '<path d="M0 0V-6M0 0l5.2 3M0 0l-5.2 3"/><path d="M-1.6-4.4L0-6l1.6 1.6"/>',
  pin: '<path d="M0 6s-4.2-4.3-4.2-7.4a4.2 4.2 0 0 1 8.4 0C4.2 1.7 0 6 0 6z"/><circle cx="0" cy="-1.5" r="1.4"/>',
  drop: '<path d="M0-6C-1.5-3.6-4 -0.8-4 1.6a4 4 0 0 0 8 0C4-0.8 1.5-3.6 0-6z" fill="#74c0fc"/>',
  sun: '<circle cx="0" cy="0" r="2.4" fill="#fcc419"/><path d="M0-6v1.6M0 4.4V6M-6 0h1.6M4.4 0H6M-4.2-4.2l1.1 1.1M3.1 3.1l1.1 1.1M-4.2 4.2l1.1-1.1M3.1-3.1l1.1-1.1"/>',
  gauge: '<path d="M-5 2.5a5 5 0 1 1 10 0"/><path d="M0 2.5L2.6-2" stroke="#e03131"/><circle cx="0" cy="2.5" r="0.9" fill="#1c2430"/>',
};

function mcu() {
  const w = 4.2;
  const d = 2.6;
  return shadow(w, d)
    + box(0, 0, w, d, 0.16, 0, BOARD, '#141b26')
    + header(0.1, -1.05, 3.6, 10, 0.16)
    + header(0.1, 1.05, 3.6, 10, 0.16)
    + box(-1.85, 0, 0.55, 0.8, 0.3, 0.16, METAL, '#8d97a3')               // USB port
    + box(-1.85 + 0.28, 0, 0.02, 0.5, 0.16, 0.22, ['#2b333d', '#2b333d', '#2b333d'])
    + qfp(0.35, 0, 1.15, 0.16)
    + box(1.55, -0.45, 0.35, 0.18, 0.12, 0.16, METAL)                       // crystal
    + ellipse(1.6, 0.5, 0.17, 0.11, '#40c057', '#2b8a3e')                   // LED
    + box(-0.95, 0.45, 0.3, 0.22, 0.1, 0.16, ['#e8d9b0', '#cdbd92', '#b8a87e']); // a few passives
}

function breakout(glyph, chip) {
  const w = 1.9;
  const d = 1.5;
  const b = P(0, 0, 1.9);   // badge floats straight above the board
  return shadow(w, d)
    + box(0, 0, w, d, 0.13, 0, BREAKOUT, '#1e3150')
    + header(0, 0.5, 1.5, 4, 0.13)
    + chip
    + badge(b[0], b[1], glyph);
}

const temp = () => breakout(GLYPH.thermo, box(-0.25, -0.2, 0.42, 0.36, 0.1, 0.13, CHIP) + box(0.45, -0.25, 0.22, 0.16, 0.08, 0.13, ['#e8d9b0', '#cdbd92', '#b8a87e']));
const imu = () => breakout(GLYPH.axes, qfp(0, -0.2, 0.62, 0.13));
const humidity = () => breakout(GLYPH.drop, box(-0.2, -0.2, 0.4, 0.4, 0.1, 0.13, ['#e9edf2', '#c3cad3', '#a9b2bd']) + box(0.45, -0.25, 0.22, 0.16, 0.08, 0.13, ['#e8d9b0', '#cdbd92', '#b8a87e']));
const light = () => breakout(GLYPH.sun, box(0, -0.2, 0.5, 0.5, 0.1, 0.13, CHIP) + box(0, -0.2, 0.26, 0.26, 0.01, 0.23, ['#f1e7c2', '#f1e7c2', '#f1e7c2']));
const pressure = () => breakout(GLYPH.gauge, box(-0.1, -0.2, 0.5, 0.5, 0.18, 0.13, METAL, '#8d97a3') + ellipse(-0.1, -0.2, 0.32, 0.06, '#2b333d'));

/** A colour pixel display (TFT, 320x240) on its module: a big screen showing a picture. */
function display() {
  const w = 4.8;
  const d = 3.5;
  const z = 0.13;
  const zs = z + 0.12;
  // picture area on the screen, in image coordinates u (left→right) and v (top→bottom), 0..1
  const [x0, x1, y0, y1] = [-2.05, 1.95, -1.55, 1.0];
  const at = (u, v, dz = 0) => P(x0 + u * (x1 - x0), y0 + v * (y1 - y0), zs + dz);
  const shape = (uv, fill, dz) => `<polygon points="${pts(uv.map(([u, v]) => at(u, v, dz)))}" fill="${fill}"/>`;
  const band = (v0, v1, fill, dz) => shape([[0, v0], [1, v0], [1, v1], [0, v1]], fill, dz);
  const sun = [];
  for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; sun.push([0.7 + Math.cos(a) * 0.08, 0.36 + Math.sin(a) * 0.11]); }
  let grid = '';
  for (let i = 1; i < 16; i++) { const [p, q] = [at(i / 16, 0, 0.006), at(i / 16, 1, 0.006)]; grid += `<line x1="${p[0].toFixed(1)}" y1="${p[1].toFixed(1)}" x2="${q[0].toFixed(1)}" y2="${q[1].toFixed(1)}"/>`; }
  for (let j = 1; j < 12; j++) { const [p, q] = [at(0, j / 12, 0.006), at(1, j / 12, 0.006)]; grid += `<line x1="${p[0].toFixed(1)}" y1="${p[1].toFixed(1)}" x2="${q[0].toFixed(1)}" y2="${q[1].toFixed(1)}"/>`; }
  return '<g transform="scale(1.2)">' + shadow(w, d)
    + box(0, 0, w, d, z, 0, BREAKOUT, '#1e3150')
    + header(-0.1, 1.5, 2.8, 10, z)
    + box(-0.05, -0.27, 4.3, 2.85, 0.12, z, ['#10151c', '#0c1015', '#080b0f'])
    + band(0, 0.22, '#2b3f8c', 0.001) + band(0.22, 0.42, '#5a63b8', 0.001) + band(0.42, 0.58, '#e8778a', 0.001) + band(0.58, 0.66, '#f7b267', 0.001)
    + shape(sun, '#ffe066', 0.002)
    + shape([[0, 0.66], [0.18, 0.4], [0.33, 0.58], [0.5, 0.3], [0.72, 0.62], [0.86, 0.48], [1, 0.62], [1, 0.75], [0, 0.75]], '#3b3561', 0.003)
    + shape([[0, 0.75], [1, 0.75], [1, 1], [0, 1]], '#2b6f6a', 0.003)
    + shape([[0.12, 0.82], [0.6, 0.82], [0.66, 0.88], [0.08, 0.88]], '#7cc6c0', 0.004)
    + `<g stroke="rgba(0,0,0,0.08)" stroke-width="0.4">${grid}</g>`
    + poly([at(0, 0, 0.007), at(0.35, 0, 0.007), at(0, 0.45, 0.007)], 'rgba(255,255,255,0.1)') + '</g>';
}

/** A junction on a shared bus: where a device taps onto the wires. */
const node = () => '<circle r="9" fill="transparent"/>';

function gps() {
  const w = 2.1;
  const d = 2.1;
  const b = P(0, 0, 2.2);
  return shadow(w, d)
    + box(0, 0, w, d, 0.13, 0, BREAKOUT, '#1e3150')
    + header(0, 0.78, 1.6, 5, 0.13)
    + box(-0.05, -0.2, 1.3, 1.3, 0.28, 0.13, ['#ece2c8', '#d4c7a5', '#bfb08b'], '#a8987a')   // ceramic patch antenna
    + box(-0.05, -0.2, 0.7, 0.7, 0.01, 0.41, ['#d4d9e0', '#d4d9e0', '#d4d9e0'])
    + ellipse(-0.05, -0.2, 0.43, 0.08, '#8d97a3')
    + badge(b[0], b[1], GLYPH.pin);
}

function phone() {
  const w = 1.0;
  const d = 1.9;
  return shadow(w, d)
    + box(0, 0, w, d, 0.16, 0, ['#2a3240', '#1c232e', '#151b24'], '#0f141b')
    + poly([P(-0.42, -0.85, 0.161), P(0.42, -0.85, 0.161), P(0.42, 0.8, 0.161), P(-0.42, 0.8, 0.161)], '#3d7fc9')
    + poly([P(-0.42, -0.85, 0.162), P(0.05, -0.85, 0.162), P(-0.42, -0.2, 0.162)], 'rgba(255,255,255,0.22)')
    + ellipse(0, -0.9, 0.162, 0.035, '#0b0f14');
}

function router() {
  const w = 2.3;
  const d = 1.35;
  const ant = (x) => {
    const a = P(x, -0.45, 0.5);
    const b = P(x, -0.45, 1.9);
    return `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#3a4452" stroke-width="3.2" stroke-linecap="round"/>`;
  };
  let leds = '';
  for (let i = 0; i < 4; i++) leds += ellipse(-0.75 + i * 0.32, 0.676, 0.25, 0.055, i < 3 ? '#40c057' : '#fab005');
  return shadow(w, d) + ant(-0.8) + ant(0.8)
    + box(0, 0, w, d, 0.5, 0, SHELL, EDGE)
    + poly([P(-1.0, 0.676, 0.12), P(1.0, 0.676, 0.12), P(1.0, 0.676, 0.38), P(-1.0, 0.676, 0.38)], '#e9edf2')
    + leds;
}

function gateway() {
  const w = 1.2;
  const d = 1.2;
  const a = P(0.2, -0.2, 1.75);
  const b = P(0.2, -0.2, 3.5);
  let fins = '';
  for (let i = 0; i < 4; i++) fins += poly([P(0.601, -0.4 + i * 0.25, 0.3), P(0.601, -0.3 + i * 0.25, 0.3), P(0.601, -0.3 + i * 0.25, 1.2), P(0.601, -0.4 + i * 0.25, 1.2)], '#b4bcc7');
  return shadow(w, d)
    + box(0, 0, w, d, 1.6, 0, SHELL, EDGE)
    + box(0, 0, w + 0.1, d + 0.1, 0.12, 1.6, ['#e9edf2', '#cfd5dd', '#b9c1cb'], EDGE)
    + fins
    + `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#2b333d" stroke-width="3.4" stroke-linecap="round"/>`
    + ellipse(0, 0.601, 1.0, 0.07, '#40c057');
}

function cloud() {
  // puffs drawn back to front: a soft isometric cloud with a darker underside
  const puffs = [[-26, -2, 20], [-6, -14, 25], [20, -10, 22], [34, 4, 17], [-36, 8, 15], [4, 6, 24]];
  let under = '';
  let body = '';
  let hi = '';
  for (const [x, y, r] of puffs) {
    under += `<circle cx="${x}" cy="${y + 5}" r="${r}" fill="#b8c6d6"/>`;
    body += `<circle cx="${x}" cy="${y}" r="${r}" fill="#eef3f9"/>`;
    hi += `<circle cx="${x - r * 0.25}" cy="${y - r * 0.3}" r="${r * 0.55}" fill="#ffffff"/>`;
  }
  return `<ellipse cx="0" cy="58" rx="46" ry="12" fill="rgba(28,36,48,0.07)"/>`
    + `<g stroke="#9fb1c5" stroke-width="2.5">${under}</g>${under}${body}${hi}`;
}


/** Strain-gauge bridge: a foil gauge (zig-zag grid) bonded to a steel spindle section. */
function straingauge() {
  let grid = '';
  for (let i = 0; i < 7; i++) {
    const x = -0.45 + i * 0.15;
    grid += poly([P(x, -0.35, 0.36), P(x + 0.06, -0.35, 0.36), P(x + 0.06, 0.35, 0.36), P(x, 0.35, 0.36)], '#c8792d');
  }
  return shadow(2.2, 1.2)
    + box(0, 0, 2.2, 1.1, 0.34, 0, METAL, '#8d97a3')
    + box(0, 0, 1.2, 0.9, 0.02, 0.34, ['#f1e3c3', '#dccba3', '#c9b78d'])
    + grid
    + box(-0.75, 0, 0.24, 0.5, 0.05, 0.34, ['#c8792d', '#a9631f', '#8f5419']);
}

/** A small ADC chip on a breakout. */
const adc = () => breakout('<path d="M-6 3 Q-3 -6 0 0 T6 -3"/><path d="M-6 5 H6"/>', qfp(0, -0.2, 0.55, 0.13));

function battery() {
  return shadow(1.6, 1)
    + box(0, 0, 1.6, 0.9, 0.55, 0, ['#3d4652', '#2b333d', '#1c2430'], '#141b26')
    + box(0, 0, 1.2, 0.6, 0.01, 0.55, ['#40c057', '#2f9e44', '#2b8a3e'])
    + box(0.85, 0, 0.12, 0.3, 0.3, 0.12, METAL);
}

/** Bike computer on the handlebar. */
function headunit() {
  return shadow(1.4, 1)
    + box(0, 0, 1.4, 1.0, 0.22, 0, ['#2a3240', '#1c232e', '#151b24'], '#0f141b')
    + poly([P(-0.55, -0.4, 0.221), P(0.55, -0.4, 0.221), P(0.55, 0.38, 0.221), P(-0.55, 0.38, 0.221)], '#20303f')
    + `<path d="${['M', P(-0.4, 0.2, 0.23), 'L', P(-0.1, -0.1, 0.23), 'L', P(0.1, 0.05, 0.23), 'L', P(0.4, -0.25, 0.23)].map((v) => (Array.isArray(v) ? v.map((n) => n.toFixed(1)).join(' ') : v)).join(' ')}" fill="none" stroke="#3ddc97" stroke-width="1.4"/>`;
}

/** 2G modem module with a SIM slot and a stub antenna. */
function modem() {
  const a = P(0.55, -0.3, 0.3);
  const b = P(0.55, -0.3, 1.5);
  return shadow(1.8, 1.4)
    + box(0, 0, 1.8, 1.4, 0.13, 0, BREAKOUT, '#1e3150')
    + box(-0.15, 0, 1.0, 0.9, 0.16, 0.13, METAL, '#8d97a3')
    + box(-0.45, 0.55, 0.6, 0.18, 0.05, 0.13, ['#d4b062', '#b8963f', '#9c7c2c'])
    + `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#2b333d" stroke-width="3" stroke-linecap="round"/>`;
}

/** Power board: wide board with big capacitors and a heat sink. */
function powerboard() {
  let fins = '';
  for (let i = 0; i < 5; i++) fins += box(-0.7 + i * 0.18, -0.25, 0.06, 0.7, 0.35, 0.16, ['#c3cad3', '#9aa5b2', '#8a94a3']);
  return shadow(3, 2)
    + box(0, 0, 3, 2, 0.16, 0, BOARD, '#141b26')
    + fins
    + ellipse(0.7, -0.4, 0.17, 0.28, '#2b4c7e') + ellipse(0.7, -0.4, 0.62, 0.28, '#3b5f96')
    + ellipse(1.15, 0.3, 0.17, 0.24, '#2b4c7e') + ellipse(1.15, 0.3, 0.55, 0.24, '#3b5f96')
    + header(-0.3, 0.85, 1.6, 6, 0.16);
}

/** Cell tower (2G). */
function tower() {
  const pt = (x, y, z) => P(x, y, z).map((n) => n.toFixed(1)).join(' ');
  return shadow(1, 1)
    + `<g fill="none" stroke="#3a4452" stroke-width="2" stroke-linejoin="round"><path d="M${pt(-0.4, 0.4, 0)} L${pt(0, 0, 4)} L${pt(0.4, -0.4, 0)} M${pt(-0.3, 0.3, 1)} L${pt(0.3, -0.3, 1)} M${pt(-0.2, 0.2, 2)} L${pt(0.2, -0.2, 2)} M${pt(-0.3, 0.3, 1)} L${pt(0.2, -0.2, 2)}"/></g>`
    + box(0, 0, 0.18, 0.18, 0.7, 3.6, ['#e9edf2', '#c3cad3', '#9aa5b2']);
}

/** SD card for logs. */
function sdcard() {
  return shadow(1.1, 1.4)
    + poly([P(-0.5, -0.65, 0.08), P(0.25, -0.65, 0.08), P(0.5, -0.4, 0.08), P(0.5, 0.65, 0.08), P(-0.5, 0.65, 0.08)], '#2b3441', '#141b26')
    + box(0, 0.45, 0.9, 0.12, 0.02, 0.08, ['#d4b062', '#b8963f', '#9c7c2c'])
    + poly([P(-0.35, -0.45, 0.09), P(0.3, -0.45, 0.09), P(0.3, 0.2, 0.09), P(-0.35, 0.2, 0.09)], '#e9edf2');
}

/** HC-SR04-style ultrasonic sensor: board with two transducers. */
function ultrasonic() {
  const can = (y) => box(0.05, y, 0.7, 0.7, 0.5, 0.13, METAL, '#8d97a3') + ellipse(0.05, y, 0.631, 0.28, '#2b333d');
  return shadow(1.4, 2.2)
    + box(0, 0, 1.2, 2.2, 0.13, 0, BREAKOUT, '#1e3150')
    + can(-0.55) + can(0.55)
    + header(-0.5, 0, 0.18, 1, 0.13);
}

/** Solar panel on a small stand. */
function solar() {
  let cells = '';
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
    const x = -0.9 + i * 0.45;
    const y = -0.6 + j * 0.42;
    cells += poly([P(x, y, 0.9), P(x + 0.4, y, 0.9), P(x + 0.4, y + 0.37, 0.9 - 0.1), P(x, y + 0.37, 0.9 - 0.1)], '#244a86', '#8fb3e3');
  }
  const a = P(0, 0.2, 0);
  const b = P(0, 0.2, 0.75);
  return shadow(2, 1.4) + `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#8a94a3" stroke-width="3"/>` + cells;
}

export const ICONS = {
  mcu: { draw: mcu, reach: 46 },
  temp: { draw: temp, reach: 26 },
  imu: { draw: imu, reach: 26 },
  humidity: { draw: humidity, reach: 26 },
  light: { draw: light, reach: 26 },
  pressure: { draw: pressure, reach: 26 },
  display: { draw: display, reach: 62 },
  node: { draw: node, reach: 0 },
  gps: { draw: gps, reach: 30 },
  phone: { draw: phone, reach: 22 },
  router: { draw: router, reach: 30 },
  gateway: { draw: gateway, reach: 22 },
  cloud: { draw: cloud, reach: 44 },
  straingauge: { draw: straingauge, reach: 30 },
  adc: { draw: adc, reach: 26 },
  battery: { draw: battery, reach: 24 },
  headunit: { draw: headunit, reach: 22 },
  modem: { draw: modem, reach: 26 },
  powerboard: { draw: powerboard, reach: 38 },
  tower: { draw: tower, reach: 20 },
  sdcard: { draw: sdcard, reach: 20 },
  ultrasonic: { draw: ultrasonic, reach: 30 },
  solar: { draw: solar, reach: 28 },
};

/** Put every icon in <defs> once. */
export function defineIcons(defs) {
  for (const [id, ic] of Object.entries(ICONS)) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'symbol');
    s.setAttribute('id', `ic-${id}`);
    s.setAttribute('overflow', 'visible');
    s.innerHTML = ic.draw();
    defs.appendChild(s);
  }
}
