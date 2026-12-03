"use client";
// Ana səhifənin canlı fonu: minlərlə hissəcik scroll-a görə formadan formaya keçir
// (DataTech loqosu → 5 alt qrup klasteri → "180+" → "#1" → ulduz tozu → halqa).
// Yalnız canvas və sadə fizika: kitabxana yoxdur, ekrandan kənarda və ya gizli tabda dayanır.
import { useEffect, useRef } from "react";

export type Scene = "logo" | "clusters" | "n180" | "one" | "scatter" | "ring";
type P = { x: number; y: number; vx: number; vy: number; tx: number; ty: number; k: number; s: number; a: number; c: number; ox: number; oy: number; ph: number };
type Box = { x: number; y: number; w: number; h: number };

let api: { scene: (s: Scene) => void; focus: (i: number) => void } | null = null;
let pending: { scene?: Scene; focus?: number } = {};
export const fx = {
  scene(s: Scene) { if (api) api.scene(s); else pending.scene = s; },
  focus(i: number) { if (api) api.focus(i); else pending.focus = i; },
};

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
function gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

// Bir şəkil və ya mətnin dolu piksellərini nöqtələrə çevirir (0..1 koordinatlarında).
function sampleCanvas(draw: (g: CanvasRenderingContext2D, W: number, H: number) => void, W: number, H: number, step: number) {
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  draw(g, W, H);
  const d = g.getImageData(0, 0, W, H).data, out: [number, number][] = [];
  for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) if (d[(y * W + x) * 4 + 3] > 140) out.push([x / W, y / H]);
  for (let i = out.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [out[i], out[j]] = [out[j], out[i]]; }
  return { pts: out, aspect: W / H };
}

export function Field({ big = "180+" }: { big?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!; const g = cv.getContext("2d")!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mobile = () => innerWidth < 760;
    const N = mobile() ? 720 : 1400;
    let W = 0, H = 0, dpr = 1, raf = 0, running = true, t = 0;
    let scene: Scene = "logo", active = -1, dark = true;
    const ptr = { x: -1e4, y: -1e4 };
    const P: P[] = Array.from({ length: N }, (_, i) => ({ x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, k: rnd(0.018, 0.05), s: rnd(0.6, 1.5), a: rnd(0.45, 1), c: i % 5, ox: 0, oy: 0, ph: rnd(0, 6.28) }));
    let colors = ["#6f93ff", "#38e1ff", "#8b7bff", "#2f6bff", "#c9d6ff"];
    const sprites: HTMLCanvasElement[] = [];
    const shapes: Record<string, { pts: [number, number][]; aspect: number }> = {};

    function readTheme() {
      dark = document.documentElement.dataset.theme !== "light";
      const cs = getComputedStyle(document.documentElement);
      colors = [1, 2, 3, 4, 5].map((n, i) => cs.getPropertyValue(`--fx${n}`).trim() || colors[i]);
      sprites.length = 0;
      for (const col of colors) {
        const s = document.createElement("canvas"); s.width = s.height = 32; const sg = s.getContext("2d")!;
        const gr = sg.createRadialGradient(16, 16, 0, 16, 16, 16);
        gr.addColorStop(0, dark ? "#fff" : col); gr.addColorStop(0.22, col); gr.addColorStop(0.5, col + (dark ? "55" : "88")); gr.addColorStop(1, col + "00");
        sg.fillStyle = gr; sg.fillRect(0, 0, 32, 32); sprites.push(s);
      }
    }

    function stage(s: Scene): Box {
      const m = mobile();
      if (s === "logo") return m ? { x: W * 0.2, y: H * 0.07, w: W * 0.6, h: H * 0.36 } : { x: W * 0.56, y: H * 0.16, w: W * 0.36, h: H * 0.7 };
      if (s === "clusters") return m ? { x: W * 0.04, y: H * 0.075, w: W * 0.92, h: H * 0.22 } : { x: W * 0.47, y: H * 0.12, w: W * 0.48, h: H * 0.76 };
      if (s === "n180") return m ? { x: W * 0.04, y: H * 0.14, w: W * 0.92, h: H * 0.3 } : { x: W * 0.12, y: H * 0.12, w: W * 0.76, h: H * 0.5 };
      if (s === "one") return m ? { x: W * 0.15, y: H * 0.1, w: W * 0.7, h: H * 0.38 } : { x: W * 0.52, y: H * 0.12, w: W * 0.4, h: H * 0.72 };
      return { x: 0, y: 0, w: W, h: H };
    }
    const fit = (b: Box, aspect: number) => {
      let w = b.w, h = w / aspect; if (h > b.h) { h = b.h; w = h * aspect; }
      return { x: b.x + (b.w - w) / 2, y: b.y + (b.h - h) / 2, w, h };
    };

    function assign() {
      const b = stage(scene);
      if (scene === "logo" || scene === "n180" || scene === "one") {
        const sh = shapes[scene]; if (!sh || !sh.pts.length) return;
        const f = fit(b, sh.aspect);
        P.forEach((p, i) => { const q = sh.pts[i % sh.pts.length]; const j = i >= sh.pts.length ? 2.2 : 0.6; p.tx = f.x + q[0] * f.w + gauss() * j; p.ty = f.y + q[1] * f.h + gauss() * j; });
      } else if (scene === "clusters") {
        P.forEach((p) => { const r = Math.min(1.2, Math.abs(gauss()) * 0.38 + 0.04); const an = rnd(0, 6.28); p.ox = Math.cos(an) * r; p.oy = Math.sin(an) * r; });
      } else if (scene === "ring") {
        P.forEach((p, i) => { p.ox = (i / N) * Math.PI * 2; p.oy = gauss() * 0.06; });
      } else {
        P.forEach((p) => { p.tx = rnd(0, W); p.ty = rnd(0, H); });
      }
    }
    function clusterCenters(b: Box) {
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2, R = Math.min(b.w, b.h) * 0.34;
      return [0, 1, 2, 3, 4].map((i) => { const an = -Math.PI / 2 + (i * 2 * Math.PI) / 5; return [cx + Math.cos(an) * R * 1.15, cy + Math.sin(an) * R]; });
    }

    function resize() {
      dpr = Math.min(devicePixelRatio || 1, mobile() ? 1.75 : 1.5);
      W = innerWidth; H = innerHeight;
      cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + "px"; cv.style.height = H + "px";
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      assign();
    }

    function frame() {
      t += 1 / 60;
      g.clearRect(0, 0, W, H);
      g.globalCompositeOperation = dark ? "lighter" : "source-over";
      const b = stage(scene);
      const C = scene === "clusters" ? clusterCenters(b) : null;
      const cR = Math.min(b.w, b.h) * 0.22;
      const ringR = Math.min(W, H) * (mobile() ? 0.4 : 0.32), rcx = W / 2, rcy = H * 0.5;
      for (let i = 0; i < N; i++) {
        const p = P[i];
        let tx = p.tx, ty = p.ty;
        if (C) {
          const c = C[p.c], sp = 0.18 + p.c * 0.03, an = t * sp * (p.c % 2 ? 1 : -1);
          const ca = Math.cos(an), sa = Math.sin(an), on = active === p.c;
          const r = cR * (on ? 1.25 : 0.95);
          tx = c[0] + (p.ox * ca - p.oy * sa) * r * 1.5; ty = c[1] + (p.ox * sa + p.oy * ca) * r;
        } else if (scene === "ring") {
          const an = p.ox + t * 0.12; const rr = ringR * (1 + p.oy + Math.sin(an * 5 + t) * 0.015);
          tx = rcx + Math.cos(an) * rr; ty = rcy + Math.sin(an) * rr;
        } else if (scene === "scatter") {
          tx += Math.sin(t * 0.3 + p.ph) * 18; ty += Math.cos(t * 0.25 + p.ph) * 14;
        } else {
          tx += Math.sin(t * 1.3 + p.ph) * 1.4; ty += Math.cos(t * 1.1 + p.ph) * 1.4;
        }
        let ax = (tx - p.x) * p.k, ay = (ty - p.y) * p.k;
        const dx = p.x - ptr.x, dy = p.y - ptr.y, d2 = dx * dx + dy * dy;
        if (d2 < 16000) { const d = Math.sqrt(d2) || 1, f = (1 - d / 126) * 2.6; ax += (dx / d) * f; ay += (dy / d) * f; }
        p.vx = (p.vx + ax) * 0.86; p.vy = (p.vy + ay) * 0.86;
        p.x += p.vx; p.y += p.vy;
        let alpha = p.a, size = p.s * (mobile() ? 3.6 : 4.2);
        if (C) { if (active === p.c) { size *= 1.35; } else if (active >= 0) alpha *= 0.32; }
        if (scene === "scatter") { alpha *= 0.45; size *= 0.8; }
        const sp2 = Math.min(1, Math.hypot(p.vx, p.vy) / 14);
        g.globalAlpha = Math.min(1, alpha * (dark ? 0.9 : 0.8) + sp2 * 0.2);
        g.drawImage(sprites[p.c], p.x - size, p.y - size, size * 2, size * 2);
      }
      if (C) {
        // Klasterlər arası və aktiv klasterin daxili əlaqə xətləri.
        g.lineWidth = 1;
        for (let a = 0; a < 5; a++) for (let c2 = a + 1; c2 < 5; c2++) {
          g.globalAlpha = (active === a || active === c2) ? 0.22 : 0.07; g.strokeStyle = colors[active === c2 ? c2 : a];
          g.beginPath(); g.moveTo(C[a][0], C[a][1]); g.lineTo(C[c2][0], C[c2][1]); g.stroke();
        }
        if (active >= 0) {
          g.strokeStyle = colors[active]; g.globalAlpha = 0.16; g.beginPath();
          for (let i = active; i < N; i += 25) { const p = P[i]; g.moveTo(C[active][0], C[active][1]); g.lineTo(p.x, p.y); }
          g.stroke();
        }
      }
      g.globalAlpha = 1;
    }
    function loop() { if (!running) return; frame(); raf = requestAnimationFrame(loop); }
    function settle() { for (let i = 0; i < 260; i++) frame(); }

    let lastScene: Scene | null = null;
    const setScene = (s: Scene) => {
      if (s === lastScene) return; lastScene = s; scene = s; assign();
      if (s !== "clusters") active = -1;
      if (!reduced) P.forEach((p) => { p.vx += gauss() * 3; p.vy += gauss() * 3; });
      else settle();
    };
    const setFocus = (i: number) => { active = i; if (reduced) settle(); };

    const onMove = (e: PointerEvent) => { ptr.x = e.clientX; ptr.y = e.clientY; };
    const onLeave = () => { ptr.x = ptr.y = -1e4; };
    const onVis = () => { running = !document.hidden && !reduced; cancelAnimationFrame(raf); if (running) loop(); };
    const mo = new MutationObserver(readTheme);

    (async () => {
      readTheme();
      const img = new Image(); img.src = "/img/logo-white.png";
      await img.decode().catch(() => {});
      try { await document.fonts.load('700 200px "Space Grotesk"'); } catch {}
      const step = mobile() ? 3 : 2;
      shapes.logo = sampleCanvas((c, w, h) => c.drawImage(img, 0, 0, w, h), 207, 264, step);
      const txt = (s: string, w: number) => sampleCanvas((c, W2, H2) => { c.fillStyle = "#fff"; c.font = '700 190px "Space Grotesk", system-ui, sans-serif'; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(s, W2 / 2, H2 / 2 + 8); }, w, 210, step + 1);
      shapes.n180 = txt(big, Math.max(260, big.length * 128));
      shapes.one = txt("#1", 300);
      resize();
      // Giriş: hissəciklər ekranın mərkəzindən partlayıb loqoya yığılır.
      P.forEach((p) => { const an = rnd(0, 6.28), r = rnd(0, Math.max(W, H) * 0.7); p.x = W / 2 + Math.cos(an) * r; p.y = H / 2 + Math.sin(an) * r; });
      api = { scene: setScene, focus: setFocus };
      setScene(pending.scene || "logo"); if (pending.focus !== undefined) setFocus(pending.focus); pending = {};
      if (reduced) { settle(); } else loop();
    })();

    addEventListener("resize", resize);
    addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    document.addEventListener("visibilitychange", onVis);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      running = false; cancelAnimationFrame(raf); api = null;
      removeEventListener("resize", resize); removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave); document.removeEventListener("visibilitychange", onVis); mo.disconnect();
    };
  }, [big]);
  return <canvas ref={ref} className="fx-field" aria-hidden="true" />;
}
