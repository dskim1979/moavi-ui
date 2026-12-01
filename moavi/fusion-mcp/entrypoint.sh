#!/bin/sh
# MOAVI moavi-fusion-mcp 실행기 — MOAVI 화면(설정 > MCP 연동 > Pure Storage)에서 어레이 설정을 바꾸면 반영
#
#  /data (볼륨 moavi_fusion_mcp — MOAVI 화면 컨테이너의 /app/data/fusion-mcp 와 같음)
#    request.args   화면이 쓰는 요청: 1줄째 요청 ID, 그다음 generate-config 인자 한 줄에 하나 (또는 --clear)
#                   → 읽자마자 지움 (토큰이 들어 있음)
#    auth-config.json  generate-config 결과 (어레이 토큰 포함, 권한 600)
#    status         마지막 요청 결과 (id=, ok=1|0, at=)   generate.log  generate-config 출력
#  설정이 있으면 Fusion MCP 서버(HTTP+SSE, :8080)를 띄우고, 바뀌거나 멈추면 다시 띄움
#  /data 는 화면 컨테이너 사용자(1001)가 쓸 수 있게 맞춤

D=${FUSION_DATA_DIR:-/data}
CFG=$D/auth-config.json
REQ=$D/request.args
ST=$D/status
LOG=$D/generate.log
BIN=${FUSION_BIN:-/usr/local/bin/fusion-mcp-server}
FRONT_UID=${FRONT_UID:-1001}

mkdir -p "$D"
chown "$FRONT_UID" "$D" 2>/dev/null
chmod 770 "$D" 2>/dev/null

pid=""
start() {
  [ -s "$CFG" ] || return 0
  "$BIN" start --auth-config "$CFG" --http &
  pid=$!
  echo "[moavi] fusion-mcp server started (pid $pid)"
}
stop() {
  if [ -n "$pid" ]; then
    kill "$pid" 2>/dev/null
    wait "$pid" 2>/dev/null
    pid=""
  fi
}
status() { # $1 id, $2 ok
  printf 'id=%s\nok=%s\nat=%s\n' "$1" "$2" "$(date +%s)" > "$ST.tmp"
  chmod 644 "$ST.tmp" "$LOG" 2>/dev/null
  chown "$FRONT_UID" "$ST.tmp" "$LOG" 2>/dev/null
  mv "$ST.tmp" "$ST"
}

trap 'stop; exit 0' TERM INT

[ -s "$CFG" ] || echo "[moavi] no array configured yet — set it up in MOAVI (Settings > MCP integrations > Pure Storage)"
start

while :; do
  if [ -f "$REQ" ]; then
    mv "$REQ" /tmp/req 2>/dev/null
    id=$(head -n 1 /tmp/req)
    set --
    while IFS= read -r a; do
      [ -n "$a" ] && set -- "$@" "$a"
    done <<EOF
$(tail -n +2 /tmp/req)
EOF
    rm -f /tmp/req
    if [ "$1" = "--clear" ]; then
      stop
      rm -f "$CFG"
      echo "configuration removed" > "$LOG"
      status "$id" 1
      echo "[moavi] configuration removed"
    elif "$BIN" generate-config "$@" --output "$CFG.new" > "$LOG" 2>&1; then
      chmod 600 "$CFG.new"
      mv "$CFG.new" "$CFG"
      stop
      start
      status "$id" 1
      echo "[moavi] configuration applied"
    else
      rm -f "$CFG.new"
      status "$id" 0
      echo "[moavi] configuration failed (see $LOG)"
    fi
    set --
  fi

  # 서버가 멈췄으면 다시 띄움
  if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then
    echo "[moavi] fusion-mcp server exited — restarting"
    pid=""
    sleep 3
  fi
  [ -z "$pid" ] && start
  sleep 2
done
