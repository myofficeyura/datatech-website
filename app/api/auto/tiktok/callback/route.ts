// TikTok Login Kit geri dönüşü: kod → token, sonra admin panelinə qayıdır.
import { fail } from "@/lib/server/admin";
import { fetchTiktok, saveSocialConfig, socialConfig, tiktokExchange, tiktokRedirect } from "@/lib/server/social";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const u = new URL(req.url);
  const back = (q: string) => Response.redirect(`${u.origin}/admin?tab=auto&tiktok=${q}`, 302);
  try {
    const cfg = (await socialConfig()).tiktok;
    const code = u.searchParams.get("code"); const state = u.searchParams.get("state");
    if (!code || !cfg?.state || state !== cfg.state || !cfg.clientKey || !cfg.clientSecret) return back("error");
    const t = await tiktokExchange({ client_key: cfg.clientKey, client_secret: cfg.clientSecret, code, grant_type: "authorization_code", redirect_uri: tiktokRedirect(u.origin) });
    await saveSocialConfig({ tiktok: { accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: Date.now() + t.expires_in * 1000, state: "" } });
    await fetchTiktok().catch(() => null);
    return back("ok");
  } catch (e) { console.error("tiktok callback", e); return u.searchParams.get("debug") ? fail(e) : back("error"); }
}
