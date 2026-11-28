// Firebase ID tokenini yoxlayır (firebase-admin/auth olmadan: onun asılılığı jose Vercel-in Node mühitində yüklənmir).
// Qaydalar Firebase sənədindəki kimidir: RS256 imza Google-un açıq sertifikatları ilə, aud/iss = layihə, exp/iat/auth_time.
import { createVerify, X509Certificate } from "node:crypto";

const CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
let cache: { until: number; certs: Record<string, string> } | null = null;

async function certs(force = false): Promise<Record<string, string>> {
  if (!force && cache && Date.now() < cache.until) return cache.certs;
  const r = await fetch(CERTS_URL, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`sertifikatlar alınmadı (${r.status})`);
  const age = Number(/max-age=(\d+)/.exec(r.headers.get("cache-control") || "")?.[1] || 3600);
  cache = { until: Date.now() + Math.min(age, 6 * 3600) * 1000, certs: await r.json() };
  return cache.certs;
}

const part = (s: string) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

export type IdToken = { sub: string; email?: string; email_verified?: boolean; [k: string]: unknown };

/** Etibarlıdırsa tokenin məzmununu, deyilsə null qaytarır. */
export async function verifyIdToken(token: string, projectId: string): Promise<IdToken | null> {
  try {
    const [h, p, s] = token.split(".");
    if (!h || !p || !s || !projectId) return null;
    const header = JSON.parse(part(h).toString("utf8"));
    const claims = JSON.parse(part(p).toString("utf8")) as IdToken & { aud?: string; iss?: string; exp?: number; iat?: number; auth_time?: number };
    if (header.alg !== "RS256" || typeof header.kid !== "string") return null;
    let pem = (await certs())[header.kid];
    if (!pem) pem = (await certs(true))[header.kid];
    if (!pem) return null;
    const ok = createVerify("RSA-SHA256").update(`${h}.${p}`).verify(new X509Certificate(pem).publicKey, part(s));
    if (!ok) return null;
    const now = Math.floor(Date.now() / 1000), skew = 60;
    if (claims.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 128) return null;
    if (!(Number(claims.exp) > now - skew) || !(Number(claims.iat) <= now + skew)) return null;
    if (claims.auth_time != null && !(Number(claims.auth_time) <= now + skew)) return null;
    return claims;
  } catch {
    return null;
  }
}
