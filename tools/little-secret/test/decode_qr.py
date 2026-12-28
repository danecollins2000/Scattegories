import json, sys
import numpy as np, cv2
try:
    import zxingcpp  # optional second decoder (pip install zxing-cpp)
except Exception:
    zxingcpp = None
mats = json.load(open(sys.argv[1]))
det = cv2.QRCodeDetector()
bad = 0
for m in mats:
    if m['size'] > 120:
        print('skip (huge worst case):', m['label']); continue
    mod = np.array(m['matrix'], dtype=np.uint8)
    for scale, quiet, tag in [(8, 4, 'normal'), (4, 4, 'small'), (10, 2, 'thin-quiet')]:
        n = mod.shape[0]
        img = np.full(((n + 2*quiet) * scale,)*2, 255, np.uint8)
        big = np.kron(1 - mod, np.ones((scale, scale), np.uint8)) * 255
        img[quiet*scale:quiet*scale + n*scale, quiet*scale:quiet*scale + n*scale] = big
        # blur + shrink a bit like a phone camera
        cam = cv2.GaussianBlur(img, (0, 0), 1.2) if tag == 'small' else img
        txt, pts, _ = det.detectAndDecode(cam)
        good = (txt == m['url'])
        note = ''
        if not good and zxingcpp is not None:
            # OpenCV's detector misreads the odd valid code; ZXing (what many phone scanners use) is the tie-breaker
            r = zxingcpp.read_barcodes(cam)
            if r and r[0].text == m['url']:
                good, note = True, ' (OpenCV missed it, ZXing read it)'
        if not good:
            bad += 1
        print(('OK  ' if good else 'FAIL'), m['label'], tag, 'v%d' % ((n - 17)//4), len(m['url']), 'chars' + note)
print('failures:', bad)
sys.exit(1 if bad else 0)
