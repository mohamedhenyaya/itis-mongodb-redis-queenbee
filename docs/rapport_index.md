# J1-07 · Rapport d'index

## Protocole

- Collection `measures` : **115 210 documents** (10 du dépôt + 115 200 générés).
- Mesure avec `explain("executionStats")`, chaque requête lancée 5 fois, temps médian retenu.
- Étapes : suppression des index → mesures AVANT → création de `{ ruche_id: 1, date: -1 }` → mêmes mesures APRÈS.
- Script : `mongo/index/index_j1.js`.

| Requête | Besoin | Filtre |
|---|---|---|
| Q1 | Historique d'une ruche | `{ ruche_id: "RU-1042" }` trié par date décroissante |
| Q2 | Dernières 24 h | `{ ruche_id: "RU-1042", date >= 15/12 }` |
| Q3 | Dernière mesure | Q1 + `limit(1)` |
| Q4 | Contre-exemple | `{ date >= 15/12 23h }`, sans ruche |

## AVANT index

| Requête | Plan | Clés examinées | Documents examinés | Documents retournés | Temps |
|---|---|---:|---:|---:|---:|
| Q1 | SORT ← COLLSCAN | 0 | 115 210 | 288 | 51 ms |
| Q2 | SORT ← COLLSCAN | 0 | 115 210 | 96 | 42 ms |
| Q3 | SORT ← COLLSCAN | 0 | 115 210 | 1 | 40 ms |
| Q4 | COLLSCAN | 0 | 115 210 | 1 610 | 34 ms |

## APRÈS index `{ ruche_id: 1, date: -1 }`

| Requête | Plan | Clés examinées | Documents examinés | Documents retournés | Temps |
|---|---|---:|---:|---:|---:|
| Q1 | FETCH ← IXSCAN | 288 | 288 | 288 | 0 ms |
| Q2 | FETCH ← IXSCAN | 96 | 96 | 96 | 0 ms |
| Q3 | LIMIT ← FETCH ← IXSCAN | 1 | 1 | 1 | 0 ms |
| Q4 | COLLSCAN | 0 | 115 210 | 1 610 | 30 ms |

Création de l'index : 329 ms · Taille : 2,1 Mo (2 183 168 octets).

## Interprétation

1. **Sans index**, MongoDB lit les 115 210 documents pour en renvoyer 288 (Q1), puis trie en mémoire (`SORT`). Environ 400 documents lus pour 1 utile.
2. **Avec l'index**, documents examinés = documents retournés : MongoDB lit uniquement ce qui est utile. Le temps passe de 40–51 ms à moins de 1 ms. L'étape `SORT` disparaît, car l'index est déjà trié par date décroissante.
3. **Q3** n'examine qu'une seule clé : la dernière mesure est obtenue directement.
4. **Q4 reste en COLLSCAN** : l'index commence par `ruche_id`. Une requête sans ce champ ne peut pas l'utiliser (règle du préfixe). Aucun besoin métier ne justifie un index sur `date` seule, donc on ne le crée pas.
5. **Coût** : 2,1 Mo et une mise à jour de l'index à chaque insertion. Acceptable, car une mesure est écrite une fois et lue de nombreuses fois.
6. **Double rôle** : l'index est `unique`, il empêche aussi les doublons (même ruche, même date).

## Index géospatial `2dsphere` sur `hives.position`

- Sans index, `$near` **échoue** : l'index est obligatoire.
- Avec index : les 5 ruches les plus proches de Kolda dans un rayon de 10 km (RU-0142, RU-1034, RU-1338, RU-1354, RU-0143).
- Usage : priorisation des visites, en trouvant les ruches voisines d'une ruche à risque.

## Index texte sur `inspections.observations.texte`

- Langue française : la recherche `frelon` trouve « frelons » (RU-0142).
- Remplace une regex `/frelon/i`, qui parcourrait toute la collection.

## Index retenus

| Collection | Index | Rôle |
|---|---|---|
| `measures` | `idx_ruche_date` `{ ruche_id: 1, date: -1 }`, unique | Lecture par ruche et période, anti-doublon |
| `hives` | `idx_code_unique` `{ code: 1 }`, unique | Anti-doublon sur le code ruche |
| `hives` | `idx_position_2dsphere` | Recherche par distance |
| `inspections` | `idx_texte_observations` | Recherche dans les notes |