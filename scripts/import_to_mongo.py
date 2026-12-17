"""
J1-06 - Import verifie des donnees generees dans MongoDB.

Regle : AUCUNE donnee n'entre en base sans verification.
  1. Controle de chaque mesure : champs obligatoires, types, bornes
     (bornes lues dans config/references_climat.json), ruche connue.
  2. Doublons : refuses dans le fichier ET en base (index unique ruche_id + date).
  3. Les mesures refusees sont journalisees dans la collection rejets_import,
     avec le motif du rejet.

Le script est relancable : une 2e execution n'insere rien (tout est doublon).

Lancement (depuis la racine du depot, apres generation_des_donnees.py) :
    python scripts/import_to_mongo.py
"""

import json
import re
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

from pymongo import ASCENDING, DESCENDING, MongoClient, UpdateOne
from pymongo.errors import BulkWriteError

URI = "mongodb://localhost:27017"
BASE = "queenbee"
TAILLE_LOT = 10000

RACINE = Path(__file__).resolve().parent.parent
FICHIER_REFERENCES = RACINE / "config" / "references_climat.json"
FICHIER_RUCHES = RACINE / "data" / "generated" / "hives_generees.json"
FICHIER_MESURES = RACINE / "data" / "generated" / "measures_generees.json"

FORMAT_RUCHE = re.compile(r"^RU-\d{4}$")


def est_nombre(x):
    # En Python, True est aussi un int : on l'exclut explicitement
    return isinstance(x, (int, float)) and not isinstance(x, bool)


def verifier_mesure(m, bornes, ruches_connues):
    """Renvoie (mesure_nettoyee, None) si valide, sinon (None, motif)."""
    for champ in ("ruche_id", "date", "temperature", "humidite", "poids_kg"):
        if champ not in m:
            return None, f"champ manquant : {champ}"

    if not isinstance(m["ruche_id"], str) or not FORMAT_RUCHE.match(m["ruche_id"]):
        return None, "ruche_id invalide"
    if m["ruche_id"] not in ruches_connues:
        return None, "ruche inconnue"

    try:
        date = datetime.strptime(m["date"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    except (TypeError, ValueError):
        return None, "date invalide"

    for champ in ("temperature", "humidite", "poids_kg"):
        if not est_nombre(m[champ]):
            return None, f"{champ} : type invalide"

    t, h, p = m["temperature"], m["humidite"], m["poids_kg"]
    bt, bh, bp = bornes["temperature"], bornes["humidite"], bornes["poids_kg"]
    if not bt["min"] <= t <= bt["max"]:
        return None, f"temperature hors bornes [{bt['min']}, {bt['max']}]"
    if not bh["min"] <= h <= bh["max"]:
        return None, f"humidite hors bornes [{bh['min']}, {bh['max']}]"
    if not bp["min_exclu"] < p <= bp["max"]:
        return None, f"poids_kg hors bornes ]{bp['min_exclu']}, {bp['max']}]"

    return {"ruche_id": m["ruche_id"], "date": date,
            "temperature": float(t), "humidite": int(h), "poids_kg": float(p)}, None


def main():
    refs = json.loads(FICHIER_REFERENCES.read_text(encoding="utf-8"))
    bornes = refs["validation"]
    ruches = json.loads(FICHIER_RUCHES.read_text(encoding="utf-8"))
    mesures = json.loads(FICHIER_MESURES.read_text(encoding="utf-8"))

    client = MongoClient(URI)
    db = client[BASE]

    # -----------------------------------------------------------------------
    # 0. Garde-fous en base : index uniques (doublons impossibles)
    # -----------------------------------------------------------------------
    db.hives.create_index([("code", ASCENDING)], unique=True, name="idx_code_unique")
    db.measures.create_index([("ruche_id", ASCENDING), ("date", DESCENDING)],
                             unique=True, name="idx_ruche_date")

    # -----------------------------------------------------------------------
    # 1. Ruches : upsert par code -> jamais de doublon, script relancable
    # -----------------------------------------------------------------------
    ops = [UpdateOne({"code": r["code"]}, {"$setOnInsert": r}, upsert=True) for r in ruches]
    res = db.hives.bulk_write(ops)
    print(f"Ruches : {res.upserted_count} inserees, "
          f"{len(ruches) - res.upserted_count} deja presentes")

    ruches_connues = set(db.hives.distinct("code"))

    # -----------------------------------------------------------------------
    # 2. Verification des mesures
    # -----------------------------------------------------------------------
    valides, rejets = [], []
    vues = set()
    for m in mesures:
        propre, motif = verifier_mesure(m, bornes, ruches_connues)
        if propre is not None:
            cle = (propre["ruche_id"], propre["date"])
            if cle in vues:
                propre, motif = None, "doublon dans le fichier"
            else:
                vues.add(cle)
        if propre is None:
            rejets.append({"document": m, "motif": motif})
        else:
            valides.append(propre)

    # -----------------------------------------------------------------------
    # 3. Insertion par lots ; un doublon deja en base est refuse par l'index unique
    # -----------------------------------------------------------------------
    inserees = 0
    for i in range(0, len(valides), TAILLE_LOT):
        lot = valides[i:i + TAILLE_LOT]
        try:
            inserees += len(db.measures.insert_many(lot, ordered=False).inserted_ids)
        except BulkWriteError as e:
            inserees += e.details["nInserted"]
            for err in e.details["writeErrors"]:
                motif = "doublon deja en base" if err["code"] == 11000 else err["errmsg"]
                doc = lot[err["index"]]
                rejets.append({"document": {**doc, "date": doc["date"].isoformat()},
                               "motif": motif})

    # -----------------------------------------------------------------------
    # 4. Journal des rejets (tracabilite)
    # -----------------------------------------------------------------------
    maintenant = datetime.now(timezone.utc)
    if rejets:
        db.rejets_import.insert_many([
            {**r, "collection": "measures", "source": FICHIER_MESURES.name,
             "rejete_le": maintenant} for r in rejets
        ])

    # -----------------------------------------------------------------------
    # 5. Bilan
    # -----------------------------------------------------------------------
    print(f"\nMesures lues      : {len(mesures)}")
    print(f"Mesures inserees  : {inserees}")
    print(f"Mesures rejetees  : {len(rejets)}")
    for motif, n in Counter(r["motif"] for r in rejets).most_common():
        print(f"   - {motif} : {n}")
    print(f"\nTotal measures en base : {db.measures.count_documents({})}")
    print(f"Total hives en base    : {db.hives.count_documents({})}")


if __name__ == "__main__":
    main()