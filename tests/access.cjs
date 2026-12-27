/* CHROMIUM=/chemin/vers/chromium node tests/access.cjs, avec Playwright. */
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
  const wait = s => find(s).waitFor({ state: "visible" });
  const read = fn => p.evaluate(fn);
  const boot = async (q = "") => {
    await p.goto(`http://127.0.0.1:${server.address().port}/tests/fixture.html${q}`);
    await p.waitForFunction(() => window.fixture?.ready);
  };
  const openShip = async () => {
    await read(() => { fixture.ship.sheet.render(true); });
    await click('.vm-tabs [data-tab="access"]');
    await wait(".vm-share");
    assert.equal(await find('[data-tab="log"], .vm-arow').count(), 0);
  };
  const player = find("[data-share-user]");
  const level = find("[data-share-level]");
  const manager = find("[data-share-owner]");
  const panel = find(".vm-share");
  const checkFrame = async () => {
    assert.equal(await find(".vm-share table, .vm-share tr").count(), 0);
    assert.equal(await find(".vm-share select:visible").count(), 2);
    assert(await panel.evaluate(el => el.scrollWidth <= el.clientWidth && el.clientHeight < 320));
  };

  await boot();
  await read(() => {
    for (let n = 0; n < 100; n++) fixture.users.add({ id: `u${n}`, name: `Test <joueur> ${n}`, isGM: false, active: false });
    fixture.house.ownership.u2 = 1;
  });
  const original = await read(() => fixture.house.toObject());
  await click('[data-do="access"]');
  await wait(".vm-share");
  await checkFrame();
  assert.equal(await player.locator('option[value="player"], option[value="gm"]').count(), 0);
  assert.equal(await player.locator('option[value^="u"]').count(), 100);
  await player.selectOption("u2");
  assert.equal(await level.inputValue(), "limited");
  await player.selectOption("viewer");
  assert.equal(await level.inputValue(), "view");
  await player.selectOption("u3");
  assert.equal(await level.inputValue(), "none");
  assert.deepEqual(await read(() => fixture.house.toObject()), original);
  for (const [value, n] of [["edit", 3], ["view", 2], ["none", 0]]) {
    await level.selectOption(value);
    await p.waitForFunction(n => fixture.house.ownership.u3 === n, n);
    await p.waitForFunction(() => !document.querySelector(".vm-share").inert);
    await p.waitForFunction(value => document.querySelector("[data-share-level]").value === value, value);
    assert.equal(await player.inputValue(), "u3");
  }
  assert.deepEqual(await read(() => fixture.house.system), original.system);
  assert.equal(await read(() => fixture.house.ownership.player), 3);
  assert.equal(await read(() => fixture.house.ownership.viewer), 2);
  assert.equal(await read(() => fixture.house.ownership.u2), 1);
  console.log("OK · 102 joueurs, deux champs visibles, changements ciblés et historique préservé");

  await boot();
  await read(() => {
    fixture.users.add({ id: "guest", name: "Invitée", isGM: false });
    fixture.users.add({ id: "friend", name: "Contact", isGM: false });
    fixture.users.add({ id: "group", name: "Membre du groupe", isGM: false });
    fixture.hero.system.carnet = { friends: [{ folder: true, children: [{ uuid: fixture.tower.uuid }] }] };
    fixture.tower.ownership.friend = 3;
    fixture.ally.ownership.group = 3;
  });
  await openShip();
  await checkFrame();
  const candidates = await player.locator("option").evaluateAll(options => options.map(o => o.value));
  assert.deepEqual(candidates.sort(), ["", "friend", "group", "viewer"]);
  assert.equal(await manager.count(), 0);
  await player.selectOption("group");
  await level.selectOption("view");
  await p.waitForFunction(() => fixture.ship.ownership.group === 2);
  assert.deepEqual(await read(() => fixture.ship.system.log), []);
  console.log("OK · véhicule partagé avec un groupe et des amis, sans joueur extérieur");

  await boot("?user=viewer");
  await openShip();
  await player.selectOption("viewer");
  assert.equal(await level.isDisabled(), true);
  assert.equal(await manager.count(), 0);
  await boot("?user=gm");
  await openShip();
  await click(".vm-share-admin summary");
  await manager.selectOption("viewer");
  await p.waitForFunction(() => fixture.ship.system.owner === "viewer");
  assert.equal(await read(() => fixture.ship.ownership.viewer), 3);
  console.log("OK · lecture seule et changement de propriétaire par le MJ");

  await p.setViewportSize({ width: 390, height: 640 });
  await boot("?gm=0");
  await click('[data-do="access"]');
  await wait(".vm-share");
  await checkFrame();
  await player.selectOption("viewer");
  await level.selectOption("edit");
  await p.waitForFunction(() => fixture.messages.some(m => m.message.includes("Aucun MJ connecté")));
  assert.equal(await level.inputValue(), "view");
  assert.equal(await read(() => fixture.house.ownership.viewer), 2);
  assert.deepEqual(errors, []);
  console.log("OK · fenêtre étroite et retour au droit d’origine en l’absence du MJ");
}

(async () => {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
    await scenarios(browser);
  } finally { await browser?.close(); server.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
