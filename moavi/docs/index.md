# MOAVI 사용자 매뉴얼

MOAVI 는 Proxmox VE 를 중심으로 여러 클러스터·사이트와 다른 하이퍼바이저(VMware·Hyper-V·Nutanix·Citrix XenServer)를 한 화면에서 운영하는 관리 제품입니다. 오픈소스 ProxCenter 커뮤니티판을 바탕으로 (주)매커스시스템즈가 한국어 화면을 다듬고 한국형 보고서, 하드웨어 감시 등을 더했습니다. 어떤 기능이 어디에서 왔는지는 [소개](about-moavi.md)에 있습니다.

이 매뉴얼은 처음 설치하는 순간부터 매일 쓰는 화면까지 순서대로 안내합니다.

!!! note "화면 그림"
    매뉴얼의 화면 그림은 MOAVI 데모(가상 자료, Enterprise 판)에서 찍은 예시입니다. 실제 화면의 이름·숫자는 설치 환경에 따라 다르고, 판에 따라 보이지 않는 메뉴가 있습니다. 그림을 누르면 크게 볼 수 있습니다.

## 어디서부터 읽을까요

| 하려는 일 | 읽을 곳 |
|---|---|
| 서버에 MOAVI 를 설치하기 | [설치](manual/install.md) |
| 설치 직후 관리자 계정·Proxmox 연결·라이선스 | [첫 설정](manual/getting-started.md) |
| 내 판(Community·Standard·Enterprise)에서 무엇을 쓸 수 있는지 | [판과 라이선스](manual/editions.md) |
| VM·스토리지·Ceph 운영 | [자원 관리](manual/resources.md) |
| 쿠버네티스 클러스터 만들기·운영 | [쿠버네티스](manual/kubernetes.md) |
| 전산실 벽 화면(관제)과 지도 | [대시보드 — 관제 화면](manual/dashboard.md#noc) |
| VMware·Hyper-V·Nutanix·Citrix XenServer 함께 보기, Proxmox 로 옮기기 | [다른 하이퍼바이저](manual/hypervisors.md) · [이관](manual/migration.md) |
| 백업·재해 복구(DR) | [백업](manual/backup.md) · [사이트 복구 · DR](manual/site-recovery.md) |
| 알림·하드웨어 상태·보고서 | [모니터링 · 알림](manual/monitoring.md) · [보고서](manual/reports.md) |
| 사용자·권한·보안 정책 | [보안 · 계정](manual/security.md) |
| VMware 에서 옮기기 전에 궁금한 것 | [자주 묻는 질문](manual/faq.md) |
| 문제가 생겼을 때 | [문제 해결](manual/troubleshooting.md) |

## 화면 구성 한눈에 보기

왼쪽 사이드바는 운영자 업무 순서로 묶여 있습니다.

| 사이드바 묶음 | 들어 있는 화면 |
|---|---|
| **대시보드** | 전체 현황 위젯 |
| **자원 관리** | 인벤토리, 네트워크 구성(구성도·네트워크·IP·MAC 관리), 쿠버네티스(별도 라이선스), GPU, 스토리지, Ceph, 템플릿 |
| **보호·복구** | 백업, 사이트 복구 |
| **모니터링·보고** | 하드웨어 상태, 알림, 이벤트, 변경 추적, 작업 센터, 보고서 |
| **자동화·최적화** | DRS, 네트워크 보안, 리소스 |
| **보안 및 액세스** | 사용자, RBAC / 역할, 감사 및 로그 |
| **설정** | 연결, 라이선스, 알림 채널, 보안 정책 등 |

!!! note "판에 따라 보이는 메뉴가 다릅니다"
    라이선스에 없는 기능은 메뉴에서 숨겨지거나 '사용할 수 없음' 안내가 나옵니다. 판별 기능은 [판과 라이선스](manual/editions.md)를 보세요.

## 이 매뉴얼에 대해

- 대상 버전: **MOAVI 1.2.x** (민간용). GS 인증 시험 버전 1.1.x 는 화면과 기능이 달라 그 서버의 **문서** 아이콘으로 열리는 매뉴얼을 보세요. [온라인 매뉴얼](https://dskim1979.github.io/moavi-ui/)은 1.1.x 기준입니다.
- 화면 언어: 한국어(기본)·영어. 매뉴얼의 메뉴·버튼 이름은 한국어 화면 기준입니다.
- 매뉴얼 원고는 GitHub 저장소 [`moavi/docs`](https://github.com/dskim1979/moavi-ui/tree/release/1.2/moavi/docs) 에 있습니다. 이 매뉴얼은 MOAVI 서버에 함께 설치되어, 인터넷이 없는 곳에서도 화면 위쪽 막대의 **문서** 아이콘으로 열립니다.
- 문의: 기술 지원 support@makussystems.co.kr · 구매·견적 sales@makussystems.co.kr
