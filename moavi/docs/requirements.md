# 설치 요구 사항 · 방화벽 포트

> 최종 갱신: 2026-12-20 · 대상: MOAVI 1.2.2 (기반 v1.6.0)
> English summary: [below](#english-summary)

MOAVI 서버 1대(가상머신 가능)에 컨테이너로 설치합니다. Proxmox 쪽에는 에이전트를 설치하지 않습니다.

## 1. 서버 사양

| 구분 | 최소 | 권장 | 대규모 |
|---|---|---|---|
| 관리 규모 | 노드 10대·VM 200대 이하 | 노드 50대·VM 1,000대 이하 | 그 이상 |
| vCPU | 2 | 4 | 8 |
| 메모리 | 4 GB | 8 GB | 16 GB |
| 디스크 | 40 GB | 100 GB | 200 GB 이상 |

- **디스크**: 컨테이너 이미지(업그레이드 때 새 이미지를 받은 뒤 이전 이미지를 정리하므로 여유 필요) + DB(이력·감사 로그·성능 기록 — 관리 규모와 보관 기간에 비례) + 로그.
  SSD 권장. `/var/lib/docker` 가 있는 파티션 기준입니다.
- **AI 운영 도우미**를 사내 LLM(Ollama·vLLM)으로 쓸 때 LLM 은 **별도 서버(GPU)** 에 두는 것을 권장합니다. 위 사양은 LLM 을 포함하지 않습니다.
- 위 수치는 컨테이너 구성(웹·DB·백엔드·PDF 변환·Pure Storage MCP) 기준의 권장값입니다. 운영 중 사용량은 `sudo docker stats --no-stream` 으로 확인하세요.

## 2. 소프트웨어

| 항목 | 요구 사항 |
|---|---|
| 운영체제 | Linux 64비트 (x86_64) — Ubuntu 22.04/24.04, Debian 12/13, Rocky·AlmaLinux·RHEL 8/9 |
| 컨테이너 | Docker Engine + Compose 플러그인 (없으면 설치 스크립트가 설치, 격리망은 오프라인 번들) |
| 권한 | 설치·업그레이드 시 root (sudo) |
| 시간 동기화 | NTP 필수 — 2단계 인증(OTP)·인증서·작업 시각이 서버 시간을 따름 |
| 관리 대상 | Proxmox VE 8.x·9.x, Proxmox Backup Server 3.x·4.x |
| 다른 하이퍼바이저 (Standard 이상) | VMware vSphere 6.5 이상, Hyper-V Windows Server 2016 이상, Nutanix AOS 6.0 이상, Citrix XenServer 7.1 이상 — [지원 버전](manual/hypervisors.md#supported-versions) |
| 하드웨어 상태 | 서버 BMC 가 Redfish 지원 ([지원 장비](hardware-monitoring.md#1-지원-장비)) |
| 브라우저 | Chrome·Edge 최신 버전 (화면 너비 1280px 이상 권장) |

## 3. 방화벽 포트

### 3.1 MOAVI 서버로 들어오는 연결 (인바운드)

| 포트 | 프로토콜 | 보내는 곳 | 용도 | 필요 |
|---|---|---|---|---|
| **443** | TCP | 사용자 PC | 웹 화면·API·VM 콘솔(noVNC, 웹소켓) | **필수** |
| 80 | TCP | 사용자 PC | 443 으로 전환 | 선택 |
| 6343 | UDP | Proxmox 노드 | sFlow 네트워크 흐름 수집 (OVS) | 흐름 모니터링을 쓸 때 |
| 6344 | TCP | Proxmox 노드 | 방화벽 로그 수집 (포워더 방식, 암호화) | Proxmox VE 연결의 로그 탭에서 포워더 방식을 쓸 때 (기본 API 방식은 불필요) |
| 22 | TCP | 관리자 PC | MOAVI 서버 관리(SSH) | 운영 관리용 |

- 3000(웹 내부 포트)은 서버 안(127.0.0.1)에서만 쓰므로 **열지 않습니다**. DB(5432)·백엔드 포트도 컨테이너 내부망 전용입니다.
- 관리 접속은 항상 HTTPS(443)입니다. HTTP 로만 운영하는 설치 방법은 없습니다 (국가용 3.1.2).

### 3.2 MOAVI 서버에서 나가는 연결 (아웃바운드)

| 대상 | 포트 | 프로토콜 | 용도 | 필요 |
|---|---|---|---|---|
| **Proxmox VE** (각 노드 또는 클러스터 주소) | **8006** | TCP (HTTPS) | 인벤토리·운영·콘솔 중계 | **필수** |
| Proxmox Backup Server | 8007 | TCP (HTTPS) | 백업 현황 | PBS 를 연결할 때 |
| Proxmox 노드 SSH | 22 | TCP | 온도 센서·vGPU 호스트 준비·BMC 노드 자동 연결 등 | 연결 설정에서 SSH 를 켤 때 |
| 서버 BMC (iDRAC·iLO·XCC 등) | 443 | TCP (HTTPS, Redfish) | 하드웨어 상태·감시 | 하드웨어(BMC)를 등록할 때 |
| UPS (APC) | 161 | UDP (SNMP v2c) | UPS 상태·감시 | UPS 를 등록할 때 |
| 메일 서버 (SMTP) | 25 / 465 / 587 | TCP | 알림 메일·하드웨어 알림 메일 | 메일 알림을 쓸 때 |
| LDAP / Active Directory | 389 / 636 | TCP | 사용자 인증 | LDAP 를 쓸 때 |
| OIDC 인증 서버 (SSO) | 443 | TCP (HTTPS) | 사용자 인증 | OIDC 를 쓸 때 |
| Syslog 서버 | 514 (UDP·TCP) / 6514 (TLS) | UDP·TCP | 감사 로그 전달 | Syslog 전달을 쓸 때 (포트는 설정값) |
| LLM 서버 | Ollama 11434, vLLM 등 설정한 포트 / OpenAI·Anthropic 443 | TCP | AI 운영 도우미·AI 정기 점검 | AI 를 쓸 때 |
| 외부 MCP 서버 | 설정한 주소·포트 | TCP | 모니터링·자산관리 등 연동 | MCP 를 등록할 때 |
| Pure Storage FlashArray·FlashBlade | 443 | TCP (HTTPS) | 스토리지 연동 (Fusion MCP) | 어레이를 등록할 때 |
| VMware vCenter / ESXi | 443 | TCP (HTTPS) | VM 가져오기(마이그레이션) — 조회 | VMware 이전 시 |
| VMware ESXi 호스트 (각 호스트) | 443 | TCP (HTTPS·WebSocket) | VMware VM 콘솔 (vCenter 로 등록해도 호스트로 직접) | VMware 콘솔을 쓸 때 (ESXi 6.5 이상) |
| Hyper-V (WinRM) | 5985 / 5986 | TCP | VM 가져오기 | Hyper-V 이전 시 |
| Nutanix Prism | 9440 | TCP (HTTPS) | VM 가져오기 | Nutanix 이전 시 |
| XenServer | 443 | TCP (HTTPS) | VM 가져오기 | XenServer 이전 시 |
| 쿠버네티스 노드·API | 22 · 6443 | TCP | 클러스터 만들기·관리, 등록한 클러스터 조회 | 쿠버네티스를 쓸 때 (별도 라이선스) |
| update.k3s.io · update.rke2.io, 앱 차트 저장소, metallb.github.io | 443 | TCP (HTTPS) | 쿠버네티스 새 버전 확인, 앱·외부 주소 설치 | 쿠버네티스를 온라인으로 쓸 때 (격리망은 [설치 묶음](manual/kubernetes.md#offline)) |
| DNS / NTP | 53 / 123 | UDP·TCP / UDP | 이름 확인·시간 동기화 | 필수 (내부 서버 가능) |
| ghcr.io, raw.githubusercontent.com | 443 | TCP (HTTPS) | 온라인 설치·업그레이드 이미지 | 온라인 설치 시 (격리망은 오프라인 번들) |

### 3.3 MOAVI 서버를 거치지 않는 연결

| 보내는 곳 → 받는 곳 | 포트 | 용도 | 필요 |
|---|---|---|---|
| 사용자 PC → Proxmox 노드 | 3128/TCP | SPICE 콘솔 (remote-viewer) | SPICE 콘솔을 쓸 때 (noVNC 콘솔은 MOAVI 443 으로 중계) |
| Proxmox 노드 → VMware ESXi | 443 · 902/TCP | VM 디스크 복사 (VDDK·NFC) | VMware 이전 시 |
| Proxmox 노드 → MOAVI 서버 | 6343/UDP | sFlow (3.1 과 같음) | 흐름 모니터링을 쓸 때 |
| Proxmox 노드 → MOAVI 서버 | 6344/TCP | 방화벽 로그 포워더 (3.1 과 같음) | 포워더 방식을 쓸 때. 노드가 NAT 뒤에 있으면 `.env` 의 `LOGFWD_EXTRA_SOURCES` 에 보이는 주소·대역 |

### 3.4 최소 구성 예 (Proxmox 만 관리)

```
사용자 PC  ──443/TCP──▶  MOAVI 서버  ──8006/TCP──▶  Proxmox VE 노드
                                    ──8007/TCP──▶  Proxmox Backup Server (선택)
                                    ──22/TCP────▶  Proxmox 노드 SSH (선택)
                                    ──443/TCP───▶  서버 BMC (선택)
```

## 4. 참고

- 기본 인증서는 자체 서명이며 기관 인증서로 바꿀 수 있습니다 (`install-moavi.sh --cert … --key …`).
- 격리망(인터넷 차단) 설치: [설치 — 격리망(오프라인) 설치](manual/install.md#격리망오프라인-설치).
- 컨테이너 구성과 각 컨테이너의 역할: 저장소 첫 화면 README 의 아키텍처.

---

## English summary

**Server** (one host or VM): minimum 2 vCPU · 4 GB RAM · 40 GB disk (≤10 nodes / 200 VMs); recommended 4 vCPU · 8 GB · 100 GB (≤50 nodes / 1,000 VMs); large 8 vCPU · 16 GB · 200 GB+. SSD recommended. A local LLM should run on a separate GPU server. Linux x86_64 (Ubuntu 22.04/24.04, Debian 12/13, RHEL-family 8/9) with Docker Engine + Compose, NTP required. Manages Proxmox VE 8.x/9.x and PBS 3.x/4.x; other hypervisors (Standard and above): VMware vSphere 6.5+, Hyper-V on Windows Server 2016+, Nutanix AOS 6.0+, Citrix XenServer 7.1+. Latest Chrome or Edge.

**Inbound to MOAVI**: 443/TCP from user PCs (required — web, API, noVNC console); 80/TCP redirect (optional); 6343/UDP sFlow from Proxmox nodes (only for flow monitoring); 6344/TCP firewall log forwarder from Proxmox nodes (encrypted; only in forwarder mode, the default API mode needs no port); 22/TCP admin SSH. Do not open 3000, 5432 or backend ports.

**Outbound from MOAVI**: Proxmox VE 8006 (required), PBS 8007, node SSH 22, BMC Redfish 443, SMTP 25/465/587, LDAP 389/636, OIDC 443, syslog 514/6514, LLM (Ollama 11434, OpenAI/Anthropic 443), MCP servers, Pure Storage 443, VMware 443 (vCenter/ESXi, plus each ESXi host for the VM console), Hyper-V WinRM 5985/5986, Nutanix 9440, Citrix XenServer 443, DNS 53, NTP 123, and ghcr.io / raw.githubusercontent.com 443 for online install and upgrade.

**Not through MOAVI**: user PC → Proxmox node 3128/TCP for SPICE; Proxmox node → ESXi 443/902 for VMware disk copy.
