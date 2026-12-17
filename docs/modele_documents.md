# J1-05 · Modèle de documents

Noms de champs du dépôt : `ruche_id`, `date`, `temperature`, `humidite`, `poids_kg`.

## 1. Inspection : observations imbriquées

### Document d'exemple

```javascript
{
  _id: ObjectId("..."),
  ruche_id: "RU-0143",                       // référence vers hives.code
  date: ISODate("2026-12-16T10:30:00Z"),
  etat: "surveillance",                      // bon | surveillance | critique
  observations: [                            // IMBRIQUÉ
    { type: "couvain", etat: "irregulier" },
    { type: "varroa",  niveau: 5, photos: ["varroa_0143_01.jpg"] },
    { type: "note",    texte: "Controle recommande dans une semaine" }
  ]
}
```

### Schéma

| Champ | Type | Obligatoire | Règle |
|---|---|---|---|
| `ruche_id` | string | oui | format `RU-` + 4 chiffres |
| `date` | date | oui | date BSON, pas une chaîne |
| `etat` | string | oui | `bon`, `surveillance` ou `critique` |
| `observations` | array | oui | quelques éléments par inspection |
| `observations[].type` | string | oui | `couvain`, `varroa`, `note` |
| `observations[].etat` | string | non | pour `couvain` |
| `observations[].niveau` | int | non | pour `varroa`, de 0 à 10 |
| `observations[].photos` | array de string | non | noms de fichiers, pas les images |
| `observations[].texte` | string | non | pour `note` |

### Pourquoi imbriquer

- **Lues ensemble** : une observation n'a pas de sens sans son inspection. Un document = une lecture et une écriture atomique.
- **Taille bornée** : quelques observations par inspection, très loin de la limite de 16 Mo.
- **Structure variable** : un couvain a un `etat`, un varroa un `niveau` et des `photos`, une note un `texte`. MongoDB accepte ces formes différentes dans le même tableau.
- **Hors connexion** : l'application terrain envoie un document complet et autonome à la synchronisation.
- **Photos** : seul le nom du fichier est stocké, les images restent dans un stockage de fichiers.

### Équivalent relationnel

```sql
CREATE TABLE inspection (
  id        UUID PRIMARY KEY,
  ruche_id  VARCHAR(10) NOT NULL REFERENCES ruche(code),
  date      TIMESTAMPTZ NOT NULL,
  etat      VARCHAR(20) NOT NULL
);
CREATE TABLE observation (
  id             SERIAL PRIMARY KEY,
  inspection_id  UUID NOT NULL REFERENCES inspection(id),
  type           VARCHAR(20) NOT NULL,
  etat           VARCHAR(20),   -- NULL sauf couvain
  niveau         INT,           -- NULL sauf varroa
  texte          TEXT           -- NULL sauf note
);
CREATE TABLE photo (
  id              SERIAL PRIMARY KEY,
  observation_id  INT NOT NULL REFERENCES observation(id),
  fichier         VARCHAR(255) NOT NULL
);
```

| | Relationnel | MongoDB |
|---|---|---|
| Lire une inspection complète | 3 tables, 2 jointures | 1 document |
| Enregistrer une inspection | Transaction sur 3 tables | 1 `insertOne` |
| Nouveau type d'observation | Nouvelle colonne, souvent NULL | Aucun changement |
| Toutes les observations varroa | Très simple (`WHERE type = 'varroa'`) | Possible (`$elemMatch`, `$unwind`) |

## 2. Mesures : un document par mesure ou regroupé ?

400 ruches × 96 mesures/jour = 38 400 mesures/jour, soit environ 14 millions/an.

| Option | Documents/an | Taille | Avantages | Inconvénients |
|---|---|---|---|---|
| **A. Un document par mesure** | ≈ 14 M | ≈ 100 octets | Simple, message capteur inséré tel quel, validation par mesure | Beaucoup de documents et d'entrées d'index |
| **B. Regroupement horaire** (4 mesures) | ≈ 3,5 M | ≈ 300 octets | 4× moins de documents | Mise à jour à chaque mesure, gain faible |
| **C. Regroupement journalier** (96 mesures max) | ≈ 146 000 | ≈ 6 Ko, borné | 96× moins de documents, une journée = 1 lecture | `$push` à chaque mesure, agrégations plus complexes |

Exemple de l'option C :

```javascript
{
  ruche_id: "RU-0142",
  jour: ISODate("2026-12-16T00:00:00Z"),
  nb: 96,
  mesures: [
    { date: ISODate("2026-12-16T00:00:00Z"), temperature: 34.1, humidite: 66, poids_kg: 28.3 }
    // ... jusqu'à 96 éléments
  ]
}
```

### Choix : option A, un document par mesure

1. Cohérent avec le dépôt et la suite du TP (validation de schéma, pipelines, index).
2. Le message capteur s'insère directement, sans logique de regroupement.
3. L'index `{ ruche_id: 1, date: -1 }` rend la lecture efficace (voir `rapport_index.md`).
4. Volume acceptable : environ 1,5 Go/an hors index.

**Limite :** en production, une **collection time series** MongoDB ferait automatiquement le regroupement de l'option C tout en gardant la simplicité de l'option A.

## 3. Lien ruche ↔ site : référencer

La ruche stocke seulement le code du site (`site: "Kolda-03"`), pas l'objet site complet.

| Critère | Analyse |
|---|---|
| Cardinalité | Un site pour environ 50 ruches : imbriquer dupliquerait le site 50 fois |
| Modifications | Si un site change, on ne le modifie qu'à un endroit |
| Source de vérité | Les sites sont dans PostgreSQL + PostGIS ; MongoDB ne garde que la clé |
| Besoin | Le rapport par site n'a besoin que du code pour regrouper |

Même logique pour mesures et inspections → ruche : **référence par `ruche_id`**. Une ruche a des milliers de mesures, une croissance sans limite qu'on ne peut pas imbriquer.