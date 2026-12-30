# TalosVirtManager

Weboberfläche für [Talos Linux](https://www.talos.dev/): virtuelle Maschinen (KubeVirt), Container, Nodes, Speicher und Netzwerk an einer Stelle, auf Deutsch und ohne YAML.

## Installieren

Auf deinem Rechner ausführen, nicht auf dem Node (Talos hat keine Shell):

```bash
curl -fsSL https://raw.githubusercontent.com/dhartmann1979/TalosVirtManager/main/install.sh | bash
```

Der Installer zeigt vorher, was er tut, und fragt nach. Danach nennt er Adresse (`https://NODE-IP:30443`) und Passwort. Derselbe Befehl aktualisiert eine bestehende Installation.

**Voraussetzungen:** `kubectl` mit Admin-Zugriff auf den Cluster, für die Node-Funktionen zusätzlich ein eingerichtetes `talosctl`. Unter Windows läuft der Befehl in WSL oder Git Bash.

Der Installer richtet ein, was fehlt:

| Baustein | Wofür | Abwählen |
|---|---|---|
| TalosVirtManager | die Oberfläche, Namespace `talos-virt-manager` | – |
| KubeVirt und CDI (neueste Version), KubeVirt-Funktion `Sidecar` | VMs, Betriebssystem-Abbilder, Zwischenablage | `--no-kubevirt` |
| Talos-API-Zugriff für den Namespace (Rolle `os:admin`) | Neustart, Upgrade, Konfiguration der Nodes | `--no-talos-api` |

Optionen anhängen: `… | bash -s -- --yes --no-talos-api`. Entfernen: `… | bash -s -- --uninstall`.

Nur die Oberfläche, ohne Skript:

```bash
kubectl apply -f https://raw.githubusercontent.com/dhartmann1979/TalosVirtManager/main/deploy/install.yaml
kubectl -n talos-virt-manager get secret talosvirtmanager-admin -o jsonpath='{.data.password}' | base64 -d
```

Eine **Speicherklasse** (zum Beispiel Longhorn) installiert der Installer nicht, weil die Wahl von deinen Festplatten abhängt. Ohne sie lassen sich keine VMs anlegen. Die Seite „Einrichtung“ zeigt, was noch fehlt.

## Was geht

- **VMs:** anlegen (Ubuntu, Debian, AlmaLinux, Windows- oder andere ISO, eigenes Abbild), starten, stoppen, pausieren, Größe ändern, Snapshots, Umzug im laufenden Betrieb
- **Konsole:** Bild und Text, mehrere VMs nebeneinander, Text eintippen passend zur Tastatur der VM, Rückblick auf die letzten Bilder, verbindet sich nach Neustart und Umzug von selbst
- **Grafische Oberflächen:** Ubuntu und Debian auf Wunsch gleich mit Xfce oder GNOME, Zwischenablage in beide Richtungen (Text)
- **Apps:** aus einem Image starten, skalieren, aktualisieren, neu starten, Protokolle
- **Nodes:** Auslastung, sperren, räumen, neu starten, herunterfahren, Talos-Upgrade, Konfiguration ansehen und nach Prüfung ändern
- **Laufwerke:** nachgesteckte Platten erkennen und ohne Neustart einbinden, für Longhorn, local-path oder eigene Zwecke. Vor dem Ausbau Daten verschieben lassen
- **Speicher und Netzwerk:** Volumes, Freigaben (Services), Webadressen (Ingress)

## Sicherheit

Wer sich anmelden kann, steuert den ganzen Cluster samt Nodes. Port 30443 gehört deshalb nur ins interne Netz oder hinter ein VPN. Passwort und Zertifikat entstehen beim ersten Start im Cluster und stehen nie im Repo. Das Zertifikat ist selbst signiert.

Passwort vergessen: `kubectl -n talos-virt-manager delete secret talosvirtmanager-admin` und danach `kubectl -n talos-virt-manager rollout restart deployment/talosvirtmanager`. Es entsteht ein neues.

## Entwickeln

```bash
npm ci && npm test
ENVTEST=/pfad/zu/envtest npm run test:api   # braucht etcd, kube-apiserver und kubectl
npm run demo                                # Vorschau: http://localhost:8099/?demo
```

Stand, Entscheidungen und offene Punkte: [`docs/GEDAECHTNIS.md`](docs/GEDAECHTNIS.md).
