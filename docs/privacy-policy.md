# Política de privacidad de Cota

*Versión borrador, 19 de diciembre de 2026. Pendiente: nombre del responsable y contacto (pregunta 7 del PLAN).*

## Qué es Cota

Cota es una aplicación gratuita y sin fines de lucro para la gente que vive a orillas del río Paraguay. Muestra el nivel del río, un modelo de pronóstico y un mapa de la crecida. **No es un pronóstico oficial**: las autoridades son la DMH, la SEN y las municipalidades.

## Qué datos usa

- **Sin cuenta.** No pedimos nombre, correo, teléfono ni documento.
- **Ubicación.** Se usa en tu teléfono para centrar el mapa y calcular el margen de tus lugares guardados. Solo sale del teléfono, redondeada a unos 30 m, cuando vos avisás algo (calle inundada, refugio) o pedís una ruta. Nunca se guarda un historial de dónde estuviste.
- **Lugares guardados** (casa, trabajo, escuela): se guardan en tu teléfono. Si activás los avisos, se guarda en nuestro servidor la posición redondeada, el nivel al que se inunda y una clave aleatoria del dispositivo (no tu identidad) para poder enviarte la notificación.
- **Avisos de la comunidad.** Un aviso lleva tipo, profundidad, posición redondeada, una nota corta opcional y una foto opcional. Las fotos se revisan antes de mostrarse. Los avisos caducan solos.
- **Clave del dispositivo.** Una cadena aleatoria creada en tu teléfono; guardamos solo su resumen (hash). Sirve para limitar abusos y para los avisos. No se cruza con ninguna otra base de datos.
- **Idioma y preferencias**: en tu teléfono.
- **Medición de uso.** No usamos analítica de terceros ni publicidad. El servidor registra errores técnicos sin datos personales.

## Con quién se comparte

Con nadie. No vendemos ni cedemos datos. Los avisos aprobados se muestran públicamente en el mapa sin ningún dato del autor. Autoridades (SEN, municipalidades) pueden ver los mismos avisos públicos que cualquiera.

## Dónde se guardan y por cuánto tiempo

En Supabase (base de datos, región Oregón, EE. UU.) y GitHub (datos públicos del río). Los avisos se borran a los 90 días de caducar; las claves de dispositivo inactivas, al año; las fotos rechazadas, de inmediato.

## Tus derechos

Podés borrar tus lugares y tu clave desde la app (Más → Privacidad → Borrar mis datos), lo que elimina también tus avisos y suscripciones del servidor. Para cualquier consulta: *[contacto pendiente]*. Esta política sigue la Ley N.º 7593/2025 de protección de datos personales de Paraguay.

## Fuentes de datos abiertas usadas

DMH (meteorologia.gov.py), FABDEM (Universidad de Bristol, CC BY-NC-SA 4.0), Copernicus Sentinel-2 (ESA), JRC Global Surface Water, © colaboradores de OpenStreetMap (ODbL) vía OpenFreeMap.

---

# Cota privacy policy (English)

*Draft, 19 December 2026. Pending: the responsible party and a contact (PLAN question 7).*

Cota is a free, non-profit app for people along the Paraguay River. It is **not an official forecast**.

- **No account.** No name, e-mail, phone or ID.
- **Location** is used on your phone to centre the map and compute the margin of your saved places. It leaves the phone only, rounded to about 30 m, when you report something or ask for a route. No location history is kept.
- **Saved places** stay on your phone. If you turn on alerts, the server keeps the rounded position, the level at which it floods and a random device key (not your identity) so it can notify you.
- **Community reports** carry a type, depth, rounded position, an optional short note and an optional photo, reviewed before it is shown. Reports expire on their own.
- **Device key**: a random string created on your phone; we store only its hash, to limit abuse and send alerts.
- **No third-party analytics or ads.** Technical error logs contain no personal data.
- **Sharing**: none. Approved reports are public on the map without any author data.
- **Storage**: Supabase (Oregon, USA) and GitHub (public river data). Reports are deleted 90 days after expiry, inactive device keys after a year, rejected photos immediately.
- **Your rights**: delete your places and key from the app (More → Privacy → Delete my data), which also removes your reports and subscriptions. Contact: *[pending]*. This policy follows Paraguay's Law 7593/2025 on personal data.
