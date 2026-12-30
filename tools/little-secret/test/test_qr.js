const { JSDOM } = require(process.env.JSDOM_PATH || 'jsdom');
const fs = require('fs');
const html = fs.readFileSync(process.argv[2], 'utf8');
const outFile = process.argv[3];
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (c, l) => { checks++; if(!c){ fails++; console.log('  FAIL:', l); } };
const core = g => JSON.stringify({ n: g.nPlayers, m: g.mission, p: g.pairs, r: g.roles });
const base = 'https://danecollins2000.github.io/Scattegories/little-secret/';
const click = el => el.dispatchEvent(new el.ownerDocument.defaultView.MouseEvent('click', { bubbles: true }));
async function open(url, before){
  const d = new JSDOM(html, { runScripts: 'dangerously', url, pretendToBeVisual: true, beforeParse: before });
  await sleep(80);
  return d;
}
async function deal(n, before, usual){
  const d = await open(base, before);
  d.window.document.querySelector('.pbtn[data-n="' + n + '"]').click();
  if(usual) d.window.document.getElementById('btn-usual').click();   // otherwise the names stay empty (Player 1, Player 2...)
  d.window.document.getElementById('btn-deal').click();
  await sleep(450);
  return d;
}

(async () => {
  const qrJobs = [];
  let maxLen = 0, minLen = 1e9;

  console.log('--- every bank pair, both orders, survives the short link');
  {
    const d = await open(base);
    const res = d.window.eval(`(function(){
      let bad = 0, total = 0;
      const mk = pairs => ({ nPlayers: 5, mission: MISSIONS[0], pairs, roles: Array.from({length:20}, () => ['G','G','C','G','G']) });
      for(let i = 0; i < ALL_PAIRS.length; i += 20){
        for(const flip of [0, 1]){
          const pairs = [];
          for(let k = 0; k < 20; k++){ const bp = ALL_PAIRS[(i + k) % ALL_PAIRS.length]; pairs.push(flip ? [bp[1], bp[0]] : [bp[0], bp[1]]); }
          G = mk(pairs);
          const back = decodeGame(encodeGame());
          total++;
          if(!back || JSON.stringify(back.pairs) !== JSON.stringify(pairs)) bad++;
        }
      }
      return { bad, total, n: ALL_PAIRS.length };
    })()`);
    ok(res.bad === 0, res.bad + ' of ' + res.total + ' bank batches failed to round-trip');
    console.log('   ' + res.n + ' pairs, ' + res.total + ' batches checked');
  }

  for(const n of [3, 4, 5, 6, 7]){
    console.log('--- ' + n + ' players: lobby, link, QR');
    const g = await deal(n);
    const d = g.window.document;
    ok(d.getElementById('s-lobby').classList.contains('active'), n + 'p: lobby opens');
    ok(!d.getElementById('qr-frame').hidden && d.getElementById('qr-frame').querySelector('svg path'), n + 'p: QR shown');
    const link = d.getElementById('link-display').textContent;
    ok(link.indexOf(base + '?g=2.') === 0 && /&p=1$/.test(link), n + 'p: link is short format + player flag: ' + link.slice(0, 80));
    ok(/^[A-Za-z0-9.\-_~%:\/?=&]+$/.test(link), n + 'p: link uses URL-safe characters only');
    maxLen = Math.max(maxLen, link.length); minLen = Math.min(minLen, link.length);
    const G0 = core(g.window.eval('G'));
    qrJobs.push({ label: n + 'p deal', url: link });

    const j = await open(link.slice(base.length - base.length));
    ok(j.window.document.getElementById('s-join').classList.contains('active'), n + 'p: link opens the join screen');
    ok(core(j.window.eval('G')) === G0, n + 'p: joined device has the exact same game');
    ok(j.window.document.getElementById('join-btn-master').style.display === 'none', n + 'p: player link hides Master Card');
    ok(j.window.document.querySelectorAll('#join-player-list .prow').length === n, n + 'p: ' + n + ' names listed');
    const noP = await open(link.replace(/&p=1$/, ''));
    ok(noP.window.document.getElementById('join-btn-master').style.display !== 'none', n + 'p: link without the flag still has Master Card');

    console.log('   remember who I am');
    const jd = j.window.document;
    ok(jd.getElementById('join-me').hidden, n + 'p: no banner for a new device');
    click(jd.querySelector('#join-player-list .prow[data-player="1"]'));
    ok(jd.getElementById('s-card').classList.contains('active'), n + 'p: card screen opens');
    click(jd.getElementById('btn-show-card'));
    j.window.eval('showMeBanner()');
    ok(!jd.getElementById('join-me').hidden && jd.getElementById('join-me-name').textContent === "You're Player 2", n + 'p: banner names the remembered player');
    click(jd.getElementById('btn-card-back'));
    click(jd.getElementById('btn-join-me'));
    ok(jd.getElementById('s-card').classList.contains('active') && j.window.eval('currentPlayer') === 1, n + 'p: banner button opens that card');
    ok(!jd.getElementById('reveal-overlay').classList.contains('hidden'), n + 'p: card is covered until tapped');
    click(jd.getElementById('btn-card-back'));
    click(jd.getElementById('btn-join-notme'));
    ok(jd.getElementById('join-me').hidden && j.window.eval('loadMe()') === null, n + 'p: Not me clears it');
    const stored = j.window.eval('localStorage.getItem(meKey())');
    ok(stored === null, n + 'p: nothing left in storage after Not me');

    console.log('   host can resume');
    const saved = g.window.localStorage.getItem('ls_host_game');
    ok(!!saved, n + 'p: host game saved');
    const r = await open(base, w => w.localStorage.setItem('ls_host_game', saved));
    const rb = r.window.document.getElementById('btn-resume');
    ok(!rb.hidden && rb.textContent.indexOf(n + ' players') >= 0, n + 'p: resume button shown');
    click(rb);
    ok(r.window.document.getElementById('s-lobby').classList.contains('active'), n + 'p: resume opens the lobby');
    ok(core(r.window.eval('G')) === G0, n + 'p: resumed game is identical');
    ok(r.window.document.getElementById('link-display').textContent === link, n + 'p: same link after resume');
    const old = JSON.stringify({ g: JSON.parse(saved).g, t: Date.now() - 13 * 3600 * 1000 });
    const r2 = await open(base, w => w.localStorage.setItem('ls_host_game', old));
    ok(r2.window.document.getElementById('btn-resume').hidden, n + 'p: a game from 13 hours ago is not offered');

    console.log('   edits keep link, QR and saved game current');
    click(d.getElementById('lobby-btn-edit'));
    click(d.querySelector('.erow[data-r="2"] [data-act="sel"]'));
    click(d.getElementById('btn-swap-selected'));
    const link2 = d.getElementById('link-display').textContent;
    ok(link2 !== link, n + 'p: link changes after a swap');
    const G1 = core(g.window.eval('G'));
    ok(core(g.window.eval('decodeGame(' + JSON.stringify(link2.split('?g=')[1]) + ')')) === G1, n + 'p: new link decodes to the edited game');
    ok(JSON.parse(g.window.localStorage.getItem('ls_host_game')).g === link2.split('?g=')[1].split('&')[0], n + 'p: saved game follows the edit');
    qrJobs.push({ label: n + 'p after swap', url: link2 });
  }

  console.log('--- links with the usual names typed at setup');
  for(const n of [3, 5, 7]){
    const g = await deal(n, undefined, true);
    const link = g.window.document.getElementById('link-display').textContent;
    ok(link.indexOf(base + '?g=2.') === 0 && /&p=1&n=[A-Za-z0-9.\-_~%]+$/.test(link), n + 'p names: link ends with &p=1&n=...: ' + link.slice(-60));
    ok(/^[A-Za-z0-9.\-_~%:\/?=&]+$/.test(link), n + 'p names: URL-safe characters only');
    qrJobs.push({ label: n + 'p deal with names', url: link });
    maxLen = Math.max(maxLen, link.length);
    const j = await open(link);
    const rows = Array.from(j.window.document.querySelectorAll('#join-player-list .prow')).map(r => r.textContent.replace(/\s+/g, ' '));
    const want = g.window.eval('getNames(' + n + ')');
    ok(rows.length === n && want.every((w, i) => rows[i].indexOf(w) >= 0), n + 'p names: the join list shows the typed names: ' + rows.join(' / '));
    ok(core(j.window.eval('G')) === core(g.window.eval('G')), n + 'p names: same game as without names');
    const noN = await open(link.replace(/&n=.*$/, ''));
    ok(Array.from(noN.window.document.querySelectorAll('#join-player-list .prow')).every((r, i) => r.textContent.indexOf('Player ' + (i + 1)) >= 0), n + 'p names: a link without &n= calls the seats Player N');
    const saved = g.window.localStorage.getItem('ls_host_game');
    const r = await open(base, w => w.localStorage.setItem('ls_host_game', saved));
    r.window.document.getElementById('btn-resume').click();
    ok(r.window.document.getElementById('link-display').textContent === link, n + 'p names: same link, with names, after resume');
  }

  console.log('--- custom words and a QR that has to hold them');
  {
    const g = await deal(7);
    g.window.eval(`G.pairs[0]=['Ice Cream Sundae with Extra Hot Fudge','Banana Split Sundae Supreme']; G.pairs[1]=['Rock \\'n\\' Roll','Disco (70s)']; G.pairs[2]=['\\u{1F355} Pizza Night','Taco Tuesday']`);
    g.window.eval('buildLobbyScreen()');
    const link = g.window.document.getElementById('link-display').textContent;
    ok(!g.window.document.getElementById('qr-frame').hidden, 'QR for a game with custom words');
    ok(core(g.window.eval('decodeGame(' + JSON.stringify(link.split('?g=')[1]) + ')')) === core(g.window.eval('G')), 'custom words survive');
    maxLen = Math.max(maxLen, link.length);
    qrJobs.push({ label: '7p all-custom words', url: link });
    const allCustom = g.window.eval(`(function(){ for(let r=0;r<20;r++) G.pairs[r]=['Custom word number '+r+' alpha','Custom word number '+r+' bravo']; return makeShareURL(); })()`);
    qrJobs.push({ label: '7p 20 custom pairs (worst case)', url: allCustom });
    console.log('   worst case link length: ' + allCustom.length);
  }

  console.log('--- a code from a different word bank');
  {
    const g = await deal(5);
    const link = g.window.document.getElementById('link-display').textContent;
    const parts = link.split('?g=')[1].split('&')[0].split('.');
    parts[3] = 'zzzzzz';
    const bad = await open(base + '?g=' + parts.join('.') + '&p=1');
    ok(bad.window.document.getElementById('s-home').classList.contains('active'), 'mismatched bank lands on home');
    const note = bad.window.document.getElementById('home-note');
    ok(!note.hidden && note.textContent.indexOf('different version') >= 0, 'friendly message for an old code: ' + note.textContent);
    const junk = await open(base + '?g=2.5.0.abc.def.ghi&p=1');
    ok(junk.window.document.getElementById('s-home').classList.contains('active') && !junk.window.document.getElementById('home-note').hidden, 'junk link lands on home with a message');
    const missing = await open(base + '?v=1798486452123');
    ok(missing.window.document.getElementById('s-home').classList.contains('active') && missing.window.document.getElementById('home-note').hidden, 'shelf cache-buster link opens home quietly');
  }

  console.log('--- SVG really draws the QR matrix');
  {
    const d = await open(base);
    const mats = [];
    for(const job of qrJobs){
      const m = JSON.parse(d.window.eval('JSON.stringify(qrMatrix(' + JSON.stringify(job.url) + '))'));
      const svg = d.window.eval('qrSvg(' + JSON.stringify(job.url) + ')');
      const n = m.length, q = 4;
      const grid = Array.from({ length: n }, () => Array(n).fill(false));
      const dpath = /<path d="([^"]*)"/.exec(svg)[1];
      for(const mm of dpath.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)){
        const x = +mm[1] - q, y = +mm[2] - q, w = +mm[3];
        for(let i = 0; i < w; i++) grid[y][x + i] = true;
      }
      ok(JSON.stringify(grid) === JSON.stringify(m), 'SVG matches matrix: ' + job.label);
      ok(new RegExp('viewBox="0 0 ' + (n + 8) + ' ' + (n + 8) + '"').test(svg), 'viewBox has 4-module quiet zone: ' + job.label);
      mats.push({ label: job.label, url: job.url, size: n, matrix: m.map(r => r.map(v => v ? 1 : 0)) });
    }
    fs.writeFileSync(outFile, JSON.stringify(mats));
    console.log('   QR sizes: ' + mats.map(m => m.label + ' ' + m.size + 'x' + m.size + ' (' + m.url.length + ' chars)').slice(0, 12).join('; '));
  }

  console.log('link length, normal games: ' + minLen + ' to ' + maxLen);
  console.log(checks + ' checks, ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
})();
