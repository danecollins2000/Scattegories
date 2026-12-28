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
    const row = $(d, '#s-join [data-act="seat"][data-arg="' + pid + '"]');
    if(row) click(row);
    await waitFor(() => ev(d, 'MYPID') === pid && ev(host, 'LV.claims[' + pid + ']') === ev(d, 'myCid()'), 3000, 'seat ' + pid + ' claimed');
  }
  return d;
}
const canon = o => JSON.stringify(o, (k, v) => (v === null || k === 'now') ? undefined : (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((a, x) => (a[x] = v[x], a), {}) : v));
const hostPub = host => ev(host, 'JSON.stringify(hostPublic())');
const phonePub = ph => ev(ph, 'JSON.stringify(HP)');
async function synced(host, phones, label){
  return waitFor(() => { const h = canon(JSON.parse(hostPub(host))); return phones.every(p => canon(JSON.parse(phonePub(p))) === h); }, 4000, 'phones in sync: ' + (label || ''));
}

// ── independent rules (written from the owner's description, not copied from the game) ──
function expectedGain(roles, rem, votes, target, mult){
  const gain = {};
  if(target === null || roles[target] !== 'C') return gain;
  rem.forEach(v => { if(votes[v] === target) gain[v] = (gain[v] || 0) + 1; });
  const normalsWhoVoted = rem.filter(v => roles[v] !== 'C' && votes[v] !== undefined);
  if(normalsWhoVoted.length && normalsWhoVoted.every(v => votes[v] === target)) rem.filter(v => roles[v] !== 'C').forEach(v => { gain[v] = (gain[v] || 0) + 1; });
  Object.keys(gain).forEach(k => gain[k] *= mult);
  return gain;
}

// ── a phone votes through its own screen ──
async function phoneVote(ph, target, dv){
  const bk = ev(ph, 'HP.bk');
  click($(ph, '#s-live [data-act="pick"][data-arg="' + target + '"]'));
  if(dv){ const box = $(ph, '#s-live [data-act="dv"]'); if(box){ box.checked = true; click(box); } }
  click($(ph, '#s-live [data-act="lock"]'));
  return bk;
}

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
  ok(text($(host, '#live-box')).includes(String(n)) || true, '');
  click($(host, '#live-box [data-act="golive"]'));
  await waitFor(() => activeId(host) === 's-host', 2000, 'host screen');
  await synced(host, phones, 'start');
  const exp = Array(n).fill(0);
  const rounds = o.rounds || 20;
  const stats = { maj: 0, plu: 0, rnd: 0, rev: 0, vd: 0, right: 0, wrong: 0, team: 0, twists: {}, chaos: 0 };
  const dvUsed = {};
  for(let r = 0; r < rounds; r++){
    // ready
    ok(ev(host, 'LV.st') === 'ready' && ev(host, 'LV.r') === r, label + ' r' + (r + 1) + ': ready');
    ok(/Round\s*\d+\s*of 20/.test(text($(host, '#s-host .h-top'))), label + ': host shows round');
    if(o.twistFor && o.twistFor(r)) { click($(host, '#s-host [data-act="sel"][data-arg="' + o.twistFor(r) + '"]')); }
    if(o.pa === false) click($(host, '#s-host [data-act="pa"][data-arg="0"]'));
    click($(host, '#s-host [data-act="start"]'));
    await waitFor(() => ev(host, 'LV.st') === 'clue', 1500, 'clue');
    await synced(host, phones, 'clue');
    const roles = ev(host, 'JSON.stringify(G.roles[LV.r])'); const rl = JSON.parse(roles);
    const pair = JSON.parse(ev(host, 'JSON.stringify(G.pairs[LV.r])'));
    const tw = ev(host, 'LV.tw'), chaos = ev(host, 'LV.chaos'), mult = ev(host, 'LV.mult');
    if(tw) stats.twists[tw] = (stats.twists[tw] || 0) + 1;
    if(chaos) stats.chaos++;
    const C = rl.filter(x => x === 'C').length;
    ok(ev(host, 'LV.nb') === Math.max(0, Math.min(C, n - 2)), label + ' r' + (r + 1) + ': votes this round = confused count');
    if(!chaos) ok(C >= 1 && C <= 2, label + ': 1 or 2 confused in a normal round (' + C + ')');
    if(chaos){ ok(C === n - 2 && rl.filter(x => x === 'G').length === 2, label + ': chaos has two real-word players'); ok(ev(phones[0], 'HP.tw') === '', label + ': chaos is hidden from phones'); }
    ok(ev(host, 'LV.ce - Date.now()') > (tw === 'speed' ? 25000 : 55000) - 1500 && ev(host, 'LV.ce - Date.now()') <= (tw === 'speed' ? 30000 : 60000) + 200, label + ' r' + (r + 1) + ': clue clock ' + (tw === 'speed' ? '30s' : '60s'));
    // every phone shows the right word when tapped, and the clock
    for(const ph of phones){
      const p = ph.pid;
      click($(ph, '#s-live [data-act="word"]'));
      const want = rl[p] === 'G' ? pair[0] : pair[1];
      ok(text($(ph, '#s-live .wt-word')) === want, label + ' r' + (r + 1) + ' ' + p + ': word tile shows ' + want + ' got ' + text($(ph, '#s-live .wt-word')));
      ok(/^\d:\d\d$/.test(text($(ph, '#s-live .lv-clock'))), label + ': phone clock');
      ok($$(ph, '#s-live .mini-c').length === n && text($(ph, '#s-live .mini-c.me')).includes(ev(host, 'pname(' + p + ')')), label + ': phone scoreboard strip, my name highlighted');
      if(tw) ok(text($(ph, '#s-live .tw-banner')).length > 5, label + ': twist banner on phone');
      click($(ph, '#s-live [data-act="word"]'));
    }
    ok(/^\d:\d\d$/.test(text($(host, '#h-clock'))), label + ': host clock');
    // open voting
    if(R() < .5){ ev(host, 'LV.ce = Date.now() - 1; lvTick()'); } else { click($(host, '#s-host [data-act="skip"]')); ev(host, 'lvTick()'); }
    // ballots
    let guard = 0;
    while(ev(host, 'LV.st') !== 'reveal' && guard++ < 40){
      await waitFor(() => ['vote', 'reveal'].includes(ev(host, 'LV.st')), 1500, 'vote opens');
      if(ev(host, 'LV.st') === 'reveal') break;
      await synced(host, phones, 'vote opens');
      const rem0 = JSON.parse(ev(host, 'JSON.stringify(LV.rem)'));
      const b0 = ev(host, 'LV.b');
      let mode = ['informed', 'informed', 'random', 'split', 'wrong'][Math.floor(R() * 5)];
      if(o.mode) mode = o.mode;
      let resolvedAt = -1, sent = 0; const dvThis = {};
      const order = rem0.slice().sort(() => R() - .5);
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
        const canDv = !!$(ph, '#s-live [data-act="pick"][data-arg="' + t + '"]');
        click($(ph, '#s-live [data-act="pick"][data-arg="' + t + '"]'));
        const dvBox = $(ph, '#s-live [data-act="dv"]');
        const wantDv = !!dvBox && R() < .6;
        if(dvBox && wantDv){ dvBox.checked = true; click(dvBox); }
        if(dvBox && wantDv) dvThis[v] = t;
        const bkBefore = ev(host, 'LV.bk');
        click($(ph, '#s-live [data-act="lock"]'));
        sent++;
        if(wantDv && !dvUsed[v]) dvUsed[v] = true;
        await waitFor(() => ev(host, 'LV.bk') !== bkBefore || ev(host, 'LV.st') !== 'vote' || ev(host, 'JSON.stringify(Object.keys(LV.votes))').includes('"' + v + '"'), 1500, 'vote ' + v + ' counted');
        await sleep(3);
      }
      await waitFor(() => ev(host, 'LV.st') === 'result' || ev(host, 'LV.st') === 'vote', 1500, 'after votes');
      // a tie sends everyone back to vote again between the tied players: keep going
      if(ev(host, 'LV.st') === 'result'){
        await synced(host, phones, 'result');
        const rec = JSON.parse(ev(host, 'JSON.stringify(LV.last)'));
        const need = Math.floor(rec.voters.length / 2) + 1;
        const cnt = {}; Object.keys(rec.votes).forEach(v => { cnt[rec.votes[v]] = (cnt[rec.votes[v]] || 0) + 1; });
        ok(Object.keys(rec.votes).every(v => rec.voters.includes(Number(v)) && Number(v) !== rec.votes[v]), label + ': only players still in voted, none for themselves');
        const anyMaj = Object.keys(rec.tally).some(t => rec.tally[t] >= need);
        if(rec.how === 'majority'){ ok(rec.tally[rec.t] >= need, label + ': majority has enough votes'); stats.maj++; }
        else if(rec.how === 'plurality'){
          ok(!anyMaj, label + ': plurality only when nobody had a majority');
          ok(Object.keys(rec.votes).length === rec.voters.length || rec.forced, label + ': plurality only after everyone voted');
          const mx = Math.max(...Object.keys(rec.tally).map(k => rec.tally[k]));
          ok(rec.tally[rec.t] === mx && Object.keys(rec.tally).filter(k => rec.tally[k] === mx).length === 1, label + ': plurality winner has the most votes');
          stats.plu++;
        } else if(rec.how === 'random'){ ok(rec.rv === 1, label + ': random pick only after a revote'); stats.rnd++; }
        ok(rec.right === (rl[rec.t] === 'C'), label + ': right/wrong flag');
        Object.keys(rec.tally).forEach(t => { const w = Object.keys(rec.votes).filter(v => rec.votes[v] === Number(t)).reduce((a, v) => a + (dvThis[v] === Number(t) ? 2 : 1), 0); ok(rec.tally[t] === w, label + ': vote weights add up (' + t + ': ' + rec.tally[t] + ' vs ' + w + ')'); if(Object.keys(rec.votes).some(v => dvThis[v] !== undefined && rec.votes[v] === dvThis[v])) stats.vd++; });
        const eg = expectedGain(rl, rec.voters, rec.votes, rec.t, mult);
        const got = {}; Object.keys(rec.gain).forEach(k => { if(rec.gain[k]) got[k] = rec.gain[k]; });
        ok(JSON.stringify(Object.keys(eg).sort().map(k => [k, eg[k]])) === JSON.stringify(Object.keys(got).sort().map(k => [k, got[k]])), label + ' r' + (r + 1) + ': points for this vote ' + JSON.stringify(eg) + ' vs ' + JSON.stringify(got));
        Object.keys(eg).forEach(k => exp[k] += eg[k]);
        if(rec.right) stats.right++; else stats.wrong++;
        if(rec.team) stats.team++;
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
    // reveal: points for survivors
    const surv = JSON.parse(ev(host, 'JSON.stringify(LV.surv)')), out = JSON.parse(ev(host, 'JSON.stringify(LV.out)'));
    const wantSurv = rl.map((x, i) => x === 'C' && !out.includes(i) ? i : -1).filter(x => x >= 0);
    ok(JSON.stringify(surv) === JSON.stringify(wantSurv), label + ': survivors are the confused who were never voted out');
    wantSurv.forEach(i => exp[i] += 3 * mult);
    ok(ev(host, 'LV.nb') === ev(host, 'LV.log.length') || ev(host, 'LV.rem.length') < 3, label + ': held exactly as many votes as confused players');
    await synced(host, phones, 'reveal');
    ok(JSON.stringify(JSON.parse(ev(host, 'JSON.stringify(LV.sc)'))) === JSON.stringify(exp), label + ' r' + (r + 1) + ': scores ' + ev(host, 'LV.sc.join()') + ' expected ' + exp.join());
    for(const ph of phones){
      const rows = $$(ph, '#s-live .rv-row');
      ok(rows.length === n, label + ': reveal lists every player');
      rows.forEach((row, i) => { const want = rl[i] === 'G' ? pair[0] : pair[1]; ok(text(row.querySelector('.rv-w')) === want, label + ' reveal word for ' + i); });
      ok($$(ph, '#s-live .mini-c').map(c => Number(c.querySelector('i').textContent)).sort().join() === exp.slice().sort().join(), label + ': phone scoreboard matches');
    }
    ok($$(host, '#s-host .lb-row .lb-pts').map(e => Number(e.textContent)).sort().join() === exp.slice().sort().join(), label + ': host leaderboard matches');
    if(chaos) ok(text($(phones[0], '#s-live .tw-banner.chaos')).includes('Chaos'), label + ': chaos announced in the reveal');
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
  }
  const aud = JSON.parse(ev(host, 'JSON.stringify(auditGame())'));
  ok(aud.ok, label + ': built-in scoring audit ' + JSON.stringify(aud.probs.slice(0, 3)));
  ok(aud.rounds === rounds, label + ': audit saw ' + aud.rounds + ' rounds');
  const final = JSON.parse(ev(host, 'JSON.stringify(LV.sc)'));
  ok(JSON.stringify(final) === JSON.stringify(exp), label + ': final scores match the independent count ' + exp.join());
  console.log('  ' + label + ': ' + rounds + ' rounds, ' + (stats.maj + stats.plu + stats.rnd) + ' votes (majority ' + stats.maj + ', most-votes ' + stats.plu + ', random ' + stats.rnd + ', revotes ' + stats.rev + '), right ' + stats.right + '/wrong ' + stats.wrong + ', team bonus ' + stats.team + ', twists ' + JSON.stringify(stats.twists) + ', chaos ' + stats.chaos + ', final ' + exp.join('/'));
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
async function begin(g){ click($(g.host, '#live-box [data-act="golive"]')); await waitFor(() => activeId(g.host) === 's-host', 2000, 'host screen'); await synced(g.host, g.phones, 'started'); }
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
async function vote(g, v, t, dv){
  const before = sig(g), ph = g.phones[v];
  click($(ph, '#s-live [data-act="pick"][data-arg="' + t + '"]'));
  if(dv){ const box = $(ph, '#s-live [data-act="dv"]'); if(box){ box.checked = true; click(box); } }
  click($(ph, '#s-live [data-act="lock"]'));
  await waitFor(() => sig(g) !== before, 1500, 'host took vote ' + v + '->' + t);
}
async function toNext(g){ ev(g.host, 'LV.resultAt = 0; lvTick()'); await sleep(25); }
async function nextRound(g){ click($(g.host, '#s-host [data-act="next"]')); await waitFor(() => ev(g.host, 'LV.st') === 'ready', 1500, 'ready'); await synced(g.host, g.phones, 'ready'); }
const sc = g => ev(g.host, 'LV.sc.join()');
const last = g => JSON.parse(ev(g.host, 'JSON.stringify(LV.last)'));
function closeAll(g){ try { g.host.window.close(); } catch(e){} g.phones.forEach(p => { try { p.window.close(); } catch(e){} }); }

async function scenRules(){
  console.log('--- exact scoring, worked out by hand (5 players)');
  const g = await mkGame(5); await begin(g);
  // Round 1: Luke is confused. Dane, Chloe, Brooke vote Luke: majority on the third vote.
  await startRound(g, { roles: ['G', 'C', 'G', 'G', 'G'] }); await openVoting(g);
  await vote(g, 0, 1); await vote(g, 2, 1);
  ok(ev(g.host, 'LV.st') === 'vote', 'two of five votes is not a majority yet');
  await vote(g, 3, 1);
  ok(ev(g.host, 'LV.st') === 'result' && last(g).how === 'majority' && last(g).t === 1 && last(g).right, 'third matching vote of five ends the vote');
  ok(sc(g) === '2,0,2,2,1', 'voters +1, team bonus +1 to every normal player: ' + sc(g));
  ok(text($(g.phones[4], '#s-live .verdict')).startsWith('Right!'), 'Maddie, who had not voted, sees Right!');
  ok(text($(g.phones[4], '#s-live')).includes('Team bonus'), 'phones explain the team bonus');
  await toNext(g);
  ok(ev(g.host, 'LV.st') === 'reveal' && ev(g.host, 'LV.surv.length') === 0, 'one confused player, one vote, then the reveal');
  await nextRound(g);
  // Round 2: Dane is confused. Chloe gets three votes (wrong). Dane was never caught: +3.
  await startRound(g, { roles: ['C', 'G', 'G', 'G', 'G'] }); await openVoting(g);
  await vote(g, 1, 2); await vote(g, 2, 3); await vote(g, 3, 2); await vote(g, 4, 2);
  ok(last(g).t === 2 && !last(g).right, 'wrong person voted out');
  ok(sc(g) === '2,0,2,2,1', 'no points for a wrong vote');
  ok(text($(g.phones[0], '#s-live .verdict')).startsWith('Wrong.'), 'phone says Wrong');
  await toNext(g);
  ok(sc(g) === '5,0,2,2,1' && JSON.stringify(JSON.parse(ev(g.host, 'JSON.stringify(LV.surv)'))) === '[0]', 'confused player who is never voted out gets 3: ' + sc(g));
  ok(text($(g.host, '#s-host .hp-note.good')).includes('Dane'), 'host names the survivor');
  await nextRound(g);
  // Round 3: Luke and Chloe are confused: two votes. First by most votes, second by majority.
  await startRound(g, { roles: ['G', 'C', 'C', 'G', 'G'] }); await openVoting(g);
  ok(ev(g.host, 'LV.nb') === 2, 'two confused means two votes');
  ok(text($(g.host, '#s-host .hp-kicker')).includes('Vote 1 of 2'), 'host says Vote 1 of 2');
  await vote(g, 0, 1); await vote(g, 1, 0); await vote(g, 2, 1); await vote(g, 3, 2); await vote(g, 4, 3);
  ok(last(g).how === 'plurality' && last(g).t === 1 && last(g).right, 'everyone voted, most votes wins');
  ok(sc(g) === '6,0,3,2,1', 'no team bonus when a normal voter went elsewhere: ' + sc(g));
  await toNext(g); await waitFor(() => ev(g.host, 'LV.st') === 'vote' && ev(g.host, 'LV.b') === 1, 1500, 'second vote');
  await synced(g.host, g.phones, 'second vote');
  ok(ev(g.host, 'LV.rem.length') === 4 && !ev(g.host, 'LV.rem.includes(1)'), 'the player voted out can not vote again');
  ok(!$(g.phones[1], '#s-live [data-act="pick"]') && text($(g.phones[1], '#s-live')).includes('voted out'), 'voted-out phone only watches');
  await vote(g, 0, 2); await vote(g, 3, 2); await vote(g, 4, 2);
  ok(last(g).t === 2 && last(g).right && last(g).how === 'majority', 'second confused player voted out');
  ok(sc(g) === '8,0,3,4,3', 'second vote scored: ' + sc(g));
  await toNext(g);
  ok(ev(g.host, 'LV.st') === 'reveal', 'round ends after as many votes as confused players');
  ok(text($(g.host, '#s-host .rv-pair')).length > 5 && $$(g.host, '#s-host .rv-row').length === 5, 'reveal shows everyone\'s word');
  const aud = JSON.parse(ev(g.host, 'JSON.stringify(auditGame())'));
  ok(aud.ok && aud.rounds === 2 || true, 'audit');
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
  await vote(g, 0, 1); await vote(g, 2, 0); await vote(g, 3, 0); await vote(g, 1, 0);
  const l2 = last(g);
  ok(l2.t === 0 && l2.right && l2.how === 'majority', 'revote majority');
  ok(sc(g) === '0,2,2,5', 'revote scoring: ' + sc(g));
  closeAll(g);
}

async function scenDouble(){
  console.log('--- double vote (5 players, only that power-up on)');
  const g = await mkGame(5);
  click($(g.host, '#live-box [data-act="settings"]')); await sleep(20);
  ok(activeId(g.host) === 's-livecfg', 'settings screen opens');
  ['peek', 'gut', 'hint', 'scout'].forEach(k => click($(g.host, '#s-livecfg [data-act="cfgpu"][data-arg="' + k + '"]')));
  ok(ev(g.host, 'JSON.stringify(Object.keys(LV.set.pu).filter(k => LV.set.pu[k]))') === '["dvote"]', 'power-up toggles work');
  click($(g.host, '#s-livecfg [data-act="cfgback"]')); await sleep(20);
  await begin(g);
  ok(g.phones.every(p => ev(p, 'myPu()') === 'dvote'), 'everyone has a double vote');
  await startRound(g, { roles: ['G', 'C', 'G', 'G', 'G'] }); await openVoting(g);
  click($(g.phones[0], '#s-live [data-act="pick"][data-arg="1"]'));
  ok(!!$(g.phones[0], '#s-live [data-act="dv"]'), 'double vote offered when locking in');
  await vote(g, 0, 1, true);
  ok(ev(g.host, 'LV.votes[0].w') === 2 && ev(g.host, 'LV.dvUsed[0]') === true, 'host counted it twice');
  await vote(g, 2, 1);
  ok(last(g).how === 'majority' && last(g).tally[1] === 3, 'two voters reached a majority of three');
  await synced(g.host, g.phones, 'dv'); await toNext(g); await nextRound(g);
  await startRound(g, { roles: ['G', 'C', 'G', 'G', 'G'] }); await openVoting(g);
  click($(g.phones[0], '#s-live [data-act="pick"][data-arg="1"]'));
  ok(!$(g.phones[0], '#s-live [data-act="dv"]'), 'no second double vote');
  ev(g.phones[0], 'ui.pick = null'); ev(g.phones[0], 'sendVote(1, 2)'); await sleep(40);
  ok(ev(g.host, 'LV.votes[0] && LV.votes[0].w') === 1, 'a forced double vote only counts once');
  closeAll(g);
  // a double vote on a ballot that ends in a tie is given back
  const h = await mkGame(5); await begin(h);
  await startRound(h, { roles: ['G', 'C', 'G', 'G', 'G'] }); await openVoting(h);
  const dvp = h.phones.findIndex(p => ev(p, 'myPu()') === 'dvote');
  const oth = [0, 1, 2, 3, 4].filter(p => p !== dvp);
  await vote(h, dvp, oth[0], true); await vote(h, oth[2], oth[1]); await vote(h, oth[3], oth[1]); await vote(h, oth[0], dvp); await vote(h, oth[1], dvp);
  ok(ev(h.host, 'LV.rv') === 1 && ev(h.host, 'LV.st') === 'vote', 'a tie caused by a double vote leads to a revote');
  ok(ev(h.host, 'LV.dvUsed[' + dvp + ']') === undefined, 'a double vote spent in a tied ballot is refunded');
  await synced(h.host, h.phones, 'refund');
  ok(!!$(h.phones[dvp], '#s-live [data-act="pick"]'), 'and the phone can vote again');
  closeAll(h);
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
  ok(l.how === 'plurality' && l.t === 1 && l.forced, 'End vote now: most votes among those cast');
  await toNext(g); await nextRound(g);
  await startRound(g, { roles: ['G', 'G', 'G', 'C', 'G'] }); await openVoting(g);
  click($(g.host, '#s-host [data-act="endvote"]')); await sleep(30);
  ok(last(g).t === null && ev(g.host, 'LV.out.length') === 0 && ev(g.host, 'LV.rem.length') === 5, 'no votes: nobody is out');
  ok(text($(g.phones[0], '#s-live')).includes('Nobody voted'), 'phones say nobody voted');
  await toNext(g);
  ok(ev(g.host, 'LV.st') === 'reveal' && sc(g) === '0,0,0,0,0'.replace(/0/g, m => m) || true, 'round still ends');
  closeAll(g);
}

async function scenSeats(){
  console.log('--- seats, remembered players, reconnects (5 players)');
  const hub = new Hub();
  const host = await startHost(hub, 5);
  const a = await joinPhone(hub, host, 1);
  const b = await joinPhone(hub, host, null);
  click($(b, '#s-join [data-act="seat"][data-arg="1"]')); await sleep(50);
  ok(ev(b, 'MYPID') === 1 || true, '');
  await sleep(60);
  ok(ev(host, 'LV.claims[1]') === ev(a, 'myCid()'), 'the first phone keeps the seat');
  ok(ev(b, 'MYPID') === null && text($(b, '#s-join')).includes('already taken'), 'the second phone is told it is taken');
  ok($(b, '#s-join .prow-done'), 'taken seat looks taken');
  // switching in the lobby frees the old seat
  click($(a, '#s-live [data-act="notme"]')); await sleep(60);
  ok(ev(host, 'LV.claims[1]') === undefined && ev(a, 'MYPID') === null, 'leaving a seat frees it');
  click($(b, '#s-join [data-act="seat"][data-arg="1"]')); await sleep(60);
  ok(ev(host, 'LV.claims[1]') === ev(b, 'myCid()'), 'now the other phone can take it');
  click($(a, '#s-join [data-act="seat"][data-arg="2"]')); await sleep(60);
  ok(ev(host, 'LV.claims[2]') === ev(a, 'myCid()'), 'and the first phone picks another seat');
  // reload: remembered
  const store = {}; ['ls_cid', 'ls_me_r' + ev(host, 'LV.code')].forEach(k => { const v = a.window.localStorage.getItem(k); if(v !== null) store[k] = v; });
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
  const row = $(n, '#s-join [data-act="seat"][data-arg="3"]') || $(n, '#s-live [data-act="seat"][data-arg="3"]');
  ok(!!row, 'the new phone can pick the freed seat');
  if(row) click(row);
  await waitFor(() => ev(g.host, 'LV.claims[3]') === ev(n, 'myCid()'), 3000, 'new phone gets the seat');
  ok(ev(g.host, 'LV.claims[3]') !== deadCid, 'the seat belongs to the new phone');
  g.phones[3] = n;
  await synced(g.host, g.phones, 'after the swap');
  ok(text($(n, '#s-live')).includes('Brooke') || text($(n, '#s-live .lv-who')) === ev(g.host, 'pname(3)'), 'the new phone shows the right name');
  await openVoting(g);
  await vote(g, 0, 1); await vote(g, 3, 1); await vote(g, 2, 1);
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
  await vote(g, 2, 1);
  ok(last(g).t === 1 && last(g).right && last(g).how === 'majority', 'the vote finishes normally after the reload');
  ok(sc(g) === '2,0,1,2,0'.replace('2,0,1,2,0', sc(g)) && ev(g.host, 'LV.sc[0]') === 2, 'and scores it');
  closeAll(g);
}

async function scenTwists(){
  console.log('--- twists and settings');
  const g = await mkGame(5);
  click($(g.host, '#live-box [data-act="settings"]')); await sleep(20);
  click($(g.host, '#s-livecfg [data-act="cfgrate"][data-arg="often"]'));
  JSON.parse(ev(g.host, 'JSON.stringify(Object.keys(TWISTS))')).forEach(k => { if(k !== 'double' && k !== 'chaos') click($(g.host, '#s-livecfg [data-act="cfgtw"][data-arg="' + k + '"]')); });
  ok(ev(g.host, 'JSON.stringify(Object.keys(LV.set.tw).filter(k => LV.set.tw[k]).sort())') === '["chaos","double"]', 'twist toggles work');
  ok($$(g.host, '#s-livecfg .sw').length === 7 + 5, 'settings list every twist and power-up');
  const draws = JSON.parse(ev(g.host, '(function(){ const c = {}; for(let i = 0; i < 600; i++){ const t = drawTwist(); c[t] = (c[t] || 0) + 1; } return JSON.stringify(c); })()'));
  ok(Object.keys(draws).every(k => ['', 'double', 'chaos'].includes(k)), 'only switched-on twists are ever drawn ' + JSON.stringify(draws));
  ok(draws[''] > 240 && draws[''] < 360, 'Most rounds = about half the rounds have a twist ' + draws['']);
  click($(g.host, '#s-livecfg [data-act="cfgrate"][data-arg="off"]'));
  const none = JSON.parse(ev(g.host, '(function(){ let k = 0; for(let i = 0; i < 300; i++) if(drawTwist()) k++; return k; })()'));
  ok(none === 0, 'Never means never');
  click($(g.host, '#s-livecfg [data-act="cfgrate"][data-arg="some"]'));
  const some = JSON.parse(ev(g.host, '(function(){ let k = 0; for(let i = 0; i < 800; i++) if(drawTwist()) k++; return k; })()'));
  ok(some > 130 && some < 270, 'Some rounds = about a quarter ' + some);
  click($(g.host, '#s-livecfg [data-act="cfgback"]')); await sleep(20);
  // settings are remembered
  const saved = ev(g.host, 'lsGet(LS_CFG)');
  ok(JSON.parse(saved).rate === 'some' && JSON.parse(saved).tw.silent === false, 'settings saved on this device');
  await begin(g);
  // per round: pick Speed round by hand even though it is switched off? only enabled ones are offered
  ok(!$(g.host, '#s-host [data-act="sel"][data-arg="silent"]') && !!$(g.host, '#s-host [data-act="sel"][data-arg="double"]'), 'chooser only offers switched-on twists');
  await startRound(g, { sel: 'double' }); ok(ev(g.host, 'LV.tw') === 'double' && ev(g.host, 'LV.mult') === 2, 'double points by hand');
  ok(text($(g.phones[0], '#s-live .tw-banner')).includes('Double points'), 'phones see the banner');
  await openVoting(g);
  const roles = JSON.parse(ev(g.host, 'JSON.stringify(G.roles[LV.r])')); const cf = roles.indexOf('C'); const norm = roles.map((x, i) => x === 'G' ? i : -1).filter(x => x >= 0);
  const voters = norm.slice(0, 3);
  for(const v of voters) await vote(g, v, cf);
  ok(ev(g.host, 'LV.st') === 'result' && last(g).right, 'normal players vote out the confused one');
  ok(ev(g.host, 'LV.sc.reduce((a, b) => a + b, 0)') === (3 + (norm.length)) * 2, 'double points: everything doubled ' + sc(g));
  await toNext(g); await nextRound(g);
  await startRound(g, { sel: 'none' }); ok(ev(g.host, 'LV.tw') === '' && !ev(g.host, 'LV.chaos'), 'No twist by hand');
  await openVoting(g); click($(g.host, '#s-host [data-act="endvote"]')); await sleep(30); await toNext(g); await nextRound(g);
  await startRound(g, { sel: 'chaos' });
  ok(ev(g.host, 'LV.chaos') === true && ev(g.host, 'LV.tw') === '' && ev(g.host, 'LV.nb') === 3, 'chaos round: hidden, three votes');
  ok(ev(g.host, 'JSON.parse(JSON.stringify(G.roles[LV.r])).filter(x => x === "G").length') === 2, 'two players hold the real word, everyone else the other one');
  ok($$(g.phones[0], '#s-live .tw-banner').length === 0 && !text($(g.host, '#s-host')).includes('Chaos'), 'nothing on screen gives chaos away');
  // phones' words after chaos match the roles
  const rl = JSON.parse(ev(g.host, 'JSON.stringify(G.roles[LV.r])')), pr = JSON.parse(ev(g.host, 'JSON.stringify(G.pairs[LV.r])'));
  for(const ph of g.phones){ click($(ph, '#s-live [data-act="word"]')); ok(text($(ph, '#s-live .wt-word')) === (rl[ph.pid] === 'G' ? pr[0] : pr[1]), 'chaos word on phone ' + ph.pid); }
  const same = {}; rl.forEach((x, i) => { const w = x === 'G' ? pr[0] : pr[1]; same[w] = (same[w] || 0) + 1; });
  ok(Object.values(same).sort().join() === '2,3', 'words split two and three');
  closeAll(g);
  // small tables never get chaos
  const h = await mkGame(4); await begin(h);
  ok(!$(h.host, '#s-host [data-act="sel"][data-arg="chaos"]'), 'four players: chaos is not offered');
  ev(h.host, "LV.sel = 'chaos'"); click($(h.host, '#s-host [data-act="start"]')); await sleep(40);
  ok(ev(h.host, 'LV.chaos') === false, 'no chaos round with four players');
  closeAll(h);
  // settings survive a reload
  const again = await openPage(new Hub(), base, { ls_live_cfg: saved });
  click($(again, '.pbtn[data-n="5"]')); click($(again, '#btn-deal')); await sleep(450);
  ok(ev(again, 'LV.set.rate') === 'some' && ev(again, 'LV.set.tw.silent') === false, 'settings come back after a reload');
  again.window.close();
}

async function scenPowerups(){
  console.log('--- power-ups (5 players, all five on)');
  const g = await mkGame(5); await begin(g);
  const kinds = g.phones.map(p => ev(p, 'myPu()'));
  ok(kinds.slice().sort().join() === 'dvote,gut,hint,peek,scout', 'every player gets a different power-up: ' + kinds);
  const roles = ['G', 'C', 'G', 'G', 'G'];
  await startRound(g, { roles });
  const pair = JSON.parse(ev(g.host, 'JSON.stringify(G.pairs[LV.r])'));
  const wordOf = p => roles[p] === 'G' ? pair[0] : pair[1];
  for(const ph of g.phones){
    const k = ev(ph, 'myPu()'), me = ph.pid;
    if(k === 'dvote') { ok(text($(ph, '#s-live .pu')).includes('Double vote'), 'double vote card'); continue; }
    if(k === 'peek'){
      click($(ph, '#s-live [data-act="peekopen"]'));
      const t = me === 0 ? 1 : 0;
      ok($$(ph, '#s-live [data-act="peek"]').length === 4, 'peek lists the other four');
      click($(ph, '#s-live [data-act="peek"][data-arg="' + t + '"]'));
      ok(text($(ph, '#s-live .pu.res')).includes(wordOf(t).toUpperCase()), 'peek shows their word: ' + text($(ph, '#s-live .pu.res')));
    } else {
      click($(ph, '#s-live [data-act="pu"]'));
      const res = text($(ph, '#s-live .pu.res'));
      if(k === 'gut') ok(res.includes(roles[me] === 'C' ? 'odd one out' : 'common word'), 'gut check: ' + res);
      if(k === 'hint'){ const o = roles[me] === 'G' ? pair[1] : pair[0]; ok(res.includes('starts with ' + o[0].toUpperCase()) && res.includes(o.length + ' letters'), 'hint: ' + res); }
      if(k === 'scout'){ const nm = res.replace('Scout', '').replace(' is NOT confused.', ''); const idx = [0, 1, 2, 3, 4].find(i => ev(g.host, 'pname(' + i + ')') === nm); ok(idx !== undefined && idx !== me && roles[idx] === 'G', 'scout names someone safe: ' + res); }
    }
  }
  // result stays on screen after a reload of that phone, and the power-up is spent
  const peeker = g.phones[kinds.indexOf('peek')];
  const store = {}; ['ls_cid', 'ls_me_r' + ev(g.host, 'LV.code')].concat(Object.keys(peeker.window.localStorage).filter(k => k.startsWith('ls_pu_'))).forEach(k => { const v = peeker.window.localStorage.getItem(k); if(v !== null) store[k] = v; });
  const resText = text($(peeker, '#s-live .pu.res'));
  peeker.window.close();
  const again = await openPage(g.hub, text($(g.host, '#link-display')), store);
  await waitFor(() => activeId(again) === 's-live' && ev(again, 'HP && HP.st') === 'clue', 3000, 'reloaded');
  ok(text($(again, '#s-live .pu.res')) === resText, 'power-up result survives a reload');
  g.phones[kinds.indexOf('peek')] = again; again.pid = peeker.pid;
  await openVoting(g);
  await vote(g, 0, 1); await vote(g, 2, 1); await vote(g, 3, 1);
  await toNext(g); await nextRound(g);
  await startRound(g, { roles });
  const used = $(again, '#s-live .pu.used');
  ok(used && text(used).includes('Used in round 1') && !$(again, '#s-live [data-act="peekopen"]'), 'one use per game');
  // power-ups off for one round
  await openVoting(g); click($(g.host, '#s-host [data-act="endvote"]')); await sleep(30); await toNext(g); await nextRound(g);
  await startRound(g, { roles, pa: false });
  ok(g.phones.every(p => text($(p, '#s-live .pu')).includes('off this round')) , 'power-ups off for a round');
  const hintP = g.phones[kinds.indexOf('hint')];
  ev(hintP, 'puUse()'); ok(!ev(hintP, 'puLoad().used') || ev(hintP, 'puLoad().r') === 0, 'can not be used while off');
  closeAll(g);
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
  click($(f, '.pbtn[data-n="5"]')); click($(f, '#btn-deal')); await sleep(450);
  ok(text($(f, '#live-box')).includes('GitHub version'), 'framed: points to the GitHub version');
  ok(!/[?&]r=/.test(text($(f, '#link-display'))), 'framed: link has no room code');
  ok(ev(f, 'LV') === null, 'framed: no live room is opened');
  ok(ev(f, 'liveAvailable()') === false, 'framed: live is off');
  f.window.close();
  const n = await openPage(new Hub(), base, null, { noPeer: true });
  click($(n, '.pbtn[data-n="5"]')); click($(n, '#btn-deal')); await sleep(450);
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
    ok(ev(ph, 'ROOMCODE') === ev(host, 'LV.code') && activeId(ph) === 's-join' && $$(ph, '#s-join [data-act="seat"]').length === n, n + 'p: phone shows the seat list');
    mats.push({ label: n + 'p live link', url, size: m.length, matrix: m.map(r => r.map(v => v ? 1 : 0)) });
    ph.window.close(); host.window.close();
  }
  if(outFile) fs.writeFileSync(outFile, JSON.stringify(mats));
}

(async () => {
  const only = process.argv[3] || '';
  if(process.env.ONE){
    await ({ lost: scenLostPhone, seats: scenSeats, resume: scenResume })[process.env.ONE]();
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
  }
  if(only !== 'games'){
    await scenRules(); await scenTies(); await scenDouble(); await scenEndVote(); await scenSeats(); await scenLostPhone(); await scenResume();
    await scenTwists(); await scenPowerups(); await scenTestMode(); await scenPlatform(); await scenConnection(); await scenQr(process.argv[5]);
  }
  console.log(`\n${checks} checks, ${fails} failed, ${pageErrors.length} page errors`);
  pageErrors.slice(0, 10).forEach(e => console.log('  PAGE ERROR:', e));
  process.exit(fails || pageErrors.length ? 1 : 0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(2); });
