import { describe, expect, it } from "vitest";
import { en, es, fmtNum, gn, setLang, t, unreviewedGuarani } from "./index";

describe("i18n", () => {
  it("English covers every Spanish key", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(es).sort());
  });
  it("unreviewed Guaraní falls back to Spanish", () => {
    setLang("gn");
    expect(t("tabRiver")).toBe(es.tabRiver); // "Ysyry" is not reviewed yet
    expect(t("appName")).toBe("Cota");
    setLang("es");
  });
  it("no Guaraní string is marked reviewed without text", () => {
    for (const [k, v] of Object.entries(gn)) if (v.reviewed) expect(v.text.length, k).toBeGreaterThan(0);
  });
  it("lists what still needs review", () => {
    expect(unreviewedGuarani()).toContain("notOfficial");
  });
  it("formats with a decimal comma in Spanish and a point in English", () => {
    expect(fmtNum(9.144, 2, "es")).toBe("9,14");
    expect(fmtNum(9.144, 2, "en")).toBe("9.14");
    expect(fmtNum(null)).toBe("—");
  });
  it("fills placeholders", () => {
    expect(t("crestRange", { lo: "8,76", hi: "9,73" })).toBe("entre 8,76 y 9,73 m");
  });
});
