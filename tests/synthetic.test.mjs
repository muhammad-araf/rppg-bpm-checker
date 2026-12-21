import { estimate, estimateMultiRoi, compareManual, guidanceFor, BpmKalman, interpretResult, historyInsights, exposureAdvice, detectSkinFace, diagnose, conditionsScore } from '../dist/rppg.js';
let fail = 0;
function synth(bpm, secs=30, noise=0.15, motion=0.3, seed=1){
  let s=seed; const rnd=()=>{s=(s*1103515245+12345)%2147483648;return s/2147483648-0.5};
  const out=[];
  for(let i=0;i<secs*30;i++){const t=i/30, p=Math.sin(2*Math.PI*bpm/60*t)+0.35*Math.sin(4*Math.PI*bpm/60*t+0.6);
    const illum=1+motion*0.01*Math.sin(2*Math.PI*0.15*t);
    out.push({t, r:(180-1.2*p)*illum+noise*rnd(), g:(130-2.2*p)*illum+noise*rnd(), b:(105-0.7*p)*illum+noise*rnd()});}
  return out;
}
for(const bpm of [48,60,72,84,96,120,150]){
  const e=estimate(synth(bpm));
  const ok=e.accepted && Math.abs(e.bpm-bpm)<=2;
  console.log(`true=${bpm} est=${e.bpm} POS=${e.posBpm.toFixed(1)} CHROM=${e.chromBpm.toFixed(1)} SNR=${e.snrDb.toFixed(1)}dB conf=${e.confidence} ${ok?'PASS':'FAIL'}`);
  if(!ok) fail++;
}
// pure noise must be rejected (don't guess)
let s=7; const rnd=()=>{s=(s*1103515245+12345)%2147483648;return s/2147483648-0.5};
const noise=Array.from({length:900},(_,i)=>({t:i/30,r:180+3*rnd(),g:130+3*rnd(),b:105+3*rnd()}));
const en=estimate(noise);
console.log(`noise-only accepted=${en.accepted} conf=${en.confidence} reason="${en.reason}" ${!en.accepted?'PASS':'FAIL'}`);
if(en.accepted) fail++;


// --- Regression: graph shows pulse but no reading (motion burst / weak signal)
function rng(seed){let a=seed>>>0;return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);
  t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296-.5}}
function realistic({bpm=72,secs=30,noise=1.5,amp=.4,burst=0,seed=1}={}){
  const rnd=rng(seed*99991),out=[];let phase=0;
  for(let i=0;i<secs*30;i++){const t=i/30;phase+=2*Math.PI*bpm/60/30;
    const p=Math.sin(phase)+.3*Math.sin(2*phase+.6);
    const a=(burst&&t>12&&t<18)?burst*Math.sin(2*Math.PI*2.1*t):0;
    out.push({t,r:165-1.2*amp*p+a+noise*rnd(),g:120-2.2*amp*p+1.4*a+noise*rnd(),
      b:95-.7*amp*p+1.1*a+noise*rnd()});}
  return out;}
for(const [name,opts] of [['motion burst 6s',{burst:6}],['motion burst strong',{burst:10}],
    ['weak home signal',{noise:2,amp:.2}],['15s home',{secs:15,noise:2,amp:.5}]]){
  let shown=0,within=0;
  for(let seed=1;seed<=10;seed++){const e=estimate(realistic({...opts,seed}));
    if(e.bpm!=null){shown++;if(Math.abs(e.bpm-72)<=5)within++;}}
  const ok=shown>=9&&within>=9;
  console.log(`${name}: shown ${shown}/10 within5 ${within}/10 ${ok?'PASS':'FAIL'}`);
  if(!ok)fail++;
}
// --- Regression: screenshot case — POS/CHROM agree 77/77, 20 windows agree,
// low SNR, but it showed NO READING. Strong repeatability must show ~77
// provisional, with ranked "why confidence is low" diagnostics.
{
  // Exact screenshot-class trace: true 77 BPM, heavy noise + slow room-light
  // drift. Before the fix: POS/CHROM agreed, 20 windows agreed, NO READING.
  const rnd=rng(7*99991),trace=[];let phase=0;
  for(let i=0;i<900;i++){const t=i/30;phase+=2*Math.PI*77/60/30;
    const p=Math.sin(phase)+.3*Math.sin(2*phase+.6);
    const illum=1+.04*Math.sin(2*Math.PI*.08*t)+0*rnd();
    trace.push({t,r:(165-1.2*.3*p)*illum+5*rnd(),g:(120-2.2*.3*p)*illum+5*rnd(),
      b:(95-.7*.3*p)*illum+5*rnd()});}
  const e=estimate(trace,30,{faceBrightness:95,backgroundBrightness:185,faceWidthFraction:.24,
    faceCenterOffset:.05,motion:.2,skinFraction:1,foreheadSkinFraction:.95,cheekSkinFraction:.98,
    clippedFraction:0,cheekBrightnessDiff:8,fps:30,droppedFrameFraction:0,faceLostFraction:0});
  const ok=e.bpm!=null&&Math.abs(e.bpm-77)<=3&&e.quality==='provisional'&&e.confidence<=49
    &&e.support>=16&&Math.abs(e.posBpm-e.chromBpm)<=3;
  console.log(`screenshot-like 77: est=${e.bpm} quality=${e.quality} POS=${e.posBpm.toFixed(1)} CHROM=${e.chromBpm.toFixed(1)} SNR=${e.snrDb.toFixed(1)}dB conf=${e.confidence} support=${e.support}/${e.totalWindows} ${ok?'PASS':'FAIL'}`);
  if(!ok)fail++;
  const codes=e.diagnostics.map(d=>d.code);
  const diagOk=codes[0]==='backlight'&&codes.includes('face-small')&&codes.includes('low-snr')
    &&e.diagnostics.every(d=>d.title&&d.evidence&&d.fix.includes('Next time'));
  console.log(`diagnostics ranked: ${codes.join(' > ')} ${diagOk?'PASS':'FAIL'}`);
  if(!diagOk)fail++;
}
// Capture diagnostics: motion + dark + small face must be named with fixes.
{
  const e=estimate(realistic({bpm:72,noise:3,amp:.15,seed:3}),30,
    {faceBrightness:45,backgroundBrightness:60,faceWidthFraction:.2,motion:2.2,
     skinFraction:.3,foreheadSkinFraction:.2,cheekSkinFraction:.55,fps:14,
     droppedFrameFraction:.3,faceLostFraction:.2,cheekBrightnessDiff:40,clippedFraction:0});
  const codes=e.diagnostics.map(d=>d.code);
  const ok=['motion','underexposed','face-small','fps','face-lost','uneven-light','forehead-covered']
    .every(c=>codes.includes(c));
  console.log(`capture diagnostics: ${codes.join(' > ')} ${ok?'PASS':'FAIL'}`);
  if(!ok)fail++;
}
// pure noise: mostly blank (low-confidence false shows must stay rare)
let noiseShown=0;
for(let seed=1;seed<=40;seed++){const rnd=rng(seed*104729);
  const x=Array.from({length:900},(_,i)=>({t:i/30,r:170+3*rnd(),g:125+3*rnd(),b:100+3*rnd()}));
  if(estimate(x).bpm!=null)noiseShown++;}
console.log(`pure noise shown ${noiseShown}/40 ${noiseShown<=4?'PASS':'FAIL'}`);
if(noiseShown>4)fail++;
console.log(fail?`${fail} TOTAL FAILURES`:'ALL PASS (incl. regression)');

// --- v2: breathing + HRV + conditions ---
{
  // 72 BPM pulse + 15 breaths/min slow modulation
  const rnd=rng(12345),trace=[];
  for(let i=0;i<900;i++){const t=i/30;
    const p=Math.sin(2*Math.PI*72/60*t)+.3*Math.sin(4*Math.PI*72/60*t+.6);
    const br=1+0.03*Math.sin(2*Math.PI*15/60*t);
    trace.push({t,r:(165-1.0*p)*br+0.4*rnd(),g:(120-2.0*p)*br+0.4*rnd(),b:(95-0.6*p)*br+0.4*rnd()});}
  const e=estimate(trace,30,{faceBrightness:150,backgroundBrightness:130,faceWidthFraction:.45,faceCenterOffset:.03,motion:.1,skinFraction:.9,cheekBrightnessDiff:4,fps:30,faceLostFraction:0});
  const okBr=e.breathing.ratePerMin!=null&&Math.abs(e.breathing.ratePerMin-15)<=2;
  console.log(`v2 breathing true=15 est=${e.breathing.ratePerMin} conf=${e.breathing.confidence} ${okBr?'PASS':'FAIL'}`);
  if(!okBr)fail++;
  const okHrv=e.hrv.rmssdMs!=null&&e.hrv.beats>=25;
  console.log(`v2 HRV rmssd=${e.hrv.rmssdMs}ms sdnn=${e.hrv.sdnnMs}ms beats=${e.hrv.beats} conf=${e.hrv.confidence} ${okHrv?'PASS':'FAIL'}`);
  if(!okHrv)fail++;
  const okCond=e.conditions.stars>=4&&e.conditions.score>=80;
  console.log(`v2 conditions good stars=${e.conditions.stars} score=${e.conditions.score} ${okCond?'PASS':'FAIL'}`);
  if(!okCond)fail++;
  const bad=estimate(trace,30,{faceBrightness:80,backgroundBrightness:200,faceWidthFraction:.2,faceCenterOffset:.25,motion:1.8,skinFraction:.3,cheekBrightnessDiff:40,fps:15,faceLostFraction:.3});
  const okBad=bad.conditions.stars<=2;
  console.log(`v2 conditions bad stars=${bad.conditions.stars} score=${bad.conditions.score} ${okBad?'PASS':'FAIL'}`);
  if(!okBad)fail++;
  console.log(`v2 waveform pts=${e.waveform.length} recovery=${e.recoveryIndex}`);
  if(e.waveform.length<100)fail++;
}


// --- v2.1: skin tones, flicker, motion channel, multi-ROI, calibration ---
function toneTrace({base,amp,bpm=72,secs=30,noise=1,seed=5,flicker=0,motionAmp=0,breath=0}){
  const rnd=rng(seed*31337),out=[];
  for(let i=0;i<secs*30;i++){const t=i/30;
    const p=Math.sin(2*Math.PI*bpm/60*t)+.3*Math.sin(4*Math.PI*bpm/60*t+.6);
    const fl=1+flicker*Math.sin(2*Math.PI*0.9*t);
    const br=1+0.03*Math.sin(2*Math.PI*breath/60*t);
    const mot=motionAmp*Math.sin(2*Math.PI*0.45*t);
    out.push({t,motion:mot,
      r:(base[0]-1.2*amp*p+6*mot)*fl*br+noise*rnd(),
      g:(base[1]-2.2*amp*p+8*mot)*fl*br+noise*rnd(),
      b:(base[2]-0.7*amp*p+5*mot)*fl*br+noise*rnd()});}
  return out;}
for(const [name,base,amp] of [['light skin',[205,160,135],.6],['medium skin',[165,120,95],.45],['deep skin',[105,72,55],.3]]){
  let shown=0,within=0;
  for(let seed=1;seed<=6;seed++){const e=estimate(toneTrace({base,amp,seed,noise:1.2}));
    if(e.bpm!=null){shown++;if(Math.abs(e.bpm-72)<=5)within++;}}
  const ok=shown>=5&&within>=5;
  console.log(`v2.1 ${name}: shown ${shown}/6 within5 ${within}/6 ${ok?'PASS':'FAIL'}`); if(!ok)fail++;
}
{ // light flicker + measured motion artifact channel
  let within=0;
  for(let seed=1;seed<=6;seed++){const e=estimate(toneTrace({base:[165,120,95],amp:.5,seed,noise:1,flicker:.02,motionAmp:1}));
    if(e.bpm!=null&&Math.abs(e.bpm-72)<=5)within++;}
  console.log(`v2.1 flicker+motion-channel within5 ${within}/6 ${within>=5?'PASS':'FAIL'}`); if(within<5)fail++;
}
{ // multi-ROI: one ROI pure noise (hair/glare), two good -> consensus wins
  const good1=toneTrace({base:[165,120,95],amp:.5,seed:11});
  const good2=toneTrace({base:[170,125,98],amp:.5,seed:12});
  const rnd=rng(999); const bad=Array.from({length:900},(_,i)=>({t:i/30,r:60+8*rnd(),g:55+8*rnd(),b:50+8*rnd()}));
  const rc=estimateMultiRoi([bad,good1,good2],30,{},[0.2,0.9,0.9]);
  const ok=rc.estimate.bpm!=null&&Math.abs(rc.estimate.bpm-72)<=3;
  console.log(`v2.1 multi-ROI consensus=${rc.estimate.bpm} rois=${rc.roiBpms.join('/')} ${ok?'PASS':'FAIL'}`); if(!ok)fail++;
}
{ // 60s accuracy mode trace + breathing 12 multi-method
  const e=estimate(toneTrace({base:[165,120,95],amp:.4,secs:60,seed:21,noise:1.2,breath:12}));
  const ok=e.bpm!=null&&Math.abs(e.bpm-72)<=3&&e.breathing.ratePerMin!=null&&Math.abs(e.breathing.ratePerMin-12)<=2;
  console.log(`v2.1 60s bpm=${e.bpm} breathing=${e.breathing.ratePerMin} conf=${e.confidence} ${ok?'PASS':'FAIL'}`); if(!ok)fail++;
}
{
  const c=compareManual(74,72), g=guidanceFor({faceBrightness:60,backgroundBrightness:190,motion:.1,faceWidthFraction:.45});
  const ok=c&&c.pct<3&&/light/i.test(g);
  console.log(`v2.1 calibration pct=${c?.pct} guidance="${g}" ${ok?'PASS':'FAIL'}`); if(!ok)fail++;
}
// v2.3 stability helpers
{
  const k=new BpmKalman(); let v=k.update(72,90); v=k.update(73,90);
  const outlier=k.update(145,30); const moved=k.update(80,90);
  const ok=Math.abs(outlier-73)<=2&&moved>73&&moved<80;
  console.log(`v2.3 Kalman outlier=${outlier} tracked=${moved} ${ok?'PASS':'FAIL'}`); if(!ok)fail++;
  const interp=interpretResult(72,15,40);
  const hi=historyInsights([{at:new Date().toISOString(),bpm:72,conditions:90},
    {at:new Date(Date.now()-864e5).toISOString(),bpm:74,conditions:80},
    {at:new Date(Date.now()-2*864e5).toISOString(),bpm:76,conditions:70},
    {at:new Date(Date.now()-3*864e5).toISOString(),bpm:78,conditions:60}]);
  const advice=exposureAdvice({faceBrightness:80,backgroundBrightness:200});
  const ok2=/60–100/.test(interp.hr)&&hi.streakDays>=4&&hi.average===75&&/face the window/i.test(advice);
  console.log(`v2.3 interpretation/history streak=${hi.streakDays} avg=${hi.average} advice="${advice}" ${ok2?'PASS':'FAIL'}`); if(!ok2)fail++;
  // stress: repeated estimates must stay finite and bounded
  let finite=true; for(let seed=1;seed<=25;seed++){const e=estimate(realistic({seed,noise:2,amp:.3}));
    if(!isFinite(e.confidence)||e.confidence<0||e.confidence>100)finite=false;}
  console.log(`v2.3 stress 25 estimates finite=${finite} ${finite?'PASS':'FAIL'}`); if(!finite)fail++;
}
// --- v2.4: tilted + backlit + hair screenshot class ---
function frame({angDeg=0,bg=[245,240,225],skin=[165,120,95],hair=true}={}){
  const W=320,H=240,px=new Uint8ClampedArray(W*H*4),ang=angDeg*Math.PI/180;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=(y*W+x)*4;let[r,g,b]=bg;
    const dx=x-160,dy=y-125,u=dx*Math.cos(ang)+dy*Math.sin(ang),v=-dx*Math.sin(ang)+dy*Math.cos(ang);
    if((u/55)**2+(v/78)**2<1){if(hair&&v<-38){r=35;g=28;b=24}else{[r,g,b]=skin}}
    px[i]=r;px[i+1]=g;px[i+2]=b;px[i+3]=255;}
  return detectSkinFace(px,W,H);
}
for(const a of [-40,35,-25]){
  const f=frame({angDeg:a});
  const ok=f.found&&Math.abs(f.tiltDeg-Math.abs(a))<=6&&f.backgroundBrightness>f.faceBrightness*1.4
    &&f.cheekSkinFraction-f.foreheadSkinFraction>0.25&&f.rois.length===3;
  console.log(`v2.4 rotated ${a}deg: tilt=${f.tiltDeg} faceBr=${Math.round(f.faceBrightness)} bgBr=${Math.round(f.backgroundBrightness)} foreSkin=${f.foreheadSkinFraction.toFixed(2)} cheekSkin=${f.cheekSkinFraction.toFixed(2)} ${ok?'PASS':'FAIL'}`);
  if(!ok)fail++;
}
{ const up=frame({angDeg:0,bg:[150,152,155],hair:false});
  const ok=up.found&&up.tiltDeg<=5&&up.foreheadSkinFraction>0.8;
  console.log(`v2.4 upright clean: tilt=${up.tiltDeg} foreSkin=${up.foreheadSkinFraction.toFixed(2)} ${ok?'PASS':'FAIL'}`);
  if(!ok)fail++;
  const blank=detectSkinFace(new Uint8ClampedArray(320*240*4).fill(240),320,240);
  console.log(`v2.4 blank frame found=${blank.found} ${!blank.found?'PASS':'FAIL'}`);
  if(blank.found)fail++;
}
{ // diagnostics + guidance + conditions must name tilt/backlight/hair exactly
  const cap={faceBrightness:95,backgroundBrightness:235,headTiltDeg:40,foreheadSkinFraction:.3,
    cheekSkinFraction:.95,foreheadBrightness:60,cheekBrightness:120,trackerFailed:true,
    faceWidthFraction:.35,motion:.2,skinFraction:.6,fps:30,faceLostFraction:0};
  const d=diagnose({snrDb:-4,fullSnrDb:-6,peakRatio:4,agreement:20,posBpm:70,chromBpm:90,
    support:2,totalWindows:20,supportRatio:.1,chromSupport:1,dur:30},cap);
  const codes=d.map(x=>x.code);
  const g=guidanceFor(cap), cond=conditionsScore(cap);
  const ok=codes.includes('backlight')&&codes.includes('head-tilt')&&codes.includes('forehead-covered')
    &&codes.includes('tracker-failed')&&/behind you/i.test(g)&&cond.stars<=2;
  console.log(`v2.4 screenshot diagnostics: ${codes.join(' > ')} guidance="${g}" stars=${cond.stars} ${ok?'PASS':'FAIL'}`);
  if(!ok)fail++;
  const gTilt=guidanceFor({headTiltDeg:38,faceBrightness:150,backgroundBrightness:140});
  console.log(`v2.4 tilt guidance="${gTilt}" ${/Straighten your head/.test(gTilt)?'PASS':'FAIL'}`);
  if(!/Straighten your head/.test(gTilt))fail++;
}
{ // cheek-only provisional: forehead ROI is hair noise, cheeks carry pulse
  const cheek1=toneTrace({base:[165,120,95],amp:.35,seed:31,noise:2.2});
  const cheek2=toneTrace({base:[168,122,97],amp:.35,seed:32,noise:2.2});
  const rnd=rng(4242);const hair=Array.from({length:900},(_,i)=>({t:i/30,r:40+10*rnd(),g:34+10*rnd(),b:30+10*rnd()}));
  const rc=estimateMultiRoi([hair,cheek1,cheek2],30,
    {headTiltDeg:35,faceBrightness:95,backgroundBrightness:230,foreheadSkinFraction:.25,cheekSkinFraction:.9,trackerFailed:true},
    [0.05,0.9,0.9]);
  const ok=rc.estimate.bpm!=null&&Math.abs(rc.estimate.bpm-72)<=5;
  console.log(`v2.4 cheek provisional=${rc.estimate.bpm} quality=${rc.estimate.quality} rois=${rc.roiBpms.join('/')} ${ok?'PASS':'FAIL'}`);
  if(!ok)fail++;
}
console.log(fail?`FAILURES: ${fail}`:'V2.4 ALL PASS');
process.exit(fail?1:0);
