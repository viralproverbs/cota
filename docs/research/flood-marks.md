# Flood marks and quotes before daily records

Desk research, 19 Dec 2026. Data table: `pipeline/data/marks.json`. Nothing here is surveyed yet; every level is quoted as its source states it.

## What was found

**One physical mark, and it is upstream, not in Villa Hayes town.** The rock called **El Peñón**, in the middle of the river between Piquete Cue (Limpio) and Villa Hayes, about 30 km above Asunción, carries two carved high-water inscriptions: *"Creciente de 1833"*, cut by Limpio's justice of the peace Ojeda, and *"Creciente de 1858"*, cut by the chief of urban guards Insfrán, who in the extraordinary low water of 25 Nov 1863 measured both marks against the ordinary stage of the river. The source is the Ministry of Health's compilation *Grandes Inundaciones en el Paraguay* (pp. 5–6), itself quoting *El Diario* of 20 June 1923 ([PDF](https://www.mspbs.gov.py/dependencias/portal/adjunto/ae9496-GrandesInundacionesenelParaguay.pdf)); Diario HOY repeats it ([12 May 2024](https://www.hoy.com.py/especiales/2024/05/12/la-inundacion-en-brasil-una-imagen-que-duele-y-recuerda-a-historicas-crecidas-en-paraguay)). The 1833 flood "exceeded the ordinary stage by 8 varas", roughly 6.7 m. No article confirms the inscriptions are still legible; the rock's base was fully exposed in the 2020 and 2024 low waters ([La Nación](https://www.lanacion.com.py/pais/2020/09/27/el-penon-de-limpio-bajante-del-rio-revela-imponente-base-rocosa), [RCC](https://rcc.com.py/turismo/como-nunca-antes-a-la-vista-monumento-castillo-el-penon-de-limpio/)), and the Culture Ministry was awaiting a Servicio Geográfico Militar survey of its exact position ([ABC](https://www.abc.com.py/especiales/fin-de-semana/el-penon-el-castillo-del-rio-1667937.html)). This is very likely "the Villa Hayes stone".

**No plaque or stone for 1905, 1919 or 1931 was found** in Asunción, Villa Hayes, Concepción or Pilar. Villa Hayes tourism pieces list the museum, the mirador and the Itá Cajón stone path, which is a natural low-water reference, not a dated mark ([La Nación](https://www.lanacion.com.py/negocios/2020/12/10/destino-ln-villa-hayes-propone-un-atractivo-recorrido-historico-cultural/)).

**Gauge records exist for all three floods**, so they are not "pre-record" at Asunción, only pre-daily-data for us. The Asunción staff has been read since 1904 ([ABC](https://www.abc.com.py/nacionales/2024/09/13/el-rio-paraguay-en-asuncion-registra-su-nivel-mas-bajo-en-120-anos/)). The MSPBS table *Máximas Alturas Históricas Registradas 1904-2009* (DMH data, p. 19) gives the 1905 monthly maxima: May 8.57, **June 8.80**, July 8.77 m. BASE-IS Informe 66, Cuadro 4, ranks 1905 second (880 cm), 1919 eighth (774 cm) and 1931 tenth (752 cm) ([PDF](https://www.baseis.org.py/wp-content/uploads/2023/08/Informe-especial-66-BASE.pdf)); El Parámetro dates all three peaks to June ([15 Dec 2026](https://elparametro.com/a-43-anos-de-su-mayor-crecida-el-rio-paraguay-vuelve-a-inundar-asuncion)). Pilar's table starts in 1932.

**Documentary quotes** (surveyable spots): in 1905 the water "covered stretches of today's calle Montevideo and reached the surroundings of the Aduana" (El Parámetro; HOY citing Portal Guaraní); in 1909 it "reached calle Montevideo, where the Industrial Paraguaya building stood" (MSPBS p. 7); in 1983, at 9.01 m, it "occupied calle Colón up to Paraguayo Independiente, the Palma y Garibaldi area, and reached the foot of the river façade of the Palacio de López" ([HOY, 13 Dec 2026](https://www.hoy.com.py/especiales/2026/12/13/crecidas-historicas-en-asuncion-que-marcan-los-antecedentes-y-lo-que-se-viene)). An 1894 flood is documented only by an Auguste François photograph (MSPBS bibliography, Portal Guaraní).

## The 1905 numbers: 8.57, 8.80 and 9.93

- **8.80 m** is the June 1905 monthly maximum in the DMH table; it is the figure MSPBS, BASE-IS and El Parámetro use. Keep it.
- **8.57 m** is simply the **May 1905** maximum in the same table. The press item that recalls "8,57 m en 1905" picked the wrong month. Not a datum issue.
- **9.93 m** appears only in Diario HOY (13 Dec 2026) citing Portal Guaraní, with no explanation; the Portal Guaraní page could not be retrieved. It contradicts the DMH table and every source that calls 1983's 9.01 m the record. Treat as unsupported.

What remains unknown is whether the 1905 staff shared today's zero. CEMIT-UNA's 2024 report says it was done "because of the lack of available documentation" on the Asunción zero, and found 54.107 m against the accepted 54.04 m, a +7 cm difference ([report](https://cemit.una.py/wp-content/uploads/2024/10/InformeCeroHidroAsuncion_Prueba.pdf)). A datum history of the Puerto de Asunción staff (relocations, re-zeroing, the 1996 Hidrovía survey) is the one document that would make 1905, 1919 and 1931 directly comparable with 1983. Ask the DMH Dpto. de Hidrología (the MSPBS data came from Lic. Dora María Garcete there) and the ANNP.

## Method, when a mark or spot is surveyed

1. Level the mark (or the quoted spot: a door sill, a step, a kerb) to sea level from an IGM/DISERGEMIL benchmark, as CEMIT did from RM #2, or with RTK against the national network. Expected precision ±3–5 cm.
2. Asunción-equivalent level = elevation − 54.04 m (the datum the app uses; note that CEMIT measured 54.107). For a mark in the city this is the answer.
3. For El Peñón (about 30 km upstream) subtract the water-surface slope between the rock and the port: the lower Paraguay falls about 2–3 cm/km, so 0.6–0.9 m at the same instant, and the slope itself is steeper on a rising flood. Better than a textbook slope: fit it from paired readings at Rosario (km 515.7) and Asunción during 1983, 1992 and 2015–16, which the seed's `hist_windows.csv` holds, and interpolate to the rock's chainage.
4. Error budget: survey ±0.05 m; datum uncertainty of the historical staff unknown, possibly decimetres; slope correction ±0.2–0.3 m; "surroundings of the Aduana" type quotes ±0.3–0.5 m. Realistic result for 1833/1858 at Asunción: a range of about ±0.4 m, which still answers "was 1833 bigger than 1905".
5. Calibrate the whole chain on 1983 first (known 9.01 m, three quoted street limits) before trusting it on older floods.

## To do (Jeremie)

- **El Peñón**: visit at low water, photograph the inscriptions with a scale bar, record the exact position of each with a phone GPS, and ask the Municipalidad de Limpio and the Villa Hayes museum (Museo Municipal "Don Salvador Garozzo") whether anyone has surveyed them. A professional level run from the nearest benchmark is a half-day job.
- **Asunción**: photograph and georeference the Aduana entrance, the low point of calle Montevideo by the port, the Colón / Paraguayo Independiente corner and the river façade of the Palacio de López; these are the 1905, 1909 and 1983 limits.
- **Ask the DMH Dpto. de Hidrología and the ANNP** for the Puerto de Asunción staff history since 1904 (location, zero, re-levelling) and for the daily 1905, 1919 and 1931 series if any survive on paper.
- **Ask the Armada's Dirección de Hidrografía y Navegación** whether El Peñón's marks were ever levelled during a Hidrovía survey.
- **Portal Guaraní**: find the original page HOY quotes, to see where 9.93 m comes from.

## Open questions

- Does the 1904 staff share the current zero, and when was it re-levelled?
- Are the 1833 and 1858 inscriptions still legible, and at what elevation?
- Did any 1905 photograph show an identifiable building with the waterline (the Grütter postcards of 1905 on Portal Guaraní are a lead)?
