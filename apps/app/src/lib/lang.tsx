import AsyncStorage from "@react-native-async-storage/async-storage";
import { getLocales } from "expo-localization";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { type Lang, LANGS, setLang as setI18nLang, t as t0, type Key } from "@cota/i18n";

const KEY = "cota:lang";

interface LangCtx {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: Key, vars?: Record<string, string | number>) => string;
}

const Ctx = createContext<LangCtx>({ lang: "es", setLang: () => undefined, t: (k, v) => t0(k, v, "es") });

function deviceLang(): Lang {
  const code = getLocales()[0]?.languageCode ?? "es";
  return (LANGS as string[]).includes(code) ? (code as Lang) : code === "gn" ? "gn" : "es";
}

export function LangProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("es");
  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((v) => {
        const l = (v as Lang | null) ?? deviceLang();
        setI18nLang(l);
        setLangState(l);
      })
      .catch(() => undefined);
  }, []);
  const setLang = useCallback((l: Lang) => {
    setI18nLang(l);
    setLangState(l);
    AsyncStorage.setItem(KEY, l).catch(() => undefined);
  }, []);
  const value = useMemo<LangCtx>(() => ({ lang, setLang, t: (k, v) => t0(k, v, lang) }), [lang, setLang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLang() {
  return useContext(Ctx);
}
