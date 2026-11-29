// Vercel Cron (vercel.json): hər gün 06:00 (Bakı) yeni fürsətləri AI ilə tapır.
import { fail } from "@/lib/server/admin";
import { refreshOpps } from "@/lib/server/opps";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ ok: false }, { status: 401 });
  try { return Response.json({ ok: true, result: await refreshOpps("cron") }); } catch (e) { return fail(e); }
}
