// AI xəbər lenti: bir neçə açıq RSS mənbəyini serverdə oxuyur, 3 saatlıq keşlə.
import { NextResponse } from "next/server";

export const revalidate = 10800;

const FEEDS = [
  { name: "MIT Technology Review", url: "https://www.technologyreview.com/topic/artificial-intelligence/feed" },
  { name: "Hugging Face", url: "https://huggingface.co/blog/feed.xml" },
  { name: "Google AI", url: "https://blog.google/technology/ai/rss/" },
  { name: "The Verge AI", url: "https://www.theverge.com/rss/ai-artificial-intelligence/index.xml" },
];

type Item = { title: string; link: string; date: string; source: string; image: string; summary: string };

const decode = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]+>/g, "")
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&#039;|&apos;/g, "'").trim();
const pick = (block: string, tag: string) => { const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i")); return m ? decode(m[1]) : ""; };

const unesc = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&#039;/g, "'").replace(/&amp;/g, "&");
const okImg = (u: string) => /^https:\/\//.test(u) && !/\.(svg)(\?|$)/i.test(u) && !/(feedburner|pixel|tracking|gravatar|emoji)/i.test(u);

/** Xəbərin şəkli: media:content / media:thumbnail / enclosure / mətndəki ilk <img>. */
function imageOf(block: string): string {
  const attrs = [
    /<media:content[^>]*url="([^"]+)"[^>]*>/i, /<media:thumbnail[^>]*url="([^"]+)"/i,
    /<enclosure[^>]*type="image[^"]*"[^>]*url="([^"]+)"/i, /<enclosure[^>]*url="([^"]+\.(?:jpe?g|png|webp)[^"]*)"/i,
  ];
  for (const re of attrs) { const m = block.match(re); if (m && okImg(unesc(m[1]))) return unesc(m[1]); }
  const html = unesc(block);
  for (const m of html.matchAll(/<img[^>]+src="([^"]+)"/gi)) if (okImg(m[1])) return m[1];
  return "";
}

function parse(xml: string, source: string): Item[] {
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  return blocks.slice(0, 8).map((b) => {
    let link = pick(b, "link");
    if (!link) { const m = b.match(/<link[^>]*href="([^"]+)"/i); link = m ? m[1] : ""; }
    const date = pick(b, "pubDate") || pick(b, "updated") || pick(b, "published");
    const text = decode(unesc(pick(b, "description") || pick(b, "summary") || pick(b, "content") || pick(b, "content:encoded"))).replace(/\s+/g, " ").trim();
    return { title: pick(b, "title"), link, date: date ? new Date(date).toISOString() : "", source, image: imageOf(b), summary: text.length > 180 ? text.slice(0, 177).replace(/\s+\S*$/, "") + "…" : text };
  }).filter((i) => i.title && i.link.startsWith("http"));
}

/** Lentdə şəkil yoxdursa, məqalənin og:image şəklini götürürük (3 saat keşlənir). */
async function ogImage(url: string): Promise<string> {
  try {
    const r = await fetch(url, { next: { revalidate }, headers: { "user-agent": "Mozilla/5.0 (compatible; DataTech-NewsFeed/1.0)" }, signal: AbortSignal.timeout(5000) });
    if (!r.ok) return "";
    const html = (await r.text()).slice(0, 200_000);
    const m = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]*content=["']([^"']+)["']/i)
      || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image|twitter:image)["']/i);
    const u = m ? unesc(m[1]) : ""; return okImg(u) ? u : "";
  } catch { return ""; }
}

export async function GET() {
  const results = await Promise.allSettled(FEEDS.map(async (f) => {
    const r = await fetch(f.url, { next: { revalidate }, headers: { "user-agent": "DataTech-NewsFeed/1.0" }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(String(r.status));
    return parse(await r.text(), f.name);
  }));
  const items = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []))
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
  await Promise.all(items.map(async (i) => { if (!i.image) i.image = await ogImage(i.link); }));
  return NextResponse.json({ items, updated: new Date().toISOString() });
}
