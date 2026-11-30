"use client";
import { useEffect, useState } from "react";
import { SUBGROUPS, TEAM } from "@/lib/data";
import { useLang } from "@/lib/i18n";
import { PageHead } from "@/components/ui";

export default function Team() {
  const { lang, tr, t } = useLang();
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => { fetch("/api/subgroups").then((r) => r.json()).then((j) => setCounts(j.counts || {})).catch(() => {}); }, []);
  return (
    <>
      <PageHead eyebrow={t("team")} title={lang === "az" ? "İdarə heyəti" : "The board"} lead={lang === "az" ? `DataTech-i quran və idarə edən ${TEAM.length} tələbə.` : `The ${TEAM.length} students who run DataTech.`} />
      <div className="grid3">
        {TEAM.map((m) => (
          <article key={m.id} id={m.id} className="panel box" style={{ display: "flex", flexDirection: "column", gap: 12, scrollMarginTop: 80 }}>
            <img src={m.photo} alt={m.name} width={400} height={400} style={{ width: "100%", aspectRatio: "1", objectFit: "cover", borderRadius: 12 }} />
            <div><h3 style={{ fontSize: 19 }}>{m.name}</h3><span className="tag" style={{ marginTop: 6 }}>{tr(m.role)}</span></div>
            <p className="muted" style={{ fontSize: 14 }}>{tr(m.bio)}</p>
            {m.linkedin && <a href={m.linkedin} target="_blank" rel="noopener noreferrer" style={{ color: "var(--blue-hi)", fontWeight: 600, fontSize: 14, textDecoration: "none", marginTop: "auto" }}>LinkedIn →</a>}
          </article>
        ))}
      </div>
      <h2 id="alt-qruplar" style={{ margin: "36px 0 6px" }}>{lang === "az" ? "Alt qruplar" : "Sub-groups"}</h2>
      <p className="muted" style={{ marginBottom: 16 }}>{lang === "az" ? "Hər üzv istədiyi qədər qrupa qoşula bilər. Qrup seçimi üzv formasındadır." : "Members can join as many groups as they like. Pick them in the member form."}</p>
      <div className="grid3">
        {SUBGROUPS.map((g) => { const lead = TEAM.find((m) => m.id === g.lead); return (
          <article key={g.id} className="panel box" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <h3 style={{ fontSize: 18 }}>{tr(g.name)}</h3>
            {counts[g.id] ? <span className="note">{counts[g.id]} {lang === "az" ? "üzv" : "members"}</span> : null}
            <p className="muted" style={{ fontSize: 14 }}>{tr(g.about)}</p>
            {lead && <a href={`#${lead.id}`} style={{ display: "flex", alignItems: "center", gap: 10, textDecoration: "none", marginTop: "auto" }}><img src={lead.photo} alt="" width={36} height={36} style={{ borderRadius: 99, objectFit: "cover" }} /><span style={{ fontSize: 14 }}><b>{lead.name}</b><br /><span className="note">{lang === "az" ? "Qrup rəhbəri" : "Group lead"}</span></span></a>}
          </article>
        ); })}
      </div>
    </>
  );
}
