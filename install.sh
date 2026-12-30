#!/usr/bin/env bash
# TalosVirtManager installieren oder aktualisieren.
#   curl -fsSL https://raw.githubusercontent.com/dhartmann1979/TalosVirtManager/main/install.sh | bash
# Läuft auf deinem Rechner, nicht auf dem Node: Talos hat keine Shell.
# shellcheck disable=SC1111  # deutsche Anführungszeichen sind gewollt
set -euo pipefail

REPO="https://raw.githubusercontent.com/dhartmann1979/TalosVirtManager/${TVM_REF:-main}"
NS=talos-virt-manager
YES=0 KUBEVIRT=1 TALOS=1 UNINSTALL=0

usage() {
  cat <<'T'
Optionen:
  --yes            ohne Rückfrage installieren
  --no-kubevirt    KubeVirt und CDI nicht installieren
  --no-talos-api   Talos-API nicht freischalten (kein Neustart, Upgrade, Config über die Oberfläche)
  --uninstall      TalosVirtManager entfernen. VMs, Apps, KubeVirt und CDI bleiben.
T
}
# Alles in einer Funktion: Bricht der Download ab, wird nichts halb ausgeführt.
main() {
for a in "$@"; do
  case "$a" in
    --yes|-y) YES=1 ;;
    --no-kubevirt) KUBEVIRT=0 ;;
    --no-talos-api) TALOS=0 ;;
    --uninstall) UNINSTALL=1 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unbekannte Option: $a" >&2; usage >&2; exit 2 ;;
  esac
done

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

command -v kubectl >/dev/null || die "kubectl fehlt. Installation: https://kubernetes.io/docs/tasks/tools/"
kubectl version >/dev/null 2>&1 || die "Kein Zugriff auf den Cluster. Prüfe KUBECONFIG, zum Beispiel mit: talosctl kubeconfig"
CONTEXT=$(kubectl config current-context 2>/dev/null || echo unbekannt)

if [ "$UNINSTALL" = 1 ]; then
  confirm "TalosVirtManager aus Cluster „$CONTEXT“ entfernen? VMs und Apps bleiben erhalten." || exit 0
  kubectl delete namespace "$NS" --ignore-not-found
  kubectl delete clusterrole,clusterrolebinding talosvirtmanager --ignore-not-found
  note "Entfernt. Falls freigeschaltet, bleibt machine.features.kubernetesTalosAPIAccess in der Talos-Konfiguration stehen."
  exit 0
fi

has_kubevirt=0; kubectl get crd virtualmachines.kubevirt.io >/dev/null 2>&1 && has_kubevirt=1
has_cdi=0; kubectl get crd datavolumes.cdi.kubevirt.io >/dev/null 2>&1 && has_cdi=1

# Bestehendes KubeVirt: fehlt die Funktion für die Zwischenablage?
GATES="" KV="" ADD_GATE=0
if [ "$has_kubevirt" = 1 ] && [ "$KUBEVIRT" = 1 ]; then
  KV=$(kubectl get kubevirts.kubevirt.io -A -o jsonpath='{.items[0].metadata.namespace} {.items[0].metadata.name}' 2>/dev/null || true)
  GATES=$(kubectl get kubevirts.kubevirt.io -A -o jsonpath='{range .items[0].spec.configuration.developerConfiguration.featureGates[*]}{@}{"\n"}{end}' 2>/dev/null || true)
  if [ -n "${KV// /}" ] && ! grep -qx Sidecar <<<"$GATES"; then ADD_GATE=1; fi
fi

# Welche Steuerungs-Nodes brauchen noch die Freigabe der Talos-API?
CPS=""
if [ "$TALOS" = 1 ] && ! kubectl -n "$NS" get secret talosvirtmanager-talos >/dev/null 2>&1; then
  CPS=$(kubectl get nodes -l node-role.kubernetes.io/control-plane -o jsonpath='{range .items[*]}{.status.addresses[?(@.type=="InternalIP")].address}{"\n"}{end}' | awk '{print $1}')
  if ! command -v talosctl >/dev/null; then TALOS_SKIP="talosctl fehlt auf diesem Rechner"; CPS=""
  else
    for ip in $CPS; do
      if ! talosctl -n "$ip" version >/dev/null 2>&1; then TALOS_SKIP="talosctl erreicht $ip nicht (TALOSCONFIG prüfen)"; CPS=""; break; fi
    done
  fi
fi

say "Installation in Cluster „$CONTEXT“"
note "TalosVirtManager in den Namespace $NS, erreichbar über Port 30443 auf jedem Node"
if [ "$KUBEVIRT" = 1 ]; then
  if [ "$has_kubevirt" = 1 ]; then note "KubeVirt ist schon da und bleibt in seiner Version"; [ "$ADD_GATE" = 0 ] || note "KubeVirt-Funktion „Sidecar“ einschalten, für die Zwischenablage in der Konsole"; else note "KubeVirt (neueste Version) für virtuelle Maschinen"; fi
  if [ "$has_cdi" = 1 ]; then note "CDI ist schon da und bleibt unverändert"; else note "CDI (neueste Version) zum Laden von Betriebssystem-Abbildern"; fi
fi
if [ -n "$CPS" ]; then note "Talos-API für diesen Namespace freischalten (Rolle os:admin) auf: $(echo "$CPS" | tr '\n' ' ')"; fi
if [ -n "${TALOS_SKIP:-}" ]; then note "Talos-API wird übersprungen: $TALOS_SKIP"; fi
confirm "Fortfahren?" || { echo "Abgebrochen, nichts geändert."; exit 0; }

if [ "$KUBEVIRT" = 1 ] && [ "$has_kubevirt" = 0 ]; then
  say "KubeVirt"
  kubectl apply -f https://github.com/kubevirt/kubevirt/releases/latest/download/kubevirt-operator.yaml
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
  kubectl -n "${KV% *}" patch kubevirts.kubevirt.io "${KV#* }" --type merge -p "{\"spec\":{\"configuration\":{\"developerConfiguration\":{\"featureGates\":[$LIST]}}}}"
fi
if [ "$KUBEVIRT" = 1 ] && [ "$has_cdi" = 0 ]; then
  say "CDI"
  kubectl apply -f https://github.com/kubevirt/containerized-data-importer/releases/latest/download/cdi-operator.yaml
  kubectl wait --for=condition=Established crd/cdis.cdi.kubevirt.io --timeout=120s
  kubectl -n cdi rollout status deployment/cdi-operator --timeout=300s
  kubectl apply -f https://github.com/kubevirt/containerized-data-importer/releases/latest/download/cdi-cr.yaml
fi

say "TalosVirtManager"
kubectl apply -f "$REPO/deploy/install.yaml"

if [ -n "$CPS" ]; then
  say "Talos-API freischalten"
  PATCH='{"machine":{"features":{"kubernetesTalosAPIAccess":{"enabled":true,"allowedRoles":["os:admin"],"allowedKubernetesNamespaces":["talos-virt-manager"]}}}}'
  for ip in $CPS; do talosctl -n "$ip" patch machineconfig --mode no-reboot -p "$PATCH"; done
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
if [ -z "$(kubectl get storageclass -o name 2>/dev/null)" ]; then
  note ""
  note "Es gibt noch keine Speicherklasse. VMs und Volumes brauchen eine, zum Beispiel Longhorn oder local-path-provisioner."
fi
}
main "$@"
