#!/usr/bin/env python3
"""WCAG 2.x contrast check over the design token files (stdlib only).

Usage: check-contrast.py [tokens.css [themes.generated.css ...]]   (exit 1 on any failure)

Parses `--name: #RRGGBB;` declarations per theme block ([data-theme="x"], with
:root grouped into light) in every file given and checks each block in one of
two tiers (theming spec, "Contrast guarantee"):

  strict  light, sepia, dark (pocket's own, AA by design): every pair below.
  floor   every themed half (published palettes, authentic): ink 4.5:1, the
          five status colors 3:1 and on-accent over accent 3:1 FAIL; every
          other pair prints as `info` with its ratio and never fails.

Toast pairs are strict in every theme. A block in neither tier fails, so adding
a palette cannot silently skip the check; a tier member with no block fails
too. Because it reads the token files themselves, changing a color cannot
silently skip the check.
"""
import re
import sys

STRICT = ("light", "sepia", "dark")
# Every themed half (palettes.json). A data-theme block that is in neither list
# fails as unclassified, so a new palette is added here on purpose.
FLOOR = (
    "gruvbox-light", "gruvbox-dark",
    "github-light", "github-dark",
    "catppuccin-light", "catppuccin-dark",
    "nord-light", "nord-dark",
    "solarized-light", "solarized-dark",
    "tokyo-night-light", "tokyo-night-dark",
    "rose-pine-light", "rose-pine-dark",
    "everforest-light", "everforest-dark",
    "modus-light", "modus-dark",
    "flexoki-light", "flexoki-dark",
    "kanagawa-light", "kanagawa-dark",
    "material-light", "material-dark",
    "dracula-light", "dracula-dark",
    "oled-dark",
)
BACKGROUNDS = ("surface", "raised", "sunken")
# (foreground token, strict minimum ratio). Text-bearing tokens only; --border is decorative.
#
# Tasks tab (add-tasks-tab, task 8.4): every small-text pair the design used
# for Agenda/Backlog rows is one of the existing entries below, over all of
# BACKGROUNDS (surface, raised, sunken — the last is the row hover ground).
# No new token or pair was added because the tab introduces no new colors:
#   - keyword TODO/WAIT/... and the "repeats +1w" chip -> --org-todo
#   - DONE keyword                                      -> --org-done
#   - line 2 (source, counts, Backlog link, pinned headers) -> --muted
#   - overdue date and wording                          -> --status-conflict
#   - [#A] priority cookie and "repeats +1w"             -> --org-meta
#   - "Show N more" / "Show fewer"                       -> --accent
#   - Undo on the completion toast                       -> --toast-accent (TOAST_PAIRS, below)
# See docs/tasks.md "Contrast" for this checker's own ratios, light and dark.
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
    # Source-code syntax, painted on sunken (code blocks) and the other grounds.
    # In pocket they alias org tokens (theme-families D2); in a themed half
    # they are the palette's own colors (info only).
    ("syn-keyword", 4.5), ("syn-string", 4.5), ("syn-function", 4.5),
    ("syn-number", 4.5), ("syn-type", 4.5), ("syn-comment", 4.5),
]
# What a themed half must still meet (the floor), per text token.
FLOOR_MIN = {
    "ink": 4.5,
    "status-saved": 3.0, "status-saving": 3.0, "status-queued": 3.0,
    "status-conflict": 3.0, "status-error": 3.0,
}
ON_ACCENT_STRICT = 4.5
ON_ACCENT_FLOOR = 3.0
# The filled Delete button's label: AA in every theme, themed halves included.
ON_ERROR_PAIR = ("on-error", "status-error", 4.5)
# Toasts are dark in every theme: their own text and action tokens over their surface.
# toast-accent also covers the Tasks tab's "Undo" action on the completion toast (8.4).
TOAST_PAIRS = [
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


def parse(css, themes=None):
    """Adds each theme block's tokens to `themes` (a dict of dicts) and returns it."""
    themes = {} if themes is None else themes
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    css = re.sub(r"@import[^;]*;", "", css)
    for sel, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
        names = re.findall(r'''\[data-theme=["']([\w-]+)["']\]''', sel)
        if not names and ":root" in sel:
            names = ["light"] if "--surface" in body else []
        for n in names:
            d = themes.setdefault(n, {})
            d.update({k: v.upper() for k, v in re.findall(r"--([\w-]+):\s*(#[0-9A-Fa-f]{6})\s*;", body)})
            # Aliases (`--a: var(--b);`) resolve to the theme's value of --b.
            for k, ref in re.findall(r"--([\w-]+):\s*var\(--([\w-]+)\)\s*;", body):
                if ref in d:
                    d[k] = d[ref]
            scheme = re.search(r"color-scheme:\s*(light|dark)\s*;", body)
            if scheme:
                d["color-scheme"] = scheme.group(1)
    return themes


def pair(t, tok, fg, bg, minimum, tier):
    """One hard pair; returns 1 on failure."""
    if fg not in tok or bg not in tok:
        print(f"FAIL {t}: --{fg} or --{bg} missing")
        return 1
    r = ratio(tok[fg], tok[bg])
    ok = r >= minimum
    print(f"{'ok  ' if ok else 'FAIL'} {t:17} --{fg} on --{bg}: {r:5.2f} (min {minimum}, {tier})")
    return 0 if ok else 1


def check_strict(t, tok):
    fails = 0
    for fg, minimum in TEXT_FG:
        for bg in BACKGROUNDS:
            fails += pair(t, tok, fg, bg, minimum, "strict")
    for fg, bg, minimum in [("on-accent", "accent", ON_ACCENT_STRICT), ON_ERROR_PAIR] + TOAST_PAIRS:
        fails += pair(t, tok, fg, bg, minimum, "strict")
    return fails


def check_floor(t, tok):
    fails = 0
    for fg, strict_min in TEXT_FG:
        for bg in BACKGROUNDS:
            if fg in FLOOR_MIN:
                fails += pair(t, tok, fg, bg, FLOOR_MIN[fg], "floor")
            elif fg not in tok or bg not in tok:
                print(f"FAIL {t}: --{fg} or --{bg} missing")
                fails += 1
            else:
                r = ratio(tok[fg], tok[bg])
                print(f"info {t:17} --{fg} on --{bg}: {r:5.2f} (authentic; strict would be {strict_min}, floor)")
    # on-accent over accent: floor 3:1; between 3:1 and 4.5:1 it prints as info.
    if "on-accent" not in tok or "accent" not in tok:
        print(f"FAIL {t}: --on-accent or --accent missing")
        fails += 1
    else:
        r = ratio(tok["on-accent"], tok["accent"])
        if r < ON_ACCENT_FLOOR:
            print(f"FAIL {t:17} --on-accent on --accent: {r:5.2f} (min {ON_ACCENT_FLOOR}, floor)")
            fails += 1
        elif r < ON_ACCENT_STRICT:
            print(f"info {t:17} --on-accent on --accent: {r:5.2f} (above floor {ON_ACCENT_FLOOR}, under strict {ON_ACCENT_STRICT}, floor)")
        else:
            print(f"ok   {t:17} --on-accent on --accent: {r:5.2f} (min {ON_ACCENT_FLOOR}, floor)")
    for fg, bg, minimum in [ON_ERROR_PAIR] + TOAST_PAIRS:
        fails += pair(t, tok, fg, bg, minimum, "strict")
    return fails


def main(paths):
    themes = {}
    for path in paths:
        parse(open(path, encoding="utf-8").read(), themes)
    fails = 0
    for t in themes:
        if t not in STRICT and t not in FLOOR:
            print(f"FAIL unclassified theme block {t}: add it to a tier in check-contrast.py")
            fails += 1
    for names, runner in ((STRICT, check_strict), (FLOOR, check_floor)):
        for t in names:
            tok = themes.get(t)
            # tokens.css names every theme for --on-error: that alone is not a theme block.
            if not tok or set(tok) == {"on-error"}:
                print(f"FAIL theme {t} missing")
                fails += 1
                continue
            if "color-scheme" not in tok:
                print(f"FAIL {t}: color-scheme missing")
                fails += 1
            fails += runner(t, tok)
    print(f"{len(STRICT)} strict and {len(FLOOR)} floor theme(s) checked, {fails} failure(s)")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:] or ["tokens.css"]))
