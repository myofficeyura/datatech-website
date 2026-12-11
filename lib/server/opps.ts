// Fürsətlər: yarış, hakaton, təlim, təcrübə (internship), könüllülük, təqaüd.
// Gemini hər gün Google Search ilə açıq fürsətləri tapır, linkləri yoxlanır və `auto_opps`-a yazılır.
// Admin əl ilə də əlavə edə, düzəldə və gizlədə bilər. Qeydiyyatı bitənlər silinmir, "expired" (arxiv) olur.
import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { baku } from "@/lib/auto";
import { adminReady, db } from "./admin";
import { archiveExpiredNotion, notionOpps } from "./notionOpps";
import { aiReady } from "./ai";

export const OPP_TYPES = ["yarış", "hakaton", "təlim", "təcrübə", "könüllülük", "təqaüd", "tədbir"] as const;
export type OppType = (typeof OPP_TYPES)[number];
export type Opp = {
  id: string; title: string; org: string; type: OppType; deadline: string; link: string; desc: string;
  place: string; online: boolean; image?: string; apply?: string; status: "live" | "pending" | "hidden" | "expired"; source: "ai" | "admin";
};

const MODELS = [...new Set([process.env.GEMINI_SEARCH_MODEL, "gemini-flash-latest", "gemini-3.8-flash", "gemini-flash-lite-latest", "gemini-2.5-flash"].filter(Boolean) as string[])];
const COL = "auto_opps";

export const oppId = (link: string) => createHash("sha1").update(link.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/$/, "")).digest("hex").slice(0, 20);
const today = () => baku(Date.now()).day;
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Gələn datanı təmizləyir (həm AI, həm admin üçün). */
export function clean(x: Record<string, unknown>): Omit<Opp, "id" | "status" | "source"> | null {
  const link = String(x.link || "").trim();
  if (!/^https:\/\/[^\s]+$/.test(link)) return null;
  const type = (OPP_TYPES as readonly string[]).includes(String(x.type)) ? (x.type as OppType) : "tədbir";
  const deadline = isDay(String(x.deadline || "")) ? String(x.deadline) : "";
  const title = String(x.title || "").trim().slice(0, 160); if (!title) return null;
  return { title, org: String(x.org || "").trim().slice(0, 100), type, deadline, link, desc: String(x.desc || "").trim().slice(0, 500),
    place: String(x.place || "").trim().slice(0, 80), online: Boolean(x.online),
    ...(x.image !== undefined ? { image: /^https:\/\/\S+$/.test(String(x.image).trim()) ? String(x.image).trim().slice(0, 500) : "" } : {}) };
}

/** Səhifədən og:image / twitter:image şəklini çıxarır (nisbi ünvanları tam edir). */
function imageFrom(html: string, base: string): string {
  const h = html.slice(0, 300_000);
  const m = h.match(/<meta[^>]+(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image(?::src)?)["'][^>]*content=["']([^"']+)["']/i)
    || h.match(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image(?::src)?)["']/i)
    || h.match(/<link[^>]+rel=["']image_src["'][^>]*href=["']([^"']+)["']/i);
  if (!m) return "";
  try {
    const u = new URL(m[1].replace(/&amp;/g, "&").trim(), base).toString().replace(/^http:\/\//, "https://");
    return /^https:\/\/\S+$/.test(u) && u.length < 500 ? u : "";
  } catch { return ""; }
}

/** Linkin həqiqətən açıldığını yoxlayır, son ünvanı və səhifənin şəklini qaytarır (uydurma linkləri kəsir). */
async function verify(link: string): Promise<{ url: string; image: string; text: string; status: number } | null> {
  try {
    const r = await fetch(link, { redirect: "follow", headers: { "user-agent": "Mozilla/5.0 (compatible; DataTech-Opps/1.0)", accept: "text/html,*/*" }, signal: AbortSignal.timeout(9000) });
    if (r.status === 404 || r.status === 410 || r.status >= 500) return null;
    const final = r.url && r.url.startsWith("https://") ? r.url : link;
    if (/vertexaisearch\.cloud\.google\.com/.test(final)) return null;
    const html = r.ok && (r.headers.get("content-type") || "").includes("html") ? await r.text().catch(() => "") : "";
    const links = applyLinks(html, final);
    return { url: final, image: imageFrom(html, final), text: pageText(html) + (links.length ? "\n\nSƏHİFƏDƏKİ QEYDİYYAT LİNKLƏRİ:\n" + links.join("\n") : ""), status: r.status };
  } catch { return null; }
}

/** Səhifədəki qeydiyyat/müraciət linkləri (AI düzgününü seçsin). */
function applyLinks(html: string, base: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const txt = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
    let u = ""; try { u = new URL(m[1].replace(/&amp;/g, "&"), base).toString(); } catch { continue; }
    if (!u.startsWith("https://")) continue;
    if (/forms\.gle|docs\.google\.com\/forms|typeform|jotform|tally\.so|airtable\.com|forms\.office|eventbrite|luma\.|lu\.ma|devpost|apply|register|signup|sign-up|registration|qeydiyyat|muraci|müraci|application|bilet|ticket/i.test(u + " " + txt))
      out.add(`${txt || "-"} -> ${u}`);
    if (out.size >= 25) break;
  }
  return [...out];
}

/** HTML-dən oxunaqlı mətn (AI yoxlaması üçün). */
function pageText(html: string): string {
  const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").trim();
  const desc = html.match(/<meta[^>]+(?:name|property)=["'](?:og:)?description["'][^>]*content=["']([^"']+)["']/i)?.[1] || "";
  const body = html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
  return `${title}\n${desc}\n${body}`.slice(0, 7000);
}

const JUDGE_MODELS = ["gemini-flash-lite-latest", "gemini-2.5-flash", "gemini-flash-latest"];
type Verdict = { ok: boolean; reason: string; deadline?: string; apply?: string };

/** AI səhifənin özünü oxuyub qərar verir: bu real, açıq fürsətdirmi? Cavab alınmasa null (bilinmir). */
async function judge(o: { title: string; org?: string; type?: string; deadline?: string }, text: string): Promise<Verdict | null> {
  if (!aiReady()) return null;
  if (text.replace(/\s/g, "").length < 200) return { ok: false, reason: "səhifənin mətni oxunmadı" };
  const prompt = `Bu gün ${today()}. Aşağıda bir veb səhifənin mətni var. İddia olunan fürsət: "${o.title}"${o.org ? ` (${o.org})` : ""}, növ: ${o.type || "?"}${o.deadline ? `, son tarix: ${o.deadline}` : ""}.
Səhifəni oxu və qərar ver. ok=true YALNIZ bu halda: səhifə məhz bu fürsət haqqındadır (ümumi ana səhifə, xəbər siyahısı, başqa tədbir deyil) VƏ bu gün qeydiyyat/müraciət hələ açıqdır və ya tezliklə açılacaq.
ok=false: qeydiyyat bağlanıb, "sold out", "biletlər bitib", "registration closed", "applications closed", tədbir artıq keçib, keçən ilin/köhnə versiyası, səhifə xəta/boş, fürsət səhifədə yoxdur, şübhəlidir.
Səhifədə son müraciət tarixi görünürsə, onu YYYY-MM-DD kimi "deadline"-a yaz.
"apply": məhz bu fürsətin qeydiyyat formuna / müraciət səhifəsinə aparan link (aşağıdakı "QEYDİYYAT LİNKLƏRİ" siyahısından, dəqiq olduğu kimi). Uyğun link yoxdursa və ya bu səhifənin özü formdursa, boş qoy. Uydurma.
YALNIZ JSON: {"ok":true|false,"reason":"qısa səbəb azərbaycanca","deadline":"YYYY-MM-DD və ya boş","apply":"https://... və ya boş"}

SƏHİFƏ:
${text}`;
  for (const model of JUDGE_MODELS) {
    const { text: out, status } = await callGemini(model, prompt, false);
    const m = out.match(/\{[\s\S]*\}/);
    if (m) { try { const v = JSON.parse(m[0]); return { ok: v.ok === true, reason: String(v.reason || "").slice(0, 160), deadline: isDay(String(v.deadline || "")) ? String(v.deadline) : "",
        apply: /^https:\/\/\S+$/.test(String(v.apply || "")) && text.includes(String(v.apply)) ? String(v.apply) : "" }; } catch { /* növbəti */ } }
    if (status === 401 || status === 403) return null;
  }
  return null;
}

/** Kiçik paralellik ilə map (Gemini limitinə düşməmək üçün). */
async function pool<T, R>(xs: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, xs.length) }, async () => { while (i < xs.length) { const k = i++; out[k] = await fn(xs[k]); } }));
  return out;
}

/** Saytdakı fürsətləri yenidən yoxlayır: link işləmir, qeydiyyat bağlanıb, sold out, fake → arxivə (silinmir). */
export async function recheckOpps(limit = 40, until = Date.now() + 240000) {
  const d = db(); const day = today();
  const s = await d.collection(COL).where("status", "==", "live").get();
  const todo = s.docs.filter((x) => x.data().source !== "admin")
    .sort((a, b) => (a.data().checkedAt?.toMillis?.() || 0) - (b.data().checkedAt?.toMillis?.() || 0)).slice(0, limit);
  let checked = 0, removed = 0; const why: string[] = [];
  await pool(todo, 4, async (doc) => {
    if (Date.now() > until) return;
    const x = doc.data(); const v = await verify(String(x.link || ""));
    const verdict: Verdict | null = !v ? { ok: false, reason: "link açılmır" } : await judge(x as { title: string }, v.text);
    checked++;
    if (verdict && !verdict.ok) {
      removed++; why.push(`${String(x.title).slice(0, 50)}: ${verdict.reason}`);
      await doc.ref.update({ status: "expired", expiredAt: FieldValue.serverTimestamp(), checkedAt: FieldValue.serverTimestamp(), checkNote: verdict.reason });
    } else {
      const upd: Record<string, unknown> = { checkedAt: FieldValue.serverTimestamp() };
      if (verdict?.deadline && verdict.deadline >= day && verdict.deadline !== x.deadline) upd.deadline = verdict.deadline;
      if (v && x.image === undefined) upd.image = v.image;
      if (verdict?.apply && verdict.apply !== x.apply) upd.apply = verdict.apply;
      await doc.ref.update(upd);
    }
  });
  return { checked, removed, why: why.slice(0, 15) };
}

/** Bir linkin səhifəsindəki şəkil (admin əl ilə əlavə edəndə). */
export async function pageImage(link: string) { return (await verify(link))?.image || ""; }

/** Şəkli olmayan açıq fürsətlərə şəkil tapır (bir dəfə yoxlanır; tapılmasa boş qalır). */
export async function fillImages(limit = 40) {
  const s = await db().collection(COL).where("status", "==", "live").get();
  const todo = s.docs.filter((x) => x.data().image === undefined).slice(0, limit);
  let found = 0;
  await Promise.all(todo.map(async (doc) => {
    const v = await verify(String(doc.data().link || ""));
    const image = v?.image || ""; if (image) found++;
    await doc.ref.update({ image });
  }));
  return { checked: todo.length, found };
}

async function callGemini(model: string, prompt: string, grounded: boolean) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": (process.env.GEMINI_API_KEY || "").trim() },
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], ...(grounded ? { tools: [{ google_search: {} }] } : {}),
      generationConfig: { maxOutputTokens: 8192, ...(/^gemini-[3-9]/.test(model) ? { thinkingConfig: { thinkingLevel: "low" } } : { temperature: 0.2 }) } }),
    signal: AbortSignal.timeout(55000),
  }).catch((e) => ({ status: 0, ok: false, json: async () => ({ error: { message: String(e?.name || "timeout") } }) }) as unknown as Response);
  const data = await r.json().catch(() => null);
  const text = r.ok ? (data?.candidates?.[0]?.content?.parts || []).map((p: { text?: string; thought?: boolean }) => (p.thought ? "" : p.text || "")).join("") : "";
  return { status: r.status, text, msg: String(data?.error?.message || "").slice(0, 80) };
}

/** AI cavabından fürsət obyektlərini çıxarır (JSON massivi, kod bloku və ya ayrı obyektlər). */
function parseItems(text: string): Record<string, unknown>[] {
  const t = text.replace(/```(?:json)?/g, "");
  const s = t.indexOf("[{"), e = t.lastIndexOf("}]");
  if (s >= 0 && e > s) { try { const v = JSON.parse(t.slice(s, e + 2)); if (Array.isArray(v)) return v; } catch { /* aşağıda tək-tək */ } }
  const out: Record<string, unknown>[] = [];
  for (const m of t.match(/\{[^{}]*"link"[^{}]*\}/g) || []) { try { out.push(JSON.parse(m)); } catch { /* keç */ } }
  return out;
}

// Hər modeli sınayır; hamısı alınmasa, bütün səhvləri göstərir (yalnız sonuncunu yox).
async function searchGemini(prompt: string): Promise<{ text: string; model: string }> {
  const errs: string[] = [];
  const deadline = Date.now() + 75000;
  for (const grounded of [true]) {
    for (const model of MODELS) {
      if (Date.now() > deadline) break;
      const { status, text, msg } = await callGemini(model, prompt, grounded);
      if (text && parseItems(text).length) return { text, model: grounded ? model : `${model} (axtarışsız)` };
      errs.push(`${model}${grounded ? "" : "/axtarışsız"}: ${status || "vaxt bitdi"}${msg ? " " + msg : text ? " JSON yoxdur" : ""}`);
      if (status === 401 || status === 403) throw new Error(`Gemini açarı qəbul olunmadı (${status})`);
    }
  }
  throw new Error(`Gemini cavab vermədi: ${errs.join("; ")}`);
}

/** Gündəlik addım: yeni fürsətləri tapır, keçənləri arxivləyir. */
export async function refreshOpps(by = "cron") {
  const d = db(); const day = today();
  // 1) Qeydiyyatı bitənlər arxivə (silinmir).
  const live = await d.collection(COL).where("status", "==", "live").get();
  let expired = 0;
  for (const doc of live.docs) {
    const x = doc.data();
    if (x.deadline && x.deadline < day) { await doc.ref.update({ status: "expired", expiredAt: FieldValue.serverTimestamp() }); expired++; }
  }
  const until = Date.now() + 265000;
  if (!aiReady()) return { expired, skipped: "GEMINI_API_KEY yoxdur" };

  // 2) AI axtarışı: hər növ üçün ayrıca axtarış (paralel), çünki bir böyük sorğu çox vaxt az və ya boş qaytarır.
  const known = new Set((await d.collection(COL).select().get()).docs.map((x) => x.id));
  const TOPICS = [
    "hakatonlar və proqramlaşdırma / data / AI yarışları, olimpiadalar (Azərbaycanda və onlayn: Devpost, MLH, Kaggle, lablab.ai)",
    "tələbələr üçün təcrübə proqramları, internship, staj, gənc mütəxəssis proqramları (bank, telekom, IT şirkətləri, SOCAR, bp, PAŞA, Kapital Bank, ABB, Azercell, Bakcell)",
    "təlimlər, bootcamp, akademiyalar, pulsuz kurslar və təqaüdlər (IDDA, ADA, INNOLAND, Gənclər Fondu, universitetlər, xarici təqaüdlər)",
    "könüllülük proqramları, tech konfranslar, meetup, forum və gənclər tədbirləri (Bakı və Azərbaycan)",
  ];
  const prompt = (topic: string) => `Bu gün ${day}. Azərbaycanda (əsasən Bakıda) universitet tələbələri üçün hazırda qeydiyyatı açıq olan və ya yaxın 3 ayda keçiriləcək fürsətləri Google Search ilə axtar.
Mövzu: ${topic}.
Azərbaycan tələbələrinin qatıla biləcəyi onlayn beynəlxalq fürsətlər də olar. Data, AI, proqramlaşdırma, texnologiya, startap və karyera önəmlidir, amma ümumi gənclər proqramları da olar.
Bacardığın qədər çox tap (8-12 nəticə). Hər biri real olsun; link rəsmi elan və ya qeydiyyat səhifəsi olsun. Son tarix bilinmirsə, deadline boş qalsın. Son tarixi ${day}-dən əvvəl olanları yazma.
Mətnlər Azərbaycan dilində. Cavabın sonunda bu formatda JSON massivi ver:
[{"title":"ad","org":"təşkilatçı","type":"yarış|hakaton|təlim|təcrübə|könüllülük|təqaüd|tədbir","deadline":"YYYY-MM-DD və ya boş","link":"https://...","desc":"1-2 cümlə","place":"Bakı / onlayn / şəhər","online":true}]`;
  // Gemini-nin dəqiqəlik limitinə (429) düşməmək üçün eyni anda 2 axtarış.
  const runs: PromiseSettledResult<{ text: string; model: string }>[] = [];
  for (let i = 0; i < TOPICS.length; i += 2) runs.push(...(await Promise.allSettled(TOPICS.slice(i, i + 2).map((t) => searchGemini(prompt(t))))));
  const list: Record<string, unknown>[] = []; const notes: string[] = []; let model = "";
  for (const r of runs) {
    if (r.status === "rejected") { notes.push(String(r.reason?.message || r.reason).slice(0, 300)); continue; }
    model = model || r.value.model;
    const got = parseItems(r.value.text);
    if (!got.length) notes.push(`boş cavab (${r.value.model}): ${r.value.text.replace(/\s+/g, " ").slice(0, 200)}`);
    list.push(...got);
  }
  if (!list.length && notes.length === runs.length && runs.every((r) => r.status === "rejected")) throw new Error(notes.join(" | "));

  let added = 0, rejected = 0, dup = 0;
  const cands = list.slice(0, 60).map((raw) => clean(raw)).filter((c): c is NonNullable<ReturnType<typeof clean>> => {
    if (!c || (c.deadline && c.deadline < day)) { rejected++; return false; }
    if (known.has(oppId(c.link))) { dup++; return false; }
    return true;
  });
  // Hər linki açırıq və AI səhifənin özünü oxuyub təsdiqləyir (fake, bağlanmış, sold out olanlar düşmür).
  const finals = await pool(cands, 4, async (c) => {
    if (Date.now() > until) return { v: null, verdict: { ok: false, reason: "vaxt çatmadı, sabah yoxlanacaq" } as Verdict };
    const v = await verify(c.link); if (!v) return null;
    const verdict = await judge(c, v.text);
    if (!verdict) return { v, verdict: { ok: false, reason: "AI yoxlaya bilmədi" } as Verdict };
    return { v, verdict };
  });
  const why: string[] = [];
  for (let i = 0; i < cands.length; i++) {
    const c = cands[i], r = finals[i];
    if (!r) { rejected++; continue; }
    if (!r.verdict.ok) { rejected++; why.push(`${c.title.slice(0, 40)}: ${r.verdict.reason}`); continue; }
    const v = r.v!, final = v.url;
    const id = oppId(final); if (known.has(id)) { dup++; continue; }
    known.add(id);
    const deadline = r.verdict.deadline && r.verdict.deadline >= day ? r.verdict.deadline : c.deadline;
    await d.collection(COL).doc(id).set({ ...c, deadline, link: final, apply: r.verdict.apply || "", image: v.image, status: "live", source: "ai", model, by, createdAt: FieldValue.serverTimestamp(), checkedAt: FieldValue.serverTimestamp() });
    added++;
  }
  if (added) await d.collection("auto_log").add({ at: FieldValue.serverTimestamp(), src: "ai", type: "opps", text: `Fürsətlər: ${added} yeni tapıldı` });
  return { model, found: list.length, added, dup, rejected, expired, notes, why: why.slice(0, 12) };
}

// Notion fürsətlərinin kart şəkli (linkin og:image-i). 12 saat yaddaşda saxlanır ki, hər sorğuda səhifə açılmasın.
const imgCache = new Map<string, { image: string; at: number }>();
async function cardImage(link: string): Promise<string> {
  const c = imgCache.get(link); if (c && Date.now() - c.at < 12 * 36e5) return c.image;
  const image = await Promise.race([pageImage(link), new Promise<string>((r) => setTimeout(() => r(""), 5000))]).catch(() => "");
  imgCache.set(link, { image, at: Date.now() });
  return image;
}

type PublicOpp = { id: string; title: string; org: string; type: string; deadline: string; link: string; page: string; desc: string; place: string; online: boolean; image: string; source: string };

/** Admin paneldən (Firestore) əlavə olunan açıq fürsətlər. */
async function firestoreOpps(): Promise<PublicOpp[]> {
  if (!adminReady()) return [];
  const day = today();
  const s = await db().collection(COL).where("status", "==", "live").get();
  // Qeydiyyat tarixi keçən görən kimi arxivə köçür (gecəni gözləmir).
  const due = s.docs.filter((d) => { const dl = d.data().deadline; return dl && dl < day; });
  if (due.length) await Promise.allSettled(due.map((d) => d.ref.update({ status: "expired", expiredAt: FieldValue.serverTimestamp() })));
  return s.docs.map((x) => ({ id: x.id, ...x.data() }) as Opp & { approved?: boolean; createdAt?: { toMillis(): number } })
    // Son qeydiyyat tarixi məcburidir: tarixsiz və ya tarixi keçən fürsət saytda görünmür.
    .filter((o) => Boolean(o.deadline) && o.deadline >= day)
    // 29 Nov: AI axtarışı dayandırıldı (Yura). Saytda yalnız admin əl ilə əlavə etdikləri görünür; AI tapıntıları bazada qalır.
    .filter((o) => o.source === "admin" || o.approved)
    .map(({ id, title, org, type, deadline, link, apply, desc, place, online, image, source }) => ({ id, title, org, type, deadline, link: apply || link, page: link, desc, place, online, image: image || "", source }));
}

/** Saytda göstəriləcək açıq fürsətlər: admin paneldən əlavə olunanlar + Notion-da Təsdiq edilənlər.
 *  Bir mənbə xəta versə, o biri yenə göstərilir. Eyni link iki yerdə varsa, admin paneldəki qalır. */
export async function publicOpps() {
  const [fs, nt] = await Promise.allSettled([firestoreOpps(), notionOpps()]);
  if (fs.status === "rejected") console.error("opps firestore", fs.reason);
  if (nt.status === "rejected") console.error("opps notion", nt.reason);
  if (fs.status === "rejected" && nt.status === "rejected") throw fs.reason;
  const items: PublicOpp[] = fs.status === "fulfilled" ? fs.value : [];
  const seen = new Set(items.flatMap((o) => [oppId(o.link), oppId(o.page)]));
  const fromNotion = nt.status === "fulfilled" ? nt.value.filter((o) => { const k = oppId(o.link); if (seen.has(k)) return false; seen.add(k); return true; }) : [];
  const withImg = await Promise.all(fromNotion.map(async (o) => ({
    id: o.id, title: o.title, org: o.org, type: o.type, deadline: o.deadline, link: o.link, page: o.link, desc: o.desc,
    place: o.place, online: o.online, image: (await cardImage(o.link)) || o.story, source: o.source,
  })));
  items.push(...withImg);
  return items.sort((a, b) => (a.deadline || "9999").localeCompare(b.deadline || "9999"));
}

/** Gecə cron: qeydiyyat tarixi keçən fürsətləri arxivə köçürür (silinmir, admin paneldə "Arxiv"də qalır).
 *  Admin paneldəkilər status "expired" olur, Notion-dakıların Status-u "Arxiv" olur. */
export async function archiveExpiredOpps() {
  const out: Record<string, unknown> = {};
  if (adminReady()) {
    const day = today(); let n = 0;
    const live = await db().collection(COL).where("status", "==", "live").get();
    for (const doc of live.docs) {
      const x = doc.data();
      if (x.deadline && x.deadline < day) { await doc.ref.update({ status: "expired", expiredAt: FieldValue.serverTimestamp() }); n++; }
    }
    out.admin = n;
  }
  try { out.notion = await archiveExpiredNotion(); } catch (e) { out.notion = { error: String((e as Error)?.message || e).slice(0, 200) }; }
  return out;
}
