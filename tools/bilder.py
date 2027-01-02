#!/usr/bin/env python3
"""Erzeugt die Bilder des Handbuchs aus der Demo: npm run demo, dann python3 tools/bilder.py. Braucht playwright und Pillow."""
import asyncio, io, os, pathlib
from PIL import Image
from playwright.async_api import async_playwright
OUT = pathlib.Path(__file__).parent.parent / 'docs/bilder'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel='chrome', env={**os.environ, 'LANGUAGE': 'de', 'LANG': 'de_DE.UTF-8'}, args=['--no-sandbox', '--no-proxy-server'])
        def save(png, name):
            im = Image.open(io.BytesIO(png)).convert('RGB'); im = im.quantize(palette=im.quantize(256), dither=Image.Dither.FLOYDSTEINBERG); im.save(OUT / f'{name}.png', optimize=True)
        async def page(w=1200, h=800, **k):
            c = await b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1.5, locale='de-DE', timezone_id='Europe/Berlin', reduced_motion='reduce', permissions=['clipboard-read', 'clipboard-write'], **k)
            pg = await c.new_page(); await pg.goto('http://127.0.0.1:8099/?demo'); await pg.wait_for_selector('.bar'); return pg
        async def go(pg, v): await pg.evaluate(f"location.hash='{v}'"); await pg.wait_for_timeout(700)
        async def shot(pg, name, sel=None, marks=()):
            # Nummerierte Marken an der linken oberen Ecke des jeweiligen Elements
            await pg.evaluate('''m => m.forEach(([s, dx = 0, dy = 0], i) => { const e = [...document.querySelectorAll(s)].find(x => x.offsetWidth); if (!e) throw new Error('fehlt: ' + s); const r = e.getBoundingClientRect(), d = document.createElement('div'); d.className = 'marke'; d.textContent = i + 1;
              d.style.cssText = `position:fixed;z-index:99;left:${Math.max(2, r.left - 13 + dx)}px;top:${Math.max(2, r.top - 13 + dy)}px;width:28px;height:28px;border-radius:50%;background:#b3261e;color:#fff;border:2px solid #fff;font:700 15px/24px Helvetica,Arial,sans-serif;text-align:center;box-shadow:0 2px 6px #0008`; (e.closest('dialog') || document.body).append(d); })''', list(marks))
            await pg.evaluate("document.querySelectorAll('.toast').forEach(t=>t.remove());document.activeElement?.blur?.()"); await pg.mouse.move(2, 2); await pg.wait_for_timeout(350)
            save(await (pg.locator(sel).first.screenshot() if sel else pg.screenshot()), name); await pg.evaluate("document.querySelectorAll('.marke').forEach(x=>x.remove())")
        pg = await page(1200, 1300); await pg.wait_for_selector('.note.new'); await pg.wait_for_timeout(2600); await shot(pg, 'uebersicht', None, [['.note.new'], ['.summary .big'], ['.gauges'], ['.two section'], ['.two section:nth-child(2)'], ['.map .bar']])
        await pg.set_viewport_size({'width': 1200, 'height': 1040}); await go(pg, 'vms'); await pg.wait_for_timeout(1500); await pg.click('tbody input[data-pick] >> nth=0'); await shot(pg, 'vms', None, [['#search'], ['.seg'], ['#tools .main'], ['.live-graphs'], ['.with'], ['tbody .link', -20, 2], ['.live', -22], ['td.acts .btn']]); await pg.click('tbody input[data-pick] >> nth=0')
        await pg.evaluate("document.getElementById('icons').style.gap = '30px'"); await shot(pg, 'kopfleiste', '#top', [['#find', -4, 16], ['#stat', -22, 12], ['summary[title=Meldungen]', -20, 14], ['summary[title^=Hilfe]', -20, 14], ['summary[title=Konto]', -20, 14]]); await pg.evaluate("document.getElementById('icons').style.gap = ''")
        for titel, name in [('summary[title^=Hilfe]', 'menue-hilfe'), ('summary[title=Konto]', 'menue-konto')]:
            await pg.click(titel); await shot(pg, name, '.menu[open]>div'); await pg.click(titel)
        await pg.click('[data-act=tiles]'); await pg.wait_for_timeout(1500); await shot(pg, 'vms-kacheln')
        await pg.set_viewport_size({'width': 1200, 'height': 1360}); await pg.click('#tools [data-act=newVm]'); await pg.fill('#f-name', 'pc01'); await pg.click('label:has-text("Xfce")'); await pg.fill('#f-password', 'beispiel'); await shot(pg, 'vm-neu', '#form'); await pg.keyboard.press('Escape'); await pg.evaluate("document.getElementById('form').close()")
        await pg.click('.link:has-text("fileserver")'); await pg.set_viewport_size({'width': 1200, 'height': 1230}); await shot(pg, 'vm-details', '#panel', [['#panel .db .row'], ['#panel .facts', 0, 2], ['#panel [data-act=resize]'], ['#panel [data-act=migrate]'], ['#panel [data-act=snapshot]'], ['#panel [data-act=delVm]']]); await pg.click('#panel [data-act=diskAdd]'); await shot(pg, 'festplatte-neu', '#form'); await pg.evaluate("document.getElementById('form').close()"); await pg.set_viewport_size({'width': 1200, 'height': 2200}); await pg.wait_for_timeout(1500); await shot(pg, 'vm-statistik', '#panel .live-graphs'); await pg.evaluate("document.getElementById('panel').close()")
        await pg.set_viewport_size({'width': 1200, 'height': 760}); await pg.click('.tile:has-text("fileserver") .mon'); await pg.wait_for_timeout(2300); await pg.keyboard.type('admin\nx\nuptime\n', delay=15); await pg.wait_for_timeout(300); await shot(pg, 'konsole', None, [['.tab'], ['.ctools .seg'], ['[data-c=cad]'], ['[data-c=paste]'], ['[data-clip]'], ['[data-c=rewind]'], ['.ctools details:has([data-vm])'], ['.ctools details:has([data-c=shotcopy])'], ['[data-c=real]'], ['[data-c=full]'], ['[data-d=min]']])
        await pg.click('[data-c=paste]'); await pg.fill('#f-text', 'sudo apt install spice-vdagent'); await shot(pg, 'konsole-eintippen', '#form'); await pg.evaluate("document.getElementById('form').close()")
        await pg.click('[data-d=min]'); await pg.click('.tile:has-text("win-buero") .mon'); await pg.wait_for_timeout(800); await pg.click('.con:not([hidden]) [data-c=cad]'); await pg.keyboard.type('x\nNotiz aus der VM', delay=20); await pg.click('[data-d=split]'); await pg.wait_for_timeout(300); await pg.click('.con.front [data-clip] summary'); await shot(pg, 'konsole-nebeneinander'); await pg.click('.con.front [data-clip] summary')
        await pg.click('.con:first-child [data-c=rewind]'); await pg.locator('.con:first-child .crew input').fill('1'); await pg.click('[data-d=split]'); await pg.click('[data-tab$=fileserver]'); await shot(pg, 'konsole-rueckblick', None, [['.crew input', 0, -4], ['.crew [data-c=shotsave]'], ['.crew .main']])
        for _ in range(2): await pg.click('[data-bye]')
        await go(pg, 'apps'); await pg.set_viewport_size({'width': 1200, 'height': 640}); await shot(pg, 'apps')
        await pg.set_viewport_size({'width': 1200, 'height': 1100}); await pg.click('#tools [data-act=newApp]'); await pg.fill('#f-name', 'wiki'); await pg.fill('#f-image', 'nginx:1.29'); await pg.click('label:has-text("Im Netzwerk")'); await pg.click('summary:has-text("Dauerhafter Speicher")'); await pg.fill('#f-volumeSize', '10'); await pg.fill('#f-volumePath', '/data'); await shot(pg, 'app-neu', '#form'); await pg.evaluate("document.getElementById('form').close()")
        await go(pg, 'nodes'); await pg.set_viewport_size({'width': 1200, 'height': 600}); await shot(pg, 'nodes', None, [['tbody .link', -4, 2], ['.live', -4], ['td.acts .btn']])
        await pg.set_viewport_size({'width': 1200, 'height': 960}); await pg.click('.link:has-text("talos-02")'); await shot(pg, 'node-details', '#panel', [['#panel [data-act=cordon]'], ['#panel [data-act=drain]'], ['#panel [data-act=reboot]'], ['#panel [data-act=upgrade]'], ['#panel [data-act=services]'], ['#panel [data-act=patch]']])
        await pg.click('#panel [data-act=upgrade]'); await pg.fill('#f-version', '1.15.0'); await shot(pg, 'node-upgrade', '#form'); await pg.evaluate("document.getElementById('form').close();document.getElementById('panel').close()")
        await go(pg, 'speicher'); await pg.set_viewport_size({'width': 1200, 'height': 1180}); await shot(pg, 'laufwerke', None, [['.gauges'], ['.bay.system'], ['.bay.used'], ['.bay.free'], ['.bay.data']])
        await pg.click('.bay.data .btn.main'); await shot(pg, 'laufwerk-einbinden', '#form'); await pg.evaluate("document.getElementById('form').close()")
        await pg.click('.shelf .bay.used .btn'); await shot(pg, 'laufwerk-entfernen', '#form'); await pg.evaluate("document.getElementById('form').close()")
        await pg.set_viewport_size({'width': 1200, 'height': 1130}); await go(pg, 'backup'); await shot(pg, 'backup', None, [['.stage .big'], ['.bkinfo>div'], ['.bkinfo>div:nth-child(2)'], ['tbody .link', -4, 2], ['[data-act=bkRun]'], ['tr:has(.status.off):last-child .status']])
        await pg.click('[data-act=bkTarget]'); await pg.fill('#f-host', 'nas.example.com'); await pg.fill('#f-path', '/volume1/backup'); await shot(pg, 'backup-ziel', '#form'); await pg.evaluate("document.getElementById('form').close()")
        await pg.click('[data-act=bkPlan]'); await shot(pg, 'backup-zeitplan', '#form'); await pg.evaluate("document.getElementById('form').close()")
        await pg.click('.link:has-text("fileserver")'); await pg.set_viewport_size({'width': 1200, 'height': 900}); await shot(pg, 'backup-staende', '#panel'); await pg.click('#panel [data-act=bkRestore]'); await shot(pg, 'backup-wiederherstellen', '#form'); await pg.evaluate("document.getElementById('form').close(); document.getElementById('panel').close()")
        await go(pg, 'netzwerk'); await pg.set_viewport_size({'width': 1200, 'height': 860}); await shot(pg, 'netzwerk', None, [['#main section'], ['#main section:nth-child(2)']])
        await pg.click('#tools [data-act=newService]'); await pg.fill('#f-name', 'fileserver-ssh'); await shot(pg, 'freigabe-neu', '#form'); await pg.evaluate("document.getElementById('form').close()")
        await go(pg, 'einstellungen'); await pg.set_viewport_size({'width': 1200, 'height': 1180}); await shot(pg, 'einrichtung')
        await pg.set_viewport_size({'width': 1200, 'height': 900})
        tab = lambda t: pg.click(f'#tools [data-act=setupTab][data-id={t}]')
        async def full(name, marks=()):
            await pg.wait_for_timeout(1200); h = await pg.evaluate("document.documentElement.scrollHeight"); await pg.set_viewport_size({'width': 1200, 'height': max(560, h)}); await pg.wait_for_timeout(300); await shot(pg, name, None, marks); await pg.set_viewport_size({'width': 1200, 'height': 900})
        await tab('backup'); await full('einstellungen-backup', [['#main section'], ['#main section:nth-of-type(2)']])
        await tab('speicher'); await full('einstellungen-speicher', [['[data-act=addIscsi]'], ['[data-act=addNfs]'], ['#main section:nth-of-type(2)']])
        await pg.click('[data-act=addIscsi]'); await shot(pg, 'iscsi-neu', '#form'); await pg.evaluate("document.getElementById('form').close()")
        await tab('module'); await full('einstellungen-module')
        await tab('updates'); await full('einstellungen-updates', [['#main section'], ['#main section:nth-of-type(2)'], ['#main section:nth-of-type(3)']])
        await go(pg, 'apps'); await pg.click('.link:has-text("nextcloud")'); await pg.wait_for_timeout(500); await shot(pg, 'app-details', '#panel'); await pg.evaluate("document.getElementById('panel').close()")
        c = await b.new_context(viewport={'width': 1200, 'height': 640}, device_scale_factor=1.5); a = await c.new_page()
        await a.route('**/api/**', lambda x: x.fulfill(status=401, content_type='application/json', body='{"error":"Bitte anmelden."}')); await a.goto('http://127.0.0.1:8099/'); await a.wait_for_selector('#pw'); await a.click('#login summary'); await shot(a, 'anmeldung')
        m = await page(390, 844, has_touch=True, is_mobile=True); await go(m, 'vms'); await m.wait_for_timeout(1500); await shot(m, 'handy')
        await b.close()
asyncio.run(main())
