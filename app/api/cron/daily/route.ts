// Vercel Cron (vercel.json): hər gecə. Vercel CRON_SECRET-i "Authorization: Bearer ..." başlığında göndərir.
import { fail } from "@/lib/server/admin";
import { runDaily } from "@/lib/server/daily";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ ok: false }, { status: 401 });
  try { return Response.json({ ok: true, results: await runDaily("cron") }); } catch (e) { return fail(e); }
}
