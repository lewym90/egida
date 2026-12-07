// Testy kopii powiadomień na WhatsApp (wa-mirror.mjs → Goniec).
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { htmlToWhatsApp, targetChats, mirrorToWhatsApp, enabled } from "./wa-mirror.mjs";
import { tgText } from "./tg-policy.mjs";
import { buildEarlyMessage, EarlyState } from "./early-lib.mjs";
import { waAlert, waNews, waNeptun, waEarly, waTime } from "./wa-format.mjs";

let n = 0; const t = async (name, fn) => { await fn(); n++; console.log("  ok " + name); };
const dir = mkdtempSync(path.join(tmpdir(), "wa-"));
writeFileSync(path.join(dir, "channels.json"), JSON.stringify({ lubelskie: { chat: "-1001111111" }, podkarpackie: { chat: "-1002222222" } }));
const env = { EGIDA_BASE: dir, GONIEC_KLUCZ: "gon_X", GONIEC_URL: "http://goniec.test/api/", CHANNELS_FILE: path.join(dir, "channels.json") };
const calls = []; const fake = (status = 200) => async (url, o) => { calls.push({ url, auth: o.headers.authorization, body: JSON.parse(o.body) }); return { ok: status < 300, status, text: async () => '{"ok":false,"blad":"Zły klucz"}' }; };
const quiet = () => {};

await t("HTML z Telegrama → WhatsApp: pogrubienie, kursywa, link jako „tekst: adres”, encje, bez znaczników", () => {
  const s = htmlToWhatsApp('🔴 <b>ZAGROŻENIE</b> · x\n<b>Atak &amp; &lt;test&gt;</b>\n<a href="https://a.pl/?x=1&amp;y=2">Śledź</a>\n<i>nieoficjalne</i>');
  assert.equal(s, "🔴 *ZAGROŻENIE* · x\n*Atak & <test>*\nŚledź: https://a.pl/?x=1&y=2\n_nieoficjalne_");
  assert.equal(htmlToWhatsApp("x <b> spacja </b> y"), "x  *spacja}  y".replace("}", "*"), "znacznik przy samym tekście");
  assert.equal(htmlToWhatsApp("<b>a\nb</b>"), "*a*\n*b*", "pogrubienie wiersz po wierszu");
  assert.equal(htmlToWhatsApp("x".repeat(5000)).length, 4000, "limit Gońca");
});
await t("prawdziwe wiadomości EGIDA (Alert RCB, wczesne ostrzeżenie) bez śladu HTML", () => {
  const rcb = htmlToWhatsApp(tgText({ id: "1", type: "rcb", voivodeship: "lubelskie", title: "Zagrożenie atakiem z powietrza", body: "Pow. zamojski", published: new Date().toISOString(), source: "RCB" }, "danger", { appUrl: "https://lewym90.github.io/egida/" }));
  assert.match(rcb, /^🔴 \*ZAGROŻENIE\*/); assert.match(rcb, /: https:\/\/lewym90\.github\.io\/egida\//); assert.doesNotMatch(rcb, /<\/?[a-z]/i);
  const E = new EarlyState(); E.add({ id: "tg:kpszsu/1", channel: "@kpszsu", date: new Date().toISOString(), text: "Ракета на Ковель" }, Date.now());
  const early = htmlToWhatsApp(buildEarlyMessage("lubelskie", E.snapshot(Date.now()).items, {}));
  assert.match(early, /\*WCZESNE OSTRZEŻENIE · NIEOFICJALNE\*/); assert.doesNotMatch(early, /<\/?[a-z]/i);
});
await t("układ WhatsApp: 1. wiersz = co się dzieje (pogrubione), 2. = rodzaj · źródło · godzina; bez separatorów i reklam", () => {
  const now = Date.parse("2026-12-07T05:30:00Z");
  const n1 = waNews({ title: "Doświetlą przejścia *dla* pieszych", source: "Radio Lublin", date: "2026-12-07T05:23:00Z", region: "lubelskie", kind: "media", url: "https://radio.lublin.pl/x/" }, { now });
  assert.equal(n1, "🔵 *Doświetlą przejścia dla pieszych*\nInformacja · Radio Lublin · 06:23\n\n🔗 https://radio.lublin.pl/x/");
  const r = waAlert({ type: "rcb", voivodeship: "lubelskie", title: "Alert RCB – Zagrożenie atakiem z powietrza", body: "Udaj się do schronienia.", source: "RCB", published: "2026-12-07T05:30:00Z", url: "https://www.gov.pl/web/rcb/a" }, "danger", { now });
  assert.equal(r.split("\n")[0], "🔴 *Zagrożenie atakiem z powietrza*"); assert.equal(r.split("\n")[1], "Zagrożenie · Alert RCB · 06:30");
  assert.match(r, /dzwoń 112/); assert.doesNotMatch(r, /──|Śledź w aplikacji|nieoficjalna aplikacja/);
  const c = waAlert({ type: "rcb", voivodeship: "all", title: "Odwołanie zagrożenia", source: "RCB", published: "2026-12-06T05:30:00Z" }, "cancel", { now });
  assert.equal(c, "✅ *Odwołanie zagrożenia*\nOdwołanie · Alert RCB · cała Polska · 06.12, 06:30", "bez wezwania do działania, data przy starszych");
  const ne = waNeptun([{ t: { type: "missile", locality: "Łuck", headingDeg: 270, speedKmh: 750 }, ap: { level: 50, distKm: 38, etaMin: 3 } }], { now });
  assert.match(ne, /^🟠 \*Obiekt tuż przy granicy, leci w jej stronę\*\nNieoficjalne · NEPTUN · 06:30/); assert.match(ne, /• \*Rakieta\* \(Łuck\): 38 km od granicy, leci na zachód, ok\. 750 km\/h, przy granicy za ok\. 3 min/);
  const e = waEarly([{ at: "2026-12-07T05:29:00Z", oblasts: ["lviv"], weapon: "rakieta", official: true, west: true }], { now });
  assert.match(e, /• 06:29 – obwód lwowski: rakieta, kurs na zachód/); assert.match(e, /To nie jest alarm dla Polski/);
  assert.equal(waTime("bzdura"), "");
});
await t("czaty województwa: z channels.json i z env (TELEGRAM_CHANNELS, TELEGRAM_REGIONS, TELEGRAM_PRIVATE)", () => {
  assert.deepEqual([...targetChats(env)], ["-1001111111"]);
  const e2 = { ...env, TELEGRAM_CHANNELS: '{"lubelskie":"@lub_kanal"}', TELEGRAM_REGIONS: "lubelskie", TELEGRAM_PRIVATE: '{"lubelskie":{"chat":"-1003333333"}}' };
  assert.deepEqual([...targetChats(e2)].sort(), ["-1001111111", "-1003333333", "@egida_lubelskie", "@lub_kanal"].sort());
  assert.deepEqual([...targetChats({ ...env, GONIEC_REGIONY: "lubelskie,podkarpackie" })].sort(), ["-1001111111", "-1002222222"]);
});
await t("kopia tylko dla czatu lubelskiego, z kluczem kanału; inne województwa i czat administratora – nic", async () => {
  calls.length = 0;
  assert.equal(await mirrorToWhatsApp("-1001111111", "<b>A</b>", { env, fetchImpl: fake(), log: quiet }), true);
  assert.equal(await mirrorToWhatsApp("-1002222222", "<b>B</b>", { env, fetchImpl: fake(), log: quiet }), false);
  assert.equal(await mirrorToWhatsApp("123456789", "<b>C</b>", { env, fetchImpl: fake(), log: quiet }), false);
  assert.equal(await mirrorToWhatsApp("-1001111111", "<b>X</b>", { env, fetchImpl: fake(), log: quiet, wa: "🔵 *Gotowa treść*" }), true);
  assert.equal(calls.length, 2); assert.deepEqual(calls[1].body, { tekst: "🔵 *Gotowa treść*" }, "osobna treść WhatsApp ma pierwszeństwo przed HTML"); assert.equal(calls[0].url, "http://goniec.test/api/wyslij"); assert.equal(calls[0].auth, "Bearer gon_X"); assert.deepEqual(calls[0].body, { tekst: "*A*" });
});
await t("wyłączone: brak klucza, WHATSAPP=off albo plik whatsapp.off – bez wysyłki", async () => {
  calls.length = 0;
  assert.equal(await mirrorToWhatsApp("-1001111111", "x", { env: { ...env, GONIEC_KLUCZ: "" }, fetchImpl: fake(), log: quiet }), false);
  assert.equal(await mirrorToWhatsApp("-1001111111", "x", { env: { ...env, WHATSAPP: "off" }, fetchImpl: fake(), log: quiet }), false);
  writeFileSync(path.join(dir, "whatsapp.off"), ""); assert.equal(enabled(env), false);
  assert.equal(await mirrorToWhatsApp("-1001111111", "x", { env, fetchImpl: fake(), log: quiet }), false);
  assert.equal(calls.length, 0);
});
await t("błąd Gońca (zły klucz, brak sieci) nie rzuca – Telegram działa dalej, w logu podpowiedź", async () => {
  const e = { ...env, EGIDA_BASE: mkdtempSync(path.join(tmpdir(), "wa2-")) };
  const logs = [];
  assert.equal(await mirrorToWhatsApp("-1001111111", "x", { env: e, fetchImpl: fake(401), log: (m) => logs.push(m) }), false);
  assert.match(logs.join("\n"), /zły GONIEC_KLUCZ/);
  assert.equal(await mirrorToWhatsApp("-1001111111", "x", { env: e, fetchImpl: async () => { throw new Error("ECONNREFUSED"); }, log: quiet }), false);
});
console.log(`test-wa-mirror: ${n} testów OK`);
