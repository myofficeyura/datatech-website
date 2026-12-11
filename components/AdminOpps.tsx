"use client";
import { DateField } from "@/components/DateField";
// Admin: Fürsətlər. AI hər gecə tapır; burada əl ilə əlavə etmək, düzəltmək, gizlətmək və axtarışı indi işə salmaq olur.
import { useEffect, useState } from "react";
import { fb } from "@/lib/firebase";

type Opp = { id: string; title: string; org: string; type: string; deadline: string; link: string; desc: string; place: string; online: boolean; image?: string; status: string; source: string; approved?: boolean; createdAt: number; notionUrl?: string };
const TYPES = ["yarış", "hakaton", "təlim", "təcrübə", "könüllülük", "təqaüd", "tədbir"];
const ST: Record<string, string> = { live: "Saytda", hidden: "Gizli", expired: "Arxiv (vaxtı keçib)", pending: "Gözləyir" };
const EMPTY = { title: "", org: "", type: "yarış", deadline: "", link: "", desc: "", place: "", online: false, image: "" };

async function api(body?: unknown) {
  const token = await fb()?.auth.currentUser?.getIdToken().catch(() => "");
  const r = await fetch("/api/auto/opps", { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${token || ""}`, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
  return r.json().catch(() => ({ ok: false, error: String(r.status) }));
}

export function OppsTab() {
  const [items, setItems] = useState<Opp[] | null>(null);
  const [f, setF] = useState<typeof EMPTY>(EMPTY);
  const [edit, setEdit] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState("live");
  const load = () => api().then((j) => { if (j.ok) { setItems(j.items); if (j.notionError) setMsg(j.notionError); } else { setItems([]); setMsg(j.error || "Yüklənmədi"); } });
  useEffect(() => { load(); }, []);

  const save = async () => {
    if (!f.deadline) { setMsg("Son qeydiyyat tarixini yaz (GG.AA.İİİİ). Tarixsiz fürsət əlavə olunmur."); return; }
    setBusy(true);
    const j = await api(edit ? { action: "update", id: edit, item: f } : { action: "add", item: f });
    setBusy(false);
    if (!j.ok) { setMsg(j.error || "Alınmadı"); return; }
    setMsg(edit ? "Yeniləndi." : "Əlavə olundu, saytda görünür (1 dəqiqəyə qədər)."); setF(EMPTY); setEdit(null); load();
  };
  const status = async (id: string, s: string) => { await api({ action: "status", id, status: s }); load(); };
  const run = async () => {
    setBusy(true); setMsg("AI axtarır, 1-2 dəqiqə çəkə bilər…");
    const j = await api({ action: "run" }); setBusy(false);
    if (!j.ok) { setMsg("Xəta: " + (j.error || "")); return; }
    const r = j.result || {};
    setMsg(r.skipped ? `AI işləmədi: ${r.skipped}` : `Tapıldı: ${r.found}, yeni əlavə: ${r.added}, təkrar: ${r.dup}, link açılmadığı/tarixi keçdiyi üçün atıldı: ${r.rejected}, arxivə: ${r.expired}` + (r.why?.length ? ` · Atılanlar: ${r.why.join(" | ")}` : "") + (r.notes?.length ? ` · Qeyd: ${r.notes.join(" | ")}` : ""));
    load();
  };

  const archiveNow = async () => {
    setBusy(true); const j = await api({ action: "archive" }); setBusy(false);
    if (!j.ok) { setMsg("Xəta: " + (j.error || "")); return; }
    const r = j.result || {}; const nt = r.notion || {};
    setMsg(`Arxivə köçürüldü: admin paneldən ${r.admin ?? 0}, Notion-dan ${nt.archived ?? 0}` + (nt.readOnly ? ` · ${nt.readOnly} (saytda onsuz da görünmürlər)` : "") + (nt.error ? ` · Notion: ${nt.error}` : ""));
    load();
  };

  const recheck = async () => {
    setBusy(true); setMsg("AI saytdakı hər fürsətin səhifəsini açıb oxuyur, 1-3 dəqiqə çəkə bilər…");
    const j = await api({ action: "recheck" }); setBusy(false);
    if (!j.ok) { setMsg("Xəta: " + (j.error || "")); load(); return; }
    const r = j.result;
    setMsg(`${r.checked} fürsət yoxlandı, ${r.removed} arxivə çıxarıldı (silinmədi).` + (r.why?.length ? ` · ${r.why.join(" | ")}` : "")); load();
  };

  // AI tapıntıları admin "Saytda göstər" deməyincə saytda görünmür, ona görə burada da "Gizli" sayılır.
  const today = new Date(Date.now() + 4 * 36e5).toISOString().slice(0, 10);
  // Son qeydiyyat tarixi məcburidir: tarixsiz fürsət saytda görünmür, ona görə "Gizli" sayılır.
  const eff = (o: Opp) => (o.status !== "live" ? o.status : !o.deadline ? "hidden" : o.deadline < today ? "expired" : o.source === "ai" && !o.approved ? "hidden" : "live");
  const list = (items || []).filter((o) => view === "all" || eff(o) === view);
  const n = (s: string) => (items || []).filter((o) => eff(o) === s).length;
  return (
    <div className="stack">
      <section className="panel box a-card">
        <h3>Fürsətlər<span style={{ display: "flex", gap: 8 }}><button className="btn sec sm" type="button" disabled={busy} onClick={archiveNow}>Bitənləri indi arxivlə</button><a className="btn sec sm" href="/imkanlar" target="_blank">Səhifəyə bax</a></span></h3>
        <p className="note">Burada həm əl ilə əlavə etdiklərin, həm də Notion-da Təsdiq etdiklərin görünür (saytdakı siyahı ilə eynidir). Son qeydiyyat tarixi məcburidir. Qeydiyyat tarixi keçən fürsət dərhal özü arxivə köçür: saytdan çıxır, silinmir, yalnız burada &quot;Arxiv&quot;də görünür. Notion-da etdiyin dəyişiklik saytda 10-20 saniyəyə görünür; Notion fürsətləri Notion-da düzəldilir. (AI axtarışı dayandırılıb; onun köhnə tapıntıları saytda göstərilmir.)</p>
        {msg && <div className="banner" onClick={() => setMsg("")}>{msg}</div>}
      </section>

      <section className="panel box a-card"><h3>{edit ? "Düzəliş" : "Əl ilə əlavə et"}</h3>
        <div className="si-form" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))", gap: 10 }}>
          <input className="input" placeholder="Ad *" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <input className="input" placeholder="Təşkilatçı" value={f.org} onChange={(e) => setF({ ...f, org: e.target.value })} />
          <select className="input" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          <label className="note" style={{ display: "flex", flexDirection: "column", gap: 4 }}>Son qeydiyyat tarixi *<DateField required value={f.deadline} onChange={(v) => setF({ ...f, deadline: v })} /></label>
          <input className="input" placeholder="Qeydiyyat linki (https://…) *" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} />
          <input className="input" placeholder="Şəkil linki (boş qalsa, səhifədən özü tapır)" value={f.image} onChange={(e) => setF({ ...f, image: e.target.value })} />
          <input className="input" placeholder="Yer: Bakı / onlayn" value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} />
        </div>
        <textarea className="input" rows={2} placeholder="Qısa təsvir: nədir, kimlər üçün" value={f.desc} onChange={(e) => setF({ ...f, desc: e.target.value })} style={{ marginTop: 10, width: "100%" }} />
        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <button className="btn" type="button" disabled={busy || !f.title.trim() || !f.link.trim() || !f.deadline} onClick={save}>{edit ? "Yadda saxla" : "Əlavə et"}</button>
          {edit && <button className="btn sec" type="button" onClick={() => { setEdit(null); setF(EMPTY); }}>Ləğv et</button>}
        </div>
      </section>

      <section className="panel box a-card">
        <div className="seg" style={{ marginBottom: 12, alignSelf: "flex-start" }}>
          {[["live", `Saytda (${n("live")})`], ["hidden", `Gizli (${n("hidden")})`], ["expired", `Arxiv (${n("expired")})`], ["all", "Hamısı"]].map(([k, v]) =>
            <button key={k} type="button" className={view === k ? "on" : ""} onClick={() => setView(k)}>{v}</button>)}
        </div>
        {!items ? <p className="note">Yüklənir…</p> : !list.length ? <p className="note">Boşdur.</p> : (
          <div className="tablewrap"><table className="table"><thead><tr><th>Ad</th><th>Növ</th><th>Son tarix</th><th>Mənbə</th><th>Vəziyyət</th><th></th></tr></thead>
            <tbody>{list.map((o) => (
              <tr key={o.id}>
                <td><a href={o.link} target="_blank" rel="noreferrer"><b>{o.title}</b></a><br /><span className="note">{o.org}{o.place ? ` · ${o.place}` : ""}</span></td>
                <td>{o.type}</td><td>{o.deadline ? o.deadline.split("-").reverse().join(".") : "Tarix yoxdur"}</td><td>{o.source === "ai" ? "AI" : o.source === "notion" ? "Notion" : "Admin"}</td><td>{!o.deadline && o.status === "live" ? "Gizli (tarix yoxdur)" : ST[eff(o)] || eff(o)}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  {o.source === "notion" ? <a className="btn sec sm" href={o.notionUrl} target="_blank" rel="noreferrer">Notion-da aç</a> : <>
                  <button className="btn sec sm" type="button" onClick={() => { setEdit(o.id); setF({ title: o.title, org: o.org, type: o.type, deadline: o.deadline, link: o.link, desc: o.desc, place: o.place, online: o.online, image: o.image || "" }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Düzəlt</button>{" "}
                  {eff(o) === "live" && <button className="btn sec sm" type="button" onClick={() => status(o.id, "hidden")}>Gizlət</button>}
                  {eff(o) === "hidden" && o.deadline && <button className="btn sec sm" type="button" onClick={() => status(o.id, "live")}>Saytda göstər</button>}
                  </>}
                </td>
              </tr>
            ))}</tbody></table></div>
        )}
      </section>
    </div>
  );
}
