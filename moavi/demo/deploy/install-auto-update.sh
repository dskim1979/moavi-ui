#!/usr/bin/env bash
# MOAVI 데모 서버(web-server) — 새 데모 이미지를 스스로 받아 갱신 (10분마다)
#
#   sudo bash install-auto-update.sh            # /opt/moavi-demo 에서 실행 (한 번만)
#   sudo systemctl list-timers moavi-demo-update # 다음 실행 시각
#   journalctl -u moavi-demo-update -n 20        # 갱신 기록
#   sudo systemctl disable --now moavi-demo-update.timer   # 끄기
#
# 하는 일: docker compose pull → 이미지가 바뀐 컨테이너만 다시 만듦(up -d) → 안 쓰는 옛 이미지 정리
#   이미지 받기 로그인은 이 서버에서 docker login 한 계정의 저장소(DOCKER_CONFIG)를 그대로 씀 (토큰을 따로 저장하지 않음)
set -euo pipefail

DIR="${MOAVI_DEMO_DIR:-/opt/moavi-demo}"
[ -f "$DIR/docker-compose.yml" ] || { echo "✗ $DIR/docker-compose.yml 이 없습니다"; exit 1; }
[ "$(id -u)" -eq 0 ] || { echo "✗ sudo 로 실행하세요"; exit 1; }

# 로그인 저장소: sudo 를 부른 사용자의 ~/.docker (ghcr.io 로그인이 있어야 함)
CFG="${MOAVI_DEMO_DOCKER_CONFIG:-$(getent passwd "${SUDO_USER:-root}" | cut -d: -f6)/.docker}"
grep -q '"ghcr.io"' "$CFG/config.json" 2>/dev/null || { echo "✗ $CFG 에 ghcr.io 로그인이 없습니다 — 먼저 docker login ghcr.io"; exit 1; }

cat > /usr/local/bin/moavi-demo-update <<EOF
#!/bin/sh
# MOAVI 데모 자동 갱신 (install-auto-update.sh 가 만듦)
cd "$DIR" || exit 0
# 한 번에 하나만 (타이머와 손으로 실행한 것이 겹치면 컨테이너 이름이 부딪힘) — 앞의 것이 끝나면 이어서
exec 9> /run/moavi-demo-update.lock
flock -w 600 9 || { echo "다른 갱신이 아직 진행 중 — 건너뜀"; exit 0; }
export DOCKER_CONFIG="$CFG"
before=\$(docker compose -p moavi-demo images -q 2>/dev/null | sort | tr '\n' ' ')
docker compose -p moavi-demo pull -q || { echo "이미지 받기 실패 (로그인·네트워크 확인)"; exit 1; }
docker compose -p moavi-demo up -d --remove-orphans || { echo "컨테이너 바꾸기 실패 — 다음 실행 때 다시 함"; exit 1; }
after=\$(docker compose -p moavi-demo images -q 2>/dev/null | sort | tr '\n' ' ')
if [ "\$before" != "\$after" ]; then echo "새 이미지로 갱신함"; docker image prune -f > /dev/null 2>&1 || true; else echo "변경 없음"; fi
EOF
chmod 755 /usr/local/bin/moavi-demo-update

cat > /etc/systemd/system/moavi-demo-update.service <<EOF
[Unit]
Description=MOAVI demo auto update
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/local/bin/moavi-demo-update
EOF

cat > /etc/systemd/system/moavi-demo-update.timer <<EOF
[Unit]
Description=MOAVI demo auto update (every 10 min)

[Timer]
OnBootSec=5min
OnUnitActiveSec=10min
RandomizedDelaySec=60

[Install]
WantedBy=timers.target
EOF

systemctl daemon-reload
systemctl enable --now moavi-demo-update.timer
if /usr/local/bin/moavi-demo-update; then :; else echo "! 지금 갱신은 실패했습니다 — 위 내용을 확인하세요 (10분마다 다시 시도)"; fi
echo "✓ 자동 갱신 켬 — 10분마다 새 데모 이미지를 확인합니다 (기록: journalctl -u moavi-demo-update)"
