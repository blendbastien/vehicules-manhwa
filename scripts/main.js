/* Véhicules Manhwa — point d'entrée : types d'acteur « Véhicule » et « Bien », fiche, Domaine (stockage), Garage, réglages, relais MJ. */
import { MOD, TYPE } from "./data.js";
import { VehicleData } from "./model.js";
import { VehicleSheet } from "./sheet.js";
import { Garage, putInService, newVehicle } from "./garage.js";
import { initSocket, isVehicle } from "./core.js";
import { pinHud, renderHud } from "./hud.js";
import { PropertyData } from "./property-model.js";
import { Atelier, PTYPE, newProperty } from "./logement.js";
import { Domaine } from "./domaine.js";

/* la « fiche » d'un bien ouvre simplement le stockage de ce lieu */
class PropertySheet extends foundry.applications.sheets.ActorSheetV2 { render(options) { if (options === true || options?.force) Domaine.open(this.document.uuid); return this; } }   /* Foundry rappelle render(false) à chaque mise à jour : on n'ouvre que sur une demande explicite */

Hooks.once("init", () => {
  CONFIG.Actor.dataModels[TYPE] = VehicleData;
  CONFIG.Actor.dataModels[PTYPE] = PropertyData;
  CONFIG.Actor.typeIcons = CONFIG.Actor.typeIcons || {}; CONFIG.Actor.typeIcons[TYPE] = "fa-solid fa-sailboat"; CONFIG.Actor.typeIcons[PTYPE] = "fa-solid fa-house-chimney";
  const DSC = foundry.applications.apps?.DocumentSheetConfig ?? globalThis.DocumentSheetConfig;
  DSC.registerSheet(Actor, MOD, VehicleSheet, { types: [TYPE], makeDefault: true, label: "Fiche de véhicule" });
  DSC.registerSheet(Actor, MOD, PropertySheet, { types: [PTYPE], makeDefault: true, label: "Domaine" });
  const rerender = () => { for (const app of foundry.applications.instances.values()) if (app instanceof VehicleSheet || app instanceof Garage || app instanceof Domaine || app instanceof Atelier) app.render(); };
  game.settings.register(MOD, "mode", { name: "Affichage des caractéristiques", hint: "Narratif (libellés), chiffré, ou les deux. Modifiable aussi dans Domaine › Réglages des véhicules.", scope: "world", config: true, type: String, default: "narrative", choices: { narrative: "Narratif", numeric: "Chiffré", both: "Les deux" }, onChange: rerender });
  game.settings.register(MOD, "sizeSlots", { scope: "world", config: false, type: Object, default: {}, onChange: rerender });
  game.settings.register(MOD, "roomStyles", { scope: "world", config: false, type: Object, default: {}, onChange: rerender });   /* 2.6 — style par défaut de chaque genre de pièce */
  game.settings.register(MOD, "directoryButton", { name: "Bouton « Domaine » dans l'onglet Acteurs", scope: "user", config: true, type: Boolean, default: true, onChange: () => ui.actors?.render() });
});

Hooks.once("ready", () => {
  initSocket();
  // L'interface de la Fiche et les anciennes macros emploient toujours le nom Logement.
  globalThis.VEHICULES = {
    Domaine, Atelier, Logement: Domaine, Garage, VehicleSheet,
    logement: sel => Domaine.open(sel), garage: () => Domaine.open(),
    garageSettings: () => Garage.open(), atelier: (uuid, view) => Atelier.open(uuid, view),
    putInService, newVehicle, newProperty, pinHud, renderHud
  };
  game.modules.get(MOD).api = globalThis.VEHICULES;
  if (!game.documentTypes?.Actor?.includes(PTYPE)) console.error(`${MOD} | le type d'acteur ${PTYPE} n'est pas déclaré : vérifier module.json (documentTypes).`);
  if (!game.documentTypes?.Actor?.includes(TYPE)) console.error(`${MOD} | le type d'acteur ${TYPE} n'est pas déclaré : vérifier module.json (documentTypes).`);
});

/* bouton Domaine dans l'onglet Acteurs */
Hooks.on("renderActorDirectory", (app, html) => {
  try {
    if (!game.settings.get(MOD, "directoryButton")) return; const root = html instanceof HTMLElement ? html : html?.[0] ?? app.element; if (!root || root.querySelector(".vm-dirbtn")) return;
    const btn = document.createElement("button"); btn.type = "button"; btn.className = "vm-dirbtn"; btn.innerHTML = `<i class="fa-solid fa-boxes-stacked"></i> Domaine`; btn.addEventListener("click", ev => { ev.preventDefault(); Domaine.open(); });
    const bar = root.querySelector(".header-actions") || root.querySelector(".directory-header") || root; bar.appendChild(btn);
  } catch (e) { console.error(MOD, e); }
});
/* outil Domaine dans les contrôles de jetons */
Hooks.on("getSceneControlButtons", controls => {
  const tool = { name: "vmGarage", title: "Domaine — logements et véhicules", icon: "fa-solid fa-house-chimney", button: true, visible: true, order: 97, onChange: () => Domaine.open(), onClick: () => Domaine.open() };
  if (Array.isArray(controls)) controls.find(c => c.name === "token")?.tools?.push(tool); else { const t = controls.tokens || controls.token; if (t?.tools) t.tools.vmGarage = tool; }
});
/* le Garage se met à jour quand un véhicule change */
const refreshGarage = a => { if (isVehicle(a)) foundry.applications.instances.get("vm-garage")?.render(); };
Hooks.on("createActor", refreshGarage); Hooks.on("deleteActor", refreshGarage); Hooks.on("updateActor", refreshGarage);

/* 2.7.1 — préférences de choix rangées dans la partie (réglages « utilisateur », attachés au compte) et non plus dans le navigateur.
 * Reprise : une valeur encore présente dans le navigateur est recopiée une fois ; une valeur déjà dans la partie n'est jamais écrasée. */
Hooks.once("ready", async () => { try { const st = game.settings.storage.get("user"); if (!st?.getSetting) return; let n = 0;
  for (const k of ["directoryButton", "hudCollapsed", "hudVehicle"]) { const full = `vehicules-manhwa.${k}`; if (st.getSetting(full, game.user.id)) continue; const raw = localStorage.getItem(full); if (raw === null) continue;
    let v; try { v = JSON.parse(raw); } catch (e) { continue; } if (JSON.stringify(game.settings.get("vehicules-manhwa", k)) === JSON.stringify(v)) continue; await game.settings.set("vehicules-manhwa", k, v); n++; }
  if (n) console.info(`vehicules-manhwa | ${n} préférence(s) reprise(s) du navigateur et enregistrée(s) dans la partie.`); } catch (e) { console.warn("vehicules-manhwa", "reprise des préférences", e); } });
