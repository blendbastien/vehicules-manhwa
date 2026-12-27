/* Stockage commun aux lieux et aux véhicules. Aucun cache de documents entre deux opérations. */
import { MOD } from "./data.js";
import { actorLock, esc, isVehicle, moveItem, qtyOf, slotOf } from "./core.js";
import { isProperty } from "./logement.js";

const { DialogV2 } = foundry.applications.api;
export const GENERAL = "_g";
export const clean = text => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
export const isStore = a => isProperty(a) || isVehicle(a);
export const readable = a => Boolean(a && (game.user.isGM || a.testUserPermission(game.user, "OBSERVER")));
export const canEdit = a => Boolean(a && (game.user.isGM || a.isOwner));
export const generalName = a => isVehicle(a) ? "Soute" : "Général";
export const rooms = a => a?.system.rooms || [];
export const findRoom = (a, id) => rooms(a).find(r => r.id === id);
export const roomName = (a, id) => findRoom(a, id)?.name || generalName(a);
export const roomOf = (a, it) => findRoom(a, it.flags?.[MOD]?.room)?.id || GENERAL;
export const option = (value, label, active) =>
  `<option value="${esc(value)}"${value === active ? " selected" : ""}>${esc(label)}</option>`;

// Même ordre dans le sélecteur et dans la liste groupée, sans modifier le plan.
const alphabet = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });
export function roomLabels(a) {
  const floors = new Map((a.system.floors ?? []).map((f, index) => [f.id, { index, name: f.name }]));
  const floor = room => floors.get(room.floor || "f0");
  const labels = new Map([[GENERAL, generalName(a)]]);
  const ordered = [...rooms(a)].sort((x, y) => (floor(x)?.index ?? 0) - (floor(y)?.index ?? 0)
    || alphabet.compare(x.name, y.name));
  for (const r of ordered) {
    labels.set(r.id, floors.size > 1 && floor(r) ? `${floor(r).name} · ${r.name}` : r.name);
  }
  return labels;
}

export function roomOptions(a, active, all = false, labels = roomLabels(a)) {
  return (all ? option("", isVehicle(a) ? "Véhicule entier" : "Lieu entier", active) : "")
    + Array.from(labels, ([id, name]) => option(id, name, active)).join("");
}

function current(a) {
  const live = game.actors.get(a?.id);
  if (!live || live.uuid !== a.uuid || !canEdit(live)) throw Error("Stockage ou personnage inaccessible.");
  return live;
}
function assertRoom(a, room) {
  if (room !== GENERAL && !findRoom(a, room)) throw Error("Cet emplacement n’existe plus.");
}
const quantity = n => {
  if (!Number.isSafeInteger(n) || n < 1) throw Error("Saisis une quantité entière positive.");
  return n;
};
const dialog = (title, label, html, read, render) => DialogV2.wait({
  window: { title, icon: "fa-solid fa-box-open" },
  classes: ["vm-dialog", "dm-dialog"], position: { width: Math.min(430, innerWidth - 16) },
  content: `<div class="vm-dlg dm-form">${html}</div>`, render, rejectClose: false,
  buttons: [
    { action: "ok", label, default: true, callback: (_e, button) => read(button.form.elements) },
    { action: "cancel", label: "Annuler", callback: () => null }
  ]
});

const quantityField = (max, value = 1) => `<label>Quantité${max ? ` sur ${max}` : ""}
  <span class="dm-count"><input type="number" step="1" min="1" name="qty" value="${esc(value)}" required
  ${max ? `max="${max}" autofocus` : ""}>${max ? [1, Math.ceil(max / 2), max]
    .map((n, i) => `<button type="button" data-amount="${n}">${["1", "Moitié", "Tout"][i]}</button>`).join("") : ""}</span></label>`;
function bindAmounts(root) {
  const field = root.querySelector('[name="qty"]');
  if (!field) return;
  for (const btn of root.querySelectorAll("[data-amount]")) btn.addEventListener("click", () => {
    field.value = btn.dataset.amount;
    field.focus();
    field.select();
  });
}

/** Depuis la barre Objets, le MJ dépose une copie du modèle sans modifier le document source. */
export async function copyTemplate(item, dest, room) {
  if (!game.user.isGM || item?.documentName !== "Item" || item.parent || !isStore(dest)) {
    throw Error("Fais glisser un objet depuis la fiche de ton personnage.");
  }
  return actorLock(dest, async () => {
    const a = current(dest);
    assertRoom(a, room);
    const data = item.toObject();
    delete data._id;
    delete data.folder;
    delete data.sort;
    data.flags ??= {};
    data.flags[MOD] = { room };
    if (data.system && "equipped" in data.system) data.system.equipped = false;
    const [made] = await a.createEmbeddedDocuments("Item", [data]) ?? [];
    if (!made) throw Error("Ajout annulé.");
    const summary = `${made.name} ×${qtyOf(made)} → ${a.name} · ${roomName(a, room)}`;
    return { made, summary };
  });
}

export async function exchange(item, dest, room = GENERAL) {
  const src = current(item?.parent);
  current(dest);
  if (src.uuid === dest.uuid || slotOf(item)) throw Error("Cet objet ne peut pas être déplacé ici.");
  const depositing = isStore(dest);
  const max = quantity(qtyOf(item));
  let n = 1;
  if (max > 1) {
    const res = await dialog(esc(item.name), depositing ? "Déposer" : "Reprendre",
      `<p>${esc(src.name)} → <strong>${esc(dest.name)}</strong></p>`
      + (depositing && rooms(dest).length ? `<label>Emplacement<select name="room">${roomOptions(dest, room)}</select></label>` : "")
      + quantityField(max), fields => ({ n: Number(fields.qty.value), room: fields.room?.value }),
      (_e, dlg) => bindAmounts(dlg.element ?? dlg));
    if (!res?.n) return;
    n = quantity(res.n);
    room = res.room || room;
  }
  return transfer(item, dest, n, room);
}

async function transfer(item, destination, n, room) {
  const src = current(item.parent);
  const dest = current(destination);
  if (isStore(dest)) assertRoom(dest, room);
  if (slotOf(item) || !src.items.has(item.id)) throw Error("Cet objet n’est plus disponible.");
  const name = item.name;
  const from = isStore(src) ? `${src.name} · ${roomName(src, roomOf(src, item))}` : src.name;
  const to = isStore(dest) ? `${dest.name} · ${roomName(dest, room)}` : dest.name;
  const made = await moveItem(item, dest, quantity(n), { room: isStore(dest) ? room : null });
  if (!made) throw Error("Transfert interrompu.");
  const summary = `${name} ×${n} · ${from} → ${to}`;
  return { summary, made };
}

/** Changement de pièce sans recréer le document. Vers un autre stockage, moveItem gère les piles. */
export async function relocate(item, stores) {
  const src = current(item.parent);
  const here = roomOf(src, item);
  const targets = stores.filter(a => canEdit(a) && (a !== src || rooms(a).length));
  if (!targets.length) return;
  const max = quantity(qtyOf(item));
  const html = `<p>${esc(item.name)} ×${max}</p><label>Destination<select name="dest">${targets
    .map(a => option(a.uuid, a.name, src.uuid)).join("")}</select></label>
    <label>Emplacement<select name="room"></select></label>${max > 1 ? quantityField(max, max) : ""}`;
  const answer = await dialog("Déplacer un objet", "Déplacer", html,
    f => ({ dest: f.dest.value, room: f.room.value, n: Number(f.qty?.value ?? 1) }),
    (_e, dlg) => {
      const root = dlg.element ?? dlg;
      const to = root.querySelector('[name="dest"]'), room = root.querySelector('[name="room"]');
      const count = root.querySelector(".dm-count")?.parentElement;
      const change = () => {
        const a = targets.find(t => t.uuid === to.value);
        room.innerHTML = roomOptions(a, a === src ? here : GENERAL);
        if (a === src) room.querySelector("option:checked")?.remove();
        if (count) count.hidden = a === src;
      };
      to.addEventListener("change", change);
      change();
      bindAmounts(root);
    });
  if (!answer?.dest) return;
  const dest = current(targets.find(a => a.uuid === answer.dest));
  if (dest !== src) return transfer(item, dest, answer.n, answer.room);
  return actorLock(src, async () => {
    const a = current(src), it = a.items.get(item.id);
    assertRoom(a, answer.room);
    if (!it || slotOf(it) || roomOf(a, it) !== here) throw Error("Cet objet a déjà changé d’emplacement.");
    if (answer.room === here) return;
    const updated = await it.update({
      [`flags.${MOD}.room`]: answer.room, [`flags.${MOD}.px`]: null, [`flags.${MOD}.py`]: null
    });
    if (!updated) throw Error("Déplacement annulé.");
    const summary = `${it.name} → ${roomName(a, answer.room)}`;
    return { summary, made: it };
  });
}

// Les meubles et mentions manuscrites de la 2.x restent des lignes, jamais des Items fabriqués.
export function lines(a, room) {
  return room === GENERAL ? a.system.general ?? [] : findRoom(a, room)?.lines ?? [];
}
export async function editLine(store, room, id) {
  const old = id ? lines(store, room).find(l => l.id === id) : null;
  if (id && !old) throw Error("Cette ligne n’existe plus.");
  const answer = await dialog(old ? "Modifier la ligne" : "Ajouter une ligne", old ? "Enregistrer" : "Ajouter",
    `<p>Une ligne sert à noter du mobilier ou des provisions sans créer d’objet sur la fiche.</p>
    <label>Nom<input name="label" required autofocus placeholder="Ex. Lit de camp" value="${esc(old?.t)}"></label>
    ${quantityField(null, old?.q ?? 1)}${rooms(store).length ? `<label>Emplacement<select name="room">${roomOptions(store, room)}</select></label>` : ""}
    ${old ? '<label class="dm-delete"><input type="checkbox" name="remove"> Supprimer cette ligne</label>' : ""}`,
    f => ({ t: f.label.value.trim(), q: Number(f.qty.value), room: f.room?.value || room, remove: f.remove?.checked }));
  if (!answer || typeof answer !== "object") return;
  if (!answer.remove && !answer.t) throw Error("Donne un nom à cette ligne.");
  const target = answer.room;
  return actorLock(store, async () => {
    const a = current(store);
    assertRoom(a, room);
    assertRoom(a, target);
    const copy = { system: { rooms: foundry.utils.deepClone(rooms(a)), general: foundry.utils.deepClone(a.system.general || []) } };
    const source = lines(copy, room);
    const idx = source.findIndex(l => l.id === id);
    if (old && (idx === -1 || source[idx].t !== old.t || source[idx].q !== old.q)) {
      throw Error("Cette ligne a changé entre-temps. Rouvre-la pour la modifier.");
    }
    const next = { ...(old ? source[idx] : { id: foundry.utils.randomID(8) }), t: answer.t, q: quantity(answer.q) };
    if (old && (answer.remove || target !== room)) source.splice(idx, 1);
    if (!answer.remove) {
      if (old && target === room) source[idx] = next;
      else {
        if (target !== room) { delete next.x; delete next.y; delete next.px; delete next.py; }
        const list = target === GENERAL ? copy.system.general : (findRoom(copy, target).lines ??= []);
        list.push(next);
      }
    }
    const upd = {};
    if ([room, target].includes(GENERAL)) upd["system.general"] = copy.system.general;
    if (room !== GENERAL || target !== GENERAL) upd["system.rooms"] = copy.system.rooms;
    if (!await a.update(upd)) throw Error("Enregistrement annulé.");
    const summary = answer.remove ? `Ligne supprimée · ${old.t}` : `${next.t} ×${next.q} · ${roomName(a, target)}`;
    return { summary };
  });
}
