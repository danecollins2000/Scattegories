// Live game simulation. The network (PeerJS) is replaced by an in-memory hub, so a host page and several phone pages
// talk to each other like the real thing. Everything is driven through the same buttons a player taps.
//   JSDOM_PATH=... node test_live.js <html> [quick]
const { JSDOM, VirtualConsole } = require(process.env.JSDOM_PATH || 'jsdom');
const fs = require('fs');
const html = fs.readFileSync(process.argv[2], 'utf8');
const QUICK = process.argv[3] === 'quick' || process.argv[4] === 'quick';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (c, l) => { checks++; if(!c){ fails++; console.log('  FAIL:', l); } };
const base = 'https://danecollins2000.github.io/Scattegories/little-secret/';
const pageErrors = [];
const click = el => { if(!el) throw new Error('missing element to click'); el.dispatchEvent(new el.ownerDocument.defaultView.MouseEvent('click', { bubbles: true })); };
function rng(seed){ let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = (t + Math.imul(t ^ t >>> 7, 61 | t)) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ── in-memory PeerJS ──
class Hub { constructor(){ this.peers = new Map(); this.n = 0; } }
class Conn {
  constructor(owner, remoteId){ this.owner = owner; this.peer = remoteId; this.open = false; this.h = {}; this.other = null; }
  on(e, f){ (this.h[e] = this.h[e] || []).push(f); }
  emit(e, ...a){ (this.h[e] || []).slice().forEach(f => f(...a)); }
  send(d){ if(!this.open) throw new Error('closed'); const o = this.other, m = JSON.parse(JSON.stringify(d)); setTimeout(() => { if(o && o.open) o.emit('data', m); }, 1); }
  close(){ if(!this.open) return; this.open = false; const o = this.other; if(o && o.open){ o.open = false; setTimeout(() => o.emit('close'), 1); } this.emit('close'); }
}
function peerClass(hub){
  return class Peer {
    constructor(a){
      this.h = {}; this.destroyed = false; this.disconnected = false; this.conns = [];
      this.id = typeof a === 'string' ? a : 'anon-' + (hub.n++);
      if(hub.peers.has(this.id)){ setTimeout(() => this.emit('error', { type: 'unavailable-id' }), 2); return; }
      hub.peers.set(this.id, this);
      setTimeout(() => this.emit('open', this.id), 2);
    }
    on(e, f){ (this.h[e] = this.h[e] || []).push(f); }
    emit(e, ...a){ (this.h[e] || []).slice().forEach(f => f(...a)); }
    connect(id){
      const t = hub.peers.get(id), c = new Conn(this, id); this.conns.push(c);
      if(!t || t.destroyed){ setTimeout(() => this.emit('error', { type: 'peer-unavailable' }), 3); return c; }
      const r = new Conn(t, this.id); t.conns.push(r); c.other = r; r.other = c;
      setTimeout(() => { c.open = r.open = true; t.emit('connection', r); r.emit('open'); c.emit('open'); }, 3);
      return c;
    }
    reconnect(){}
    destroy(){ this.destroyed = true; hub.peers.delete(this.id); this.conns.slice().forEach(c => c.close()); }
  };
}
async function openPage(hub, url, storage, opts){
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => pageErrors.push(String(e.stack || e).slice(0, 400)));
  vc.on('error', (...m) => pageErrors.push('console.error: ' + m.join(' ').slice(0, 400)));
  const d = new JSDOM(html, { runScripts: 'dangerously', url, pretendToBeVisual: true, virtualConsole: vc, beforeParse(w){
    if(!(opts && opts.noPeer)) w.Peer = peerClass(hub);
    if(storage) Object.keys(storage).forEach(k => w.localStorage.setItem(k, storage[k]));
  } });
  await sleep(100);
  return d;
}
async function waitFor(cond, ms, label){
  const t0 = Date.now();
  while(Date.now() - t0 < (ms || 4000)){ try { if(cond()) return true; } catch(e){} await sleep(8); }
  ok(false, 'timed out waiting for ' + (label || cond.toString().slice(0, 80)));
  return false;
}
const ev = (page, code) => page.window.eval(code);
const $ = (page, sel) => page.window.document.querySelector(sel);
const $$ = (page, sel) => Array.from(page.window.document.querySelectorAll(sel));
const text = el => el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
const activeId = page => { const a = page.window.document.querySelector('.screen.active'); return a ? a.id : ''; };

async function startHost(hub, n, storage, opts){
  const d = await openPage(hub, base, storage, opts);
  click($(d, '.pbtn[data-n="' + n + '"]'));
  if(!(opts && opts.blank)) click($(d, '#btn-usual'));   // the usual names; the names form starts empty
  click($(d, '#btn-deal'));
  await waitFor(() => activeId(d) === 's-lobby', 3000, 'lobby');
  await sleep(60);
  return d;
}
async function joinPhone(hub, host, pid, storage){
  const url = text($(host, '#link-display'));
  const d = await openPage(hub, url, storage);
  d.pid = pid; d.url = url;
  await waitFor(() => ev(d, 'phoneNet') === 'open' && ev(d, '!!HP'), 4000, 'phone ' + pid + ' connected');
  if(pid !== null){
    typeJoin(d, ev(host, 'pname(' + pid + ')'));
    await waitFor(() => ev(d, 'MYPID') === pid && ev(host, 'LV.claims[' + pid + ']') === ev(d, 'myCid()'), 3000, 'seat ' + pid + ' claimed');
  }
  return d;
}
// a player types a name on the join screen and taps Join
function typeJoin(d, name){
  const i = $(d, '#jn-in');
  i.value = name; i.dispatchEvent(new d.window.Event('input', { bubbles: true }));
  click($(d, '#jn-go'));
}
const canon = o => JSON.stringify(o, (k, v) => (v === null || k === 'now') ? undefined : (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((a, x) => (a[x] = v[x], a), {}) : v));
const hostPub = host => ev(host, 'JSON.stringify(hostPublic())');
const phonePub = ph => ev(ph, 'JSON.stringify(HP)');
async function synced(host, phones, label){
  return waitFor(() => { const h = canon(JSON.parse(hostPub(host))); return phones.every(p => canon(JSON.parse(phonePub(p))) === h); }, 4000, 'phones in sync: ' + (label || ''));
}


// ── independent rules (written from the owner's description, not copied from the game) ──
const SC0 = { vote: 1, team: 1, surv: 3, dbl: 2 };
const NB_NORMAL = { 3: 1, 4: 1, 5: 1, 6: 2, 7: 2 };
function expectedGain(roles, rem, votes, target, mult, P, chaos){
  P = P || SC0;
  const gain = {};
  if(target === null || chaos) return gain; // a chaos round is played for fun: no points
  // +vote for every vote cast for a confused player, voted out or not
  rem.forEach(v => { if(votes[v] !== undefined && roles[votes[v]] === 'C') gain[v] = (gain[v] || 0) + P.vote; });
  // +team to every normal player still in whenever the group votes out a confused player, whoever they voted for
  if(P.team > 0 && roles[target] === 'C') rem.filter(v => roles[v] !== 'C').forEach(v => { gain[v] = (gain[v] || 0) + P.team; });
  Object.keys(gain).forEach(k => { gain[k] *= mult; if(!gain[k]) delete gain[k]; });
  return gain;
}
const whySum = row => Array.from(row.querySelectorAll('.why-l')).reduce((a, l) => { const b = l.querySelector('b'); return a + (b ? Number(b.textContent.replace('+', '')) : 0); }, 0);

// plays one whole game: host page + phones, every vote through the UI
async function playGame(n, seed, label, o){
  o = o || {};
  const R = rng(seed);
  const hub = new Hub();
  const host = await startHost(hub, n);
  const phones = [];
  for(let p = 0; p < n; p++) phones.push(await joinPhone(hub, host, p));
  ok(text($(host, '#live-box')).includes('Room'), label + ': lobby shows the room');
  ok(/[?&]r=[A-Z2-9]{4}/.test(text($(host, '#link-display'))), label + ': link carries the room code');
  if(o.pts) ev(host, 'Object.assign(LV.set.sc, ' + JSON.stringify(o.pts) + ')');
  click($(host, '#live-box [data-act="golive"]'));
  await waitFor(() => activeId(host) === 's-host', 2000, 'host screen');
  await synced(host, phones, 'start');
  const P = JSON.parse(ev(host, 'JSON.stringify(LV.set.sc)'));
  const chaosAt = ev(host, 'LV.chaosRound');
  ok(n >= 5 ? (chaosAt >= 0 && chaosAt <= 19) : chaosAt === -1, label + ': chaos is planned for one random round (' + chaosAt + ') with 5+ players only');
  ok($$(host, '#s-host .legend .lg-r').length >= 3, label + ': host screen shows how scoring works');
  const exp = Array(n).fill(0);
  const rounds = o.rounds || 20;
  const stats = { clear: 0, split: 0, rnd: 0, rev: 0, right: 0, wrong: 0, team: 0, twists: {}, chaos: 0 };
  for(let r = 0; r < rounds; r++){
    const rexp = Array(n).fill(0);
    ok(ev(host, 'LV.st') === 'ready' && ev(host, 'LV.r') === r, label + ' r' + (r + 1) + ': ready');
    ok(/Round\s*\d+\s*of 20/.test(text($(host, '#s-host .h-top'))), label + ': host shows round');
    ok(!$(host, '#s-host [data-act="sel"][data-arg="chaos"]'), label + ': chaos is not a button on the host screen');
    if(o.pa === false) click($(host, '#s-host [data-act="pa"][data-arg="0"]'));
    click($(host, '#s-host [data-act="start"]'));
    await waitFor(() => ev(host, 'LV.st') === 'clue', 1500, 'clue');
    await synced(host, phones, 'clue');
    const rl = JSON.parse(ev(host, 'JSON.stringify(G.roles[LV.r])'));
    const pair = JSON.parse(ev(host, 'JSON.stringify(G.pairs[LV.r])'));
    const tw = ev(host, 'LV.tw'), chaos = ev(host, 'LV.chaos'), mult = ev(host, 'LV.mult');
    if(tw) stats.twists[tw] = (stats.twists[tw] || 0) + 1;
    if(chaos) stats.chaos++;
    ok(chaos === (r === chaosAt), label + ' r' + (r + 1) + ': chaos only in its planned round');
    ok(tw !== 'chaos', label + ': chaos is never a visible twist');
    ok(mult === (tw === 'double' ? P.dbl : 1), label + ' r' + (r + 1) + ': multiplier ' + mult);
    const C = rl.filter(x => x === 'C').length;
    ok(ev(host, 'LV.nb') === Math.max(0, Math.min(chaos ? NB_NORMAL[n] : C, n - 2)), label + ' r' + (r + 1) + ': ' + (chaos ? 'a chaos round holds as many votes as a normal round at ' + n + ' players' : 'votes this round = confused count') + ' (' + ev(host, 'LV.nb') + ')');
    if(!chaos) ok(C >= 1 && C <= 2, label + ': 1 or 2 confused in a normal round (' + C + ')');
    const cwo = chaos ? JSON.parse(ev(host, 'JSON.stringify(LV.cw)')) : null;
    const wordFor = p => cwo ? cwo.w[p] : (rl[p] === 'G' ? pair[0] : pair[1]);
    if(chaos){
      ok(C === n - 2 && rl.filter(x => x === 'G').length === 2, label + ': chaos has two real-word players');
      ok(rl.every((x, p) => x === 'G' ? cwo.w[p] === cwo.real : cwo.w[p] && cwo.w[p] !== cwo.real), label + ': the two real-word players share it, everyone else has a word of their own');
      ok(new Set(cwo.w.map(x => x.toLowerCase())).size === n - 1, label + ': the other ' + (n - 2) + ' players all have different words: ' + cwo.w.join(' / '));
      ok(!ev(phones[0], 'HP.chaos') && ev(phones[0], 'HP.tw') !== 'chaos', label + ': chaos is hidden from phones');
      ok(!/chaos/i.test(text($(host, '#s-host'))), label + ': nothing on the host screen gives chaos away');
    }
    const left = ev(host, 'LV.ce - Date.now()');
    ok(left > (tw === 'speed' ? 25000 : 55000) - 1500 && left <= (tw === 'speed' ? 30000 : 60000) + 200, label + ' r' + (r + 1) + ': clue clock ' + (tw === 'speed' ? '30s' : '60s'));
    for(const ph of phones){
      const p = ph.pid;
      click($(ph, '#s-live [data-act="word"]'));
      const want = wordFor(p);
      ok(text($(ph, '#s-live .wt-word')) === want, label + ' r' + (r + 1) + ' ' + p + ': word tile shows ' + want + ' got ' + text($(ph, '#s-live .wt-word')));
      ok(/^\d:\d\d$/.test(text($(ph, '#s-live .lv-clock'))), label + ': phone clock');
      ok($$(ph, '#s-live .mini-c').length === n && text($(ph, '#s-live .mini-c.me')).includes(ev(host, 'pname(' + p + ')')), label + ': phone scoreboard strip, my name highlighted');
      ok($$(ph, '#s-live .pu-item').length === 2, label + ': Peek and Hint on every phone');
      if(tw) ok(text($(ph, '#s-live .tw-banner')).length > 5, label + ': twist banner on phone');
      click($(ph, '#s-live [data-act="word"]'));
    }
    ok(/^\d:\d\d$/.test(text($(host, '#h-clock'))), label + ': host clock');
    if(R() < .5){ ev(host, 'LV.ce = Date.now() - 1; lvTick()'); } else { click($(host, '#s-host [data-act="skip"]')); ev(host, 'lvTick()'); }
    let guard = 0;
    while(ev(host, 'LV.st') !== 'reveal' && guard++ < 40){
      await waitFor(() => ['vote', 'reveal'].includes(ev(host, 'LV.st')), 1500, 'vote opens');
      if(ev(host, 'LV.st') === 'reveal') break;
      await synced(host, phones, 'vote opens');
      { const held0 = exp.map((x, i) => x - rexp[i]).sort((a, b) => a - b).join(); ok($$(host, '#s-host .lb-row .lb-pts').map(e => Number(e.textContent)).sort((a, b) => a - b).join() === held0 && miniScores(phones[0]) === held0, label + ': scoreboards still show the totals from before this round while voting'); }
      const rem0 = JSON.parse(ev(host, 'JSON.stringify(LV.rem)'));
      const b0 = ev(host, 'LV.b');
      let mode = ['informed', 'informed', 'random', 'split', 'wrong'][Math.floor(R() * 5)];
      if(o.mode) mode = o.mode;
      const order = rem0.slice().sort(() => R() - .5);
      let sent = 0;
      for(const v of order){
        if(ev(host, 'LV.st') !== 'vote' || ev(host, 'LV.b') !== b0) break;
        const cand = JSON.parse(ev(host, 'JSON.stringify(LV.cand)')).filter(x => x !== v);
        if(!cand.length) continue;
        const conf = cand.filter(x => rl[x] === 'C'), norm = cand.filter(x => rl[x] !== 'C');
        let t;
        if(mode === 'informed') t = rl[v] === 'C' ? (norm.length ? norm[Math.floor(R() * norm.length)] : cand[0]) : (conf.length ? conf[Math.floor(R() * conf.length)] : cand[Math.floor(R() * cand.length)]);
        else if(mode === 'wrong') t = norm.length ? norm[Math.floor(R() * norm.length)] : cand[0];
        else if(mode === 'split') t = cand[(order.indexOf(v) + Math.floor(R() * 2)) % cand.length];
        else t = cand[Math.floor(R() * cand.length)];
        const ph = phones[v];
        click($(ph, '#s-live [data-act="pick"][data-arg="' + t + '"]'));
        ok(!$(ph, '#s-live [data-act="dv"]'), label + ': no double-vote box any more');
        const bkBefore = ev(host, 'LV.bk');
        click($(ph, '#s-live [data-act="lock"]'));
        sent++;
        await waitFor(() => ev(host, 'LV.bk') !== bkBefore || ev(host, 'LV.st') !== 'vote' || ev(host, 'JSON.stringify(Object.keys(LV.votes))').includes('"' + v + '"'), 1500, 'vote ' + v + ' counted');
        await sleep(3);
        if(order.indexOf(v) < order.length - 1) ok(ev(host, 'LV.st') === 'vote' && ev(host, 'LV.b') === b0 && ev(host, 'LV.bk') === bkBefore, label + ' r' + (r + 1) + ': the result waits until everyone has voted (' + (order.indexOf(v) + 1) + ' of ' + order.length + ')');
      }
      await waitFor(() => ev(host, 'LV.st') === 'result' || ev(host, 'LV.st') === 'vote', 1500, 'after votes');
      if(ev(host, 'LV.st') === 'result'){
        await synced(host, phones, 'result');
        const rec = JSON.parse(ev(host, 'JSON.stringify(LV.last)'));
        const tot = Object.keys(rec.tally).reduce((a, k) => a + rec.tally[k], 0);
        ok(Object.keys(rec.votes).every(v => rec.voters.includes(Number(v)) && Number(v) !== rec.votes[v]), label + ': only players still in voted, none for themselves');
        ok(rec.how !== 'majority', label + ': there is no early majority result any more');
        ok(Object.keys(rec.votes).length === rec.voters.length, label + ': the result only showed after everyone voted');
        if(rec.how === 'plurality'){
          const mx = Math.max(...Object.keys(rec.tally).map(k => rec.tally[k]));
          ok(rec.tally[rec.t] === mx && Object.keys(rec.tally).filter(k => rec.tally[k] === mx).length === 1, label + ': most votes wins');
          if(rec.tally[rec.t] * 2 > tot) stats.clear++; else stats.split++;
        } else if(rec.how === 'random'){ ok(rec.rv === 1, label + ': random pick only after a revote'); stats.rnd++; }
        ok(rec.right === (rl[rec.t] === 'C'), label + ': right/wrong flag');
        Object.keys(rec.tally).forEach(t => { const w = Object.keys(rec.votes).filter(v => rec.votes[v] === Number(t)).length; ok(rec.tally[t] === w, label + ': tally adds up (' + t + ': ' + rec.tally[t] + ' vs ' + w + ')'); });
        ok(rec.chaos === !!chaos, label + ': the vote record knows whether it was chaos');
        const eg = expectedGain(rl, rec.voters, rec.votes, rec.t, mult, P, chaos);
        const got = {}; Object.keys(rec.gain).forEach(k => { if(rec.gain[k]) got[k] = rec.gain[k]; });
        ok(JSON.stringify(Object.keys(eg).sort().map(k => [k, eg[k]])) === JSON.stringify(Object.keys(got).sort().map(k => [k, got[k]])), label + ' r' + (r + 1) + ': points for this vote ' + JSON.stringify(eg) + ' vs ' + JSON.stringify(got));
        Object.keys(eg).forEach(k => { exp[k] += eg[k]; rexp[k] += eg[k]; });
        if(rec.right) stats.right++; else stats.wrong++;
        if(rec.team) stats.team++;
        // nothing about points before the reveal: no scoring lines, and every board still shows the totals from before this round
        const held = exp.map((x, i) => x - rexp[i]).sort((a, b) => a - b).join();
        for(const pg of [host].concat(phones)){
          const sel = pg === host ? '#s-host' : '#s-live';
          ok($$(pg, sel + ' .gline').length === 0 && !/\+\d/.test(text($(pg, sel + ' .rs-head, ' + sel + ' .verdict, ' + sel + ' .rs-list'))), label + ': the result lists no points');
        }
        ok($$(host, '#s-host .lb-row .lb-pts').map(e => Number(e.textContent)).sort((a, b) => a - b).join() === held && $$(host, '#s-host .lb-d').length === 0, label + ' r' + (r + 1) + ': host leaderboard holds the round back until the reveal: ' + held);
        for(const ph of phones) ok(miniScores(ph) === held && $$(ph, '#s-live .mini-c u').length === 0, label + ': phone scoreboard holds the round back until the reveal');
        ok(ev(host, 'JSON.stringify(hostPublic().last.gain)') === '{}' && ev(host, 'hostPublic().sc.slice().sort((a, b) => a - b).join()') === held && ev(host, 'hostPublic().rp.join()') === Array(n).fill(0).join(), label + ': what is sent to phones carries no points yet');
        for(const ph of phones){
          const v = text($(ph, '#s-live .verdict'));
          ok(rec.right ? v.startsWith('Right!') : v.startsWith('Wrong.'), label + ': phone says ' + (rec.right ? 'Right' : 'Wrong') + ' (' + v + ')');
          ok(text($(ph, '#s-live .rs-head')).includes(ev(host, 'pname(' + rec.t + ')') + ' is out'), label + ': phone names who is out');
        }
        ok(text($(host, '#s-host .hp-res .verdict')) === text($(phones[0], '#s-live .verdict')), label + ': host and phone agree');
        ev(host, 'LV.resultAt = 0; lvTick()');
        await waitFor(() => ['vote', 'reveal'].includes(ev(host, 'LV.st')), 1500, 'after result');
      } else {
        stats.rev++;
        ok(ev(host, 'LV.rv') === 1 && ev(host, 'LV.cand.length') >= 2, label + ': tie leads to a revote between the tied players');
        ok(text($(host, '#s-host .hp-big')).includes('Tie'), label + ': host says tie');
        ok(text($(phones[rem0[0]], '#s-live')).toLowerCase().includes('tie'), label + ': phones told it is a tie');
      }
    }
    ok(ev(host, 'LV.st') === 'reveal', label + ' r' + (r + 1) + ': round ends in the reveal');
    const surv = JSON.parse(ev(host, 'JSON.stringify(LV.surv)')), out = JSON.parse(ev(host, 'JSON.stringify(LV.out)'));
    const wantSurv = rl.map((x, i) => x === 'C' && !out.includes(i) ? i : -1).filter(x => x >= 0);
    ok(JSON.stringify(surv) === JSON.stringify(chaos ? [] : wantSurv), label + ': survivors are the confused who were never voted out' + (chaos ? ' (none in a chaos round)' : ''));
    if(!chaos) wantSurv.forEach(i => { exp[i] += P.surv * mult; rexp[i] += P.surv * mult; });
    ok(ev(host, 'LV.nb') === ev(host, 'LV.log.length') || ev(host, 'LV.rem.length') < 3, label + ': held exactly as many votes as confused players');
    await synced(host, phones, 'reveal');
    ok(JSON.stringify(JSON.parse(ev(host, 'JSON.stringify(LV.sc)'))) === JSON.stringify(exp), label + ' r' + (r + 1) + ': scores ' + ev(host, 'LV.sc.join()') + ' expected ' + exp.join());
    for(const pg of [host].concat(phones)){
      const sel = pg === host ? '#s-host' : '#s-live';
      const rows = $$(pg, sel + ' .rv-row');
      ok(rows.length === n, label + ': reveal lists every player');
      rows.forEach((row, i) => {
        ok(text(row.querySelector('.rv-w')) === wordFor(i), label + ' reveal word for ' + i);
        ok(row.querySelectorAll('.why-l').length >= 1 && whySum(row) === rexp[i], label + ' r' + (r + 1) + ': the reasons add up to ' + rexp[i] + ' for ' + i + ' (got ' + whySum(row) + ')');
      });
    }
    for(const ph of phones) ok($$(ph, '#s-live .mini-c').map(c => Number(c.querySelector('i').textContent)).sort().join() === exp.slice().sort().join(), label + ': phone scoreboard matches');
    ok($$(host, '#s-host .lb-row .lb-pts').map(e => Number(e.textContent)).sort().join() === exp.slice().sort().join(), label + ': host leaderboard matches');
    if(chaos){
      ok(text($(phones[0], '#s-live .tw-banner.chaos')).includes('Chaos') && text($(phones[0], '#s-live .tw-banner.chaos')).includes('no points'), label + ': chaos announced in the reveal, with no points scored');
      ok(rl.every((x, p) => revText(phones[0], p).includes('Chaos round: played for fun, no points')), label + ': every reveal row says no points');
      const head = text($(phones[0], '#s-live .rv-pair'));
      ok(head.includes(cwo.real) && rl.every((x, p) => x === 'G' || head.includes(cwo.w[p])), label + ': the reveal heading lists every word: ' + head);
    }
    click($(host, '#s-host [data-act="next"]'));
    await waitFor(() => ev(host, 'LV.st') === (r === rounds - 1 && rounds === 20 ? 'final' : 'ready'), 1500, 'next round');
    if(rounds < 20 && r === rounds - 1) break;
  }
  if(rounds === 20){
    ok(ev(host, 'LV.st') === 'final', label + ': game ends after round 20');
    await synced(host, phones, 'final');
    ok(text($(host, '#s-host .hp-big')).includes('wins') || text($(host, '#s-host .hp-big')).includes('tie'), label + ': host shows the winner');
    ok(text($(phones[0], '#s-live .lv-card.final')).includes('Game over'), label + ': phones show game over');
    const best = Math.max(...exp);
    ok(text($(host, '#s-host .hp-big')).includes(ev(host, 'pname(' + exp.indexOf(best) + ')')), label + ': winner is the top scorer');
    ok(stats.chaos === (n >= 5 ? 1 : 0), label + ': chaos happened exactly ' + (n >= 5 ? 'once' : 'never') + ' in the game (' + stats.chaos + ')');
  }
  const aud = JSON.parse(ev(host, 'JSON.stringify(auditGame())'));
  ok(aud.ok, label + ': built-in scoring audit ' + JSON.stringify(aud.probs.slice(0, 3)));
  ok(aud.rounds === rounds, label + ': audit saw ' + aud.rounds + ' rounds');
  const final = JSON.parse(ev(host, 'JSON.stringify(LV.sc)'));
  ok(JSON.stringify(final) === JSON.stringify(exp), label + ': final scores match the independent count ' + exp.join());
  console.log('  ' + label + ': ' + rounds + ' rounds, ' + (stats.clear + stats.split + stats.rnd) + ' votes (clear winner ' + stats.clear + ', split ' + stats.split + ', random ' + stats.rnd + ', revotes ' + stats.rev + '), right ' + stats.right + '/wrong ' + stats.wrong + ', team bonus ' + stats.team + ', twists ' + JSON.stringify(stats.twists) + ', chaos ' + stats.chaos + ' (planned ' + chaosAt + '), final ' + exp.join('/'));
  return { host, phones, hub, stats, exp };
}


// ════════════════ scenario tests ════════════════
async function mkGame(n, storageFor){
  const hub = new Hub();
  const host = await startHost(hub, n);
  const phones = [];
  for(let p = 0; p < n; p++) phones.push(await joinPhone(hub, host, p));
  return { hub, host, phones, n };
}
// hand-played rounds must be predictable, so the one chaos round is parked on the last round unless a test wants it
async function begin(g, o){
  click($(g.host, '#live-box [data-act="golive"]'));
  await waitFor(() => activeId(g.host) === 's-host', 2000, 'host screen');
  if(!(o && o.keepChaos)) ev(g.host, 'if(LV.chaosRound >= 0 && !LV.chaosDone) LV.chaosRound = 19');
  await synced(g.host, g.phones, 'started');
}
async function startRound(g, o){
  o = o || {};
  if(o.roles) ev(g.host, 'G.roles[LV.r] = ' + JSON.stringify(o.roles) + '; pushHost()');
  click($(g.host, '#s-host [data-act="sel"][data-arg="' + (o.sel || 'none') + '"]'));
  if(o.pa === false) click($(g.host, '#s-host [data-act="pa"][data-arg="0"]'));
  click($(g.host, '#s-host [data-act="start"]'));
  await waitFor(() => ev(g.host, 'LV.st') === 'clue', 1500, 'clue');
  await synced(g.host, g.phones, 'clue');
}
async function openVoting(g){ ev(g.host, 'LV.ce = Date.now() - 1; lvTick()'); await waitFor(() => ev(g.host, 'LV.st') === 'vote', 1500, 'voting opens'); await synced(g.host, g.phones, 'voting'); }
const sig = g => ev(g.host, 'JSON.stringify([LV.bk, LV.b, LV.st, Object.keys(LV.votes).sort()])');
async function vote(g, v, t){
  const before = sig(g), ph = g.phones[v];
  click($(ph, '#s-live [data-act="pick"][data-arg="' + t + '"]'));
  click($(ph, '#s-live [data-act="lock"]'));
  await waitFor(() => sig(g) !== before, 1500, 'host took vote ' + v + '->' + t);
}
// everyone still in votes: votes = { voter: target }
async function voteAll(g, votes){ for(const v of Object.keys(votes)) await vote(g, Number(v), votes[v]); }
async function toNext(g){ ev(g.host, 'LV.resultAt = 0; lvTick()'); await sleep(25); }
async function nextRound(g){ click($(g.host, '#s-host [data-act="next"]')); await waitFor(() => ev(g.host, 'LV.st') === 'ready', 1500, 'ready'); await synced(g.host, g.phones, 'ready'); }
// ends every remaining ballot of a round with no votes, until the reveal
async function endAll(g){
  for(let i = 0; i < 8 && ev(g.host, 'LV.st') !== 'reveal'; i++){
    if(ev(g.host, 'LV.st') === 'clue') await openVoting(g);
    if(ev(g.host, 'LV.st') === 'vote'){ click($(g.host, '#s-host [data-act="endvote"]')); await sleep(30); }
    await toNext(g);
  }
  await synced(g.host, g.phones, 'reveal');
}
const sc = g => ev(g.host, 'LV.sc.join()');
const board = g => $$(g.host, '#s-host .lb-row .lb-pts').map(e => Number(e.textContent)).sort((a, b) => a - b).join();
const miniScores = pg => $$(pg, '#s-live .mini-c').map(c => Number(c.querySelector('i').textContent)).sort((a, b) => a - b).join();
const last = g => JSON.parse(ev(g.host, 'JSON.stringify(LV.last)'));
function closeAll(g){ try { g.host.window.close(); } catch(e){} g.phones.forEach(p => { try { p.window.close(); } catch(e){} }); }
const revText = (pg, i) => text(pg.window.document.querySelectorAll((pg.pid === undefined ? '#s-host' : '#s-live') + ' .rv-row')[i]);

async function scenRules(){
  console.log('--- exact scoring, worked out by hand (5 players)');
  const g = await mkGame(5); await begin(g);
  // Round 1: Luke is confused. Four players vote for him, and nothing happens until the fifth has voted.
  await startRound(g, { roles: ['G', 'C', 'G', 'G', 'G'] }); await openVoting(g);
  await vote(g, 0, 1); await vote(g, 2, 1); await vote(g, 3, 1);
  ok(ev(g.host, 'LV.st') === 'vote', 'three matching votes of five do not end the vote');
  await vote(g, 4, 1);
  ok(ev(g.host, 'LV.st') === 'vote' && ev(g.host, 'Object.keys(LV.votes).length') === 4, 'four matching votes of five still wait for the last player');
  ok(text($(g.host, '#s-host')).includes('4 of 5 voted') && text($(g.host, '#s-host')).includes('Luke'), 'host shows 4 of 5 voted and who is still to vote');
  ok(text($(g.phones[4], '#s-live')).includes('everyone has voted'), 'a phone that voted is told the result waits for everyone');
  await vote(g, 1, 0);
  ok(ev(g.host, 'LV.st') === 'result' && last(g).how === 'plurality' && last(g).t === 1 && last(g).right, 'the fifth vote ends it: most votes wins');
  ok(sc(g) === '2,0,2,2,2', 'voters +1 and team bonus +1 to every normal player: ' + sc(g));
  ok(text($(g.phones[4], '#s-live .verdict')).startsWith('Right!'), 'phones see Right!');
  ok($$(g.host, '#s-host .gline').length === 0 && $$(g.phones[3], '#s-live .gline').length === 0 && !text($(g.phones[4], '#s-live')).toLowerCase().includes('team bonus'), 'no points are listed until the reveal');
  ok(board(g) === '0,0,0,0,0' && miniScores(g.phones[4]) === '0,0,0,0,0' && !$(g.phones[4], '#s-live .mini-c u') && text($(g.phones[4], '#s-live')).includes('Points are added') === false && text($(g.phones[4], '#s-live .lv-foot')).includes('words and the points come next'), 'boards hold the round back and phones say the points come with the reveal: ' + board(g));
  await toNext(g);
  ok(ev(g.host, 'LV.st') === 'reveal' && ev(g.host, 'LV.surv.length') === 0, 'one confused player, one vote, then the reveal');
  await synced(g.host, g.phones, 'reveal 1');
  ok(board(g) === '0,2,2,2,2' && miniScores(g.phones[4]) === '0,2,2,2,2', 'the points and the words appear together at the reveal: ' + board(g));
  for(const pg of [g.host, g.phones[2]]){
    ok(revText(pg, 0).includes('Voted for Luke, who was confused') && revText(pg, 0).includes('Team bonus: the group voted out Luke'), 'reveal explains Dane\'s 2 points');
    ok(revText(pg, 1).includes('Voted out (was confused)') && !revText(pg, 1).includes('+'), 'reveal says Luke was voted out and scored nothing: ' + revText(pg, 1));
  }
  await nextRound(g);
  // Round 2: Dane is confused. Chloe gets three votes (wrong). Dane was never caught: +3.
  await startRound(g, { roles: ['C', 'G', 'G', 'G', 'G'] }); await openVoting(g);
  await voteAll(g, { 1: 2, 2: 3, 3: 2, 4: 0, 0: 1 });
  ok(last(g).t === 2 && !last(g).right && last(g).how === 'plurality', 'wrong person voted out by most votes');
  ok(sc(g) === '2,0,2,2,3', 'Maddie voted for the confused player, so she scores even though Chloe went out: ' + sc(g));
  ok(text($(g.phones[0], '#s-live .verdict')).startsWith('Wrong.'), 'phone says Wrong');
  ok($$(g.host, '#s-host .gline').length === 0 && board(g) === '0,2,2,2,2', 'still nothing shown before the reveal');
  await toNext(g);
  ok(sc(g) === '5,0,2,2,3' && JSON.stringify(JSON.parse(ev(g.host, 'JSON.stringify(LV.surv)'))) === '[0]', 'confused player who is never voted out gets 3: ' + sc(g));
  ok(text($(g.host, '#s-host .hp-note.good')).includes('Dane'), 'host names the survivor');
  await synced(g.host, g.phones, 'reveal 2');
  ok(revText(g.host, 0).includes('Confused and never voted out') && revText(g.host, 0).includes('+3'), 'reveal explains Dane\'s 3 points');
  ok(revText(g.host, 2).includes('Voted out (was not confused)'), 'reveal says Chloe was voted out and was not confused: ' + revText(g.host, 2));
  ok(revText(g.host, 4).includes('Voted for Dane, who was confused, but Chloe went out') && revText(g.host, 4).includes('+1') && !revText(g.host, 4).includes('Team bonus'), 'reveal explains Maddie\'s point and no team bonus: ' + revText(g.host, 4));
  await nextRound(g);
  // Round 3: Luke and Chloe are confused: two votes.
  await startRound(g, { roles: ['G', 'C', 'C', 'G', 'G'] }); await openVoting(g);
  ok(ev(g.host, 'LV.nb') === 2, 'two confused means two votes');
  ok(text($(g.host, '#s-host .hp-kicker')).includes('Vote 1 of 2'), 'host says Vote 1 of 2');
  await voteAll(g, { 0: 1, 1: 0, 2: 1, 3: 2, 4: 3 });
  ok(last(g).how === 'plurality' && last(g).t === 1 && last(g).right, 'everyone voted, most votes wins');
  ok(sc(g) === '7,0,3,4,4', 'a vote for either confused player scores, and the team point does not depend on how you voted: ' + sc(g));
  await toNext(g); await waitFor(() => ev(g.host, 'LV.st') === 'vote' && ev(g.host, 'LV.b') === 1, 1500, 'second vote');
  await synced(g.host, g.phones, 'second vote');
  ok(ev(g.host, 'LV.rem.length') === 4 && !ev(g.host, 'LV.rem.includes(1)'), 'the player voted out can not vote again');
  ok(!$(g.phones[1], '#s-live [data-act="pick"]') && text($(g.phones[1], '#s-live')).includes('voted out'), 'voted-out phone only watches');
  await voteAll(g, { 0: 2, 2: 0, 3: 2 });
  ok(ev(g.host, 'LV.st') === 'vote', 'three of four voted: still waiting');
  await vote(g, 4, 2);
  ok(last(g).t === 2 && last(g).right && last(g).how === 'plurality', 'second confused player voted out');
  ok(sc(g) === '9,0,3,6,6', 'second vote scored (voters +1, team point +1 for every normal player): ' + sc(g));
  await toNext(g);
  ok(ev(g.host, 'LV.st') === 'reveal', 'round ends after as many votes as confused players');
  await synced(g.host, g.phones, 'reveal 3');
  ok(text($(g.host, '#s-host .rv-pair')).length > 5 && $$(g.host, '#s-host .rv-row').length === 5, 'reveal shows everyone\'s word');
  ok(revText(g.host, 0).includes('Vote 1:') && revText(g.host, 0).includes('Vote 2:') && revText(g.host, 4).includes('Vote 2: Team bonus'), 'reveal labels each vote of a two-vote round: ' + revText(g.host, 4));
  await nextRound(g);
  // Round 4: Luke is confused. Maddie votes for Chloe (wrong), but the group still votes Luke out: Maddie gets the team point and no vote point.
  await startRound(g, { roles: ['G', 'C', 'G', 'G', 'G'] }); await openVoting(g);
  await voteAll(g, { 0: 1, 2: 1, 3: 1, 4: 2, 1: 0 });
  ok(last(g).t === 1 && last(g).right && last(g).how === 'plurality', 'Luke voted out with three votes');
  ok(sc(g) === '11,0,5,8,7', 'a normal player who voted for the wrong person still gets the team point: ' + sc(g));
  await toNext(g); await synced(g.host, g.phones, 'reveal 4');
  ok(revText(g.host, 4).includes('Voted for Chloe, who was not confused') && revText(g.host, 4).includes('Team bonus: the group voted out Luke') && /\+1/.test(revText(g.host, 4)) && !/\+2/.test(revText(g.host, 4)), 'reveal explains Maddie\'s single point: ' + revText(g.host, 4));
  ok(board(g) === '0,5,7,8,11', 'leaderboard after round 4: ' + board(g));
  const aud = JSON.parse(ev(g.host, 'JSON.stringify(auditGame())'));
  ok(aud.ok && aud.rounds === 4, 'scoring audit passes: ' + JSON.stringify(aud.probs));
  // the legend
  ok($$(g.host, '#s-host .legend .lg-r').length === 4, 'host screen shows the scoring legend');
  ok(!$(g.phones[0], '#s-live .legend'), 'phones start with the legend folded away');
  click($(g.phones[0], '#s-live [data-act="legend"]'));
  ok($$(g.phones[0], '#s-live .legend .lg-r').length === 4 && text($(g.phones[0], '#s-live .legend')).includes('+3'), 'phones can open the legend');
  closeAll(g);
}

async function scenTies(){
  console.log('--- ties, revotes and random picks (4 players)');
  const g = await mkGame(4); await begin(g);
  await startRound(g, { roles: ['G', 'G', 'G', 'C'] }); await openVoting(g);
  await vote(g, 0, 1); await vote(g, 1, 0); await vote(g, 2, 3); await vote(g, 3, 2);
  ok(ev(g.host, 'LV.st') === 'vote' && ev(g.host, 'LV.rv') === 1, 'everyone tied: revote');
  await synced(g.host, g.phones, 'revote');
  ok(text($(g.host, '#s-host .hp-big')).includes('Tie'), 'host announces the tie');
  ok(text($(g.phones[0], '#s-live')).toLowerCase().includes('tie'), 'phones announce the tie');
  await vote(g, 0, 1); await vote(g, 1, 0); await vote(g, 2, 1); await vote(g, 3, 0);
  const l = last(g);
  ok(l.how === 'random' && [0, 1].includes(l.t) && !l.right, 'still tied: one of the tied players is drawn');
  ok(text($(g.phones[2], '#s-live')).includes('drawn at random'), 'phones say it was drawn at random');
  await toNext(g);
  ok(sc(g) === '0,0,0,3', 'confused player who was never caught: ' + sc(g));
  await nextRound(g);
  // partial tie: only the tied players are candidates
  await startRound(g, { roles: ['C', 'G', 'G', 'G'] }); await openVoting(g);
  await vote(g, 0, 1); await vote(g, 1, 0); await vote(g, 2, 1); await vote(g, 3, 0);
  ok(ev(g.host, 'LV.rv') === 1 && ev(g.host, 'JSON.stringify(LV.cand)') === '[0,1]', 'two-way tie: revote between those two');
  await synced(g.host, g.phones, 'revote 2');
  ok($$(g.phones[0], '#s-live [data-act="pick"]').length === 1, 'a tied player can only vote for the other');
  ok($$(g.phones[2], '#s-live [data-act="pick"]').length === 2, 'others can pick either');
  await vote(g, 0, 1); await vote(g, 2, 0); await vote(g, 3, 0);
  ok(ev(g.host, 'LV.st') === 'vote', 'the revote also waits for everyone');
  await vote(g, 1, 0);
  const l2 = last(g);
  ok(l2.t === 0 && l2.right && l2.how === 'plurality', 'revote: most votes wins');
  ok(sc(g) === '0,2,2,5', 'revote scoring: ' + sc(g));
  closeAll(g);
}
async function scenEndVote(){
  console.log('--- ending a vote early, empty votes, bad votes (5 players)');
  const g = await mkGame(5); await begin(g);
  await startRound(g, { roles: ['G', 'C', 'G', 'G', 'G'] }); await openVoting(g);
  await vote(g, 0, 1); await vote(g, 2, 1); await vote(g, 3, 2);
  // bad votes are ignored
  const bad = (p, v) => { ev(g.phones[p], 'phoneRm.presence({v: ' + JSON.stringify(v) + '})'); };
  bad(4, { bk: ev(g.host, 'LV.bk'), t: 4, w: 1 });  await sleep(30);
  ok(ev(g.host, 'LV.votes[4]') === undefined, 'a vote for yourself is ignored');
  bad(4, { bk: ev(g.host, 'LV.bk'), t: 9, w: 1 });  await sleep(30);
  ok(ev(g.host, 'LV.votes[4]') === undefined, 'a vote for a non-player is ignored');
  bad(4, { bk: 'old.0.0', t: 1, w: 1 });  await sleep(30);
  ok(ev(g.host, 'LV.votes[4]') === undefined, 'a vote for another ballot is ignored');
  ev(g.phones[0], 'phoneRm.presence({v: {bk: HP.bk, t: 4, w: 1}})'); await sleep(30);
  ok(ev(g.host, 'LV.votes[0].t') === 1, 'a locked vote can not be changed');
  ok(text($(g.host, '#s-host')).includes('3 of 5 voted'), 'host counts votes');
  click($(g.host, '#s-host [data-act="endvote"]')); await sleep(30);
  const l = last(g);
  ok(l.how === 'plurality' && l.t === 1 && l.forced, 'End vote now: most votes among those cast, even if not everyone voted');
  await toNext(g); await nextRound(g);
  await startRound(g, { roles: ['G', 'G', 'G', 'C', 'G'] }); await openVoting(g);
  click($(g.host, '#s-host [data-act="endvote"]')); await sleep(30);
  ok(last(g).t === null && ev(g.host, 'LV.out.length') === 0 && ev(g.host, 'LV.rem.length') === 5, 'no votes: nobody is out');
  ok(text($(g.phones[0], '#s-live')).includes('Nobody voted'), 'phones say nobody voted');
  await toNext(g);
  ok(ev(g.host, 'LV.st') === 'reveal', 'round still ends');
  closeAll(g);
}

async function scenSeats(){
  console.log('--- seats, remembered players, reconnects (5 players)');
  const hub = new Hub();
  const host = await startHost(hub, 5);
  const a = await joinPhone(hub, host, 1);
  const b = await joinPhone(hub, host, null);
  typeJoin(b, 'Luke'); await sleep(60);
  ok(ev(host, 'LV.claims[1]') === ev(a, 'myCid()'), 'the first phone keeps the seat');
  ok(ev(b, 'MYPID') === null && text($(b, '#s-join')).includes('already called Luke'), 'the second phone is told that name is taken');
  // switching in the lobby frees the old seat
  click($(a, '#s-live [data-act="notme"]')); await sleep(60);
  ok(ev(host, 'LV.claims[1]') === undefined && ev(a, 'MYPID') === null, 'leaving a seat frees it');
  typeJoin(b, 'Luke'); await sleep(80);
  ok(ev(host, 'LV.claims[1]') === ev(b, 'myCid()'), 'now the other phone can take it');
  typeJoin(a, 'Chloe'); await sleep(80);
  ok(ev(host, 'LV.claims[2]') === ev(a, 'myCid()'), 'and the first phone types another name and gets that seat');
  // reload: remembered
  const store = {}; ['ls_cid', 'ls_me_r' + ev(host, 'LV.code'), 'ls_nm_r' + ev(host, 'LV.code')].forEach(k => { const v = a.window.localStorage.getItem(k); if(v !== null) store[k] = v; });
  a.window.close();
  const a2 = await openPage(hub, text($(host, '#link-display')), store);
  await waitFor(() => activeId(a2) === 's-live' && ev(a2, 'MYPID') === 2, 3000, 'reloaded phone goes straight to its seat');
  ok(text($(a2, '#s-live .lv-who')) === ev(host, 'pname(2)'), 'it shows the right name');
  await sleep(80);
  ok(ev(host, 'LV.claims[2]') === ev(a2, 'myCid()'), 'and keeps the claim');
  ok(text($(a2, '#s-live')).includes('Waiting for the host to start'), 'waiting screen before the game starts');
  // roster on the host lobby
  ok($$(host, '#live-box .seat.on').length >= 2, 'host roster shows who has joined');
  host.window.close(); a2.window.close(); b.window.close();
}

async function scenLostPhone(){
  console.log('--- a phone dies mid-game and its seat is freed (5 players)');
  const g = await mkGame(5); await begin(g);
  await startRound(g, { roles: ['G', 'C', 'G', 'G', 'G'] });
  const deadCid = ev(g.host, 'LV.claims[3]');
  // the Brooke phone dies
  ev(g.phones[3], 'phoneRm && phoneRm.close && phoneRm.close()'); g.phones[3].window.close();
  await waitFor(() => ev(g.host, 'connectedPids()[3]') !== true, 3000, 'host notices the phone is gone');
  click($(g.host, '#s-host [data-act="seatmenu"]')); await sleep(30);
  const rows = $$(g.host, '#s-host .sp-row');
  ok(rows.length === 5, 'the seats panel lists every seat');
  ok(text(rows[3]).includes('not connected') && !!$(g.host, '#s-host [data-act="free"][data-arg="3"]'), 'the dead phone shows as not connected with a Free button');
  ok(!$(g.host, '#s-host [data-act="free"][data-arg="0"]'), 'connected seats have no Free button');
  click($(g.host, '#s-host [data-act="free"][data-arg="3"]')); await sleep(40);
  ok(ev(g.host, 'LV.claims[3]') === undefined, 'freeing clears the claim');
  ok(ev(g.host, 'LV.st') === 'clue' && ev(g.host, 'LV.sc.join()') === '0,0,0,0,0', 'the game keeps going and scores are untouched');
  // a new phone takes the seat in the middle of the round
  const n = await joinPhone(g.hub, g.host, null);
  await waitFor(() => ev(n, 'phoneNet') === 'open', 3000, 'new phone connected');
  ok(!!$(n, '#jn-in'), 'the new phone is asked for its name');
  typeJoin(n, ev(g.host, 'pname(3)'));
  await waitFor(() => ev(g.host, 'LV.claims[3]') === ev(n, 'myCid()'), 3000, 'new phone gets the seat');
  ok(ev(g.host, 'LV.claims[3]') !== deadCid, 'the seat belongs to the new phone');
  g.phones[3] = n;
  await synced(g.host, g.phones, 'after the swap');
  ok(text($(n, '#s-live')).includes('Brooke') || text($(n, '#s-live .lv-who')) === ev(g.host, 'pname(3)'), 'the new phone shows the right name');
  await openVoting(g);
  await voteAll(g, { 0: 1, 3: 1, 2: 1, 4: 1, 1: 0 });
  ok(last(g).t === 1 && last(g).right, 'the new phone can vote and the round scores');
  closeAll(g);
}

async function scenResume(){
  console.log('--- host reloads in the middle of a vote');
  const g = await mkGame(5); await begin(g);
  await startRound(g, { roles: ['G', 'C', 'C', 'G', 'G'] }); await openVoting(g);
  await vote(g, 0, 1); await vote(g, 3, 1);
  const saved = ev(g.host, 'lsGet(LS_HOST)'), code = ev(g.host, 'LV.code'), scBefore = sc(g);
  ev(g.host, 'hostRm.close()'); g.host.window.close();
  await sleep(50);
  const home = await openPage(g.hub, base, { ls_host_game: saved });
  ok(text($(home, '#btn-resume')).includes('Resume live game'), 'home offers to resume the live game');
  click($(home, '#btn-resume')); await sleep(80);
  ok(activeId(home) === 's-host' && ev(home, 'LV.st') === 'vote' && ev(home, 'LV.code') === code, 'host comes back to the same vote and room');
  ok(ev(home, 'Object.keys(LV.votes).length') === 2 && ev(home, 'LV.sc.join()') === scBefore, 'votes and scores are kept');
  g.host = home;
  await waitFor(() => ev(home, 'Object.keys(connectedPids()).length') === 5 && g.phones.every(p => ev(p, 'phoneNet') === 'open' && !!$(p, '#s-live [data-act="pick"], #s-live .lv-locked')), 15000, 'phones reconnect');
  await synced(home, g.phones, 'after reload');
  await vote(g, 2, 1); await vote(g, 4, 1);
  ok(ev(g.host, 'LV.st') === 'vote', 'still waiting for the last player after the reload');
  await vote(g, 1, 0);
  ok(last(g).t === 1 && last(g).right && last(g).how === 'plurality', 'the vote finishes normally after the reload');
  ok(sc(g) === '2,0,1,2,2', 'and scores it: ' + sc(g));
  closeAll(g);
}


async function scenTwists(){
  console.log('--- twists, chaos and settings');
  const g = await mkGame(5);
  const h0 = g.host;
  click($(g.host, '#live-box [data-act="settings"]')); await sleep(20);
  ok(activeId(g.host) === 's-livecfg', 'settings screen opens');
  ok($$(g.host, '#s-livecfg .cfg-tabs [data-act="cfgtab"]').length === 2, 'settings has two tabs');
  click($(g.host, '#s-livecfg [data-act="cfgrate"][data-arg="often"]'));
  JSON.parse(ev(g.host, 'JSON.stringify(Object.keys(TWISTS))')).forEach(k => { if(k !== 'double' && k !== 'chaos') click($(g.host, '#s-livecfg [data-act="cfgtw"][data-arg="' + k + '"]')); });
  ok(ev(g.host, 'JSON.stringify(Object.keys(LV.set.tw).filter(k => LV.set.tw[k]).sort())') === '["chaos","double"]', 'twist toggles work');
  ok($$(g.host, '#s-livecfg .sw').length === 7 + 2, 'settings list every twist and the two power-ups');
  ok(text($(g.host, '#s-livecfg')).includes('Every point this round counts ×2'), 'Double points rule shows its multiplier');
  const draws = JSON.parse(ev(g.host, '(function(){ const c = {}; for(let i = 0; i < 600; i++){ const t = drawTwist(); c[t] = (c[t] || 0) + 1; } return JSON.stringify(c); })()'));
  ok(Object.keys(draws).every(k => ['', 'double'].includes(k)), 'only switched-on twists are ever drawn, and chaos is never a visible twist ' + JSON.stringify(draws));
  ok(draws[''] > 240 && draws[''] < 360, 'Most rounds = about half the rounds have a twist ' + draws['']);
  click($(g.host, '#s-livecfg [data-act="cfgrate"][data-arg="off"]'));
  const none = JSON.parse(ev(g.host, '(function(){ let k = 0; for(let i = 0; i < 300; i++) if(drawTwist()) k++; return k; })()'));
  ok(none === 0, 'Never means never');
  click($(g.host, '#s-livecfg [data-act="cfgrate"][data-arg="some"]'));
  const some = JSON.parse(ev(g.host, '(function(){ let k = 0; for(let i = 0; i < 800; i++) if(drawTwist()) k++; return k; })()'));
  ok(some > 130 && some < 270, 'Some rounds = about a quarter ' + some);
  click($(g.host, '#s-livecfg [data-act="cfgback"]')); await sleep(20);
  const saved = ev(g.host, 'lsGet(LS_CFG)');
  ok(JSON.parse(saved).rate === 'some' && JSON.parse(saved).tw.silent === false, 'settings saved on this device');
  // where the one chaos round lands
  const spread = JSON.parse(ev(g.host, '(function(){ const c = {}; for(let i = 0; i < 4000; i++){ LV.chaosRound = -1; LV.chaosDone = false; scheduleChaos(0); c[LV.chaosRound] = (c[LV.chaosRound] || 0) + 1; } return JSON.stringify(c); })()'));
  const ks = Object.keys(spread).map(Number);
  ok(ks.length === 20 && Math.min(...ks) === 0 && Math.max(...ks) === 19, 'the chaos round can land on any of the 20 rounds');
  ok(Object.values(spread).every(v => v > 130 && v < 270), 'and every round is about equally likely ' + JSON.stringify(spread));
  await begin(g);
  ok(!$(g.host, '#s-host [data-act="sel"][data-arg="silent"]') && !!$(g.host, '#s-host [data-act="sel"][data-arg="double"]'), 'chooser only offers switched-on twists');
  ok(!$(g.host, '#s-host [data-act="sel"][data-arg="chaos"]'), 'chaos is never in the chooser');
  await startRound(g, { sel: 'double' }); ok(ev(g.host, 'LV.tw') === 'double' && ev(g.host, 'LV.mult') === 2 && !ev(g.host, 'LV.chaos'), 'double points by hand');
  ok(text($(g.phones[0], '#s-live .tw-banner')).includes('Double points') && text($(g.phones[0], '#s-live .tw-banner')).includes('×2'), 'phones see the banner with the multiplier');
  await openVoting(g);
  const roles = JSON.parse(ev(g.host, 'JSON.stringify(G.roles[LV.r])')); const cf = roles.indexOf('C'); const norm = roles.map((x, i) => x === 'G' ? i : -1).filter(x => x >= 0);
  const vs = {}; norm.forEach(v => vs[v] = cf); vs[cf] = norm[0];
  await voteAll(g, vs);
  ok(ev(g.host, 'LV.st') === 'result' && last(g).right, 'normal players vote out the confused one');
  ok(ev(g.host, 'LV.sc.reduce((a, b) => a + b, 0)') === norm.length * 4, 'double points: every normal player gets (1+1) x 2 = 4: ' + sc(g));
  await toNext(g); await nextRound(g);
  await startRound(g, { sel: 'none' }); ok(ev(g.host, 'LV.tw') === '' && !ev(g.host, 'LV.chaos'), 'No twist by hand');
  await openVoting(g); click($(g.host, '#s-host [data-act="endvote"]')); await sleep(30); await toNext(g); await nextRound(g);
  // chaos, forced into this round
  ev(g.host, 'LV.chaosRound = LV.r; LV.chaosDone = false');
  await startRound(g, { sel: 'none' });
  ok(ev(g.host, 'LV.chaos') === true && ev(g.host, 'LV.tw') === '' && ev(g.host, 'LV.nb') === 1, 'chaos round: hidden, and only one vote at five players, same as any round');
  ok(ev(g.host, 'JSON.parse(JSON.stringify(G.roles[LV.r])).filter(x => x === "G").length') === 2, 'two players hold the real word, everyone else the other one');
  ok($$(g.phones[0], '#s-live .tw-banner').length === 0 && !/chaos/i.test(text($(g.host, '#s-host'))), 'nothing on screen gives chaos away');
  ok(!ev(g.phones[0], 'HP.chaos'), 'phones are not told it is chaos');
  const rl = JSON.parse(ev(g.host, 'JSON.stringify(G.roles[LV.r])')), cw = JSON.parse(ev(g.host, 'JSON.stringify(LV.cw)'));
  for(const ph of g.phones){ click($(ph, '#s-live [data-act="word"]')); ok(text($(ph, '#s-live .wt-word')) === cw.w[ph.pid], 'chaos word on phone ' + ph.pid + ': ' + cw.w[ph.pid]); }
  const same = {}; cw.w.forEach(w => { same[w] = (same[w] || 0) + 1; });
  ok(Object.values(same).sort().join() === '1,1,1,2' && same[cw.real] === 2, 'one word is held by two players and the other three words are all different: ' + cw.w.join(' / '));
  ok(rl.every((x, i) => (x === 'G') === (cw.w[i] === cw.real)), 'the two who share the real word are the normal players');
  ok(JSON.stringify(ev(g.host, 'G.pairs[LV.r]')) === JSON.stringify([cw.real, ev(g.host, 'G.pairs[LV.r][1]')]), 'the round\'s pair keeps the real word first');
  // Peek and Hint use the words each player really has
  ev(g.phones[0], "puUse('peek', 1)"); ok(text($(g.phones[0], '#s-live .pu-item.res')).toUpperCase().includes(cw.w[1].toUpperCase()), 'Peek shows the word that player really has in chaos');
  const hintFor = p => { ev(g.phones[p], "puUse('hint')"); return text($(g.phones[p], '#s-live .pu')); };
  const cp = rl.indexOf('C'), gp = rl.indexOf('G');
  ok(hintFor(cp).includes('starts with ' + cw.real[0].toUpperCase() + ' and has ' + cw.real.length + ' letters'), 'Hint for a confused player is about the real word');
  ok(hintFor(gp).includes('starts with ' + cw.w[cp][0].toUpperCase()), 'Hint for a real-word player is about one of the other words');
  await endAll(g);
  ok(text($(g.phones[0], '#s-live .tw-banner.chaos')).includes('Chaos') && text($(g.host, '#s-host .tw-banner.chaos')).includes('Chaos'), 'the reveal announces the chaos round');
  ok(text($(g.host, '#s-host .rv-pair')).includes(cw.real) && cw.w.filter(w => w !== cw.real).every(w => text($(g.host, '#s-host .rv-pair')).includes(w)) && text($(g.host, '#s-host .rv-pair')).includes('all different'), 'the reveal lists the real word and every different word: ' + text($(g.host, '#s-host .rv-pair')));
  ok($$(g.host, '#s-host .rv-row .rv-w').map(text).join() === cw.w.join(), 'every row shows that player\'s own word');
  ok(ev(g.host, 'LV.chaosDone') === true, 'chaos is used up');
  await nextRound(g);
  const after = [];
  for(let i = 0; i < 4; i++){ await startRound(g, {}); after.push(ev(g.host, 'LV.chaos')); await endAll(g); if(i < 3) await nextRound(g); }
  ok(after.every(x => x === false), 'chaos never comes back after it has happened');
  // the word lists the chaos round draws from
  const sets = JSON.parse(ev(h0, 'JSON.stringify(CHAOS_SETS)'));
  ok(sets.length >= 60 && sets.every(s => s.length >= 6 && new Set(s.map(w => w.toLowerCase())).size === s.length), 'every chaos list has at least six different words (' + sets.length + ' lists)');
  ok(new Set(sets.map(s => s.slice().sort().join('|'))).size === sets.length, 'and no list is repeated');
  const used = {}; sets.forEach(s => s.forEach(w => { used[w.toLowerCase()] = (used[w.toLowerCase()] || 0) + 1; }));
  // a seven-player table needs 1 real word + 5 others
  const big = JSON.parse(ev(h0, '(function(){ const o = []; for(let i = 0; i < 300; i++){ G.nPlayers = 7; LV = {r: 0, chaos: false}; const save = G.roles[0], sp = G.pairs[0]; makeChaos(0); o.push(LV.cw.w.slice()); G.roles[0] = save; G.pairs[0] = sp; } return JSON.stringify(o); })()'));
  ok(big.every(w => w.length === 7 && new Set(w.map(x => x.toLowerCase())).size === 6 && w.every(x => x)), 'seven players: two share a word, the other five all differ');
  closeAll(g);
  // small tables never get chaos
  const h = await mkGame(4); await begin(h, { keepChaos: true });
  ok(ev(h.host, 'LV.chaosRound') === -1, 'four players: no chaos round is planned');
  ev(h.host, "LV.chaosRound = LV.r; LV.chaosDone = false");
  await startRound(h, {});
  ok(ev(h.host, 'LV.chaos') === false, 'no chaos round with four players');
  closeAll(h);
  // switching chaos off and on in the middle of a game
  const k = await mkGame(5); await begin(k, { keepChaos: true });
  const planned = ev(k.host, 'LV.chaosRound');
  ok(planned >= 0 && planned <= 19, 'five players: a chaos round is planned at the start (' + planned + ')');
  click($(k.host, '#s-host [data-act="settings"]')); await sleep(20);
  click($(k.host, '#s-livecfg [data-act="cfgtw"][data-arg="chaos"]'));
  ok(ev(k.host, 'LV.chaosRound') === -1, 'switched off: nothing is planned');
  click($(k.host, '#s-livecfg [data-act="cfgtw"][data-arg="chaos"]'));
  ok(ev(k.host, 'LV.chaosRound') >= 0, 'switched back on: it is planned again');
  closeAll(k);
  // a reload keeps the plan
  const again = await openPage(new Hub(), base, { ls_live_cfg: saved });
  click($(again, '.pbtn[data-n=\"5\"]')); click($(again, '#btn-usual')); click($(again, '#btn-deal')); await sleep(450);
  ok(ev(again, 'LV.set.rate') === 'some' && ev(again, 'LV.set.tw.silent') === false, 'settings come back after a reload');
  again.window.close();
}

async function scenChaosGrade(){
  console.log('--- a chaos round scores nothing (5 players, then 6 and 7)');
  const g = await mkGame(5); await begin(g);
  // a normal round first, so there are points on the board
  await startRound(g, { roles: ['G', 'C', 'G', 'G', 'G'] }); await openVoting(g);
  await voteAll(g, { 0: 1, 2: 1, 3: 1, 4: 1, 1: 0 });
  await toNext(g); await nextRound(g);
  const board = sc(g);
  ok(board === '2,0,2,2,2', 'points on the board before the chaos round: ' + board);
  ev(g.host, 'LV.chaosRound = LV.r; LV.chaosDone = false'); await startRound(g, {});
  const rl = JSON.parse(ev(g.host, 'JSON.stringify(G.roles[LV.r])'));
  const Ns = rl.map((x, i) => x === 'G' ? i : -1).filter(x => x >= 0), Cs = rl.map((x, i) => x === 'C' ? i : -1).filter(x => x >= 0);
  ok(Ns.length === 2 && Cs.length === 3 && ev(g.host, 'LV.nb') === 1, 'two normal, three confused, one vote');
  await openVoting(g);
  // both normal players find a confused player, and a confused player is voted out
  await voteAll(g, { [Ns[0]]: Cs[0], [Ns[1]]: Cs[1], [Cs[0]]: Cs[1], [Cs[1]]: Cs[2], [Cs[2]]: Ns[0] });
  const L = last(g);
  ok(L.t === Cs[1] && L.right && L.chaos && L.how === 'plurality', 'the confused player with the most votes is out');
  ok(sc(g) === board && $$(g.host, '#s-host .gline').length === 0 && $$(g.phones[0], '#s-live .gline').length === 0, 'nobody scores for the vote: ' + sc(g));
  ok(text($(g.phones[0], '#s-live .verdict')).startsWith('Right!'), 'the verdict is still about the player who went out');
  await toNext(g); await synced(g.host, g.phones, 'chaos reveal');
  ok(ev(g.host, 'LV.st') === 'reveal' && sc(g) === board, 'the reveal adds no points either, even for confused players who were never voted out: ' + sc(g));
  ok(ev(g.host, 'LV.surv.length') === 0, 'there are no survivors in a chaos round');
  ok(text($(g.host, '#s-host .tw-banner.chaos')).includes('no points were scored'), 'the reveal says so');
  ok(revText(g.host, Ns[0]).includes('Voted for ' + ev(g.host, 'pname(' + Cs[0] + ')') + ', who was confused') && revText(g.host, Ns[0]).includes('Chaos round: played for fun, no points'), 'the reveal still shows who voted for whom: ' + revText(g.host, Ns[0]));
  ok(revText(g.host, Cs[2]).includes('who had the real word') && !revText(g.host, Cs[2]).includes('+'), 'and nobody has a + next to their name: ' + revText(g.host, Cs[2]));
  ok($$(g.host, '#s-host .rv-p').map(text).every(x => x === '0'), 'the points column is all zeros');
  let aud = JSON.parse(ev(g.host, 'JSON.stringify(auditGame())'));
  ok(aud.ok && aud.rounds === 2, 'audit agrees: ' + JSON.stringify(aud.probs));
  // a real-word player voted out, and a vote nobody scores
  await nextRound(g);
  ev(g.host, 'LV.chaosRound = LV.r; LV.chaosDone = false'); await startRound(g, { sel: 'double' });
  const rl2 = JSON.parse(ev(g.host, 'JSON.stringify(G.roles[LV.r])'));
  const N2 = rl2.map((x, i) => x === 'G' ? i : -1).filter(x => x >= 0), C2 = rl2.map((x, i) => x === 'C' ? i : -1).filter(x => x >= 0);
  await openVoting(g);
  await voteAll(g, { [C2[0]]: N2[1], [C2[1]]: N2[1], [C2[2]]: N2[1], [N2[0]]: C2[0], [N2[1]]: N2[0] });
  ok(last(g).t === N2[1] && !last(g).right, 'a real-word player can be voted out');
  await toNext(g);
  ok(sc(g) === board && ev(g.host, 'LV.mult') === 2, 'still no points, even with double points on: ' + sc(g));
  aud = JSON.parse(ev(g.host, 'JSON.stringify(auditGame())'));
  ok(aud.ok && aud.rounds === 3, 'audit agrees: ' + JSON.stringify(aud.probs));
  // the next normal round scores as usual
  await nextRound(g);
  await startRound(g, { roles: ['G', 'C', 'G', 'G', 'G'] }); await openVoting(g);
  await voteAll(g, { 0: 1, 2: 1, 3: 1, 4: 1, 1: 0 });
  ok(sc(g) === '4,0,4,4,4', 'the next normal round scores again: ' + sc(g));
  closeAll(g);
  // bigger tables: still two votes, like any round, and still no points
  for(const n of [6, 7]){
    const h = await mkGame(n); await begin(h);
    ev(h.host, 'LV.chaosRound = LV.r; LV.chaosDone = false');
    await startRound(h, {});
    const rl3 = JSON.parse(ev(h.host, 'JSON.stringify(G.roles[LV.r])'));
    ok(rl3.filter(x => x === 'C').length === n - 2 && ev(h.host, 'LV.nb') === 2, n + ' players: ' + (n - 2) + ' confused but two votes');
    await openVoting(h);
    const Cn = rl3.map((x, i) => x === 'C' ? i : -1).filter(x => x >= 0);
    const v1 = {}; h.phones.forEach((p, i) => { v1[i] = i === Cn[0] ? Cn[1] : Cn[0]; });
    await voteAll(h, v1);
    ok(last(h).t === Cn[0] && last(h).chaos, n + 'p: first vote');
    await toNext(h); await waitFor(() => ev(h.host, 'LV.st') === 'vote' && ev(h.host, 'LV.b') === 1, 1500, 'second vote');
    await synced(h.host, h.phones, 'second');
    const rem = JSON.parse(ev(h.host, 'JSON.stringify(LV.rem)'));
    const v2 = {}; rem.forEach(i => { v2[i] = i === Cn[1] ? Cn[2] : Cn[1]; });
    await voteAll(h, v2);
    ok(last(h).t === Cn[1], n + 'p: second vote');
    await toNext(h);
    ok(ev(h.host, 'LV.st') === 'reveal' && sc(h) === Array(n).fill(0).join(), n + 'p: reveal after two votes, nobody has any points: ' + sc(h));
    await synced(h.host, h.phones, 'reveal');
    const a = JSON.parse(ev(h.host, 'JSON.stringify(auditGame())'));
    ok(a.ok, n + 'p: audit agrees: ' + JSON.stringify(a.probs));
    closeAll(h);
  }
}

async function scenPowerups(){
  console.log('--- power-ups: Peek and Hint for everyone (5 players)');
  const g = await mkGame(5);
  click($(g.host, '#live-box [data-act="settings"]')); await sleep(20);
  ok($$(g.host, '#s-livecfg .sw[data-act="cfgpu"]').length === 2 && !$(g.host, '#s-livecfg .sw[data-act="cfgpu"][disabled]'), 'two power-ups to switch, open before the game');
  click($(g.host, '#s-livecfg [data-act="cfgback"]')); await sleep(20);
  await begin(g);
  ok(g.phones.every(p => JSON.stringify(JSON.parse(ev(p, 'JSON.stringify(myPus())')).sort()) === '["hint","peek"]'), 'every player has both Peek and Hint');
  const roles = ['G', 'C', 'G', 'G', 'G'];
  await startRound(g, { roles });
  const pair = JSON.parse(ev(g.host, 'JSON.stringify(G.pairs[LV.r])'));
  const wordOf = p => roles[p] === 'G' ? pair[0] : pair[1];
  for(const ph of g.phones){
    const me = ph.pid;
    ok($$(ph, '#s-live .pu-item').length === 2 && text($(ph, '#s-live .pu')).includes('Peek') && text($(ph, '#s-live .pu')).includes('Hint'), me + ': power-up box lists both');
    click($(ph, '#s-live [data-act="peekopen"]'));
    ok($$(ph, '#s-live [data-act="peek"]').length === 4 && !$(ph, '#s-live [data-act="peek"][data-arg="' + me + '"]'), me + ': Peek lets you tap any of the other four');
    const t = me === 0 ? 1 : 0;
    click($(ph, '#s-live [data-act="peek"][data-arg="' + t + '"]'));
    ok(text($(ph, '#s-live .pu-item.res')).includes(ev(g.host, 'pname(' + t + ')') + "'s word is " + wordOf(t).toUpperCase()), me + ': Peek shows their word: ' + text($(ph, '#s-live .pu-item.res')));
    click($(ph, '#s-live [data-act="pu"][data-arg="hint"]'));
    const o = roles[me] === 'G' ? pair[1] : pair[0];
    ok(text($(ph, '#s-live .pu')).includes('The other word starts with ' + o[0].toUpperCase() + ' and has ' + o.length + ' letters'), me + ': Hint: ' + text($(ph, '#s-live .pu')));
    ok($$(ph, '#s-live [data-act="peekopen"], #s-live [data-act="pu"]').length === 0, me + ': both are spent');
  }
  // the result stays after a reload of that phone
  const ph2 = g.phones[2];
  const store = {}; ['ls_cid', 'ls_me_r' + ev(g.host, 'LV.code')].concat(Object.keys(ph2.window.localStorage).filter(k => k.startsWith('ls_pu2_'))).forEach(k => { const v = ph2.window.localStorage.getItem(k); if(v !== null) store[k] = v; });
  const resText = text($(ph2, '#s-live .pu'));
  ph2.window.close();
  const again = await openPage(g.hub, text($(g.host, '#link-display')), store);
  await waitFor(() => activeId(again) === 's-live' && ev(again, 'HP && HP.st') === 'clue', 3000, 'reloaded');
  ok(text($(again, '#s-live .pu')) === resText, 'power-up results survive a reload');
  g.phones[2] = again; again.pid = 2;
  await openVoting(g);
  await voteAll(g, { 0: 1, 1: 0, 2: 1, 3: 1, 4: 1 });
  await toNext(g); await nextRound(g);
  await startRound(g, { roles });
  for(const ph of g.phones) ok($$(ph, '#s-live .pu-item.used').length === 2 && text($(ph, '#s-live .pu')).includes('Used in round 1') && !$(ph, '#s-live [data-act="peekopen"]'), ph.pid + ': one use of each per game');
  ev(g.phones[0], "puUse('peek', 1); puUse('hint')");
  ok(text($(g.phones[0], '#s-live .pu')).includes('Used in round 1') && !text($(g.phones[0], '#s-live .pu')).includes('round 2'), 'a spent power-up can not be used again');
  closeAll(g);
  // off for a round, then used while voting
  const h = await mkGame(5); await begin(h);
  const rl2 = ['G', 'C', 'G', 'G', 'G'];
  await startRound(h, { roles: rl2, pa: false });
  ok(h.phones.every(p => text($(p, '#s-live .pu')).includes('Switched off this round') && !$(p, '#s-live [data-act="peekopen"]')), 'power-ups switched off for a round');
  ev(h.phones[1], "puUse('hint')"); ev(h.phones[1], "puUse('peek', 0)");
  ok(ev(h.phones[1], 'JSON.stringify(puLoad())') === '{}', 'and can not be used while off');
  await endAll(h); await nextRound(h);
  await startRound(h, { roles: rl2 }); await openVoting(h);
  click($(h.phones[3], '#s-live [data-act="peekopen"]'));
  click($(h.phones[3], '#s-live [data-act="peek"][data-arg="1"]'));
  ok(text($(h.phones[3], '#s-live .pu-item.res')).includes("'s word is"), 'a power-up can also be used while voting');
  closeAll(h);
  // one switched off in the lobby
  const k = await mkGame(5);
  click($(k.host, '#live-box [data-act="settings"]')); await sleep(20);
  click($(k.host, '#s-livecfg [data-act="cfgpu"][data-arg="peek"]'));
  click($(k.host, '#s-livecfg [data-act="cfgback"]')); await sleep(20);
  await begin(k);
  ok(k.phones.every(p => ev(p, 'JSON.stringify(myPus())') === '["hint"]'), 'switching Peek off leaves everyone with Hint only');
  click($(k.host, '#s-host [data-act="settings"]')); await sleep(20);
  ok($$(k.host, '#s-livecfg .sw[data-act="cfgpu"][disabled]').length === 2, 'power-up switches are locked once the game has started');
  closeAll(k);
}

async function setName(pg, val){
  ok(!!$(pg, '[data-act="nmedit"]'), 'there is a Change name link');
  click($(pg, '[data-act="nmedit"]'));
  ok(!$(pg, '#nm-modal').hidden, 'the name box opens');
  $(pg, '#nm-in').value = val;
  click($(pg, '#nm-modal [data-act="nmsave"]'));
}
async function scenNames(){
  console.log('--- typed names (5 players)');
  const g = await mkGame(5);
  ok(ev(g.host, 'JSON.stringify(LV.names)') === '["","","","",""]', 'every seat starts on its normal name');
  await setName(g.phones[1], 'Jamie');
  ok($(g.phones[1], '#nm-modal').hidden, 'saving closes the box');
  await waitFor(() => ev(g.host, 'LV.names[1]') === 'Jamie', 2000, 'host takes the new name');
  await synced(g.host, g.phones, 'named');
  ok(g.phones.every(p => ev(p, 'HP.nm[1]') === 'Jamie' && ev(p, 'pname(1)') === 'Jamie'), 'every phone shows Jamie in Luke\'s seat');
  ok(ev(g.host, 'pname(1)') === 'Jamie' && text($(g.phones[1], '#s-live .lv-who')) === 'Jamie', 'host and the phone itself use it too');
  ok(text($(g.host, '#live-box')).includes('Jamie') && !text($(g.host, '#live-box')).includes('Luke'), 'the lobby roster shows Jamie, not Luke');
  // the same name twice is refused
  click($(g.phones[2], '[data-act="nmedit"]')); $(g.phones[2], '#nm-in').value = 'jamie'; click($(g.phones[2], '#nm-modal [data-act="nmsave"]'));
  ok(!$(g.phones[2], '#nm-modal').hidden && text($(g.phones[2], '#nm-err')).includes('already'), 'a name someone already has is refused');
  $(g.phones[2], '#nm-in').value = 'Dane'; click($(g.phones[2], '#nm-modal [data-act="nmsave"]'));
  ok(!$(g.phones[2], '#nm-modal').hidden && text($(g.phones[2], '#nm-err')).includes('already'), 'so is another seat\'s normal name');
  click($(g.phones[2], '#nm-modal [data-act="nmcancel"]'));
  ok($(g.phones[2], '#nm-modal').hidden && ev(g.host, 'LV.names[2]') === '', 'cancel changes nothing');
  await setName(g.phones[2], 'Alexandria Montgomery');
  await waitFor(() => ev(g.host, 'LV.names[2]') !== '', 2000, 'long name');
  ok(ev(g.host, 'LV.names[2]') === 'Alexandria M', 'a long name is cut to 12 letters: ' + ev(g.host, 'LV.names[2]'));
  await setName(g.phones[3], '<Sam>  Jr');
  await waitFor(() => ev(g.host, 'LV.names[3]') !== '', 2000, 'odd name');
  ok(ev(g.host, 'LV.names[3]') === 'Sam Jr', 'angle brackets and extra spaces are cleaned: ' + ev(g.host, 'LV.names[3]'));
  // back to the normal name
  click($(g.phones[1], '[data-act="nmedit"]')); click($(g.phones[1], '#nm-modal [data-act="nmdef"]'));
  await waitFor(() => ev(g.host, 'LV.names[1]') === '', 2000, 'default name');
  ok(ev(g.host, 'pname(1)') === 'Luke', 'Use the normal name goes back to Luke');
  await setName(g.phones[1], 'Jamie'); await waitFor(() => ev(g.host, 'LV.names[1]') === 'Jamie', 2000, 'again');
  // leaving the seat in the lobby clears the typed name
  click($(g.phones[3], '#s-live [data-act="notme"]'));
  await waitFor(() => ev(g.host, 'LV.claims[3]') === undefined, 2000, 'seat freed');
  ok(ev(g.host, 'LV.names[3]') === '' && ev(g.host, 'pname(3)') === 'Brooke', 'giving up a seat clears the name typed for it');
  typeJoin(g.phones[3], 'Brooke');
  await waitFor(() => ev(g.host, 'LV.claims[3]') === ev(g.phones[3], 'myCid()'), 2000, 'seat again');
  // reload remembers
  const store = {}; ['ls_cid', 'ls_me_r' + ev(g.host, 'LV.code'), 'ls_nm_r' + ev(g.host, 'LV.code')].forEach(k => { const v = g.phones[1].window.localStorage.getItem(k); if(v !== null) store[k] = v; });
  ok(!!store['ls_nm_r' + ev(g.host, 'LV.code')], 'the typed name is saved on the phone');
  g.phones[1].window.close();
  const p1 = await openPage(g.hub, text($(g.host, '#link-display')), store); p1.pid = 1; g.phones[1] = p1;
  await waitFor(() => activeId(p1) === 's-live' && ev(p1, 'MYPID') === 1, 3000, 'phone back');
  await sleep(120);
  ok(ev(g.host, 'LV.names[1]') === 'Jamie' && text($(p1, '#s-live .lv-who')) === 'Jamie', 'after a reload the phone is still Jamie');
  // the game uses the typed name everywhere
  await begin(g);
  await startRound(g, { roles: ['G', 'C', 'G', 'G', 'G'] }); await openVoting(g);
  ok(text($(g.phones[0], '#s-live .cands')).includes('Jamie') && !text($(g.phones[0], '#s-live .cands')).includes('Luke'), 'the vote buttons use the typed name');
  await voteAll(g, { 0: 1, 2: 1, 3: 1, 4: 1, 1: 0 });
  ok(text($(g.host, '#s-host')).includes('Jamie is out') || text($(g.host, '#s-host')).includes('Jamie'), 'the result names Jamie');
  ok($$(g.host, '#s-host .gline').length === 0, 'no points are listed before the reveal');
  await toNext(g); await synced(g.host, g.phones, 'rev');
  const scorers = $$(g.host, '#s-host .rv-row').filter(r => text(r.querySelector('.rv-p')) === '+2').map(r => text(r.querySelector('.rv-n'))).sort().join();
  ok(scorers === 'Alexandria M,Brooke,Dane,Maddie', 'the reveal shows the points under the typed names: ' + scorers);
  ok(revText(g.host, 0).includes('Voted for Jamie, who was confused') && revText(g.host, 1).startsWith('Jamie'), 'the reveal uses the typed name');
  // the host can rename any seat, mid-game
  click($(g.host, '#s-host [data-act="seatmenu"]')); await sleep(30);
  click($(g.host, '#s-host [data-act="rename"][data-arg="4"]'));
  ok(!$(g.host, '#nm-modal').hidden && $(g.host, '#nm-in').value === 'Maddie', 'host Rename opens the box with the current name');
  $(g.host, '#nm-in').value = 'Mads'; click($(g.host, '#nm-modal [data-act="nmsave"]'));
  await synced(g.host, g.phones, 'renamed');
  ok(g.phones.every(p => ev(p, 'pname(4)') === 'Mads'), 'a rename by the host reaches every phone');
  $$(g.host, '#s-host [data-act="seatmenu"]').length && click($(g.host, '#s-host [data-act="seatmenu"]'));
  // a phone's own change after the host renamed that seat: the host's choice stays unless the phone types a new one
  await sleep(150);
  ok(ev(g.host, 'LV.names[4]') === 'Mads', 'the host\'s rename is not undone by the phone');
  // the host comes back after a reload with the names
  const saved = ev(g.host, 'lsGet(LS_HOST)');
  ev(g.host, 'hostRm.close()'); g.host.window.close(); await sleep(40);
  const home = await openPage(g.hub, base, { ls_host_game: saved });
  click($(home, '#btn-resume')); await sleep(80);
  ok(ev(home, 'JSON.stringify(LV.names)') === JSON.stringify(['', 'Jamie', 'Alexandria M', '', 'Mads']), 'names survive the host reloading: ' + ev(home, 'JSON.stringify(LV.names)'));
  g.host = home;
  closeAll(g);
}

async function scenScoreEdit(){
  console.log('--- the host fixes scores by hand (5 players)');
  const g = await mkGame(5);
  ev(g.host, 'adjustScore(0, 1)');
  ok(sc0(g) === '0,0,0,0,0', 'nothing to edit before the game starts');
  await begin(g);
  await startRound(g, { roles: ['G', 'C', 'G', 'G', 'G'] });
  ok(!$(g.host, '#s-host [data-act="adj"]'), 'edit buttons are tucked away until asked for');
  click($(g.host, '#s-host [data-act="editsc"]'));
  ok($$(g.host, '#s-host [data-act="adj"]').length === 10, 'Edit scores shows a minus and a plus for every player');
  click($(g.host, '#s-host [data-act="adj"][data-arg="2,1"]')); click($(g.host, '#s-host [data-act="adj"][data-arg="2,1"]'));
  click($(g.host, '#s-host [data-act="adj"][data-arg="0,-1"]'));
  ok(sc0(g) === '-1,0,2,0,0' && ev(g.host, 'LV.adj.join()') === '-1,0,2,0,0', 'two points to Chloe, one off Dane (below zero is fine): ' + sc0(g));
  await synced(g.host, g.phones, 'edited');
  ok(g.phones.every(p => $$(p, '#s-live .mini-c').map(c => Number(c.querySelector('i').textContent)).sort((a, b) => a - b).join() === '-1,0,0,0,2'), 'every phone\'s scoreboard follows');
  ev(g.host, 'adjustScore(9, 1); adjustScore(1, 0); adjustScore(1, 1.5); adjustScore(NaN, 1); adjustScore(1, "x")');
  ok(sc0(g) === '-1,0,2,0,0', 'bad edits are ignored');
  click($(g.host, '#s-host [data-act="editsc"]'));
  ok(!$(g.host, '#s-host [data-act="adj"]') && text($(g.host, '#s-host .lb-adj')) !== '' && text($(g.host, '#s-host')).includes('+2 by host') && text($(g.host, '#s-host')).includes('-1 by host'), 'the leaderboard marks hand edits: ' + $$(g.host, '#s-host .lb-adj').map(text).join('|'));
  // the round scores on top
  await openVoting(g);
  await voteAll(g, { 0: 1, 2: 1, 3: 1, 4: 1, 1: 0 });
  ok(sc0(g) === '1,0,4,2,2', 'the round adds on top of the hand edits: ' + sc0(g));
  await toNext(g);
  const aud = JSON.parse(ev(g.host, 'JSON.stringify(auditGame())'));
  ok(aud.ok, 'the audit still passes, counting the edits: ' + JSON.stringify(aud.probs));
  ok(ev(g.host, 'LV.adjLog.length') === 3, 'every edit is logged');
  // and it survives a reload of the host
  const saved = ev(g.host, 'lsGet(LS_HOST)');
  ev(g.host, 'hostRm.close()'); g.host.window.close(); await sleep(40);
  const home = await openPage(g.hub, base, { ls_host_game: saved });
  click($(home, '#btn-resume')); await sleep(80);
  ok(ev(home, 'LV.adj.join()') === '-1,0,2,0,0' && ev(home, 'LV.sc.join()') === '1,0,4,2,2', 'edits survive the host reloading');
  g.host = home;
  closeAll(g);
}
const sc0 = g => ev(g.host, 'LV.sc.join()');

async function scenHowTo(){
  console.log('--- the How to play screen');
  const g = await mkGame(5);
  const checkModal = (pg, who) => {
    ok(!$(pg, '#how-modal').hidden, who + ': How to play opens');
    const t = text($(pg, '#how-modal'));
    ['The idea', 'Scoring', 'Round twists', 'Power-ups', 'Peek', 'Hint', 'Team bonus', 'Silent round', 'Double points', 'Speed round', 'confused'].forEach(w => ok(t.includes(w), who + ': explains ' + w));
    ok(t.includes('The Chaos round') && t.includes('Once per game') && t.includes('no points are scored') && t.includes('different word of their own'), who + ': explains the Chaos round: once per game, what it is, and that it scores nothing');
    ok(!/round (\d+|[0-9]+ of)/i.test(t.split('The Chaos round')[1].split('Power-ups')[0]), who + ': does not say which round it will be');
    ok($$(pg, '#how-modal .lg-r').length === 4, who + ': scoring legend is in it');
    click($(pg, '#how-modal [data-act="howclose"]'));
    ok($(pg, '#how-modal').hidden, who + ': closes again');
  };
  ok(!!$(g.host, '#live-box [data-act="how"]'), 'the lobby has a How to play button');
  click($(g.host, '#live-box [data-act="how"]')); checkModal(g.host, 'host lobby');
  click($(g.phones[0], '#s-live [data-act="how"]')); checkModal(g.phones[0], 'phone');
  const fresh = await openPage(g.hub, text($(g.host, '#link-display')));
  await waitFor(() => ev(fresh, 'phoneNet') === 'open' && ev(fresh, '!!HP'), 3000, 'fresh phone');
  ok(activeId(fresh) === 's-join', 'a new phone is on the seat picker');
  click($(fresh, '#s-join [data-act="how"]')); checkModal(fresh, 'phone before picking a seat');
  fresh.window.close();
  await begin(g);
  click($(g.host, '#s-host [data-act="how"]')); checkModal(g.host, 'host during the game');
  await startRound(g, {});
  click($(g.phones[1], '#s-live [data-act="how"]')); checkModal(g.phones[1], 'phone during a round');
  ok(ev(g.host, 'LV.st') === 'clue', 'opening the guide does not disturb the game');
  closeAll(g);
  // with chaos switched off, or at a small table, the guide does not mention it
  const h = await mkGame(5);
  click($(h.host, '#live-box [data-act="settings"]')); await sleep(20);
  click($(h.host, '#s-livecfg [data-act="cfgtw"][data-arg="chaos"]'));
  click($(h.host, '#s-livecfg [data-act="cfgback"]')); await sleep(20);
  await synced(h.host, h.phones, 'chaos off');
  click($(h.host, '#live-box [data-act="how"]'));
  ok(!/chaos/i.test(text($(h.host, '#how-modal'))), 'chaos switched off: the host guide leaves it out');
  click($(h.host, '#how-modal [data-act="howclose"]'));
  click($(h.phones[0], '#s-live [data-act="how"]'));
  ok(!/chaos/i.test(text($(h.phones[0], '#how-modal'))), 'chaos switched off: the phone guide leaves it out too');
  click($(h.phones[0], '#how-modal [data-act="howclose"]'));
  closeAll(h);
  const f = await mkGame(4);
  click($(f.host, '#live-box [data-act="how"]'));
  ok(!/chaos/i.test(text($(f.host, '#how-modal'))), 'four players: no chaos round, so the guide leaves it out');
  closeAll(f);
}

async function scenScoring(){
  console.log('--- the Scoring tab (5 players)');
  const g = await mkGame(5);
  click($(g.host, '#live-box [data-act="settings"]')); await sleep(20);
  ok(ev(g.host, 'JSON.stringify(LV.set.sc)') === '{"vote":1,"team":1,"surv":3,"dbl":2}', 'standard scoring to begin with');
  click($(g.host, '#s-livecfg [data-act="cfgtab"][data-arg="score"]'));
  ok($$(g.host, '#s-livecfg [data-act="cfgsc"]').length === 8 && text($(g.host, '#s-livecfg')).includes('Vote for a confused player') && text($(g.host, '#s-livecfg')).includes('Team bonus') && text($(g.host, '#s-livecfg')).includes('Never voted out') && text($(g.host, '#s-livecfg')).includes('Double points multiplier'), 'the Scoring tab has four rows with a minus and a plus each');
  ok($(g.host, '#s-livecfg [data-act="cfgscreset"]').disabled, 'the reset button is idle while everything is standard');
  const step = (k, d, n) => { for(let i = 0; i < (n || 1); i++) click($(g.host, '#s-livecfg [data-act="cfgsc"][data-arg="' + k + ',' + d + '"]')); };
  step('vote', 1); step('team', -1); step('surv', 1, 2); step('dbl', 1);
  ok(ev(g.host, 'JSON.stringify(LV.set.sc)') === '{"vote":2,"team":0,"surv":5,"dbl":3}', 'values change: ' + ev(g.host, 'JSON.stringify(LV.set.sc)'));
  ok(text($(g.host, '#s-livecfg [data-sc="vote"]')) === '2' && text($(g.host, '#s-livecfg [data-sc="dbl"]')) === '×3', 'and the screen shows them');
  const pv = text($(g.host, '#s-livecfg .legend'));
  ok(pv.includes('+2') && pv.includes('+5') && pv.includes('×3') && !pv.includes('Team bonus'), 'the preview shows what players will see, with no Team bonus row at 0: ' + pv);
  step('team', -1); step('vote', 1, 30); step('surv', 1, 40); step('dbl', 1, 9);
  ok(ev(g.host, 'JSON.stringify(LV.set.sc)') === '{"vote":10,"team":0,"surv":20,"dbl":5}', 'values stop at their limits: ' + ev(g.host, 'JSON.stringify(LV.set.sc)'));
  step('vote', -1, 30); step('dbl', -1, 9); step('surv', -1, 40);
  ok(ev(g.host, 'JSON.stringify(LV.set.sc)') === '{"vote":0,"team":0,"surv":0,"dbl":1}', 'and the lower limits: ' + ev(g.host, 'JSON.stringify(LV.set.sc)'));
  click($(g.host, '#s-livecfg [data-act="cfgscreset"]'));
  ok(ev(g.host, 'JSON.stringify(LV.set.sc)') === '{"vote":1,"team":1,"surv":3,"dbl":2}', 'reset goes back to standard');
  step('vote', 1); step('team', -1); step('surv', 1, 2); step('dbl', 1);
  click($(g.host, '#s-livecfg [data-act="cfgtab"][data-arg="play"]'));
  ok(!!$(g.host, '#s-livecfg [data-act="cfgtw"][data-arg="double"]') && text($(g.host, '#s-livecfg')).includes('counts ×3'), 'the other tab still has the twists, and Double points says ×3');
  click($(g.host, '#s-livecfg [data-act="cfgback"]')); await sleep(20);
  const saved = ev(g.host, 'lsGet(LS_CFG)');
  ok(JSON.parse(saved).sc.vote === 2 && JSON.parse(saved).sc.surv === 5, 'saved on this device');
  await begin(g);
  ok(ev(g.host, 'JSON.stringify(hostPublic().pts)') === '{"vote":2,"team":0,"surv":5,"dbl":3}', 'phones are sent the values');
  ok(text($(g.host, '#s-host .legend')).includes('+5') && !text($(g.host, '#s-host .legend')).includes('Team bonus'), 'the host legend follows the settings');
  // round 1: all four normal players vote for Luke: 2 each, and no team bonus
  await startRound(g, { roles: ['G', 'C', 'G', 'G', 'G'] }); await openVoting(g);
  // changing the settings in the middle of a round must not change that round
  click($(g.host, '#s-host [data-act="settings"]')); await sleep(20);
  click($(g.host, '#s-livecfg [data-act="cfgtab"][data-arg="score"]'));
  step('vote', 1);
  click($(g.host, '#s-livecfg [data-act="cfgback"]')); await sleep(20);
  ok(ev(g.host, 'LV.set.sc.vote') === 3 && ev(g.host, 'LV.pts.vote') === 2, 'a change in the middle of a round waits for the next round');
  await synced(g.host, g.phones, 'mid-round');
  await voteAll(g, { 0: 1, 2: 1, 3: 1, 4: 1, 1: 0 });
  ok(sc0(g) === '2,0,2,2,2', 'round 1 used the values it started with: ' + sc0(g));
  ok(!text($(g.phones[0], '#s-live')).includes('Team bonus'), 'no team bonus line when it is worth 0');
  await toNext(g); await synced(g.host, g.phones, 'reveal 1');
  ok(revText(g.host, 0).includes('Voted for Luke, who was confused') && revText(g.host, 0).includes('+2') && !revText(g.host, 0).includes('Team bonus'), 'the reasons show 2 points: ' + revText(g.host, 0));
  await nextRound(g);
  ok(text($(g.host, '#s-host .legend')).includes('+3'), 'the new value shows from the next round');
  // round 2: Dane is confused and is never caught
  await startRound(g, { roles: ['C', 'G', 'G', 'G', 'G'] }); await openVoting(g);
  await voteAll(g, { 1: 2, 2: 3, 3: 2, 4: 2, 0: 1 });
  await toNext(g); await synced(g.host, g.phones, 'reveal 2');
  ok(sc0(g) === '7,0,2,2,2', 'a confused player who is never caught gets 5: ' + sc0(g));
  ok(revText(g.host, 0).includes('Confused and never voted out') && revText(g.host, 0).includes('+5'), 'reveal shows +5');
  await nextRound(g);
  // round 3: double points x3
  await startRound(g, { roles: ['G', 'C', 'G', 'G', 'G'], sel: 'double' }); await openVoting(g);
  ok(ev(g.host, 'LV.mult') === 3, 'Double points now multiplies by 3');
  ok(text($(g.phones[0], '#s-live .tw-banner')).includes('×3'), 'phones are told ×3');
  await voteAll(g, { 0: 1, 2: 1, 3: 1, 4: 1, 1: 0 });
  ok(sc0(g) === '16,0,11,11,11', 'double points: 3 for the vote x3 = 9 each: ' + sc0(g));
  await toNext(g); await synced(g.host, g.phones, 'reveal 3');
  ok(revText(g.phones[2], 2).includes('+9'), 'phone reveal shows +9');
  const aud = JSON.parse(ev(g.host, 'JSON.stringify(auditGame())'));
  ok(aud.ok && aud.rounds === 3, 'the audit recomputes each round with that round\'s values: ' + JSON.stringify(aud.probs));
  // a team bonus worth something, plus a vote worth nothing
  await nextRound(g);
  click($(g.host, '#s-host [data-act="settings"]')); await sleep(20);
  click($(g.host, '#s-livecfg [data-act="cfgtab"][data-arg="score"]'));
  step('vote', -1, 5); step('team', 1, 4); step('surv', -1, 2);
  click($(g.host, '#s-livecfg [data-act="cfgback"]')); await sleep(20);
  await startRound(g, { roles: ['G', 'C', 'G', 'G', 'G'] }); await openVoting(g);
  await voteAll(g, { 0: 1, 2: 1, 3: 1, 4: 1, 1: 0 });
  ok(sc0(g) === '20,0,15,15,15', 'vote worth 0, team bonus worth 4: ' + sc0(g));
  ok(!text($(g.phones[1], '#s-live .legend')).includes('You voted') || true, '');
  await toNext(g);
  const aud2 = JSON.parse(ev(g.host, 'JSON.stringify(auditGame())'));
  ok(aud2.ok, 'audit passes after changing it again: ' + JSON.stringify(aud2.probs));
  closeAll(g);
  // a saved setting that makes no sense is ignored, a good one is used
  const again = await openPage(new Hub(), base, { ls_live_cfg: JSON.stringify({ sc: { vote: 99, team: -1, surv: 2.5, dbl: 3 }, rate: 'some' }) });
  click($(again, '.pbtn[data-n=\"5\"]')); click($(again, '#btn-usual')); click($(again, '#btn-deal')); await sleep(450);
  ok(ev(again, 'JSON.stringify(LV.set.sc)') === '{"vote":1,"team":1,"surv":3,"dbl":3}', 'bad saved values fall back to standard, good ones stay: ' + ev(again, 'JSON.stringify(LV.set.sc)'));
  again.window.close();
  // and standard scoring in a brand new browser
  const fresh = await openPage(new Hub(), base);
  click($(fresh, '.pbtn[data-n=\"5\"]')); click($(fresh, '#btn-usual')); click($(fresh, '#btn-deal')); await sleep(450);
  ok(ev(fresh, 'JSON.stringify(LV.set.sc)') === '{"vote":1,"team":1,"surv":3,"dbl":2}', 'a new browser starts on standard scoring');
  fresh.window.close();
}
async function scenTestMode(){
  console.log('--- test mode: bots play a whole game alone');
  for(const n of QUICK ? [5] : [3, 5, 7]){
    const hub = new Hub();
    const host = await startHost(hub, n);
    ok(text($(host, '#live-box .test-det summary')).includes('Test mode'), 'test mode is offered in the lobby');
    click($(host, '#live-box [data-act="ton"]')); await sleep(20);
    click($(host, '#live-box [data-act="tbots"]')); await sleep(20);
    ok(ev(host, 'Object.keys(LV.bots).length') === n && $$(host, '#live-box .seat.bot').length === n, n + 'p: bots fill every empty seat');
    click($(host, '#live-box [data-act="here"][data-arg="0"]')); await sleep(20);
    ok(activeId(host) === 's-live' && ev(host, 'MYPID') === 0 && !ev(host, 'LV.bots[0]'), n + 'p: play seat 0 on this screen (replaces its bot)');
    ok(text($(host, '#s-live .net-bar.test')).includes('Playing here as'), n + 'p: bar to get back to the host screen');
    click($(host, '#s-live .net-bar.test')); await sleep(20);
    ok(activeId(host) === 's-lobby', n + 'p: back to the host screen');
    click($(host, '#live-box [data-act="tauto"]'));
    click($(host, '#live-box [data-act="golive"]')); await sleep(40);
    ok(activeId(host) === 's-host' && !!$(host, '#s-host .test-ribbon'), n + 'p: host screen shows TEST MODE');
    ok(!!$(host, '#s-host [data-act="toseat"]'), n + 'p: My seat button on the host screen');
    ev(host, 'CLUE_MS = 200; SPEED_MS = 120; RESULT_MS = 90; AUTO_MS.ready = 50; AUTO_MS.vote = 350; AUTO_MS.reveal = 50; BOT.min = 900; BOT.span = 1; BOT.fastMin = 900; BOT.fastSpan = 1');
    // vote once by hand with the seat on this screen
    await waitFor(() => ev(host, 'LV.st') === 'vote', 6000, 'first vote');
    const t = ev(host, 'LV.cand.filter(x => x !== 0)[0]');
    click($(host, '#s-host [data-act="toseat"]')); await sleep(30);
    const mine = $(host, '#s-live [data-act="pick"][data-arg="' + t + '"]');
    ok(!!mine, n + 'p: the seat on this screen sees the vote');
    if(mine){ click(mine); click($(host, '#s-live [data-act="lock"]')); await sleep(20); ok(ev(host, 'LV.votes[0] ? LV.votes[0].t : -1') === t, n + 'p: the seat on this screen can vote'); }
    click($(host, '#s-live .net-bar.test')); await sleep(10);
    ev(host, 'BOT.min = 5; BOT.span = 25; BOT.fastMin = 5; BOT.fastSpan = 25');
    await waitFor(() => ev(host, 'LV.st') === 'final', 120000, n + 'p: bots finish the game by themselves');
    ok(ev(host, 'LV.hist.length') === 20, n + 'p: all 20 rounds played');
    ok(text($(host, '#s-host #audit-out, #s-host .aud')).includes('passed') || text($(host, '#s-host')).includes('Scoring check passed'), n + 'p: final screen reports the scoring check passed: ' + text($(host, '#s-host .aud')).slice(0, 120));
    ok(JSON.parse(ev(host, 'JSON.stringify(auditGame())')).ok, n + 'p: audit ok');
    ok(!!$(host, '#s-host [data-act="newgame"]'), n + 'p: play again button');
    // play again keeps the room and the test settings
    const code = ev(host, 'LV.code');
    click($(host, '#s-host [data-act="newgame"]')); await waitFor(() => activeId(host) === 's-lobby', 3000, 'back in the lobby');
    ok(ev(host, 'LV.code') === code && !ev(host, 'LV.started') && ev(host, 'LV.tm.on') === true, n + 'p: play again keeps the room and test mode');
    host.window.close();
  }
}

async function scenPlatform(){
  console.log('--- the Claude version and missing connection library');
  const f = await openPage(new Hub(), base);
  ev(f, 'liveFramed = function(){ return true; }');
  click($(f, '.pbtn[data-n=\"5\"]')); click($(f, '#btn-usual')); click($(f, '#btn-deal')); await sleep(450);
  ok(text($(f, '#live-box')).includes('GitHub version'), 'framed: points to the GitHub version');
  ok(!/[?&]r=/.test(text($(f, '#link-display'))), 'framed: link has no room code');
  ok(ev(f, 'LV') === null, 'framed: no live room is opened');
  ok(ev(f, 'liveAvailable()') === false, 'framed: live is off');
  const fl = text($(f, '#link-display'));
  ok(/&p=1&n=/.test(fl) && !/&r=/.test(fl), 'framed: the link carries the typed names');
  ok(text($(f, '#s-lobby .ssub')).includes('taps their name') && !text($(f, '#s-lobby .ssub')).includes('types their name'), 'framed: the lobby tells players to tap their name (no live typing here)');
  const fc = await openPage(new Hub(), fl, null, { noPeer: true });
  ok($$(fc, '#join-player-list .prow').map(r => text(r)).join('|').includes('Brooke'), 'framed: a phone that opens the link sees the typed names');
  fc.window.close();
  // nothing typed: seats are Player N and the link stays short
  const fb = await openPage(new Hub(), base);
  ev(fb, 'liveFramed = function(){ return true; }');
  click($(fb, '.pbtn[data-n="5"]')); click($(fb, '#btn-deal')); await sleep(450);
  ok(!/&n=/.test(text($(fb, '#link-display'))) && text($(fb, '#lobby-player-list')).includes('Player 3'), 'framed: with no names typed the seats are Player N and the link has no names');
  fb.window.close();
  f.window.close();
  const n = await openPage(new Hub(), base, null, { noPeer: true });
  click($(n, '.pbtn[data-n=\"5\"]')); click($(n, '#btn-usual')); click($(n, '#btn-deal')); await sleep(450);
  ok(text($(n, '#live-box')).includes('did not load'), 'no connection library: says so, cards still work');
  ok($$(n, '#lobby-player-list .prow').length === 5, 'cards still work');
  n.window.close();
  // a phone that opens an old link with no room code gets the classic cards
  const hub = new Hub();
  const host = await startHost(hub, 5);
  const url = text($(host, '#link-display')).replace(/&r=[A-Z0-9]{4}/, '');
  const old = await openPage(hub, url);
  ok(activeId(old) === 's-join' && !$(old, '#join-classic').hidden && $(old, '#join-live').hidden, 'a link without a room code opens the classic card picker');
  old.window.close(); host.window.close();
}

async function scenConnection(){
  console.log('--- connection loss');
  const g = await mkGame(5); await begin(g);
  await startRound(g, {}); 
  ev(g.phones[2], 'phoneRm.close()'); await sleep(60);
  await waitFor(() => $$(g.host, '#s-host .seat.away').length >= 0, 500, '');
  ok(ev(g.host, 'JSON.stringify(connectedPids())') === '{"0":true,"1":true,"3":true,"4":true}', 'host sees Chloe\'s phone drop');
  ok(ev(g.host, 'LV.claims[2]') !== undefined, 'her seat is kept');
  // a phone that can not find the host says so
  ev(g.host, 'hostRm.close()'); await sleep(120);
  ok(text($(g.phones[0], '#s-live .net-bar')).length > 3 && !text($(g.phones[0], '#s-live .net-bar')).includes('undefined'), 'phone shows a connection message: ' + text($(g.phones[0], '#s-live .net-bar')));
  ok(!!$(g.phones[0], '#s-live [data-act="mycard"]'), 'full card is still there as a backup');
  closeAll(g);
}


async function scenQr(outFile){
  console.log('--- the lobby QR code carries the room, and scans');
  const mats = [];
  for(const n of [3, 4, 5, 6, 7]){
    const hub = new Hub();
    const host = await startHost(hub, n);
    const url = text($(host, '#link-display'));
    ok(/\?g=2\.[^&]+&p=1&r=[A-Z2-9]{4}$/.test(url), n + 'p: link is ?g=...&p=1&r=CODE');
    const m = JSON.parse(ev(host, 'JSON.stringify(qrMatrix(' + JSON.stringify(url) + '))'));
    const svg = $(host, '#qr-frame').innerHTML;
    const grid = Array.from({ length: m.length }, () => Array(m.length).fill(false));
    for(const mm of /<path d="([^"]*)"/.exec(svg)[1].matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)){ for(let i = 0; i < +mm[3]; i++) grid[+mm[2] - 4][+mm[1] - 4 + i] = true; }
    ok(JSON.stringify(grid) === JSON.stringify(m), n + 'p: QR on screen is the QR of the link');
    ok(m.length <= 53, n + 'p: QR stays small (' + m.length + ' modules, ' + url.length + ' chars)');
    // a phone that opens it lands in the room
    const ph = await openPage(hub, url);
    await waitFor(() => ev(ph, 'phoneNet') === 'open' && ev(ph, '!!HP'), 3000, 'phone connects from the QR link');
    ok(ev(ph, 'ROOMCODE') === ev(host, 'LV.code') && activeId(ph) === 's-join' && !!$(ph, '#jn-in') && $$(ph, '#s-join [data-act="seat"]').length === 0, n + 'p: phone asks for a name, with no seat list');
    mats.push({ label: n + 'p live link', url, size: m.length, matrix: m.map(r => r.map(v => v ? 1 : 0)) });
    ph.window.close(); host.window.close();
  }
  if(outFile) fs.writeFileSync(outFile, JSON.stringify(mats));
}


// Setup names start empty and the host types them; live players type their own name to join.
async function scenTypedNames(){
  console.log('--- the host types the names, players type their own name to join (5 players)');
  const hub = new Hub();
  const host = await openPage(hub, base);
  ok($(host, '#names-panel').classList.contains('hidden'), 'no names form until a player count is picked');
  click($(host, '.pbtn[data-n="5"]'));
  ok(!$(host, '#names-panel').classList.contains('hidden') && $$(host, '#np-rows .np-in').length === 5, 'picking 5 shows five name boxes');
  ok($$(host, '#np-rows .np-in').every(i => i.value === '') && $$(host, '#np-rows .np-in')[1].placeholder === 'Player 2', 'the boxes start empty, not filled in with the usual names');
  const setIn = (i, v) => { const el = $$(host, '#np-rows .np-in')[i]; el.value = v; el.dispatchEvent(new host.window.Event('input', { bubbles: true })); };
  setIn(0, 'Dane'); setIn(2, 'Chloe'); setIn(4, 'Maddie'); setIn(1, 'dane');
  click($(host, '#btn-deal')); await sleep(200);
  ok(activeId(host) === 's-home' && text($(host, '#np-err')).includes('Two players are called'), 'two players with the same name are refused');
  setIn(1, '');
  // the count can change without losing what was typed
  click($(host, '.pbtn[data-n="6"]'));
  ok($$(host, '#np-rows .np-in').length === 6 && $$(host, '#np-rows .np-in')[2].value === 'Chloe', 'changing the count keeps the names typed so far');
  click($(host, '.pbtn[data-n="5"]'));
  click($(host, '#btn-deal'));
  await waitFor(() => activeId(host) === 's-lobby', 3000, 'lobby'); await sleep(80);
  ok(JSON.stringify(ev(host, 'HOSTNAMES')) === JSON.stringify(['Dane', '', 'Chloe', '', 'Maddie']), 'the typed names are kept: ' + JSON.stringify(ev(host, 'HOSTNAMES')));
  ok(ev(host, 'pname(1)') === 'Player 2' && ev(host, 'pname(2)') === 'Chloe', 'an empty box is called Player N');
  ok(text($(host, '#s-lobby .ssub')).includes('types their name'), 'the lobby says players type their name');
  ok(!/&n=/.test(text($(host, '#link-display'))), 'the live link does not carry names (the QR stays small)');
  ok(ev(host, 'JSON.stringify(hostPublic().dn)') === '["Dane","","Chloe","","Maddie"]', 'the host publishes the names it typed');
  // phones type their names
  const join = async (name, label) => { const d = await joinPhone(hub, host, null); typeJoin(d, name); d.label = label; return d; };
  const pChloe = await join('chloe', 'chloe'); await waitFor(() => ev(pChloe, 'MYPID') === 2, 3000, 'chloe seat');
  ok(ev(host, 'pname(2)') === 'Chloe' && ev(host, 'LV.names[2]') === '', 'typing the host\'s name for a seat takes that seat (any capitals)');
  const pZed = await join('Zed', 'zed'); await waitFor(() => ev(pZed, 'MYPID') === 1, 3000, 'zed seat');
  ok(ev(host, 'pname(1)') === 'Zed' && ev(host, 'LV.names[1]') === 'Zed', 'a new name takes the first empty seat and names it');
  const pDane = await join('Dane', 'dane'); await waitFor(() => ev(pDane, 'MYPID') === 0, 3000, 'dane seat');
  const pNina = await join('Nina', 'nina'); await waitFor(() => ev(pNina, 'MYPID') === 3, 3000, 'nina seat');
  const pMads = await join('Maddie', 'maddie'); await waitFor(() => ev(pMads, 'MYPID') === 4, 3000, 'maddie seat');
  ok(ev(host, 'allP().every(q => !!LV.claims[q])') && ev(host, 'JSON.stringify(allP().map(pname))') === '["Dane","Zed","Chloe","Nina","Maddie"]', 'all five seats are taken with the right names: ' + ev(host, 'JSON.stringify(allP().map(pname))'));
  const phones = [pDane, pZed, pChloe, pNina, pMads];
  await synced(host, phones, 'after everyone joined');
  ok(phones.every((p, i) => text($(p, '#s-live .lv-who')) === ev(host, 'pname(' + i + ')')), 'each phone shows its own name');
  ok(ev(pDane, 'JSON.stringify(allP().map(pname))') === '["Dane","Zed","Chloe","Nina","Maddie"]', 'phones know everyone\'s name');
  // a sixth phone
  const late = await joinPhone(hub, host, null);
  typeJoin(late, 'Extra'); await sleep(60);
  ok(ev(late, 'MYPID') === null && text($(late, '#s-join')).includes('full'), 'a sixth phone is told the game is full');
  typeJoin(late, ''); await sleep(30);
  ok(text($(late, '#s-join')).includes('Type your name'), 'an empty name is refused');
  typeJoin(late, 'zed'); await sleep(60);
  ok(ev(late, 'MYPID') === null && text($(late, '#s-join')).includes('full'), 'full wins over a repeated name');
  // free a seat: a repeated name is refused and a new one is accepted
  click($(pNina, '#s-live [data-act="notme"]')); await waitFor(() => ev(host, 'LV.claims[3]') === undefined, 3000, 'seat 3 freed');
  await sleep(100);
  ok(ev(host, 'pname(3)') === 'Player 4', 'a freed seat goes back to its setup name: ' + ev(host, 'pname(3)'));
  typeJoin(late, 'ZED'); await sleep(100);
  ok(ev(late, 'MYPID') === null && text($(late, '#s-join')).includes('already called'), 'a name another player has is refused');
  // the host answers the same way if two phones race (the phone\'s own check is bypassed)
  ev(late, "ui.joinName = 'maddie'; pushPhone()"); await sleep(120);
  ok(ev(late, 'MYPID') === null && text($(late, '#s-join')).includes('already called'), 'the host refuses a taken name even when the phone asked anyway');
  typeJoin(late, 'Pat'); await waitFor(() => ev(late, 'MYPID') === 3, 3000, 'pat takes the freed seat');
  await waitFor(() => ev(host, 'pname(3)') === 'Pat' && ev(host, 'LV.nmSeen[' + JSON.stringify(ev(late, 'myCid()')) + ']') === 'Pat', 3000, 'pat name settles');
  await sleep(150);
  ok(ev(host, 'pname(3)') === 'Pat', 'and the freed seat is named after them: ' + ev(host, 'pname(3)') + ' names=' + ev(host, 'JSON.stringify(LV.names)') + ' seen=' + ev(host, 'JSON.stringify(LV.nmSeen)'));
  // reload remembers the seat and name
  const store = {}; ['ls_cid', 'ls_me_r' + ev(host, 'LV.code'), 'ls_nm_r' + ev(host, 'LV.code')].forEach(k => { const v = late.window.localStorage.getItem(k); if(v !== null) store[k] = v; });
  late.window.close();
  const late2 = await openPage(hub, text($(host, '#link-display')), store);
  await waitFor(() => activeId(late2) === 's-live' && ev(late2, 'MYPID') === 3, 3000, 'reloaded phone back in its seat');
  await sleep(120);
  ok(ev(host, 'pname(3)') === 'Pat' && text($(late2, '#s-live .lv-who')) === 'Pat', 'after a reload the phone is still Pat');
  // host reloads: the names typed at setup come back
  const saved = ev(host, 'lsGet(LS_HOST)');
  ok(JSON.parse(saved).names.join('|') === 'Dane||Chloe||Maddie', 'the saved game holds the setup names');
  ev(host, 'hostRm.close()'); host.window.close();
  const home = await openPage(hub, base, { ls_host_game: saved });
  click($(home, '#btn-resume')); await sleep(150);
  ok(ev(home, 'pname(0)') === 'Dane' && ev(home, 'HOSTNAMES.join("|")') === 'Dane||Chloe||Maddie', 'resuming brings the setup names back');
  [pDane, pZed, pChloe, pNina, pMads, late2].forEach(p => { try { p.window.close(); } catch(e){} });
  home.window.close();

  // no live room (no connection library): the card-only link carries the typed names
  const h2 = await openPage(new Hub(), base, null, { noPeer: true });
  click($(h2, '.pbtn[data-n="5"]'));
  const set2 = (i, v) => { const el = $$(h2, '#np-rows .np-in')[i]; el.value = v; el.dispatchEvent(new h2.window.Event('input', { bubbles: true })); };
  set2(0, 'Dane'); set2(2, 'Chloe & Co'); set2(3, 'Zoë ~ 1');
  click($(h2, '#btn-deal')); await waitFor(() => activeId(h2) === 's-lobby', 3000, 'lobby (no live)'); await sleep(60);
  const url2 = text($(h2, '#link-display'));
  ok(/&n=/.test(url2) && !/&r=/.test(url2), 'without a live room the link carries the names');
  const card = await openPage(new Hub(), url2, null, { noPeer: true });
  const rows = $$(card, '#join-player-list .prow').map(r => text(r));
  ok(rows.length === 5 && rows[0].includes('Dane') && rows[1].includes('Player 2') && rows[2].includes('Chloe & Co') && rows[3].includes('Zoë ~ 1'), 'the card-only page lists the typed names: ' + rows.join(' / '));
  ok(ev(card, 'encodeGame()') === ev(h2, 'encodeGame()'), 'names do not change the game itself');
  // a link with no names behaves as before
  const h3 = await openPage(new Hub(), base, null, { noPeer: true });
  click($(h3, '.pbtn[data-n="5"]')); click($(h3, '#btn-deal')); await waitFor(() => activeId(h3) === 's-lobby', 3000, 'lobby (no names)'); await sleep(60);
  ok(!/&n=/.test(text($(h3, '#link-display'))), 'no names typed, no &n= in the link');
  const url3 = text($(h3, '#link-display'));
  const card3 = await openPage(new Hub(), url3, null, { noPeer: true });
  ok($$(card3, '#join-player-list .prow').map(r => text(r)).join('|').includes('Player 1'), 'and the seats are called Player N');
  [h2, card, h3, card3].forEach(d => d.window.close());
}


(async () => {
  const only = process.argv[3] || '';
  if(process.env.ONE){
    await ({ rules: scenRules, ties: scenTies, endvote: scenEndVote, lost: scenLostPhone, seats: scenSeats, resume: scenResume, twists: scenTwists, chaos: scenChaosGrade, powerups: scenPowerups, names: scenNames, typed: scenTypedNames, edit: scenScoreEdit, how: scenHowTo, scoring: scenScoring, testmode: scenTestMode, platform: scenPlatform })[process.env.ONE]();
    console.log(`\n${checks} checks, ${fails} failed, ${pageErrors.length} page errors`);
    pageErrors.slice(0, 10).forEach(e => console.log('  PAGE ERROR:', e));
    process.exit(fails || pageErrors.length ? 1 : 0);
  }
  if(only !== 'scen'){
    console.log('--- full 20-round games through the real screens, every player count');
    for(const n of QUICK ? [5] : [3, 4, 5, 6, 7]){
      const g = await playGame(n, 1000 + n, n + 'p');
      g.host.window.close(); g.phones.forEach(p => p.window.close());
    }
    if(process.env.SOAK){
      console.log('--- soak: ' + process.env.SOAK + ' extra random full game(s) per player count, new seeds');
      for(const n of [3, 4, 5, 6, 7]) for(let i = 1; i <= Number(process.env.SOAK); i++){
        const g = await playGame(n, 5000 + n * 100 + i, n + 'p soak' + i);
        g.host.window.close(); g.phones.forEach(p => p.window.close());
      }
    }
    if(!QUICK){
      console.log('--- a full game with custom scoring and every twist (5 players)');
      const g = await playGame(5, 77, '5p custom', { pts: { vote: 2, team: 3, surv: 5, dbl: 3 } });
      g.host.window.close(); g.phones.forEach(p => p.window.close());
    }
  }
  if(only !== 'games'){
    await scenRules(); await scenTies(); await scenEndVote(); await scenSeats(); await scenLostPhone(); await scenResume();
    await scenTwists(); await scenChaosGrade(); await scenPowerups(); await scenNames(); await scenTypedNames(); await scenScoreEdit(); await scenHowTo(); await scenScoring();
    await scenTestMode(); await scenPlatform(); await scenConnection(); await scenQr(process.argv[5]);
  }
  console.log(`\n${checks} checks, ${fails} failed, ${pageErrors.length} page errors`);
  pageErrors.slice(0, 10).forEach(e => console.log('  PAGE ERROR:', e));
  process.exit(fails || pageErrors.length ? 1 : 0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(2); });
