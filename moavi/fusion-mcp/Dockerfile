# MOAVI — Pure Storage Fusion MCP Server 이미지 (moavi-fusion-mcp)
#  원본: https://github.com/PureStorage-OpenConnect/fusion-mcp-server (Apache-2.0) — 소스 그대로 빌드, 수정 없음
#  LICENSE·NOTICE 는 이미지의 /licenses/fusion-mcp-server/ 에 포함
#  entrypoint.sh: MOAVI 화면에서 바꾼 어레이 설정을 받아 generate-config → 서버 재시작 (명령줄 작업 없음)
#
#  태그 = <Fusion 버전>-<MOAVI 수정 번호> (예 1.2.5-1) — MOAVI 버전과 따로 감 (설치 compose 의 FUSION_MCP_TAG 기본값과 맞출 것)
#    빌드: .github/workflows/moavi-backend.yml — 같은 태그가 레지스트리에 있으면 건너뜀
#    새 Fusion 버전: FUSION_VERSION 을 바꾸고 MOAVI_REV=1, entrypoint 만 고치면 MOAVI_REV+1
#    → installer/docker-compose.yml 의 FUSION_MCP_TAG 기본값, scripts/make-offline-bundle.sh 는 이 파일에서 자동으로 읽음

ARG FUSION_VERSION=v1.2.5-public
ARG MOAVI_REV=4

FROM golang:1.26-bookworm AS build
ARG FUSION_VERSION
ENV GOTOOLCHAIN=auto CGO_ENABLED=0
WORKDIR /src
# MOAVI_REV 4: 소스는 그대로, 의존 모듈 golang.org/x/mod 만 수정판(v0.40.0, CVE-2026-56864·56865)으로 올려 빌드 (보안기능 확인서 9.2.1)
RUN git clone --depth 1 --branch "${FUSION_VERSION}" https://github.com/PureStorage-OpenConnect/fusion-mcp-server.git . \
 && if grep -q 'golang.org/x/mod' go.mod go.sum 2>/dev/null; then go get golang.org/x/mod@v0.40.0 && go mod tidy; fi \
 && go build -trimpath -ldflags "-s -w" -o /out/fusion-mcp-server . \
 && /out/fusion-mcp-server --help > /dev/null

FROM alpine:3.22
ARG FUSION_VERSION
LABEL org.opencontainers.image.title="moavi-fusion-mcp" \
      org.opencontainers.image.description="Pure Storage Fusion MCP Server ${FUSION_VERSION} for MOAVI" \
      org.opencontainers.image.licenses="Apache-2.0"
# MOAVI_REV 3: 기본 이미지 패키지를 모두 올림 (busybox 등 수정판이 나온 취약점, 보안기능 확인서 9.2.1)
RUN apk upgrade --no-cache && apk add --no-cache ca-certificates
COPY --from=build /out/fusion-mcp-server /usr/local/bin/fusion-mcp-server
COPY --from=build /src/LICENSE /src/NOTICE /licenses/fusion-mcp-server/
COPY entrypoint.sh /usr/local/bin/moavi-fusion-entrypoint
RUN chmod 755 /usr/local/bin/moavi-fusion-entrypoint
ENV HOME=/data
WORKDIR /data
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/moavi-fusion-entrypoint"]
