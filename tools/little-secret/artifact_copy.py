"""Make the Claude-artifact copy of Little Secret.

little-secret/index.html is the source of truth (it is also what GitHub Pages serves).
The artifact is the same page with a one-line platform wrapper in front and a closing
tag after it. Usage, from the repo root:

    python3 tools/little-secret/artifact_copy.py /tmp/ls_artifact/index.html

then publish that file as the artifact's index.html and compare sha256 sums.
"""
import os, sys

WRAPPER = '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1"><style>:root{color-scheme:light}body{margin:0;padding:0;font:14px -apple-system,BlinkMacSystemFont,sans-serif;background:#fff;color:#000}img{max-width:100%}[hidden]:not([hidden=until-found i]){display:none!important}</style></head><body>'

here = os.path.dirname(os.path.abspath(__file__))
src = os.path.join(here, '..', '..', 'little-secret', 'index.html')
html = open(src, encoding='utf-8').read().rstrip()
assert html.startswith('<!DOCTYPE html>') and html.endswith('</html>')
dst = sys.argv[1]
os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
open(dst, 'w', encoding='utf-8').write(WRAPPER + '\n' + html + '\n\n</body></html>')
print('wrote', dst)
