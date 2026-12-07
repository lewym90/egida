// Odpytuje RSO, zapisuje ../data/alerts.json i (opcjonalnie) wysyła NOWE komunikaty na Telegram.
// Uruchamianie: `node poll.mjs` co 5 min (cron/systemd timer). `--dump` pokazuje strukturę XML.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchRso, parseRso, findItems } from "./rso.mjs";
import { XMLParser } from "fast-xml-parser";
import { selectForTelegram, tgText } from "./tg-policy.mjs";
import { mirrorToWhatsApp } from "./wa-mirror.mjs";
import { waAlert } from "./wa-format.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = process.env.ALERTS_OUT || path.join(here, "..", "data", "alerts.json");
const STATE = process.env.STATE_FILE || path.join(here, "state.json");
const MAX_ITEMS = 500;
const GOV_SOURCE = "RCB (gov.pl)";
const RCB_GOV = process.env.RCB_GOV_FILE || path.join(process.env.EGIDA_BASE || "/opt/egida", "rcb-gov.json");

const TG_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
// JSON: {"mazowieckie":"@egida_mazowieckie", ...} – publiczne kanały (bot musi być ich administratorem).
let TG_CHANNELS = {};
try { TG_CHANNELS = JSON.parse(process.env.TELEGRAM_CHANNELS || "{}"); } catch { console.error("TELEGRAM_CHANNELS: niepoprawny JSON"); }
// Prostsza konfiguracja: TELEGRAM_PREFIX=egida_ i TELEGRAM_REGIONS=lodzkie,mazowieckie => @egida_lodzkie, @egida_mazowieckie.
for (const id of (process.env.TELEGRAM_REGIONS || "").split(",").map((x) => x.trim()).filter(Boolean)) {
  TG_CHANNELS[id] ??= "@" + (process.env.TELEGRAM_PREFIX || "egida_") + id.replace(/-/g, "_");
}
// Kanały PRYWATNE (poza limitem publicznych adresów): TELEGRAM_PRIVATE={"opolskie":{"chat":"-1001234567890","link":"https://t.me/+AbCdEf"}}
const PRIVATE_LINKS = {};
try {
  for (const [id, v] of Object.entries(JSON.parse(process.env.TELEGRAM_PRIVATE || "{}"))) {
    if (/^-?\d{5,}$/.test(String(v?.chat))) TG_CHANNELS[id] = String(v.chat);
    if (/^https:\/\/t\.me\/(\+|joinchat\/)[\w-]+$/.test(v?.link || "")) PRIVATE_LINKS[id] = v.link;
  }
} catch { console.error("TELEGRAM_PRIVATE: niepoprawny JSON"); }
// Plik tworzony przez tg-sync.mjs: { "lodzkie": { "chat": -100…, "link": "https://t.me/+…" }, … }
try {
  const f = JSON.parse(readFileSync(process.env.CHANNELS_FILE || path.join(here, "channels.json"), "utf8"));
  for (const [id, v] of Object.entries(f)) {
    if (/^-?\d{5,}$/.test(String(v?.chat))) TG_CHANNELS[id] = String(v.chat);
    if (/^https:\/\/t\.me\/(\+|joinchat\/)[\w-]+$/.test(v?.link || "")) PRIVATE_LINKS[id] = v.link;
  }
} catch { /* brak pliku – OK */ }
const APP_URL = process.env.APP_URL || "";

// Reguły wysyłki (co jest „ważne”) są w tg-policy.mjs i opierają się na tej samej ocenie wagi, co aplikacja.
// TELEGRAM_POLICY=legacy przywraca starą regułę: typy z TELEGRAM_TYPES (domyślnie rcb,pogoda,woda) lub komunikat z flagą alarmu.
const TG_TYPES = new Set((process.env.TELEGRAM_TYPES || "rcb,pogoda,woda").split(","));

const readJson = async (f, d) => { try { return JSON.parse(await readFile(f, "utf8")); } catch { return d; } };
const escHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function sendTelegram(channel, html, wa) {
  const r = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: channel, text: html, parse_mode: "HTML", disable_web_page_preview: true }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`Telegram ${r.status}: ${(await r.text()).slice(0, 200)}`);
  await mirrorToWhatsApp(channel, html, { wa }); // kopia na WhatsApp (Goniec) dla wybranego województwa
}
async function main() {
  if (process.argv.includes("--dump")) {
    const xml = await fetchRso();
    await writeFile(path.join(here, "last.xml"), xml);
    const root = new XMLParser({ ignoreAttributes: false }).parse(xml);
    const items = findItems(root);
    console.log(`Pobrano ${xml.length} znaków, rozpoznanych węzłów-komunikatów: ${items.length}`);
    console.log("Pierwszy węzeł:\n" + JSON.stringify(items[0] ?? root, null, 2).slice(0, 3000));
    return;
  }
  if (process.argv.includes("--preview-tg")) {
    // Podgląd bez wysyłania i bez zapisu stanu: co reguły wysłałyby na Telegram w ostatnich N godzinach (domyślnie 24).
    const i = process.argv.indexOf("--preview-tg"), hrs = Number(process.argv[i + 1]) || 24;
    const all = parseRso(await fetchRso());
    const sel = selectForTelegram(all, { sent: {}, danger: { all: Date.now() } }, { recentH: hrs });
    console.log(`Komunikatów w RSO: ${all.length}. Wg reguł wagi na Telegram trafiłoby z ostatnich ${hrs} h: ${sel.length}.`);
    for (const { a, level } of sel) console.log(` [${level}] ${a.voivodeship} · ${a.type} · ${String(a.title).slice(0, 90)}`);
    if (sel[0]) console.log("\nPrzykładowa wiadomość:\n" + tgText(sel[0].a, sel[0].level, { appUrl: APP_URL }).replace(/<[^>]+>/g, ""));
    return;
  }
  const previous = await readJson(OUT, { items: [] });
  const state = await readJson(STATE, { sent: {} });
  state.danger ||= {}; // zasięg → czas ostatniego wysłanego zagrożenia (odwołanie wysyłamy tylko po zagrożeniu)

  let fresh;
  try {
    fresh = parseRso(await fetchRso());
    if (!fresh.length) throw new Error("Parser nie znalazł żadnych komunikatów – sprawdź strukturę XML (node poll.mjs --dump)");
  } catch (e) {
    console.error("Błąd pobierania RSO:", e.message);
    // RSO nie działa, ale Alerty RCB z gov.pl (np. atak z powietrza) muszą dotrzeć do aplikacji. Zapisujemy poprzednie komunikaty RSO
    // + aktualne alerty z gov.pl, z POPRZEDNIM „updated” – aplikacja nadal uczciwie pokaże, że dane RSO mogą być nieaktualne.
    // Kod 3 = „RSO nie działa, ale plik zaktualizowano” (run.sh publikuje i liczy porażkę).
    const gov = await readJson(RCB_GOV, { items: [] });
    const govItems = (Array.isArray(gov.items) ? gov.items : []).filter((g) => g?.id && typeof g.title === "string" && g.published).map(({ key, slug, sig, regionApprox, ...c }) => c);
    const prevRso = (previous.items || []).filter((a) => a.source !== GOV_SOURCE);
    const merged = [...new Map([...prevRso, ...govItems].map((a) => [a.id, a])).values()].sort((a, b) => (b.published || "").localeCompare(a.published || "")).slice(0, MAX_ITEMS);
    // Zawsze zapisujemy i zwracamy 3, gdy są alerty z gov.pl: o publikacji decyduje run.sh (porównanie z ostatnio opublikowaną treścią),
    // więc nieudana publikacja zostanie ponowiona przy następnym przebiegu, nawet gdy plik się już nie zmienia.
    if (govItems.length) {
      await mkdir(path.dirname(OUT), { recursive: true });
      await writeFile(OUT, JSON.stringify({ ...previous, updated: previous.updated || null, items: merged }, null, 1));
      console.log(`RSO nie działa – zapisano poprzednie komunikaty RSO i ${govItems.length} Alertów RCB z gov.pl (bez zmiany „updated”).`);
      process.exitCode = 3;
    } else process.exitCode = 1;
    return;
  }

  // Tylko to, co RSO podaje TERAZ i nie wygasło. Komunikat, który zniknął z RSO (odwołany), znika też u nas.
  const now = Date.now();
  const byId = new Map();
  for (const a of fresh) if (!byId.has(a.id) && !(a.validTo && new Date(a.validTo).getTime() < now)) byId.set(a.id, a);
  // Alerty RCB o zagrożeniu z powietrza z gov.pl (RSO ich nie publikuje). Zbiera je rcb-watch.mjs co minutę; Telegram wysyła on sam,
  // więc tutaj trafiają tylko do pliku aplikacji (nie do `fresh`, żeby nie poszły na Telegram drugi raz).
  const gov = await readJson(RCB_GOV, { items: [] });
  let govN = 0;
  for (const g of Array.isArray(gov.items) ? gov.items : []) {
    if (!g?.id || byId.has(g.id) || typeof g.title !== "string" || !g.published) continue;
    const { key, slug, sig, regionApprox, ...clean } = g;
    byId.set(g.id, clean); govN++;
  }
  const items = [...byId.values()].sort((a, b) => (b.published || "").localeCompare(a.published || "")).slice(0, MAX_ITEMS);
  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), source: "RSO (komunikaty.tvp.pl), RCB (gov.pl)", telegram: { ...Object.fromEntries(Object.entries(TG_CHANNELS).filter(([, c]) => /^@[A-Za-z0-9_]{5,32}$/.test(c)).map(([id, c]) => [id, "https://t.me/" + c.slice(1)])), ...PRIVATE_LINKS }, items }, null, 1));
  console.log(`Zapisano ${items.length} komunikatów (w tym Alertów RCB z gov.pl: ${govN}; nowych w pobraniu RSO: ${fresh.filter((a) => !(previous.items || []).some((p) => p.id === a.id)).length}).`);

  // Telegram: tylko nowe, tylko ważne wg wagi (czerwone i żółte + odwołania zagrożeń), tylko z ostatnich 6 godzin
  // (żeby po pierwszym uruchomieniu nie zalać kanałów).
  const isFirstRun = !Object.keys(state.sent).length;
  const recent = Date.now() - 6 * 36e5;
  const toSend = process.env.TELEGRAM_POLICY === "legacy"
    ? fresh.filter((a) => !state.sent[a.id] && (TG_TYPES.has(a.type) || a.alarm) && (!a.published || new Date(a.published).getTime() >= recent)).map((a) => ({ a, level: a.alarm ? "danger" : "important" }))
    : selectForTelegram(fresh, state);
  for (const a of fresh) if (!state.sent[a.id]) state.sent[a.id] = Date.now();
  if (!TG_TOKEN) { if (toSend.length) console.log(`Telegram wyłączony (brak TELEGRAM_BOT_TOKEN). Do wysłania byłoby: ${toSend.length}.`); }
  else if (isFirstRun && !process.env.TELEGRAM_SEND_ON_FIRST_RUN) console.log("Pierwsze uruchomienie: zapamiętuję komunikaty bez wysyłania (ustaw TELEGRAM_SEND_ON_FIRST_RUN=1, aby wysłać).");
  else for (const { a, level } of toSend) {
    const ch = a.voivodeship === "all" ? Object.values(TG_CHANNELS) : [TG_CHANNELS[a.voivodeship]].filter(Boolean);
    // Zapamiętujemy też ostrzeżenie „atak na Ukrainie – sytuacja monitorowana”, żeby po nim poszło zakończenie ataku.
    if (level === "danger" || a.kind === "monitoring") state.danger[a.voivodeship] = Date.now();
    for (const c of ch) { try { await sendTelegram(c, tgText(a, level, { appUrl: APP_URL }), waAlert(a, level)); await new Promise((r) => setTimeout(r, 1100)); } catch (e) { console.error("Telegram:", e.message); } }
  }
  for (const [k, t] of Object.entries(state.danger)) if (Date.now() - t > 48 * 36e5) delete state.danger[k];
  const keep = Date.now() - 14 * 864e5;
  for (const [k, t] of Object.entries(state.sent)) if (t < keep) delete state.sent[k];
  await writeFile(STATE, JSON.stringify(state));
}
main().catch((e) => { console.error(e); process.exit(1); });
