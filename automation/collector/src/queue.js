// Göndərmə növbəsi: hadisələr diskdə saxlanır (data/queue-*.json), internet və ya sayt əlçatmaz olanda itmir,
// bağlantı bərpa olunanda hamısı göndərilir.
import fs from "node:fs";

export function makeQueue({ site, source, key, file, log }) {
  let items = [];
  try { items = JSON.parse(fs.readFileSync(file, "utf8")); if (!Array.isArray(items)) items = []; } catch { items = []; }
  if (items.length) log(`[${source}] növbədə ${items.length} göndərilməmiş qeyd var, göndərilir…`);
  let saveTimer = null, stopped = false, sent = 0, lastOkAt = 0, lastError = "";
  const save = () => { try { fs.writeFileSync(file, JSON.stringify(items)); } catch (e) { log(`[${source}] növbə yazılmadı: ${e.message}`); } };
  const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 400); };

  function push(ev) {
    items.push(ev);
    if (items.length > 100000) items.splice(0, items.length - 100000);
    saveSoon();
  }

  async function sendOnce() {
    if (!items.length) return 3000;
    const batch = items.slice(0, 250);
    try {
      const r = await fetch(`${site}/api/ingest`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ source, key, events: batch }), signal: AbortSignal.timeout(45000),
      });
      if (r.status === 401) { lastError = "açar səhvdir"; log(`[${source}] Açar səhvdir. Saytda Qoşulmalar bölməsindən yeni açarı .env faylına yaz.`); return 120000; }
      if (r.status === 503) { lastError = "sayt hələ qurulmayıb"; log(`[${source}] Saytda FIREBASE_SERVICE_ACCOUNT qurulmayıb, sonra yenidən cəhd edirəm.`); return 300000; }
      if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`);
      items.splice(0, batch.length); saveSoon(); sent += batch.length; lastOkAt = Date.now(); lastError = "";
      return items.length ? 300 : 3000;
    } catch (e) {
      lastError = e.message; log(`[${source}] göndərilmədi (${e.message}), sonra yenidən.`);
      return 30000;
    }
  }

  (async function loop() {
    while (!stopped) { const wait = await sendOnce(); await new Promise((res) => setTimeout(res, wait)); }
  })();

  return {
    push,
    size: () => items.length,
    stats: () => ({ queued: items.length, sent, lastOkAt, lastError }),
    flushNow: sendOnce,
    stop: () => { stopped = true; save(); },
  };
}
