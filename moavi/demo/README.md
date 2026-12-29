# MOAVI 데모 이미지

영업 시연·설명용 MOAVI 입니다. 실제 Proxmox 없이 가짜 클러스터와 MOAVI 기능 자료를 보여 줍니다.

> **경고: 데모 이미지는 로그인을 건너뜁니다** (누구나 '데모 관리자'로 들어옴).
> 시연 전용 서버에만 설치하고, 운영 서버나 고객망에는 절대 설치하지 마세요.

## 무엇이 다른가

| 항목 | 내용 |
|---|---|
| 로그인 | 없음 — 바로 홈, '데모 관리자'(최고 관리자) |
| 화면 위 | '데모 모드' 띠 (MOAVI 네이비·블루, 화면 언어), 변경 버튼은 화면에서 막힘 |
| 자료 | 운영 클러스터 12노드·가상서버 160여 대, DR 클러스터, PBS, vDC 테넌트 |
| 이름 | 한국식 — ○○시청 운영·재해복구(DR) 클러스터, 테넌트 가람구청·누리교육청·다솜공단, 서울 주전산센터·대전 백업센터 |
| 홈 대시보드 | 실제 설치의 MOAVI 기본 배치(관제 순서)와 같음 — 운영 현황 → VM 상태 현황·하드웨어·경보 → 클러스터·스토리지·백업 → 성능·자원·GPU |
| UPS·디스크 수명 | UPS 3대(백업센터 1대 배터리 교체 필요 — 주의), 노드마다 SSD 2 + NVMe 4 — 남은 수명 17% 주의 1건, SMART 자가 진단 실패 위험 1건, Toshiba 규칙 추정 1대. 종 메뉴·알림 목록에도 |
| 하드웨어(BMC) | 서버 16대 — 운영 클러스터 12대 + DR 클러스터 4대 (Dell·HPE·Lenovo), 위험 1건(PSU2 이상)·주의 1건(팬 회전수), 지난 30일 발생·복구 기록 — 하드웨어 화면, 대시보드 위젯, 인벤토리·토폴로지 경고 아이콘 |
| VM 상태 감시 | 예기치 않은 종료 1대(web-prod-02)·관리자 종료 2대(누가·언제), 응답 없음 1대(elk-stack-03)·응답 없음 의심 1대(alertmanager-01), 점검 중 1대(dns-master, 메모)·감시 끔 1대, 최근 기록 — 홈 'VM 상태 현황' 위젯(신호등·상태 지도·경과 시간·최근 기록, VM 을 누르면 창), 종 메뉴·대시보드 알림 목록 경보(BMC 포함). 점검 중 표시·감시 끄기는 데모에서 막힘 |
| GPU | L40S 2장 패스스루, A16 vGPU(VM 3대), L4 1장 미할당 + 사용률·온도·전력 |
| AI | 운영 도우미가 가상 답변(하드웨어·백업·클러스터 질문), AI 정기 점검 결과(Pure Storage 주의 2건) |
| 리소스 절감 · PDF 보고서 | 데모 VM 목록으로 제품과 같은 여유(메모리 20%, CPU 30%)를 두고 계산. PDF 는 제품 양식을 데모의 weasyprint 로 그 자리에서 만듦 (`resourceDemo.ts`) |
| 한국형 보고서 | 견본 파일 — 종류·양식·분량·언어에 맞는 한글·워드·엑셀·PDF·미리보기(`samples/`, 엔진이 데모 자료로 만든 것). 다시 만들기: moavi-backend Actions → demo-report-samples |
| 변경 작업 | 저장·실행·할당·삭제는 '데모 모드에서는 할 수 없습니다' |
| 판 전환 | 상단 띠 오른쪽 **Enterprise / Standard / Community** — 그 판의 실제 설치와 같은 라이선스 응답. Standard 는 운영 기능(경보·보고서·RBAC·작업 센터·순차 업데이트 등)만, 고급 기능(DRS·GPU·마이크로세그·사이트 복구·멀티 테넌트·AI)은 숨김. Community 는 유료 기능 없음. 쿠키 `moavi-demo-edition`, 30일 유지 |
| 쿠버네티스 (1.2) | Enterprise 판에서 별도 라이선스 옵션 '쿠버네티스'까지 켜서 보여 줌 — 클러스터 3개(운영 RKE2 · 개발 k3s · 대외 관리형 조회 전용), 노드는 인벤토리의 k8s·dev VM 과 연결 (`lib/moavi/demo/kubeDemo.ts`). '새로 만들기'·'아코디언용 서버 준비' 는 끝까지 됨: 창에 보기 값이 채워져 있고, 45초쯤 진행한 뒤 목록에 나옴. 방문자마다 따로, 2시간 뒤 사라짐 (`lib/moavi/demo/kubeMade.ts`) |
| 여러 하이퍼바이저 | Proxmox 2개와 함께 VMware vCenter(호스트 4대) · Hyper-V(2대) · Nutanix(3대) · Citrix XenServer(2대) — 대시보드·인벤토리·네트워크 구성·IP·MAC 관리가 같은 자료를 씀 (`lib/moavi/demo/hvDemo.ts`, 연결 목록은 `apply-demo.py` 의 HV_CONNS). Proxmox VM 의 MAC·IP·네트워크는 `guestNet.ts` |
| 1.2 화면 | SDN 편집 · 컨테이너 클러스터 간 이동 · VMware 호스트 이동(vMotion) · 초기 설정 파일(cloud-init) 목록 (`lib/moavi/demo/moavi12Demo.ts`) — 실제 작업 단추는 데모에서 막힘 |

**새 기능을 넣을 때는 데모 자료도 같은 작업에서 함께 만듭니다.** 새 읽기 API(`/api/v1/...`)에 가짜 응답이 없으면 데모가 빈 목록을 돌려줘 화면에 아무것도 나오지 않습니다(오류도 나지 않음). 넣은 뒤 데모 화면에서 보이는지 확인합니다.

## 만들기 (CI)

- moavi-ui 저장소 → Actions → **moavi-demo** → Run workflow, 또는 main 에 화면·데모 변경을 push 하면 자동
- 결과: `ghcr.io/dskim1979/moavi-ui:demo` (+ `:demo-<커밋>`)
- 일반 설치(`install-moavi.sh`)로는 설치하지 않습니다 — 데모는 아래 시연 서버 방식(deploy/)으로만

개발 소스는 바꾸지 않습니다. CI 작업 폴더에서만 `apply-demo.py` 로 데모용으로 고쳐 빌드하고 버립니다.

## 공개 시연 서버 (예: https://demo.makussystems.co.kr)

MOAVI 설치 없이 컨테이너 2개(moavi-ui:demo, moavi-pdf)만 띄웁니다 — `deploy/` 폴더.
데모 이미지는 DB·비밀값 없이 동작하고, 운영 중인 다른 서비스와는 별도 compose 프로젝트(`moavi-demo`)로 분리됩니다.

1. DNS: `demo.makussystems.co.kr` A 레코드 → 웹서버 IP
2. 이미지 받기 권한: `docker login ghcr.io` (GitHub 개인 토큰, `read:packages`) — 서버에서 직접 입력
3. `deploy/docker-compose.yml` 을 서버의 새 폴더(예: `~/moavi-demo`)에 두고 `docker compose -p moavi-demo up -d`
   → `127.0.0.1:3100` 에서만 열림 (외부에 직접 열지 않음)
4. 리버스 프록시: `deploy/nginx-demo.conf` (호스트 nginx 기준, 요청 수 제한·검색 엔진 제외 포함) + 인증서
   프록시가 컨테이너(nginx·Caddy·Traefik 컨테이너)라면 127.0.0.1 대신 같은 Docker 네트워크로 연결
5. 확인: `curl -I http://127.0.0.1:3100/home` (200), 브라우저에서 https://demo.makussystems.co.kr
   `/api/health` 는 DB 검사라 데모에서는 늘 503 (정상) — compose 의 healthcheck 는 가짜 응답 API 로 검사

갱신: **자동** — 한 번 `sudo bash install-auto-update.sh` (`deploy/`, /opt/moavi-demo 에서) 하면 10분마다 새 데모 이미지를 받아 스스로 갱신
(기록 `journalctl -u moavi-demo-update`, 끄기 `sudo systemctl disable --now moavi-demo-update.timer`). 수동: `sudo moavi-demo-update`

**한국 지도 (선택)**: 국토교통부 브이월드(https://www.vworld.kr) 오픈 API 키를 발급받아(활용 URL 에 데모 주소 등록)
`/opt/moavi-demo/.env` 에 `MOAVI_DEMO_VWORLD_KEY=<키>` 를 넣고 `up -d` — 토폴로지 지도·vDC 데이터센터 지도가 브이월드(밝은 화면 Base, 어두운 화면 midnight)로.
키가 없으면 MOAVI 지도. 키는 저장소·이미지에 넣지 않습니다.

## 구성

| 파일 | 역할 |
|---|---|
| `apply-demo.py` | 데모 빌드 준비: 아래 파일 복사, 기존 데모 처리(`lib/demo/demo-api.ts`)에 MOAVI 가짜 응답 연결, 한국식 이름 |
| `overlay/src/lib/moavi/demo/moaviDemo.ts` | MOAVI 전용 API 가짜 응답 (하드웨어·VM 상태 감시·GPU·AI·설정 조회·판 전환) |
| `overlay/src/components/DemoBanner.tsx` | 상단 '데모 모드' 띠 — 원래 파일(주황·영문)을 데모 빌드에서만 바꿈 |
| `moavi/public/.github/workflows/moavi-demo.yml` (moavi-ui 의 .github/workflows) | 데모 이미지 빌드 (`DEMO_MODE=true`) |
| `deploy/docker-compose.yml`, `deploy/nginx-demo.conf` | 공개 시연 서버 배포 (컨테이너 2개 + nginx) |

가짜 자료를 바꾸려면 `moaviDemo.ts` 를, 이름을 바꾸려면 `apply-demo.py` 의 `NAMES` 를 고칩니다.
upstream 이 데모 파일 구조를 바꾸면 `apply-demo.py` 가 오류로 멈춥니다 (CI 빌드 실패로 바로 알 수 있음).
