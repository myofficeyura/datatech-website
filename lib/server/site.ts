// Saytın gündəlik cəmi: `events` kolleksiyasından (lib/track.ts) hər gün üçün bir sənəd: auto_daily/site_{gün}.
// Belə olanda İcmal səhifəsi minlərlə hadisəni yox, gündə bir sənədi oxuyur.
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { lastDays } from "@/lib/auto";
import { db } from "./admin";

const dayStart = (day: string) => Date.parse(`${day}T00:00:00+04:00`);

export async function rollupSiteDay(day: string) {
  const d = db();
  const s = await d.collection("events").where("createdAt", ">=", Timestamp.fromMillis(dayStart(day))).where("createdAt", "<", Timestamp.fromMillis(dayStart(day) + 864e5)).limit(40000).get();
  const ev = s.docs.map((x) => x.data());
  const pv = ev.filter((e) => e.type === "page_view");
  const uniq = (a: typeof ev, k: string) => new Set(a.map((e) => e[k]).filter(Boolean)).size;
  const count = (t: string) => ev.filter((e) => e.type === t).length;
  const doc = {
    src: "site", day, pv: pv.length, visitors: uniq(pv, "vid"), sessions: uniq(pv, "sid"), members: uniq(ev, "uid"),
    signups: count("sign_up"), signins: count("sign_in"), chat: count("chat_question"), forms: count("form_submit"), registers: count("event_register"),
    qr: count("qr_scan"), wa: ev.filter((e) => e.type === "click_out" && String(e.target || "").includes("whatsapp")).length, mobile: pv.filter((e) => e.dev === "mobile").length,
    rolledAt: FieldValue.serverTimestamp(),
  };
  await d.doc(`auto_daily/site_${day}`).set(doc, { merge: true });
  return doc;
}

/** Dünən və son 14 gündən hələ cəmlənməmiş günlər. */
export async function rollupSite() {
  const d = db();
  const days = lastDays(15).slice(0, -1);
  const snaps = await d.getAll(...days.map((x) => d.doc(`auto_daily/site_${x}`)));
  const todo = days.filter((x, i) => !snaps[i].exists || x === days[days.length - 1]);
  for (const x of todo) await rollupSiteDay(x);
  return { days: todo.length };
}
