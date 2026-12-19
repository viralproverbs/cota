"""Spanish copies of the dashboard datasets for neighbours: same numbers, Spanish labels and notes.
argv: <model out dir> <es out dir>"""
import json, os, sys
src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
SELF = open(os.path.abspath(__file__)).read()
NAMES = {"Ladário (Brazil, Pantanal)": "Ladário (Brasil, Pantanal)", "Porto Murtinho (Brazil)": "Porto Murtinho (Brasil)",
         "Paso de Patria (Paraná)": "Paso de Patria (río Paraná)"}
SCEN = {"ALL": "Todas las simulaciones", "A": "A · Pico rápido, alivio temprano", "B": "B · Verano lluvioso de El Niño (caso base)",
        "C": "C · Verano extremo", "D": "D · Doble pico (como 1982-83)"}

def load(n):
    return json.load(open(os.path.join(src, n + ".json")))

def save(n, rows, meta):
    json.dump(dict(rows=rows, meta=meta), open(os.path.join(out, n + ".json"), "w"), ensure_ascii=False)

base_meta = load("scenarios")["meta"]
meta = base_meta + [dict(label="es_data.py", value=SELF, type="code", lang="python")]

for n in ["bands", "daily2026", "routing", "above75", "exceedance"]:
    save(n, load(n)["rows"], meta)
rows = load("scenarios")["rows"]
for r in rows: r["name"] = SCEN.get(r["id"], r["name"])
save("scenarios", rows, meta)
rows = load("stations")["rows"]
for r in rows: r["station"] = NAMES.get(r["station"], r["station"])
save("stations", rows, meta)
rows = load("upstream")["rows"]
for r in rows: r["station"] = NAMES.get(r["station"], r["station"])
save("upstream", rows, meta)
cal = {r["item"]: r["value"] for r in load("calibration")["rows"]}
save("calibration", [dict(item="Pico si no lloviera más (m)", value=cal["Crest with no more rain (m)"]),
                     dict(item="Fecha de la corrida", value=cal["Model run date"])], meta)

hist_meta = [dict(label="es_data.py", value=SELF, type="code", lang="python"),
             dict(label="Fuentes", value="DMH, ANNP, MADES/BASE-IS, BID, IMASUL, NOAA y prensa paraguaya; ver la columna fuente de cada fila")]
events = [
 dict(year=1905, peak_m=8.80, peak_when="jun 1905", enso="El Niño 1904-05", ladario_max_m=6.62, flood_type="Pulso del Pantanal",
      note="La 'crecida del siglo'. Otras cifras en prensa: 8,57 m y 9,93 m; la tabla de MADES/BASE-IS da 8,80 m.", source="BASE-IS Informe 66; IMASUL"),
 dict(year=1919, peak_m=7.74, peak_when="jun 1919", enso="El Niño 1918-19", ladario_max_m=None, flood_type="Sin datos de causas",
      note="", source="BASE-IS Informe 66"),
 dict(year=1931, peak_m=7.52, peak_when="1931", enso="El Niño 1930-31", ladario_max_m=None, flood_type="Sin datos de causas",
      note="", source="BASE-IS Informe 66"),
 dict(year=1982, peak_m=7.76, peak_when="mediados de 1982", enso="Comienzo de El Niño 1982-83", ladario_max_m=6.52, flood_type="Pulso del Pantanal",
      note="En diciembre de 1982 el río estaba en 6,69 m, antes del récord de 1983.", source="BASE-IS; IMASUL; Última Hora"),
 dict(year=1983, peak_m=9.01, peak_when="29-05-1983", enso="El Niño 1982-83", ladario_max_m=None, flood_type="Combinada",
      note="Récord. El Paraná en Corrientes también marcó récord (9,00 m). Pilar quedó 90% bajo agua. El río estuvo alto todo el año.",
      source="DMH vía ANNP; BID; CONICET; IMASUL"),
 dict(year=1988, peak_m=7.75, peak_when="1988", enso="Fin de El Niño 1986-88", ladario_max_m=6.64, flood_type="Pulso del Pantanal",
      note="Récord del Pantanal en Ladário (6,64 m).", source="BID; IMASUL"),
 dict(year=1992, peak_m=8.55, peak_when="fines de mayo 1992", enso="El Niño 1991-92", ladario_max_m=None, flood_type="Combinada",
      note="Récord en Concepción (8,66 m). Más de 70.000 personas afectadas.", source="BID; El Heraldo; IMASUL"),
 dict(year=1998, peak_m=7.19, peak_when="1998", enso="El Niño 1997-98 (muy fuerte)", ladario_max_m=4.64, flood_type="Por lluvias",
      note="Un El Niño muy fuerte con el Pantanal moderado dio solo 7,19 m.", source="BID; IMASUL"),
 dict(year=2014, peak_m=7.38, peak_when="jul 2014", enso="Neutral", ladario_max_m=None, flood_type="Por lluvias",
      note="Gran crecida sin El Niño.", source="El Parámetro; lecturas DMH"),
 dict(year=2015, peak_m=7.88, peak_when="31-12-2015", enso="El Niño 2015-16 (muy fuerte)", ladario_max_m=4.60, flood_type="Por lluvias",
      note="Crecida de verano. Unas 75.000 personas desplazadas.", source="Lecturas DMH; Última Hora; IMASUL"),
 dict(year=2019, peak_m=7.58, peak_when="fines de mayo 2019", enso="El Niño débil 2018-19", ladario_max_m=3.92, flood_type="Por lluvias",
      note="Subió de 2,28 m a 7,56 m entre el 3 de marzo y el 27 de mayo.", source="Lecturas DMH; BASE-IS"),
 dict(year=2026, peak_m=load("stations")["rows"][7]["today_m"], peak_when="en curso", enso="El Niño 2026-27 (récord)", ladario_max_m=1.95,
      flood_type="Por lluvias", note="Subió casi 6 m en un mes con el Pantanal en sequía. 17 fallecidos y unas 24.300 familias desplazadas (al 15 de diciembre).",
      source="DMH; Embrapa; teleSUR"),
]
save("events", events, hist_meta)
track = [
 dict(id="2014-07", issued="8 jul 2014", issuer="DMH", target="Pico de julio 2014", forecast_m=7.35, actual_m=7.38, error_m=-0.03, verdict="Acertó",
      note="Dijo que el río se estabilizaría y bajaría lento", source="EFE vía Unitel"),
 dict(id="2015-07", issued="24 abr 2015", issuer="SEN", target="Julio 2015", forecast_m=6.80, actual_m=5.64, error_m=1.16, verdict="Muy alto",
      note="Real = máximo de junio 2015", source="ABC Color; INE"),
 dict(id="2015-12", issued="fines de 2015", issuer="DMH / SEN", target="Diciembre 2015", forecast_m=None, actual_m=7.88, error_m=None, verdict="No lo previó",
      note="'Ni los peores pronósticos indicaban ~8 m en diciembre'", source="Última Hora"),
 dict(id="2016-06", issued="22 mar 2016", issuer="Foro Hidrometeorológico / SEN", target="Pico de junio 2016", forecast_m=8.70, actual_m=5.80, error_m=2.90,
      verdict="Muy alto", note="Rango 8,40-9,00; real = máximo de mayo 2016", source="ABC Color; INE"),
 dict(id="2019-03", issued="4 mar 2019", issuer="DMH", target="25 mar 2019", forecast_m=3.10, actual_m=5.10, error_m=-2.00, verdict="Muy bajo",
      note="Real del 28 de marzo; lluvias no previstas", source="Municipalidad de Asunción"),
 dict(id="2019-05", issued="26 may 2019", issuer="DMH", target="Inicios de junio 2019", forecast_m=8.00, actual_m=7.58, error_m=0.42, verdict="Alto",
      note="'A este ritmo, 8 m en menos de dos semanas'", source="RDN; La Nación"),
 dict(id="2026-12a", issued="14 dic 2026", issuer="DMH", target="28 dic 2026", forecast_m=7.72, actual_m=None, error_m=None, verdict="Probablemente bajo",
      note="El río ya llegó a 7,70 m el 18 de diciembre", source="ABC Color; lecturas DMH"),
 dict(id="2026-12b", issued="16 dic 2026", issuer="DMH / FIUNA (Mingo)", target="27 dic 2026", forecast_m=8.90, actual_m=None, error_m=None, verdict="Pendiente",
      note="Preliminar", source="Última Hora"),
]
save("track", track, hist_meta)
print("ok", len(os.listdir(out)))
