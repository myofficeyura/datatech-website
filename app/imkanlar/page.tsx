"use client";
import { useEffect, useMemo, useState } from "react";
import { useLang } from "@/lib/i18n";
import { PageHead } from "@/components/ui";
import { Icon } from "@/components/Icon";

const TKEY: Record<string, string> = { "yarış": "c", hakaton: "h", "təlim": "t", "təcrübə": "i", "könüllülük": "v", "təqaüd": "s", "tədbir": "e" };
const TICON: Record<string, string> = { "yarış": "trophy", hakaton: "code", "təlim": "book", "təcrübə": "brief", "könüllülük": "hand", "təqaüd": "star", "tədbir": "cal" };
type Opp = { id: string; title: string; org: string; type: string; deadline: string; link: string; desc: string; place: string; online: boolean; image?: string; page?: string; source: string };

const TYPES: [string, string, string][] = [
  ["", "Hamısı", "All"], ["yarış", "Yarışlar", "Competitions"], ["hakaton", "Hakatonlar", "Hackathons"], ["təlim", "Təlimlər", "Trainings"],
  ["təcrübə", "Təcrübə proqramları", "Internships"], ["könüllülük", "Könüllülük", "Volunteering"], ["təqaüd", "Təqaüdlər", "Scholarships"], ["tədbir", "Tədbirlər", "Events"],
];

const AZM = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avqust", "sentyabr", "oktyabr", "noyabr", "dekabr"];
const ENM = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const ONE: Record<string, [string, string]> = { "yarış": ["Yarış", "Competition"], hakaton: ["Hakaton", "Hackathon"], "təlim": ["Təlim", "Training"], "təcrübə": ["Təcrübə", "Internship"],
  "könüllülük": ["Könüllülük", "Volunteering"], "təqaüd": ["Təqaüd", "Scholarship"], "tədbir": ["Tədbir", "Event"] };

function daysLeft(d: string) {
  if (!d) return null;
  const today = new Date(Date.now() + 4 * 36e5).toISOString().slice(0, 10);
  return Math.round((Date.parse(d) - Date.parse(today)) / 864e5);
}

export default function Opportunities() {
  const { lang } = useLang();
  const az = lang === "az";
  const [items, setItems] = useState<Opp[] | null>(null);
  const [type, setType] = useState("");
  useEffect(() => { fetch("/api/opps", { cache: "no-store" }).then((r) => r.json()).then((j) => setItems(j.items || [])).catch(() => setItems([])); }, []);
  const counts = useMemo(() => { const m = new Map<string, number>(); for (const o of items || []) m.set(o.type, (m.get(o.type) || 0) + 1); return m; }, [items]);
  const list = (items || []).filter((o) => !type || o.type === type);
  const fmt = (d: string) => `${Number(d.slice(8, 10))} ${(az ? AZM : ENM)[Number(d.slice(5, 7)) - 1]}`;

  return (
    <>
      <PageHead eyebrow={az ? "Fürsətlər" : "Opportunities"} title={az ? "Yarışlar, hakatonlar, təcrübə proqramları" : "Competitions, hackathons, internships"}
        lead={az ? "Tələbələr üçün qeydiyyatı açıq fürsətlər. AI hər gün yenilərini tapır, qeydiyyatı bitənlər avtomatik yığışdırılır." : "Open opportunities for students. AI finds new ones every day; closed ones are removed automatically."} />
      <div className="opp-filters" role="tablist">
        {TYPES.filter(([k]) => !k || counts.get(k)).map(([k, a, e]) => (
          <button key={k} type="button" role="tab" aria-selected={type === k} className={type === k ? "on" : ""} onClick={() => setType(k)}>
            {az ? a : e}{k ? <span>{counts.get(k)}</span> : items?.length ? <span>{items.length}</span> : null}
          </button>
        ))}
      </div>
      {items === null && <div className="empty">{az ? "Yüklənir…" : "Loading…"}</div>}
      {items?.length === 0 && <div className="panel empty"><Icon name="bolt" /><b>{az ? "Hazırda açıq fürsət yoxdur" : "No open opportunities right now"}</b><p>{az ? "AI hər gün axtarır. Tezliklə burada olacaq." : "AI searches every day. Check back soon."}</p></div>}
      <div className="opp-grid">
        {list.map((o) => {
          const left = daysLeft(o.deadline);
          return (
            <article key={o.id} className="panel opp">
              <a className={"opp-img t-" + (TKEY[o.type] || "x")} href={o.link} target="_blank" rel="noopener noreferrer" aria-hidden tabIndex={-1}>
                <span className="opp-ph"><Icon name={(TICON[o.type] || "bolt") as "bolt"} size={34} /><b>{o.org || ONE[o.type]?.[az ? 0 : 1] || o.type}</b></span>
                {o.image && <img src={o.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.remove(); }} />}
              </a>
              <div className="opp-top">
                <span className="tag">{ONE[o.type]?.[az ? 0 : 1] || o.type}</span>
                {left != null && <span className={"opp-left" + (left <= 3 ? " hot" : "")}>{left <= 0 ? (az ? "Bu gün son gün" : "Last day today") : az ? `${left} gün qalıb` : `${left} days left`}</span>}
              </div>
              <h3>{o.title}</h3>
              {o.org && <p className="opp-org">{o.org}</p>}
              {o.desc && <p className="muted opp-desc">{o.desc}</p>}
              <div className="opp-meta">
                {o.deadline && <span><Icon name="cal" size={15} />{az ? "Son tarix: " : "Deadline: "}{fmt(o.deadline)}</span>}
                {(o.place || o.online) && <span><Icon name="info" size={15} />{o.place || (az ? "Onlayn" : "Online")}</span>}
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
                <a className="btn pri sm" href={o.link} target="_blank" rel="noopener noreferrer">{o.page && o.page !== o.link ? (az ? "Qeydiyyat" : "Apply") : az ? "Qeydiyyat və ətraflı" : "Apply / details"} →</a>
                {o.page && o.page !== o.link && <a className="btn sec sm" href={o.page} target="_blank" rel="noopener noreferrer">{az ? "Ətraflı" : "Details"}</a>}
                {["hakaton", "yarış"].includes(o.type) && <a className="btn sec sm" href={`/komanda-axtar?event=${encodeURIComponent(o.title)}`}>{az ? "Komanda yoldaşı tap" : "Find a teammate"}</a>}
              </div>
            </article>
          );
        })}
      </div>
      <p className="note" style={{ marginTop: 18 }}>{az ? "Məlumat rəsmi səhifələrdən götürülür. Müraciətdən əvvəl şərtləri təşkilatçının saytında yoxla." : "Details come from official pages. Check the organiser's site before applying."}</p>
    </>
  );
}
