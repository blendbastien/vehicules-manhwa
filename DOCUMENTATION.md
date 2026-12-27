# Stockage et maintenance de Domaine

## Où vont les objets ?

Quand toutes les pièces sont affichées, **Déposer** envoie l’objet dans **Général** ou dans la **Soute**. Pour le ranger ailleurs, sélectionnez d’abord la pièce ou la zone. Vous pouvez aussi la préciser dans la fenêtre de quantité. Un déplacement à l’intérieur du même lieu conserve l’identifiant de la pile et réinitialise sa position sur le plan.

Le glisser-déposer fonctionne entre les panneaux et depuis les fiches. Le MJ peut déposer une copie d’un modèle depuis le répertoire Objets. Un sac, un titre ou un objet équipé doit être retiré de son emplacement sur le personnage avant le dépôt. Une pièce installée sur le véhicule se démonte depuis sa fiche.

Les meubles et autres lignes libres restent distincts des objets de personnage. **Modifier** permet de les renommer, de changer la quantité et l’emplacement ou de les supprimer. Une pièce supprimée depuis le plan renvoie son contenu dans le stockage général. La suppression du lieu entier reste une opération distincte.

## Consulter et aménager un plan

Le plan et le stockage occupent la même fenêtre. **← Stockage** restaure le personnage, les recherches et la pièce qui étaient affichés. **Ouvrir le stockage** cible la pièce choisie sur le plan et efface la recherche du stock pour en afficher tout le contenu. Les quantités apparaissent dans l’aperçu des cinq premières lignes.

- Choisissez l’étage ou le niveau dans la liste en haut du plan. **Ajuster** recadre le plan après un zoom. **Agrandir** masque la liste des pièces dans la fenêtre courante.
- Utilisez **Ajouter** pour placer une pièce automatiquement ou **Aménager → Tracer** pour la dessiner. Les autres formes et le contour sont accessibles via **Autres formes**. Un véhicule vide peut aussi recevoir des zones de départ.
- Dans **Aménager**, sélectionnez une pièce pour la renommer, la déplacer, modifier son apparence ou ouvrir **Objets et repères**. Les modifications sont enregistrées au fil des actions. **Terminer** referme les outils.
- **Échap** annule le geste ou l’outil en cours, réduit le plan agrandi ou revient au stockage selon la vue active.
- Pour un lieu, **Plan → Notes → Propriété et localisation** permet de retrouver le statut, le prix, les détenteurs et la position. **Travaux**, **Journal** et **Accès** restent disponibles selon les droits.

## Partage et administration

- Le gestionnaire et le MJ peuvent modifier les droits dans **Accès**. Le niveau Observateur ouvre la consultation du stock. Le niveau Propriétaire permet les transferts lorsque les deux fiches sont modifiables. Un droit Limité ne suffit pas pour inspecter les objets.
- Le menu **Pièces, statut et partage** de la création d’un lieu donne accès aux modèles et aux détenteurs. Ajouter un détenteur peut accorder des droits. Vérifiez séparément les accès si vous en retirez un.
- Le MJ retrouve les modes narratif et chiffré, ainsi que les emplacements par taille, dans **Réglages véhicules**. L’affichage flottant reste disponible depuis le garage et la fiche.
- Les prises de verrous sont locales au client et partagées avec la suite Manhwa. Deux navigateurs qui modifient la même pile au même moment ne bénéficient pas d’une transaction serveur. En cas de conflit, vérifiez les deux inventaires avant de recommencer.

## Intégration

La version 3.1.0 reprend les données des versions 2.x et 3.0.0. Elle conserve les types d’acteur `vehicules-manhwa.property` et `vehicules-manhwa.vehicle`, les Items intégrés, les drapeaux de pièce, d’équipement et de position, les étages, les lignes, les journaux et les réglages existants. L’ouverture de la fenêtre ne réécrit pas les documents.

| Fonction JavaScript | Effet |
| --- | --- |
| `VEHICULES.logement(uuid)` | Ouvre le stockage sur l’acteur demandé. Le paramètre est facultatif. |
| `VEHICULES.garage()` | Ouvre Domaine. |
| `VEHICULES.garageSettings()` | Renvoie l’application Garage utilisée par le menu MJ. |
| `VEHICULES.atelier(uuid, "plan")` | Ouvre le plan. Les autres vues sont `info`, `up`, `log` et `access` selon le document et les droits. |
| `VEHICULES.newProperty()` | Ouvre la création d’un lieu. |
| `VEHICULES.newVehicle()` | Ouvre la création de véhicule du MJ. |
| `VEHICULES.putInService()` | Propose les modèles disponibles dans les inventaires. |

Les mêmes fonctions sont exposées sur `game.modules.get("vehicules-manhwa").api`.

## Vérifications de développement

Depuis la racine du dépôt, utiliser Node.js 22.12 ou ultérieur. Les scénarios de navigateur utilisent Playwright avec Chromium installé. La variable facultative `CHROMIUM` peut indiquer son exécutable. Les tests emploient des documents et des API Foundry simulés. Ils ne nécessitent aucune donnée de partie.

```sh
node --test tests/transfers.test.mjs
node tests/browser.cjs
node tests/plan.cjs
python3 tools/package.py
```

Le dernier script crée et relit le ZIP destiné à Foundry. Il contrôle le manifeste et les fichiers chargés à l’exécution. Les tests et les outils de développement restent dans le dépôt.
