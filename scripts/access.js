/* Un seul joueur à la fois, dans le lieu comme sur la fiche du véhicule. */
import { esc, gmDo, isVehicle, usersOwning } from "./core.js";

const levels = { none: "Aucun accès", view: "Peut voir", edit: "Peut modifier" };
const selection = new WeakMap();
const manager = actor => game.user.isGM || actor.system.owner === game.user.id;
const permission = (actor, id) => actor.ownership?.[id] ?? actor.ownership?.default ?? 0;
const level = (actor, id) => {
  const value = permission(actor, id);
  return value >= 3 ? "edit" : value >= 2 ? "view" : value === 1 ? "limited" : "none";
};

// Seul le propriétaire joueur d’un véhicule est limité à ses groupes et amis.
// Les droits existants restent modifiables même après la sortie d’un groupe.
function contacts() {
  const mine = game.actors.filter(a => !isVehicle(a) && a.hasPlayerOwner && a.testUserPermission(game.user, "OWNER"));
  const characters = new Set(mine.map(a => a.uuid));
  const ids = new Set();
  const seen = new Set();
  const add = uuid => {
    if (!uuid || seen.has(uuid)) return;
    seen.add(uuid);
    const actor = fromUuidSync(uuid);
    if (actor) for (const user of usersOwning(actor)) ids.add(user.id);
  };
  try {
    const groups = globalThis.MANHWA?.parties?.() ?? game.settings.get("manhwa-sheet", "parties")?.list ?? [];
    for (const { members = [] } of groups) {
      if (members.some(m => characters.has(m.uuid))) for (const m of members) add(m.uuid);
    }
  } catch (error) { console.debug("vehicules-manhwa", error); }
  const visit = list => {
    for (const friend of list ?? []) {
      if (friend.folder) visit(friend.children);
      else add(friend.uuid);
    }
  };
  for (const a of mine) visit(a.system?.carnet?.friends);
  return ids;
}

const option = (id, name, selected) => `<option value="${esc(id)}"${selected === id ? " selected" : ""}>${esc(name)}</option>`;

export function renderAccess(actor) {
  const vehicle = isVehicle(actor), manage = manager(actor);
  const owner = actor.system.owner;
  const players = game.users.filter(u => !u.isGM).sort((a, b) => a.name.localeCompare(b.name, "fr"));
  const eligible = vehicle && manage && !game.user.isGM ? contacts() : null;
  const selected = selection.get(actor);
  const current = [], available = [];
  let shared = 0;
  for (const u of players) {
    if (u.id === owner) continue;
    const value = level(actor, u.id);
    if (value !== "none") {
      const label = value === "limited" ? "Limité" : levels[value];
      current.push(option(u.id, `${u.name} · ${label}`, selected));
      if (value !== "limited") shared++;
    } else if (manage && (!eligible || eligible.has(u.id))) {
      available.push(option(u.id, u.name, selected));
    }
  }
  const group = (title, items) => items.length ? `<optgroup label="${title}">${items.join("")}</optgroup>` : "";
  const fields = current.length || available.length ? `<div class="vm-share-fields">
    <label>Joueur<select data-share-user>
      <option value="">Choisir un joueur…</option>
      ${group("Droits actuels", current)}${group(eligible ? "Groupes et amis" : "Autres joueurs", available)}
    </select></label>
    <label>Droit<select data-share-level disabled>
      <option value="" disabled>—</option>
      ${Object.entries(levels).map(([id, name]) => option(id, name)).join("")}
      <option value="limited" disabled hidden>Limité</option>
    </select></label>
  </div>` : `<p>${eligible ? "Aucun autre joueur dans tes groupes ou tes amis." : "Aucun autre joueur."}</p>`;
  const ownerLabel = vehicle ? "Propriétaire" : "Gestionnaire";
  const ownerName = game.users.get(owner)?.name || "Non attribué";
  const label = `${ownerLabel} · ${esc(ownerName)}`;
  const admin = manage && (!vehicle || game.user.isGM)
    ? `<details class="vm-share-admin"><summary>${label}</summary>
        <div class="vm-share-owner">
          <select data-share-owner aria-label="${ownerLabel}">${option("", "Aucun", owner)}
            ${players.map(u => option(u.id, u.name, owner)).join("")}
          </select>
        </div>
        ${vehicle ? "" : `<button type="button" class="vm-share-delete" data-act="delprop">Retirer ce lieu du registre</button>`}
      </details>`
    : `<p>${label}</p>`;
  const hint = !manage ? `Seul le ${ownerLabel.toLowerCase()} ou le MJ peut modifier les droits.`
    : vehicle ? (eligible ? "Partage avec tes groupes et tes amis." : "")
    : "Les détenteurs reçoivent automatiquement le droit de modifier ce lieu.";
  return `<section class="vm-share" aria-label="Accès">
    <header><strong><i class="fa-solid fa-key"></i> Accès</strong>
      <span>${shared ? `Partagé avec ${shared} joueur${shared > 1 ? "s" : ""}` : "Aucun partage"}</span>
    </header>
    ${fields}${hint ? `<p>${hint}</p>` : ""}${admin}
  </section>`;
}

export function bindAccess(content, actor) {
  const panel = content.querySelector(".vm-share");
  if (!panel || !actor) return;
  const user = panel.querySelector("[data-share-user]");
  const right = panel.querySelector("[data-share-level]");
  const owner = panel.querySelector("[data-share-owner]");
  // Le sélecteur de la Fiche recherche aussi par nom de personnage. Le monter
  // uniquement à l’ouverture évite le parcours des personnages à chaque rendu.
  const picker = globalThis.MANHWA?.pickers;
  if (owner && isVehicle(actor) && picker?.field && picker?.bind) {
    const admin = panel.querySelector(".vm-share-admin");
    admin.addEventListener("toggle", () => {
      if (!admin.open || !owner.isConnected) return;
      const box = owner.parentElement;
      box.innerHTML = picker.field({ mode: "user", name: "vmowner", multi: false,
        selected: actor.system.owner ? [actor.system.owner] : [], placeholder: "Joueur ou personnage…" });
      picker.bind(box);
    });
  }
  const sync = () => {
    if (user) {
      right.value = user.value ? level(actor, user.value) : "";
      right.disabled = !manager(actor) || !user.value || user.value === actor.system.owner;
    }
    if (owner?.isConnected) owner.value = actor.system.owner || "";
  };
  sync();
  user?.addEventListener("change", () => {
    selection.set(actor, user.value);
    sync();
  });
  const save = async (op, target, value) => {
    if (panel.inert || !manager(actor)) return;
    panel.inert = true;
    try {
      await gmDo(op, { vehicle: actor.uuid, target, ...(value ? { level: value } : {}) });
    } catch (error) {
      ui.notifications.warn(esc(error.message || "Impossible de modifier les accès."));
    } finally {
      panel.inert = false;
      sync();
    }
  };
  right?.addEventListener("change", () => {
    if (right.disabled || !Object.hasOwn(levels, right.value) || right.value === level(actor, user.value)) return;
    save("access", user.value, right.value);
  });
  panel.querySelector(".vm-share-owner")?.addEventListener("change", event => {
    if (isVehicle(actor) && !game.user.isGM) return;
    const el = event.target;
    if (el !== owner && !el.matches(".ms-rsel")) return;
    const id = el === owner ? el.value : el.querySelector('input[name="vmowner"]')?.value || "";
    if ((actor.system.owner || "") !== id) save("owner", id);
  });
}
