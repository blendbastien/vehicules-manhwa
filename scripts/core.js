/* Véhicules Manhwa — outils communs : relais MJ (socket), déplacement d'objets, journal, droits, création depuis un objet. */
import { MOD, TYPE, CAT, FAMILIES, familyOf, baseStats, partInfo, DEFAULT_POSTS, SIZES, compute } from "./data.js";

export const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
export const isVehicle = a => a?.type === TYPE;
export const vehicles = () => game.actors.filter(isVehicle);
export const setting = k => game.settings.get(MOD, k);
export const plain = html => { const d = document.createElement("div"); d.innerHTML = String(html || ""); return d.textContent.trim(); };

/* ── personnages du joueur (ceux qu'il possède, hors véhicules) ── */
export function myCharacters(user = game.user) {
  const own = game.actors.filter(a => !isVehicle(a) && a.type !== `${MOD}.property` && a.testUserPermission(user, "OWNER") && (user.isGM ? a.hasPlayerOwner || a.id === user.character?.id : true));
  return own.sort((a, b) => (b.id === user.character?.id) - (a.id === user.character?.id) || a.name.localeCompare(b.name, "fr"));
}
export const usersOwning = a => game.users.filter(u => !u.isGM && a.testUserPermission(u, "OWNER"));

/* ── pièces / soute ── */
export const slotOf = it => it.getFlag?.(MOD, "slot") || it.flags?.[MOD]?.slot || "";
export const installed = actor => actor.items.filter(i => !!slotOf(i));
export const cargoItems = actor => actor.items.filter(i => !slotOf(i));
export function partOfItem(it) {
  const own = it.flags?.[MOD]; if (own?.slot && own.bonus) return { slot: own.slot, env: own.env || [], bonus: own.bonus };
  return partInfo({ name: it.name, flags: it.flags?.[CAT] || {}, category: it.system?.category || "" });
}
export function qtyOf(it) {
  const q = Number(it?.system?.quantity ?? 1);
  return Number.isSafeInteger(q) && q >= 0 ? q : 0;
}
const isStorage = a => isVehicle(a) || a?.type === `${MOD}.property`;
export function isEquipped(it) {
  if (isStorage(it.parent)) return false;
  const s = it.parent?.system;
  return !!(it.system?.equipped || (it.id && (s?.equippedBag === it.id || s?.equippedTitle === it.id ||
    s?.equippedBags?.includes(it.id) || s?.equippedTitles?.includes(it.id))));
}
export const isVehicleItem = it => { const f = it.flags?.[CAT] || {}; if (partOfItem(it)) return false; const fam = familyOf({ name: it.name, cat: f.cat || "", sub: f.sub || "", category: it.system?.category || "" }); return !!fam; };

/* verrous par clé partagés avec Manhwa Sheet, le Gacha et le Catalogue (globalThis) : un personnage ou un véhicule n'est touché que par
 * une opération à la fois, tous modules confondus (1.3.0) */
const LOCKS = globalThis.__manhwaLocks ||= new Map();
export function withLock(key, fn) { const prev = LOCKS.get(key) || Promise.resolve(); const run = prev.then(fn); const tail = run.catch(() => {}); LOCKS.set(key, tail); tail.then(() => { if (LOCKS.get(key) === tail) LOCKS.delete(key); }); return run; }
export const actorLock = (actor, fn) => withLock(`actor:${actor?.uuid || actor}`, fn);
/** deux acteurs sous verrou (ordre fixe par uuid : pas d'interblocage) */
export const pairLock = (a, b, fn) => { if (!b || a === b || a?.uuid === b?.uuid) return actorLock(a, fn); const [x, y] = [a, b].sort((p, q) => String(p.uuid).localeCompare(String(q.uuid))); return actorLock(x, () => actorLock(y, fn)); };

/* Le rangement et les repères appartiennent au lieu. Conserver les données de tous
 * les autres modules ainsi que les éventuels drapeaux métier de Domaine. */
function clearPlacement(data) {
  const f = data.flags?.[MOD];
  if (!f) return;
  for (const key of ["room", "mk", "px", "py", "sw", "sh", "slot", "bonus", "env", "from"]) delete f[key];
  if (!Object.keys(f).length) delete data.flags[MOD];
}

/* La comparaison complète ne concerne que les homonymes dans la même pièce.
 * Deux armes de rang, munitions, enchantements ou provenance différents restent séparées. */
function stackKey(data) {
  const { _id, _stats, sort, folder, system, flags, ...rest } = data;
  const key = { ...rest, system: { ...system }, flags: { ...flags } };
  delete key.system.quantity;
  if (key.flags[MOD]) key.flags[MOD] = { ...key.flags[MOD] };
  clearPlacement(key);
  return JSON.stringify(key);
}

function findStack(dest, data, qty, room) {
  if (data.system?.quantity == null) return;
  let key;
  return dest.items.find(other => {
    if (other.name !== data.name || other.type !== data.type || other.system?.quantity == null ||
        slotOf(other) || isEquipped(other) || !qtyOf(other) || !Number.isSafeInteger(qtyOf(other) + qty)) return false;
    if (isStorage(dest) && (other.flags?.[MOD]?.room || "_g") !== (room || "_g")) return false;
    key ??= stackKey(data);
    return stackKey(other.toObject()) === key;
  });
}

function checkDestination(dest, flags, qty) {
  if (flags.slot) {
    if (!isVehicle(dest) || qty !== 1) throw new Error("Installation impossible.");
    const parts = installed(dest).map(it => ({ slot: slotOf(it), bonus: partOfItem(it)?.bonus }));
    const slot = compute(dest.system, parts, setting("sizeSlots")).slots[flags.slot];
    if (!slot || slot.used >= slot.total) throw new Error("Cet emplacement n’est plus disponible.");
  }
  if (flags.room && flags.room !== "_g" && !dest.system.rooms?.some(r => r.id === flags.room)) {
    throw new Error("Cette pièce n’existe plus.");
  }
}

/* Un hook Foundry peut annuler une opération sans lever d’exception. Vérifier
 * aussi la collection après chaque écriture, y compris lors de la restitution. */
async function setQuantity(item, qty) {
  const updated = await item.update({ "system.quantity": qty });
  const saved = item.parent.items.get(item.id);
  if (!updated || !saved || qtyOf(saved) !== qty) throw new Error("La modification de la quantité a été refusée.");
  return saved;
}

async function removeQuantity(item, qty) {
  const src = item.parent;
  const have = qtyOf(item);
  if (src.items.get(item.id) !== item || have < qty) throw new Error("L’objet n’est plus disponible.");
  if (have > qty) return setQuantity(item, have - qty);
  const removed = await item.delete();
  if (!removed || src.items.has(item.id)) throw new Error("Le retrait de l’objet a été refusé.");
}

async function createItem(actor, data, keepId = false) {
  const [made] = await actor.createEmbeddedDocuments("Item", [data], { keepId }) ?? [];
  if (!made || !actor.items.get(made.id)) throw new Error("La création de l’objet a été refusée.");
  return made;
}

/** Déplace exactement qty exemplaires. Aucun ajout tant que le retrait n’est pas confirmé. */
export async function moveItem(item, dest, qty = 1, flags = {}) {
  const src = item?.parent;
  if (!src?.items || !dest?.items || src.uuid === dest.uuid) throw new Error("Choisis deux inventaires différents.");
  return pairLock(src, dest, () => moveItemLocked(src, item, dest, qty, flags));
}

async function moveItemLocked(src, item, dest, qty, flags) {
  for (const a of [src, dest]) {
    if (!a.isToken && game.actors.get(a.id) !== a) throw new Error("Cet inventaire n’est plus disponible.");
    if (!a.isOwner) throw new Error("Tu dois pouvoir modifier les deux inventaires.");
  }
  if (src.items.get(item.id) !== item) throw new Error("Cet objet n’est plus dans l’inventaire.");
  if (isEquipped(item)) throw new Error("Retire d’abord cet équipement sur la fiche du personnage.");
  if (isVehicle(src) && slotOf(item) && isStorage(dest)) throw new Error("Démonte d’abord cette pièce sur la fiche du véhicule.");
  const have = qtyOf(item);
  if (!Number.isSafeInteger(qty) || qty < 1 || qty > have) throw new Error("Quantité incorrecte ou stock insuffisant.");
  checkDestination(dest, flags, qty);

  const back = have === qty ? item.toObject() : null;
  const data = item.toObject();
  delete data._id;
  delete data.folder;
  delete data.sort;
  if (data.system?.quantity != null) data.system.quantity = qty;
  if (data.system && "equipped" in data.system) data.system.equipped = false;
  clearPlacement(data);
  if (isStorage(dest) && Object.keys(flags).length) {
    data.flags ??= {};
    data.flags[MOD] = { ...data.flags[MOD], ...flags };
  }

  await removeQuantity(item, qty);
  try {
    // Un autre joueur a pu déplacer ou modifier la pile pendant le retrait.
    const stack = !flags.slot && findStack(dest, data, qty, flags.room);
    if (stack) return await setQuantity(stack, qtyOf(stack) + qty);
    return await createItem(dest, data);
  } catch (err) {
    try {
      if (have > qty) {
        const remaining = src.items.get(item.id);
        if (!remaining) throw new Error("Pile source introuvable.");
        await setQuantity(remaining, qtyOf(remaining) + qty);
      } else await createItem(src, back, true);
    } catch (refundError) {
      console.error(MOD, "Échec de la restitution", src.uuid, dest.uuid, back ?? data, qty, err, refundError);
      throw new Error("Restitution impossible. Préviens le MJ et vérifie les deux inventaires avant de réessayer.", { cause: refundError });
    }
    throw new Error("Transfert interrompu. L’objet a été rendu à son inventaire d’origine.", { cause: err });
  }
}

/* ── journal de bord ── */
export const LOG_ICONS = { install: "fa-screwdriver-wrench", remove: "fa-wrench", deposit: "fa-box-open", withdraw: "fa-hand-holding", hull: "fa-shield-halved", access: "fa-key", crew: "fa-users", info: "fa-feather", create: "fa-anchor" };
export async function log(actor, k, txt) {
  return withLock(`log:${actor.uuid}`, async () => { const list = [{ t: Date.now(), u: game.user.name, k, txt }, ...(actor.system.log || [])].slice(0, 300);
    try { await actor.update({ "system.log": list }, { vmLog: true }); } catch (e) { console.warn(MOD, e); } });
}

/* ── relais MJ ── */
const handlers = {}; const waiting = new Map();
export const onGm = (op, fn) => { handlers[op] = fn; };
const activeGm = () => game.users.activeGM ?? game.users.find(u => u.isGM && u.active);
const SEEN = new Map();
const runGm = (op, data, userId) => withLock(`gm:${MOD}`, () => handlers[op]?.(data, userId));   /* une requête à la fois */
export async function gmDo(op, data = {}) {
  if (game.user.isGM) { const r = await runGm(op, data, game.user.id); if (r && typeof r === "object" && "msg" in r) { if (r.msg) ui.notifications[r.ok !== false ? "info" : "warn"](r.msg); return r.ok === false ? null : (r.value ?? null); } return r ?? null; }
  if (!activeGm()) { ui.notifications.warn("Aucun MJ connecté : cette action passe par le MJ."); return null; }
  const rid = foundry.utils.randomID(); game.socket.emit(`module.${MOD}`, { op, data, from: game.user.id, rid });
  return new Promise(res => { const t = setTimeout(() => { waiting.delete(rid); ui.notifications.warn("Le MJ n'a pas répondu."); res(null); }, 10000); waiting.set(rid, v => { clearTimeout(t); res(v); }); });
}
export function initSocket() {
  game.socket.on(`module.${MOD}`, async m => {
    if (!m) return;
    if (m.op === "reply") { if (m.to === game.user.id) { const f = waiting.get(m.rid); if (f) { waiting.delete(m.rid); if (m.msg) ui.notifications[m.ok ? "info" : "warn"](m.msg); f(m.value ?? null); } } return; }
    if (!game.user.isGM || activeGm()?.id !== game.user.id) return;
    const sender = game.users.get(m.from); if (!sender || sender.isGM || !sender.active) { console.warn(MOD, "requête refusée (expéditeur invalide)", m.op, m.from); return; }   /* un MJ exécute en local : une requête « MJ » venue du réseau est forgée */
    if (m.rid) { const now = Date.now(); for (const [k, t] of SEEN) if (now - t > 60000) SEEN.delete(k); if (SEEN.has(m.rid)) return; SEEN.set(m.rid, now); }
    let value = null, ok = true, msg = "";
    try { const r = await runGm(m.op, m.data || {}, m.from); if (r && typeof r === "object" && "msg" in r) { ok = r.ok !== false; msg = r.msg; value = r.value ?? null; } else value = r ?? null; }
    catch (e) { console.error(MOD, e); ok = false; msg = "Erreur côté MJ : " + e.message; }
    game.socket.emit(`module.${MOD}`, { op: "reply", to: m.from, rid: m.rid, ok, msg, value });
  });
}

/* ── création ── */
export async function vehicleFolder() {
  return withLock(`folder:${MOD}`, async () => {
    let f = game.folders.find(x => x.type === "Actor" && x.getFlag(MOD, "root")); if (f) return f;
    f = game.folders.find(x => x.type === "Actor" && x.name === "Véhicules" && !x.folder);
    if (!f) f = await Folder.create({ name: "Véhicules", type: "Actor", color: "#1a6f9a", flags: { [MOD]: { root: true } } });
    return f; });
}
export function profileFromItem(it) {
  const f = it.flags?.[CAT] || {}; const fam = familyOf({ name: it.name, cat: f.cat || "", sub: f.sub || "", category: it.system?.category || "" }) || "autre";
  const P = FAMILIES[fam] || FAMILIES.autre; const rank = String(f.rang || it.system?.rank || P.ref).toUpperCase();
  const desc = f.desc || plain(it.system?.description);
  return { family: fam, env: P.env, size: P.size, rank, rarity: f.rar || "", catalogueId: f.id || "", origin: f.cat ? `${f.cat}${f.sub ? " › " + f.sub : ""}` : P.name, base: baseStats(fam, rank, desc), description: it.system?.description || "", hull: null, hullStage: 0, showCrew: SIZES[P.size].order >= 2, posts: SIZES[P.size].order >= 2 ? DEFAULT_POSTS[P.env].map(n => ({ id: foundry.utils.randomID(), name: n, uuid: "" })) : [] };
}
export function profileFromFamily(fam, rank) {
  const P = FAMILIES[fam] || FAMILIES.autre; rank = rank || P.ref;
  return { family: fam, env: P.env, size: P.size, rank, rarity: "", catalogueId: "", origin: P.name, base: baseStats(fam, rank, ""), hull: null, hullStage: 0, showCrew: SIZES[P.size].order >= 2, posts: SIZES[P.size].order >= 2 ? DEFAULT_POSTS[P.env].map(n => ({ id: foundry.utils.randomID(), name: n, uuid: "" })) : [] };
}

/* le MJ met en service le véhicule d'un joueur : l'objet quitte son inventaire, la fiche Véhicule apparaît, le joueur en est propriétaire */
onGm("create", async ({ itemUuid, family, name, rank, owner }, userId) => {
  const user = game.users.get(userId);
  const item = itemUuid ? await fromUuid(itemUuid) : null;
  if (itemUuid && !item?.parent) return { ok: false, msg: "Objet introuvable." };
  if (!item && !user.isGM) return { ok: false, msg: "Seul le MJ crée un véhicule sans objet." };
  if (item && !item.parent.testUserPermission(user, "OWNER")) return { ok: false, msg: "Tu ne possèdes pas ce personnage." };
  const folder = await vehicleFolder();
  return item ? actorLock(item.parent, createVehicle) : createVehicle();

  async function createVehicle() {
    if (item && (isStorage(item.parent) || item.parent.items.get(item.id) !== item || !item.parent.testUserPermission(user, "OWNER") ||
        qtyOf(item) < 1 || !isVehicleItem(item) || isEquipped(item))) {
      return { ok: false, msg: "Ce véhicule n’est plus disponible. Vérifie ton inventaire et ton équipement." };
    }
    const ownerId = user.isGM
      ? owner || (item ? game.users.find(u => !u.isGM && item.parent.testUserPermission(u, "OWNER"))?.id || userId : "")
      : userId;
    const ownership = { default: 0 };
    if (ownerId) ownership[ownerId] = 3;
    const sys = item ? profileFromItem(item) : profileFromFamily(family || "autre", rank);
    const nm = name || item?.name || FAMILIES[family]?.name || "Véhicule";
    const img = item?.img || "icons/svg/anchor.svg";
    const txt = item ? `${nm} mis en service par ${user.name}.` : `${nm} créé par le MJ.`;
    const made = await Actor.create({
      name: nm, type: TYPE, img, folder: folder.id, ownership,
      system: { ...sys, owner: ownerId, log: [{ t: Date.now(), u: user.name, k: "create", txt }] },
      flags: { [MOD]: item ? { source: item.toObject() } : {} },
      prototypeToken: { name: nm, actorLink: true, texture: { src: img } }
    });
    if (!made) return { ok: false, msg: "La création de la fiche du véhicule a été annulée." };
    if (item) {
      try { await removeQuantity(item, 1); }
      catch (err) {
        if (!await made.delete()) throw new Error("Vérifie la fiche du véhicule et l’inventaire auprès du MJ.", { cause: err });
        return { ok: false, msg: "Retrait de l’objet refusé. Mise en service annulée." };
      }
    }
    return { ok: true, msg: `${nm} est en service.`, value: made.uuid };
  }
});
/* droits : le propriétaire (ou le MJ) donne « modifier » (OWNER), « voir » (OBSERVER) ou rien */
onGm("access", async ({ vehicle, target, level }, userId) => {
  const v = await fromUuid(vehicle); const u = game.users.get(userId); const t = game.users.get(target);
  if (!isStorage(v) || !t || !u) return { ok: false, msg: "Introuvable." };
  if (!u.isGM && v.system.owner !== userId) return { ok: false, msg: "Seul le propriétaire gère les droits." };
  if (target === v.system.owner && !u.isGM) return { ok: false, msg: "Le propriétaire garde ses droits." };
  const lv = { edit: 3, view: 2, none: 0 }[level] ?? 0;
  await v.update({ [`ownership.${target}`]: lv, "system.log": [{ t: Date.now(), u: u.name, k: "access", txt: `${t.name} : ${{ 3: "peut modifier", 2: "peut voir", 0: "plus d'accès" }[lv]}.` }, ...(v.system.log || [])].slice(0, 300) });
  return { ok: true, msg: `Droits de ${t.name} mis à jour.` };
});
onGm("owner", async ({ vehicle, target }, userId) => {
  const v = await fromUuid(vehicle); const u = game.users.get(userId); if (!isStorage(v) || !u || (target && !game.users.get(target))) return { ok: false, msg: "Introuvable." };
  if (!u.isGM && v.system.owner !== userId) return { ok: false, msg: "Seul le propriétaire peut céder le véhicule." };
  const upd = { "system.owner": target || "" }; if (target) upd[`ownership.${target}`] = 3;
  await v.update(upd); return { ok: true, msg: "Propriétaire changé." };
});
