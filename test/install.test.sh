#!/usr/bin/env bash
# Spielt install.sh mit nachgestelltem kubectl, talosctl und curl durch. Prüfsummen bleiben scharf.
set -euo pipefail
cd "$(dirname "$0")/.."; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; mkdir "$T/bin"; export LOG="$T/log" SCENE
cat > "$T/bin/kubectl" <<'S'
#!/usr/bin/env bash
echo "kubectl $*" >> "$LOG"
case "$*" in
  *"get crd"*|*"get apiservice"*|*"get -n talos-virt-manager secret"*) [ "$SCENE" = voll ] ;;
  *"daemonset kube-vip-dhcp"*) [ "$SCENE" = voll ] ;;
  *"get ingressclass"*) [ "$SCENE" = voll ] && echo ingressclass/x || true ;;
  *"is-default-class"*) [ "$SCENE" = fremd ] && echo true || true ;;
  *"get storageclass"*) [ "$SCENE" != leer ] && echo storageclass/x || true ;;
  *"featureGates"*) printf 'Snapshot\nLiveMigration\n' ;;
  *"get kubevirts"*) printf 'kubevirt kv1' ;;
  *"-l node-role"*) printf '10.0.0.1\n10.0.0.2 fd00::1\n' ;;
  *"taints"*) printf 'a NoSchedule\nb \nc \n' ;;
  *"items[0]"*) printf 10.0.0.1 ;;
  *"data.password"*) printf geheim | base64 ;;
  *"current-context"*) echo test ;;
  *"--dry-run=client"*) echo "# leer" ;;
  "apply -f -") cat >> "$LOG" ;;
  "apply --server-side"*) f=${*: -1}; [ -s "$f" ]; case "$f" in *angepasst*) grep -E 'default-data-path|numberOfReplicas: "|is-default-class' "$f" >> "$LOG" ;; esac ;;
esac
S
printf '#!/usr/bin/env bash\necho "talosctl $*" >> "$LOG"\n' > "$T/bin/talosctl"
chmod +x "$T/bin/"*; export PATH="$T/bin:$PATH"
run() { : > "$LOG"; bash -s -- "$@" < install.sh > "$T/out" 2>&1 || { cat "$T/out"; exit 1; }; }
want() { grep -qF -- "$1" "$LOG" || { echo "FEHLT: $1"; cat "$LOG"; exit 1; }; }
nope() { ! grep -qF -- "$1" "$LOG" || { echo "UNERWARTET: $1"; exit 1; }; }

SCENE=leer; run --yes
want 'numberOfReplicas: "2"'; want 'default-data-path: /var/mnt/longhorn'; want 'migratable: "true"'; want 'enforce=privileged'; want 'metrics.yaml'; want 'approver.yaml'; want 'cdi-cr.yaml'
want 'talosctl -n 10.0.0.2 patch machineconfig --mode no-reboot'; nope 'talosvirtmanager-rollout'
! grep -E 'kubectl apply -f .*yaml' "$LOG" || { echo 'Dateien nur serverseitig anwenden'; exit 1; }
SCENE=leer; run --yes --restart-nodes; want 'create configmap talosvirtmanager-rollout'
SCENE=leer; run --yes --no-storage --no-metrics --no-kubevirt --no-talos-api; nope longhorn.yaml; nope longhorn-system; nope metrics.yaml; nope kubevirt.yaml; nope 'patch machineconfig'
SCENE=voll; run --yes; nope longhorn.yaml; nope 'kubevirt.yaml'; want '"featureGates":["Snapshot","LiveMigration","Sidecar"]'
SCENE=leer; run --check; nope 'kubectl apply'; nope 'patch machineconfig'; grep -q 'fehlt  KubeVirt' "$T/out"
SCENE=voll; run --check; nope 'kubectl apply'; grep -q 'ok     KubeVirt' "$T/out"
SCENE=leer; run --check --dhcp; nope 'kubectl apply'; grep -q 'fehlt  Eigene IP per DHCP' "$T/out"
SCENE=leer; run --yes --dhcp; want 'dhcp.yaml'; want 'rollout status daemonset/kube-vip-dhcp'
SCENE=leer; run --yes; nope 'dhcp.yaml'; nope 'ingress.yaml'
SCENE=leer; run --yes --ingress; want 'ingress.yaml'; want 'rollout status daemonset/traefik'
SCENE=voll; run --yes --ingress; nope 'ingress.yaml'
# Fremder Speicher ist schon da: Longhorn nur auf Wunsch, und der bisherige Standard bleibt.
SCENE=fremd; run --yes; nope longhorn.yaml
SCENE=fremd; run --yes --longhorn; want 'default-data-path: /var/mnt/longhorn'; want 'is-default-class: "false"'; want 'migratable: "true"'
SCENE=voll; run --yes --longhorn; nope longhorn.yaml
SCENE=leer; run --yes; want 'is-default-class: "true"'
# Verfälschter Download darf nichts anwenden.
printf '#!/usr/bin/env bash\nwhile [ $# -gt 1 ]; do [ "$1" = -o ] && echo boese > "$2"; shift; done\n' > "$T/bin/curl"; chmod +x "$T/bin/curl"
SCENE=leer; : > "$LOG"; if bash install.sh --yes > "$T/out" 2>&1; then echo "Prüfsumme wurde nicht geprüft"; exit 1; fi; grep -q 'Prüfsumme stimmt nicht' "$T/out"; nope 'kubectl apply'
echo "install.sh: alles in Ordnung"
