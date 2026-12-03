// Saytdakı /reytinq səhifəsi üçün ictimai reytinq (stats/rating). Gecə cron-u hesablayır; admin paneli də açılanda yeniləyir.
import { Timestamp } from "firebase-admin/firestore";
import { baku } from "@/lib/auto";
import { computeMonth, type RosterRow } from "@/lib/score";
import { buildSignals, publicRows } from "@/lib/scoreBuild";
import { db } from "./admin";

const monthStart = (m: string) => { const [y, mo] = m.split("-").map(Number); return Date.UTC(y, mo - 1, 1) - 4 * 36e5; };
const shift = (m: string, k: number) => { const [y, mo] = m.split("-").map(Number); return new Date(Date.UTC(y, mo - 1 + k, 1)).toISOString().slice(0, 7); };

export async function publishRating() {
  const d = db(); const month = baku(Date.now()).day.slice(0, 7); const prev = shift(month, -1);
  type Doc = Record<string, unknown> & { id: string };
  const all = async (c: string): Promise<Doc[]> => (await d.collection(c).get()).docs.map((x) => ({ id: x.id, ...x.data() }));
  const [imports, users, checkins, sessions, roster, ev] = await Promise.all([
    all("imports"), all("users"), all("checkins"), all("sessions"), all("roster"),
    d.collection("events").where("createdAt", ">=", Timestamp.fromMillis(monthStart(prev))).where("createdAt", "<", Timestamp.fromMillis(monthStart(shift(month, 1)))).limit(60000).get(),
  ]);
  const events: Doc[] = ev.docs.map((x) => ({ id: x.id, ...x.data() }));
  const signals = buildSignals({ imports, users, events, checkins, sessions });
  const names = new Map<string, string>();
  for (const u of users) if (u.email) names.set(String(u.email).toLowerCase(), String(u.name || u.email));
  for (const r of roster as unknown as RosterRow[]) if (r.email) names.set(r.email, r.name || r.email);
  const now = computeMonth(month, signals, names), before = computeMonth(prev, signals, names);
  await d.doc("stats/rating").set({ month, rows: publicRows(now, users), prevMonth: prev, prevTop: publicRows(before, users, 3), prevRows: publicRows(before, users), by: "cron", at: new Date().toISOString() });
  return { month, members: now.length, events: events.length };
}
