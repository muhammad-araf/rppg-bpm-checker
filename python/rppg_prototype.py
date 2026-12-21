#!/usr/bin/env python3
"""rPPG BPM prototype: POS primary + CHROM cross-check, multi-window consensus.
Good = trusted; provisional = low-confidence estimate shown instead of blank;
none = no repeatable pulse (pure noise / no face).
Usage:
  python3 rppg_prototype.py --synthetic 72          # self-test, no camera needed
  python3 rppg_prototype.py --video face.mp4        # needs opencv-python (pip install opencv-python)
  python3 rppg_prototype.py --csv trace.csv         # columns t,r,g,b
Not a medical device. Wellness/research only."""
import argparse, csv, sys
import numpy as np

def bandpass(x, fs=30.0, lo=0.7, hi=3.0):
    x = x - x.mean(); X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1/fs)
    X[(f < lo) | (f > hi)] = 0
    return np.fft.irfft(X, len(x))

def pos(rgb, fs=30.0):
    n, w = len(rgb), int(1.6*fs); h, cnt = np.zeros(n), np.zeros(n)
    for s in range(0, n-w+1, max(1, w//2)):
        seg = rgb[s:s+w]; norm = seg / (seg.mean(0) + 1e-9)
        s1 = norm[:,1]-norm[:,2]; s2 = -2*norm[:,0]+norm[:,1]+norm[:,2]
        hh = s1 + (s1.std()/(s2.std()+1e-9))*s2
        h[s:s+w] += hh-hh.mean(); cnt[s:s+w] += 1
    return h/np.maximum(cnt,1)

def chrom(rgb, fs=30.0):
    norm = rgb/(rgb.mean(0)+1e-9)
    X = bandpass(3*norm[:,0]-2*norm[:,1], fs); Y = bandpass(1.5*norm[:,0]+norm[:,1]-1.5*norm[:,2], fs)
    return X - (X.std()/(Y.std()+1e-9))*Y

def peak(sig, fs=30.0):
    x = bandpass(sig - np.polyval(np.polyfit(np.arange(len(sig)), sig, 1), np.arange(len(sig))), fs)
    x = x*np.hanning(len(x)); n = 1 << int(np.ceil(np.log2(len(x)*4)))
    P = np.abs(np.fft.rfft(x, n))**2; f = np.fft.rfftfreq(n, 1/fs)*60
    m = (f >= 42) & (f <= 180); f, P = f[m], P[m]; k = int(np.argmax(P))
    shift = 0.0
    if 0 < k < len(P)-1:
        a,b,c = np.log(P[k-1]+1e-12), np.log(P[k]+1e-12), np.log(P[k+1]+1e-12)
        shift = 0.5*(a-c)/(a-2*b+c+1e-12)
    bpm = f[k] + shift*(f[1]-f[0])
    sig_p = P[(np.abs(f-bpm) <= 6) | (np.abs(f-2*bpm) <= 6)].sum()
    snr = 10*np.log10((sig_p+1e-12)/(P.sum()-sig_p+1e-12))
    return bpm, snr

def _candidate(rgb, fs):
    p_bpm, snr = peak(pos(rgb, fs), fs); c_bpm, _ = peak(chrom(rgb, fs), fs)
    agree = abs(p_bpm-c_bpm); dur = len(rgb)/fs
    score = snr*2 + (14 if agree<=3 else 9 if agree<=6 else 4 if agree<=10 else 0 if agree<=20 else -8) + min(14, dur/2)
    return dict(pos=p_bpm, chrom=c_bpm, snr=snr, agree=agree, dur=dur, score=score)

def estimate(rgb, fs=30.0):
    dur = len(rgb)/fs; spans = [(0, dur)]
    for w in (20, 15, 12, 10):
        if dur < w+2: continue
        start = 0.0
        while start+w <= dur+0.01:
            spans.append((start, min(dur, start+w))); start += max(3, w/3)
        spans.append((dur-w, dur))
    cands = [_candidate(rgb[int(a*fs):int(b*fs)], fs) for a, b in dict.fromkeys(spans)
             if b-a >= 8] or [_candidate(rgb, fs)]
    cands.sort(key=lambda c: -c['score']); best = cands[0]
    full = max(cands, key=lambda c: c['dur'])
    support = sum(abs(c['pos']-best['pos']) <= 5 for c in cands)
    chrom_sup = sum(abs(c['chrom']-best['pos']) <= 6 for c in cands)
    bpm_raw = float(np.median([ (c['pos']+c['chrom'])/2 if c['agree']<=6 else c['pos']
                                for c in cands if abs(c['pos']-best['pos'])<=5]))
    conf = int(min(100, max(0,(best['snr']+6)*3.2)
                   + (25 if best['agree']<=3 else 16 if best['agree']<=6 else 8 if best['agree']<=10 else 0)
                   + min(20, support*4) + min(10, chrom_sup*3)
                   + (10 if best['dur']>=20 else 6 if best['dur']>=12 else 3)))
    near_full = min(abs(bpm_raw-full['pos']), abs(bpm_raw-full['chrom'])) <= 10
    support_ratio = support/len(cands) if cands else 0
    good = dur>=10 and best['snr']>-2 and best['agree']<=8 and conf>=50 and support>=2 and full['snr']>-2.5
    # Strong repeatability rescue (mirrors TS): both algorithms agree and
    # almost every window repeats the same BPM -> provisional, not blank.
    strong = (dur>=20 and best['agree']<=3 and support>=16 and support_ratio>=0.7
              and chrom_sup>=12 and near_full and best['snr']>=-8 and full['snr']>=-10)
    prov = (not good and dur>=10 and near_full and (strong or
            (full['snr']>(-3.5 if dur>=20 else -2)
             and (support>=3 or (support>=2 and chrom_sup>=1) or best['agree']<=10))))
    quality = 'good' if good else 'provisional' if prov else 'none'
    if prov: conf = min(conf, 49)
    if quality == 'none': conf = min(conf, 40)
    # Ranked signal diagnostics: why confidence is low + next-time fix.
    diagnostics = []
    if best['agree'] > 6:
        diagnostics.append(dict(code='algorithm-disagreement', severity=78 if best['agree']>10 else 58,
            title='The two pulse checks disagree',
            evidence=f"POS {best['pos']:.0f} BPM vs CHROM {best['chrom']:.0f} BPM — usually motion or changing light.",
            fix='Next time: stay completely still and keep the light steady.'))
    if best['snr'] < 2:
        diagnostics.append(dict(code='low-snr', severity=84 if best['snr']<-2 else 64,
            title='Pulse peak is buried in noise (low SNR)',
            evidence=f"SNR {best['snr']:.1f} dB in the best window, {full['snr']:.1f} dB over the full trace.",
            fix='Next time: brighter diffuse light on your face, face closer (half the frame), stay still.'))
    if support_ratio < 0.5:
        diagnostics.append(dict(code='not-repeatable', severity=74,
            title='Peak did not repeat across the measurement',
            evidence=f"Only {support} of {len(cands)} windows agreed on the same BPM.",
            fix='Next time: keep the same position and light for the whole 30 seconds.'))
    diagnostics.sort(key=lambda d: -d['severity'])
    return dict(bpm=round(bpm_raw) if quality!='none' else None, pos=best['pos'], chrom=best['chrom'],
                snr=best['snr'], confidence=conf, accepted=good, quality=quality,
                window_sec=round(best['dur']), support=support, total_windows=len(cands),
                diagnostics=diagnostics)

def synthetic(bpm, secs=30, fs=30):
    t = np.arange(secs*fs)/fs; p = np.sin(2*np.pi*bpm/60*t)+0.35*np.sin(4*np.pi*bpm/60*t+0.6)
    rng = np.random.default_rng(1)
    return np.column_stack([180-1.2*p, 130-2.2*p, 105-0.7*p]) + rng.normal(0, 0.05, (len(t),3))

def from_video(path):
    try: import cv2
    except ImportError: sys.exit("Install OpenCV first: pip install opencv-python")
    cap = cv2.VideoCapture(path); fps = cap.get(cv2.CAP_PROP_FPS) or 30
    cascade = cv2.CascadeClassifier(cv2.data.haarcascades+'haarcascade_frontalface_default.xml')
    rows = []
    while True:
        ok, frame = cap.read()
        if not ok: break
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        faces = cascade.detectMultiScale(gray, 1.1, 5)
        if len(faces):
            x,y,w,h = max(faces, key=lambda f: f[2]*f[3])
            # forehead + cheeks inside face box
            rois = [(x+int(.3*w),y+int(.08*h),x+int(.7*w),y+int(.25*h)),
                    (x+int(.12*w),y+int(.45*h),x+int(.32*w),y+int(.68*h)),
                    (x+int(.68*w),y+int(.45*h),x+int(.88*w),y+int(.68*h))]
            px = np.vstack([frame[y0:y1,x0:x1].reshape(-1,3) for x0,y0,x1,y1 in rois]).astype(float)
            px = px[(px.max(1) < 250) & (px.min(1) > 12)]          # drop saturated/dark
            if len(px) > 100: rows.append(px.mean(0)[::-1])          # BGR -> RGB
    cap.release()
    if len(rows) < fps*10: sys.exit(f"Only {len(rows)/fps:.1f}s of face found; need 10s+ still, well-lit face.")
    return np.array(rows), fps

if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--synthetic", type=float)
    ap.add_argument("--video"); ap.add_argument("--csv"); a = ap.parse_args()
    if a.synthetic: rgb, fs = synthetic(a.synthetic), 30.0
    elif a.video: rgb, fs = from_video(a.video)
    elif a.csv:
        rows = list(csv.DictReader(open(a.csv)))
        rgb = np.array([[float(r['r']),float(r['g']),float(r['b'])] for r in rows]); fs = 30.0
    else: ap.error("give --synthetic BPM, --video file, or --csv file")
    print(estimate(rgb, fs))
