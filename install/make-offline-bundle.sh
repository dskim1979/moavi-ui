#!/usr/bin/env bash
# MOAVI 격리망(오프라인) 설치 번들 만들기 — 인터넷이 되는 서버(예: 빌드 서버 virtdev)에서 실행
#
#   sudo bash moavi/scripts/make-offline-bundle.sh --version 1.0.1 [--out /var/tmp] [--edition community]
#   공개 저장소(moavi-ui)의 install/ 폴더에서도 같은 방법: git clone 후 cd moavi-ui/install && sudo bash make-offline-bundle.sh --version …
#     (그 폴더에는 compose 가 같은 폴더에 있고, Fusion MCP 버전은 compose 의 FUSION_MCP_TAG 기본값을 씀)
#
#   만드는 것: moavi-offline-<버전>.tar
#     install-moavi.sh      설치 스크립트 (격리망에서는 --offline 으로 실행)
#     moavi-keys            키 관리 명령 (설치 스크립트가 /usr/local/bin 에 설치)
#     moavi-ha              관리 서버 이중화 도구 (설치 스크립트가 /usr/local/sbin 에 설치)
#     bundle.env            번들 버전 정보
#     docker-compose.yml    MOAVI compose (moavi/installer/docker-compose.yml)
#     images.tar.gz         컨테이너 이미지 (MOAVI moavi-ui, moavi-engine, moavi-pdf, moavi-pure-mcp, moavi-postgres, moavi-proxy)
#     docker/               Docker 정적 바이너리 + compose 플러그인 (격리망 서버에 Docker 가 없을 때)
#     moavi-release.*       서명된 릴리스 목록·서명·서명 인증서 (설치 시 서명·이미지 ID 확인, 국가용 5.1.1)
#     SHA256SUMS            무결성 확인용 (설치 시 자동 검증)
#     README-OFFLINE.txt    반입·설치 안내
#
#   --edition community: 커뮤니티판 번들 moavi-community-offline-<버전>.tar (무료 배포용)
#     번들 이름·안내문만 다르고 구성(이미지·compose)은 Enterprise 번들과 같음 — 모든 판에 moavi-engine 이 들어감
#     라이선스는 엔진이 판정: 처음 30일 평가판, 그 뒤 MOAVI 라이선스를 활성화하지 않으면 커뮤니티 기능만
#
#   --edition community --no-engine: 엔진 없는 커뮤니티판 번들 (공개 배포용 — GitHub 릴리스에 붙음)
#     비공개 엔진 이미지가 없어 설치 토큰이 필요 없음. 설치하면 --community 와 같음(무료 기능, 평가판 없음)
#
#   릴리스 서명 (국가용 5.1.1): 서명 워크플로(moavi-release-sign)가 GitHub 릴리스 v<버전> 에 올린
#     moavi-release.txt·.sig·.crt 를 번들에 넣음. 번들의 이미지 ID·설치 파일이 서명된 목록과 다르면 번들을 만들지 않음
#     --release-dir <폴더>      서명 파일을 그 폴더에서 (기본: GitHub 릴리스에서 받음)
#     --wait-signature <분>     목록이 맞지 않으면 그 시간 동안 1분마다 다시 받아 봄 (태그를 옮긴 직후 — 서명은 15분마다)
#
#   --local-images: 받지 않고 이 서버에 있는 이미지로 (관리 서버 이중화가 대기 서버 VM 을 만들 때, 설치된 주 서버에서)
#     이미지 ID 가 서명된 목록과 같아야 번들이 만들어짐 — 아래 '릴리스 서명' 확인은 똑같이 함
#
#   MOAVI 이미지 받기:
#     --token <MOAVI 설치 토큰> 필수 — 엔진(moavi-engine)이 비공개 이미지. 화면·PDF·Pure 이미지는 공개
#     로그인 정보는 이 실행 동안만 임시 폴더에 두고 지움 (서버의 docker 로그인에 남기지 않음)
set -euo pipefail

MOAVI_VERSION="1.2.2"             # moavi-ui·moavi-engine·moavi-pdf 이미지 태그 (모두 MOAVI 버전)
MOAVI_REGISTRY="ghcr.io/dskim1979"
MOAVI_REGISTRY_USER="dskim1979"   # 설치 토큰의 사용자
TOKEN=""
PROXY_IMAGE=""                    # HTTPS 프록시 = moavi-proxy:<MOAVI 버전> (install-moavi.sh 와 같게, 아래에서 정함)
OUT_DIR="$(pwd)"
ARCH="x86_64"
EDITION="enterprise"              # enterprise | community (표시용 — 번들 이름·안내문)
NO_ENGINE=false                   # --no-engine: 엔진 없는 커뮤니티판 (공개 배포용)
RELEASE_DIR=""                    # 서명 파일 폴더 (비면 GitHub 릴리스에서)
WAIT_SIGNATURE=0                  # 분
LOCAL_IMAGES=false                # --local-images: 이 서버에 있는 이미지로

step() { echo -e "\n\033[1;34m==> $*\033[0m"; }
die()  { echo -e "\033[1;31m오류: $*\033[0m" >&2; exit 1; }

while [[ $# -gt 0 ]]; do
    case $1 in
        --version)  MOAVI_VERSION="$2"; shift 2 ;;
        --upstream) shift 2 ;;   # 예전 명령줄 호환 — 쓰지 않음 (엔진은 MOAVI 버전을 따름)
        --token)    TOKEN="$2"; shift 2 ;;
        --out)      OUT_DIR="$2"; shift 2 ;;
        --edition)  EDITION="$2"; shift 2 ;;
        --no-engine) NO_ENGINE=true; shift ;;
        --release-dir) RELEASE_DIR="$2"; shift 2 ;;
        --wait-signature) WAIT_SIGNATURE="$2"; shift 2 ;;
        --local-images) LOCAL_IMAGES=true; shift ;;
        -h|--help)  sed -n '2,23p' "$0"; exit 0 ;;
        *)          die "알 수 없는 옵션: $1" ;;
    esac
done

case "$EDITION" in enterprise|community) ;; *) die "--edition 은 enterprise 또는 community" ;; esac
[ "$NO_ENGINE" = false ] || [ "$EDITION" = community ] || die "--no-engine 은 --edition community 와 함께만 씁니다"
[ "$(uname -m)" = "x86_64" ] || die "x86_64 서버에서 만드세요 (격리망 서버와 같은 아키텍처)"
command -v docker > /dev/null || die "Docker 가 필요합니다"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
[ -f "$SCRIPT_DIR/install-moavi.sh" ] || die "install-moavi.sh 를 찾을 수 없습니다 ($SCRIPT_DIR)"

NAME="moavi-offline-$MOAVI_VERSION"
[ "$EDITION" = "community" ] && NAME="moavi-community-offline-$MOAVI_VERSION"
WORK=$(mktemp -d "${OUT_DIR%/}/.moavi-bundle.XXXXXX")
cleanup() { rm -rf "$WORK"; [ -z "${DOCKER_CONFIG:-}" ] || rm -rf "$DOCKER_CONFIG"; }
trap cleanup EXIT
B="$WORK/$NAME"
mkdir -p "$B/docker"

# ---------- compose ----------
step "MOAVI compose 준비"
# moavi 저장소: ../installer/docker-compose.yml / 공개 저장소(moavi-ui)의 install/: 같은 폴더
COMPOSE_SRC="$SCRIPT_DIR/../installer/docker-compose.yml"
[ -f "$COMPOSE_SRC" ] || COMPOSE_SRC="$SCRIPT_DIR/docker-compose.yml"
cp "$COMPOSE_SRC" "$B/docker-compose.yml" || die "compose 파일을 찾을 수 없습니다 (moavi/installer/docker-compose.yml 또는 같은 폴더의 docker-compose.yml)"
# 모든 판(커뮤니티 포함)이 같은 compose — 엔진(moavi-engine)이 sFlow·방화벽 로그 포트도 받음
#   예전 orchestrator compose 로 번들을 만들지 않게 확인
grep -qE '^\s+image:.*/moavi-engine:' "$B/docker-compose.yml" \
    || die "compose 에 moavi-engine 서비스가 없습니다 — moavi/installer/docker-compose.yml 을 확인하세요"
! grep -v '^ *#' "$B/docker-compose.yml" | grep -q 'moavi-orchestrator' \
    || die "compose 에 예전 moavi-orchestrator 이미지가 남아 있습니다 — moavi-engine 으로 바뀐 compose 를 쓰세요"

# compose 의 MOAVI 이미지는 MOAVI 레지스트리에서 (DB·프록시도 moavi-postgres·moavi-proxy), 그 밖의 공개 이미지가 생기면 compose 에서
mapfile -t PUBLIC_IMAGES < <(grep -E '^\s+image:' "$B/docker-compose.yml" | awk '{print $2}' | tr -d '"'"'" | grep -v 'moavi-' | sort -u)
if printf '%s\n' "${PUBLIC_IMAGES[@]}" | grep -q '\$'; then die "해석하지 못한 이미지 변수가 있습니다: ${PUBLIC_IMAGES[*]}"; fi
MOAVI_IMAGE="$MOAVI_REGISTRY/moavi-ui:$MOAVI_VERSION"
PROXY_IMAGE="$MOAVI_REGISTRY/moavi-proxy:$MOAVI_VERSION"
PG_IMAGE="$MOAVI_REGISTRY/moavi-postgres:$MOAVI_VERSION"
# Pure Storage Fusion MCP: 태그 = Fusion 버전-MOAVI 수정 번호 (moavi/fusion-mcp/Dockerfile)
FUSION_DF="$SCRIPT_DIR/../fusion-mcp/Dockerfile"
if [ -f "$FUSION_DF" ]; then
    FUSION_TAG="$(sed -n 's/^ARG FUSION_VERSION=v\{0,1\}\([0-9][0-9.]*\).*/\1/p' "$FUSION_DF")-$(sed -n 's/^ARG MOAVI_REV=\([0-9][0-9]*\).*/\1/p' "$FUSION_DF")"
elif [ -f "$SCRIPT_DIR/bundle-defaults.env" ]; then
    FUSION_TAG="$(sed -n 's/^FUSION_TAG=\([0-9A-Za-z.-]*\)$/\1/p' "$SCRIPT_DIR/bundle-defaults.env")"
else
    # 공개 저장소(moavi-ui/install): compose 의 기본 태그 ${FUSION_MCP_TAG:-1.2.5-1}
    FUSION_TAG="$(sed -n 's/.*\/moavi-pure-mcp:\${FUSION_MCP_TAG:-\([0-9A-Za-z.-]*\)}.*/\1/p' "$B/docker-compose.yml" | head -1)"
fi
case "$FUSION_TAG" in ""|-*|*-) die "Fusion MCP 이미지 버전을 알 수 없습니다 (fusion-mcp/Dockerfile 또는 compose 의 FUSION_MCP_TAG 기본값)" ;; esac
ENGINE_IMAGE="$MOAVI_REGISTRY/moavi-engine:$MOAVI_VERSION"   # 모든 판 (예전 moavi-orchestrator:<기반 버전> 자리)
IMAGES=("$MOAVI_IMAGE" "$ENGINE_IMAGE" "$MOAVI_REGISTRY/moavi-pdf:$MOAVI_VERSION" "$MOAVI_REGISTRY/moavi-pure-mcp:$FUSION_TAG" "$PG_IMAGE" ${PUBLIC_IMAGES[@]+"${PUBLIC_IMAGES[@]}"} "$PROXY_IMAGE")
# 엔진 없는 커뮤니티판: 비공개 엔진 이미지를 빼고 공개 이미지만
[ "$NO_ENGINE" = true ] && IMAGES=("$MOAVI_IMAGE" "$MOAVI_REGISTRY/moavi-pdf:$MOAVI_VERSION" "$MOAVI_REGISTRY/moavi-pure-mcp:$FUSION_TAG" "$PG_IMAGE" ${PUBLIC_IMAGES[@]+"${PUBLIC_IMAGES[@]}"} "$PROXY_IMAGE")
printf '   %s\n' "${IMAGES[@]}"
# compose 가 쓰는 MOAVI 이미지(moavi-ui·moavi-engine·moavi-pdf·moavi-pure-mcp·moavi-postgres)가 모두 목록에 있는지
#   빠지면 격리망 설치가 '번들에 없는 이미지' 로 실패하므로 여기서 미리 막음
for _name in $(grep -E '^\s+image:' "$B/docker-compose.yml" | grep -oE 'moavi-[a-z0-9-]+:' | tr -d ':' | sort -u); do
    [ "$NO_ENGINE" = true ] && [ "$_name" = moavi-engine ] && continue
    printf '%s\n' "${IMAGES[@]}" | grep -q "/$_name:" \
        || die "번들 이미지 목록에 $_name 이(가) 없습니다 — compose 와 이 스크립트의 이미지 목록을 맞추세요"
done

# ---------- 이미지 ----------
step "이미지 받기"
if [ "$LOCAL_IMAGES" = true ]; then
for img in "${IMAGES[@]}"; do
    docker image inspect "$img" > /dev/null 2>&1 || die "이 서버에 이미지가 없습니다: $img (--local-images)"
    echo "   이 서버의 $img"
done
else
# 엔진 이미지는 비공개 — 설치 토큰으로 임시 로그인 (DOCKER_CONFIG 를 임시 폴더로, 끝나면 지움)
if [ "$NO_ENGINE" = false ]; then
[ -n "$TOKEN" ] || die "--token <MOAVI 설치 토큰> 이 필요합니다 (엔진 이미지가 비공개)"
export DOCKER_CONFIG="$(mktemp -d)"   # cleanup() 이 지움
echo "$TOKEN" | docker login "${MOAVI_REGISTRY%%/*}" -u "$MOAVI_REGISTRY_USER" --password-stdin > /dev/null 2>&1 \
    || die "MOAVI 레지스트리 인증 실패 — 설치 토큰을 확인하세요"
fi
for img in "${IMAGES[@]}"; do
    echo "   pull $img"
    # 일시 오류(예: 같은 때 CI 정리 작업과 겹쳐 'unable to lease content')는 잠시 뒤 다시 시도 — 최대 3번
    ok=""
    for try_no in 1 2 3; do
        if docker pull -q "$img" > /dev/null; then ok=1; break; fi
        [ "$try_no" -lt 3 ] && { echo "   다시 시도 ($try_no/3)…"; sleep $((try_no * 5)); }
    done
    [ -n "$ok" ] || die "이미지를 내려받지 못했습니다: $img (네트워크·프록시 확인, --version 이 맞는지 확인, 빌드 서버라면 CI 정리 작업과 겹치지 않을 때 다시 실행)"
done
fi
step "이미지 파일 만들기 (images.tar.gz)"
docker save "${IMAGES[@]}" | gzip -1 > "$B/images.tar.gz"
du -h "$B/images.tar.gz" | awk '{print "   "$1}'

# ---------- Docker 정적 바이너리 ----------
step "Docker 정적 바이너리·compose 플러그인 받기"
DOCKER_TGZ=$(curl -fsSL "https://download.docker.com/linux/static/stable/$ARCH/" | grep -oE 'docker-[0-9]+\.[0-9]+\.[0-9]+\.tgz' | sort -uV | tail -1)
[ -n "$DOCKER_TGZ" ] || die "Docker 정적 바이너리 목록을 받지 못했습니다"
curl -fsSL "https://download.docker.com/linux/static/stable/$ARCH/$DOCKER_TGZ" -o "$B/docker/$DOCKER_TGZ"
curl -fsSL "https://github.com/docker/compose/releases/latest/download/docker-compose-linux-$ARCH" -o "$B/docker/docker-compose"
chmod 755 "$B/docker/docker-compose"
echo "   $DOCKER_TGZ, compose $("$B/docker/docker-compose" version --short 2>/dev/null || echo '?')"

# ---------- 설치 스크립트·정보 ----------
cp "$SCRIPT_DIR/install-moavi.sh" "$B/install-moavi.sh"
chmod 755 "$B/install-moavi.sh"
# 키 관리 명령 (설치 스크립트가 /usr/local/bin/moavi-keys 로)
cp "$SCRIPT_DIR/moavi-keys" "$B/moavi-keys" || die "moavi-keys 를 찾을 수 없습니다 ($SCRIPT_DIR)"
chmod 755 "$B/moavi-keys"
# 관리 서버 이중화 도구 (설치 스크립트가 서명 확인 뒤 /usr/local/sbin/moavi-ha 로)
cp "$SCRIPT_DIR/ha/moavi-ha" "$B/moavi-ha" || die "ha/moavi-ha 를 찾을 수 없습니다 ($SCRIPT_DIR)"
chmod 755 "$B/moavi-ha"
cat > "$B/bundle.env" << EOF
BUNDLE_MOAVI_VERSION="$MOAVI_VERSION"
BUNDLE_EDITION="$EDITION"
BUNDLE_ENGINE="$([ "$NO_ENGINE" = true ] && echo none || echo included)"
BUNDLE_MOAVI_REGISTRY="$MOAVI_REGISTRY"
BUNDLE_IMAGES="${IMAGES[*]}"
BUNDLE_CREATED="$(date +%Y-%m-%d)"
EOF
if [ "$EDITION" = "community" ]; then EDITION_LABEL="Community"; else EDITION_LABEL="Enterprise"; fi
cat > "$B/README-OFFLINE.txt" << EOF
MOAVI $EDITION_LABEL $MOAVI_VERSION 격리망 설치 번들 ($(date +%Y-%m-%d))
(주)매커스시스템즈 — support@makussystems.co.kr
Based on ProxCenter Technology · Proxmox VE 기반

1) 이 파일($NAME.tar)과 SHA256 값을 기관 반입 절차(망연계 자료전송·백신 검사)로 반입
2) 설치 서버에서 (디스크 여유 15GB 이상, root):
     tar -xf $NAME.tar
     sudo bash $NAME/install-moavi.sh --offline $NAME [--cert 인증서 --key 개인키]
3) 업그레이드: 새 번들을 풀고
     sudo bash $NAME/install-moavi.sh --offline $NAME --upgrade
4) 설치 후 https://<서버 주소> 접속 → 첫 관리자 계정 생성
5) 라이선스: 처음 30일은 평가판(모든 기능), 그 뒤 라이선스가 없으면 커뮤니티 기능만 동작
     화면의 설정 > 라이선스에서 MOAVI 라이선스를 활성화

포함 구성요소: MOAVI 이미지 ${#IMAGES[@]}종 (PDF 보고서 한글 글꼴 포함), Docker $DOCKER_TGZ
EOF
if [ "$NO_ENGINE" = true ]; then
    cat >> "$B/README-OFFLINE.txt" << EOF

[커뮤니티판 — 엔진 없음]
- 무료 배포판입니다. MOAVI 엔진 없이 화면만 설치되어 무료 기능으로 동작합니다
  (30일 평가판·유료 기능·sFlow 수집은 없음). 위 5) 의 평가판 안내는 해당하지 않습니다.
- Standard·Enterprise 로 바꾸기: (주)매커스시스템즈·파트너에게 설치 코드 또는 Enterprise 오프라인 번들을 받아
  업그레이드한 뒤 화면의 설정 > 라이선스에서 활성화 (설정·데이터는 그대로 유지)
- 화면 소스는 GNU AGPLv3 입니다. 소스: https://github.com/dskim1979/moavi-ui
- Proxmox® 는 Proxmox Server Solutions GmbH 의 등록 상표입니다.
EOF
elif [ "$EDITION" = "community" ]; then
    cat >> "$B/README-OFFLINE.txt" << EOF

[커뮤니티판]
- 무료 배포판입니다. 구성은 Enterprise 번들과 같고(MOAVI 엔진 포함), 30일 평가판이 끝나면
  DRS·보고서·RBAC·알림·작업 센터 등 Enterprise 기능은 꺼지고 커뮤니티 기능만 동작합니다.
- Enterprise 로 바꾸기: (주)매커스시스템즈에서 MOAVI 라이선스를 받아 화면의 설정 > 라이선스에서 활성화
  (다시 설치할 필요 없음, 설정·데이터는 그대로 유지)
- 화면 소스는 GNU AGPLv3 입니다. 소스 코드 요청: support@makussystems.co.kr
- Proxmox® 는 Proxmox Server Solutions GmbH 의 등록 상표입니다.
EOF
fi
# ---------- 릴리스 서명 (국가용 5.1.1) ----------
step "릴리스 서명 파일 넣기"
# 번들의 이미지·설치 파일이 서명된 목록과 같은지 (서명 자체는 설치 스크립트가 루트 인증서로 확인)
release_matches() {
    local d=$1 img key want got f
    [ "$(head -1 "$d/moavi-release.txt" 2>/dev/null)" = "MOAVI-RELEASE 1" ] || { echo "   서명 목록 없음"; return 1; }
    [ "$(awk '$1=="version" {print $2}' "$d/moavi-release.txt")" = "$MOAVI_VERSION" ] || { echo "   서명 목록의 버전이 다름"; return 1; }
    for img in "${IMAGES[@]}"; do
        key=${img##*/}
        want=$(awk -v k="$key" '$1=="image" && $2==k {print $5}' "$d/moavi-release.txt")
        got=$(docker image inspect -f '{{.Id}}' "$img")
        # 보통 Docker 는 .Id 가 설정 digest(5번째 칸), containerd 저장소는 목록 digest(4번째 칸)
        [ -n "$want" ] && [ -n "$got" ] && { [ "$want" = "$got" ] || [ "$got" = "$(awk -v k="$key" '$1=="image" && $2==k {print $4}' "$d/moavi-release.txt")" ]; } \
            || { echo "   이미지가 서명 목록과 다름: $key"; return 1; }
    done
    for f in install-moavi.sh docker-compose.yml moavi-keys moavi-ha; do
        want=$(awk -v n="$f" '$1=="file" && $2==n {print $3}' "$d/moavi-release.txt")
        [ "$want" = "$(sha256sum "$B/$f" | awk '{print $1}')" ] || { echo "   $f 가 서명 목록과 다름"; return 1; }
    done
    for f in moavi-release.sig moavi-release.crt; do [ -s "$d/$f" ] || { echo "   $f 없음"; return 1; }; done
}
SIG_DIR="$WORK/sig"; mkdir -p "$SIG_DIR"
deadline=$(( $(date +%s) + WAIT_SIGNATURE * 60 ))
while :; do
    if [ -n "$RELEASE_DIR" ]; then
        cp "$RELEASE_DIR"/moavi-release.txt "$RELEASE_DIR"/moavi-release.sig "$RELEASE_DIR"/moavi-release.crt "$SIG_DIR/" 2>/dev/null || true
    else
        for f in moavi-release.txt moavi-release.sig moavi-release.crt; do
            curl -fsSL "https://github.com/dskim1979/moavi-ui/releases/download/v$MOAVI_VERSION/$f" -o "$SIG_DIR/$f" 2>/dev/null || rm -f "$SIG_DIR/$f"
        done
    fi
    release_matches "$SIG_DIR" && break
    [ "$(date +%s)" -lt "$deadline" ] || die "서명된 릴리스 목록이 이 번들과 맞지 않습니다 — 서명 워크플로(moavi-release-sign)가 새 이미지·설치 파일에 서명한 뒤 다시 만드세요"
    echo "   1분 뒤 다시 확인 (서명 대기)"; sleep 60
done
cp "$SIG_DIR"/moavi-release.txt "$SIG_DIR"/moavi-release.sig "$SIG_DIR"/moavi-release.crt "$B/"
echo "   서명: $(openssl x509 -in "$B/moavi-release.crt" -noout -subject 2>/dev/null | sed 's/.*CN *= *//') ($(awk '$1=="created" {print $2}' "$B/moavi-release.txt"))"

(cd "$B" && find . -type f ! -name SHA256SUMS -printf '%P\n' | sort | xargs sha256sum > SHA256SUMS)

# ---------- 묶기 ----------
step "번들 묶기"
mkdir -p "$OUT_DIR"
tar -C "$WORK" -cf "${OUT_DIR%/}/$NAME.tar" "$NAME"
(cd "$OUT_DIR" && sha256sum "$NAME.tar" > "$NAME.tar.sha256")
echo -e "\n\033[1;32m완료\033[0m"
ls -lh "${OUT_DIR%/}/$NAME.tar" | awk '{print "   "$9"  "$5}'
echo "   SHA256: $(cut -d' ' -f1 "${OUT_DIR%/}/$NAME.tar.sha256")  (반입 신청서에 기재)"
