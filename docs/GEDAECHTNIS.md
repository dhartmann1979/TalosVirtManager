# Projektgedächtnis

Neueste Einträge oben. Hier steht, was man aus dem Code allein nicht erkennt.

## Gestaltung (30.12.2026, Version 0.2.0)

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
- **Node.js ohne Framework:** drei Laufzeit-Abhängigkeiten (noVNC, yaml, selfsigned). Kein Build-Schritt für die Oberfläche.
- **Offizielles `talosctl` im Image** statt eigenem gRPC-Client: Upgrades und Config-Patches haben so genau das Verhalten von Talos. Version in `Dockerfile` (`TALOS_VERSION`) mit neuen Talos-Versionen anheben.
- **Zugang zur Talos-API** über `machine.features.kubernetesTalosAPIAccess` und eine Ressource `talos.dev/v1alpha1 ServiceAccount`. Talos legt daraus das Secret `talosvirtmanager-talos` an. Die App erstellt die Ressource selbst, sobald die Funktion frei ist. `os:admin` ist nötig, weil `LifecycleService/Upgrade` und Config-Änderungen nur diese Rolle erlauben.
- **Räumen macht die App, nicht talosctl:** talosctl bräuchte dafür einen kubeconfig. Der eigene Pod wird nie verdrängt.
- **Freigabe nach Neustart** über die Node-Annotation `talosvirtmanager.io/uncordon-after-boot` (alte Boot-ID). Das klappt auch, wenn die App selbst mit neu gestartet ist.
- **Steuerungs-Nodes nur einzeln** neu starten, sonst verliert etcd die Mehrheit.
- **Upgrades höchstens eine Nebenversion weiter.** Vor Talos 1.14 verlangt talosctl ein vollständiges Installer-Image.
- **Festplatten einer VM behalten:** nur bei ausgeschalteter VM, weil das Löschen dann mit `Orphan` läuft und sonst die laufende Instanz verwaist.
- **cloud-init liegt in einem Secret**, nie im VM-Objekt, und gehört der VM (wird mitgelöscht).
- **HTTPS auf NodePort 30443** mit selbst erstelltem Zertifikat, damit der Einzeiler ohne Ingress auskommt.
- **Keine Speicherklasse im Installer**, weil die Wahl von der Hardware abhängt. Die Seite „Einrichtung“ weist darauf hin.
- **Farben:** Blau #009cdd, Grün #00683a, Midnight #052b3b, Pearl #dfd7d7, Cream #f1f4cb. Rot und Orange nur für Fehler und Warnungen. Kein Logo.

## Erkenntnisse
- Kubernetes antwortet kurz nach dem Anlegen neuer Erweiterungen mit 429 „storage is (re)initializing“. Lesende Aufrufe werden deshalb wiederholt.
- Eine 429 beim Verdrängen eines VM-Pods ist kein Fehler: KubeVirt stößt damit die Live-Migration an.
- Pakete in der GitHub Container Registry können nach dem ersten Push privat sein. Dann schlägt der Einzeiler mit `ImagePullBackOff` fehl, bis das Paket öffentlich ist.

## Offene Punkte
- Test auf echtem Talos-Cluster
- Eigenes Zertifikat hinterlegen
- VMs direkt ins Netzwerk hängen (Multus, Bridge), bisher nur Pod-Netz mit Freigaben
- Zusätzliche Festplatten an VMs, Backup auf externen Speicher
- Kubernetes-Upgrade über die Oberfläche
