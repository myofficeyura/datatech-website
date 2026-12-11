// Saytdakı "Fürsətlər" səhifəsi üçün açıq fürsətlər: admin panel + Notion-da Təsdiq olanlar (CDN-də 10 saniyə keşlənir ki, Notion-dakı dəyişiklik dərhal görünsün).
import { publicOpps } from "@/lib/server/opps";
import { adminReady } from "@/lib/server/admin";
import { notionReady } from "@/lib/server/notionOpps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!adminReady() && !notionReady()) return Response.json({ items: [] });
  try {
    return Response.json({ items: await publicOpps() }, { headers: { "Cache-Control": "public, s-maxage=10, stale-while-revalidate=10" } });
  } catch (e) {
    console.error("opps", e);
    return Response.json({ items: [], error: true }, { headers: { "Cache-Control": "no-store" } });
  }
}
