#!/usr/bin/env bash
# TalosVirtManager installieren oder aktualisieren.
#   curl -fsSL https://raw.githubusercontent.com/dhartmann1979/TalosVirtManager/main/install.sh | bash
# Läuft auf deinem Rechner, nicht auf dem Node: Talos hat keine Shell.
# shellcheck disable=SC1111  # deutsche Anführungszeichen sind gewollt
set -euo pipefail

GH="https://github.com" RAW="https://raw.githubusercontent.com" SELF="dhartmann1979/TalosVirtManager"
NS=talos-virt-manager
YES=0 KUBEVIRT=1 STORAGE=1 METRICS=1 TALOS=1 RESTART=ask UNINSTALL=0 CHECK=0
DHCP=0
INGRESS=0
WITH_LONGHORN=0

# Geprüfte Versionen. Jede Datei wird vor dem Anwenden mit ihrer Prüfsumme verglichen.
KV="$GH/kubevirt/kubevirt/releases/download/v1.10.0"
CDI="$GH/kubevirt/containerized-data-importer/releases/download/v1.67.0"
SNAP="$RAW/kubernetes-csi/external-snapshotter/v8.7.1"
LONGHORN="$RAW/longhorn/longhorn/v1.13.1/deploy/longhorn.yaml"
APPROVER="$RAW/alex1989hu/kubelet-serving-cert-approver/v0.12.1/deploy/standalone-install.yaml"
MS="$GH/kubernetes-sigs/metrics-server/releases/download/v0.9.2/components.yaml"

usage() {
  cat <<'T'
Optionen:
  --check           nur prüfen, was vorhanden ist und was fehlt; ändert nichts
  --yes             ohne Rückfrage installieren (Nodes werden dabei nicht neu gestartet)
  --restart-nodes   Nodes nacheinander neu starten, wenn Longhorn Systemerweiterungen braucht
  --no-kubevirt     KubeVirt und CDI nicht installieren
  --longhorn        Longhorn zusätzlich zu vorhandenem Speicher installieren (für Backups)
  --no-storage      Longhorn und Snapshots nicht installieren
  --no-metrics      Messwerte (metrics-server) nicht installieren
  --ingress         Webadressen für Apps einrichten (Traefik auf Port 80 und 443 jedes Nodes)
  --dhcp            Apps mit „Eigene Adresse“ bekommen ihre IP per DHCP vom Router (kube-vip)
  --no-talos-api    Talos-API nicht freischalten (keine Node- und Laufwerksverwaltung)
  --uninstall       TalosVirtManager entfernen. VMs, Apps, KubeVirt, CDI und Longhorn bleiben.
T
}
say()  { printf '\n\033[1m%s\033[0m\n' "$*"; }
note() { printf '  %s\n' "$*"; }
die()  { printf '\nFehler: %s\n' "$*" >&2; exit 1; }
confirm() {
  [ "$YES" = 1 ] && return 0
  local answer
  # Bei „curl | bash“ ist stdin das Skript selbst, deshalb vom Terminal lesen.
  { printf '\n%s [j/N] ' "$1" >/dev/tty && read -r answer </dev/tty; } 2>/dev/null || die "Kein Terminal für die Rückfrage. Starte mit --yes."
  case "$answer" in j|J|ja|Ja|y|Y) return 0 ;; *) return 1 ;; esac
}
sha() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | awk '{print $1}'; }
# fetch NAME URL PRÜFSUMME: lädt nach $TMP/NAME und bricht bei Abweichung ab.
fetch() {
  curl -fsSL --retry 3 --proto '=https' -o "$TMP/$1" "$2" || die "Download fehlgeschlagen: $2"
  [ "$(sha "$TMP/$1")" = "$3" ] || die "Prüfsumme stimmt nicht: $2. Es wurde nichts davon angewendet."
}
# Serverseitig: Die Definitionen von KubeVirt sind für das gewöhnliche „apply“ zu groß.
apply() { kubectl apply --server-side --force-conflicts -f "$TMP/$1"; }
has() { kubectl get "$@" >/dev/null 2>&1; }
# Traefik nur mit der Ingress-Funktion, ohne Root. Port 80 und 443 liegen auf jedem Node, ein Load Balancer ist nicht nötig.
ingress_manifest() {
  cat <<'Y'
apiVersion: v1
kind: Namespace
metadata: { name: traefik, labels: { pod-security.kubernetes.io/enforce: privileged } }
---
apiVersion: v1
kind: ServiceAccount
metadata: { name: traefik, namespace: traefik }
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata: { name: traefik }
rules:
  - { apiGroups: [""], resources: [services, secrets, nodes], verbs: [get, list, watch] }
  - { apiGroups: [discovery.k8s.io], resources: [endpointslices], verbs: [list, watch] }
  - { apiGroups: [networking.k8s.io], resources: [ingresses, ingressclasses], verbs: [get, list, watch] }
  - { apiGroups: [networking.k8s.io], resources: [ingresses/status], verbs: [update] }
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRoleBinding
metadata: { name: traefik }
roleRef: { apiGroup: rbac.authorization.k8s.io, kind: ClusterRole, name: traefik }
subjects: [{ kind: ServiceAccount, name: traefik, namespace: traefik }]
---
apiVersion: networking.k8s.io/v1
kind: IngressClass
metadata: { name: traefik, annotations: { ingressclass.kubernetes.io/is-default-class: "true" } }
spec: { controller: traefik.io/ingress-controller }
---
apiVersion: apps/v1
kind: DaemonSet
metadata: { name: traefik, namespace: traefik }
spec:
  selector: { matchLabels: { app: traefik } }
  updateStrategy: { type: RollingUpdate }
  template:
    metadata: { labels: { app: traefik } }
    spec:
      serviceAccountName: traefik
      tolerations: [{ key: node-role.kubernetes.io/control-plane, operator: Exists, effect: NoSchedule }]
      securityContext: { runAsNonRoot: true, runAsUser: 65532, seccompProfile: { type: RuntimeDefault } }
      containers:
        - name: traefik
          image: traefik:v3.8.3@sha256:1b619d8d1a5b81c0669c88bb131d09e8fbf578f5105e6d4bc516121ef7db0a09
          args:
            - --providers.kubernetesingress=true
            - --entrypoints.web.address=:8000
            - --entrypoints.websecure.address=:8443
            - --entrypoints.websecure.http.tls=true
            - --ping=true
            - --global.checknewversion=false
            - --global.sendanonymoususage=false
          ports:
            - { name: web, containerPort: 8000, hostPort: 80 }
            - { name: websecure, containerPort: 8443, hostPort: 443 }
          readinessProbe: { httpGet: { path: /ping, port: 8080 } }
          securityContext: { allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: [ALL] } }
Y
}
# Nur Dienste mit dieser Klasse: Ein vorhandener Load Balancer (etwa MetalLB) bleibt unberührt.
dhcp_manifest() {
  cat <<'Y'
apiVersion: v1
kind: ServiceAccount
metadata: { name: kube-vip-dhcp, namespace: kube-system }
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata: { name: kube-vip-dhcp }
rules:
  - { apiGroups: [""], resources: [services/status], verbs: [update] }
  - { apiGroups: [""], resources: [services, endpoints], verbs: [list, get, watch, update] }
  - { apiGroups: [""], resources: [nodes], verbs: [list, get, watch, update, patch] }
  - { apiGroups: [""], resources: [pods], verbs: [list] }
  - { apiGroups: [coordination.k8s.io], resources: [leases], verbs: [list, get, watch, update, create] }
  - { apiGroups: [discovery.k8s.io], resources: [endpointslices], verbs: [list, get, watch, update] }
  - { apiGroups: [networking.k8s.io], resources: [servicecidrs], verbs: [list, get, watch] }
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRoleBinding
metadata: { name: kube-vip-dhcp }
roleRef: { apiGroup: rbac.authorization.k8s.io, kind: ClusterRole, name: kube-vip-dhcp }
subjects: [{ kind: ServiceAccount, name: kube-vip-dhcp, namespace: kube-system }]
---
apiVersion: apps/v1
kind: DaemonSet
metadata: { name: kube-vip-dhcp, namespace: kube-system }
spec:
  selector: { matchLabels: { app: kube-vip-dhcp } }
  template:
    metadata: { labels: { app: kube-vip-dhcp } }
    spec:
      serviceAccountName: kube-vip-dhcp
      hostNetwork: true
      tolerations: [{ operator: Exists }]
      containers:
        - name: kube-vip
          image: ghcr.io/kube-vip/kube-vip:v1.3.3@sha256:6ffacb684a7931640c402e41c027e3a45ec687df648eb3ade28943893248312f
          args: [manager]
          env:
            - { name: vip_arp, value: "true" }
            - { name: svc_enable, value: "true" }
            - { name: svc_election, value: "true" }
            - { name: lb_class_only, value: "true" }
            - { name: lb_class_name, value: kube-vip.io/kube-vip-class }
            - { name: vip_nodename, valueFrom: { fieldRef: { fieldPath: spec.nodeName } } }
          securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: [ALL], add: [NET_ADMIN, NET_RAW] } }
Y
}

main() {
  for a in "$@"; do
    case "$a" in
      --check) CHECK=1 ;;
      --yes|-y) YES=1 ;;
      --restart-nodes) RESTART=1 ;;
      --dhcp) DHCP=1 ;;
      --ingress) INGRESS=1 ;;
      --longhorn) WITH_LONGHORN=1 ;;
      --no-kubevirt) KUBEVIRT=0 ;;
      --no-storage) STORAGE=0 ;;
      --no-metrics) METRICS=0 ;;
      --no-talos-api) TALOS=0 ;;
      --uninstall) UNINSTALL=1 ;;
      -h|--help) usage; exit 0 ;;
      *) echo "Unbekannte Option: $a" >&2; usage >&2; exit 2 ;;
    esac
  done

  command -v kubectl >/dev/null || die "kubectl fehlt. Installation: https://kubernetes.io/docs/tasks/tools/"
  command -v curl >/dev/null || die "curl fehlt."
  kubectl version >/dev/null 2>&1 || die "Kein Zugriff auf den Cluster. Prüfe KUBECONFIG, zum Beispiel mit: talosctl kubeconfig"
  kubectl auth can-i '*' '*' --all-namespaces >/dev/null 2>&1 || die "Dein Zugang zum Cluster hat keine Administratorrechte."
  CONTEXT=$(kubectl config current-context 2>/dev/null || echo unbekannt)
  TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

  if [ "$UNINSTALL" = 1 ]; then
    confirm "TalosVirtManager aus Cluster „$CONTEXT“ entfernen? VMs und Apps bleiben erhalten." || exit 0
    kubectl delete namespace "$NS" --ignore-not-found
    kubectl delete clusterrole,clusterrolebinding talosvirtmanager --ignore-not-found
    note "Entfernt. Falls freigeschaltet, bleibt der Talos-API-Zugriff in der Talos-Konfiguration stehen."
    exit 0
  fi

  # Bestandsaufnahme
  local has_kubevirt=0 has_cdi=0 has_storage=0 has_snap=0 has_metrics=0 ip
  has crd virtualmachines.kubevirt.io && has_kubevirt=1
  has crd datavolumes.cdi.kubevirt.io && has_cdi=1
  [ -n "$(kubectl get storageclass -o name 2>/dev/null)" ] && has_storage=1
  has crd volumesnapshots.snapshot.storage.k8s.io && has_snap=1
  local has_longhorn=0
  has crd volumes.longhorn.io && has_longhorn=1
  has apiservice v1beta1.metrics.k8s.io && has_metrics=1
  local has_dhcp=0 DO_DHCP=0
  has -n kube-system daemonset kube-vip-dhcp && has_dhcp=1
  local has_ingress=0 DO_INGRESS=0
  [ -n "$(kubectl get ingressclass -o name 2>/dev/null)" ] && has_ingress=1
  # Was freiwillig ist, fragt der Installer ab, statt dass man sich Zusätze merken muss.
  if [ "$CHECK$YES" = 00 ]; then
    if [ "$has_ingress$INGRESS" = 00 ] && confirm "Apps unter Namen statt IP und Port erreichbar machen (Ingress mit Traefik)?"; then INGRESS=1; fi
    if [ "$has_storage$has_longhorn$STORAGE$WITH_LONGHORN" = 1010 ] && confirm "Backups brauchen Longhorn. Soll es zusätzlich zum vorhandenen Speicher installiert werden?"; then WITH_LONGHORN=1; fi
    if [ "$has_dhcp$DHCP" = 00 ] && confirm "Sollen Apps mit „Eigene Adresse“ ihre IP per DHCP vom Router holen (kube-vip)?"; then DHCP=1; fi
  fi
  if [ "$DHCP" = 1 ] && [ "$has_dhcp" = 0 ]; then DO_DHCP=1; fi
  if [ "$INGRESS" = 1 ] && [ "$has_ingress" = 0 ]; then DO_INGRESS=1; fi

  # Bestehendes KubeVirt: fehlt die Funktion für die Zwischenablage?
  GATES="" KVCR="" ADD_GATE=0
  if [ "$has_kubevirt" = 1 ] && [ "$KUBEVIRT" = 1 ]; then
    KVCR=$(kubectl get kubevirts.kubevirt.io -A -o jsonpath='{.items[0].metadata.namespace} {.items[0].metadata.name}' 2>/dev/null || true)
    GATES=$(kubectl get kubevirts.kubevirt.io -A -o jsonpath='{range .items[0].spec.configuration.developerConfiguration.featureGates[*]}{@}{"\n"}{end}' 2>/dev/null || true)
    if [ -n "${KVCR// /}" ] && ! grep -qx Sidecar <<<"$GATES"; then ADD_GATE=1; fi
  fi

  # Welche Steuerungs-Nodes brauchen noch die Freigabe der Talos-API?
  CPS="" TALOS_SKIP="" TALOS_OK=0
  if [ "$TALOS" = 1 ]; then
    if has -n "$NS" secret talosvirtmanager-talos; then TALOS_OK=1
    elif ! command -v talosctl >/dev/null; then TALOS_SKIP="talosctl fehlt auf diesem Rechner"
    else
      CPS=$(kubectl get nodes -l node-role.kubernetes.io/control-plane -o jsonpath='{range .items[*]}{.status.addresses[?(@.type=="InternalIP")].address}{"\n"}{end}' | awk '{print $1}')
      for ip in $CPS; do
        if ! talosctl -n "$ip" version >/dev/null 2>&1; then TALOS_SKIP="talosctl erreicht $ip nicht (TALOSCONFIG prüfen)"; CPS=""; break; fi
      done
      [ -z "$CPS" ] || TALOS_OK=1
    fi
  fi
  # Longhorn und Messwerte brauchen Änderungen an den Nodes, die nur mit Talos-API gehen.
  DO_STORAGE=0 DO_METRICS=0
  if [ "$STORAGE" = 1 ] && [ "$has_longhorn" = 0 ] && [ "$TALOS_OK" = 1 ] && { [ "$has_storage" = 0 ] || [ "$WITH_LONGHORN" = 1 ]; }; then DO_STORAGE=1; fi
  if [ "$METRICS" = 1 ] && [ "$has_metrics" = 0 ] && [ "$TALOS_OK" = 1 ]; then DO_METRICS=1; fi

  if [ "$CHECK" = 1 ]; then
    say "Prüfung von Cluster „$CONTEXT“"
    state() { if [ "$1" = 1 ]; then note "ok     $2"; else note "fehlt  $2"; fi; }
    state "$has_kubevirt" "KubeVirt"
    state "$has_cdi" "CDI"
    state "$has_storage" "Speicherklasse"
    state "$has_snap" "Snapshots"
    state "$has_longhorn" "Longhorn (für Backups, --longhorn)"
    state "$has_metrics" "Messwerte (metrics-server)"
    state "$has_ingress" "Webadressen (Ingress, freiwillig, --ingress)"
    state "$has_dhcp" "Eigene IP per DHCP (freiwillig, --dhcp)"
    state "$TALOS_OK" "Talos-API${TALOS_SKIP:+: $TALOS_SKIP}"
    note ""
    note "Nichts geändert. Ohne --check ergänzt der Installer, was fehlt."
    exit 0
  fi

  say "Installation in Cluster „$CONTEXT“"
  note "TalosVirtManager in den Namespace $NS, erreichbar über Port 30443 auf jedem Node"
  if [ "$KUBEVIRT" = 1 ]; then
    if [ "$has_kubevirt" = 1 ]; then note "KubeVirt ist schon da und bleibt in seiner Version"; [ "$ADD_GATE" = 0 ] || note "KubeVirt-Funktion „Sidecar“ einschalten, für die Zwischenablage in der Konsole"; else note "KubeVirt 1.10.0 für virtuelle Maschinen"; fi
    if [ "$has_cdi" = 1 ]; then note "CDI ist schon da und bleibt unverändert"; else note "CDI 1.67.0 zum Laden von Betriebssystem-Abbildern"; fi
  fi
  if [ "$DO_STORAGE" = 1 ] && [ "$has_storage" = 1 ]; then note "Longhorn 1.13.1 zusätzlich zum vorhandenen Speicher, dazu Snapshots. Vorhandene Volumes bleiben, wo sie sind."
  elif [ "$DO_STORAGE" = 1 ]; then note "Longhorn 1.13.1 als Speicher für VMs und Apps, dazu Snapshots"
  elif [ "$WITH_LONGHORN" = 1 ] && [ "$has_longhorn" = 0 ]; then note "Longhorn wird übersprungen: Es braucht Zugriff auf die Talos-API"
  elif [ "$has_storage" = 1 ]; then note "Speicher ist schon eingerichtet und bleibt unverändert"
  elif [ "$STORAGE" = 1 ]; then note "Speicher wird übersprungen: Longhorn braucht Zugriff auf die Talos-API"; fi
  [ "$DO_METRICS" = 0 ] || note "metrics-server 0.9.2 mit geprüften Zertifikaten für die Auslastung der Nodes"
  [ "$DO_INGRESS" = 0 ] || note "Traefik 3.8.3 für Webadressen, auf Port 80 und 443 jedes Nodes"
  [ "$DO_DHCP" = 0 ] || note "kube-vip 1.3.3: Dienste mit „Eigene Adresse“ holen ihre IP per DHCP (läuft im Netzwerk der Nodes)"
  if [ -n "$CPS" ]; then note "Talos-API für diesen Namespace freischalten (Rolle os:admin) auf: $(echo "$CPS" | tr '\n' ' ')"; fi
  if [ -n "$TALOS_SKIP" ]; then note "Talos-API wird übersprungen: $TALOS_SKIP"; fi
  confirm "Fortfahren?" || { echo "Abgebrochen, nichts geändert."; exit 0; }
  if [ "$DO_STORAGE" = 1 ] && [ "$RESTART" = ask ]; then
    RESTART=0
    if [ "$YES" = 0 ]; then
      note ""
      note "Longhorn braucht auf jedem Node die Systemerweiterungen iscsi-tools und util-linux-tools."
      note "Fehlen sie, spielt die App sie nacheinander ein. Jeder Node startet dabei einmal neu."
      if confirm "Darf sie das direkt nach der Installation tun? Bei Nein geht es später unter „Einstellungen“."; then RESTART=1; fi
    fi
  fi

  # Erst alles laden und prüfen, dann anwenden.
  say "Dateien laden und prüfen"
  if [ "$KUBEVIRT" = 1 ] && [ "$has_kubevirt" = 0 ]; then fetch kubevirt.yaml "$KV/kubevirt-operator.yaml" ad36ebf8aab206c538e1746e9ac295cb7ac473489dc27b99a6225a17915e9bf2; fi
  if [ "$KUBEVIRT" = 1 ] && [ "$has_cdi" = 0 ]; then
    fetch cdi.yaml "$CDI/cdi-operator.yaml" 9f21aa1a6fca9fa4f4aa57f41e5c762f039bd65645206fbc20f691ff23ae8703
    fetch cdi-cr.yaml "$CDI/cdi-cr.yaml" a497f90de608c1df26f9ee4095289373f17132d74a2042ca03e00c17c964f8a7
  fi
  if [ "$DO_STORAGE" = 1 ]; then
    fetch longhorn.yaml "$LONGHORN" 6838d79cf6ceee1a075e821cd55f078bb55b22122519494760bb4e3b200e594d
    if [ "$has_snap" = 0 ]; then
      local crd="$SNAP/client/config/crd/snapshot.storage.k8s.io" ctl="$SNAP/deploy/kubernetes/snapshot-controller"
      fetch snap1.yaml "${crd}_volumesnapshotclasses.yaml" 75e6565aac2c0f2949ed13ea884bbaa388cb7be576b558b709cf1168e011828d
      fetch snap2.yaml "${crd}_volumesnapshotcontents.yaml" 895a3c1e73b60f06a0deb566dd123d01bdf1b2efc5d5ff5231ff8bbcf42dafc7
      fetch snap3.yaml "${crd}_volumesnapshots.yaml" b032116e987fb1d7d93cec7d942833adeb9d95c9bdc7e00c10b280c2fe4a6c33
      fetch snap4.yaml "$ctl/rbac-snapshot-controller.yaml" 99c4ac480b6c9563be0d85599e29cc7b68b25a82d250b0e789726727551e8d38
      fetch snap5.yaml "$ctl/setup-snapshot-controller.yaml" 54b9342a7433c377b83a671babf416660078a716ec2e63f658a77aa629de5581
    fi
  fi
  if [ "$DO_METRICS" = 1 ]; then
    fetch approver.yaml "$APPROVER" 25e1a4310f03c022882d23debe31ec7bdd99c46d797f51b9d2912e6ef23c8327
    fetch metrics.yaml "$MS" 2c8b89d78dadd8e0b73c8d00a684d5e5e067f622616ef0f6af9b0278638cf504
  fi
  # Das Manifest der letzten fertigen Version. Vor der ersten Veröffentlichung gilt der Stand im Repo.
  if [ -n "${TVM_REF:-}" ]; then curl -fsSL -o "$TMP/app.yaml" "$RAW/$SELF/$TVM_REF/deploy/install.yaml" || die "Stand „$TVM_REF“ nicht gefunden."
  else curl -fsSL -o "$TMP/app.yaml" "$GH/$SELF/releases/latest/download/install.yaml" 2>/dev/null || curl -fsSL -o "$TMP/app.yaml" "$RAW/$SELF/main/deploy/install.yaml" || die "GitHub ist nicht erreichbar."; fi
  note "In Ordnung."

  if [ -f "$TMP/kubevirt.yaml" ]; then
    say "KubeVirt"
    apply kubevirt.yaml
    kubectl wait --for=condition=Established crd/kubevirts.kubevirt.io --timeout=120s
    kubectl -n kubevirt rollout status deployment/virt-operator --timeout=300s
    kubectl apply -f - <<'Y'
apiVersion: kubevirt.io/v1
kind: KubeVirt
metadata: { name: kubevirt, namespace: kubevirt }
spec:
  configuration:
    developerConfiguration:
      featureGates: [Snapshot, Sidecar]
  workloadUpdateStrategy:
    workloadUpdateMethods: [LiveMigrate]
Y
  fi
  if [ "$ADD_GATE" = 1 ]; then
    say "Zwischenablage freischalten"
    LIST=$(printf '%s\nSidecar\n' "$GATES" | awk 'NF { printf "%s\"%s\"", s, $0; s="," }')
    kubectl -n "${KVCR% *}" patch kubevirts.kubevirt.io "${KVCR#* }" --type merge -p "{\"spec\":{\"configuration\":{\"developerConfiguration\":{\"featureGates\":[$LIST]}}}}"
  fi
  if [ -f "$TMP/cdi.yaml" ]; then
    say "CDI"
    apply cdi.yaml
    kubectl wait --for=condition=Established crd/cdis.cdi.kubevirt.io --timeout=120s
    kubectl -n cdi rollout status deployment/cdi-operator --timeout=300s
    apply cdi-cr.yaml
  fi

  if [ "$DO_STORAGE" = 1 ]; then
    if [ -f "$TMP/snap1.yaml" ]; then
      say "Snapshots"
      for i in 1 2 3 4 5; do apply "snap$i.yaml"; done
      kubectl wait --for=condition=Established crd/volumesnapshotclasses.snapshot.storage.k8s.io --timeout=120s
    fi
    say "Longhorn"
    # So viele Kopien, wie es Nodes für Arbeit gibt, höchstens drei. Sonst blieben Volumes dauerhaft unvollständig.
    COPIES=$(kubectl get nodes -o jsonpath='{range .items[*]}{.metadata.name}{" "}{.spec.taints[*].effect}{"\n"}{end}' | awk 'NF && !/NoSchedule|NoExecute/ { n++ } END { if (n < 1) n = 1; if (n > 3) n = 3; print n }')
    sed -e "s/numberOfReplicas: \"3\"/numberOfReplicas: \"$COPIES\"/" \
        -e 's|^    priority-class: "longhorn-critical"$|&\n    default-data-path: /var/mnt/longhorn|' "$TMP/longhorn.yaml" > "$TMP/longhorn-angepasst.yaml"
    [ "$(grep -c 'default-data-path: /var/mnt/longhorn' "$TMP/longhorn-angepasst.yaml")" = 1 ] || die "Longhorn ließ sich nicht anpassen."
    # Gibt es schon eine Standard-Speicherklasse, bleibt sie es. Zwei davon wären Zufall.
    local defaults; defaults=$(kubectl get storageclass -o jsonpath='{range .items[*]}{.metadata.annotations.storageclass\.kubernetes\.io/is-default-class}{"\n"}{end}')
    if grep -qx true <<<"$defaults"; then
      sed 's|storageclass.kubernetes.io/is-default-class: "true"|storageclass.kubernetes.io/is-default-class: "false"|' "$TMP/longhorn-angepasst.yaml" > "$TMP/longhorn-neben.yaml"
      mv "$TMP/longhorn-neben.yaml" "$TMP/longhorn-angepasst.yaml"
    fi
    kubectl create namespace longhorn-system --dry-run=client -o yaml | kubectl apply -f -
    kubectl label namespace longhorn-system --overwrite pod-security.kubernetes.io/enforce=privileged
    apply longhorn-angepasst.yaml
    kubectl apply -f - <<Y
# Für Festplatten von VMs: von mehreren Nodes nutzbar, damit VMs im laufenden Betrieb umziehen können.
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: longhorn-vm
  labels: { app.kubernetes.io/managed-by: talosvirtmanager }
  annotations: { storageclass.kubevirt.io/is-default-virt-class: "true" }
provisioner: driver.longhorn.io
allowVolumeExpansion: true
reclaimPolicy: Delete
volumeBindingMode: Immediate
parameters: { numberOfReplicas: "$COPIES", staleReplicaTimeout: "30", migratable: "true" }
---
apiVersion: snapshot.storage.k8s.io/v1
kind: VolumeSnapshotClass
metadata:
  name: longhorn
  labels: { app.kubernetes.io/managed-by: talosvirtmanager }
driver: driver.longhorn.io
deletionPolicy: Delete
parameters: { type: snap }
Y
  fi
  if [ "$DO_METRICS" = 1 ]; then
    say "Messwerte"
    apply approver.yaml
    apply metrics.yaml
  fi

  say "TalosVirtManager"
  apply app.yaml

  if [ "$DO_INGRESS" = 1 ]; then
    say "Webadressen (Traefik)"
    ingress_manifest > "$TMP/ingress.yaml"
    apply ingress.yaml
    kubectl -n traefik rollout status daemonset/traefik --timeout=300s
  fi
  if [ "$DO_DHCP" = 1 ]; then
    say "Eigene IP per DHCP"
    dhcp_manifest > "$TMP/dhcp.yaml"
    apply dhcp.yaml
    kubectl -n kube-system rollout status daemonset/kube-vip-dhcp --timeout=300s
  fi

  if [ -n "$CPS" ]; then
    say "Talos-API freischalten"
    for ip in $CPS; do
      # Talos 1.15 kennt dafür ein eigenes Dokument. Ist es schon da, gehört die Freigabe dorthin.
      local mc; mc=$(talosctl -n "$ip" get machineconfig v1alpha1 -o yaml 2>/dev/null || true)
      if [[ "$mc" == *'kind: KubeTalosAPIAccessConfig'* ]]; then
        printf 'apiVersion: v1alpha1\nkind: KubeTalosAPIAccessConfig\nallowedRoles: ["os:admin"]\nallowedKubernetesNamespaces: ["%s"]\n' "$NS" > "$TMP/api.yaml"
      else
        printf 'machine:\n  features:\n    kubernetesTalosAPIAccess:\n      enabled: true\n      allowedRoles: ["os:admin"]\n      allowedKubernetesNamespaces: ["%s"]\n' "$NS" > "$TMP/api.yaml"
      fi
      talosctl -n "$ip" patch machineconfig --mode no-reboot --patch-file "$TMP/api.yaml"
    done
  fi
  # Auftrag für die App: Nodes vorbereiten. Ohne Zustimmung zum Neustart bleibt das der Oberfläche überlassen.
  if [ "$RESTART" = 1 ] && [ "$TALOS_OK" = 1 ]; then
    kubectl -n "$NS" create configmap talosvirtmanager-rollout --from-literal=state=running --from-literal=message= --dry-run=client -o yaml | kubectl apply -f -
  fi

  say "Start abwarten"
  kubectl -n "$NS" rollout restart deployment/talosvirtmanager >/dev/null
  if ! kubectl -n "$NS" rollout status deployment/talosvirtmanager --timeout=300s; then
    kubectl -n "$NS" get pods
    kubectl -n "$NS" get events --sort-by=.lastTimestamp | tail -8
    die "Die App ist nicht gestartet. Bei „ImagePullBackOff“: Das Paket auf GitHub muss öffentlich sein (GitHub, Packages, talosvirtmanager, Package settings, Change visibility)."
  fi

  IP=$(kubectl get nodes -o jsonpath='{.items[0].status.addresses[?(@.type=="InternalIP")].address}' | awk '{print $1}')
  PW=$(kubectl -n "$NS" get secret talosvirtmanager-admin -o jsonpath='{.data.password}' | base64 -d 2>/dev/null || true)
  say "Fertig"
  note "Adresse:   https://$IP:30443"
  if [ -n "$PW" ]; then note "Passwort:  $PW"; else note "Passwort:  das von dir vergebene"; fi
  note "Der Browser warnt beim ersten Aufruf, weil das Zertifikat selbst erstellt ist."
  if [ "$RESTART" = 1 ] && [ "$TALOS_OK" = 1 ]; then note "Die Nodes werden jetzt nacheinander vorbereitet. Den Stand siehst du unter „Einstellungen“."
  elif [ "$DO_STORAGE$DO_METRICS" != 00 ]; then note "Letzter Schritt: Öffne „Einstellungen“ und klicke auf „Nodes vorbereiten“."; fi
  if [ "$has_storage$DO_STORAGE" = 00 ]; then note "Es gibt noch keinen Speicher. VMs brauchen einen, siehe „Einstellungen“."; fi
}
main "$@"
