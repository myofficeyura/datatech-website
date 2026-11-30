// Üzvün öz alt qrupları: üzv formasındakı (Google Sheets → roster) cavabdan götürülür.
import { db, adminReady } from "@/lib/server/admin";
import { verifyIdToken } from "@/lib/server/idtoken";
import { groupIds } from "@/lib/subgroups";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!adminReady()) return Response.json({ groups: [], inForm: false });
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const t = token ? await verifyIdToken(token, process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "") : null;
  if (!t?.email) return Response.json({ error: "Giriş etibarsızdır" }, { status: 401 });
  const snap = await db().doc(`roster/${t.email.toLowerCase()}`).get();
  const groups = groupIds(String(snap.get("groups") || ""));
  return Response.json({ groups, inForm: snap.exists });
}
