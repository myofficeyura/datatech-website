// Gündəlik avtomatika (Vercel Cron, hər gecə 00:00 Bakı vaxtı). Admin paneldən "İndi işə sal" ilə də çağırılır.
import { FieldValue } from "firebase-admin/firestore";
import { baku } from "@/lib/auto";
import { db } from "./admin";
import { aiReady, analyseChat } from "./ai";
import { publishRating } from "./rating";
import { rebuildChatScore } from "./rebuild";
import { rollupSite } from "./site";
import { pullMemberSheet } from "./sheetPull";
import { fetchInstagram, fetchTiktok, socialError } from "./social";
import { archiveExpiredOpps } from "./opps";

export async function runDaily(by: string) {
  const results: Record<string, unknown> = {};
  const step = async (name: string, fn: () => Promise<unknown>) => {
    try { results[name] = await fn(); } catch (e) { results[name] = { error: String((e as Error)?.message || e).slice(0, 300) }; if (name === "instagram" || name === "tiktok") await socialError(name, e); }
  };
  const today = baku(Date.now()).day; const month = today.slice(0, 7);
  await step("sheets", () => pullMemberSheet());
  await step("site", () => rollupSite());
  await step("score", async () => {
    const r: Record<string, unknown> = { [month]: await rebuildChatScore(month), [`discord ${month}`]: await rebuildChatScore(month, "discord") };
    // Ayın ilk 3 günü keçən ayı da yeniləyirik (gecikmiş mesajlar üçün).
    if (Number(today.slice(8, 10)) <= 3) { const [y, m] = month.split("-").map(Number); const prev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7); r[prev] = await rebuildChatScore(prev); r[`discord ${prev}`] = await rebuildChatScore(prev, "discord"); }
    return r;
  });
  await step("instagram", () => fetchInstagram());
  await step("tiktok", () => fetchTiktok());
  if (aiReady()) {
    await step("ai_whatsapp", () => analyseChat("whatsapp", 7, by));
    await step("ai_discord", () => analyseChat("discord", 7, by));
  } else results.ai = { skipped: "GEMINI_API_KEY yoxdur" };
  // Saytdakı ictimai reytinq (admin paneldəki ilə eyni alqoritm).
  await step("rating", () => publishRating());
  // Fürsətlər: qeydiyyat tarixi keçənləri arxivə köçürür (admin panel + Notion). AI axtarışı dayandırılıb.
  await step("opps_archive", () => archiveExpiredOpps());
  // Bot uzun müddət susubsa xəbərdarlıq.
  const wa = (await db().doc("auto_status/whatsapp").get()).data();
  const hb = wa?.heartbeatAt?.toMillis?.();
  if (hb && Date.now() - hb > 6 * 36e5) await db().collection("auto_log").add({ at: FieldValue.serverTimestamp(), src: "whatsapp", type: "warning", text: "WhatsApp botu 6 saatdan çoxdur siqnal göndərmir. Kompüter/server işləyirmi?" });
  await db().doc("auto_status/cron").set({ src: "cron", lastAt: FieldValue.serverTimestamp(), by, results: JSON.parse(JSON.stringify(results)) }, { merge: false });
  return results;
}
