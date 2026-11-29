// Saytdakı "Fürsətlər" səhifəsi üçün açıq fürsətlər (CDN-də 10 dəqiqə keşlənir).
import { publicOpps } from "@/lib/server/opps";
import { adminReady } from "@/lib/server/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!adminReady()) return Response.json({ items: [] });
  try {
    return Response.json({ items: await publicOpps() }, { headers: { "Cache-Control": "public, s-maxage=600, stale-while-revalidate=3600" } });
  } catch (e) {
    console.error("opps", e);
    return Response.json({ items: [], error: true }, { headers: { "Cache-Control": "no-store" } });
  }
}
