/**
 * Cota strings. Spanish is the source of truth; English is a full translation; Guaraní entries carry a
 * `reviewed` flag and are shown only once a person has reviewed them (unreviewed ones fall back to Spanish).
 */
import es from "./es";
import en from "./en";
import gn from "./gn";

export type Lang = "es" | "en" | "gn";
export const LANGS: Lang[] = ["es", "gn", "en"];
export const LANG_NAMES: Record<Lang, string> = { es: "Español", gn: "Guaraní", en: "English" };

export type Strings = typeof es;
export type Key = keyof Strings;
export type GnEntry = { text: string; reviewed: boolean };

const tables: Record<Lang, Partial<Record<Key, string>>> = {
  es,
  en,
  gn: Object.fromEntries(
    (Object.entries(gn) as [Key, GnEntry][]).filter(([, v]) => v.reviewed).map(([k, v]) => [k, v.text]),
  ) as Partial<Record<Key, string>>,
};

let current: Lang = "es";
export function setLang(l: Lang) {
  current = l;
}
export function getLang(): Lang {
  return current;
}

/** Translate a key, with {name} placeholders. Falls back to Spanish, then to the key itself. */
export function t(key: Key, vars?: Record<string, string | number>, lang: Lang = current): string {
  let s = tables[lang][key] ?? es[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
  return s;
}

/** Guaraní strings that still need a human review (for the admin screen and the release checklist). */
export function unreviewedGuarani(): Key[] {
  return (Object.keys(es) as Key[]).filter((k) => !(gn as Record<string, GnEntry>)[k]?.reviewed);
}

/** Numbers the way people read them in Paraguay: decimal comma. */
export function fmtNum(v: number | null | undefined, digits = 2, lang: Lang = current): string {
  if (v == null || !isFinite(v)) return "—";
  const s = v.toFixed(digits);
  return lang === "en" ? s : s.replace(".", ",");
}

export function fmtDate(iso: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }, lang: Lang = current): string {
  const d = new Date(iso.length === 10 ? iso + "T12:00:00" : iso);
  return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "es-PY", opts).format(d);
}

export { es, en, gn };
