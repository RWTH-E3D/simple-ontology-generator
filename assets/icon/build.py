"""Build the version-5 knowledge-graph icon asset pack (SVG sources + PNG/ICO renders)."""
import math, os, subprocess, json, shutil
from PIL import Image

OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), "output"))
SQ = "M30 0H66C86 0 96 10 96 30V66C96 86 86 96 66 96H30C10 96 0 86 0 66V30C0 10 10 0 30 0Z"
SQUARE = "M0 0H96V96H0Z"

P = dict(
    dark=dict(tile='#2554C7', bands=['#2C5CCF', '#3466D7', '#3F71DE'], hub='#FFFFFF', acc='#7FE3EC', solid='#C9D8FF',
              hol='#FFFFFF', holfill='#3F71DE', osolid='#C9D8FF', ohol='#A9C1FF', ofill='#2C5CCF',
              e1='#FFFFFF', e2='#A9C1FF', e3='#6F92E6', border=None),
    light=dict(tile='#FFFFFF', bands=['#F3F6FE', '#E8EEFD', '#DAE4FB'], hub='#1A3E99', acc='#19B3C4', solid='#5E84E8',
               hol='#2554C7', holfill='#DAE4FB', osolid='#8FA9EE', ohol='#7C9BEA', ofill='#F3F6FE',
               e1='#2554C7', e2='#7C9BEA', e3='#B5C7F2', border='#E1E5EC'))
R = [((30, 34), 6, 'acc'), ((66, 30), 5, 'hol'), ((70, 62), 5.6, 'solid'), ((38, 70), 4.2, 'hol')]
OUT_NODES = [((30, 34), (14, 24), (-4, 8), 's'), ((30, 34), (12, 46), (-6, 50), 'h'), ((66, 30), (56, 12), (52, -6), 'h'),
             ((66, 30), (84, 20), (104, 6), 's'), ((70, 62), (88, 58), (106, 54), 'h'), ((70, 62), (80, 82), (96, 104), 's'),
             ((38, 70), (22, 84), (8, 104), 's'), ((38, 70), (50, 88), (56, 104), 'h')]


def icon(mode, lvl=2, shape=SQ, pid="kg"):
    """lvl 2 = full detail (>=48 px), 1 = small (24-40 px), 0 = tiny (16 px)."""
    p = P[mode]; k = {2: 1, 1: 1.5, 0: 2.1}[lvl]
    out = OUT_NODES if lvl == 2 else ([OUT_NODES[0], OUT_NODES[3], OUT_NODES[5], OUT_NODES[6]] if lvl == 1 else [])
    L = ['<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">',
         f'<defs><clipPath id="{pid}-clip"><path d="{shape}"/></clipPath></defs>',
         f'<path id="tile" d="{shape}" fill="{p["tile"]}"/>',
         f'<g id="graph" clip-path="url(#{pid}-clip)" stroke-linecap="round">',
         '<g id="halo-bands">']
    for r, c in zip([36, 26, 16], p['bands']):
        L.append(f'<circle cx="48" cy="50" r="{r}" fill="{c}"/>')
    L.append('</g><g id="edges-outward">')
    L += [f'<line x1="{o[0]}" y1="{o[1]}" x2="{e[0]}" y2="{e[1]}" stroke="{p["e3"]}" stroke-width="{1.3*k:g}"/>' for _, o, e, _t in out]
    if lvl == 2:
        L.append(f'<line x1="30" y1="34" x2="56" y2="12" stroke="{p["e3"]}" stroke-width="1.3"/>')
        L.append(f'<line x1="88" y1="58" x2="80" y2="82" stroke="{p["e3"]}" stroke-width="1.3"/>')
    L.append('</g><g id="edges-outer">')
    L += [f'<line x1="{r[0]}" y1="{r[1]}" x2="{o[0]}" y2="{o[1]}" stroke="{p["e2"]}" stroke-width="{1.6*k:g}"/>' for r, o, _e, _t in out]
    L.append(f'<line x1="66" y1="30" x2="70" y2="62" stroke="{p["e2"]}" stroke-width="{1.8*k:g}"/>')
    L.append('</g><g id="edges-hub">')
    L += [f'<line x1="48" y1="50" x2="{x}" y2="{y}" stroke="{p["e1"]}" stroke-width="{2.4*min(k,1.7):g}"/>' for (x, y), _r, _t in R]
    L.append('</g></g><g id="nodes-outer">')
    for _, o, _e, t in out:
        rr = 2.8 * min(k, 1.4)
        if t == 's' or lvl < 2:
            L.append(f'<circle cx="{o[0]}" cy="{o[1]}" r="{rr:g}" fill="{p["osolid"]}"/>')
        else:
            L.append(f'<circle cx="{o[0]}" cy="{o[1]}" r="{rr-0.6:g}" fill="{p["ofill"]}" stroke="{p["ohol"]}" stroke-width="1.4"/>')
    L.append('</g><g id="nodes-ring">')
    for (x, y), r, t in R:
        r = r * min(k, 1.45)
        if t == 'hol' and lvl > 0:
            L.append(f'<circle cx="{x}" cy="{y}" r="{r-1:g}" fill="{p["holfill"]}" stroke="{p["hol"]}" stroke-width="{2*min(k,1.4):g}"/>')
        else:
            L.append(f'<circle cx="{x}" cy="{y}" r="{r:g}" fill="{p["acc"] if t=="acc" else p["solid"]}"/>')
    L.append(f'</g><circle id="node-hub" cx="48" cy="50" r="{8*min(k,1.35):g}" fill="{p["hub"]}"/>')
    if p['border'] and shape == SQ:
        L.append(f'<path id="tile-border" d="{shape}" fill="none" stroke="{p["border"]}" stroke-width="1.5"/>')
    L.append('</svg>')
    return "\n".join(L)


def glyph(color="currentColor"):
    """Mono toolbar glyph on a 24 px grid; hollow nodes are true rings (lines stop at their edge)."""
    R2 = [((7.5, 8.5), 1.55, 's'), ((16.5, 7.5), 1.45, 'h'), ((17.5, 15.5), 1.5, 's'), ((9.5, 17.5), 1.3, 'h')]
    O2 = [((7.5, 8.5), (3.5, 6), (-1, 3), 's'), ((7.5, 8.5), (3, 11.5), (-1.5, 12.5), 'h'), ((16.5, 7.5), (14, 3), (13, -1.5), 'h'),
          ((16.5, 7.5), (21, 5), (26, 1.5), 's'), ((17.5, 15.5), (22, 14.5), (26.5, 13.5), 'h'), ((17.5, 15.5), (20, 20.5), (24, 26), 's'),
          ((9.5, 17.5), (5.5, 21), (2, 26), 's'), ((9.5, 17.5), (12.5, 22), (14, 26), 'h')]
    rad = {p: (r if t == 's' else r) for p, r, t in R2}
    hollow_ring = {p: r for p, r, t in R2 if t == 'h'}
    hollow_out = {o: 0.75 for _, o, _e, t in O2 if t == 'h'}

    def seg(a, b, ra=0.0, rb=0.0):
        dx, dy = b[0]-a[0], b[1]-a[1]; L = math.hypot(dx, dy); ux, uy = dx/L, dy/L
        return (a[0]+ux*ra, a[1]+uy*ra, b[0]-ux*rb, b[1]-uy*rb)

    def line(c):
        return f'<line x1="{c[0]:.2f}" y1="{c[1]:.2f}" x2="{c[2]:.2f}" y2="{c[3]:.2f}"/>'
    s = [f'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="{color}" stroke-linecap="round">',
         '<defs><clipPath id="glyph-clip"><rect width="24" height="24"/></clipPath></defs>',
         '<g clip-path="url(#glyph-clip)">',
         f'<g id="halo" fill="{color}" stroke="none"><circle cx="12" cy="12.5" r="9" fill-opacity="0.07"/><circle cx="12" cy="12.5" r="6.5" fill-opacity="0.08"/><circle cx="12" cy="12.5" r="4" fill-opacity="0.1"/></g>',
         '<g id="edges-outward" stroke-opacity="0.38" stroke-width="0.75">']
    for _, o, e, t in O2:
        s.append(line(seg(o, e, hollow_out.get(o, 0) + 0.35 if t == 'h' else 0)))
    s.append(line(seg((7.5, 8.5), (14, 3), 0, 0.75 + 0.35)))
    s.append(line(seg((22, 14.5), (20, 20.5), 0.75 + 0.35, 0)))
    s.append('</g><g id="edges-outer" stroke-opacity="0.7" stroke-width="0.9">')
    for r, o, _e, t in O2:
        s.append(line(seg(r, o, hollow_ring.get(r, 0) + 0.5 if r in hollow_ring else 0, 0.75 + 0.35 if t == 'h' else 0)))
    s.append(line(seg((16.5, 7.5), (17.5, 15.5), 1.45 + 0.5, 0)))
    s.append('</g><g id="edges-hub" stroke-width="1.4">')
    for pnt, r, t in R2:
        s.append(line(seg((12, 12.5), pnt, 0, r + 0.5 if t == 'h' else 0)))
    s.append('</g></g><g id="nodes">')
    for _, o, _e, t in O2:
        s.append(f'<circle cx="{o[0]}" cy="{o[1]}" r="0.95" fill="{color}" stroke="none"/>' if t == 's'
                 else f'<circle cx="{o[0]}" cy="{o[1]}" r="0.75" stroke-width="0.7"/>')
    for pnt, r, t in R2:
        s.append(f'<circle cx="{pnt[0]}" cy="{pnt[1]}" r="{r}" fill="{color}" stroke="none"/>' if t == 's'
                 else f'<circle cx="{pnt[0]}" cy="{pnt[1]}" r="{r-0.45:.2f}" stroke-width="1"/>')
    s.append(f'<circle cx="12" cy="12.5" r="2.6" fill="{color}" stroke="none"/></g></svg>')
    return "\n".join(s)


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text + "\n")


def render(svg_path, png_path, px):
    os.makedirs(os.path.dirname(png_path), exist_ok=True)
    subprocess.run(["rsvg-convert", "-w", str(px), "-h", str(px), "-o", png_path, svg_path], check=True)


def lvl_for(px):
    return 0 if px <= 20 else (1 if px <= 40 else 2)


if os.path.exists(OUT):
    shutil.rmtree(OUT)

# ---- SVG sources ----
src = {}
for mode in ("dark", "light"):
    for lvl, name in ((2, "full"), (1, "small"), (0, "tiny")):
        pth = f"{OUT}/svg/app-icon-{mode}-{name}.svg"
        write(pth, icon(mode, lvl)); src[(mode, lvl)] = pth
    pth = f"{OUT}/svg/app-icon-{mode}-full-square.svg"
    write(pth, icon(mode, 2, SQUARE)); src[(mode, "sq")] = pth
write(f"{OUT}/svg/toolbar-glyph.svg", glyph("currentColor"))
write(f"{OUT}/svg/toolbar-glyph-black.svg", glyph("#17202B"))
write(f"{OUT}/svg/toolbar-glyph-white.svg", glyph("#F2F4F7"))
write(f"{OUT}/svg/toolbar-glyph-blue.svg", glyph("#2554C7"))

# ---- PNG renders of the app icon ----
SIZES = [16, 24, 32, 48, 64, 128, 256, 512, 1024]
for mode in ("dark", "light"):
    for px in SIZES:
        render(src[(mode, lvl_for(px))], f"{OUT}/png/app-icon-{mode}/app-icon-{mode}-{px}.png", px)

# ---- toolbar glyph PNGs ----
for c in ("black", "white", "blue"):
    for scale in (1, 2, 3):
        render(f"{OUT}/svg/toolbar-glyph-{c}.svg", f"{OUT}/png/toolbar-glyph/toolbar-glyph-{c}-24@{scale}x.png", 24 * scale)
        render(f"{OUT}/svg/toolbar-glyph-{c}.svg", f"{OUT}/png/toolbar-glyph/toolbar-glyph-{c}-20@{scale}x.png", 20 * scale)

# ---- web ----
web = f"{OUT}/web"
os.makedirs(web, exist_ok=True)
shutil.copy(src[("dark", 2)], f"{web}/favicon.svg")
tmp = f"{OUT}/.tmp"; os.makedirs(tmp, exist_ok=True)
ico_imgs = []
for px in (16, 32, 48):
    pth = f"{tmp}/fav-{px}.png"; render(src[("dark", lvl_for(px))], pth, px); ico_imgs.append(Image.open(pth).convert("RGBA"))
ico_imgs[-1].save(f"{web}/favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)], append_images=ico_imgs[:-1])
render(src[("dark", "sq")], f"{web}/apple-touch-icon.png", 180)
render(src[("dark", 2)], f"{web}/icon-192.png", 192)
render(src[("dark", 2)], f"{web}/icon-512.png", 512)
render(src[("dark", "sq")], f"{web}/icon-maskable-512.png", 512)
write(f"{web}/site.webmanifest", json.dumps({
    "name": "Simple Ontology Generator", "short_name": "SOG",
    "icons": [{"src": "icon-192.png", "sizes": "192x192", "type": "image/png"},
              {"src": "icon-512.png", "sizes": "512x512", "type": "image/png"},
              {"src": "icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}],
    "theme_color": "#2554C7", "background_color": "#FFFFFF", "display": "standalone"}, indent=2))
write(f"{web}/head-snippet.html", "\n".join([
    '<link rel="icon" href="/favicon.ico" sizes="any">',
    '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
    '<link rel="manifest" href="/site.webmanifest">']))

# ---- macOS iconset (full-bleed square; macOS 11+ applies its own mask? no: classic iconset keeps our rounded tile) ----
iconset = f"{OUT}/macos/AppIcon.iconset"
for base in (16, 32, 128, 256, 512):
    for scale in (1, 2):
        px = base * scale
        name = f"icon_{base}x{base}{'@2x' if scale == 2 else ''}.png"
        render(src[("dark", lvl_for(px))], f"{iconset}/{name}", px)

# ---- Windows ICO ----
win = []
for px in (16, 24, 32, 48, 64, 128, 256):
    pth = f"{tmp}/win-{px}.png"; render(src[("dark", lvl_for(px))], pth, px); win.append(Image.open(pth).convert("RGBA"))
os.makedirs(f"{OUT}/windows", exist_ok=True)
win[-1].save(f"{OUT}/windows/app.ico", sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)], append_images=win[:-1])
shutil.rmtree(tmp)

# ---- preview sheet ----
sheet = Image.new("RGBA", (1240, 700), (244, 246, 249, 255))
x = 40
for px in (256, 128, 64, 48, 32, 24, 16):
    for row, mode in ((40, "dark"), (360, "light")):
        im = Image.open(f"{OUT}/png/app-icon-{mode}/app-icon-{mode}-{px}.png")
        sheet.alpha_composite(im, (x, row + 256 - px))
    x += px + 30
for row, c in ((40, "black"), (360, "blue")):
    sheet.alpha_composite(Image.open(f"{OUT}/png/toolbar-glyph/toolbar-glyph-{c}-24@3x.png"), (1110, row + 120))
    sheet.alpha_composite(Image.open(f"{OUT}/png/toolbar-glyph/toolbar-glyph-{c}-24@1x.png"), (1134, row + 220))
sheet.save(f"{OUT}/preview.png")
print("done")
