/** The privacy policy shown in the app (Más → Privacidad). Source of truth: docs/privacy-policy.md. Long legal text
 *  lives here rather than in the i18n tables; Guaraní falls back to Spanish until reviewed. */
export interface PolicySection {
  title: string;
  body: string[];
}
export const PRIVACY_VERSION = "2026-12-19 (borrador)";

export const PRIVACY: Record<"es" | "en", PolicySection[]> = {
  es: [
    { title: "Qué es Cota", body: ["Cota es una aplicación gratuita y sin fines de lucro para la gente que vive a orillas del río Paraguay. Muestra el nivel del río, un modelo de pronóstico y un mapa de la crecida. No es un pronóstico oficial: las autoridades son la DMH, la SEN y las municipalidades."] },
    { title: "Qué datos usa", body: [
      "Sin cuenta. No pedimos nombre, correo, teléfono ni documento.",
      "Ubicación. Se usa en tu teléfono para centrar el mapa y calcular el margen de tus lugares guardados. Solo sale del teléfono, redondeada a unos 30 m, cuando vos avisás algo o pedís una ruta. Nunca se guarda un historial de dónde estuviste.",
      "Lugares guardados (casa, trabajo, escuela): se guardan en tu teléfono. Si activás los avisos, se guarda en nuestro servidor la posición redondeada, el nivel al que se inunda y una clave aleatoria del dispositivo (no tu identidad) para poder enviarte la notificación.",
      "Avisos de la comunidad. Un aviso lleva tipo, profundidad, posición redondeada, una nota corta opcional y una foto opcional. Las fotos se revisan antes de mostrarse. Los avisos caducan solos.",
      "Clave del dispositivo. Una cadena aleatoria creada en tu teléfono; guardamos solo su resumen (hash). Sirve para limitar abusos y para los avisos.",
      "Idioma y preferencias: en tu teléfono. No usamos analítica de terceros ni publicidad.",
    ] },
    { title: "Con quién se comparte", body: ["Con nadie. No vendemos ni cedemos datos. Los avisos aprobados se muestran públicamente en el mapa sin ningún dato del autor."] },
    { title: "Dónde se guardan y por cuánto tiempo", body: ["En Supabase (base de datos, región Oregón, EE. UU.) y GitHub (datos públicos del río). Los avisos se borran a los 90 días de caducar; las claves de dispositivo inactivas, al año; las fotos rechazadas, de inmediato."] },
    { title: "Tus derechos", body: ["Podés borrar tus lugares y tu clave desde Lugares → Borrar mis datos, lo que elimina también tus avisos y suscripciones del servidor. Esta política sigue la Ley N.º 7593/2025 de protección de datos personales de Paraguay. Responsable y contacto: pendiente de designar."] },
    { title: "Fuentes de datos abiertas", body: ["DMH (meteorologia.gov.py), FABDEM (Universidad de Bristol, CC BY-NC-SA 4.0), Copernicus Sentinel-2 (ESA), JRC Global Surface Water, © colaboradores de OpenStreetMap (ODbL) vía OpenFreeMap."] },
  ],
  en: [
    { title: "What Cota is", body: ["Cota is a free, non-profit app for people along the Paraguay River. It shows the river level, a forecast model and a flood map. It is not an official forecast: the authorities are the DMH, the SEN and the municipalities."] },
    { title: "What data it uses", body: [
      "No account. No name, e-mail, phone or ID.",
      "Location is used on your phone to centre the map and compute the margin of your saved places. It leaves the phone only, rounded to about 30 m, when you report something or ask for a route. No location history is kept.",
      "Saved places stay on your phone. If you turn on alerts, the server keeps the rounded position, the level at which it floods and a random device key (not your identity) to notify you.",
      "Community reports carry a type, depth, rounded position, an optional short note and an optional photo, reviewed before it is shown. Reports expire on their own.",
      "Device key: a random string created on your phone; we store only its hash, to limit abuse and send alerts.",
      "Language and preferences stay on your phone. No third-party analytics or ads.",
    ] },
    { title: "Who it is shared with", body: ["Nobody. Approved reports are public on the map without any author data."] },
    { title: "Where and for how long", body: ["Supabase (Oregon, USA) and GitHub (public river data). Reports are deleted 90 days after expiry, inactive device keys after a year, rejected photos immediately."] },
    { title: "Your rights", body: ["Delete your places and key from Places → Delete my data, which also removes your reports and subscriptions. This policy follows Paraguay's Law 7593/2025 on personal data. Responsible party and contact: to be named."] },
    { title: "Open data sources", body: ["DMH (meteorologia.gov.py), FABDEM (University of Bristol, CC BY-NC-SA 4.0), Copernicus Sentinel-2 (ESA), JRC Global Surface Water, © OpenStreetMap contributors (ODbL) via OpenFreeMap."] },
  ],
};
