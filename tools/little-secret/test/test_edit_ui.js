const { JSDOM } = require(process.env.JSDOM_PATH || 'jsdom');
const fs = require('fs');
const html = fs.readFileSync(process.argv[2], 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

let fails = 0, checks = 0;
function ok(cond, label){ checks++; if(!cond){ fails++; console.log('  FAIL:', label); } }

async function newGame(n, flagInClaude){
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://example.test/play.html', pretendToBeVisual: true });
  const w = dom.window;
  const errors = [];
  w.addEventListener('error', e => errors.push(e.message));
  await sleep(50);
  w.document.querySelector('.pbtn[data-n="' + n + '"]').click();
  w.document.getElementById('btn-usual').click();
  w.document.getElementById('btn-deal').click();
  await sleep(450);
  if(flagInClaude !== undefined) w.eval('IN_CLAUDE = ' + flagInClaude);
  return { w, d: w.document, errors, G: () => JSON.parse(w.eval('JSON.stringify(G)')) };
}
const click = (el) => el.dispatchEvent(new el.ownerDocument.defaultView.MouseEvent('click', { bubbles: true }));
const sameJSON = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  for(const n of [5, 6, 7]){
    console.log('--- ' + n + ' players');
    const { w, d, errors, G } = await newGame(n, false);
    const g0 = G();

    ok(!!d.getElementById('lobby-btn-edit'), 'Edit Pairs row on the lobby');
    click(d.getElementById('lobby-btn-edit'));
    ok(d.getElementById('s-edit').classList.contains('active'), 'edit screen opens straight from the lobby');
    ok(!d.getElementById('s-master').classList.contains('active'), 'master card was never opened');
    ok(d.querySelectorAll('#edit-list .erow').length === 20, '20 rows listed');
    ok(d.getElementById('btn-swap-selected').disabled, 'swap disabled with none ticked');

    const sorted = [g0.pairs[0][0], g0.pairs[0][1]].sort((a, b) => a.localeCompare(b)).join('/');
    ok(d.querySelector('.erow[data-r="0"] .ewords').textContent === sorted, 'collapsed rows list words alphabetically');
    ok(d.getElementById('edit-list').textContent.indexOf('Confused') < 0 && d.getElementById('edit-list').textContent.indexOf('Normal') < 0, 'collapsed list never says Normal or Confused');

    const pick = [1, 4, 9];
    pick.forEach(r => click(d.querySelector('.erow[data-r="' + r + '"] [data-act="sel"]')));
    ok(d.getElementById('btn-swap-selected').textContent === 'Swap 3 rounds for new pairs', 'swap button label');
    const linkBefore = d.getElementById('link-display').textContent;
    click(d.getElementById('btn-swap-selected'));
    const g1 = G();
    pick.forEach(r => ok(!sameJSON(g1.pairs[r], g0.pairs[r]), 'round ' + (r + 1) + ' changed'));
    for(let r = 0; r < 20; r++){
      if(pick.indexOf(r) < 0) ok(sameJSON(g1.pairs[r], g0.pairs[r]), 'round ' + (r + 1) + ' untouched');
      ok(sameJSON(g1.roles[r], g0.roles[r]), 'roles unchanged in round ' + (r + 1));
    }
    ok(new Set(g1.pairs.flat().map(x => x.toLowerCase())).size === 40, 'no duplicate words after swap');
    const linkAfter = d.getElementById('link-display').textContent;
    ok(linkAfter !== linkBefore, 'lobby link updated');
    const decoded = w.eval('decodeGame(' + JSON.stringify(linkAfter.split('?g=')[1]) + ')');
    ok(sameJSON(decoded.pairs, g1.pairs) && sameJSON(decoded.roles, g1.roles), 'new link decodes to the edited game');
    ok(d.getElementById('edit-note').textContent.indexOf('Swapped rounds 2, 5, 10') === 0, 'swap note');

    console.log('   blind editing');
    const r2 = 2;
    const before2 = G();
    click(d.querySelector('.erow[data-r="2"] [data-act="edit"]'));
    ok(!!d.getElementById('ed-w1') && !!d.getElementById('ed-w2'), 'editor opens with neutral Word 1 / Word 2 boxes');
    ok(!d.getElementById('ed-good') && !d.getElementById('ed-conf'), 'no Normal word / Confused word boxes by default');
    ok(d.querySelectorAll('#ed-chips').length === 0 && d.querySelectorAll('.echip.g, .echip.c').length === 0, 'no per-player role chips by default');
    const editorText = d.querySelector('.erow[data-r="2"] .eeditor').textContent;
    ok(!/Normal word|Confused word|· Normal|· Confused/.test(editorText), 'editor text does not reveal roles');
    const boxVals = [d.getElementById('ed-w1').value, d.getElementById('ed-w2').value];
    ok(sameJSON(boxVals, [before2.pairs[2][0], before2.pairs[2][1]].sort((a, b) => a.localeCompare(b))), 'boxes are in alphabetical order');
    const normalBox = boxVals.indexOf(before2.pairs[2][0]) === 0 ? 'ed-w1' : 'ed-w2';
    const confBox = normalBox === 'ed-w1' ? 'ed-w2' : 'ed-w1';
    d.getElementById(normalBox).value = '  Pizza   Rolls ';
    d.getElementById(confBox).value = 'Bagel Bites';
    click(d.querySelector('[data-act="save"]'));
    const g2 = G();
    ok(sameJSON(g2.pairs[2], ['Pizza Rolls', 'Bagel Bites']), 'words saved into the right hidden slots: ' + JSON.stringify(g2.pairs[2]));
    ok(sameJSON(g2.roles[2], before2.roles[2]), 'roles for that round are untouched');
    ok(!d.getElementById('ed-w1'), 'editor closed after save');
    const goodPlayer = g2.roles[2].indexOf('G');
    const names = w.eval('getNames(' + n + ')');
    for(let p = 0; p < n; p++){
      w.eval('renderCard(' + p + ')');
      const words = Array.from(d.querySelectorAll('#game-card .card-word')).map(x => x.textContent);
      const expectNormal = g2.roles[2][p] === 'G';
      ok(words[2] === (expectNormal ? 'Pizza Rolls' : 'Bagel Bites'), 'player ' + names[p] + ' sees the right word: ' + words[2]);
    }

    console.log('   blind random count');
    click(d.querySelector('.erow[data-r="3"] [data-act="edit"]'));
    ok(d.querySelectorAll('.echip.n').length === n, 'count chips: As dealt + 1..' + (n - 1));
    ok(d.querySelector('.echip.n.on').textContent === 'As dealt', 'As dealt is selected by default');
    click(d.querySelector('[data-act="cancel"]'));
    const countsSeen = new Set();
    for(let t = 0; t < 30; t++){
      click(d.querySelector('.erow[data-r="3"] [data-act="edit"]'));
      click(d.querySelector('.echip.n[data-k="' + (n - 1) + '"]'));
      d.getElementById('ed-w1').value = 'Alpha' + t; d.getElementById('ed-w2').value = 'Omega' + t;
      click(d.querySelector('[data-act="save"]'));
      const row = G().roles[3];
      ok(row.filter(x => x === 'C').length === n - 1 && row.filter(x => x === 'G').length === 1, 'picked ' + (n - 1) + ' confused -> exactly that many');
      countsSeen.add(row.indexOf('G'));
    }
    ok(countsSeen.size >= Math.min(n, 4), 'the one normal player varies at random (' + countsSeen.size + ' different players over 30 saves)');
    click(d.querySelector('.erow[data-r="3"] [data-act="edit"]'));
    ok(d.querySelector('.echip.n.on').textContent === 'As dealt', 'editor starts at As dealt every time it opens');
    click(d.querySelector('[data-act="cancel"]'));

    console.log('   revealing roles on purpose');
    const before5 = G();
    click(d.querySelector('.erow[data-r="5"] [data-act="edit"]'));
    d.getElementById('ed-w1').value = 'Typed One';
    click(d.querySelector('[data-act="reveal"]'));
    ok(!!d.getElementById('ed-good') && !!d.getElementById('ed-conf') && d.querySelectorAll('#ed-chips .echip').length === n, 'reveal shows labelled boxes and one chip per player');
    const shownGood = d.getElementById('ed-good').value, shownConf = d.getElementById('ed-conf').value;
    ok(shownGood.indexOf('Typed One') === 0 ? shownConf === before5.pairs[5][1] || shownConf === before5.pairs[5][0] : true, 'typed text kept across reveal');
    ok(shownGood === 'Typed One' || shownConf === 'Typed One', 'typed word survives the reveal');
    click(d.querySelector('[data-act="only1"]'));
    ok(d.querySelectorAll('#ed-chips .echip.g').length === 1 && d.querySelectorAll('#ed-chips .echip.c').length === n - 1, 'only 1 normal');
    click(d.querySelector('#ed-chips .echip.g'));
    ok(d.querySelectorAll('#ed-chips .echip.g').length === 0, 'tap toggles a chip');
    click(d.querySelector('[data-act="save"]'));
    ok(d.getElementById('ed-msg').textContent.indexOf('at least one normal') >= 0, 'all-confused refused');
    click(d.querySelector('#ed-chips .echip.c'));
    click(d.querySelector('[data-act="hide"]'));
    ok(!!d.getElementById('ed-w1') && d.querySelectorAll('#ed-chips').length === 0, 'Hide roles goes back to blind boxes');
    click(d.querySelector('[data-act="reveal"]'));
    d.getElementById('ed-good').value = 'Hot Dog'; d.getElementById('ed-conf').value = 'Corn Dog Stick';
    click(d.querySelector('[data-act="save"]'));
    const g5 = G();
    ok(sameJSON(g5.pairs[5], ['Hot Dog', 'Corn Dog Stick']), 'revealed edit saved words');
    ok(g5.roles[5].filter(x => x === 'G').length === 1 && g5.roles[5].filter(x => x === 'C').length === n - 1, 'revealed edit saved the chosen roles');
    ok(g5.roles[5].every(x => x === 'G' || x === 'C'), 'roles only G or C');
    w.eval('renderMaster()');
    ok(d.getElementById('master-table').textContent.indexOf('Hot Dog') >= 0, 'master card shows custom pair');

    console.log('   validation and safety');
    click(d.querySelector('.erow[data-r="6"] [data-act="edit"]'));
    d.getElementById('ed-w1').value = 'Pizza Rolls'; d.getElementById('ed-w2').value = 'Hot Pocket';
    click(d.querySelector('[data-act="save"]'));
    ok(d.getElementById('ed-msg').textContent.indexOf('round 3') >= 0, 'duplicate word across rounds refused');
    d.getElementById('ed-w1').value = 'Cat'; d.getElementById('ed-w2').value = 'cat';
    click(d.querySelector('[data-act="save"]'));
    ok(d.getElementById('ed-msg').textContent.indexOf('different') >= 0, 'same word twice refused');
    d.getElementById('ed-w1').value = '   ';
    click(d.querySelector('[data-act="save"]'));
    ok(d.getElementById('ed-msg').textContent.indexOf('both boxes') >= 0, 'blank refused');
    d.getElementById('ed-w1').value = '<b>Bold</b> "Q"'; d.getElementById('ed-w2').value = 'Plain';
    click(d.querySelector('[data-act="save"]'));
    ok(G().pairs[6].indexOf('<b>Bold</b> "Q"') >= 0, 'special characters saved as typed');
    w.eval('renderCard(0)');
    ok(d.querySelectorAll('#game-card b').length === 0, 'typed HTML is shown as text, not run');

    click(d.querySelector('.erow[data-r="7"] [data-act="edit"]'));
    const b1 = d.getElementById('ed-w1').value + '|' + d.getElementById('ed-w2').value;
    click(d.querySelector('[data-act="rand"]'));
    const b2 = d.getElementById('ed-w1').value + '|' + d.getElementById('ed-w2').value;
    ok(b1 !== b2, 'new random pair fills the boxes');
    const rp = [d.getElementById('ed-w1').value.toLowerCase(), d.getElementById('ed-w2').value.toLowerCase()];
    const others = new Set(); G().pairs.forEach((p, i) => { if(i !== 7){ others.add(p[0].toLowerCase()); others.add(p[1].toLowerCase()); } });
    ok(!others.has(rp[0]) && !others.has(rp[1]), 'random pair does not clash with other rounds');
    const roles7 = G().roles[7];
    click(d.querySelector('[data-act="save"]'));
    ok(sameJSON(G().roles[7], roles7), 'random pair in blind mode keeps roles');

    for(let r = 0; r < 20; r++){
      w.eval('renderCard(0)');
    }
    const rowHTML = d.querySelector('#game-card .card-row:nth-child(3)').outerHTML.replace(/>[^<]*</g, '><').replace(/\d+/g, '');
    const rowHTML2 = d.querySelector('#game-card .card-row:nth-child(9)').outerHTML.replace(/>[^<]*</g, '><').replace(/\d+/g, '');
    ok(rowHTML === rowHTML2, 'edited round has same markup as an untouched round');
    ok(!/edit|custom|chang|swap|updated/i.test(d.getElementById('game-card').textContent), 'no sign of editing on the card');

    click(d.getElementById('btn-edit-back'));
    ok(d.getElementById('s-lobby').classList.contains('active'), 'back returns to the lobby');
    click(d.getElementById('lobby-btn-master'));
    ok(!!d.getElementById('btn-edit-open'), 'edit button still on master');
    click(d.getElementById('btn-edit-open'));
    click(d.getElementById('btn-edit-back'));
    ok(d.getElementById('s-master').classList.contains('active'), 'back from master-route returns to master');
    ok(errors.length === 0, 'no script errors: ' + errors.join(' | '));
  }

  console.log('--- swap all 20 rounds, repeatedly');
  {
    const { w, d, G } = await newGame(6, false);
    click(d.getElementById('lobby-btn-edit'));
    let bad = 0;
    for(let k = 0; k < 40; k++){
      for(let r = 0; r < 20; r++) click(d.querySelector('.erow[data-r="' + r + '"] [data-act="sel"]'));
      click(d.getElementById('btn-swap-selected'));
      const g = G();
      if(new Set(g.pairs.flat().map(x => x.toLowerCase())).size !== 40 || g.pairs.length !== 20) bad++;
    }
    ok(bad === 0, 'swapping all 20 rounds 40 times never made a duplicate word (' + bad + ' bad)');
    const bankPairs = JSON.parse(w.eval('JSON.stringify(ALL_PAIRS)'));
    let inOrder = 0;
    G().pairs.forEach(p => { if(bankPairs.find(b => b[0] === p[0] && b[1] === p[1])) inOrder++; });
    ok(inOrder > 0 && inOrder < 20, 'swapped pairs come out in both orientations (' + inOrder + ' of 20 in bank order)');
  }

  console.log('--- wording per mode');
  for(const inClaude of [true, false]){
    const { w, d } = await newGame(5, inClaude);
    click(d.getElementById('lobby-btn-edit'));
    click(d.querySelector('.erow[data-r="0"] [data-act="sel"]'));
    click(d.getElementById('btn-swap-selected'));
    const note = d.getElementById('edit-note').textContent;
    if(inClaude) ok(note.indexOf('Every card now shows the new words') >= 0 && note.indexOf('link') < 0, 'pass-the-phone note: ' + note);
    else {
      ok(note.indexOf('scan the new one') >= 0, 'link-mode note: ' + note);
      ok(d.getElementById('btn-edit-copy').style.display !== 'none', 'copy link button visible in link mode');
    }
  }

  console.log('--- a joined device can use the edit tools from its master card');
  {
    const { d } = await newGame(7, false);
    const url = d.getElementById('link-display').textContent;
    const dom2 = new JSDOM(html, { runScripts: 'dangerously', url: url, pretendToBeVisual: true });
    await sleep(100);
    const d2 = dom2.window.document;
    ok(d2.getElementById('s-join').classList.contains('active'), 'link opens the join screen');
    click(d2.getElementById('join-btn-master'));
    click(d2.getElementById('btn-edit-open'));
    ok(d2.querySelectorAll('#edit-list .erow').length === 20, 'edit tools work from a joined device too');
  }

  console.log(checks + ' checks, ' + fails + ' failed');
  process.exit(fails ? 1 : 0);
})();
