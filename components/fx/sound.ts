// Saytın səsləri: heç bir fayl yüklənmir, hamısı Web Audio ilə brauzerdə sintez olunur.
// Defolt olaraq SÖNÜKDÜR. İstifadəçi səs düyməsini basandan sonra açılır və seçim yadda saxlanır.
"use client";

type Listener = (on: boolean) => void;

const NOTES = [523.25, 587.33, 659.25, 783.99, 880.0]; // C5 D5 E5 G5 A5: hər alt qrupun öz notu
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let pad: { stop: () => void } | null = null;
let enabled = false;
let lastTick = 0;
const subs = new Set<Listener>();

function ac() {
  if (!ctx) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    master = ctx.createGain();
    master.gain.value = 0.32;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

function env(g: GainNode, t: number, a: number, peak: number, d: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}

function tone(freq: number, dur: number, peak: number, type: OscillatorType = "sine", when = 0) {
  const c = ac(); if (!c || !master) return;
  const t = c.currentTime + when;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  env(g, t, 0.008, peak, dur);
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur + 0.05);
}

function startPad() {
  const c = ac(); if (!c || !master || pad) return;
  const out = c.createGain(); out.gain.value = 0.0001;
  const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 520; lp.Q.value = 0.7;
  const lfo = c.createOscillator(), lfoG = c.createGain();
  lfo.frequency.value = 0.07; lfoG.gain.value = 240; lfo.connect(lfoG).connect(lp.frequency);
  const oscs = [110, 110.6, 164.8, 220.4].map((f, i) => {
    const o = c.createOscillator(); o.type = i % 2 ? "triangle" : "sine"; o.frequency.value = f;
    const g = c.createGain(); g.gain.value = i === 3 ? 0.05 : 0.12; o.connect(g).connect(lp); o.start(); return o;
  });
  lp.connect(out).connect(master);
  lfo.start();
  out.gain.exponentialRampToValueAtTime(0.22, c.currentTime + 2.5);
  pad = {
    stop: () => {
      const t = c.currentTime;
      out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(out.gain.value, t);
      out.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
      setTimeout(() => { oscs.forEach((o) => o.stop()); lfo.stop(); out.disconnect(); }, 900);
    },
  };
}

export const sound = {
  get on() { return enabled; },
  init() {
    try { enabled = localStorage.getItem("dt-sound") === "on"; } catch { enabled = false; }
    // Brauzerlər səsi yalnız istifadəçi toxunandan sonra buraxır, ona görə ilk kliklə başladırıq.
    if (enabled) {
      const go = () => { if (enabled) startPad(); window.removeEventListener("pointerdown", go); window.removeEventListener("keydown", go); };
      window.addEventListener("pointerdown", go); window.addEventListener("keydown", go);
    }
    subs.forEach((f) => f(enabled));
  },
  set(on: boolean) {
    enabled = on;
    try { localStorage.setItem("dt-sound", on ? "on" : "off"); } catch {}
    if (on) { ac(); startPad(); [0, 0.09, 0.18].forEach((w, i) => tone(NOTES[[0, 2, 4][i]], 1.2, 0.12, "sine", w)); }
    else { pad?.stop(); pad = null; }
    subs.forEach((f) => f(on));
  },
  sub(f: Listener) { subs.add(f); return () => { subs.delete(f); }; },
  tick() {
    if (!enabled) return;
    const n = performance.now(); if (n - lastTick < 70) return; lastTick = n;
    tone(1900, 0.035, 0.05, "sine");
  },
  pop() { if (enabled) { tone(660, 0.09, 0.12, "triangle"); tone(990, 0.12, 0.06, "sine", 0.03); } },
  note(i: number) { if (enabled) { const f = NOTES[((i % 5) + 5) % 5]; tone(f, 1.4, 0.13, "sine"); tone(f * 2, 0.6, 0.035, "sine"); } },
  chime() { if (enabled) [0, 0.07, 0.14].forEach((w, i) => tone(NOTES[[2, 3, 4][i]] * 2, 0.9, 0.06, "sine", w)); },
  whoosh() {
    if (!enabled) return;
    const c = ac(); if (!c || !master) return;
    const t = c.currentTime, len = 0.7;
    const buf = c.createBuffer(1, Math.floor(c.sampleRate * len), c.sampleRate);
    const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(); src.buffer = buf;
    const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(2600, t + len * 0.6);
    const g = c.createGain(); env(g, t, 0.18, 0.09, len - 0.18);
    src.connect(bp).connect(g).connect(master); src.start(t); src.stop(t + len);
  },
};
