# TalosVirtManager

Weboberfläche für Talos Linux mit KubeVirt. Node.js ohne Framework, Oberfläche ohne Build-Schritt, ein Admin-Konto.

## Gedächtnis
- Lies zu Beginn `docs/GEDAECHTNIS.md`: Stand, Entscheidungen, offene Punkte.
- Halte dort jede neue Entscheidung, Erkenntnis und Änderung am Stand fest, im selben Commit wie der Code. Der Nutzer will, dass alles im Repo steht. Danach pushen.
- **Das Repo ist öffentlich.** Keine Zugangsdaten, echten IP-Adressen, Kundennamen oder internen Informationen committen, auch nicht im Gedächtnis.

## Regeln
- Sprache der Oberfläche, Doku und Meldungen: Deutsch, per Du, ohne Kubernetes-Jargon, wo es ein normales Wort gibt.
- Jede Änderung an App oder Manifest bekommt eine neue Version in `package.json`, `deploy/install.yaml` und `docs/GEDAECHTNIS.md`. Die CI veröffentlicht sie.
- Der Einzeiler im README muss immer funktionieren. `install.sh` läuft per `curl | bash`: stdin ist das Skript, Rückfragen lesen von `/dev/tty`.
- Neue API-Aufrufe brauchen das passende Recht in `deploy/install.yaml`. `test/api.test.js` läuft mit genau diesen Rechten. Rechte so klein wie möglich, Secrets nie clusterweit lesbar.
- HTML nur über die Vorlage `h` in `web/js/ui.js` erzeugen, sie maskiert alle Werte.
- `talosctl` ohne Shell aufrufen, Eingaben vorher prüfen. Niemals Nutzereingaben mit führendem `@` oder `-` durchreichen.
- **Zu jeder Änderung gehören Handbuch und Gedächtnis, im selben Commit** (ausdrücklicher Wunsch des Nutzers). Ändert sich etwas in der Bedienung, `docs/HANDBUCH.md` anpassen und die Bilder neu erzeugen: `npm run demo`, dann `python3 tools/bilder.py`. Bilder zeigen nur Demodaten.
- Neue Funktionen auch in `web/js/demo.js` nachstellen, sonst bricht die Vorschau.

## Aufbau
- `server/index.js` HTTP, Anmeldung, statische Dateien
- `server/actions.js` alle API-Routen, `server/state.js` Cluster zu einfachem Modell, `server/manifests.js` Formulare zu Kubernetes-Objekten
- `server/talos.js` talosctl, `server/jobs.js` lange Node-Aktionen, `server/auth.js` Konto und Sitzungen, `server/k8s.js` API-Client
- `server/prepare.js` Nodes für Longhorn und Messwerte vorbereiten
- `server/disks.js` Laufwerke (Talos, Longhorn, local-path). Hier wird gelöscht: Schutzregeln nur mit Test ändern
- `server/backup.js` Backup auf NAS oder S3, Zeitplan, Wiederherstellung. Hier wird gelöscht: Regeln nur mit Test ändern
- `server/console.js` und `web/js/console.js` VM-Konsolen, `keys.js` Tastatur, `layouts.js` erzeugt mit `tools/tastatur.py`, `demo-screen.js` nachgestellte Bildschirme
- `web/js/app.js` Ansichten und Aktionen, `forms.js` Formulare, `ui.js` Bausteine, `demo.js` nachgestellter Cluster, `theme.js` hell oder dunkel

## Prüfen
`npm test`, `ENVTEST=… npm run test:api`, `shellcheck install.sh`, `bash test/install.test.sh`, dann `npm run demo` im Browser ansehen (hell, dunkel, 390 px).
