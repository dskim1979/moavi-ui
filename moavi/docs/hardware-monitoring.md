# 하드웨어 상태 모니터링 (BMC)

> 상태: **구현 완료 — 위젯·감시·알림 메일·보고서, 실장비(iDRAC·iLO) 검증 대기**
> 최종 갱신: 2026-10-22

Proxmox API 에는 서버 하드웨어(전원공급장치·팬·디스크 컨트롤러 등) 상태가 없습니다.
MOAVI 는 서버 관리 포트(BMC)의 표준 **Redfish API** 로 하드웨어 상태를 읽어 대시보드 위젯에 보여 주고,
**하드웨어 감시**를 켜 두면 이상이 생길 때 대시보드 알림·메일로 알리며 운영 현황 보고서에 반영합니다.

## 1. 지원 장비

MOAVI 는 DMTF 표준 **Redfish** 로만 하드웨어 상태를 읽습니다. 제조사와 상관없이 같은 방식이며,
**대략 2015년 이후 출시된 서버 대부분**이 대상입니다.

### 1.1 제조사별 조건

| 제조사 | BMC | 지원 조건 | 대표 기종 |
|---|---|---|---|
| Dell | iDRAC 9 | 모두 가능 | 14세대 이후 (R640·R740·R650·R750 …) |
| Dell | iDRAC 8 | 펌웨어 **2.40 이상** | 13세대 (R630·R730 …) |
| HPE | iLO 5 / 6 | 모두 가능 | Gen10 / Gen10 Plus / Gen11 |
| HPE | iLO 4 | 펌웨어 **2.30 이상** | Gen9 |
| Lenovo | XCC | 모두 가능 | ThinkSystem |
| Supermicro | BMC | X10 이후, **최신 BMC 펌웨어**. 보드·펌웨어에 따라 **BMC 라이선스 필요** (아래) | X10·X11·X12·X13 |
| Fujitsu | iRMC S5 이후 | Redfish 지원 펌웨어 | PRIMERGY M5 이후 |
| Huawei / Inspur | iBMC / BMC | Redfish 지원 펌웨어 | — |
| 조립형·기타 | ASPEED + AMI MegaRAC 등 | 최근 보드는 대부분 가능, 펌웨어에 따라 다름 | — |

- **Supermicro 라이선스**: 일부 보드(예: X10DRT-P, BMC 펌웨어 3.80)는 Redfish 로 센서·전원을 읽을 때 BMC 라이선스
  (SFT-DCMS-SINGLE 등)를 요구합니다. 없으면 등록할 때 **'BMC 라이선스 미적용'** 오류가 나오므로, 공급사에서 정품 라이선스를 받아
  BMC 웹 화면(Maintenance > Activate License)에서 활성화하세요.
- **펌웨어가 낮으면**: Redfish 를 지원하는 모델이라도 펌웨어가 낮으면 404 가 납니다. 등록 화면이 원인(주소·펌웨어 버전·Redfish 사용 설정)을
  안내하며, BMC 펌웨어를 올리면 해결됩니다 (예: Supermicro X10 BMC 1.87 → 3.80).

### 1.2 지원하지 않는 장비

| 대상 | 이유 |
|---|---|
| 2014년 이전 장비 — Dell 12세대(iDRAC 7), HP Gen8(iLO 4 구 펌웨어), Supermicro X9 등 | Redfish 가 없고 IPMI 만 지원 |
| Redfish 를 지원하지 않는 펌웨어 | 펌웨어 업데이트 후 사용 |

**IPMI 로는 상태를 읽지 않습니다.** IPMI 센서는 이름·임계값·단위가 제조사마다 다르고, 이벤트 로그(SEL) 해석도 제조사마다 달라
'정상·주의·위험'을 정확하게 판단할 수 없기 때문입니다. 하드웨어 상태와 알림의 정확성을 위해 Redfish 만 사용합니다.
(노드 자동 연결에서 `ipmitool lan print` 로 BMC IP 를 읽는 것은 같은 서버를 찾는 데만 쓰며, 없어도 UUID·일련번호로 맞춥니다.)

### 1.3 검증 현황

| 대상 | 상태 |
|---|---|
| Supermicro X10DRT-P (BMC 3.80) | 실장비 연결 — 라이선스 미적용 오류 안내 확인 |
| Dell iDRAC 9, HPE iLO 5, Lenovo XCC | 표준 Redfish 로 구현, **실장비 검증 대기** — 납품 전 기종별 한 대씩 연결 시험 권장 |
| 원인 찾기(DIMM·전압·디스크·SEL)·감시·알림·자동 연결 | 가상 BMC 시험 |

## 2. 사용 방법

1. BMC 에 **읽기 전용 계정**을 만듭니다 (iDRAC: Read Only 역할, iLO: Login 권한만).
2. **설정 → 하드웨어(BMC)** 에서 이름·BMC 주소·계정·비밀번호를 넣고 **연결 시험** → 저장 (저장할 때도 먼저 시험합니다).
   - 실패하면 원인을 나눠 보여 줍니다: 라이선스 미적용 · 계정 권한 부족 · 계정 잠김 · 비밀번호 변경 필요 · 인증 실패 · 404(Redfish 없음) · 시간 초과·연결 거부·인증서.
     원인을 해결하지 못했으면 **그래도 저장**으로 등록만 해 둘 수 있습니다 (위젯·감시에 오류로 표시).
   - 공장 출하 BMC 는 자체 서명 인증서라 "인증서 검증 안 함"이 기본값입니다. 기관 인증서를 설치했다면 끄세요.
   - **연결 노드는 자동으로 찾습니다**: 연결 시험·저장 때 BMC 의 서버 UUID·일련번호를 각 Proxmox 노드에서 SSH 로 읽은 값(SMBIOS UUID·일련번호, ipmitool 이 있으면 BMC IP)과 비교해 같은 서버의 노드를 넣습니다. 이미 등록한 BMC 는 목록 위의 **노드 자동 연결**. 노드 SSH 가 꺼져 있으면 '클러스터 / 노드' 목록에서 직접 고릅니다.
   - **연결 노드**(클러스터·노드)를 지정하면 그 노드 조회 권한이 있는 사용자에게도 보이고, 지정하지 않으면 관리자에게만 보입니다.
3. 대시보드 → 위젯 추가 → **하드웨어 상태**.

## 3. 표시 항목

| 항목 | Redfish 출처 |
|---|---|
| 종합 상태 (정상·경고·위험·확인 불가·연결 실패) | 시스템 `Status.HealthRollup` + 센서·PSU 중 가장 나쁜 값 |
| 전원 상태 | `Systems/*.PowerState` |
| 최고 온도, 온도 센서별 임계값 | `Chassis/*/Thermal.Temperatures` |
| 팬 정상 수 / 전체 | `Chassis/*/Thermal.Fans` |
| 전원공급장치 정상 수 / 장착 수, 이중화 미구성 경고 | `Chassis/*/Power.PowerSupplies` |
| 소비 전력 (서버별·합계) | `Power.PowerControl[0].PowerConsumedWatts` |
| 제조사·모델·일련번호·CPU·메모리·BMC 펌웨어 (행에 마우스를 올리면) | `Systems`, `Managers` |

- 문제가 있는 서버가 위로 정렬되고, 이상 항목(예: "PS2 Critical", "Fan3 Warning")이 도움말에 표시됩니다.
- 서버별 60초 캐시, 동시 8대씩 조회, 요청당 제한 시간 10초.

## 4. 하드웨어 감시·알림

감시는 **설정 → 하드웨어(BMC)** 아래 **하드웨어 감시** 카드(켜기·주기·응답 없음 판단·지금 점검·서버 상태·최근 기록),
알림 메일은 **설정 → 알림** 의 **하드웨어(BMC) 알림** 구역(SMTP·기본 받는 사람과 한 화면)에서 설정합니다 (기본: 켜짐, 5분마다).

| 항목 | 내용 |
|---|---|
| 확인 주기 | 1·5·10·30·60분 (서버 시작 후 1분마다 주기가 됐는지 확인) |
| 이상 판단 | 시스템 종합·CPU·메모리 상태, 온도(BMC 상태 또는 임계값 초과), 팬, 전원공급장치, PSU 이중화 미구성, 전압, 섀시(침입 감지) |
| 원인 찾기 | 종합·CPU·메모리 요약이 주의·위험이면 하위 항목을 더 조회 — CPU 별, 메모리 DIMM 별, 저장장치(컨트롤러·디스크·고장 예측), 간이 저장장치. 찾은 항목은 각각 알림으로, 종합 상태 문구에 '원인: …'. 못 찾으면 BMC 이벤트 로그(SEL)의 최근 경고·위험 항목(한국 시각), 그것도 없으면 BMC 웹의 Health Event Log 확인 안내 |
| 응답 없음 | 연속 N회(기본 2회) 응답이 없으면 '응답 없음'(위험). 그 전까지는 기존 상태 유지, 마지막으로 알던 이상은 복구로 보지 않음 |
| 인벤토리 트리 | 노드 이름 옆 하드웨어 이상 아이콘 (이상일 때만, 주의 주황·위험 빨강, 마우스를 올리면 내용) |
| 노드가 보이는 다른 곳 | 노드 아이콘 오른쪽 위 느낌표 — 인벤토리 상세 머리·목록 보기·스토리지·네트워크 트리, 검색(Ctrl+K), 내 데이터센터, VM 목록 노드 열 / 대시보드 노드 표·노드 게이지·가동 시간 위젯은 이름 옆 아이콘 |
| AI 어시스턴트 | `hardware_health` 도구 — 현재 상태·원인, BMC 이벤트 로그, 감시 기록(발생·복구·메일), 서버 이름·기간으로 좁히기 |
| 클러스터 아이콘·클러스터 상세 | 인벤토리 트리·보기 모드별 목록·네트워크 트리의 클러스터 아이콘 느낌표(노드 중 하나라도 이상, 도움말에 노드별 내용), 클러스터 상세의 노드 탭·업데이트·클러스터 구성 노드 목록 |
| **하드웨어 상태 화면** | 메뉴 모니터링·보고 > 하드웨어 상태 (BMC) — 등록된 서버 전체의 상태·센서·전원·이상 항목·BMC 이벤트 로그·최근 감시 기록 (보기 전용, 노드 조회 권한) |
| 토폴로지 | 서버·클러스터 상자 이름 옆 아이콘, 오른쪽 상세 창(서버)에 '하드웨어 상태 (BMC)' 블록, 지도 보기 상세 창의 클러스터·노드 목록 |
| 인벤토리 노드 요약 | 시스템 정보 칸에 '하드웨어 상태 (BMC)' — 상태·한 줄 요약(최고 온도·팬·전원·소비 전력), 이상이면 원인·발생 시각·BMC 이벤트 로그 (노드 조회 권한) |
| 상단 알림(종) | 종 숫자·위험/주의 집계와 목록에 **BMC** 항목 표시 — 누르면 연결 노드(없으면 설정 > 하드웨어(BMC)). 정상이 되면 자동으로 사라짐. **[확인]** 버튼(또는 종 메뉴 '모두 확인')으로 누가·언제 확인했는지 서버에 기록 → '확인함' 표시, 알림음이 모든 브라우저에서 멈춤 (삭제 없음) |
| 모니터링 > 경보 | BMC 경보도 같은 표·요약(위험·주의·확인됨)에 표시 — **다른 경보와 같은 버튼**: 확인(누가·언제 기록) · 음소거(기간 선택, 종 메뉴·알림음에서 빠짐) · 삭제(이번 발생을 목록에서 지움 — 하드웨어 상태·감시 기록에는 남고, 다시 생기면 새 경보). 상태 칸에 **확인한 사람·시각** (백엔드 경보도) |
| 확인·삭제 기록 | 경보 한 건의 **발생 시각에 묶음** — 복구됐다가 다시 생기면 새 경보로 다시 울림. 감사 로그 `moavi_bmc_alert` (acknowledged·deleted), 삭제는 알림 관리 권한 |
| 대시보드 | 알림 목록·알림 수에 출처 **BMC** 로 표시 — 연결 노드가 있으면 노드 알림(노드 권한 사용자), 없으면 관리자에게만. 음소거 그대로 적용 |
| 메일 | 새 이상·등급 상승(주의→위험)·복구를 한 통으로 묶어 보냄. 받는 사람은 설정 > 알림 의 기본 받는 사람. 설정 > 알림 > 하드웨어(BMC) 알림: 켜기, 보낼 등급(주의 이상/위험만), 계속되면 다시 알림(6·12·24시간), 복구 알림, 메일 언어(한국어/English) — 바꾸면 바로 저장 |
| 보고서 | 운영 현황 보고서 '하드웨어 상태 (BMC)' — **보고 기간 기준**: 그 기간에 있었던 이상(발생·복구 시각, 기간 전부터 지속, 기간 말 미복구), 이번 달처럼 지금이 들어 있는 기간이면 '현재 상태' 열 추가. 감시 기록이 없는 기간은 '기록 없음' + 점검 결과·종합 판정 |
| 기록 | 최근 발생·등급 상승·복구 200건 (카드 아래 '최근 기록') |

### 메일 보내기

- **설정 → 알림** 의 SMTP 서버·보내는 사람·기본 받는 사람을 그대로 씁니다. 그곳에서 메일 알림이 꺼져 있으면 보내지 않습니다
  (대시보드 알림·보고서에는 반영).
- 백엔드 알림 메일은 백엔드 자체 경보만 보내므로, 하드웨어 알림은 MOAVI 가 같은 SMTP 로 직접 보냅니다 (`lib/moavi/mail/smtp.ts`, STARTTLS·SSL·AUTH PLAIN/LOGIN).
- 백엔드가 SMTP 비밀번호를 가려서 주는 경우에만 하드웨어(BMC) 알림 구역에 **SMTP 비밀번호** 칸이 나타납니다 (암호화 저장, 화면으로 돌려주지 않음).
- 하드웨어(BMC) 알림 구역의 **시험 메일 보내기**로 받는 사람에게 실제 형식의 시험 메일을 보낼 수 있습니다.

## 5. 보안

- BMC 비밀번호는 settings 테이블(`moavi_bmc`)에 **암호화 저장**(연결 토큰과 같은 방식)하며, 화면·API 로 돌려주지 않습니다.
  KCMVP 적용 시 연결 토큰 암호화와 함께 검증 모듈로 교체 대상입니다 ([KCMVP 문서](security-certification-kcmvp.md)).
- HTTPS(443) GET 요청만 하며 서버를 제어(전원·설정 변경)하지 않습니다. 리다이렉트·다른 호스트 링크는 따라가지 않습니다.
- 등록·수정·삭제는 provider 테넌트의 설정 관리자만 할 수 있고, 감사 로그에 남습니다.
- MOAVI 서버에서 BMC 관리망(443)으로 접근이 허용되어야 합니다.

## 6. 소스

| 파일 | 역할 |
|---|---|
| `moavi/overlay/src/lib/moavi/bmc/redfish.ts` | Redfish 수집·상태 판정 |
| `moavi/overlay/src/lib/moavi/bmc/store.ts` | BMC 등록 정보 저장(암호화) |
| `moavi/overlay/src/app/api/v1/moavi/hardware/route.ts` | 상태 API `GET /api/v1/moavi/hardware` |
| `moavi/overlay/src/app/api/v1/moavi/hardware/servers/route.ts` | 등록 관리 API (목록·등록·시험·수정·삭제) |
| `moavi/overlay/src/components/dashboard/widgets/MoaviHardwareWidget.jsx` | 대시보드 위젯 |
| `moavi/overlay/src/components/moavi/HardwareTab.tsx` | 설정 > 하드웨어(BMC) |
| `moavi/overlay/src/lib/moavi/bmc/status.ts` | 조회 캐시 (위젯·감시 공용) |
| `moavi/overlay/src/lib/moavi/bmc/monitor.ts` | 하드웨어 감시 — 발생·복구 판단, 대시보드 알림, 메일, 스케줄 |
| `moavi/overlay/src/lib/moavi/mail/smtp.ts` | 설정 > 알림 의 SMTP 로 메일 보내기 |
| `moavi/overlay/src/app/api/v1/moavi/hardware/monitor/route.ts` | 감시 설정·상태·지금 점검·시험 메일 API |
| `moavi/overlay/src/app/api/v1/moavi/hardware/alerts/route.ts` | 상단 알림(종)용 현재 이상 항목 (권한·음소거 적용) |
| `moavi/overlay/src/hooks/useMoaviBmcAlerts.ts`, `components/moavi/MoaviBmcNotifItem.jsx` | 상단 알림(종) 표시·[확인] |
| `moavi/overlay/src/lib/moavi/bmc/acks.ts`, `components/moavi/moaviBmcAck.js` | 확인 기록 (settings `moavi_bmc_acks`) — `POST /api/v1/moavi/hardware/alerts?action=ack` |
| `moavi/overlay/src/components/moavi/moaviBmcAlertRows.tsx` | 모니터링 > 경보 화면에 BMC 행·요약 (rebrand-moavi.py 가 경보 화면에 연결) |
| `moavi/overlay/src/components/moavi/BmcMonitorCard.tsx` | 설정 > 하드웨어(BMC) > 하드웨어 감시 |
| `moavi/overlay/src/components/moavi/MoaviBmcMailSettings.tsx` | 설정 > 알림 > 하드웨어(BMC) 알림 (메일) |
| `moavi/scripts/rebrand-moavi.py` | 서버 시작 시 감시 시작(instrumentation), 대시보드 알림 목록·상단 알림(종)에 합침 |

## 7. 다음 단계

- [ ] 실장비 검증 (iDRAC 9, iLO 5, Supermicro X10 Redfish)
- [x] 하드웨어 이상 시 알림 (대시보드 알림·메일) — 1.1.0
- [x] 시스템 이벤트 로그(SEL) 최근 경고·위험 — 종합 상태가 나쁠 때 원인으로 표시 (1.1.0)
- [x] 디스크·RAID 컨트롤러 상태 (`Systems/*/Storage`, 섀시 `Links.Drives`) · NIC 링크 · SEL 상시 확인 — 2026-11-16 (BMC 가 주지 않으면 'Redfish 진단'으로 확인)
- [x] UPS (APC, SNMP v2c) — 2026-11-16, [8장](#8-ups-apc-snmp-v2c)
- [x] 노드 디스크 수명·SMART (Proxmox API) — 2026-11-18, [9장](#9-디스크-수명smart-proxmox-노드)
- [x] 한국형 보고서에 하드웨어 점검 절 추가 (운영 현황 보고서) — 1.1.0
- 구형 IPMI 전용 장비는 지원하지 않음 (상태를 정확히 판단할 수 없음 — 1.2 참고)

## 8. UPS (APC, SNMP v2c)

- **설정 → 하드웨어 → UPS** 에서 이름·주소·SNMP v2c 커뮤니티 문자열을 넣고 연결 시험 → 저장 (커뮤니티 문자열은 BMC 비밀번호와 같이 암호화 저장, 화면·API 로 돌려주지 않음).
- 읽는 값: 출력 상태(온라인·배터리·바이패스 등), 배터리 상태·잔량·남은 시간·온도·교체 필요, 입력 전압·마지막 전환 원인(정전 등), 부하, APC 이상 플래그(전원 모듈·배터리 고장 등) — APC PowerNet MIB 기준, RFC 1628(UPS-MIB) 보조.
- 감시: 하드웨어 감시에 kind `ups` 로 합침 — 대시보드 알림·상단 알림(종)·메일. 부하 80% 주의·95% 위험, 배터리 운전·배터리 이상·교체 필요·바이패스·무응답.
- 화면: 하드웨어 상태 화면 UPS 패널, AI·MCP `hardware_health` 의 `ups`.
- 포트: MOAVI → UPS **161/UDP**. SNMP v1·v3 와 PDU 는 지원하지 않음.
- 소스: `lib/moavi/ups/*`(snmp·apc·read·store·status), `api/v1/moavi/ups`, `components/moavi/MoaviUpsCard.tsx`·`MoaviUpsPanel.tsx`

## 9. 디스크 수명·SMART (Proxmox 노드)

BMC 가 디스크 정보를 주지 않는 서버도 많아, 노드 디스크는 **Proxmox VE API**(`/nodes/{node}/disks/list`, `/disks/smart`)로 읽습니다. 조회만 하고 노드에 아무것도 설치하지 않습니다.

| 항목 | 내용 |
|---|---|
| 수명(남은 %) | ① 관리자 규칙 (SSD, 모델 패턴 + SMART 속성 VALUE × 배율, 화면에 '추정') ② Proxmox 마모도(wearout) ③ NVMe `Percentage Used`, SAS `Percentage used endurance indicator` |
| 기본 규칙 | `TOSHIBA*` SATA SSD: 173번 VALUE × 0.5 (200 에서 시작), 169번(불량 블록) 증가 감시 — Proxmox 가 마모도를 N/A 로 주는 모델용 |
| 위험 | SMART 결과 FAILED, prefail 속성 VALUE ≤ 임계값, NVMe Critical Warning·예비 공간 부족, 남은 수명 ≤ 10% |
| 주의 | 일반 속성 VALUE ≤ 임계값, 5·187·197번 RAW > 0, NVMe 미디어 오류, 남은 수명 ≤ 20%, 증가 감시 속성이 처음 본 값보다 늘어남 |

- **설정 → 하드웨어 → 디스크 수명 (SMART)**: 켜기·끄기, 주의·위험 기준(%), 규칙 추가·수정, 지금 다시 읽기 (관리자, 기본 테넌트).
- **하드웨어 상태 화면**: '디스크 수명 (SMART)' 표 (노드·디스크·모델·수명·출처·사용 시간·온도·이상).
- **인벤토리 → 노드**: 요약의 '디스크 상태 (SMART)', 디스크 탭의 마모도에 MOAVI 수명(규칙이면 '추정')과 이상 표시.
- **감시**: 하드웨어 감시 kind `disk`(노드 단위) — 대시보드·종·메일 `[DISK]`. 15분 캐시, 읽지 못한 노드는 이전 상태 유지, 기능을 끄면 조용히 정리(복구 메일 없음).
- 소스: `lib/moavi/disks/*`(smart — 판정 로직·테스트, status, view), `api/v1/moavi/disks`, `components/moavi/MoaviDisk*.tsx`·`MoaviNodeDisks.jsx`, rebrand 패치(노드 디스크 탭, `connections/[id]/nodes/[node]/disks` route)
