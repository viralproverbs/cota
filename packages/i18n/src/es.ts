const es = {
  appName: "Cota",
  notOfficial: "Cota no es un pronóstico oficial. Seguí a la DMH, la SEN y tu municipalidad.",
  notOfficialShort: "No es un pronóstico oficial",
  emergency: "Emergencias: 911",
  // tabs
  tabMap: "Mapa",
  tabPlaces: "Lugares",
  tabRiver: "Río",
  tabHistory: "Historia",
  tabMore: "Más",
  // sections under "Más"
  getAround: "Moverse",
  help: "Ayuda",
  about: "Acerca de Cota",
  language: "Idioma",
  // map
  mapTitle: "Mapa de la crecida",
  mapComing: "El mapa con la línea de tiempo llega en el hito 3. Mientras tanto, acá están los números del modelo.",
  // river
  riverTitle: "El río hoy",
  readingsOf: "Lecturas del {date}",
  today: "Hoy",
  change24h: "24 h",
  crest: "Pico probable",
  crestRange: "entre {lo} y {hi} m",
  around: "alrededor del {date}",
  record: "Récord",
  shortRecord: "registro corto",
  aboveRecord: "por encima del récord",
  chanceAboveRecord: "Probabilidad de superar el récord",
  belowAgain: "Vuelve a bajar de 7,5 m",
  noRainCrest: "Pico si no lloviera más",
  modelRun: "Corrida del modelo: {date}",
  asuncionModel: "Modelo de Asunción",
  scenarios: "Escenarios",
  scenarioAll: "Todos los resultados",
  weight: "peso",
  // history
  historyTitle: "Grandes crecidas desde 1905",
  peak: "Pico",
  reconstructed: "reconstruida",
  fromReadings: "con lecturas diarias",
  ongoing: "en curso",
  officialTrack: "Cómo les fue a los pronósticos oficiales",
  cycleQuestion: "¿Hay un ciclo de 40 años?",
  cycleAnswer:
    "El registro no muestra un ciclo fijo. Las grandes crecidas (1905, 1983, 1992, 2015, 2026) se agrupan en años de El Niño fuerte, y entre ellas pasaron 78, 9, 23 y 11 años. Es más útil mirar El Niño y el Pantanal que contar años.",
  // places
  placesTitle: "Mis lugares",
  placesComing: "Guardá tu casa, trabajo o escuela y Cota te dirá a qué altura del río se inunda y cuánto margen tiene hoy. Llega en el hito 6.",
  // help
  helpTitle: "Qué hacer",
  helpNumbers: "Números de emergencia",
  helpPolice: "Policía y emergencias: 911",
  helpFire: "Bomberos: 132",
  helpSen: "Secretaría de Emergencia Nacional (SEN): sen.gov.py",
  helpBefore: "Antes",
  helpDuring: "Durante",
  helpAfter: "Después",
  helpBeforeText: "Guardá documentos y remedios en alto y en bolsa cerrada. Acordá con tu familia adónde ir. Cargá el celular. Mirá el nivel del río todos los días.",
  helpDuringText: "No cruces calles inundadas, ni a pie ni en auto: 30 cm de agua en movimiento voltean a una persona y 50 cm arrastran un auto. Cortá la luz antes de que entre el agua. Evitá el contacto con el agua: puede traer cloacas y cables.",
  helpAfterText: "Volvé cuando la municipalidad lo indique. No uses agua de pozo sin hervir. Limpiá y desinfectá antes de dormir en la casa. Cuidado con víboras y alacranes.",
  helpReport: "Cómo avisar",
  helpReportText: "Los avisos de calles inundadas y refugios llegan en el hito 7. Hasta entonces, usá los canales de tu municipalidad y la SEN.",
  // about
  aboutTitle: "Acerca de Cota",
  aboutWhat:
    "Cota es una aplicación gratuita para la gente que vive a orillas del río Paraguay. El nombre viene de \"cota\", la altura sobre el nivel del mar: el río comparado con el suelo.",
  aboutMethod: "Cómo funciona",
  aboutMethodText:
    "Un modelo de balance del río en Asunción corrido 6.000 veces por día con la lluvia pronosticada, el agua que viene de aguas arriba, el remanso del Paraná, el Pantanal y El Niño. Cada otra escala sigue a Asunción con una relación ajustada en las crecidas de 1983 a 2026 y probada en crecidas que no vio.",
  aboutSources: "Fuentes",
  aboutSourcesText:
    "Lecturas: DMH (meteorologia.gov.py). Terreno: FABDEM (Univ. de Bristol, CC BY-NC-SA 4.0). Satélite: Copernicus Sentinel-2 (ESA), JRC Global Surface Water. Mapa: © colaboradores de OpenStreetMap (ODbL) vía Overture Maps y Protomaps. Historia: DMH, ANNP, BASE-IS, BID, IMASUL, NOAA y prensa paraguaya.",
  aboutLimits: "Límites",
  aboutLimitsText:
    "Terreno de 30 m: una casa o una calle pueden salir mal. El mapa es confiable cerca de Asunción, Villeta y Concepción, regular en Rosario, y poco confiable de Alberdi a Humaitá, al norte de Concepción y detrás de diques.",
  aboutPrivacy: "Privacidad",
  aboutPrivacyText:
    "No hace falta cuenta. La ubicación se usa en tu teléfono; solo se envía, redondeada, cuando avisás algo o pedís una ruta. Nunca se vende ni se comparte.",
  version: "Versión {v}",
  loading: "Cargando…",
  loadError: "No se pudieron cargar los datos. Se muestra la última copia guardada si la hay.",
  staleData: "Datos del {date}: pueden estar desactualizados.",
  updated: "Actualizado",
  source: "Fuente",
  gauge: "Escala",
  tapForMore: "Tocá para ver más",
} as const;

export default es;
