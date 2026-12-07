// Treści powiadomień EGIDA dla WhatsAppa (Goniec). Osobny, prosty układ – czytelny na telefonie na pierwszy rzut oka:
//   1. wiersz:  ikona + *CO SIĘ DZIEJE* (pogrubione, najważniejsze)
//   2. wiersz:  rodzaj · źródło · godzina (zwykły tekst)
//   potem:      krótka treść, ewentualnie jedno zdanie „co zrobić” (tylko przy zagrożeniach), na końcu link do źródła.
// Bez linii-separatorów, reklamy aplikacji i długich zastrzeżeń (stałe informacje są w opisie grupy).
// Czysta logika, bez sieci – testowana w test-wa-mirror.mjs. Telegram ma swoje treści bez zmian.
import { TYPES } from "../js/neptun.js";
import { compassPl } from "../js/geo.js";

const TZ = "Europe/Warsaw";
const clean = (s) => String(s ?? "").replace(/[*_~`]/g, "").replace(/\s+/g, " ").trim(); // znaki formatowania WhatsAppa psułyby pogrubienie
const cut = (s, n) => { const t = clean(s); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : t; };
const day = (d) => d.toLocaleDateString("pl-PL", { timeZone: TZ, day: "2-digit", month: "2-digit" });
/** „06:23” dla dzisiejszych, „05.12, 06:23” dla starszych. */
export function waTime(iso, now = Date.now()) {
  const d = new Date(iso); if (isNaN(d)) return "";
  const hm = d.toLocaleTimeString("pl-PL", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  return day(d) === day(new Date(now)) ? hm : `${day(d)}, ${hm}`;
}
const meta = (...p) => p.filter(Boolean).join(" · ");
const link = (u) => (/^https:\/\/[^\s"<>]+$/.test(u || "") ? `🔗 ${u}` : "");
const join = (...blocks) => blocks.filter((b) => b && String(b).trim()).join("\n\n");
const ACT = "👉 Stosuj się do poleceń służb. W zagrożeniu życia dzwoń 112.";
const NOT_ALARM = "👉 To nie jest alarm. Kieruj się syrenami, Alertem RCB i poleceniami służb.";

/** Alert RCB / komunikat RSO (te same dane co tgText). level: danger | important | cancel. */
export function waAlert(a, level, { now = Date.now() } = {}) {
  const L = { danger: ["🔴", "Zagrożenie"], important: ["🟠", "Ostrzeżenie"], cancel: ["✅", "Odwołanie"] }[level] || ["🟠", "Ostrzeżenie"];
  const TYPE = { rcb: "Alert RCB", pogoda: "Pogoda", woda: "Woda", drogi: "Drogi", inne: "Komunikat" }[a.type] || "Komunikat";
  const src = clean(a.source) && !TYPE.includes(clean(a.source)) ? clean(a.source) : "";
  const title = cut(String(a.title || "").replace(/^\s*alert\s+rcb\s*[–—:-]\s*/i, ""), 200) || cut(a.title, 200); // „Alert RCB” jest już w drugim wierszu
  const head = `${L[0]} *${title}*\n${meta(L[1], TYPE, src, a.voivodeship === "all" ? "cała Polska" : "", waTime(a.published, now))}`;
  return join(head, a.body ? cut(a.body, 500) : "", level === "danger" || (level === "important" && a.type === "rcb") ? ACT : "", link(a.url));
}

/** Wiadomość z news.json (te same dane co newsMessage). */
export function waNews(it, { now = Date.now() } = {}) {
  const road = it.kind === "gddkia";
  const closed = road && /zamkni/i.test(String(it.title || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l"));
  const icon = road ? (closed ? "⛔" : "🚧") : "🔵";
  const kind = road ? (closed ? "Droga zamknięta" : "Utrudnienia na drodze") : it.region === "all" ? "Z kraju" : it.region === "world" ? "Ze świata" : "Informacja";
  const until = road && it.until && !isNaN(Date.parse(it.until)) ? `do ${waTime(it.until, now)}` : "";
  const head = `${icon} *${cut(it.title, 220)}*\n${meta(kind, clean(it.source), waTime(it.date, now), until)}`;
  return join(head, it.summary ? cut(it.summary, 300) : "", link(it.url));
}

/** NEPTUN (te same dane co buildMessage w neptun-notify.mjs). */
export function waNeptun(items, { now = Date.now(), max = 4 } = {}) {
  const sorted = [...items].sort((a, b) => a.ap.level - b.ap.level || a.ap.distKm - b.ap.distKm);
  const top = sorted[0]?.ap.level;
  const head = top === 0 ? "Obiekt nad Polską (wg NEPTUN)" : top === 50 ? "Obiekt tuż przy granicy, leci w jej stronę" : "Obiekt zbliża się do granicy Polski";
  const km = (v) => `${v < 10 ? v.toFixed(1).replace(".", ",") : Math.round(v)} km`;
  const line = ({ t, ap }) => {
    const typ = `${TYPES[t.type]?.label || "Obiekt"}${t.count > 1 ? ` ×${t.count}` : ""}`;
    const place = clean(t.locality || t.district || t.region);
    const parts = [ap.level === 0 ? "nad Polską" : `${km(ap.distKm)} od granicy`];
    if (t.headingDeg != null) parts.push(`leci na ${compassPl(t.headingDeg)}`);
    if (t.speedKmh) parts.push(`ok. ${Math.round(t.speedKmh)} km/h`);
    if (ap.level !== 0 && ap.etaMin != null && ap.etaMin <= 180) parts.push(`przy granicy za ok. ${Math.max(1, Math.round(ap.etaMin))} min`);
    return `• *${typ}*${place ? ` (${place})` : ""}: ${parts.join(", ")}`;
  };
  const more = sorted.length - Math.min(max, sorted.length);
  const list = sorted.slice(0, max).map(line).join("\n") + (more > 0 ? `\n• …i ${more} więcej` : "");
  return join(`🟠 *${head}*\n${meta("Nieoficjalne", "NEPTUN", waTime(new Date(now).toISOString(), now))}`, list, NOT_ALARM);
}

/** Wczesne ostrzeżenie (te same dane co buildEarlyMessage w early-lib.mjs). */
const OBL = { volyn: "wołyński", lviv: "lwowski", rivne: "rówieński", ternopil: "tarnopolski", ivano: "iwanofrankiwski", zakarpattia: "zakarpacki" };
const W1 = { rakieta: "rakieta", dron: "drony", cel: "cel powietrzny" }, WN = { rakieta: "Rakiety", dron: "Drony", cel: "Cele powietrzne" };
const RANK = { cel: 0, dron: 1, rakieta: 2 };
export function waEarly(items, { now = Date.now() } = {}) {
  const top = items.reduce((m, x) => (RANK[x.weapon] > RANK[m] ? x.weapon : m), "cel");
  const official = items.some((x) => x.official);
  const where = (x) => { const o = (x.oblasts || []).map((k) => OBL[k]).filter(Boolean); return o.length ? `obwód ${o.join(" / ")}` : x.poland ? "w stronę Polski" : "zachodnia Ukraina"; };
  const list = items.slice(0, 3).map((x) => `• ${waTime(x.at, now)} – ${where(x)}: ${W1[x.weapon] || "cel"}${x.west ? ", kurs na zachód" : ""}`).join("\n");
  const head = `🟡 *${WN[top]} przy granicy z Polską*\n${meta("Wczesne ostrzeżenie", "nieoficjalne", official ? "Siły Powietrzne Ukrainy" : "ukraińskie kanały monitoringu", waTime(items[0]?.at, now))}`;
  return join(head, list, "👉 To nie jest alarm dla Polski. Sprawdź, gdzie jest najbliższe schronienie. Jeśli zabrzmią syreny albo przyjdzie Alert RCB – działaj według nich.");
}
