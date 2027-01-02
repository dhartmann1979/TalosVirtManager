# Marke

TalosVirtManager ist eine Software von **Tafkardarso**. Das Porträt (`tafkardarso.webp`) und der Schriftzug (`tafkardarso-schrift.json`) sind das persönliche Logo von Tafkardarso und nicht zur freien Verwendung gedacht.

![Banner](banner.png)

| Datei | Wofür |
|---|---|
| `logo-breit.svg` | Logo mit Schriftzug, auch auf der Anmeldeseite |
| `icon.svg`, `icon-512.png` | App-Zeichen |
| `icon-klein.svg`, `favicon.ico` | Favicon und Zeichen in der Navigation |
| `icon-quadrat.svg`, `apple-touch-icon.png` | Kachel auf dem Startbildschirm |
| `banner.png` | Kopf der Seite auf GitHub |
| `vorschau.png` | Vorschaubild beim Teilen (GitHub: Settings → Social preview) |
| `iconset/` | Die Icons der Oberfläche als einzelne SVG-Dateien |

![Icon-Set](iconset/iconset.png)

## Gestaltung

- **Farben:** Hintergrund `#04051A`, Eisblau `#38C6FF`, Blau `#1E6BFF`, Violett `#C77DFF`, Magenta `#B02BFF`, Text `#F4F8FF`
- **Schrift:** Überschriften Exo 2 fett kursiv, Text IBM Plex Sans (beide OFL)
- **Form:** kantig, Ecken oben links und unten rechts abgeschrägt, feine Neonlinien
- **Icons:** 24er-Raster, Strich 1,8 mit spitzen Ecken, Fläche halb durchsichtig

Alles entsteht mit `python3 tools/marke.py`. Die Icons werden in `web/js/ui.js` gepflegt.
