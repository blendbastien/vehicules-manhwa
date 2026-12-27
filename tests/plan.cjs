/* CHROMIUM=/chemin/vers/chromium node tests/plan.cjs, avec Playwright. */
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
  const house = () => read(() => fixture.house.toObject());
  const enter = async (view = "plan") => {
    await click(`[data-do="${view}"]`);
    await wait(`#vm-logement.vm-domaine .vm-atelier .lg-body.v-${view}`);
    assert.equal(await find(".application").count(), 1);
    assert.equal(await find(".dm-root").isVisible(), false);
  };
  const back = async () => {
    await act("storage");
    await wait("#vm-logement .dm-root");
    assert.equal(await find(".vm-atelier").count(), 0);
  };
  const room = id => `.lg-plan .lg-pr[data-room="${id}"]`;
  const selectRoom = id => click(`button[data-act="jump"][data-room="${id}"]`);
  const confirm = async (field, name) => {
    await find(`.dialog input[name="${field}"]`).fill(name);
    await click(".dialog .form-footer .default");
  };
  const boot = async (user = "player") => {
    await p.goto(`http://127.0.0.1:${server.address().port}/tests/fixture.html?user=${user}`);
    await p.waitForFunction(() => window.fixture?.ready);
    assert.equal(await find('[data-do="info"],[data-do="log"]').count(), 0);
  };

  await boot();
  const before = await house();
  await find("[data-select=character]").selectOption("Actor.ally");
  await find("[data-select=room]").selectOption("salon");
  await find("[data-filter=store]").fill("grimoire");
  await find("[data-filter=inventory]").fill("rune");
  await find("[data-filter=nav]").fill("refuge");
  // Vérifier aussi les images intermédiaires, même si la dernière image est correcte.
  await read(() => {
    const root = fixture.app.element;
    window.storageNode = root.querySelector(".dm-root");
    window.flashes = [];
    function check() {
      if (!root.isConnected || fixture.app.element !== root) return flashes.push("Fenêtre remplacée");
      const visible = [...root.querySelectorAll(".vm-atelier, .dm-root")].filter(el => el.offsetHeight > 0);
      if (visible.length !== 1) return flashes.push(visible.length ? "Vues superposées" : "Contenu vide");
      for (const node of [root, root.querySelector(".window-content"), visible[0]]) {
        if (node.getAnimations().length) return flashes.push("Animation de " + node.className);
      }
      requestAnimationFrame(check);
    }
    requestAnimationFrame(check);
  });
  for (const view of ["plan", "plan", "plan"]) {
    await enter(view);
    if (view === "plan") await selectRoom("reserve");
    await back();
    assert(await read(() => storageNode === document.querySelector(".dm-root")));
    assert.equal(await find("[data-select=character]").inputValue(), "Actor.ally");
    assert.equal(await find("[data-select=room]").inputValue(), "salon");
    assert.equal(await find("[data-filter=store]").inputValue(), "grimoire");
    assert.equal(await find("[data-filter=inventory]").inputValue(), "rune");
    assert.equal(await find("[data-filter=nav]").inputValue(), "refuge");
    await wait("[data-item=book]");
    await wait("[data-item=rune]");
  }
  await enter();
  await selectRoom("reserve");
  await p.keyboard.press("Escape");
  await wait(".dm-root");
  await enter();
  assert.equal(await find('[data-v="log"],[data-v="up"]').count(), 0);
  for (const tab of ["info", "acc", "plan"]) {
    await click(`.lg-tabs [data-v="${tab}"]`);
    await wait(`.lg-body.v-${tab}`);
  }
  assert.equal(await find("[data-act=tool], [data-act=addfloor], [data-rf]").count(), 0);
  await click(room("atelier"));
  await wait("[data-act=openroom][data-room=atelier]");
  await p.keyboard.press("ArrowRight");
  await selectRoom("reserve");
  await wait("[data-act=openroom][data-room=reserve]");
  assert.match(await find(".lg-selection").textContent(), /Élixir de minuit/);
  await act("openroom");
  await wait("[data-item=elixir]");
  await wait("[data-line=chest]");
  assert.equal(await find("[data-select=room]").inputValue(), "reserve");
  assert.equal(await find("[data-filter=store]").inputValue(), "");
  assert.equal(await find("[data-item=book]").count(), 0);
  assert.deepEqual(await house(), before);
  assert.deepEqual(await read(() => fixture.events.filter(([key]) => /^(update|create|delete)(Actor|Item)$/.test(key))), []);
  await enter();
  // Bouton de retour ajouté par Manhwa Sheet en plein écran.
  await read(async () => {
    const btn = document.createElement("button");
    btn.dataset.fs = "back";
    btn.textContent = "Retour";
    fixture.app.window.header.append(btn);
    await fixture.house.items.get("elixir").update({ name: "Élixir actualisé" });
  });
  await click('[data-fs="back"]');
  await wait(".dm-root");
  assert.match(await find("[data-item=elixir]").textContent(), /Élixir actualisé/);
  assert.deepEqual(await read(() => flashes), []);
  assert.deepEqual(await read(() => fixture.events.filter(([key]) => key.startsWith("close"))), []);
  console.log("OK · retours sans fermeture ni animation, filtres, trois onglets et ouverture de la réserve");

  await boot("viewer");
  const original = await house();
  await enter();
  assert.equal(await find("[data-v=acc], [data-act=editplan], [data-act=addroom], [data-act=addfloor], [data-act=tool]").count(), 0);
  await click(room("salon"));
  await selectRoom("reserve");
  await act("openroom");
  await wait("[data-item=elixir]");
  assert.equal(await find("[data-do=take], [data-do=move], [data-do=edit]").count(), 0);
  assert.deepEqual(await house(), original);
  console.log("OK · consultation et ouverture du stockage en lecture seule");

  await boot();
  await click('[data-uuid="Actor.ship"]');
  await enter();
  await selectRoom("cale");
  await act("openroom");
  await wait("[data-item=amber]");
  assert.equal(await find("[data-select=room]").inputValue(), "cale");
  assert.equal(await find("[data-item=sail]").count(), 0);
  console.log("OK · cale accessible depuis le plan du navire, équipement installé exclu");

  await boot();
  await enter();
  const background = () => find(".lg-plan").evaluate(el => getComputedStyle(el).backgroundImage);
  assert.equal(await background(), "none");
  await act("editplan");
  await wait(".lg-plan.ed");
  assert.match(await background(), /radial-gradient/);
  await act("sizing");
  await click("[data-show-grid]");
  assert.equal(await background(), "none");
  await click("[data-show-grid]");
  assert.match(await background(), /radial-gradient/);
  assert.deepEqual(await house(), before);
  const preset = find("[data-psz=preset]");
  const size = await preset.evaluate(el => [...el.options].find(o => +o.value.split("x")[0] > 24).value);
  const [cols, rows] = size.split("x");
  await preset.selectOption(size);
  await wait(`.lg-plan[data-cols="${cols}"]`);
  assert.equal(await find("[data-psz=rows]").inputValue(), String(Math.max(+rows, +await find("[data-psz=rows]").getAttribute("min"))));
  await act("sizing");
  console.log("OK · grille discrète en aménagement, masquage local et redimensionnement immédiat");
  await act("addfloor");
  await confirm("n", "Combles");
  await p.waitForFunction(() => fixture.house.system.floors.length === 2);
  const floor = (await house()).system.floors[1];
  assert.equal(floor.name, "Combles");
  await wait(`.lg-plan[data-floor="${floor.id}"]`);
  await act("addroom");
  await confirm("name", "Grenier");
  await p.waitForFunction(() => fixture.house.system.rooms.length === 4);
  const added = (await house()).system.rooms.find(r => r.name === "Grenier");
  assert.equal(added.floor, floor.id);
  await wait(room(added.id));
  await find("[data-plan-floor]").selectOption("f0");
  await wait(room("reserve"));
  assert.equal(await find(room(added.id)).count(), 0);
  await find("[data-plan-floor]").selectOption(floor.id);
  await wait(room(added.id));
  await click("[data-act=tool][data-tool=rect]");
  await wait(".lg-plan.drawing");
  await p.keyboard.press("Escape");
  await wait(".lg-plan.ed:not(.drawing)");
  await click("[data-act=tool][data-tool=rect]");
  const box = await find(".lg-plan").boundingBox();
  await p.mouse.move(box.x + .45 * box.width, box.y + .40 * box.height);
  await p.mouse.down();
  await p.mouse.move(box.x + .65 * box.width, box.y + .67 * box.height, { steps: 6 });
  await p.mouse.up();
  await confirm("name", "Bibliothèque");
  await p.waitForFunction(() => fixture.house.system.rooms.length === 5);
  const after = await house();
  const drawn = after.system.rooms.find(r => r.name === "Bibliothèque");
  assert.equal(drawn.shape, "rect");
  assert.equal(drawn.floor, floor.id);
  assert(drawn.w > 1 && drawn.h > 1);
  assert.deepEqual(after.system.rooms.slice(0, 3), before.system.rooms);
  assert.deepEqual(after.items, before.items);
  await act("undo");
  await find(room(drawn.id)).waitFor({ state: "detached" });
  await act("redo");
  await wait(room(drawn.id));
  await selectRoom(added.id);
  await act("inspmin");
  await wait(".lg-insp .lg-ib");
  await click(".lg-selection summary");
  await wait(".lg-selection .lg-add");
  assert.deepEqual((await house()).items, before.items);
  await act("editplan");
  await back();
  console.log("OK · création, changement d’étage et tracé sans altérer les pièces ou les objets existants");

  await boot();
  await read(async () => {
    await fixture.app.close();
    VEHICULES.atelier(fixture.house.uuid, "plan");
  });
  await wait(".lg-plan");
  await back();
  assert.equal(await find("[data-select=room]").inputValue(), "");
  assert.equal(await find(".application").count(), 1);
  console.log("OK · ouverture directe du plan sans stockage déjà affiché");

  for (const [width, height] of [[1200, 770], [870, 565], [745, 520], [440, 620], [375, 530]]) {
    await p.setViewportSize({ width, height });
    await boot();
    await enter();
    await selectRoom("reserve");
    for (const editing of [false, true]) {
      if (editing) await act("editplan");
      await wait(room("reserve"));
      const state = `${width}×${height} en ${editing ? "aménagement" : "consultation"}`;
      const overflow = await read(() => [...document.querySelectorAll(".vm-atelier, .lg-page, .lg-bar, .lg-body, .lg-stage, .lg-list")]
        .filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 2).map(el => el.className));
      assert.deepEqual(overflow, [], state);
      const rect = await find(room("reserve")).boundingBox();
      assert(rect.height >= 20 && rect.width >= 20, `Réserve réduite à ${rect.width} × ${rect.height} px, ${state}`);
      if (editing && width <= 745) {
        await act("big");
        await wait(".lg-body.wide");
        assert((await find(room("reserve")).boundingBox()).height > rect.height, state);
        await p.keyboard.press("Escape");
        await wait(".lg-list");
      }
    }
    await back();
  }
  console.log("OK · consultation, aménagement et retour sur cinq tailles de fenêtre");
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
