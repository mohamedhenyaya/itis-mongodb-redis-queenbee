# J1-04 · Tableau de décision : où stocker chaque donnée

Hypothèse de volume : 400 ruches × 96 mesures/jour = **38 400 mesures/jour**, soit environ **14 millions/an**.

| Concept | Volume | Lecture | Structure | Relations | Choix | Justification |
|---|---|---|---|---|---|---|
| **Utilisateurs** | Faible | À chaque connexion | Fixe | Coopérative, rôles | **PostgreSQL** (+ sessions dans Redis) | Droits d'accès et données personnelles : unicité, intégrité, transactions. Redis ne garde que la session temporaire. |
| **Sites** | Très faible (8) | Fréquente | Fixe + géométrie | Coopérative, pays, ruches | **PostgreSQL + PostGIS** | Peu de lignes, beaucoup de liens, zones géographiques gérées par PostGIS. |
| **Ruches** | Faible (400) | Très fréquente | Fixe | Site, mesures, inspections | **PostgreSQL** (source de vérité) + copie dans MongoDB | Au centre des relations. La copie MongoDB (`hives`) sert aux `$lookup` et à la recherche `$near`. |
| **Mesures** | Très fort (38 400/jour) | Par ruche et par période | Simple, extensible | La ruche seulement | **MongoDB** | Écritures massives et continues, lecture rapide grâce à l'index `{ruche_id, date}`, schéma souple pour de futurs capteurs. |
| **Inspections** | Moyen | Fréquente | Variable et imbriquée (observations, photos) | La ruche | **MongoDB** | Document lu et écrit d'un bloc ; saisie hors connexion plus simple avec un document autonome. |
| **Récoltes** | Faible | Moyenne | Fixe | Ruche, coopérative, lots | **PostgreSQL** | Valeur économique : totaux exacts, transactions, contraintes. |
| **Alertes** | Moyen, par pics | Diffusion immédiate | Simple | Ruche, site | **Redis** (diffusion) + **MongoDB** (historique) | Redis diffuse instantanément mais ne conserve rien : l'historique doit être stocké ailleurs. |

## Principe retenu

- **PostgreSQL** : ce qui est relationnel et doit rester exact (utilisateurs, sites, ruches, récoltes).
- **MongoDB** : ce qui est volumineux ou à structure variable (mesures, inspections, historique des alertes).
- **Redis** : jamais source de vérité. Il sert au cache, aux sessions, aux compteurs et à la diffusion.

## Défense orale (30 secondes)

« Le cœur relationnel reste dans PostgreSQL, car utilisateurs, sites, ruches et récoltes sont liés et doivent rester cohérents. MongoDB reçoit ce qui est volumineux ou variable : 38 400 mesures par jour et des inspections imbriquées saisies hors connexion. Redis accélère et diffuse, mais n'est jamais la source de vérité. »