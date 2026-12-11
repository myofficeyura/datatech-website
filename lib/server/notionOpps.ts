// Notion "DataTech Fürsətlər" bazasından sədrin təsdiq etdiyi fürsətləri oxuyur.
// Saytda görünür: Status Təsdiq / Saytda / Göndərməyə hazır VƏ son qeydiyyat tarixi var VƏ tarix keçməyib.
// Son tarixi olmayan fürsət saytda heç vaxt görünmür. Tarixi keçən dərhal saytdan çıxır və Status-u "Arxiv" olur
// (sayt hər sorğuda yoxlayır; gecə cron da ehtiyat üçün eyni işi görür).
// Lazım olan env: NOTION_TOKEN (Notion inteqrasiya tokeni, gizli). İstəyə bağlı: NOTION_OPPS_DATA_SOURCE_ID, NOTION_OPPS_DATABASE_ID.
// Bu fayl heç nə import etmir ki, ayrıca test oluna bilsin.

export type NotionOpp = {
  id: string; pageId: string; title: string; org: string; type: string; deadline: string; link: string; desc: string;
  place: string; online: boolean; story: string; source: "notion"; notionStatus: string; createdAt: number; notionUrl: string;
};

const DATA_SOURCE_ID = (process.env.NOTION_OPPS_DATA_SOURCE_ID || "432195ec-5922-81c8-9641-000b670c18ed").trim();
const DATABASE_ID = (process.env.NOTION_OPPS_DATABASE_ID || "432195ec59228116aa75eab591c8b774").trim();
export const SHOW_STATUSES = ["Təsdiq", "Saytda", "Göndərməyə hazır"];
export const ARCHIVE_STATUS = "Arxiv";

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

const text = (p?: Prop) => ((p?.title || p?.rich_text || []).map((t) => t.plain_text || "").join("")).trim();
const sel = (p?: Prop) => String(p?.select?.name || p?.status?.name || "").trim();
const day = (p?: Prop) => { const s = String(p?.date?.start || "").slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ""; };
const file = (p?: Prop) => { const f = p?.files?.[0]; const u = f?.file?.url || f?.external?.url || ""; return /^https:\/\/\S+$/.test(u) ? u : ""; };

/** Bir Notion sətrini sayt formatına çevirir (filtrsiz). Adı və ya https linki yoxdursa null. */
export function mapRow(pg: Page): NotionOpp | null {
  if (pg.in_trash || pg.archived) return null;
  const P = pg.properties || {};
  const title = text(P["Başlıq"]).slice(0, 160);
  const link = String(P["Mənbə linki"]?.url || "").trim();
  if (!title || !/^https:\/\/\S+$/.test(link)) return null;
  const rawType = sel(P["Növ"]).toLowerCase();
  const place = text(P["Yer"]).slice(0, 80);
  const who = text(P["Kimlər üçün"]);
  const desc = text(P["Qısa təsvir"]);
  const pageId = pg.id.replace(/-/g, "");
  return {
    id: "n-" + pageId, pageId, title, org: text(P["Təşkilatçı"]).slice(0, 100), type: TYPE_MAP[rawType] || "tədbir", deadline: day(P["Son tarix"]), link,
    desc: (desc + (who && !desc.includes(who) ? (desc ? " " : "") + `Kimlər üçün: ${who}` : "")).slice(0, 500),
    place, online: /onlayn|online|virtual/i.test(place), story: file(P["Story şəkli"]), source: "notion",
    notionStatus: sel(P["Status"]), createdAt: Date.parse(pg.created_time || "") || 0, notionUrl: `https://www.notion.so/${pageId}`,
  };
}

/** Saytda göstəriləcəkmi: təsdiqlənib, son tarixi var və keçməyib. */
export const isPublic = (o: NotionOpp, today = bakuDay()) => SHOW_STATUSES.includes(o.notionStatus) && Boolean(o.deadline) && o.deadline >= today;

/** Bir Notion sətrini sayt formatına çevirir. Saytda göstərilməməlidirsə null. */
export function mapPage(pg: Page, today = bakuDay()): NotionOpp | null {
  const o = mapRow(pg);
  return o && isPublic(o, today) ? o : null;
}

const token = () => (process.env.NOTION_TOKEN || "").trim();
const statusFilter = (list: string[]) => ({ or: list.map((s) => ({ property: "Status", select: { equals: s } })) });

async function query(url: string, version: string, filter: unknown, cursor?: string) {
  const r = await fetch(url, {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Bearer ${token()}`, "Notion-Version": version, "Content-Type": "application/json" },
    body: JSON.stringify({ filter, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) }),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`Notion ${r.status}: ${String(j?.message || "").slice(0, 160)}`);
  return j as { results: Page[]; has_more: boolean; next_cursor: string | null };
}

async function rows(statuses: string[]): Promise<NotionOpp[]> {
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
        const j = await query(url, version, statusFilter(statuses), cursor);
        pages.push(...(j.results || []));
        if (!j.has_more || !j.next_cursor) break;
        cursor = j.next_cursor;
      }
      return pages.map(mapRow).filter((x): x is NotionOpp => Boolean(x));
    } catch (e) { lastErr = e; }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Notion oxunmadı");
}

/** Saytda göstəriləcək Notion fürsətləri. NOTION_TOKEN yoxdursa boş siyahı.
 *  Tarixi keçən təsdiqlənmiş sətir görən kimi Notion-da Status "Arxiv" olur. */
export async function notionOpps(): Promise<NotionOpp[]> {
  if (!notionReady()) return [];
  const today = bakuDay();
  const all = await rows(SHOW_STATUSES);
  const due = all.filter((o) => o.deadline && o.deadline < today);
  if (due.length) await Promise.allSettled(due.map(setArchived));
  return all.filter((o) => isPublic(o, today));
}

async function setArchived(o: NotionOpp) {
  const r = await fetch(`https://api.notion.com/v1/pages/${o.pageId}`, {
    method: "PATCH", cache: "no-store", signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${token()}`, "Notion-Version": "2022-06-28", "Content-Type": "application/json" },
    body: JSON.stringify({ properties: { Status: { select: { name: ARCHIVE_STATUS } } } }),
  }).catch(() => null);
  return r ? r.status : 0;
}

/** Admin panel üçün: təsdiqlənmiş + arxivdəki bütün Notion fürsətləri (filtrsiz). */
export async function notionAdminOpps(): Promise<NotionOpp[]> {
  if (!notionReady()) return [];
  return rows([...SHOW_STATUSES, ARCHIVE_STATUS]);
}

/** Qeydiyyat tarixi keçən təsdiqlənmiş sətirlərin Status-unu Notion-da "Arxiv" edir.
 *  Token yalnız oxuya bilirsə, saytda onsuz da görünmürlər; nəticədə "readOnly" qaytarılır. */
export async function archiveExpiredNotion() {
  if (!notionReady()) return { skipped: "NOTION_TOKEN yoxdur" };
  const today = bakuDay();
  const due = (await rows(SHOW_STATUSES)).filter((o) => o.deadline && o.deadline < today);
  let archived = 0; const failed: string[] = []; let readOnly = false;
  for (const o of due) {
    const st = await setArchived(o);
    if (st >= 200 && st < 300) archived++;
    else { if (st === 403) readOnly = true; failed.push(`${o.title.slice(0, 40)} (${st || "şəbəkə"})`); }
  }
  return { due: due.length, archived, ...(failed.length ? { failed } : {}), ...(readOnly ? { readOnly: "Notion inteqrasiyasında 'Update content' icazəsi yoxdur" } : {}) };
}
