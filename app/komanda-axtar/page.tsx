"use client";
// Komanda yoldaşı tap: üzv getmək istədiyi hakaton/yarışı seçir, bacarığını və əlaqəsini yazır.
// Eyni tədbirə gedənlər bir yerdə görünür. Tədbirlər: saytdakı tədbirlər + "Fürsətlər" səhifəsindəki açıq yarış və hakatonlar.
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { deleteDoc, doc } from "firebase/firestore";
import { EVENTS } from "@/lib/data";
import { useLang } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { fb } from "@/lib/firebase";
import { addRecord, listRecords, toDate, type Rec } from "@/lib/store";
import { PageHead, SignInGate } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/Shell";

const OTHER = "__other";
const ROLES = ["Data analitik", "ML / AI", "Backend", "Frontend", "Mobil", "Dizayn (UI/UX)", "Biznes / təqdimat", "Hələ öyrənirəm"];

function Finder() {
  const { lang } = useLang();
  const az = lang === "az";
  const { user } = useAuth();
  const toast = useToast();
  const sp = useSearchParams();
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [opps, setOpps] = useState<{ title: string; deadline: string; type: string }[]>([]);
  const [filter, setFilter] = useState(sp.get("event") || "");
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ event: sp.get("event") || "", other: "", kind: "looking", roles: [] as string[], text: "", contact: "" });

  const load = () => listRecords("teamPosts", { order: "createdAt", dir: "desc", limit: 200 }).then(setRows).catch(() => setRows([]));
  useEffect(() => { load(); fetch("/api/opps").then((r) => r.json()).then((j) => setOpps(j.items || [])).catch(() => {}); }, []);

  // Seçim siyahısı: gələcək DataTech tədbirləri + açıq yarış/hakatonlar.
  const options = useMemo(() => {
    const today = new Date(Date.now() + 4 * 36e5).toISOString().slice(0, 10);
    const ev = EVENTS.filter((e) => !e.past && e.date >= today).map((e) => (az ? e.title.az : e.title.en));
    const op = opps.filter((o) => ["hakaton", "yarış"].includes(o.type)).map((o) => o.title);
    return [...new Set([...ev, ...op])];
  }, [opps, az]);

  // Köhnə elanlar (60 gündən çox) göstərilmir.
  const live = (rows || []).filter((r) => { const d = toDate(r.createdAt); return !d || Date.now() - d.getTime() < 60 * 864e5; });
  const groups = useMemo(() => { const m = new Map<string, number>(); for (const r of live) { const k = String(r.event || "Digər"); m.set(k, (m.get(k) || 0) + 1); } return [...m.entries()].sort((a, b) => b[1] - a[1]); }, [live]);
  const shown = live.filter((r) => !filter || String(r.event || "Digər") === filter);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const event = (f.event === OTHER ? f.other : f.event).trim();
    if (!event) { toast(az ? "Tədbiri seç və ya yaz" : "Pick an event"); return; }
    setBusy(true);
    try {
      await addRecord("teamPosts", { event: event.slice(0, 120), kind: f.kind, skills: f.roles.join(", ").slice(0, 200), text: f.text.slice(0, 600), contact: f.contact.slice(0, 120), name: user?.name || "" });
      (await import("@/lib/track")).track("form_submit", { label: "teamPosts" });
      toast(az ? "Elanın yerləşdirildi" : "Posted"); setF({ ...f, text: "", roles: [] }); setFilter(event); load();
    } catch { toast(az ? "Alınmadı, yenidən yoxla" : "Failed, try again"); }
    setBusy(false);
  };
  const remove = async (r: Rec) => {
    const x = fb();
    try { if (x) await deleteDoc(doc(x.db, "teamPosts", r.id)); else localStorage.setItem("dt-demo-teamPosts", JSON.stringify((rows || []).filter((y) => y.id !== r.id))); load(); toast(az ? "Elan silindi" : "Removed"); }
    catch { toast(az ? "Silinmədi" : "Failed"); }
  };
  const toggleRole = (r: string) => setF({ ...f, roles: f.roles.includes(r) ? f.roles.filter((x) => x !== r) : [...f.roles, r] });
  const ago = (r: Rec) => { const d = toDate(r.createdAt); if (!d) return ""; const days = Math.floor((Date.now() - d.getTime()) / 864e5); return days < 1 ? (az ? "bu gün" : "today") : az ? `${days} gün əvvəl` : `${days}d ago`; };

  return (
    <>
      <PageHead eyebrow={az ? "Komanda tap" : "Team finder"} title={az ? "Hakatona komanda yoldaşı tap" : "Find a hackathon teammate"}
        lead={az ? "Getmək istədiyin hakatonu və ya yarışı seç, nə bacardığını yaz. Eyni tədbirə gedənlər burada bir-birini tapır." : "Pick the hackathon you want to join and say what you can do. People going to the same event find each other here."} />

      <div className="tf-wrap">
        <section className="panel box tf-form">
          <h3>{az ? "Elan yerləşdir" : "Post"}</h3>
          <SignInGate why={az ? "Elan yerləşdirmək üçün BMU hesabınla daxil ol." : "Sign in with your BEU account to post."}>
            <form className="stack" style={{ gap: 12 }} onSubmit={submit}>
              <label className="tf-l">{az ? "Hansı tədbirə gedirsən?" : "Which event?"}
                <select className="input" value={f.event} onChange={(e) => setF({ ...f, event: e.target.value })} required>
                  <option value="">{az ? "Seç…" : "Choose…"}</option>
                  {options.map((o) => <option key={o} value={o}>{o}</option>)}
                  <option value={OTHER}>{az ? "Siyahıda yoxdur, özüm yazım" : "Not listed, I'll type it"}</option>
                </select>
              </label>
              {f.event === OTHER && <input className="input" placeholder={az ? "Tədbirin adı" : "Event name"} value={f.other} onChange={(e) => setF({ ...f, other: e.target.value })} required />}
              <div className="tabs tf-kind">
                {[["looking", az ? "Komanda axtarıram" : "I need a team"], ["recruiting", az ? "Komandama adam axtarıram" : "My team needs people"]].map(([k, v]) =>
                  <button key={k} type="button" className={f.kind === k ? "on" : ""} onClick={() => setF({ ...f, kind: k })}>{v}</button>)}
              </div>
              <div className="tf-l">{f.kind === "looking" ? (az ? "Nə bacarırsan?" : "What can you do?") : (az ? "Kim lazımdır?" : "Who do you need?")}
                <div className="tf-roles">{ROLES.map((r) => <button key={r} type="button" className={f.roles.includes(r) ? "on" : ""} onClick={() => toggleRole(r)}>{r}</button>)}</div>
              </div>
              <textarea className="input" rows={3} placeholder={az ? "Qısa: təcrübən, ideyan, nə qədər vaxt ayıra bilərsən…" : "Short: your experience, idea, availability…"} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} required />
              <input className="input" placeholder={az ? "Əlaqə: WhatsApp nömrəsi, Telegram və ya Instagram" : "Contact: WhatsApp, Telegram or Instagram"} value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} required />
              <button className="btn pri" disabled={busy}>{busy ? "…" : az ? "Elanı yerləşdir" : "Post"}</button>
            </form>
          </SignInGate>
        </section>

        <section className="stack" style={{ gap: 14 }}>
          <div className="opp-filters">
            <button type="button" className={!filter ? "on" : ""} onClick={() => setFilter("")}>{az ? "Hamısı" : "All"}<span>{live.length}</span></button>
            {groups.map(([k, n]) => <button key={k} type="button" className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>{k}<span>{n}</span></button>)}
          </div>
          {rows === null && <div className="empty">{az ? "Yüklənir…" : "Loading…"}</div>}
          {rows && shown.length === 0 && <div className="panel empty"><Icon name="people" /><b>{az ? "Hələ elan yoxdur" : "No posts yet"}</b><p>{az ? "İlk elanı sən yerləşdir, başqaları səni tapsın." : "Be the first to post."}</p></div>}
          <div className="tf-grid">
            {shown.map((r) => (
              <article key={r.id} className="panel tf-card">
                <div className="opp-top">
                  <span className={"tag" + (r.kind === "recruiting" ? " a" : " g")}>{r.kind === "recruiting" ? (az ? "Komandaya adam axtarır" : "Recruiting") : (az ? "Komanda axtarır" : "Looking for a team")}</span>
                  <span className="note">{ago(r)}</span>
                </div>
                <b className="tf-name">{String(r.name || "")}</b>
                {r.event ? <span className="tf-event"><Icon name="bolt" size={14} />{String(r.event)}</span> : null}
                {r.skills ? <div className="tf-skills">{String(r.skills).split(",").map((s) => s.trim()).filter(Boolean).map((s) => <span key={s}>{s}</span>)}</div> : null}
                <p className="muted" style={{ fontSize: 14 }}>{String(r.text || "")}</p>
                <div className="tf-contact"><Icon name="mail" size={15} /><span style={{ userSelect: "all" }}>{String(r.contact || "")}</span></div>
                {user && (r.uid === user.uid || user.isAdmin) && <button type="button" className="linkbtn" style={{ alignSelf: "flex-start", fontSize: 13 }} onClick={() => remove(r)}>{az ? "Komanda tapıldı, elanı sil" : "Found a team, remove"}</button>}
              </article>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}

export default function TeamFinder() {
  return <Suspense fallback={<div className="empty">…</div>}><Finder /></Suspense>;
}
