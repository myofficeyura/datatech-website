"use client";
// "İcmal": bütün mənbələrdən avtomatik toplanan data bir yerdə (Google Form/Sheets, WhatsApp, Discord, sayt, tədbirlər,
// Instagram, TikTok) + qoşulmaların quraşdırılması. Data /api/auto/* ilə serverdən gəlir (yalnız admin).
import { useCallback, useEffect, useMemo, useState } from "react";
import { fb } from "@/lib/firebase";
import { maskPhone, SOURCE_AZ } from "@/lib/auto";
import { parseWhatsapp } from "@/lib/score";
import { COLLECTOR_DIR, collectorEnv, REPO_ZIP, sheetsScript } from "@/lib/autoScripts";
import { Card, Columns, HBars, Kpi } from "@/components/AdminAnalytics";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = Record<string, any>;
type View = "overview" | "chat" | "members" | "social" | "setup";

const PROJECT = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "datatech-3b616";
const fmtN = (n: number) => (Number(n) || 0).toLocaleString("az");
const dm = (day: string) => day.slice(5).split("-").reverse().join(".");
const fmtT = (ms?: number | null) => (ms ? new Date(ms).toLocaleString("az", { timeZone: "Asia/Baku", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");
function ago(ms?: number | null) {
  if (!ms) return "heç vaxt";
  const s = (Date.now() - ms) / 1000;
  if (s < 90) return "indicə"; if (s < 3600) return `${Math.round(s / 60)} dəq əvvəl`; if (s < 86400) return `${Math.round(s / 3600)} saat əvvəl`;
  return `${Math.round(s / 86400)} gün əvvəl`;
}
const sum = (a: Any[], k: string) => a.reduce((s, x) => s + (Number(x[k]) || 0), 0);
function csv(name: string, cols: string[], rows: (string | number)[][]) {
  const lines = [cols.join(","), ...rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))];
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + lines.join("\n")], { type: "text/csv" })); a.download = name; a.click();
}

async function api(path: string, body?: Any): Promise<Any> {
  const token = await fb()?.auth.currentUser?.getIdToken().catch(() => "");
  const r = await fetch(path, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${token || ""}`, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
  const j = await r.json().catch(() => ({ ok: false, error: `${r.status}` }));
  return { status: r.status, ...j };
}

/* ---------------- kiçik komponentlər ---------------- */
type Health = "ok" | "warn" | "off";
function Dot({ h }: { h: Health }) {
  const c = h === "ok" ? "var(--green)" : h === "warn" ? "var(--amber)" : "var(--muted)";
  return <span aria-hidden style={{ display: "inline-block", width: 9, height: 9, borderRadius: 9, background: c, boxShadow: h === "ok" ? `0 0 0 3px color-mix(in srgb,${c} 25%,transparent)` : "none", flex: "none" }} />;
}
function Copy({ text, label = "Kopyala" }: { text: string; label?: string }) {
  const [ok, setOk] = useState(false);
  return <button type="button" className="btn sec sm" onClick={async () => { try { await navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1600); } catch { /* */ } }}>{ok ? "Kopyalandı ✓" : label}</button>;
}
function Code({ text, rows = 10 }: { text: string; rows?: number }) {
  return (
    <div className="stack" style={{ gap: 6 }}>
      <textarea className="input" readOnly value={text} rows={rows} spellCheck={false} style={{ fontFamily: "var(--font-m)", fontSize: 12, width: "100%", whiteSpace: "pre", height: "auto" }} onFocus={(e) => e.currentTarget.select()} />
      <div><Copy text={text} /></div>
    </div>
  );
}
function Steps({ items }: { items: React.ReactNode[] }) {
  return <ol style={{ margin: "0 0 10px", paddingLeft: 20, display: "flex", flexDirection: "column", gap: 6, fontSize: 14, overflowWrap: "anywhere" }}>{items.map((x, i) => <li key={i}>{x}</li>)}</ol>;
}
function Bar({ value, max, label }: { value: number; max: number; label: string }) {
  const p = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}><span className="muted">{label}</span><b className="num">{fmtN(value)} / {fmtN(max)}</b></div>
      <div className="prog" role="img" aria-label={`${label}: ${value}/${max}`}><i style={{ width: `${p}%` }} /></div>
    </div>
  );
}
function Heat({ hours }: { hours: number[] }) {
  const max = Math.max(1, ...hours);
  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(24,minmax(0,1fr))", gap: 2 }} role="img" aria-label={hours.map((v, h) => `${h}:00 ${v}`).join(", ")}>
        {hours.map((v, h) => (
          <div key={h} title={`${String(h).padStart(2, "0")}:00 – ${v} mesaj`} style={{ height: 34, borderRadius: 4, background: v ? `color-mix(in srgb,var(--blue-hi) ${Math.round(15 + (v / max) * 85)}%,transparent)` : "var(--line)" }} />
        ))}
      </div>
      <div className="a-xl">{hours.map((_, h) => <span key={h}>{h % 3 === 0 ? String(h).padStart(2, "0") : ""}</span>)}</div>
    </div>
  );
}

/* ============================ əsas ============================ */
export function AutoTab() {
  const [view, setView] = useState<View>("overview");
  const [data, setData] = useState<Any | null>(null);
  const [setup, setSetup] = useState<Any | null>(null);
  const [err, setErr] = useState("");
  const [needSetup, setNeedSetup] = useState(false);
  const [live, setLive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mounted, setMounted] = useState(false);

  const load = useCallback(async (fresh = false) => {
    setErr("");
    const r = await api(`/api/auto/summary${fresh ? "?fresh=1" : ""}`);
    if (r.status === 503 && r.setup === false) { setNeedSetup(true); setView("setup"); setData(null); return; }
    if (!r.ok) { setErr(r.error || "Yüklənmədi"); setData((d) => d || null); return; }
    setNeedSetup(false); setData(r);
  }, []);
  const loadSetup = useCallback(async () => { const r = await api("/api/auto/setup"); if (r.ok) setSetup(r); else if (r.setup === false) setNeedSetup(true); }, []);

  useEffect(() => {
    setMounted(true);
    if (!fb()) return;
    load(); loadSetup();
    const q = new URLSearchParams(location.search).get("tiktok");
    if (q) { setView("setup"); setErr(q === "ok" ? "" : "TikTok qoşulmadı. Client key/secret və Redirect URI-ni yoxla."); }
  }, [load, loadSetup]);
  useEffect(() => { if (!live) return; const t = setInterval(() => load(true), 60000); return () => clearInterval(t); }, [live, load]);

  if (!mounted) return <p className="note">Yüklənir…</p>;
  if (!fb()) return <p className="note">Bu bölmə yalnız canlı saytda (Firebase qoşulu) işləyir.</p>;

  const run = async (body: Any, msg?: string) => {
    setBusy(true); setErr("");
    const r = await api("/api/auto/setup", body);
    setBusy(false);
    if (!r.ok) { setErr(r.error || "Alınmadı"); return null; }
    if (msg) setErr(msg);
    await load(true); await loadSetup();
    return r;
  };

  return (
    <div className="stack a-wrap">
      <div className="a-bar">
        <div className="seg">
          {([["overview", "Ümumi"], ["chat", "WhatsApp və Discord"], ["members", "Üzvlər"], ["social", "Sosial şəbəkələr"], ["setup", "Qoşulmalar"]] as const).map(([k, v]) =>
            <button key={k} type="button" className={view === k ? "on" : ""} onClick={() => setView(k)} disabled={needSetup && k !== "setup"}>{v}</button>)}
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <label className="note" style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} /> Canlı (1 dəq)</label>
          <button className="btn sec sm" type="button" onClick={() => { load(true); loadSetup(); }}>Yenilə</button>
        </div>
      </div>
      {err && <div className="banner" onClick={() => setErr("")}>{err}</div>}
      {needSetup ? <ServerSetup /> : !data ? (view === "setup" ? <SetupView data={null} setup={setup} run={run} busy={busy} /> : <p className="note">Yüklənir…</p>) : (
        <>
          {view === "overview" && <Overview d={data} go={setView} />}
          {view === "chat" && <ChatView d={data} run={run} busy={busy} />}
          {view === "members" && <MembersView d={data} />}
          {view === "social" && <SocialView d={data} go={setView} />}
          {view === "setup" && <SetupView data={data} setup={setup} run={run} busy={busy} />}
        </>
      )}
      {data && <p className="note">Yeniləndi: {fmtT(data.at)} (Bakı vaxtı). Hamısı avtomatik toplanır, heç bir məlumat silinmir.</p>}
    </div>
  );
}

/* ---------------- qoşulmaların vəziyyəti ---------------- */
function health(d: Any): { key: string; label: string; h: Health; text: string }[] {
  const st = d.status || {};
  const fresh = (ms: number | null | undefined, hours: number) => Boolean(ms && Date.now() - ms < hours * 36e5);
  const bot = (s: Any | null) => {
    if (!s?.heartbeatAt) return { h: "off" as Health, text: s?.lastAt ? `son data ${ago(s.lastAt)}` : "qurulmayıb" };
    if (!fresh(s.heartbeatAt, 0.25)) return { h: "warn" as Health, text: `susur (${ago(s.heartbeatAt)})` };
    if (s.bot?.connected === false) return { h: "warn" as Health, text: s.bot?.loggedOut ? "çıxış edilib, yenidən skan et" : "qoşulmur" };
    return { h: "ok" as Health, text: `işləyir${s.bot?.group ? ` · ${s.bot.group}` : ""}` };
  };
  const soc = (s: Any | null) => !s ? { h: "off" as Health, text: "qoşulmayıb" } : s.error && (!s.lastAt || (s.errorAt || 0) > s.lastAt) ? { h: "warn" as Health, text: "xəta: " + String(s.error).slice(0, 60) } : fresh(s.lastAt, 30) ? { h: "ok" as Health, text: `yeniləndi ${ago(s.lastAt)}` } : { h: "warn" as Health, text: `köhnə (${ago(s.lastAt)})` };
  return [
    { key: "sheets", label: "Üzv forması (Sheets)", ...(st.sheets ? (fresh(st.sheets.lastAt, 7) ? { h: "ok" as Health, text: `sinxron ${ago(st.sheets.lastAt)}` } : { h: "warn" as Health, text: `son sinxron ${ago(st.sheets.lastAt)}` }) : { h: "off" as Health, text: "qurulmayıb" }) },
    { key: "whatsapp", label: "WhatsApp botu", ...bot(st.whatsapp) },
    { key: "discord", label: "Discord botu", ...bot(st.discord) },
    { key: "instagram", label: "Instagram", ...soc(st.instagram) },
    { key: "tiktok", label: "TikTok", ...soc(st.tiktok) },
    { key: "site", label: "Sayt", h: "ok", text: "avtomatik" },
    { key: "ai", label: "AI analiz", h: d.setup?.ai ? "ok" : "off", text: d.setup?.ai ? "hazır" : "Gemini açarı yoxdur" },
    { key: "cron", label: "Gecə avtomatikası", ...(st.cron ? (fresh(st.cron.lastAt, 30) ? { h: "ok" as Health, text: ago(st.cron.lastAt) } : { h: "warn" as Health, text: `son: ${ago(st.cron.lastAt)}` }) : { h: d.setup?.cron ? "warn" as Health : "off" as Health, text: d.setup?.cron ? "ilk dəfə bu gecə" : "CRON_SECRET yoxdur" }) },
  ];
}

function StatusStrip({ d, go }: { d: Any; go: (v: View) => void }) {
  return (
    <section className="panel box a-card"><h3>Mənbələr <button type="button" className="linkbtn" onClick={() => go("setup")}>Qoşulmalar →</button></h3>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(210px,1fr))", gap: 10 }}>
        {health(d).map((x) => (
          <div key={x.key} style={{ display: "flex", gap: 10, alignItems: "center", padding: "10px 12px", border: "1px solid var(--line)", borderRadius: 12 }}>
            <Dot h={x.h} /><div style={{ minWidth: 0 }}><b style={{ fontSize: 13.5, display: "block" }}>{x.label}</b><span className="note" style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{x.text}</span></div>
          </div>
        ))}
      </div>
    </section>
  );
}

const LOG_AZ: Record<string, string> = { new_member: "Yeni üzv (forma)", join: "Qrupa qoşuldu", leave: "Qrupdan çıxdı", promote: "Admin oldu", demote: "Adminlikdən çıxdı", connected: "Bot qoşuldu", insight: "AI analiz hazırdır", warning: "Xəbərdarlıq" };
function LogFeed({ log }: { log: Any[] }) {
  if (!log.length) return <p className="note">Hələ hadisə yoxdur. Qoşulmalar qurulandan sonra burada canlı görünəcək.</p>;
  return (
    <div className="list a-scroll">{log.map((e, i) => (
      <div key={i} className="row">
        <span className="num muted" style={{ width: 92, flex: "none", fontSize: 12 }}>{fmtT(e.at)}</span>
        <div className="grow"><b style={{ fontWeight: 600, fontSize: 13.5 }}>{LOG_AZ[e.type] || e.type}</b> <span>{e.text || (String(e.pid || "").startsWith("p") ? maskPhone(String(e.pid).slice(1)) : "")}</span></div>
        <span className={"tag" + (e.type === "leave" || e.type === "warning" ? " a" : e.type === "new_member" || e.type === "join" ? " g" : "")}>{SOURCE_AZ[e.src]?.split(" ")[0] || e.src}</span>
      </div>
    ))}</div>
  );
}

/* ============================ Ümumi ============================ */
function Overview({ d, go }: { d: Any; go: (v: View) => void }) {
  const wa = d.chats.whatsapp; const site = d.site.days as Any[]; const m = d.members;
  const s7 = site.slice(-7), sP = site.slice(-14, -7);
  const ig = d.social.instagram.latest, tt = d.social.tiktok.latest;
  const growth = useMemo(() => { let c = m.before; return (m.days as [string, number][]).slice(-60).map(([day, n], i, arr) => { if (i === 0) c += (m.days as [string, number][]).slice(0, -60).reduce((s, x) => s + x[1], 0); c += n; void arr; return [dm(day), c] as [string, number]; }); }, [m]);
  const ins = wa.insight;
  const checkins30 = (d.events.sessions as Any[]).filter((s) => Date.now() - Date.parse(s.day) < 30 * 864e5).reduce((a, s) => a + s.n, 0);
  return (
    <>
      <StatusStrip d={d} go={go} />
      <div className="a-kpis">
        <Kpi label="Üzv (forma)" now={m.total} hint={`Son 7 gündə +${m.new7}`} />
        <Kpi label="WhatsApp qrupu" now={wa.totals.size ?? 0} hint="Söhbət qrupundakı insan sayı" />
        <Kpi label="WhatsApp mesaj (7 gün)" now={wa.totals.msgs7} prev={wa.totals.msgsPrev7} />
        <Kpi label="Yazan üzv (7 gün)" now={wa.totals.active7} />
        <Kpi label="Sayt ziyarətçisi (7 gün)" now={sum(s7, "visitors")} prev={sum(sP, "visitors")} />
        <Kpi label="Tədbir check-in (30 gün)" now={checkins30} />
        <Kpi label="Instagram izləyici" now={ig?.followers || 0} hint={ig ? "" : "Qoşulmayıb"} />
        <Kpi label="TikTok izləyici" now={tt?.followers || 0} hint={tt ? "" : "Qoşulmayıb"} />
      </div>
      <p className="note">Son 7 gündə formu dolduran: <b>+{m.new7}</b> · Son 30 gündə qrupa qoşulan / çıxan: <b>+{wa.totals.joins30} / −{wa.totals.leaves30}</b> · Saytda hesab açan: <b>{d.members.siteAccounts ?? "—"}</b></p>
      <div className="a-grid2">
        <Card title="Üzv sayı (forma, son 60 gün)"><Columns data={growth} unit="üzv" /></Card>
        <Card title="WhatsApp: günlük mesaj (30 gün)"><Columns data={(wa.days as Any[]).slice(-30).map((x) => [dm(x.day), x.msgs] as [string, number])} unit="mesaj" /></Card>
      </div>
      <div className="a-grid2">
        <Card title="Qrupda bu həftə nə danışılıb (AI)" action={<button type="button" className="linkbtn" onClick={() => go("chat")}>Ətraflı →</button>}>
          {ins ? <><p style={{ fontSize: 14, marginTop: 0 }}>{ins.summary}</p><HBars data={(ins.topics as Any[]).map((t) => [t.name, t.share] as [string, number])} fmt={(k) => k} /><p className="note">{ins.from} – {ins.to} · {ins.msgs} mesaj · {ins.people} nəfər</p></>
            : <p className="note">{d.setup.ai ? "AI analiz qrupda kifayət qədər mesaj yığılanda hər gecə avtomatik hazırlanır." : "AI üçün Vercel-də GEMINI_API_KEY lazımdır."}</p>}
        </Card>
        <Card title="Diqqət tələb edənlər">
          <div className="list">
            <div className="row"><div className="grow"><b>Qrupdadır, formu doldurmayıb</b><span>Onlara form linkini göndər</span></div><span className="num">{wa.notInFormCount}</span></div>
            <div className="row"><div className="grow"><b>Formu doldurub, söhbət qrupunda yoxdur</b><span>Qrup linkini göndər</span></div><span className="num">{wa.formNotInGroupCount}</span></div>
            <div className="row"><div className="grow"><b>Sönən üzvlər</b><span>Əvvəl aktiv idi, 14 gündür yazmır</span></div><span className="num">{wa.fading.length}</span></div>
            <div className="row"><div className="grow"><b>Cavabsız suallar (AI)</b><span>Qrupda cavab gözləyən suallar</span></div><span className="num">{(ins?.questions || []).filter((q: Any) => !q.answered).length}</span></div>
          </div>
          <p className="note" style={{ marginTop: 10 }}>Siyahılar: <button type="button" className="linkbtn" onClick={() => go("chat")}>WhatsApp və Discord</button></p>
        </Card>
      </div>
      <Card title="Canlı lent"><LogFeed log={d.log} /></Card>
    </>
  );
}

/* ============================ WhatsApp və Discord ============================ */
function ChatView({ d, run, busy }: { d: Any; run: (b: Any, msg?: string) => Promise<Any | null>; busy: boolean }) {
  const [src, setSrc] = useState<"whatsapp" | "discord">("whatsapp");
  const [period, setPeriod] = useState(30);
  const c = d.chats[src]; const days = (c.days as Any[]).slice(-period); const ins = c.insight;
  const label = src === "whatsapp" ? "WhatsApp" : "Discord";
  const has = c.totals.people > 0 || c.totals.size;
  return (
    <>
      <div className="a-bar">
        <div className="seg">{(["whatsapp", "discord"] as const).map((s) => <button key={s} type="button" className={src === s ? "on" : ""} onClick={() => setSrc(s)}>{s === "whatsapp" ? "WhatsApp söhbət qrupu" : "Discord"}</button>)}</div>
        <div className="tabs">{[7, 30, 90].map((p) => <button key={p} type="button" className={period === p ? "on" : ""} onClick={() => setPeriod(p)}>{p} gün</button>)}</div>
      </div>
      {!has && <div className="banner">{label} hələ qoşulmayıb. &quot;Qoşulmalar&quot; bölməsində addımlar var. {src === "whatsapp" ? "Bot işə düşənə qədər köhnə ixracı (.txt) yükləyə bilərsən." : ""}</div>}
      <div className="a-kpis">
        <Kpi label="Mesaj" now={sum(days, "msgs")} />
        <Kpi label="Gündə orta" now={Math.round(sum(days, "msgs") / Math.max(1, days.length))} />
        <Kpi label={`Yazan üzv (${Math.min(period, 30)} gün)`} now={period <= 7 ? c.totals.active7 : c.totals.active30} />
        <Kpi label="Sual" now={sum(days, "q")} />
        <Kpi label="Link paylaşımı" now={sum(days, "links")} />
        <Kpi label="Qoşulan" now={sum(days, "joins")} />
        <Kpi label="Çıxan" now={sum(days, "leaves")} />
        <Kpi label="Qrupda indi" now={c.totals.size ?? 0} />
      </div>
      <div className="a-grid2">
        <Card title="Günlük mesaj"><Columns data={days.map((x) => [dm(x.day), x.msgs] as [string, number])} unit="mesaj" /></Card>
        <Card title="Günlük yazan üzv"><Columns data={days.map((x) => [dm(x.day), x.senders] as [string, number])} unit="nəfər" /></Card>
      </div>
      <div className="a-grid2">
        <Card title="Saatlara görə (Bakı vaxtı, 30 gün)"><Heat hours={c.hours} /></Card>
        <Card title="Həftənin günləri (30 gün)"><HBars data={["B.e.", "Ç.a.", "Çər.", "C.a.", "Cümə", "Şənbə", "Bazar"].map((k, i) => [k, c.weekdays[i]] as [string, number])} max={7} /></Card>
      </div>

      <section className="panel box a-card">
        <h3>AI analiz: mövzular və rollar
          <span style={{ display: "flex", gap: 8 }}>
            <button className="btn sec sm" type="button" disabled={busy || !d.setup.ai} onClick={() => run({ action: "analyze", src, days: 7 }, "AI analiz hazırdır.")}>{busy ? "Analiz edilir…" : "Son 7 gün"}</button>
            <button className="btn sec sm" type="button" disabled={busy || !d.setup.ai} onClick={() => run({ action: "analyze", src, days: 30 }, "AI analiz hazırdır.")}>Son 30 gün</button>
          </span>
        </h3>
        {!ins ? <p className="note">{d.setup.ai ? "Hələ analiz yoxdur. Hər gecə avtomatik hazırlanır, indi də düymə ilə edə bilərsən." : "Vercel-də GEMINI_API_KEY yoxdur."}</p> : (
          <div className="stack">
            <p style={{ margin: 0 }}>{ins.summary}</p>
            <p className="note">{ins.from} – {ins.to} · {ins.msgs} mesaj · {ins.people} nəfər · Əhval: 😊 {ins.mood?.positive}% · 😐 {ins.mood?.neutral}% · 🙁 {ins.mood?.negative}%</p>
            <div className="a-grid2">
              <div><h4 style={{ margin: "4px 0 10px" }}>Ən çox danışılan mövzular</h4><HBars data={(ins.topics as Any[]).map((t) => [t.name, t.share] as [string, number])} />
                <div className="list" style={{ marginTop: 10 }}>{(ins.topics as Any[]).map((t) => <div key={t.name} className="row"><div className="grow"><b>{t.name} <span className="muted num">{t.share}%</span></b><span>{t.note}{t.keywords?.length ? ` · ${t.keywords.join(", ")}` : ""}</span></div></div>)}</div></div>
              <div><h4 style={{ margin: "4px 0 10px" }}>Kim nə edir</h4>
                {(ins.roles as Any[]).length ? <div className="list">{(ins.roles as Any[]).map((r, i) => <div key={i} className="row"><div className="grow"><b>{r.name || "Üzv"}</b><span>{r.note}</span></div><span className="tag">{r.role}</span></div>)}</div> : <p className="note">Yoxdur</p>}</div>
            </div>
            <div className="a-grid2">
              <div><h4 style={{ margin: "4px 0 10px" }}>Suallar</h4>{(ins.questions as Any[]).length ? <div className="list">{(ins.questions as Any[]).map((q, i) => <div key={i} className="row"><div className="grow"><b style={{ fontWeight: 500 }}>{q.text}</b><span>{q.name || ""}</span></div><span className={"tag" + (q.answered ? " g" : " a")}>{q.answered ? "cavablanıb" : "cavabsız"}</span></div>)}</div> : <p className="note">Yoxdur</p>}</div>
              <div><h4 style={{ margin: "4px 0 10px" }}>Təkliflər və problemlər</h4>
                {[...(ins.ideas || []).map((x: string) => ["Təklif", x]), ...(ins.risks || []).map((x: string) => ["Problem", x])].length ? <div className="list">{[...(ins.ideas || []).map((x: string) => ["Təklif", x]), ...(ins.risks || []).map((x: string) => ["Problem", x])].map(([k, x], i) => <div key={i} className="row"><div className="grow"><span style={{ color: "var(--fg)" }}>{x}</span></div><span className={"tag" + (k === "Problem" ? " a" : " g")}>{k}</span></div>)}</div> : <p className="note">Yoxdur</p>}</div>
            </div>
            <p className="note">Məxfilik: AI-a ad, telefon və e-poçt göndərilmir, yalnız U1, U2… kodları ilə mətn gedir.</p>
          </div>
        )}
      </section>

      <section className="panel box a-card"><h3>Ən aktiv üzvlər (30 gün)
        <button className="btn sec sm" type="button" onClick={() => csv(`datatech-${src}-aktivlik.csv`, ["Ad", "E-poçt", "Forma", "Mesaj 30g", "Mesaj 7g", "Sual 7g", "Link 7g", "Cavab 7g", "Son mesaj"], (c.top as Any[]).map((r) => [r.name, r.email || "", r.form ? "bəli" : "xeyr", r.msgs30, r.msgs7, r.q, r.links, r.replies, fmtT(r.last)]))}>CSV</button></h3>
        {!(c.top as Any[]).length ? <p className="note">Hələ mesaj yoxdur.</p> : (
          <div className="tablewrap"><table className="table"><thead><tr><th>#</th><th>Üzv</th><th>30 gün</th><th>7 gün</th><th title="Son 7 gündə verdiyi suallar">Sual</th><th title="Paylaşdığı linklər (7 gün)">Link</th><th title="Başqalarına cavab (7 gün)">Cavab</th><th>Son</th></tr></thead>
            <tbody>{(c.top as Any[]).map((r, i) => <tr key={r.pid}><td className="num">{i + 1}</td><td>{r.name}{!r.form && src === "whatsapp" && <span className="tag a" style={{ marginLeft: 6 }}>forma yox</span>}</td><td className="num"><b>{r.msgs30}</b></td><td className="num">{r.msgs7}</td><td className="num">{r.q || ""}</td><td className="num">{r.links || ""}</td><td className="num">{r.replies || ""}</td><td className="note">{ago(r.last)}</td></tr>)}</tbody></table></div>
        )}
      </section>

      <div className="a-grid2">
        <Card title="Açar sözlər (7 gün)">{(c.keywords as [string, number][]).length ? <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{(c.keywords as [string, number][]).map(([w, n]) => <span key={w} className="tag" title={`${n} mesajda`}>{w} <b className="num">{n}</b></span>)}</div> : <p className="note">Hələ yoxdur.</p>}</Card>
        <Card title="Sönən üzvlər">{(c.fading as Any[]).length ? <div className="list">{(c.fading as Any[]).map((r) => <div key={r.pid} className="row"><div className="grow"><b>{r.name}</b><span>əvvəlki 30 gündə {r.before} mesaj · son: {ago(r.last)}</span></div></div>)}</div> : <p className="note">Yoxdur.</p>}</Card>
      </div>

      {src === "whatsapp" && (
        <div className="a-grid2">
          <Card title={`Qrupdadır, formu doldurmayıb (${c.notInFormCount})`} action={(c.notInForm as Any[]).length ? <button className="btn sec sm" type="button" onClick={() => csv("qrupda-forma-yox.csv", ["Ad", "Telefon", "Mesaj"], (c.notInForm as Any[]).map((r) => [r.name, r.phone, r.msgs]))}>CSV</button> : undefined}>
            {(c.notInForm as Any[]).length ? <div className="list a-scroll">{(c.notInForm as Any[]).map((r) => <div key={r.pid} className="row"><div className="grow"><b>{r.name || "Adsız"}</b><span className="num">{r.phone}</span></div><span className="num">{r.msgs} mesaj</span></div>)}</div> : <p className="note">{c.totals.size ? "Hamı formu doldurub." : "Bot qrup siyahısını göndərəndə görünəcək."}</p>}
            {c.totals.lidOnly > 0 && <p className="note">{c.totals.lidOnly} nəfərin nömrəsi WhatsApp tərəfindən gizlədilib, onlar yazanda adla tanınır.</p>}
          </Card>
          <Card title={`Formu doldurub, qrupda yoxdur (${c.formNotInGroupCount})`} action={(c.formNotInGroup as Any[]).length ? <button className="btn sec sm" type="button" onClick={() => csv("forma-var-qrupda-yox.csv", ["Ad", "E-poçt", "Tarix"], (c.formNotInGroup as Any[]).map((r) => [r.name, r.email, r.joined]))}>CSV</button> : undefined}>
            {(c.formNotInGroup as Any[]).length ? <div className="list a-scroll">{(c.formNotInGroup as Any[]).map((r) => <div key={r.email} className="row"><div className="grow"><b>{r.name}</b><span>{r.email}</span></div></div>)}</div> : <p className="note">{c.totals.size ? "Hamı qrupdadır." : "Bot qrup siyahısını göndərəndə görünəcək."}</p>}
          </Card>
        </div>
      )}

      <Card title="Son mesajlar">{(c.recent as Any[]).length ? <div className="list a-scroll">{(c.recent as Any[]).map((x, i) => (
        <div key={i} className="row"><span className="num muted" style={{ width: 92, flex: "none", fontSize: 12 }}>{fmtT(x.at)}</span><div className="grow"><b style={{ fontWeight: 600 }}>{x.name}</b> <span style={{ color: "var(--fg)" }}>{x.text || `[${x.kind}]`}</span></div>{x.q && <span className="tag a">sual</span>}</div>
      ))}</div> : <p className="note">Son 7 gündə mesaj yoxdur.</p>}</Card>
    </>
  );
}

/* ============================ Üzvlər ============================ */
function MembersView({ d }: { d: Any }) {
  const m = d.members; const days = m.days as [string, number][];
  const cum = useMemo(() => { let c = m.before; return days.map(([day, n]) => { c += n; return [dm(day), c] as [string, number]; }); }, [m, days]);
  const total = m.total;
  // Hədəflər (Yura, 25 noyabr): 90 gün sonu (28.02.2027) 250, 1 il (16.11.2027) 600.
  const goal = (target: number, by: string) => { const left = Math.max(0, Math.ceil((Date.parse(by) - Date.now()) / 864e5)); return { target, left, perWeek: left ? Math.ceil(((target - total) / left) * 7 * 10) / 10 : 0 }; };
  const g1 = goal(250, "2027-02-28"), g2 = goal(600, "2027-11-16");
  return (
    <>
      <div className="a-kpis">
        <Kpi label="Formu dolduran üzv" now={total} />
        <Kpi label="Son 7 gün" now={m.new7} />
        <Kpi label="Son 30 gün" now={m.new30} />
        <Kpi label="Saytda hesab" now={m.siteAccounts ?? 0} />
      </div>
      <section className="panel box a-card"><h3>Hədəflər</h3>
        <div className="a-grid2">
          <div className="stack"><Bar value={total} max={250} label="90 gün: 28.02.2027-yə qədər 250" /><span className="note">{g1.left} gün qalıb{total < 250 ? ` · həftədə ~${g1.perWeek} yeni üzv lazımdır` : " · hədəf keçildi ✓"}</span></div>
          <div className="stack"><Bar value={total} max={600} label="1 il: 16.11.2027-yə qədər 600" /><span className="note">{g2.left} gün qalıb{total < 600 ? ` · həftədə ~${g2.perWeek} yeni üzv lazımdır` : " · hədəf keçildi ✓"}</span></div>
        </div>
        <p className="note">Say üzv formasına görədir. WhatsApp qrupunda indi: {d.chats.whatsapp.totals.size ?? "—"} nəfər.</p>
      </section>
      <div className="a-grid2">
        <Card title="Cəmi üzv (90 gün)"><Columns data={cum} unit="üzv" /></Card>
        <Card title="Gündəlik yeni üzv (90 gün)"><Columns data={days.map(([day, n]) => [dm(day), n] as [string, number])} unit="yeni üzv" /></Card>
      </div>
      <div className="a-grid2">
        <Card title="DataTech-dən necə xəbər tutublar"><HBars data={m.heard} max={12} /></Card>
        <Card title="Nə maraqlandırır"><HBars data={m.interests} max={12} /></Card>
      </div>
      <div className="grid3">
        <Card title="Fakültə"><HBars data={m.faculty} /></Card>
        <Card title="Kurs"><HBars data={m.year} /></Card>
        <Card title="Python/data səviyyəsi"><HBars data={m.level} /></Card>
      </div>
      <div className="a-grid2">
        <Card title="İxtisas"><HBars data={m.major} max={15} /></Card>
        <Card title="Son qoşulanlar">{(m.latest as Any[]).length ? <div className="list">{(m.latest as Any[]).map((r, i) => <div key={i} className="row"><div className="grow"><b>{r.name}</b><span>{[r.faculty, r.year ? `${r.year}-ci kurs` : ""].filter(Boolean).join(" · ")}</span></div><span className="note">{r.joined ? fmtT(Date.parse(r.joined)) : ""}</span></div>)}</div> : <p className="note">Hələ yoxdur. Google Sheets qoşulanda avtomatik dolacaq.</p>}</Card>
      </div>
      <p className="note">Profil linki verənlər: Instagram {m.withInstagram} · LinkedIn {m.withLinkedin} · GitHub {m.withGithub}. Ətraflı siyahı və aktivlik balı &quot;Reytinq&quot; bölməsindədir (ora da avtomatik düşür).</p>
    </>
  );
}

/* ============================ Sosial ============================ */
function SocialView({ d, go }: { d: Any; go: (v: View) => void }) {
  const block = (p: "instagram" | "tiktok", name: string) => {
    const s = d.social[p]; const series = s.series as Any[]; const last = s.latest;
    const back = (n: number) => { const t = series.filter((x) => Date.now() - Date.parse(x.day) >= n * 864e5).pop(); return t && last ? last.followers - t.followers : null; };
    if (!last) return (
      <Card title={name}><p className="note">{s.error ? `Xəta: ${s.error}` : "Qoşulmayıb."} Hər gün izləyici sayı, postların bəyənmə və şərhləri avtomatik yığılacaq{p === "instagram" ? ", şərh yazan üzvlər reytinqə düşəcək" : ""}.</p><button className="btn sec sm" type="button" onClick={() => go("setup")}>Necə qoşulur →</button></Card>
    );
    const d7 = back(7), d30 = back(30);
    return (
      <Card title={`${name} · @${last.username || ""}`}>
        <div className="a-kpis" style={{ marginBottom: 12 }}>
          <div className="panel kpi a-kpi"><span className="lbl">İzləyici</span><div className="num">{fmtN(last.followers)}</div></div>
          <div className="panel kpi a-kpi"><span className="lbl">7 gündə</span><div className="num">{d7 == null ? "—" : (d7 >= 0 ? "+" : "") + d7}</div></div>
          <div className="panel kpi a-kpi"><span className="lbl">30 gündə</span><div className="num">{d30 == null ? "—" : (d30 >= 0 ? "+" : "") + d30}</div></div>
          <div className="panel kpi a-kpi"><span className="lbl">Post</span><div className="num">{fmtN(last.posts)}</div></div>
        </div>
        {series.length > 1 && <Columns data={series.map((x) => [dm(x.day), x.followers] as [string, number])} unit="izləyici" />}
        {(s.items as Any[]).length > 0 && <div className="tablewrap" style={{ marginTop: 12 }}><table className="table"><thead><tr><th>Tarix</th><th>Post</th>{p === "tiktok" && <th>Baxış</th>}<th>Bəyənmə</th><th>Şərh</th></tr></thead>
          <tbody>{(s.items as Any[]).map((x) => <tr key={x.id}><td className="num">{dm(String(x.day || ""))}</td><td>{x.url ? <a href={x.url} target="_blank" rel="noopener noreferrer">{x.caption || "post"}</a> : x.caption}</td>{p === "tiktok" && <td className="num">{fmtN(x.views)}</td>}<td className="num">{fmtN(x.likes)}</td><td className="num">{fmtN(x.comments)}</td></tr>)}</tbody></table></div>}
        <p className="note">Yeniləndi: {ago(s.lastAt)}</p>
      </Card>
    );
  };
  return (
    <>
      <div className="a-grid2">{block("instagram", "Instagram")}{block("tiktok", "TikTok")}</div>
      <div className="a-grid2">
        <Card title="LinkedIn"><p className="note">DataTech hazırda şəxsi profil kimi açılıb (linkedin.com/in/datatech-beu). LinkedIn şəxsi profillər üçün analitika API-si vermir. Avtomatik izləmək üçün <b>Company Page</b> açmaq və LinkedIn-dən &quot;Community Management API&quot; təsdiqi almaq lazımdır. O vaxta qədər LinkedIn aktivliyi &quot;Reytinq → Data yüklə&quot; ilə cədvəl kimi əlavə olunur.</p></Card>
        <Card title="Discord"><p className="note">Discord serveri açılanda WhatsApp ilə eyni kollektor onu da izləyəcək: mesajlar, qoşulan/çıxan, aktiv üzvlər. Analitika &quot;WhatsApp və Discord&quot; bölməsində görünür.</p><button className="btn sec sm" type="button" onClick={() => go("chat")}>Bax →</button></Card>
      </div>
    </>
  );
}

/* ============================ Qoşulmalar ============================ */
function ServerSetup() {
  return (
    <section className="panel box a-card"><h3>Başlamaq üçün 1 addım qalıb</h3>
      <p className="note">Avtomatik toplama sayt serverində işləyir. Serverin Firebase-ə yaza bilməsi üçün bir dəfə &quot;service account&quot; açarı lazımdır.</p>
      <Steps items={[
        <>Bu linki aç: <a href={`https://console.firebase.google.com/project/${PROJECT}/settings/serviceaccounts/adminsdk`} target="_blank" rel="noopener noreferrer">Firebase → Project settings → Service accounts</a> → <b>Generate new private key</b> → <b>Generate key</b>. Kompüterə bir .json faylı düşəcək.</>,
        <>Faylı Notepad ilə aç və içindəki <b>bütün mətni</b> kopyala.</>,
        <><a href="https://vercel.com/yura11/datatech-website/settings/environment-variables" target="_blank" rel="noopener noreferrer">Vercel → datatech-website → Settings → Environment Variables</a> → Key: <code>FIREBASE_SERVICE_ACCOUNT</code>, Value: kopyaladığın mətn → <b>Save</b>.</>,
        <>Vercel → Deployments → sonuncunun yanında ⋯ → <b>Redeploy</b>. 1–2 dəqiqə sonra bu səhifəni yenilə.</>,
      ]} />
      <p className="note">Bu açar gizlidir: onu heç kimə göndərmə, yalnız Vercel-ə yapışdır. JSON faylını sonra kompüterdən silə bilərsən.</p>
    </section>
  );
}

function SetupView({ data, setup, run, busy }: { data: Any | null; setup: Any | null; run: (b: Any, msg?: string) => Promise<Any | null>; busy: boolean }) {
  const site = typeof window !== "undefined" ? location.origin : "";
  const keys = (setup?.keys || {}) as Record<string, string>;
  const st = data?.status || {};
  const [ig, setIg] = useState({ token: "", fbUserId: "" });
  const [tt, setTt] = useState({ clientKey: "", clientSecret: "" });
  const [bf, setBf] = useState("");
  const H = data ? Object.fromEntries(health(data).map((x) => [x.key, x])) : {};
  const Head = ({ k, title }: { k: string; title: string }) => <h3 style={{ justifyContent: "flex-start", gap: 10, flexWrap: "wrap" }}>{H[k] && <Dot h={H[k].h} />}{title}{H[k] && <span className="note" style={{ marginLeft: "auto", fontWeight: 400 }}>{H[k].text}</span>}</h3>;

  const backfill = async (f?: File) => {
    if (!f) return;
    const msgs = parseWhatsapp(await f.text());
    if (!msgs.length) { setBf("Faylda mesaj tapılmadı. WhatsApp → qrup → ⋮ → Daha çox → Söhbəti ixrac et → Mediasız."); return; }
    let written = 0;
    for (let i = 0; i < msgs.length; i += 1200) {
      setBf(`Göndərilir… ${Math.min(i + 1200, msgs.length)} / ${msgs.length}`);
      const r = await run({ action: "backfill", messages: msgs.slice(i, i + 1200), last: i + 1200 >= msgs.length, month: msgs[msgs.length - 1].day.slice(0, 7) });
      if (!r) { setBf("Dayandı, xətaya bax."); return; }
      written += r.result?.written || 0;
    }
    setBf(`Hazırdır: ${written} yeni mesaj əlavə olundu (${msgs.length} oxundu; artıq olanlar və bot işə düşəndən sonrakılar təkrar sayılmadı).`);
  };

  if (!setup) return <p className="note">Yüklənir…</p>;
  const cron = st.cron;
  return (
    <div className="stack">
      <p className="note">Hər mənbə bir dəfə qurulur, sonra hər şey özü gəlir. Aşağıdakı kodlarda açarlar artıq yazılıb: sadəcə kopyala-yapışdır. Açarı heç kimlə paylaşma; paylaşsan &quot;Açarı yenilə&quot; bas.</p>

      <section className="panel box a-card"><Head k="sheets" title="1. Üzv forması (Google Sheets) → sayt" />
        <Steps items={[
          <><a href="https://docs.google.com/spreadsheets/d/1O7QbsJMh2B7xIFW06Q0hnWCUBLy_AzZKATTxwOFQ5mI/edit" target="_blank" rel="noopener noreferrer">&quot;DataTech üzvlər&quot; cədvəlini aç</a> → <b>Extensions → Apps Script</b>.</>,
          <>Oradakı kodu sil, aşağıdakını yapışdır → 💾 Save.</>,
          <>Yuxarıda funksiya siyahısından <b>setup</b> seç → <b>Run</b> → Google icazə soruşacaq: hesabını seç → Advanced → Go to project → <b>Allow</b>.</>,
          <>Hazırdır: indiki bütün üzvlər dərhal, hər yeni form cavabı isə saniyələr içində saytda görünəcək.</>,
        ]} />
        <Code text={sheetsScript(site, keys.sheets || "")} rows={8} />
        <p className="note">Tədbir qeydiyyatı/iştirak cədvəllərini də eyni yolla qoşmaq olar: kodun yuxarısındakı SOURCES siyahısına nümunədəki kimi sətir əlavə et. {st.sheets && <>Son sinxron: {fmtT(st.sheets.lastAt)}, {st.sheets.lastRows} sətir.</>}</p>
        <button className="btn sec sm" type="button" disabled={busy} onClick={() => run({ action: "rotate", source: "sheets" }, "Yeni açar yaradıldı. Kodu yenidən kopyalayıb Apps Script-ə yapışdır.")}>Açarı yenilə</button>
      </section>

      <section className="panel box a-card"><Head k="whatsapp" title="2. WhatsApp söhbət qrupu (bot)" />
        <p className="note">WhatsApp-ın qrup mesajlarını oxumaq üçün rəsmi API-si yoxdur. Ona görə kiçik bir proqram (kollektor) WhatsApp Web kimi &quot;əlaqəli cihaz&quot; olaraq qoşulur, qrupu <b>yalnız oxuyur</b> və hər mesajı, qoşulan/çıxanı sayta göndərir. Tövsiyə: bunun üçün <b>ayrıca nömrə</b> işlət (Samsung-da &quot;Dual Messenger&quot; ilə ikinci SIM-ə ikinci WhatsApp). Öz əsas nömrən də işləyir, amma qeyri-rəsmi qoşulma olduğu üçün kiçik bloklanma riski var. Kompüter/server söndükdə mesajlar itmir: qoşulanda WhatsApp onları çatdırır.</p>
        <Steps items={[
          <>Bot nömrəsini söhbət qrupuna əlavə et (və ya aşağıda <code>WA_AUTO_JOIN=1</code> yaz, özü linklə qoşulsun).</>,
          <>Kodu yüklə: <a href={REPO_ZIP} target="_blank" rel="noopener noreferrer">ZIP</a> (aç → <code>automation/collector</code> qovluğu) və ya <a href={COLLECTOR_DIR} target="_blank" rel="noopener noreferrer">GitHub-da bax</a>.</>,
          <>Həmin qovluqda <code>.env</code> adlı fayl yarat və aşağıdakı mətni ora yapışdır.</>,
          <><b>Docker Desktop</b> ilə: qovluqda terminal aç → <code>docker compose up -d</code> → <code>docker compose logs -f</code>. Və ya <b>Node.js 22</b> ilə: <code>start-windows.bat</code> faylına iki dəfə klik.</>,
          <>Ekranda QR çıxacaq: bot nömrəsinin telefonunda WhatsApp → ⋮ → <b>Əlaqəli cihazlar</b> → <b>Cihaz əlavə et</b> → skan et. Bir dəfəlikdir.</>,
          <>Yuxarıdakı nöqtə yaşıl olacaq. Kompüter açıq olduqca işləyir; 24/7 üçün pulsuz bulud serverinə (Oracle/Google Cloud free tier) köçürmək olar.</>,
        ]} />
        <Code text={collectorEnv(site, keys.whatsapp || "", keys.discord || "")} rows={7} />
        {st.whatsapp?.bot && <p className="note">Bot: {st.whatsapp.bot.connected ? "qoşulub" : "qoşulmayıb"} · qrup: {st.whatsapp.bot.group || "—"} ({st.whatsapp.bot.size || "?"} nəfər) · növbədə: {st.whatsapp.bot.queue ?? 0} · son siqnal: {ago(st.whatsapp.heartbeatAt)}</p>}
        <p className="note">Üzvlərə qrupda bir dəfə bildirmək düzgün olar: &quot;Qrupun aktivlik statistikası DataTech reytinqi üçün avtomatik hesablanır&quot;.</p>
        <button className="btn sec sm" type="button" disabled={busy} onClick={() => run({ action: "rotate", source: "whatsapp" }, "Yeni WhatsApp açarı yaradıldı. .env faylında WA_KEY-i dəyiş və kollektoru yenidən başlat.")}>Açarı yenilə</button>
      </section>

      <section className="panel box a-card"><h3>3. Köhnə WhatsApp tarixçəsi (bir dəfəlik, istəyə bağlı)</h3>
        <p className="note">Bot işə düşməzdən əvvəlki mesajları da analizə qatmaq üçün: qrup → ⋮ → Daha çox → <b>Söhbəti ixrac et → Mediasız</b> → .txt faylını bura at. Yalnız botdan əvvəlki mesajlar əlavə olunur, heç nə iki dəfə sayılmır.</p>
        <input type="file" accept=".txt,text/plain" disabled={busy} onChange={(e) => { backfill(e.target.files?.[0]); e.target.value = ""; }} />
        {bf && <p className="note">{bf}</p>}
      </section>

      <section className="panel box a-card"><Head k="discord" title="4. Discord (server açılanda)" />
        <Steps items={[
          <><a href="https://discord.com/developers/applications" target="_blank" rel="noopener noreferrer">discord.com/developers</a> → New Application → <b>Bot</b> → Reset Token → tokeni kopyala.</>,
          <>Eyni səhifədə <b>Message Content Intent</b> və <b>Server Members Intent</b> aç → Save.</>,
          <>OAuth2 → URL Generator: scope <b>bot</b>, icazə <b>View Channels</b> + <b>Read Message History</b> → linklə botu serverə əlavə et.</>,
          <>Kollektorun <code>.env</code> faylında <code>DISCORD_TOKEN=</code> sətrinə tokeni yaz və yenidən başlat. Discord açarı artıq yuxarıdakı mətndə var.</>,
        ]} />
        <p className="note">Üzv formasına &quot;Discord istifadəçi adın&quot; sualı əlavə etsən, Discord aktivliyi də adlara bağlanacaq.</p>
      </section>

      <section className="panel box a-card"><Head k="instagram" title="5. Instagram" />
        <Steps items={[
          <>Instagram tətbiqində @datatech.beu → Settings → Account type → <b>Professional (Creator və ya Business)</b> hesaba keç (pulsuzdur).</>,
          <><a href="https://developers.facebook.com/apps" target="_blank" rel="noopener noreferrer">developers.facebook.com/apps</a> → Create app → &quot;Other&quot; → Business → app-a <b>Instagram</b> məhsulunu əlavə et → &quot;API setup with Instagram login&quot;.</>,
          <>&quot;Generate access tokens&quot; → @datatech.beu hesabını əlavə et → token yarat (instagram_business_basic və instagram_business_manage_comments icazələri ilə) → kopyala.</>,
          <>Tokeni bura yapışdır → Yadda saxla. Token 60 gün yaşayır, sayt onu özü yeniləyir.</>,
        ]} />
        <div className="a-bar" style={{ flexWrap: "wrap" }}>
          <input className="input" placeholder={setup.social?.instagram?.connected ? "Token saxlanıb (yenisini yazmaq olar)" : "Instagram access token"} value={ig.token} onChange={(e) => setIg({ ...ig, token: e.target.value })} style={{ flex: 1, minWidth: 220 }} />
          <button className="btn sm" type="button" disabled={busy || ig.token.length < 20} onClick={async () => { const r = await run({ action: "instagram", ...ig }, "Instagram qoşuldu."); if (r) setIg({ token: "", fbUserId: "" }); }}>Yadda saxla və yoxla</button>
          {setup.social?.instagram?.connected && <button className="btn sec sm" type="button" disabled={busy} onClick={() => run({ action: "instagram_now" }, "Instagram yeniləndi.")}>İndi yenilə</button>}
        </div>
        <details><summary className="note">Facebook Page ilə bağlı köhnə üsul (Instagram User ID)</summary><input className="input" placeholder="Instagram Business User ID (yalnız Facebook Graph tokeni üçün)" value={ig.fbUserId} onChange={(e) => setIg({ ...ig, fbUserId: e.target.value })} style={{ marginTop: 8 }} /></details>
      </section>

      <section className="panel box a-card"><Head k="tiktok" title="6. TikTok" />
        <Steps items={[
          <><a href="https://developers.tiktok.com/apps" target="_blank" rel="noopener noreferrer">developers.tiktok.com</a> → Connect an app → <b>Login Kit</b> əlavə et, scopes: <code>user.info.basic</code>, <code>user.info.stats</code>, <code>video.list</code>.</>,
          <>Redirect URI kimi bunu yaz: <code>{setup.social?.tiktok?.redirect}</code> <Copy text={setup.social?.tiktok?.redirect || ""} /></>,
          <>App təsdiqlənənə qədər &quot;Sandbox&quot; rejimində @datatech.beu hesabını &quot;Target users&quot;-ə əlavə et.</>,
          <>Client key və Client secret-i bura yaz → <b>TikTok-u qoş</b> → @datatech.beu ilə daxil ol → icazə ver.</>,
        ]} />
        <div className="a-bar" style={{ flexWrap: "wrap" }}>
          <input className="input" placeholder={setup.social?.tiktok?.app ? "Client key saxlanıb" : "Client key"} value={tt.clientKey} onChange={(e) => setTt({ ...tt, clientKey: e.target.value })} style={{ flex: 1, minWidth: 180 }} />
          <input className="input" placeholder={setup.social?.tiktok?.app ? "Client secret saxlanıb" : "Client secret"} type="password" value={tt.clientSecret} onChange={(e) => setTt({ ...tt, clientSecret: e.target.value })} style={{ flex: 1, minWidth: 180 }} />
          <button className="btn sm" type="button" disabled={busy || (!tt.clientKey && !setup.social?.tiktok?.app)} onClick={async () => { const r = await run({ action: "tiktok_app", ...tt }); if (r?.url) location.href = r.url; }}>TikTok-u qoş</button>
          {setup.social?.tiktok?.connected && <button className="btn sec sm" type="button" disabled={busy} onClick={() => run({ action: "tiktok_now" }, "TikTok yeniləndi.")}>İndi yenilə</button>}
        </div>
      </section>

      <section className="panel box a-card"><h3>7. LinkedIn</h3>
        <p className="note">Şəxsi profil (linkedin.com/in/datatech-beu) üçün LinkedIn heç bir analitika API-si vermir. Avtomatlaşdırmaq üçün: <b>LinkedIn Company Page</b> aç → developer.linkedin.com-da app yarat → &quot;Community Management API&quot; üçün müraciət et (təsdiq bir neçə həftə çəkə bilər). Təsdiq gələndə bura qoşmaq asandır. İndilik LinkedIn aktivliyi &quot;Reytinq → Data yüklə&quot; ilə əlavə olunur.</p>
      </section>

      <section className="panel box a-card"><Head k="cron" title="8. Gecə avtomatikası və AI" />
        <p className="note">Hər gecə 00:00 (Bakı) sayt özü: saytın günlük statistikasını cəmləyir, Instagram/TikTok rəqəmlərini götürür, WhatsApp aktivliyini reytinqə ötürür, son 7 günün AI analizini hazırlayır. AI: {setup.ai ? "hazır (Gemini)" : "Vercel-də GEMINI_API_KEY yoxdur"}.</p>
        {cron && <p className="note">Son iş: {fmtT(cron.lastAt)} ({cron.by === "cron" ? "avtomatik" : "əl ilə"}). {Object.entries(cron.results || {}).map(([k, v]) => `${k}: ${(v as Any)?.error ? "xəta" : "ok"}`).join(" · ")}</p>}
        <button className="btn sec sm" type="button" disabled={busy} onClick={() => run({ action: "daily" }, "Gündəlik avtomatika indi işlədi.")}>{busy ? "İşləyir…" : "İndi işə sal"}</button>
      </section>
    </div>
  );
}
