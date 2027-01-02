<p align="center"><img src="marke/logo-breit.svg" alt="TalosVirtManager von Tafkardarso" width="560"></p>

# Handbuch TalosVirtManager

Stand: Version 0.12.0. Die Bilder zeigen einen Beispielcluster mit erfundenen Namen und Werten.

> **Vor dem Einsatz mit wichtigen Daten:** Probiere Umzug laufender VMs, Snapshots, Windows-VMs, Talos-Upgrades, das Ausbauen von Laufwerken sowie Backup und Wiederherstellung zuerst auf einem Testcluster aus. Auf einem kompletten Cluster sind diese Abläufe noch nicht erprobt.

**Inhalt**

1. [Schnellstart](#1-schnellstart)
2. [Installieren](#2-installieren)
3. [Anmelden](#3-anmelden)
4. [Einstellungen](#4-einstellungen)
5. [Übersicht](#5-übersicht)
6. [Virtuelle Maschinen](#6-virtuelle-maschinen)
7. [Konsole](#7-konsole)
8. [Apps](#8-apps)
9. [Nodes](#9-nodes)
10. [Speicher und Laufwerke](#10-speicher-und-laufwerke)
11. [Backup und Wiederherstellung](#11-backup-und-wiederherstellung)
12. [Netzwerk](#12-netzwerk)
13. [Sicherheit](#13-sicherheit)
14. [Aktualisieren und entfernen](#14-aktualisieren-und-entfernen)
15. [Hilfe bei Problemen](#15-hilfe-bei-problemen)
16. [Begriffe](#16-begriffe)

---

## 1. Schnellstart

1. Auf deinem Rechner installieren:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/dhartmann1979/TalosVirtManager/main/install.sh | bash
   ```

2. Die angezeigte Adresse öffnen (`https://NODE-IP:30443`) und die Zertifikatswarnung des Browsers bestätigen.
3. Mit dem angezeigten Passwort anmelden und es über das Konto-Symbol unten rechts ändern.
4. Unter **Einstellungen** prüfen, ob alles auf „Bereit“ steht. Steht dort **Nodes vorbereiten**, klicke darauf.
5. Unter **VMs** auf **Neue VM** klicken, Namen und Passwort eingeben, **VM anlegen**.

Die VM lädt ihr Betriebssystem und startet von selbst. Unter **VMs** öffnet der Knopf mit dem Bildschirm die Konsole.

## 2. Installieren

### Was du brauchst

| Was | Wofür |
|---|---|
| Einen laufenden Talos-Cluster mit Internetzugang | Der Cluster lädt Programme und Betriebssysteme herunter |
| `kubectl` mit Administratorrechten auf deinem Rechner | Installation |
| `talosctl`, eingerichtet für deine Steuerungs-Nodes | Freigabe der Talos-API. Ohne sie fehlen Node- und Laufwerksverwaltung, und Longhorn wird nicht installiert |
| Intel VT-x oder AMD-V im BIOS aktiviert | VMs |

Unter Windows führst du den Befehl in WSL oder Git Bash aus. Auf dem Node selbst geht es nicht, Talos hat keine Shell.

### Ablauf

Der Installer zeigt zuerst, was er tun wird, und fragt nach. Vorhandenes bleibt in seiner Version. Braucht Longhorn noch Systemerweiterungen, fragt er ein zweites Mal: Dabei startet **jeder Node nacheinander einmal neu**. Bei „Nein“ holst du das später unter **Einstellungen** nach.

### Optionen

An den Befehl anhängen, zum Beispiel `… | bash -s -- --yes --no-metrics`:

| Option | Wirkung |
|---|---|
| `--yes` | Ohne Rückfrage installieren. Nodes werden dabei nicht neu gestartet |
| `--restart-nodes` | Nodes für Longhorn nacheinander vorbereiten und neu starten |
| `--no-kubevirt` | KubeVirt und CDI nicht installieren |
| `--no-storage` | Longhorn und Snapshots nicht installieren |
| `--no-metrics` | Messwerte nicht installieren |
| `--no-talos-api` | Talos-API nicht freischalten |
| `--uninstall` | TalosVirtManager entfernen |

## 3. Anmelden

![Anmeldeseite mit Passwortfeld](bilder/anmeldung.png)

Es gibt ein Administratorkonto, deshalb fragt die Seite nur nach dem Passwort. Der Browser warnt beim ersten Aufruf, weil das Zertifikat selbst erstellt ist. Ein eigenes hinterlegst du wie unter [Sicherheit](#13-sicherheit) beschrieben.

Eine Anmeldung gilt zwölf Stunden. Nach zehn falschen Versuchen ist eine Minute Pause.

**Passwort nicht zur Hand?** Das bei der Installation erzeugte Passwort liest du so aus. Hast du es schon geändert, hilft [Passwort vergessen](#passwort-vergessen).

```bash
kubectl -n talos-virt-manager get secret talosvirtmanager-admin -o jsonpath='{.data.password}' | base64 -d
```

## 4. Einstellungen

![Seite Einstellungen mit der Liste aller Voraussetzungen](bilder/einrichtung.png)

Die Seite hat die Reiter **Prüfen**, **Backup**, **Speicher**, **Module**, **Updates** und **Konto**. Unter *Prüfen* steht, ob dem Cluster etwas fehlt. **Bereit** heißt: nichts zu tun. **Fehlt** ist nötig, **Optional** schaltet Zusatzfunktionen frei. **Erneut prüfen** fragt auch den Internetzugang neu ab.

Was der Installer ergänzen kann, sammelt **Fehlendes installieren** oben auf der Seite mit dem passenden Befehl. Du führst ihn auf deinem Rechner aus. Mit `-s -- --check` am Ende prüft er nur und ändert nichts. Die Oberfläche installiert diese Teile nicht selbst, dafür bräuchte sie volle Administratorrechte.

| Gruppe | Eintrag | Bedeutung |
|---|---|---|
| Nodes | Alle Nodes erreichbar | Jeder Node meldet sich bereit |
| Nodes | Talos-API | Nodes neu starten, aktualisieren und Laufwerke verwalten |
| Nodes | Nodes vorbereitet | Alle Nodes haben, was Longhorn und Messwerte brauchen |
| Virtuelle Maschinen | KubeVirt, CDI | Betrieb von VMs und Laden von Betriebssystemen |
| Virtuelle Maschinen | Hardware-Virtualisierung | Mindestens ein Node kann VMs ausführen. Fehlt sie, schalte VT-x oder AMD-V im BIOS ein. Läuft Talos selbst in einer VM, brauchst du verschachtelte Virtualisierung |
| Speicher und Backup | Speicherklasse, Snapshots | Festplatten für VMs und Apps, Stände zum Zurücksetzen |
| Speicher und Backup | Backup-Ziel | NAS oder Online-Speicher ist eingerichtet und erreichbar |
| Komfort | Zwischenablage, Messwerte | Text zwischen dir und einer VM kopieren, echte Auslastung |
| Netzwerk | Internetzugang | Der Cluster erreicht die Quellen für Downloads und Updates |
| Netzwerk | Webadressen (Ingress) | Ein Ingress-Controller ist vorhanden. Den richtest du selbst ein |

**Nodes vorbereiten** arbeitet einen Node nach dem anderen ab und hält an, sobald etwas schiefgeht. Mit **Anhalten** stoppst du selbst, ein bereits laufender Node wird noch fertig.

### Backup

![Reiter Backup mit Ziel und Zeitplan](bilder/einstellungen-backup.png)

1. **Ziel.** Wohin gesichert wird, ob es erreichbar ist, und die Knöpfe zum Ändern und Prüfen.
2. **Zeitplan.** Wann gesichert wird und wie viele Stände bleiben.

Fehlt Longhorn, steht hier stattdessen der Befehl zum Nachinstallieren.

### Speicher

![Reiter Speicher mit externem Speicher und den Kennungen der Nodes](bilder/einstellungen-speicher.png)

1. **iSCSI verbinden:** ein Laufwerk (LUN) vom NAS anschließen.
2. **NFS-Freigabe verbinden:** einen Ordner vom NAS einbinden.
3. **Kennungen der Nodes.** Diese trägst du am NAS als erlaubte Initiatoren ein.

<img src="bilder/iscsi-neu.png" alt="Dialog iSCSI-Laufwerk verbinden" width="560">

Mehr dazu unter [Externer Speicher](#externer-speicher-iscsi-und-nfs).

### Module

![Reiter Module mit den Talos-Modulen je Node](bilder/einstellungen-module.png)

Module sind Zusätze für Talos, zum Beispiel für iSCSI oder Grafikkarten. **Module hinzufügen** aktualisiert den Node mit den gewählten Modulen und startet ihn dabei neu. Jedes spätere Talos-Update nimmt sie mit.

### Updates

![Reiter Updates mit Oberfläche, Talos und Apps](bilder/einstellungen-updates.png)

1. **TalosVirtManager:** installierte Version und automatisches Aktualisieren.
2. **Talos auf den Nodes:** einen Node nach dem anderen aktualisieren.
3. **Apps:** welche eine neuere Version haben.

## 5. Übersicht

### Kopfzeile

![Kopfzeile mit Suche, Zustand des Clusters und Knöpfen](bilder/kopfleiste.png)

Die Kopfzeile ist auf jeder Seite da.

1. **Suche über alles.** Findet VMs, Apps, Nodes, Volumes und Freigaben nach Name, Bereich oder Adresse. Die Taste `/` springt hinein, Enter öffnet den ersten Treffer.
2. **Zustand des Clusters:** Nodes und VMs, dazu die gerade laufende Arbeit. Auf kleinen Bildschirmen ausgeblendet.
3. **Meldungen.** Die Zahl zeigt, wie viel gerade nicht stimmt. Ein Klick führt direkt hin.
4. **Hilfe:** Version, Updates, Handbuch und „Info und Rechtliches“ mit den Hinweisen zu Marken und Logos. Eine Zahl am Knopf heißt: Es gibt eine neue Version.
5. **Konto:** helles oder dunkles Design, Passwort ändern und abmelden.

Laufen Arbeiten wie Backups, Umzüge von Daten oder Neustarts, erscheint vor den Meldungen ein weiterer Knopf dafür.

<img src="bilder/menue-hilfe.png" alt="Geöffnetes Menü Hilfe" width="280"> <img src="bilder/menue-konto.png" alt="Geöffnetes Konto-Menü" width="280">

### Auslastung live

Die Übersicht zeigt CPU und Arbeitsspeicher der letzten fünf Minuten als laufende Graphen, für alle Nodes oder einen einzelnen. Fahre mit der Maus oder dem Finger darüber, um einen Zeitpunkt abzulesen. Kubernetes misst etwa alle 15 Sekunden neu. Ohne Messwerte (metrics-server) fehlen die Graphen.

### Startseite

![Übersicht mit nummerierten Bereichen](bilder/uebersicht.png)

1. **Neue Laufwerke.** Ein Hinweis erscheint, sobald eine Platte nachgesteckt wurde. Mit dem Kreuz blendest du ihn aus.
2. **Zustand in einem Satz.** Hier siehst du, ob etwas deine Aufmerksamkeit braucht.
3. **Kennzahlen.** Auslastung aller Nodes, laufende VMs und Apps ohne Störung.
4. **Braucht Aufmerksamkeit.** Alle Störungen mit Ursache und direktem Weg dorthin.
5. **Letzte Warnungen.** Meldungen aus dem Cluster, die neuesten zuerst.
6. **Was läuft wo.** Jeder Balken ist ein Node, seine Länge steht für den Arbeitsspeicher. Blau sind VMs, Grün Apps, Grau das System, der Rest ist frei. Ein Klick auf einen Block öffnet die Details.

Laufen gerade Arbeiten an Nodes, erscheint zusätzlich **Laufende Arbeiten** mit dem Knopf **Verlauf**.

Auf dem Handy liegt das Menü unten:

<img src="bilder/handy.png" alt="Liste der VMs auf dem Handy mit Navigation am unteren Rand" width="300">

## 6. Virtuelle Maschinen

![Seite Virtuelle Maschinen mit nummerierten Bedienelementen](bilder/vms.png)

1. **Liste filtern** nach Name, System, Node, Adresse oder Status.
2. **Kacheln oder Liste.** Dein Browser merkt sich die Wahl.
3. **Neue VM** anlegen.
4. **Live-Graphen** über alle laufenden VMs: CPU und Arbeitsspeicher mit Mittel, Höchst- und Tiefstwert, für 5 Minuten oder 1 Stunde.
5. **Mehrere VMs auf einmal.** Links ankreuzen, dann erscheint diese Leiste. Aktion wählen, **Ausführen**. Möglich sind Starten, Herunterfahren, Neu starten und Jetzt sichern. VMs, zu denen die Aktion gerade nicht passt, werden übersprungen.
6. **Name.** Ein Klick öffnet die Details.
7. **Auslastung.** CPU und Arbeitsspeicher jetzt, darunter der Verlauf der letzten 5 Minuten. Ab 90 % wird der Balken rot. Dafür müssen unter **Einstellungen** die Messwerte bereit sein.
8. **Schnellzugriff:** Konsole, Neustart, Herunterfahren oder Starten.

Ein Klick auf eine Spaltenüberschrift sortiert die Liste, ein zweiter dreht die Reihenfolge um. Das geht auch bei Apps, Nodes und Volumes.

> Der Arbeitsspeicher einer VM wirkt oft voll, obwohl darin noch Platz ist: Betriebssysteme nutzen freien Speicher als Zwischenspeicher und geben ihn nicht zurück.

**Kacheln** zeigen eine Vorschau des Bildschirms. Ein Klick darauf öffnet die Konsole, bei ausgeschalteten VMs startet er sie:

![VMs als Kacheln mit Vorschau der Bildschirme](bilder/vms-kacheln.png)

### Eine VM anlegen

<img src="bilder/vm-neu.png" alt="Formular Neue VM" width="560">

1. **Name und Bereich** eingeben. Der Bereich ordnet zusammen, was zusammengehört. Neue Bereiche entstehen von selbst.
2. **Betriebssystem** wählen:
   - *Sofort startklar* (Ubuntu, Debian, AlmaLinux, Rocky, Fedora): wird geladen und läuft ohne Installation.
   - *Installations-ISO* (unter anderem Windows, CachyOS, Linux Mint, openSUSE, Kali, FreeBSD): die neueste Datei wird geladen, installiert wird in der Konsole.
   - *Eigene Windows-ISO* und *Andere ISO*: Adresse der ISO-Datei selbst angeben.
   - *Eigenes Abbild*: Adresse einer qcow2-, img- oder raw-Datei.
3. **Größe** wählen oder unter *Eigene* selbst festlegen.
4. **Zugang** festlegen: ein Passwort, einen öffentlichen SSH-Schlüssel oder beides.
5. **Grafische Oberfläche** (nur Ubuntu und Debian): *Xfce* ist schlank, *GNOME* braucht mehr Speicher. Die Installation läuft beim ersten Start und dauert je nach Leitung 10 bis 30 Minuten, danach startet die VM einmal neu. Ein Passwort und 25 GB Festplatte sind Pflicht.
6. **VM anlegen** klicken.

Unter **Weitere Einstellungen**:

| Einstellung | Wann du sie brauchst |
|---|---|
| Zwischenablage mit der Konsole abgleichen | Für VMs mit grafischer Oberfläche |
| Tastatur | Belegung in der VM, voreingestellt ist Deutsch |
| Speicherklasse | Nur, wenn es mehrere gibt |
| Auf mehreren Nodes gleichzeitig nutzbar | Damit die VM im laufenden Betrieb umziehen kann |
| Nach dem Anlegen starten | Abschalten, wenn die VM zunächst aus bleiben soll |

### Eine VM verwalten

<img src="bilder/vm-details.png" alt="Details einer VM mit nummerierten Knöpfen" width="560">

<img src="bilder/festplatte-neu.png" alt="Dialog Festplatte hinzufügen" width="560">

**Festplatte hinzufügen** in den Details gibt der VM eine neue, leere Festplatte oder ein freies Volume. Läuft die VM, erscheint sie nach dem nächsten Neustart.

1. **Steuern.** *Herunterfahren* beendet das System sauber und schaltet nach drei Minuten ohne Reaktion aus. *Pausieren* friert die VM ein.
2. **Eckdaten.** System, Größe, Node und Adresse.
3. **Größe ändern.** Kerne und Arbeitsspeicher. Gilt nach dem nächsten Neustart über die App.
4. **Auf anderen Node umziehen**, ohne die VM auszuschalten. Ist der Knopf grau, ist eine Festplatte nur von einem Node aus nutzbar.
5. **Snapshot anlegen.** Hält den Stand der Festplatten fest, zum Beispiel vor einem Update. Zum **Zurücksetzen** muss die VM ausgeschaltet sein. Alles seit dem Snapshot geht dabei verloren.
6. **VM löschen.** Löscht auch die Festplatten. Ist die VM ausgeschaltet, kannst du sie mit **Festplatten behalten** retten. Zur Sicherheit tippst du den Namen ein.

> Ein Snapshot ersetzt keine Sicherung: Er liegt auf demselben Speicher wie die VM. Dafür ist das [Backup](#11-backup-und-wiederherstellung) da.

### Statistik einer VM

<img src="bilder/vm-statistik.png" alt="Live-Graphen für CPU und Arbeitsspeicher einer VM mit Mittel, Höchst- und Tiefstwert" width="560">

In den Details einer laufenden VM stehen ihre Graphen. Unter jedem Graphen siehst du Mittel, Höchst- und Tiefstwert des gewählten Zeitraums, mit der Maus oder dem Finger den Wert zu einem Zeitpunkt.

Die Werte liegen nur im Arbeitsspeicher der Oberfläche und reichen höchstens eine Stunde zurück. Nach einem Neustart oder Update beginnen sie neu. War eine VM aus, bleibt dort eine Lücke. Netzwerk und Festplattenzugriffe werden nicht gemessen.

### VMs löschen

Der **Papierkorb** am Ende einer Zeile löscht eine VM. Für mehrere kreuzt du sie an und wählst **Mit Auswahl → Löschen**. Vor dem Löschen tippst du den Namen ein, bei mehreren das Wort `löschen`. **Gelöscht ist endgültig, samt Festplatten.** Sind alle betroffenen VMs ausgeschaltet, kannst du die Festplatten behalten. Vorhandene Backups bleiben am Backup-Ziel.

### Katalog für Systeme und ISOs

Unter **Neue VM** steht bei jedem System, wie viele Kerne, wie viel RAM und Festplatte es mindestens braucht. Beim Auswählen füllt sich die Größe mit einem Vorschlag, darunter lässt sich nichts anlegen. Installations-ISOs holt der Cluster in der jeweils neuesten Version vom Hersteller. Windows Server 2025, Windows Server 2022 und Windows 11 Enterprise sind **Testversionen** von Microsoft mit begrenzter Laufzeit, es gelten deren Lizenzbedingungen. Das farbige Kürzel neben einer VM zeigt ihr System. Die meisten Systeme und Apps erscheinen mit ihrem Logo, der Rest mit einem Kürzel. Rechte und Quellen stehen unter **Info & Rechtliches** unten rechts.

### Festplatten einer VM

In den Details einer VM fügst du mit **Festplatte hinzufügen** eine neue, leere Festplatte oder ein freies Volume an, auch ein iSCSI-Laufwerk. **Trennen** behält das Volume, die Systemfestplatte bleibt immer dran. Bei laufender VM gilt die Änderung nach dem Neustart.

## 7. Konsole

![Konsole einer VM mit nummerierter Werkzeugleiste](bilder/konsole.png)

1. **Reiter.** Jede geöffnete VM hat einen eigenen.
2. **Bild oder Text.** *Bild* zeigt den Bildschirm. *Text* ist eine Textkonsole mit Suche und langem Verlauf, ideal für Linux-Server. Windows nutzt sie normalerweise nicht.
3. **Strg+Alt+Entf** senden. Weitere Kombinationen stehen unter **Tasten**, etwa Windows-Taste oder Alt+Tab.
4. **Text eintippen**, siehe unten.
5. **Zwischenablage** abgleichen, siehe unten.
6. **Rückblick** auf frühere Bilder.
7. **VM steuern:** neu starten, herunterfahren, ausschalten, Snapshot.
8. **Foto** des Bildschirms kopieren oder speichern.
9. **Einpassen oder Originalgröße.**
10. **Vollbild.** In Chrome und Edge gehen dann auch Tasten wie Alt+Tab an die VM. Zurück geht es mit langem Druck auf Esc.
11. **Zurück zur Übersicht.** Die Konsolen laufen weiter und warten unten rechts.

Startet die VM neu oder zieht sie um, verbindet sich die Konsole von selbst wieder. Ist sie schon woanders geöffnet, fragt sie, bevor sie übernimmt. Der Knopf ganz rechts öffnet die Konsole in einem eigenen Fenster.

### Text eintippen

<img src="bilder/konsole-eintippen.png" alt="Dialog Text eintippen" width="560">

Für Stellen, an denen Einfügen nicht geht, zum Beispiel beim Anmelden. Die App drückt die passenden Tasten für dich.

- **Tastatur in der VM** muss zur Einstellung in der VM passen, sonst werden Sonderzeichen vertauscht.
- **Verdeckt eingeben** verbirgt ein Passwort auf deinem Bildschirm.
- Fehlen Zeichen, wähle bei **Tempo** „Vorsichtig“.

### Mehrere VMs und Zwischenablage

![Zwei Konsolen nebeneinander, bei einer ist das Menü Zwischenablage geöffnet](bilder/konsole-nebeneinander.png)

Mit **Nebeneinander** siehst du alle geöffneten Konsolen gleichzeitig. Tastatureingaben gehen an die blau umrandete.

**Zwischenablage einrichten:**

1. In der Konsole auf **Zwischenablage**, dann **Einrichten** klicken.
2. Die VM über die App neu starten. Ein Neustart aus der VM heraus genügt nicht.
3. In der VM einmalig das Hilfsprogramm installieren. VMs, die du mit grafischer Oberfläche angelegt hast, haben es schon.

   | System | Programm |
   |---|---|
   | Debian, Ubuntu | `sudo apt install spice-vdagent` |
   | Fedora | `sudo dnf install spice-vdagent` |
   | Windows | „spice-guest-tools“ von [spice-space.org](https://www.spice-space.org/download.html) |

4. In der VM neu anmelden.

Danach klappen Strg+C und Strg+V in beide Richtungen, allerdings nur mit Text. Beim ersten Mal fragt der Browser um Erlaubnis. Verweigert er sie, nimm **Zwischenablage → Text senden**.

### Rückblick

![Rückblick mit Zeitleiste am unteren Rand](bilder/konsole-rueckblick.png)

1. **Zeitleiste** zu früheren Bildern ziehen, etwa zu einer Fehlermeldung beim Start.
2. **Bild speichern** legt das gezeigte Bild auf deinem Rechner ab.
3. **Zurück zu live** zeigt wieder den aktuellen Bildschirm.

Die App hält höchstens 240 Bilder fest, nur im Browser und nur, solange die Konsole geöffnet ist.

## 8. Apps

![Liste der Apps, eine davon mit Fehler](bilder/apps.png)

Eine App ist ein Container-Programm. Die Spalte **Erreichbar über** zeigt die Adresse. Bei einer Störung steht die Ursache direkt im Status, hier lässt sich ein Image nicht laden. Systemdienste sind ausgeblendet, das Kästchen unter der Liste zeigt sie an.

### Eigene IP vom Router (DHCP)

Damit eine App eine eigene Adresse in deinem Netz bekommt, führst du einmal den Installer mit dem Zusatz `--dhcp` aus:

```bash
curl -fsSL https://raw.githubusercontent.com/dhartmann1979/TalosVirtManager/main/install.sh | bash -s -- --dhcp
```

Er richtet **kube-vip** ein. Danach fragt jede Freigabe mit **Eigene Adresse** beim Router eine IP an. Sie erscheint unter **Erreichbar über**, und **Öffnen** nutzt sie. Jede Freigabe zeigt sich im Router als eigenes Gerät. Freigaben, die schon vorher angelegt waren, löschst du und legst sie neu an. In virtuellen Netzen muss der Switch mehrere MAC-Adressen je Anschluss erlauben.

### Freigaben ändern

Ein Klick auf die App zeigt ihre **Freigaben** und **Webadressen**. **Bearbeiten** ändert Art, Port und Protokoll, **Löschen** entfernt den Zugang. **Webadresse hinzufügen** braucht nur den Namen, die nötige Freigabe entsteht mit. Den Namen trägst du im Router oder DNS mit der Adresse eines Nodes ein.

### Webadressen einrichten

Apps unter einem Namen statt IP und Port brauchen einmal einen Ingress-Controller. Der Installer fragt danach, oder du gibst `--ingress` mit:

```bash
curl -fsSL https://raw.githubusercontent.com/dhartmann1979/TalosVirtManager/main/install.sh | bash -s -- --ingress
```

Er richtet **Traefik** auf Port 80 und 443 jedes Nodes ein. HTTPS nutzt dabei ein selbst erstelltes Zertifikat, vor dem der Browser warnt. Gibt es schon einen Ingress-Controller, bleibt er unverändert.

### Eine App öffnen

**Öffnen** in der Zeile oder in den App-Details startet die Weboberfläche in einem neuen Tab. Der Knopf nutzt IP und Port der Freigabe: bei **Eigene Adresse** deren IP, bei **Im Netzwerk** den Port an einem Node. Ist die App nur im Cluster freigegeben, führt er zur Webadresse. Die IP steht auch unter **Erreichbar über**. Ist die App noch nicht im Netzwerk erreichbar, steht dort **Freigeben**. Datenbanken haben keine Weboberfläche und deshalb keinen Knopf.

### Eine App starten

<img src="bilder/app-neu.png" alt="Formular Neue App" width="560">

### Details, Freigaben und Webadressen

<img src="bilder/app-details.png" alt="Details einer App mit Freigaben und Webadressen" width="560">

Ein Klick auf den Namen zeigt alles zur App. Unter **Freigaben** legst du fest, wie sie erreichbar ist, unter **Webadressen** gibst du ihr einen Namen.

1. **Name** und **Container-Image** eingeben, zum Beispiel `nginx:1.29`.
2. **Erreichbarkeit** wählen:

   | Auswahl | Wer die App erreicht |
   |---|---|
   | Nur im Cluster | Nur andere Apps |
   | Im Netzwerk | Dein Netzwerk, über einen Port auf jedem Node |
   | Eigene Adresse | Dein Netzwerk, über eine eigene IP. Braucht einen Load Balancer im Cluster |
   | Gar nicht | Niemand |

3. **Port der App** eintragen, meist steht er in der Anleitung des Images.
4. Bei Bedarf **Dauerhafter Speicher** und **Umgebungsvariablen** aufklappen.
5. **App starten** klicken.

Ohne dauerhaften Speicher gehen Daten beim nächsten Neustart der App verloren.

In den Details kannst du die App **neu starten**, die **Version ändern**, **skalieren** (0 hält sie an) und je Instanz das **Protokoll** lesen. Beim Löschen bleiben Volumes und Freigaben erhalten.

### App-Katalog

Unter **Neue App** wählst du oben eine Vorlage, nach Gruppen sortiert und mit Suche. Darunter sind Paperless-ngx, Paperless-AI, Plex, Jellyfin, Sonarr, Radarr, Nextcloud, Home Assistant und Datenbanken. Image, Port, Arbeitsspeicher und Speicher sind dann ausgefüllt, Passwörter legst du selbst fest.

- **Paperless-ngx** bringt Redis gleich mit. Anmelden mit `admin` und deinem Passwort.
- **Paperless-AI** richtet beim ersten Öffnen Konto, Paperless-Adresse und KI-Anbieter ein. Im selben Bereich ist die Adresse `http://NAME:8000`.
- **Plex, Jellyfin, Emby:** Filme und Musik liegen im Volume der App. Ein vorhandenes NAS wird noch nicht eingebunden. Suche im Heimnetz und DLNA gehen nicht.
- **UniFi** braucht eine eigene MongoDB, **Vaultwarden** eine Adresse mit HTTPS.

## 9. Nodes

![Liste der Nodes mit Auslastung, nummeriert](bilder/nodes.png)

Jede Zeile ist ein Server im Cluster. *Steuerung* verwaltet den Cluster, *Arbeit* führt nur VMs und Apps aus.

1. **Name.** Ein Klick öffnet die Details.
2. **Auslastung** von CPU, Arbeitsspeicher und den Platten in Longhorn, daneben, was genutzt wird und vorhanden ist. Ab 90 % wird der Balken rot.
3. **Neu starten.** Räumt den Node zuerst.

<img src="bilder/node-details.png" alt="Details eines Nodes mit nummerierten Knöpfen" width="560">

1. **Sperren.** Der Node nimmt nichts Neues mehr an, Laufendes bleibt.
2. **Räumen.** Verschiebt alles auf andere Nodes. VMs ziehen um, wenn ihr Speicher das erlaubt, sonst werden sie beendet.
3. **Neu starten.** Räumt den Node, startet ihn neu und gibt ihn wieder frei.
4. **Talos aktualisieren**, siehe unten.
5. **Dienste** und **Systemprotokoll** helfen bei der Fehlersuche.
6. **Konfiguration ändern.** Für Fortgeschrittene: Gib nur die geänderten Felder an. Die App prüft zuerst und übernimmt erst nach einem zweiten Klick.

**Herunterfahren** räumt den Node und schaltet ihn aus. Einschalten geht danach nur vor Ort oder über die Fernwartung des Servers.

Bei nur einem Node entfällt das Räumen, dann sind auch alle VMs und diese Oberfläche für einige Minuten weg.

### Talos aktualisieren

<img src="bilder/node-upgrade.png" alt="Dialog Talos aktualisieren" width="560">

1. **Zielversion** eingeben, höchstens eine Nebenversion weiter, also von 1.14 auf 1.15.
2. **Upgrade starten** und den Fortschritt unter **Laufende Arbeiten** verfolgen.
3. Erst wenn der Node wieder „Bereit“ ist, mit dem nächsten weitermachen.

Systemerweiterungen bleiben erhalten. Bei Talos vor 1.14 brauchst du zusätzlich das vollständige Installer-Image. Die App lässt immer nur einen Steuerungs-Node gleichzeitig ausfallen.

## 10. Speicher und Laufwerke

![Laufwerke je Node, nummeriert](bilder/laufwerke.png)

1. **Freier Platz** in Longhorn über alle Nodes.
2. **Systemplatte.** Hier liegt Talos, sie ist geschützt.
3. **Genutzte Platte** mit Füllstand.
4. **Neue, leere Platte.** Kann sofort eingebunden werden.
5. **Platte mit Daten.** Wird erst nach deiner Bestätigung gelöscht.

Darunter stehen die **Volumes**, also die Festplatten deiner VMs und Apps. Sie entstehen meist von selbst. Unter **Neues Volume** legst du sie einzeln an, in den Details kannst du sie vergrößern, aber nicht verkleinern.

### Eine Platte nachstecken

<img src="bilder/laufwerk-einbinden.png" alt="Dialog Platte einbinden mit Warnung vor Datenverlust" width="560">

1. Platte einstecken. Sie erscheint nach kurzer Zeit unter **Speicher**, auf der Übersicht spätestens nach etwa einer Minute.
2. **Einbinden** klicken.
3. **Verwendung** wählen: *Longhorn* verteilt Daten auf mehrere Nodes, *Lokaler Speicher* ist schnell, aber an diesen Node gebunden. Angeboten wird, was im Cluster läuft.
4. Sind Daten auf der Platte, den angezeigten Anschlussnamen eintippen. **Danach sind sie endgültig weg.**

Ein Neustart ist nicht nötig. Der Node braucht mindestens Talos 1.10.

### Eine Platte ausbauen

<img src="bilder/laufwerk-entfernen.png" alt="Dialog Platte entfernen" width="560">

1. An der Platte auf **Entfernen** klicken.
2. Warten. Longhorn verschiebt erst alle Daten auf andere Platten, das kann Stunden dauern. **Abbrechen** ist währenddessen möglich.
3. Erst ziehen, wenn im Verlauf steht: **„Die Platte kann jetzt gezogen werden.“**

### Wenn etwas nicht stimmt

| Anzeige | Was tun |
|---|---|
| Platte fehlt | Wieder einstecken und den Node neu starten. Ist sie defekt, den Eintrag entfernen |
| Neustart nötig | Die Platte wurde im Betrieb gezogen und wieder gesteckt. Node neu starten |
| Einrichtung fehlgeschlagen | Eintrag entfernen und die Platte neu einbinden |
| Gehört zu Ceph, ZFS, LVM oder RAID | Die App fasst sie nicht an. Verwalte sie mit dem jeweiligen Programm |

### Externer Speicher (iSCSI und NFS)

Unter **Einstellungen → Speicher** verbindest du Laufwerke und Ordner deines NAS.

- **iSCSI:** Auf dem NAS Ziel und LUN anlegen und die dort angezeigten **Kennungen der Nodes** als Initiatoren erlauben. Dann Portal, IQN, LUN und Größe eintragen. „Für eine VM“ liefert ein Blockgerät, „Für eine App“ ein Laufwerk mit Dateisystem. Jeder Node braucht das Modul `iscsi-tools`.
- **NFS:** Server und Pfad genügen. Gedacht für Apps, zum Beispiel für Medien oder Dokumente.

**Trennen** entfernt nur den Anschluss, die Daten auf dem NAS bleiben. Externer Speicher ist nicht Teil der Backups, sichere ihn auf dem NAS.

## 11. Backup und Wiederherstellung

![Seite Backup mit nummerierten Bereichen](bilder/backup.png)

Backups liegen außerhalb des Clusters, auf deinem NAS oder in einem S3-Speicher. Nach dem ersten Mal werden nur noch Änderungen übertragen.

1. **Zustand in einem Satz.** Du siehst sofort, ob etwas noch ohne Backup ist.
2. **Ziel.** Wohin gesichert wird und ob es erreichbar ist.
3. **Zeitplan.** Wann das nächste Backup läuft und wie viele Stände bleiben.
4. **Name.** Ein Klick zeigt alle Stände.
5. **Jetzt sichern** startet sofort ein Backup.
6. **Nicht im Cluster.** Diese VM gibt es nur noch im Backup. Du kannst sie wiederherstellen.

### Was gesichert wird

| | Im Backup | Nicht im Backup |
|---|---|---|
| VM | Alle Festplatten und die Einstellungen der VM | ISO-Dateien, Snapshots, Passwörter aus dem Formular „Neue VM“ |
| App | Ihr Volume, also die Daten | Image, Umgebungsvariablen, Freigaben. Notiere sie dir für den Ernstfall |

Sichern lässt sich, was auf **Longhorn** liegt. Bei anderem Speicher steht „Nicht möglich“ mit dem Grund.

### Ziel einrichten

<img src="bilder/backup-ziel.png" alt="Dialog Backup-Ziel einrichten mit den Feldern für ein NAS" width="560">

1. **Backup → Ziel einrichten** klicken und die Art wählen:

   | Art | Was du brauchst |
   |---|---|
   | NAS über NFS | Server und Pfad, zum Beispiel `/volume1/backup`. Das NAS muss NFS 4 anbieten und allen Nodes Schreibzugriff geben |
   | NAS über SMB | Server, Freigabe, Benutzername und Passwort |
   | S3-Speicher | Einen vorhandenen Bucket, Zugriffsschlüssel und geheimen Schlüssel. Außer bei Amazon AWS auch die Adresse des Anbieters |

2. **Ziel speichern.** Nach kurzer Zeit steht dort „Alles ist gesichert“ oder wie viel noch fehlt. Antwortet das Ziel nicht, zeigt die Seite die Meldung.

Lege auf dem Ziel **keine eigenen Löschregeln** fest, etwa automatisches Löschen nach 30 Tagen. Backups bauen aufeinander auf, sonst werden alle unbrauchbar.

> **Die Backups sind nicht zusätzlich verschlüsselt.** Wer Zugriff auf das Ziel hat, kann die Daten lesen. Nimm einen eigenen Zugang nur für Backups und bei S3 im Internet eine Adresse mit `https://`.

### Zeitplan

<img src="bilder/backup-zeitplan.png" alt="Dialog Zeitplan" width="560">

1. **Zeitplan** klicken, täglich oder wöchentlich wählen und die Uhrzeit eintragen.
2. Bei **Stände behalten** festlegen, wie weit du zurückkannst: Bei „Täglich“ und 7 ist es eine Woche.
3. Abwählen, was nicht gesichert werden soll. Neue VMs und Volumes sind automatisch dabei.

Gesichert wird nacheinander. War das Ziel oder der Cluster zur geplanten Zeit nicht da, holt die App das Backup nach. Schlägt eins fehl, versucht sie es bis zu dreimal und zeigt es auf der Übersicht.

Automatische Backups über der gewählten Anzahl werden gelöscht. **Von Hand erstellte bleiben**, bis du sie selbst löschst.

### Damit der Stand sauber ist

Läuft in der VM der **Gast-Agent**, schreibt sie vor dem Backup alles weg und hält dafür kurz inne. Ohne ihn gleicht der Stand dem nach einem Stromausfall. Linux-VMs aus dieser App haben ihn schon, ob er läuft, steht in den Details der VM.

Für Datenbanken in Apps gilt immer der Stand wie nach einem Stromausfall. Die meisten kommen damit zurecht. Für wichtige Daten lohnt sich zusätzlich ein Export der Datenbank.

### Eine VM wiederherstellen

<img src="bilder/backup-staende.png" alt="Liste aller Stände einer VM" width="560">

1. Unter **Backup** auf den Namen der VM klicken und beim gewünschten Stand auf **Wiederherstellen**.
2. Namen festlegen. Gibt es die VM noch, entsteht eine **Kopie** daneben, das Original bleibt unverändert.
3. **Wiederherstellen** klicken. Den Fortschritt siehst du unter **Laufende Arbeiten**.

<img src="bilder/backup-wiederherstellen.png" alt="Dialog zum Wiederherstellen einer VM" width="560">

Soll die VM genau an die alte Stelle, lösche zuerst das Original und stelle sie dann unter demselben Namen wieder her. Prüfe vorher mit einer Kopie, ob der Stand in Ordnung ist. Freigaben, die auf den Namen der VM zeigen, passen danach wieder.

### Daten einer App wiederherstellen

1. App anhalten: unter **Apps** auf **Skalieren**, 0 eingeben.
2. Unter **Backup** das Volume öffnen und beim Stand auf **Wiederherstellen** klicken.
3. **Bisheriges ersetzen** wählen und den Namen eintippen. Der heutige Inhalt wird gelöscht.
4. Wenn die Wiederherstellung fertig ist, die App wieder auf die alte Anzahl skalieren.

Willst du erst nachsehen, wähle **Als neues Volume**. Dann bleibt das bisherige unberührt.

### Auf einem neuen Cluster wiederherstellen

1. TalosVirtManager auf dem neuen Cluster installieren.
2. Unter **Backup** dasselbe Ziel mit denselben Angaben einrichten.
3. Einige Minuten warten oder **Ziel neu einlesen** klicken. Alle Backups erscheinen mit „Nicht im Cluster“.
4. VMs wiederherstellen.
5. Apps mit demselben Namen und gleich großem Speicher neu anlegen. Danach ihre Daten wie oben beschrieben ersetzen. Das Volume heißt dann wieder `NAME-daten` und passt zum Backup.

Bewahre die Angaben zum Ziel deshalb **außerhalb des Clusters** auf, am besten in einem Passwortmanager.

> Ein Backup zählt erst, wenn das Zurückspielen geklappt hat. Stelle ab und zu eine VM als Kopie wieder her und lösche sie danach.

### Backups brauchen Longhorn

Gesichert werden nur Festplatten, die in Longhorn liegen. Nutzt dein Cluster schon einen anderen Speicher, installierst du Longhorn zusätzlich:

```bash
curl -fsSL https://raw.githubusercontent.com/dhartmann1979/TalosVirtManager/main/install.sh | bash -s -- --longhorn
```

Der vorhandene Speicher und seine Daten bleiben. Danach bereitest du unter **Einstellungen → Prüfen** die Nodes vor, dabei startet jeder Node einmal neu. Neue VMs liegen dann in Longhorn. Vorhandene Festplatten ziehen nicht von selbst um.

### Backup-Ziel einrichten

Unter **Einstellungen → Backup** oder **Backup** wählst du NAS (NFS, SMB) oder S3. Nach Auswahl des Geräts (Synology, QNAP, TrueNAS, Unraid) steht im Formular, was dort einzuschalten ist, samt den Adressen deiner Nodes. Ist das Ziel nicht erreichbar, nennt die Oberfläche den wahrscheinlichen Grund.

## 12. Netzwerk

![Freigaben und Webadressen, nummeriert](bilder/netzwerk.png)

1. **Freigaben** machen einen Port einer VM oder App erreichbar.
2. **Webadressen** führen einen Namen wie `cloud.example.com` zu einer Freigabe. Dafür muss im Cluster ein Ingress-Controller laufen, zum Beispiel Traefik.

### Beispiel: per SSH auf eine VM

<img src="bilder/freigabe-neu.png" alt="Dialog Freigabe anlegen" width="560">

1. **Neue Freigabe** klicken und die VM als **Ziel** wählen.
2. **Im Netzwerk** wählen, als **Port** 22 eintragen, **Freigabe anlegen**.
3. In der Liste steht jetzt die Adresse, zum Beispiel `192.168.10.11:31022`. Damit verbindest du dich: `ssh -p 31022 benutzer@192.168.10.11`.

### Webadresse anlegen

Lege zuerst eine Freigabe an, *Nur im Cluster* genügt. Dann auf **Webadresse** klicken, den Namen eintragen und die Freigabe wählen. Der DNS-Eintrag muss auf den Ingress-Controller zeigen. Für HTTPS gibst du den Namen eines TLS-Secrets an.

## 13. Sicherheit

**Wer sich anmelden kann, steuert den ganzen Cluster samt Nodes.** Deshalb:

- Port 30443 nur im internen Netz oder über ein VPN erreichbar machen, nie direkt aus dem Internet.
- Das erzeugte Passwort über das Konto-Symbol unten rechts ersetzen. Es braucht mindestens 12 Zeichen, und alle anderen Anmeldungen enden dabei.
- An fremden Rechnern abmelden: Konto-Symbol unten rechts, **Abmelden**.

**Eigenes Zertifikat** hinterlegen, es gilt nach spätestens zehn Minuten:

```bash
kubectl -n talos-virt-manager create secret tls talosvirtmanager-tls --cert=zertifikat.pem --key=schluessel.pem
```

### Passwort vergessen

Es entsteht ein neues, das du wie unter [Anmelden](#3-anmelden) ausliest:

```bash
kubectl -n talos-virt-manager delete secret talosvirtmanager-admin
kubectl -n talos-virt-manager rollout restart deployment/talosvirtmanager
```

## 14. Aktualisieren und entfernen

**Aktualisieren:** denselben Befehl wie bei der Installation ausführen. VMs und Apps laufen weiter, nur die Oberfläche ist kurz weg. KubeVirt, CDI und Longhorn behalten ihre Version.

**Entfernen:**

```bash
curl -fsSL https://raw.githubusercontent.com/dhartmann1979/TalosVirtManager/main/install.sh | bash -s -- --uninstall
```

VMs, Apps, KubeVirt, CDI und Longhorn bleiben bestehen.

### Aktualisieren aus der Oberfläche

Unter **Einstellungen**, Reiter **Updates**, steht, ob es auf GitHub eine neuere Version gibt. Ein Knopf spielt sie ein, die Oberfläche ist dabei etwa eine Minute nicht erreichbar. Die Seite zeigt solange **Update läuft** und lädt danach von selbst neu. **Automatisch aktualisieren** ist ab Werk an und lässt sich dort abschalten. Damit bestimmt, wer im GitHub-Repo Veröffentlichungen anlegen darf, welche Version in deinem Cluster läuft. Braucht eine Version neue Rechte, nimmst du den Installer. Startet eine neue Version nicht, hilft `kubectl -n talos-virt-manager rollout undo deployment/talosvirtmanager`.

### Talos-Module

Unter **Einstellungen**, Reiter **Module**, ergänzt du je Node optionale Talos-Module, zum Beispiel Treiber für Grafikkarten oder einen VPN-Zugang. **Module hinzufügen**, ankreuzen, **Installieren**. Der Node wird dafür geräumt und neu gestartet, die Talos-Version bleibt. Installierte Module nimmt jedes Talos-Update mit. Entfernen kannst du Module hier nicht.

### Talos und Apps aktualisieren

Im selben Reiter **Updates**:

- **Talos auf den Nodes** zeigt je Node die installierte Version und das nächste Ziel, höchstens eine Nebenversion weiter. Der Knopf öffnet das Upgrade mit ausgefüllter Zielversion. Aktualisiere einen Node nach dem anderen. Alle **Systemerweiterungen** (Module) des Nodes werden mitgenommen. Gibt es eine davon für die neue Version nicht, startet das Update nicht. Startet dabei der Node neu, auf dem die Oberfläche läuft, wartet die Seite und lädt von selbst neu. Talos wird nie ohne deinen Klick aktualisiert.
- **Apps** prüft, ob es zum selben Tag ein neueres Image gibt. **Aktualisieren** rollt genau dieses Image aus und schreibt seine Prüfsumme in die App. Ein Wechsel auf eine neue Hauptversion (etwa von `postgres:18` auf `postgres:19`) passiert dabei nicht. Sichere vorher die Daten: Manche Apps bauen sie beim Update um. Images aus Registries in deinem eigenen Netz werden nicht geprüft.

## 15. Hilfe bei Problemen

| Problem | Ursache und Lösung |
|---|---|
| Installer meldet „Kein Zugriff auf den Cluster“ | `kubectl get nodes` muss funktionieren. Sonst Zugang holen: `talosctl kubeconfig` |
| Installer meldet „Prüfsumme stimmt nicht“ | Eine Datei wurde unterwegs verändert, oft durch einen Proxy oder Virenscanner. Es wurde nichts davon angewendet |
| Seite lädt nicht | Port 30443 in der Firewall freigeben und `kubectl -n talos-virt-manager get pods` prüfen |
| VM bleibt auf „Wird eingerichtet“ | Das Betriebssystem lädt noch, der Fortschritt steht im Status. Sonst Internetzugang des Clusters und Speicherklasse prüfen |
| VM meldet „Kein passender Node frei“ | Zu wenig freier Arbeitsspeicher, gesperrte Nodes oder fehlende Hardware-Virtualisierung |
| Umzug ist ausgegraut | Eine Festplatte ist nur von einem Node aus nutzbar. Beim Anlegen „Auf mehreren Nodes gleichzeitig nutzbar“ wählen |
| Umzug scheitert bei eingerichteter Zwischenablage | Braucht QEMU ab 10.1 in deinem KubeVirt. Sonst die Zwischenablage für diese VM entfernen und sie neu starten |
| Konsole, Starten oder Herunterfahren melden „406“ | Fehler in den Versionen bis 0.7.0. [Aktualisieren](#14-aktualisieren-und-entfernen) behebt ihn |
| Konsole zeigt „Woanders offen“ | Eine andere Sitzung nutzt sie. **Hier übernehmen** trennt die andere |
| Sonderzeichen sind vertauscht | Unter **Text eintippen** die Tastatur wählen, die in der VM eingestellt ist |
| Zwischenablage reagiert nicht | VM über die App neu gestartet? `spice-vdagent` installiert und neu angemeldet? Unter Linux eine Xorg-Sitzung statt Wayland wählen |
| App: „Image lässt sich nicht laden“ | Name oder Version des Images prüfen |
| App: „Stürzt nach dem Start ab“ | In den Details das **Protokoll** der Instanz lesen |
| Räumen endet nach 10 Minuten mit Fehler | Etwas lässt sich nicht verschieben. Der Verlauf nennt es. Der Node bleibt gesperrt, neu gestartet wurde nichts |
| „Das Backup-Ziel antwortet nicht“ | Server und Pfad prüfen. Das NAS muss alle Nodes zulassen, nicht nur deinen Rechner. Bei NFS die Einschränkung für „root“ abschalten (no_root_squash) |
| Backup-Ziel: Anmeldung schlägt fehl | Unter **Ziel ändern** alle Angaben neu eintragen. Aus Sicherheitsgründen zeigt die App gespeicherte Zugangsdaten nicht an |
| Backup steht auf „Nicht möglich“ | Die Festplatte liegt nicht in Longhorn oder ist noch nicht fertig eingerichtet |
| Laufwerk erscheint nicht | Unter **Einstellungen** muss die Talos-API bereit sein. iSCSI-Platten zeigt die App bewusst nicht |

**Fehler melden:** Lege auf GitHub ein [Issue](https://github.com/dhartmann1979/TalosVirtManager/issues) an und beschreibe, was du getan hast. Hilfreich ist der Text aus **Verlauf** und dieses Protokoll. Entferne vorher interne Adressen und Namen, denn Issues sind öffentlich.

```bash
kubectl -n talos-virt-manager logs deployment/talosvirtmanager --tail=100
```

## 16. Begriffe

| Begriff | Bedeutung | In Kubernetes |
|---|---|---|
| App | Container-Programm mit einer oder mehreren Instanzen | Deployment, StatefulSet, DaemonSet |
| Backup | Stand einer VM oder eines Volumes außerhalb des Clusters | Backup (Longhorn) |
| Bereich | Ordnet zusammengehörige VMs und Apps | Namespace |
| Freigabe | Macht einen Port erreichbar | Service |
| Instanz | Eine laufende Kopie einer App | Pod |
| Longhorn | Speichersystem, das Daten auf mehrere Nodes kopiert | |
| Node | Ein Server im Cluster | Node |
| Räumen | Alles von einem Node wegverschieben | Drain |
| Snapshot | Festgehaltener Stand der Festplatten einer VM | VirtualMachineSnapshot |
| Sperren | Node nimmt nichts Neues an | Cordon |
| Volume | Dauerhafte Festplatte für eine VM oder App | PersistentVolumeClaim |
| Webadresse | Name, unter dem eine App im Browser erreichbar ist | Ingress |
