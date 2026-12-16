// =====================================================================
// J1-03 - Requetes commentees
// Lancement (Git Bash) :
//   docker exec -i queenbee-mongodb mongosh queenbee --quiet < mongo/requetes_j1.js
// =====================================================================

// ---------------------------------------------------------------------
// R1. COMPARAISON ($gt = "greater than", plus grand que)
// Besoin : reperer les mesures de surchauffe (> 38 C).
// Une colonie saine maintient son couvain vers 34-36 C.
// ---------------------------------------------------------------------
print("\n=== R1 : mesures avec temperature > 38 C ===");
printjson(db.measures.find(
  { temperature: { $gt: 38 } },
  { _id: 0, ruche_id: 1, date: 1, temperature: 1 }
).toArray());
// Attendu : les 2 mesures de RU-0202 (39.5 et 40.1)

// ---------------------------------------------------------------------
// R2a. $in : une valeur parmi une liste, sur UN SEUL champ
// Besoin : lister les ruches de deux sites du Senegal.
// ---------------------------------------------------------------------
print("\n=== R2a : ruches des sites Kolda-03 ou Dakar-01 ($in) ===");
printjson(db.hives.find(
  { site: { $in: ["Kolda-03", "Dakar-01"] } },
  { _id: 0, code: 1, site: 1, actif: 1 }
).toArray());

// ---------------------------------------------------------------------
// R2b. $or : conditions sur des champs DIFFERENTS
// Besoin : inspections preoccupantes = etat "critique" OU "surveillance".
// ---------------------------------------------------------------------
print("\n=== R2b : inspections critiques ou en surveillance ($or) ===");
printjson(db.inspections.find(
  { $or: [ { etat: "critique" }, { etat: "surveillance" } ] },
  { _id: 0, ruche_id: 1, etat: 1 }
).toArray());
// Remarque : ici les 2 conditions portent sur le meme champ, donc
// { etat: { $in: ["critique", "surveillance"] } } donnerait le meme resultat.
// $or devient indispensable quand les conditions portent sur des champs differents.

// ---------------------------------------------------------------------
// R3. TABLEAU IMBRIQUE : $elemMatch
// Besoin : inspections ou UNE MEME observation est de type "varroa"
// ET a un niveau >= 5.
// $elemMatch impose que les 2 conditions soient vraies sur le MEME element.
// Sans lui, MongoDB accepterait un type "varroa" dans une observation
// et un niveau >= 5 dans une AUTRE observation.
// ---------------------------------------------------------------------
print("\n=== R3 : observation varroa avec niveau >= 5 ($elemMatch) ===");
printjson(db.inspections.find(
  { observations: { $elemMatch: { type: "varroa", niveau: { $gte: 5 } } } },
  { _id: 0, ruche_id: 1, etat: 1, "observations.$": 1 }  // "$" = seulement l'observation qui correspond
).toArray());
// Attendu : RU-0143 (niveau 5) et RU-0202 (niveau 8)

// ---------------------------------------------------------------------
// R4. PROJECTION + TRI + LIMITE
// Besoin : les 3 mesures les plus lourdes.
//   - projection : on ne renvoie que 3 champs (moins de donnees transferees)
//   - sort({ poids_kg: -1 }) : tri decroissant (-1), croissant serait 1
//   - limit(3) : on garde les 3 premiers
// ---------------------------------------------------------------------
print("\n=== R4 : top 3 des mesures par poids ===");
printjson(db.measures.find(
  {},
  { _id: 0, ruche_id: 1, date: 1, poids_kg: 1 }
).sort({ poids_kg: -1 }).limit(3).toArray());
// Attendu : RU-0201 (31.7 et 31.5) puis RU-0301 (29.7)

// ---------------------------------------------------------------------
// R5. DIFFERENCE ENTRE { x: null } ET $exists
// On cree une petite collection de test, puis on la supprime.
//   { x: null }               -> champ ABSENT  ou  champ egal a null
//   { x: { $exists: false } } -> champ ABSENT uniquement
//   { x: { $type: "null" } }  -> champ egal a null uniquement
// ---------------------------------------------------------------------
print("\n=== R5 : null vs $exists ===");
db.demo_null.drop();
db.demo_null.insertMany([
  { code: "A", apiculteur: "Awa" },   // champ renseigne
  { code: "B", apiculteur: null },    // champ present, valeur null
  { code: "C" }                       // champ absent
]);

print("{ apiculteur: null }               -> " +
  db.demo_null.find({ apiculteur: null }).toArray().map(d => d.code));
print("{ apiculteur: { $exists: false } } -> " +
  db.demo_null.find({ apiculteur: { $exists: false } }).toArray().map(d => d.code));
print("{ apiculteur: { $type: 'null' } }  -> " +
  db.demo_null.find({ apiculteur: { $type: "null" } }).toArray().map(d => d.code));
db.demo_null.drop();
// Attendu : B,C   puis   C   puis   B

// Application QueenBee : inspections sans aucune photo
print("\nInspections sans photo : " +
  db.inspections.countDocuments({ "observations.photos": { $exists: false } }));