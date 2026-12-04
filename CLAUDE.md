# Scattergories Night: notes for Claude

The owner's standing rule: **every update goes to BOTH versions of the game, so phone play is always current.**

1. **Website (this repo)**: `index.html`, served by GitHub Pages at https://danecollins2000.github.io/Scattegories/. Push to `main` and the site updates in a minute or two. Phones join via PeerJS room codes and QR codes, with no accounts.
2. **Claude artifact**: "Scattergories Night", slug `3c9e528a-79be-4610-a94a-5e98dc6d75d3` (https://claude.ai/artifact/8V9y6jBwpQJRGSsixPNyar). Declares the `room` and `sample` capabilities. Republish it with the artifact tools.

The two files share the same game code. The differences:
- The website uses PeerJS (`hostRoom` / `phoneRoom`) and qrcode-generator from unpkg. The artifact uses `claude.use('room')`.
- Claude-only features (the category judge, Claude's top answers, Claude-written fresh categories) need `sample`. On the website, `sample` is built by `makeSample()` from the host's own Anthropic API key (saved in the TV browser's localStorage under `scat-brain-v1`, never in the repo). With no key, `sample` is null and those features hide themselves.

Make each change in both, test it, then publish both.
- The website also has a free **built-in judge** (website only): WebLLM (`@mlc-ai/web-llm@0.2.89`) running Qwen2.5-1.5B on the TV laptop's GPU. `makeLocalSample()` gives it the same `sample` interface with `sample.local=true`; judging and top answers run one category at a time (`runJudgeLocal`, `genPicksLocal`), and it doesn't write new prompts. It is opt-in: it only starts when the host taps Try it, or by itself on a laptop where it already passed (`scat-localjudge-v1`='1' and no stall flag), because loading it froze slower laptops. Once on, it grades every answer in the background while the clock runs (answers unchanged for 4s), and re-grades edited answers, so Ask judge is instant. At load it times one real check; if this laptop needs more than 2.5s per answer (or the GPU is a software fallback) the judge stays off with a message, and an Ask that isn't answered in 6s gives control back to the group. It rests between answers and waits while the host is tapping. A requestAnimationFrame watcher turns it off the moment the display hitches (>700ms frame) while it works, and `scat-lj-stall-v1` keeps it off on that laptop for 30 days unless the host taps Restart the judge. The artifact doesn't need it, because Claude judges there.


## Football deck
- Data lives in `tools/football/` (`data.py` facts, `build.py` builds `fb.json` + prompt list, `engine.js` matcher). Run `python3 build.py`, then paste `fb.json` into `const FB=` and `prompts.json` into `const SPORTS=` in BOTH files.
- Keyed prompts (`FB.keys`) are graded from the data: Verified / Doesn't fit (with reason) / Not on my list. `a:1` means the list is complete (the data overrides Claude); `pos` rejects players at the wrong position.
- A keyed prompt only shows when the round's letter has at least 3 valid answers (`fbCount`, via `letterOK`), so 4-6 players aren't all forced into the same answer. Big any-era lists (`data3.py`: QBs/RBs/WRs/TEs by position, defensive players, coaches, kickers and punters, NFL and college stadiums) keep every letter well covered. College prompts keep FBS schools in `f` (ranked power conferences first); only those count for the letter check and top answers, so a letter with only small-school answers never shows the prompt.
- Football is stats and knowledge ONLY (owner's rule): SPORTS holds keyed prompts only; build.py drops CREATIVE, embed.py ignores football*.txt answer files, and topUp never writes football prompts. College football stadiums were removed as too obscure.
- Ball-knower prompts (`data2.py`, sources noted at the top): NFL MVPs, Defensive Player of the Year, #1 overall picks, 10,000-yard receivers/rushers, 40,000-yard passers (complete lists, `a:1`), 1,500-yard seasons, team and division prompts (incomplete lists, `soft:1`). Soft lists never reject an unlisted player ("Not on my list"), except a wrong position (`pos`) or a player whose known NFL teams don't include the prompt's teams (`tm`, via `fbWrong`). Team histories live in `TEAMS` in data2.py; player info strings carry `NFL: team, team`.
- Team prompts: "QB who started a game for the X" (complete lists from Wikipedia's starting-QB pages in `qbstarts.py`, `a:1`; `f` = the notable ones, used for the letter check and top answers), "RB/WR/TE who played for the X" (from TEAMS, `soft` + `tm`), "NFL players who went to X" (schools with 10+ players, `cl`; e[4] on each player entity is its college list so a wrong school is caught), and TE-by-conference.
- Awards and stat leaders (`data4.py`, complete lists, `a:1`): Offensive/Defensive Rookie of the Year, Offensive Player of the Year, Comeback Player of the Year, season rushing/receiving/passing yards leaders, 100+ career sacks. Names are matched to existing players via `nk` (letters-only key) and `ALIAS`.
- `tools/football/build.py` writes fb.json and prompts.json next to itself; then replace `const FB=` in both pages and run `tools/answers/embed.py` (which rebuilds SPORTS from prompts.json).

## Answer bank (all decks)
- Every built-in Classic, 21+ and football fun prompt has a hand-written answer list in `tools/answers/classic*.txt`, `adult*.txt`, `football*.txt` (`Prompt :: answer, answer, ...`). To ship: `python3 tools/answers/build_ab.py && python3 tools/answers/embed.py`. That updates `index.html` (website) and `claude-version.html` (the artifact's page; publish it as the artifact's `index.html`).
- A prompt name must be unique across all decks. Prompts with fewer than 7 friendly letters having 2+ answers are dropped automatically by the build.
- A prompt only appears when the round's letter has at least 2 listed answers (`letterOK`). Top answers come from the lists (`keyPicks`), and a listed answer shows "Good answer" with no judge.
- Default letters are the friendly ones (`STD`); "Include hard letters" adds E, I, J, K, O, Q, U, V, Y, Z.

## Repeats
- `scat-used-v1` holds prompt history; `scat-pairs-v1` holds every prompt+letter pair played. A prompt never returns with a letter it already had, and old prompts only recycle after the whole deck is used.
- In the Claude version, Claude writes new prompts in the background, each with 35 answers; only ones that pass the same answer check join the deck (`topUp`, saved in `scat-extra-v1`).
