/* ---------------- Football answer keys: grading trivia prompts against built-in data ---------------- */
const FBIDX={};let FBKN=null,FBL='';
function fbNorm(s){return String(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/&/g,' and ').replace(/[^a-z0-9 ]+/g,' ').replace(/\b(jr|sr|ii|iii|iv|the|university|univ|of|bowl)\b/g,' ').replace(/\s+/g,' ').trim()}
function fbBuild(ids,person){const map=new Map(),last=new Map(),first=new Map();ids.forEach(i=>{const e=FB.ents[i];[e[0],...e[2]].forEach(x=>{const n=fbNorm(x);if(n&&!map.has(n))map.set(n,i)});if(person){const w=fbNorm(e[0]).split(' ');const l=w[w.length-1],f=w[0];if(!last.has(l))last.set(l,[]);last.get(l).push(i);if(!first.has(f))first.set(f,[]);first.get(f).push(i)}});return {map,last,first,person}}
function fbIdx(cat){const k=FB.keys[cat];if(!k)return null;if(!FBIDX[cat])FBIDX[cat]=fbBuild(k.ids,k.t==='p');return FBIDX[cat]}
function fbKnown(){if(!FBKN)FBKN=fbBuild(FB.ents.map((_,i)=>i),true);return FBKN}
function fbLim(n){return n.length<=4?0:n.length<=7?1:n.length<=12?2:3}
function fbFind(ix,ans){
 const n=fbNorm(ans);if(!n)return null;
 if(ix.map.has(n))return ix.map.get(n);
 const one=n.indexOf(' ')<0;
 if(ix.person&&one){const l=ix.last.get(n);if(l&&new Set(l).size===1)return l[0];const f=ix.first.get(n);if(f&&new Set(f).size===1&&n.length>=4)return f[0]}
 const lim=fbLim(n);if(lim){let best=null,bd=99,tie=false;for(const [k,i] of ix.map){if(Math.abs(k.length-n.length)>lim)continue;const d=lev(n,k);if(d<=lim){if(d<bd){bd=d;best=i;tie=false}else if(d===bd&&i!==best)tie=true}}if(best!==null&&!tie)return best}
 if(ix.person&&one&&lim){let c=[];for(const [l,arr] of ix.last){if(Math.abs(l.length-n.length)<=lim&&lev(n,l)<=lim)c.push(...arr)}c=[...new Set(c)];if(c.length===1)return c[0]}
 return null}
const FBM=new Map();function fbMatch(cat,ans){const ck=cat+'\u0001'+ans;if(FBM.has(ck))return FBM.get(ck);const r=fbMatch0(cat,ans);if(FBM.size>5000)FBM.clear();FBM.set(ck,r);return r} // remember results: lookups in big lists take a few ms
function fbMatch0(cat,ans){const ix=fbIdx(cat);if(!ix)return null;const i=fbFind(ix,ans);if(i!=null)return {hit:FB.ents[i],hitId:i};const kinds=new Set(FB.keys[cat].ids.map(j=>FB.ents[j][3]));if(!FBIDX['~'+cat])FBIDX['~'+cat]=fbBuild(FB.ents.map((_,j)=>j).filter(j=>kinds.has(FB.ents[j][3])),true);let k=fbFind(FBIDX['~'+cat],ans);if(k==null)k=fbFind(fbKnown(),ans);return {hit:null,known:k!=null?FB.ents[k]:null,knownId:k}}
function fbWordsOK(name,L){L=L.toLowerCase();return fbNorm(name).split(' ').some(w=>w.charAt(0)===L)}
function fbLetterOK(cat,ans,m,L){const k=FB.keys[cat];if(k.t==='p')return fbWordsOK(ans,L)||(m&&m.hit?fbWordsOK(m.hit[0],L):false);return firstLetter(ans)===L}
function fbOpts(cat,L,known){const k=FB.keys[cat];if(!k)return [];return (known&&k.f?k.f:k.ids).map(i=>FB.ents[i]).filter(e=>k.t==='p'?fbWordsOK(e[0],L):(firstLetter(e[0])===L||e[2].some(a=>a.length>=4&&firstLetter(a)===L)))}
function fbCount(cat,L){return fbOpts(cat,L,true).length} // well-known answers only
function fbWrong(k,e){if(k.a)return true;if(k.pg&&e[3]==='player'&&!k.pg.includes(String(e[1]).split(' ')[0]))return true;if(k.pos&&e[3]==='player'&&!String(e[1]).startsWith(k.pos+' '))return true;if(k.cl&&Array.isArray(e[4]))return !e[4].includes(k.cl);if(k.tm){const m=String(e[1]).split('NFL: ')[1];if(m){const ts=m.split(', ');return !k.tm.some(t=>ts.includes(t))}}return false} // a known player whose teams we know, none of them matching
function fbTitle(x){return String(x).replace(/\b[a-z]/g,ch=>ch.toUpperCase())}
function fbPicks(cat,L){const k=FB.keys[cat];const o=fbOpts(cat,L,true);return (o.length?o:fbOpts(cat,L)).slice(0,4).map(e=>(FB.keys[cat].t==='p'||firstLetter(e[0])===L)?e[0]:fbTitle(e[2].find(a=>a.length>=4&&firstLetter(a)===L)||e[0]))}
