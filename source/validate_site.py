#!/usr/bin/env python3
"""BluRidge site validation. Run from the site root (e.g. /home/claude/audit).
Checks: schema validity, broken internal links, banned voice words, em dashes,
misused Review schema, and PERFORMATIVE / self-announcing copy."""
import re, json, glob, os, sys

BANNED_VOICE = ['delve','leverage','unlock','seamless','robust','transformative','genuinely',
 'straightforward','landscape','ecosystem','harness','holistic','multifaceted','game-changer',
 'synergy','cutting-edge','moreover','furthermore','it is worth noting','navigate the complexities',
 'a testament to','in the realm of']

# AMENDMENT12: object-agency and construction tells (voice standard 1.2)
AMD12 = [
    ("object-agency", r"\b[Tt]he (deal|project|program|slide|room|framework|month|table|brief|page) (lands?|carri(?:es|ed)|holds?|asks?|wants?|sticks?|resonates?)\b"),
    ("object-agency", r"\bproperty(?:'s income)? (earns|carries)\b"),
    ("object-agency", r"\byour deal lands\b"),
    ("naming-construction", r"\b(naming it|get named|puts? a name to|a named \w+ deal)\b"),
    ("manufactured-casualness", r"(Here's the deal\b|The thing is,|^Look,)"),
]

# Performative / self-announcing patterns: copy that advertises itself instead of stating the thing.
# Each is (label, regex). Kept deliberately specific to avoid false positives on normal prose.
PERFORMATIVE = [
 ("said so repeatedly", r"\b(said|say) so,? (repeatedly|again and again|time and again|often)\b"),
 ("track record ... talk about", r"track record[^.<]{0,40}talk about"),
 ("what X has been like (header filler)", r"what working with [A-Z][^.<]{0,40}has been like"),
 ("second to none", r"\bsecond to none\b"),
 ("what sets us/them apart", r"what sets (us|them|him|her) apart"),
 ("we pride ourselves", r"\bpride ourselves\b"),
 ("at the end of the day", r"\bat the end of the day\b"),
 ("when it comes to (filler)", r"\bwhen it comes to\b"),
 ("we don't just X, we Y", r"do(?:n'?t| not) just [a-z]+[^.<]{0,40}, (?:we|they) "),
 ("trusted partner/guide (self-applied)", r"\byour trusted (partner|guide|advisor|professional)"),
 ("go above and beyond (self-applied)", r"\b(we|they) go above and beyond\b"),
 ("look no further", r"\blook no further\b"),
 ("needless to say", r"\bneedless to say\b"),
 ("nothing short of", r"\bnothing short of\b"),
 ("clients have come to X", r"clients have come to (trust|rely|expect|know)"),
]

# Quotes are exempt from the performative check (a client may say "second to none").
# We strip anything inside .proof-quote / .proof-slide blocks before scanning for performative copy.
def strip_quotes(html):
    html = re.sub(r'<div class="proof-quote">.*?</div>', ' ', html, flags=re.DOTALL)
    return html

def visible_text(html, drop_quotes=False):
    h = re.sub(r'<(script|style)[^>]*>.*?</\1>', ' ', html, flags=re.DOTALL)
    if drop_quotes:
        h = strip_quotes(h)
    h = re.sub(r'<[^>]+>', ' ', h)
    return re.sub(r'\s+', ' ', h)

def main():
    pages = glob.glob("**/*.html", recursive=True)
    schema_total = schema_bad = 0
    review_misuse = []
    broken = []
    voice_hits = []
    emdash = []
    perf_hits = []

    for f in pages:
        html = open(f).read()
        # schema
        for m in re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.DOTALL):
            schema_total += 1
            try: json.loads(m)
            except Exception: schema_bad += 1; print(f"  INVALID SCHEMA: {f}")
        if re.search(r'"@type":\s*"(Review|AggregateRating)"', html):
            review_misuse.append(f)
        # links
        for href in re.findall(r'href="(/[^"#]*)"', html):
            href = href.split('?')[0]  # ignore cache-busting querystrings
            if href in ('/request','/statement','/logout','/login','/signup','/account'):   # served by the tools, not files in this folder
                continue
            if href.endswith(('.png','.svg','.ico','.xml','.webmanifest','.css','.js','.txt','.jpg','.webp','.woff2','.pdf')) or href.startswith('/images/') or href.startswith('/fonts/'):
                continue
            target = "." + href + ("index.html" if href.endswith("/") else "/index.html")
            if not os.path.exists(target) and not os.path.exists("." + href):
                broken.append((f, href))
        # voice + em dash (exclude script/style)
        vt = visible_text(html).lower()
        if chr(8212) in vt: emdash.append(f)
        for lbl,pat in AMD12:
            for m in re.finditer(pat, vt, re.M):
                voice_hits.append((f, lbl+': '+m.group(0)[:40]))
        meta_texts=' '.join(re.findall(r'(?:name="description"|property="og:description"|name="twitter:description") content="([^"]*)"', html)).lower()
        for w in BANNED_VOICE:
            if re.search(r'(?<![a-z])' + re.escape(w) + r'(?![a-z])', vt):
                voice_hits.append((f, w))
            if re.search(r'(?<![a-z])' + re.escape(w) + r'(?![a-z])', meta_texts):
                voice_hits.append((f, 'meta: '+w))
        # performative (exempt client quotes)
        pt = visible_text(html, drop_quotes=True)
        for label, pat in PERFORMATIVE:
            for m in re.finditer(pat, pt, re.I):
                perf_hits.append((f, label, m.group(0)[:48]))

    ok = True
    print(f"\nPages: {len(pages)}")
    print(f"Schema: {schema_total} blocks, {schema_bad} invalid" + ("" if not schema_bad else "  <-- FAIL")); ok &= schema_bad==0
    print(f"Misused Review/AggregateRating schema: {len(review_misuse)}" + ("" if not review_misuse else f"  <-- FAIL {review_misuse}")); ok &= not review_misuse

    # LLMS_SYNC: llms.txt must carry current site facts
    try:
        _lt=open('llms.txt').read()
        _llms_missing=[k for k in ['$40M','nterest reserve','/deals/','family office'] if k not in _lt]
    except Exception:
        _llms_missing=['llms.txt unreadable']
    print(f"llms.txt fact sync: {'OK' if not _llms_missing else 'MISSING '+str(_llms_missing)}"); ok &= not _llms_missing

    # SEC_CHECKS: security posture must not regress
    _sec_missing=[]
    try:
        _hd=open('../server.js').read()   # the site's security headers live in server.js (SITE_CSP and friends)
        for k in ['Content-Security-Policy','Strict-Transport-Security','frame-ancestors','X-Content-Type-Options']:
            if k not in _hd: _sec_missing.append('_headers:'+k)
    except Exception: _sec_missing.append('server.js')
    import os as _os
    if not _os.path.exists('../lib/deal.js'): _sec_missing.append('deal handler')
    if not _os.path.exists('.well-known/security.txt'): _sec_missing.append('security.txt')
    _ext_bad=[]
    for _f in pages:
        for _m in re.finditer(r'<script[^>]+src="(https?://[^"]+)"', open(_f).read()):
            _u=_m.group(1)
            if not any(d in _u for d in ['koalendar.com','challenges.cloudflare.com']): _ext_bad.append((_f,_u))
    if _ext_bad: _sec_missing.append('unapproved external scripts: '+str(_ext_bad[:3]))
    _mailto_leak=sum(1 for _f in pages if 'mailto:info@' in open(_f).read())
    if _mailto_leak: _sec_missing.append(f'plain mailto on {_mailto_leak} pages')
    print(f"Security posture: {'OK' if not _sec_missing else 'FAIL '+str(_sec_missing)}"); ok &= not _sec_missing
    print(f"Broken internal links: {len(broken)}" + ("" if not broken else "  <-- FAIL")); ok &= not broken
    for f,h in broken[:8]: print(f"    {h}  in  {f}")
    print(f"Em dashes: {len(emdash)}" + ("" if not emdash else f"  <-- FAIL {emdash[:5]}")); ok &= not emdash
    print(f"Banned voice words: {len(voice_hits)}" + ("" if not voice_hits else "  <-- FAIL")); ok &= not voice_hits
    for f,w in voice_hits[:8]: print(f"    '{w}'  in  {f}")
    print(f"Performative / self-announcing copy: {len(perf_hits)}" + ("" if not perf_hits else "  <-- REVIEW")); ok &= not perf_hits
    for f,label,ex in perf_hits[:12]: print(f"    [{label}]  {f}: ...{ex}...")

    print("\n" + ("ALL CHECKS PASSED" if ok else "ISSUES FOUND (see above)"))
    return 0 if ok else 1

if __name__ == "__main__":
    sys.exit(main())
