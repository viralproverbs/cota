import AsyncStorage from "@react-native-async-storage/async-storage";
import { getLocales } from "expo-localization";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Platform } from "react-native";
import { type Lang, LANGS, setLang as setI18nLang, t as t0, type Key } from "@cota/i18n";

const KEY = "cota:lang";

interface LangCtx {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: Key, vars?: Record<string, string | number>) => string;
}

const Ctx = createContext<LangCtx>({ lang: "es", setLang: () => undefined, t: (k, v) => t0(k, v, "es") });

const isLang = (v: unknown): v is Lang => typeof v === "string" && (LANGS as string[]).includes(v);

function deviceLang(): Lang {
  const code = getLocales()[0]?.languageCode ?? "es";
  return isLang(code) ? code : "es";
}

/** On web the saved choice is read synchronously, so the first paint is already in the right language. */
function initialLang(): Lang {
  if (Platform.OS === "web" && typeof localStorage !== "undefined") {
    try {
      const saved = localStorage.getItem(KEY);
      if (isLang(saved)) return saved;
    } catch {
      /* private mode */
    }
    return deviceLang();
  }
  return "es";
}

function applyDocumentLang(l: Lang) {
  if (Platform.OS === "web" && typeof document !== "undefined") document.documentElement.lang = l === "gn" ? "gn" : l === "en" ? "en" : "es-PY";
}

export function LangProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    const l = initialLang();
    setI18nLang(l);
    applyDocumentLang(l);
    return l;
  });
  useEffect(() => {
    if (Platform.OS === "web") return; // already settled synchronously
    AsyncStorage.getItem(KEY)
      .then((v) => {
        const l = isLang(v) ? v : deviceLang();
        setI18nLang(l);
        setLangState(l);
      })
      .catch(() => undefined);
  }, []);
  const setLang = useCallback((l: Lang) => {
    setI18nLang(l);
    setLangState(l);
    applyDocumentLang(l);
    AsyncStorage.setItem(KEY, l).catch(() => undefined);
  }, []);
  const value = useMemo<LangCtx>(() => ({ lang, setLang, t: (k, v) => t0(k, v, lang) }), [lang, setLang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLang() {
  return useContext(Ctx);
}
