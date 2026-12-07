// EGIDA → WhatsApp przez Gońca (bot WhatsApp właściciela, repozytorium lewym90/goniec, ten sam serwer).
// Każda wiadomość, która POSZŁA na kanał Telegram wybranego województwa (domyślnie lubelskie), idzie też – w tej samej treści –
// do grupy WhatsApp kanału Gońca. Obejmuje wszystko, co trafia na ten kanał Telegram: Alerty RCB i komunikaty RSO (poll.mjs,
// rcb-watch.mjs), NEPTUN i wczesne ostrzeżenie (neptun-watch.mjs) oraz wiadomości (tg-news.mjs).
// Rozpoznanie po czacie: jeśli Telegram dostał wiadomość na czat województwa z GONIEC_REGIONY, wysyłamy kopię. Dzięki temu
// WhatsApp dostaje dokładnie to samo i tyle samo razy co Telegram (kopia tylko po udanej wysyłce na Telegram).
// Środowisko (/opt/egida/env): GONIEC_KLUCZ (klucz kanału z „sudo goniec kanal …”; bez niego nic się nie dzieje),
//   GONIEC_URL (domyślnie publiczny adres Gońca; instalator wpisuje adres lokalny 127.0.0.1), GONIEC_REGIONY (domyślnie lubelskie).
// Wyłącznik: plik /opt/egida/whatsapp.off.  Próba:  node wa-mirror.mjs --test
// Błąd WhatsAppa nigdy nie psuje wysyłki na Telegram (najwyżej wpis w logu). Gdy bot jest offline, Goniec sam kolejkuje (do 48 h).
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = () => process.env.EGIDA_BASE || "/opt/egida";
const URL_DEF = "https://188-68-247-201.sslip.io/goniec-api";
const readJson = (f) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return null; } };
const CHAT_RE = /^-?\d{5,}$/;

/** Czaty Telegram wybranych województw – ze wszystkich miejsc, z których korzystają nadawcy (env, channels.json). */
export function targetChats(env = process.env) {
  const regions = String(env.GONIEC_REGIONY ?? "lubelskie").split(",").map((x) => x.trim()).filter(Boolean);
  const chats = new Set();
  const add = (id, chat) => { if (regions.includes(id) && chat != null && String(chat).trim()) chats.add(String(chat).trim()); };
  try { for (const [id, v] of Object.entries(JSON.parse(env.TELEGRAM_CHANNELS || "{}"))) add(id, typeof v === "object" ? v?.chat : v); } catch { /* */ }
  for (const id of String(env.TELEGRAM_REGIONS || "").split(",").map((x) => x.trim()).filter(Boolean)) add(id, "@" + (env.TELEGRAM_PREFIX || "egida_") + id.replace(/-/g, "_"));
  try { for (const [id, v] of Object.entries(JSON.parse(env.TELEGRAM_PRIVATE || "{}"))) if (CHAT_RE.test(String(v?.chat))) add(id, v.chat); } catch { /* */ }
  const base = env.EGIDA_BASE || "/opt/egida";
  for (const f of new Set([env.CHANNELS_FILE, path.join(base, "channels.json"), path.join(here, "channels.json")].filter(Boolean))) {
    const j = readJson(f);
    if (j && typeof j === "object") for (const [id, v] of Object.entries(j)) if (CHAT_RE.test(String(v?.chat))) add(id, v.chat);
  }
  return chats;
}

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };
const decode = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&([a-z]+|#39);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
// WhatsApp: *pogrubienie*, _kursywa_ działają tylko w obrębie wiersza i bez spacji tuż przy znaczniku – zawijamy każdy wiersz osobno.
const wrap = (inner, mark) => inner.split("\n").map((l) => { const m = /^(\s*)(.*?)(\s*)$/s.exec(l); return m[2] ? `${m[1]}${mark}${m[2]}${mark}${m[3]}` : l; }).join("\n");

/** Treść HTML z Telegrama → tekst WhatsApp (pogrubienia, kursywa, linki jako „tekst: adres”). */
export function htmlToWhatsApp(html) {
  let s = String(html || "");
  s = s.replace(/<a\s[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, u, t) => { const url = decode(u), txt = t.replace(/<[^>]+>/g, "").trim(); return txt && decode(txt) !== url ? `${txt}: ${url}` : url; });
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<(b|strong)>([\s\S]*?)<\/\1>/gi, (_, __, t) => wrap(t.replace(/<[^>]+>/g, ""), "*"));
  s = s.replace(/<(i|em)>([\s\S]*?)<\/\1>/gi, (_, __, t) => wrap(t.replace(/<[^>]+>/g, ""), "_"));
  s = s.replace(/<(s|strike|del)>([\s\S]*?)<\/\1>/gi, (_, __, t) => wrap(t.replace(/<[^>]+>/g, ""), "~"));
  s = s.replace(/<[^>]+>/g, "");
  return decode(s).replace(/\n{3,}/g, "\n\n").trim().slice(0, 4000);
}

export function enabled(env = process.env) {
  return !!(env.GONIEC_KLUCZ && !["0", "off", "false"].includes(String(env.WHATSAPP || "").toLowerCase()) && !existsSync(path.join(env.EGIDA_BASE || BASE(), "whatsapp.off")));
}

/** Wysyła tekst do kanału Gońca. Zwraca true/false, nigdy nie rzuca. */
export async function sendWhatsApp(text, { env = process.env, fetchImpl = fetch, log = console.log } = {}) {
  if (!env.GONIEC_KLUCZ) return false;
  const url = String(env.GONIEC_URL || URL_DEF).replace(/\/$/, "") + "/wyslij";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetchImpl(url, { method: "POST", headers: { authorization: "Bearer " + env.GONIEC_KLUCZ, "content-type": "application/json" }, body: JSON.stringify({ tekst: text }), signal: AbortSignal.timeout(8000) });
      if (r.ok) return true;
      const body = (await r.text().catch(() => "")).slice(0, 160);
      if (r.status === 429 && attempt === 0) { await new Promise((res) => setTimeout(res, 2500)); continue; }
      log(`WhatsApp (Goniec) HTTP ${r.status}: ${body}${r.status === 401 ? " – zły GONIEC_KLUCZ w /opt/egida/env" : ""}`);
      return false;
    } catch (e) {
      if (attempt === 0) { await new Promise((res) => setTimeout(res, 1500)); continue; }
      log(`WhatsApp (Goniec): ${e.message}`);
    }
  }
  return false;
}

/** Wołane PO udanej wysyłce na Telegram: kopia na WhatsApp, jeśli czat należy do wybranego województwa. Nigdy nie rzuca. */
export async function mirrorToWhatsApp(chat, html, opts = {}) {
  const env = opts.env || process.env;
  try {
    if (!enabled(env) || !targetChats(env).has(String(chat))) return false;
    // opts.wa: osobna, czytelna treść dla WhatsAppa (wa-format.mjs); bez niej – przeróbka HTML z Telegrama
    return await sendWhatsApp(opts.wa ? String(opts.wa).slice(0, 4000) : htmlToWhatsApp(html), { ...opts, env });
  } catch (e) { (opts.log || console.log)(`WhatsApp (Goniec): ${e.message}`); return false; }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]) && process.argv.includes("--test")) {
  if (!process.env.GONIEC_KLUCZ) { console.log("Brak GONIEC_KLUCZ w /opt/egida/env – nic nie wysyłam."); process.exit(1); }
  const chats = [...targetChats()];
  console.log(`Województwa: ${process.env.GONIEC_REGIONY || "lubelskie"} · czaty Telegram, z których idą kopie: ${chats.length ? chats.join(", ") : "BRAK (nie znalazłem kanału Telegram tego województwa)"}`);
  if (!enabled()) console.log("Uwaga: kopie są wyłączone (plik /opt/egida/whatsapp.off albo WHATSAPP=off).");
  const ok = await sendWhatsApp(htmlToWhatsApp("✅ <b>EGIDA · test</b>\nOd teraz dostajesz tu te same powiadomienia, które idą na kanał Telegram Twojego województwa: Alerty RCB, NEPTUN, wczesne ostrzeżenie i ważne wiadomości."));
  console.log(ok ? "Wysłano wiadomość próbną – sprawdź grupę na WhatsAppie." : "Nie udało się wysłać (szczegóły wyżej).");
  process.exit(ok ? 0 : 1);
}
