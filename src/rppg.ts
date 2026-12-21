// rPPG core: POS (Wang 2017) primary + CHROM (de Haan & Jeanne 2013) cross-check.
// Pure functions, shared by browser app and Node synthetic tests.
export interface RGB { r: number; g: number; b: number; t: number; motion?: number }
// Optional camera/capture quality metrics collected by the UI while measuring.
// All fractions are 0..1; brightness values are 0..255. Used only to explain
// *why* confidence is low and what to change next time — never to invent a BPM.
export interface CaptureMetrics {
  faceLostFraction?: number; faceWidthFraction?: number; faceCenterOffset?: number;
  motion?: number; skinFraction?: number; foreheadSkinFraction?: number;
  cheekSkinFraction?: number; faceBrightness?: number; backgroundBrightness?: number;
  clippedFraction?: number; darkFraction?: number; cheekBrightnessDiff?: number;
  fps?: number; droppedFrameFraction?: number;
}
export interface Diagnostic {
  code: string; severity: number; // higher = fix this first
  title: string; evidence: string; fix: string;
}
export interface Estimate {
  bpm: number | null; posBpm: number; chromBpm: number; snrDb: number;
  peakRatio: number; agreement: number; confidence: number; accepted: boolean;
  // 'good' = trusted reading; 'provisional' = best-peak estimate shown with a
  // low-confidence label instead of a blank; 'none' = no pulse evidence at all.
  quality: 'good' | 'provisional' | 'none';
  windowSec: number; support: number; // cleanest window used + windows agreeing
  totalWindows: number; supportRatio: number; chromSupport: number; fullSnrDb: number;
  diagnostics: Diagnostic[]; // ranked reasons confidence is low + next-time fixes
  reason: string; signal: number[]; spectrum: { bpm: number; power: number }[];
  breathing: BreathingEstimate; hrv: HrvEstimate; conditions: ConditionsScore;
  waveform: number[]; // normalized pulse waveform, downsampled for display/export
  recoveryIndex: number | null; // EXPERIMENTAL derived index (RMSSD+HR), not medical
}
export interface BreathingEstimate { ratePerMin: number | null; confidence: number; snrDb: number }
export interface HrvEstimate {
  rmssdMs: number | null; sdnnMs: number | null; meanIbiMs: number | null;
  beats: number; confidence: number;
}
export interface ConditionsScore {
  stars: number; // 0..5 live measurement-conditions rating (Shen-style, measured)
  score: number; // 0..100
  light: number; position: number; stillness: number; face: number; // 0..100 each
  label: string;
}
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
const std = (a: number[]) => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) ** 2))) || 1e-9; };

export function resample(samples: RGB[], fs = 30): RGB[] {
  if (samples.length < 2) return samples.slice();
  const t0 = samples[0].t, t1 = samples[samples.length - 1].t, n = Math.floor((t1 - t0) * fs) + 1;
  const out: RGB[] = []; let j = 0;
  for (let i = 0; i < n; i++) {
    const t = t0 + i / fs;
    while (j < samples.length - 2 && samples[j + 1].t < t) j++;
    const a = samples[j], b = samples[j + 1], f = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
    out.push({ t, r: a.r + (b.r - a.r) * f, g: a.g + (b.g - a.g) * f, b: a.b + (b.b - a.b) * f, motion: (a.motion??0) + ((b.motion??0)-(a.motion??0))*f });
  }
  return out;
}
// v2.1 motion-artifact removal: median despike + regress out the measured
// head-motion channel (landmark velocity from the UI) from each colour
// channel. Motion creates colour swings bigger than the pulse; removing the
// part linearly explained by measured motion keeps the pulse component.
export function removeMotionArtifact(samples: RGB[]): RGB[] {
  if (samples.length < 30) return samples.slice();
  // despike only extreme outliers (>5 local MADs) — blanket median filtering
  // would erase the tiny pulse in weak signals (regression caught in tests)
  const med3 = (a:number[])=>a.map((v,i)=>{const w=a.slice(Math.max(0,i-4),Math.min(a.length,i+5));
    const med=[...w].sort((x,y)=>x-y)[Math.floor(w.length/2)];
    const mad=mean(w.map(x=>Math.abs(x-med)))||1e-9;
    return Math.abs(v-med)>5*mad+3?med:v});
  const R=med3(samples.map(x=>x.r)),G=med3(samples.map(x=>x.g)),B=med3(samples.map(x=>x.b));
  const mot=samples.map(x=>x.motion??0), mm=mean(mot), mv=mean(mot.map(v=>(v-mm)**2));
  const regress=(ch:number[])=>{ if(mv<1e-9) return ch; const mc=mean(ch);
    let cov=0; ch.forEach((v,i)=>cov+=(mot[i]-mm)*(v-mc)); const beta=cov/(mv*ch.length);
    // cap correction so a motion channel correlated with pulse cannot erase it
    const cap=2.5*std(ch); return ch.map((v,i)=>v-Math.max(-cap,Math.min(cap,beta*(mot[i]-mm)))); };
  const R2=regress(R),G2=regress(G),B2=regress(B);
  return samples.map((x,i)=>({...x,r:R2[i],g:G2[i],b:B2[i]}));
}
export function posSignal(s: RGB[], fs = 30): number[] {
  const n = s.length, w = Math.round(1.6 * fs), h = new Array(n).fill(0), cnt = new Array(n).fill(0);
  for (let start = 0; start + w <= n; start += Math.max(1, Math.floor(w / 2))) {
    const seg = s.slice(start, start + w);
    const mr = mean(seg.map(x => x.r)) || 1, mg = mean(seg.map(x => x.g)) || 1, mb = mean(seg.map(x => x.b)) || 1;
    const s1 = seg.map(x => x.g / mg - x.b / mb);
    const s2 = seg.map(x => -2 * x.r / mr + x.g / mg + x.b / mb);
    const alpha = std(s1) / std(s2), mh = mean(s1.map((v, i) => v + alpha * s2[i]));
    for (let i = 0; i < w; i++) { h[start + i] += s1[i] + alpha * s2[i] - mh; cnt[start + i]++; }
  }
  return h.map((v, i) => cnt[i] ? v / cnt[i] : 0);
}
// iterative FFT
function fft(re: number[], im: number[]) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const wr = Math.cos(ang * k), wi = Math.sin(ang * k), a = i + k, b = a + len / 2;
      const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
    }
  }
}
const nextPow2 = (n: number) => 1 << Math.ceil(Math.log2(Math.max(2, n)));
export function bandpass(x: number[], fs = 30, lo = 0.7, hi = 3.0): number[] {
  const n = nextPow2(x.length), re = new Array(n).fill(0), im = new Array(n).fill(0);
  const m = mean(x); x.forEach((v, i) => re[i] = v - m); fft(re, im);
  for (let k = 0; k < n; k++) { const f = k <= n / 2 ? k * fs / n : (k - n) * fs / n;
    if (Math.abs(f) < lo || Math.abs(f) > hi) { re[k] = 0; im[k] = 0; } }
  // inverse FFT via conjugate trick
  for (let k = 0; k < n; k++) im[k] = -im[k]; fft(re, im);
  return x.map((_, i) => re[i] / n);
}
export function detrend(x: number[]): number[] {
  const n = x.length, mx = (n - 1) / 2, my = mean(x);
  let num = 0, den = 0; x.forEach((v, i) => { num += (i - mx) * (v - my); den += (i - mx) ** 2; });
  const slope = den ? num / den : 0;
  return x.map((v, i) => v - (my + slope * (i - mx)));
}
export function chromSignal(s: RGB[], fs = 30): number[] {
  const mr = mean(s.map(x => x.r)) || 1, mg = mean(s.map(x => x.g)) || 1, mb = mean(s.map(x => x.b)) || 1;
  const X = bandpass(s.map(x => 3 * x.r / mr - 2 * x.g / mg), fs);
  const Y = bandpass(s.map(x => 1.5 * x.r / mr + x.g / mg - 1.5 * x.b / mb), fs);
  const alpha = std(X) / std(Y);
  return X.map((v, i) => v - alpha * Y[i]);
}
export function spectralPeak(xIn: number[], fs = 30) {
  const x = bandpass(detrend(xIn), fs), n = nextPow2(x.length * 4);
  const re = new Array(n).fill(0), im = new Array(n).fill(0);
  x.forEach((v, i) => re[i] = v * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (x.length - 1))));
  fft(re, im);
  const spec: { bpm: number; power: number }[] = [];
  for (let k = 0; k < n / 2; k++) { const f = k * fs / n; if (f >= 0.65 && f <= 3.2) spec.push({ bpm: f * 60, power: re[k] ** 2 + im[k] ** 2 }); }
  let pk = 0; spec.forEach((s, i) => { if (s.power > spec[pk].power) pk = i; });
  // parabolic interpolation on log power
  let shift = 0;
  if (pk > 0 && pk < spec.length - 1) {
    const a = Math.log(spec[pk - 1].power + 1e-12), b = Math.log(spec[pk].power + 1e-12), c = Math.log(spec[pk + 1].power + 1e-12);
    shift = 0.5 * (a - c) / (a - 2 * b + c || 1);
  }
  const step = spec.length > 1 ? spec[1].bpm - spec[0].bpm : 0;
  let bpm = spec[pk].bpm + shift * step;
  // harmonic guard: strong subharmonic at bpm/2 -> true rate is half
  const at = (target: number) => spec.reduce((best, s) => Math.abs(s.bpm - target) < Math.abs(best.bpm - target) ? s : best, spec[0]).power;
  if (bpm / 2 >= 42 && at(bpm / 2) > 0.6 * spec[pk].power) bpm = bpm / 2;
  let sig = 0, noise = 0;
  for (const s of spec) {
    const inSig = Math.abs(s.bpm - bpm) <= 6 || Math.abs(s.bpm - 2 * bpm) <= 6;
    if (inSig) sig += s.power; else noise += s.power;
  }
  const snrDb = 10 * Math.log10((sig + 1e-12) / (noise + 1e-12));
  const sorted = spec.map(s => s.power).sort((a, b) => a - b);
  const peakRatio = spec[pk].power / (sorted[Math.floor(sorted.length / 2)] + 1e-12);
  // v2.1 adaptive bandpass: narrow around the found peak for waveform/HRV,
  // rejecting motion/light energy far from the pulse frequency.
  const f0=bpm/60, narrow=bandpass(detrend(xIn),fs,Math.max(0.65,f0-0.35),Math.min(3.2,f0+0.35));
  return { bpm, snrDb, peakRatio, signal: narrow, spectrum: spec };
}
interface Candidate {
  posBpm: number; chromBpm: number; snrDb: number; peakRatio: number;
  agreement: number; dur: number; score: number;
  signal: number[]; spectrum: { bpm: number; power: number }[];
}
function candidate(s: RGB[], fs: number): Candidate {
  const pos = spectralPeak(posSignal(s, fs), fs);
  const chrom = spectralPeak(chromSignal(s, fs), fs);
  const agreement = Math.abs(pos.bpm - chrom.bpm);
  const dur = s.length / fs;
  // Evidence score: spectral SNR + peak prominence + POS/CHROM agreement +
  // window length. A short clean window can outscore a long motion-spoiled one.
  const score = pos.snrDb * 2 + Math.min(12, 4 * Math.log10(Math.max(1, pos.peakRatio)))
    + (agreement <= 3 ? 14 : agreement <= 6 ? 9 : agreement <= 10 ? 4 : agreement <= 20 ? 0 : -8)
    + Math.min(14, dur / 2); // prefer longer windows; short ones only win when much cleaner
  return { posBpm: pos.bpm, chromBpm: chrom.bpm, snrDb: pos.snrDb, peakRatio: pos.peakRatio,
    agreement, dur, score, signal: pos.signal, spectrum: pos.spectrum };
}
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : 0; };

interface SignalFacts {
  snrDb: number; fullSnrDb: number; peakRatio: number; agreement: number;
  posBpm: number; chromBpm: number; support: number; totalWindows: number;
  supportRatio: number; chromSupport: number; dur: number;
}
// Ranked, evidence-based reasons confidence is low. Every item names the
// measured value that triggered it and the exact change to make next time,
// so the user can fix the setup instead of guessing. Capture-based causes
// (backlight, face size, motion, fps...) only appear when the UI measured them.
export function diagnose(f: SignalFacts, cap: CaptureMetrics = {}): Diagnostic[] {
  const out: Diagnostic[] = [];
  const add = (code: string, severity: number, title: string, evidence: string, fix: string) =>
    out.push({ code, severity, title, evidence, fix });
  if (cap.backgroundBrightness != null && cap.faceBrightness != null
      && cap.backgroundBrightness > cap.faceBrightness * 1.35
      && cap.backgroundBrightness - cap.faceBrightness > 25)
    add('backlight', 95, 'Light is behind you (backlight)',
      `Background brightness ${Math.round(cap.backgroundBrightness)} vs face ${Math.round(cap.faceBrightness)} — the camera exposes for the bright background and your face goes dark.`,
      'Next time: face the window/light, never sit with it behind you. Put a lamp in front of your face.');
  if (cap.faceBrightness != null && cap.faceBrightness < 70)
    add('underexposed', 90, 'Face is too dark',
      `Face brightness averaged ${Math.round(cap.faceBrightness)}/255; the pulse colour change is smaller than camera noise at this level.`,
      'Next time: brighter room or a lamp facing you, about an arm\'s length away. Avoid dim/yellow-only light.');
  if ((cap.faceBrightness != null && cap.faceBrightness > 215) || (cap.clippedFraction ?? 0) > 0.08)
    add('overexposed', 85, 'Face is overexposed / blown out',
      `${Math.round((cap.clippedFraction ?? 0) * 100)}% of skin pixels were clipped to white, where colour changes disappear.`,
      'Next time: move away from direct sun/spotlight, use soft diffuse light, and let the camera exposure settle before starting.');
  if ((cap.motion ?? 0) > 0.6)
    add('motion', cap.motion! > 1.5 ? 92 : 70, 'Too much movement',
      `Head movement score ${cap.motion!.toFixed(1)} (${cap.motion! > 1.5 ? 'large' : 'small but steady'} movement during the 30 s). Movement creates colour changes bigger than the pulse.`,
      'Next time: rest your chin/elbows, look at one point, do not talk, nod or sway for the full 30 seconds.');
  if ((cap.faceLostFraction ?? 0) > 0.1)
    add('face-lost', 88, 'Face was lost part of the time',
      `Face tracking failed for ${Math.round(cap.faceLostFraction! * 100)}% of the measurement.`,
      'Next time: keep your whole face in frame, facing the camera straight on, for the full 30 seconds.');
  if (cap.faceWidthFraction != null && cap.faceWidthFraction < 0.28)
    add('face-small', 80, 'Face is too small in the frame',
      `Face width was about ${Math.round(cap.faceWidthFraction * 100)}% of the frame; fewer skin pixels means a weaker signal.`,
      'Next time: move closer so your face fills about half the frame width.');
  if (cap.faceWidthFraction != null && cap.faceWidthFraction > 0.78)
    add('face-large', 55, 'Face is too close',
      `Face width was about ${Math.round(cap.faceWidthFraction * 100)}% of the frame; forehead/cheeks may be cut off.`,
      'Next time: move back a little so forehead and both cheeks are fully visible.');
  if ((cap.faceCenterOffset ?? 0) > 0.18)
    add('off-center', 60, 'Face is off-centre',
      `Face centre was offset by ${Math.round(cap.faceCenterOffset! * 100)}% of the frame.`,
      'Next time: centre your face in the frame before starting.');
  if ((cap.cheekBrightnessDiff ?? 0) > 25)
    add('uneven-light', 72, 'Light is uneven across your face',
      `Left/right cheek brightness differed by ${Math.round(cap.cheekBrightnessDiff!)} levels — one side is lit much more than the other.`,
      'Next time: put the light in front of you, not to one side, so both cheeks are lit evenly.');
  if (cap.skinFraction != null && cap.skinFraction < 0.45)
    add('skin-pixels', cap.skinFraction < 0.25 ? 82 : 62, 'Few usable skin pixels',
      `Only ${Math.round(cap.skinFraction * 100)}% of the forehead/cheek area passed the skin filter.`,
      'Next time: brighter even light, face closer and centred, and clear hair/makeup glare from forehead and cheeks.');
  if (cap.foreheadSkinFraction != null && cap.cheekSkinFraction != null
      && cap.cheekSkinFraction - cap.foreheadSkinFraction > 0.25)
    add('forehead-covered', 68, 'Forehead area looks covered or shiny',
      `Forehead skin pixels ${Math.round(cap.foreheadSkinFraction * 100)}% vs cheeks ${Math.round(cap.cheekSkinFraction * 100)}% — hair, glare or glasses reflection may be covering it (measured, not certain).`,
      'Next time: push hair off your forehead and tilt glasses/screen to remove glare.');
  if ((cap.fps != null && cap.fps < 20) || (cap.droppedFrameFraction ?? 0) > 0.15)
    add('fps', 66, 'Camera frame rate dropped',
      `Effective frame rate ${cap.fps != null ? cap.fps.toFixed(0) : '?'} fps${cap.droppedFrameFraction != null ? `, ${Math.round(cap.droppedFrameFraction * 100)}% frames dropped/irregular` : ''}.`,
      'Next time: close heavy apps/tabs, plug in power, and use the front camera at 720p/30 if the device struggles.');
  if (f.agreement > 6)
    add('algorithm-disagreement', f.agreement > 10 ? 78 : 58, 'The two pulse checks disagree',
      `POS found ${f.posBpm.toFixed(0)} BPM but CHROM found ${f.chromBpm.toFixed(0)} BPM (${f.agreement.toFixed(0)} BPM apart) — usually motion or changing light.`,
      'Next time: stay completely still and keep the light steady; do not let shadows move across your face.');
  if (f.snrDb < 2)
    add('low-snr', f.snrDb < -2 ? 84 : 64, 'Pulse peak is buried in noise (low SNR)',
      `Signal-to-noise was ${f.snrDb.toFixed(1)} dB in the best window${f.fullSnrDb <= -2.5 ? ` and ${f.fullSnrDb.toFixed(1)} dB over the full 30 s` : ''}. The heartbeat colour change is tiny, so noise easily hides it.`,
      'Next time: brighter diffuse light on your face, face closer (half the frame), and stay still — all three together raise SNR most.');
  if (f.peakRatio < 10)
    add('weak-peak', 52, 'Pulse peak is not prominent',
      `Peak prominence was ${f.peakRatio.toFixed(1)}x the background spectrum.`,
      'Next time: even front light and stillness make the true peak stand out from noise peaks.');
  if (f.supportRatio < 0.5)
    add('not-repeatable', 74, 'Peak did not repeat across the measurement',
      `Only ${f.support} of ${f.totalWindows} windows agreed on the same BPM; a real pulse repeats, noise wanders.`,
      'Next time: keep the same position and light for the whole 30 seconds — quality must last, not just start well.');
  if (f.dur < 20)
    add('short', 50, 'Measurement was short',
      `Only ${f.dur.toFixed(0)} s of usable face signal.`,
      'Next time: complete the full 30 seconds without stopping.');
  return out.sort((a, b) => b.severity - a.severity);
}


// ---- v2: breathing, HRV, conditions -------------------------------------
function peakInBand(xIn: number[], fs: number, lo: number, hi: number) {
  const x = bandpass(detrend(xIn), fs, lo, hi), n = nextPow2(x.length * 4);
  const re = new Array(n).fill(0), im = new Array(n).fill(0);
  x.forEach((v, i) => re[i] = v * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / Math.max(1, x.length - 1))));
  fft(re, im);
  const spec: { f: number; power: number }[] = [];
  for (let k = 0; k < n / 2; k++) { const f = k * fs / n; if (f >= lo && f <= hi) spec.push({ f, power: re[k] ** 2 + im[k] ** 2 }); }
  if (!spec.length) return { f: 0, snrDb: -99, peakRatio: 0 };
  let pk = 0; spec.forEach((v, i) => { if (v.power > spec[pk].power) pk = i; });
  let sig = 0, noise = 0;
  for (const v of spec) { if (Math.abs(v.f - spec[pk].f) <= 0.03) sig += v.power; else noise += v.power; }
  const sorted = spec.map(v => v.power).sort((a, b) => a - b);
  return { f: spec[pk].f, snrDb: 10 * Math.log10((sig + 1e-12) / (noise + 1e-12)),
    peakRatio: spec[pk].power / (sorted[Math.floor(sorted.length / 2)] + 1e-12) };
}
// Breathing modulates face brightness/position at 0.1-0.5 Hz (6-30 /min).
// Estimated from the slow green-channel component; honest confidence, and
// blank when the slow peak is not prominent (never invented).
export function breathingEstimate(samplesIn: RGB[], fs = 30): BreathingEstimate {
  const s = resample(samplesIn, fs);
  if (s.length < 15 * fs) return { ratePerMin: null, confidence: 0, snrDb: -99 };
  // v2.1: three independent slow components must roughly agree —
  // green brightness, red brightness, and pulse-amplitude envelope.
  const mg = mean(s.map(x => x.g)) || 1, mr = mean(s.map(x => x.r)) || 1;
  const pulse = bandpass(detrend(posSignal(s, fs)), fs);
  const envRaw = pulse.map(Math.abs);
  const env = envRaw.map((_,i)=>mean(envRaw.slice(Math.max(0,i-15),Math.min(envRaw.length,i+16))));
  const methods = [s.map(x=>x.g/mg), s.map(x=>x.r/mr), env]
    .map(sig=>peakInBand(sig, fs, 0.08, 0.6))
    .map(pk=>({rate:pk.f*60, snrDb:pk.snrDb, peakRatio:pk.peakRatio}))
    .filter(m=>m.rate>=6&&m.rate<=30&&m.snrDb>-3&&m.peakRatio>3);
  if (!methods.length) return { ratePerMin:null, confidence:20, snrDb:-5 };
  const rates=methods.map(m=>m.rate).sort((a,b)=>a-b);
  const med=rates[Math.floor(rates.length/2)];
  const agreeing=methods.filter(m=>Math.abs(m.rate-med)<=2.5);
  const best=agreeing.reduce((a,m)=>m.snrDb>a.snrDb?m:a,agreeing[0]);
  const confidence=Math.round(Math.max(0,Math.min(95,
    (best.snrDb+4)*8 + Math.min(20,7*Math.log10(Math.max(1,best.peakRatio))) + (agreeing.length-1)*12)));
  const ok=best.snrDb>-2&&best.peakRatio>4;
  return { ratePerMin: ok?Math.round(med*10)/10:null,
    confidence: ok?Math.round(confidence*(agreeing.length>=2?1:0.72)):Math.min(confidence,35), snrDb:best.snrDb };
}
// HRV from detected pulse peaks on the bandpassed POS waveform. IBIs outside
// median +/-30% are rejected as missed/extra beats. RMSSD/SDNN in ms with a
// confidence from beat count vs expected beats at the estimated BPM.
export function hrvEstimate(samplesIn: RGB[], bpm: number | null, fs = 30): HrvEstimate {
  const s = resample(samplesIn, fs);
  if (s.length < 15 * fs || !bpm) return { rmssdMs: null, sdnnMs: null, meanIbiMs: null, beats: 0, confidence: 0 };
  return hrvFromSignal(bandpass(detrend(posSignal(s, fs)), fs), bpm, fs);
}
// HRV from an already-bandpassed pulse waveform (the cleanest window in
// estimate(), so a motion burst elsewhere cannot inflate RMSSD).
export function hrvFromSignal(xIn: number[], bpm: number | null, fs = 30): HrvEstimate {
  const empty: HrvEstimate = { rmssdMs: null, sdnnMs: null, meanIbiMs: null, beats: 0, confidence: 0 };
  if (xIn.length < 10 * fs || !bpm) return empty;
  let x = xIn;
  x = x.map((_, i) => mean(x.slice(Math.max(0, i - 2), Math.min(x.length, i + 3)))); // smooth peak jitter
  const sd = std(x), minDist = Math.round(fs * 60 / Math.min(180, bpm * 1.6));
  const peaks: number[] = [];
  for (let i = 2; i < x.length - 2; i++) {
    if (x[i] > 0.35 * sd && x[i] >= x[i-1] && x[i] >= x[i+1] && x[i] >= x[i-2] && x[i] >= x[i+2]) {
      if (!peaks.length || i - peaks[peaks.length - 1] >= minDist) peaks.push(i);
      else if (x[i] > x[peaks[peaks.length - 1]]) peaks[peaks.length - 1] = i;
    }
  }
  if (peaks.length < 10) return { ...empty, beats: peaks.length };
  const frac=(idx:number)=>{ if(idx<=0||idx>=x.length-1) return idx;
    const a=x[idx-1],b=x[idx],c=x[idx+1],d=a-2*b+c; return idx+(d?0.5*(a-c)/d:0); };
  const ft=peaks.map(frac);
  let ibis = ft.slice(1).map((v, i) => (v - ft[i]) / fs * 1000);
  const med = median(ibis);
  ibis = ibis.filter(v => v > med * 0.7 && v < med * 1.3 && v >= 350 && v <= 1600);
  if (ibis.length < 9) return { ...empty, beats: peaks.length };
  const diffs = ibis.slice(1).map((v, i) => v - ibis[i]);
  const rmssd = Math.sqrt(mean(diffs.map(v => v * v)));
  const sdnn = std(ibis), meanIbi = mean(ibis);
  const expected = x.length / fs * bpm / 60;
  const coverage = Math.min(1, peaks.length / Math.max(1, expected));
  const regularity = Math.max(0, 1 - sdnn / Math.max(1, meanIbi) * 3);
  const ibiConsistency=Math.max(0,1-Math.min(1,sdnn/Math.max(1,meanIbi)*4));
  const confidence = Math.round(Math.max(0, Math.min(95, coverage * 45 + regularity * 25 + ibiConsistency * 25)));
  return { rmssdMs: Math.round(rmssd), sdnnMs: Math.round(sdnn), meanIbiMs: Math.round(meanIbi),
    beats: peaks.length, confidence };
}
// Live measurement-conditions score (stars), from measured capture metrics
// only. Shown during the scan so the user fixes light/position/stillness
// BEFORE wasting 30 s — the Shen-style conditions meter, but evidence-based.
export function conditionsScore(cap: CaptureMetrics = {}): ConditionsScore {
  const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)));
  let light = 100;
  if (cap.faceBrightness != null) {
    if (cap.faceBrightness < 70) light -= 55; else if (cap.faceBrightness < 100) light -= 25;
    if (cap.faceBrightness > 215) light -= 40;
  }
  if (cap.backgroundBrightness != null && cap.faceBrightness != null
      && cap.backgroundBrightness > cap.faceBrightness * 1.35) light -= 35;
  if ((cap.cheekBrightnessDiff ?? 0) > 25) light -= 20;
  if ((cap.clippedFraction ?? 0) > 0.08) light -= 20;
  let position = 100;
  if (cap.faceWidthFraction != null) {
    if (cap.faceWidthFraction < 0.28) position -= 45; else if (cap.faceWidthFraction < 0.38) position -= 15;
    if (cap.faceWidthFraction > 0.78) position -= 30;
  }
  if ((cap.faceCenterOffset ?? 0) > 0.18) position -= 30;
  let stillness = 100 - Math.min(80, (cap.motion ?? 0) * 45);
  let face = 100 - Math.min(70, (cap.faceLostFraction ?? 0) * 220);
  if (cap.skinFraction != null && cap.skinFraction < 0.45) face -= 30;
  light = clamp(light); position = clamp(position); stillness = clamp(stillness); face = clamp(face);
  const score = clamp(light * 0.35 + position * 0.2 + stillness * 0.25 + face * 0.2);
  const stars = Math.round(score / 20 * 2) / 2;
  const label = score >= 85 ? 'Excellent conditions' : score >= 70 ? 'Good conditions'
    : score >= 50 ? 'Fair — fix the weakest item' : score >= 30 ? 'Poor conditions' : 'Very poor conditions';
  return { stars, score, light, position, stillness, face, label };
}

export function estimate(samplesIn: RGB[], fs = 30, capture: CaptureMetrics = {}): Estimate {
  const s = removeMotionArtifact(resample(samplesIn, fs));
  const dur = s.length / fs;
  // Multi-window: full trace plus overlapping sub-windows. One motion burst or
  // light change used to poison the whole 30 s and blank the reading even
  // though the graph clearly showed a pulse; now the cleanest window wins and
  // repeated agreement across windows is the evidence (noise peaks wander,
  // a real pulse repeats at the same BPM).
  const spans: [number, number][] = [[0, dur]];
  for (const w of [20, 15, 12, 10]) {
    if (dur < w + 2) continue;
    for (let start = 0; start + w <= dur + 0.01; start += Math.max(3, w / 3))
      spans.push([start, Math.min(dur, start + w)]);
    spans.push([dur - w, dur]);
  }
  const seen = new Set<string>(); const cands: Candidate[] = [];
  for (const [a, b] of spans) {
    const key = `${a.toFixed(1)}-${b.toFixed(1)}`; if (seen.has(key)) continue; seen.add(key);
    const seg = s.slice(Math.floor(a * fs), Math.ceil(b * fs));
    if (seg.length >= 8 * fs) cands.push(candidate(seg, fs));
  }
  if (!cands.length) cands.push(candidate(s, fs));
  cands.sort((x, y) => y.score - x.score);
  const best = cands[0];
  // Consensus: how many windows independently land near the best BPM?
  const support = cands.filter(c => Math.abs(c.posBpm - best.posBpm) <= 5).length;
  const chromSupport = cands.filter(c => Math.abs(c.chromBpm - best.posBpm) <= 6).length;
  const agreeing = cands.filter(c => Math.abs(c.posBpm - best.posBpm) <= 5);
  const bpmRaw = median(agreeing.map(c => c.agreement <= 6 ? (c.posBpm + c.chromBpm) / 2 : c.posBpm));
  let confidence = 0;
  confidence += Math.max(0, Math.min(45, (best.snrDb + 6) * 3.2));
  confidence += best.agreement <= 3 ? 25 : best.agreement <= 6 ? 16 : best.agreement <= 10 ? 8 : 0;
  confidence += Math.min(20, support * 4) + Math.min(10, chromSupport * 3);
  confidence += best.dur >= 20 ? 10 : best.dur >= 12 ? 6 : 3;
  confidence = Math.round(Math.min(100, confidence));
  // Evidence gate uses the FULL window: picking the best of many sub-windows
  // inflates SNR on pure noise (winner's curse), so sub-windows may locate
  // the BPM but may not manufacture evidence that a pulse exists.
  const full = cands.reduce((a, c) => c.dur > a.dur ? c : a, cands[0]);
  const nearFull = Math.min(Math.abs(bpmRaw - full.posBpm), Math.abs(bpmRaw - full.chromBpm)) <= 10;
  const supportRatio = cands.length ? support / cands.length : 0;
  const good = dur >= 10 && best.snrDb > -2 && best.agreement <= 8 && confidence >= 50
    && support >= 2 && full.snrDb > -2.5;
  // Strong repeatability rescue: POS and CHROM agree closely AND almost every
  // window independently lands on the same BPM (screenshot case: 77/77 BPM,
  // 20 windows agreeing, SNR -0.5 dB). That is a real pulse buried in noise,
  // not pure noise — noise peaks wander and rarely repeat in >=70% of windows
  // with both algorithms agreeing. Show it as provisional ~ instead of blank.
  const strongRepeatable = dur >= 20 && best.agreement <= 3 && support >= 16
    && supportRatio >= 0.7 && chromSupport >= 12 && nearFull
    && best.snrDb >= -8 && full.snrDb >= -10 && best.peakRatio >= 5;
  // Provisional: a repeatable peak exists (graph shows a pulse) but quality is
  // not high enough to trust fully. Show the number, labelled low confidence,
  // instead of '--'. Pure noise fails these gates, so it stays blank.
  const provisional = !good && dur >= 10 && nearFull && (strongRepeatable
    || (full.snrDb > (dur >= 20 ? -3.5 : -2)
      && (support >= 3 || (support >= 2 && chromSupport >= 1) || best.agreement <= 10)));
  if (provisional) confidence = Math.min(confidence, 49);
  if (!good && !provisional) confidence = Math.min(confidence, 40);
  const cond = conditionsScore(capture);
  const adaptiveGood = good && cond.score >= 35;
  const quality = adaptiveGood ? 'good' : provisional ? 'provisional' : 'none';
  const diagnostics = diagnose({
    snrDb: best.snrDb, fullSnrDb: full.snrDb, peakRatio: best.peakRatio,
    agreement: best.agreement, posBpm: best.posBpm, chromBpm: best.chromBpm,
    support, totalWindows: cands.length, supportRatio, chromSupport, dur,
  }, capture);
  const top = diagnostics[0];
  const bpmFinal = quality === 'none' ? null : Math.round(bpmRaw);
  const breathing = breathingEstimate(samplesIn, fs);
  const hrv = hrvFromSignal(best.signal, bpmFinal, fs);
  const conditions = conditionsScore(capture);
  const wfSrc = best.signal, wfStep = Math.max(1, Math.floor(wfSrc.length / 300));
  const wfRaw = wfSrc.filter((_, i) => i % wfStep === 0);
  const wfMax = Math.max(...wfRaw.map(Math.abs)) || 1;
  const waveform = wfRaw.map(v => Math.round(v / wfMax * 1000) / 1000);
  // Experimental recovery index: transparent formula from RMSSD + resting HR
  // only. Labelled experimental everywhere; NOT stress/BP/medical measurement.
  const recoveryIndex = (hrv.rmssdMs != null && bpmFinal != null && hrv.confidence >= 40)
    ? Math.max(0, Math.min(100, Math.round(35 + Math.min(45, hrv.rmssdMs * 0.7) + Math.max(-20, Math.min(20, (75 - bpmFinal) * 0.6)))))
    : null;
  return {
    bpm: bpmFinal,
    posBpm: best.posBpm, chromBpm: best.chromBpm,
    snrDb: best.snrDb, peakRatio: best.peakRatio, agreement: best.agreement,
    confidence, accepted: adaptiveGood, quality, windowSec: Math.round(best.dur), support,
    totalWindows: cands.length, supportRatio, chromSupport, fullSnrDb: full.snrDb,
    diagnostics,
    reason: adaptiveGood ? `Good signal (${Math.round(best.dur)}s window, ${support} windows agree)`
      : provisional ? `Low confidence${top ? ` — main reason: ${top.title.toLowerCase()}` : ''}. See "Why confidence is low" below`
      : dur < 8 ? 'Collecting pulse signal — keep still (first estimate at ~8s)'
      : `No repeatable pulse peak yet${top ? ` — main reason: ${top.title.toLowerCase()}` : ''}. See "Why confidence is low" below`,
    signal: best.signal, spectrum: best.spectrum,
    breathing, hrv, conditions, waveform, recoveryIndex,
  };
}

// ---- v2.1: multi-ROI weighted consensus ----------------------------------
// Forehead and each cheek are estimated independently; a hair-covered or
// glare-hit ROI gets down-weighted instead of poisoning the merged average.
export interface RoiConsensus { estimate: Estimate; roiBpms:(number|null)[];
  roiWeights:number[]; agreement:number }
export function estimateMultiRoi(traces: RGB[][], fs=30, capture: CaptureMetrics={},
    skinWeights:number[]=[]): RoiConsensus {
  const ests=traces.filter(t=>t.length>=8*fs).map(t=>estimate(t,fs,capture));
  if(!ests.length) throw new Error('no ROI trace long enough');
  const weights=ests.map((e,i)=>Math.max(0.05,(e.confidence/100)**2
    *(skinWeights[i]??0.7)*(e.quality==='none'?0.15:1)));
  const pairs=ests.map((e,i)=>({bpm:e.bpm,w:weights[i]})).filter(p=>p.bpm!=null)
    .sort((a,b)=>(a.bpm as number)-(b.bpm as number));
  let consensus:number|null=null;
  if(pairs.length){ const tot=pairs.reduce((s,p)=>s+p.w,0); let acc=0;
    for(const p of pairs){acc+=p.w; if(acc>=tot/2){consensus=p.bpm;break}} }
  const best=ests.reduce((a,e)=>e.confidence>a.confidence?e:a,ests[0]);
  const valid=ests.map(e=>e.bpm).filter((v):v is number=>v!=null);
  const agreement=valid.length>1?Math.max(...valid)-Math.min(...valid):0;
  const merged={...best};
  if(consensus!=null){ merged.bpm=consensus;
    if(agreement<=6&&best.quality==='provisional'&&best.confidence>=42){
      merged.quality='good'; merged.accepted=true; }
    merged.reason=best.reason+` · ROI consensus ${valid.join('/')||'—'} BPM`; }
  return { estimate:merged, roiBpms:ests.map(e=>e.bpm), roiWeights:weights, agreement };
}
// Manual pulse-count calibration comparison (never silently adjusts reading)
export function compareManual(bpm:number|null, manualBpm:number){
  if(bpm==null||!(manualBpm>0)) return null;
  const diff=bpm-manualBpm, pct=Math.abs(diff)/manualBpm*100;
  return { diff, pct:Math.round(pct*10)/10,
    verdict: pct<=3?'Excellent match':pct<=7?'Good match':pct<=12?'Fair — check light/stillness':'Large gap — retake in better conditions' };
}
// One live guidance line from the weakest measured condition
export function guidanceFor(cap:CaptureMetrics={}):string{
  const c=conditionsScore(cap);
  const items:[string,number,string][]=[
    ['light',c.light,'Face the light — bright, even, not behind you'],
    ['position',c.position,'Move closer and centre your face in the oval'],
    ['stillness',c.stillness,'Stay still — rest chin, do not talk'],
    ['face',c.face,'Keep forehead and both cheeks visible']];
  items.sort((a,b)=>a[1]-b[1]);
  return items[0][1]>=85?'Perfect — hold this position':items[0][2];
}

// ---- v2.3 stability + interpretation helpers -----------------------------
export class BpmKalman {
  private x: number | null = null; private p = 25;
  constructor(private q = 0.35, private r = 9) {}
  reset() { this.x = null; this.p = 25; }
  update(z: number, confidence = 50): number {
    if (!isFinite(z)) return this.x ?? z;
    if (this.x == null) { this.x = z; return z; }
    // Artifact rejection: a sudden >18 BPM jump with weak evidence is treated
    // as an outlier, not a real resting-heart-rate change in one second.
    if (Math.abs(z - this.x) > 18 && confidence < 65) return Math.round(this.x);
    this.p += this.q;
    const measR = this.r * (confidence >= 80 ? 0.55 : confidence >= 55 ? 1 : 2.2);
    const k = this.p / (this.p + measR);
    this.x += k * (z - this.x); this.p *= (1 - k);
    return Math.round(this.x);
  }
}
export function interpretResult(bpm:number|null, breathing:number|null, rmssd:number|null){
  const hr = bpm==null ? 'No heart-rate interpretation without a repeatable pulse.'
    : bpm < 60 ? 'Below 60 BPM can be normal for fit/resting people; context matters.'
    : bpm <= 100 ? '60–100 BPM is the usual adult resting range (wellness context only).'
    : 'Above 100 BPM at rest is elevated; retake rested and seek care if symptoms persist.';
  const br = breathing==null ? 'Breathing was not estimated confidently.'
    : breathing >= 12 && breathing <= 20 ? 'Breathing is inside the common adult resting range (12–20/min).'
    : 'Breathing is outside the common 12–20/min resting range; retake calmly.';
  const hrv = rmssd==null ? 'HRV needs a cleaner waveform.'
    : 'HRV RMSSD is best compared with your own rested baseline, not other people.';
  return { hr, breathing: br, hrv, disclaimer:'Wellness interpretation only — not diagnosis.' };
}
export interface HistoryPoint { at:string; bpm:number|null; conditions?:number }
export function historyInsights(h:HistoryPoint[]){
  const valid=h.filter(r=>r.bpm!=null&&isFinite(r.bpm as number));
  if(!valid.length) return {count:0,average:null,latest:null,best:null,streakDays:0,trend:null as number|null};
  const days=[...new Set(valid.map(r=>new Date(r.at).toDateString()))];
  let streak=0; const cursor=new Date(); cursor.setHours(0,0,0,0);
  // Allow streak ending today or yesterday.
  if(!days.includes(cursor.toDateString())) cursor.setDate(cursor.getDate()-1);
  while(days.includes(cursor.toDateString())){streak++;cursor.setDate(cursor.getDate()-1)}
  const chronological=[...valid].reverse();
  const half=Math.max(1,Math.floor(chronological.length/2));
  const first=mean(chronological.slice(0,half).map(r=>r.bpm as number));
  const last=mean(chronological.slice(-half).map(r=>r.bpm as number));
  return {count:valid.length,
    average:Math.round(mean(valid.map(r=>r.bpm as number))),
    latest:valid[0].bpm,
    best:[...valid].sort((a,b)=>(b.conditions||0)-(a.conditions||0))[0].bpm,
    streakDays:streak, trend:valid.length>=4?Math.round((last-first)*10)/10:null};
}
export function exposureAdvice(cap:CaptureMetrics={}):string{
  const d=diagnose({snrDb:10,fullSnrDb:10,peakRatio:50,agreement:0,posBpm:72,chromBpm:72,support:10,totalWindows:10,supportRatio:1,chromSupport:10,dur:30},cap);
  const light=d.find(x=>['backlight','underexposed','overexposed','uneven-light'].includes(x.code));
  return light ? light.fix.replace(/^Next time: /,'') : 'Lighting looks usable. Keep the light in front of your face and avoid moving shadows.';
}
