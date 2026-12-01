#!/usr/bin/env bash
# MOAVI GPU VM 준비 — GPU 를 패스스루한 VM "안에서" root 로 실행
#
#   sudo bash gpu-guest-setup.sh            # 설정
#   sudo bash gpu-guest-setup.sh --check    # 확인만 (변경 없음)
#
# MOAVI 가 VM 안 GPU 사용률(nvidia-smi)을 읽을 수 있도록:
#   1) QEMU 게스트 에이전트 설치·실행
#   2) Rocky·RHEL 계열: 에이전트의 명령 실행(guest-exec) 허용 — 기본값이 차단
#   3) SELinux 사용 시: 에이전트가 실행한 nvidia-smi 만 GPU 에 접근하도록 예외 (SELinux 는 유지)
#   4) nvidia-smi 동작 확인
#
# 보안: 2)·3)은 Proxmox 관리 권한으로 이 VM 안에서 명령을 실행할 수 있게 합니다.
#       기관 보안 정책에서 허용되는 경우에만 적용하세요. 허용되지 않으면 MOAVI 는 사용률 없이 탐지·할당 현황만 표시합니다.
set -euo pipefail

CHECK=false
[ "${1:-}" = "--check" ] && CHECK=true
ok()   { echo -e "  \033[32m✓\033[0m $*"; }
warn() { echo -e "  \033[33m!\033[0m $*"; }
fail() { echo -e "  \033[31m✗\033[0m $*"; }
die()  { fail "$*"; exit 1; }

[ "$EUID" -eq 0 ] || die "root 로 실행하세요 (sudo)"
. /etc/os-release
echo "MOAVI GPU VM 준비 — $PRETTY_NAME $($CHECK && echo '(확인만)')"

# ---------- 1) 게스트 에이전트 ----------
echo "[1] QEMU 게스트 에이전트"
if ! command -v qemu-ga > /dev/null 2>&1 && [ ! -x /usr/bin/qemu-ga ]; then
    if $CHECK; then fail "미설치"; else
        case "$ID ${ID_LIKE:-}" in
            *debian*|*ubuntu*) apt-get update -qq && apt-get install -y -qq qemu-guest-agent ;;
            *rhel*|*fedora*|*centos*|*rocky*|*alma*) dnf install -y -q qemu-guest-agent ;;
            *suse*) zypper -n in qemu-guest-agent ;;
            *) die "지원하지 않는 OS — qemu-guest-agent 를 직접 설치하세요" ;;
        esac
        ok "설치"
    fi
else
    ok "설치됨"
fi
if ! $CHECK; then systemctl enable --now qemu-guest-agent > /dev/null 2>&1 || true; fi
if systemctl is-active --quiet qemu-guest-agent; then ok "실행 중"
else warn "실행 중 아님 — Proxmox VM 옵션에서 'QEMU Guest Agent' 를 켜고 VM 을 '종료 후 시작' 하세요 (재부팅만으로는 장치가 붙지 않음)"; fi

# ---------- 2) guest-exec 허용 (RHEL 계열) ----------
echo "[2] 에이전트 명령 실행(guest-exec)"
CONF=/etc/sysconfig/qemu-ga
if [ -f "$CONF" ] && grep -q -- '--allow-rpcs=' "$CONF"; then
    if grep -q 'guest-exec-status' "$CONF"; then ok "허용됨"
    elif $CHECK; then fail "차단됨 (허용 목록에 없음)"
    else
        cp -p "$CONF" "$CONF.bak.$(date +%Y%m%d%H%M%S)"
        sed -i -E '/--allow-rpcs=/{/guest-exec-status/!s/(--allow-rpcs=)/\1guest-exec,guest-exec-status,/}' "$CONF"
        systemctl restart qemu-guest-agent
        ok "허용 목록에 guest-exec, guest-exec-status 추가 (백업: $CONF.bak.*)"
    fi
elif [ -f "$CONF" ] && grep -qE -- '--block-rpcs=.*guest-exec|BLACKLIST_RPC=.*guest-exec' "$CONF"; then
    if $CHECK; then fail "차단됨 (차단 목록에 있음)"
    else
        cp -p "$CONF" "$CONF.bak.$(date +%Y%m%d%H%M%S)"
        sed -i -E 's/guest-exec-status,?//g; s/guest-exec,?//g' "$CONF"
        systemctl restart qemu-guest-agent
        ok "차단 목록에서 제거 (백업: $CONF.bak.*)"
    fi
else
    ok "제한 없음 (이 OS 기본값)"
fi

# ---------- nvidia-smi ----------
echo "[3] NVIDIA 드라이버"
SMI=$(command -v nvidia-smi || true)
if [ -z "$SMI" ]; then
    fail "nvidia-smi 없음 — VM 안에 NVIDIA 드라이버를 설치하세요 (Ubuntu: ubuntu-drivers install / Rocky: NVIDIA CUDA 저장소의 nvidia-driver)"
    exit 1
fi
SMI_REAL=$(readlink -f "$SMI")
if nvidia-smi -L > /dev/null 2>&1; then ok "$(nvidia-smi -L | head -1)$( [ "$(nvidia-smi -L | wc -l)" -gt 1 ] && echo " 외 $(( $(nvidia-smi -L | wc -l) - 1 ))장")"
else fail "nvidia-smi 실행 실패 — 드라이버 상태 확인: nvidia-smi"; fi

# ---------- 3) SELinux ----------
echo "[4] SELinux"
if command -v getenforce > /dev/null 2>&1 && [ "$(getenforce)" != "Disabled" ]; then
    CUR=$(ls -Z "$SMI_REAL" 2>/dev/null | awk '{print $1}')
    BOOL=$(getsebool virt_qemu_ga_run_unconfined 2>/dev/null | awk '{print $3}')
    if echo "$CUR" | grep -q virt_qemu_ga_unconfined_exec_t && [ "$BOOL" = "on" ]; then
        ok "nvidia-smi 예외 적용됨 ($(getenforce))"
    elif $CHECK; then
        fail "에이전트에서 nvidia-smi 가 GPU 에 접근하지 못함 (NVML 권한 부족) — 예외 미적용"
    else
        command -v semanage > /dev/null 2>&1 || dnf install -y -q policycoreutils-python-utils
        semanage fcontext -a -t virt_qemu_ga_unconfined_exec_t "$SMI_REAL" 2>/dev/null \
            || semanage fcontext -m -t virt_qemu_ga_unconfined_exec_t "$SMI_REAL"
        restorecon "$SMI_REAL"
        setsebool -P virt_qemu_ga_run_unconfined on
        ok "nvidia-smi($SMI_REAL) 에만 예외 적용, SELinux 는 $(getenforce) 유지"
    fi
else
    ok "사용 안 함"
fi

echo ""
echo "완료 — Proxmox 호스트에서 확인:  qm guest exec <VMID> -- nvidia-smi -L"
