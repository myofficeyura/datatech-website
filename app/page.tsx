"use client";
import "./home.css";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { MENTORS, SITE, STATS, SUBGROUPS, TEAM, EVENTS } from "@/lib/data";
import { useLang } from "@/lib/i18n";

const dmy = (iso: string) => iso.slice(0, 10).split("-").reverse().join(".");
import { RegButton, upcomingEvents } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { Field, fx, type Scene } from "@/components/fx/Field";
import { sound } from "@/components/fx/sound";
import { Counter, CursorLight, Magnetic, Reveal, SmoothScroll, Words, prefersReduced, useScrollProgress } from "@/components/fx/motion";

// Hər bölmə fondakı hissəciklərə hansı formaya keçəcəyini deyir (ekranın ortasından keçəndə).
function useScenes() {
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>("[data-fx]"));
    let first = true;
    const io = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) {
        fx.scene(e.target.getAttribute("data-fx") as Scene);
        if (!first) sound.whoosh();
        first = false;
      }
    }, { rootMargin: "-50% 0px -50% 0px" });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
}

function SoundChip({ big }: { big?: boolean }) {
  const { lang } = useLang();
  const [on, setOn] = useState(false);
  useEffect(() => { setOn(sound.on); return sound.sub(setOn); }, []);
  const az = lang === "az";
  return (
    <button type="button" className={"snd" + (on ? " on" : "") + (big ? " big" : "")} onClick={() => sound.set(!on)} aria-pressed={on}>
      <span className="eq" aria-hidden="true"><i /><i /><i /><i /></span>
      {big ? (on ? (az ? "Səs açıqdır" : "Sound on") : (az ? "Səsi aç, sayt canlansın" : "Turn on sound")) : (on ? (az ? "Səs" : "Sound") : (az ? "Səssiz" : "Muted"))}
    </button>
  );
}

// Manifest: scroll etdikcə sözlər bir-bir işıqlanır.
function Manifest({ text }: { text: string }) {
  const [ref, p] = useScrollProgress<HTMLElement>();
  const words = text.split(" ");
  const lit = prefersReduced() ? words.length : Math.floor(p * 1.25 * words.length);
  return (
    <section ref={ref} className="h-manifest" data-fx="scatter">
      <div className="stick">
        <p aria-label={text}>{words.map((w, i) => <span key={i} aria-hidden="true" className={i < lit ? "on" : ""}>{w} </span>)}</p>
      </div>
    </section>
  );
}

function Tracks() {
  const { tr, lang } = useLang();
  const az = lang === "az";
  const [ref, p] = useScrollProgress<HTMLElement>();
  const n = SUBGROUPS.length;
  const idx = Math.min(n - 1, Math.floor(p * n * 0.999));
  const last = useRef(-1);
  useEffect(() => {
    if (p <= 0 || p >= 1) return;
    if (idx !== last.current) { last.current = idx; fx.focus(idx); sound.note(idx); }
  }, [idx, p]);
  return (
    <section ref={ref} className="h-tracks" data-fx="clusters" style={{ height: `${n * 85 + 60}svh` }}>
      <div className="stick">
        <div className="tr-side">
          <span className="kicker"><i />{az ? `${n} alt qrup · hər rəng bir istiqamət` : `${n} sub-groups · one colour each`}</span>
          <h2 className="h2">{az ? "Öz yolunu seç." : "Pick your path."}</h2>
          <ol className="tr-list">
            {SUBGROUPS.map((g, i) => {
              const lead = TEAM.find((m) => m.id === g.lead);
              return (
                <li key={g.id} className={i === idx ? "on" : ""} style={{ ["--c" as string]: `var(--fx${i + 1})` }}>
                  <span className="n num">0{i + 1}</span>
                  <div>
                    <b>{tr(g.name)}</b>
                    <div className="more">
                      <p>{tr(g.about)}</p>
                      {lead && <span className="lead"><img src={lead.photo} alt="" width={28} height={28} />{lead.name}</span>}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
          <div className="tr-bar" aria-hidden="true"><i style={{ transform: `scaleX(${p})` }} /></div>
          <Link className="link" href="/komanda#alt-qruplar">{az ? "Alt qrupa yazıl" : "Join a sub-group"} <Icon name="arrow" size={16} /></Link>
        </div>
      </div>
    </section>
  );
}

function Team() {
  const { tr, lang } = useLang();
  const [ref, p] = useScrollProgress<HTMLElement>();
  const track = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  useEffect(() => {
    const m = () => { const el = track.current; if (el) setShift(Math.max(0, el.scrollWidth - innerWidth + 40)); };
    m(); addEventListener("resize", m); return () => removeEventListener("resize", m);
  }, []);
  return (
    <section ref={ref} className="h-team" data-fx="scatter" style={{ height: `calc(100svh + ${shift}px)` }}>
      <div className="stick">
        <div className="tm-head">
          <span className="kicker"><i />{lang === "az" ? "İdarə heyəti" : "The board"}</span>
          <h2 className="h2">{lang === "az" ? "Bunu quranlar." : "The people behind it."}</h2>
        </div>
        <div className="tm-track" ref={track} style={{ transform: `translate3d(${-p * shift}px,0,0)` }}>
          {TEAM.map((m, i) => (
            <a key={m.id} className="tm-card" href={m.linkedin || `/komanda#${m.id}`} target={m.linkedin ? "_blank" : undefined} rel="noopener noreferrer" style={{ ["--c" as string]: `var(--fx${(i % 5) + 1})` }}>
              <figure><img src={m.photo} alt={m.name} loading="lazy" width={320} height={400} /></figure>
              <div><b>{m.name}</b><span>{tr(m.role)}</span></div>
              {m.linkedin && <span className="li">LinkedIn <Icon name="arrow" size={14} /></span>}
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}

function InfoDay() {
  const { tr, lang } = useLang();
  const info = EVENTS.find((e) => e.slug === "info-gun");
  const [ref, p] = useScrollProgress<HTMLElement>();
  if (!info?.gallery || info.gallery.length < 2) return null;
  const az = lang === "az";
  const open = prefersReduced() ? 1 : 0.45 + 0.55 * Math.min(1, p * 3);
  return (
    <section ref={ref} className="h-info" data-fx="scatter">
      <div className="stick">
        <div className="if-photos" style={{ ["--o" as string]: open }}>
          <figure className="a"><img src={info.gallery[1]} alt={az ? "İnfo gündə 60-dan çox tələbə zalda" : "60+ students at the info day"} loading="lazy" /></figure>
          <figure className="b"><img src={info.gallery[0]} alt={az ? "İnfo gündə təqdimat" : "Talk at the info day"} loading="lazy" /></figure>
        </div>
        <div className="if-text">
          <span className="kicker"><i />{dmy(info.date)}</span>
          <h2 className="h2"><Words text={az ? "Hər şey bir zalda başladı." : "It all started in one hall."} /></h2>
          <p className="muted">{tr(info.desc)}</p>
          <div className="if-kpis">
            <div><b><Counter to={STATS.infoDay} suffix="+" /></b><span>{az ? "iştirakçı" : "attendees"}</span></div>
            {info.rating ? <div><b className="num">{info.rating.toFixed(1)}</b><span>{az ? "orta rəy, 5 üzərindən" : "average, out of 5"}</span></div> : null}
          </div>
          <Link className="link" href="/qalereya">{az ? "Qalereyaya bax" : "See the gallery"} <Icon name="arrow" size={16} /></Link>
        </div>
      </div>
    </section>
  );
}

export default function Home() {
  const { t, tr, lang } = useLang();
  const az = lang === "az";
  const next = upcomingEvents()[0];
  useScenes();
  useEffect(() => { sound.init(); document.documentElement.classList.add("home"); return () => document.documentElement.classList.remove("home"); }, []);

  return (
    <div className="h">
      <Field big={`${STATS.members}+`} />
      <SmoothScroll />
      <CursorLight />

      {/* 1. Giriş: hissəciklər DataTech loqosuna yığılır */}
      <section className="h-hero" data-fx="logo">
        <div className="hero-in">
          <Reveal className="award"><Icon name="trophy" size={15} />{az ? `${STATS.communities} icma arasında 1-ci yer · BMU 2026` : `1st of ${STATS.communities} communities · BEU 2026`}</Reveal>
          <h1 className="h1">
            <Words text={az ? `${STATS.members}+ tələbə.` : `${STATS.members}+ students.`} />{" "}
            <Words text={az ? `${STATS.subgroups} istiqamət.` : `${STATS.subgroups} tracks.`} delay={160} />{" "}
            <Words className="grad" text={az ? "Bir şəbəkə." : "One network."} delay={320} />
          </h1>
          <Reveal as="p" className="lead" delay={420}>{az
            ? "DataTech Bakı Mühəndislik Universitetinin süni intellekt və data elmi icmasıdır. Dərslər, hackathonlar, real layihələr və sənayedən mentorlar."
            : "DataTech is Baku Engineering University's AI and data science community. Lessons, hackathons, real projects and industry mentors."}</Reveal>
          <Reveal className="cta" delay={520}>
            <Magnetic><Link className="b-pri" href="/qosul" onClick={() => sound.pop()}>{t("join")}<Icon name="arrow" size={18} /></Link></Magnetic>
            <Link className="b-ghost" href="/tedbirler">{az ? "Tədbirlər" : "Events"}</Link>
          </Reveal>
          <Reveal delay={640}><SoundChip big /></Reveal>
        </div>
        <div className="scroll-hint" aria-hidden="true"><span>{az ? "Aşağı sürüşdür" : "Scroll"}</span><i /></div>
      </section>

      {/* 2. Manifest */}
      <Manifest text={az
        ? "16.11.2026-da qurulduq. Məqsədimiz sadədir: hər BMU tələbəsi data və AI ilə real bir şey qura bilsin və bunu başqaları ilə bölüşsün."
        : "We started on 16.11.2026. Our goal is simple: every BEU student should be able to build something real with data and AI, and share it."} />

      {/* 3. Alt qruplar: hissəciklər 5 klasterə bölünür */}
      <Tracks />

      {/* 4. Rəqəmlər: hissəciklər üzv sayını yazır */}
      <section className="h-num" data-fx="n180">
        <div className="stick">
          <div className="num-under">
            <Reveal as="p" className="num-cap">{az ? "üzv. Hər nöqtə bir tələbədir." : "members. Every dot is a student."}</Reveal>
            <div className="num-row">
              <Reveal delay={0}><b><Counter to={STATS.infoDay} suffix="+" /></b><span>{az ? "info gün iştirakçısı" : "info day attendees"}</span></Reveal>
              <Reveal delay={90}><b><Counter to={STATS.subgroups} /></b><span>{az ? "alt qrup" : "sub-groups"}</span></Reveal>
              <Reveal delay={180}><b><Counter to={MENTORS.length} /></b><span>{az ? "sənaye mentoru" : "industry mentors"}</span></Reveal>
              <Reveal delay={270}><b><Counter to={STATS.events} /></b><span>{az ? "keçirilmiş tədbir" : "events held"}</span></Reveal>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Mükafat: #1 */}
      <section className="h-award" data-fx="one">
        <div className="stick">
          <div className="aw-text">
            <span className="kicker"><i />28.11.2026</span>
            <h2 className="h2"><Words text={az ? `${STATS.communities} icma. Bir birinci.` : `${STATS.communities} communities. One first place.`} /></h2>
            <Reveal as="p" className="muted">{az
              ? `Bakı Mühəndislik Universitetinin icmalar seçimində ${STATS.communities} icma arasında 1-ci yeri tutduq. Qurulmağımızdan cəmi 12 gün sonra.`
              : `We placed 1st among ${STATS.communities} communities in Baku Engineering University's community selection, just 12 days after we started.`}</Reveal>
          </div>
        </div>
      </section>

      {next && (
        <section className="h-next" data-fx="scatter">
          <Reveal className="nx-card">
            <span className="kicker"><i />{t("nextEvent")}</span>
            <h2 className="h2">{tr(next.title)}</h2>
            <p className="muted">{dmy(next.date)} · {next.time} · {tr(next.place)}</p>
            <p>{tr(next.desc)}</p>
            <RegButton slug={next.slug} />
          </Reveal>
        </section>
      )}

      <InfoDay />
      <Team />

      {MENTORS.length > 0 && (
        <section className="h-mentors" data-fx="scatter">
          <div className="mn-head">
            <span className="kicker"><i />{t("mentors")}</span>
            <h2 className="h2"><Words text={az ? "Sənayədən gələn mentorlar." : "Mentors from the industry."} /></h2>
          </div>
          <div className="mn-marq">
            <div className="mn-row">
              {[...MENTORS, ...MENTORS].map((m, i) => (
                <a key={i} className="mn-card" href={m.linkedin || "/mentorlar"} target={m.linkedin ? "_blank" : undefined} rel="noopener noreferrer" aria-hidden={i >= MENTORS.length} tabIndex={i >= MENTORS.length ? -1 : undefined}>
                  <img src={m.photo} alt="" width={64} height={64} loading="lazy" />
                  <div><b>{m.name}</b><span>{tr(m.title)}</span></div>
                </a>
              ))}
            </div>
          </div>
          <Link className="link center" href="/mentorlar">{az ? "Bütün mentorlar" : "All mentors"} <Icon name="arrow" size={16} /></Link>
        </section>
      )}

      {/* 6. Son: hissəciklər halqa olur, düymə mərkəzdə */}
      <section className="h-cta" data-fx="ring">
        <div className="cta-in">
          <h2 className="h1"><Words text={az ? "Şəbəkəyə qoşul." : "Join the network."} /></h2>
          <Reveal as="p" className="muted">{az ? "Yalnız BMU tələbələri üçün. Qeydiyyat 1 dəqiqə çəkir." : "For BEU students only. Signing up takes a minute."}</Reveal>
          <Reveal className="cta" delay={120}>
            <Magnetic strength={0.4}><Link className="b-pri xl" href="/qosul" onClick={() => sound.pop()}>{t("join")}<Icon name="arrow" size={20} /></Link></Magnetic>
            {SITE.whatsapp && <a className="b-ghost" href={SITE.whatsapp} target="_blank" rel="noreferrer">{az ? "WhatsApp qrupu" : "WhatsApp group"}</a>}
          </Reveal>
        </div>
      </section>

      <footer className="h-foot">
        <div className="ft-brand"><img src="/img/logo-white.png" alt="" width={22} height={28} className="ft-logo" /><b>DataTech</b><span className="muted">{az ? "Bakı Mühəndislik Universiteti" : "Baku Engineering University"}</span></div>
        <nav className="ft-links" aria-label={az ? "Sosial şəbəkələr" : "Social"}>
          {([["Instagram", SITE.instagram], ["TikTok", SITE.tiktok], ["YouTube", SITE.youtube], ["LinkedIn", SITE.linkedin], ["Linktree", SITE.linktree]] as const).filter(([, u]) => u).map(([n, u]) => <a key={n} href={u} target="_blank" rel="noopener noreferrer">{n}</a>)}
          <Link href="/elaqe">{t("contact")}</Link><Link href="/rey">{t("feedback")}</Link>
        </nav>
        <span className="muted small">© 2026 DataTech</span>
      </footer>
    </div>
  );
}
