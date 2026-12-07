// Isometric projection. World: x and y on the floor, z up. A layout position (col, row) is
// turned into world x/y so devices can be placed like a diagram but drawn in true isometric.

export const UNIT = 34; // pixels per world unit
const COS30 = Math.cos(Math.PI / 6);

/** Layout grid -> world floor position. */
export function world([col, row]) {
  return [row + col / 2, row - col / 2];
}

/** World point -> screen pixels. */
export function iso(x, y, z = 0) {
  return [(x - y) * COS30 * UNIT, ((x + y) * 0.5 - z) * UNIT];
}

export const pt = (p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;

/** The three visible faces of a box centred on (cx, cy), standing on z0. */
export function box(cx, cy, w, d, h, z0 = 0) {
  const [x0, x1, y0, y1, zb, zt] = [cx - w / 2, cx + w / 2, cy - d / 2, cy + d / 2, z0, z0 + h];
  const poly = (pts) => pts.map((p) => pt(iso(...p))).join(' ');
  return {
    top: poly([[x0, y0, zt], [x1, y0, zt], [x1, y1, zt], [x0, y1, zt]]),
    right: poly([[x1, y0, zb], [x1, y1, zb], [x1, y1, zt], [x1, y0, zt]]),
    left: poly([[x0, y1, zb], [x1, y1, zb], [x1, y1, zt], [x0, y1, zt]]),
  };
}

/** A flat ellipse (a circle lying on the floor plane at height z). */
export function floorCircle(cx, cy, r, z, n = 24) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push(pt(iso(cx + Math.cos(a) * r, cy + Math.sin(a) * r, z)));
  }
  return pts.join(' ');
}
