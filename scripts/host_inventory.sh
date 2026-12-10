#!/usr/bin/env bash
# Write a sanitised machine capability report to reports/host_inventory.md
# (or to the path given as the first argument, to keep an earlier snapshot).
# Read-only: it changes nothing on the host. No serial numbers, MAC addresses,
# network names, user names, tokens or full IP addresses are recorded.
set -u
cd "$(dirname "$0")/.."
OUT="${1:-reports/host_inventory.md}"
mkdir -p "$(dirname "$OUT")"
kv() { awk -v k="$1" '$1==k":" {printf "%.1f", $2/1048576}' /proc/meminfo; }
val() { grep -E "^$1=" /etc/dgx-release 2>/dev/null | cut -d= -f2 | tr -d '"'; }

{
echo "# Host inventory"
echo
echo "Generated $(date -u +%Y-%m-%dT%H:%M:%SZ) by \`scripts/host_inventory.sh\` (read-only). Identifiers are removed."
echo
echo "## Access path"
echo
echo "- Collected on the DGX Spark itself over SSH (the alias NVIDIA Sync created). The build workstation is a separate machine."
echo "- Passwordless sudo: $(sudo -n true 2>/dev/null && echo yes || echo 'no (no system-level change is possible or attempted)')"
echo "- Docker usable without sudo: $(docker info >/dev/null 2>&1 && echo yes || echo no)"
echo
echo "## System"
echo
echo "| Item | Value |"
echo "| --- | --- |"
echo "| Product | $(val DGX_PRETTY_NAME) |"
echo "| DGX OS build | $(val DGX_SWBUILD_VERSION) (OTA $(val DGX_OTA_VERSION)) |"
echo "| OS | $(. /etc/os-release; echo "$PRETTY_NAME") |"
echo "| Kernel | $(uname -r) |"
echo "| Architecture | $(uname -m) / $(dpkg --print-architecture 2>/dev/null) |"
echo "| CPU | $(nproc) cores: $(lscpu | awk -F: '/Model name/ {gsub(/^ +/, "", $2); printf "%s ", $2}') |"
echo "| GPU | $(nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null | head -1) |"
echo "| NVIDIA driver | $(nvidia-smi --query-gpu=driver_version --format=csv,noheader 2>/dev/null | head -1) |"
echo "| CUDA (driver-reported) | $(nvidia-smi 2>/dev/null | grep -o 'CUDA Version: [0-9.]*' | cut -d' ' -f3) |"
echo "| Unified memory | $(kv MemTotal) GiB total, $(kv MemAvailable) GiB available now |"
echo "| Swap | $(kv SwapTotal) GiB |"
echo "| Disk (project volume) | $(df -h --output=size,used,avail . | tail -1 | awk '{print $1" total, "$2" used, "$3" free"}') |"
echo "| Python | $(python3 --version 2>&1 | cut -d' ' -f2) (venv and ensurepip available: $(python3 -c 'import venv, ensurepip; print("yes")' 2>/dev/null || echo no)) |"
echo "| Docker | $(docker version --format '{{.Server.Version}}' 2>/dev/null) |"
echo "| Docker Compose | $(docker compose version --short 2>/dev/null) |"
echo "| NVIDIA Container Toolkit | $(nvidia-ctk --version 2>/dev/null | head -1 | grep -o '[0-9][0-9.]*' | head -1) |"
echo "| Docker default runtime | $(docker info --format '{{.DefaultRuntime}}' 2>/dev/null); GPU access via CDI: $([ -e /var/run/cdi/nvidia.yaml ] || [ -e /etc/cdi/nvidia.yaml ] && echo 'nvidia.yaml present' || echo 'not found') |"
echo
echo "Note: on unified memory, \`nvidia-smi --query-gpu=memory.*\` reports N/A; memory is tracked through /proc/meminfo."
echo
echo "## Network exposure"
echo
echo "| Port | Service | Scope | Process (when visible to this user) |"
echo "| --- | --- | --- | --- |"
ss -ltnpH 2>/dev/null | awk '{print $4, $6}' | sort -u | while read -r L PROC; do
  PORT="${L##*:}"; ADDR="${L%:*}"
  case "$ADDR" in
    127.*|"[::1]") SCOPE="loopback only" ;;
    "*"|0.0.0.0|"[::]") SCOPE="all interfaces" ;;
    172.*) SCOPE="Docker bridge address (this machine only)" ;;
    "[fe80"*) SCOPE="link-local address" ;;
    *) SCOPE="LAN address" ;;
  esac
  case "$PORT" in 22) N="SSH" ;; 53) N="local DNS stub" ;; 631) N="CUPS printing" ;; 11000) N="DGX Dashboard" ;; 8700) N="API and dashboard (this project)" ;; *) N="-" ;; esac
  NAME="$(printf '%s' "$PROC" | grep -o '"[^"]*"' | head -1 | tr -d '"')"
  case "$NAME" in rygel) NAME="rygel (GNOME media sharing)" ;; apache2) NAME="apache2 (GNOME personal file sharing, WebDAV)" ;; ai-workforce) NAME="ai-workforce (this project)" ;; esac
  echo "| $PORT | $N | $SCOPE | ${NAME:-not visible (another user or root)} |"
done
echo
INV_NET="$(awk '/^inference:/{f=1} f && /^  network:/{print $2; exit}' config/settings.yaml)"
if [ "$INV_NET" = "none" ]; then
  echo "- Inference endpoint: not a network listener at all. The model container runs with \`--network none\` and serves its API on a Unix socket in a directory only the operator account can open."
else
  echo "- Inference endpoint: not a host listener. It lives on the internal Docker network \`$INV_NET\` (internal=$(docker network inspect "$INV_NET" --format '{{.Internal}}' 2>/dev/null || echo 'not created')), reachable only from this machine."
fi
echo "- Primary network: $(ip -4 -br addr 2>/dev/null | awk '$1!="lo" && $2=="UP" {split($3,a,"."); print $1" on "a[1]"."a[2]"."a[3]".x"; exit}')"
echo "- Outbound reachability (control plane only): Hugging Face $(curl -s -o /dev/null -m 8 -w '%{http_code}' https://huggingface.co/api/models?limit=1), GitHub API $(curl -s -o /dev/null -m 8 -w '%{http_code}' https://api.github.com), NGC registry $(curl -s -o /dev/null -m 8 -w '%{http_code}' https://nvcr.io/v2/) (401 = reachable, anonymous)"
echo
echo "## Workloads present"
echo
echo "### Containers"
echo
if [ -n "$(docker ps -aq 2>/dev/null)" ]; then
  echo "| Name | Image | Status | Managed by this project |"
  echo "| --- | --- | --- | --- |"
  docker ps -a --format '{{.Names}}|{{.Image}}|{{.Status}}|{{.Label "asaw.managed"}}{{.Label "asaw.sandbox"}}' | while IFS='|' read -r n i s l; do
    echo "| $n | $i | $s | $([ -n "$l" ] && echo yes || echo no) |"
  done
else
  echo "None."
fi
echo
echo "### Images"
echo
echo "| Image | Digest | Size |"
echo "| --- | --- | --- |"
docker images --digests --format '{{.Repository}}:{{.Tag}}|{{.Digest}}|{{.Size}}' 2>/dev/null | while IFS='|' read -r r d s; do echo "| $r | \`$d\` | $s |"; done
echo
echo "### Model caches"
echo
echo "| Repository | Pinned revision | Size on disk |"
echo "| --- | --- | --- |"
for d in "$HOME"/.cache/huggingface/hub/models--*; do
  [ -d "$d" ] || continue
  echo "| $(basename "$d" | sed 's/^models--//; s/--/\//') | \`$(cat "$d/refs/main" 2>/dev/null)\` | $(du -sh "$d" | cut -f1) |"
done
echo
echo "### Other model servers and notable services"
echo
OTHERS="$(pgrep -af 'ollama|llama-server|sglang|open-webui|tritonserver|jupyter' 2>/dev/null | grep -v pgrep | awk '{print $2}' | sort -u | tr '\n' ' ')"
echo "- Other model servers running: ${OTHERS:-none}"
echo "- Pre-installed services observed: $(systemctl list-units --type=service --state=running --no-legend 2>/dev/null | awk '{print $1}' | grep -E 'dgx-dashboard|docker|containerd|gdm|ssh|cups|NetworkManager|nvidia' | tr '\n' ' ')"
echo "- Tools not installed: $(for t in openshell ollama tailscale ngc node; do command -v $t >/dev/null 2>&1 || printf '%s ' "$t"; done)"
echo
echo "## What this project changed on the host"
echo
echo "- Added: this project folder (with its own Python virtualenv), Docker images listed above, and the model caches listed above."
echo "- Not changed: drivers, firmware, kernel settings, firewall, Docker daemon configuration, system packages, existing services."
} > "$OUT"
echo "wrote $OUT ($(wc -l < "$OUT") lines)"
