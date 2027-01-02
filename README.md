<p align="center"><img src="docs/marke/banner.png" alt="TalosVirtManager von Tafkardarso"></p>

# TalosVirtManager

Weboberfläche für [Talos Linux](https://www.talos.dev/): virtuelle Maschinen (KubeVirt), Container, Nodes, Speicher und Netzwerk an einer Stelle, auf Deutsch und ohne YAML.

**[Zum Handbuch](docs/HANDBUCH.md)** mit Bildern und Schritt-für-Schritt-Anleitungen.

![Übersicht mit nummerierten Bereichen](docs/bilder/uebersicht.png)

Auf der Übersicht: **1** neues Laufwerk einbinden, **2** Zustand in einem Satz, **3** Auslastung in Zahlen, **4** was Aufmerksamkeit braucht, **5** letzte Warnungen, **6** Belegung je Node.

## Ein Blick hinein

| | |
|---|---|
| ![Virtuelle Maschinen](docs/bilder/vms.png)<br>**VMs:** suchen, als Liste oder Kacheln, mehrere auf einmal steuern | ![Konsole](docs/bilder/konsole.png)<br>**Konsole:** Bild oder Text, Text eintippen, Rückblick, Vollbild |
| ![Apps](docs/bilder/apps.png)<br>**Apps:** aus dem Katalog oder einem Image, mit Öffnen-Knopf | ![Laufwerke](docs/bilder/laufwerke.png)<br>**Laufwerke:** neue Platten erkennen und ohne Neustart einbinden |
| ![Backup](docs/bilder/backup.png)<br>**Backup:** auf NAS oder S3, nach Zeitplan | ![Externer Speicher](docs/bilder/einstellungen-speicher.png)<br>**Externer Speicher:** iSCSI und NFS vom NAS |

## Installieren

Auf deinem Rechner ausführen, nicht auf dem Node (Talos hat keine Shell):

```bash
curl -fsSL https://raw.githubusercontent.com/dhartmann1979/TalosVirtManager/main/install.sh | bash
```

Der Installer zeigt vorher, was er tut, und fragt nach. Danach nennt er Adresse (`https://NODE-IP:30443`) und Passwort. Derselbe Befehl aktualisiert eine bestehende Installation.

**Voraussetzungen:** `kubectl` mit Admin-Zugriff auf den Cluster, für die Node-Funktionen zusätzlich ein eingerichtetes `talosctl`. Unter Windows läuft der Befehl in WSL oder Git Bash.

Der Installer richtet ein, was fehlt. Vorhandenes bleibt in seiner Version. Jede Datei hat eine feste Version und wird vor dem Anwenden mit ihrer Prüfsumme verglichen.

| Baustein | Wofür | Abwählen |
|---|---|---|
| TalosVirtManager | die Oberfläche, Namespace `talos-virt-manager` | – |
| KubeVirt 1.10.0 (mit Funktion `Sidecar`) und CDI 1.67.0 | VMs, Betriebssystem-Abbilder, Zwischenablage | `--no-kubevirt` |
| Longhorn 1.13.1 und Snapshot-Controller | Speicher für VMs und Apps, nur wenn es noch keinen gibt | `--no-storage` |
| metrics-server 0.9.2 und Zertifikats-Freigabe | Auslastung der Nodes | `--no-metrics` |
| Talos-API-Zugriff für den Namespace (Rolle `os:admin`) | Nodes und Laufwerke verwalten | `--no-talos-api` |

Longhorn braucht auf jedem Node die Systemerweiterungen `iscsi-tools` und `util-linux-tools`. Fehlen sie, fragt der Installer, ob die App sie einspielen darf. Dabei startet jeder Node nacheinander einmal neu. Ohne Rückfrage geht das mit `--restart-nodes`, später jederzeit unter „Einstellungen“.

Nutzt der Cluster schon einen anderen Speicher, kommt Longhorn nur mit `--longhorn` dazu. Backups brauchen Longhorn.

Optionen anhängen: `… | bash -s -- --yes --no-metrics`. Entfernen: `… | bash -s -- --uninstall`.

Nur die Oberfläche, ohne Skript:

```bash
kubectl apply --server-side -f https://github.com/dhartmann1979/TalosVirtManager/releases/latest/download/install.yaml
kubectl -n talos-virt-manager get secret talosvirtmanager-admin -o jsonpath='{.data.password}' | base64 -d
```

## Was geht

- **VMs:** anlegen (Ubuntu, Debian, AlmaLinux, Windows- oder andere ISO, eigenes Abbild), starten, stoppen, pausieren, Größe ändern, Snapshots, Umzug im laufenden Betrieb
- **Alles im Blick:** Live-Graphen und Statistik für Nodes und jede VM, Auslastung direkt in der Liste, Aktionen für mehrere VMs auf einmal, Suche über alles, dunkles und helles Design
- **Konsole:** Bild und Text, mehrere VMs nebeneinander, Text eintippen passend zur Tastatur der VM, Rückblick auf die letzten Bilder, verbindet sich nach Neustart und Umzug von selbst
- **Grafische Oberflächen:** Ubuntu und Debian auf Wunsch gleich mit Xfce oder GNOME, Zwischenablage in beide Richtungen (Text)
- **Apps:** aus einem Image starten, skalieren, aktualisieren, neu starten, Protokolle
- **Nodes:** Auslastung, sperren, räumen, neu starten, herunterfahren, Talos-Upgrade, Konfiguration ansehen und nach Prüfung ändern
- **Backup:** VMs und Volumes nach Zeitplan auf NAS (NFS, SMB) oder S3 sichern und wiederherstellen, auch auf einem neuen Cluster
- **Laufwerke:** nachgesteckte Platten erkennen und ohne Neustart einbinden, für Longhorn, local-path oder eigene Zwecke. Vor dem Ausbau Daten verschieben lassen
- **Speicher und Netzwerk:** Volumes, iSCSI und NFS vom NAS, Freigaben (Services), Webadressen (Ingress)
- **Updates:** die Oberfläche selbst, Talos samt Modulen und die Apps

## Sicherheit

Wer sich anmelden kann, steuert den ganzen Cluster samt Nodes. Port 30443 gehört deshalb nur ins interne Netz oder hinter ein VPN. Passwort und Zertifikat entstehen beim ersten Start im Cluster und stehen nie im Repo. Das Zertifikat ist selbst signiert. Ein eigenes hinterlegst du so, es gilt nach spätestens zehn Minuten:

```bash
kubectl -n talos-virt-manager create secret tls talosvirtmanager-tls --cert=zertifikat.pem --key=schluessel.pem
```

Passwort vergessen: `kubectl -n talos-virt-manager delete secret talosvirtmanager-admin` und danach `kubectl -n talos-virt-manager rollout restart deployment/talosvirtmanager`. Es entsteht ein neues.

## Entwickeln

```bash
npm ci && npm test
ENVTEST=/pfad/zu/envtest npm run test:api   # braucht etcd, kube-apiserver und kubectl
npm run demo                                # Vorschau: http://localhost:8099/?demo
```

Stand, Entscheidungen und offene Punkte: [`docs/GEDAECHTNIS.md`](docs/GEDAECHTNIS.md).

## Marke

TalosVirtManager ist eine Software von **Tafkardarso**. Logo, Banner, Icon-Set und die Regeln dazu stehen in [`docs/marke/`](docs/marke/README.md).
