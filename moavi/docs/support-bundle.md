# 지원 번들 (Support Bundle)

> 최종 갱신: 2026-10-08 · English summary: [below](#english-summary)

문제가 생겼을 때 매커스 기술 지원이 원인을 분석할 수 있도록 MOAVI 의 상태 정보를 한 파일로 모읍니다.
벤더 장비의 지원 번들(support bundle)과 같은 용도이며, **두 가지**로 나뉩니다.

| 구분 | 만드는 곳 | 담는 것 |
|---|---|---|
| ① 화면 번들 (ZIP) | 웹 화면 **설정 → 지원 번들** — **수집 기간**: 최근 1시간·6시간·24시간·3일·7일 또는 시작·끝 일시 직접 지정 (최대 7일) | MOAVI 앱이 아는 정보 — 연결 진단, **Proxmox VE·PBS 상태와 로그**, 백엔드, 하드웨어(BMC), 연동, 설정, 경보, 웹 서버 최근 로그 |
| ② 서버 번들 (tar.gz) | MOAVI 서버에서 `sudo moavi-support` | 서버·컨테이너 정보 — 모든 컨테이너 로그·상태, OS·디스크·메모리·포트, 설치 구성, 프록시, 설치 로그 |

화면이 열리면 ①을, 화면이 열리지 않거나 컨테이너가 계속 다시 시작되면 ②를 만듭니다. 지원 담당자가 둘 다 요청할 수 있습니다.

**보낼 곳**: support@makussystems.co.kr — 문제가 생긴 시각과 증상을 함께 적어 주세요.

## 1. 화면 번들 (설정 → 지원 번들)

관리자(설정 관리 권한)·기본 테넌트에서 만들 수 있고, 만들면 감사 로그에 남습니다.

| 파일 | 내용 |
|---|---|
| `manifest.json` | MOAVI 버전, 서버(호스트 이름·OS·CPU·메모리·부하), 런타임(Node·메모리·시간대), 환경 변수 **이름**과 설정 여부, 만든 사람·시각 |
| `connections.json` | 연결 목록 — 이름·유형·주소·인증서 검증·Ceph·SSH 설정 (**토큰·비밀번호 제외**) |
| `diagnostics/*.json` | 연결별 진단 — 네트워크·인증·버전·클러스터·스토리지·SSH (기존 '연결 진단'과 같음, 선택) |
| `proxmox/<연결>/cluster.json` | Proxmox VE 버전, 클러스터 상태(쿼럼·노드), 리소스 요약, 스토리지 상태, HA 상태, Ceph 상태(있으면), 클러스터 로그 200줄 |
| `proxmox/<연결>/config.json` | corosync 노드·totem(링), HA 리소스·그룹·규칙, 복제 작업, 백업 작업, **백업 작업에 없는 VM**, 스토리지 구성 |
| `proxmox/<연결>/guests.json` | VM·컨테이너 전체 (노드·상태·CPU·메모리·디스크·HA·잠금) |
| `proxmox/<연결>/ceph.json` | OSD 목록·풀(복제 수·사용률)·규칙 (Ceph 가 있을 때) |
| `proxmox/<연결>/tasks.json` | 실패한 작업 200건 + 최근 작업 100건 |
| `proxmox/<연결>/nodes/<노드>-tasks.json` | **수집 기간**의 노드 작업 — 실패 1,000건 + 전체 2,000건 |
| `proxmox/<연결>/nodes/<노드>.json` | 노드별 상태·버전·패키지(`pveversion -v`)·스토리지·네트워크·구독(키 제외)·시간, **디스크(SMART·마모도)·ZFS·LVM thin, 하루 성능 추이(RRD), 서비스 상태, 패키지 저장소·업데이트 대기, 복제 상태** |
| `proxmox/<연결>/nodes/<노드>-pvereport.txt` | **Proxmox 공식 진단 보고서** (`pvereport` — 하드웨어·디스크·네트워크·클러스터·패키지 전체) — 선택, 노드마다 수십 초 |
| `proxmox/<연결>/nodes/<노드>-syslog.log` | 노드 시스템 저널 — **수집 기간 전체**(노드마다 최대 15만 줄, 넘으면 마지막 부분). 저널 API 가 없는 오래된 서버는 최근 5,000줄 — 선택 |
| `pbs/<연결>/pbs.json` | PBS 버전·노드 상태, 데이터스토어 사용량, 동기화·검증·정리 작업, 테이프(드라이브·체인저·미디어 풀·작업), 구독 상태 |
| `pbs/<연결>/datastores.json` | 데이터스토어별 상태·GC 상태·**백업 그룹별 마지막 백업 시각·개수** |
| `pbs/<연결>/tasks.json`, `syslog.log`, `report.txt` | 실패·최근 작업, 시스템 저널(수집 기간)·공식 진단 보고서(선택). 작업은 수집 기간의 실패 1,000건 + 전체 2,000건 |
| `orchestrator.json` | 백엔드 상태, 알림(SMTP) 설정 (비밀번호 가림) |
| `hardware.json` | BMC 등록(비밀번호 제외), 하드웨어 감시 설정·상태·수집 기간의 기록(최대 2,000건), BMC 조회 오류 |
| `migrations.json` | VM 이전(마이그레이션) 작업 — 수집 기간과 겹치는 작업 최대 100건 — 상태·단계·오류·단계별 로그, 원본·대상 연결 이름과 '지금 없는 연결' 여부 (ESXi 비밀번호·`SSHPASS` 등 가림) |
| `jobs.json` | 작업 센터 작업(롤링 업데이트·DRS 이전·외부 이전·Site Recovery 복제·계획 실행), 롤링 업데이트 상세, DRS·복제 엔진 상태, 템플릿 배포 최근 30건 |
| `notifications.json` | 알림 발송 이력 200건, 보고서 생성 이력 50건, 경보 규칙 발생 기록 200건 |
| `auth-ssh.json` | LDAP·OIDC 설정(비밀값 가림), SSH 호스트 키 고정 목록(지문만 — 노드 재설치 후 '호스트 키 불일치' 확인용) |
| `proxmox/<연결>/nodes/<노드>-ssh.txt` | SSH 를 켠 연결만, 노드에서 읽기 전용 명령: VM 이전 도구(sshpass·virt-v2v·nbdkit·qemu-img) 설치 여부, 실패한 서비스, 수집 기간의 오류 저널(3,000줄), vGPU 준비 로그 |
| `integrations.json` | MCP 서버(토큰 제외), AI 정기 점검 설정·결과, AI 설정(키 가림), Pure Storage(토큰 제외) |
| `settings.json` | 설정 표 전체 — 비밀값 가림, 20KB 가 넘는 값(로고 이미지 등)은 크기만 |
| `alerts.json` | 수집 기간에 발생·지속된 경보 최대 1,000건 |
| `audit.json` | 감사 로그 — 수집 기간, 최대 5,000건 — **선택** (사용자 이름·접속 IP 포함, 지원 담당자가 요청할 때만) |
| `logs/frontend-recent.log` | 웹 서버 로그 중 수집 기간 (메모리 보관분 최대 2만 줄 — 컨테이너 재시작 전 로그는 서버 번들로) |
| `logs/frontend-warnings-errors.log` | 웹 서버 경고·오류 중 수집 기간 (최대 5,000줄) |

- 웹 서버 로그는 서버가 시작된 뒤부터 메모리에 보관한 것입니다 (다시 시작하면 처음부터).
- Proxmox VE·PBS 정보는 MOAVI 가 이미 가진 연결(API 토큰)로 **읽기만** 합니다. 노드에 따로 접속하지 않으며, 토큰 권한이 없는 항목은 `{ "error": … }` 로 남고 나머지는 그대로 담깁니다.
- 연결 진단·Proxmox 정보를 넣으면 연결·노드 수에 따라 1~3분 걸립니다.

## 2. 서버 번들 (`sudo moavi-support`)

설치 스크립트가 `/usr/local/bin/moavi-support` 로 설치합니다 (설치·업그레이드 때마다 갱신).

```bash
sudo moavi-support                                   # 컨테이너 로그 최근 3,000줄
sudo moavi-support --days 3                          # 최근 3일 (1~7)
sudo moavi-support --since "2026-10-06 09:00" --until "2026-10-08 18:00"   # 시작·끝 지정 (서버 시간대)
sudo moavi-support --since "2026-10-06T09:00:00+09:00"  # 시간대를 붙이면 서버 시간대와 관계없이 그 시각
sudo moavi-support --tail all                        # 기간 없이 남아 있는 로그 전부
```

기간을 주면 컨테이너 로그·Docker 데몬 로그·커널 로그(저널)를 그 기간만 모읍니다. **최대 7일** — 더 길게 주면 끝 시각 기준 7일로 줄이고 알려 줍니다.
화면 번들의 **수집 기간**을 고르면 같은 기간의 서버 명령이 화면 아래에 나옵니다 (복사해서 실행).

결과: `/var/tmp/moavi-support-<서버>-<시각>.tar.gz` (root 만 읽기 가능)

| 파일 | 내용 |
|---|---|
| `system.txt` | 호스트 이름, OS, 커널, 가동 시간, CPU 수, 메모리, 디스크·inode, 시간 동기화, IP·경로·DNS |
| `docker.txt` | Docker·Compose 버전, docker info, 이미지·네트워크·볼륨, 디스크 사용 |
| `compose-ps.txt`, `containers.txt` | 컨테이너 상태·다시 시작 횟수·종료 코드·헬스체크 |
| `compose-config.yml`, `env-masked.txt` | 설치 구성 (비밀값 가림) |
| `logs/<컨테이너>.log` | 모든 MOAVI 컨테이너 로그 (시각 포함) |
| `inspect/<컨테이너>.json` | 컨테이너 상세 (비밀값 가림) |
| `docker-stats.txt` | 컨테이너별 CPU·메모리 |
| `network.txt` | 열린 포트, 웹 응답(443·3000) |
| `proxy-nginx.conf`, `proxy-cert.txt` | 프록시 설정, 인증서 주체·만료일 (**개인키는 넣지 않음**) |
| `install.log`, `docker-daemon.log`, `dmesg.txt` | 설치 로그 최근 1,000줄, Docker 데몬 로그(기본 2일 / 기간 지정 시 그 기간), 커널 메시지(기간 지정 시 저널에서) |
| `range.txt` | 기간을 지정했을 때 수집 기간 |

## 3. 분석 도구 (매커스 기술 지원용)

`moavi/tools/support-analyzer.html` — 브라우저로 여는 파일 하나. 받은 지원 번들(ZIP·tar.gz, 여러 개 함께)을 끌어다 놓으면 분석합니다.
파일은 **그 브라우저 안에서만** 읽고 어디에도 보내지 않습니다. 외부 라이브러리·인터넷이 필요 없습니다 (Chrome·Edge 최신).

### 3.1 분석 단계

1. **정규화** — 번들을 클러스터·노드·PBS·서버 모델로 정리 (노드별 성능 추이·과할당·디스크·서비스 등 계산)
2. **개별 점검 + 모범 사례** — 항목마다 근거(파일·줄·원문)와 **조치 방법**
3. **상관 분석(원인 추정)** — 여러 근거를 묶어 '가장 의심되는 원인'과 **확신도(높음·중간·낮음)** 제시
4. **타임라인·로그 분석** — 모든 로그·작업·클러스터 로그·BMC 이벤트를 시간순으로, 시간대별 오류 그래프, 오류를 유형별로 묶어 횟수·처음·마지막 발생
5. **비교** — 같은 서버의 이전·이후 화면 번들을 함께 넣으면 새로 생긴·해결된·계속되는 문제 (점수·원인 추정은 최신 번들 기준)

### 3.2 화면

| 탭 | 내용 |
|---|---|
| 개요·원인 | 건강 점수, 원인 추정(조치·근거), 시간대별 오류 그래프(누르면 그 시간대 타임라인), 위험 항목 |
| 점검 결과 | 전체 항목 — 등급·구분·검색으로 거르기, 조치, 근거로 바로 이동 |
| 노드 | 노드 점검표 — 상태·버전·커널, CPU 평균·IO 대기·메모리 최대(하루 RRD), 루트 디스크, 메모리 할당률, vCPU/코어, VM 수, 디스크 불량·마모, 업데이트, 문제 |
| 타임라인 | 시각순 이벤트, 등급·출처·검색·시간대 거르기 |
| 로그 분석 | 오류 유형별 묶음 (숫자·주소·ID 를 지워 같은 메시지끼리) |
| 비교 | 이전 → 이후 번들 차이 |
| 환경 · 파일 | 버전·서버·연결·클러스터 구성·PBS·컨테이너, 번들 안 파일 보기·검색 |

**내보내기**: 고객 보고서(HTML — 요약·원인 분석·점검 결과·노드 현황), AI 분석용 요약(마크다운 — 환경·원인·점검 결과·로그 유형·위험 이벤트, 사내 LLM 에 붙여 추가 분석).

### 3.3 원인 추정 규칙

| 원인 | 묶는 근거 |
|---|---|
| 노드 다운 — corosync 단절 / 하드웨어·전원 / 원인 미상 | 노드 오프라인 + corosync 링크 다운·서비스 실패 / BMC 이상·무응답 (그 노드의 Ceph OSD down 은 결과로 묶음) |
| 클러스터 쿼럼 상실 | 쿼럼 없음 + 노드 오프라인 + corosync 로그 |
| 노드 메모리 부족 (과할당) | OOM 로그 + 메모리 최대 90%↑ + 실행 중 VM 메모리 할당 > 물리 메모리 |
| MOAVI 서버 메모리 부족 | 컨테이너 재시작 + 메모리 부족·종료 코드 137 |
| 디스크 장애 | SMART 불량 · SSD 남은 수명 20%↓ · I/O 오류 로그 · 파일시스템 오류 · ZFS 이상 · OSD down · BMC 디스크 이상 (노드별) |
| 저장 공간 부족으로 작업 실패 | 스토리지·thin·데이터스토어·루트 가득 참 + 백업·복제·PBS 작업 실패 |
| 백업 체계 점검 | 백업 실패 · 백업 작업 미포함 VM · 3일 넘은 백업 그룹 · PBS 작업 실패 |
| MOAVI 서비스 장애 | 웹 5xx · 컨테이너 중지 + DB 연결 실패 · 디스크 부족 · 메모리 부족 |
| 시간 동기화 | 노드·서버 시간 차이 · NTP 미동기 + TLS 오류 |
| Ceph 데이터 보호 저하 | HEALTH_WARN/ERR · OSD down/out · 복제 수 3 미만·min_size 2 미만 · Ceph 로그 |
| 하드웨어 이상 | BMC 보고 (전압·전원·팬·온도·메모리·디스크) — 부품별 조치 (예: VBAT → CMOS 배터리 교체) |
| 패키지 저장소 문제 | 구독 없이 Enterprise 저장소 + 저장소 접근 실패 로그 |
| 스토리지 병목 · 버전 불일치 | IO 대기 5%↑ / 노드 간 Proxmox 버전 차이 |

### 3.4 개별 점검 (요약)

- **Proxmox**: 쿼럼·노드·Ceph·HA·스토리지 상태·사용률, 루트 디스크, SMART·SSD 마모, ZFS 상태·오류, LVM thin 데이터·메타데이터, 핵심 서비스(corosync·pve-cluster·pveproxy·HA·chrony…), IO 대기·CPU·메모리·부하(하루), 메모리·vCPU 과할당, 업데이트 대기, 구독 없는 Enterprise 저장소·저장소 오류, 새 커널 설치 후 재부팅 안 함, 복제 실패, 시간 차이·시간대, 노드 간 버전·커널 차이, 실패한 작업, 클러스터 로그 오류
- **모범 사례**: 2노드 클러스터(QDevice), corosync 링 1개, 노드 3대 미만 HA, Ceph 풀 복제 수·min_size·사용률, OSD down/out·사용률, 백업 작업 미포함 VM, 꺼진 백업·복제 작업, 잠긴 VM
- **로그 패턴**: OOM, 디스크 I/O, corosync, 쿼럼·pmxcfs, ZFS, 커널 멈춤·충돌, Ceph, 파일시스템, 인증서·TLS, 패키지 저장소, 네트워크 링크 다운, 백업 실패
- **PBS**: 데이터스토어 사용률·오류·예상 가득 참 날짜, 동기화·검증·정리·테이프 작업 실패, 쓸 수 있는 테이프 없음, 드라이브 없음, 3일 넘은 백업 그룹, GC 실패
- **MOAVI·서버**: 서버 메모리·부하·디스크, 백엔드 무응답, 하드웨어 이상·BMC 오류·알림 메일 실패, 웹 서버 반복 오류, 컨테이너 중지·재시작·헬스체크, NTP, 웹 5xx, 인증서 만료, 컨테이너 로그 오류(DB·디스크·메모리)

새 규칙은 파일 안의 `RULES`(개별)·`DIAGNOSES`(원인 추정) 목록에 추가합니다.

## 4. 비밀값 처리

- 비밀번호·토큰·키·비밀(`*PASSWORD*`, `*SECRET*`, `*TOKEN*`, `*_KEY*`, `apiKey` 등), URL 안의 자격 증명(`https://사용자:비밀번호@`),
  `Bearer`·`PVEAPIToken` 값은 `***` 로 바꿉니다.
- 저장된 연결 토큰·SSH 키·BMC·MCP·스토리지 비밀번호는 원래 암호화돼 있고, 번들에는 그 값 자체를 넣지 않습니다.
- 보내기 전에 압축을 풀어 내용을 확인할 수 있습니다 (`tar -tzf …` / ZIP 열기).

## 5. 소스

| 파일 | 역할 |
|---|---|
| `overlay/src/app/api/v1/moavi/support-bundle/route.ts` | 화면 번들 만들기 (ZIP) |
| `overlay/src/components/moavi/SupportBundleTab.tsx` | 설정 > 지원 번들 |
| `overlay/src/lib/moavi/support/redact.ts` | 비밀값 가리기 |
| `overlay/src/lib/moavi/support/logRing.ts` | 웹 서버 로그 보관 (서버 시작 때 켬) |
| `scripts/install-moavi.sh` (`install_support_tool`) | 서버 명령 `moavi-support` 설치 |
| `tools/support-analyzer.html` | 지원 번들 분석 도구 (매커스 기술 지원용) |

---

## English summary

Two bundles for MAKUS support (support@makussystems.co.kr):

1. **Web UI bundle (ZIP)** — *Settings → Support Bundle* (administrators, default tenant, audited): manifest (version, host, runtime, env var names), connections (no tokens), optional per-connection diagnostics, Proxmox VE (cluster, HA, Ceph, cluster log, failed tasks, per-node status, packages, storage, network, subscription, optional syslog) and PBS (datastores, jobs, tape, failed tasks, optional syslog) read over the API, backend status, hardware (BMC) monitoring, integrations (MCP, AI checks, Pure Storage), all settings (secrets masked, large values omitted), recent alerts, optional audit log, web server logs. Logs, tasks, alerts, BMC events, migrations and audit records are collected for a **time range** (presets 1 h–7 days or a custom start/end, at most 7 days); node journals cover the whole range (up to 150,000 lines per node).
2. **Server bundle (tar.gz)** — `sudo moavi-support [--since T] [--until T] [--days 1-7] [--tail N|all]` (range up to 7 days) on the MOAVI server (installed by the installer): system info, Docker info, container status, logs and inspect output, compose config and `.env` (masked), network checks, proxy config and certificate details (no private key), install log, Docker daemon log, dmesg. Saved to `/var/tmp`, readable by root only.

**Analyzer** — `moavi/tools/support-analyzer.html`: open in a browser and drop one or more bundles. Everything runs locally in the browser (no upload, no internet, no libraries). It flags critical/warning/info findings with evidence links (file, line, text) across MOAVI, connection diagnostics, Proxmox, system logs, PBS, hardware, web server logs and the server bundle, and offers an environment summary and a searchable file viewer.

Passwords, tokens, keys, secrets, URL credentials and Bearer/PVE tokens are replaced with `***`. Review the contents before sending.
