# 오픈소스 고지 (Open Source Notices)

## MOAVI 화면 — Based on ProxCenter

MOAVI 화면(moavi-frontend)은 오픈소스 ProxCenter(https://github.com/adminsyspro/proxcenter-ui, AGPL-3.0)를 포크해
(주)매커스시스템즈 MAKUS SYSTEMS Co., Ltd. 가 수정한 것으로, **GNU Affero General Public License v3.0 이상(AGPL-3.0-or-later)** 을 따릅니다 — [LICENSE](LICENSE).

- ProxCenter 에서 온 부분: Copyright (C) 2026 AdminSysPro (ProxCenter Community Edition, https://github.com/adminsyspro/proxcenter-ui) — 원본의 저작권 표시와 라이선스를 그대로 유지합니다
- 수정·추가한 부분(한국어화, MOAVI 화면 등): Copyright (c) 2026 (주)매커스시스템즈 — 변경 내용은 moavi/docs/about-moavi.md
- 소스: https://github.com/dskim1979/moavi-ui

MOAVI 엔진(moavi-engine)은 매커스가 자체 개발한 별도 프로그램으로, 상용 라이선스와 [EULA.md](EULA.md) 를 따릅니다.

## 오픈소스 구성요소

MOAVI 에는 아래 오픈소스 구성요소가 포함되어 있으며, 각 구성요소에는 해당 라이선스가 적용됩니다.

| 구성요소 | 라이선스 | 비고 |
|---|---|---|
| spice-html5 | LGPL-3.0 | 수정하지 않은 전체 소스를 `frontend/vendor/spice-html5/` 에 포함, 호환 빌드로 교체 가능 |
| noVNC | MPL-2.0 | |
| xterm.js | MIT | |
| libvips (화면 서버의 이미지 처리, `@img/sharp-libvips-*`) | LGPL-3.0-or-later | sharp 가 불러 쓰는 별도 공유 라이브러리, 수정하지 않음. 소스와 함께 묶인 라이브러리 목록: https://github.com/lovell/sharp-libvips |
| Leaflet (타일 지도) | BSD-2-Clause | |
| Helm (쿠버네티스 앱 설치, 화면 이미지의 `/usr/local/bin/helm`) | Apache-2.0 | 수정하지 않은 공식 배포본, 라이선스 원문은 화면 이미지의 `/usr/share/licenses/helm/LICENSE` |
| 그 밖의 npm 라이브러리 | 각 패키지 라이선스 (MIT·Apache-2.0·BSD 등) | `frontend/package-lock.json` 참조, 라이선스 원문은 화면 이미지의 `/app/node_modules/<패키지>/` |
| 나눔고딕·나눔명조 (PDF 보고서 글꼴) | SIL Open Font License 1.1 | PDF 변환 이미지(moavi-weasyprint)에 포함 |
| Pretendard (화면 글꼴) | SIL Open Font License 1.1 | `frontend/public/images/fonts/` — 라이선스 전문 동봉 |
| 페이퍼로지 Paperlogy (화면 글꼴) | SIL Open Font License 1.1 | `frontend/public/images/fonts/` — 라이선스 전문 동봉 (Copyright (c) 2024 PT&, Paperlogy 는 이주임의 상표) |
| 지도 자료 (MOAVI 지도) | 원자료 Natural Earth: 공개 자료(제한 없음), 변환본 world-atlas: ISC | `lib/moavi/map/land/` — 만드는 법은 `moavi/scripts/build-map-data.mjs` |
| Pure Storage Fusion MCP Server | Apache-2.0 | 선택 구성요소 moavi-fusion-mcp 이미지 — 원본 소스를 수정 없이 빌드, LICENSE·NOTICE 는 이미지의 /licenses/fusion-mcp-server/ |

상세 고지는 제품에 포함된 [THIRD_PARTY_LICENSES.txt](frontend/public/THIRD_PARTY_LICENSES.txt) 에 있습니다.
오픈소스 구성요소의 소스 요청: support@makussystems.co.kr
