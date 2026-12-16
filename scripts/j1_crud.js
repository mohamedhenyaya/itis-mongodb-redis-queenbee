// =====================================================================
// J1-02 - Prise en main : CRUD MongoDB
// Lancement (Git Bash) :
//   docker exec -i queenbee-mongodb mongosh queenbee --quiet < scripts/j1_crud.js
// Le script peut etre relance sans creer de doublons.
// =====================================================================

// ---------------------------------------------------------------------
// 1. CREATE : 3 ruches aux caracteristiques differentes
//    (sites et pays differents, 2 especes, une ruche inactive, tags differents)
// ---------------------------------------------------------------------
const codes = ["RU-0401", "RU-0402", "RU-0403"];

if (db.hives.countDocuments({ code: { $in: codes } }) === 0) {
  db.hives.insertMany([
    {
      code: "RU-0401",
      site: "Kolda-03",                    // Senegal
      espece: "Apis mellifera",
      actif: true,
      tags: ["colline", "altitude"],
      position: { type: "Point", coordinates: [-14.96, 12.87] }
    },
    {
      code: "RU-0402",
      site: "Abidjan-02",                  // Cote d'Ivoire
      espece: "Apis mellifera",
      actif: false,                        // ruche en maintenance
      tags: ["foret", "maintenance"],
      position: { type: "Point", coordinates: [-4.02, 5.36] }
    },
    {
      code: "RU-0403",
      site: "Dakar-01",                    // Senegal
      espece: "Meliponula ferruginea",     // abeille sans dard
      actif: true,
      tags: ["plaine", "proche-eau"],
      position: { type: "Point", coordinates: [-17.46, 14.68] }
    }
  ]);
  print("3 ruches creees.");
} else {
  print("Les 3 ruches existent deja, pas de nouvelle insertion.");
}

print("\n--- Ruches du groupe ---");
printjson(db.hives.find(
  { code: { $in: codes } },
  { _id: 0, code: 1, site: 1, espece: 1, actif: 1 }
).toArray());

// ---------------------------------------------------------------------
// 2. CREATE : une inspection sur RU-0401
// ---------------------------------------------------------------------
const resultat = db.inspections.insertOne({
  ruche_id: "RU-0401",
  date: new Date("2026-12-16T14:00:00Z"),   // vraie date BSON, pas une chaine
  etat: "bon",
  observations: [
    { type: "couvain", etat: "compact" },
    { type: "varroa", niveau: 1, photos: ["varroa_0401.jpg"] },
    { type: "note", texte: "Premiere inspection de la ruche" }
  ]
});
const idInspection = resultat.insertedId;   // on garde l'_id pour cibler CETTE inspection
print("\n--- CREATE ---");
print("Inspection creee : " + idInspection);

// ---------------------------------------------------------------------
// 3. READ : relire l'inspection par son _id
// ---------------------------------------------------------------------
print("\n--- READ ---");
printjson(db.inspections.findOne({ _id: idInspection }));

// ---------------------------------------------------------------------
// 4. UPDATE : modifier uniquement l'etat
//    $set ne change que le champ indique, le reste du document est conserve.
// ---------------------------------------------------------------------
const maj = db.inspections.updateOne(
  { _id: idInspection },
  { $set: { etat: "surveillance" } }
);
print("\n--- UPDATE ---");
print("Documents trouves : " + maj.matchedCount + ", modifies : " + maj.modifiedCount);
printjson(db.inspections.findOne({ _id: idInspection }, { _id: 0, ruche_id: 1, etat: 1 }));

// ---------------------------------------------------------------------
// 5. DELETE : supprimer UNE inspection, ciblee par son _id
//    Jamais deleteMany({}) sans filtre : cela viderait toute la collection.
// ---------------------------------------------------------------------
const suppr = db.inspections.deleteOne({ _id: idInspection });
print("\n--- DELETE ---");
print("Documents supprimes : " + suppr.deletedCount);
print("Inspection encore presente ? " +
  (db.inspections.countDocuments({ _id: idInspection }) > 0 ? "oui" : "non"));

// ---------------------------------------------------------------------
// Bilan
// ---------------------------------------------------------------------
print("\n--- BILAN ---");
print("Ruches      : " + db.hives.countDocuments());       // 5 + 3 = 8
print("Inspections : " + db.inspections.countDocuments()); // 5 (l'inspection de test est supprimee)