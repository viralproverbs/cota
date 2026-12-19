/**
 * Guaraní. Every entry starts as `reviewed: false` and is shown only after a Guaraní speaker reviews it;
 * until then the app shows Spanish for that string. Do not flip `reviewed` without a named reviewer.
 * Entries missing here simply fall back to Spanish.
 */
import type es from "./es";
import type { GnEntry } from "./index";

const gn: Partial<Record<keyof typeof es, GnEntry>> = {
  appName: { text: "Cota", reviewed: true }, // proper name, no translation needed
  tabMap: { text: "Mapa", reviewed: false },
  tabRiver: { text: "Ysyry", reviewed: false },
  tabHistory: { text: "Tembiasakue", reviewed: false },
  tabPlaces: { text: "Che renda", reviewed: false },
  tabMore: { text: "Hetave", reviewed: false },
  help: { text: "Pytyvõ", reviewed: false },
  today: { text: "Ko ára", reviewed: false },
  loading: { text: "Oñemyanyhẽ…", reviewed: false },
  emergency: { text: "Emergencia: 911", reviewed: false },
  gauges: { text: "Ysyry ra'ãha", reviewed: false },
  rising: { text: "ojupi", reviewed: false },
  falling: { text: "oguejy", reviewed: false },
  steady: { text: "opyta", reviewed: false },
  forecast: { text: "Ñeha'ãrõ", reviewed: false },
  close: { text: "Mboty", reviewed: false },
  play: { text: "Emoñepyrũ", reviewed: false },
  pause: { text: "Epytu'u", reviewed: false },
  lgWet: { text: "Y guýpe", reviewed: false },
  // reports (milestone 7)
  makeReport: { text: "Emombe'u", reviewed: false },
  shelters: { text: "Ñemo'ãha", reviewed: false },
  stillThere: { text: "Oĩ gueteri", reviewed: false },
  // places (milestone 6)
  labelHome: { text: "Óga", reviewed: false },
  labelWork: { text: "Mba'apo", reviewed: false },
  labelSchool: { text: "Mbo'ehao", reviewed: false },
  deletePlace: { text: "Mboguete", reviewed: false },
  cancel: { text: "Heja", reviewed: false },
  // replays (milestone 4)
  replaysTitle: { text: "Y okakuaa ymaguare", reviewed: false },
  backToToday: { text: "Jey ko árape", reviewed: false },
  viewReplay: { text: "Hecha", reviewed: false },
  // admin (milestone 7)
  adminSignOut: { text: "Esẽ", reviewed: false },
  adminRefresh: { text: "Embopyahu", reviewed: false },
};

export default gn;
