"use client";
import { useEffect, useState } from "react";
import { CHANNELS, STREAK_MULT } from "@/lib/score";
import { useLang } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { firebaseEnabled } from "@/lib/firebase";
import { getRecord } from "@/lib/store";
import { LbRows, PageHead, useLeaderboard } from "@/components/ui";

const AZM = ["Yanvar", "Fevral", "Mart", "Aprel", "May", "İyun", "İyul", "Avqust", "Sentyabr", "Oktyabr", "Noyabr", "Dekabr"];
const mName = (m?: string) => (m ? `${AZM[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}` : "");

export default function Rating() {
  const { t, lang } = useLang();
  const { user } = useAuth();
  const rows = useLeaderboard(50);
  const [meta, setMeta] = useState<{ month?: string; at?: string; prevMonth?: string; prevTop?: { name: string; total: number }[]; prevRows?: { name: string; uid: string | null; total: number; rank: number }[] }>({});
  useEffect(() => { if (firebaseEnabled) getRecord("stats", "rating").then((d) => d && setMeta(d as typeof meta)).catch(() => {}); }, []);
  const az = lang === "az";
  const upd = meta.at ? new Date(meta.at).toLocaleString("ru-RU", { timeZone: "Asia/Baku", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  return (
    <>
      <PageHead eyebrow={t("rating")} title={az ? `Ayın ən aktivləri${meta.month ? `: ${mName(meta.month)}` : ""}` : "Most active this month"}
        lead={az ? "Bal hər ay sıfırdan başlayır: tədbirlər, dərslər, töhfələr, söhbət qrupu, sayt, sosial şəbəkələr və dəvətlər. Ayın birincisi mükafat qazanır." : "Scores reset monthly: events, lessons, contributions, group chat, website, social media and referrals. The monthly leader wins a reward."} />
      {!firebaseEnabled && <div className="banner">{az ? "Nümunə data göstərilir." : "Showing sample data."}</div>}
      <div className="cols">
        <div className="panel box">
          {rows ? (rows.length ? <LbRows rows={rows} meId={user?.uid} /> : <>
            <p className="note">{az ? "Bu ay yeni başladı, ballar hələ toplanır. Fəal ol, ilk sən ol!" : "The month just started, points are still coming in."}</p>
            {meta.prevRows && meta.prevRows.length > 0 && <>
              <h3 style={{ marginTop: 18 }}>{az ? `${mName(meta.prevMonth)} nəticələri` : "Last month's results"}</h3>
              <LbRows rows={meta.prevRows.map((r) => ({ id: r.uid || `p-${r.rank}`, name: r.name, points: r.total }))} meId={user?.uid} />
            </>}
          </>) : <p className="note">{t("loading")}</p>}
          {upd && <p className="note" style={{ marginTop: 10 }}>{az ? `Son yenilənmə: ${upd}` : `Updated: ${upd}`}</p>}
        </div>
        <div className="stack">
          {meta.prevTop && meta.prevTop.length > 0 && (
            <div className="panel box">
              <h3>{az ? `${mName(meta.prevMonth)} qalibləri` : "Last month's winners"}</h3>
              <div className="list">{meta.prevTop.map((r, i) => <div key={i} className="row"><span className="rank">{["🥇", "🥈", "🥉"][i]}</span><div className="grow"><b>{r.name}</b></div><span className="pts">{r.total}</span></div>)}</div>
            </div>
          )}
          <div className="panel box">
            <h3>{az ? "Bal necə yığılır (maks. 100)" : "How points work (max 100)"}</h3>
            <div className="list">{CHANNELS.map((c) => <div key={c.id} className="row"><div className="grow"><b>{c.az}</b><br /><span className="note">{c.how}</span></div><span className="pts">{c.weight}</span></div>)}</div>
            <p className="note" style={{ marginTop: 10 }}>{az ? `Ayın hər həftəsi aktiv olana ×${STREAK_MULT}. GitHub və Kaggle fəaliyyəti əlavə bonusdur.` : `Active every week: ×${STREAK_MULT}. GitHub and Kaggle give a bonus.`}</p>
          </div>
        </div>
      </div>
    </>
  );
}
