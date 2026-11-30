// Hər alt qrupda neçə üzv var (adlar yox, yalnız say). Komanda səhifəsi üçün.
import { db, adminReady } from "@/lib/server/admin";
import { groupIds } from "@/lib/subgroups";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!adminReady()) return Response.json({ counts: {} });
  try {
    const s = await db().collection("roster").select("groups").get();
    const counts: Record<string, number> = {};
    for (const d of s.docs) for (const g of groupIds(String(d.get("groups") || ""))) counts[g] = (counts[g] || 0) + 1;
    return Response.json({ counts }, { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } });
  } catch { return Response.json({ counts: {} }); }
}
