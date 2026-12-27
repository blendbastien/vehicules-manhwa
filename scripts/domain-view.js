/* Vues de stockage. Pas de construction de plan ni de calcul de caractéristiques ici. */
import { CAT, ENVS, FAMILIES, MOD } from "./data.js";
import { esc, isEquipped, isVehicle, qtyOf, slotOf } from "./core.js";
import { KINDS, furnIcon, holderLabel } from "./logement.js";
import { canEdit, clean, GENERAL, generalName, option, roomOptions, rooms } from "./storage.js";

const icon = name => `<i class="fa-solid ${name}" aria-hidden="true"></i>`;
const mark = `<svg class="dm-mark" viewBox="0 0 42 46" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">
  <path d="M3 13 21 3l18 10v20L21 43 3 33ZM3 13l18 10 18-10M21 23v20"/>
  <path stroke="none" fill="currentColor" d="M21 7q1.5 6 8 7-6.5 1-8 7-1.5-6-8-7 6.5-1 8-7ZM7 20l10 5.5V37L7 31.5Z"/>
  <path d="m25 26 10-5.5M25 31l10-5.5M25 36l10-5.5" opacity=".8"/></svg>`;
const action = (act, i, name, cls = "") =>
  `<button type="button" class="dm-btn ${cls}" data-do="${act}">${icon(i)}${name}</button>`;
const tool = (act, i, name) =>
  `<button type="button" class="dm-tool" data-do="${act}" aria-label="${esc(name)}" title="${esc(name)}">${icon(i)}</button>`;
const search = (key, placeholder, q) =>
  `<label class="dm-search">${icon("fa-magnifying-glass")}<input type="search" data-filter="${key}" placeholder="${placeholder}"
  aria-label="${placeholder}" autocomplete="off" value="${esc(q)}"></label>`;
const storeIcon = a => isVehicle(a) ? (ENVS[a.system.env] || ENVS.land).icon : (KINDS[a.system.kind] || KINDS.misc).i;
export const PAGE = 60;

export function entries(a, labels) {
  const result = [];
  if (!a) return result;
  const byId = labels ?? new Map(rooms(a).map(r => [r.id, r.name]));
  const general = generalName(a);
  const categories = new Map();
  for (const it of a.items) {
    if (slotOf(it)) continue;
    const rid = it.flags?.[MOD]?.room;
    const name = it.name, room = byId.has(rid) ? rid : GENERAL;
    const label = byId.get(room) || general;
    const type = it.system?.category;
    if (type && !categories.has(type)) {
      const label = globalThis.MANHWA?.categoryPath?.(type)?.at(-1);
      categories.set(type, label || (type === "item" ? "Objet" : ""));
    }
    const cat = categories.get(type) || it.flags?.[CAT]?.cat || "";
    const rank = it.system?.rank || it.flags?.[CAT]?.rang || "";
    result.push({ name, it, room, label, cat, rank, key: clean(`${name} ${cat} ${rank} ${label}`) });
  }
  const addLines = (list, room, label) => {
    for (const line of list ?? []) result.push({ name: line.t, line, room, label, key: clean(`${line.t} ${label}`) });
  };
  addLines(a.system.general, GENERAL, general);
  for (const room of rooms(a)) addLines(room.lines, room.id, byId.get(room.id));
  return result;
}

function* matches(stores, q) {
  for (const a of stores) {
    const s = a.system;
    if (clean([a.name, s.place?.label, s.place?.full, ...(s.holders || []).map(holderLabel)].join(" ")).includes(q)) {
      yield { a, title: a.name, i: storeIcon(a), label: isVehicle(a) ? "Véhicule" : "Lieu" };
    }
    for (const r of rooms(a)) {
      if (clean(r.name).includes(q)) yield { a, room: r.id, title: r.name, i: "fa-door-open" };
      if (clean(r.notes).includes(q)) yield { a, room: r.id, title: `Notes · ${r.name}`, view: "plan", i: "fa-pen" };
    }
    const labels = new Map(rooms(a).map(r => [r.id, r.name]));
    const hit = (title, room, i) => ({ a, title, room, filter: title, i,
      label: `${a.name} · ${labels.get(room) || generalName(a)}` });
    for (const it of a.items) {
      if (!clean(it.name).includes(q)) continue;
      if (slotOf(it)) {
        if (isVehicle(a)) yield { a, title: it.name, label: `${a.name} · Installé`, i: "fa-gears", view: "sheet" };
      } else {
        const id = it.flags?.[MOD]?.room;
        yield hit(it.name, labels.has(id) ? id : GENERAL, "fa-box");
      }
    }
    for (const l of s.general ?? []) if (clean(l.t).includes(q)) yield hit(l.t, GENERAL, "fa-pen");
    for (const r of rooms(a)) for (const l of r.lines ?? []) {
      if (clean(l.t).includes(q)) yield hit(l.t, r.id, "fa-pen");
    }
    if (!isVehicle(a) && clean(s.notes).includes(q)) yield { a, title: "Notes", i: "fa-pen", view: "info" };
  }
}

export function navigation(state) {
  const q = clean(state.filters.nav);
  if (q) {
    let html = "", n = 0;
    for (const match of matches(state.stores, q)) {
      if (n++ === state.limit.nav) {
        html += action("more", "fa-chevron-down", "Voir la suite");
        break;
      }
      const { a, title, room, i, label, view, filter } = match;
      html += `<button type="button" data-do="select" data-uuid="${esc(a.uuid)}" data-room="${esc(room)}"
        data-view="${esc(view)}" data-query="${esc(filter)}" class="dm-site">${icon(i)}
        <span>${esc(title)}<small>${esc(label ?? a.name)}</small></span></button>`;
    }
    return html || '<p class="dm-muted">Aucun résultat dans tes lieux et véhicules.</p>';
  }
  const group = (title, items) => items.length ? `<div class="dm-group">${title}<span>${items.length}</span></div>` +
    items.map(a => `<button type="button" class="dm-site" data-do="select" data-uuid="${esc(a.uuid)}"
      aria-current="${a.uuid === state.sel}">${icon(storeIcon(a))}<span>${esc(a.name)}</span>
      ${!canEdit(a) ? '<span title="Lecture seule" aria-label="Lecture seule">' + icon("fa-eye") + '</span>' : ""}</button>`).join("") : "";
  return group("Lieux", state.stores.filter(a => !isVehicle(a))) + group("Véhicules", state.stores.filter(isVehicle));
}

function sidebar(state) {
  return `<nav class="dm-nav" aria-label="Lieux et véhicules">
    <div class="dm-brand">${mark} Domaine ${tool("toggle", "fa-xmark", "Fermer la liste")}</div>
    ${search("nav", "Lieu, objet, note…", state.filters.nav)}
    <div data-list="nav" class="dm-scroll">${navigation(state)}</div>
    <div class="dm-create">${action("new", "fa-plus", "Nouveau lieu", "dm-primary")}
    ${action("vehicle", "fa-plus", "Ajouter un véhicule")}
    ${game.user.isGM ? action("settings", "fa-gear", "Réglages véhicules", "dm-ghost") : ""}</div></nav>`;
}

function header(store) {
  const v = isVehicle(store), s = store.system;
  const kind = v ? (FAMILIES[s.family]?.name || "Véhicule") : (KINDS[s.kind]?.n || "Lieu");
  const owner = (s.holders ?? []).map(holderLabel).join(", ") || game.users.get(s.owner)?.name;
  const caption = [kind, s.place?.label, owner].filter(Boolean).join("  ·  ");
  return `<header class="dm-head">
    ${action("toggle", "fa-bars", "Lieux", "dm-browse")}
    <div class="dm-identity"><strong title="${esc(store.name)}">${esc(store.name)}</strong>
    <span title="${esc(caption)}">${icon(storeIcon(store))} ${esc(caption)}</span></div>
    <div class="dm-tools">${action("plan", "fa-map", "Plan")}
      ${v ? action("sheet", "fa-sailboat", "Fiche") : ""}
      ${canEdit(store) ? tool("access", "fa-key", "Accès") : ""}</div></header>`;
}

function rowHtml(row, side, state, grouped = false) {
  const { it, line, name, label, room, rank, cat } = row;
  const stored = side === "store";
  const editable = canEdit(state.store);
  const equipped = it && isEquipped(it);
  const qty = it ? qtyOf(it) : line.q ?? 1;
  const description = line ? ["Ligne libre", grouped ? "" : label] :
    [rank ? `Rang ${rank}` : "", stored && !grouped ? label : cat];
  let button = "";
  if (line && editable) button = action("edit", "fa-pen", "Modifier", "dm-ghost");
  else if (equipped) button = `<span class="dm-worn">${icon("fa-lock")} Équipé</span>`;
  else if (it && editable && qty > 0) {
    if (stored && state.canMove) button = tool("move", "fa-right-left", "Déplacer vers une pièce, un lieu ou un véhicule");
    if (state.character) button += stored ? action("take", "fa-arrow-left", "Reprendre", "dm-send") :
      action("give", "fa-arrow-right", "Déposer", "dm-send");
  }
  const tag = it ? "button" : "div";
  const thumbnail = it?.img ? `<img loading="lazy" decoding="async" src="${esc(it.img)}" alt="" draggable="false">` :
    icon(line ? furnIcon(name) : "fa-box");
  return `<article class="dm-row${line ? " dm-line" : ""}" data-room="${esc(room)}"
    ${it ? `data-item="${esc(it.id)}"${editable && state.character && !equipped && qty > 0 ? ' draggable="true"' : ""}` : `data-line="${esc(line.id)}"`}>
    <${tag} class="dm-object" ${it ? 'type="button" data-do="inspect"' : ""} title="${esc(name)}">
      <span class="dm-art">${thumbnail}</span><span class="dm-name"><b>${esc(name)}</b>
      <small>${esc(description.filter(Boolean).join(" · "))}</small></span></${tag}>
    <span class="dm-qty" title="Quantité">×${esc(qty)}</span>${button}</article>`;
}

// Regrouper ne déplace aucun objet. La limite d’affichage s’applique à l’ensemble du lieu.
function groupedHtml(state, rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.room)) groups.set(row.room, []);
    groups.get(row.room).push(row);
  }
  let html = "", remaining = state.limit.store;
  for (const [id, label] of state.locations) {
    const group = groups.get(id);
    if (!group) continue;
    html += `<button type="button" class="dm-room-heading" data-do="only-room" data-room="${esc(id)}"
      title="Afficher uniquement ${esc(label)}">${icon(id === GENERAL ? "fa-boxes-stacked" : "fa-door-open")}
      <span>${esc(label)}</span><small>${group.length}</small>${icon("fa-chevron-right")}</button>`;
    for (const row of group) {
      html += rowHtml(row, "store", state, true);
      if (--remaining === 0) return html;
    }
  }
  return html;
}

export function listHtml(state, side) {
  const stored = side === "store", q = clean(state.filters[side]);
  if (!stored && !state.character) return `<div class="dm-empty">${icon("fa-user")}<strong>Aucun personnage disponible</strong>
    <span>Un personnage dont tu peux modifier la fiche est nécessaire pour les transferts.</span></div>`;
  const filtered = state.rows[side].filter(r => (!stored || !state.room || r.room === state.room) && (!q || r.key.includes(q)));
  const html = stored && !state.room && state.groupRooms && state.locations.size > 1
    ? groupedHtml(state, filtered)
    : filtered.slice(0, state.limit[side]).map(r => rowHtml(r, side, state)).join("");
  if (html) return html + (filtered.length > state.limit[side] ? action("more", "fa-chevron-down", `Voir la suite (${filtered.length - state.limit[side]})`) : "");
  if (q) return `<div class="dm-empty">Aucun résultat${action("clear", "fa-xmark", "Effacer la recherche")}</div>`;
  return `<div class="dm-empty">${icon("fa-box-open")}<strong>${stored ? "Rien ici pour le moment" : "Inventaire vide"}</strong>
    ${!canEdit(state.store) || !state.character ? "" : `<span>${stored ? "Clique sur Déposer ou glisse un objet ici." : "Clique sur Reprendre pour récupérer un objet."}</span>`}</div>`;
}

function panel(state, side) {
  const stored = side === "store", a = state.store;
  const title = stored ? (isVehicle(a) ? "Soute" : "Stockage") : "Inventaire";
  const hasRooms = stored && state.locations.size > 1;
  const grouping = hasRooms ? `<button type="button" class="dm-btn dm-group-toggle" data-do="group-rooms"
    aria-pressed="${state.groupRooms}">${icon("fa-layer-group")}${isVehicle(a) ? "Par zone" : "Par pièce"}</button>
    ${action("all-rooms", "fa-arrow-left", "Tout voir", "dm-group-toggle")}` : "";
  const picker = stored ? `<select data-select="room" aria-label="Emplacement"${hasRooms ? "" : " disabled"}>${roomOptions(a, state.room, hasRooms, state.locations)}</select>` :
    `<select data-select="character" aria-label="Personnage"${state.character ? "" : " disabled"}>${state.chars
      .map(c => option(c.uuid, c.name, state.character?.uuid)).join("") || option("", "Aucun personnage", "")}</select>`;
  return `<section class="dm-pane" data-side="${side}" aria-label="${title}">
    <div class="dm-panel-top"><strong>${icon(stored ? "fa-boxes-stacked" : "fa-user")} ${title}</strong>${grouping}
    ${stored && canEdit(a) ? action("line", "fa-plus", "Ligne libre", "dm-ghost") : ""}</div>
    <div class="dm-filters">${picker}${search(side, "Rechercher…", state.filters[side])}</div>
    <div class="dm-scroll" data-list="${side}">${listHtml(state, side)}</div>
  </section>`;
}

export function renderStorage(state) {
  const a = state.store;
  if (!a) return `<div class="dm-root dm-start"><div class="dm-brand">${mark} Domaine</div>
    <strong>Où ranger tes objets ?</strong><p>Crée un lieu ou mets un véhicule en service pour ouvrir son stockage.</p>
    <div>${action("new", "fa-plus", "Nouveau lieu", "dm-primary")}${action("vehicle", "fa-plus", "Ajouter un véhicule")}</div>
    ${game.user.isGM ? action("settings", "fa-gear", "Réglages des véhicules", "dm-ghost") : ""}</div>`;

  return `<div class="dm-root" data-tab="${state.tab}" data-sel="${esc(a.uuid)}" data-char="${esc(state.character?.uuid)}" data-active-room="${esc(state.room)}">
    ${sidebar(state)}<div class="dm-scrim" data-do="toggle"></div><main>
      ${header(a)}
      <div class="dm-switch">${action("inventory", "fa-user", "Inventaire")}${action("store", "fa-box", "Stockage")}</div>
      <div class="dm-panes">${canEdit(a) ? panel(state, "inventory") : ""}${panel(state, "store")}</div>
      <div class="dm-status" role="status">${statusHtml(state)}</div>
    </main></div>`;
}

export function statusHtml(state) {
  const a = state.store;
  if (!a) return "";
  const room = state.locations.get(state.room) || generalName(a);
  const target = canEdit(a)
    ? [state.character?.name, `${a.name} · ${room}`].filter(Boolean).join(" ⇄ ")
    : "Lecture seule";
  const label = esc(state.notice || target);
  return `${icon(state.notice ? "fa-check" : (canEdit(a) ? "fa-box" : "fa-eye"))}
    <span title="${label}">${label}</span>`;
}
