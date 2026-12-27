/* Géométrie du plan, en unités de grille. Le dessin ne modifie jamais les points de l’acteur. */
export function bounds(points) {
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
  for (const [px, py] of points) {
    x = Math.min(x, px);
    y = Math.min(y, py);
    right = Math.max(right, px);
    bottom = Math.max(bottom, py);
  }
  return { x, y, w: Math.max(.5, right - x), h: Math.max(.5, bottom - y) };
}

// Le découpage CSS et le SVG utilisent le même repère, y compris pendant un déplacement.
export function polygonPath(points, box) {
  const polygon = [], clip = [];
  for (const [px, py] of points) {
    const x = ((px - box.x) * 100 / box.w).toFixed(3);
    const y = ((py - box.y) * 100 / box.h).toFixed(3);
    polygon.push(`${x},${y}`);
    clip.push(`${x}% ${y}%`);
  }
  return { svg: polygon.join(" "), clip: `polygon(${clip.join(",")})` };
}

function distanceSquared([x, y], [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
  return (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2;
}

export function insertVertex(points, p) {
  let best = Infinity, index = 0;
  for (let i = 0; i < points.length; i++) {
    const d = distanceSquared(p, points[i], points[(i + 1) % points.length]);
    if (d < best) { best = d; index = i; }
  }
  points.splice(index + 1, 0, p);
}

// Un dépôt dans le creux d’une pièce en L doit atteindre la pièce située dessous.
export function containsPoint(room, { x, y }) {
  if (x < room.x || x > room.x + room.w || y < room.y || y > room.y + room.h) return false;
  if (room.shape === "ellipse") {
    return ((x - room.x) * 2 / room.w - 1) ** 2 + ((y - room.y) * 2 / room.h - 1) ** 2 <= 1;
  }
  const p = room.pts;
  if (room.shape !== "poly" || !p || p.length < 3) return true;
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if (distanceSquared([x, y], p[i], p[j]) < 1e-12) return true;
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function usablePolygon(points, minArea = 0.00001) {
  if (points.length < 3) return false;
  let twiceArea = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    twiceArea += points[j][0] * points[i][1] - points[i][0] * points[j][1];
  }
  return Math.abs(twiceArea) >= minArea * 2;
}

// Douglas-Peucker sur un contour fermé. À chaque étape on conserve le sommet
// dont l’écart au segment est le plus grand. Le nombre de poignées reste borné.
export function simplifyStroke(samples, cellPixels) {
  if (samples.length < 3 || !(cellPixels > 0)) return [];
  const first = samples[0];
  const points = [...samples, first];
  const tolerance = 2.8 / cellPixels;
  const segments = [];
  function consider(start, end) {
    let split = -1, max = tolerance ** 2;
    for (let i = start + 1; i < end; i++) {
      const d = distanceSquared(points[i], points[start], points[end]);
      if (d > max) { split = i; max = d; }
    }
    if (split > 0) segments.push({ start, end, split, max });
  }
  const kept = [0];
  consider(0, samples.length);
  while (segments.length && kept.length < 64) {
    let best = 0;
    for (let i = 1; i < segments.length; i++) if (segments[i].max > segments[best].max) best = i;
    const [{ start, end, split }] = segments.splice(best, 1);
    kept.push(split);
    consider(start, split);
    consider(split, end);
  }
  const result = kept.sort((a, b) => a - b).map(i => samples[i]);
  return usablePolygon(result, 36 / (cellPixels ** 2)) ? result : [];
}

// Prélever les points en pixels pour garder le même toucher à tous les niveaux de zoom.
export function strokeSampler(start, cellPixels) {
  const samples = [start];
  let step = 2.5 / cellPixels;
  function add(p) {
    const last = samples.at(-1);
    if ((p[0] - last[0]) ** 2 + (p[1] - last[1]) ** 2 < step ** 2) return;
    if (samples.length >= 2048) {
      for (let i = 1; i < 1024; i++) samples[i] = samples[2 * i];
      samples.length = 1024;
      step *= 2;
    }
    samples.push(p);
  }
  return { add, samples, finish: () => simplifyStroke(samples, cellPixels) };
}
