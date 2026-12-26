# Converts the binary fingerprint file made by fp_build.py (fp.bin) into fp.json (base64 inside JSON),
# because static hosting here only serves text/image types.
import base64, json, sys
src = sys.argv[1] if len(sys.argv) > 1 else 'fp.bin'
dst = sys.argv[2] if len(sys.argv) > 2 else 'fp.json'
json.dump({'b64': base64.b64encode(open(src, 'rb').read()).decode()}, open(dst, 'w'), separators=(',', ':'))
print('wrote', dst)
