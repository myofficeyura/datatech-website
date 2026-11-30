// Sayt özü Google Sheets-dən üzv formasını oxuyur (Apps Script-dən asılı olmadan).
// Şərt: cədvəl Firebase service account e-poçtu ilə "Viewer" kimi paylaşılmalıdır.
import { JWT } from "google-auth-library";
import { ingestSheets } from "./ingest";

export const MEMBER_SHEET_ID = process.env.MEMBER_SHEET_ID || "1O7QbsJMh2B7xIFW06Q0hnWCUBLy_AzZKATTxwOFQ5mI";
const TAB = "Form Responses 1";

function creds() {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT || "").trim();
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT yoxdur");
  const j = JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8"));
  return { email: String(j.client_email), key: String(j.private_key).replace(/\\n/g, "\n") };
}

export function serviceEmail(): string { try { return creds().email; } catch { return ""; } }

export async function pullMemberSheet() {
  const c = creds();
  const jwt = new JWT({ email: c.email, key: c.key, scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"] });
  const { token } = await jwt.getAccessToken();
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${MEMBER_SHEET_ID}/values/${encodeURIComponent(TAB)}?valueRenderOption=FORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (!r.ok) {
    const t = await r.text();
    if (r.status === 403 || r.status === 404) throw new Error(`Cədvələ giriş yoxdur. Cədvəli ${c.email} ilə "Viewer" kimi paylaş.`);
    throw new Error(`Sheets ${r.status}: ${t.slice(0, 200)}`);
  }
  const d = (await r.json()) as { values?: string[][] };
  const v = d.values || [];
  if (v.length < 1) return { added: 0, updated: 0, rows: 0 };
  const rows = v.slice(1).filter((x) => x.some((c) => c !== ""));
  return ingestSheets([{ type: "rows", kind: "members", sheet: TAB, headers: v[0], rows, full: true }]);
}
