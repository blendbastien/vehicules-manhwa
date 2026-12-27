/* Gestes locaux du plan. L'enregistrement se fait dans l'atelier au relâchement. */
import { bounds, polygonPath, strokeSampler } from "./plan-geometry.js";

const svgNS = "http://www.w3.org/2000/svg";
const coordinates = points => points.map(p => p.join(",")).join(" ");
const round = value => Math.round(value * 1000) / 1000;
const clamp = (n, max) => Math.min(max, Math.max(0, n));

// Une seule lecture du rectangle au début du geste. On conserve les points en
// unités de plan pour que le tracé survive au zoom et aux changements de taille.
function surface(plan) {
  const box = plan.getBoundingClientRect();
  const cols = Number(plan.dataset.cols), rows = Number(plan.dataset.rows);
  const sx = cols / box.width, sy = rows / box.height;
  const point = e => [
    round(clamp((e.clientX - box.left) * sx, cols)),
    round(clamp((e.clientY - box.top) * sy, rows))
  ];
  return { point, sx, sy, cols, rows };
}

export function previewPath(plan, points, freehand = false) {
  let svg = plan.querySelector(".lg-pprev");
  if (!points.length) return svg?.remove();
  if (!svg) {
    svg = document.createElementNS(svgNS, "svg");
    svg.classList.add("lg-pprev");
    svg.setAttribute("viewBox", `0 0 ${plan.dataset.cols} ${plan.dataset.rows}`);
    svg.setAttribute("preserveAspectRatio", "none");
    svg.append(document.createElementNS(svgNS, "polyline"));
    plan.append(svg);
  }
  // Pendant le trait continu, on ne redessine que la ligne.
  svg.firstChild.setAttribute("points", coordinates(points));
  if (freehand && svg.childElementCount === 1) return;
  while (svg.childElementCount > 1) svg.lastChild.remove();
  if (freehand) return;
  const radius = 4 * Number(plan.dataset.cols) / Math.max(1, plan.clientWidth);
  points.forEach(([x, y], i) => {
    const dot = document.createElementNS(svgNS, "circle");
    dot.setAttribute("cx", x);
    dot.setAttribute("cy", y);
    dot.setAttribute("r", radius * (i ? 1 : 1.5));
    if (!i) dot.classList.add("first");
    svg.append(dot);
  });
}

// Un clic ajoute un sommet. Un glissement forme directement un contour fermé.
// Les points manuels déjà placés restent utilisables au début d’un trait.
export function beginPath(plan, start, previous, paint) {
  const { point, sx } = surface(plan);
  const initial = point(start);
  const stroke = strokeSampler(initial, 1 / sx);
  let drawing = false;
  function collect(e) {
    if (!drawing && Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) < 5) return;
    drawing = true;
    for (const sample of e.getCoalescedEvents?.() || []) stroke.add(point(sample));
    stroke.add(point(e));
  }
  function move(e) {
    collect(e);
    if (drawing) paint(() => previewPath(plan, previous.concat(stroke.samples), true));
  }
  function finish(e) {
    collect(e);
    if (drawing) {
      const curve = stroke.finish();
      if (!curve.length) return { points: previous, closed: false };
      return { points: previous.concat(curve), closed: true };
    }
    const p = initial.map(n => Math.round(n * 2) / 2);
    const near = q => q && Math.hypot(q[0] - p[0], q[1] - p[1]) < Math.max(.25, sx * 9);
    if (previous.length >= 3 && near(previous[0])) return { points: previous, closed: true };
    return { points: near(previous.at(-1)) ? previous : [...previous, p], closed: false };
  }
  return { move, finish };
}

// Le déplacement d’un sommet peut changer la boîte englobante de la pièce.
// Le SVG, le masque CSS, la poignée et les repères suivent la même géométrie.
export function beginVertex(plan, handle, start, source, paint) {
  const { sx, sy, cols, rows } = surface(plan);
  const index = Number(handle.dataset.i);
  const id = handle.dataset.vx;
  const points = source.slice();
  const [ox, oy] = points[index];
  const room = id === "shell" ? null : plan.querySelector(`.lg-pr[data-room="${CSS.escape(id)}"]`);
  const polygon = room ? room.querySelector("polygon") : plan.querySelector(".lg-shell polygon");
  const original = room ? bounds(points) : null;
  const marks = room ? Array.from(plan.querySelectorAll(`.lg-mk[data-room="${CSS.escape(id)}"]`), el => ({
    el,
    x: (parseFloat(el.style.left) * cols / 100 - original.x) / original.w,
    y: (parseFloat(el.style.top) * rows / 100 - original.y) / original.h
  })) : [];
  function place(el, x, y) {
    el.style.left = `${x * 100 / cols}%`;
    el.style.top = `${y * 100 / rows}%`;
  }
  function draw() {
    place(handle, ...points[index]);
    if (!room) {
      polygon.setAttribute("points", coordinates(points));
      return;
    }
    const box = bounds(points);
    const path = polygonPath(points, box);
    place(room, box.x, box.y);
    room.style.width = `${box.w * 100 / cols}%`;
    room.style.height = `${box.h * 100 / rows}%`;
    room.style.clipPath = path.clip;
    polygon.setAttribute("points", path.svg);
    for (const mark of marks) place(mark.el, box.x + mark.x * box.w, box.y + mark.y * box.h);
  }
  function update(e) {
    const quantize = e.shiftKey ? v => Math.round(v * 2) / 2 : round;
    points[index] = [
      clamp(quantize(ox + (e.clientX - start.clientX) * sx), cols),
      clamp(quantize(oy + (e.clientY - start.clientY) * sy), rows)
    ];
  }
  return {
    move(e) { update(e); paint(draw); },
    finish(e) {
      update(e);
      draw();
      return points[index][0] === ox && points[index][1] === oy ? null : points;
    }
  };
}
