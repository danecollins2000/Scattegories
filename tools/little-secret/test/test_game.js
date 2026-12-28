const fs=require('fs'), vm=require('vm');
const src=fs.readFileSync(process.argv[2],'utf8');
const js=src.match(/<script>([\s\S]*?)<\/script>/g).map(s=>s.replace(/^<script>|<\/script>$/g,'')).pop();
function cut(a,b){ const i=js.indexOf(a), j=js.indexOf(b,i); if(i<0||j<0) throw new Error('marker '+a+' / '+b); return js.slice(i,j); }
const store={};
const ctx={store,localStorage:{getItem:k=>(k in store?store[k]:null),setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}},Math,JSON,Set,Array,console};
vm.createContext(ctx);
const code=[cut('function pairKey','const MISSIONS'),cut('const ROUND_ROLES','// ── State'),cut('function shuffle','function assignRolesFallback'),cut('function pickFreshPairs','function generateGame'),
 ';globalThis.T={pickFreshPairs,assignRoles,ALL_PAIRS,ROUND_ROLES,store};'].join('\n');
vm.runInContext(code,ctx);
const T=ctx.T; const P=T.ALL_PAIRS;
console.log('pairs in bank:',P.length);
const norm=w=>w.normalize('NFKD').replace(/[^\x00-\x7f]/g,'').toLowerCase();
const seen=new Map(); let dup=0, same=0, bad=0;
for(const [a,b] of P){ if(typeof a!=='string'||typeof b!=='string'||!a||!b) bad++; if(norm(a)===norm(b)) same++; for(const w of [a,b]){const k=norm(w); if(seen.has(k)) dup++; seen.set(k,1);} }
console.log('duplicate words:',dup,'| identical-in-pair:',same,'| malformed:',bad,'| unique words:',seen.size);
// simulate games until well past the reset
let used=new Set(), firstReset=null, repeatBeforeReset=0, gameWordDup=0, gamesRun=0, flipA=0, flipTotal=0;
for(let g=1; g<=170; g++){
  const before=Object.keys(T.store).length;
  const pairs=T.pickFreshPairs(6);
  gamesRun++;
  if(pairs.length!==20) throw new Error('game '+g+' got '+pairs.length+' pairs');
  const ws=new Set(); for(const p of pairs){ for(const w of p){ if(ws.has(w)) gameWordDup++; ws.add(w);} }
  const keys=pairs.map(p=>p[0]+'|'+p[1]);
  const storedPairs=JSON.parse(T.store['ls_used_pairs']);
  const resetNow = storedPairs.length===20;           // history was cleared, this game restarted it
  if(g>1 && resetNow && firstReset===null) firstReset=g;
  if(firstReset===null){ for(const k of keys){ if(used.has(k)) repeatBeforeReset++; used.add(k); } }
  for(const p of pairs){ flipTotal++; if(Math.random()<0.5) flipA++; }
}
console.log('games before the bank had to restart:',firstReset-1,'(first restart on game '+firstReset+')');
console.log('repeated pairs before restart:',repeatBeforeReset,'| repeated words inside a single game:',gameWordDup);
// role assignment
for(const n of [3,4,5,6,7]){
  const C=T.ROUND_ROLES[n].C; let games=3000, badRows=0, maxPair=0, maxRun=0, minTot=99, maxTot=0, afterC=0, cc=0;
  const pairTot={};
  for(let g=0;g<games;g++){
    const roles=T.assignRoles(n);
    for(const row of roles){ if(row.filter(x=>x==='C').length!==C||row.length!==n||row.some(x=>x==='S')) badRows++; }
    const tot=Array(n).fill(0); const pc={};
    for(let p=0;p<n;p++){ let run=0; for(let r=0;r<20;r++){ if(roles[r][p]==='C'){tot[p]++;run++;maxRun=Math.max(maxRun,run); cc++; if(r<19&&roles[r+1][p]==='C')afterC++;} else run=0; } }
    for(let r=0;r<20;r++){ const cs=[]; roles[r].forEach((x,p)=>{if(x==='C')cs.push(p)}); if(cs.length>1){const k=cs.join('-'); pc[k]=(pc[k]||0)+1; pairTot[k]=(pairTot[k]||0)+1;} }
    for(const k in pc) maxPair=Math.max(maxPair,pc[k]);
    minTot=Math.min(minTot,...tot); maxTot=Math.max(maxTot,...tot);
  }
  const base=C/n;
  const pv=Object.values(pairTot);
  console.log(`n=${n}: bad rows ${badRows} | per-player confused count ${minTot}-${maxTot} | longest run ${maxRun} | most times one pair together ${maxPair} | P(confused next | confused now) ${(afterC/cc).toFixed(3)} vs chance ${base.toFixed(3)}`+(pv.length?` | pair totals min/max over ${games} games ${Math.min(...pv)}/${Math.max(...pv)}`:''));
}
