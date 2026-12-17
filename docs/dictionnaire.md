# J1-08 · Dictionnaire de données

Base MongoDB : `queenbee`. Version jour 1, à compléter au jour 2 (traçabilité) et au jour 3 (clés Redis).

## Niveaux de sensibilité

| Niveau | Définition | Exemple |
|---|---|---|
| **Public** | Publiable sans risque | Espèce d'abeille |
| **Interne** | Réservé à QueenBee | Mesures, état d'inspection |
| **Sensible** | Sa diffusion crée un risque (vol, dégradation) | Position GPS, photos |
| **Personnel** | Identifie une personne | Nom d'apiculteur, texte libre |

---

## Collection `hives` (ruches)

| Pourquoi | D'où | Jusqu'à quand |
|---|---|---|
| Rattacher mesures et inspections à une ruche et à un site ; recherche par distance | Dépôt (5), J1-02 (3), générateur (400). Source de vérité : PostgreSQL | Tant que la ruche est active, puis archivage (*à confirmer J3*) |

| Champ | Type | Description | Exemple | Sensibilité |
|---|---|---|---|---|
| `_id` | ObjectId | Identifiant technique | `ObjectId("…")` | Interne |
| `code` | string | Identifiant unique de la ruche (index unique) | `"RU-0142"` | Interne |
| `site` | string | Code du site (référence) | `"Kolda-03"` | Interne |
| `espece` | string | Espèce d'abeille | `"Apis mellifera"` | Public |
| `actif` | bool | Ruche en service ou non | `true` | Interne |
| `tags` | array\<string> | Étiquettes libres | `["colline", "ombre"]` | Interne |
| `position` | GeoJSON Point | `[longitude, latitude]`, index `2dsphere` | `{ type: "Point", coordinates: [-14.95, 12.88] }` | **Sensible** (vol de ruche) |
| `source` | string | `"generateur"` pour les données synthétiques (absent sinon) | `"generateur"` | Interne |

## Collection `inspections`

| Pourquoi | D'où | Jusqu'à quand |
|---|---|---|
| Suivre la santé des colonies, prioriser les visites | Saisie terrain par les inspecteurs (dépôt : 5 exemples) | Durée de vie de la ruche + historique sanitaire (*à confirmer J3*) |

| Champ | Type | Description | Exemple | Sensibilité |
|---|---|---|---|---|
| `_id` | ObjectId | Identifiant technique | `ObjectId("…")` | Interne |
| `ruche_id` | string | Ruche inspectée (référence `hives.code`) | `"RU-0143"` | Interne |
| `date` | date | Date de l'inspection (UTC) | `ISODate("2026-12-16T10:30:00Z")` | Interne |
| `etat` | string | `bon`, `surveillance` ou `critique` | `"surveillance"` | Interne |
| `observations` | array\<object> | Observations imbriquées | voir ci-dessous | Interne |
| `observations[].type` | string | `couvain`, `varroa`, `note` | `"varroa"` | Interne |
| `observations[].etat` | string | État du couvain | `"compact"` | Interne |
| `observations[].niveau` | int | Infestation varroa (0 à 10) | `5` | Interne |
| `observations[].photos` | array\<string> | Noms de fichiers photo | `["varroa_0143_01.jpg"]` | **Sensible** (lieu, personnes) |
| `observations[].texte` | string | Note libre, index texte français | `"Controle recommande…"` | **Personnel possible** (texte libre) |

## Collection `measures`

| Pourquoi | D'où | Jusqu'à quand |
|---|---|---|
| Surveiller température, humidité et poids ; détecter les anomalies | Capteurs IoT (dépôt : 10) ; jeu de test : `generation_des_donnees.py` avec paramètres climatiques sourcés (`config/references_climat.json`) | Brutes 1 an, puis moyennes horaires (*proposition, à confirmer J3*) |

| Champ | Type | Description | Exemple | Règle de validation | Sensibilité |
|---|---|---|---|---|---|
| `_id` | ObjectId | Identifiant technique | `ObjectId("…")` | — | Interne |
| `ruche_id` | string | Ruche mesurée (référence `hives.code`) | `"RU-0142"` | format `RU-` + 4 chiffres, ruche existante | Interne |
| `date` | date | Horodatage UTC, toutes les 15 min | `ISODate("2026-12-16T08:00:00Z")` | date valide ; unique avec `ruche_id` | Interne |
| `temperature` | double | Température **interne** (°C) | `34.5` | nombre, de 10 à 50 | Interne |
| `humidite` | int | Humidité relative (%) | `65` | nombre, de 0 à 100 | Interne |
| `poids_kg` | double | Poids de la ruche (kg) | `28.4` | nombre, > 0 et ≤ 150 | Interne |

Index : `idx_ruche_date` `{ ruche_id: 1, date: -1 }`, unique.

## Collection `rejets_import` (journal des rejets)

| Pourquoi | D'où | Jusqu'à quand |
|---|---|---|
| Tracer les données refusées et la raison du refus | `scripts/import_to_mongo.py` | 90 jours (*proposition, à confirmer J3*) |

| Champ | Type | Description | Exemple | Sensibilité |
|---|---|---|---|---|
| `document` | object | Donnée refusée, telle que reçue | `{ ruche_id: "RU-1042", temperature: 400, … }` | Interne |
| `motif` | string | Raison du rejet | `"temperature hors bornes [10, 50]"` | Interne |
| `collection` | string | Collection visée | `"measures"` | Interne |
| `source` | string | Fichier d'origine | `"measures_generees.json"` | Interne |
| `rejete_le` | date | Date du rejet (UTC) | `ISODate("2026-12-17T12:45:00Z")` | Interne |

---

## À compléter

- **Jour 2** : champs de traçabilité (auteur, dates de création et de modification, origine, version).
- **Jour 3** : clés Redis (cache, sessions, compteurs, alertes) avec durée de vie.
- Aucune donnée personnelle dans les clés Redis ni dans les journaux.