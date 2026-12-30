const { JSDOM } = require(process.env.JSDOM_PATH || 'jsdom');
const fs = require('fs');
const html = fs.readFileSync(process.argv[2], 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (c, l) => { checks++; if(!c){ fails++; console.log('  FAIL:', l); } };
const core = g => JSON.stringify({ n: g.nPlayers, m: g.mission, p: g.pairs, r: g.roles });
const base = 'https://danecollins2000.github.io/Scattegories/little-secret/';

async function open(url, before){
  const d = new JSDOM(html, { runScripts: 'dangerously', url, pretendToBeVisual: true, beforeParse: before });
  await sleep(80);
  return d;
}
async function deal(n){
  const d = await open(base);
  d.window.document.querySelector('.pbtn[data-n="' + n + '"]').click();
  d.window.document.getElementById('btn-usual').click();
  d.window.document.getElementById('btn-deal').click();
  await sleep(450);
  return d;
}

(async () => {
  console.log('--- old-format links (base64 JSON, may contain + and /) still open');
  const a = await deal(6);
  a.window.eval("G.pairs[0]=['Zz>>>>>>','Yy???']; G.pairs[3]=['AC/DC','Rock>>']");
  const want = core(a.window.eval('G'));
  const v1 = a.window.eval(`(function(){
    const rolesB64 = btoa(G.roles.map(r => r.join('')).join(''));
    const pairsB64 = btoa(unescape(encodeURIComponent(JSON.stringify(G.pairs))));
    return G.nPlayers + '.' + MISSIONS.indexOf(G.mission) + '.' + rolesB64 + '.' + pairsB64;
  })()`);
  ok(v1.includes('+'), 'the old-format test code really has a + in it');
  for (const variant of [v1, encodeURIComponent(v1), v1.replace(/\+/g, '%2B'), v1.replace(/\+/g, ' ')]) {
    const b = await open(base + '?g=' + variant);
    ok(b.window.document.getElementById('s-join').classList.contains('active'), 'old link opens: ' + variant.slice(0, 24));
    ok(core(b.window.eval('G')) === want, 'old link restores the exact game: ' + variant.slice(0, 24));
  }

  console.log('--- new-format links with awkward custom words');
  const words = [['AC/DC', 'Rock>>'], ['A.B', 'C~D'], ["Rock 'n' Roll", 'Say (what)'], ['100%', 'a+b'], ['Cafe\u0301', '\u00dcber'], ['Q&A', 'FAQ?#'], ['\u{1F355} Pizza', '\u{1F32E} Taco'], ['x*y!', 'a b  c']];
  for (const n of [3, 4, 5, 6, 7]) {
    const d = await deal(n);
    words.forEach((w, i) => d.window.eval('G.pairs[' + i + '] = ' + JSON.stringify(w)));
    const code = d.window.eval('encodeGame()');
    const w2 = core(d.window.eval('G'));
    for (const form of [code, code.replace(/%/g, '%25').replace(/%25([0-9A-F]{2})/g, '%$1')]) {
      const e = await open(base + '?g=' + form + '&p=1');
      ok(e.window.document.getElementById('s-join').classList.contains('active'), n + 'p: awkward words open');
      ok(core(e.window.eval('G')) === w2, n + 'p: awkward words restored exactly');
    }
  }
  console.log(checks + ' checks, ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
})();
