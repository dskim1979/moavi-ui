#!/bin/bash
set -e

# ============================================
# MOAVI 설치 스크립트
# ============================================
# 신규 설치:
#   curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo bash -s -- --code <설치 코드>
#   (예전 방식) … | sudo bash -s -- --token <설치 토큰>
#   Community(무료, 코드 없이): … | sudo bash -s -- --community   — 엔진 없이 화면만 (유료 기능·평가판·sFlow 수집 없음)
#     나중에 Standard·Enterprise 로: --upgrade --code <설치 코드> 로 엔진을 더한 뒤 설정 > 라이선스에서 활성화 (설정·데이터 유지)
# 업그레이드 (.env·데이터 유지, 이미지/compose 갱신):
#   curl -fsSL …/install-moavi.sh | sudo bash -s -- --upgrade [--version 1.0.1]
#   - 라이선스를 활성화한 설치: 라이선스로 MOAVI 포털에 인증해 엔진을 받음 (코드·토큰 필요 없음)
#   - 라이선스가 없는 설치(평가판·Community): 새 설치 코드로 --upgrade --code <설치 코드>
#
# - moavi-ui / moavi-pdf / moavi-pure-mcp : 공개 이미지 (AGPL 화면·오픈소스)
# - moavi-engine                          : 비공개 이미지 — MOAVI 포털에서 일회용 설치 코드(또는 라이선스)로 받음
#     예전 방식: (주)매커스시스템즈가 발급한 설치 토큰으로 레지스트리에서 받음 (옮겨 가는 동안 유지)
#     포털 방식은 고객 서버에 비밀값을 남기지 않음 (.env 의 예전 설치 토큰·레지스트리 로그인은 지움)
#     MOAVI 버전과 같은 태그 (예전 orchestrator 자리 — 기반 버전을 따로 고르지 않음)
# - postgres / nginx               : 공개 이미지
# - compose 파일                    : MOAVI 공개 저장소(moavi-ui)의 install/ 폴더(MOAVI_INSTALL_BASE)
# - 라이선스는 엔진이 판정: 처음 30일 평가판, 그 뒤 MOAVI 라이선스를 활성화하지 않으면 커뮤니티 기능만
#     → 모든 설치(커뮤니티판 포함)에 엔진이 들어감. 판(MOAVI_EDITION)은 표시용
#     커뮤니티판 번들(make-offline-bundle.sh --edition community)은 번들 이름·안내문만 다름
# ============================================

# ---- 릴리스마다 갱신하는 값 ----
MOAVI_VERSION_DEFAULT="1.1.0"       # moavi-ui·moavi-engine·moavi-pdf 이미지 태그
MOAVI_REGISTRY="ghcr.io/dskim1979"
MOAVI_REGISTRY_USER="dskim1979"     # 설치 토큰의 사용자 (엔진 이미지 받기 전용 읽기 토큰)
MOAVI_INSTALL_BASE="${MOAVI_INSTALL_BASE:-}"   # compose·moavi-keys 를 받는 곳 — 비면 릴리스 태그 v<버전> 의 install/ (서명된 것과 같은 파일, 국가용 5.1.1)
# MOAVI 포털 (일회용 설치 코드·라이선스로 엔진 이미지를 내려줌) — 비어 있으면 포털 방식을 쓰지 않음 (예전 설치 토큰만)
#   시험할 때는 환경변수 MOAVI_PORTAL_URL 이나 --portal <주소> 로 바꿀 수 있음
MOAVI_PORTAL_URL="${MOAVI_PORTAL_URL:-https://partner.makussystems.co.kr}"
# --------------------------------

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
BOLD='\033[1m'
DIM='\033[2m'
NC='\033[0m'

INSTALL_DIR="/opt/moavi"
DOCKER_DROPIN_DIR="/etc/systemd/system/docker.service.d"
LOG_FILE="/var/log/moavi-install.log"   # docker 출력은 화면 대신 로그로

TOTAL_STEPS=6
START_TIME=$(date +%s)

step()        { echo ""; echo -e "${BOLD}${BLUE}[$1/$TOTAL_STEPS]${NC} ${BOLD}$2${NC}"; }
log_info()    { echo -e "    ${DIM}$1${NC}"; }
log_success() { echo -e "    ${GREEN}✓${NC} $1"; }
log_warning() { echo -e "    ${YELLOW}!${NC} $1"; }
log_error()   { echo -e "\n    ${RED}✗ $1${NC}"; echo "ERROR: $1" >> "${LOG_FILE:-/dev/null}" 2>/dev/null || true; exit 1; }

spinner() {
    local pid=$1 msg=${2:-"잠시 기다려 주세요"} chars="⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏" i=0
    tput civis 2>/dev/null || true
    while kill -0 "$pid" 2>/dev/null; do
        printf "\r    ${DIM}%s %s${NC}" "${chars:i++%${#chars}:1}" "$msg"
        sleep 0.1
    done
    printf "\r\033[K"
    tput cnorm 2>/dev/null || true
}

format_duration() {
    local secs=$1
    if [ "$secs" -lt 60 ]; then echo "${secs}초"; else echo "$((secs / 60))분 $((secs % 60))초"; fi
}

cleanup_on_error() {
    echo ""
    echo -e "${RED}${BOLD}설치에 실패했습니다.${NC}"
    [ -s "$LOG_FILE" ] && tail -n 10 "$LOG_FILE" | sed "s/^/    | /"
    echo -e "${DIM}    - 설치 로그: $LOG_FILE${NC}"
    echo -e "${DIM}    - 서비스 로그: cd $INSTALL_DIR && docker compose logs${NC}"
    echo -e "${DIM}    - 원인을 해결한 뒤 이 스크립트를 다시 실행하세요${NC}"
    echo ""
    tput cnorm 2>/dev/null || true
    exit 1
}
trap cleanup_on_error ERR

print_banner() {
    echo ""
    echo -e "${CYAN}${BOLD}"
    cat << 'EOF'
    __  __   ___      _    __     __ ___
   |  \/  | / _ \    / \   \ \   / /|_ _|
   | |\/| || | | |  / _ \   \ \ / /  | |
   | |  | || |_| | / ___ \   \ V /   | |
   |_|  |_| \___/ /_/   \_\   \_/   |___|
EOF
    echo -e "${NC}"
    echo -e "    ${GREEN}${BOLD}MOAVI${NC}  ${DIM}— (주)매커스시스템즈${NC}"
    echo ""
}

show_usage() {
    local first="--code <MOAVI 설치 코드>"
    [ -n "$MOAVI_PORTAL_URL" ] || first="--token <MOAVI 설치 토큰>"   # 포털을 열기 전에는 예전 방식이 기본
    cat << EOF
사용법: $0 $first [옵션]
        $0 --upgrade [옵션]

옵션:
  --code <코드>          MOAVI 설치 코드 (파트너 포털에서 발급, 한 번만 쓸 수 있음 — 예: MIC-7K2Q-9XWD-H4TA-3MPV)
                         업그레이드: 라이선스를 활성화한 설치는 생략 (라이선스로 인증), 라이선스가 없으면 새 코드 필요
  --token <token>        (예전 방식) MOAVI 설치 토큰 — 레지스트리에서 엔진 이미지를 받음
  --portal <주소>        MOAVI 포털 주소 (기본: ${MOAVI_PORTAL_URL:-없음})
  --license <key>        라이선스 키 (.env 에 기록만 함 — 활성화는 설치 후 화면의 설정 > 라이선스)
  --version <tag>        MOAVI 버전 (기본: $MOAVI_VERSION_DEFAULT. 1.2 = GitHub 의 1.2 줄 가장 새 정식 판)
  --upgrade              기존 설치 업그레이드 (.env·데이터 유지)
  --domain <이름>        접속 주소로 쓸 도메인 (기본: 서버 IP)
  --cert <파일> --key <파일>  HTTPS 인증서·개인키 (기본: 자체 서명 인증서 자동 생성)
  --rollback [폴더]      업그레이드 전 상태로 수동 복구 (설정·이미지·DB·볼륨, 기본은 가장 최근 백업)
  --national             국가용 모드를 켠 채로 설치 (암호화되지 않은 통신을 모두 막음, 끄기: sudo moavi-keys national off)
  --uninstall            제품 제거 — 컨테이너·데이터(DB 포함)를 지우고 키·.env·인증서 키는 덮어써 지움 (되돌릴 수 없음)
  --offline <번들>       격리망(인터넷 없음) 설치 — make-offline-bundle.sh 로 만든 번들(.tar 또는 풀어 둔 폴더)
                         예: sudo bash install-moavi.sh --offline moavi-offline-1.0.1.tar
  --help                 도움말
EOF
    exit 1
}

# ============================================
# 인자
# ============================================
LICENSE_KEY=""
MOAVI_TOKEN=""                # (예전 방식) 설치 토큰 — 레지스트리 로그인
MOAVI_CODE=""                 # 일회용 설치 코드 — 포털에서 엔진 이미지를 받음
ENGINE_MODE=""                # 엔진 받는 방법: code | license | token | offline (preflight 에서 정함)
STORED_TOKEN=""               # 업그레이드: .env 에 남아 있던 예전 설치 토큰 (포털 방식이 실패하면 대신 씀)
MOAVI_VERSION="$MOAVI_VERSION_DEFAULT"
VERSION_GIVEN=false           # 업그레이드에서 --version 이 없으면 설치된 버전(.env) 유지
UPGRADE_MODE=false
NATIONAL=false                # 국가용 모드로 설치 (기본 꺼짐)
HTTPS=true                    # 관리 접속은 항상 HTTPS (국가용 3.1.2 — HTTP 운영 선택지 없음)
DOMAIN=""
CERT_FILE=""
KEY_FILE=""

while [[ $# -gt 0 ]]; do
    case $1 in
        --token|--moavi-token) MOAVI_TOKEN="$2"; shift 2 ;;
        --code)        MOAVI_CODE="$2"; shift 2 ;;
        --community)   COMMUNITY=true; shift ;;
        --portal)      MOAVI_PORTAL_URL="${2%/}"; shift 2 ;;
        --license)     LICENSE_KEY="$2"; shift 2 ;;
        --version)     MOAVI_VERSION="$2"; VERSION_GIVEN=true; shift 2 ;;
        --upstream)    shift 2 ;;   # 예전 명령줄 호환 — 쓰지 않음 (엔진은 MOAVI 버전을 따름)
        --upgrade)     UPGRADE_MODE=true; shift ;;
        --https)       shift ;;   # 예전 명령줄 호환 — 이제 항상 HTTPS
        --no-https)    log_error "--no-https 는 더 이상 쓸 수 없습니다 — 관리 접속은 항상 HTTPS 입니다 (80·443 포트를 비워 주세요)" ;;
        --domain)      DOMAIN="$2"; shift 2 ;;
        --cert)        CERT_FILE="$2"; shift 2 ;;
        --key)         KEY_FILE="$2"; shift 2 ;;
        --offline)     OFFLINE_SRC="$2"; shift 2 ;;
        --national)    NATIONAL=true; shift ;;
        --uninstall)   UNINSTALL=true; shift ;;
        --rollback)    ROLLBACK=true
                       if [ -n "${2:-}" ] && [ "${2#-}" = "$2" ]; then ROLLBACK_DIR=$2; shift; fi
                       shift ;;
        --yes)         ASSUME_YES=true; shift ;;
        --help|-h)     show_usage ;;
        *)             log_error "알 수 없는 옵션: $1" ;;
    esac
done

# ---- 제품 제거 (국가용 8.4.1): 데이터와 키를 지우고 비밀이 든 파일은 3회 덮어쓴 뒤 삭제 ----
if [ "${UNINSTALL:-false}" = "true" ]; then
    [ "$EUID" -eq 0 ] || log_error "root 권한이 필요합니다 (sudo)"
    INSTALL_DIR="${INSTALL_DIR:-/opt/moavi}"
    [ -f "$INSTALL_DIR/.env" ] || log_error "MOAVI 설치를 찾지 못했습니다 ($INSTALL_DIR/.env)"
    [ ! -f "$INSTALL_DIR/docker-compose.ha.yml" ] || log_error "이중화(HA) 구성입니다 — 먼저 'sudo moavi-ha uninstall' 로 이중화를 해제하세요"
    echo -e "${RED}${BOLD}MOAVI 를 제거합니다 ($INSTALL_DIR)${NC}"
    echo "  · 컨테이너와 데이터 볼륨(DB·감사 로그·설정)을 지웁니다 — 되돌릴 수 없습니다"
    echo "  · 최종 키(KEK)·.env(봉인 값)·.env 백업·HTTPS 개인키는 3회 덮어쓴 뒤 지웁니다"
    echo "  · 필요한 데이터는 먼저 백업하세요 (설정 > 설정 백업, DB 백업)"
    if [ "${ASSUME_YES:-false}" != "true" ]; then
        printf '  계속하려면 "MOAVI 제거" 를 입력하세요: '
        read -r answer < /dev/tty || answer=""
        [ "$answer" = "MOAVI 제거" ] || { echo "  취소했습니다"; exit 1; }
    fi
    cd "$INSTALL_DIR"
    # 볼륨은 external 이라 down -v 로 지워지지 않음 — 이름을 먼저 얻어 두고 직접 지움
    volumes=$(docker compose config 2>/dev/null | sed -n '/^volumes:/,/^[a-z]/ s/^    name: //p')
    [ -n "$volumes" ] || log_error "지울 데이터 볼륨을 알아내지 못했습니다 — 아무것도 지우지 않았습니다 (확인: cd $INSTALL_DIR && docker compose config)"
    docker compose down --remove-orphans 2>&1 | tail -3 || true
    left=""
    for vol in $volumes; do
        docker volume inspect "$vol" > /dev/null 2>&1 || continue
        if docker volume rm "$vol" > /dev/null 2>&1; then echo "  볼륨 지움: $vol"; else left="$left $vol"; fi
    done
    for f in keys/kek keys/kek.* .env .env.bak.* .env.before-ha proxy/ssl/*.key; do
        [ -f "$f" ] || continue
        shred -u -n 3 "$f" 2>/dev/null || rm -f "$f"
        echo "  덮어써 지움: $f"
    done
    cd /
    rm -rf "$INSTALL_DIR"
    rm -f /usr/local/bin/moavi-keys /usr/local/bin/moavi-support
    # 이중화 작업 타이머 (화면 구성용) — 도구(/usr/local/sbin/moavi-ha)와 그 키도 함께
    systemctl disable --now moavi-ha-agent.timer > /dev/null 2>&1 || true
    rm -f /etc/systemd/system/moavi-ha-agent.service /etc/systemd/system/moavi-ha-agent.timer /usr/local/sbin/moavi-ha
    rm -rf /var/lib/moavi-ha-agent
    systemctl daemon-reload > /dev/null 2>&1 || true
    if [ -n "$left" ]; then
        echo -e "${RED}${BOLD}  지우지 못한 데이터 볼륨이 남아 있습니다:${NC}$left"
        echo "  쓰는 컨테이너를 멈춘 뒤 지우세요: sudo docker volume rm$left"
        exit 1
    fi
    echo -e "${GREEN}  MOAVI 를 제거했습니다.${NC} 이미지는 남아 있습니다 (지우려면: docker image prune -a)"
    echo "  메모리의 키가 스왑으로 넘어갔을 수 있으면 스왑도 비우세요: sudo swapoff -a && sudo swapon -a"
    exit 0
fi

# ---- 격리망 설치: 번들 풀기·검증, 번들에 적힌 버전 사용 ----
OFFLINE=false
OFFLINE_DIR=""
EDITION="enterprise"   # 커뮤니티판 번들이면 community (bundle.env 의 BUNDLE_EDITION) — 표시용, 구성은 같음
if [ -n "${OFFLINE_SRC:-}" ]; then
    OFFLINE=true
    [ "$EUID" -eq 0 ] || log_error "root 권한이 필요합니다 (sudo)"
    if [ -d "$OFFLINE_SRC" ]; then
        OFFLINE_DIR=$(cd "$OFFLINE_SRC" && pwd)
    elif [ -f "$OFFLINE_SRC" ]; then
        OFFLINE_TMP=$(mktemp -d /var/tmp/moavi-offline.XXXXXX)
        trap 'rm -rf "$OFFLINE_TMP"' EXIT
        echo -e "    ${DIM}번들 푸는 중: $OFFLINE_SRC (이미지 포함이라 1~2분 걸릴 수 있음)${NC}"
        tar -xf "$OFFLINE_SRC" -C "$OFFLINE_TMP" || log_error "번들을 풀지 못했습니다 (디스크 여유 공간 확인: /var/tmp): $OFFLINE_SRC"
        # 번들은 moavi-offline-<버전>/ 폴더 하나로 되어 있음
        OFFLINE_DIR=$(dirname "$(find "$OFFLINE_TMP" -maxdepth 2 -name bundle.env | head -1)")
    else
        log_error "번들을 찾을 수 없습니다: $OFFLINE_SRC"
    fi
    [ -f "$OFFLINE_DIR/bundle.env" ] || log_error "MOAVI 오프라인 번들이 아닙니다 (bundle.env 없음): $OFFLINE_SRC"
    echo -e "    ${DIM}번들 무결성 확인 중 (SHA256)...${NC}"
    (cd "$OFFLINE_DIR" && sha256sum -c --quiet SHA256SUMS) || log_error "번들 파일이 손상되었거나 변경되었습니다 (SHA256 불일치) — 번들을 다시 반입하세요"
    # shellcheck disable=SC1091
    . "$OFFLINE_DIR/bundle.env"
    MOAVI_VERSION="$BUNDLE_MOAVI_VERSION"
    MOAVI_REGISTRY="$BUNDLE_MOAVI_REGISTRY"
    EDITION="${BUNDLE_EDITION:-enterprise}"
    # 엔진 없는 커뮤니티판 번들(공개 배포용): --community 를 빠뜨려도 엔진 없이 설치
    [ "${BUNDLE_ENGINE:-}" = "none" ] && COMMUNITY=true
fi

# 온라인 설치 파일(compose·moavi-keys)은 이 버전의 릴리스 태그에서 (서명된 릴리스 목록의 해시와 같은 파일)
[ -n "$MOAVI_INSTALL_BASE" ] || MOAVI_INSTALL_BASE="https://raw.githubusercontent.com/dskim1979/moavi-ui/v$MOAVI_VERSION/install"


# .env 의 KEY=VALUE 를 추가하거나 교체
set_env() {
    local key=$1 val=$2 file="$INSTALL_DIR/.env"
    if grep -q "^$key=" "$file"; then
        sed -i "s|^$key=.*|$key=$val|" "$file"
    else
        printf '%s=%s\n' "$key" "$val" >> "$file"
    fi
}
ENV_FILE="$INSTALL_DIR/.env"
get_env() { grep "^$1=" "$ENV_FILE" 2>/dev/null | tail -1 | cut -d= -f2-; }

# MOAVI: 1.2.x 는 GitHub 릴리스 중 같은 줄(1.2)의 가장 새 정식 판으로 설치·업그레이드한다
#  - 대상: --version 을 안 줬을 때(새 설치·--upgrade), 또는 --version 1.2 / 1.2.x / 1.2-latest
#  - --version 1.2.2 처럼 번호를 적으면 그 판에 고정. 격리망(--offline)은 번들의 판
#  - 1.1.x(GS 인증용)는 그대로: 이 스크립트의 기본 판(1.1.0)에 머물고 1.2 로 올라가지 않음
#  - 초안·미리 보기 릴리스는 건너뜀. GitHub 에 닿지 않으면 이 스크립트에 적힌 판(MOAVI_VERSION_DEFAULT)
MOAVI_RELEASES_API="${MOAVI_RELEASES_API:-https://api.github.com/repos/dskim1979/moavi-ui/releases?per_page=100}"
latest_on_line() {
    local re="^v${1//./\\.}\\.[0-9]+$"
    curl -fsSL --connect-timeout 10 --max-time 30 -H "Accept: application/vnd.github+json" "$MOAVI_RELEASES_API" 2>/dev/null \
      | RE="$re" awk '
          /"tag_name":/   { t=$0; sub(/.*"tag_name": *"/, "", t); sub(/".*/, "", t); d=0 }
          /"draft":/      { d=($0 ~ /true/) }
          /"prerelease":/ { if (!d && $0 !~ /true/ && t ~ ENVIRON["RE"]) { sub(/^v/, "", t); print t }; t="" }' \
      | sort -V | tail -1
}
resolve_line_version() {
    [ "$OFFLINE" = "true" ] && return 0
    local line=""
    case "$MOAVI_VERSION" in
        1.2|1.2.x|1.2-latest) line=1.2 ;;
        1.2.*) [ "$VERSION_GIVEN" = "true" ] || line=1.2 ;;
    esac
    [ -n "$line" ] || return 0
    local got; got=$(latest_on_line "$line")
    if [ -z "$got" ]; then
        case "$MOAVI_VERSION" in 1.2|1.2.x|1.2-latest) log_error "GitHub 에서 1.2 줄 정식 릴리스를 찾지 못했습니다 — 인터넷 연결을 확인하거나 --version 1.2.3 처럼 판 번호를 적어 주세요" ;; esac
        log_info "GitHub 에서 1.2 줄 정식 릴리스를 찾지 못해 $MOAVI_VERSION 으로 진행합니다"
        return 0
    fi
    # 설치된 판보다 낮은 판으로 내려가지 않음
    if [ "$(printf '%s\n%s\n' "$got" "$MOAVI_VERSION" | sort -V | tail -1)" = "$got" ] || [ "${MOAVI_VERSION#1.2.}" = "$MOAVI_VERSION" ]; then
        [ "$got" = "$MOAVI_VERSION" ] || log_info "1.2 줄의 가장 새 정식 판: $got"
        MOAVI_VERSION="$got"
    fi
}

# ============================================
# 엔진 받는 방법 (포털 설치 코드·라이선스, 예전 설치 토큰, 격리망 번들)
# ============================================
# 우선순위: 격리망 > --code > --token > (업그레이드) 활성화한 라이선스 > (업그레이드) .env 에 남은 예전 토큰
resolve_engine_mode() {
    # Community(엔진 없이): --community 로 설치했거나, 그렇게 설치된 것을 코드 없이 업그레이드
    if [ "$UPGRADE_MODE" = "true" ] && [ -z "$MOAVI_CODE" ] && [ -z "$MOAVI_TOKEN" ] && [ "$(get_env MOAVI_ENGINE)" = "off" ]; then COMMUNITY=true; fi
    if [ "$COMMUNITY" = "true" ] && [ -z "$MOAVI_CODE" ] && [ -z "$MOAVI_TOKEN" ]; then ENGINE_MODE=none; EDITION=community; return 0; fi
    if [ "$OFFLINE" = "true" ]; then ENGINE_MODE=offline; return 0; fi
    MOAVI_PORTAL_URL="${MOAVI_PORTAL_URL%/}"
    if [ -n "$MOAVI_CODE" ]; then
        [ -n "$MOAVI_PORTAL_URL" ] || log_error "이 설치 스크립트에는 MOAVI 포털 주소가 없습니다 — 최신 설치 스크립트를 받거나 --portal <주소> 를 함께 주세요"
        MOAVI_CODE=$(printf '%s' "$MOAVI_CODE" | tr '[:lower:]' '[:upper:]' | tr -d ' \t\r\n')
        printf '%s' "$MOAVI_CODE" | grep -qE '^[A-Z0-9-]{8,64}$' || log_error "설치 코드 형식이 올바르지 않습니다 (예: MIC-7K2Q-9XWD-H4TA-3MPV) — 코드를 다시 확인하세요"
        ENGINE_MODE=code; return 0
    fi
    if [ -n "$MOAVI_TOKEN" ]; then ENGINE_MODE=token; return 0; fi
    if [ "$UPGRADE_MODE" = "true" ]; then
        if [ -n "$MOAVI_PORTAL_URL" ] && read_installed_license; then ENGINE_MODE=license; return 0; fi
        if [ -n "$STORED_TOKEN" ]; then ENGINE_MODE=token; MOAVI_TOKEN="$STORED_TOKEN"; return 0; fi
        echo -e "${RED}오류: 이 설치에는 활성화한 라이선스가 없어 엔진을 받으려면 설치 코드가 필요합니다${NC}"
        echo -e "      담당자에게 설치 코드를 받아 ${BOLD}--upgrade --code <설치 코드>${NC} 로 다시 실행하세요"
        echo ""; show_usage
    fi
    if [ -n "$MOAVI_PORTAL_URL" ]; then
        echo -e "${RED}오류: 설치 코드가 필요합니다 (--code <설치 코드>) — 엔진은 (주)매커스시스템즈·파트너가 발급한 코드로만 받습니다${NC}"
    else
        echo -e "${RED}오류: 설치 토큰이 필요합니다 (--token <설치 토큰>) — 엔진 이미지는 (주)매커스시스템즈가 발급한 토큰으로만 받습니다${NC}"
    fi
    echo ""; show_usage
}

# 업그레이드: 설치된 DB 에서 활성화한 라이선스·설치 ID 를 읽음 (엔진 settings 표, 범위 default)
read_installed_license() {
    command -v docker > /dev/null 2>&1 || return 1
    docker ps --format '{{.Names}}' 2>/dev/null | grep -qx moavi-postgres || return 1
    local q="select coalesce((select value->>'license' from settings where key='moavi_license' and tenant_id='default'),'') || '|' || coalesce((select value #>> '{}' from settings where key='moavi_instance_id' and tenant_id='default'),'')"
    local row
    row=$(printf '%s\n' "$q" | docker exec -i moavi-postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -v ON_ERROR_STOP=1' 2>/dev/null | tail -1) || return 1
    INSTALLED_LICENSE=$(printf '%s' "${row%%|*}" | tr -d ' \t\r\n')
    INSTALLED_INSTANCE=$(printf '%s' "${row#*|}" | tr -d ' \t\r\n')
    # 형식이 맞을 때만 (JSON 에 그대로 넣으므로 문자 종류를 제한)
    printf '%s' "$INSTALLED_LICENSE" | grep -qE '^MOAVI1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' || return 1
    printf '%s' "$INSTALLED_INSTANCE" | grep -qE '^[A-Za-z0-9._-]{1,128}$' || return 1
}

# 포털 응답(키=값 줄)에서 값 하나
portal_val() { printf '%s\n' "$PORTAL_BODY" | sed -n "s/^$1=//p" | head -1 | tr -d '\r'; }

# 포털 API 호출: portal_call <경로> <JSON> → PORTAL_HTTP·PORTAL_BODY
portal_call() {
    local out
    out=$(printf '%s' "$2" | curl -sS --connect-timeout 15 --max-time 120 -X POST \
        -H 'Content-Type: application/json' -H 'Accept: text/plain' \
        -A "install-moavi.sh/$MOAVI_VERSION_DEFAULT" --data-binary @- \
        -w '\n%{http_code}' "$MOAVI_PORTAL_URL$1" 2>> "$LOG_FILE") || out=$'\n000'
    PORTAL_HTTP=$(printf '%s' "$out" | tail -n 1)
    PORTAL_BODY=$(printf '%s' "$out" | sed '$d')
}

# 다운로드 티켓 보관 (설치가 중간에 실패해 다시 실행하면, 코드를 다시 쓰지 않고 30분 안에는 같은 티켓으로 받음)
ENGINE_TICKET_FILE="/var/tmp/moavi-engine-ticket.env"
ENGINE_VERIFIED_ID=""   # 포털에서 받은 엔진 파일을 불러오기 전에 서명과 대조했으면, 불러온 이미지 ID
ENGINE_DOWNLOAD_DIR="/var/tmp/moavi-engine-download"

# 포털에서 엔진 이미지를 받아 docker load. 성공 0
#   포털이 응답하지 않을 때만 1 (예전 토큰으로 대신 받을 수 있게) — 포털이 거부하면 그 안내문으로 바로 끝냄
fetch_engine_from_portal() {
    local url="" sha="" image="" expires=0 ver_ok=""
    # 지난번에 받아 둔 티켓 (같은 버전·기한 안)
    if [ -f "$ENGINE_TICKET_FILE" ]; then
        url=$(sed -n 's/^url=//p' "$ENGINE_TICKET_FILE"); sha=$(sed -n 's/^sha256=//p' "$ENGINE_TICKET_FILE")
        image=$(sed -n 's/^image=//p' "$ENGINE_TICKET_FILE"); expires=$(sed -n 's/^expires=//p' "$ENGINE_TICKET_FILE")
        ver_ok=$(sed -n 's/^version=//p' "$ENGINE_TICKET_FILE")
        printf '%s' "$expires" | grep -qE '^[0-9]+$' || expires=0
        if [ "$ver_ok" != "$MOAVI_VERSION" ] || [ "$expires" -le $(( $(date +%s) + 60 )) ]; then
            url=""
        else
            log_info "지난번 설치에서 받은 다운로드 티켓을 다시 씁니다"
        fi
    fi

    if [ -z "$url" ]; then
        local host body
        host=$(hostname 2>/dev/null | tr -cd 'A-Za-z0-9._-' | cut -c1-64)
        if [ "$ENGINE_MODE" = "code" ]; then
            log_info "설치 코드 확인 중 (MOAVI 포털)..."
            body=$(printf '{"code":"%s","version":"%s","hostname":"%s","installer":"install-moavi.sh %s"}' \
                "$MOAVI_CODE" "$MOAVI_VERSION" "$host" "$MOAVI_VERSION_DEFAULT")
            portal_call /api/install/v1/redeem "$body"
        else
            log_info "라이선스로 엔진 받기 권한 확인 중 (MOAVI 포털)..."
            body=$(printf '{"license":"%s","instance_id":"%s","version":"%s","hostname":"%s"}' \
                "$INSTALLED_LICENSE" "$INSTALLED_INSTANCE" "$MOAVI_VERSION" "$host")
            portal_call /api/install/v1/upgrade "$body"
        fi
        echo "portal $ENGINE_MODE: HTTP $PORTAL_HTTP $(portal_val error)" >> "$LOG_FILE"

        if [ "$PORTAL_HTTP" != "200" ] || [ "$(portal_val ok)" != "1" ]; then
            local msg; msg=$(portal_val message)
            case "$PORTAL_HTTP" in
                000|502|503|504)
                    # 포털에 닿지 않음·준비 중 — 예전 토큰이 있으면 그걸로
                    if [ -n "$STORED_TOKEN" ] && [ "$ENGINE_MODE" = "license" ]; then
                        log_warning "MOAVI 포털 응답 없음 (HTTP $PORTAL_HTTP)${msg:+ — $msg}"
                        return 1
                    fi
                    log_error "${msg:-MOAVI 포털에 접속할 수 없습니다 (HTTP $PORTAL_HTTP) — 잠시 뒤 다시 실행하거나 네트워크·프록시를 확인하세요}" ;;
                4*)
                    # 라이선스가 거부되면(폐기·만료 등) 예전 토큰으로 몰래 받지 않음 — 안내문대로
                    log_error "${msg:-MOAVI 포털이 요청을 거부했습니다 (HTTP $PORTAL_HTTP) — 담당자에게 문의하세요}" ;;
                *)
                    log_error "${msg:-MOAVI 포털 응답이 올바르지 않습니다 (HTTP $PORTAL_HTTP, 로그: $LOG_FILE)}" ;;
            esac
        fi
        local w; w=$(portal_val warning); [ -z "$w" ] || log_warning "$w"
        url=$(portal_val download_url); sha=$(portal_val sha256); image=$(portal_val image)
        local ttl; ttl=$(portal_val expires_in)
        case "$url" in https://*) ;; *) log_error "MOAVI 포털 응답에 다운로드 주소가 없습니다 (로그: $LOG_FILE)" ;; esac
        printf '%s' "$sha" | grep -qE '^[0-9a-f]{64}$' || log_error "MOAVI 포털 응답의 파일 확인값(sha256)이 올바르지 않습니다"
        printf '%s' "${ttl:-0}" | grep -qE '^[0-9]+$' || ttl=0
        expires=$(( $(date +%s) + ttl ))
        ( umask 077; printf 'version=%s\nurl=%s\nsha256=%s\nimage=%s\nexpires=%s\n' \
            "$MOAVI_VERSION" "$url" "$sha" "$image" "$expires" > "$ENGINE_TICKET_FILE" )
    fi

    # 내려받기 (끊기면 이어받기)
    # 파일 이름에 확인값을 넣음 — 다른 빌드의 받다 만 파일에 이어 붙이지 않게
    local file="$ENGINE_DOWNLOAD_DIR/moavi-engine-$MOAVI_VERSION-${sha:0:16}.tar.gz"
    mkdir -p "$ENGINE_DOWNLOAD_DIR"; chmod 700 "$ENGINE_DOWNLOAD_DIR"
    find "$ENGINE_DOWNLOAD_DIR" -maxdepth 1 -type f ! -name "$(basename "$file")" -delete 2>/dev/null || true
    if ! { [ -f "$file" ] && echo "$sha  $file" | sha256sum -c --quiet > /dev/null 2>&1; }; then
        log_info "엔진 이미지 내려받는 중 (MOAVI 포털)..."
        (
            for _ in 1 2 3; do
                curl -fsSL --connect-timeout 15 -C - -o "$file" "$url" >> "$LOG_FILE" 2>&1 && exit 0
                sleep 5
            done
            exit 1
        ) &
        local pid=$!
        spinner $pid "엔진 이미지 내려받는 중..."
        if ! wait $pid; then
            rm -f "$file"
            log_error "엔진 이미지를 내려받지 못했습니다 — 다시 실행하면 30분 안에는 같은 다운로드로 이어서 받습니다 (그 뒤에는 새 설치 코드 필요, 로그: $LOG_FILE)"
        fi
        if ! echo "$sha  $file" | sha256sum -c --quiet > /dev/null 2>&1; then
            rm -f "$file"
            log_error "내려받은 엔진 이미지가 손상되었습니다 (SHA256 불일치) — 다시 실행하세요"
        fi
    fi

    # 서명 확인: 불러오기 전에 파일 안의 이미지 설정 digest 를 서명된 릴리스 목록과 비교
    #  (containerd 저장소를 쓰는 Docker 는 파일로 불러온 이미지의 ID 가 레지스트리 값과 달라 불러온 뒤에는 비교할 수 없음)
    local signed_cfg="" file_cfg=""
    if [ -n "$REL_DIR" ] && [ -f "$REL_DIR/moavi-release.txt" ]; then
        signed_cfg=$(awk -v k="moavi-engine:$MOAVI_VERSION" '$1=="image" && $2==k {print $5}' "$REL_DIR/moavi-release.txt")
        file_cfg=$(tar -xzOf "$file" manifest.json 2>/dev/null | grep -o '"Config":"[^"]*"' | head -1 | grep -oE '[0-9a-f]{64}' | head -1)
        if [ -n "$signed_cfg" ] && [ "sha256:$file_cfg" != "$signed_cfg" ]; then
            echo "engine file config sha256:$file_cfg signed $signed_cfg" >> "$LOG_FILE"
            rm -f "$file" "$ENGINE_TICKET_FILE"
            release_fail "MOAVI 포털에서 받은 엔진 파일이 서명된 $MOAVI_VERSION 엔진과 다릅니다 (포털이 새 빌드로 바뀌는 중일 수 있습니다 — 10분쯤 뒤 다시 실행하세요)"
        fi
    fi

    (docker load -i "$file" >> "$LOG_FILE" 2>&1) &
    local lpid=$!
    spinner $lpid "엔진 이미지 불러오는 중..."
    wait $lpid || log_error "엔진 이미지를 불러오지 못했습니다 (디스크 여유 공간 확인, 로그: $LOG_FILE)"

    # compose 가 쓰는 이름으로 (포털 파일 안의 이름이 다르면 붙여 줌)
    local want="$MOAVI_REGISTRY/moavi-engine:$MOAVI_VERSION"
    if ! docker image inspect "$want" > /dev/null 2>&1 && [ -n "$image" ] && docker image inspect "$image" > /dev/null 2>&1; then
        docker tag "$image" "$want"
    fi
    docker image inspect "$want" > /dev/null 2>&1 || log_error "받은 파일에 엔진 이미지($want)가 없습니다 — (주)매커스시스템즈에 문의하세요"
    # 불러오기 전에 서명과 대조한 파일 → 불러온 이미지 ID 를 기억 (verify_image_ids 가 이것도 인정)
    [ -z "$signed_cfg" ] || ENGINE_VERIFIED_ID=$(docker image inspect -f '{{.Id}}' "$want" 2>/dev/null || true)

    rm -f "$file" "$ENGINE_TICKET_FILE"
    rmdir "$ENGINE_DOWNLOAD_DIR" 2>/dev/null || true
    log_success "엔진 이미지 받기 완료 (MOAVI 포털)"
    return 0
}

# 포털 방식으로 엔진을 받은 뒤: 예전 설치 토큰을 서버에서 지움 (.env·.env 백업·레지스트리 로그인)
forget_registry_token() {
    local f had=false
    for f in "$INSTALL_DIR/.env" "$INSTALL_DIR"/.env.bak.*; do
        [ -f "$f" ] || continue
        if grep -q '^MOAVI_GHCR_TOKEN=' "$f"; then
            sed -i -e '/^# MOAVI 설치 토큰 (엔진 이미지 받기/d' -e '/^# (예전 방식) MOAVI 설치 토큰/d' -e '/^MOAVI_GHCR_TOKEN=/d' "$f"
            had=true
        fi
    done
    if grep -q "\"${MOAVI_REGISTRY%%/*}\"" /root/.docker/config.json 2>/dev/null; then
        docker logout "${MOAVI_REGISTRY%%/*}" > /dev/null 2>&1 || true
        had=true
    fi
    [ "$had" != "true" ] || log_info "예전 설치 토큰을 이 서버에서 지웠습니다 (이제 업그레이드는 라이선스·설치 코드로)"
}

# ============================================
# 사전 점검
# ============================================
preflight_checks() {
    [ "$EUID" -eq 0 ] || log_error "root 권한이 필요합니다. 사용법: sudo bash install-moavi.sh $([ -n "$MOAVI_PORTAL_URL" ] && echo "--code <설치 코드>" || echo "--token <설치 토큰>")"

    if [ -f /etc/os-release ]; then
        . /etc/os-release
        OS=$ID
    elif [ -f /etc/debian_version ]; then
        OS="debian"
    elif [ -f /etc/redhat-release ]; then
        OS="rhel"
    else
        log_error "지원하지 않는 운영체제입니다"
    fi

    case $OS in
        ubuntu|debian)                      PKG_INSTALL="apt-get install -y" ;;
        centos|rhel|rocky|almalinux|fedora) PKG_INSTALL="dnf install -y" ;;
        *)                                  log_error "지원하지 않는 운영체제입니다: $OS" ;;
    esac
    log_info "OS: $OS $VERSION_ID"

    # 이미 설치된 서버에 신규 설치를 하면 .env(DB 비밀번호 등)를 새로 만들어 기존 데이터에 접속하지 못함 → 막음
    if [ "$UPGRADE_MODE" != "true" ] && [ -f "$ENV_FILE" ]; then
        log_error "$INSTALL_DIR 에 이미 MOAVI 가 설치되어 있습니다 — 업그레이드는 --upgrade 를 함께 주세요 (예: --upgrade --code <설치 코드>)"
    fi

    if [ "$UPGRADE_MODE" = "true" ]; then
        [ -f "$ENV_FILE" ] || log_error "$INSTALL_DIR 에 기존 설치가 없습니다. --upgrade 없이 신규 설치하세요."
        # --version 없이 업그레이드하면 설치된 버전 채널(latest·main·1.0.1 등)을 유지하고 그 최신 이미지를 받음
        if [ "$VERSION_GIVEN" != "true" ] && [ "$OFFLINE" != "true" ] && [ -n "$(get_env MOAVI_VERSION)" ]; then
            MOAVI_VERSION=$(get_env MOAVI_VERSION)
        fi
        STORED_TOKEN=$(get_env MOAVI_GHCR_TOKEN)
    fi

    resolve_line_version

    resolve_engine_mode

    if [ "$OFFLINE" = "true" ]; then
        log_info "격리망 설치 — 번들: MOAVI $MOAVI_VERSION (만든 날짜 ${BUNDLE_CREATED:-?})"
        return 0
    fi
}

# ============================================
# 1. 레지스트리 접속 확인
# ============================================
# 설치 토큰으로 비공개 엔진 이미지(moavi-engine)를 받을 수 있는지 확인 (화면·PDF·Pure 이미지는 공개)
check_registry() {
    step 1 "엔진 받기 권한 확인"

    if [ "$OFFLINE" = "true" ]; then
        log_info "격리망 설치 — 토큰 확인 생략 (번들 이미지 사용)"
        return 0
    fi
    if [ "$ENGINE_MODE" = "none" ]; then
        log_info "Community(엔진 없이) — 엔진을 받지 않습니다 (공개 이미지만)"
        return 0
    fi

    if [ "$ENGINE_MODE" = "code" ] || [ "$ENGINE_MODE" = "license" ]; then
        # 포털에 닿는지만 확인 (설치 코드는 5단계에서 씀 — 중간에 실패해도 코드가 사라지지 않게)
        local pcode
        pcode=$(curl -s -o /dev/null -w '%{http_code}' --connect-timeout 15 --max-time 30 "$MOAVI_PORTAL_URL/" || true)
        if [ "$pcode" != "000" ]; then
            if [ "$ENGINE_MODE" = "code" ]; then
                log_success "MOAVI 포털 접속 확인 (설치 코드는 이미지 받기 단계에서 사용)"
            else
                log_success "MOAVI 포털 접속 확인 (활성화한 라이선스로 엔진 받기)"
            fi
            return 0
        fi
        if [ "$ENGINE_MODE" = "license" ] && [ -n "$STORED_TOKEN" ]; then
            # 업그레이드: 포털에 닿지 않으면 남아 있는 예전 설치 토큰으로
            log_warning "MOAVI 포털($MOAVI_PORTAL_URL)에 접속할 수 없어 예전 설치 토큰으로 받습니다"
            ENGINE_MODE=token
            MOAVI_TOKEN="$STORED_TOKEN"
        else
            log_error "MOAVI 포털($MOAVI_PORTAL_URL)에 접속할 수 없습니다 — 네트워크·프록시 확인 (프록시 환경은 sudo -E, 격리망은 --offline)"
        fi
    fi

    local code
    code=$(curl -s -o /dev/null -w '%{http_code}' --connect-timeout 15 -u "$MOAVI_REGISTRY_USER:$MOAVI_TOKEN" \
        "https://${MOAVI_REGISTRY%%/*}/token?scope=repository:${MOAVI_REGISTRY#*/}/moavi-engine:pull" || true)
    case "$code" in
        200)     log_success "설치 토큰 확인 (엔진 이미지 받기 권한)" ;;
        401|403) log_error "설치 토큰이 올바르지 않거나 만료되었습니다 — (주)매커스시스템즈에 새 토큰을 요청하세요" ;;
        000)     log_error "MOAVI 레지스트리(${MOAVI_REGISTRY%%/*})에 접속할 수 없습니다 — 네트워크·프록시 확인 (격리망은 --offline)" ;;
        *)       log_warning "MOAVI 레지스트리 응답이 예상과 다릅니다 (HTTP $code) — 계속 진행합니다" ;;
    esac
}

# ============================================
# 2. Docker 설치
# ============================================
# 격리망: 번들의 Docker 정적 바이너리 설치 (dockerd 가 containerd 를 직접 띄움)
install_compose_offline() {
    [ -f "$OFFLINE_DIR/docker/docker-compose" ] || log_error "번들에 docker compose 플러그인이 없습니다"
    install -d -m 0755 /usr/local/lib/docker/cli-plugins
    install -m 0755 "$OFFLINE_DIR/docker/docker-compose" /usr/local/lib/docker/cli-plugins/docker-compose
    log_success "docker compose 플러그인 설치 (번들)"
}

install_docker_offline() {
    local tgz
    tgz=$(ls "$OFFLINE_DIR"/docker/docker-*.tgz 2>/dev/null | head -1)
    [ -n "$tgz" ] || log_error "번들에 Docker 설치 파일이 없습니다. Docker 를 먼저 설치하거나 번들을 다시 만드세요."
    command -v iptables > /dev/null 2>&1 || log_warning "iptables 가 없습니다 — Docker 네트워크에 필요합니다 (OS 설치 매체에서 iptables 패키지 설치)"

    local tmp
    tmp=$(mktemp -d)
    tar -xzf "$tgz" -C "$tmp"
    install -m 0755 "$tmp"/docker/* /usr/bin/
    rm -rf "$tmp"
    install_compose_offline

    getent group docker > /dev/null || groupadd --system docker
    cat > /etc/systemd/system/docker.service << 'EOF'
# MOAVI 격리망 설치 — Docker 정적 바이너리용 서비스
[Unit]
Description=Docker Application Container Engine
After=network-online.target firewalld.service
Wants=network-online.target

[Service]
Type=notify
ExecStart=/usr/bin/dockerd
ExecReload=/bin/kill -s HUP $MAINPID
TimeoutStartSec=0
Restart=always
RestartSec=2
LimitNOFILE=infinity
LimitNPROC=infinity
TasksMax=infinity
Delegate=yes
KillMode=process
OOMScoreAdjust=-500

[Install]
WantedBy=multi-user.target
EOF
    systemctl daemon-reload
    systemctl enable --now docker > /dev/null 2>&1 || log_error "Docker 서비스를 시작하지 못했습니다 (journalctl -u docker 확인)"
    for _ in $(seq 30); do docker info > /dev/null 2>&1 && break; sleep 1; done
    docker info > /dev/null 2>&1 || log_error "Docker 가 응답하지 않습니다 (journalctl -u docker 확인)"
    log_success "Docker $(docker --version | grep -oP '\d+\.\d+\.\d+' | head -1) 설치 완료 (번들)"
}

install_docker() {
    step 2 "Docker 설치"

    if command -v docker &> /dev/null; then
        log_success "Docker $(docker --version | grep -oP '\d+\.\d+\.\d+' | head -1) 설치되어 있음"
        docker compose version > /dev/null 2>&1 || [ "$OFFLINE" != "true" ] || install_compose_offline
        return
    fi

    if [ "$OFFLINE" = "true" ]; then
        install_docker_offline
        return
    fi

    log_info "의존 패키지 설치 중..."
    $PKG_INSTALL openssl curl ca-certificates > /dev/null 2>&1

    case $OS in
        ubuntu|debian)
            apt-get remove -y docker docker-engine docker.io containerd runc > /dev/null 2>&1 || true
            $PKG_INSTALL gnupg lsb-release > /dev/null 2>&1
            install -m 0755 -d /etc/apt/keyrings
            curl -fsSL https://download.docker.com/linux/$OS/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg 2>/dev/null
            chmod a+r /etc/apt/keyrings/docker.gpg
            echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/$OS $(lsb_release -cs) stable" > /etc/apt/sources.list.d/docker.list
            apt-get update > /dev/null 2>&1
            $PKG_INSTALL docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin > /dev/null 2>&1
            ;;
        centos|rhel|rocky|almalinux|fedora)
            dnf remove -y docker docker-client docker-client-latest docker-common docker-latest docker-latest-logrotate docker-logrotate docker-engine > /dev/null 2>&1 || true
            $PKG_INSTALL dnf-plugins-core > /dev/null 2>&1
            dnf config-manager --add-repo https://download.docker.com/linux/centos/docker-ce.repo > /dev/null 2>&1
            $PKG_INSTALL docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin > /dev/null 2>&1
            ;;
    esac

    systemctl start docker
    systemctl enable docker > /dev/null 2>&1
    log_success "Docker 설치 완료"
}

# ============================================
# 3. 컨테이너 레지스트리
# ============================================
# MOAVI 레지스트리: moavi-ui·moavi-pdf·moavi-pure-mcp(공개)와 moavi-engine(비공개)을 여기서 받음 — 엔진 때문에 설치 토큰으로 로그인
authenticate_registry() {
    step 3 "컨테이너 레지스트리 인증"
    if [ "$OFFLINE" = "true" ]; then
        log_info "격리망 설치 — 레지스트리를 쓰지 않습니다 (번들 이미지 사용)"
        return 0
    fi
    if [ "$ENGINE_MODE" = "none" ]; then
        log_info "공개 이미지만 로그인 없이 받습니다 (Community, 엔진 없음)"
        return 0
    fi
    if [ "$ENGINE_MODE" != "token" ]; then
        log_info "공개 이미지는 로그인 없이 받고, 엔진은 MOAVI 포털에서 받습니다"
        return 0
    fi
    local out
    if ! out=$(echo "$MOAVI_TOKEN" | docker login "${MOAVI_REGISTRY%%/*}" -u "$MOAVI_REGISTRY_USER" --password-stdin 2>&1); then
        log_error "MOAVI 레지스트리 인증 실패: $(echo "$out" | grep -viE '^WARNING|^$' | tail -1)"
    fi
    log_success "MOAVI 레지스트리 인증 완료"
}

# 셸에 프록시 변수가 있으면 Docker 데몬에도 적용 (sudo -E 로 실행한 경우)
configure_docker_proxy() {
    local http_val="${HTTP_PROXY:-${http_proxy:-}}"
    local https_val="${HTTPS_PROXY:-${https_proxy:-}}"
    local no_val="${NO_PROXY:-${no_proxy:-}}"
    [ -n "$http_val$https_val" ] || return 0
    [ -z "$(docker info --format '{{.HTTPProxy}}{{.HTTPSProxy}}' 2>/dev/null || true)" ] || return 0

    local no_list="localhost,127.0.0.1,::1${no_val:+,$no_val}"
    mkdir -p "$DOCKER_DROPIN_DIR"
    {
        echo "# MOAVI 설치 스크립트가 설치 셸의 프록시 설정으로 작성"
        echo "[Service]"
        [ -z "$http_val" ]  || echo "Environment=\"HTTP_PROXY=${http_val//%/%%}\""
        [ -z "$https_val" ] || echo "Environment=\"HTTPS_PROXY=${https_val//%/%%}\""
        echo "Environment=\"NO_PROXY=${no_list//%/%%}\""
    } > "$DOCKER_DROPIN_DIR/moavi-http-proxy.conf"
    systemctl daemon-reload
    systemctl restart docker
    log_success "Docker 데몬 프록시 설정: ${https_val:-$http_val}"
}

# ============================================
# 4. 구성
# ============================================
write_compose() {
    cd "$INSTALL_DIR"
    if [ "$OFFLINE" = "true" ]; then
        cp "$OFFLINE_DIR/docker-compose.yml" docker-compose.yml.new
    elif ! curl -fsSL "$MOAVI_INSTALL_BASE/docker-compose.yml" -o docker-compose.yml.new 2>/dev/null; then
        rm -f docker-compose.yml.new
        log_error "compose 파일을 받지 못했습니다"
    fi
    # 국가용 5.1.1: 서명된 릴리스 목록의 해시와 같아야 씀
    release_file_ok docker-compose.yml docker-compose.yml.new \
        || { rm -f docker-compose.yml.new; release_fail "받은 compose 파일이 서명된 것과 다릅니다"; }
    if [ -f docker-compose.yml ] && ! diff -q docker-compose.yml docker-compose.yml.new > /dev/null 2>&1; then
        cp -p docker-compose.yml "docker-compose.yml.bak.$(date +%Y%m%d-%H%M%S)"
    fi
    mv docker-compose.yml.new docker-compose.yml

    # 설치별 추가 구성: (HTTPS 일 때) 프록시. 보고서 한글 글꼴은 moavi-pdf 이미지에 포함
    cat > docker-compose.moavi.yml << 'EOF'
# MOAVI 추가 구성 (install-moavi.sh 가 생성 — 직접 수정하지 마세요)
services:
EOF
    rm -rf "$INSTALL_DIR/fonts"   # 이전 버전이 받아 두던 글꼴 폴더 (이제 쓰지 않음)

    # HTTPS: nginx(moavi-proxy)가 443 으로 받아 frontend 로 전달, 3000 은 서버 내부(127.0.0.1)에서만
    if [ "$HTTPS" = "true" ]; then
        # frontend 의 3000 포트는 서버 내부(127.0.0.1)에서만
    cat >> docker-compose.moavi.yml << 'EOF'
  frontend:
    ports: !override
      - "127.0.0.1:3000:3000"
  proxy:
    image: ${MOAVI_REGISTRY:-ghcr.io/dskim1979}/moavi-proxy:${MOAVI_VERSION:-latest}   # nginx 안정판 + 보안 수정 (moavi/proxy/Dockerfile, 국가용 9.2.1)
    container_name: moavi-proxy
    restart: unless-stopped
    depends_on:
      frontend:
        condition: service_healthy
    ports:
      - "443:443"
      - "80:80"
    volumes:
      - ./proxy/nginx.conf:/etc/nginx/conf.d/default.conf:ro
      - ./proxy/ssl:/etc/nginx/ssl:ro
    networks:
      - moavi
EOF
        # sFlow(6343/udp)·방화벽 로그 전달기(6344/tcp)는 모든 판에서 engine 이 받음 (docker-compose.yml) — frontend 에는 넣지 않음
    fi
    # Community(엔진 없이): 엔진 서비스를 끔 — 켜지 않는 profile 을 달아 'docker compose up' 에서 빠짐 (기본 compose 는 그대로)
    if [ "$ENGINE_MODE" = "none" ]; then
        printf '  engine:\n    profiles: ["moavi-engine-off"]\n' >> docker-compose.moavi.yml
    fi
    [ "$HTTPS" = "true" ] || [ "$ENGINE_MODE" = "none" ] || sed -i "s/^services:$/services: {}/" docker-compose.moavi.yml
    log_success "compose 구성 저장"
}

# 접속 주소 결정 — 항상 HTTPS (예전에 --no-https 로 설치한 서버는 업그레이드 때 HTTPS 로 바꿈)
resolve_access() {
    HTTPS=true
    if [ "$(get_env MOAVI_HTTPS)" = "false" ]; then
        log_warning "HTTP(3000) 로 운영하던 설치를 HTTPS(443) 로 바꿉니다 — 이제 https://<서버> 로 접속합니다"
    fi
    PUBLIC_HOST=${DOMAIN:-$(get_env MOAVI_PUBLIC_HOST)}
    [ -n "$PUBLIC_HOST" ] || PUBLIC_HOST=$(hostname -I | awk '{print $1}' | head -1)
    [ -n "$PUBLIC_HOST" ] || PUBLIC_HOST="localhost"
    if [ "$HTTPS" = "true" ]; then PUBLIC_URL="https://$PUBLIC_HOST"; else PUBLIC_URL="http://$PUBLIC_HOST:3000"; fi
}

# nginx 설정·인증서 (자체 서명 인증서는 없을 때만 생성, --cert/--key 를 주면 교체)
setup_https() {
    [ "$HTTPS" = "true" ] || return 0
    cd "$INSTALL_DIR"
    mkdir -p proxy/ssl

    if [ -z "$(docker ps -q -f name=^moavi-proxy$ 2>/dev/null)" ] && \
       ss -ltnH 2>/dev/null | awk '{print $4}' | grep -qE '(^|:)(80|443)$'; then
        log_error "80 또는 443 포트를 다른 프로그램이 쓰고 있습니다. 해당 프로그램을 멈추거나 옮긴 뒤 다시 실행하세요."
    fi

    if [ -n "$CERT_FILE$KEY_FILE" ]; then
        [ -f "$CERT_FILE" ] && [ -f "$KEY_FILE" ] || log_error "인증서(--cert)와 개인키(--key) 파일을 모두 지정하세요"
        cp "$CERT_FILE" proxy/ssl/moavi.crt
        cp "$KEY_FILE" proxy/ssl/moavi.key
        log_success "지정한 인증서 적용"
    elif [ ! -s proxy/ssl/moavi.crt ]; then
        local ip san
        ip=$(hostname -I | awk '{print $1}' | head -1)
        san="DNS:$(hostname)${ip:+,IP:$ip}"
        [ -z "$DOMAIN" ] || san="DNS:$DOMAIN,$san"
        if ! openssl req -x509 -newkey rsa:3072 -sha256 -days 3650 -nodes \
            -keyout proxy/ssl/moavi.key -out proxy/ssl/moavi.crt \
            -subj "/CN=$PUBLIC_HOST/O=MOAVI" -addext "subjectAltName=$san" >> "$LOG_FILE" 2>&1; then
            log_error "자체 서명 인증서를 만들지 못했습니다"
        fi
        log_success "자체 서명 인증서 생성 (RSA 3072, 10년)"
    fi
    chmod 600 proxy/ssl/moavi.key

    cat > proxy/nginx.conf << 'EOF'
# MOAVI HTTPS 프록시 (install-moavi.sh 가 생성 — 직접 수정하지 마세요)
map $http_upgrade $connection_upgrade { default upgrade; '' close; }

server {
    listen 80;
    server_name _;
    server_tokens off;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    http2 on;
    server_name _;

    ssl_certificate     /etc/nginx/ssl/moavi.crt;
    ssl_certificate_key /etc/nginx/ssl/moavi.key;
    # 국가용 3.1.2·8.1.1 — 키 교환 ECDHE(P-384·P-256), 암호 AES-GCM 만 (CBC·CHACHA20·CAMELLIA·ARIA·RSA 키 교환 없음)
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256;
    ssl_conf_command Ciphersuites TLS_AES_256_GCM_SHA384:TLS_AES_128_GCM_SHA256;
    ssl_ecdh_curve secp384r1:prime256v1;
    ssl_prefer_server_ciphers on;
    ssl_session_cache shared:SSL:10m;
    ssl_session_timeout 1d;
    ssl_session_tickets off;

    server_tokens off;
    add_header Strict-Transport-Security "max-age=31536000" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    client_max_body_size 0;                 # ISO·이미지 업로드
    large_client_header_buffers 4 32k;

    # 콘솔(noVNC)·쉘(xterm) 웹소켓
    location /api/internal/ws/ {
        proxy_pass http://frontend:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;
        proxy_buffering off;
    }

    location / {
        proxy_pass http://frontend:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-Host $host;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
        proxy_request_buffering off;
    }
}
EOF
    log_success "HTTPS 프록시 구성"
}

# .env 의 접속 주소 (관리자가 직접 바꾼 주소는 유지)
apply_access_env() {
    local cur
    cur=$(get_env NEXTAUTH_URL)
    if [ -z "$cur" ] || [ -n "$DOMAIN" ] || echo "$cur" | grep -qE '^https?://[^/]+:3000/?$|^https://[^/:]+/?$'; then
        set_env NEXTAUTH_URL "$PUBLIC_URL"
        set_env APP_URL "$PUBLIC_URL"
    else
        PUBLIC_URL="$cur"
    fi
    set_env MOAVI_HTTPS "$HTTPS"
    set_env MOAVI_PUBLIC_HOST "$PUBLIC_HOST"
}

setup_moavi() {
    step 4 "MOAVI 구성"

    mkdir -p "$INSTALL_DIR"
    cd "$INSTALL_DIR"
    resolve_access
    write_compose

    APP_SECRET=$(openssl rand -hex 32)
    NEXTAUTH_SECRET=$(openssl rand -hex 32)
    ORCHESTRATOR_API_KEY=$(openssl rand -hex 32)
    POSTGRES_PASSWORD=$(openssl rand -hex 24)

    HOST_IP=$(hostname -I | awk '{print $1}' | head -1)   # 방화벽 로그 전달기: 노드가 로그를 보낼 이 서버 주소
    SERVER_IP=${HOST_IP:-localhost}

    cat > "$INSTALL_DIR/.env" << EOF
# MOAVI ($EDITION)
# 생성: $(date -Iseconds)

# 판: enterprise | community (표시용 — 모든 판에 엔진이 들어가고, 기능은 엔진의 라이선스 판정으로 정해짐)
MOAVI_EDITION=$EDITION

COMPOSE_FILE=docker-compose.yml:docker-compose.moavi.yml

# 버전 (frontend·engine·weasyprint 가 같은 MOAVI 버전)
MOAVI_REGISTRY=$MOAVI_REGISTRY
MOAVI_VERSION=$MOAVI_VERSION

# 격리망(인터넷 없음) 설치면 true — 버전 확인·카탈로그 갱신을 하지 않음
PROXCENTER_OFFLINE=$([ "$OFFLINE" = "true" ] && echo true)

# 보안 키
APP_SECRET=$APP_SECRET
NEXTAUTH_SECRET=$NEXTAUTH_SECRET
NEXTAUTH_URL=http://$SERVER_IP:3000

# 라이선스 (기록용 — 활성화는 설치 후 화면의 설정 > 라이선스)
LICENSE_KEY=${LICENSE_KEY:-}

$([ "$ENGINE_MODE" = "token" ] && printf '# (예전 방식) MOAVI 설치 토큰 — 엔진 이미지 받기, 업그레이드 때 사용\nMOAVI_GHCR_TOKEN=%s\n' "$MOAVI_TOKEN")

# 엔진 (moavi-engine — 화면과 엔진이 같은 API 키를 씀). Community(엔진 없이)는 비움 → 화면이 Community 로 동작
ORCHESTRATOR_URL=$([ "$ENGINE_MODE" = "none" ] || echo "http://engine:8080")
ORCHESTRATOR_API_KEY=$ORCHESTRATOR_API_KEY
MOAVI_ENGINE=$([ "$ENGINE_MODE" = "none" ] && echo off || echo on)

# 방화벽 로그 전달기: Proxmox 노드가 로그를 보낼 이 서버 주소 (서버 주소가 바뀌면 고침)
MOAVI_HOST_IPS=$HOST_IP

# 데이터베이스·데이터 볼륨
POSTGRES_USER=moavi
POSTGRES_DB=moavi
POSTGRES_PASSWORD=$POSTGRES_PASSWORD
APP_DATA_VOLUME=moavi_data
EOF
    # (예전 orchestrator 용 config/orchestrator.yaml 은 더 만들지 않음 — 엔진은 설정 파일 없이 환경변수만 씀)

    chmod 600 "$INSTALL_DIR/.env"
    apply_access_env
    setup_https
    log_success "보안 키 생성 및 설정 저장"
}

upgrade_moavi() {
    step 4 "구성 갱신 (업그레이드)"
    cd "$INSTALL_DIR"
    cp -p .env ".env.bak.$(date +%Y%m%d-%H%M%S)"
    # 백업은 최근 5개만 유지
    ls -1t .env.bak.* 2>/dev/null | tail -n +6 | xargs -r rm -f
    ls -1t docker-compose.yml.bak.* 2>/dev/null | tail -n +6 | xargs -r rm -f
    # 판은 표시용 (모든 판에 엔진이 들어가고 기능은 라이선스로 정해짐) — 번들의 판으로 기록만 함
    resolve_access
    write_compose

    set_env MOAVI_EDITION "$EDITION"
    if [ "$HA_MODE" = "true" ]; then
        set_env COMPOSE_FILE "docker-compose.yml:docker-compose.moavi.yml:docker-compose.ha.yml"
    else
        set_env COMPOSE_FILE "docker-compose.yml:docker-compose.moavi.yml"
    fi
    set_env MOAVI_REGISTRY "$MOAVI_REGISTRY"
    set_env MOAVI_VERSION "$MOAVI_VERSION"
    # 예전 orchestrator 의 기반 버전 태그(VERSION) — 엔진은 MOAVI_VERSION 을 따르므로 지움
    sed -i -e '/^VERSION=/d' -e 's/^# 버전 (MOAVI_VERSION 과 VERSION 은 함께 올립니다)$/# 버전 (frontend·engine·weasyprint 가 같은 MOAVI 버전)/' .env
    # (예전 방식) 설치 토큰 — 토큰으로 받을 때만 저장. 포털 방식은 엔진을 받은 뒤 지움 (forget_registry_token)
    [ "$ENGINE_MODE" != "token" ] || [ -z "$MOAVI_TOKEN" ] || set_env MOAVI_GHCR_TOKEN "$MOAVI_TOKEN"
    [ -z "$LICENSE_KEY" ] || set_env LICENSE_KEY "$LICENSE_KEY"
    # 격리망 번들로 업그레이드하면 격리망 표시 (인터넷 업그레이드는 기존 값 유지)
    [ "$OFFLINE" != "true" ] || set_env PROXCENTER_OFFLINE true

    # 구버전 설치에 없던 필수 값 보충
    grep -q '^POSTGRES_PASSWORD=' .env || set_env POSTGRES_PASSWORD "$(openssl rand -hex 24)"
    if { ! grep -q '^ORCHESTRATOR_API_KEY=' .env && ! grep -q '^ORCHESTRATOR_API_KEY_SEALED=.' .env; } || grep -q '^ORCHESTRATOR_API_KEY=your-orchestrator-api-key-change-me' .env; then
        set_env ORCHESTRATOR_API_KEY "$(openssl rand -hex 32)"
    fi
    # orchestrator → moavi-engine: 화면이 부르는 주소 (예전 값 http://orchestrator:8080 을 바꿈)
    if [ "$ENGINE_MODE" = "none" ]; then
        set_env ORCHESTRATOR_URL ""
        set_env MOAVI_ENGINE off
    else
        set_env ORCHESTRATOR_URL "http://engine:8080"
        set_env MOAVI_ENGINE on
    fi
    # 방화벽 로그 전달기 받는 주소: 없으면 이 서버의 첫 번째 IP (관리자가 넣은 값은 유지)
    if [ -z "$(get_env MOAVI_HOST_IPS)" ]; then
        local host_ip
        host_ip=$(hostname -I | awk '{print $1}' | head -1)
        [ -z "$host_ip" ] || set_env MOAVI_HOST_IPS "$host_ip"
    fi
    apply_access_env
    chmod 600 .env
    setup_https
    log_success "MOAVI $MOAVI_VERSION 로 설정"
}

# ============================================
# 키 관리 (국가용 3.2.1·8.3.1): 최종 키(KEK)를 만들고 .env 의 내부 비밀값을 KEK 로 봉인
#  KEK: $INSTALL_DIR/keys/kek (난수 32바이트, root:1990 0440 — 컨테이너는 그룹 1990 으로 /run/moavi/kek 를 읽기만)
#       .env·DB 백업과 따로 보관해야 함 (둘 다 있어야 비밀값이 풀림)
#  .env: APP_SECRET·NEXTAUTH_SECRET·ORCHESTRATOR_API_KEY 평문 → …_SEALED, 데이터 키(DEK) MOAVI_DEK_SEALED 새로 만듦
#  기존 DB 의 비밀값은 화면이 시작할 때 DEK 로 다시 암호화 (감사 로그 'key_reencrypted')
#  평문이 남은 .env 백업(.env.bak.*·.env.before-ha)은 덮어써 지움
# ============================================
KEYS_DIR="$INSTALL_DIR/keys"
KEYS_GID=1990
keytool() {
    docker compose run --rm --no-deps -T --entrypoint "" frontend node scripts/moavi-keytool.mjs "$@" 2>> "$LOG_FILE"
}

wipe_file() { shred -u -n 3 "$1" 2>/dev/null || rm -f "$1"; }

seal_secrets() {
    cd "$INSTALL_DIR"
    if ! docker compose run --rm --no-deps -T --entrypoint "" frontend test -f scripts/moavi-keytool.mjs >> "$LOG_FILE" 2>&1; then
        log_warning "이 버전의 화면 이미지에는 키 봉인 도구가 없어 내부 비밀값을 봉인하지 않았습니다"
        return 0
    fi
    install -d -m 0750 -o root -g "$KEYS_GID" "$KEYS_DIR"
    local sealed_any=false n v sealed
    for n in APP_SECRET_SEALED NEXTAUTH_SECRET_SEALED ORCHESTRATOR_API_KEY_SEALED MOAVI_DEK_SEALED; do
        [ -z "$(get_env "$n")" ] || sealed_any=true
    done
    if [ ! -s "$KEYS_DIR/kek" ]; then
        # 봉인 값이 이미 있는데 KEK 가 없으면 새로 만들면 안 됨 — 그 값들을 영영 못 풂
        [ "$sealed_any" != "true" ] || log_error "최종 키(KEK) $KEYS_DIR/kek 가 없습니다 — 따로 보관한 KEK 파일을 그 자리에 되살린 뒤 다시 실행하세요"
        (umask 0337 && openssl rand -hex 32 > "$KEYS_DIR/kek.new") || log_error "최종 키(KEK)를 만들지 못했습니다"
        mv "$KEYS_DIR/kek.new" "$KEYS_DIR/kek"
        log_success "최종 키(KEK) 생성: $KEYS_DIR/kek"
    fi
    chown root:"$KEYS_GID" "$KEYS_DIR/kek" && chmod 0440 "$KEYS_DIR/kek"

    for n in APP_SECRET NEXTAUTH_SECRET ORCHESTRATOR_API_KEY; do
        v=$(get_env "$n")
        if [ -n "$v" ] && [ -z "$(get_env "${n}_SEALED")" ]; then
            sealed=$(printf '%s' "$v" | keytool seal "$n") && [ -n "$sealed" ] \
                || log_error "$n 를 봉인하지 못했습니다 (로그: $LOG_FILE)"
            set_env "${n}_SEALED" "$sealed"
        fi
        # 봉인 값이 있으면 평문 줄은 지움 (빈 값 줄 포함)
        [ -z "$(get_env "${n}_SEALED")" ] || sed -i "/^$n=/d" .env
    done
    v=""
    if [ -z "$(get_env MOAVI_DEK_SEALED)" ]; then
        sealed=$(keytool new-dek) && [ -n "$sealed" ] || log_error "데이터 키(DEK)를 만들지 못했습니다 (로그: $LOG_FILE)"
        set_env MOAVI_DEK_SEALED "$sealed"
        log_info "데이터 키(DEK)를 만들었습니다 — 기존 비밀값은 화면이 시작할 때 새 키로 다시 암호화합니다"
    fi
    sed -i 's/^# 보안 키$/# 보안 키 — 최종 키(KEK, keys\/kek)로 봉인한 값 (국가용 8.3.1)/' .env
    chmod 600 .env
    keytool check > /dev/null || log_error "봉인 값을 최종 키(KEK)로 풀지 못했습니다 — $KEYS_DIR/kek 가 이 설치의 것인지 확인하세요 (로그: $LOG_FILE)"

    # 평문 비밀값이 남은 예전 백업은 지움 (국가용 2.4.2·8.4.1)
    local f removed=0
    for f in .env.bak.* .env.before-ha; do
        [ -f "$f" ] || continue
        if grep -qE '^(APP_SECRET|NEXTAUTH_SECRET|ORCHESTRATOR_API_KEY)=.' "$f"; then
            wipe_file "$f"
            removed=$((removed + 1))
        fi
    done
    [ "$removed" -eq 0 ] || log_info "평문 비밀값이 든 .env 백업 ${removed}개를 지웠습니다"
    # 업그레이드: 봉인한 뒤의 .env 를 백업 (되돌릴 때 이것을 씀)
    [ "$UPGRADE_MODE" != "true" ] || cp -p .env ".env.bak.$(date +%Y%m%d-%H%M%S)-sealed"
    log_success "내부 비밀값 봉인 (KEK: $KEYS_DIR/kek — .env·DB 백업과 따로 보관하세요)"
}

# ============================================
# 5. 이미지 받기 & 초기화
# ============================================
pull_and_init() {
    step 5 "이미지 받기 및 초기화"
    cd "$INSTALL_DIR"

    if [ "$OFFLINE" = "true" ]; then
        load_images_offline
        verify_image_ids
        init_volumes
        return 0
    fi

    # 포털 방식: 엔진은 포털에서 받아 docker load, 나머지(공개 이미지)만 레지스트리에서
    #   포털이 응답하지 않으면 예전 설치 토큰이 남아 있을 때만 그 토큰으로 대신 받음
    local services=""
    if [ "$ENGINE_MODE" = "code" ] || [ "$ENGINE_MODE" = "license" ]; then
        if fetch_engine_from_portal; then
            services=$(docker compose config --services 2>/dev/null | grep -vx engine | tr '\n' ' ')
            [ -n "$services" ] || log_error "compose 구성을 읽지 못했습니다 (로그: $LOG_FILE)"
        else
            log_warning "MOAVI 포털에서 엔진을 받지 못해 예전 설치 토큰으로 받습니다"
            ENGINE_MODE=token
            MOAVI_TOKEN="$STORED_TOKEN"
            authenticate_registry
        fi
    fi

    # 이미지를 MOAVI 레지스트리(moavi-ui·moavi-pdf·moavi-pure-mcp 공개, 토큰 방식이면 moavi-engine 도)와 공개 레지스트리(postgres·nginx)에서 받음
    log_info "이미지 받는 중 (몇 분 걸릴 수 있습니다)..."
    # 일시적 오류(네트워크 끊김, 같은 서버의 이미지 정리와 겹친 압축 해제 실패 등)는 한 번 다시 시도
    # shellcheck disable=SC2086  # services 는 서비스 이름 목록 (비면 전체)
    # 국가용 5.1.1: 태그가 아니라 서명된 릴리스 목록의 digest 로 받음
    if ! pull_signed_images; then
        log_warning "이미지 받기 실패 — 10초 후 다시 시도합니다"
        sleep 10
        if ! pull_signed_images; then
            local reason
            reason=$(tail -n 20 "$LOG_FILE" | grep -iE 'error|denied|unauthorized|not found|unknown|failed|no space' | tail -n 2 | cut -c1-240)
            [ -z "$reason" ] || echo "$reason" | sed 's/^/    | /'
            if echo "$reason" | grep -qiE 'denied|unauthorized'; then
                # 토큰 방식: 엔진 이미지는 설치 토큰으로만 받음 — 토큰 만료·권한 없음
                log_error "MOAVI 이미지를 받을 권한이 없습니다 — 설치 토큰이 만료되었을 수 있습니다 (담당자에게 설치 코드를 받아 --code <설치 코드> 로 다시 실행)"
            elif echo "$reason" | grep -qiE 'manifest unknown|not found'; then
                log_error "MOAVI $MOAVI_VERSION 이미지가 레지스트리에 없습니다 — 버전(--version)을 확인하세요"
            elif echo "$reason" | grep -qiE 'no space'; then
                log_error "디스크 공간이 부족합니다 — df -h / 확인 후 docker image prune -a 로 정리하세요"
            fi
            log_error "이미지를 내려받지 못했습니다 — 네트워크·프록시를 확인하세요 (프록시 환경은 sudo -E 로 실행, 로그: $LOG_FILE)"
        fi
    fi
    log_success "이미지 받기 완료"
    verify_image_ids
    [ "$ENGINE_MODE" = "token" ] || forget_registry_token
    init_volumes
}

# compose 가 쓰는 볼륨(이름은 .env 기준)을 만들고 화면 데이터 폴더 권한을 맞춤
init_volumes() {
    local vol
    for vol in $(docker compose config 2>/dev/null | sed -n '/^volumes:/,/^[a-z]/ s/^    name: //p'); do
        docker volume create "$vol" > /dev/null 2>&1 || true
    done
    docker compose run --rm --no-deps --user root --entrypoint "" frontend \
        sh -c "mkdir -p /app/data && chown -R 1001:1001 /app/data" >> "$LOG_FILE" 2>&1 \
        || log_error "볼륨을 초기화하지 못했습니다 (로그: $LOG_FILE)"
    log_success "볼륨 초기화 완료"
}

# 격리망: 번들의 이미지 파일을 불러오고, compose 가 쓰는 이미지가 모두 있는지 확인
load_images_offline() {
    log_info "이미지 불러오는 중 (몇 분 걸릴 수 있습니다)..."
    (docker load -i "$OFFLINE_DIR/images.tar.gz" >> "$LOG_FILE" 2>&1) &
    local pid=$!
    spinner $pid "이미지 불러오는 중..."
    wait $pid || log_error "이미지를 불러오지 못했습니다 (디스크 여유 공간 확인, 로그: $LOG_FILE)"

    local missing="" img
    for img in $(docker compose config --images 2>/dev/null); do
        docker image inspect "$img" > /dev/null 2>&1 || missing="$missing $img"
    done
    [ -z "$missing" ] || log_error "번들에 없는 이미지가 있습니다:$missing — 같은 버전으로 번들을 다시 만드세요"
    log_success "이미지 불러오기 완료 ($(echo "$BUNDLE_IMAGES" | wc -w)개)"
}

# ============================================
# 6. 기동
# ============================================
# 이미지가 바뀐 서비스는 컨테이너를 반드시 새로 만듦 (보안기능 확인서 9.2.1)
#  compose 는 의존 서비스(postgres 등)나 이름만 다시 붙인 이미지를 그대로 두는 경우가 있어, 업그레이드 뒤에도
#  옛 이미지로 도는 컨테이너가 남았음 → 서비스마다 '쓰는 이미지 ID' 와 '그 이름의 이미지 ID' 를 비교해 다르면 다시 만듦
recreate_stale_containers() {
    local svc cid img want got stale="" svcs=${1:-}
    [ -n "$svcs" ] || svcs=$(docker compose config --services 2>/dev/null)
    for svc in $svcs; do
        cid=$(docker compose ps -a -q "$svc" 2>/dev/null | head -1)
        [ -n "$cid" ] || continue
        img=$(docker inspect -f '{{.Config.Image}}' "$cid" 2>/dev/null) || continue
        want=$(docker image inspect -f '{{.Id}}' "$img" 2>/dev/null) || continue
        got=$(docker inspect -f '{{.Image}}' "$cid" 2>/dev/null)
        [ "$got" = "$want" ] || stale="$stale $svc"
    done
    [ -n "$stale" ] || return 0
    log_info "새 이미지로 다시 만듦:$stale"
    # shellcheck disable=SC2086  # stale 은 서비스 이름 목록
    docker compose up -d --no-deps --force-recreate --pull never $stale >> "$LOG_FILE" 2>&1 \
        || log_error "컨테이너를 새 이미지로 다시 만들지 못했습니다 (로그: $LOG_FILE)"
}

start_and_wait() {
    step 6 "MOAVI 기동"
    cd "$INSTALL_DIR"
    # 이미지는 서명 확인을 마친 것만 씀 — 기동할 때 레지스트리에서 다시 받지 않음 (국가용 5.1.1)
    local pull_opt="--pull never"
    # 업그레이드: 예전 orchestrator 컨테이너는 moavi-engine 으로 바뀜 — 같은 포트(6343/udp·6344)를 쓰므로 먼저 지움
    #   (--remove-orphans 로도 지워지지만 순서를 확실히). orchestrator_data 볼륨은 유지 (frontend 가 읽기 전용으로 씀)
    if docker ps -a --format '{{.Names}}' | grep -qx moavi-orchestrator; then
        docker rm -f moavi-orchestrator >> "$LOG_FILE" 2>&1 || true
        log_info "예전 orchestrator 컨테이너를 지웠습니다 (moavi-engine 으로 바뀜, 데이터 볼륨 유지)"
    fi
    if [ "$HA_STANDBY" = "true" ]; then
        # 이중화 대기 서버: DB 만 (복제로만 바뀌므로 원복 때도 DB 는 건드리지 않음). 화면·엔진은 멈춘 채로 둠
        docker compose up -d --remove-orphans $pull_opt postgres >> "$LOG_FILE" 2>&1 || log_error "DB 기동 실패 (로그: $LOG_FILE)"
        recreate_stale_containers postgres
        wait_postgres || log_error "DB 가 응답하지 않습니다 (로그: $LOG_FILE)"
        log_success "대기 서버 DB 기동 — 복제를 이어 받습니다 (화면·엔진은 이 서버가 주인이 될 때 켜짐)"
        return 0
    fi
    [ "$UPGRADE_MODE" != "true" ] || UPG_STAGE=started   # 여기부터는 새 버전이 DB 를 바꿀 수 있음 → 원복 때 DB 도
    if ! docker compose up -d --remove-orphans $pull_opt >> "$LOG_FILE" 2>&1; then
        # 느린 서버에서 frontend 가 정상 판정을 받기 전에 기다리던 proxy·engine 기동이 실패할 수 있음
        #   → frontend 가 떠 있으면 정상이 될 때까지(최대 5분) 기다렸다가 한 번 더 올림
        docker ps --format '{{.Names}}' | grep -qx moavi-frontend || log_error "컨테이너 기동 실패 (로그: $LOG_FILE)"
        log_warning "frontend 준비가 늦어 다시 기동합니다 (첫 설치 DB 초기화)..."
        for _ in $(seq 150); do
            [ "$(docker inspect --format='{{.State.Health.Status}}' moavi-frontend 2>/dev/null)" = "healthy" ] && break
            sleep 2
        done
        docker compose up -d --remove-orphans $pull_opt >> "$LOG_FILE" 2>&1 || log_error "컨테이너 기동 실패 (로그: $LOG_FILE)"
    fi
    recreate_stale_containers
    log_success "컨테이너 기동"

    # 첫 기동은 DB 초기화로 몇 분 걸릴 수 있음 (느린 서버·격리망) → 각 단계 최대 5분 기다림
    log_info "서비스 준비를 기다리는 중... (첫 설치는 DB 초기화로 몇 분 걸릴 수 있습니다)"
    (
        for _ in $(seq 150); do
            curl -s -f http://localhost:3000/api/health > /dev/null 2>&1 && exit 0
            sleep 2
        done
        exit 1
    ) &
    local wait_pid=$!
    spinner $wait_pid "frontend 기동 중..."
    wait $wait_pid || log_error "frontend가 5분 안에 기동하지 않았습니다. 확인: cd $INSTALL_DIR && docker compose logs frontend"
    # 엔진·프록시는 'frontend 정상'을 조건으로 켜짐 — 새 이미지의 frontend 가 늦게 준비되면 docker compose 가
    #  "not started: condition service_healthy ... not met" 만 남기고 오류 없이 넘어갈 수 있음 (153, 2026-12-23)
    #  → frontend 가 준비된 지금 한 번 더 올려 빠진 컨테이너를 켬 (이미 떠 있는 것은 그대로)
    docker compose up -d $pull_opt >> "$LOG_FILE" 2>&1 || log_error "컨테이너 기동 실패 (로그: $LOG_FILE)"

    # 엔진은 Community(엔진 없이) 말고는 모든 판에 있음 (라이선스 판정·유료 기능)
    if [ "$ENGINE_MODE" = "none" ]; then
        docker rm -f moavi-engine >> "$LOG_FILE" 2>&1 || true
    else
    (
        for _ in $(seq 150); do
            [ "$(docker inspect --format='{{.State.Health.Status}}' moavi-engine 2>/dev/null)" = "healthy" ] && exit 0
            sleep 2
        done
        exit 1
    ) &
    wait_pid=$!
    spinner $wait_pid "engine 기동 중..."
    wait $wait_pid || log_error "engine이 5분 안에 기동하지 않았습니다. 확인: cd $INSTALL_DIR && docker compose logs engine"
    fi

    if [ "$HTTPS" = "true" ]; then
        # nginx 는 시작할 때 찾은 frontend 주소를 계속 씀 → frontend 가 새로 만들어져 내부 주소가 바뀌면 502
        #   (예: 새 컨테이너가 추가돼 주소가 다시 배정될 때) → 업그레이드마다 프록시를 다시 시작해 새 주소를 찾게 함
        docker compose restart proxy >> "$LOG_FILE" 2>&1 || true
        (
            for _ in $(seq 30); do
                curl -sk -f https://localhost/api/health > /dev/null 2>&1 && exit 0
                sleep 2
            done
            exit 1
        ) &
        wait_pid=$!
        spinner $wait_pid "HTTPS 프록시 기동 중..."
        wait $wait_pid || log_error "HTTPS 프록시가 응답하지 않습니다. 확인: cd $INSTALL_DIR && docker compose logs proxy"
    fi

    log_success "모든 서비스 정상"
}

print_summary() {
    local duration=$(( $(date +%s) - START_TIME ))
    SERVER_IP=$(hostname -I | awk '{print $1}' | head -1)

    echo ""
    echo -e "${GREEN}${BOLD}  ┌─────────────────────────────────────────────┐${NC}"
    echo -e "${GREEN}${BOLD}  │        MOAVI 설치가 완료되었습니다          │${NC}"
    echo -e "${GREEN}${BOLD}  └─────────────────────────────────────────────┘${NC}"
    echo ""
    echo -e "    ${BOLD}접속 주소${NC}   ${CYAN}${PUBLIC_URL:-http://$SERVER_IP:3000}${NC}"
    echo -e "    ${BOLD}설치 위치${NC}   $INSTALL_DIR"
    echo -e "    ${BOLD}버전${NC}        MOAVI $([ "$EDITION" = "community" ] && echo "Community " || echo "Enterprise ")$MOAVI_VERSION"
    echo -e "    ${BOLD}소요 시간${NC}   $(format_duration $duration)"
    echo -e "    ${BOLD}설치 로그${NC}   $LOG_FILE"
    echo ""
    if [ -f "$KEYS_DIR/kek" ]; then
        echo -e "    ${YELLOW}${BOLD}!${NC} ${YELLOW}최종 키(KEK) $KEYS_DIR/kek 를 별도 매체에 따로 보관하세요${NC}"
        echo -e "      .env·DB 백업만으로는 저장된 비밀값을 풀 수 없습니다 — 서버를 다시 만들 때 이 파일이 있어야 합니다"
        echo -e "      ${DIM}sudo moavi-keys backup-kek <USB 등의 파일>   # 복사 · status 상태 · rotate-kek/rotate-dek 키 교체${NC}"
        echo ""
    fi

    if [ "$HTTPS" = "true" ] && [ -z "$CERT_FILE" ] && openssl x509 -in "$INSTALL_DIR/proxy/ssl/moavi.crt" -noout -subject 2>/dev/null | grep -q "O = MOAVI"; then
        echo -e "    ${YELLOW}${BOLD}!${NC} ${YELLOW}자체 서명 인증서 사용 중 — 브라우저에 보안 경고가 표시됩니다${NC}"
        echo -e "      기관 인증서로 교체: ${DIM}--upgrade --cert <인증서> --key <개인키>${NC}"
        echo ""
    fi

    # 라이선스는 엔진이 판정 (모든 판 같음) — 신규 설치 때만 안내
    if [ "$ENGINE_MODE" = "none" ]; then
        echo -e "    ${BOLD}Community (엔진 없이)${NC} — 무료 기능으로 동작합니다 (평가판·유료 기능·sFlow 수집 없음)"
        echo -e "      Standard·Enterprise 로: 설치 코드를 받아 ${BOLD}--upgrade --code <설치 코드>${NC} 로 엔진을 더한 뒤 설정 > 라이선스에서 활성화 (설정·데이터 유지)"
        echo -e "    ${DIM}구매 문의: sales@makussystems.co.kr${NC}"
        echo ""
    elif [ "$UPGRADE_MODE" != "true" ]; then
        echo -e "    ${YELLOW}${BOLD}!${NC} ${YELLOW}처음 30일은 평가판(모든 기능)이고, 그 뒤 라이선스가 없으면 커뮤니티 기능만 동작합니다${NC}"
        echo -e "      화면의 ${BOLD}설정 > 라이선스${NC}에서 MOAVI 라이선스를 활성화하세요"
        [ -z "$LICENSE_KEY" ] || echo -e "      ${DIM}--license 로 준 키는 .env 에 기록만 됩니다 — 화면에서 활성화하세요${NC}"
        [ "$EDITION" != "community" ] || echo -e "    ${DIM}Enterprise 문의: sales@makussystems.co.kr (라이선스 활성화만으로 전환, 설정·데이터 유지)${NC}"
        echo ""
    fi

    echo -e "    ${DIM}관리 (cd $INSTALL_DIR 후):${NC}"
    echo -e "      ${DIM}docker compose ps          # 상태${NC}"
    echo -e "      ${DIM}docker compose logs -f     # 로그${NC}"
    echo -e "      ${DIM}docker compose down        # 중지${NC}"
    echo -e "      ${DIM}sudo moavi-support         # 문제 분석용 지원 번들 (기술 지원에 보냄)${NC}"
    echo ""
    if [ "$OFFLINE" = "true" ]; then
        echo -e "    ${DIM}업그레이드: 새 번들을 반입한 뒤 sudo bash install-moavi.sh --offline <새 번들> --upgrade${NC}"
    else
        echo -e "    ${DIM}업그레이드: sudo bash install-moavi.sh --upgrade --version <MOAVI 버전>${NC}"
    fi
    echo ""
    echo -e "    ${DIM}기술 지원: support@makussystems.co.kr${NC}"
    echo ""
}

# ============================================
# 지원 번들 명령 (sudo moavi-support) — 문제 분석용 서버 정보를 한 파일로 (비밀값 가림)
#   컨테이너 로그·상태·자원, 서버 OS·디스크·메모리·포트, 설치 구성(.env·compose — 비밀값 가림), 프록시 설정, 설치 로그
#   웹 화면의 '설정 > 지원 번들' 과 짝 (화면은 앱 내부 정보, 이것은 서버·컨테이너 정보)
# ============================================
install_support_tool() {
    cat > /usr/local/bin/moavi-support <<'SUPPORT_EOF'
#!/usr/bin/env bash
# MOAVI 지원 번들 (서버) — sudo moavi-support [--since 시각] [--until 시각] [--days 일수] [--tail 줄수|all]
#   기간을 주면 컨테이너 로그·Docker·커널 로그를 그 기간만 (최대 7일). 시각 예: "2026-10-08 09:00", "2026-10-08T09:00:00+09:00"
#   기간이 없으면 컨테이너마다 최근 3000줄
#   결과: /var/tmp/moavi-support-<서버>-<시각>.tar.gz  → support@makussystems.co.kr
#   비밀번호·토큰·키 값은 가림. 보내기 전에 tar -tzf 로 목록, tar -xzf 로 내용을 확인할 수 있음
set -u
DIR="/opt/moavi"
TAIL=""
SINCE=""
UNTIL=""
DAYS=""
MAX_RANGE=604800   # 7일
usage() { echo "사용법: sudo moavi-support [--since \"YYYY-MM-DD HH:MM\"] [--until \"YYYY-MM-DD HH:MM\"] [--days 1~7] [--tail 줄수|all]"; }
while [ $# -gt 0 ]; do
    case "$1" in
        --tail)  TAIL="${2:-}"; shift 2 ;;
        --since) SINCE="${2:-}"; shift 2 ;;
        --until) UNTIL="${2:-}"; shift 2 ;;
        --days)  DAYS="${2:-}"; shift 2 ;;
        -h|--help) usage; exit 0 ;;
        *) echo "알 수 없는 옵션: $1"; usage; exit 1 ;;
    esac
done
[ "$(id -u)" = "0" ] || { echo "root 권한이 필요합니다: sudo moavi-support"; exit 1; }
S_EPOCH=""; U_EPOCH=""
if [ -n "$SINCE$UNTIL$DAYS" ]; then
    U_EPOCH="$(date +%s)"
    if [ -n "$UNTIL" ]; then U_EPOCH="$(date -d "$UNTIL" +%s 2>/dev/null)" || { echo "--until 시각을 읽지 못했습니다: $UNTIL"; exit 1; }; fi
    if [ -n "$SINCE" ]; then
        S_EPOCH="$(date -d "$SINCE" +%s 2>/dev/null)" || { echo "--since 시각을 읽지 못했습니다: $SINCE"; exit 1; }
    elif [ -n "$DAYS" ]; then
        case "$DAYS" in *[!0-9]*|"") echo "--days 는 1~7 숫자"; exit 1 ;; esac
        S_EPOCH=$(( U_EPOCH - DAYS * 86400 ))
    else
        S_EPOCH=$(( U_EPOCH - 86400 ))
    fi
    [ "$S_EPOCH" -lt "$U_EPOCH" ] || { echo "시작 시각이 끝 시각보다 늦습니다"; exit 1; }
    if [ $(( U_EPOCH - S_EPOCH )) -gt "$MAX_RANGE" ]; then
        S_EPOCH=$(( U_EPOCH - MAX_RANGE ))
        echo "기간은 최대 7일입니다 — $(date -d "@$S_EPOCH" '+%F %T') 부터로 줄였습니다"
    fi
    echo "수집 기간: $(date -d "@$S_EPOCH" '+%F %T %Z') ~ $(date -d "@$U_EPOCH" '+%F %T %Z')"
    [ -n "$TAIL" ] || TAIL="all"
fi
[ -n "$TAIL" ] || TAIL=3000
LOGOPT=(--timestamps --tail "$TAIL")
[ -n "$S_EPOCH" ] && LOGOPT+=(--since "$S_EPOCH" --until "$U_EPOCH")
STAMP="$(date +%Y%m%d-%H%M%S)"
NAME="moavi-support-$(hostname -s)-$STAMP"
OUT="/var/tmp/$NAME"
mkdir -p "$OUT/logs" "$OUT/inspect"
chmod 700 "$OUT"

# 비밀값 가리기: KEY=값 / KEY: 값 (비밀번호·토큰·키·비밀), URL 자격 증명, Bearer·PVE 토큰
red() {
    sed -E \
        -e 's/(([A-Za-z0-9_]*(PASSWORD|PASSWD|SSHPASS|SECRET|TOKEN|_KEY|APIKEY|PRIVATE)[A-Za-z0-9_]*)[[:space:]]*[=:][[:space:]]*)\x27[^\x27]*\x27/\1***/Ig' \
        -e 's/(([A-Za-z0-9_]*(PASSWORD|PASSWD|SSHPASS|SECRET|TOKEN|_KEY|APIKEY|PRIVATE)[A-Za-z0-9_]*)[[:space:]]*[=:][[:space:]]*)"[^"]*"/\1***/Ig' \
        -e 's/(([A-Za-z0-9_]*(PASSWORD|PASSWD|SSHPASS|SECRET|TOKEN|_KEY|APIKEY|PRIVATE)[A-Za-z0-9_]*)[[:space:]]*[=:][[:space:]]*)[^[:space:]",]+/\1***/Ig' \
        -e 's/(sshpass[[:space:]]+-p[[:space:]]*)[^[:space:]]+/\1***/Ig' \
        -e 's#([a-z][a-z0-9+.-]*://)[^/:@[:space:]]+:[^/@[:space:]]+@#\1***:***@#Ig' \
        -e 's/(Bearer[[:space:]]+)[A-Za-z0-9._~+\/=-]+/\1***/Ig' \
        -e 's/((PVE|PBS)APIToken=)[^[:space:]",]+/\1***/Ig'
}
run() { echo "\$ $*"; "$@" 2>&1; echo; }

echo "MOAVI 지원 번들을 만드는 중… (1~2분)"
{
    echo "MOAVI 지원 번들 (서버) — $(date -Iseconds)"
    run hostname -f
    run cat /etc/os-release
    run uname -a
    run uptime
    run nproc
    run free -h
    run df -h
    run df -i
    run timedatectl
    run ip -brief address
    run ip route
    run cat /etc/resolv.conf
} > "$OUT/system.txt" 2>&1

{
    run docker version
    run docker info
    run docker compose version
    run docker system df
    run docker images
    run docker network ls
    run docker volume ls
} 2>&1 | red > "$OUT/docker.txt"

if cd "$DIR" 2>/dev/null; then
    { run docker compose ps -a; } > "$OUT/compose-ps.txt" 2>&1
    docker compose config 2>&1 | red > "$OUT/compose-config.yml"
    [ -f .env ] && red < .env > "$OUT/env-masked.txt"
    ls -la "$DIR" > "$OUT/install-dir.txt" 2>&1
    [ -f proxy/nginx.conf ] && cp proxy/nginx.conf "$OUT/proxy-nginx.conf"
    [ -f proxy/ssl/moavi.crt ] && openssl x509 -in proxy/ssl/moavi.crt -noout -subject -issuer -dates -ext subjectAltName > "$OUT/proxy-cert.txt" 2>&1
fi

docker stats --no-stream > "$OUT/docker-stats.txt" 2>&1
for c in $(docker ps -a --format '{{.Names}}' | grep -E '^moavi-|^proxcenter' ); do
    docker logs "${LOGOPT[@]}" "$c" 2>&1 | red > "$OUT/logs/$c.log"
    docker inspect "$c" 2>&1 | red > "$OUT/inspect/$c.json"
    docker inspect -f '{{.Name}} status={{.State.Status}} restarts={{.RestartCount}} started={{.State.StartedAt}} exit={{.State.ExitCode}} health={{if .State.Health}}{{.State.Health.Status}}{{end}}' "$c" >> "$OUT/containers.txt" 2>&1
done

{
    run ss -tlnup
    echo "\$ 웹 응답 (https://127.0.0.1)"
    curl -sk -o /dev/null -w "HTTP %{http_code} %{time_total}s\n" --max-time 15 https://127.0.0.1/ 2>&1
    echo "\$ 웹 응답 (http://127.0.0.1:3000)"
    curl -s -o /dev/null -w "HTTP %{http_code} %{time_total}s\n" --max-time 15 http://127.0.0.1:3000/ 2>&1
} > "$OUT/network.txt" 2>&1

[ -f /var/log/moavi-install.log ] && tail -n 1000 /var/log/moavi-install.log | red > "$OUT/install.log"
if [ -n "$S_EPOCH" ]; then
    echo "since=$(date -d "@$S_EPOCH" -Iseconds) until=$(date -d "@$U_EPOCH" -Iseconds)" > "$OUT/range.txt"
    journalctl -u docker --since "@$S_EPOCH" --until "@$U_EPOCH" --no-pager 2>/dev/null | tail -n 20000 > "$OUT/docker-daemon.log"
    # 커널 로그: 기간 지정 시 저널에서 (dmesg 는 재부팅하면 지워짐)
    journalctl -k --since "@$S_EPOCH" --until "@$U_EPOCH" --no-pager -o short-iso 2>/dev/null | tail -n 20000 > "$OUT/dmesg.txt"
else
    journalctl -u docker --since "-2 days" --no-pager 2>/dev/null | tail -n 1000 > "$OUT/docker-daemon.log"
    dmesg -T 2>/dev/null | tail -n 300 > "$OUT/dmesg.txt"
fi

cat > "$OUT/README.txt" <<EOF
MOAVI 지원 번들 (서버) — $(date -Iseconds)
비밀번호·토큰·키 값은 '***' 로 가렸습니다. 보내기 전에 내용을 확인할 수 있습니다.
화면 쪽 정보(연결 진단·설정 등)는 웹 화면 '설정 > 지원 번들' 에서 따로 만듭니다.
보낼 곳: support@makussystems.co.kr
EOF

tar -czf "$OUT.tar.gz" -C /var/tmp "$NAME" && rm -rf "$OUT"
chmod 600 "$OUT.tar.gz"
echo
echo "완료: $OUT.tar.gz ($(du -h "$OUT.tar.gz" | cut -f1))"
echo "  내용 확인: tar -tzf $OUT.tar.gz"
echo "  보낼 곳  : support@makussystems.co.kr (문제가 생긴 시각과 증상을 함께)"
SUPPORT_EOF
    chmod 755 /usr/local/bin/moavi-support
    log_success "지원 번들 명령 설치: sudo moavi-support"
}

# 키 관리 명령 (국가용 8.3.1): sudo moavi-keys status | backup-kek | rotate-kek | rotate-dek
install_keys_tool() {
    local tmp
    tmp=$(mktemp)
    if [ "$OFFLINE" = "true" ]; then
        [ -f "$OFFLINE_DIR/moavi-keys" ] && cp "$OFFLINE_DIR/moavi-keys" "$tmp" || { rm -f "$tmp"; return 1; }
    elif ! curl -fsSL "$MOAVI_INSTALL_BASE/moavi-keys" -o "$tmp" 2>/dev/null; then
        rm -f "$tmp"; return 1
    fi
    bash -n "$tmp" 2>/dev/null || { rm -f "$tmp"; return 1; }
    release_file_ok moavi-keys "$tmp" || { rm -f "$tmp"; log_warning "moavi-keys 가 서명된 것과 달라 설치하지 않았습니다"; return 1; }
    install -m 0755 "$tmp" /usr/local/bin/moavi-keys && rm -f "$tmp"
    log_success "키 관리 명령 설치: sudo moavi-keys status"
}

# 관리 서버 이중화 도구 — 서명된 릴리스 목록의 해시와 같을 때만 /usr/local/sbin/moavi-ha 로 (국가용 3.1.1·5.1.1, 인터넷에서 따로 받지 않음)
install_ha_tool() {
    local tmp
    tmp=$(mktemp)
    if [ "$OFFLINE" = "true" ]; then
        [ -f "$OFFLINE_DIR/moavi-ha" ] && cp "$OFFLINE_DIR/moavi-ha" "$tmp" || { rm -f "$tmp"; return 1; }
    elif ! curl -fsSL "$MOAVI_INSTALL_BASE/ha/moavi-ha" -o "$tmp" 2>/dev/null; then
        rm -f "$tmp"; return 1
    fi
    bash -n "$tmp" 2>/dev/null || { rm -f "$tmp"; return 1; }
    release_file_ok moavi-ha "$tmp" || { rm -f "$tmp"; log_warning "moavi-ha 가 서명된 것과 달라 설치하지 않았습니다"; return 1; }
    install -m 0755 "$tmp" /usr/local/sbin/moavi-ha && rm -f "$tmp"
    # 화면(설정 > 플랫폼 > 관리 서버 이중화)에서 구성·해제할 수 있게 작업 타이머(5초) — 작업이 없으면 DB 만 확인하고 끝남
    /usr/local/sbin/moavi-ha install-agent > /dev/null 2>&1 || log_warning "이중화 작업 타이머(moavi-ha-agent)를 켜지 못했습니다 — 화면 구성 대신 셸 명령을 쓰세요"
    log_success "이중화 도구 설치: sudo moavi-ha status"
}

# ============================================
# 업데이트 파일 서명 확인 (국가용 5.1.1)
#  릴리스 목록(moavi-release.txt): 이미지마다 digest·이미지 ID, 설치 파일(설치 스크립트·compose·moavi-keys·moavi-ha) SHA-256
#  서명(moavi-release.sig): ECDSA P-256 + SHA-256, 서명 인증서(moavi-release.crt): MOAVI 릴리스 루트가 발급한 1년짜리 코드서명 인증서
#  확인 순서: 인증서(발급자·유효기간·코드서명 용도) → 서명 → 버전 → 설치 파일 해시 → 이미지(digest 로 받고 이미지 ID 대조)
#  하나라도 틀리면 설치·업그레이드를 멈춤 (바뀐 것 없음). 결과는 설치 로그와 감사 로그(update_verify)
#  루트 인증서: 처음 설치 때 $INSTALL_DIR/trust/ 에 두고, 그 뒤 업그레이드는 그 파일로 확인
#  온라인: GitHub 릴리스(v<버전>)의 서명 파일 / 격리망: 번들 안의 서명 파일
# ============================================
# MOAVI Release Root CA (ECDSA P-384, 2026-12-15 ~ 2036-12-12)
# SHA256 A0:8F:02:F0:42:AC:9E:7C:08:EB:A9:D3:6B:BF:1B:84:69:1C:2D:A5:56:32:09:AA:49:7B:F7:1C:CD:1C:DC:F2
MOAVI_RELEASE_ROOT_PEM='-----BEGIN CERTIFICATE-----
MIICDjCCAZSgAwIBAgIUGhw5t5JEglnAaIgHjmlUhlCrAzEwCgYIKoZIzj0EAwMw
RTELMAkGA1UEBhMCS1IxFjAUBgNVBAoMDU1BS1VTIFNZU1RFTVMxHjAcBgNVBAMM
FU1PQVZJIFJlbGVhc2UgUm9vdCBDQTAeFw0yNjEyMTUxOTMxNDFaFw0zNjEyMTIx
OTMxNDFaMEUxCzAJBgNVBAYTAktSMRYwFAYDVQQKDA1NQUtVUyBTWVNURU1TMR4w
HAYDVQQDDBVNT0FWSSBSZWxlYXNlIFJvb3QgQ0EwdjAQBgcqhkjOPQIBBgUrgQQA
IgNiAARnaCxi2aDMOK7d2Md+iWmVjisOcDZdWemRgN0UfIvGxUwqdRNFm88iW+rf
VpNQMuHoJOcC2HFwXyRBRENZ3IBKn0Q7bPUILHF85/5+VPC35R2PBT7lFHDr3m9O
yfY4CqSjRTBDMBIGA1UdEwEB/wQIMAYBAf8CAQAwDgYDVR0PAQH/BAQDAgEGMB0G
A1UdDgQWBBQ1qG7P0OTMzmMiu+WJpmh69RN5pzAKBggqhkjOPQQDAwNoADBlAjB0
RPiI8VOPfyihjw1WW5Wu22pn5Agc18nEFVGpfS2BKbw7D/UkyJ3t0s7hsC7Z/bUC
MQDw2TeaKSDeL5u/mt+9AlYtC+4R+CL3u4b2M2m0AdJ8j3PWRc6aoY6dfxPt51yM
uz4=
-----END CERTIFICATE-----'
RELEASE_TRUST_DIR="$INSTALL_DIR/trust"
REL_DIR=""
REL_INFO=""

release_fail() {
    if [ "$UPGRADE_MODE" = "true" ] && [ -f "$INSTALL_DIR/.env" ]; then
        (cd "$INSTALL_DIR" && audit_row update_verify failure "{\"version\":\"$(json_str "$MOAVI_VERSION")\",\"offline\":$OFFLINE}" "$1")
    fi
    log_error "$1 — 설치·업그레이드를 멈춥니다 (바뀐 것 없음)"
}

# 릴리스 목록의 파일 해시와 같은지: release_file_ok <이름> <경로>
release_file_ok() {
    local want
    want=$(awk -v n="$1" '$1=="file" && $2==n {print $3}' "$REL_DIR/moavi-release.txt")
    [ -n "$want" ] && [ "$(sha256sum "$2" | awk '{print $1}')" = "$want" ]
}

verify_release() {
    log_info "업데이트 파일 서명 확인 중..."
    REL_DIR=$(mktemp -d /var/tmp/moavi-release.XXXXXX)
    local f base
    if [ "$OFFLINE" = "true" ]; then
        for f in moavi-release.txt moavi-release.sig moavi-release.crt; do
            [ -f "$OFFLINE_DIR/$f" ] || release_fail "번들에 서명 파일($f)이 없습니다 — 서명된 MOAVI 번들만 설치할 수 있습니다"
            cp "$OFFLINE_DIR/$f" "$REL_DIR/"
        done
    else
        base="${MOAVI_RELEASE_BASE:-https://github.com/dskim1979/moavi-ui/releases/download/v$MOAVI_VERSION}"
        for f in moavi-release.txt moavi-release.sig moavi-release.crt; do
            curl -fsSL --connect-timeout 15 --retry 2 "$base/$f" -o "$REL_DIR/$f" 2>> "$LOG_FILE" \
                || release_fail "MOAVI $MOAVI_VERSION 의 서명 파일을 받지 못했습니다 ($base/$f)"
        done
    fi

    # 1) 루트 인증서: 이미 설치된 서버는 설치 때 둔 것, 처음이면 이 스크립트에 든 것
    local root="$REL_DIR/root.pem" crt="$REL_DIR/moavi-release.crt"
    if [ -s "$RELEASE_TRUST_DIR/moavi-release-root.pem" ]; then
        cp "$RELEASE_TRUST_DIR/moavi-release-root.pem" "$root"
    else
        printf '%s\n' "$MOAVI_RELEASE_ROOT_PEM" > "$root"
    fi
    grep -q 'BEGIN CERTIFICATE' "$root" || release_fail "릴리스 루트 인증서가 없습니다 (이 설치 스크립트로는 서명을 확인할 수 없음)"

    # 2) 서명 인증서: 루트가 발급했는지, 지금 유효기간 안인지, 코드서명 용도인지
    if ! openssl verify -x509_strict -purpose any -CAfile "$root" "$crt" >> "$LOG_FILE" 2>&1; then
        local why
        why=$(openssl verify -CAfile "$root" "$crt" 2>&1 | grep -oiE 'certificate has expired|certificate is not yet valid|unable to get local issuer certificate|certificate signature failure' | head -1)
        release_fail "서명 인증서를 확인하지 못했습니다 (${why:-발급자·유효기간})"
    fi
    openssl x509 -in "$crt" -noout -ext extendedKeyUsage 2>/dev/null | grep -q 'Code Signing' \
        || release_fail "서명 인증서가 코드서명 용도가 아닙니다"

    # 3) 서명
    openssl x509 -in "$crt" -noout -pubkey > "$REL_DIR/pub.pem" 2>> "$LOG_FILE" || release_fail "서명 인증서를 읽지 못했습니다"
    openssl dgst -sha256 -verify "$REL_DIR/pub.pem" -signature "$REL_DIR/moavi-release.sig" "$REL_DIR/moavi-release.txt" >> "$LOG_FILE" 2>&1 \
        || release_fail "릴리스 목록의 서명이 맞지 않습니다 — 파일이 바뀌었을 수 있습니다"

    # 4) 내용: 형식·버전
    [ "$(head -1 "$REL_DIR/moavi-release.txt")" = "MOAVI-RELEASE 1" ] || release_fail "릴리스 목록 형식이 아닙니다"
    [ "$(awk '$1=="version" {print $2}' "$REL_DIR/moavi-release.txt")" = "$MOAVI_VERSION" ] \
        || release_fail "릴리스 목록의 버전이 $MOAVI_VERSION 이 아닙니다"

    # 5) 격리망 번들: 설치 파일이 서명된 것과 같은지 (온라인은 compose·moavi-keys 를 받을 때 확인)
    if [ "$OFFLINE" = "true" ]; then
        for f in install-moavi.sh docker-compose.yml moavi-keys; do
            release_file_ok "$f" "$OFFLINE_DIR/$f" || release_fail "번들의 $f 가 서명된 것과 다릅니다"
        done
    fi

    local cn until
    cn=$(openssl x509 -in "$crt" -noout -subject -nameopt multiline 2>/dev/null | sed -n 's/^ *commonName *= *//p')
    until=$(openssl x509 -in "$crt" -noout -enddate | cut -d= -f2)
    REL_INFO="{\"version\":\"$(json_str "$MOAVI_VERSION")\",\"signer\":\"$(json_str "$cn")\",\"certNotAfter\":\"$(json_str "$until")\",\"offline\":$OFFLINE,\"created\":\"$(awk '$1=="created" {print $2}' "$REL_DIR/moavi-release.txt")\"}"
    echo "release verified: $cn (~ $until)" >> "$LOG_FILE"
    log_success "서명 확인: $cn (인증서 유효기간 ~ $until)"
}

# 온라인: 릴리스 목록의 digest 로 이미지를 받고 compose 이름을 붙임 (태그만 보고 받지 않음)
pull_signed_images() {
    local img key line repo digest src try ok
    for img in $(docker compose config --images 2>/dev/null); do
        key=${img##*/}
        case "$key" in moavi-engine:*) [ "$ENGINE_MODE" = "token" ] || continue ;; esac   # 포털에서 받거나(code·license) 없음(none)
        line=$(awk -v k="$key" '$1=="image" && $2==k {print $3, $4}' "$REL_DIR/moavi-release.txt")
        [ -n "$line" ] || release_fail "서명된 릴리스 목록에 없는 이미지입니다: $img"
        read -r repo digest <<< "$line"
        src="$repo"
        case "$repo" in ghcr.io/dskim1979/*) src="$MOAVI_REGISTRY/${repo##*/}" ;; esac
        ok=""
        for try in 1 2 3; do
            docker pull -q "$src@$digest" >> "$LOG_FILE" 2>&1 && { ok=1; break; }
            sleep $((try * 5))
        done
        [ -n "$ok" ] || return 1
        docker tag "$src@$digest" "$img"
    done
}

# 받은(또는 번들에서 불러온) 이미지가 서명된 이미지 ID 와 같은지
verify_image_ids() {
    local img key want got n=0
    for img in $(docker compose config --images 2>/dev/null); do
        key=${img##*/}
        if [ "$ENGINE_MODE" = "none" ] && [ "${key%%:*}" = moavi-engine ]; then continue; fi
        want=$(awk -v k="$key" '$1=="image" && $2==k {print $5}' "$REL_DIR/moavi-release.txt")
        [ -n "$want" ] || release_fail "서명된 릴리스 목록에 없는 이미지입니다: $img"
        got=$(docker image inspect -f '{{.Id}}' "$img" 2>/dev/null || true)
        # 포털에서 받은 엔진: 불러오기 전에 파일의 설정 digest 를 서명과 대조했음 (containerd 저장소는 불러온 ID 가 달라짐)
        if [ "${key%%:*}" = moavi-engine ] && [ -n "${ENGINE_VERIFIED_ID:-}" ] && [ "$got" = "$ENGINE_VERIFIED_ID" ]; then n=$((n + 1)); continue; fi
        # 보통 Docker 는 .Id 가 이미지 설정 digest(5번째 칸), containerd 저장소를 쓰는 Docker 는 받은 목록 digest(4번째 칸)
        [ -n "$got" ] && { [ "$got" = "$want" ] || [ "$got" = "$(awk -v k="$key" '$1=="image" && $2==k {print $4}' "$REL_DIR/moavi-release.txt")" ]; } \
            || release_fail "이미지가 서명된 것과 다릅니다: $img"
        n=$((n + 1))
    done
    REL_INFO="${REL_INFO%\}},\"images\":$n}"
    log_success "이미지 ${n}개가 서명된 것과 같음 (이미지 ID)"
}

# 처음 설치: 루트 인증서를 서버에 둠 (이후 업그레이드는 이것으로 확인). 확인 결과를 감사 로그에
release_done() {
    install -d -m 0755 "$RELEASE_TRUST_DIR"
    [ -s "$RELEASE_TRUST_DIR/moavi-release-root.pem" ] || install -m 0644 "$REL_DIR/root.pem" "$RELEASE_TRUST_DIR/moavi-release-root.pem"
    install -m 0644 "$REL_DIR/moavi-release.txt" "$RELEASE_TRUST_DIR/installed-release.txt"
    (cd "$INSTALL_DIR" && audit_row update_verify success "$REL_INFO")
    # 임시 폴더는 main 끝에서 지움 — 뒤의 moavi-keys·moavi-ha 설치가 이 목록으로 해시를 확인함
}

# ============================================
# 업그레이드 백업·자동 원복·기록 (국가용 5.1.3)
#  순서: 백업(설정·이미지·DB·볼륨) → 검증 → 교체 → 기동 확인 → (실패하면) 원복 → 기록
#  백업: $INSTALL_DIR/backups/upgrade-<시각>/ (폴더 0700, 파일 0600) — 최근 2세트 유지
#  원복: 실패한 단계에 따라 설정만, 또는 설정·이미지·DB·볼륨까지 되돌린 뒤 이전 버전 기동을 확인
#  기록: 설치 로그($LOG_FILE), 백업 폴더의 result.txt, 감사 로그(update_install, 주체 system:installer)
#  수동 복구: sudo bash install-moavi.sh --rollback [백업 폴더]
# ============================================
BACKUP_ROOT="$INSTALL_DIR/backups"
UPG_BACKUP=""
UPG_STAGE=""       # backup → config → started → done
UPG_FROM=""
UPG_TS=""

pg_names() { PGU=$(get_env POSTGRES_USER || true); PGD=$(get_env POSTGRES_DB || true); PGU=${PGU:-proxcenter}; PGD=${PGD:-proxcenter}; }

# 관리 서버 이중화(moavi-ha) 구성에서 업그레이드 — 이중화 설정(docker-compose.ha.yml)은 그대로 두고,
#  대기 서버는 DB 만 새 이미지로 다시 만듦 (화면·엔진은 이 서버가 주인이 될 때 moavi-ha 가 켬, DB 는 복제로만 바뀜)
HA_MODE=false
HA_STANDBY=false
# 업그레이드·되돌리기 동안 이중화 감시(moavi-ha-watch)·화면 구성 작업(moavi-ha-agent) 타이머를 멈춤
#  감시는 '가상 IP 를 가진 주 서버에서 멈춘 앱'을 다시 켜므로, 그대로 두면 (예전 moavi-ha 는 점검 표시도 모름)
#   · 업그레이드: 설치 스크립트가 컨테이너를 새 이미지로 다시 만드는 동안 같이 compose up → "removal ... already in progress" 로 실패
#   · 되돌리기: DB 를 비우고 복원하는 동안 화면을 켜 빈 DB 에 migrate·seed → 복원이 중복 키로 깨짐 (153, 2026-12-23)
#  멈춘 타이머만 끝에서 다시 켬 (upgrade_exit · manual_rollback)
HA_TIMERS_STOPPED=""
pause_ha_timers() {
    command -v systemctl > /dev/null 2>&1 || return 0
    local u i
    for u in moavi-ha-watch.timer moavi-ha-agent.timer; do
        if systemctl is-active -q "$u" 2>/dev/null; then
            systemctl stop "$u" >> "$LOG_FILE" 2>&1 && HA_TIMERS_STOPPED="$HA_TIMERS_STOPPED $u"
        fi
    done
    [ -n "$HA_TIMERS_STOPPED" ] || return 0
    # 이미 돌고 있던 한 번은 끝날 때까지 (최대 2분 — 화면 구성 작업은 더 걸릴 수 있어 그때는 멈춤)
    for i in $(seq 120); do
        systemctl is-active -q moavi-ha-watch.service moavi-ha-agent.service 2>/dev/null || break
        sleep 1
    done
    ! systemctl is-active -q moavi-ha-watch.service moavi-ha-agent.service 2>/dev/null \
        || log_error "이중화 감시·구성 작업이 2분 넘게 끝나지 않습니다 — 'systemctl status moavi-ha-watch moavi-ha-agent' 확인 뒤 다시 하세요"
    log_info "업그레이드 동안 이중화 감시를 멈춥니다:$HA_TIMERS_STOPPED"
}
resume_ha_timers() {
    local u
    for u in $HA_TIMERS_STOPPED; do systemctl start "$u" >> "$LOG_FILE" 2>&1 || true; done
    HA_TIMERS_STOPPED=""
}

# 핵심 표 건수 (되돌린 DB 확인용) — "표 건수" 줄
db_counts() {
    pg_names
    local t
    for t in tenants users connections _prisma_migrations; do
        docker compose exec -T postgres psql -U "$PGU" -d "$PGD" -XqAt \
            -c "SELECT '$t ' || CASE WHEN to_regclass('public.\"$t\"') IS NULL THEN '-' ELSE (SELECT count(*)::text FROM public.\"$t\") END" 2>/dev/null
    done
}

# DB 말고 이 설치의 컨테이너를 모두 없앰 (재시작 정책·다른 도구가 다시 켜지 못하게 컨테이너 자체를 지움)
remove_app_containers() {
    local c n
    for c in $(docker compose ps -a -q 2>/dev/null); do
        n=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.service"}}' "$c" 2>/dev/null || true)
        [ "$n" = postgres ] && continue
        docker rm -f "$c" >> "$LOG_FILE" 2>&1 || true
    done
}

detect_ha_role() {
    [ -f "$INSTALL_DIR/docker-compose.ha.yml" ] || return 0
    HA_MODE=true
    # 업그레이드하는 동안 이중화 감시가 DB 를 다시 켜거나 주인 자리를 넘기지 않게 (끝나면 지움, 1시간 지나면 무시됨)
    mkdir -p /run/moavi-ha && touch /run/moavi-ha/maintenance
    [ "$(docker inspect -f '{{.State.Running}}' moavi-postgres 2>/dev/null || true)" = "true" ] \
        || log_error "이중화 서버의 DB 가 멈춰 있습니다 — 'sudo moavi-ha status' 로 확인하고 다시 맞춘 뒤 업그레이드하세요 (바뀐 것 없음)"
    pg_names
    local r
    r=$(docker exec moavi-postgres psql -U "$PGU" -d "$PGD" -XqAt -c 'SELECT pg_is_in_recovery()' 2>/dev/null || true)
    case "$r" in
        f) log_info "이중화 주 서버 — 이중화 설정을 유지한 채 올립니다 (대기 서버는 이 서버 다음에 올리세요)" ;;
        t) HA_STANDBY=true; log_info "이중화 대기 서버 — DB 만 새 이미지로 바꾸고 화면·엔진은 켜지 않습니다 (주인이 되면 새 버전으로 켜짐)" ;;
        *) log_error "이중화 서버의 DB 역할을 확인하지 못했습니다 — 'sudo moavi-ha status' 로 확인하세요 (바뀐 것 없음)" ;;
    esac
}

running_version() {
    local v s img
    v=$(docker exec moavi-frontend printenv MOAVI_APP_VERSION 2>/dev/null || true)
    s=$(docker exec moavi-frontend printenv GIT_SHA 2>/dev/null || true)
    # 화면이 꺼져 있으면(이중화 대기 서버) compose 가 쓰는 화면 이미지에 적힌 판을 읽음 — 받기 전엔 지금 판, 받은 뒤엔 새 판
    if [ -z "$v$s" ]; then
        img=$(docker compose config --images 2>/dev/null | grep '/moavi-ui:' | head -1)
        if [ -n "$img" ]; then
            v=$(docker image inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$img" 2>/dev/null | sed -n 's/^MOAVI_APP_VERSION=//p' | head -1)
            s=$(docker image inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$img" 2>/dev/null | sed -n 's/^GIT_SHA=//p' | head -1)
        fi
    fi
    echo "${v:-$(get_env MOAVI_VERSION || true)}${s:+ (${s:0:7})}"
}

wait_postgres() {
    local i
    for i in $(seq 60); do
        docker compose exec -T postgres pg_isready -q >> "$LOG_FILE" 2>&1 && return 0
        sleep 2
    done
    return 1
}

# 감사 로그 한 줄 (DB 가 떠 있을 때만 — 실패해도 업그레이드 결과에는 영향 없음, 설치 로그에는 남음)
#  audit_row <action> <status> <details json> [오류 문구]
audit_row() {
    pg_names
    local who="root${SUDO_USER:+ (sudo: $SUDO_USER)}" err=${4:-}
    who=${who//\'/}; err=${err//\'/}
    # 이중화 대기 서버의 DB 는 읽기 전용 — 업데이트 결과는 주 서버 감사 기록으로 넘김 (나머지는 설치 로그에만)
    if [ "${HA_STANDBY:-false}" = "true" ]; then
        case "$1" in
            update_install|update_rollback*) ha_relay_audit "$2" "$3" ;;
            *) echo "감사 기록(대기 서버라 설치 로그에만): $1 $2 $3" >> "$LOG_FILE" ;;
        esac
        return 0
    fi
    docker compose exec -T postgres psql -U "$PGU" -d "$PGD" -v ON_ERROR_STOP=1 -q -c \
        "INSERT INTO audit_logs (id, tenant_id, timestamp, user_email, action, category, resource_type, resource_id, resource_name, details, status, error_message, source)
         VALUES (gen_random_uuid()::text, 'default', now(), 'system:installer', '$1', 'system', 'product', 'moavi', '$who', '$3'::jsonb, '$2', NULLIF('$err',''), 'app')" \
        >> "$LOG_FILE" 2>&1 || log_warning "감사 로그에 업데이트 결과를 남기지 못했습니다 (설치 로그에는 남음: $LOG_FILE)"
}

# 대기 서버 → 주 서버 감사 기록 (ha_relay_audit <success|failure> <details json>)
#  대기 서버는 DB 에 쓸 수 없고, 주 서버 DB 에 새 접속을 열지도 않음. 대신 복제 연결 이름(application_name)에
#  'mupg~<이전 판>~<새 판>~<s|f>~<시각>' 을 실어 두면, 주 서버의 moavi-ha 감시가 pg_stat_replication 에서 읽어
#  감사 기록 '업데이트 설치'로 한 번 남김 (이중화 해제 신호 moavi_ha_detached 와 같은 방식)
#  바꾼 뒤 복제가 다시 붙지 않으면 원래 접속 정보로 되돌림. 접속 정보(복제 암호 포함)는 어디에도 출력하지 않음
ha_relay_audit() {
    local st=s from to name ci new i ok=""
    [ "$1" = success ] || st=f
    from=$(printf '%s' "$2" | sed -n 's/.*"from":"\([^"]*\)".*/\1/p' | sed 's/ (/+/; s/)$//' | tr -cd 'A-Za-z0-9.+_-')
    to=$(printf '%s' "$2" | sed -n 's/.*"to":"\([^"]*\)".*/\1/p' | sed 's/ (/+/; s/)$//' | tr -cd 'A-Za-z0-9.+_-')
    name="mupg~${from:-x}~${to:-x}~$st~$(date +%s)"
    name=${name:0:63}
    pg_names
    ci=$(docker compose exec -T postgres psql -U "$PGU" -d "$PGD" -XqAt -c "SHOW primary_conninfo" 2>/dev/null || true)
    if [ -z "$ci" ]; then
        log_warning "대기 서버 — 복제 접속 정보를 읽지 못해 업데이트 결과를 주 서버 감사 기록으로 넘기지 못했습니다 (설치 로그에는 남음: $LOG_FILE)"
        return 0
    fi
    new="$(printf '%s' "$ci" | sed 's/ application_name=[^ ]*//') application_name=$name"
    pg_conninfo_set() {
        docker compose exec -T postgres psql -U "$PGU" -d "$PGD" -XqAt -v ON_ERROR_STOP=1 \
            -c "ALTER SYSTEM SET primary_conninfo = '$(printf '%s' "$1" | sed "s/'/''/g")'" -c "SELECT pg_reload_conf()" >/dev/null 2>&1
    }
    if pg_conninfo_set "$new"; then
        # 복제가 새 이름으로 다시 붙는지 확인 (최대 30초)
        for i in $(seq 15); do
            sleep 2
            [ "$(docker compose exec -T postgres psql -U "$PGU" -d "$PGD" -XqAt -c "SELECT status FROM pg_stat_wal_receiver WHERE position('$name' in conninfo) > 0" 2>/dev/null)" = streaming ] && { ok=1; break; }
        done
    fi
    if [ -n "$ok" ]; then
        echo "감사 기록을 주 서버로 넘김: $name" >> "$LOG_FILE"
        log_info "대기 서버 — 업데이트 결과를 주 서버 감사 기록으로 넘겼습니다 (주 서버 moavi-ha 가 '업데이트 설치'로 남김)"
    else
        pg_conninfo_set "$ci" || true
        log_warning "대기 서버 — 업데이트 결과를 주 서버 감사 기록으로 넘기지 못해 복제 접속 정보를 되돌렸습니다 (설치 로그에는 남음: $LOG_FILE)"
    fi
    return 0
}

json_str() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e "s/'//g" | tr -d '\n\r'; }

backup_before_upgrade() {
    cd "$INSTALL_DIR"
    UPG_TS=$(date +%Y%m%d-%H%M%S)
    UPG_BACKUP="$BACKUP_ROOT/upgrade-$UPG_TS"
    UPG_FROM=$(running_version)
    log_info "업그레이드 전 백업: $UPG_BACKUP (지금 버전 ${UPG_FROM:-알 수 없음})"
    install -d -m 0700 "$BACKUP_ROOT" "$UPG_BACKUP"

    # 디스크 여유: DB 크기의 3배 + 1GB 는 있어야 백업과 새 이미지를 둘 수 있음
    local avail need dbsize
    pg_names
    docker compose up -d postgres >> "$LOG_FILE" 2>&1 || true
    wait_postgres || log_error "DB 가 응답하지 않아 백업할 수 없습니다 — 업그레이드를 멈춥니다 (바뀐 것 없음)"
    dbsize=$(docker compose exec -T postgres psql -U "$PGU" -d "$PGD" -At -c "SELECT pg_database_size(current_database())" 2>/dev/null | tr -dc 0-9)
    avail=$(df -Pk "$BACKUP_ROOT" | awk 'NR==2 {print $4 * 1024}')
    need=$(( ${dbsize:-0} * 3 + 1073741824 ))
    [ "${avail:-0}" -ge "$need" ] || log_error "디스크 여유 공간이 부족합니다 ($(( avail / 1048576 ))MB, 필요 $(( need / 1048576 ))MB) — 업그레이드를 멈춥니다 (바뀐 것 없음)"

    # 1) 설정 (.env 는 봉인 값이지만 그대로 0600)
    cp -p .env "$UPG_BACKUP/env"
    local f
    for f in docker-compose*.yml; do [ -f "$f" ] && cp -p "$f" "$UPG_BACKUP/"; done
    [ -d proxy ] && cp -rp proxy "$UPG_BACKUP/proxy"

    # 2) 이미지: 지금 컨테이너가 쓰는 이미지 ID 를 적고, 새 이미지가 같은 이름을 덮어써도 지워지지 않게 따로 이름을 붙임
    : > "$UPG_BACKUP/images.txt"
    local cid svc ref id
    for cid in $(docker compose ps -a -q 2>/dev/null); do
        svc=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.service"}}' "$cid")
        ref=$(docker inspect -f '{{.Config.Image}}' "$cid")
        id=$(docker inspect -f '{{.Image}}' "$cid")
        echo "$svc $ref $id" >> "$UPG_BACKUP/images.txt"
        docker tag "$id" "moavi-rollback:$svc-$UPG_TS" >> "$LOG_FILE" 2>&1 || true
    done

    # 3) DB (없으면 마이그레이션 전에 멈춤)
    # 되돌릴 때 복원한 DB 가 백업과 같은지 확인할 핵심 표 건수 — 화면이 켜진 채 덤프하므로 덤프 앞뒤로 세어
    #  같을 때만 적음 (사이에 바뀌었으면 적지 않음 → 되돌릴 때 건수 비교는 건너뛰고 중복만 확인)
    local cnt_before cnt_after
    cnt_before=$(db_counts 2>> "$LOG_FILE" || true)
    docker compose exec -T postgres pg_dump -U "$PGU" -d "$PGD" -Fc > "$UPG_BACKUP/db.dump" 2>> "$LOG_FILE" && [ -s "$UPG_BACKUP/db.dump" ] \
        || log_error "DB 를 백업하지 못했습니다 — 업그레이드를 멈춥니다 (바뀐 것 없음, 로그: $LOG_FILE)"
    cnt_after=$(db_counts 2>> "$LOG_FILE" || true)
    if [ -n "$cnt_before" ] && [ "$cnt_before" = "$cnt_after" ]; then
        printf '%s\n' "$cnt_after" > "$UPG_BACKUP/db-counts.txt"
    else
        echo "백업 중 핵심 표 건수가 바뀌어 건수 기록을 남기지 않음 (되돌릴 때 중복만 확인)" >> "$LOG_FILE"
    fi

    # 4) 볼륨 (DB 볼륨은 위의 덤프로 대신) — 지금 화면 이미지의 tar 로
    local vol fe_img
    fe_img=$(awk '$1=="frontend" {print $3}' "$UPG_BACKUP/images.txt" | head -1)
    if [ -n "$fe_img" ]; then
        for vol in $(docker compose config 2>/dev/null | sed -n '/^volumes:/,/^[a-z]/ s/^    name: //p' | grep -v postgres); do
            docker volume inspect "$vol" > /dev/null 2>&1 || continue
            docker run --rm --user root --entrypoint tar -v "$vol:/v:ro" -v "$UPG_BACKUP:/b" "$fe_img" czf "/b/vol-$vol.tgz" -C /v . >> "$LOG_FILE" 2>&1 \
                || log_error "볼륨 $vol 을 백업하지 못했습니다 — 업그레이드를 멈춥니다 (바뀐 것 없음)"
        done
    fi
    find "$UPG_BACKUP" -type f -exec chmod 600 {} + 2>/dev/null || true
    echo "from=$UPG_FROM" > "$UPG_BACKUP/result.txt"; chmod 600 "$UPG_BACKUP/result.txt"

    # 오래된 업그레이드 백업 정리 (최근 2세트 유지) — 비밀이 든 파일은 덮어써 지움
    local old
    for old in $(ls -1dt "$BACKUP_ROOT"/upgrade-* 2>/dev/null | tail -n +3); do
        for f in "$old"/env "$old"/db.dump; do [ -f "$f" ] && wipe_file "$f"; done
        rm -rf "$old"
        docker images --format '{{.Repository}}:{{.Tag}}' | grep -x "moavi-rollback:.*-$(basename "$old" | sed 's/^upgrade-//')" | xargs -r docker rmi >> "$LOG_FILE" 2>&1 || true
    done
    UPG_STAGE=config
    log_success "업그레이드 전 백업 완료 (설정·이미지·DB·볼륨)"
}

# 원복: 설정 → 이미지 → (새 버전이 기동됐으면) DB·볼륨 → 이전 버전 기동 확인
rollback_upgrade() {
    local dir=$1 full=$2 reason=$3
    cd "$INSTALL_DIR"
    echo -e "\n    ${YELLOW}⚠ 이전 버전으로 되돌리는 중... ($(json_str "$reason"))${NC}"
    echo "===== 원복 시작 $(date -Iseconds): $reason (백업 $dir)" >> "$LOG_FILE"
    docker compose down --remove-orphans >> "$LOG_FILE" 2>&1 || true

    cp -p "$dir/env" .env
    local f
    for f in "$dir"/docker-compose*.yml; do [ -f "$f" ] && cp -p "$f" .; done
    if [ -d "$dir/proxy" ]; then rm -rf proxy && cp -rp "$dir/proxy" proxy; fi

    local svc ref id
    while read -r svc ref id; do
        [ -n "$id" ] && docker tag "$id" "$ref" >> "$LOG_FILE" 2>&1 || true
    done < "$dir/images.txt"

    local db_ok=true
    if [ "$full" = "true" ]; then
        pg_names
        # 복원하는 동안 화면·엔진이 빈 DB 에 붙어 migrate·seed 하지 못하게: 감시 타이머는 멈췄고, DB 말고는 컨테이너를 지움
        remove_app_containers
        docker compose up -d --no-deps --pull never postgres >> "$LOG_FILE" 2>&1 || true
        remove_app_containers
        # 한 트랜잭션으로 (중간에 하나라도 실패하면 아무것도 넣지 않음) → 건수가 백업과 같은지 확인한 뒤에만 앱을 켬
        if wait_postgres \
            && docker compose exec -T postgres psql -U "$PGU" -d postgres -v ON_ERROR_STOP=1 -q \
                -c "DROP DATABASE IF EXISTS \"$PGD\" WITH (FORCE)" -c "CREATE DATABASE \"$PGD\" OWNER \"$PGU\"" >> "$LOG_FILE" 2>&1 \
            && docker compose exec -T postgres pg_restore -U "$PGU" -d "$PGD" --no-owner --single-transaction --exit-on-error < "$dir/db.dump" >> "$LOG_FILE" 2>&1 \
            && restored_db_matches "$dir"; then
            echo "    DB 를 업그레이드 전 상태로 되돌렸습니다"
        else
            db_ok=false
            echo -e "    ${RED}DB 를 되돌리지 못했습니다 — 화면·엔진은 켜지 않습니다. 백업: $dir/db.dump (수동 복구 절차: 설명서 '업데이트 실패 시 복구')${NC}"
        fi
        local fe_img vol t
        fe_img=$(awk '$1=="frontend" {print $3}' "$dir/images.txt" | head -1)
        for t in "$dir"/vol-*.tgz; do
            [ -f "$t" ] && [ -n "$fe_img" ] || continue
            vol=$(basename "$t" .tgz); vol=${vol#vol-}
            docker run --rm --user root --entrypoint sh -v "$vol:/v" -v "$dir:/b:ro" "$fe_img" \
                -c "find /v -mindepth 1 -delete && tar xzf /b/$(basename "$t") -C /v" >> "$LOG_FILE" 2>&1 \
                || echo -e "    ${RED}볼륨 $vol 을 되돌리지 못했습니다 — 백업: $t${NC}"
        done
    fi

    if [ "${HA_STANDBY:-false}" = "true" ]; then
        docker compose up -d --pull never postgres >> "$LOG_FILE" 2>&1 || true
        echo -e "    ${GREEN}✓ 대기 서버를 이전 버전 DB 이미지로 되돌렸습니다 (화면·엔진은 켜지 않음)${NC}"
        return 0
    fi
    local ok=false i
    if [ "$db_ok" != "true" ]; then
        echo "rollback=failed $(date -Iseconds) DB 복원 실패 — 앱을 켜지 않음" >> "$dir/result.txt"
        audit_row "${ROLLBACK_ACTION:-update_install}" failure "{\"from\":\"$(json_str "$UPG_FROM")\",\"to\":\"$(json_str "$MOAVI_VERSION")\",\"backup\":\"$dir\",\"rolledBack\":false,\"dbRestored\":false}" "DB 복원 실패: $reason"
        echo "===== 원복 끝 $(date -Iseconds): ok=false (DB 복원 실패, 앱 켜지 않음)" >> "$LOG_FILE"
        return 0
    fi
    docker compose up -d --remove-orphans --pull never >> "$LOG_FILE" 2>&1 || true
    for i in $(seq 150); do
        curl -s -f http://localhost:3000/api/health > /dev/null 2>&1 && { ok=true; break; }
        sleep 2
    done
    if [ "$ok" = "true" ]; then
        echo -e "    ${GREEN}✓ 이전 버전($(sed -n 's/^from=//p' "$dir/result.txt" 2>/dev/null))으로 되돌렸습니다${NC}"
        echo "rollback=ok $(date -Iseconds) $reason" >> "$dir/result.txt"
    else
        echo -e "    ${RED}✗ 이전 버전도 기동하지 않았습니다 — 수동 복구: sudo bash install-moavi.sh --rollback $dir${NC}"
        echo "rollback=failed $(date -Iseconds) $reason" >> "$dir/result.txt"
    fi
    local status=failure
    [ "${ROLLBACK_ACTION:-update_install}" = update_install ] || { [ "$ok" = true ] && status=success; }
    audit_row "${ROLLBACK_ACTION:-update_install}" "$status" "{\"from\":\"$(json_str "$UPG_FROM")\",\"to\":\"$(json_str "$MOAVI_VERSION")\",\"backup\":\"$dir\",\"rolledBack\":$ok,\"dbRestored\":$full}" "$reason"
    echo "===== 원복 끝 $(date -Iseconds): ok=$ok" >> "$LOG_FILE"
}

# 복원한 DB 가 백업과 같은지 — 핵심 표 건수(백업 때 적어 둔 것) · 기본 키 중복 없음
restored_db_matches() {
    local dir=$1 now dup
    dup=$(docker compose exec -T postgres psql -U "$PGU" -d "$PGD" -XqAt \
        -c "SELECT CASE WHEN to_regclass('public.tenants') IS NULL THEN 0 ELSE (SELECT count(*) - count(DISTINCT id) FROM public.tenants) END" 2>/dev/null || echo x)
    [ "$dup" = 0 ] || { echo "복원 확인 실패: tenants 중복 ($dup)" >> "$LOG_FILE"; return 1; }
    [ -s "$dir/db-counts.txt" ] || return 0   # 예전 백업 (건수 기록 없음)
    now=$(db_counts)
    [ "$now" = "$(cat "$dir/db-counts.txt")" ] || { printf '복원 확인 실패: 건수가 백업과 다름\n백업:\n%s\n지금:\n%s\n' "$(cat "$dir/db-counts.txt")" "$now" >> "$LOG_FILE"; return 1; }
}

# 업그레이드 중 어디서든 멈추면(log_error·오류·Ctrl+C) 여기로 옴
upgrade_exit() {
    local rc=$1
    trap - EXIT ERR INT TERM
    set +e +u
    [ -n "${OFFLINE_TMP:-}" ] && rm -rf "$OFFLINE_TMP"
    [ -n "${REL_DIR:-}" ] && rm -rf "$REL_DIR"
    if [ "$rc" -ne 0 ] && [ "$UPG_STAGE" = config -o "$UPG_STAGE" = started ]; then
        local full=false
        [ "$UPG_STAGE" = started ] && full=true   # 새 버전이 기동해 DB 를 바꿨을 수 있음
        rollback_upgrade "$UPG_BACKUP" "$full" "$(tail -n 20 "$LOG_FILE" | grep -iE 'error|fail|denied|space|timeout' | tail -1 | sed 's/^ERROR: //' | cut -c1-200)"
        echo "단계 $UPG_STAGE 에서 실패 (exit $rc)" >> "$UPG_BACKUP/result.txt"
    fi
    # 되돌리기까지 끝난 뒤에야 이중화 감시를 다시 켬 (되돌리는 동안 감시가 앱을 켜지 않게)
    rm -f /run/moavi-ha/maintenance
    resume_ha_timers
    tput cnorm 2>/dev/null || true
    exit "$rc"
}

# 업그레이드가 성공한 뒤 예전 MOAVI 이미지 정리 (디스크가 업그레이드마다 늘지 않게)
#  남김: 지금 compose 설정이 쓰는 이미지(대기 서버처럼 컨테이너가 꺼져 있어도) · 컨테이너가 쓰는 이미지
#        · 되돌리기용(moavi-rollback 이름, 남아 있는 업그레이드 백업 2세트의 images.txt)
#  지움: 그 밖의 MOAVI 저장소 이미지(이름·digest 참조를 하나씩 — 컨테이너가 쓰면 docker 가 거절) + 이름 없는(dangling) 이미지
#  볼륨·DB·백업 파일은 건드리지 않음. 실패해도 업그레이드는 성공 그대로 (기록만)
PRUNED_IMAGES=0
PRUNED_MB=0
prune_old_images() {
    local keep ref id before after n=0 img
    keep=$(mktemp)
    for img in $(docker compose config --images 2>/dev/null); do
        docker image inspect -f '{{.Id}}' "$img" 2>/dev/null
    done >> "$keep"
    docker ps -aq 2>/dev/null | xargs -r docker inspect -f '{{.Image}}' 2>/dev/null >> "$keep"
    docker images --format '{{.Repository}}:{{.Tag}} {{.ID}}' 2>/dev/null | awk '$1 ~ /^moavi-rollback:/ {print $2}' \
        | xargs -r docker image inspect -f '{{.Id}}' 2>/dev/null >> "$keep"
    cat "$BACKUP_ROOT"/upgrade-*/images.txt 2>/dev/null | awk '{print $3}' >> "$keep"
    sort -u -o "$keep" "$keep"
    [ -s "$keep" ] || { rm -f "$keep"; echo "이미지 정리: 남길 이미지를 찾지 못해 건너뜀" >> "$LOG_FILE"; return 0; }
    before=$(df -Pk /var/lib/docker 2>/dev/null | awk 'NR==2 {print $4}')
    # MOAVI 저장소 이미지만 (다른 프로그램의 이미지는 건드리지 않음)
    while read -r ref id; do
        case "$ref" in
            "$MOAVI_REGISTRY"/moavi-*|ghcr.io/dskim1979/moavi-*|moavi-rollback:*) ;;
            *) continue ;;
        esac
        id=$(docker image inspect -f '{{.Id}}' "$id" 2>/dev/null) || continue
        grep -qx "$id" "$keep" && continue
        docker rmi "$ref" >> "$LOG_FILE" 2>&1 && n=$((n + 1))
    done < <(docker images --digests --format '{{.Repository}} {{.Tag}} {{.Digest}} {{.ID}}' 2>/dev/null | awk '{
        if ($2 != "<none>") print $1 ":" $2, $4
        if ($3 != "<none>") print $1 "@" $3, $4
    }')
    docker image prune -f >> "$LOG_FILE" 2>&1 || true
    after=$(df -Pk /var/lib/docker 2>/dev/null | awk 'NR==2 {print $4}')
    rm -f "$keep"
    PRUNED_IMAGES=$n
    [ -n "$before" ] && [ -n "$after" ] && [ "$after" -gt "$before" ] && PRUNED_MB=$(( (after - before) / 1024 ))
    echo "이미지 정리: 참조 $n 개 지움, 여유 공간 +${PRUNED_MB}MB" >> "$LOG_FILE"
    [ "$PRUNED_MB" -gt 0 ] && log_info "예전 버전 이미지를 정리했습니다 (여유 공간 +${PRUNED_MB}MB, 되돌리기용 최근 2세트는 남김)"
    return 0
}

upgrade_succeeded() {
    UPG_STAGE=done
    local to
    to=$(running_version)
    ( set +e; prune_old_images ) || true
    echo "to=$to ok $(date -Iseconds)" >> "$UPG_BACKUP/result.txt"
    audit_row update_install success "{\"from\":\"$(json_str "$UPG_FROM")\",\"to\":\"$(json_str "$to")\",\"backup\":\"$UPG_BACKUP\"}"
    # 봉인 전 버전에서 올라온 경우, 백업의 .env 에는 평문 비밀값이 있음 → 덮어써 지움 (국가용 8.4.1)
    if grep -qE '^(APP_SECRET|NEXTAUTH_SECRET|ORCHESTRATOR_API_KEY)=.' "$UPG_BACKUP/env" 2>/dev/null; then
        wipe_file "$UPG_BACKUP/env"
        log_info "평문 비밀값이 든 업그레이드 전 설정 백업을 지웠습니다 (이 백업으로는 수동 복구할 수 없음)"
    fi
    log_success "업그레이드 기록: ${UPG_FROM:-?} → $to (백업 $UPG_BACKUP)"
}

# 수동 복구: sudo bash install-moavi.sh --rollback [백업 폴더] — 기본은 가장 최근 업그레이드 백업
manual_rollback() {
    [ "$EUID" -eq 0 ] || log_error "root 권한이 필요합니다 (sudo)"
    local dir=${ROLLBACK_DIR:-}
    [ -n "$dir" ] || dir=$(ls -1dt "$BACKUP_ROOT"/upgrade-* 2>/dev/null | head -1)
    [ -n "$dir" ] && [ -f "$dir/env" ] && [ -f "$dir/images.txt" ] && [ -f "$dir/db.dump" ] \
        || log_error "업그레이드 백업을 찾지 못했습니다 (${dir:-$BACKUP_ROOT/upgrade-*})"
    mkdir -p "$(dirname "$LOG_FILE")" 2>/dev/null && touch "$LOG_FILE" 2>/dev/null || LOG_FILE="/tmp/moavi-install.log"
    echo -e "${BOLD}업그레이드 전 상태로 되돌립니다: $dir ($(sed -n 's/^from=//p' "$dir/result.txt" 2>/dev/null))${NC}"
    echo "  설정·이미지·DB·볼륨을 백업 시점으로 되돌립니다. 그 뒤에 바뀐 데이터는 없어집니다."
    if [ "${ASSUME_YES:-false}" != "true" ]; then
        printf '  계속하려면 "되돌리기" 를 입력하세요: '
        read -r answer < /dev/tty || answer=""
        [ "$answer" = "되돌리기" ] || { echo "  취소했습니다"; exit 1; }
    fi
    UPG_FROM=$(running_version)
    MOAVI_VERSION=$(sed -n 's/^from=//p' "$dir/result.txt" 2>/dev/null)
    ROLLBACK_ACTION=update_rollback
    cd "$INSTALL_DIR" && pause_ha_timers && detect_ha_role
    # 대기 서버의 DB 는 복제로만 바뀜 — 덤프로 되돌리지 않음 (주 서버를 되돌리면 복제로 따라옴)
    if [ "$HA_STANDBY" = "true" ]; then rollback_upgrade "$dir" false "관리자 수동 복구 (대기 서버)"; else rollback_upgrade "$dir" true "관리자 수동 복구"; fi
    rm -f /run/moavi-ha/maintenance
    resume_ha_timers
}

main() {
    if [ "${ROLLBACK:-false}" = "true" ]; then manual_rollback; exit 0; fi
    print_banner
    mkdir -p "$(dirname "$LOG_FILE")" 2>/dev/null && touch "$LOG_FILE" 2>/dev/null || LOG_FILE="/tmp/moavi-install.log"
    echo "===== MOAVI 설치 $(date -Iseconds) =====" >> "$LOG_FILE"; chmod 600 "$LOG_FILE" 2>/dev/null || true
    preflight_checks
    check_registry
    install_docker
    configure_docker_proxy
    authenticate_registry
    verify_release   # 국가용 5.1.1: 서명이 맞지 않으면 여기서 멈춤 (바뀐 것 없음)
    if [ "$UPGRADE_MODE" = "true" ]; then
        # 국가용 5.1.3: 백업한 뒤부터는 어디서 멈추든 자동 원복
        trap 'upgrade_exit $?' EXIT
        trap 'exit 130' INT TERM
        cd "$INSTALL_DIR" 2>/dev/null || true
        pause_ha_timers
        detect_ha_role
        backup_before_upgrade
        upgrade_moavi
    else
        setup_moavi
    fi
    pull_and_init
    seal_secrets
    start_and_wait
    release_done
    [ "$UPGRADE_MODE" != "true" ] || upgrade_succeeded
    install_support_tool || log_warning "지원 번들 명령(moavi-support)을 설치하지 못했습니다"
    if install_keys_tool; then
        if [ "$NATIONAL" = "true" ]; then
            /usr/local/bin/moavi-keys national on --yes >> "$LOG_FILE" 2>&1 || log_error "국가용 모드를 켜지 못했습니다 — 확인 후 'sudo moavi-keys national on' 을 실행하세요 (로그: $LOG_FILE)"
            log_success "국가용 모드: 켜짐"
        else
            /usr/local/bin/moavi-keys national sync >> "$LOG_FILE" 2>&1 || log_warning "국가용 모드의 포트 설정을 확인하지 못했습니다: sudo moavi-keys national status"
        fi
    else
        log_warning "키 관리 명령(moavi-keys)을 설치하지 못했습니다"
        [ "$NATIONAL" != "true" ] || log_error "국가용 모드를 켜지 못했습니다 — moavi-keys 를 설치한 뒤 'sudo moavi-keys national on' 을 실행하세요"
    fi
    install_ha_tool || log_warning "이중화 도구(moavi-ha)를 설치하지 못했습니다"
    rm -rf "$REL_DIR"
    print_summary
}

main "$@"
