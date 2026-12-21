import { estimate } from '../dist/rppg.js';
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
// pure noise: mostly blank (low-confidence false shows must stay rare)
let noiseShown=0;
for(let seed=1;seed<=40;seed++){const rnd=rng(seed*104729);
  const x=Array.from({length:900},(_,i)=>({t:i/30,r:170+3*rnd(),g:125+3*rnd(),b:100+3*rnd()}));
  if(estimate(x).bpm!=null)noiseShown++;}
console.log(`pure noise shown ${noiseShown}/40 ${noiseShown<=4?'PASS':'FAIL'}`);
if(noiseShown>4)fail++;
console.log(fail?`${fail} TOTAL FAILURES`:'ALL PASS (incl. regression)');
process.exit(fail?1:0);
