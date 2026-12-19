import { ScrollViewStyleReset, useServerDocumentContext } from "expo-router/html";
import React from "react";

/** The static HTML shell for the web export: PWA manifest, icons, theme colour and the service worker. */
export default function Root({ children }: { children: React.ReactNode }) {
  // SDK 58 injects the client bundle, fonts and CSS through this context: a custom shell must render these nodes.
  const { bodyAttributes, bodyNodes, htmlAttributes, headNodes } = useServerDocumentContext();
  return (
    <html lang="es" {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover" />
        <meta name="theme-color" content="#0b5d63" />
        <meta name="description" content="Cota: mapa de la crecida del río Paraguay, nivel del río hoy, pronóstico por escenarios y qué hacer. No es un pronóstico oficial: seguí a la DMH, la SEN y tu municipalidad." />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Cota" />
        <link rel="manifest" href="/manifest.json" />
        <link rel="icon" href="/icons/favicon-64.png" sizes="64x64" type="image/png" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <meta property="og:title" content="Cota: la crecida del río Paraguay" />
        <meta property="og:description" content="Dónde llega el agua hoy y en los próximos meses, escala por escala. Gratis, sin cuenta." />
        <meta property="og:image" content="/icons/icon-512.png" />
        <ScrollViewStyleReset />
        {headNodes}
        <style dangerouslySetInnerHTML={{ __html: "html,body{height:100%}body{overflow:hidden;background:#fff}#root{display:flex;height:100%;flex:1}" }} />
        <script
          dangerouslySetInnerHTML={{
            __html:
              "if('serviceWorker' in navigator&&location.hostname!=='localhost'){addEventListener('load',function(){navigator.serviceWorker.register('/sw.js').catch(function(){})})}",
          }}
        />
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
