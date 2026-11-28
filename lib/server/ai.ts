// Söhbət qrupunun AI analizi (Gemini): ən çox danışılan mövzular, cavabsız suallar, kim nə rol oynayır, ümumi əhval.
// Məxfilik: modelə ad, telefon və e-poçt getmir. Hər yazan "U1, U2..." kodu ilə əvəzlənir, nəticə serverdə geri adlara bağlanır.
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { baku, type ChatSource } from "@/lib/auto";
import { db } from "./admin";

const MODELS = [process.env.GEMINI_ANALYSIS_MODEL, "gemini-flash-latest", "gemini-2.5-flash", "gemini-flash-lite-latest", "gemini-2.5-flash-lite"].filter(Boolean) as string[];

export const aiReady = () => Boolean((process.env.GEMINI_API_KEY || "").trim());

export type Insight = {
  summary: string;
  topics: { name: string; share: number; keywords?: string[]; note?: string }[];
  questions: { text: string; by?: string; answered?: boolean }[];
  roles: { code: string; role: string; note?: string; name?: string; pid?: string }[];
  mood: { positive: number; neutral: number; negative: number };
  ideas: string[]; risks: string[];
};

async function gemini(prompt: string): Promise<{ text: string; model: string }> {
  let last = "";
  for (const model of MODELS) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": (process.env.GEMINI_API_KEY || "").trim() },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", maxOutputTokens: 4096,
          ...(/^gemini-[3-9]/.test(model) ? { thinkingConfig: { thinkingLevel: "low" } } : { temperature: 0.2 }) },
      }),
      signal: AbortSignal.timeout(40000),
    }).catch(() => null);
    if (!r) { last = `timeout ${model}`; continue; }
    const data = await r.json().catch(() => null);
    if ([404, 429, 503, 500].includes(r.status)) { last = `${r.status} ${model}`; continue; }
    if (!r.ok) throw new Error(`Gemini ${r.status}: ${JSON.stringify(data?.error?.message || "").slice(0, 200)}`);
    const text = (data?.candidates?.[0]?.content?.parts || []).map((p: { text?: string; thought?: boolean }) => (p.thought ? "" : p.text || "")).join("");
    if (text) return { text, model };
    last = `boş cavab ${model}`;
  }
  throw new Error(`Gemini cavab vermədi (${last})`);
}

const scrub = (t: string) => t.replace(/\+?\d[\d\s()-]{7,}\d/g, "[nömrə]").replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[e-poçt]").replace(/https?:\/\/\S+/g, "[link]");

/** Son `days` günün mesajlarını analiz edib `auto_insights` kolleksiyasına yazır. */
export async function analyseChat(src: ChatSource, days = 7, by = "cron") {
  if (!aiReady()) throw new Error("GEMINI_API_KEY yoxdur");
  const d = db();
  const since = Date.now() - days * 864e5;
  // Yalnız tək sahəli indeks (at) işlədirik ki, Firestore-da əlavə indeks yaratmaq lazım olmasın.
  const snap = await d.collection("auto_msgs").where("at", ">=", Timestamp.fromMillis(since)).orderBy("at", "asc").limit(6000).get();
  const msgs = snap.docs.map((x) => x.data()).filter((m) => m.src === src && m.kind !== "reaction" && String(m.text || "").trim());
  const from = baku(since).day, to = baku(Date.now()).day;
  if (msgs.length < 5) return { skipped: true, reason: `Son ${days} gündə analiz üçün kifayət qədər mesaj yoxdur (${msgs.length}).` };

  const codes = new Map<string, string>(); const names = new Map<string, string>();
  for (const m of msgs) { if (!codes.has(m.pid)) codes.set(m.pid, `U${codes.size + 1}`); if (m.name) names.set(m.pid, m.name); }
  // Çox uzun dövrdə son mesajlara üstünlük veririk (təxminən 60 min simvol).
  const lines: string[] = []; let size = 0;
  for (let i = msgs.length - 1; i >= 0 && size < 60000; i--) {
    const m = msgs[i]; const t = scrub(String(m.text)).replace(/\s+/g, " ").slice(0, 400);
    const line = `[${String(m.day).slice(5)} ${String(m.hour).padStart(2, "0")}h ${codes.get(m.pid)}${m.reply ? " ↩" : ""}] ${t}`;
    lines.unshift(line); size += line.length;
  }
  const prompt = `Sən DataTech (Bakı Mühəndislik Universitetinin AI və Data Science tələbə icması) WhatsApp söhbət qrupunun analitikisən.
Aşağıda ${from} – ${to} dövrünün ${lines.length} mesajı var. Hər sətir: [ay-gün saat YAZAN] mətn. "↩" = başqasının mesajına cavab. Yazanlar U1, U2... kodlarıdır.
Yalnız bu mesajlara əsaslan, uydurma. Bütün mətnlər Azərbaycan dilində olsun. Yalnız bu JSON-u qaytar:
{"summary":"3-5 cümlə: qrupda nə baş verdi","topics":[{"name":"mövzu","share":faiz (0-100, mesajların təxmini payı),"keywords":["..."],"note":"qısa izah"}],
"questions":[{"text":"cavabsız və ya vacib sual (qısa)","by":"U3","answered":false}],
"roles":[{"code":"U3","role":"Kömək edən | Sual verən | Müzakirə aparan | Elan/link paylaşan | Yeni gələn | Təşkilatçı | Səssiz","note":"nə edir, 1 cümlə"}],
"mood":{"positive":faiz,"neutral":faiz,"negative":faiz},"ideas":["üzvlərin təklif və istəkləri"],"risks":["şikayət, narazılıq, problem (yoxdursa boş)"]}
Ən çox 8 mövzu, 10 sual, 15 rol. Mövzuları payına görə azalan sırala.

MESAJLAR:
${lines.join("\n")}`;
  const { text, model } = await gemini(prompt);
  let out: Insight;
  try { out = JSON.parse(text.replace(/^```(json)?|```$/g, "").trim()); } catch { throw new Error("AI cavabı JSON deyil"); }
  const back = new Map([...codes.entries()].map(([pid, c]) => [c, pid]));
  const fix = (c?: string) => { const pid = c ? back.get(c.trim()) : undefined; return pid ? { pid, name: names.get(pid) || "" } : {}; };
  const insight = {
    src, from, to, days, msgs: lines.length, people: codes.size, model, by, at: FieldValue.serverTimestamp(),
    summary: String(out.summary || "").slice(0, 2000),
    topics: (out.topics || []).slice(0, 8).map((t) => ({ name: String(t.name || "").slice(0, 80), share: Math.max(0, Math.min(100, Number(t.share) || 0)), keywords: (t.keywords || []).slice(0, 6).map(String), note: String(t.note || "").slice(0, 200) })),
    questions: (out.questions || []).slice(0, 10).map((q) => ({ text: String(q.text || "").slice(0, 240), answered: Boolean(q.answered), ...fix(q.by) })),
    roles: (out.roles || []).slice(0, 15).map((r) => ({ role: String(r.role || "").slice(0, 40), note: String(r.note || "").slice(0, 200), ...fix(r.code) })).filter((r) => "pid" in r),
    mood: { positive: Number(out.mood?.positive) || 0, neutral: Number(out.mood?.neutral) || 0, negative: Number(out.mood?.negative) || 0 },
    ideas: (out.ideas || []).slice(0, 8).map((x) => String(x).slice(0, 240)), risks: (out.risks || []).slice(0, 8).map((x) => String(x).slice(0, 240)),
  };
  const ref = d.collection("auto_insights").doc(`${src}_${to}_${days}d`);
  await ref.set(insight);
  await d.collection("auto_log").add({ at: FieldValue.serverTimestamp(), src: "ai", type: "insight", text: `${src === "whatsapp" ? "WhatsApp" : "Discord"}: ${insight.topics.slice(0, 3).map((t) => t.name).join(", ")}` });
  return { ok: true, id: ref.id, topics: insight.topics.length, msgs: lines.length };
}
