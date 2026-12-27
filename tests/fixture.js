/**
 * Simulation locale, à ouvrir via HTTP dans Chromium.
 * /tests/fixture.html?user=player|viewer|gm&gm=0 (MJ hors ligne si gm=0)
 * Les documents et les réglages sont recréés à chaque chargement.
 */
const params = new URLSearchParams(location.search);
const manifest = await (await fetch("../module.json")).json();
await Promise.all(manifest.styles.map(path => new Promise((resolve, reject) => {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "../" + path;
  link.onload = resolve;
  link.onerror = reject;
  document.head.append(link);
})));
const MOD = manifest.id;
const fixture = window.fixture = { ready: false, messages: [], events: [], opened: [], controls: { tokens: { tools: {} } } };
const clone = v => structuredClone(v);
const randomID = (n = 16) => crypto.randomUUID().replaceAll("-", "").slice(0, n);
const escapeHTML = v => String(v ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[c]);
function setProperty(obj, path, value) {
  const keys = path.split(".");
  const last = keys.pop();
  for (const k of keys) obj = obj[k] ??= {};
  if (last.startsWith("-=")) delete obj[last.slice(2)];
  else obj[last] = value;
  return true;
}
function applyChanges(doc, changes) {
  for (const [k, v] of Object.entries(changes)) {
    if (k === "_id") continue;
    if (v && v.constructor === Object && doc[k] && !k.includes(".")) applyChanges(doc[k], v);
    else setProperty(doc, k, clone(v));
  }
}

class Collection extends Map {
  [Symbol.iterator]() { return this.values(); }
  get contents() { return [...this.values()]; }
  find(fn) { return this.contents.find(fn); }
  filter(fn) { return this.contents.filter(fn); }
  map(fn) { return this.contents.map(fn); }
  some(fn) { return this.contents.some(fn); }
  add(doc) { this.set(doc.id, doc); return doc; }
}
const listeners = new Map();
window.Hooks = {
  on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return fn;
  },
  off(event, fn) { listeners.get(event)?.delete(fn); },
  once(event, fn) {
    const run = (...args) => { Hooks.off(event, run); return fn(...args); };
    return Hooks.on(event, run);
  },
  callAll(event, ...args) {
    fixture.events.push([event, args[0]?.uuid ?? args[0]?.id ?? args[0]?.key]);
    return Promise.all(Array.from(listeners.get(event) || [], fn => fn(...args)));
  }
};

const instances = new Map(), sheets = new Map();
let zIndex = 100;
class ApplicationV2 {
  constructor(options = {}) {
    this.options = { ...this.constructor.DEFAULT_OPTIONS, ...options };
    this.document = options.document;
    this.id = this.options.id || this.constructor.name + "-" + (this.document?.id || randomID());
    this.rendered = false;
    this.position = { width: 580, height: 480, ...this.options.position };
  }
  get title() { return this.options.window?.title || this.document?.name || ""; }
  bringToFront() { if (this.element) this.element.style.zIndex = ++zIndex; }
  setPosition(next = {}) {
    Object.assign(this.position, next);
    const { width, height, left, top } = this.position;
    const w = Math.min(innerWidth, Number(width) || 580);
    const h = Math.min(innerHeight, Number(height) || this.element.offsetHeight);
    Object.assign(this.element.style, {
      width: w + "px", height: height === "auto" ? "auto" : h + "px", maxHeight: "100dvh",
      left: (left ?? (innerWidth - w) / 2) + "px", top: (top ?? (innerHeight - h) / 2) + "px"
    });
    return this.position;
  }
  async render(options = {}) {
    const first = !this.rendered;
    if (first) {
      this.rendered = true;
      instances.set(this.id, this);
      const el = this.element = document.createElement(this.options.tag || "section");
      el.classList.add("application", ...(this.options.classes || []));
      el.id = this.id;
      el.innerHTML = `<header class="window-header"><i class="window-icon ${escapeHTML(this.options.window?.icon)}"></i>
        <h1 class="window-title"></h1><button class="header-control" type="button" data-action="close" aria-label="Fermer">×</button></header>
        <section class="window-content"></section>`;
      this.window = { header: el.firstElementChild, content: el.lastElementChild, title: el.querySelector(".window-title") };
      this.window.header.querySelector("button").onclick = () => this.close();
      el.addEventListener("pointerdown", () => this.bringToFront());
      document.body.append(el);
      this.setPosition();
    }
    if (first || options === true || options.force) this.bringToFront();
    this.window.title.textContent = this.title;
    const context = await this._prepareContext?.(options) ?? {};
    const html = await this._renderHTML(context, options);
    if (!this.rendered) return this;
    await this._replaceHTML(html, this.window.content, options);
    if (first) await this._onFirstRender?.(context, options);
    await this._onRender?.(context, options);
    await Hooks.callAll("render" + this.constructor.name, this, this.element, context);
    return this;
  }
  async close(options = {}) {
    if (!this.rendered) return;
    this.rendered = false;
    instances.delete(this.id);
    this.element.remove();
    await this._onClose?.(options);
    await Hooks.callAll("close" + this.constructor.name, this);
  }
  _onClose() {}
}
class ActorSheetV2 extends ApplicationV2 {
  get actor() { return this.document; }
  get isEditable() { return this.document.isOwner; }
}
class DialogV2 extends ApplicationV2 {
  static wait(opts) {
    const dialog = new DialogV2({ ...opts, classes: ["dialog", ...(opts.classes || [])],
      position: { width: 520, height: "auto", ...opts.position } });
    dialog.shade = document.createElement("div");
    dialog.shade.className = "backdrop";
    dialog.shade.style.zIndex = ++zIndex;
    document.body.append(dialog.shade);
    return new Promise((resolve, reject) => {
      dialog.resolve = resolve;
      dialog.render({ force: true }).catch(reject);
    });
  }
  static confirm(opts) {
    return this.wait({ ...opts, buttons: [
      { action: "yes", label: "Oui", callback: () => true, ...opts.yes },
      { action: "no", label: "Non", callback: () => false, ...opts.no }
    ] });
  }
  static prompt(opts) {
    return this.wait({ ...opts, buttons: [{ action: "ok", label: "Valider", default: true, ...opts.ok }] });
  }
  _renderHTML() { return this.options.content; }
  _replaceHTML(html, content) {
    content.innerHTML = '<form class="dialog-form"><div class="dialog-content"></div><footer class="form-footer"></footer></form>';
    const form = content.firstElementChild;
    form.firstElementChild.innerHTML = html;
    const choices = this.options.buttons;
    for (const c of choices) {
      const btn = document.createElement("button");
      btn.type = "submit";
      btn.dataset.action = c.action;
      btn.textContent = c.label;
      if (c.default) btn.className = "default";
      if (["cancel", "no"].includes(c.action)) btn.formNoValidate = true;
      form.lastElementChild.append(btn);
    }
    form.onsubmit = async ev => {
      ev.preventDefault();
      const btn = ev.submitter || form.querySelector(".default") || form.querySelector("button");
      const c = choices.find(x => x.action === btn.dataset.action);
      const result = c.callback ? await c.callback(ev, btn, this) : c.action;
      this.resolve(result);
      await this.close();
    };
    this.element.onkeydown = ev => {
      if (ev.key === "Escape") { ev.stopPropagation(); this.close(); }
    };
    this.setPosition();
    this.options.render?.({ target: this }, this);
    form.querySelector("[autofocus],input:not([type=hidden]),select,button")?.focus();
  }
  _onClose() { this.shade.remove(); this.resolve(null); }
}
const DocumentSheetConfig = {
  registerSheet(_doc, _mod, Sheet, { types }) { for (const t of types) sheets.set(t, Sheet); }
};
const permissions = { NONE: 0, LIMITED: 1, OBSERVER: 2, OWNER: 3 };
window.CONST = { DOCUMENT_OWNERSHIP_LEVELS: permissions };
window.CONFIG = { Actor: { dataModels: {} } };
window.foundry = {
  applications: { instances, api: { ApplicationV2, DialogV2 }, sheets: { ActorSheetV2 }, apps: { DocumentSheetConfig },
    ux: { TextEditor: { implementation: { getDragEventData: ev => JSON.parse(ev.dataTransfer.getData("text/plain")) } } } },
  data: { fields: {} }, abstract: { TypeDataModel: class {} },
  utils: { randomID, escapeHTML, deepClone: clone, setProperty, getProperty: (obj, path) => path.split(".").reduce((o, k) => o?.[k], obj) }
};

const actors = new Collection(), users = new Collection(), folders = new Collection(), items = new Collection();
const player = users.add({ id: "player", name: "Léonie", color: "#8ce1ff", active: true, isGM: false });
const viewer = users.add({ id: "viewer", name: "Sacha", color: "#a1e5b3", active: true, isGM: false });
const gm = users.add({ id: "gm", name: "MJ", isGM: true, active: params.get("gm") !== "0" });
const homeUser = users.get(params.get("user")) || player;
Object.defineProperty(users, "activeGM", { get: () => gm.active ? gm : undefined });

const settings = new Map(), values = new Map(), socketListeners = new Map();
window.game = {
  user: homeUser, users, actors, folders, items, modules: new Map([[MOD, { ...manifest, active: true }]]),
  documentTypes: { Actor: Object.keys(manifest.documentTypes.Actor).map(t => MOD + "." + t) },
  settings: {
    settings, storage: new Map(),
    register(id, key, spec) { settings.set(id + "." + key, spec); values.set(id + "." + key, clone(spec.default)); },
    get: (id, key) => values.get(id + "." + key),
    async set(id, key, v) {
      const k = id + "." + key;
      values.set(k, v);
      await settings.get(k)?.onChange?.(v);
      await Hooks.callAll("updateSetting", { key: k, value: v });
      return v;
    }
  },
  // Le même navigateur joue alternativement les deux rôles, sans réseau ni serveur Foundry.
  socket: {
    on(channel, cb) { socketListeners.set(channel, cb); },
    emit(channel, message) {
      const recipient = message.op === "reply" ? homeUser : gm;
      if (!recipient.active) return;
      setTimeout(async () => {
        game.user = recipient;
        try { await socketListeners.get(channel)?.(clone(message)); }
        finally { game.user = homeUser; }
      }, 0);
    }
  }
};
window.ui = { notifications: {}, actors: { render() {} } };
for (const level of ["info", "warn", "error"]) ui.notifications[level] = message => {
  fixture.messages.push({ level, message });
};
window.MANHWA = {
  parties: () => [{ id: "dawn", name: "Les Veilleurs", members: [{ uuid: "Actor.hero" }, { uuid: "Actor.ally" }] }],
  config: () => ({ ranks: [{ key: "C", color: "#b891ff" }, { key: "B", color: "#eac05c" }] })
};

class Doc {
  constructor(data) {
    this._id = data._id || randomID();
    this.name = data.name;
    this.type = data.type;
    this.img = data.img;
    this.flags = clone(data.flags || {});
    this.system = clone(data.system || {});
    Object.defineProperty(this.system, "toObject", { value() { return clone(this); } });
  }
  get id() { return this._id; }
  get uuid() { return (this.parent ? this.parent.uuid + "." : "") + this.documentName + "." + this.id; }
  get isOwner() { return this.testUserPermission(game.user, "OWNER"); }
  get visible() { return this.testUserPermission(game.user, "LIMITED"); }
  getFlag(scope, key) { return this.flags[scope]?.[key]; }
  setFlag(scope, key, value) { return this.update({ [`flags.${scope}.${key}`]: value }); }
  unsetFlag(scope, key) { return this.update({ [`flags.${scope}.-=${key}`]: null }); }
  toObject() {
    const { _id, name, img, type, flags, system } = this;
    return clone({ _id, name, img, type, flags, system });
  }
  toDragData() { return { type: this.documentName, uuid: this.uuid }; }
  async update(changes, options = {}) {
    if (!this.isOwner) throw new Error("Écriture refusée sur " + this.uuid);
    applyChanges(this, changes);
    await this.changed("update", changes, options);
    return this;
  }
  async changed(action, ...args) {
    await Hooks.callAll(action + this.documentName, this, ...args, game.user.id);
    const sheet = (this.parent || this)._sheet;
    if (sheet?.rendered) await sheet.render();
  }
}
class Item extends Doc {
  documentName = "Item";
  constructor(data, parent = null) {
    super({type: "item", ...data});
    this.parent = parent;
    this.sheet = { render: () => { fixture.opened.push(this.uuid); } };
  }
  testUserPermission(user, level) { return this.parent ? this.parent.testUserPermission(user, level) : user.isGM; }
  async delete(options = {}) {
    if (!this.isOwner) throw new Error("Suppression refusée sur " + this.uuid);
    const docs = this.parent?.items || items;
    if (!docs.delete(this.id)) throw new Error("Objet déjà supprimé");
    await this.changed("delete", options);
    return this;
  }
}
class Actor extends Doc {
  documentName = "Actor";
  constructor(data) {
    super(data);
    this.ownership = { default: 0, ...data.ownership };
    this.items = new Collection();
    for (const it of data.items || []) this.items.add(new Item(it, this));
    this.folder = data.folder;
  }
  get hasPlayerOwner() { return users.some(u => !u.isGM && this.testUserPermission(u, "OWNER")); }
  get permission() { return game.user.isGM ? 3 : this.ownership[game.user.id] ?? this.ownership.default; }
  testUserPermission(user, level) {
    return user.isGM || (this.ownership[user.id] ?? this.ownership.default) >= (permissions[level] ?? level);
  }
  get sheet() {
    const Sheet = sheets.get(this.type);
    return this._sheet ??= Sheet ? new Sheet({ document: this }) : { render: () => { fixture.opened.push(this.uuid); } };
  }
  toObject() {
    return { ...super.toObject(), ownership: clone(this.ownership), items: this.items.map(i => i.toObject()) };
  }
  static async create(data, options = {}) {
    const actor = actors.add(new Actor(data));
    await actor.changed("create", options);
    return actor;
  }
  async delete(options = {}) {
    if (!this.isOwner) throw new Error("Suppression refusée sur " + this.uuid);
    actors.delete(this.id);
    if (this._sheet?.rendered) await this._sheet.close();
    await this.changed("delete", options);
    return this;
  }
  async createEmbeddedDocuments(type, docs, options = {}) {
    if (type !== "Item" || !this.isOwner) throw new Error("Création refusée sur " + this.uuid);
    const created = [];
    for (const data of docs) {
      const item = new Item({ ...data, _id: options.keepId ? data._id : undefined }, this);
      if (this.items.has(item.id)) throw new Error("Identifiant déjà présent");
      this.items.add(item);
      created.push(item);
      await item.changed("create", options);
    }
    return created;
  }
  updateEmbeddedDocuments(type, changes, options) {
    return Promise.all(changes.map(d => this.items.get(d._id).update(d, options)));
  }
  deleteEmbeddedDocuments(type, ids, options) {
    return Promise.all(ids.map(id => this.items.get(id).delete(options)));
  }
}
window.Actor = Actor;
window.Item = Item;
window.Folder = { create: async data => folders.add(new Doc(data)) };
window.fromUuidSync = uuid => {
  const [type, id, sub, item] = String(uuid).split(".");
  if (type === "Item") return items.get(id);
  const a = actors.get(id);
  return sub === "Item" ? a?.items.get(item) : a;
};
window.fromUuid = async uuid => fromUuidSync(uuid);

// Ressources locales. Des identifiants fixes permettent de cibler les objets après chaque rechargement.
const symbols = {
  gem: "M5 18 13 9H35L43 18 24 40Z M5 18H43 M13 9 18 18 24 40 30 18 35 9 M18 18 24 9 30 18",
  sword: "M10 38 18 30M10 25 23 38M17 25 34 8 41 7 40 14 23 31ZM20 28 36 12M6 38 10 34 14 38 10 42Z",
  flask: "M18 7H30V12H18ZM20 12V20Q3 39 17 41H31Q45 39 28 20V12ZM14 29Q19 27 24 29T34 29M21 34H22M27 37H28",
  book: "M10 9 35 6V35L10 38V9M10 38Q8 42 13 42L39 39V10L35 11M15 9V37M25 14 30 21 25 28 20 21Z",
  house: "M4 23 24 6 44 23M10 18V40H38V18M20 40V26H28V40M31 12V7H36V16",
  ship: "M4 30H44L37 39H12ZM23 30V6L7 25H23M28 11 39 24H28ZM8 43H40",
  person: "M17 16a7 8 0 1 0 14 0a7 8 0 1 0 -14 0M9 39Q10 25 24 25T39 39Z",
  shield: "M24 6 39 12V24Q39 34 24 42 9 34 9 24V12ZM24 6V42M9 19H39",
  leaf: "M7 40 31 16M14 33Q4 19 23 13L40 6Q39 43 14 33ZM20 27V18M25 22H33",
  star: "M24 4 29 18 43 24 29 30 24 44 19 30 5 24 19 18ZM24 17 29 24 24 31 19 24Z"
};
function icon(key, color = "#7ddaff") {
  return "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
    <defs><radialGradient id="g"><stop stop-color="${color}" stop-opacity=".33"/><stop offset="1" stop-color="#081125"/></radialGradient></defs>
    <rect width="48" height="48" rx="8" fill="#081125"/><rect width="48" height="48" rx="8" fill="url(#g)"/>
    <path d="${symbols[key]}" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" fill="none"/></svg>`);
}
const item = (_id, name, quantity, pic, color, rank = "C", room = null) => ({
  _id, name, type: "item", img: icon(pic, color),
  system: { quantity, rank, category: "item", description: "", equipped: false, extra: {} },
  flags: room ? { [MOD]: { room } } : {}
});
const room = (id, name, kind, x, y, w, h, lines = []) => ({ id, name, kind, x, y, w, h, lines, floor: "f0", notes: "" });
const property = (_id, name, ownership, system, stock) => actors.add(new Actor({
  _id, name, type: MOD + ".property", ownership, img: icon("house"),
  system: { kind: "house", status: "owned", owner: "player", holders: [], floors: [{ id: "f0", name: "Rez-de-chaussée" }],
    rooms: [], general: [], place: {}, notes: "", log: [], upgrades: [], ...system },
  items: stock
}));
const owner = { player: 3, viewer: 2 };
const house = property("house", "Refuge de l’Aube", owner, {
  place: { label: "Castleblack · Quartier des arches" },
  holders: [{ k: "actor", id: "Actor.hero", name: "Élise" }],
  notes: "La clef de la cave est suspendue près de la cheminée.",
  price: "12000",
  rooms: [
    room("reserve", "Réserve", "stock", 2, 2, 8, 5, [{ id: "chest", t: "Coffre en chêne", q: 2, px: .25, py: .48 }]),
    room("atelier", "Atelier", "atelier", 2, 7, 8, 5),
    room("salon", "Salon", "salon", 10, 2, 12, 10)
  ],
  log: [{ k: "deposit", t: 1782264600000, u: "Léonie", txt: "Élixir de minuit ×5 déposé dans la réserve." }]
}, [
  item("elixir", "Élixir de minuit", 5, "flask", "#ce9aff", "B", "reserve"),
  item("blade", "Dague de givre", 1, "sword", "#77daff", "A"),
  item("crystal", "Cristal de mana", 12, "gem", "#68e9ff", "C", "atelier"),
  item("book", "Grimoire des marées", 1, "book", "#ffd476", "B", "salon"),
  item("leaf", "Feuille de lune", 7, "leaf", "#71e5ae", "D", "reserve"),
  item("aegis", "Égide du crépuscule", 1, "shield", "#ffad80", "A", "atelier")
]);
Object.assign(house.items.get("elixir").flags[MOD], { px: .66, py: .45, mk: "icon" });
const ship = actors.add(new Actor({
  _id: "ship", type: MOD + ".vehicle", name: "L’Épervier", img: icon("ship", "#8af7e7"), ownership: owner,
  system: { owner: "player", family: "drakkar", env: "sea", rank: "C", size: "m", showCrew: true,
    base: { hull: 190, armor: 4, speed: 26, handling: 5, firepower: 7, cargo: 3000, crew: 12, passengers: 10, autonomy: 240, comfort: 2 },
    slotsOverride: {}, posts: [{ id: "captain", name: "Capitaine", uuid: "Actor.hero" }],
    docked: [], hull: 160, hullStage: 1, log: [], general: [], floors: [{ id: "f0", name: "Pont principal" }],
    rooms: [room("cale", "Cale", "cale", 3, 3, 11, 8), room("cabine", "Cabine", "cabine", 14, 3, 6, 8)] },
  items: [
    item("amber", "Ambre des profondeurs", 4, "gem", "#ffbe6e", "C", "cale"),
    { ...item("sail", "Voile de tempête", 1, "ship", "#a9eaff"), flags: {
      [MOD]: { slot: "propulsion", env: ["sea"], bonus: { speed: 4 } },
      "last-horizon-catalogue": { id: "sail1", vp: { slot: "propulsion", env: ["sea"], bonus: { speed: 4 } } }
    } }
  ]
}));
const hero = actors.add(new Actor({
  _id: "hero", name: "Élise", type: "character", img: icon("person"), ownership: { player: 3 },
  system: { equippedTitles: ["title"], equippedTitle: "title", equippedBags: ["bag"], equippedBag: "bag" },
  items: [
    item("potion", "Potion de soin", 8, "flask", "#ff91b5", "D"),
    item("sword", "Épée de l’aube", 1, "sword", "#ffdb86", "A"),
    item("title", "Gardienne des remparts", 1, "star", "#ffdb86"),
    item("bag", "Sac du voyageur", 1, "book", "#ffa779"),
    { ...item("boat", "Barque en chêne", 1, "ship"), flags: { "last-horizon-catalogue": { id: "boat1", t: "vehicle", cat: "Nautique", sub: "Rame", rang: "F" } } }
  ]
}));
const ally = actors.add(new Actor({
  _id: "ally", name: "Nolan", type: "character", img: icon("person", "#a4ebc9"), ownership: { player: 3, viewer: 3 },
  items: [item("rune", "Rune du vent", 3, "star", "#9dffd6", "C")]
}));
player.character = hero;
viewer.character = ally;
const tower = property("tower", "Tour de l’Observatoire", { player: 2, viewer: 3 }, { owner: "viewer", kind: "base" },
  [item("key", "Sceau d’argent", 1, "star", "#d0deff")]);
const hidden = property("hidden", "Crypte secrète", {}, { owner: "gm" },
  [item("relic", "Relique interdite", 1, "gem", "#ce9aff")]);
items.add(new Item(item("world", "Pierre de rappel", 1, "gem", "#c89ffa")));
Object.assign(fixture, { actors, users, items, item, house, ship, hero, ally, tower, hidden, player, viewer, gm });
await import("../scripts/main.js");
await Hooks.callAll("init");
await Hooks.callAll("ready");
await Hooks.callAll("getSceneControlButtons", fixture.controls);
fixture.app = VEHICULES.logement("Actor.house");
await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
fixture.ready = true;
