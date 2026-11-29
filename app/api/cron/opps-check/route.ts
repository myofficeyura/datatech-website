// Vercel Cron (vercel.json): hər gün 18:00 (Bakı) saytdakı fürsətləri yenidən yoxlayır (bağlanan, sold out, fake → arxiv).
import { fail } from "@/lib/server/admin";
import { recheckOpps } from "@/lib/server/opps";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ ok: false }, { status: 401 });
  try { return Response.json({ ok: true, result: await recheckOpps(60) }); } catch (e) { return fail(e); }
}
