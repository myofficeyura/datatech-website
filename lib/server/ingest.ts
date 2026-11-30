// Gələn datanı Firestore-a yazır və gündəlik/aylıq cəmləri artırır.
// Kolleksiyalar (hamısı yalnız server üçündür, heç nə silinmir):
//   auto_msgs/{src}_{id}          hər mesaj (mətn, vaxt, kim, növ)
//   auto_people/{src}_{pid}       hər yazan/üzv: ad, telefon, ilk/son mesaj, sayğaclar, qrupdadırmı
//   auto_daily/{src}_{day}        günlük cəm: mesaj, sual, link, saatlar, kim neçə yazıb, qoşulan/çıxan, qrup ölçüsü
//   auto_month/{src}_{YYYY-MM}_{pid}  reytinq üçün: hər gün mənalı/qısa mesaj sayı
//   auto_status/{src}             son data, bot vəziyyəti;  auto_status/{src}_members: qrupdakıların siyahısı
//   auto_log                      zaman xətti: yeni üzv, qoşuldu, çıxdı, AI analiz...
import { FieldValue, Timestamp, type DocumentReference, type Firestore } from "firebase-admin/firestore";
import { analyseText, baku, safeId, phone9, type ChatSource, type InGroup, type InMembers, type InMsg, type InPerson } from "@/lib/auto";
import { parseRosterRows, normName, makeMatcher, type RosterRow, type Signal } from "@/lib/score";
import { db } from "./admin";

const digits = (s?: string) => String(s || "").replace(/\D/g, "");

/** Şəxs açarı: telefon məlumdursa "p" + beynəlxalq nömrə, WhatsApp LID-dirsə "l" + id, Discord "d" + id, yalnız ad varsa "n" + ad. */
export function personKey(src: ChatSource, s: Partial<InPerson>): string {
  if (src === "discord") return "d" + safeId(s.id || "");
  let pn = digits(s.pn);
  if (!pn && /@s\.whatsapp\.net$/.test(s.id || "")) pn = digits(s.id);
  if (!pn && /^\+?[\d\s()-]{9,}$/.test(String(s.id || "").trim())) pn = digits(s.id);
  if (pn) return "p" + (pn.length === 9 ? "994" + pn : pn);
  const lid = digits(s.lid) || (/@lid$/.test(s.id || "") ? digits(s.id) : "");
  if (lid) return "l" + lid;
  return "n" + safeId(normName(s.name || s.id || "").replace(/ /g, "_"));
}

type Agg = { msgs: number; m: number; s: number; media: number; q: number; links: number; react: number; replies: number; words: number;
  senders: Map<string, number>; hours: Map<number, number>; kinds: Map<string, number> };
const emptyAgg = (): Agg => ({ msgs: 0, m: 0, s: 0, media: 0, q: 0, links: 0, react: 0, replies: 0, words: 0, senders: new Map(), hours: new Map(), kinds: new Map() });
const inc = (n: number) => FieldValue.increment(n);
const mapInc = (m: Map<string | number, number>) => Object.fromEntries([...m.entries()].map(([k, v]) => [String(k), inc(v)]));

async function commit(d: Firestore, ops: ((b: FirebaseFirestore.WriteBatch) => void)[]) {
  for (let i = 0; i < ops.length; i += 400) {
    const b = d.batch(); for (const op of ops.slice(i, i + 400)) op(b); await b.commit();
  }
}

/** Mesajları yazır. Eyni id-li mesaj ikinci dəfə gəlsə sayılmır. `via: "export"` köhnə ixrac üçündür. */
export async function ingestMessages(src: ChatSource, list: InMsg[], via: "bot" | "export" = "bot") {
  const d = db();
  const seen = new Set<string>();
  const clean = list.filter((m) => m && m.type === "msg" && m.id && Number.isFinite(Number(m.at)) && m.sender?.id).map((m) => {
    const id = safeId(String(m.id)) || safeId(Buffer.from(String(m.id)).toString("hex")).slice(0, 60);
    return { ...m, id, at: Number(m.at), text: String(m.text || "").slice(0, 4000), kind: String(m.kind || (m.text ? "text" : "other")).slice(0, 20) };
  }).filter((m) => m.at > 1.5e12 && m.at < Date.now() + 864e5 && !seen.has(m.id) && seen.add(m.id));
  if (!clean.length) return { written: 0, skipped: list.length };

  const statusRef = d.doc(`auto_status/${src}`);
  const [status, ...snaps] = await d.getAll(statusRef, ...clean.map((m) => d.doc(`auto_msgs/${src}_${m.id}`)));
  // İxrac yalnız botdan əvvəlki dövrü doldurur ki, eyni mesaj iki dəfə sayılmasın.
  const botFrom = (status.get("firstMsgAt") as Timestamp | undefined)?.toMillis() ?? Infinity;
  const fresh = clean.filter((m, i) => !snaps[i].exists && (via === "bot" || m.at < botFrom));
  if (!fresh.length) return { written: 0, skipped: list.length };

  const pid = (m: InMsg) => personKey(src, m.sender);
  const pids = [...new Set(fresh.map(pid))];
  const pSnaps = await d.getAll(...pids.map((p) => d.doc(`auto_people/${src}_${p}`)));
  const people = new Map(pids.map((p, i) => [p, pSnaps[i]]));

  const daily = new Map<string, Agg>(); const month = new Map<string, { pid: string; month: string; name: string; pn9: string; username: string; days: Map<string, { m: number; s: number }> }>();
  const per = new Map<string, { name: string; pn: string; lid: string; username: string; min: number; max: number; msgs: number; q: number; links: number; replies: number; react: number; names: Set<string> }>();
  const ops: ((b: FirebaseFirestore.WriteBatch) => void)[] = [];
  let minAt = Infinity, maxAt = 0;

  for (const m of fresh) {
    const p = pid(m); const { day, hour, wd } = baku(m.at); const a = analyseText(m.kind === "reaction" ? "" : m.text);
    const isReact = m.kind === "reaction"; const isMedia = !isReact && m.kind !== "text";
    minAt = Math.min(minAt, m.at); maxAt = Math.max(maxAt, m.at);
    const name = String(m.sender.name || m.sender.username || "").slice(0, 80);
    const pn = digits(m.sender.pn) || (p.startsWith("p") ? p.slice(1) : "");
    ops.push((b) => b.create(d.doc(`auto_msgs/${src}_${m.id}`), {
      src, id: m.id, at: Timestamp.fromMillis(m.at), day, hour, wd, pid: p, name, pn9: phone9(pn), text: m.text, kind: m.kind,
      q: a.q && !isReact, link: a.link, reply: Boolean(m.reply), mentions: Number(m.mentions || 0), words: a.words, score: isReact ? null : a.score,
      channel: m.channel ? String(m.channel).slice(0, 60) : null, via,
    }));
    const g = daily.get(day) || emptyAgg(); daily.set(day, g);
    if (isReact) g.react++; else {
      g.msgs++; g.words += a.words; if (a.score === "m") g.m++; else if (a.score === "s") g.s++;
      if (isMedia) g.media++; if (a.q) g.q++; if (a.link) g.links++; if (m.reply) g.replies++;
      g.senders.set(p, (g.senders.get(p) || 0) + 1); g.hours.set(hour, (g.hours.get(hour) || 0) + 1);
    }
    g.kinds.set(m.kind, (g.kinds.get(m.kind) || 0) + 1);
    const pr = per.get(p) || { name, pn, lid: digits(m.sender.lid), username: String(m.sender.username || ""), min: m.at, max: m.at, msgs: 0, q: 0, links: 0, replies: 0, react: 0, names: new Set<string>() };
    if (m.at >= pr.max && name) pr.name = name;
    pr.min = Math.min(pr.min, m.at); pr.max = Math.max(pr.max, m.at); if (name) pr.names.add(name);
    if (isReact) pr.react++; else { pr.msgs++; if (a.q) pr.q++; if (a.link) pr.links++; if (m.reply) pr.replies++; }
    per.set(p, pr);
    if (a.score && !isReact) {
      const key = `${day.slice(0, 7)}_${p}`;
      const mo = month.get(key) || { pid: p, month: day.slice(0, 7), name, pn9: phone9(pn), username: String(m.sender.username || ""), days: new Map() };
      const dd = mo.days.get(day) || { m: 0, s: 0 }; dd[a.score]++; mo.days.set(day, dd); if (name) mo.name = name; month.set(key, mo);
    }
  }

  for (const [day, g] of daily) ops.push((b) => b.set(d.doc(`auto_daily/${src}_${day}`), {
    src, day, msgs: inc(g.msgs), m: inc(g.m), s: inc(g.s), media: inc(g.media), q: inc(g.q), links: inc(g.links), react: inc(g.react),
    replies: inc(g.replies), words: inc(g.words), senders: mapInc(g.senders), hours: mapInc(g.hours), kinds: mapInc(g.kinds),
  }, { merge: true }));
  for (const [key, mo] of month) ops.push((b) => b.set(d.doc(`auto_month/${src}_${key}`), {
    src, month: mo.month, pid: mo.pid, name: mo.name, pn9: mo.pn9, ...(mo.username ? { username: mo.username } : {}),
    days: Object.fromEntries([...mo.days.entries()].map(([day, v]) => [day, { m: inc(v.m), s: inc(v.s) }])),
  }, { merge: true }));
  for (const [p, pr] of per) {
    const old = people.get(p); const oFirst = (old?.get("firstAt") as Timestamp | undefined)?.toMillis(); const oLast = (old?.get("lastAt") as Timestamp | undefined)?.toMillis();
    ops.push((b) => b.set(d.doc(`auto_people/${src}_${p}`), {
      src, pid: p, ...(pr.pn ? { pn: pr.pn, pn9: phone9(pr.pn) } : {}), ...(pr.lid ? { lid: pr.lid } : {}), ...(pr.username ? { username: pr.username } : {}),
      ...(!oLast || pr.max >= oLast ? { name: pr.name || old?.get("name") || "", lastAt: Timestamp.fromMillis(pr.max) } : {}),
      ...(!oFirst || pr.min < oFirst ? { firstAt: Timestamp.fromMillis(pr.min) } : {}),
      ...(pr.names.size ? { names: FieldValue.arrayUnion(...[...pr.names].slice(0, 5)) } : {}),
      msgs: inc(pr.msgs), q: inc(pr.q), links: inc(pr.links), replies: inc(pr.replies), react: inc(pr.react),
    }, { merge: true }));
  }
  const oMin = (status.get("firstMsgAt") as Timestamp | undefined)?.toMillis(); const oMax = (status.get("lastMsgAt") as Timestamp | undefined)?.toMillis();
  ops.push((b) => b.set(statusRef, {
    src, lastAt: FieldValue.serverTimestamp(), msgs: inc(fresh.length),
    ...(via === "bot" && (!oMin || minAt < oMin) ? { firstMsgAt: Timestamp.fromMillis(minAt) } : {}),
    ...(!oMax || maxAt > oMax ? { lastMsgAt: Timestamp.fromMillis(maxAt) } : {}),
    ...(via === "export" ? { exportMsgs: inc(fresh.length) } : {}),
  }, { merge: true }));
  await commit(d, ops);
  return { written: fresh.length, skipped: list.length - fresh.length };
}

/** Qrupdakıların siyahısı (bir sənəd). Qoşulan/çıxan həm canlı hadisədən, həm də dövri siyahı müqayisəsindən tapılır, amma bir dəfə yazılır. */
async function membersDoc(d: Firestore, src: ChatSource) {
  const ref = d.doc(`auto_status/${src}_members`); const snap = await ref.get();
  return { ref, ids: new Set<string>((snap.get("ids") as string[]) || []), had: snap.exists, admins: new Set<string>((snap.get("admins") as string[]) || []) };
}

function personFields(src: ChatSource, p: InPerson) {
  const pn = digits(p.pn) || (/@s\.whatsapp\.net$/.test(p.id) ? digits(p.id) : "");
  return { src, ...(pn ? { pn, pn9: phone9(pn) } : {}), ...(digits(p.lid) ? { lid: digits(p.lid) } : {}), ...(p.name ? { name: String(p.name).slice(0, 80) } : {}), ...(p.username ? { username: String(p.username).slice(0, 60) } : {}) };
}

export async function ingestMembers(src: ChatSource, ev: InMembers) {
  const d = db(); const at = Number(ev.at) > 1.5e12 ? Number(ev.at) : Date.now(); const { day } = baku(at);
  const L = await membersDoc(d, src);
  const ops: ((b: FirebaseFirestore.WriteBatch) => void)[] = [];
  let joins = 0, leaves = 0;
  for (const p of (ev.people || []).slice(0, 500)) {
    if (!p?.id) continue;
    const k = personKey(src, p); const ref = d.doc(`auto_people/${src}_${k}`);
    if (ev.action === "add" && !L.ids.has(k)) {
      L.ids.add(k); joins++;
      ops.push((b) => b.set(ref, { ...personFields(src, p), pid: k, inGroup: true, joinedAt: Timestamp.fromMillis(at) }, { merge: true }));
      ops.push((b) => b.create(d.collection("auto_log").doc(), { at: Timestamp.fromMillis(at), src, type: "join", pid: k, text: p.name || "" }));
    } else if (ev.action === "remove" && L.ids.has(k)) {
      L.ids.delete(k); leaves++;
      ops.push((b) => b.set(ref, { ...personFields(src, p), pid: k, inGroup: false, leftAt: Timestamp.fromMillis(at) }, { merge: true }));
      ops.push((b) => b.create(d.collection("auto_log").doc(), { at: Timestamp.fromMillis(at), src, type: "leave", pid: k, text: p.name || "" }));
    } else if (ev.action === "promote" || ev.action === "demote") {
      if (ev.action === "promote") L.admins.add(k); else L.admins.delete(k);
      ops.push((b) => b.create(d.collection("auto_log").doc(), { at: Timestamp.fromMillis(at), src, type: ev.action, pid: k, text: p.name || "" }));
    }
  }
  if (!ops.length) return { written: 0 };
  ops.push((b) => b.set(L.ref, { ids: [...L.ids], admins: [...L.admins], size: L.ids.size, at: FieldValue.serverTimestamp() }, { merge: true }));
  ops.push((b) => b.set(d.doc(`auto_daily/${src}_${day}`), { src, day, joins: inc(joins), leaves: inc(leaves), size: L.ids.size }, { merge: true }));
  await commit(d, ops);
  return { written: ops.length, joins, leaves };
}

/** Qrupun tam siyahısı (bot qoşulanda və hər 30 dəqiqədən bir). Fərq varsa qoşulan/çıxan kimi qeyd olunur. */
export async function ingestGroup(src: ChatSource, ev: InGroup) {
  const d = db(); const at = Number(ev.at) > 1.5e12 ? Number(ev.at) : Date.now(); const { day } = baku(at);
  const L = await membersDoc(d, src);
  const people = (ev.people || []).filter((p) => p?.id).slice(0, 5000);
  const now = new Map(people.map((p) => [personKey(src, p), p]));
  const admins = people.filter((p) => p.admin).map((p) => personKey(src, p));
  const size = Number(ev.size) || now.size;
  const ops: ((b: FirebaseFirestore.WriteBatch) => void)[] = [];
  const added = [...now.keys()].filter((k) => !L.ids.has(k)); const gone = [...L.ids].filter((k) => !now.has(k));
  if (people.length) {
    for (const k of added) {
      const p = now.get(k)!;
      ops.push((b) => b.set(d.doc(`auto_people/${src}_${k}`), { ...personFields(src, p), pid: k, inGroup: true, ...(L.had ? { joinedAt: Timestamp.fromMillis(at) } : {}) }, { merge: true }));
      if (L.had) ops.push((b) => b.create(d.collection("auto_log").doc(), { at: Timestamp.fromMillis(at), src, type: "join", pid: k, text: p.name || "", via: "siyahı" }));
    }
    for (const k of gone) {
      ops.push((b) => b.set(d.doc(`auto_people/${src}_${k}`), { pid: k, src, inGroup: false, leftAt: Timestamp.fromMillis(at) }, { merge: true }));
      ops.push((b) => b.create(d.collection("auto_log").doc(), { at: Timestamp.fromMillis(at), src, type: "leave", pid: k, text: "", via: "siyahı" }));
    }
    if (!L.had) ops.push((b) => b.create(d.collection("auto_log").doc(), { at: Timestamp.fromMillis(at), src, type: "connected", text: `${ev.name || "Qrup"}: ${size} üzv`, }));
    if (added.length || gone.length || !L.had || admins.join() !== [...L.admins].join())
      ops.push((b) => b.set(L.ref, { ids: [...now.keys()], admins, size: now.size, at: FieldValue.serverTimestamp() }, { merge: true }));
  }
  ops.push((b) => b.set(d.doc(`auto_daily/${src}_${day}`), { src, day, size, ...(L.had ? { joins: inc(added.length), leaves: inc(gone.length) } : {}) }, { merge: true }));
  ops.push((b) => b.set(d.doc(`auto_status/${src}`), { src, lastAt: FieldValue.serverTimestamp(), group: { id: ev.id || null, name: ev.name || "", size, at: Timestamp.fromMillis(at) } }, { merge: true }));
  await commit(d, ops);
  return { written: ops.length, joins: L.had ? added.length : 0, leaves: gone.length, size };
}

export async function heartbeat(src: string, info: Record<string, unknown> = {}) {
  const clean: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(info).slice(0, 20)) if (["string", "number", "boolean"].includes(typeof v)) clean[k.slice(0, 30)] = typeof v === "string" ? v.slice(0, 200) : (v as number | boolean);
  await db().doc(`auto_status/${src}`).set({ src, heartbeatAt: FieldValue.serverTimestamp(), bot: clean }, { merge: true });
}

/* ============================ Google Sheets ============================ */
type RowsEvent = { type: "rows"; kind?: string; sheet?: string; headers?: unknown[]; rows?: unknown[][]; full?: boolean; event?: string; day?: string };

const toIso = (v: string) => {
  if (!v) return "";
  if (/^\d{4}-\d{2}-\d{2}T/.test(v)) return v;
  const m = v.match(/^(\d{1,2})([./])(\d{1,2})[./](\d{4})[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?/); // 27.11.2026 16:28:03 və ya 11/27/2026 17:03:28 (Bakı)
  if (m) {
    let dd = m[1], mm = m[3];
    if (m[2] === "/" && Number(m[3]) > 12 || (m[2] === "/" && Number(m[1]) <= 12 && Number(m[3]) <= 12)) { dd = m[3]; mm = m[1]; }
    const t = Date.parse(`${m[4]}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}T${m[5].padStart(2, "0")}:${m[6]}:${m[7] || "00"}+04:00`);
    if (Number.isFinite(t)) return new Date(t).toISOString();
  }
  const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : "";
};

export async function ingestSheets(events: RowsEvent[]) {
  const d = db(); let added = 0, updated = 0, total = 0; const sheets: string[] = [];
  for (const ev of events) {
    if (ev?.type !== "rows" || !Array.isArray(ev.headers) || !Array.isArray(ev.rows)) continue;
    const head = ev.headers.map((h) => String(h ?? "")); const rows = ev.rows.slice(0, 2000).map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? "")) : []));
    sheets.push(String(ev.sheet || "")); total += rows.length;
    if ((ev.kind || "members") === "members") { const r = await upsertRoster(d, parseRosterRows(head, rows)); added += r.added; updated += r.updated; }
    else if (ev.kind === "attendance") await attendance(d, ev, head, rows);
  }
  await d.doc("auto_status/sheets").set({ src: "sheets", lastAt: FieldValue.serverTimestamp(), lastRows: total, sheets, ...(added ? { added: inc(added) } : {}) }, { merge: true });
  return { added, updated, rows: total };
}

const ROSTER_KEYS: (keyof RosterRow)[] = ["name", "phone", "waName", "faculty", "year", "instagram", "tiktok", "linkedin", "github", "kaggle", "joined", "major", "level", "interests", "heard", "discord", "groups"];

async function upsertRoster(d: Firestore, list: RosterRow[]) {
  let added = 0, updated = 0;
  const ops: ((b: FirebaseFirestore.WriteBatch) => void)[] = [];
  for (let i = 0; i < list.length; i += 300) {
    const part = list.slice(i, i + 300);
    const snaps = await d.getAll(...part.map((r) => d.doc(`roster/${r.email}`)));
    part.forEach((raw, j) => {
      const r = { ...raw, joined: toIso(raw.joined) || raw.joined };
      const old = snaps[j];
      const changed = !old.exists || ROSTER_KEYS.some((k) => String(old.get(k) ?? "") !== String(r[k] ?? ""));
      if (!changed) return;
      const ref = snaps[j].ref as DocumentReference;
      ops.push((b) => b.set(ref, { ...r, email: r.email, src: "sheets", updatedAt: FieldValue.serverTimestamp() }, { merge: true }));
      if (!old.exists) {
        added++;
        const at = Date.parse(r.joined) || Date.now(); const { day } = baku(at);
        ops.push((b) => b.create(d.collection("auto_log").doc(), { at: Timestamp.fromMillis(at), src: "sheets", type: "new_member", email: r.email, text: [r.name, r.faculty, r.year ? `${r.year}-ci kurs` : ""].filter(Boolean).join(" · ") }));
        ops.push((b) => b.set(d.doc(`auto_daily/sheets_${day}`), { src: "sheets", day, added: inc(1) }, { merge: true }));
      } else updated++;
    });
  }
  await commit(d, ops);
  return { added, updated };
}

/** Tədbir iştirakı cədvəli (məs. qeydiyyat forması): e-poçt/telefon/ad sütunu ilə üzv tapılır, reytinqə "checkin" kimi düşür. */
async function attendance(d: Firestore, ev: RowsEvent, head: string[], rows: string[][]) {
  const [rosterSnap, aliasSnap] = await Promise.all([d.collection("roster").get(), d.collection("aliases").get()]);
  const match = makeMatcher(rosterSnap.docs.map((x) => x.data() as RosterRow), new Map(aliasSnap.docs.map((a) => [a.id, String(a.get("email"))])));
  const col = (...k: string[]) => head.findIndex((h) => k.some((x) => h.toLowerCase().replace(/\u0307/g, "").includes(x)));
  const iE = col("e-poçt", "email", "mail"), iP = col("nömrə", "telefon", "phone"), iN = col("ad", "name"), iT = col("timestamp", "tarix", "vaxt");
  const signals: Signal[] = []; const unknown: string[] = [];
  for (const r of rows) {
    const who = (iE >= 0 && match.byAny(r[iE] || "")) || (iP >= 0 && match.byAny(r[iP] || "")) || (iN >= 0 && match.byAny(r[iN] || "")) || null;
    const day = /^\d{4}-\d{2}-\d{2}$/.test(ev.day || "") ? ev.day! : baku(Date.parse(toIso(r[iT] || "")) || Date.now()).day;
    if (!who) { unknown.push(r[iE] || r[iN] || r[iP] || "?"); continue; }
    signals.push({ member: who, day, channel: "events", kind: "checkin", n: 1, source: `cədvəl: ${ev.event || ev.sheet}` });
  }
  await d.doc(`imports/auto-sheet-${safeId(ev.sheet || "x")}`).set({
    source: "auto-sheets", auto: true, file: `Avtomatik: ${ev.sheet} (${ev.event || "tədbir"})`, part: 1, parts: 1, count: signals.length,
    from: signals.map((s) => s.day).sort()[0] || "", to: signals.map((s) => s.day).sort().pop() || "", unknown: unknown.slice(0, 200), signals: signals.slice(0, 2500),
    createdAt: FieldValue.serverTimestamp(),
  }, { merge: true });
}
