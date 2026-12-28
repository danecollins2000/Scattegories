const { JSDOM } = require(process.env.JSDOM_PATH || 'jsdom');
const fs = require('fs');
const html = fs.readFileSync(process.argv[2], 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (c, l) => { checks++; if(!c){ fails++; console.log('  FAIL:', l); } };
(async () => {
  const base = 'https://danecollins2000.github.io/Scattegories/little-secret/';
  const a = new JSDOM(html, { runScripts: 'dangerously', url: base, pretendToBeVisual: true });
  await sleep(50);
  a.window.document.querySelector('.pbtn[data-n="6"]').click();
  a.window.document.getElementById('btn-deal').click();
  await sleep(450);
  a.window.eval("G.pairs[0]=['Zz>>>>>>','Yy???']; G.pairs[3]=['AC/DC','Rock>>']");
  const code = a.window.eval('encodeGame()');
  ok(code.includes('+'), 'test code really has a + in it: ' + code.slice(0, 60));
  const core = g => JSON.stringify({n: g.nPlayers, m: g.mission, p: g.pairs, r: g.roles});
  const want = core(a.window.eval('G'));
  for (const variant of [code, encodeURIComponent(code), code.replace(/\+/g, '%2B')]) {
    const b = new JSDOM(html, { runScripts: 'dangerously', url: base + '?g=' + variant + '&v=p', pretendToBeVisual: true });
    await sleep(80);
    const joined = b.window.document.getElementById('s-join').classList.contains('active');
    ok(joined, 'join screen opens for ' + variant.slice(0, 30));
    ok(core(b.window.eval('G')) === want, 'game restored exactly for ' + variant.slice(0, 30));
  }
  const c = new JSDOM(html, { runScripts: 'dangerously', url: base + '?g=' + code.replace(/\+/g, ' '), pretendToBeVisual: true });
  await sleep(80);
  ok(core(c.window.eval('G')) === want, 'a + that turned into a space still restores');
  console.log(checks + ' checks, ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
})();
