// Üzv öz hesabını silir: profil sənədləri (users, members) serverdə silinir, Firebase Auth hesabını brauzer özü silir.
// Reytinq tarixçəsi (imports, scores) e-poçta bağlıdır və toxunulmur: data heç vaxt itmir.
import { db, adminReady } from "@/lib/server/admin";
import { verifyIdToken } from "@/lib/server/idtoken";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!adminReady()) return Response.json({ error: "Server hazır deyil" }, { status: 503 });
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "";
  const t = token ? await verifyIdToken(token, projectId) : null;
  if (!t) return Response.json({ error: "Giriş etibarsızdır. Yenidən daxil ol." }, { status: 401 });
  const d = db(); const uid = t.sub;
  const regs = await d.collection("registrations").where("uid", "==", uid).get();
  const b = d.batch();
  b.delete(d.doc(`users/${uid}`)); b.delete(d.doc(`members/${uid}`));
  regs.docs.forEach((r) => b.delete(r.ref));
  await b.commit();
  return Response.json({ ok: true });
}
