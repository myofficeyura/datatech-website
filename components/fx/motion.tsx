"use client";
// Kiçik hərəkət alətləri: görünəndə açılan bloklar, sözbəsöz başlıqlar, sayğaclar,
// scroll irəliləyişi, maqnit düymələr, yumşaq scroll və kursor işığı.
import { createElement, useEffect, useRef, useState, type ReactNode, type CSSProperties } from "react";
import { sound } from "./sound";

export const prefersReduced = () => typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function useInView<T extends Element>(opts: { once?: boolean; margin?: string } = {}) {
  const ref = useRef<T>(null);
  const [inView, setIn] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { setIn(true); if (opts.once !== false) io.disconnect(); }
      else if (opts.once === false) setIn(false);
    }, { rootMargin: opts.margin || "0px 0px -12% 0px" });
    io.observe(el); return () => io.disconnect();
  }, [opts.once, opts.margin]);
  return [ref, inView] as const;
}

export function Reveal({ as = "div", className = "", style, children, delay = 0 }: { as?: string; className?: string; style?: CSSProperties; children: ReactNode; delay?: number }) {
  const [ref, inView] = useInView<HTMLElement>();
  return createElement(as, { ref, className: `rv ${inView ? "in" : ""} ${className}`, style: { ...style, ["--d" as string]: `${delay}ms` } }, children);
}

// Başlıq sözbəsöz maskadan qalxır.
export function Words({ text, as = "span", className = "", delay = 0 }: { text: string; as?: string; className?: string; delay?: number }) {
  const [ref, inView] = useInView<HTMLElement>();
  const words = text.split(" ");
  return createElement(as, { ref, className: `words ${inView ? "in" : ""} ${className}`, "aria-label": text },
    words.flatMap((w, i) => [<span key={i} className="w" aria-hidden="true"><span style={{ transitionDelay: `${delay + i * 55}ms` }}>{w}</span></span>, i < words.length - 1 ? " " : null]));
}

export function Counter({ to, suffix = "", dur = 1400 }: { to: number; suffix?: string; dur?: number }) {
  const [ref, inView] = useInView<HTMLSpanElement>();
  const [v, setV] = useState(to);
  useEffect(() => {
    if (!inView || prefersReduced()) { setV(to); return; }
    let raf = 0, last = -1; const t0 = performance.now();
    const step = (n: number) => {
      const p = Math.min(1, (n - t0) / dur), val = Math.round(to * (1 - Math.pow(1 - p, 4)));
      if (val !== last) { last = val; setV(val); if (p < 1) sound.tick(); }
      if (p < 1) raf = requestAnimationFrame(step); else sound.chime();
    };
    setV(0); raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [inView, to, dur]);
  return <span ref={ref} className="num">{v}{suffix}</span>;
}

// Yapışqan (sticky) bölmənin 0..1 arası irəliləyişi.
export function useScrollProgress<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [p, setP] = useState(0);
  useEffect(() => {
    let raf = 0;
    const calc = () => {
      raf = 0; const el = ref.current; if (!el) return;
      const r = el.getBoundingClientRect(), span = r.height - innerHeight;
      setP(Math.max(0, Math.min(1, span > 0 ? -r.top / span : 0)));
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(calc); };
    calc(); addEventListener("scroll", on, { passive: true }); addEventListener("resize", on);
    return () => { removeEventListener("scroll", on); removeEventListener("resize", on); cancelAnimationFrame(raf); };
  }, []);
  return [ref, p] as const;
}

// Kursor yaxınlaşanda düymə ona doğru bir az çəkilir.
export function Magnetic({ children, strength = 0.28 }: { children: ReactNode; strength?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current; if (!el || prefersReduced() || !matchMedia("(pointer: fine)").matches) return;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      el.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * strength}px, ${(e.clientY - r.top - r.height / 2) * strength}px)`;
    };
    const leave = () => { el.style.transform = ""; };
    el.addEventListener("pointermove", move); el.addEventListener("pointerleave", leave);
    return () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerleave", leave); };
  }, [strength]);
  return <span ref={ref} className="mag">{children}</span>;
}

export function SmoothScroll() {
  useEffect(() => {
    if (prefersReduced()) return;
    let lenis: { raf: (t: number) => void; destroy: () => void } | null = null, raf = 0, dead = false;
    import("lenis").then(({ default: Lenis }) => {
      if (dead) return;
      lenis = new Lenis({ lerp: 0.1, smoothWheel: true, syncTouch: false });
      const loop = (t: number) => { lenis?.raf(t); raf = requestAnimationFrame(loop); };
      raf = requestAnimationFrame(loop);
    });
    return () => { dead = true; cancelAnimationFrame(raf); lenis?.destroy(); };
  }, []);
  return null;
}

// Masaüstündə kursorun ardınca gedən yumşaq işıq və interaktiv elementlərdə kiçik səs.
export function CursorLight() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const fine = matchMedia("(pointer: fine)").matches;
    let x = innerWidth / 2, y = innerHeight / 2, cx = x, cy = y, raf = 0;
    const move = (e: PointerEvent) => { x = e.clientX; y = e.clientY; };
    const over = (e: Event) => { if ((e.target as HTMLElement)?.closest?.("a,button,[data-snd]")) { sound.tick(); el.classList.add("big"); } };
    const out = (e: Event) => { if ((e.target as HTMLElement)?.closest?.("a,button,[data-snd]")) el.classList.remove("big"); };
    const loop = () => { cx += (x - cx) * 0.14; cy += (y - cy) * 0.14; el.style.transform = `translate(${cx}px, ${cy}px)`; raf = requestAnimationFrame(loop); };
    document.addEventListener("pointerover", over); document.addEventListener("pointerout", out);
    if (fine && !prefersReduced()) { addEventListener("pointermove", move, { passive: true }); loop(); } else el.style.display = "none";
    return () => { cancelAnimationFrame(raf); removeEventListener("pointermove", move); document.removeEventListener("pointerover", over); document.removeEventListener("pointerout", out); };
  }, []);
  return <div ref={ref} className="cursor-light" aria-hidden="true" />;
}
