// Fürsətlər: yarış, hakaton, təlim, təcrübə (internship), könüllülük, təqaüd.
// Gemini hər gün Google Search ilə açıq fürsətləri tapır, linkləri yoxlanır və `auto_opps`-a yazılır.
// Admin əl ilə də əlavə edə, düzəldə və gizlədə bilər. Qeydiyyatı bitənlər silinmir, "expired" (arxiv) olur.
import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { baku } from "@/lib/auto";
import { db } from "./admin";
import { aiReady } from "./ai";

export const OPP_TYPES = ["yarış", "hakaton", "təlim", "təcrübə", "könüllülük", "təqaüd", "tədbir"] as const;
export type OppType = (typeof OPP_TYPES)[number];
export type Opp = {
  id: string; title: string; org: string; type: OppType; deadline: string; link: string; desc: string;
  place: string; online: boolean; status: "live" | "pending" | "hidden" | "expired"; source: "ai" | "admin";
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
    place: String(x.place || "").trim().slice(0, 80), online: Boolean(x.online) };
}

/** Linkin həqiqətən açıldığını yoxlayır və yönləndirmədən sonrakı son ünvanı qaytarır (uydurma linkləri kəsir). */
async function verify(link: string): Promise<string | null> {
  try {
    const r = await fetch(link, { redirect: "follow", headers: { "user-agent": "Mozilla/5.0 (compatible; DataTech-Opps/1.0)" }, signal: AbortSignal.timeout(8000) });
    if (r.status === 404 || r.status === 410 || r.status >= 500) return null;
    const final = r.url && r.url.startsWith("https://") ? r.url : link;
    return /vertexaisearch\.cloud\.google\.com/.test(final) ? null : final;
  } catch { return null; }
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

// Hər modeli sınayır; hamısı alınmasa, bütün səhvləri göstərir (yalnız sonuncunu yox).
async function searchGemini(prompt: string): Promise<{ text: string; model: string }> {
  const errs: string[] = [];
  const deadline = Date.now() + 200000;
  for (const grounded of [true, false]) {
    for (const model of MODELS) {
      if (Date.now() > deadline) break;
      const { status, text, msg } = await callGemini(model, prompt, grounded);
      if (text && /\[[\s\S]*\]/.test(text)) return { text, model: grounded ? model : `${model} (axtarışsız)` };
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
  if (!aiReady()) return { expired, skipped: "GEMINI_API_KEY yoxdur" };

  // 2) AI axtarışı.
  const known = new Set((await d.collection(COL).select().get()).docs.map((x) => x.id));
  const prompt = `Bu gün ${day}. Sən Bakı Mühəndislik Universitetinin (BMU) AI və Data Science tələbə icması DataTech üçün fürsət axtarırsan.
Google Search ilə hazırda QEYDİYYATI AÇIQ olan, Azərbaycanda tələbələrin qatıla biləcəyi fürsətləri tap:
- Azərbaycanda keçirilən (Bakı və digər şəhərlər) və ya Azərbaycan tələbələrinə açıq onlayn olanlar
- Növlər: yarış, hakaton, təlim (bootcamp, kurs, akademiya), təcrübə (internship, staj), könüllülük, təqaüd, tədbir (konfrans, meetup)
- Üstünlük: data, süni intellekt, proqramlaşdırma, texnologiya, startap, karyera. Ümumi gənclər proqramları da olar.
- Mənbələr: şirkət və təşkilatların rəsmi saytları, INNOLAND, IDDA, ADA, PAŞA, Kapital Bank, Azercell, Bakcell, SOCAR, bp, Gənclər Fondu, universitetlər, Devpost, MLH, Kaggle və s.
QAYDALAR: yalnız real, mövcud səhifələr. Son qeydiyyat tarixi ${day}-dən sonra olmalıdır (bilinmirsə, yalnız proqram yaxın 2 ayda başlayırsa daxil et və deadline boş qoy).
"link" qeydiyyat formuna və ya rəsmi elan səhifəsinə aparan TAM https linki olsun (axtarış nəticəsi linki yox). Uydurma, təxmin etmə. Əmin deyilsənsə, daxil etmə.
Ən çox 15 nəticə. Mətnlər Azərbaycan dilində. Cavabda YALNIZ bu JSON massivi olsun, başqa heç nə:
[{"title":"ad","org":"təşkilatçı","type":"yarış|hakaton|təlim|təcrübə|könüllülük|təqaüd|tədbir","deadline":"YYYY-MM-DD və ya boş","link":"https://...","desc":"1-2 cümlə: nədir, kimlər üçün","place":"Bakı / onlayn / şəhər","online":true|false}]`;
  const { text, model } = await searchGemini(prompt);
  const m = text.match(/\[[\s\S]*\]/);
  let list: Record<string, unknown>[] = [];
  try { list = m ? JSON.parse(m[0]) : []; } catch { throw new Error("AI cavabı JSON deyil"); }

  let added = 0, rejected = 0, dup = 0;
  const cands = list.slice(0, 20).map((raw) => clean(raw)).filter((c): c is NonNullable<ReturnType<typeof clean>> => {
    if (!c || (c.deadline && c.deadline < day)) { rejected++; return false; }
    if (known.has(oppId(c.link))) { dup++; return false; }
    return true;
  });
  // Linkləri paralel yoxlayırıq ki, gecə işi vaxta sığsın.
  const finals = await Promise.all(cands.map((c) => verify(c.link)));
  for (let i = 0; i < cands.length; i++) {
    const c = cands[i], final = finals[i];
    if (!final) { rejected++; continue; }
    const id = oppId(final); if (known.has(id)) { dup++; continue; }
    known.add(id);
    await d.collection(COL).doc(id).set({ ...c, link: final, status: "live", source: "ai", model, by, createdAt: FieldValue.serverTimestamp() });
    added++;
  }
  if (added) await d.collection("auto_log").add({ at: FieldValue.serverTimestamp(), src: "ai", type: "opps", text: `Fürsətlər: ${added} yeni tapıldı` });
  return { model, found: list.length, added, dup, rejected, expired };
}

/** Saytda göstəriləcək açıq fürsətlər. */
export async function publicOpps() {
  const day = today();
  const s = await db().collection(COL).where("status", "==", "live").get();
  const items = s.docs.map((x) => ({ id: x.id, ...x.data() }) as Opp & { createdAt?: { toMillis(): number } })
    .filter((o) => !o.deadline || o.deadline >= day)
    // Tarixsiz AI tapıntıları 45 gündən sonra göstərilmir.
    .filter((o) => o.deadline || o.source === "admin" || !o.createdAt || Date.now() - o.createdAt.toMillis() < 45 * 864e5)
    .map(({ id, title, org, type, deadline, link, desc, place, online, source }) => ({ id, title, org, type, deadline, link, desc, place, online, source }));
  return items.sort((a, b) => (a.deadline || "9999").localeCompare(b.deadline || "9999"));
}
