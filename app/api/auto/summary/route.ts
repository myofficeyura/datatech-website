// Admin panelinin "İcmal" bölməsi: bütün avtomatik toplanan data (yalnız admin).
import { fail, requireAdmin } from "@/lib/server/admin";
import { buildSummary } from "@/lib/server/summary";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    return Response.json(await buildSummary(new URL(req.url).searchParams.has("fresh")));
  } catch (e) { return fail(e); }
}
