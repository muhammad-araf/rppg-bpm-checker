# PulseScan v2 — Competitor Analysis (Dec 2026)

Public websites/features/claims checked for Shen.AI, Binah.ai, FaceHeart,
NuraLogix Anura, Philips Biosensing rPPG, Mindset Medical, PanopticAI,
Presage SmartSpectra, plus open-source rPPG-Toolbox and pyVHR.

## The one pattern that matters

**FDA 510(k) clearances in camera rPPG are almost exclusively pulse/heart
rate + respiratory/breathing rate spot checks in still adults.** Blood
pressure, SpO2, stress, BMI, diabetes/HbA1c risk, AFib etc. are marketed as
wellness/investigational — except Shen.AI's Medical SDK, which claims CE
Class IIa (EU) including BP/HRV, not FDA. Even Shen's own 2025 trial
(n=132) reports BP correlation only r≈0.34–0.38 (SBP MAE 10.18 mmHg) —
BP from a face scan remains weak. Advertising "30–100+ markers" is a
marketing list, not a cleared list.

## Comparison

| System | Scan | Advertised | Cleared / certified | Model |
|---|---|---|---|---|
| Shen.AI | 30 s wellness / 60 s medical | 30+ markers: HR, HRV, breathing, stress, parasympathetic, BP, BMI, CVD risk | CE MDR Class IIa + ANVISA: HR, HRV SDNN, breathing, BP. Not FDA | SDK €500–1,500/mo + per-scan |
| Binah.ai | 35–60 s | HR, HRV, breathing, SpO2, BP, stress | Wellness / self-assessment positioning | B2B SDK licensing |
| FaceHeart | ~50 s, 30–150 cm | HR, RR, BP, SpO2, HRV, stress, AFib, BMI… | FDA 510(k): HR (K223622) + RR (K243966) | B2B SDK, on-device |
| NuraLogix Anura | 30 s, cloud | 100+ parameters incl. diabetes/CVD risk, mental health | FDA: pulse + respiration (still seated adults). Mirror = wellness, not medical | Enterprise SDK / white-label / mirror hardware |
| Philips Biosensing rPPG | Continuous, 1–5 m, multi-person | HR + breathing | No public FDA/CE rPPG clearance found; IP licensing | OEM IP licensing |
| Mindset Medical | 30–60 s guided, PWA link | Pulse + respiration focus | FDA: pulse (K241633) + respiration (K250078) | SaaS to health systems |
| PanopticAI | 25–30 s | HR, HRV, breathing, SpO2, BP, stress | FDA: pulse + respiratory | White-label SDK, cloud engine |
| Presage SmartSpectra | ~30 s face+chest | HR, waveform, HRV, BP changes, facial metrics | FDA: pulse + respiratory only | SDK, free tier positioning |
| rPPG-Toolbox / pyVHR | Research offline | BVP → HR (pyVHR: HRV notebooks) | None — research only | Open source (pyVHR GPL-3.0) |
| **PulseScan v2 (ours)** | **30 s guided, browser** | **HR, breathing, HRV RMSSD/SDNN, waveform, conditions, confidence** | **Wellness only — not a medical device** | **Free, on-device, no account, open repo** |

Accuracy claims (vendor-reported, still/seated conditions): FaceHeart
HR ±3 bpm / RR ±2; Shen HR MAE 0.14 bpm (60 s, n=132), breathing MAE
1.40/min, HRV SDNN MAE 4.02 ms; Presage pulse RMSE ~1.7 bpm.
Ours (honest): still/bright ±1–3 BPM, home ±2–5 BPM, poor conditions
provisional `~` or no reading. Synthetic tests recover exact BPM;
real-face accuracy needs oximeter/ECG validation (roadmap).

## What we copied (inspired UX) vs refused

Copied/inspired, because it is genuinely good UX:
- Shen-style **measurement-conditions stars** shown live during the scan.
- Guided 30 s scan: face oval, countdown ring, 3-step instructions.
- "View results" dashboard with metric cards (pulse first, like Shen).
- Completion photo instead of black screen (our earlier feature, kept).

Refused, deliberately:
- **Fake BP (e.g. 118/73), BMI, SpO2, stress scores** without calibration
  or clinical validation. Shown as "Not measured" with the reason.
- 30–100 marker inflation. We show 6 honest outputs with confidence.
- Cloud video upload (NuraLogix/PanopticAI model). Ours is 100% on-device.
- Blank result on low confidence. Ours shows provisional `~` plus ranked
  "why confidence is low" reasons with measured evidence and fixes.


### Shen.AI vs Binah.ai — deeper evidence

- **Shen "30+" is packaging:** most markers are questionnaire/profile-fed
  risk calculators (Framingham CVD, FINDRISC diabetes, body indices needing
  height/weight/waist/labs), not 30 camera measurements. Certified scope is
  4 vitals (HR, HRV, breathing, BP) at **60 s**, while marketing says 30 s.
  HR MAE 0.45 bpm at 30 s / 0.14 at 60 s (n=132, ECG reference); HRV SDNN
  MAPE 18.4%; BP r=0.38 non-calibrated, does not meet cuff standards.
  Pricing public: Core €500/mo, Standard €1,000, Pro €1,500, €0.20/extra
  scan; CE medical only on Enterprise.
- **Binah is not a medical device by its own disclaimer** ("self-assessment
  tool only", pursuing FDA). Pulse 99.8% within ±3 bpm (company report,
  controlled conditions); BP pass band is loose (≤15 mmHg systolic in
  89.3% — looser than ISO cuff standard); Hb/HbA1c explicitly "under
  research"; SpO2 marketed with no accuracy report found. App final
  results ~70 s despite "35 seconds" marketing. No public pricing.
- **Duration honesty gap is industry-wide:** leaders market 30–35 s but
  validate/certify at 60–70 s. PulseScan states its 30 s scope and
  confidence plainly instead.
- **Quality gating is the real UX moat** at both leaders: pre-scan position/
  light/stability checks, live quality stars/confidence, corrective prompts,
  withholding failed metrics. PulseScan v2 implements the same pattern free.

## Where we are better / optimized

1. **Free + instant**: no €500/mo SDK, no account, no app install — a link.
2. **Privacy**: video/photo/history never leave the device (localStorage).
3. **Explainability**: conditions sub-scores (light/position/stillness/face),
   POS vs CHROM agreement, SNR, window support, why-low diagnostics.
4. **No blank readings**: multi-window consensus + provisional tier.
5. **History, trend, export** JSON/CSV/print, downloadable result card.
6. **Performance**: ~72 KB total (24 KB gzipped), ROI sampling step-3
   (≈44% fewer pixels), estimate ≈48 ms once per second, no framework.

## Roadmap (honest order)

1. Real-face validation vs pulse oximeter (10+ people, skin tones, light).
2. 60 s "medical-style" mode for steadier HRV/breathing.
3. Deep model (PhysNet/EfficientPhys) only after diverse local validation.
4. Optional calibration flow IF BP is ever attempted — with cuff reference
   and clear error bars, never a bare number.
5. PWA install + offline; Urdu language toggle.

## Sources

- Shen.AI: https://shen.ai/pricing · https://developer.shen.ai/ ·
  https://shen.ai/blog/how-accurate-is-shen-ai · https://shen.ai/medical-device
- FaceHeart: https://faceheart.com/ · https://faceheart.com/products/validation
- NuraLogix: https://www.nuralogix.ai/ · https://www.nuralogix.ai/magic-mirror/
- Philips: https://www.philips.com/a-w/about/innovation/ips/ip-licensing/programs/biosensing-by-ppg.html
- Mindset Medical FDA: https://fda.innolitics.com/device/K250078
- Presage: https://presagetech.com/
- Vendor map: https://chatppg.com/research/rppg-vendors
- Open source: https://github.com/ubicomplab/rPPG-Toolbox · https://github.com/phuselab/pyVHR
