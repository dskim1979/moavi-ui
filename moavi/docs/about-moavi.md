# MOAVI 와 ProxCenter

## 한 줄 요약

**MOAVI 는 오픈소스 ProxCenter(커뮤니티판, AGPL-3.0)를 포크한 뒤, 오픈소스에 없는 DRS·사이트 복구(SRM) 등 고급 기능을 (주)매커스시스템즈가 자체 엔진(`moavi-engine`)으로 새로 개발하고, 국내 고객 지원을 위해 한국형으로 만든 제품입니다.**

## 왜 만들었나 — ProxCenter 위에 국내 운영에 필요한 기능을 더해

오픈소스 ProxCenter 는 잘 만들어진 Proxmox VE 관리 화면입니다. MOAVI 는 이를 바탕으로, 국내 기관·기업의 운영 환경에 필요한 기능을 매커스가 개발해 더한 제품입니다.

| 국내에서 필요한 것 | MOAVI 가 더한 것 |
|---|---|
| 자동 부하 분산·재해 복구 등 고급 기능 | **매커스 자체 엔진** — DRS, 사이트 복구(SRM), 마이크로세그, 롤링 업데이트, 복원 훈련 등 (아래 표) |
| 한국어 운영 | 한국어 기본 화면, 긴 문구 정리, 한국어 경보·메일 |
| 국내 보고 양식 | **한국형 보고서** — 공공기관 양식, 한글(HWPX)·워드·엑셀·PDF |
| 인터넷이 없는 격리망 운영 | **격리망 설치·오프라인 라이선스** — 인터넷 없이 설치·활성화 |
| 서버 하드웨어·UPS·스토리지 감시 | BMC(Redfish)·UPS·디스크 수명·SAN·Pure Storage 감시 |
| 국내 보안 요구 | 보안 정책(비밀번호·세션·잠금·2단계 인증), HTTPS 기본 |

## 구성과 라이선스

| 구성 | 출처 | 라이선스 | 공개 |
|---|---|---|---|
| 화면(`moavi-frontend`) | ProxCenter 커뮤니티판을 포크해 매커스가 수정 | **AGPL-3.0** | github.com/dskim1979/moavi-ui |
| 엔진(`moavi-engine`) | **매커스가 자체 개발한 별도 프로그램** | 매커스 상용 라이선스 | 비공개 |

- 화면은 원저작자 고지를 유지하고 AGPL-3.0 으로 공개합니다 ("Based on ProxCenter").
- 엔진은 화면과 HTTP API(원래 orchestrator 자리)로만 연결되는 별도 프로그램입니다.
- ProxCenter 원제작자의 비공개 백엔드(orchestrator)는 쓰지 않습니다.

## 매커스가 새로 개발한 기능

**자체 엔진(`moavi-engine`)으로 개발한 기능** — 별도 프로그램, 상용 라이선스

| 영역 | 기능 |
|---|---|
| 자원 최적화 | DRS 자동 부하 분산·규칙(선호도·반선호도), 호스트 비우기(유지보수 모드), GPU 관리(패스스루·vGPU 할당, vGPU 호스트 준비, GPU 부하 측정) |
| 재해 복구 | 사이트 복구(SRM) — 클러스터 간 복제, 시험·실제 장애 조치, 역복제, 복제 스냅숏 관리 |
| 네트워크 보안 | 마이크로세그멘테이션(관찰·차단·제안, 나가는 방향 제어, IP 필터, 여러 클러스터 공유 정책), sFlow 트래픽 분석, 방화벽 로그 전달기 |
| 운영 | 경보·통지(메일·채널)·인시던트, 변경 추적, CVE 취약점 검사, 롤링 업데이트(Proxmox VE·PBS), 백업 복원 훈련, LDAP 로그인 |
| 보고 | 한국형 보고서 — 공공기관 양식(운영 현황, 자원 사용·증설 검토, 가상서버 자원 대장), 한글(HWPX)·워드·엑셀·PDF |
| AI | AI 운영 도우미, AI 정기 점검, MOAVI MCP 서버·토큰, 외부 MCP 연동, 승인형 VM 배포(AI·MCP 요청, 노드 자동 추천) |
| 라이선스 | 오프라인 라이선스(설치·클러스터에 묶음, 인터넷 없이 활성화), 30일 평가판, 커뮤니티·스탠다드·엔터프라이즈 판 |

**화면(AGPL)에 더한 기능** — 이 저장소에 소스 공개, 모든 판 무료

| 영역 | 기능 |
|---|---|
| 한국어 | 한국어 기본 화면, 긴 문구 정리, 한국어 경보·메일 |
| 하드웨어 감시 | 서버 BMC(Redfish — Dell iDRAC·HPE iLO·Lenovo XCC·Supermicro 등) 상태, UPS(SNMP), 노드 디스크 수명·SMART, VM 상태 점검(예기치 않은 종료 감지) |
| 스토리지 | SAN 공유 스토리지 마법사, Pure Storage(FlashArray·FlashBlade) 연동 |
| 백업 | 백업 콘솔(PBS 대시보드·데이터 절감률·정책·복제·테이프·데이터스토어·복원 지점), 미리 읽기 |
| 보안 | 보안 정책(비밀번호·세션 시간 제한·로그인 잠금·2단계 인증), 로그인 유지 선택·미사용 자동 로그아웃, HTTPS 기본 |
| 운영 편의 | 대시보드 부하·Ceph 이력, 지원 번들, 사이드바 메뉴 숨김, 릴리스 이력·업데이트 알림 |
| 설치 | 한 줄 설치, 격리망(오프라인) 설치 묶음, HTTPS 프록시 자동 구성 |

**민간용 1.2.x 에서 더한 기능** — GS 인증 버전 1.1.x 에는 없습니다

| 영역 | 기능 |
|---|---|
| 쿠버네티스 *(별도 라이선스)* | 클러스터 만들기(k3s·RKE2)와 등록, 인터넷 없는 곳 설치 묶음, 서버·VM·앱 연결 보기, 보안 점검·백업 — [매뉴얼](manual/kubernetes.md) |
| 네트워크 | SDN 편집(존·VNet·서브넷), 마이크로세그 자동 할당 *(엔진)* |
| 컨테이너(LXC) | 클러스터 간 이동, 복제·재해 복구 *(엔진)* |
| 운영 편의 | 초기 설정 파일(cloud-init) 덧붙이기, 복구 지점 한꺼번에 정리 |

- 원래 ProxCenter 커뮤니티판에 있던 기능은 모두 무료 그대로입니다.

## 화면으로 보기

매커스가 새로 만들거나 크게 바꾼 화면입니다. 모두 데모의 예시 데이터이며 실제 고객 정보가 아닙니다. 쿠버네티스 라이선스가 있으면 왼쪽 메뉴에 **쿠버네티스**가 더 나옵니다.

화면의 뼈대와 인벤토리·대시보드·네트워크 등 바탕 기능은 ProxCenter 에서 왔고, 그 위에 아래 기능을 더했습니다. *(엔진)* 표시는 매커스 자체 엔진이 있어야 동작하는 기능입니다. 화면 소스는 이 저장소에 AGPL-3.0 으로 공개하고, 엔진은 공개하지 않습니다.

### 통합 관제

**관제 화면** — 지사·서버·VM 상태와 경보를 지도 한 장에서 봅니다.

![관제 화면](assets/features/noc.webp)

**데이터센터 지도** — 사이트 위치와 부하를 대시보드에서 봅니다.

![데이터센터 지도](assets/features/dashboard-map.webp)

### 하드웨어 감시

**서버 BMC** — Dell iDRAC·HPE iLO·Lenovo XCC 등의 온도·팬·전원·전력을 읽습니다.

![서버 BMC](assets/features/hardware-bmc.webp)

**UPS** — 배터리·부하·남은 시간을 감시합니다.

![UPS](assets/features/hardware-ups.webp)

### 다른 하이퍼바이저

**통합 인벤토리** — VMware 등 다른 하이퍼바이저를 Proxmox 와 같은 트리에서 관리합니다.

![통합 인벤토리](assets/features/hypervisors.webp)

### 재해 복구 *(엔진)*

**VMware → Proxmox DR** — 운영 중인 VMware VM 을 Proxmox 로 복제하고 장애 때 전환합니다.

![VMware → Proxmox DR](assets/features/dr-vmware.webp)

**Proxmox 클러스터 간 DR** — 두 사이트의 복제 상태를 구성도로 봅니다.

![Proxmox 클러스터 간 DR](assets/features/dr-proxmox.webp)

### 백업

**백업 콘솔** — 보호율·성공률·데이터 절감·다음 일정을 한 화면에서 봅니다.

![백업 콘솔](assets/features/backup-console.webp)

### 네트워크 보안 *(엔진)*

**보안 현황** — 방화벽 없는 VM 과 막힌 흐름을 점수와 함께 보여 줍니다.

![보안 현황](assets/features/network-security.webp)

**이상 트래픽** — 평소와 다른 통신을 찾아 조치를 권합니다.

![이상 트래픽](assets/features/traffic-anomaly.webp)

### 자원 최적화 *(엔진)*

**DRS** — 서버 부하를 비교해 옮기면 좋은 VM 을 권합니다.

![DRS](assets/features/drs.webp)

### 보고서 *(엔진)*

**한국형 보고서** — 공공기관 양식으로 만들어 PDF·한글·워드·엑셀로 내려받습니다.

![한국형 보고서](assets/features/report.webp)

### AI·외부 연동

**AI 운영 도우미** — 인프라 상태를 조회해 한국어로 답합니다.

![AI 운영 도우미](assets/manual/screens/ai-panel.webp)

**MCP·Pure Storage 연동** — 외부 시스템을 등록해 AI 가 함께 조회합니다.

![MCP·Pure Storage 연동](assets/manual/screens/settings-mcp.webp)

직접 써 보기: [demo.makussystems.co.kr](https://demo.makussystems.co.kr)
