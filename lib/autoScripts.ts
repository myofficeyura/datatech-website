// Admin panelində "Qoşulmalar" bölməsinin hazır kodları: açar və sayt ünvanı artıq yazılmış olur, yalnız kopyala-yapışdır.

export function sheetsScript(site: string, key: string) {
  return `// DataTech: Google Sheets → sayt (avtomatik üzv siyahısı)
// 1) Bu cədvəldə: Extensions → Apps Script → hamısını sil, bu kodu yapışdır → Save (💾)
// 2) Yuxarıda funksiya olaraq "setup" seç → Run → Google icazə istəyəcək → Allow
// Bundan sonra hər yeni form cavabı dərhal, qalan dəyişikliklər hər 6 saatdan bir sayta gedir.
const SITE = "${site}";
const KEY = "${key}";

// Hansı vərəqlər göndərilsin. "members" = üzv forması.
// Tədbir iştirakı cədvəli əlavə etmək üçün nümunə (e-poçt/telefon/ad sütunu olmalıdır):
// { sheet: "AI vs İnsan qeydiyyat", kind: "attendance", event: "AI vs İnsan", day: "2026-12-10" },
const SOURCES = [
  { sheet: "Form Responses 1", kind: "members" },
];

function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  const ss = SpreadsheetApp.getActive();
  ScriptApp.newTrigger("onFormSubmitSync").forSpreadsheet(ss).onFormSubmit().create();
  ScriptApp.newTrigger("syncAll").timeBased().everyHours(6).create();
  syncAll();
  Logger.log("Hazırdır: cədvəl sayta göndərildi və avtomatik sinxron quruldu.");
}

function cell_(v) { return v instanceof Date ? v.toISOString() : String(v); }

function read_(src) {
  const sh = SpreadsheetApp.getActive().getSheetByName(src.sheet);
  if (!sh) throw new Error("Vərəq tapılmadı: " + src.sheet);
  const values = sh.getDataRange().getValues();
  const rows = values.slice(1).filter(function (r) { return r.some(function (c) { return c !== ""; }); });
  return { headers: values[0].map(cell_), rows: rows.map(function (r) { return r.map(cell_); }) };
}

function send_(events) {
  const res = UrlFetchApp.fetch(SITE + "/api/ingest", {
    method: "post", contentType: "application/json", muteHttpExceptions: true,
    payload: JSON.stringify({ source: "sheets", key: KEY, events: events }),
  });
  if (res.getResponseCode() !== 200) throw new Error("Sayt cavabı " + res.getResponseCode() + ": " + res.getContentText().slice(0, 300));
  return res.getContentText();
}

function syncAll() {
  SOURCES.forEach(function (src) {
    const d = read_(src);
    for (let i = 0; i < Math.max(1, d.rows.length); i += 400) {
      Logger.log(send_([{ type: "rows", kind: src.kind, sheet: src.sheet, event: src.event || "", day: src.day || "", headers: d.headers, rows: d.rows.slice(i, i + 400), full: true }]));
    }
  });
}

function onFormSubmitSync(e) {
  const sh = e && e.range ? e.range.getSheet() : null;
  const src = SOURCES.filter(function (s) { return sh && s.sheet === sh.getName(); })[0];
  if (!src) return;
  const last = sh.getLastColumn();
  const headers = sh.getRange(1, 1, 1, last).getValues()[0].map(cell_);
  const row = sh.getRange(e.range.getRow(), 1, 1, last).getValues()[0].map(cell_);
  send_([{ type: "rows", kind: src.kind, sheet: src.sheet, event: src.event || "", day: src.day || "", headers: headers, rows: [row] }]);
}
`;
}

export function collectorEnv(site: string, waKey: string, dcKey: string) {
  return `SITE_URL=${site}

# WhatsApp
WA_KEY=${waKey}
WA_GROUP_INVITE=https://chat.whatsapp.com/FFCgMwGEy0oAT9ig6wKWxT
WA_AUTO_JOIN=0
WA_PAIR_PHONE=

# Discord (server açılanda doldur)
DISCORD_KEY=${dcKey}
DISCORD_TOKEN=
DISCORD_GUILD_ID=
`;
}

export const REPO = "https://github.com/myofficeyura/datatech-website";
export const REPO_ZIP = `${REPO}/archive/refs/heads/main.zip`;
export const COLLECTOR_DIR = `${REPO}/tree/main/automation/collector`;
