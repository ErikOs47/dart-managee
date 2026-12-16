// Kalibrierung des schnellen Modells (core/quicksim.js): Regression der Leg-Gewinnchance aus der vollen Wurfsimulation.
// Aufruf: node scripts/fit-quicksim.js  (Ergebnis in quicksim.js FIT/START eintragen; dort wird mit DILUTION 1,2 korrigiert; ~15 s)
import { Match } from '../src/core/match.js';
import { autoPlay } from '../src/core/sim.js';
import { createRng } from '../src/core/rng.js';
const K=['scoring','doubles','consistency','mental','stamina'];
const rng=createRng(123);
const rnd=()=>Object.fromEntries([...K.map(k=>[k,20+rng.next()*75]),['checkout',100]]);
const mk=(r)=>({id:'x',name:'x',ratings:r});
const lg=(p)=>{p=Math.min(0.995,Math.max(0.005,p));return Math.log(p/(1-p));};
const rows=[];
for(let i=0;i<70;i++){ const a=rnd(); let b=rnd(); // paare nah beieinander: b = a + rauschen, damit p nicht extrem
  for(const k of K) b[k]=Math.min(98,Math.max(10,a[k]+ (rng.next()-0.5)*50));
  let sw=0,sn=0,nw=0,nn=0; const N=260;
  for(let s=1;s<=N;s++){ const m=new Match({players:[mk(a),mk(b)],format:{setsToWin:1,legsToWinSet:7},seed:s*7919+i,firstThrower:0}); autoPlay(m);
    m.legResults.forEach((l,j)=>{ if(j%2===0){sn++; if(l.winner===0) sw++;} else {nn++; if(l.winner===0) nw++;} }); }
  const ys=lg(sw/sn), yn=lg(nw/nn);
  rows.push({d:K.map(k=>a[k]-b[k]), y:(ys+yn)/2, delta:(ys-yn)/2, mean:(K.reduce((t,k)=>t+a[k]+b[k],0)/(2*K.length))});
}
// OLS ohne Achsenabschnitt
const n=K.length; const A=Array.from({length:n},()=>Array(n).fill(0)); const B=Array(n).fill(0);
for(const r of rows){ for(let i=0;i<n;i++){ B[i]+=r.d[i]*r.y; for(let j=0;j<n;j++) A[i][j]+=r.d[i]*r.d[j]; } }
// gauss
for(let i=0;i<n;i++){ let p=i; for(let r=i+1;r<n;r++) if(Math.abs(A[r][i])>Math.abs(A[p][i])) p=r; [A[i],A[p]]=[A[p],A[i]]; [B[i],B[p]]=[B[p],B[i]];
  for(let r=i+1;r<n;r++){ const f=A[r][i]/A[i][i]; for(let c=i;c<n;c++) A[r][c]-=f*A[i][c]; B[r]-=f*B[i]; } }
const w=Array(n).fill(0); for(let i=n-1;i>=0;i--){ let s=B[i]; for(let j=i+1;j<n;j++) s-=A[i][j]*w[j]; w[i]=s/A[i][i]; }
console.log('Koeffizienten (logit je Punkt):',K.map((k,i)=>k+' '+w[i].toFixed(4)).join(' | '),' Summe',w.reduce((a,b)=>a+b,0).toFixed(4));
const pred=rows.map(r=>r.d.reduce((s,x,i)=>s+x*w[i],0)); const my=rows.reduce((s,r)=>s+r.y,0)/rows.length;
const ssr=rows.reduce((s,r,i)=>s+(r.y-pred[i])**2,0), sst=rows.reduce((s,r)=>s+(r.y-my)**2,0); console.log('R²',(1-ssr/sst).toFixed(3),'RMSE logit',Math.sqrt(ssr/rows.length).toFixed(3));
// delta ~ c*mean
let num=0,den=0; for(const r of rows){num+=r.delta*r.mean; den+=r.mean*r.mean;} console.log('delta ≈',(num/den).toFixed(5),'* mittleres Niveau');
