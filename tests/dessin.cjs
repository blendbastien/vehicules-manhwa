/* CHROMIUM=/chemin/vers/chromium node tests/dessin.cjs, avec Playwright. */
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { createServer } = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const server = createServer(async (req, res) => {
  const file = path.resolve(root, "." + new URL(req.url, "http://localhost").pathname);
  const mime = { ".js": "text/javascript", ".json": "application/json", ".css": "text/css",
    ".html": "text/html", ".svg": "image/svg+xml" }[path.extname(file)];
  try {
    if (!mime || !file.startsWith(root + path.sep)) throw Error();
    const data = await fs.readFile(file);
    res.writeHead(200, { "content-type": mime });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
});

async function scenarios(browser) {
  const p = await browser.newPage({ viewport: { width: 1300, height: 840 } });
  p.setDefaultTimeout(4000);
  const errors = [];
  p.on("pageerror", e => errors.push(e.message));
  p.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
  const find = s => p.locator(s);
  const click = s => find(s).click();
  const act = key => click(`[data-act="${key}"]`);
  const wait = s => find(s).waitFor({ state: "visible" });
  const read = fn => p.evaluate(fn);
  const frame = () => read(() => new Promise(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
  const snapshot = () => read(() => fixture.app.atelier.doc.toObject());
  const writes = () => read(() => fixture.events.filter(([key]) => /^(update|create|delete)(Actor|Item)$/.test(key)).length);
  const plan = find(".lg-plan.ed");

  async function edit() {
    await click("[data-do=plan]");
    await act("editplan");
    await wait(".lg-plan.ed");
  }
  async function tool(value) {
    await click("[data-act=tool][data-tool=sel]");
    await find("[data-shape-tool]").selectOption(value);
    if (value !== "shellEd") await wait(".lg-plan.drawing");
    await frame();
  }
  async function coords() {
    const b = await plan.boundingBox();
    return ([x, y]) => [b.x + x * b.width, b.y + y * b.height];
  }
  async function stroke(points, cancel = false) {
    const pos = await coords();
    const count = await writes();
    await p.mouse.move(...pos(points[0]));
    await p.mouse.down();
    for (const pt of points.slice(1)) await p.mouse.move(...pos(pt), { steps: 6 });
    if (points.length > 2) {
      await frame();
      assert(await find(".lg-pprev polyline").evaluate(line => line.points.length >= 3));
      assert.equal(await writes(), count, "Le trait en cours doit rester local");
      assert.equal(await find(".dialog").count(), 0);
    }
    if (cancel) await p.keyboard.press("Escape");
    await p.mouse.up();
    await frame();
  }
  async function nameRoom(name) {
    await find(".dialog input[name=name]").fill(name);
    await click(".dialog .form-footer .default");
    await wait(".lg-plan.ed:not(.drawing)");
    const r = (await snapshot()).system.rooms.find(r => r.name === name);
    assert.equal(r.shape, "poly");
    assert(r.pts.length >= 3 && r.w > 1 && r.h > 1);
    return r;
  }

  async function editEdge(id, index, vertices) {
    const shell = id === "shell";
    const selector = shell ? ".lg-shell polygon" : `.lg-pr[data-room="${id}"] .lg-psvg polygon`;
    const vertex = i => find(`.lg-vx[data-vx="${id}"][data-i="${i}"]`);
    const geometry = doc => shell ? doc.system.floors[0].shell : doc.system.rooms.find(r => r.id === id).pts;
    const edge = await find(selector).evaluate((poly, i) => {
      const [a, b] = [i, i + 1].map(n => poly.points.getItem(n).matrixTransform(poly.getScreenCTM()));
      return [(a.x + b.x) / 2, (a.y + b.y) / 2 - 1];
    }, index);
    await p.mouse.dblclick(...edge);
    await vertex(vertices.length).waitFor({ state: "visible" });
    assert.equal(geometry(await snapshot()).length, vertices.length + 1);
    await vertex(index + 1).click({ button: "right" });
    await vertex(vertices.length).waitFor({ state: "detached" });
    assert.deepEqual(geometry(await snapshot()), vertices);
  }

  // Contrôler le sommet du polygone SVG en coordonnées écran, pas seulement la poignée.
  async function dragVertex(id, cancel = false) {
    const shell = id === "shell";
    const polygon = find(shell ? ".lg-shell polygon" : `.lg-pr[data-room="${id}"] .lg-psvg polygon`);
    const handle = find(`.lg-vx[data-vx="${id}"][data-i="0"]`);
    await handle.waitFor({ state: "visible" });
    const first = () => polygon.evaluate(poly => {
      const local = poly.points.getItem(0);
      const room = poly.closest(".lg-pr");
      if (room) {
        const clip = room.style.clipPath.match(/^polygon\(([\d.]+)% ([\d.]+)%/);
        if (!clip || Math.hypot(+clip[1] - local.x, +clip[2] - local.y) > .01) {
          throw Error("Le découpage de la pièce et le dessin doivent rester alignés");
        }
      }
      const pt = local.matrixTransform(poly.getScreenCTM());
      return [pt.x, pt.y];
    });
    const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const before = await snapshot(), count = await writes();
    const origin = await first(), center = (await coords())([.5, .5]);
    const box = await handle.boundingBox();
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await p.mouse.down();
    let preview = origin;
    for (const step of [22, 46]) {
      const target = origin.map((v, i) => v + Math.sign(center[i] - v) * step);
      await p.mouse.move(...target, { steps: 3 });
      await frame();
      const next = await first();
      assert(distance(next, preview) > 5, "Le contour doit suivre chaque mouvement avant le relâchement");
      assert(distance(next, target) < 15, "Le sommet du contour doit suivre le pointeur");
      preview = next;
    }
    assert.equal(await writes(), count, "Aucune écriture pendant le déplacement");
    assert.deepEqual(await snapshot(), before);
    if (cancel) await p.keyboard.press("Escape");
    await p.mouse.up();
    await frame();
    if (cancel) {
      assert(distance(await first(), origin) < 1, "Échap restaure le polygone d’origine");
      assert.equal(await writes(), count);
      assert.deepEqual(await snapshot(), before);
      return;
    }
    await p.waitForFunction(n => fixture.events.filter(([k]) => /^(update|create|delete)(Actor|Item)$/.test(k)).length > n, count);
    assert.equal(await writes(), count + 1, "Une seule écriture par déplacement");
    const geometry = doc => shell ? doc.system.floors[0].shell : doc.system.rooms.find(r => r.id === id).pts;
    const saved = await snapshot();
    assert.notDeepEqual(geometry(saved)[0], geometry(before)[0]);
    assert.deepEqual(geometry(saved).slice(1), geometry(before).slice(1));
    assert.deepEqual(saved.items, before.items);
    // Revenir depuis une nouvelle vue pour vérifier le contour relu sur le document.
    const b = await plan.boundingBox();
    const relative = [(preview[0] - b.x) / b.width, (preview[1] - b.y) / b.height];
    await act("storage");
    await edit();
    assert(distance(await first(), (await coords())(relative)) < 2, "Le tracé enregistré doit correspondre à l’aperçu");
  }

  await p.goto(`http://127.0.0.1:${server.address().port}/tests/fixture.html?user=player`);
  await p.waitForFunction(() => window.fixture?.ready);
  await edit();
  const house = await snapshot();
  const trace = [[.54, .30], [.67, .20], [.79, .29], [.78, .54], [.63, .56], [.60, .40], [.54, .30]];

  await tool("poly");
  await stroke([[.55, .35], [.552, .352]]);
  assert.equal(await find(".dialog").count(), 0);
  await tool("poly");
  await stroke(trace, true);
  assert.equal(await find(".dialog, .lg-pprev").count(), 0);
  assert.deepEqual(await snapshot(), house);
  assert.equal(await writes(), 0);
  console.log("OK · petit geste et tracé interrompu sans création");

  await tool("poly");
  const point = await coords();
  const corners = [[.31, .62], [.40, .79], [.27, .79]];
  for (const pt of [...corners, corners[0]]) await p.mouse.click(...point(pt));
  await click(".dialog .form-footer [data-action=no]");
  assert.equal(await writes(), 0);
  assert.deepEqual(await snapshot(), house);
  await tool("poly");
  for (const pt of corners) await p.mouse.click(...point(pt));
  await p.keyboard.press("Enter");
  const triangle = await nameRoom("Alcôve");
  assert.equal(triangle.pts.length, 3);
  await find(".lg-vx").first().click({ button: "right" });
  assert.deepEqual((await snapshot()).system.rooms.find(r => r.id === triangle.id), triangle);
  await editEdge(triangle.id, 1, triangle.pts);
  console.log("OK · fermeture par clic ou Entrée, double-clic pour ajouter un point et clic droit pour le retirer");

  await tool("poly");
  await stroke(trace);
  const room = await nameRoom("Verrière");
  assert(room.pts.length >= 5, "Le tracé à main levée garde les coudes du dessin");
  await dragVertex(room.id, true);
  await dragVertex(room.id);
  const result = await snapshot();
  assert.equal(result.system.rooms.length, house.system.rooms.length + 2);
  assert.deepEqual(result.system.rooms.slice(0, house.system.rooms.length), house.system.rooms);
  assert.deepEqual(result.items, house.items);
  console.log("OK · forme libre, déformation en direct, annulation et sauvegarde des points");

  await act("storage");
  await click('[data-uuid="Actor.ship"]');
  await edit();
  const ship = await snapshot();
  await tool("shell");
  await stroke([[.08, .10], [.66, .08], [.92, .42], [.84, .89], [.12, .91], [.08, .10]]);
  await wait(".lg-shell polygon");
  await tool("shellEd");
  await editEdge("shell", 0, (await snapshot()).system.floors[0].shell);
  await dragVertex("shell");
  const changed = await snapshot();
  assert.deepEqual(changed.system.rooms, ship.system.rooms);
  assert.deepEqual(changed.items, ship.items);
  assert.deepEqual(errors, []);
  console.log("OK · coque du navire à main levée et déplacement en direct sans modifier la soute");
}

(async () => {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
    await scenarios(browser);
  } finally { await browser?.close(); server.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
