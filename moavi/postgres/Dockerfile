# MOAVI DB 이미지 (moavi-postgres) — 공식 postgres:16-alpine 그대로에 보안 수정만 더함 (보안기능 확인서 9.2.1)
#  - Alpine 패키지를 모두 올림 (busybox 등 수정판이 나온 취약점)
#  - 권한 내리는 도구 gosu 를 지금 Go 로 다시 빌드 (공식 이미지의 gosu 는 옛 Go 로 빌드돼 표준 라이브러리 취약점이 잡힘)
#  PostgreSQL 바이너리 · 데이터 형식 · 진입점은 공식 이미지와 같음 → 기존 DB 볼륨 그대로 씀
#  태그 = MOAVI 버전 (moavi-ui 와 함께 .github/workflows/moavi-images.yml 이 빌드)

FROM golang:1.27-alpine AS gosu
ARG GOSU_VERSION=1.20
ENV CGO_ENABLED=0 GOTOOLCHAIN=auto
RUN apk add --no-cache git \
 && git clone --depth 1 --branch "${GOSU_VERSION}" https://github.com/tianon/gosu.git /src \
 && cd /src && go build -trimpath -ldflags "-s -w" -o /out/gosu . \
 && /out/gosu --version

FROM postgres:16-alpine
# PACKAGES_REFRESH(빌드한 날, CI 가 넘김)는 캐시 키만 바꿈 — 캐시에서 꺼낸 층이 옛 패키지로 남지 않게
ARG PACKAGES_REFRESH
RUN apk upgrade --no-cache
COPY --from=gosu /out/gosu /usr/local/bin/gosu
COPY --from=gosu /src/LICENSE /licenses/gosu/LICENSE
RUN gosu --version && gosu postgres true && postgres --version
