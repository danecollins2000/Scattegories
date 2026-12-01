# Scattergories Night: notes for Claude

The owner's standing rule: **every update goes to BOTH versions of the game, so phone play is always current.**

1. **Website (this repo)**: `index.html`, served by GitHub Pages at https://danecollins2000.github.io/Scattegories/. Push to `main` and the site updates in a minute or two. Phones join via PeerJS room codes and QR codes, with no accounts.
2. **Claude artifact**: "Scattergories Night", slug `3c9e528a-79be-4610-a94a-5e98dc6d75d3` (https://claude.ai/artifact/8V9y6jBwpQJRGSsixPNyar). Declares the `room` and `sample` capabilities. Republish it with the artifact tools.

The two files share the same game code. The differences:
- The website uses PeerJS (`hostRoom` / `phoneRoom`) and qrcode-generator from unpkg. The artifact uses `claude.use('room')`.
- Claude-only features (the category judge, Claude's top answers, Claude-written fresh categories) need `sample`. On the website, `sample` is built by `makeSample()` from the host's own Anthropic API key (saved in the TV browser's localStorage under `scat-brain-v1`, never in the repo). With no key, `sample` is null and those features hide themselves.

Make each change in both, test it, then publish both.
