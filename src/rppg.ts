// rPPG core: POS (Wang 2017) primary + CHROM (de Haan & Jeanne 2013) cross-check.
// Pure functions, shared by browser app and Node synthetic tests.
export interface RGB { r: number; g: number; b: number; t: number }
export interface Estimate {
  bpm: number | null; posBpm: number; chromBpm: number; snrDb: number;
  peakRatio: number; agreement: number; confidence: number; accepted: boolean;
  // 'good' = trusted reading; 'provisional' = best-peak estimate shown with a
  // low-confidence label instead of a blank; 'none' = no pulse evidence at all.
  quality: 'good' | 'provisional' | 'none';
  windowSec: number; support: number; // cleanest window used + windows agreeing
  reason: string; signal: number[]; spectrum: { bpm: number; power: number }[];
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
    out.push({ t, r: a.r + (b.r - a.r) * f, g: a.g + (b.g - a.g) * f, b: a.b + (b.b - a.b) * f });
  }
  return out;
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
  return { bpm, snrDb, peakRatio, signal: x, spectrum: spec };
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

export function estimate(samplesIn: RGB[], fs = 30): Estimate {
  const s = resample(samplesIn, fs);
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
  const good = dur >= 10 && best.snrDb > -2 && best.agreement <= 8 && confidence >= 50
    && support >= 2 && full.snrDb > -2.5;
  // Provisional: a repeatable peak exists (graph shows a pulse) but quality is
  // not high enough to trust fully. Show the number, labelled low confidence,
  // instead of '--'. Pure noise fails the full-window SNR gate, so it stays blank.
  const provisional = !good && dur >= 10 && full.snrDb > (dur >= 20 ? -3.5 : -2) && nearFull
    && (support >= 3 || (support >= 2 && chromSupport >= 1) || best.agreement <= 10);
  if (provisional) confidence = Math.min(confidence, 49);
  if (!good && !provisional) confidence = Math.min(confidence, 40);
  const quality = good ? 'good' : provisional ? 'provisional' : 'none';
  const why = best.agreement > 10 ? 'motion/light artifact disagrees with pulse check'
    : best.snrDb <= -2 ? 'weak pulse peak' : support < 3 ? 'peak not repeatable yet' : 'signal noisy';
  return {
    bpm: quality === 'none' ? null : Math.round(bpmRaw),
    posBpm: best.posBpm, chromBpm: best.chromBpm,
    snrDb: best.snrDb, peakRatio: best.peakRatio, agreement: best.agreement,
    confidence, accepted: good, quality, windowSec: Math.round(best.dur), support,
    reason: good ? `Good signal (${Math.round(best.dur)}s window, ${support} windows agree)`
      : provisional ? `Low confidence — ${why}. Stay still in brighter light for a trusted reading`
      : dur < 8 ? 'Keep measuring (need 8s+ of face)'
      : `No repeatable pulse peak yet (${why}) — brighter diffuse light, face the camera, stay still`,
    signal: best.signal, spectrum: best.spectrum,
  };
}
