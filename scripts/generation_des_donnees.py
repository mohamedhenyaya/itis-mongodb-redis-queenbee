"""
J1-06 - Generation d'un jeu de test volumineux et reproductible.

400 ruches x 96 mesures/jour (toutes les 15 min) x 3 jours = 115 200 mesures.
Les valeurs s'appuient sur config/references_climat.json (sources Internet).

Ce script N'ECRIT PAS dans MongoDB : il produit deux fichiers JSON.
L'import, avec verification, est fait par scripts/import_to_mongo.py.

Lancement (depuis la racine du depot) :
    python scripts/generation_des_donnees.py
"""

import json
import math
import random
from datetime import datetime, timedelta, timezone
from pathlib import Path

# ---------------------------------------------------------------------------
# Parametres
# ---------------------------------------------------------------------------
GRAINE = 2026                      # meme graine = memes donnees a chaque execution
NB_RUCHES = 400
MESURES_PAR_JOUR = 96              # une mesure toutes les 15 minutes
NB_JOURS = 3
DEBUT = datetime(2026, 12, 13, tzinfo=timezone.utc)
PAS = timedelta(minutes=15)

# Quelques mesures volontairement fausses, pour tester les rejets a l'import
NB_ERREURS_VOLONTAIRES = 20

RACINE = Path(__file__).resolve().parent.parent
FICHIER_REFERENCES = RACINE / "config" / "references_climat.json"
DOSSIER_SORTIE = RACINE / "data" / "generated"

# 8 sites, 3 pays. Chaque site est rattache a une ville dont on a le climat.
# [longitude, latitude] du centre du site
SITES = [
    {"site": "Dakar-01",   "ville": "Dakar",   "centre": [-17.45, 14.69]},
    {"site": "Dakar-02",   "ville": "Dakar",   "centre": [-17.30, 14.75]},
    {"site": "Kolda-03",   "ville": "Kolda",   "centre": [-14.95, 12.88]},
    {"site": "Kolda-04",   "ville": "Kolda",   "centre": [-14.80, 12.95]},
    {"site": "Abidjan-02", "ville": "Abidjan", "centre": [-4.01, 5.35]},
    {"site": "Abidjan-03", "ville": "Abidjan", "centre": [-4.10, 5.40]},
    {"site": "Yaounde-01", "ville": "Yaounde", "centre": [11.50, 3.87]},
    {"site": "Yaounde-02", "ville": "Yaounde", "centre": [11.55, 3.82]},
]


def temperature_exterieure(climat, heure):
    """Temperature de l'air : minimum vers 3 h, maximum vers 15 h."""
    moyenne = (climat["t_min"] + climat["t_max"]) / 2
    amplitude = (climat["t_max"] - climat["t_min"]) / 2
    return moyenne + amplitude * math.sin((heure - 9) / 24 * 2 * math.pi)


def main():
    rng = random.Random(GRAINE)
    refs = json.loads(FICHIER_REFERENCES.read_text(encoding="utf-8"))
    climats = refs["climat_decembre"]
    sain = refs["colonie_saine"]
    t_sain = (sain["temperature"]["min"] + sain["temperature"]["max"]) / 2    # 35 C
    h_sain = (sain["humidite"]["min"] + sain["humidite"]["max"]) / 2          # 55 %

    # -----------------------------------------------------------------------
    # 1. Ruches
    # -----------------------------------------------------------------------
    ruches = []
    for i in range(NB_RUCHES):
        s = SITES[i % len(SITES)]
        r = rng.random()
        # 85 % saines, 12 % faibles (regulent mal), 3 % en surchauffe
        profil = "saine" if r < 0.85 else ("faible" if r < 0.97 else "surchauffe")
        ruches.append({
            "code": f"RU-{1000 + i}",
            "site": s["site"],
            "espece": "Apis mellifera",
            "actif": True,
            "tags": ["generee", profil],
            "position": {
                "type": "Point",
                "coordinates": [round(s["centre"][0] + rng.uniform(-0.05, 0.05), 5),
                                round(s["centre"][1] + rng.uniform(-0.05, 0.05), 5)],
            },
            "source": "generateur",
            "_ville": s["ville"],          # usage interne, retire avant ecriture
            "_profil": profil,
        })

    # -----------------------------------------------------------------------
    # 2. Mesures
    #   temperature interne : regulee vers 35 C ; une colonie faible suit
    #                         davantage l'exterieur ; surchauffe = +3 a +5 C
    #   humidite interne    : regulee vers 55 %, un peu influencee par l'exterieur
    #   poids               : poids de base + derive lente + bruit
    # -----------------------------------------------------------------------
    mesures = []
    for r in ruches:
        climat = climats[r["_ville"]]
        regulation = {"saine": 0.9, "faible": 0.5, "surchauffe": 0.9}[r["_profil"]]
        bonus = rng.uniform(3, 5) if r["_profil"] == "surchauffe" else 0
        poids = rng.uniform(sain["poids_kg"]["min"], sain["poids_kg"]["max"])
        derive = rng.uniform(-0.01, 0.03)  # kg par pas de 15 min

        for k in range(NB_JOURS * MESURES_PAR_JOUR):
            date = DEBUT + k * PAS
            heure = date.hour + date.minute / 60
            t_ext = temperature_exterieure(climat, heure)

            temp = regulation * t_sain + (1 - regulation) * t_ext + bonus + rng.uniform(-0.3, 0.3)
            hum = 0.8 * h_sain + 0.2 * climat["humidite"] + rng.uniform(-3, 3)
            poids += derive + rng.uniform(-0.05, 0.05)

            mesures.append({
                "ruche_id": r["code"],
                "date": date.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "temperature": round(temp, 1),
                "humidite": int(round(min(100, max(0, hum)))),
                "poids_kg": round(max(0.1, poids), 1),
            })

    # -----------------------------------------------------------------------
    # 3. Erreurs volontaires (doivent etre REJETEES par import_to_mongo.py)
    # -----------------------------------------------------------------------
    for n in range(NB_ERREURS_VOLONTAIRES):
        m = dict(rng.choice(mesures))
        cas = n % 5
        if cas == 0:
            m["temperature"] = 400            # hors bornes
        elif cas == 1:
            m["humidite"] = 130               # hors bornes
        elif cas == 2:
            m["poids_kg"] = -5                # poids negatif
        elif cas == 3:
            m["temperature"] = "chaud"        # mauvais type
        # cas 4 : copie exacte d'une mesure existante -> doublon
        mesures.append(m)

    # -----------------------------------------------------------------------
    # 4. Ecriture des fichiers
    # -----------------------------------------------------------------------
    for r in ruches:
        del r["_ville"], r["_profil"]

    DOSSIER_SORTIE.mkdir(parents=True, exist_ok=True)
    (DOSSIER_SORTIE / "hives_generees.json").write_text(
        json.dumps(ruches, ensure_ascii=False), encoding="utf-8")
    (DOSSIER_SORTIE / "measures_generees.json").write_text(
        json.dumps(mesures, ensure_ascii=False), encoding="utf-8")

    normales = mesures[:-NB_ERREURS_VOLONTAIRES]
    temps = [m["temperature"] for m in normales]
    poids = [m["poids_kg"] for m in normales]
    print("Ruches generees   :", len(ruches))
    print("Mesures generees  :", len(mesures),
          f"(dont {NB_ERREURS_VOLONTAIRES} erreurs volontaires)")
    print("Temperature       :", min(temps), "a", max(temps), "C (hors erreurs)")
    print("Poids             :", min(poids), "a", max(poids), "kg (hors erreurs)")
    print("Fichiers ecrits dans", DOSSIER_SORTIE)


if __name__ == "__main__":
    main()