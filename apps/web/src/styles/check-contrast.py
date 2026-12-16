#!/usr/bin/env python3
"""WCAG 2.x contrast check over the design token file (stdlib only).

Usage: check-contrast.py [path/to/tokens.css]   (exit 1 on any failure)

Parses `--name: #RRGGBB;` declarations per theme block ([data-theme="x"], with
:root grouped into light) and checks every required pair. Because it reads the
token file itself, changing a color cannot silently skip the check.
"""
import re
import sys

THEMES = ("light", "sepia", "dark")
BACKGROUNDS = ("surface", "raised", "sunken")
# (foreground token, minimum ratio). Text-bearing tokens only; --border is decorative.
TEXT_FG = [
    ("ink", 7.0),
    ("muted", 4.5),
    ("accent", 4.5),
    ("status-saved", 4.5), ("status-saving", 4.5), ("status-queued", 4.5),
    ("status-conflict", 4.5), ("status-error", 4.5),
    ("org-todo", 4.5), ("org-done", 4.5), ("org-tag", 4.5), ("org-link", 4.5),
    ("org-date", 4.5), ("org-meta", 3.0),  # org-meta: syntax chrome, large-text/UI threshold
    # Heading stars in the margin (batch 9): non-text decoration, 3:1. An alias
    # of --org-meta until the colour review; resolved below, so a later own
    # value is checked too. --muted (4.5 above) also covers the quiet
    # "Add under" button text (13px).
    ("org-star", 3.0),
]
PAIRS = [
    ("on-accent", "accent", 4.5),
    # Toasts are dark in every theme: their own text and action tokens over their surface.
    ("toast-ink", "toast-surface", 7.0),
    ("toast-accent", "toast-surface", 4.5),
]


def lum(hex_):
    h = hex_.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    f = lambda c: c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)


def ratio(a, b):
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def parse(css):
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    themes = {}
    for sel, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
        names = re.findall(r'''\[data-theme=["'](\w+)["']\]''', sel)
        if not names and ":root" in sel:
            names = ["light"] if "--surface" in body else []
        for n in names:
            d = themes.setdefault(n, {})
            d.update({k: v.upper() for k, v in re.findall(r"--([\w-]+):\s*(#[0-9A-Fa-f]{6})\s*;", body)})
            # Aliases (`--a: var(--b);`) resolve to the theme's value of --b.
            for k, ref in re.findall(r"--([\w-]+):\s*var\(--([\w-]+)\)\s*;", body):
                if ref in d:
                    d[k] = d[ref]
    return themes


def main(path):
    themes = parse(open(path, encoding="utf-8").read())
    fails = 0
    for t in THEMES:
        tok = themes.get(t)
        if not tok:
            print(f"FAIL theme {t} missing"); fails += 1; continue
        for fg, minimum in TEXT_FG:
            for bg in BACKGROUNDS:
                if fg not in tok or bg not in tok:
                    print(f"FAIL {t}: --{fg} or --{bg} missing"); fails += 1; continue
                r = ratio(tok[fg], tok[bg])
                ok = r >= minimum
                fails += not ok
                print(f"{'ok  ' if ok else 'FAIL'} {t:5} --{fg} on --{bg}: {r:5.2f} (min {minimum})")
        for fg, bg, minimum in PAIRS:
            if fg not in tok or bg not in tok:
                print(f"FAIL {t}: --{fg} or --{bg} missing"); fails += 1; continue
            r = ratio(tok[fg], tok[bg]); ok = r >= minimum; fails += not ok
            print(f"{'ok  ' if ok else 'FAIL'} {t:5} --{fg} on --{bg}: {r:5.2f} (min {minimum})")
    print(f"{fails} failure(s)")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "tokens.css"))
