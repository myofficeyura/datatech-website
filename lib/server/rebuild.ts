// Avtomatik toplanan datanı aktivlik reytinqinə ötürür: `imports/auto-{mənbə}-{ay}` sənədlərinə hazır siqnallar yazılır.
// Admin panelindəki "Reytinq" bölməsi bu sənədləri digər yükləmələr kimi oxuyur. Eyni ay üçün əl ilə WhatsApp ixracı
// da yüklənibsə, alqoritm hər açar üzrə maksimumu götürür, yəni xal ikiqat artmır.
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { makeMatcher, type RosterRow, type Signal } from "@/lib/score";
import { db } from "./admin";

const CHUNK = 2500;

export async function loadMatcher(d: Firestore) {
  const [rosterSnap, aliasSnap] = await Promise.all([d.collection("roster").get(), d.collection("aliases").get()]);
  const roster = rosterSnap.docs.map((x) => x.data() as RosterRow);
  return { roster, match: makeMatcher(roster, new Map(aliasSnap.docs.map((a) => [a.id, String(a.get("email"))]))) };
}

async function writeSignals(d: Firestore, base: string, meta: Record<string, unknown>, signals: Signal[], unknown: string[]) {
  const parts = Math.max(1, Math.ceil(signals.length / CHUNK));
  const old = await d.collection("imports").where("autoBase", "==", base).get();
  const days = signals.map((s) => s.day).sort();
  const b = d.batch();
  for (let i = 0; i < parts; i++) {
    b.set(d.doc(`imports/${base}${parts > 1 || i ? `-p${i + 1}` : ""}`), {
      ...meta, autoBase: base, auto: true, part: i + 1, parts, count: signals.length, from: days[0] || "", to: days[days.length - 1] || "",
      unknown: unknown.slice(0, 200), signals: signals.slice(i * CHUNK, (i + 1) * CHUNK), createdAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  }
  // Artıq lazım olmayan hissələr silinmir, sadəcə boşaldılır.
  for (const o of old.docs) { const p = Number(o.get("part") || 1); if (p > parts) b.set(o.ref, { signals: [], count: 0, parts }, { merge: true }); }
  await b.commit();
}

/** Bir ay üçün WhatsApp və ya Discord mesajlarından reytinq siqnalları. İkisi də eyni "söhbət" kanalına düşür.
 *  Discord üzvü formadakı "Discord istifadəçi adı" ilə (yoxdursa ad ilə) tanınır. */
export async function rebuildChatScore(month: string, src: "whatsapp" | "discord" = "whatsapp") {
  const d = db();
  const { match } = await loadMatcher(d);
  const docs = await d.collection("auto_month").where("src", "==", src).where("month", "==", month).get();
  const signals: Signal[] = []; const unknown = new Map<string, number>();
  for (const x of docs.docs) {
    const pn9 = String(x.get("pn9") || ""); const name = String(x.get("name") || "");
    const user = String(x.get("username") || "");
    const who = src === "discord"
      ? (user && match.byUser("dc", user)) || (name && match.byUser("dc", name)) || (name && match.byWhatsapp(name)) || null
      : (pn9 && match.byWhatsapp(pn9)) || (name && match.byWhatsapp(name)) || null;
    const days = (x.get("days") || {}) as Record<string, { m?: number; s?: number }>;
    let n = 0;
    for (const [day, v] of Object.entries(days)) {
      n += (v.m || 0) + (v.s || 0);
      if (!who) continue;
      if (v.m) signals.push({ member: who, day, channel: "whatsapp", kind: "wa_msg", n: v.m, source: src });
      if (v.s) signals.push({ member: who, day, channel: "whatsapp", kind: "wa_short", n: v.s, source: src });
    }
    if (!who && n) { const label = (src === "discord" && user ? "@" + user : name) || x.get("pid"); unknown.set(`${label}${pn9 ? ` (…${pn9.slice(-4)})` : ""}`, n); }
  }
  await writeSignals(d, `auto-${src}-${month}`, { source: `auto-${src}`, file: `Avtomatik: ${src === "whatsapp" ? "WhatsApp" : "Discord botu"} (${month})` },
    signals, [...unknown.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} (${v})`));
  return { signals: signals.length, unknown: unknown.size, people: docs.size };
}

/** Instagram şərhləri → reytinq (sosial kanal, "comment"). */
export async function writeSocialSignals(platform: "instagram" | "tiktok", month: string, items: { user: string; day: string; kind: string; n: number }[]) {
  const d = db();
  const { match } = await loadMatcher(d);
  const signals: Signal[] = []; const unknown = new Map<string, number>();
  for (const it of items) {
    if (!it.day.startsWith(month)) continue;
    const who = match.byUser(platform === "instagram" ? "ig" : "tt", it.user);
    if (!who) { unknown.set("@" + it.user, (unknown.get("@" + it.user) || 0) + it.n); continue; }
    signals.push({ member: who, day: it.day, channel: "social", kind: it.kind, n: it.n, source: platform });
  }
  await writeSignals(d, `auto-${platform}-${month}`, { source: `auto-${platform}`, file: `Avtomatik: ${platform} (${month})` },
    signals, [...unknown.entries()].map(([k, v]) => `${k} (${v})`));
  return { signals: signals.length, unknown: unknown.size };
}
