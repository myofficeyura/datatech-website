"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { NAV } from "@/lib/data";
import { useLang, type DictKey } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { Icon } from "./Icon";
import { Chat } from "./Chat";
import { setTrackAdmin, track } from "@/lib/track";
import { sound } from "./fx/sound";

const ToastCtx = createContext<(m: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);


function initials(n?: string) { return (n || "?").split(" ").map((s) => s[0]).join("").slice(0, 2).toUpperCase(); }

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { t, lang, setLang } = useLang();
  const { user, ready } = useAuth();
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [sheet, setSheet] = useState(false);
  const [more, setMore] = useState(false);
  // Yuxarı panel scroll olanda şüşə fonu alır.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(scrollY > 12);
    on(); addEventListener("scroll", on, { passive: true }); return () => removeEventListener("scroll", on);
  }, []);
  const [toast, setToast] = useState<string | null>(null);
  const tt = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => { setTheme((document.documentElement.dataset.theme as "dark" | "light") || "dark"); }, []);
  useEffect(() => { setSheet(false); setMore(false); }, [path]);
  // Analitika: hər səhifə baxışı (giriş vəziyyəti bilinəndən sonra, admin sayılmır).
  useEffect(() => {
    if (!ready) return;
    setTrackAdmin(Boolean(user?.isAdmin));
    if (!path.startsWith("/admin") && !path.startsWith("/r/")) track("page_view", { path });
  }, [path, ready, user?.isAdmin]);
  // Xarici linklərə kliklər (WhatsApp, Instagram, LinkedIn və s.).
  useEffect(() => {
    const on = (e: MouseEvent) => {
      const a = (e.target as HTMLElement)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || !/^https?:/.test(a.href) || a.host === location.host) return;
      const u = new URL(a.href);
      track("click_out", { target: (u.hostname.replace(/^www\./, "") + u.pathname).slice(0, 120), label: (a.textContent || "").trim().slice(0, 60) });
    };
    document.addEventListener("click", on, true);
    return () => document.removeEventListener("click", on, true);
  }, []);
  const flip = () => {
    const n = theme === "dark" ? "light" : "dark";
    setTheme(n); document.documentElement.dataset.theme = n;
    try { localStorage.setItem("dt-theme", n); } catch {}
  };
  const show = (m: string) => { setToast(m); clearTimeout(tt.current); tt.current = setTimeout(() => setToast(null), 2400); };
  const on = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));
  const logo = theme === "dark" ? "/img/logo-white.png" : "/img/logo-blue.png";

  const Tools = () => (
    <div className="tools">
      <button className="chip lang" type="button" onClick={() => setLang(lang === "az" ? "en" : "az")} aria-label="Dil / Language">{lang.toUpperCase()}</button>
      <button className="chip" type="button" onClick={flip} aria-label="Tema"><Icon name={theme === "dark" ? "sun" : "moon"} /></button>
    </div>
  );

  const primary = ["/tedbirler", "/imkanlar", "/komanda", "/mentorlar", "/reytinq"];
  const extra = [...NAV.main.filter((n) => n.href !== "/" && !primary.includes(n.href)), ...NAV.more];
  const isHome = path === "/";

  return (
    <ToastCtx.Provider value={show}>
      {!isHome && <div className="field" aria-hidden="true"><div className="blob b1" /><div className="blob b2" /></div>}

      <header className={"topbar" + (scrolled ? " scrolled" : "")}>
        <Link className="brand" href="/" title="DataTech"><img src={logo} alt="" width={22} height={28} /><b>DataTech</b></Link>
        <nav className="tnav" aria-label="Naviqasiya">
          {primary.map((h) => { const n = NAV.main.find((x) => x.href === h)!; return (
            <Link key={h} href={h} className={on(h) ? "on" : ""}>{t(n.key as DictKey)}</Link>
          ); })}
          <div className="tmore">
            <button type="button" onClick={() => setMore((v) => !v)} aria-expanded={more} className={extra.some((n) => on(n.href)) ? "on" : ""}>{t("more")}<Icon name="more" size={16} /></button>
            {more && <div className="tmenu" onMouseLeave={() => setMore(false)}>
              {extra.map((n) => <Link key={n.href} href={n.href} className={on(n.href) ? "on" : ""} onClick={() => setMore(false)}><Icon name={n.icon} /><span>{t(n.key as DictKey)}</span></Link>)}
              {user?.isAdmin && <Link href="/admin" onClick={() => setMore(false)}><Icon name="settings" /><span>{t("admin")}</span></Link>}
            </div>}
          </div>
        </nav>
        <div className="tright">
          <SoundToggle />
          <Tools />
          <Link className={"tcab" + (on("/kabinet") ? " on" : "")} href="/kabinet" title={user ? t("cabinet") : t("signin")}>
            <span className="av">{user ? initials(user.name) : <Icon name="user" size={15} />}</span>
            <span className="lbl">{user ? t("cabinet") : t("signin")}</span>
          </Link>
        </div>
      </header>

      <main className={isHome ? "full" : ""}>{isHome ? children : <div className="wrap">{children}</div>}</main>

      <nav className="bottom" aria-label="Alt naviqasiya">
        {[NAV.main[0], NAV.main[2], NAV.main[5], { href: "/kabinet", key: "cabinet", icon: "user" }].map((n) => (
          <Link key={n.href} href={n.href} className={on(n.href) ? "on" : ""}><Icon name={n.icon} /><span>{t((n.key === "home" ? "home_s" : n.key) as DictKey)}</span></Link>
        ))}
        <button type="button" onClick={() => setSheet((s) => !s)} aria-expanded={sheet} className={sheet ? "on" : ""}><Icon name="more" /><span>{t("more")}</span></button>
      </nav>
      <div className={"sheet" + (sheet ? " open" : "")} aria-hidden={!sheet}>
        <div className="grid">
          {[NAV.main[1], NAV.main[3], NAV.main[4], ...NAV.main.slice(6), ...NAV.more].map((n) => (
            <Link key={n.href} href={n.href} tabIndex={sheet ? 0 : -1}><Icon name={n.icon} /><span>{t(n.key as DictKey)}</span></Link>
          ))}
          {user?.isAdmin && <Link href="/admin" tabIndex={sheet ? 0 : -1}><Icon name="settings" /><span>{t("admin")}</span></Link>}
        </div>
      </div>

      <Chat />
      <div className={"toast" + (toast ? " show" : "")} role="status">{toast}</div>
    </ToastCtx.Provider>
  );
}

function SoundToggle() {
  const [on, setOn] = useState(false);
  useEffect(() => { sound.init(); setOn(sound.on); return sound.sub(setOn); }, []);
  return (
    <button type="button" className={"chip sndt" + (on ? " on" : "")} onClick={() => sound.set(!on)} aria-pressed={on} aria-label={on ? "Səsi bağla" : "Səsi aç"} title={on ? "Səsi bağla" : "Səsi aç"}>
      <span className="eq" aria-hidden="true"><i /><i /><i /></span>
    </button>
  );
}
