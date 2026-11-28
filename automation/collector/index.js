// DataTech kollektoru: WhatsApp və Discord-dan datanı avtomatik toplayıb sayta (/api/ingest) göndərir.
// İşə salmaq: "npm start" (və ya Docker: "docker compose up -d"). Ayarlar .env faylında (.env.example-a bax).
import fs from "node:fs";
import path from "node:path";
import { makeQueue } from "./src/queue.js";

const env = process.env;
const SITE = String(env.SITE_URL || "https://datatech-website-nine.vercel.app").replace(/\/+$/, "");
const dataDir = path.resolve(env.DATA_DIR || "./data");
fs.mkdirSync(dataDir, { recursive: true });
const log = (...a) => console.log(new Date().toLocaleString("az-AZ", { timeZone: "Asia/Baku" }), ...a);
process.on("unhandledRejection", (e) => log("xəta:", e?.message || e));

async function test() {
  // Açar və saytı yoxlayır: hər mənbə üçün bir "heartbeat" göndərir.
  for (const [source, key] of [["whatsapp", env.WA_KEY], ["discord", env.DISCORD_KEY]]) {
    if (!key) continue;
    const r = await fetch(`${SITE}/api/ingest`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ source, key, events: [{ type: "heartbeat", info: { test: true } }] }) }).catch((e) => ({ status: 0, text: async () => e.message }));
    log(`[${source}] ${r.status === 200 ? "✓ sayt açarı qəbul etdi" : `✗ ${r.status} ${await r.text()}`}`);
  }
}

if (process.argv.includes("--test")) { await test(); process.exit(0); }

const bots = [];
if (env.WA_KEY) {
  const queue = makeQueue({ site: SITE, source: "whatsapp", key: env.WA_KEY, file: path.join(dataDir, "queue-whatsapp.json"), log });
  const { startWhatsApp } = await import("./src/whatsapp.js");
  const wa = await startWhatsApp({ env, queue, log, dataDir });
  bots.push(["whatsapp", queue, wa]);
}
if (env.DISCORD_KEY && env.DISCORD_TOKEN) {
  const queue = makeQueue({ site: SITE, source: "discord", key: env.DISCORD_KEY, file: path.join(dataDir, "queue-discord.json"), log });
  const { startDiscord } = await import("./src/discord.js");
  const dc = await startDiscord({ env, queue, log }).catch((e) => { log(`[discord] qoşulmadı: ${e.message}`); return null; });
  if (dc) bots.push(["discord", queue, dc]);
}
if (!bots.length) {
  log("Heç bir mənbə qurulmayıb. .env faylına WA_KEY (və/və ya DISCORD_KEY + DISCORD_TOKEN) yaz. Nümunə: .env.example");
  process.exit(1);
}
log(`Kollektor işləyir → ${SITE}`);

// Hər 5 dəqiqədən bir sayta "sağam" siqnalı: admin panelində botun vəziyyəti görünür.
const beat = () => { for (const [, queue, bot] of bots) queue.push({ type: "heartbeat", at: Date.now(), info: { ...bot.info(), queue: queue.size(), version: "1.0.0" } }); };
setTimeout(beat, 15000); setInterval(beat, 5 * 60e3);

for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { log("Dayanır…"); for (const [, q] of bots) q.stop(); process.exit(0); });
