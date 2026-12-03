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

// Fon musiqisi: yumşaq akkord ardıcıllığı (Fmaj9 → Cmaj7 → Am9 → G6) və üstündə təsadüfi,
// əks-səda ilə çalınan arpeciyo notları. Uğultu yoxdur: hər şey orta və yuxarı registrdədir.
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const CHORDS = [
  [53, 57, 60, 64, 67], // Fmaj9
  [48, 55, 59, 64, 67], // Cmaj7
  [57, 60, 64, 67, 71], // Am9
  [55, 59, 62, 64, 69], // G6/9
];
function startPad() {
  const c = ac(); if (!c || !master || pad) return;
  const out = c.createGain(); out.gain.value = 0.0001;
  // Sadə "otaq" effekti: iki gecikmə xətti, geri əks-səda süzgəcdən keçir.
  const wet = c.createGain(); wet.gain.value = 0.5;
  const d1 = c.createDelay(1), d2 = c.createDelay(1), fb1 = c.createGain(), fb2 = c.createGain(), lp = c.createBiquadFilter();
  d1.delayTime.value = 0.36; d2.delayTime.value = 0.53; fb1.gain.value = 0.38; fb2.gain.value = 0.32; lp.type = "lowpass"; lp.frequency.value = 2600;
  d1.connect(fb1).connect(lp); lp.connect(d2).connect(fb2).connect(d1); d1.connect(wet); d2.connect(wet);
  const bus = c.createGain(); bus.connect(out); bus.connect(d1); wet.connect(out);
  out.connect(master);
  out.gain.exponentialRampToValueAtTime(0.5, c.currentTime + 2);

  const BAR = 4.2; let bar = 0, next = c.currentTime + 0.1, alive = true;
  const voice = (freq: number, t: number, dur: number, peak: number, type: OscillatorType, atk: number) => {
    const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
    o.type = type; o.frequency.value = freq; f.type = "lowpass"; f.frequency.value = 1800;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + atk); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(bus); o.start(t); o.stop(t + dur + 0.05);
  };
  const schedule = () => {
    if (!alive) return;
    while (next < c.currentTime + 1.2) {
      const ch = CHORDS[bar % CHORDS.length];
      // yumşaq pad akkordu
      ch.forEach((m, i) => voice(mtof(m + 12), next + i * 0.04, BAR + 1.6, 0.028, i % 2 ? "triangle" : "sine", 1.1));
      // arpeciyo: səkkizdə birlər, bəziləri boş qalır ki, nəfəs olsun
      for (let k = 0; k < 8; k++) {
        if (Math.random() < 0.38) continue;
        const m = ch[(Math.random() * ch.length) | 0] + (Math.random() < 0.5 ? 24 : 12);
        voice(mtof(m), next + k * (BAR / 8), 1.1, 0.045 + Math.random() * 0.02, "sine", 0.006);
      }
      next += BAR; bar++;
    }
  };
  schedule(); const iv = setInterval(schedule, 250);
  pad = {
    stop: () => {
      alive = false; clearInterval(iv);
      const t = c.currentTime;
      out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(Math.max(0.0001, out.gain.value), t);
      out.gain.exponentialRampToValueAtTime(0.0001, t + 1);
      setTimeout(() => out.disconnect(), 1300);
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
