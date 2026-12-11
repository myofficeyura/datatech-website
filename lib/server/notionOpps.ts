// Notion "DataTech Fürsətlər" bazasından sədrin təsdiq etdiyi fürsətləri oxuyur.
// Status: Təsdiq / Saytda / Göndərməyə hazır olanlar saytda görünür; Gözləyir, Rədd, Arxiv görünmür.
// Son tarixi keçən fürsət özü gizlənir; son tarixi yoxdursa, tapıldığı gündən 30 gün sonra gizlənir.
// Lazım olan env: NOTION_TOKEN (Notion inteqrasiya tokeni, gizli). İstəyə bağlı: NOTION_OPPS_DATA_SOURCE_ID, NOTION_OPPS_DATABASE_ID.
// Bu fayl heç nə import etmir ki, ayrıca test oluna bilsin.

export type NotionOpp = {
  id: string; title: string; org: string; type: string; deadline: string; link: string; desc: string;
  place: string; online: boolean; story: string; source: "notion";
};

const DATA_SOURCE_ID = (process.env.NOTION_OPPS_DATA_SOURCE_ID || "432195ec-5922-81c8-9641-000b670c18ed").trim();
const DATABASE_ID = (process.env.NOTION_OPPS_DATABASE_ID || "432195ec59228116aa75eab591c8b774").trim();
export const SHOW_STATUSES = ["Təsdiq", "Saytda", "Göndərməyə hazır"];

// Notion-dakı "Növ" → saytdakı növ (saytın filtr düymələri bu adlarla işləyir).
const TYPE_MAP: Record<string, string> = {
  hakaton: "hakaton", "müsabiqə": "yarış", "yarış": "yarış", internship: "təcrübə", "təcrübə": "təcrübə", vakansiya: "təcrübə",
  "təqaüd": "təqaüd", kurs: "təlim", "təlim": "təlim", "tədbir": "tədbir", "sərgi": "tədbir", "könüllülük": "könüllülük",
};

export const notionReady = () => Boolean((process.env.NOTION_TOKEN || "").trim());
const bakuDay = () => new Date(Date.now() + 4 * 36e5).toISOString().slice(0, 10);

type Prop = {
  type?: string; title?: { plain_text?: string }[]; rich_text?: { plain_text?: string }[]; url?: string | null;
  select?: { name?: string } | null; status?: { name?: string } | null; date?: { start?: string } | null;
  files?: { type?: string; file?: { url?: string }; external?: { url?: string } }[];
};
type Page = { id: string; properties?: Record<string, Prop>; in_trash?: boolean; archived?: boolean; created_time?: string };

// Son tarixi olmayan fürsət "Tarix tapıldı"dan (yoxdursa sətrin yaradılma günündən) bu qədər gün sonra saytdan düşür.
export const NO_DEADLINE_DAYS = 30;
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

const text = (p?: Prop) => ((p?.title || p?.rich_text || []).map((t) => t.plain_text || "").join("")).trim();
const sel = (p?: Prop) => String(p?.select?.name || p?.status?.name || "").trim();
const day = (p?: Prop) => { const s = String(p?.date?.start || "").slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ""; };
const file = (p?: Prop) => { const f = p?.files?.[0]; const u = f?.file?.url || f?.external?.url || ""; return /^https:\/\/\S+$/.test(u) ? u : ""; };

/** Bir Notion sətrini sayt formatına çevirir. Saytda göstərilməməlidirsə null. */
export function mapPage(pg: Page, today = bakuDay()): NotionOpp | null {
  if (pg.in_trash || pg.archived) return null;
  const P = pg.properties || {};
  if (!SHOW_STATUSES.includes(sel(P["Status"]))) return null;
  const title = text(P["Başlıq"]).slice(0, 160);
  const link = String(P["Mənbə linki"]?.url || "").trim();
  if (!title || !/^https:\/\/\S+$/.test(link)) return null;
  const deadline = day(P["Son tarix"]);
  if (deadline && deadline < today) return null;
  if (!deadline) {
    const found = day(P["Tarix tapıldı"]) || String(pg.created_time || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(found) && addDays(found, NO_DEADLINE_DAYS) < today) return null;
  }
  const rawType = sel(P["Növ"]).toLowerCase();
  const place = text(P["Yer"]).slice(0, 80);
  const who = text(P["Kimlər üçün"]);
  const desc = text(P["Qısa təsvir"]);
  return {
    id: "n-" + pg.id.replace(/-/g, ""), title, org: text(P["Təşkilatçı"]).slice(0, 100), type: TYPE_MAP[rawType] || "tədbir", deadline, link,
    desc: (desc + (who && !desc.includes(who) ? (desc ? " " : "") + `Kimlər üçün: ${who}` : "")).slice(0, 500),
    place, online: /onlayn|online|virtual/i.test(place), story: file(P["Story şəkli"]), source: "notion",
  };
}

const FILTER = { or: SHOW_STATUSES.map((s) => ({ property: "Status", select: { equals: s } })) };

async function query(url: string, version: string, cursor?: string) {
  const r = await fetch(url, {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Bearer ${(process.env.NOTION_TOKEN || "").trim()}`, "Notion-Version": version, "Content-Type": "application/json" },
    body: JSON.stringify({ filter: FILTER, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) }),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`Notion ${r.status}: ${String(j?.message || "").slice(0, 160)}`);
  return j as { results: Page[]; has_more: boolean; next_cursor: string | null };
}

/** Təsdiqlənmiş, son tarixi keçməmiş Notion fürsətləri. NOTION_TOKEN yoxdursa boş siyahı. */
export async function notionOpps(): Promise<NotionOpp[]> {
  if (!notionReady()) return [];
  // Yeni API (data sources, 2025-09-03); alınmasa köhnə database endpoint-i.
  const ways: [string, string][] = [
    [`https://api.notion.com/v1/data_sources/${DATA_SOURCE_ID}/query`, "2025-09-03"],
    [`https://api.notion.com/v1/databases/${DATABASE_ID}/query`, "2022-06-28"],
  ];
  let lastErr: unknown = null;
  for (const [url, version] of ways) {
    try {
      const pages: Page[] = []; let cursor: string | undefined;
      for (let i = 0; i < 5; i++) {
        const j = await query(url, version, cursor);
        pages.push(...(j.results || []));
        if (!j.has_more || !j.next_cursor) break;
        cursor = j.next_cursor;
      }
      const today = bakuDay();
      return pages.map((p) => mapPage(p, today)).filter((x): x is NotionOpp => Boolean(x));
    } catch (e) { lastErr = e; }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Notion oxunmadı");
}
