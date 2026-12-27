/* node tests/rangement.cjs (Playwright et Chromium installés localement). */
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
  const count = s => locate(s).count();
  const read = fn => p.evaluate(fn);
  const wait = fn => p.waitForFunction(fn);
  const picker = locate("[data-select=room]");
  const groups = locate("[data-do=only-room]");
  const rows = locate("[data-list=store] .dm-row");
  const filter = (key, q) => locate(`[data-filter="${key}"]`).fill(q);
  const boot = async (q = "") => {
    await p.goto(`http://127.0.0.1:${server.address().port}/tests/fixture.html${q}`);
    await wait(() => window.fixture?.ready);
  };
  await boot();
  const original = await read(() => fixture.house.toObject());
  assert.equal(await count('[data-do="log"], [data-do="info"]'), 0);
  assert.equal(await picker.inputValue(), "");
  assert.equal(await picker.locator("option:checked").textContent(), "Lieu entier");
  assert.equal(await rows.count(), 7);
  assert.equal(await groups.count(), 0);

  await act("group-rooms");
  assert.deepEqual(await groups.evaluateAll(buttons => buttons.map(b => b.dataset.room)), ["_g", "atelier", "reserve", "salon"]);
  assert.deepEqual(await rows.evaluateAll(items => items.map(r => r.dataset.room)), ["_g", "atelier", "atelier", "reserve", "reserve", "reserve", "salon"]);
  await filter("store", "ELIXIR");
  await wait(() => document.querySelectorAll("[data-do=only-room]").length === 1);
  assert.equal(await rows.count(), 1);
  await click('[data-do=only-room][data-room=reserve]');
  assert.equal(await picker.inputValue(), "reserve");
  assert.equal(await rows.count(), 3);
  assert.equal(await count("[data-line=chest]"), 1);
  await act("all-rooms");
  assert.equal(await picker.inputValue(), "");
  assert.equal(await groups.count(), 4);
  assert.deepEqual(await read(() => fixture.house.toObject()), original);

  await click('[data-item=sword] [data-do=give]');
  await wait(() => !fixture.hero.items.has("sword"));
  assert.equal(await read(() => fixture.house.items.find(i => i.name === "Épée de l’aube").getFlag("vehicules-manhwa", "room")), "_g");
  await click('[data-do=only-room][data-room=salon]');
  await click('[data-item=boat] [data-do=give]');
  await wait(() => !fixture.hero.items.has("boat"));
  assert.equal(await read(() => fixture.house.items.find(i => i.name === "Barque en chêne").getFlag("vehicules-manhwa", "room")), "salon");
  await act("all-rooms");
  assert.equal(await groups.count(), 4);
  await act("group-rooms");
  assert.equal(await groups.count(), 0);
  assert.equal(await rows.count(), 9);
  assert.deepEqual(await read(() => fixture.house.system.log), original.system.log);
  console.log("OK · lieu entier, groupes, filtre, mobilier, dépôt général et dépôt ciblé");

  await click('[data-uuid="Actor.ship"]');
  assert.equal(await picker.locator("option:checked").textContent(), "Véhicule entier");
  await act("group-rooms");
  assert.equal(await groups.count(), 1);
  assert.equal(await groups.first().getAttribute("data-room"), "cale");
  assert.equal(await count("[data-item=sail]"), 0);
  await picker.selectOption("cabine");
  assert.equal(await rows.count(), 0);
  await act("all-rooms");
  assert.equal(await rows.count(), 1);
  await boot("?user=viewer");
  await act("group-rooms");
  await click('[data-do=only-room][data-room=reserve]');
  assert.equal(await rows.count(), 3);
  assert.equal(await count("[data-do=give],[data-do=take],[data-do=edit],[data-do=move]"), 0);
  console.log("OK · zones vides, pièces installées exclues et consultation sans droits d’écriture");

  await boot();
  await read(async () => {
    const { house, item } = fixture;
    await house.update({
      "system.floors": [...house.system.floors, { id: "f1", name: "Étage <1>" }],
      "system.rooms": [...house.system.rooms, { id: "haut", name: "Réserve", floor: "f1", lines: [{ id: "bag", t: "Sac en lin", q: 1 }] }]
    });
    await house.createEmbeddedDocuments("Item", Array.from({ length: 95 }, (_, n) =>
      item(null, "Livre " + (n + 1000), 1, "book", "#fec", "C", "reserve")));
    await fixture.app.render();
  });
  await act("group-rooms");
  assert.equal(await rows.count(), 60);
  await click('[data-list="store"] [data-do=more]');
  assert.equal(await rows.count(), 103);
  assert.equal(await groups.count(), 5);
  assert.equal(await locate('[data-do=only-room][data-room=haut] span').textContent(), "Étage <1> · Réserve");
  await filter("store", "Étage <1>");
  await wait(() => document.querySelectorAll("[data-list=store] .dm-row").length === 1);
  assert.equal(await rows.first().getAttribute("data-line"), "bag");
  console.log("OK · homonymes, étages, recherche et limite de 60 lignes par page");

  for (const [width, height] of [[1200, 770], [1012, 650], [745, 520], [440, 620], [375, 530]]) {
    await p.setViewportSize({ width, height });
    await boot();
    await act("group-rooms");
    const overflow = await read(() => [...document.querySelectorAll(".dm-root, .dm-pane, .dm-panel-top, .dm-room-heading, .dm-filters")]
      .filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 2).map(el => el.className));
    assert.deepEqual(overflow, [], width + " × " + height);
    await click('[data-do=only-room][data-room=atelier]');
    await act("all-rooms");
  }
  console.log("OK · tri et retour au lieu entier sur cinq tailles de fenêtre");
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
