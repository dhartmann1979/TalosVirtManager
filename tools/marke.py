#!/usr/bin/env python3
"""Zeichnet Logo, Banner, App-Icon, Favicon und das Icon-Set im Tafkardarso-Stil: python3 tools/marke.py

Vorlage ist die Marke aus dem Repo DesktopManager: Neonblau und Violett auf fast schwarzem Blau, der leuchtende Planet,
Kanten im Winkel und der schräge Schriftzug. Der Schriftzug TAFKARDARSO liegt als Pfad in docs/marke/tafkardarso-schrift.json,
alles andere ist in Exo 2 gesetzt und wird zu Pfaden. Die Icons stammen aus web/js/ui.js.
Braucht fonttools, brotli, playwright und Pillow, dazu vorher npm ci.
"""
import base64, io, json, pathlib, re, shutil

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
BRAND, WEB = ROOT / 'docs/marke', ROOT / 'web'
LETTERS = json.loads((BRAND / 'tafkardarso-schrift.json').read_text())  # Feld 844 x 180, der erste Pfad ist das T
FONTS = {w: TTFont(ROOT / f'node_modules/@fontsource/exo-2/files/exo-2-latin-{w}-italic.woff2') for w in (700, 800)}
DEFS = '''<linearGradient id="deep" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0c1547"/><stop offset="0.5" stop-color="#070a24"/><stop offset="1" stop-color="#1d0a45"/></linearGradient>
<linearGradient id="edge" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5fe3ff"/><stop offset="0.45" stop-color="#2f7dff"/><stop offset="1" stop-color="#d43cff"/></linearGradient>
<linearGradient id="ice" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="0.5" stop-color="#f1f8ff"/><stop offset="1" stop-color="#8fcdfb"/></linearGradient>
<linearGradient id="neon" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#46d4ff"/><stop offset="0.55" stop-color="#5b7bff"/><stop offset="1" stop-color="#d64bff"/></linearGradient>
<radialGradient id="planet" cx="0.36" cy="0.3" r="0.8"><stop offset="0" stop-color="#8fe2ff"/><stop offset="0.35" stop-color="#2f86f2"/><stop offset="0.8" stop-color="#12307f"/><stop offset="1" stop-color="#0a1450"/></radialGradient>
<radialGradient id="halo"><stop offset="0.55" stop-color="#3aa0ff" stop-opacity="0.65"/><stop offset="0.75" stop-color="#3a6bff" stop-opacity="0.22"/><stop offset="1" stop-color="#3a6bff" stop-opacity="0"/></radialGradient>
<radialGradient id="pink"><stop offset="0" stop-color="#e64bff" stop-opacity="0.75"/><stop offset="1" stop-color="#e64bff" stop-opacity="0"/></radialGradient>'''
SHELL = 'M108 20H404L492 108V404L404 492H108L20 404V108z'


def text(value, x, y, size, fill, weight=800):
    """Schriftzug als Pfad und seine Breite"""
    font = FONTS[weight]
    glyphs, cmap, unit = font.getGlyphSet(), font.getBestCmap(), font['head'].unitsPerEm
    scale, path, at = size / unit, SVGPathPen(glyphs, lambda v: f'{v:.1f}'.removesuffix('.0')), x
    for char in value:
        name = cmap[ord(char)]
        glyphs[name].draw(TransformPen(path, (scale, 0, 0, -scale, at, y)))
        at += glyphs[name].width * scale
    return f'<path fill="{fill}" d="{path.getCommands()}"/>', at - x


def glow(path, stroke, width, spread=5):
    lines = ''.join(f'<path d="{path}" stroke-width="{width * (1 + spread * n / 4):.1f}" opacity="{0.10 + 0.05 * (4 - n):.2f}"/>' for n in range(4, 0, -1))
    return f'<g fill="none" stroke="{stroke}" stroke-linejoin="round" stroke-linecap="round">{lines}<path d="{path}" stroke-width="{width}"/></g>'


def tee(x, y, scale, outline=9):
    return (f'<g transform="translate({x} {y}) scale({scale})"><path d="{LETTERS[0]}" fill="#050720" stroke="#050720" stroke-width="{outline}" stroke-linejoin="round"/>'
            f'<path d="{LETTERS[0]}" fill="url(#ice)"/></g>')


def stack():
    """Drei abgeschrägte Einschübe: Nodes, auf denen VMs und Apps laufen"""
    out = ''
    for i, light in enumerate(('#46d4ff', '#7f8bff', '#e66bff')):
        y = i * 46
        slab = f'M12 {y}H128V{y + 24}L116 {y + 36}H0V{y + 12}z'
        out += (f'<path d="{slab}" fill="none" stroke="#050720" stroke-width="18" stroke-linejoin="round"/><path d="{slab}" fill="#0b1a5a" stroke="#74e4ff" stroke-width="6"/>'
                f'<path d="M20 {y + 18}H68" stroke="#74e4ff" stroke-width="7"/><path d="M92 {y + 18}h18" stroke="{light}" stroke-width="12"/>')
    return f'<g transform="translate(290 268)">{out}</g>'


def badge(square=False):
    ground = '<rect width="512" height="512" fill="url(#deep)"/>' if square else f'<path d="{SHELL}" fill="url(#deep)"/>'
    rays = ''.join(f'<path d="{d}"/>' for d in ('M66 150L190 196', 'M44 238L150 246', 'M120 60L200 150', 'M462 150L330 196', 'M470 246L380 250', 'M300 40L286 120'))
    return f'''{ground}<g stroke="#6f8bff" stroke-width="3" stroke-linecap="round" opacity="0.4">{rays}</g>
<circle cx="276" cy="250" r="222" fill="url(#halo)"/><circle cx="276" cy="250" r="138" fill="url(#planet)"/>
<g fill="#0b1c62" opacity="0.28"><ellipse cx="226" cy="204" rx="34" ry="20"/><ellipse cx="316" cy="290" rx="46" ry="26"/><ellipse cx="330" cy="190" rx="22" ry="13"/></g>
<ellipse cx="130" cy="420" rx="80" ry="54" fill="url(#pink)"/><ellipse cx="386" cy="420" rx="86" ry="56" fill="url(#pink)"/>
<path d="M60 424H190L214 446H300L322 424H452" fill="none" stroke="url(#neon)" stroke-width="7" stroke-linejoin="round"/>
{'' if square else glow(SHELL, 'url(#edge)', 10, 3)}
<path d="M56 330V120L118 56H240M456 190V392L398 456H300" fill="none" stroke="#7fdcff" stroke-width="3" opacity="0.45"/>
{tee(56, 34, 2.45)}{stack()}'''


def small():
    """Für kleine Größen: das T vor dem Planeten, darunter ein Einschub"""
    return f'''<path d="M100 8H412L504 100V412L412 504H100L8 412V100z" fill="url(#deep)"/><circle cx="290" cy="250" r="176" fill="url(#planet)" opacity="0.85"/>
<path d="M106 22H406L490 106V406L406 490H106L22 406V106z" fill="none" stroke="url(#edge)" stroke-width="30"/>{tee(28, -12, 2.9, 12)}
<path d="M140 392H404V420L380 444H116V416z" fill="#46d4ff" stroke="#050720" stroke-width="14"/>'''


def svg(width, height, body, label='TalosVirtManager'):
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}" role="img" aria-label="{label}">\n<defs>{DEFS}</defs>\n{body}\n</svg>\n'


def signature(x, y, height):
    scale = height / 79
    return f'<g transform="translate({x - 13 * scale:.1f} {y - 134 * scale:.1f}) scale({scale:.4f})"><path fill="url(#ice)" fill-rule="evenodd" d="{"".join(LETTERS)}"/></g>'


def words(x, y, size):
    first, wide = text('TALOSVIRT', x, y, size, 'url(#ice)')
    second, more = text('MANAGER', x + wide + size * 0.04, y, size, 'url(#neon)')
    return first + second, wide + more + size * 0.04


def frame(x, y, w, h):
    c = h * 0.5
    return f'M{x + c} {y}H{x + w - c}L{x + w} {y + c}L{x + w - c} {y + h}H{x + c}L{x} {y + c}z'


def byline(x, y):
    plate = frame(x, y, 440, 72)
    by = text('von', x + 36, y + 46, 25, '#a9bcff', 700)[0]
    return f'<path d="{plate}" fill="#070a24" fill-opacity="0.8"/>{glow(plate, "url(#neon)", 2.5)}{by}{signature(x + 94, y + 47, 27)}'


def logo():
    name, wide = words(374, 170, 82)
    width = int(374 + wide + 40)
    return svg(width, 360, f'<g transform="translate(16 16) scale(0.64)">{badge()}</g>{name}{byline(376, 204)}')


def banner(width, height, art):
    size = 82
    name, wide = words(0, 150, size)
    chips, x = '', 0
    for label, color in (('Virtuelle Maschinen', '#46d4ff'), ('Apps', '#5b9bff'), ('Backup', '#7f8bff'), ('Talos Linux', '#d64bff')):
        drawn, w = text(label, x + 24, 30, 20, '#eaf4ff', 700)
        chips += f'<path d="{frame(x, 0, w + 48, 46)}" fill="{color}" fill-opacity="0.14" stroke="{color}" stroke-opacity="0.8" stroke-width="1.5"/>{drawn}'
        x += w + 62
    side = height * 1.06
    fit = min(1, (width - 400 - 40) / wide)
    return f'''<!DOCTYPE html><meta charset="utf-8"><style>*{{margin:0}}body{{width:{width}px;height:{height}px;overflow:hidden}}
#b{{position:relative;width:{width}px;height:{height}px;overflow:hidden;background:linear-gradient(115deg,#060822 30%,#0b0f3a 65%,#1c0a45)}}
#w{{position:absolute;inset:-60px;background:url({art}) center/cover;filter:blur(26px) saturate(1.25);opacity:.42}}
#d{{position:absolute;inset:0;background:linear-gradient(90deg,#05071c00 20%,#05071cd8 42%,#05071ccc 75%,#05071c66)}}
#p{{position:absolute;left:-10px;top:{(height - side) / 2}px;width:{side}px;height:{side}px;background:url({art}) center/cover;-webkit-mask:linear-gradient(90deg,#000 72%,transparent 99%)}}
svg{{position:absolute;inset:0}}</style><div id="b"><div id="w"></div><div id="d"></div><div id="p"></div>
<svg width="{width}" height="{height}" viewBox="0 0 {width} {height}"><defs>{DEFS}<filter id="g" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="9"/></filter></defs>
<g transform="translate(400 {height / 2 - 190}) scale({fit:.3f})"><g filter="url(#g)" opacity=".75">{name}</g>{name}{byline(2, 184)}<g transform="translate(2 288)">{chips}</g></g></svg></div>'''


def iconset(page):
    table = re.search(r'export const ICONS = \{\n(.*?)\n\};', (WEB / 'js/ui.js').read_text(), re.S)[1]
    icons = {k: (a, b) for k, a, b in re.findall(r"^  (\w+): \['(.*?)', '(.*?)'\],$", table, re.M)}
    out = BRAND / 'iconset'
    out.mkdir(exist_ok=True)
    draw = lambda a, b, paint, defs='': (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none">{defs}'
                                         + (f'<path d="{b}" fill="{paint}" fill-opacity=".3"/>' if b else '') + f'<path d="{a}" stroke="{paint}" stroke-width="1.8" stroke-miterlimit="10"/></svg>')
    for name, (a, b) in icons.items():
        (out / f'{name}.svg').write_text(draw(a, b, 'currentColor') + '\n')
    neon = '<defs><linearGradient id="n" gradientUnits="userSpaceOnUse" x1="2" y1="3" x2="22" y2="21"><stop stop-color="#4fd6ff"/><stop offset=".55" stop-color="#5b7cff"/><stop offset="1" stop-color="#d04bff"/></linearGradient></defs>'
    font = base64.b64encode((ROOT / 'node_modules/@fontsource/exo-2/files/exo-2-latin-700-italic.woff2').read_bytes()).decode()
    tiles = ''.join(f'<div>{draw(a, b, "url(#n)", neon)}<span>{name}</span></div>' for name, (a, b) in icons.items())
    page.set_viewport_size({'width': 1200, 'height': 400})
    page.set_content(f'''<!doctype html><meta charset="utf-8"><style>@font-face{{font-family:Exo;src:url(data:font/woff2;base64,{font})}}
body{{margin:0;background:radial-gradient(700px 500px at 90% 110%,#14469c,transparent 70%),radial-gradient(600px 400px at 0 0,#2a1160,transparent 70%),#04051a;font:14px Exo;color:#c9d6f5}}
main{{display:grid;grid-template-columns:repeat(9,1fr);gap:12px;padding:30px}}
div{{display:grid;justify-items:center;gap:10px;padding:18px 0 12px;background:#0a1030cc;border:1px solid #38c6ff40;clip-path:polygon(12px 0,100% 0,100% calc(100% - 12px),calc(100% - 12px) 100%,0 100%,0 12px)}}
svg{{width:44px;height:44px;filter:drop-shadow(0 0 7px #3f7dff99)}}</style><main>{tiles}</main>''')
    page.wait_for_timeout(300)
    page.locator('body').screenshot(path=out / 'iconset.png')


def main():
    full, tiny, square = svg(512, 512, badge()), svg(512, 512, small()), svg(512, 512, badge(square=True))
    for name, value in (('icon.svg', full), ('icon-klein.svg', tiny), ('icon-quadrat.svg', square), ('logo-breit.svg', logo())):
        (BRAND / name).write_text(value)
    art = 'data:image/webp;base64,' + base64.b64encode((BRAND / 'tafkardarso.webp').read_bytes()).decode()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page()

        def render(source, size, target):
            page.set_viewport_size({'width': size, 'height': size})
            page.set_content(f'<style>body{{margin:0}}svg{{display:block;width:{size}px;height:{size}px}}</style>{source}')
            page.screenshot(path=target, omit_background=True)

        render(full, 512, BRAND / 'icon-512.png')
        render(square, 180, BRAND / 'apple-touch-icon.png')
        sizes = []
        for size in (16, 32, 48):
            page.set_viewport_size({'width': size, 'height': size})
            page.set_content(f'<style>body{{margin:0}}svg{{display:block;width:{size}px;height:{size}px}}</style>{tiny if size <= 24 else full}')
            sizes.append(Image.open(io.BytesIO(page.screenshot(omit_background=True))).convert('RGBA'))
        sizes[2].save(BRAND / 'favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)], append_images=sizes[:2])
        for name, w, h in (('banner.png', 1280, 400), ('vorschau.png', 1280, 640)):
            page.set_viewport_size({'width': w, 'height': h})
            page.set_content(banner(w, h, art))
            page.wait_for_timeout(300)
            page.screenshot(path=BRAND / name)
        iconset(page)
        browser.close()
    # Die Oberfläche bekommt ihre Kopien.
    shutil.copy(BRAND / 'icon-klein.svg', WEB / 'icon.svg')
    for name in ('favicon.ico', 'apple-touch-icon.png', 'logo-breit.svg'):
        shutil.copy(BRAND / name, WEB / name)


if __name__ == '__main__':
    main()
