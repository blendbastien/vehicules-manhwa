/* Entrée unique de Domaine. Les documents restent ceux des versions 2.x. */
import { MOD } from "./data.js";
import { esc, isVehicle, myCharacters, slotOf } from "./core.js";
import { Atelier, newProperty } from "./logement.js";
import { Garage, newVehicle, putInService } from "./garage.js";
import { canEdit, copyTemplate, editLine, exchange, GENERAL, isStore, readable, relocate, roomLabels } from "./storage.js";
import { entries, listHtml, navigation, PAGE, renderStorage, statusHtml } from "./domain-view.js";

const { ApplicationV2, DialogV2 } = foundry.applications.api;
const ID = "vm-logement";
const instance = () => foundry.applications.instances.get(ID);
const current = (group, uuid) => group.find(a => a.uuid === uuid);
const report = error => {
  console.error(MOD, error);
  ui.notifications.warn(esc(error?.message || "Action impossible."));
};

async function addVehicle() {
  const storage = true;
  if (!game.user.isGM) return putInService({ storage });
  const result = await DialogV2.wait({
    classes: ["vm-dialog", "dm-dialog"], window: { title: "Ajouter un véhicule" },
    content: "<p>Crée un véhicule ou mets en service un modèle acheté dans le Catalogue.</p>",
    buttons: [
      { action: "new", label: "Créer", icon: "fa-solid fa-plus", default: true },
      { action: "service", label: "Mettre en service", icon: "fa-solid fa-anchor" }
    ], rejectClose: false
  });
  if (result === "new") return newVehicle({ storage });
  if (result === "service") return putInService({ storage });
}

export class Domaine extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: ID, classes: ["vm-domaine", "ms-fsable", "ms-fs-band"],
    window: { title: "Domaine", icon: "fa-solid fa-boxes-stacked", resizable: true },
    position: { width: 1160, height: 720 }
  };

  static open(sel, atelier = null) {
    const app = instance() || new Domaine({
      position: { width: Math.min(1160, innerWidth - 24), height: Math.min(720, innerHeight - 36) }
    });
    app.#leavePlan();
    const uuid = sel?.uuid || sel;
    if (uuid && (!atelier || uuid !== app.sel)) {
      app.#select(uuid);
      app.#dirty = true;
    }
    if (atelier) {
      app.atelier = atelier;
      atelier.host = app;
    }
    app.render({ force: !app.rendered });
    if (app.rendered) app.bringToFront?.();
    return app;
  }

  sel = "";
  room = "";
  groupRooms = false;
  locations = new Map();
  char = "";
  tab = "store";
  notice = "";
  stores = [];
  chars = [];
  filters = { inventory: "", store: "", nav: "" };
  limit = { inventory: PAGE, store: PAGE, nav: PAGE };
  #pending = false;
  #dirty = true;
  atelier = null;

  #leavePlan() {
    this.atelier?.dispose();
    this.atelier = null;
  }

  showStorage(room) {
    this.#leavePlan();
    clearTimeout(this.#timer);
    if (room) {
      this.#select(this.sel, room);
      this.#dirty = true;
    }
    return this.render();
  }

  #timer;
  #paint;
  #statusTimer;

  get store() { return current(this.stores, this.sel); }
  get doc() { return this.store; }
  get character() { return current(this.chars, this.char); }

  #select(uuid, room = "", filter = "") {
    if (uuid !== this.sel) this.groupRooms = false;
    this.sel = uuid;
    this.room = room;
    this.notice = this.filters.nav = "";
    this.filters.store = filter;
    this.tab = "store";
    this.limit.store = this.limit.nav = PAGE;
  }

  async _renderHTML() {
    if (this.atelier?.doc) return { plan: this.atelier, html: this.atelier.html() };
    if (this.atelier) {
      this.#leavePlan();
      this.#dirty = true;
    }
    // Retour immédiat si le contenu et les droits n’ont pas changé.
    if (!this.#dirty && this.element?.querySelector(".vm-atelier") &&
        this.element.querySelector(".dm-root")?.dataset.sel === this.sel &&
        readable(this.store)) return { html: null };
    this.stores = game.actors.filter(a => isStore(a) && readable(a))
      .sort((a, b) => a.name.localeCompare(b.name, "fr", { numeric: true }));
    if (!this.store) {
      const first = this.stores.find(a => canEdit(a) && !isVehicle(a)) || this.stores.find(canEdit) || this.stores[0];
      this.#select(first?.uuid || "");
    }
    const a = this.store;
    if (a) {
      this.locations = roomLabels(a);
      if (this.room && !this.locations.has(this.room)) this.room = "";
      if (!canEdit(a)) this.tab = "store";
      this.chars = canEdit(a) ? myCharacters() : [];
      if (canEdit(a) && !this.character) this.char = this.chars[0]?.uuid || "";
      this.canMove = this.locations.size > 1 || this.stores.some(t => a !== t && canEdit(t));
      this.rows = { inventory: entries(this.character), store: entries(a, this.locations) };
    }
    return { html: renderStorage(this) };
  }

  _replaceHTML({ plan, html }, content) {
    if ((plan || null) !== this.atelier) return;
    let storage = content.querySelector(".dm-storage");
    if (!storage) {
      storage = document.createElement("div");
      storage.className = "dm-storage";
      content.append(storage);
      // Le bouton de retour de Manhwa Sheet conserve le chemin vers le menu.
      this.element.addEventListener("click", event => {
        if (this.atelier && event.target.closest('[data-fs="back"]')) {
          event.preventDefault();
          event.stopPropagation();
          this.showStorage();
        }
      }, true);
    }
    let area = content.querySelector(".vm-atelier");
    if (plan) {
      if (!area || area !== plan.area) {
        area?.remove();
        area = document.createElement("div");
        area.className = "vm-atelier vm-sheet vm-logement";
        content.append(area);
        plan.area = area;
      }
      storage.hidden = true;
      plan._replaceHTML(html, area);
      return;
    }
    const returning = area?.contains(document.activeElement);
    area?.remove();
    storage.hidden = false;
    if (html !== null) this.#replaceStorage(html, storage);
    if (returning) storage.querySelector('[data-do="plan"]')?.focus({ preventScroll: true });
    this.#dirty = false;
  }

  #replaceStorage(html, content) {
    const old = content.querySelector(".dm-root")?.dataset;
    const active = content.contains(document.activeElement) ? document.activeElement : null;
    const focus = active?.dataset.filter, caret = active?.selectionStart;
    const scroll = {};
    for (const list of content.querySelectorAll("[data-list]")) scroll[list.dataset.list] = list.scrollTop;
    const opened = content.querySelector(".dm-root")?.classList.contains("dm-open");
    content.innerHTML = html;
    const root = content.querySelector(".dm-root");
    if (opened && old?.sel === this.sel) root.classList.add("dm-open");
    for (const list of root.querySelectorAll("[data-list]")) {
      const key = list.dataset.list;
      if (key === "store" && (old?.sel !== this.sel || old?.activeRoom !== this.room)) continue;
      if (key === "inventory" && old?.char !== this.char) continue;
      list.scrollTop = scroll[key] || 0;
    }
    if (focus && old?.sel === this.sel) {
      const input = root.querySelector(`[data-filter="${focus}"]`);
      input?.focus({ preventScroll: true });
      if (input && caret != null) input.setSelectionRange(caret, caret);
    }
    if (content.dataset.storageBound) return;
    content.dataset.storageBound = "true";
    content.addEventListener("click", e => this.#click(e).catch(report));
    content.addEventListener("change", e => {
      const key = e.target.dataset.select;
      if (key === "character") {
        this.char = e.target.value;
        this.limit.inventory = PAGE;
        this.filters.inventory = "";
      } else if (key === "room") return this.#showRoom(e.target.closest(".dm-root"), e.target.value);
      else return;
      this.notice = "";
      this.render();
    });
    content.addEventListener("input", e => {
      const key = e.target.dataset.filter;
      if (!key) return;
      this.filters[key] = e.target.value;
      this.limit[key] = PAGE;
      cancelAnimationFrame(this.#paint);
      this.#paint = requestAnimationFrame(() => this.#drawList(key));
    });
    content.addEventListener("keydown", e => {
      const root = content.querySelector(".dm-root");
      if (e.key === "Escape" && root?.classList.contains("dm-open")) {
        e.stopPropagation();
        root.classList.remove("dm-open");
      }
    });
    content.addEventListener("dragstart", e => {
      const row = e.target.closest(".dm-row[draggable]");
      if (!row) return;
      const item = this.#item(row);
      if (!item) return e.preventDefault();
      // Un geste interne ne doit pas provoquer une copie par défaut dans une autre application.
      e.dataTransfer.setData("application/x-domaine", item.uuid);
      e.dataTransfer.effectAllowed = "move";
    });
    content.addEventListener("dragover", e => {
      const pane = e.target.closest(".dm-pane");
      if (!pane || !canEdit(this.store)) return;
      e.preventDefault();
      pane.classList.add("dm-over");
    });
    content.addEventListener("dragleave", e => {
      const pane = e.target.closest(".dm-over");
      if (pane && !pane.contains(e.relatedTarget)) pane.classList.remove("dm-over");
    });
    content.addEventListener("drop", e => this.#drop(e).catch(report));
  }

  #drawList(key, more = false) {
    const list = this.element?.querySelector(`[data-list="${key}"]`);
    if (!list) return;
    const y = more ? list.scrollTop : 0;
    list.innerHTML = key === "nav" ? navigation(this) : listHtml(this, key);
    list.scrollTop = y;
  }

  #showRoom(root, room) {
    if (!readable(this.store) || (room && !this.locations.has(room))) return this.render();
    root.dataset.activeRoom = this.room = room;
    root.querySelector('[data-select="room"]').value = room;
    root.querySelector('[data-filter="store"]').value = this.filters.store = "";
    this.limit.store = PAGE;
    this.notice = "";
    root.querySelector(".dm-status").innerHTML = statusHtml(this);
    this.#drawList("store");
  }

  #item(row) {
    const a = row?.closest("[data-side]")?.dataset.side === "inventory" ? this.character : this.store;
    return a?.items.get(row?.dataset.item);
  }

  async #click(e) {
    const button = e.target.closest("[data-do]");
    if (!button) return;
    const { do: act, uuid, room, query, view } = button.dataset;
    const key = button.closest("[data-list]")?.dataset.list;
    const root = button.closest(".dm-root");
    const a = this.store;
    switch (act) {
      case "new": return newProperty();
      case "vehicle": return addVehicle();
      case "settings": {
        if (!game.user.isGM) return;
        const garage = Garage.open();
        garage.view = "settings";
        return garage.render();
      }
      case "toggle": {
        if (root.classList.toggle("dm-open")) root.querySelector('[data-filter="nav"]').focus();
        return;
      }
      case "store": case "inventory":
        root.dataset.tab = this.tab = act;
        return;
      case "more":
        this.limit[key] += PAGE;
        return this.#drawList(key, true);
      case "clear":
        this.filters[key] = "";
        root.querySelector(`[data-filter="${key}"]`).value = "";
        return this.#drawList(key);
      case "select": {
        const target = current(this.stores, uuid);
        if (!readable(target)) return this.render();
        root.classList.remove("dm-open");
        this.#select(uuid, room, query);
        await this.render();
        if (view === "sheet") return target.sheet.render(true);
        if (view) return Atelier.open(uuid, view, { room });
        return;
      }
    }
    if (!readable(a) || root.dataset.sel !== a.uuid) return this.render();
    const row = button.closest(".dm-row");
    const it = row && this.#item(row);
    if (act === "inspect") return it?.sheet?.render(true);
    if (act === "sheet") return a.sheet.render(true);
    if (act === "group-rooms") {
      this.groupRooms = !this.groupRooms;
      button.setAttribute("aria-pressed", String(this.groupRooms));
      this.limit.store = PAGE;
      return this.#drawList("store");
    }
    if (act === "only-room" || act === "all-rooms") {
      this.#showRoom(root, room || "");
      root.querySelector('[data-select="room"]').focus({ preventScroll: true });
      return;
    }
    if (["plan", "access"].includes(act)) {
      return Atelier.open(a.uuid, act, { room: this.room });
    }
    if (!canEdit(a) || e.detail > 1) return;
    const to = this.room || GENERAL;
    switch (act) {
      case "line": return this.#run(() => editLine(a, to));
      case "edit": return this.#run(() => editLine(a, row.dataset.room, row.dataset.line));
      case "give": return this.#run(() => exchange(it, a, to));
      case "take": return this.#run(() => exchange(it, this.character));
      case "move": return this.#run(() => relocate(it, this.stores));
    }
  }

  async #drop(e) {
    const pane = e.target.closest(".dm-pane");
    if (!pane) return;
    e.preventDefault();
    e.stopPropagation();
    pane.classList.remove("dm-over");
    if (!canEdit(this.store)) return;
    const take = pane.dataset.side === "inventory";
    const dest = take ? this.character : this.store, room = this.room || GENERAL;
    let uuid = e.dataTransfer.getData("application/x-domaine");
    if (!uuid) {
      if (take) return;
      let data;
      try { data = JSON.parse(e.dataTransfer.getData("text/plain")); } catch { return; }
      if (data?.type !== "Item") return;
      uuid = data.uuid;
    }
    if (!dest || !uuid) return;
    return this.#run(async () => {
      const it = await fromUuid(uuid);
      if (it?.documentName === "Item" && !it.parent && !take) return copyTemplate(it, dest, room);
      if (it?.documentName !== "Item" || !it.parent || it.parent === dest || (take && it.parent !== this.store)) return;
      if (slotOf(it)) throw Error("Démonte cette pièce avant de la déplacer.");
      return exchange(it, dest, room);
    });
  }

  async #run(operation) {
    if (this.#pending) return;
    this.#pending = true;
    const sel = this.sel;
    try {
      const result = await operation();
      if (result && sel === this.sel && instance() === this) {
        this.notice = result.summary;
        clearTimeout(this.#statusTimer);
        this.#statusTimer = setTimeout(() => {
          if (!this.notice) return;
          this.notice = "";
          const status = this.element?.querySelector(".dm-status");
          if (status) status.innerHTML = statusHtml(this);
        }, 5000);
      }
    } finally {
      this.#pending = false;
      clearTimeout(this.#timer);
      if (instance() === this) this.render();
    }
  }

  refresh(uuid) {
    this.#dirty = true;
    if (this.atelier && uuid !== this.sel) return;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      if (instance() !== this || this.#pending) return;
      if (this.atelier?.doc) this.atelier.refresh();
      else this.render();
    }, 60);
  }

  _onClose(options) {
    clearTimeout(this.#timer);
    clearTimeout(this.#statusTimer);
    cancelAnimationFrame(this.#paint);
    this.#leavePlan();
    super._onClose(options);
  }
}

// Les hooks d’objets hors de la fenêtre n’entraînent pas de rendu du stockage.
for (const hook of ["createActor", "deleteActor", "updateActor", "createItem", "deleteItem", "updateItem"]) {
  Hooks.on(hook, doc => {
    const app = instance();
    if (!app) return;
    const item = doc.documentName === "Item", a = item ? doc.parent : doc;
    if (!a) return;
    if (a.uuid === app.char || a.uuid === app.sel || (isStore(a) && (!item || app.filters.nav)) ||
        (!item && (canEdit(a) || current(app.chars, a.uuid)))) app.refresh(a.uuid);
  });
}
