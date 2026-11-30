// Qoşulmalar (yalnız admin): açarlar, sosial şəbəkə tokenləri, əl ilə işə salma, köhnə WhatsApp ixracı.
import { createHash, randomBytes } from "crypto";
import { baku, type InMsg } from "@/lib/auto";
import { SYSTEM_MSG } from "@/lib/score";
import { adminReady, db, fail, requireAdmin } from "@/lib/server/admin";
import { aiReady, analyseChat } from "@/lib/server/ai";
import { runDaily } from "@/lib/server/daily";
import { ingestMessages } from "@/lib/server/ingest";
import { pullMemberSheet, serviceEmail } from "@/lib/server/sheetPull";
import { getKeys, KEY_SOURCES, rotateKey, type KeySource } from "@/lib/server/keys";
import { rebuildChatScore } from "@/lib/server/rebuild";
import { fetchInstagram, fetchTiktok, saveSocialConfig, socialConfig, socialError, TIKTOK_SCOPES, tiktokRedirect } from "@/lib/server/social";

export const runtime = "nodejs";
export const maxDuration = 300;

const MEDIA = /(media omitted|<media|image omitted|video omitted|sticker omitted|audio omitted|document omitted|gif omitted|buraxıldı>|şəkil buraxıldı)/i;
const DELETED = /(bu mesaj silindi|this message was deleted|you deleted this message|mesajı sildiniz)/i;

export async function GET(req: Request) {
  try {
    if (!adminReady()) return Response.json({ ok: false, setup: false });
    await requireAdmin(req);
    const keys = await getKeys(true);
    const cfg = await socialConfig();
    return Response.json({
      ok: true, setup: true, keys, serviceEmail: serviceEmail(), ai: aiReady(), cron: Boolean(process.env.CRON_SECRET),
      social: {
        instagram: { connected: Boolean(cfg.instagram?.token), tokenAt: cfg.instagram?.tokenAt || null, fb: Boolean(cfg.instagram?.fbUserId) },
        tiktok: { app: Boolean(cfg.tiktok?.clientKey), connected: Boolean(cfg.tiktok?.refreshToken), redirect: tiktokRedirect(new URL(req.url).origin) },
      },
    });
  } catch (e) { return fail(e); }
}

export async function POST(req: Request) {
  try {
    await requireAdmin(req);
    const b = await req.json().catch(() => ({})) as Record<string, unknown>;
    const action = String(b.action || "");
    const origin = new URL(req.url).origin;
    switch (action) {
      case "rotate": {
        const s = String(b.source) as KeySource; if (!KEY_SOURCES.includes(s)) throw new Error("mənbə səhvdir");
        return Response.json({ ok: true, key: await rotateKey(s) });
      }
      case "instagram": {
        const token = String(b.token || "").trim(); if (token.length < 20) throw new Error("Token çox qısadır");
        await saveSocialConfig({ instagram: { token, tokenAt: Date.now(), fbUserId: String(b.fbUserId || "").trim() || undefined } });
        try { return Response.json({ ok: true, result: await fetchInstagram() }); } catch (e) { await socialError("instagram", e); throw e; }
      }
      case "tiktok_app": {
        const clientKey = String(b.clientKey || "").trim(), clientSecret = String(b.clientSecret || "").trim();
        const cur = (await socialConfig()).tiktok;
        if (!clientKey && !cur?.clientKey) throw new Error("Client key lazımdır");
        const state = randomBytes(16).toString("hex");
        await saveSocialConfig({ tiktok: { ...(clientKey ? { clientKey } : {}), ...(clientSecret ? { clientSecret } : {}), state } });
        const key = clientKey || cur!.clientKey!;
        const url = `https://www.tiktok.com/v2/auth/authorize/?client_key=${encodeURIComponent(key)}&scope=${TIKTOK_SCOPES}&response_type=code&redirect_uri=${encodeURIComponent(tiktokRedirect(origin))}&state=${state}`;
        return Response.json({ ok: true, url });
      }
      case "tiktok_now": return Response.json({ ok: true, result: await fetchTiktok() });
      case "sheets_pull": return Response.json({ ok: true, result: await pullMemberSheet() });
      case "instagram_now": return Response.json({ ok: true, result: await fetchInstagram() });
      case "analyze": {
        const src = b.src === "discord" ? "discord" : "whatsapp"; const days = Math.min(90, Math.max(1, Number(b.days) || 7));
        return Response.json({ ok: true, result: await analyseChat(src, days, "admin") });
      }
      case "rebuild": {
        const month = /^\d{4}-\d{2}$/.test(String(b.month)) ? String(b.month) : baku(Date.now()).day.slice(0, 7);
        return Response.json({ ok: true, result: { whatsapp: await rebuildChatScore(month), discord: await rebuildChatScore(month, "discord") } });
      }
      case "daily": return Response.json({ ok: true, result: await runDaily("admin") });
      case "backfill": {
        // Köhnə WhatsApp ixracı (.txt), brauzerdə oxunub hissə-hissə göndərilir. Yalnız botdan əvvəlki mesajlar əlavə olunur.
        const rows = (Array.isArray(b.messages) ? b.messages : []).slice(0, 1500) as { day: string; time?: string; sender: string; body: string }[];
        const msgs: InMsg[] = [];
        for (const r of rows) {
          const body = String(r.body || "");
          if (!/^\d{4}-\d{2}-\d{2}$/.test(r.day) || !r.sender || DELETED.test(body)) continue;
          const media = MEDIA.test(body);
          if (!media && SYSTEM_MSG.test(body) && body.length < 80) continue;
          const time = /^\d{2}:\d{2}$/.test(r.time || "") ? r.time : "12:00";
          const id = "x" + createHash("sha1").update(`${r.day}|${time}|${r.sender}|${body}`).digest("hex").slice(0, 30);
          const isPhone = /^\+?[\d\s()-]{9,}$/.test(r.sender.trim());
          msgs.push({ type: "msg", id, at: Date.parse(`${r.day}T${time}:00+04:00`), text: media ? "" : body, kind: media ? "media" : "text",
            sender: { id: r.sender, ...(isPhone ? { pn: r.sender.replace(/\D/g, "") } : { name: r.sender }) } });
        }
        const res = await ingestMessages("whatsapp", msgs, "export");
        if (b.last) await rebuildChatScore(String(b.month || baku(Date.now()).day.slice(0, 7))).catch(() => null);
        return Response.json({ ok: true, result: res });
      }
      case "status": return Response.json({ ok: true, doc: (await db().doc(`auto_status/${String(b.src || "cron")}`).get()).data() || null });
      default: throw new Error("naməlum əməliyyat");
    }
  } catch (e) { return fail(e); }
}
