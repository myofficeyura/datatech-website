// İcmal: bütün mənbələrin datasını bir cavabda yığır (admin panelinin "İcmal" bölməsi üçün).
// Oxumaları azaltmaq üçün əsasən gündəlik cəm sənədləri (auto_daily) oxunur; mesajların özü yalnız son 7 gün üçün.
import { Timestamp, type DocumentSnapshot } from "firebase-admin/firestore";
import { baku, lastDays, maskPhone, phone9, topWords, type ChatSource } from "@/lib/auto";
import type { RosterRow } from "@/lib/score";
import { db } from "./admin";
import { aiReady } from "./ai";

const ms = (v: unknown) => (v instanceof Timestamp ? v.toMillis() : typeof v === "string" ? Date.parse(v) || null : null);
const tally = (vals: string[]) => { const m = new Map<string, number>(); for (const v of vals) { const k = (v || "").trim(); if (k) m.set(k, (m.get(k) || 0) + 1); } return [...m.entries()].sort((a, b) => b[1] - a[1]); };
import { groupIds } from "@/lib/subgroups";
const GROUP_NAMES: Record<string, string> = { baslangic: "AI ilə data analizi", analitika: "Data Science", ml: "Machine Learning", genai: "Generative AI və LLM", yaris: "Yarış komandası" };
const splitTally = (vals: string[]) => tally(vals.flatMap((v) => (v || "").split(/[,;]\s*/)));

let cache: { at: number; data: unknown } | null = null;

export async function buildSummary(force = false) {
  if (!force && cache && Date.now() - cache.at < 30_000) return cache.data;
  const d = db();
  const DAYS = lastDays(90); const now = Date.now();
  const dailyIds = (src: string) => DAYS.map((x) => d.doc(`auto_daily/${src}_${x}`));
  const socialIds = (p: string) => DAYS.slice(-60).map((x) => d.doc(`auto_social/${p}_${x}`));
  const since7 = Timestamp.fromMillis(now - 7 * 864e5);

  const [rosterSnap, statusSnaps, waDaily, dcDaily, siteDaily, shDaily, igDaily, ttDaily, peopleSnap, msgSnap, insightSnap, logSnap, itemsSnap, sessionsSnap, usersCount, regCount, todayEvents] = await Promise.all([
    d.collection("roster").get(),
    d.getAll(...["sheets", "whatsapp", "discord", "instagram", "tiktok", "cron", "whatsapp_members", "discord_members", "site"].map((s) => d.doc(`auto_status/${s}`))),
    d.getAll(...dailyIds("whatsapp")), d.getAll(...dailyIds("discord")), d.getAll(...dailyIds("site")), d.getAll(...dailyIds("sheets")),
    d.getAll(...socialIds("instagram")), d.getAll(...socialIds("tiktok")),
    d.collection("auto_people").limit(5000).get(),
    d.collection("auto_msgs").where("at", ">=", since7).orderBy("at", "desc").limit(4000).get(),
    d.collection("auto_insights").orderBy("at", "desc").limit(8).get(),
    d.collection("auto_log").orderBy("at", "desc").limit(80).get(),
    d.collection("auto_social_items").orderBy("seenAt", "desc").limit(40).get(),
    d.collection("sessions").get(),
    d.collection("users").count().get().then((x) => x.data().count).catch(() => null),
    d.collection("registrations").count().get().then((x) => x.data().count).catch(() => null),
    d.collection("events").where("createdAt", ">=", Timestamp.fromMillis(Date.parse(`${baku(now).day}T00:00:00+04:00`))).count().get().then((x) => x.data().count).catch(() => null),
  ]);

  const status = Object.fromEntries(statusSnaps.map((s) => [s.id, s.exists ? jsonify(s.data()) : null])) as Record<string, Record<string, unknown> | null>;

  /* ---------------- Üzvlər (Google Form) ---------------- */
  const roster = rosterSnap.docs.map((x) => x.data() as RosterRow & { src?: string });
  const joinedMs = roster.map((r) => Date.parse(r.joined || "")).filter(Number.isFinite);
  const perDay = new Map<string, number>(); for (const t of joinedMs) { const k = baku(t).day; perDay.set(k, (perDay.get(k) || 0) + 1); }
  const before = joinedMs.filter((t) => baku(t).day < DAYS[0]).length + roster.filter((r) => !Number.isFinite(Date.parse(r.joined || ""))).length;
  const rosterPhones = new Map(roster.filter((r) => r.phone).map((r) => [phone9(r.phone), r]));

  /* ---------------- Söhbət qrupları ---------------- */
  const people = peopleSnap.docs.map((x) => x.data());
  const msgs7 = msgSnap.docs.map((x) => x.data());
  const chat = (src: ChatSource, daily: DocumentSnapshot[]) => {
    const pp = people.filter((p) => p.src === src);
    const byPid = new Map(pp.map((p) => [String(p.pid), p]));
    const nameOf = (pid: string) => {
      const p = byPid.get(pid); const r = p?.pn9 ? rosterPhones.get(String(p.pn9)) : null;
      return { name: r?.name || String(p?.name || "") || (pid.startsWith("p") ? maskPhone(pid.slice(1)) : "Naməlum"), email: r?.email || null, form: Boolean(r) };
    };
    const days = DAYS.map((day, i) => {
      const x = daily[i].data() || {};
      return { day, msgs: x.msgs || 0, m: x.m || 0, s: x.s || 0, media: x.media || 0, q: x.q || 0, links: x.links || 0, react: x.react || 0,
        replies: x.replies || 0, joins: x.joins || 0, leaves: x.leaves || 0, size: x.size ?? null, senders: Object.keys(x.senders || {}).length, _s: (x.senders || {}) as Record<string, number>, _h: (x.hours || {}) as Record<string, number>, _k: (x.kinds || {}) as Record<string, number> };
    });
    const range = (n: number) => days.slice(-n);
    const sumSenders = (list: typeof days) => { const m = new Map<string, number>(); for (const x of list) for (const [k, v] of Object.entries(x._s)) m.set(k, (m.get(k) || 0) + v); return m; };
    const s30 = sumSenders(range(30)), s7 = sumSenders(range(7)), sPrev = sumSenders(days.slice(-60, -30)), s14 = sumSenders(range(14));
    const hours = Array.from({ length: 24 }, (_, h) => range(30).reduce((a, x) => a + (x._h[String(h)] || 0), 0));
    const weekdays = Array.from({ length: 7 }, (_, w) => range(30).filter((x) => (new Date(x.day + "T12:00:00Z").getUTCDay() + 6) % 7 === w).reduce((a, x) => a + x.msgs, 0));
    const kinds: Record<string, number> = {}; for (const x of range(30)) for (const [k, v] of Object.entries(x._k)) kinds[k] = (kinds[k] || 0) + v;
    const m7 = msgs7.filter((m) => m.src === src);
    const per7 = new Map<string, { q: number; links: number; replies: number; media: number }>();
    for (const m of m7) { if (m.kind === "reaction") continue; const o = per7.get(m.pid) || { q: 0, links: 0, replies: 0, media: 0 }; if (m.q) o.q++; if (m.link) o.links++; if (m.reply) o.replies++; if (m.kind !== "text") o.media++; per7.set(m.pid, o); }
    const top = [...s30.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([pid, n]) => ({ pid, ...nameOf(pid), msgs30: n, msgs7: s7.get(pid) || 0, ...(per7.get(pid) || { q: 0, links: 0, replies: 0, media: 0 }),
      last: ms(byPid.get(pid)?.lastAt) }));
    const fading = [...sPrev.entries()].filter(([pid, n]) => n >= 5 && !s14.has(pid)).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([pid, n]) => ({ pid, ...nameOf(pid), before: n, last: ms(byPid.get(pid)?.lastAt) }));
    const members = status[`${src}_members`]; const ids = ((members?.ids as string[]) || []);
    const groupPn = new Set(ids.filter((k) => k.startsWith("p")).map((k) => k.slice(-9)));
    const notInForm = ids.filter((k) => k.startsWith("p") && !rosterPhones.has(k.slice(-9))).map((k) => ({ pid: k, name: String(byPid.get(k)?.name || ""), phone: maskPhone(k.slice(1)), msgs: Number(byPid.get(k)?.msgs || 0) }))
      .sort((a, b) => b.msgs - a.msgs);
    const formNotInGroup = ids.length ? roster.filter((r) => r.phone && !groupPn.has(phone9(r.phone))).map((r) => ({ name: r.name, email: r.email, joined: r.joined })) : [];
    const insight = insightSnap.docs.map((x) => jsonify(x.data())).find((x) => x.src === src) || null;
    return {
      days: days.map(({ _s, _h, _k, ...x }) => { void _s; void _h; void _k; return x; }),
      totals: { msgs7: range(7).reduce((a, x) => a + x.msgs, 0), msgsPrev7: days.slice(-14, -7).reduce((a, x) => a + x.msgs, 0), msgs30: range(30).reduce((a, x) => a + x.msgs, 0),
        active7: s7.size, active30: s30.size, activePrev30: sPrev.size, joins30: range(30).reduce((a, x) => a + x.joins, 0), leaves30: range(30).reduce((a, x) => a + x.leaves, 0),
        q7: range(7).reduce((a, x) => a + x.q, 0), people: pp.length, size: (status[src]?.group as { size?: number } | undefined)?.size ?? (members?.size as number | undefined) ?? null,
        lidOnly: ids.filter((k) => k.startsWith("l")).length },
      hours, weekdays, kinds, top, fading, notInForm: notInForm.slice(0, 200), notInFormCount: notInForm.length, formNotInGroup: formNotInGroup.slice(0, 200), formNotInGroupCount: formNotInGroup.length,
      keywords: topWords(m7.filter((m) => m.kind !== "reaction").map((m) => String(m.text || "")), 40),
      recent: m7.filter((m) => m.kind !== "reaction").slice(0, 40).map((m) => ({ at: ms(m.at), ...nameOf(m.pid), text: String(m.text || "").slice(0, 300), kind: m.kind, q: Boolean(m.q) })),
      insight,
    };
  };

  /* ---------------- Sayt, tədbirlər, sosial ---------------- */
  const site = DAYS.map((day, i) => { const x = siteDaily[i].data() || {}; return { day, pv: x.pv || 0, visitors: x.visitors || 0, signups: x.signups || 0, chat: x.chat || 0, forms: x.forms || 0, wa: x.wa || 0, qr: x.qr || 0, members: x.members || 0, done: siteDaily[i].exists }; });
  const sessions = sessionsSnap.docs.map((x) => ({ id: x.id, ...x.data() })) as { id: string; title?: string; day?: string; kind?: string; start?: string }[];
  const recentSessions = sessions.sort((a, b) => String(b.day).localeCompare(String(a.day))).slice(0, 12);
  const counts = await Promise.all(recentSessions.map((s) => d.collection("checkins").where("code", "==", s.id).count().get().then((x) => x.data().count).catch(() => 0)));
  const social = (rows: DocumentSnapshot[], p: string) => ({
    series: rows.filter((r) => r.exists).map((r) => ({ day: String(r.get("day")), followers: Number(r.get("followers") || 0), likes: Number(r.get("likes") || 0), views: Number(r.get("views") || 0) })),
    latest: status[p]?.last || null, error: status[p]?.error || null, lastAt: status[p]?.lastAt || null,
    items: itemsSnap.docs.map((x) => x.data()).filter((x) => x.platform === p).slice(0, 12).map(jsonify),
  });

  const chats = { whatsapp: chat("whatsapp", waDaily), discord: chat("discord", dcDaily) };
  // Qrup siyahısının özü (telefon nömrələri) brauzerə göndərilmir.
  for (const k of ["whatsapp_members", "discord_members"]) if (status[k]) status[k] = { size: status[k]!.size ?? null, at: status[k]!.at ?? null };

  const data = {
    ok: true, at: now,
    setup: { admin: true, ai: aiReady(), cron: Boolean(process.env.CRON_SECRET) },
    status,
    members: {
      total: roster.length, fromSheets: roster.filter((r) => r.src === "sheets").length,
      new7: joinedMs.filter((t) => now - t < 7 * 864e5).length, new30: joinedMs.filter((t) => now - t < 30 * 864e5).length,
      before, days: DAYS.map((day) => [day, perDay.get(day) || 0] as [string, number]),
      faculty: tally(roster.map((r) => r.faculty)), year: tally(roster.map((r) => r.year)), level: tally(roster.map((r) => r.level || "")),
      major: tally(roster.map((r) => r.major || "")).slice(0, 15), interests: splitTally(roster.map((r) => r.interests || "")).slice(0, 15), heard: splitTally(roster.map((r) => r.heard || "")).slice(0, 12), groups: tally(roster.flatMap((r) => groupIds(r.groups || "").map((id) => GROUP_NAMES[id] || id))),
      withInstagram: roster.filter((r) => r.instagram).length, withLinkedin: roster.filter((r) => r.linkedin).length, withGithub: roster.filter((r) => r.github).length,
      siteAccounts: usersCount,
      latest: [...roster].sort((a, b) => (Date.parse(b.joined || "") || 0) - (Date.parse(a.joined || "") || 0)).slice(0, 10).map((r) => ({ name: r.name, faculty: r.faculty, year: r.year, joined: r.joined })),
      sheetsDays: DAYS.map((day, i) => [day, Number(shDaily[i].get("added") || 0)] as [string, number]),
    },
    chats,
    site: { days: site, todayEvents },
    events: { sessions: recentSessions.map((s, i) => ({ id: s.id, title: s.title || "", day: s.day || "", kind: s.kind || "event", n: counts[i] })), registrations: regCount },
    social: { instagram: social(igDaily, "instagram"), tiktok: social(ttDaily, "tiktok") },
    log: logSnap.docs.map((x) => jsonify(x.data())),
  };
  cache = { at: Date.now(), data };
  return data;
}

/** Firestore Timestamp → millisaniyə (JSON üçün). */
function jsonify(o: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o || {})) {
    if (v instanceof Timestamp) out[k] = v.toMillis();
    else if (Array.isArray(v)) out[k] = v.map((x) => (x && typeof x === "object" && !(x instanceof Timestamp) ? jsonify(x as Record<string, unknown>) : x instanceof Timestamp ? x.toMillis() : x));
    else if (v && typeof v === "object") out[k] = jsonify(v as Record<string, unknown>);
    else out[k] = v;
  }
  return out;
}
