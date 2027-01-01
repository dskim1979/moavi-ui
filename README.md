<p align="center">
  <img src="moavi/assets/moavi-logo.svg" alt="MOAVI" width="360">
</p>

<p align="center">
  <strong>Proxmox VE 기반 서버 가상화 통합 운영·관리 플랫폼</strong><br>
  흩어진 가상화 서버를, 하나로 모아.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Proxmox%20VE-8.x%20%7C%209.x-0A2A66" alt="Proxmox VE">
  <img src="https://img.shields.io/badge/UI-AGPL--3.0-1668E3" alt="UI License: AGPL-3.0">
  <img src="https://img.shields.io/badge/Engine-Commercial-0A2A66" alt="Engine License: Commercial">
  <a href="https://github.com/dskim1979/moavi-ui/actions/workflows/moavi-images.yml"><img src="https://github.com/dskim1979/moavi-ui/actions/workflows/moavi-images.yml/badge.svg" alt="MOAVI images"></a>
  <a href="https://dskim1979.github.io/moavi-ui/"><img src="https://img.shields.io/badge/%EB%A7%A4%EB%89%B4%EC%96%BC-Online-1668E3" alt="온라인 매뉴얼"></a>
</p>

---

## 개요

**MOAVI(모아비)**는 Proxmox VE 가상화 인프라를 웹 브라우저에서 통합 모니터링·운영·관리하는 플랫폼입니다.
별도 클라이언트나 에이전트 설치 없이 여러 사이트·클러스터의 노드, 가상머신(VM), 컨테이너(LXC), 스토리지,
네트워크, 백업, GPU 를 하나의 화면에서 다룹니다. VMware vSphere·Hyper-V·Nutanix AHV·Citrix XenServer 도 같은 인벤토리에서 관리하고,
Proxmox 로 이관하거나 운영 중 복제해 DR·개발·테스트 환경으로 씁니다.

- 개발·공급: **(주)매커스시스템즈 MAKUS SYSTEMS**

## 화면

<p align="center">
  <a href="moavi/docs/assets/manual/screens/network-onepage-zone.webp"><img src="moavi/docs/assets/manual/screens/network-onepage-zone.webp" alt="네트워크 보안 현황" width="100%"></a><br>
  <sub><b>네트워크 보안 현황</b> — 막힌 통신·적용 대기·VM 방화벽·이상 트래픽과 영역 간 통신 흐름을 한 화면에서 보고, 이상 탐지에서 바로 막습니다.</sub>
</p>

<table>
  <tr>
    <td width="50%" valign="top"><img src="moavi/docs/assets/features/noc.webp" alt="관제 화면"><br><sub><b>관제 화면</b> — 지사·서버·VM 상태와 경보를 지도 한 장에서</sub></td>
    <td width="50%" valign="top"><img src="moavi/docs/assets/features/dashboard-map.webp" alt="대시보드"><br><sub><b>대시보드</b> — 데이터센터 지도와 클러스터·VM·알림·백업 요약</sub></td>
  </tr>
  <tr>
    <td valign="top"><img src="moavi/docs/assets/manual/screens/network-path-search.webp" alt="정책 및 경로 검색"><br><sub><b>정책 및 경로 검색</b> — 이 통신이 어디서 막히는지, 어떤 규칙 때문인지 흐름 지도에서 찾기</sub></td>
    <td valign="top"><img src="moavi/docs/assets/features/traffic-anomaly.webp" alt="이상 트래픽"><br><sub><b>이상 트래픽</b> — 평소와 다른 통신을 찾아 조치를 권함</sub></td>
  </tr>
  <tr>
    <td valign="top"><img src="moavi/docs/assets/features/hypervisors.webp" alt="다른 하이퍼바이저"><br><sub><b>다른 하이퍼바이저</b> — VMware·Hyper-V·Nutanix·Citrix XenServer 를 같은 트리에서</sub></td>
    <td valign="top"><img src="moavi/docs/assets/features/dr-vmware.webp" alt="VMware → Proxmox DR"><br><sub><b>VMware → Proxmox DR</b> — 운영 중 복제, 테스트 VM·DR 훈련·운영 전환</sub></td>
  </tr>
  <tr>
    <td valign="top"><img src="moavi/docs/assets/features/hardware-bmc.webp" alt="하드웨어 상태"><br><sub><b>하드웨어 상태</b> — 서버 BMC 온도·팬·전원·전력과 UPS</sub></td>
    <td valign="top"><img src="moavi/docs/assets/features/backup-console.webp" alt="백업 콘솔"><br><sub><b>백업 콘솔</b> — 보호율·성공률·데이터 절감·다음 일정</sub></td>
  </tr>
  <tr>
    <td valign="top"><img src="moavi/docs/assets/features/report.webp" alt="한국형 보고서"><br><sub><b>한국형 보고서</b> — 공공기관 양식, PDF·한글·워드·엑셀</sub></td>
    <td valign="top"><img src="moavi/docs/assets/manual/screens/resource-analysis.webp" alt="자원 분석"><br><sub><b>자원 분석·사이징</b> — 1분 단위 실측으로 최대 부하 시점과 원인 VM</sub></td>
  </tr>
  <tr>
    <td valign="top"><img src="moavi/docs/assets/features/drs.webp" alt="DRS"><br><sub><b>DRS</b> — 서버 부하를 비교해 옮기면 좋은 VM 을 권함</sub></td>
    <td valign="top"><img src="moavi/docs/assets/manual/screens/ai-panel.webp" alt="AI 운영 도우미"><br><sub><b>AI 운영 도우미</b> — 인프라 상태를 직접 조회해 근거와 함께 한국어로 답변</sub></td>
  </tr>
</table>

모두 데모의 예시 자료이며 실제 고객 정보가 아닙니다. 기능별 화면 설명은 [온라인 매뉴얼](https://dskim1979.github.io/moavi-ui/)에 있습니다.

## ProxCenter 기반 (Based on ProxCenter)

MOAVI 는 오픈소스 [ProxCenter](https://github.com/adminsyspro/proxcenter-ui) 커뮤니티판(AGPL-3.0)을 포크해 만들었습니다.
화면의 뼈대와 많은 기능은 ProxCenter 에서 왔고, (주)매커스시스템즈가 국내 운영에 맞게 고치고 필요한 기능을 더했습니다.

**ProxCenter 에서 온 것** — 화면의 뼈대와 바탕 기능

| 구분 | 기능 |
|---|---|
| 바탕 기능 | 다중 클러스터 인벤토리, 대시보드, 콘솔, 스토리지·Ceph, PBS 관리, 네트워크 토폴로지, 방화벽 규칙, 2단계 인증·로그인 잠금 |
| 엔진이 있어야 동작하는 기능의 화면 | DRS·호스트 비우기, GPU 관리, 사이트 복구, 마이크로세그멘테이션, sFlow 트래픽 분석, 방화벽 로그 전달, 경보·통지, 변경 추적, 롤링 업데이트, 백업 복원 훈련, 보고서, AI 도우미, LDAP 로그인 |

위 두 번째 줄의 기능은 ProxCenter 에도 있습니다. MOAVI 는 원제작자의 비공개 백엔드(orchestrator)를 쓰지 않고, 매커스 엔진(`moavi-engine`, 상용 라이선스)이 그 자리에서 처리합니다.

**민간용 1.2.x 에서 쓸 수 있고 ProxCenter v1.6.0 에도 있는 것** — GS 인증 시험 버전 1.1.x 에는 없습니다

| 영역 | 기능 |
|---|---|
| 쿠버네티스 *(별도 라이선스)* | 클러스터 만들기(k3s·RKE2)와 등록, 자원 조회·조작, etcd·Velero 백업, 보안 점검 — [매뉴얼](moavi/docs/manual/kubernetes.md) |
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
| Proxmox 로 복제·DR | VMware·Citrix XenServer VM 을 멈추지 않고 Proxmox 에 예약 복제(변경분만), 테스트 VM·예약 DR 훈련·운영으로 전환 |
| AI·외부 연동 | MOAVI MCP 서버, 외부 MCP 연동, AI 정기 점검, Pure Storage(FlashArray·FlashBlade) 연동 |
| 관제 화면 | 클러스터·서버·경보를 한눈에 보는 전체 화면 (지도 보기·서버 보기) |
| VMware 호스트 이동 | vCenter 안에서 켜진 VM 을 다른 ESXi 호스트·데이터스토어로 (vMotion, 사전 검사 뒤 이동, 작업 센터에서 진행 확인 — vCenter 7.0.3 에서 확인) |
| 쿠버네티스 *(별도 라이선스)* | 서버가 멈추면 함께 멈추는 앱 계산, 인터넷 없는 곳에 클러스터를 설치하는 묶음 |
| 운영 편의 | 사이드바 메뉴 숨김 |
| 라이선스 | 30일 평가판, 커뮤니티·스탠다드·엔터프라이즈 판 |

구분은 ProxCenter v1.6.0 공개 소스와 비교한 것입니다. ProxCenter 는 별도 제품으로 계속 바뀌므로 최신 기능은 [ProxCenter](https://github.com/adminsyspro/proxcenter-ui) 에서 확인하세요.

- 원래 ProxCenter 커뮤니티판에 있던 기능은 모두 무료 그대로입니다.
- 자세히: [MOAVI 와 ProxCenter](moavi/docs/about-moavi.md)
- 화면 캡처: [주요 기능 화면으로 보기](moavi/docs/about-moavi.md#화면으로-보기)

## 주요 기능

| 영역 | 기능 |
|---|---|
| 통합 관리 | 다중 클러스터·사이트 통합 콘솔, 인벤토리·토폴로지, Ceph 모니터링 |
| 가상머신 운영 | VM/LXC 생성·운영, 웹 콘솔(noVNC·SPICE), 템플릿·클라우드 이미지 |
| **GPU** | 클러스터 통합 GPU 인벤토리·사용률(대시보드 위젯), **GPU 관리 화면** — 패스스루·vGPU 할당·해제, **vGPU 호스트 준비**(IOMMU·nouveau 차단·dkms·vGPU 도우미·SR-IOV 점검과 자동 설정) |
| **하드웨어 상태** | 서버 BMC(Dell iDRAC·HPE iLO·Lenovo XCC·Supermicro 등) Redfish 연동 — 종합 상태·온도·팬·전원공급장치·소비 전력·저장 장치·NIC 링크·이벤트 로그 (대시보드 위젯), **UPS**(APC, SNMP v2c — 배터리·부하·전원), **노드 디스크 수명·SMART**(Proxmox API, 인벤토리 노드 디스크 탭 표시), 주기 감시로 이상 시 대시보드 알림·메일, 보고서 반영 |
| **AI 운영 도우미** | 화면 오른쪽 AI 패널 — 인프라·백업·경보·GPU·하드웨어를 직접 조회해 근거와 함께 답변, 사내 LLM(Ollama·vLLM) 연결, 조회 전용·감사 로그 |
| **MCP 연동** | 기관의 다른 시스템(모니터링·로그·자산관리·스토리지 등)이 제공하는 MCP 서버를 등록해 AI 가 함께 조회 — 현재 표준(Streamable HTTP)과 이전 방식(HTTP+SSE) 자동 판별 |
| **Pure Storage 연동** | FlashArray·FlashBlade 용 Fusion MCP 를 **포함** — 화면에서 어레이 주소·API 토큰만 등록하면 접속 확인 후 자동으로 켜짐 (토큰 암호화 저장) |
| **AI 정기 점검** | MCP 연동에 등록한 외부 시스템(벤더 무관)을 AI 가 정해진 주기로 조회만 해서 알림·용량·성능·상태 점검 → **운영 현황 보고서**와 종합 판정에 반영 |
| **한국형 보고서** | 공공기관 보고 양식 — 운영 현황 보고, 자원 사용 현황 및 증설 검토, 가상서버 자원 현황(대장). 실시간 미리보기, **PDF·한글(HWPX)·워드·엑셀** 내려받기, 한국어·영문 |
| **다른 하이퍼바이저 통합** | VMware vSphere·Hyper-V·Nutanix AHV·Citrix XenServer 를 Proxmox VE 와 같은 인벤토리 트리에서 — 호스트·VM 사용량, 전원·스냅샷 관리, vCenter 경보를 MOAVI 알림으로 |
| 마이그레이션 | VMware·Hyper-V·Nutanix·Citrix XenServer → Proxmox VE 이관 (웜 마이그레이션 포함), **이관·복제 현황** 화면(진행 단계·확인 필요·최근 기록), 작업 센터에서 복제 따로 표시 |
| **Proxmox 로 복제 · DR** | VMware·Citrix XenServer VM 은 그대로 운영하고 Proxmox 에 예비본을 예약 복제(매일·매주·N시간마다, 변경분만) — 장애 시 원본 없이 켜기, 그대로 이관으로 전환. 별도 백업·복제 솔루션 없이 DR·개발·테스트 환경 |
| **사이트 복구 · DR 훈련** | 사이트 복구 > VMware → Proxmox DR — **복제 작업**(복제 정책: 예약·RPO 목표·메일, 복제 대상: VM 과 켜는 순서·간격, VM 별 진행률·속도·남은 시간), **테스트 VM**(복제는 계속, 새 MAC, 격리망·VLAN, IP·호스트 이름 바꾸기, 자동 삭제), **운영으로 전환**, **예약 DR 훈련**(매주·매월 → 부팅·게스트 에이전트 확인 → 보고서 → 정리), 그룹 복구. ZFS·LVM-thin·Ceph 는 저장소 스냅샷으로 즉시, thick·공유 LVM 은 전체 복사. 대시보드 '다른 하이퍼바이저 DR' 위젯 |
| **자원 분석 · 사이징 보고서** | 1분 단위 실측으로 평균에 묻히는 최대 부하까지 — 언제 가장 바빴는지, 그때 부하를 만든 VM, 평균·중앙값·p95·최대 비교, 필요한 CPU·메모리·노드 수(N+1)를 판단 지표와 함께. 한글·PDF·워드·엑셀 |
| **줄일 수 있는 VM · 판단 정책** | 할당만 하고 놀고 있는 메모리·vCPU 를 찾아 회수량을 보여 줌 — 사용 기록(7·14·30·90일, 평균·p95·최대)에 여유율·최소 절감량·최소 기록 일수·제외 태그/VM 을 정책으로 정해 판단(보수적·표준·적극적). VM 마다 판단 근거 그래프와 계산식, 판단 보류·유지 사유, 정책 변경은 감사 기록, 리소스 화면·자원 용량 보고서도 같은 정책 |
| 보호 | **백업 콘솔**(PBS 대시보드·데이터 절감률·정책·복제·테이프·데이터스토어·복원 지점), 사이트 복구(Ceph 클러스터 간 복제) |
| **관리 서버 이중화** | MOAVI 관리 서버 2대 액티브-스탠바이 — 대기 서버 1대와 가상 IP 1개, DB 실시간 복제, 주 서버가 멈추면 약 1분 안에 자동 전환. 셸 없이 화면에서 구성(일회용 등록 코드, 격리망용 새 대기 서버 준비 안내) |
| 보안·권한 | 역할 기반 접근제어(RBAC), SSO(OIDC), **감사 로그**(성공뿐 아니라 거절·실패한 요청까지), **보안 정책**(비밀번호·세션 시간 제한·로그인 잠금·2단계 인증), 로그인 유지 선택·미사용 자동 로그아웃, 관리 접속 HTTPS 기본 적용, 저장하는 접속 정보·토큰 암호화와 키 교체, **업데이트 서명 확인**(설치·업그레이드 때 이미지·설치 파일 위변조 확인) |
| 운영 편의 | 사이드바 메뉴 숨김(관리 키), 정보 창의 릴리스 이력·업데이트 알림 |
| 판(에디션) | Community(무료) · Standard · Enterprise — 판마다 쓸 수 있는 기능은 아래 [판(에디션) 비교](#판에디션-비교) |

화면은 한국어(기본)와 영어를 지원합니다. 버전별 변경 내역은 [릴리스](https://github.com/dskim1979/moavi-ui/releases)를 참고하세요.

## 판(에디션) 비교

MOAVI 에는 세 가지 판이 있습니다. Community 는 무료이고, Standard·Enterprise 는 **라이선스**를 활성화해서 씁니다. 판을 바꿔도 다시 설치하지 않습니다 (설정·데이터 유지).

| | **Community** | **Standard** | **Enterprise** |
|---|---|---|---|
| 가격 | 무료 | 유료 (라이선스) | 유료 (라이선스) |
| 관리 노드 수 | 제한 없음 | 최대 3노드 | 구매한 노드 수 |
| 대상 | 소규모·시험·학습 | 소규모 운영 (1~3노드) | 중대형·공공·다중 클러스터 |
| 기본 관리 — 인벤토리·VM/LXC 운영·콘솔·스토리지·네트워크·백업 콘솔·Ceph·대시보드 | ✓ | ✓ | ✓ |
| 하드웨어 감시 — BMC(Redfish)·UPS·디스크 수명·VM 상태 점검 | ✓ | ✓ | ✓ |
| 한국어 화면, 보안 정책(비밀번호·세션·2단계 인증), 지원 번들 | ✓ | ✓ | ✓ |
| 경보·통지(메일·채널)·인시던트 | | ✓ | ✓ |
| 한국형 보고서 (공공기관 양식, 한글·워드·엑셀·PDF) | | ✓ | ✓ |
| LDAP·SSO(OIDC) 로그인, 역할 기반 접근제어(RBAC) | | ✓ | ✓ |
| 작업 센터, 변경 추적 | | ✓ | ✓ |
| 롤링 업데이트(Proxmox VE·PBS), 백업 복원 훈련 | | ✓ | ✓ |
| 다른 하이퍼바이저 통합 관리 (VMware·Hyper-V·Nutanix·Citrix XenServer) | | ✓ | ✓ |
| VMware·Hyper-V·Nutanix·Citrix XenServer → Proxmox 이관, 클러스터 간 이관 | | ✓ | ✓ |
| 자원 사용 분석·하드웨어 사이징 보고서 (1분 실측) | | ✓ | ✓ |
| 전력·탄소 지표, 플랫폼 상태 | | ✓ | ✓ |
| DRS 자동 부하 분산·규칙, 호스트 비우기 | | | ✓ |
| GPU 관리 (패스스루·vGPU 할당, vGPU 호스트 준비) | | | ✓ |
| 네트워크 보안 — 마이크로세그멘테이션·방화벽, sFlow 트래픽 분석, 방화벽 로그 전달 | | | ✓ |
| 재해 복구 — 사이트 복구(클러스터 간 Ceph 복제·장애 조치) | | | ✓ |
| Proxmox 로 복제 — VMware·Citrix XenServer VM 을 그대로 두고 Proxmox 에 예비본(예약 복제·장애 시 켜기·이관으로 전환) | | | ✓ |
| 다른 하이퍼바이저 DR — 복제 작업·테스트 VM·운영으로 전환·예약 DR 훈련·그룹 복구, 대시보드 위젯 | | | ✓ |
| AI 운영 도우미·AI 정기 점검·AI 작업, 예측 경보, 승인형 VM 배포 | | | ✓ |
| 멀티테넌트(MSP), 컴플라이언스, syslog 전달, 화이트 라벨, API 토큰·서비스 계정 | | | ✓ |
| 관리 서버 이중화 — 2대 액티브-스탠바이(DB 실시간 복제·가상 IP·자동 전환) | | | 추가 옵션 |

- **평가판**: 구매하기 전에 **Enterprise 의 모든 기능을 30일 동안** 노드 제한 없이 써 볼 수 있습니다(비용 없음). 설치 코드가 필요하며 support@makussystems.co.kr 또는 파트너에게 요청합니다. 30일이 지난 뒤 라이선스가 없으면 **Community** 로 동작합니다 (데이터·설정은 그대로). 처음부터 Community 만 쓴다면 설치 코드가 필요 없습니다.
- **판 바꾸기**: 설치 코드로 설치한 서버는 **설정 > 라이선스**에서 라이선스를 활성화하면 바로 Standard·Enterprise 로 바뀝니다. 코드 없이 설치한 Community 는 `--upgrade --code <설치 코드>` 로 엔진을 더한 뒤 활성화합니다. 어느 쪽이든 다시 설치하지 않으며 설정·데이터는 그대로입니다.
- **라이선스**: 설치 ID 와 관리하는 Proxmox 클러스터에 묶이며 인터넷 없이(오프라인) 활성화합니다. 영구 라이선스는 유지보수 기간 안에 나온 버전까지, 기간제 라이선스는 그 기간 동안 유료 기능을 씁니다. 노드 수를 넘으면 30일 동안 경고한 뒤 유료 기능을 잠그며, 기본 관리 기능은 판과 관계없이 그대로 동작합니다.
- 원래 ProxCenter 커뮤니티판의 기능과, 화면(AGPL)에 MOAVI 가 더한 기능 중 위 표에서 판이 정해지지 않은 것은 **모든 판에서 무료**입니다.
- 구매·견적: sales@makussystems.co.kr

## 아키텍처

```
  Browser ──HTTPS 443──▶ moavi-proxy (nginx, TLS)
                              │
                              ▼
                       moavi-frontend   web UI + API, AI assistant, MCP, AI checks, reports
                              │
      ┌───────────────┬───────┴───────────┬─────────────────┐
      ▼               ▼                   ▼                 ▼
  moavi-postgres  moavi-engine        moavi-weasyprint  moavi-fusion-mcp ──HTTPS 443──▶ FlashArray / FlashBlade
  (DB)            (license·paid       (PDF)             (Pure Storage MCP, internal only)
                   features, sFlow
                   6343/udp, log 6344)
```

| 컨테이너 | 역할 |
|---|---|
| `moavi-proxy` | TLS 종료(nginx, 이미지 `moavi-proxy` = 공식 nginx 안정판 + 보안 수정). 밖으로 열리는 포트는 443 하나 (80 은 443 으로 전환) |
| `moavi-frontend` (이미지 `moavi-ui`) | 웹 화면 + API — 로그인·권한 확인, AI 운영 도우미 화면, MCP 연동, 하드웨어(BMC)·VM 상태 감시(스케줄러), 보안 정책·세션. 유료 기능은 엔진에 요청 |
| `moavi-postgres` | 설정·이력 DB (이미지 `moavi-postgres` = 공식 PostgreSQL 16 + 보안 수정, 데이터 형식 같음) |
| `moavi-engine` | MOAVI 엔진 (매커스 비공개) — 라이선스 판정(30일 평가판 → 라이선스 없으면 커뮤니티 기능)과 유료 기능, 자원 사용 1분 수집·사이징 집계, sFlow 수집(6343/udp)·방화벽 로그 전달기 수신(6344/tcp). 설치 코드로 설치한 모든 판에 들어감 (코드 없이 설치한 Community 에는 없음) — 예전 `moavi-orchestrator` 자리 |
| `moavi-weasyprint` (이미지 `moavi-pdf`) | PDF 보고서 변환 (나눔 글꼴 포함) |
| `moavi-fusion-mcp` (이미지 `moavi-pure-mcp`) | Pure Storage MCP (FlashArray·FlashBlade). 내부망 전용, 어레이를 등록하기 전에는 대기 |

컨테이너는 MOAVI 내부망(`moavi`)에서 서로 통신합니다. `moavi-frontend` 가 서버 밖으로 연결하는 곳:

| 대상 | 포트 | 용도 | 필요할 때 |
|---|---|---|---|
| Proxmox VE / Proxmox Backup Server API | 8006 / 8007 | 인벤토리·운영·백업 | 항상 |
| Proxmox 노드 SSH | 22 | 온도 센서, vGPU 호스트 준비 등 | 연결 설정에서 SSH 를 켠 경우 |
| 서버 BMC (Redfish) | 443 | 하드웨어 상태·감시 | 하드웨어 등록 시 |
| UPS (SNMP v2c) | 161/UDP | UPS 상태·감시 | UPS 등록 시 |
| LLM (Ollama·vLLM·OpenAI·Anthropic) | 설정한 주소 | AI 운영 도우미·AI 정기 점검 | AI 사용 시 |
| 외부 MCP 서버 | 설정한 주소 | 모니터링·로그·자산관리 등 연동 | MCP 등록 시 |
| VMware vCenter·ESXi / XenServer | 443 | 통합 관리·이관·복제 | 다른 하이퍼바이저 등록 시 |
| Hyper-V (WinRM) / Nutanix Prism | 5985·5986 / 9440 | 통합 관리·이관 | 다른 하이퍼바이저 등록 시 |

**등록할 수 있는 하이퍼바이저 버전**

| 하이퍼바이저 | 등록할 수 있는 버전 | 실제 장비로 확인한 버전 |
|---|---|---|
| VMware vSphere (vCenter·ESXi) | 6.5 이상 (6.5 · 6.7 · 7.0 · 8.0) | vCenter·ESXi 7.0 U3 |
| Microsoft Hyper-V | Windows Server 2016 이상 (2016 · 2019 · 2022 · 2025) | Windows Server 2022 |
| Nutanix AHV | AOS 6.0 이상 | AOS 6.8.1 |
| Citrix XenServer | 7.1 이상 (7.1 · 8.x) | 7.1, 8.3 계열 |

- Citrix XenServer 7.1·7.2 는 등록·현황·오프라인 이관까지이고, 웜 이관과 Proxmox 로 복제는 7.3 이상에서 됩니다
- Proxmox VE 는 8.x·9.x, Proxmox Backup Server 는 3.x·4.x 를 관리합니다. vSphere 9.0 은 아직 확인 전이며, 모든 HTTPS 연결은 TLS 1.2 이상이어야 합니다
- 이관·복제의 디스크 복사는 MOAVI 를 거치지 않고 Proxmox 노드가 원본에 직접 연결합니다 (VMware: ESXi 443·902/TCP)

- 기본은 자체 서명 인증서이며 기관 인증서로 바꿀 수 있음
- 스키마 마이그레이션은 기동 시 자동 수행, Proxmox 쪽에 에이전트 설치 불필요
- 비밀값(연결 토큰·SSH·BMC·MCP·스토리지 토큰)은 DB 에 암호화 저장, 화면·API 로 돌려주지 않음

## 요구 사항

- **호스트**: Linux 64비트 (Ubuntu, Debian, Rocky, AlmaLinux, RHEL), root 권한, NTP 시간 동기화
- **사양**: 최소 2 vCPU · 메모리 4GB · 디스크 40GB / 권장 4 vCPU · 8GB · 100GB (노드 50대·VM 1,000대 이하)
- **포트**: 443 인바운드(80 은 선택) / Proxmox VE 8006 아웃바운드 (선택: PBS 8007, SSH 22, BMC·스토리지 443, UPS SNMP 161/UDP, SMTP·LDAP·LLM·MCP 등)
- **Proxmox**: Proxmox VE 8.x, 9.x
- 자세한 사양·전체 포트 표: [설치 요구 사항 · 방화벽 포트](moavi/docs/requirements.md)

## 설치

모든 판이 **같은 설치 스크립트**를 씁니다. 화면·PDF·Pure MCP 이미지는 공개 이미지이고, 엔진(`moavi-engine`, 비공개)은 **MOAVI 포털(`partner.makussystems.co.kr`)에서 일회용 설치 코드로** 받습니다. Community 는 엔진 없이(`--community`) 코드 없이 설치할 수 있습니다. Docker 가 없으면 함께 설치됩니다.

### Community 에디션 (무료)

기본 기능을 기간 제한 없이 무료로 씁니다. **설치 코드를 요청할 필요 없이** 한 줄로 설치하며, 엔진 없이 화면만 설치됩니다.

```bash
curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo bash -s -- --community
```

설치 후 `https://<서버>` 에 접속해 첫 관리자 계정을 만듭니다.

- 엔진이 없으므로 유료 기능과 sFlow 수집·방화벽 로그 수신은 쓸 수 없습니다. 모든 계정이 관리자 권한을 가집니다 (권한 관리는 유료 기능).
- 업그레이드: `--upgrade` 만 주면 엔진 없이 그대로 올라갑니다.
- **Standard·Enterprise 로 바꾸기**: 설치 코드를 받아 `--upgrade --code <설치 코드>` 로 엔진을 더한 뒤 **설정 > 라이선스**에서 활성화합니다 (설정·데이터 유지).

- 격리망(인터넷 없음): [GitHub 릴리스 v1.2.3](https://github.com/dskim1979/moavi-ui/releases/tag/v1.2.3)에 붙은 **Community 오프라인 번들**(`moavi-community-offline-<버전>.tar`, 엔진 없이 공개 이미지만)을 받아 설치 서버로 옮긴 뒤

```bash
sha256sum -c moavi-community-offline-1.2.3.tar.sha256
tar -xf moavi-community-offline-1.2.3.tar && sudo bash moavi-community-offline-1.2.3/install-moavi.sh --offline moavi-community-offline-1.2.3
```

### 평가판 (30일, Enterprise 모든 기능)

위 명령에서 `--community` 대신 `--code <설치 코드>` 를 써서 설치합니다. 설치 코드는 support@makussystems.co.kr 또는 파트너에게 요청합니다(비용 없음). 30일이 지난 뒤 라이선스를 활성화하지 않으면 Community 로 동작합니다.

### Standard · Enterprise 에디션

1. 구매하면 (주)매커스시스템즈·파트너에게서 **설치 코드**와 **라이선스**를 받습니다.
2. Community 와 같은 명령으로 설치합니다 (기관 인증서는 `--cert <인증서> --key <개인키>`, 도메인은 `--domain <이름>`).

```bash
curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo bash -s -- --code <설치 코드> --domain moavi.example.go.kr --cert /root/moavi.crt --key /root/moavi.key
```

3. `https://<서버>` 에 접속해 첫 관리자 계정을 만든 뒤 **설정 > 라이선스**에서 라이선스를 활성화합니다 (인터넷 연결 없이 활성화).
4. 코드 없이 설치한 Community 서버는 다시 설치하지 않고 `--upgrade --code <설치 코드>` 로 엔진을 더한 뒤 라이선스를 활성화합니다 (설정·데이터 유지).

- 업그레이드: 라이선스를 활성화한 설치는 코드 없이 라이선스로 MOAVI 포털에 인증해 받습니다.

```bash
curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo bash -s -- --upgrade
```

- 격리망: 매커스·파트너에게 받은 **오프라인 번들**(`moavi-offline-<버전>.tar`)로 `sudo bash install-moavi.sh --offline moavi-offline-<버전>.tar` (설치 중 인터넷에 접속하지 않음)
- 관리 서버 이중화(2대 액티브-스탠바이)는 Enterprise 추가 옵션입니다 — 대기 서버 1대와 가상 IP 1개로 구성합니다 ([설치 안내](install/README.md#관리-서버-이중화-2대-액티브-스탠바이)).

### 공통

- **서명 확인**: 설치·업그레이드는 GitHub 릴리스의 **서명된 릴리스 목록**(`moavi-release.txt`·`.sig`·`.crt`)으로 이미지와 설치 파일이 (주)매커스시스템즈가 낸 것과 같은지 확인한 뒤 진행합니다. 서명이 맞지 않거나 다른 이미지면 설치하지 않고 멈춥니다 (오프라인 번들에도 같은 서명이 들어 있습니다).
- **업그레이드 안전장치**: 업그레이드 전에 설정·이미지·DB·볼륨을 `/opt/moavi/backups/` 에 백업하고, 도중에 실패하면 **자동으로 이전 버전으로 되돌립니다**. 직접 되돌리려면 설치 명령에 `--rollback` 을 줍니다 (최근 백업 2세트 보관).
- **제거**: 설치 명령에 `--uninstall` — 컨테이너와 **데이터(DB·감사 로그·설정)를 모두 지우고** 키·설정 파일·HTTPS 개인키는 덮어써 지웁니다. 되돌릴 수 없으니 먼저 백업하세요. 이중화 구성은 먼저 `sudo moavi-ha uninstall` 로 해제합니다.
- 예전에 받은 **설치 토큰**(`--token <설치 토큰>`)으로도 설치·업그레이드할 수 있습니다. 설치 코드로 한 번 업그레이드하면 서버에 남아 있던 토큰은 지워집니다.
- 설치 코드는 **한 번만** 쓸 수 있고 사용 기한이 있습니다. 설치 중 실패하면 30분 안에 같은 명령을 다시 실행해 이어서 받을 수 있으며, 서버에는 코드·토큰이 남지 않습니다.
- 서버에서 `https://partner.makussystems.co.kr`(MOAVI 포털)과 `ghcr.io` 에 접속할 수 있어야 합니다. 프록시 환경은 `sudo -E` 로 실행합니다.
- 기본은 HTTPS(자체 서명 인증서)이고 HTTP(80) 는 HTTPS 로 넘어갑니다. HTTP 로만 운영하는 선택지는 없습니다.
- 자세히: [설치 안내](install/README.md) (업그레이드·되돌리기·제거) · [설치 요구 사항 · 방화벽 포트](moavi/docs/requirements.md)

| 이미지 (ghcr.io/dskim1979) | 내용 | 소스 |
|---|---|---|
| `moavi-ui` | 화면·API | 이 저장소 `frontend/` (AGPL-3.0) |
| `moavi-pdf` | PDF 보고서 변환 | 이 저장소 `weasyprint/` |
| `moavi-pure-mcp` | Pure Storage Fusion MCP (선택) | 이 저장소 `moavi/fusion-mcp/` (Apache-2.0 원본 빌드) |
| `moavi-engine` | 라이선스 판정·유료 기능 (Standard·Enterprise·평가판, 엔진 없는 Community 에는 없음) | 매커스 비공개 (상용) — MOAVI 포털에서 설치 코드·라이선스로 받음 |

## 개발

```bash
cd frontend
npm ci --legacy-peer-deps
npx prisma generate
cp .env.example .env      # DATABASE_URL 설정 (PostgreSQL 16+)
npm run build:icons
npm run dev               # http://localhost:3000
npx vitest run            # 테스트
```

- `frontend/` 에는 MOAVI 변경이 이미 적용되어 있습니다. ProxCenter 새 버전을 받아 다시 만들 때는 `python3 moavi/scripts/rebrand-moavi.py` 로 MOAVI 변경을 적용합니다.
- `main` push 시 `:latest`, `v*` 태그(예: `v1.2.3`) push 시 그 버전 이미지가 빌드됩니다. 같은 태그로 GitHub 릴리스를 만들면 설치된 화면에 업데이트 알림이 뜹니다 (`.github/workflows/moavi-images.yml`).
- 유료 기능은 엔진(`ORCHESTRATOR_URL`)이 있어야 동작합니다. 엔진 없이 띄우면 커뮤니티 기능만 동작합니다.

## 문서

**온라인 매뉴얼: https://dskim1979.github.io/moavi-ui/** — 설치부터 화면별 사용법·문제 해결까지 (원고는 [`moavi/docs`](moavi/docs/index.md), 인터넷이 없는 망에서는 MOAVI 화면 위쪽 막대의 **문서** 아이콘을 누르면 서버에 함께 설치된 매뉴얼이 열립니다). 온라인 매뉴얼은 1.1.x 기준이며, **1.2.x 는 화면의 문서 아이콘이나 [1.2 매뉴얼](https://github.com/dskim1979/moavi-ui/blob/release/1.2/moavi/docs/index.md)** 을 보세요

| 문서 | 내용 |
|---|---|
| [MOAVI 사용자 매뉴얼](moavi/docs/index.md) | 설치·첫 설정·판과 라이선스·화면별 사용법·문제 해결 |
| [자주 묻는 질문](moavi/docs/manual/faq.md) | VMware 전환 준비·이관·백업·DR·보안·AI·기술지원에 대한 질문과 답 |
| [쿠버네티스](moavi/docs/manual/kubernetes.md) | 클러스터 만들기·등록, 인터넷 없는 곳 설치, 관리·저장소·백업·보안 (별도 라이선스) |
| [MOAVI 와 ProxCenter](moavi/docs/about-moavi.md) | 포크 배경, 원본에서 온 기능과 더한 기능, 구성과 라이선스 |
| [설치 안내](install/README.md) | 설치·업그레이드·HTTPS·프록시·격리망 |
| [설치 요구 사항 · 방화벽 포트](moavi/docs/requirements.md) | 서버 사양, 인바운드·아웃바운드 포트 |
| [하드웨어 상태 모니터링](moavi/docs/hardware-monitoring.md) | BMC Redfish 지원 장비(제조사별 조건)·등록·위젯·감시·알림 메일·보안 |
| [VM 상태 점검](moavi/docs/vm-health.md) | 예기치 않은 종료 감지 |
| [Pure Storage 연동 · AI 정기 점검](moavi/docs/pure-storage-mcp.md) | 어레이 등록(화면), AI 정기 점검 설정, 보고서 반영, 문제 해결 |
| [공유 스토리지 마법사](moavi/docs/shared-storage-wizard.md) | SAN 공유 스토리지 구성 |
| [결함 수정 내역 (2026-12-24)](moavi/docs/bug-fixes-2026-12-24.md) | 전체 기능 점검에서 고친 결함 87건과 바뀐 동작·남은 것 |
| [지원 번들](moavi/docs/support-bundle.md) | 문제 분석용 정보 모으기 — 설정 > 지원 번들(ZIP), 서버 `sudo moavi-support`(컨테이너 로그) |
| [GPU 관리 기능](moavi/docs/gpu-management.md) | GPU 인벤토리·할당·사용률, vGPU 호스트 준비 |
| [GPU 서버·VM 준비 절차](moavi/docs/gpu-setup-guide.md) | Proxmox 호스트·GPU VM 에서 할 일, VM 설정 스크립트, 문제 해결 |

## 버전

| MOAVI | 날짜 | 비고 |
|---|---|---|
| 1.0.0 | 2026-09 | 최초 릴리스 |
| **1.1.0** | 2026-12 | GS 인증 시험 중인 버전(인증 취득 전). 다른 하이퍼바이저 통합 관리(VMware·Hyper-V·Nutanix·Citrix XenServer), Proxmox 로 복제·사이트 복구 DR(테스트 VM·DR 훈련·운영으로 전환), 이관·복제 현황, 자원 사용 분석·하드웨어 사이징 보고서, 관리 서버 이중화, Community 무료 설치·오프라인 번들, 한국형 보고서 한글·워드·엑셀, 세션 정책, GPU 관리·vGPU 호스트 준비, MCP 연동·Pure Storage 연동·AI 정기 점검, 백업 콘솔, 하드웨어 감시 확장, 기반 ProxCenter v1.5.1 외 — [릴리스](https://github.com/dskim1979/moavi-ui/releases/tag/v1.1.0) |
| 1.2.0 | 2026-12 | **민간용** (GS 인증 대상 아님). 1.1.0 의 모든 기능 + 쿠버네티스 관리(별도 라이선스, 조회 전용·아코디언 클러스터 인식), SDN 편집, 컨테이너(LXC) 클러스터 간 이동·복제·재해 복구, 마이크로세그 자동 할당, 관리자용 cloud-init 파일, 기반 ProxCenter v1.6.0 수정 반영 |
| 1.2.1 | 2026-12 | **민간용**. 쿠버네티스 화면 개편(문제 먼저 보는 개요, 서버가 멈추면 함께 멈추는 앱 계산, 메뉴 5개로 정리), VM 배포 마법사에서 고친 IP 가 반영되지 않던 것, 제거할 때 데이터 볼륨이 남던 것, 장애 전환·다른 하이퍼바이저 실장비 시험에서 찾은 것 수정 |
| **1.2.3** | 2026-12-31 | 정식(stable). 네트워크 보안 개편(현황 한 화면, 규칙 하나씩 관찰한 뒤 적용, 이상 트래픽 '정상으로 표시', 대시보드 네트워크 보안 위젯, 막힌 통신 추이·지도·표), 줄일 수 있는 VM 판단 정책(사용 기록·여유율·제외 조건으로 판단, 판단 근거·보고서), 전 메뉴 점검 수정(DRS·인벤토리·GPU·작업 센터·이벤트·하드웨어·IP·MAC), 로그인 화면 한국어·English 전환, 화면 언어를 한국어·영어로 정리, 상단 알림 배지 크기, 로컬 스토리지 경고를 가장 많이 찬 노드 기준으로, 설명서 그림 전부 교체. |
| 1.2.2 | 2026-12 | **민간용**. 쿠버네티스: RKE2 로 클러스터 만들기와 인터넷 없는 곳 설치 묶음, 권한 정책 점검(CIS 5.1)과 기본 계정 토큰 끄기, VM 까지 지우기, etcd 백업 되돌리기 실측 확인. 사이트 복구: VMware → Proxmox 복제 개편(7단계 마법사, 복구 지점, 포트그룹별 네트워크·IP 규칙, 앱 일관성, RPO 메일, VM 별 복구, 대역폭 그래프), Proxmox 클러스터 간 DR 과 같은 메뉴·작업 창, 사이트 구성도·랙 보기. 2026-12-24 전체 기능 점검으로 결함 87건 수정([결함 수정 내역](moavi/docs/bug-fixes-2026-12-24.md)). |

1.1.x 는 GS 인증용, 1.2.x 는 민간용으로 따로 관리합니다 — [버전 줄](moavi/docs/release-lines.md)

## 라이선스 및 고지

- **화면(moavi-frontend)**: 오픈소스 [ProxCenter](https://github.com/adminsyspro/proxcenter-ui)를 포크해 (주)매커스시스템즈가 수정한 것으로, [GNU AGPL-3.0](LICENSE)을 따릅니다. 소스: https://github.com/dskim1979/moavi-ui
- **엔진(moavi-engine)**: (주)매커스시스템즈가 자체 개발한 별도 상용 소프트웨어로, [사용권 계약(EULA)](EULA.md)을 따릅니다.
- "MOAVI", "모아비" 및 관련 로고는 (주)매커스시스템즈의 상표입니다.
- 포함된 오픈소스 구성요소(spice-html5, noVNC, xterm.js, Pure Storage Fusion MCP Server 등)는 각 라이선스를 따르며, 고지는 [NOTICE.md](NOTICE.md)를 참고하세요.
- Proxmox 는 Proxmox Server Solutions GmbH 의 상표입니다. MOAVI 는 매커스의 제품이며, 해당 회사가 만들거나 보증한 제품이 아닙니다.
- VMware, Nutanix, Microsoft Hyper-V, Citrix XenServer, Pure Storage 등 이 문서에 나오는 다른 회사·제품 이름은 각 소유자의 상표입니다. 지원 대상을 설명하려고 적은 것이며, 제휴나 보증을 뜻하지 않습니다.
- ProxCenter 이름은 MOAVI 화면의 출처를 밝히려고 적은 것이며, 그 권리는 원제작자에게 있습니다.

## 문의

- 제품·기술지원: (주)매커스시스템즈 — support@makussystems.co.kr
- 보안 취약점 신고: support@makussystems.co.kr
