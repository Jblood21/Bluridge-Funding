"""Builds public/request/index.html from loan-request.src.html.
Run from anywhere:  python3 source/build.py            (writes public/request/index.html)
                    python3 source/build.py out.html   (writes somewhere else)
The font and logos are embedded as data: addresses, so the page needs no outside files.
Placeholders in the source: {{FONT}}, {{LOGO}}, {{LOGO_REV}}.
Output names starting with "final" or the default output also drop the test hook "window.__A=A;window.__render=render;".
The server hook window.__bluridgeRender stays in: the server uses it to make the request PDF.
"""
import base64, os, sys
here = os.path.dirname(os.path.abspath(__file__))
b = lambda p: base64.b64encode(open(os.path.join(here, p), 'rb').read()).decode()
s = open(os.path.join(here, 'loan-request.src.html')).read()
s = (s.replace('{{FONT}}', b('assets/PlusJakartaSans-Variable.woff2'))
      .replace('{{LOGO_REV}}', b('assets/wordmark-funding-reverse-sm.png'))
      .replace('{{LOGO}}', b('assets/544b9222ba866c5241788d29a2fe8517.png')))
out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, '..', 'public', 'request', 'index.html')
if os.path.basename(out).startswith('final') or len(sys.argv) < 2:
    s = s.replace("window.__A=A;window.__render=render;\n", "")
open(out, 'w').write(s)
print(out, len(s))
