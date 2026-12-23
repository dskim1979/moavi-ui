# MOAVI HTTPS 프록시 이미지 (moavi-proxy) — 공식 nginx 안정판 그대로에 Alpine 보안 수정만 더함 (보안기능 확인서 9.2.1)
#  설정(nginx.conf · 인증서)은 설치 스크립트가 서버에서 만들어 넣음 — 이미지에는 없음
#  태그 = MOAVI 버전 (moavi-ui 와 함께 .github/workflows/moavi-images.yml 이 빌드)
FROM nginx:1.30-alpine
# PACKAGES_REFRESH(빌드한 날, CI 가 넘김)는 캐시 키만 바꿈 — 캐시에서 꺼낸 층이 옛 패키지로 남지 않게
ARG PACKAGES_REFRESH
RUN apk upgrade --no-cache && nginx -v
