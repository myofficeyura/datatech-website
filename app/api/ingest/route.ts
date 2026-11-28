// Mərkəzi qəbul nöqtəsi: Google Sheets skripti, WhatsApp/Discord kollektoru bura yazır.
// Sorğu: POST { source: "sheets" | "whatsapp" | "discord", key: "<qoşulma açarı>", events: [...] }
// Açarlar admin panelində: İcmal → Qoşulmalar. Açar səhvdirsə 401.
import { after } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import type { InEvent, InGroup, InMembers, InMsg } from "@/lib/auto";
import { baku } from "@/lib/auto";
import { db, fail } from "@/lib/server/admin";
import { checkKey } from "@/lib/server/keys";
import { heartbeat, ingestGroup, ingestMembers, ingestMessages, ingestSheets } from "@/lib/server/ingest";
import { rebuildChatScore } from "@/lib/server/rebuild";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null) as { source?: string; key?: string; events?: InEvent[] } | null;
    const source = String(body?.source || "");
    const key = String(body?.key || req.headers.get("x-datatech-key") || "");
    if (!(await checkKey(source, key))) return Response.json({ ok: false, error: "açar səhvdir" }, { status: 401 });
    const events = Array.isArray(body?.events) ? body!.events.slice(0, 1000) : [];
    const out: Record<string, unknown> = { ok: true };

    if (source === "sheets") {
      out.sheets = await ingestSheets(events as Parameters<typeof ingestSheets>[0]);
    } else if (source === "whatsapp" || source === "discord") {
      const msgs = events.filter((e) => e?.type === "msg") as InMsg[];
      if (msgs.length) out.messages = await ingestMessages(source, msgs, "bot");
      for (const e of events) {
        if (e?.type === "members") ((out.members ||= []) as unknown[]).push(await ingestMembers(source, e as InMembers));
        else if (e?.type === "group") out.group = await ingestGroup(source, e as InGroup);
        else if (e?.type === "heartbeat") await heartbeat(source, (e as { info?: Record<string, unknown> }).info);
      }
      // Reytinq siqnallarını ən çox 10 dəqiqədən bir yeniləyirik (cavabı gecikdirmədən).
      if (source === "whatsapp" && msgs.length) after(async () => {
        const ref = db().doc("auto_status/whatsapp");
        const last = (await ref.get()).get("rebuiltAt")?.toMillis?.() || 0;
        if (Date.now() - last < 10 * 6e4) return;
        await ref.set({ rebuiltAt: FieldValue.serverTimestamp() }, { merge: true });
        await rebuildChatScore(baku(Date.now()).day.slice(0, 7)).catch((e) => console.error("rebuild", e));
      });
    } else return Response.json({ ok: false, error: "naməlum mənbə" }, { status: 400 });
    return Response.json(out);
  } catch (e) { return fail(e); }
}

export async function GET() {
  return Response.json({ ok: true, info: "DataTech qəbul nöqtəsi. POST { source, key, events }" });
}
