// Avtomatik data toplama: həm server, həm admin paneli üçün ortaq tiplər və təmiz funksiyalar.

export type ChatSource = "whatsapp" | "discord";
export const CHAT_SOURCES: ChatSource[] = ["whatsapp", "discord"];

/** Kollektordan (bot) gələn mesaj. */
export type InMsg = {
  type: "msg"; id: string; at: number; text?: string; kind?: string;
  sender: { id: string; pn?: string; lid?: string; name?: string; username?: string };
  reply?: boolean; mentions?: number; channel?: string;
};
export type InPerson = { id: string; pn?: string; lid?: string; name?: string; username?: string; admin?: boolean };
export type InMembers = { type: "members"; action: string; people: InPerson[]; by?: InPerson; at?: number };
export type InGroup = { type: "group"; id?: string; name?: string; size?: number; people?: InPerson[]; at?: number };
export type InHeartbeat = { type: "heartbeat"; at?: number; info?: Record<string, unknown> };
export type InEvent = InMsg | InMembers | InGroup | InHeartbeat | { type: "rows"; [k: string]: unknown };

/** Bakı vaxtı ilə gün, saat və həftə günü (0 = bazar ertəsi). */
export function baku(ms: number) {
  const d = new Date(ms + 4 * 36e5);
  return { day: d.toISOString().slice(0, 10), hour: d.getUTCHours(), wd: (d.getUTCDay() + 6) % 7 };
}

const Q_WORDS = /(^|[\s,(])(necə|niyə|nə vaxt|nə zaman|harda|harada|haradan|neçə|nədir|nədi|hansı|kimdir|olarmı|varmı|bilərsinizmi|how|what|why|when|where|which)(?=$|[\s,.!?)])/i;
/** Mesajdan sual, link, söz sayı və reytinq növünü çıxarır (eyni qayda WhatsApp ixracı ilə uyğun: 3+ söz = mənalı). */
export function analyseText(text: string) {
  const t = (text || "").trim();
  const words = t ? t.split(/\s+/).filter(Boolean).length : 0;
  const q = /\?/.test(t) || Q_WORDS.test(t) || /\s(mı|mi|mu|mü)(?=$|[\s?.!,])/i.test(t);
  const link = /https?:\/\/|www\./i.test(t);
  return { words, q, link, score: words === 0 ? null : words >= 3 ? "m" : "s" } as const;
}

/** Şəxs açarı Firestore sənəd id-si kimi təhlükəsiz olsun. */
export const safeId = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 60);

/** Telefonun son 9 rəqəmi (roster ilə eyni format). */
export const phone9 = (s?: string) => { const d = String(s || "").replace(/\D/g, ""); return d ? d.slice(-9) : ""; };
/** Admin panelində göstərmək üçün: +994 50 *** 45 67 */
export const maskPhone = (s?: string) => { const d = String(s || "").replace(/\D/g, ""); return d.length >= 7 ? `+${d.slice(0, -7)} ${d.slice(-7, -5)} *** ${d.slice(-4, -2)} ${d.slice(-2)}` : d; };

// Açar sözlər üçün tez-tez işlənən, məna daşımayan sözlər (az + en + ru translit).
const STOP = new Set(("və ya da də ki bu o bir ilə üçün kimi nə necə niyə hansı mən sən biz siz onlar onu ona ondan bunu buna bunlar " +
  "var yox deyil olar olsun oldu olub idi edir edib etmək elə belə daha çox az hər hamı hamısı yəni amma ancaq lakin həm hələ artıq indi sonra əvvəl " +
  "salam sağol sağolun çox təşəkkür təşəkkürlər minnətdaram ok okay oke bəli xeyr hə yox ha he yaxşı əla super mı mi mu mü dir dır dur dür " +
  "the a an and or of to in on for is are be it this that with you we i my your our at as by from not no yes so if can will just like do " +
  "uşaqlar dostlar xanım bəy müəllim zəhmət olmasa varmı yoxmu olarmı bilər lazım lazımdır üstə burda orda bura ora gün bugün sabah dünən " +
  "kim kimsə kimin kimi nəyi nədir haqqında olan edən edin edirsiniz edirəm etdim mənə sizə bizə ona səni məni sizin bizim onun mənim").split(/\s+/));

/** Mətnlərdən ən çox işlənən sözlər (2+ hərf, rəqəm və link deyil). */
export function topWords(texts: string[], n = 30): [string, number][] {
  const c = new Map<string, number>();
  for (const t of texts) {
    const seen = new Set<string>();
    for (const raw of (t || "").toLowerCase().replace(/https?:\/\/\S+/g, " ").split(/[^\p{L}\p{N}+#]+/u)) {
      const w = raw.trim();
      if (w.length < 3 || STOP.has(w) || /^\d+$/.test(w) || seen.has(w)) continue;
      seen.add(w); c.set(w, (c.get(w) || 0) + 1);
    }
  }
  return [...c.entries()].filter(([, v]) => v > 1).sort((a, b) => b[1] - a[1]).slice(0, n);
}

/** Bakı vaxtı ilə son N günün siyahısı (köhnədən yeniyə). */
export function lastDays(n: number, now = Date.now()) {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(baku(now - i * 864e5).day);
  return out;
}

export const SOURCE_AZ: Record<string, string> = {
  sheets: "Google Sheets (üzv forması)", whatsapp: "WhatsApp botu", discord: "Discord botu", instagram: "Instagram", tiktok: "TikTok",
  linkedin: "LinkedIn", site: "Sayt", cron: "Gündəlik avtomatika", export: "WhatsApp ixracı", ai: "AI analiz",
};
