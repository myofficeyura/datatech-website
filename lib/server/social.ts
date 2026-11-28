// Sosial şəbəkələr: gündəlik cron izləyici sayını, son postların bəyənmə/şərhini və şərh yazanları götürür.
// Açarlar admin panelindən daxil edilir və `auto_config/social` sənədində saxlanır (yalnız server oxuyur).
//   Instagram: Business/Creator hesab + Meta tətbiqi → "Instagram API with Instagram Login" uzunmüddətli token (60 gün, avtomatik yenilənir).
//   TikTok: developers.tiktok.com tətbiqi (Login Kit: user.info.basic, user.info.stats, video.list) → admin paneldə "TikTok-u qoş".
//   LinkedIn: şəxsi profil üçün API yoxdur; Company Page + Community Management API təsdiqi lazımdır.
import { FieldValue } from "firebase-admin/firestore";
import { baku } from "@/lib/auto";
import { db } from "./admin";
import { writeSocialSignals } from "./rebuild";

const IG_VER = process.env.IG_GRAPH_VERSION || "v23.0";
type Cfg = { instagram?: { token?: string; tokenAt?: number; fbUserId?: string }; tiktok?: { clientKey?: string; clientSecret?: string; refreshToken?: string; accessToken?: string; expiresAt?: number; state?: string } };

export async function socialConfig(): Promise<Cfg> { return ((await db().doc("auto_config/social").get()).data() || {}) as Cfg; }
export async function saveSocialConfig(patch: Cfg) { await db().doc("auto_config/social").set(patch, { merge: true }); }

async function getJson(url: string, init?: RequestInit) {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error?.code && j.error.code !== "ok") throw new Error(`${r.status} ${JSON.stringify(j.error?.message || j.error || j).slice(0, 200)}`);
  return j;
}

async function saveSnapshot(platform: string, snap: Record<string, unknown>, items: Record<string, unknown>[]) {
  const d = db(); const day = baku(Date.now()).day; const b = d.batch();
  b.set(d.doc(`auto_social/${platform}_${day}`), { platform, day, ...snap, at: FieldValue.serverTimestamp() }, { merge: true });
  for (const it of items.slice(0, 50)) b.set(d.doc(`auto_social_items/${platform}_${it.id}`), { platform, ...it, seenAt: FieldValue.serverTimestamp() }, { merge: true });
  b.set(d.doc(`auto_status/${platform}`), { src: platform, lastAt: FieldValue.serverTimestamp(), last: snap, error: null }, { merge: true });
  await b.commit();
}

/** Facebook tokenindən Instagram Business hesabının ID-sini tapır (debug_token → /me/accounts → /me). */
async function findIgUserId(token: string): Promise<string | null> {
  const q = `access_token=${encodeURIComponent(token)}`, fb = `https://graph.facebook.com/${IG_VER}`;
  try {
    const d = await getJson(`${fb}/debug_token?input_token=${encodeURIComponent(token)}&${q}`);
    for (const g of d.data?.granular_scopes || []) if (String(g.scope).startsWith("instagram") && g.target_ids?.[0]) return String(g.target_ids[0]);
  } catch (e) { console.error("ig debug_token", e); }
  try {
    const a = await getJson(`${fb}/me/accounts?fields=instagram_business_account&limit=50&${q}`);
    for (const p of a.data || []) if (p.instagram_business_account?.id) return String(p.instagram_business_account.id);
  } catch (e) { console.error("ig me/accounts", e); }
  try {
    const m = await getJson(`${fb}/me?fields=id,username&${q}`);
    if (m.username && m.id) return String(m.id);
  } catch (e) { console.error("ig me", e); }
  return null;
}

export async function fetchInstagram() {
  const cfg = (await socialConfig()).instagram;
  if (!cfg?.token) return { skipped: "token yoxdur" };
  let token = cfg.token;
  // "EA…" tokenləri Facebook Graph tokenidir (Unified login / system user). Onlar graph.instagram.com-da işləmir.
  const fbToken = /^EA/.test(token);
  if (fbToken && !cfg.fbUserId) {
    const id = await findIgUserId(token);
    if (!id) throw new Error("Facebook tokeni üçün Instagram hesab ID-si tapılmadı. 'Köhnə üsul' bölməsinə ID-ni (1784… ilə başlayır) yaz.");
    cfg.fbUserId = id; await saveSocialConfig({ instagram: { fbUserId: id } });
  }
  const fbMode = Boolean(cfg.fbUserId);
  // Instagram Login tokeni 60 gün yaşayır; 20 gündən köhnədirsə yeniləyirik.
  if (!fbMode && (!cfg.tokenAt || Date.now() - cfg.tokenAt > 20 * 864e5)) {
    try {
      const r = await getJson(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`);
      if (r.access_token) { token = r.access_token; await saveSocialConfig({ instagram: { token, tokenAt: Date.now() } }); }
    } catch (e) { console.error("ig refresh", e); }
  }
  const base = fbMode ? `https://graph.facebook.com/${IG_VER}/${cfg.fbUserId}` : `https://graph.instagram.com/${IG_VER}/me`;
  const host = fbMode ? `https://graph.facebook.com/${IG_VER}` : `https://graph.instagram.com/${IG_VER}`;
  const q = `access_token=${encodeURIComponent(token)}`;
  const me = await getJson(`${base}?fields=username,followers_count,follows_count,media_count&${q}`);
  const media = await getJson(`${base}/media?fields=id,caption,media_type,timestamp,like_count,comments_count,permalink&limit=25&${q}`);
  const items = (media.data || []).map((m: Record<string, string | number>) => ({
    id: String(m.id), caption: String(m.caption || "").slice(0, 140), type: m.media_type, day: String(m.timestamp || "").slice(0, 10),
    likes: Number(m.like_count || 0), comments: Number(m.comments_count || 0), url: m.permalink || "",
  }));
  // Son 35 günün postlarındakı şərhlər: kim şərh yazıb → reytinq.
  const recent = items.filter((m: { day: string; comments: number }) => m.comments > 0 && Date.now() - Date.parse(m.day) < 35 * 864e5).slice(0, 12);
  const byUserDay = new Map<string, { user: string; day: string; kind: string; n: number }>();
  for (const m of recent) {
    try {
      const c = await getJson(`${host}/${m.id}/comments?fields=id,username,timestamp&limit=50&${q}`);
      for (const x of c.data || []) {
        if (!x.username || String(x.username).toLowerCase() === String(me.username || "").toLowerCase()) continue;
        const day = baku(Date.parse(x.timestamp) || Date.now()).day; const k = `${x.username}|${day}`;
        const o = byUserDay.get(k) || { user: String(x.username), day, kind: "comment", n: 0 }; o.n++; byUserDay.set(k, o);
      }
    } catch (e) { console.error("ig comments", m.id, e); }
  }
  const snap = { username: me.username || "", followers: Number(me.followers_count || 0), following: Number(me.follows_count || 0), posts: Number(me.media_count || 0),
    likes: items.reduce((s: number, m: { likes: number }) => s + m.likes, 0), comments: items.reduce((s: number, m: { comments: number }) => s + m.comments, 0), commenters: new Set([...byUserDay.values()].map((x) => x.user)).size };
  await saveSnapshot("instagram", snap, items);
  const month = baku(Date.now()).day.slice(0, 7);
  const sig = await writeSocialSignals("instagram", month, [...byUserDay.values()]);
  return { ...snap, signals: sig.signals };
}

/* ------------------------------- TikTok ------------------------------- */
export const TIKTOK_SCOPES = "user.info.basic,user.info.stats,video.list";
export const tiktokRedirect = (origin: string) => `${origin}/api/auto/tiktok/callback`;

export async function tiktokExchange(params: Record<string, string>) {
  const r = await getJson("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(params).toString(),
  });
  if (!r.access_token) throw new Error("TikTok token alınmadı: " + JSON.stringify(r).slice(0, 200));
  return r as { access_token: string; expires_in: number; refresh_token: string; open_id: string };
}

export async function fetchTiktok() {
  const cfg = (await socialConfig()).tiktok;
  if (!cfg?.clientKey || !cfg.clientSecret || !cfg.refreshToken) return { skipped: "TikTok qoşulmayıb" };
  let access = cfg.accessToken || "";
  if (!access || !cfg.expiresAt || Date.now() > cfg.expiresAt - 6e5) {
    const t = await tiktokExchange({ client_key: cfg.clientKey, client_secret: cfg.clientSecret, grant_type: "refresh_token", refresh_token: cfg.refreshToken });
    access = t.access_token;
    await saveSocialConfig({ tiktok: { accessToken: t.access_token, refreshToken: t.refresh_token || cfg.refreshToken, expiresAt: Date.now() + t.expires_in * 1000 } });
  }
  const auth = { Authorization: `Bearer ${access}` };
  const u = await getJson("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,follower_count,following_count,likes_count,video_count", { headers: auth });
  const user = u.data?.user || {};
  let items: Record<string, unknown>[] = [];
  try {
    const v = await getJson("https://open.tiktokapis.com/v2/video/list/?fields=id,title,video_description,create_time,view_count,like_count,comment_count,share_count,share_url", {
      method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ max_count: 20 }),
    });
    items = (v.data?.videos || []).map((x: Record<string, string | number>) => ({
      id: String(x.id), caption: String(x.title || x.video_description || "").slice(0, 140), day: baku(Number(x.create_time) * 1000).day,
      views: Number(x.view_count || 0), likes: Number(x.like_count || 0), comments: Number(x.comment_count || 0), shares: Number(x.share_count || 0), url: x.share_url || "",
    }));
  } catch (e) { console.error("tiktok videos", e); }
  const snap = { username: user.display_name || "", followers: Number(user.follower_count || 0), following: Number(user.following_count || 0),
    likesTotal: Number(user.likes_count || 0), posts: Number(user.video_count || 0),
    views: items.reduce((s, m) => s + Number(m.views || 0), 0), likes: items.reduce((s, m) => s + Number(m.likes || 0), 0), comments: items.reduce((s, m) => s + Number(m.comments || 0), 0) };
  await saveSnapshot("tiktok", snap, items);
  return snap;
}

export async function socialError(platform: string, e: unknown) {
  await db().doc(`auto_status/${platform}`).set({ src: platform, error: String((e as Error)?.message || e).slice(0, 300), errorAt: FieldValue.serverTimestamp() }, { merge: true });
}
