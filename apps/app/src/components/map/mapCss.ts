/** CSS for the DOM bits the map needs on web: gauge markers and MapLibre's attribution. Injected once. */
export const MAP_CSS = `
.cota-map canvas:focus-visible{outline:3px solid #f59e0b}
.cota-gmk{position:relative;background:rgba(255,255,255,.96);color:#0f1d1f;border-radius:999px;padding:3px 9px 3px 7px;
  font:12.5px/1.2 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,.35);
  border:2px solid #0b5d63;display:inline-flex;gap:5px;align-items:center;cursor:pointer;min-height:26px}
.cota-gmk .dot{width:8px;height:8px;border-radius:50%;background:#0b5d63;flex:none}
.cota-gmk b{font-weight:700;font-variant-numeric:tabular-nums}
.cota-gmk.rec{border-color:#b42318}
.cota-gmk.rec .dot{background:#b42318}
.cota-gmk.rec b{color:#b42318}
.cota-gmk.sel{box-shadow:0 0 0 3px #f59e0b,0 2px 8px rgba(0,0,0,.35)}
.cota-gmk:focus-visible{outline:3px solid #f59e0b;outline-offset:2px}
.cota-map .maplibregl-ctrl-attrib{font-size:10px;line-height:1.3;max-width:70vw}
.cota-map .maplibregl-ctrl-bottom-right{bottom:0}
.cota-range{width:100%;height:30px;margin:0;accent-color:#0b5d63;cursor:pointer}
.cota-select{min-height:40px;border:1px solid #d5dfe0;border-radius:9px;background:#eef4f4;padding:6px 8px;font:15px system-ui,sans-serif;color:#0f1d1f;max-width:100%}
.cota-select.pill{border-radius:999px;min-height:34px;font-size:13px;padding:4px 8px}
@media (prefers-reduced-motion: reduce){.cota-map .maplibregl-marker{transition:none!important}}
`;

let injected = false;
export function injectMapCss() {
  if (injected || typeof document === "undefined") return;
  injected = true;
  const el = document.createElement("style");
  el.setAttribute("data-cota", "map");
  el.textContent = MAP_CSS;
  document.head.appendChild(el);
}
