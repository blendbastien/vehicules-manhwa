/* node --test tests/transfers.test.mjs — sans instance Foundry ni données de partie. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { MOD, TYPE, CAT } from "../scripts/data.js";
import { gmDo, moveItem, qtyOf, isEquipped, cargoItems, installed, actorLock } from "../scripts/core.js";

const property = `${MOD}.property`;
globalThis.game = { actors: new Map(), settings: { get: () => ({}) } };

class Collection extends Map {
  find(fn) { return [...this.values()].find(fn); }
  filter(fn) { return [...this.values()].filter(fn); }
}

let serial = 0;
function actor(type = "character") {
  const id = String(++serial);
  const a = {
    id, uuid: `Actor.${id}`, type, items: new Collection(), isOwner: true,
    system: { rooms: [{ id: "cave" }, { id: "hall" }] },
    async createEmbeddedDocuments(kind, docs, { keepId } = {}) {
      assert.equal(kind, "Item");
      return docs.map(doc => {
        if (keepId) assert.ok(doc._id);
        else assert.equal(doc._id, undefined);
        return add(this, doc);
      });
    }
  };
  game.actors.set(id, a);
  return a;
}

function add(parent, data = {}) {
  const id = data._id ?? String(++serial);
  const item = {
    name: "Ration", img: "ration.webp", type: "item", flags: {}, system: { quantity: 1 },
    ...structuredClone(data), id, parent,
    toObject() {
      const { id, parent, toObject, update, delete: remove, ...rest } = this;
      return structuredClone({ _id: id, ...rest });
    },
    async update(patch) { this.system.quantity = patch["system.quantity"]; return this; },
    async delete() { this.parent.items.delete(this.id); return this; }
  };
  parent.items.set(id, item);
  return item;
}

test("personnage → pièce → véhicule → personnage, avec répartition des quantités et nettoyage des repères", async () => {
  const hero = actor(), house = actor(property), ship = actor(TYPE);
  const data = { system: { quantity: 4, rank: "B", ammo: { value: 3 } }, flags: { [CAT]: { id: "17" }, [MOD]: { custom: "ok" } } };
  const carried = add(hero, data);
  const stored = await moveItem(carried, house, 3, { room: "cave" });
  assert.equal(qtyOf(carried), 1);
  assert.equal(qtyOf(stored), 3);
  assert.equal(stored.flags[MOD].room, "cave");
  Object.assign(stored.flags[MOD], { mk: "rect", px: 0.7, py: 0.3, sw: 2, sh: 1 });
  const cargo = await moveItem(stored, ship, 3, { room: "hall" });
  assert.equal(house.items.size, 0);
  assert.deepEqual(cargo.flags, { [CAT]: { id: "17" }, [MOD]: { custom: "ok", room: "hall" } });
  assert.equal(await moveItem(cargo, hero, 3, { room: null }), carried);
  assert.deepEqual(carried.system, data.system);
  assert.deepEqual(carried.flags, data.flags);
  assert.equal(ship.items.size, 0);
});

test("la pile destinataire garde sa position et accepte le rangement général historique", async () => {
  const hero = actor(), house = actor(property);
  const stock = add(house, { flags: { [MOD]: { mk: "icon", px: 0.5 } } });
  const result = await moveItem(add(hero), house, 1, { room: "_g" });
  assert.equal(result, stock);
  assert.equal(qtyOf(stock), 2);
  assert.equal(stock.flags[MOD].px, 0.5);
});

test("les homonymes différents ne fusionnent jamais", async () => {
  const hero = actor(), house = actor(property);
  const original = add(house);
  for (const data of [
    { system: { quantity: 1, rank: "S" } }, { system: { quantity: 1, ammo: { value: 2 } } },
    { flags: { [CAT]: { id: "22" } } }, { flags: { manhwa: { enchant: true } } },
    { effects: [{ bonuses: [1] }] }, { img: "other.webp" }
  ]) await moveItem(add(hero, data), house);
  await moveItem(add(hero), house, 1, { room: "cave" });
  assert.equal(house.items.size, 8);
  assert.equal(qtyOf(original), 1);
});

test("un objet sans champ quantité est unique et conserve son schéma", async () => {
  const hero = actor(), house = actor(property);
  for (let i = 0; i < 2; i++) {
    const item = add(hero, { system: { rank: "A" } });
    assert.equal(qtyOf(item), 1);
    const result = await moveItem(item, house);
    assert.deepEqual(result.system, { rank: "A" });
  }
  assert.equal(house.items.size, 2);
});

test("refus des quantités invalides ou supérieures au stock, sans plafonnement silencieux", async () => {
  const hero = actor(), house = actor(property), item = add(hero);
  for (const qty of [NaN, Infinity, -1, 0, 0.5, 2, "1"]) {
    await assert.rejects(moveItem(item, house, qty), /Quantité/);
  }
  item.system.quantity = 0;
  await assert.rejects(moveItem(item, house), /stock/);
  assert.equal(hero.items.size, 1);
  assert.equal(house.items.size, 0);
});

test("relecture sous verrou après clics rapprochés et refus d’un ancien document", async () => {
  const hero = actor(), home = actor(property), vehicle = actor(TYPE), item = add(hero);
  const results = await Promise.allSettled([moveItem(item, home), moveItem(item, vehicle)]);
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
  assert.equal(home.items.size + vehicle.items.size, 1);
  assert.equal(hero.items.size, 0);
  await assert.rejects(moveItem(item, vehicle), /plus dans/);
  const pile = add(hero, { system: { quantity: 4 } });
  const split = await Promise.allSettled([moveItem(pile, home, 3), moveItem(pile, vehicle, 2)]);
  assert.equal(split.filter(r => r.status === "fulfilled").length, 1);
  const sum = [hero, home, vehicle].flatMap(a => [...a.items.values()]).reduce((n, it) => n + qtyOf(it), 0);
  assert.equal(sum, 5);
});

test("transferts opposés sous double verrou sans interblocage", { timeout: 1000 }, async () => {
  const home = actor(property), vehicle = actor(TYPE);
  const a = add(home, { name: "Clé" }), b = add(vehicle);
  await Promise.all([moveItem(a, vehicle), moveItem(b, home)]);
  assert.equal(home.items.find(() => true).name, "Ration");
  assert.equal(vehicle.items.find(() => true).name, "Clé");
});

test("droits des deux acteurs, disparition du lieu ou de la pièce et déplacement vers soi", async () => {
  const hero = actor(), house = actor(property), item = add(hero);
  await assert.rejects(moveItem(item, hero), /différents/);
  await assert.rejects(moveItem(item, house, 1, { room: "deleted" }), /pièce/);
  hero.isOwner = false;
  await assert.rejects(moveItem(item, house), /modifier/);
  hero.isOwner = true;
  const revoke = actorLock(house, () => { house.isOwner = false; });
  await assert.rejects(moveItem(item, house), /modifier/);
  await revoke;
  game.actors.delete(house.id);
  await assert.rejects(moveItem(item, house), /disponible/);
  assert.equal(hero.items.size, 1);
  assert.equal(house.items.size, 0);
});

test("les objets, sacs et titres équipés restent sur la fiche", async () => {
  const hero = actor(), house = actor(property), item = add(hero);
  item.system.equipped = true;
  await assert.rejects(moveItem(item, house), /équipement/);
  item.system.equipped = false;
  for (const key of ["equippedBag", "equippedTitle", "equippedBags", "equippedTitles"]) {
    hero.system[key] = key.endsWith("s") ? [item.id] : item.id;
    assert.equal(isEquipped(item), true);
    await assert.rejects(moveItem(item, house), /équipement/);
    delete hero.system[key];
  }
  assert.equal(isEquipped(item), false);
});

test("installation et retrait de pièce sans mélange avec la soute, même après deux clics", async () => {
  const hero = actor(), ship = actor(TYPE);
  ship.system.slotsOverride = { hull: 1 };
  const flags = { slot: "hull", bonus: { hull: 2 }, from: "Pilote", env: ["sea"] };
  const gear = add(hero, { system: { quantity: 2 } });
  const result = await Promise.allSettled([moveItem(gear, ship, 1, flags), moveItem(gear, ship, 1, flags)]);
  assert.equal(result.filter(r => r.status === "fulfilled").length, 1);
  assert.equal(installed(ship).length, 1);
  assert.equal(cargoItems(ship).length, 0);
  const part = installed(ship)[0];
  assert.deepEqual(part.flags[MOD], flags);
  await assert.rejects(moveItem(part, actor(property)), /Démonte/);
  const recovered = await moveItem(part, hero);
  assert.equal(qtyOf(recovered), 2);
  assert.deepEqual(recovered.flags, {});
  assert.equal(ship.items.size, 0);
});

test("un retrait annulé par un hook ne crée aucune copie", async () => {
  const hero = actor(), house = actor(property);
  const item = add(hero, { system: { quantity: 2 } });
  item.update = item.delete = async () => undefined;
  await assert.rejects(moveItem(item, house, 1), /refusée/);
  await assert.rejects(moveItem(item, house, 2), /refusé/);
  assert.equal(qtyOf(item), 2);
  assert.equal(house.items.size, 0);
});

test("création annulée ou en erreur, restitution totale ou partielle et identité restaurée", async () => {
  for (const qty of [1, 3]) for (const silent of [true, false]) {
    const hero = actor(), house = actor(property);
    const item = add(hero, { flags: { [CAT]: { id: "23" } }, system: { quantity: 3 } });
    const before = item.toObject();
    house.createEmbeddedDocuments = async () => { if (silent) return []; throw new Error("Échec"); };
    await assert.rejects(moveItem(item, house, qty), /rendu/);
    assert.deepEqual(hero.items.get(item.id).toObject(), before);
    assert.equal(house.items.size, 0);
    assert.equal(hero.items.size, 1);
  }
});

test("fusion refusée sans erreur explicite, restitution de la pile d’origine", async () => {
  const hero = actor(), house = actor(property), item = add(hero), target = add(house);
  target.update = async () => undefined;
  await assert.rejects(moveItem(item, house), /rendu/);
  assert.equal(qtyOf(hero.items.get(item.id)), 1);
  assert.equal(qtyOf(target), 1);
});

function commissioning({ cancelCreate = false } = {}) {
  const gm = { id: "gm", name: "MJ", isGM: true };
  const player = { id: "player", name: "Zoé", isGM: false };
  game.users = new Collection([[gm.id, gm], [player.id, player]]);
  game.user = gm;
  game.folders = [{ id: "f", type: "Actor", getFlag: () => true }];
  globalThis.ui = { notifications: { info: () => {}, warn: () => {} } };
  const hero = actor();
  hero.testUserPermission = () => true;
  const item = add(hero, { name: "Barque", flags: { [CAT]: { cat: "Nautique", sub: "Rame", desc: "4 places" } }, system: { quantity: 2 } });
  const itemUuid = `${hero.uuid}.Item.${item.id}`;
  globalThis.fromUuid = async uuid => uuid === itemUuid ? hero.items.get(item.id) : null;
  const created = new Set();
  globalThis.Actor = {
    async create(data) {
      if (cancelCreate) return undefined;
      const vehicle = { ...data, uuid: "Actor." + (++serial), async delete() { created.delete(this); return this; } };
      created.add(vehicle);
      return vehicle;
    }
  };
  return { hero, item, created, start: () => gmDo("create", { itemUuid }) };
}

test("mise en service annulée avant création, aucun débit de la pile", async () => {
  const { item, created, start } = commissioning({ cancelCreate: true });
  assert.equal(await start(), null);
  assert.equal(qtyOf(item), 2);
  assert.equal(created.size, 0);
});

test("mise en service annulée au retrait, suppression de la nouvelle fiche", async () => {
  const { hero, item, created, start } = commissioning();
  item.update = item.delete = async () => undefined;
  assert.equal(await start(), null);
  assert.equal(qtyOf(item), 2);
  item.system.quantity = 1;
  assert.equal(await start(), null);
  assert.equal(hero.items.size, 1);
  assert.equal(created.size, 0);
});

test("deux véhicules du Catalogue donnent deux fiches appartenant au joueur, y compris si le MJ valide trois fois", async () => {
  const { hero, created, start } = commissioning();
  const results = await Promise.all([start(), start(), start()]);
  assert.equal(results.filter(Boolean).length, 2);
  assert.equal(hero.items.size, 0);
  assert.equal(created.size, 2);
  for (const vehicle of created) {
    assert.equal(vehicle.system.owner, "player");
    assert.equal(vehicle.ownership.player, 3);
    assert.equal(vehicle.system.base.passengers, 4);
  }
});

test("une pile déplacée par un autre joueur pendant le retrait n’absorbe pas le dépôt", async () => {
  const hero = actor(), house = actor(property), item = add(hero);
  const stack = add(house, { flags: { [MOD]: { room: "cave" } } });
  const remove = item.delete.bind(item);
  item.delete = async () => {
    stack.flags[MOD].room = "hall";
    return remove();
  };
  const made = await moveItem(item, house, 1, { room: "cave" });
  assert.equal(qtyOf(stack), 1);
  assert.equal(made.flags[MOD].room, "cave");
  assert.equal(house.items.size, 2);
});
