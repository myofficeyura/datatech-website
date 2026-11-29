// Reytinq siqnallarını bütün mənbələrdən yığır. Həm admin paneli (brauzer), həm gecə cron-u (server) eyni kodu işlədir,
// ona görə admin paneldəki reytinq ilə saytdakı /reytinq səhifəsi həmişə eynidir.
import { CHANNELS, mergeImports, type MemberScore, type Signal } from "./score";

type Doc = Record<string, unknown> & { id: string };
export type SignalData = { imports: Doc[]; users: Doc[]; events: Doc[]; checkins: Doc[]; sessions: Doc[] };

function toDate(v: unknown): Date | null {
  if (!v) return null;
  if (typeof v === "string") return new Date(v);
  if (v instanceof Date) return v;
  const t = v as { toDate?: () => Date; toMillis?: () => number };
  return t.toDate ? t.toDate() : t.toMillis ? new Date(t.toMillis()) : null;
}

/** Bütün mənbələri siqnala çevirir: importlar (WhatsApp, sosial, əl ilə), sayt hadisələri, QR check-in, dəvətlər. */
export function buildSignals(d: SignalData): Signal[] {
  const byUid = new Map(d.users.map((u) => [u.id, u]));
  const emailOf = (uid?: unknown) => { const u = uid ? byUid.get(String(uid)) : null; return u?.email ? String(u.email).toLowerCase() : null; };
  const imported = mergeImports(d.imports.filter((i) => i.active !== false).map((i) => (i.signals as Signal[]) || []));

  // Sayt: hər aktiv gün, çatbot sualı, səhifə baxışı, tədbirə qeydiyyat, form, qiymət.
  const site = new Map<string, Signal>();
  const add = (member: string, day: string, channel: Signal["channel"], kind: string, n = 1, once = false) => {
    const k = `${member}|${day}|${kind}`; const o = site.get(k);
    if (o) { if (!once) o.n += n; } else site.set(k, { member, day, channel, kind, n, source: "sayt" });
  };
  for (const e of d.events) {
    const m = emailOf(e.uid); const day = String(e.day || ""); if (!m || !day) continue;
    add(m, day, "web", "web_day", 1, true);
    if (e.type === "page_view") add(m, day, "web", "page_view");
    else if (e.type === "chat_question") add(m, day, "web", "chat");
    else if (e.type === "event_register") add(m, day, "events", "register");
    else if (e.type === "form_submit") add(m, day, "contrib", e.label === "feedback" ? "feedback" : "form");
    else if (e.type === "rating") add(m, day, "contrib", "feedback");
  }

  // QR check-in: tədbir və dərs. Başlamadan 10 dəq. sonraya qədər gələn "vaxtında" sayılır.
  const sess = new Map(d.sessions.map((s) => [s.id, s]));
  const ci: Signal[] = [];
  for (const c of d.checkins) {
    const s = sess.get(String(c.code)); if (!s) continue;
    const m = String(c.email || emailOf(c.uid) || "").toLowerCase(); if (!m) continue;
    const day = String(s.day); const lesson = s.kind === "lesson";
    ci.push({ member: m, day, channel: lesson ? "lessons" : "events", kind: lesson ? "lesson" : "checkin", n: 1, source: "check-in" });
    const at = toDate(c.updatedAt) || toDate(c.at); const start = s.start ? new Date(`${day}T${s.start}:00+04:00`) : null;
    if (!lesson && at && start && at.getTime() <= start.getTime() + 10 * 6e4) ci.push({ member: m, day, channel: "events", kind: "ontime", n: 1, source: "check-in" });
  }

  const all = [...imported, ...site.values(), ...ci];

  // Dəvət: dəvət etdiyi üzv həmin ay aktiv olubsa, dəvət edənə +10 (üzvün ayın ilk aktiv günü).
  const firstDay = new Map<string, string>();
  for (const s of all) { const k = `${s.member}|${s.day.slice(0, 7)}`; const o = firstDay.get(k); if (!o || s.day < o) firstDay.set(k, s.day); }
  const byRef = new Map(d.users.filter((u) => u.refCode).map((u) => [String(u.refCode), u]));
  for (const u of d.users) {
    const ref = u.referredBy ? byRef.get(String(u.referredBy)) : null; const me = emailOf(u.id); const them = ref ? emailOf(ref.id) : null;
    if (!me || !them || me === them) continue;
    for (const [k, day] of firstDay) if (k.startsWith(me + "|")) all.push({ member: them, day, channel: "referral", kind: "referral_active", n: 1, source: "dəvət" });
  }
  return all;
}


export type PublicRow = { rank: number; name: string; uid: string | null; total: number; days: number; top: string[] };

/** Saytda göstərilən ictimai reytinq: e-poçt yoxdur, yalnız ad, bal və ən güclü kanallar. */
export function publicRows(scores: MemberScore[], users: Doc[], n = 50): PublicRow[] {
  const uidByEmail = new Map(users.filter((u) => u.email).map((u) => [String(u.email).toLowerCase(), u.id]));
  return scores.slice(0, n).map((r, i) => ({
    rank: i + 1, name: r.name.includes("@") ? r.name.split("@")[0] : r.name, uid: uidByEmail.get(r.member) || null, total: r.total, days: r.activeDays,
    top: CHANNELS.map((c) => [c.az, r.channels[c.id].pts / c.weight] as const).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 2).map((x) => x[0]),
  }));
}
