# Scattergories Night: notes for Claude

The owner's standing rule: **every update goes to BOTH versions of the game, so phone play is always current.**

1. **Website (this repo)**: `index.html`, served by GitHub Pages at https://danecollins2000.github.io/Scattegories/. Push to `main` and the site updates in a minute or two. Phones join via PeerJS room codes and QR codes, with no accounts.
2. **Claude artifact**: "Scattergories Night", slug `3c9e528a-79be-4610-a94a-5e98dc6d75d3` (https://claude.ai/artifact/8V9y6jBwpQJRGSsixPNyar). Declares the `room` and `sample` capabilities. Republish it with the artifact tools.

The two files share the same game code. The differences:
- The website uses PeerJS (`hostRoom` / `phoneRoom`) and qrcode-generator from unpkg. The artifact uses `claude.use('room')`.
- Claude-only features (the category judge, Claude's top answers, Claude-written fresh categories) need `sample`. On the website, `sample` is built by `makeSample()` from the host's own Anthropic API key (saved in the TV browser's localStorage under `scat-brain-v1`, never in the repo). With no key, `sample` is null and those features hide themselves.

Make each change in both, test it, then publish both.
- The website also has a free **built-in judge** (website only): WebLLM (`@mlc-ai/web-llm@0.2.89`) running Qwen2.5-3B (fallback 1.5B) on the TV laptop's GPU. `makeLocalSample()` gives it the same `sample` interface with `sample.local=true`; judging and top answers run one category at a time (`runJudgeLocal`, `genPicksLocal`), and it doesn't write new prompts. It turns itself back on at load once enabled (`scat-localjudge-v1`). The artifact doesn't need it, because Claude judges there.


## Football deck
- Data lives in `tools/football/` (`data.py` facts, `build.py` builds `fb.json` + prompt list, `engine.js` matcher). Run `python3 build.py`, then paste `fb.json` into `const FB=` and `prompts.json` into `const SPORTS=` in BOTH files.
- Keyed prompts (`FB.keys`) are graded from the data: Verified / Doesn't fit (with reason) / Not on my list. `a:1` means the list is complete (the data overrides Claude); `pos` rejects players at the wrong position.
- A keyed prompt only shows when the round's letter has at least 2 valid answers (`fbCount`).

## Answer bank (all decks)
- Every built-in Classic, 21+ and football fun prompt has a hand-written answer list in `tools/answers/*.txt` (`Prompt :: answer, answer, ...`). `python3 build_ab.py` writes `ab.json`; paste its `ab` into `const AB=` and its decks into `BANK` / `ADULT` / `SPORTS` (football keyed prompts first) in BOTH files.
- A prompt only appears when the round's letter has at least 2 listed answers (`letterOK`). Top answers come from the lists (`keyPicks`), and a listed answer shows "Good answer" with no judge.
- Default letters are the friendly ones (`STD`); "Include hard letters" adds E, I, J, K, O, Q, U, V, Y, Z.
- The built-in judge uses only the 1.5B model, waits while the host is tapping, never auto-starts, and turns itself off if the laptop stalls.
