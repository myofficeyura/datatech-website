// Server tərəfi Firebase (Admin SDK). Avtomatik data toplama yalnız serverdə işləyir:
// bot, Google Sheets skripti və gündəlik cron bura yazır. `auto_*` kolleksiyaları Firestore qaydalarında
// yoxdur, yəni brauzerdən heç kim (admin də) birbaşa oxuya bilmir; admin paneli onları /api/auto/* ilə alır.
import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { verifyIdToken } from "@/lib/server/idtoken";

export class SetupError extends Error {
  constructor(msg = "FIREBASE_SERVICE_ACCOUNT Vercel-də yoxdur") { super(msg); }
}

let app: App | null = null;
let store: Firestore | null = null;

/** FIREBASE_SERVICE_ACCOUNT: Firebase Console → Project settings → Service accounts → "Generate new private key" faylının mətni (JSON və ya base64). */
function adminApp(): App | null {
  if (app) return app;
  if (getApps().length) return (app = getApps()[0]);
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT || "").trim();
  if (raw) {
    const json = JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8"));
    if (typeof json.private_key === "string") json.private_key = json.private_key.replace(/\\n/g, "\n");
    return (app = initializeApp({ credential: cert(json), projectId: json.project_id || projectId }));
  }
  // Yerli test: Firestore emulyatoru.
  if (process.env.FIRESTORE_EMULATOR_HOST && projectId) return (app = initializeApp({ projectId }));
  return null;
}

export function adminReady(): boolean {
  try { return Boolean(adminApp()); } catch { return false; }
}

export function db(): Firestore {
  if (store) return store;
  const a = adminApp(); if (!a) throw new SetupError();
  store = getFirestore(a);
  store.settings({ ignoreUndefinedProperties: true });
  return store;
}

const ADMIN_EMAILS = (process.env.NEXT_PUBLIC_ADMIN_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

/** Admin panelindən gələn sorğu: Firebase ID token yoxlanır, e-poçt `admins/{email}` sənədində və ya NEXT_PUBLIC_ADMIN_EMAILS-də olmalıdır. */
export async function requireAdmin(req: Request): Promise<string> {
  const a = adminApp(); if (!a) throw new SetupError();
  if (process.env.FIRESTORE_EMULATOR_HOST && process.env.DT_TEST_ADMIN === "1" && req.headers.get("x-test-admin")) return "test@admin";
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) throw new AuthError();
  const t = await verifyIdToken(token, String(a.options.projectId || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || ""));
  const email = String(t?.email || "");
  if (!t || !email || t.email_verified !== true) throw new AuthError();
  if (ADMIN_EMAILS.includes(email.toLowerCase())) return email.toLowerCase();
  const doc = await db().collection("admins").doc(email).get();
  if (doc.exists) return email.toLowerCase();
  throw new AuthError();
}
export class AuthError extends Error { constructor() { super("icazə yoxdur"); } }

/** API cavabı üçün xətaları vahid formata salır. */
export function fail(e: unknown) {
  if (e instanceof SetupError) return Response.json({ ok: false, setup: false, error: e.message }, { status: 503 });
  if (e instanceof AuthError) return Response.json({ ok: false, error: "icazə yoxdur" }, { status: 401 });
  console.error("auto api", e);
  return Response.json({ ok: false, error: String((e as Error)?.message || e).slice(0, 300) }, { status: 500 });
}
