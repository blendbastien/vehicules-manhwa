import test from "node:test";
import assert from "node:assert/strict";
import { bounds, containsPoint, insertVertex, polygonPath, simplifyStroke, strokeSampler, usablePolygon } from "../scripts/plan-geometry.js";

test("un dépôt respecte les creux, les angles et les bords du plan", () => {
  const pts = [[1, 1], [6, 1], [6, 2], [2, 2], [2, 5], [1, 5]];
  const room = { ...bounds(pts), shape: "poly", pts };
  assert.equal(containsPoint(room, { x: 4, y: 3 }), false);
  assert.equal(containsPoint(room, { x: 2, y: 4 }), true);
  assert.equal(containsPoint(room, { x: 4, y: 1.5 }), true);
  assert.equal(containsPoint(room, { x: 0, y: 0 }), false);
  const ellipse = { ...room, shape: "ellipse" };
  assert.equal(containsPoint(ellipse, { x: 1, y: 1 }), false);
  assert.equal(containsPoint(ellipse, { x: 3.5, y: 1 }), true);
  assert.equal(containsPoint(ellipse, { x: 3.5, y: 3 }), true);
});

test("insertion sur le segment de fermeture et repères communs au SVG et au masque", () => {
  const pts = [[4, 2], [8, 2], [8, 6], [4, 6]];
  insertVertex(pts, [4.5, 4]);
  assert.deepEqual(pts.at(-1), [4.5, 4]);
  const path = polygonPath(pts, bounds(pts));
  assert.match(path.svg, /12\.500,50\.000$/);
  assert.match(path.clip, /12\.500% 50\.000%\)$/);
});

test("un trait trop petit ou rectiligne ne crée aucune pièce", () => {
  assert.deepEqual(simplifyStroke([[0, 0], [.2, 0], [.2, .2]], 20), []);
  assert.deepEqual(simplifyStroke([[0, 0], [1, 1], [3, 3]], 40), []);
  assert.equal(usablePolygon([[0, 0], [3, 3], [4, 4]]), false);
});

test("une même trajectoire à l’écran conserve ses sommets quel que soit le zoom", () => {
  const path = [[0, 0], [1, 0], [40, 0], [80, 0], [80, 40], [0, 40], [0, 0]];
  for (const cell of [5, 20, 80]) {
    const stroke = strokeSampler([0, 0], cell);
    for (const [x, y] of path) stroke.add([x / cell, y / cell]);
    assert.deepEqual(stroke.finish().map(([x, y]) => [x * cell, y * cell]), [[0, 0], [80, 0], [80, 40], [0, 40]]);
  }
});

test("un contour dense reste modifiable avec au plus 64 poignées", () => {
  const sampler = strokeSampler([150, 100], 100);
  for (let i = 1; i < 12000; i++) {
    const angle = 2 * Math.PI * i / 12000;
    const r = 50 + 10 * Math.sin(angle * 80);
    sampler.add([100 + r * Math.cos(angle), 100 + r * Math.sin(angle)]);
  }
  assert(sampler.samples.length <= 2048);
  const result = sampler.finish();
  assert.equal(result.length, 64);
  assert(usablePolygon(result));
});
