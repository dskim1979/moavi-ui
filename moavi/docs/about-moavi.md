# MOAVI 와 ProxCenter

## 한 줄 요약

**MOAVI 는 오픈소스 ProxCenter(커뮤니티판, AGPL-3.0)를 포크해, (주)매커스시스템즈가 국내 운영에 맞게 고치고 필요한 기능을 더한 제품입니다. DRS·사이트 복구 등 백엔드가 필요한 기능은 매커스 엔진(`moavi-engine`)이 처리합니다.**

## 왜 만들었나 — ProxCenter 위에 국내 운영에 필요한 기능을 더해

오픈소스 ProxCenter 는 잘 만들어진 Proxmox VE 관리 화면입니다. MOAVI 는 이를 바탕으로, 국내 기관·기업의 운영 환경에 필요한 기능을 매커스가 개발해 더한 제품입니다.

| 국내에서 필요한 것 | MOAVI 가 하는 것 |
|---|---|
| 자동 부하 분산·재해 복구 등의 국내 공급·지원 | **매커스 엔진** — ProxCenter 에도 있는 DRS, 사이트 복구, 마이크로세그, 롤링 업데이트, 복원 훈련 등을 원제작자의 비공개 백엔드 없이 처리 |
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

## 원본에서 온 기능과 매커스가 더한 기능

**ProxCenter 에서 온 것** — 화면의 뼈대와 바탕 기능

| 구분 | 기능 |
|---|---|
| 바탕 기능 | 다중 클러스터 인벤토리, 대시보드, 콘솔, 스토리지·Ceph, PBS 관리, 네트워크 토폴로지, 방화벽 규칙, 2단계 인증·로그인 잠금 |
| 엔진이 있어야 동작하는 기능의 화면 | DRS·호스트 비우기, GPU 관리, 사이트 복구, 마이크로세그멘테이션, sFlow 트래픽 분석, 방화벽 로그 전달, 경보·통지, 변경 추적, 롤링 업데이트, 백업 복원 훈련, 보고서, AI 도우미, LDAP 로그인 |

위 두 번째 줄의 기능은 ProxCenter 에도 있습니다. MOAVI 는 원제작자의 비공개 백엔드(orchestrator)를 쓰지 않고, 매커스 엔진(`moavi-engine`, 상용 라이선스)이 그 자리에서 처리합니다.

**민간용 1.2.x 에서 쓸 수 있고 ProxCenter v1.6.0 에도 있는 것** — GS 인증 시험 버전 1.1.x 에는 없습니다

| 영역 | 기능 |
|---|---|
| 쿠버네티스 *(별도 라이선스)* | 클러스터 만들기(k3s·RKE2)와 등록, 자원 조회·조작, etcd·Velero 백업, 보안 점검 — [매뉴얼](manual/kubernetes.md) |
| 네트워크 | SDN 편집(존·VNet·서브넷), 마이크로세그 자동 할당 *(엔진)* |
| 컨테이너(LXC) | 클러스터 간 이동, 복제·재해 복구 *(엔진)* |
| 운영 편의 | 초기 설정 파일(cloud-init) 덧붙이기, 백업(복구 지점) 삭제 |

**매커스가 고치거나 늘린 것**

| 영역 | 내용 |
|---|---|
| 한국어 | 한국어 기본 화면, 번역 다듬기, 한국어 경보·메일 |
| 다른 하이퍼바이저 | VMware vSphere·Hyper-V·Nutanix AHV·Citrix XenServer 를 같은 인벤토리에서 — 호스트·VM 사용량, 전원·스냅샷, vCenter 경보, 이관·복제 현황 |
| GPU | vGPU 호스트 준비(점검·자동 설정) |
| 스토리지·백업 | SAN 공유 스토리지 마법사, 노드 디스크 수명·SMART 감시, 백업 콘솔 |
| 보안 | 보안 정책(비밀번호·세션 시간 제한·로그인 잠금), 접속 허용 IP, HTTPS 기본, 업데이트 서명 확인 |
| 관리 서버 이중화 | 2대 액티브-스탠바이 구성 — DB 실시간 복제·가상 IP·자동 전환 |
| 운영 편의 | 지원 번들, 여러 복구 지점 한꺼번에 삭제 |
| 설치 | HTTPS 프록시까지 구성하는 한 줄 설치, 격리망(오프라인) 설치 묶음 |
| 라이선스 | 설치·클러스터에 묶어 인터넷 없이 활성화하는 오프라인 라이선스 |

**매커스가 추가한 것**

| 영역 | 기능 |
|---|---|
| 하드웨어 감시 | 서버 BMC(Redfish — Dell iDRAC·HPE iLO·Lenovo XCC·Supermicro 등), UPS(SNMP), VM 상태 점검(예기치 않은 종료 감지) |
| 한국형 보고서 | 공공기관 양식(운영 현황, 자원 사용·증설 검토, 가상서버 자원 대장), 한글(HWPX)·워드·엑셀 내려받기 |
| 사이징 보고서 | VM·노드 1분 단위 실측(IOPS 5분), 최대 부하 시점과 원인 VM, 필요한 CPU·메모리·노드 수(N+1) |
| 줄일 수 있는 VM | 할당만 하고 놀고 있는 메모리·vCPU 를 판단 정책(기간·평균/p95/최대·여유율·최소 절감량·제외)으로 찾고, VM 마다 판단 근거와 회수량, 보고서까지 |
| Proxmox 로 복제·DR | VMware·Citrix XenServer VM 을 멈추지 않고 Proxmox 에 예약 복제(변경분만), 테스트 VM·예약 DR 훈련·운영으로 전환 |
| AI·외부 연동 | MOAVI MCP 서버, 외부 MCP 연동, AI 정기 점검, Pure Storage(FlashArray·FlashBlade) 연동 |
| 관제 화면 | 클러스터·서버·경보를 한눈에 보는 전체 화면 (지도 보기·서버 보기) |
| VMware 호스트 이동 | vCenter 안에서 켜진 VM 을 다른 ESXi 호스트·데이터스토어로 (vMotion, 사전 검사 뒤 이동, 작업 센터에서 진행 확인 — vCenter 7.0.3 에서 확인) |
| 쿠버네티스 *(별도 라이선스)* | 서버가 멈추면 함께 멈추는 앱 계산, 인터넷 없는 곳에 클러스터를 설치하는 묶음 |
| 운영 편의 | 사이드바 메뉴 숨김 |
| 라이선스 | 30일 평가판, 커뮤니티·스탠다드·엔터프라이즈 판 |

구분은 ProxCenter v1.6.0 공개 소스와 비교한 것입니다. ProxCenter 는 별도 제품으로 계속 바뀌므로 최신 기능은 [ProxCenter](https://github.com/adminsyspro/proxcenter-ui) 에서 확인하세요.

- 원래 ProxCenter 커뮤니티판에 있던 기능은 모두 무료 그대로입니다.

## 화면으로 보기

MOAVI 의 주요 화면입니다. 모두 데모의 예시 데이터이며 실제 고객 정보가 아닙니다. 쿠버네티스 라이선스가 있으면 왼쪽 메뉴에 **쿠버네티스**가 더 나옵니다.

ProxCenter 에서 온 화면을 고친 것과 매커스가 추가한 것이 함께 있으며, 구분은 위 표를 보세요. *(엔진)* 표시는 매커스 엔진이 있어야 동작하는 기능입니다. 화면 소스는 이 저장소에 AGPL-3.0 으로 공개하고, 엔진은 공개하지 않습니다.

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
