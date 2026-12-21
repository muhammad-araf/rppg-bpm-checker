# Webcam Pulse (rPPG) — BPM

Browser app: webcam -> face landmarks (MediaPipe, CDN) -> forehead+cheeks skin pixels
-> POS (primary) + CHROM (cross-check) -> detrend + 0.7-3 Hz bandpass -> FFT peak
-> multi-window consensus: cleanest sub-window wins, so one motion burst no longer
blanks the reading. Good = trusted; ~ = low-confidence estimate; only pure
noise / no face shows no number. When POS and CHROM agree and almost every
window repeats the same BPM, the reading is shown as ~ provisional even if
SNR is low. Low/no readings show a ranked "Why confidence is low" panel:
measured evidence (backlight, dark/uneven light, face too small/off-centre,
motion, face lost, skin pixels, forehead covered/glare, fps drops, algorithm
disagreement, low SNR, non-repeatable peak) with the exact fix for next time.
Video never leaves the device. When the 30 s measurement completes, the app
clicks one photo and shows it in the camera area with the BPM result instead of
a black screen; "Retake / measure again" clears it. The photo is kept in page
memory only and is never uploaded. Demo mode shows a completion card instead.

## Live
https://muhammad-araf.github.io/rppg-bpm-checker/  (HTTPS, camera works)
Repo is public, so the code is visible to anyone; GitHub Pages needs that on a free account.

## Run
    npm start            # or: python3 -m http.server 8765
Open http://localhost:8765  (camera needs localhost or HTTPS)
No camera? Click "Try demo signal" (synthetic 72 BPM through the same pipeline).
Add `?demo=low` to replay a low-confidence 77 BPM trace with backlight and see
the "Why confidence is low" panel.

## Test
    npm run build && npm test     # synthetic 48-150 exact + motion-burst/weak regression + noise rejection
    python3 python/rppg_prototype.py --synthetic 72
    python3 python/rppg_prototype.py --video face.mp4   # pip install opencv-python

## Honest accuracy
100% accuracy is impossible for webcam rPPG. Controlled still/bright 30 s: ~±1-3 BPM MAE.
Typical home: ~±2-5 BPM. Motion/poor light: low-confidence ~ estimate or no reading.
See research report: ~/workspace/research_notes/rppg-webcam-bpm-accuracy-20261219-2106/report.md

**Not a medical device.** General wellness only, not for diagnosis or treatment.


## v2 (Dec 2026) — competitor-informed upgrade
Guided 30 s scan with live measurement-conditions stars, face oval and
countdown ring; results dashboard (heart rate, breathing estimate, HRV
RMSSD/SDNN, waveform, confidence, conditions, experimental recovery index);
history + trend in localStorage; JSON/CSV/print export; downloadable result
card (photo optional, on-device only). Blood pressure, BMI and SpO2 are
shown as **not measured** — never invented. Full analysis:
[COMPETITOR_ANALYSIS.md](COMPETITOR_ANALYSIS.md).

## v2.1 — accuracy + guidance upgrade
Multi-ROI weighted consensus (forehead/cheeks independently, bad ROI down-weighted),
measured motion-channel artifact regression, outlier-only despiking, adaptive
narrow bandpass around the pulse peak, illumination-normalised skin chromaticity,
EMA landmark smoothing, 3-method breathing consensus, sub-sample HRV peak timing,
Quick 30s / Accuracy 60s modes, live text+voice guidance, auto-extend +15s segment
when no repeatable pulse, manual pulse-count calibration comparison (never silently
adjusts), history insights. Synthetic tests cover light/medium/deep skin tones,
light flicker, motion channel, bad-ROI consensus, 60s breathing.

## v2.3 stability
- Session guards prevent double-start / stop-during-open / retake races.
- Camera, tracker, CDN, storage and estimate failures recover with exact messages; fallback face box keeps measuring.
- Bounded sample/frame arrays, throttled estimates, overlay resize only on change.
- Kalman BPM tracking with artifact rejection, adaptive quality, breathing/HRV confidence.
- 5-second pre-scan setup check, exposure advice, wellness interpretation, history streak/trend.
- PWA manifest + service worker offline shell, install prompt, share/export, keyboard shortcuts (S start, X stop, D demo), reduced-motion support.

## v2.4 — tilted / backlit / tracker-error fix
- Root cause: an inner `const rn` in `sampleROI` shadowed the ROI skin
  counter, so `rn++` threw "Assignment to constant variable" on skin pixels;
  the loop catch then killed MediaPipe, showing "tracker error" and no
  reading. Fixed.
- MediaPipe: GPU delegate failure retries on CPU; exact failure reason is
  shown. When straight-on detection fails, tracker retries downscaled and
  rotated ±30°/±45° frames (tilted head), landmarks mapped back.
- Fallback is now real skin-blob face detection (`detectSkinFace`), not a
  fixed box: largest skin component, head tilt from skin+hair principal
  axis, face-vs-background brightness (backlight), hair-over-forehead
  detection, and forehead/cheek ROIs rotated with the head — cheek pulse
  can carry a provisional reading when forehead is hair-covered.
- Pre-scan catches BACKLIGHT / HEAD TILT / HAIR / NO FACE before the scan
  with the exact fix; conditions stars are rated live even in fallback and
  severe blockers cap the rating (tilted backlit face reads 2★, not good).
- Auto-extend up to 2×15 s when no repeatable pulse, naming the top fix.
- Tests: synthetic rotated (-40°/35°/-25°) backlit hair frames (tilt
  recovered within ~1°), cheek-only provisional, and a browser test with a
  tilted/backlit/hair fake-camera video + MediaPipe CDN blocked: pre-scan
  named all three blockers, scan still read the true 72 BPM.
