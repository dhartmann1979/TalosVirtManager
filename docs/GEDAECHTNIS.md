# Projektgedächtnis

Neueste Einträge oben. Hier steht, was man aus dem Code allein nicht erkennt.

## Kopfzeile, Leistung und Fehlersuche (02.01.2027, Version 0.12.0)

- **Alles in der Kopfzeile** (Wunsch): Die Leiste am unteren Rand ist wieder weg. Rechts oben Arbeiten, Meldungen, Hilfe (Version, Updates, Handbuch, Info) und der Avatar für das Konto (Design, Passwort, Abmelden).
- **Merker** (server/memo.js): Zustand, Backups, Laufwerke und Vorbereitung laden immer nur einmal zugleich, die Frist zählt ab dem Ergebnis. Vorher starteten bei langsamem Cluster mehrere Durchgänge nebeneinander.
- **Ohne offene Seite** liest der Server nur noch die Messwerte für die Graphen (`fresh` in server/state.js), nicht den ganzen Cluster. `/history` löst kein volles Laden mehr aus.
- **Arbeitsspeicher:** höchstens drei talosctl-Prozesse zugleich (jeder zählt gegen die Grenze des Pods). Die Zertifikats-Bibliothek wird nur beim allerersten Start geladen.
- **Gefundene Fehler:** Bei mehr als 20 Arbeiten fielen laufende aus der Liste. Ein Tabwechsel konnte eine zweite Abfrage-Kette starten. Warnungen wurden aus den ersten 500 aller Ereignisse gesucht, jetzt fragt die App nur Warnungen ab. Im Rückblick der Konsole wuchs der Bildspeicher ohne Grenze.
- **Gemessen** mit nachgestellter API (300 Pods, 30 VMs), nicht auf einem echten Cluster: ohne offene Seite Rechenzeit 0,68 auf 0,11 s je Minute, Speicher 90 auf 66 MB, Daten von der API 14,6 auf 1,6 MB je Minute.

## Mehr Systeme und Apps, Leiste unten (02.01.2027, Version 0.11.0)

- **Leiste unten** (Wunsch): Zustand links, Arbeiten, Meldungen, Design, Konto und „Info & Rechtliches“ rechts. Oben bleibt nur die Suche.
- **Windows** kommt als Testversion aus dem Microsoft Evaluation Center (Server 2025 und 2022, Windows 11 Enterprise, deutsch). Der Server liest den Link von der Seite, sonst gilt die hinterlegte Weiterleitung.
- **CachyOS** und weitere ISOs: neueste Datei aus dem Verzeichnis oder der Prüfsummen-Liste des Herstellers. Das Formular zeigt sie an.
- **App-Katalog** nach dem Vorbild von Unraid, mit Gruppen und Suche. `mounts` sind Unterordner eines Volumes, `side` Zusatzdienste im selben Pod (Paperless mit Redis). Beides kommt nur aus dem Katalog. `enableServiceLinks` ist aus, sonst liest Paperless `PAPERLESS_PORT` falsch.
- **Logos:** Simple Icons, Windows aus Devicon (MIT). Manche Apps haben dort keines und zeigen ein Kürzel.
- **VMs löschen:** Papierkorb je Zeile und in der Auswahl, Bestätigung durch Eintippen.
- **Apps öffnen** (web/js/openurl.js): eigene IP vor Node-Port vor Webadresse (Ingress); interne Namen nur ohne andere Freigabe. Datenbanken haben keinen Knopf; ohne Freigabe steht dort „Freigeben“.
- **Während eines Updates** wartet die Seite (`/state` liefert `app` und `updating`) und lädt bei neuer Version selbst neu. Das automatische Update kündigt sich 8 Sekunden vorher an.
- **Talos-Update** (`talosUpgrade` in server/prepare.js): baut den Installer aus dem Bauplan des Nodes, prüft die Erweiterungen für die Zielversion bei der Image Factory und danach am Node. Nie automatisch. Noch an keinem echten Cluster erprobt.
- Die Seite heißt jetzt **Einstellungen**, mit Reiter **Module** (optionale Talos-Erweiterungen installieren, Entfernen fehlt noch).
- **Live-Graphen** (web/js/graphs.js): Verlauf der letzten Stunde nur im Arbeitsspeicher des Servers (`/history`), nach Neustart leer.
- **Eigene IP per DHCP:** `install.sh --dhcp` richtet kube-vip (`kube-vip-dhcp`, nur Klasse `kube-vip.io/kube-vip-class`) ein; Freigaben bekommen dann `loadbalancerIPs: 0.0.0.0`. Noch an keinem echten Netz erprobt.
- **Backups** brauchen Longhorn. Bei fremdem Speicher: `install.sh --longhorn` (vorhandene Standardklasse bleibt). Vorhandene Festplatten ziehen nicht um.
- **Externer Speicher** (`server/storage.js`): iSCSI und NFS als PersistentVolume (`tvm-ext-*`, Retain). Talos-Kubelet ruft iscsiadm des Moduls iscsi-tools auf. VMs: Festplatten anhängen und trennen. An keinem echten Cluster und NAS erprobt. Offen: VLAN-Netze (Multus), VM klonen, USB/PCI durchreichen, Multipath.
- **Freigaben** lassen sich in den App-Details ändern (`POST /services/:ns/:name`). Der Installer fragt nach Ingress (Traefik, hostPort 80/443) und DHCP. Traefik darf wie üblich Secrets clusterweit lesen, die App selbst nicht. An keinem echten Cluster erprobt.
- **Einstellungen** haben die Reiter Prüfen, Updates, Konto. Fehlendes installiert weiter der Installer (neu: `--check`), weil die Oberfläche sonst volle Administratorrechte bräuchte.
- **Updates** (`server/versions.js`): Talos-Ziel aus den GitHub-Veröffentlichungen, je Schritt eine Nebenversion. Apps: Prüfsumme des Tags in der Registry gegen das laufende Image, Update schreibt `tag@sha256`. Registries im eigenen Netz werden nicht abgefragt.
- **Noch nicht geprüft:** Updates für Apps und Talos auf einem echten Cluster, Start der Apps und ISOs auf einem echten Cluster, ISO-Ermittlung vom Server aus.

## Aufgeräumte Oberfläche (02.01.2027, Version 0.8.0)

Auftrag des Nutzers: Optik aufgeräumter, intuitiver, professionell und hübsch. Farbwelt Navy aus 0.7.0 bleibt.
- Menü in Gruppen: Betrieb, Infrastruktur, System.
- Übersicht: Zustand und Kennzahlen zuerst, dann Störungen und Warnungen, darunter die Belegung der Nodes.
- Auslastung als Balken statt Ringe. Bei Nodes sind „Ressourcen“ und „Auslastung“ eine Spalte.
- Die Leiste „Mit Auswahl“ erscheint erst, wenn eine VM angekreuzt ist.
- Flächen folgen jetzt auch im hellen Design dem Thema, vorher blieben Teile dunkel.

### Noch in 0.8.0
- **Kleine Displays** (Wunsch: dort effektiv arbeiten): unten vier Menüpunkte plus „Mehr“, Tabellen als kompakte Karten.
- **Aktualisierung** (`server/update.js`): liest die neueste GitHub-Veröffentlichung und tauscht nur das eigene Image. Ändert sich sonst etwas am Manifest, verlangt die App den Installer, Rechte gibt sie sich nie selbst. „Automatisch“ ist auf Wunsch des Nutzers ab Werk an (abschaltbar): Wer Veröffentlichungen im Repo anlegen darf, steuert damit den Cluster.
- **Kataloge** (`web/js/catalog.js`, `server/catalog.js`): VM-Systeme und ISOs mit Mindestwerten, Apps. Wechselnde Dateinamen werden beim Anlegen beim Hersteller ermittelt. Windows bleibt ohne automatischen Download.
- **Logos:** auf Wunsch des Nutzers aus der Bibliothek Simple Icons (CC0, Marken bleiben bei den Inhabern), Windows fehlt dort und zeigt ein Kürzel. Rechtehinweis unter „Info & Rechtliches“.
- **Noch nicht geprüft:** Aktualisierung in einem echten Cluster, Start der neuen Abbilder, ISO-Ermittlung gegen die echten Listen, die Apps aus dem Katalog (manche brauchen unter den Sicherheitsregeln des Clusters eigene Einstellungen).

## Fehler 406 bei Konsole und VM-Aktionen (31.12.2026, Version 0.7.1)

Vom Nutzer auf einem echten Cluster gemeldet, betraf alle Versionen bis 0.7.0.

- **Ursache:** KubeVirt nennt für `console`, `vnc`, `vnc/screenshot`, `start`, `stop`, `restart`, `pause`, `unpause`, `freeze` und `unfreeze` kein Antwortformat. Die Bibliothek go-restful lehnt dann jeden Aufruf ohne `Accept: */*` mit 406 ab. Die App schickte `application/json`.
- **Behebung:** Alle Aufrufe an `subresources.kubevirt.io` senden `*/*` (`options` in `server/k8s.js`).
- **Lehre:** Das nachgestellte KubeVirt im Test nahm alles an. Es lehnt jetzt ab wie das echte. Zusätzlich einmal gegen das echte go-restful geprüft.
- Nebenbei: Scheitert das Anhalten der Dateisysteme beim Backup, steht der Grund jetzt im Verlauf, statt wie ein fehlender Gast-Agent auszusehen.

## Neues Design (30.12.2026, Version 0.7.0)

Auftrag des Nutzers: optisch an einem Bild von Virtualizor orientieren und nachsehen, wie andere Oberflächen Dinge lösen. **Ersetzt die Gestaltung aus 0.2.0.**

- **Nur die Richtung übernommen, nichts kopiert:** dunkles Navy, kompakte Tabellen, Ringe für die Auslastung in der Zeile, Kopfleiste, kräftiges Blau für Aktionen. Eigene Symbole, kein fremdes Logo.
- **Farben:** Navy #1b2039 auf #12162b, Tabellenkopf #2a3158, Blau #2f67ea und #4a86ff, Grün #1fcf9b. Rot nur für Fehler und ab 90 % Auslastung. Voreinstellung ist dunkel, umschaltbar auf hell (`tvm-theme` im Browser, gesetzt in `web/js/theme.js` vor dem ersten Zeichnen).
- **Design Tafkardarso** (Vorlage: Repo DesktopManager). Schriften Exo 2 (Überschriften) und IBM Plex Sans (OFL) aus `@fontsource`, vom eigenen Server ausgeliefert. Es wird nichts von außen geladen.
- **VM-Graphen:** `GET /history` liefert je Messpunkt auch `vms` (`ns/name`: CPU, Kerne, RAM, Größe), eine Stunde, nur im Arbeitsspeicher; abgetastet alle 15 s. Quelle ist metrics-server (virt-launcher-Pod), deshalb nur CPU und RAM, kein Netz und keine Platte.
- **Marke:** `docs/marke/` mit Erzeuger `tools/marke.py` (Logo, Banner, Favicon, Icon-Set). Porträt und Schriftzug sind das persönliche Logo von Tafkardarso. Die Icons stehen in `web/js/ui.js` (`ICONS`: Striche und Fläche), `marke.py` liest sie von dort. Eckig heißt: Schrägen per `clip-path`, Rahmen werden dabei abgeschnitten, Fokusrahmen deshalb nach innen.
- **Recherche** (Virtualizor, Proxmox VE und Datacenter Manager, Harvester). Übernommen: Auslastung direkt in der Liste, Aktionen für mehrere VMs, Suche über alles, sortierbare Spalten, Arbeiten und Meldungen in der Kopfleiste. Schon vorhanden: Konsole, die sich nach einem Umzug wieder verbindet, Backup nach Zeitplan. Bewusst nicht: Kunden, Tarife, Abrechnung, denn es gibt nur einen Nutzer.
- VMs erscheinen jetzt als Liste, Kacheln mit Bildschirm bleiben wählbar.
- **Auslastung je VM** kommt vom metrics-server über den Pod, in dem die VM läuft. Der Arbeitsspeicher enthält dadurch auch den Zwischenspeicher des Gastsystems.

## Backup (30.12.2026, Version 0.6.0)

Auftrag des Nutzers: Backup und Wiederherstellung auf NAS oder S3.

- **Longhorn überträgt, die App bündelt.** `server/backup.js` erstellt je Festplatte einen Longhorn-`Snapshot` und ein `Backup` am Ziel `default`. Es werden nur geänderte Blöcke übertragen. Zusammengehörige Backups tragen dieselbe Kennung (`talosvirtmanager.io/set`).
- **Die VM steckt mit im Backup:** ihre Einstellungen liegen komprimiert im Label `talosvirtmanager.io/def`. Longhorn schreibt Labels mit auf das Ziel, deshalb klappt die Wiederherstellung auch auf einem neuen Cluster. Zugangsdaten aus cloud-init kommen nie hinein.
- **Backups gelten als nicht vertrauenswürdig:** Wer auf das NAS schreiben darf, soll damit nichts im Cluster starten. Fremde Hooks und `hostDisk` werden beim Wiederherstellen verworfen.
- **Sauberer Stand:** Mit Gast-Agent hält die App das Dateisystem über `freeze` höchstens eine Minute an. Ohne Agent entspricht der Stand dem nach einem Stromausfall.
- **Eigener Zeitplan statt Longhorn-`RecurringJob`:** Nur so lassen sich alle Platten einer VM gemeinsam und samt Einstellungen sichern. Er liegt in der ConfigMap `talosvirtmanager-backup`. Fällig ist, was seit dem letzten Termin kein eigenes Backup hat. Dadurch holt die App Verpasstes nach, auch nach einem Neustart. Höchstens drei Versuche je Termin.
- **Aufgeräumt** werden nur automatische Backups des eigenen Clusters (Kennung: UID von `kube-system`) und fehlgeschlagene, auf die ein gelungenes folgte. Zwei Cluster können sich ein Ziel teilen.
- **Wiederherstellen** läuft über `VolumeSnapshotContent` mit `bak://VOLUME/BACKUP` und **`deletionPolicy: Retain`**. Mit `Delete` würde das Aufräumen das Backup auf dem Ziel löschen.
- **cloud-init nach dem Wiederherstellen:** neutrale Daten ohne Benutzer. Firmware-UUID und MAC-Adresse bleiben gleich, damit cloud-init und das Netzwerk der VM nichts Neues erkennen.
- **Zugangsdaten zum Ziel** liegen im Secret `longhorn-system/talosvirtmanager-backup`. Die App darf es nur anlegen und löschen, nicht lesen. Deshalb fragt das Formular sie bei jeder Änderung neu ab.
- Ein anderes oder leeres Ziel entfernt nur die Einträge im Cluster, nie Dateien auf dem Ziel (im Quellcode von Longhorn 1.13.1 geprüft).
- Talos hat NFS 4 und SMB fest im Kernel.
- Grenzen: nur Volumes in Longhorn, ISO-Dateien bleiben draußen, die Backups sind nicht zusätzlich verschlüsselt, Einstellungen von Apps werden nicht gesichert.
- **Geprüft:** ganzer Ablauf gegen einen kube-apiserver 1.36 mit nachgestelltem Longhorn, alle Objekte gegen die echten Definitionen von Longhorn 1.13.1 und Snapshot-Controller, Verhalten im Quellcode von Longhorn nachgelesen. **Noch nicht geprüft:** echtes Longhorn mit echtem NAS oder S3, Start einer wiederhergestellten VM.

## Handbuch (30.12.2026)

Auf Wunsch des Nutzers im Repo: `docs/HANDBUCH.md` mit Bildern in `docs/bilder/`. Die Bilder entstehen automatisch aus der Demo (`tools/bilder.py`), samt nummerierter Marken. Die Reihenfolge der Marken im Skript muss zu den nummerierten Listen im Handbuch passen. **Vorgabe des Nutzers: Handbuch, Bilder und Gedächtnis werden bei jeder Änderung im selben Commit aktualisiert.** Reine Doku-Änderungen lösen keinen Image-Bau aus.

## Abhängigkeiten und Härtung (30.12.2026, Version 0.5.0)

Auftrag des Nutzers: Abhängigkeiten mitinstallieren, alles hübsch, professionell, sicher, fehlerfrei und schnell.

**Installer**
- Installiert mit festen Versionen und SHA-256-Prüfsummen: KubeVirt, CDI, Longhorn, Snapshot-Controller, metrics-server und Zertifikats-Freigabe. Erst wird alles geladen und geprüft, dann angewendet. Beim Anheben einer Version die Prüfsumme in `install.sh` mit ändern.
- **Immer `kubectl apply --server-side`.** Die KubeVirt-Definition ist für das gewöhnliche `apply` zu groß (Grenze 262144 Bytes). Bis 0.4.0 scheiterte der Einzeiler daran. Attrappen zeigen so etwas nicht, deshalb Änderungen gegen einen echten kube-apiserver prüfen.
- Longhorn nur, wenn es noch keine Speicherklasse gibt. Datenordner ist `/var/mnt/longhorn`. Kopien je Volume: Zahl der Nodes ohne NoSchedule, höchstens drei.
- `longhorn-vm` ist die Speicherklasse für VM-Festplatten: `migratable`, Block, von mehreren Nodes nutzbar. Damit klappt der Umzug im laufenden Betrieb.
- Neustarts von Nodes nur mit ausdrücklicher Zustimmung (`--restart-nodes` oder Rückfrage), `--yes` allein reicht nicht.

**Node-Vorbereitung** (`server/prepare.js`)
- Ergänzt iscsi-tools und util-linux-tools über den Bauplan (Schematic) des Nodes, vorhandene Erweiterungen bleiben. Ist der Bauplan unbekannt, bricht sie ab.
- Der Auftrag steht in der ConfigMap `talosvirtmanager-rollout` und übersteht Neustarts der App. Je Node wird nur ein Versuch gemacht, sonst drohte eine Neustartschleife.
- **Talos 1.15** hat die Kubelet-Einstellungen in ein eigenes Dokument `KubeletConfig` verlegt, ohne `extraMounts`. `machine.kubelet` zusätzlich zu setzen lehnt Talos ab. Der Ordner für Longhorn ist deshalb ein `UserVolumeConfig` vom Typ `directory` (ab Talos 1.12), davor ein `extraMounts`.
- `rotate-server-certificates` erst setzen, wenn die Zertifikats-Freigabe läuft, sonst gehen Protokolle und Messwerte nicht mehr.

**Auslieferung**
- `deploy/install.yaml` nennt die feste Version, nicht `latest`: Sonst lädt ein Pod beim Neustart ein neues Image, dem neue Rechte fehlen. Zu jeder Änderung an der App gehört eine neue Version in `package.json`, `deploy/install.yaml` und hier, ein Test prüft das.
- Die CI baut das Image und legt danach eine GitHub-Veröffentlichung an. Der Installer nimmt das Manifest von dort, also nie einen halbfertigen Stand. Actions sind auf Commits festgelegt, Dependabot meldet Neues.

**Sicherheit**
- `patch` auf Secrets gibt den Inhalt zurück und ist damit ein Leserecht. Clusterweit hat die App jetzt nur noch `create`. Dafür entsteht zuerst die VM, dann ihr Secret.
- Abmelden macht das Cookie sofort ungültig. Eigenes Zertifikat über das Secret `talosvirtmanager-tls`, Wechsel ohne Neustart.
- Das Image enthält kein npm mehr.

**Geprüft:** Installer mit allen echten Manifesten gegen einen kube-apiserver 1.36, zweimal hintereinander. Ordner-Volume am echten Talos 1.15. Oberfläche mit axe (WCAG 2.1 AA) und über 1.500 zufälligen Klicks. 400 VMs und 3000 Pods: 27 ms und 36 KB je Abfrage. **Noch nicht geprüft:** ein kompletter Cluster mit laufendem KubeVirt und Longhorn, das Einspielen der Erweiterungen (factory.talos.dev war in der Testumgebung gesperrt).

## Laufwerke (30.12.2026, Version 0.4.0)

Wunsch des Nutzers: Speicher verwalten, wenn Hardware nachgesteckt wird. Umgesetzt in `server/disks.js`, Ansicht unter „Speicher“.
- **Einbinden:** Talos formatiert mit einem `UserVolumeConfig` (XFS, ganze Platte, `/var/mnt/NAME`), ohne Neustart. Danach übernimmt Longhorn (`spec.disks` am Longhorn-Node) oder local-path (`nodePathMap`). Beides wird erkannt, keines installiert. Braucht Talos 1.10.
- **Auswahl der Platte** über WWID, Seriennummer oder `/dev/disk/by-id`, nie über `sdb`. Vor jeder Aktion prüft der Server, ob am Anschluss noch dieselbe Platte steckt.
- **Schutz:** Systemplatte, iSCSI, Longhorn-, Ceph-, ZFS-, LVM- und RAID-Platten werden nie zum Löschen angeboten. Longhorn-Volumes erscheinen auf dem Node selbst als Platte, sie zu löschen würde VMs zerstören.
- **Entfernen:** Longhorn verschiebt erst alle Kopien (`evictionRequested`), abbrechbar, höchstens 24 Stunden. Sonst nur, wenn weder Volume noch Pod den Pfad nutzt.
- Am echten Talos 1.15 in QEMU beobachtet:
  - Altdaten lassen die Einrichtung scheitern (`phase: failed`), die Platte muss vorher gelöscht sein. Benutzte Platten verweigert `wipe disk`.
  - Nach dem Löschen kann eine ältere Kennung auftauchen (XFS unter GPT). Deshalb löschen, bis nichts mehr erkannt wird.
  - Eine gezogene Platte bleibt im `VolumeStatus` auf `ready`, auch nach dem Wiedereinstecken. Erkannt wird das am Zeitstempel: Platte neuer als Volume heißt Neustart nötig.
  - `talosctl get` mit mehreren Nodes liefert gar nichts, wenn einer fehlt. Deshalb je Node einzeln, höchstens zwei gleichzeitig wegen des Arbeitsspeichers.
- **Geprüft:** ganzer Ablauf der App gegen echtes Talos 1.15 im Wartungsmodus mit nachgesteckten Platten, Longhorn mit echtem Schema, aber nachgestelltem Verhalten. **Noch nicht geprüft:** echtes Longhorn und local-path, ein installierter Node, echte NVMe-, SAS- und USB-Hardware.

## Grafische Oberflächen und Zwischenablage (30.12.2026, Version 0.3.0)

- **KubeVirt 1.10 hat kein Feld für die Zwischenablage über VNC.** QEMU kann es mit `qemu-vdagent`. Der Kanal kommt deshalb über einen Sidecar-Hook in die VM-Definition: Annotation `hooks.kubevirt.io/hookSidecars` an der VM-Vorlage, Skript in der ConfigMap `talosvirtmanager-clipboard` im Bereich der VM. Fremde Hooks an der VM bleiben erhalten.
- Nötig ist das Feature-Gate `Sidecar` (Alpha). Der Installer schaltet es ein und ergänzt nur die vorhandene Liste. Folge: Wer VMs anlegen darf, kann eigene Container neben einer VM starten.
- **Live-Migration:** QEMU blockiert sie mit `qemu-vdagent` bis einschließlich 10.0, ab 10.1 geht sie (am QEMU-Quellcode geprüft).
- In der VM muss `spice-vdagent` laufen. Nur Text. Unter Wayland unzuverlässig, deshalb schaltet die GNOME-Vorlage auf Xorg.
- Browser geben die Zwischenablage nur bei Fokus und mit Erlaubnis frei. Strg+V übergibt erst den Text und sendet dann die Taste. Für alles gibt es auch einen Weg von Hand.
- Desktop-VMs: Ubuntu und Debian mit Xfce oder GNOME, Installation über cloud-init. Debian nutzt dafür das `generic`-Abbild, weil `genericcloud` keine Grafiktreiber hat, Ubuntu bekommt aus demselben Grund `linux-generic`.
- Alle neuen VMs haben ein USB-Tablet als Zeigegerät, sonst laufen die Mauszeiger auseinander.
- **Geprüft:** Hook-Ergebnis mit libvirt 10 in QEMU-Optionen übersetzt, Abgleich in beide Richtungen mit Browser, App und einer echten Xorg-VM. **Noch nicht geprüft:** der Hook in einem echten KubeVirt, die Desktop-Installation über cloud-init, Windows.

## Konsole (30.12.2026, Version 0.3.0)

Ziel des Nutzers: besser als bei jedem anderen. Umgesetzt in `server/console.js`, `web/js/console.js`, `web/js/keys.js`.
- **Bild (VNC) und Text (serielle Schnittstelle)** je VM, mehrere VMs als Reiter oder nebeneinander. Minimiert laufen sie weiter, eigenes Browserfenster über `?konsole=bereich/name/vnc`.
- **Text eintippen** wandelt Zeichen in Tasten der gewählten Belegung um, samt AltGr und Tottasten. Tabellen in `web/js/layouts.js`, erzeugt mit `tools/tastatur.py` aus den XKB-Daten. Neue Belegungen dort ergänzen, nie von Hand.
- **Rückblick:** jede Sekunde ein Bild bei sichtbarer Änderung, höchstens 240, nur im Arbeitsspeicher des Browsers.
- **Wiederverbinden** läuft immer mit `keep=1` (KubeVirt: `preserveSession=true`) und verdrängt niemanden. Nur „Hier übernehmen“ tut das. So verdrängen sich zwei Fenster nie endlos gegenseitig. Für die Textkonsole kennt KubeVirt diesen Schutz nicht, den übernimmt der Server selbst.
- **Eigene Close-Codes:** 4001 belegt, 4002 übernommen, 4004 nicht verfügbar. Der Browser erfährt bei abgelehnten WebSockets sonst keinen Grund.
- **Vorschaubilder** kommen aus der KubeVirt-Funktion `vnc/screenshot`, höchstens alle vier Sekunden je VM. Sie stören eine offene Konsole nicht.
- Geprüft gegen eine echte QEMU-VM mit deutscher Tastatur. `´` und `€` macht die Linux-Textkonsole im Gast selbst zu `'` und `¤`.
- `fetch` auf `blob:`-Adressen verbietet die CSP. Blobs deshalb direkt behalten.

## Gestaltung (30.12.2026, Version 0.2.0, überholt seit 0.7.0)

Auf Wunsch des Nutzers moderner und hübscher. Leitidee: Die Übersicht ist eine dunkle Bühne, auf der jeder Node als Einschub mit seinen VMs und Apps erscheint. Alles andere bleibt ruhig: weiße Karten auf Pearl, große Radien, Status als Plakette.
- VMs als Kacheln mit Mini-Bildschirm, umschaltbar auf Liste (Wahl liegt im Browser unter `tvm-vms`).
- Nodes als Karten mit Ringanzeigen, Tabellen für Apps, Volumes und Freigaben.
- Auf dem Handy liegt das Menü unten.
- Einziger Verlauf bleibt Blau nach Grün. Keine externen Schriften, die CSP lässt nur eigene Dateien zu.

## Stand (30.12.2026, Version 0.1.0)

Erste vollständige Version. Geprüft gegen einen echten kube-apiserver 1.36 mit den Rechten aus `deploy/install.yaml`, VM-Vorlagen gegen das Schema von KubeVirt 1.10.

**Noch nicht geprüft:** Betrieb auf einem echten Talos-Cluster. Das betrifft vor allem Live-Migration, Snapshots, Windows-Installation, Räumen mit laufenden VMs und Talos-Upgrade. Diese Punkte zuerst auf einem Testcluster ausprobieren.

## Ziel und Vorgaben des Nutzers
- Modernes, hübsches, intuitives Webinterface, mit dem sich auf Talos alles verwalten lässt: VMs, Container, Nodes, Speicher, Netzwerk.
- VMs laufen mit KubeVirt auf Talos. Es gibt nur einen Nutzer, also einen Admin-Login.
- Installation auf Talos mit einem Einzeiler.
- Alles Wissen zum Projekt wird im GitHub-Repo festgehalten.

## Entscheidungen
- **Node.js ohne Framework:** wenige Laufzeit-Abhängigkeiten (noVNC, xterm, yaml, selfsigned, Schriften Exo 2 und IBM Plex Sans). Kein Build-Schritt für die Oberfläche.
- **Offizielles `talosctl` im Image** statt eigenem gRPC-Client: Upgrades und Config-Patches haben so genau das Verhalten von Talos. Version in `Dockerfile` (`TALOS_VERSION`) mit neuen Talos-Versionen anheben.
- **Zugang zur Talos-API** über `machine.features.kubernetesTalosAPIAccess` und eine Ressource `talos.dev/v1alpha1 ServiceAccount`. Talos legt daraus das Secret `talosvirtmanager-talos` an. Die App erstellt die Ressource selbst, sobald die Funktion frei ist. `os:admin` ist nötig, weil `LifecycleService/Upgrade` und Config-Änderungen nur diese Rolle erlauben.
- **Räumen macht die App, nicht talosctl:** talosctl bräuchte dafür einen kubeconfig. Der eigene Pod wird nie verdrängt.
- **Freigabe nach Neustart** über die Node-Annotation `talosvirtmanager.io/uncordon-after-boot` (alte Boot-ID). Das klappt auch, wenn die App selbst mit neu gestartet ist.
- **Steuerungs-Nodes nur einzeln** neu starten, sonst verliert etcd die Mehrheit.
- **Upgrades höchstens eine Nebenversion weiter.** Vor Talos 1.14 verlangt talosctl ein vollständiges Installer-Image.
- **Festplatten einer VM behalten:** nur bei ausgeschalteter VM, weil das Löschen dann mit `Orphan` läuft und sonst die laufende Instanz verwaist.
- **cloud-init liegt in einem Secret**, nie im VM-Objekt, und gehört der VM (wird mitgelöscht).
- **HTTPS auf NodePort 30443** mit selbst erstelltem Zertifikat, damit der Einzeiler ohne Ingress auskommt.

## Erkenntnisse
- Kubernetes antwortet kurz nach dem Anlegen neuer Erweiterungen mit 429 „storage is (re)initializing“. Lesende Aufrufe werden deshalb wiederholt.
- Eine 429 beim Verdrängen eines VM-Pods ist kein Fehler: KubeVirt stößt damit die Live-Migration an.
- Pakete in der GitHub Container Registry können nach dem ersten Push privat sein. Dann schlägt der Einzeiler mit `ImagePullBackOff` fehl, bis das Paket öffentlich ist.

## Offene Punkte
- Test auf echtem Talos-Cluster
- VMs direkt ins Netzwerk hängen (Multus, Bridge), bisher nur Pod-Netz mit Freigaben
- Zusätzliche Festplatten an VMs
- Kubernetes-Upgrade über die Oberfläche
- Ideen aus der Recherche: VMs klonen, eigene Vorlagen, Schlagworte zum Gruppieren, Verlauf der Auslastung
