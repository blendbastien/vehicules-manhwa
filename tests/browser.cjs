/* node tests/browser.cjs (Playwright et Chromium installés localement). */
const { strict: assert } = require("node:assert");
const { chromium } = require("playwright");
const { createServer } = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const server = createServer(async (req, res) => {
  const name = new URL(req.url, "http://localhost").pathname;
  const file = path.resolve(root, "." + name);
  try {
    const mime = { ".js": "text/javascript", ".json": "application/json", ".css": "text/css",
      ".html": "text/html", ".svg": "image/svg+xml" }[path.extname(file)];
    if (!mime || !file.startsWith(root + path.sep)) throw Error();
    const data = await fs.readFile(file);
    res.writeHead(200, { "content-type": mime });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
});

async function scenarios(browser) {
  const p = await browser.newPage({ viewport: { width: 1300, height: 840 } });
  p.setDefaultTimeout(3800);
  const errors = [];
  p.on("pageerror", e => errors.push(e.message));
  p.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
  const locate = s => p.locator(s);
  const click = s => locate(s).click();
  const act = a => click(`[data-do="${a}"]`);
  const ok = () => click(".dialog .form-footer .default");
  const count = s => locate(s).count();
  const read = fn => p.evaluate(fn);
  const wait = fn => p.waitForFunction(fn);
  const pick = (s, v) => locate(s).selectOption(v);
  const filter = (key, q) => locate(`[data-filter="${key}"]`).fill(q);
  const boot = async (q = "") => {
    await p.goto(`http://127.0.0.1:${server.address().port}/tests/fixture.html${q}`);
    await wait(() => window.fixture?.ready);
  };
  await boot();
  const originalLog = await read(() => fixture.house.system.log);
  assert.equal(await count('[data-item="title"] [data-do="give"]'), 0);
  assert.equal(await count('[data-item="bag"] [data-do="give"]'), 0);
  assert.equal(await count('[data-uuid="Actor.hidden"]'), 0);
  assert.equal(await count(".lg-plan"), 0);
  assert.equal(await count('[data-item="sail"]'), 0);
  await click('[data-item="potion"] [data-do="give"]');
  await click('[data-amount="4"]');
  await pick('.dialog [name="room"]', "reserve");
  await ok();
  await wait(() => fixture.hero.items.get("potion").system.quantity === 4);
  const deposited = await read(() => fixture.house.items.find(i => i.name === "Potion de soin").toObject());
  assert.equal(deposited.flags["vehicules-manhwa"].room, "reserve");
  await click(`[data-item="${deposited._id}"] [data-do="take"]`);
  await click(".dialog [data-action=cancel]");
  assert.equal(await read(() => fixture.hero.items.get("potion").system.quantity), 4);
  await click(`[data-item="${deposited._id}"] [data-do="take"]`);
  await click('.dialog [data-amount="4"]');
  await ok();
  assert.equal(await read(() => fixture.hero.items.get("potion").system.quantity), 8);
  assert.equal(await read(() => fixture.house.items.size), 6);
  await pick('[data-select="character"]', "Actor.ally");
  await click('[data-item="blade"] [data-do="take"]');
  assert(await read(() => !!fixture.ally.items.find(i => i.name === "Dague de givre")));
  await pick('[data-select="character"]', "Actor.hero");
  await pick('[data-select="room"]', "salon");
  await locate('[data-item="sword"]').dragTo(locate('[data-side="store"]'));
  await wait(() => !fixture.hero.items.has("sword"));
  assert.equal(await read(() => fixture.house.items.find(i => i.name === "Épée de l’aube").getFlag("vehicules-manhwa", "room")), "salon");
  await read(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.setData("text/plain", JSON.stringify(fixture.ally.items.get("rune").toDragData()));
    document.querySelector('[data-side="store"]').dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer }));
  });
  await ok();
  assert.equal(await read(() => fixture.ally.items.get("rune").system.quantity), 2);
  console.log("OK · dépôt, reprise, fusion, annulation, changement de personnage et deux modes de glisser-déposer");

  await filter("nav", "ELIXIR");
  await click(".dm-site[data-query]");
  assert.equal(await count('[data-list="store"] .dm-row'), 1);
  assert.equal(await locate("[data-select=room]").inputValue(), "reserve");
  await click('[data-item="elixir"] [data-do="move"]');
  await pick('.dialog [name="room"]', "atelier");
  await ok();
  assert.equal(await read(() => fixture.house.items.get("elixir").getFlag("vehicules-manhwa", "px")), null);
  await pick('[data-select="room"]', "atelier");
  await click('[data-item="elixir"] [data-do="move"]');
  await pick('.dialog [name="dest"]', "Actor.ship");
  await pick('.dialog [name="room"]', "cale");
  await locate(".dialog input[name=qty]").fill("3");
  await ok();
  assert.equal(await read(() => fixture.house.items.get("elixir").system.quantity), 2);
  assert.equal(await read(() => fixture.ship.items.find(i => i.name === "Élixir de minuit").system.quantity), 3);
  assert.equal(await read(() => fixture.ship.system.log?.length ?? 0), 0);
  assert.deepEqual(await read(() => fixture.house.system.log), originalLog);
  await click('[data-uuid="Actor.ship"]');
  assert.equal(await count('[data-item="sail"]'), 0);
  await act("sheet");
  await click('[data-vm="domaine"]');
  await read(() => fixture.ship.sheet.close());
  await filter("nav", "interdite");
  await locate(".dm-muted").waitFor();
  await filter("nav", "");
  await click('[data-uuid="Actor.house"]');
  console.log("OK · recherche, emplacement, transfert vers une soute, historique inchangé et pièce installée");

  await click('[data-line="chest"] [data-do="edit"]');
  await pick('.dialog [name="room"]', "salon");
  await ok();
  assert(await read(() => fixture.house.system.rooms.find(r => r.id === "salon").lines.some(l => l.id === "chest" && l.px == null)));
  await act("line");
  await locate('.dialog [name="label"]').fill('Lit <double> "bois"');
  await ok();
  assert.equal(await read(() => fixture.house.system.general[0].t), 'Lit <double> "bois"');
  await act("plan");
  await locate(".lg-plan").waitFor();
  assert.equal(await locate('[data-v="log"],[data-v="up"]').count(), 0);
  for (const tab of ["info", "acc", "plan"]) {
    await click(`.lg-tabs [data-v="${tab}"]`);
    await locate(`.lg-body.v-${tab}`).waitFor();
  }
  await click('.lg-bar [data-act="storage"]');
  await act("new");
  await locate(".dialog [name=name]").fill("Cabane de test");
  await ok();
  await wait(() => fixture.app.store?.name === "Cabane de test");
  assert.equal(await read(() => fixture.app.store.system.rooms.length), 0);
  await click('[data-item="boat"] [data-do="give"]');
  await wait(() => fixture.app.store.items.size === 1);
  assert.equal(await read(() => fixture.app.store.items.contents[0].getFlag("vehicules-manhwa", "room")), "_g");
  console.log("OK · ligne libre, conservation du plan, trois vues, création sans plan et premier dépôt");

  await boot("?user=viewer");
  assert.equal(await count('[data-do="take"], [data-do="give"], [data-do="edit"], [data-do="move"]'), 0);
  assert.equal(await count('[data-side="inventory"]'), 0);
  await act("plan");
  await click('.lg-tabs [data-v="info"]');
  assert.equal(await count('.lg-tabs [data-v="acc"]'), 0);
  await click('.lg-bar [data-act="storage"]');
  await read(() => fixture.house.update({ "ownership.viewer": 0 }).catch(() => {}));
  assert.equal(await read(() => fixture.house.ownership.viewer), 2);
  await boot("?user=gm");
  await read(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.setData("text/plain", JSON.stringify(fixture.items.get("world").toDragData()));
    document.querySelector('[data-side="store"]').dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer }));
  });
  await wait(() => fixture.house.items.size === 7);
  assert(await read(() => fixture.items.has("world")));
  await act("settings");
  await locate("#vm-garage .vm-spec").waitFor();
  await read(() => foundry.applications.instances.get("vm-garage").close());
  await act("vehicle");
  await ok();
  await locate(".dialog [name=name]").fill("Caravane");
  await ok();
  await wait(() => fixture.app.store?.name === "Caravane");
  await boot();
  await act("vehicle");
  await ok();
  await wait(() => fixture.app.store.name === "Barque en chêne");
  assert(await read(() => !fixture.hero.items.has("boat")));
  await boot();
  await read(async () => {
    for (const a of [fixture.house, fixture.ship, fixture.tower]) a.ownership.player = 0;
    await fixture.app.render();
  });
  assert.equal(await count(".dm-site"), 0);
  assert.equal(await count(".dm-start"), 1);
  await act("new");
  await locate(".dialog [name=name]").fill("Premier lieu");
  await ok();
  await wait(() => fixture.app.store?.name === "Premier lieu");
  await boot("?gm=0");
  await act("new");
  await ok();
  await wait(() => fixture.messages.length > 0);
  assert.equal(await read(() => fixture.app.store.id), "house");
  console.log("OK · lecture seule, réglages MJ, création de véhicule et absence du MJ");

  await boot();
  await read(async () => {
    const { house, item } = fixture;
    await house.createEmbeddedDocuments("Item", Array.from({ length: 800 }, (_, n) =>
      item(null, "Livre " + (n + 1000), 1, "book", "#fec")));
    await fixture.app.render();
  });
  assert.equal(await count('[data-list="store"] .dm-row'), 60);
  await filter("store", "Livre 1799");
  await locate('[data-list="store"] .dm-row').filter({ hasText: "Livre 1799" }).waitFor();
  await filter("store", "");
  await click('[data-list="store"] [data-do="more"]');
  assert.equal(await count('[data-list="store"] .dm-row'), 120);
  for (const [width, height] of [[1200, 770], [1012, 650], [870, 565], [745, 520], [440, 620], [375, 530]]) {
    await p.setViewportSize({ width, height });
    await boot();
    const overflow = await read(() => [...document.querySelectorAll(".dm-root, .dm-pane, .dm-row, .dm-head, .dm-filters, .dm-tools, .dm-nav")]
      .filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 2).map(el => el.className));
    assert.deepEqual(overflow, [], `${width}×${height}`);
    if (width < 700) {
      await act("inventory");
      await locate('[data-side="inventory"]').waitFor({ state: "visible" });
      await click(".dm-browse");
      await click('[data-uuid="Actor.ship"]');
      await locate('[data-side="store"]').waitFor({ state: "visible" });
    }
  }
  console.log("OK · 800 objets supplémentaires et 6 tailles de fenêtre");
  assert.deepEqual(errors, []);
}

(async () => {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
    await scenarios(browser);
  } finally { await browser?.close(); server.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
