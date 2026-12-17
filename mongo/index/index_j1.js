// =====================================================================
// J1-07 - Protocole de mesure des index (avant / apres)
// Prerequis : jeu volumineux importe (scripts/import_to_mongo.py).
// Lancement (PowerShell) :
//   Get-Content mongo/index/index_j1.js -Raw | docker exec -i queenbee-mongodb mongosh queenbee --quiet
// Les lignes "| ... |" sont a copier dans docs/rapport_index.md
// =====================================================================

const NB_REPETITIONS = 5;   // on garde la mediane des temps pour limiter le bruit

// Remonte l'arbre du plan : "FETCH <- IXSCAN", "SORT <- COLLSCAN", ...
function etapes(plan) {
  const noms = [];
  let n = plan;
  while (n) {
    noms.push(n.stage);
    n = n.inputStage || (n.inputStages ? n.inputStages[0] : null);
  }
  return noms.join(" <- ");
}

function mesurer(libelle, requete) {
  const temps = [];
  let e;
  for (let i = 0; i < NB_REPETITIONS; i++) {
    e = requete().explain("executionStats");
    temps.push(e.executionStats.executionTimeMillis);
  }
  temps.sort((a, b) => a - b);
  const wp = e.queryPlanner.winningPlan;
  const plan = wp.queryPlan || wp;          // MongoDB 7 imbrique parfois le plan dans queryPlan
  const s = e.executionStats;
  print("| " + libelle +
    " | " + etapes(plan) +
    " | " + s.totalKeysExamined +
    " | " + s.totalDocsExamined +
    " | " + s.nReturned +
    " | " + temps[Math.floor(temps.length / 2)] + " ms |");
}

const ENTETE =
  "| Requete | Plan (stage) | Cles examinees | Documents examines | Documents retournes | Temps (mediane) |\n" +
  "|---|---|---:|---:|---:|---:|";

const RUCHE = "RU-1042";
const q1 = () => db.measures.find({ ruche_id: RUCHE }).sort({ date: -1 });
const q2 = () => db.measures.find({ ruche_id: RUCHE, date: { $gte: new Date("2026-12-15T00:00:00Z") } }).sort({ date: -1 });
const q3 = () => db.measures.find({ ruche_id: RUCHE }).sort({ date: -1 }).limit(1);
const q4 = () => db.measures.find({ date: { $gte: new Date("2026-12-15T23:00:00Z") } });

print("\nCollection measures : " + db.measures.countDocuments() + " documents");

// ---------------------------------------------------------------------
// 1. AVANT : on retire les index secondaires de measures (seul _id reste)
// ---------------------------------------------------------------------
db.measures.dropIndexes();
print("Index presents : " + JSON.stringify(db.measures.getIndexes().map(i => i.name)));

print("\n### AVANT index\n");
print(ENTETE);
mesurer("Q1 historique ruche", q1);
mesurer("Q2 ruche + 24 h", q2);
mesurer("Q3 derniere mesure", q3);
mesurer("Q4 date seule", q4);

// ---------------------------------------------------------------------
// 2. Creation de l'index compose (unique : protege aussi contre les doublons)
//    ruche_id en premier : filtre d'egalite tres selectif
//    date: -1 ensuite    : sert le filtre de periode ET le tri decroissant
// ---------------------------------------------------------------------
const t0 = Date.now();
db.measures.createIndex({ ruche_id: 1, date: -1 }, { name: "idx_ruche_date", unique: true });
print("\nIndex idx_ruche_date cree en " + (Date.now() - t0) + " ms");
const st = db.measures.aggregate([{ $collStats: { storageStats: {} } }]).toArray()[0].storageStats;
print("Taille des index (octets) : " + JSON.stringify(st.indexSizes));

print("\n### APRES index { ruche_id: 1, date: -1 }\n");
print(ENTETE);
mesurer("Q1 historique ruche", q1);
mesurer("Q2 ruche + 24 h", q2);
mesurer("Q3 derniere mesure", q3);
mesurer("Q4 date seule", q4);

// ---------------------------------------------------------------------
// 3. Index geospatial 2dsphere sur hives.position + $near
//    $near EXIGE cet index : on le prouve en testant avant de le creer
// ---------------------------------------------------------------------
print("\n### Index 2dsphere sur hives.position\n");
try { db.hives.dropIndex("idx_position_2dsphere"); } catch (e) { }
const KOLDA = { type: "Point", coordinates: [-14.95, 12.88] };
try {
  db.hives.find({ position: { $near: { $geometry: KOLDA, $maxDistance: 10000 } } }).toArray();
} catch (e) {
  print("Sans index, $near echoue : " + e.message.split("\n")[0]);
}
db.hives.createIndex({ position: "2dsphere" }, { name: "idx_position_2dsphere" });
print("Index cree. Les 5 ruches les plus proches de Kolda (rayon 10 km) :");
printjson(db.hives.find(
  { position: { $near: { $geometry: KOLDA, $maxDistance: 10000 } } },   // distance en metres
  { _id: 0, code: 1, site: 1 }
).limit(5).toArray());

// ---------------------------------------------------------------------
// 4. Index texte sur les notes d'inspection (langue francaise)
// ---------------------------------------------------------------------
print("\n### Index texte sur inspections.observations.texte\n");
try { db.inspections.dropIndex("idx_texte_observations"); } catch (e) { }
db.inspections.createIndex(
  { "observations.texte": "text" },
  { name: "idx_texte_observations", default_language: "french" }
);
print("Recherche 'frelon' :");
printjson(db.inspections.find(
  { $text: { $search: "frelon" } },
  { _id: 0, ruche_id: 1, date: 1, score: { $meta: "textScore" } }
).toArray());

print("\n### Index finaux");
print("measures    : " + JSON.stringify(db.measures.getIndexes().map(i => i.name)));
print("hives       : " + JSON.stringify(db.hives.getIndexes().map(i => i.name)));
print("inspections : " + JSON.stringify(db.inspections.getIndexes().map(i => i.name)));