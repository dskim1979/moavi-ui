# 공유 스토리지 설정 마법사 — 개발 계획

스토리지 메뉴에서 NFS·iSCSI·FC(파이버 채널) 공유 스토리지를 단계별로 붙이는 마법사.
멀티패스(경로 이중화)와 공유 LVM 까지 한 흐름으로 끝낸다. MOAVI 자체 기능(overlay)으로 만든다.

> 상태: **1~4단계 구현 (2026-10-29)**, **Pure FlashArray FC 실장비 확인 (2026-11-23, SAN-TEST 노드 1대: 재스캔·멀티패스 설정·LUN 등록·공유 LVM 마법사)** — iSCSI·LUN 확장·다중 노드(HA·라이브 마이그레이션)·공유 LVM 해제(2026-11-24 추가)는 검증 대기. 다른 제품의 기능 구성을 참고했으나 코드는 가져오지 않고 직접 만들었다.
>
> 구현 위치: 스토리지 화면 탭 `overlay/src/components/moavi/MoaviStorageTabs.tsx`·`MoaviSharedStorage.tsx` (rebrand 가 `storage/overview/page.jsx` 를 감쌈, 예전 주소 `/storage/shared` 는 탭으로 이동) · API `overlay/src/app/api/v1/moavi/storage/{shared,san}/route.ts` ·
> 명령·해석 `overlay/src/lib/moavi/storage/san.ts` · 공통 `…/storage/context.ts` · 데모 `demo/overlay/src/lib/moavi/demo/moaviDemo.ts`
>
> 계획과 다른 점: CHAP 은 이번에 넣지 않음(비밀번호가 노드 프로세스 목록에 보이지 않게 넘길 방법 확정 후). 메뉴 항목을 따로 두지 않고 스토리지 화면 안의 탭으로.
> 검수: `release.sh --test shared-storage-3` 로 시험 이미지를 만들어 시험 클러스터에서 확인한 뒤 `--promote`.

## 1. 목표와 범위

| 구분 | 포함 | 제외 (나중 또는 다른 메뉴) |
|---|---|---|
| 파일 공유 | NFS | SMB(CIFS) — 리눅스 기반이라 넣지 않음 |
| 블록 공유 | iSCSI, FC, 멀티패스, 공유 LVM(thick) | Ceph (Ceph 메뉴), ZFS over iSCSI |
| 운영 | 상태 조회, LUN 재스캔·확장, **공유 LVM 해제**(빈 VG·PV·멀티패스 장치, 화면 전용 — 2026-11-24) | **VM 디스크(LV)·LUN 데이터 삭제** (화면·AI 모두 만들지 않음), AI·MCP 의 해제·삭제 도구 |
| 스냅샷 | — | 공유 LVM 스냅샷 (6단계에서 따로 검토) |

## 2. 판 적용 순서

1. **main 에 개발 → 커뮤니티 번들에 먼저 포함**. 라이선스 조건 없이 커뮤니티에서 쓸 수 있게 둔다 (`requiredFeature` 없음).
2. 커뮤니티에서 안정화한 뒤 **다음 Enterprise 릴리스**(1.1.0 다음 버전)에 포함한다.
3. **1.1.0(GS 인증 대상)과 virtdev `/opt/moavi` 는 건드리지 않는다.** 태그도 옮기지 않는다 (`release.sh --no-tag`).

## 3. 화면 위치와 흐름

- **스토리지 화면 안의 탭** (메뉴 항목은 늘리지 않음): 스토리지 현황 | SAN 상태 | 공유 스토리지 추가 | 멀티패스 설정. 주소 `?tab=san|add|multipath`.
  - `rebrand-moavi.py` 의 `patch()` 로 `storage/overview/page.jsx` 의 기본 내보내기를 `MoaviStorageTabs` 로 감싼다 (`frontend/` 직접 수정 금지).
- 마법사 공통 단계: **① 유형 선택 → ② 연결 정보 → ③ 찾기(scan) → ④ 대상 선택 → ⑤ 옵션 → ⑥ 확인(실행할 작업 미리보기) → ⑦ 실행·노드별 결과**.

### 3-1. NFS

| 단계 | 내용 | 방법 |
|---|---|---|
| 연결 정보 | 클러스터, NFS 서버 주소 | — |
| 찾기 | 내보내기(export) 목록 | Proxmox API `GET /nodes/{node}/scan/nfs` |
| 옵션 | 스토리지 ID, 콘텐츠 유형(디스크·ISO·백업 등), 사용할 노드, NFS 버전(3·4·4.1·4.2), 마운트 옵션 | — |
| 실행 | 스토리지 등록 | `POST /storage` (`type=nfs`) |
| 확인 | 노드마다 마운트·용량 확인, 실패 노드 원인 표시 | `GET /nodes/{node}/storage/{id}/status` |

### 3-2. iSCSI

| 단계 | 내용 | 방법 |
|---|---|---|
| 연결 정보 | 포털 주소 (경로 이중화면 컨트롤러 포트마다 하나씩, 여러 개) | — |
| 찾기 | 타깃(IQN) 목록 | `GET /nodes/{node}/scan/iscsi` |
| 등록 | 포털마다 iSCSI 스토리지 등록 → Proxmox 가 모든 노드에서 로그인 | `POST /storage` (`type=iscsi`, 콘텐츠 없음) |
| 멀티패스 | 경로 2개 이상이면 멀티패스 장치로 묶였는지 확인 (4장) | 노드 SSH 조회 |
| 공유 LVM | 5장 마법사로 이어짐 | — |

- CHAP 인증은 Proxmox API 에 없음 → 노드 SSH 로 `iscsid.conf`·노드 설정 (3단계). 비밀번호는 명령 인자로 넘기지 않는다.

### 3-3. FC (파이버 채널)

로그인 단계가 없고, 스위치 조닝·어레이 LUN 매핑은 장비에서 한다. MOAVI 는 그 앞뒤를 돕는다.

| 단계 | 내용 | 방법 |
|---|---|---|
| HBA 조회 | 노드별 HBA: WWPN·WWNN, 포트 상태(Online·Linkdown), 속도, 드라이버(qla2xxx·lpfc 등). **WWPN 복사 버튼** (스토리지 담당자에게 전달) | SSH 읽기: `/sys/class/fc_host/host*/` |
| LUN 인식 | 조닝·매핑 후 **재스캔** (SCSI host scan). 링크를 끊는 LIP 는 기본에서 뺀다 | SSH: `/sys/class/scsi_host/host*/scan` |
| 확인 | 새 LUN: WWID·크기·제조사·경로 수 | SSH 읽기: `multipath -ll`, `lsblk` |
| 공유 LVM | 5장 마법사로 이어짐 | — |

## 4. 멀티패스 — Proxmox VE 위키 방식 (2026-10-30 공식 문서 확인 후 고침)

처음 구현(`shared-storage-1`·`-2`)은 `find_multipaths yes`·경로 선택 기본값·제외 목록을 직접 정했는데, 공식 문서 확인 결과
**Proxmox 권장과 달라** `shared-storage-3` 부터 아래로 바꿈.

| 근거 (확인일 2026-10-30) | 내용 | 반영 |
|---|---|---|
| [Proxmox VE 위키 Multipath](https://pve.proxmox.com/wiki/Multipath) (2026-09-15 판) | 제조사 권장이 없으면 **빈 multipath.conf**, `find_multipaths` 는 **기본값 `strict` 유지** → LUN WWID 를 `multipath -a` 로 등록 후 `multipath -r`. 이름은 WWID. 설정은 노드끼리 복제되지 않음. FC·SAS LUN 은 `multipath-tools-boot` + `update-initramfs -u -k all`. iSCSI `node.session.timeo.replacement_timeout` 기본 120초 → **15초 권장**. LVM: `pvcreate`·`vgcreate` 후 모든 노드 `pvscan --cache` | 설정 파일은 주석 + 확인된 제조사 항목만, **LUN 등록 단계** 추가, FC 면 boot 패키지·initramfs, iSCSI 15초(선택, 기본 켬) |
| [Pure — Recommended DM-Multipath Settings](https://support.everpuredata.com/r/linux/recommended-dmmultipath-settings) | FlashArray(SCSI) device 예시: service-time 0, `1 alua`, group_by_prio, prio alua, failback immediate, tur, fast_io_fail_tmo 10, no_path_retry 0, features 0, dev_loss_tmo 600 (RHEL 8 기준 시험, fast_io_fail_tmo·dev_loss_tmo 는 iSCSI 해당 없음) | Pure 를 고르면 이 device 항목을 넣음 |
| [NetApp — Proxmox VE 9.x](https://docs.netapp.com/us-en/ontap-sanhost/hu-proxmox-ve-9x.html) (원문 [proxmox-multipathing.adoc](https://github.com/NetAppDocs/ontap-sanhost/blob/main/_include/hu/proxmox-multipathing.adoc)) | ONTAP LUN 권장 값 표(운영체제 기본값과 같음): detect_prio yes, dev_loss_tmo infinity, failback immediate, fast_io_fail_tmo 5, features "2 pg_init_retries 50", flush_on_last_del always, no_path_retry queue, tur, group_by_prio, service-time 0, prio ontap, retain_attached_hw_handler yes, rr_weight uniform. find_multipaths "no" 는 선택. iSCSI replacement_timeout **5초** | **device 항목으로 명시**. 표의 polling_interval(defaults 전용)·hardware_handler "1"(표기 잘림으로 보임)은 뺌. find_multipaths 는 바꾸지 않고 등록 단계로 해결. iSCSI 는 Proxmox 권장 15초 유지 — NetApp 5초와 다름(검토) |
| [Dell KB 000220440](https://www.dell.com/support/kbdoc/en-us/000220440/io-goes-to-single-node-due-to-missing-mpio-configuration-on-hosts-side) (최종 수정 2026-05-19, 근거 Dell Host Connectivity Guide for Linux) | PowerStore: queue-length 0, group_by_prio, tur, detect_prio yes, failback immediate, no_path_retry 3, rr_min_io_rq 1, fast_io_fail_tmo 15. defaults 에 user_friendly_names yes·disable_changed_wwids yes | **PowerStore device 항목**. defaults 는 넣지 않음(Proxmox 방식: 이름 = WWID). Unity·VNX·SC·PowerMax 는 기본 장치 표 |
| [IBM — Settings for Linux hosts](https://ibm.com/docs/STHGUJ/com.ibm.flashsystem.5200.841.doc/svc_linux_settings.html) | 2145 Ubuntu 항목: group_by_prio, service-time 0, alua, tur, failback immediate, no_path_retry 5(또는 fail), retain_attached_hw_handler yes, fast_io_fail_tmo 5, rr_min_io 1000, rr_min_io_rq 1, rr_weight uniform. 배포판 항목을 섞지 말 것. SCSI 명령 timeout 120초 udev 규칙 권장 | **Ubuntu 항목을 device 로**(Proxmox 와 같은 Debian 계열). udev timeout 규칙은 **미반영 — 검토 필요** |
| HPE — 현재판 Alletra 9000·Primera 리눅스 구현 가이드를 찾지 못함 (옛 3PAR RHEL 가이드·dm-devel 2017 패치만) | multipath-tools 기본 장치 표(3PARdata VV): group_by_prio, alua, failback immediate, no_path_retry 18, fast_io_fail_tmo 10, dev_loss_tmo infinity | **값은 넣지 않음** — 기본 장치 표 + 설정 파일에 그 값을 주석으로. 어레이 호스트 persona 는 ALUA |
| Hitachi — SVOS Open-Systems Host Attachment Guide 를 안내(공개 문서 아님) | multipath-tools 기본 장치 표(HITACHI OPEN-): group_by_prio, failback immediate, no_path_retry 10 | **값은 넣지 않음** — 기본 장치 표 + 주석 |

| 기능 | 내용 |
|---|---|
| 상태 조회 | 노드별 설치·실행·설정 파일·boot 패키지, 멀티패스 장치와 경로 상태, **아직 등록하지 않은 SAN 디스크**(fc·iscsi·sas, OS 디스크 제외)를 WWID 로 묶어 노드별 경로 수 |
| 설정 적용 | 노드 한 대씩: multipath-tools(+FC 면 multipath-tools-boot) 설치 → 기존 설정 날짜 백업(기본은 기존 파일 유지) → 설정 파일 → 문법 오류면 되돌림 → (선택) iSCSI 15초 → multipathd 켜기 → FC 면 initramfs. 실패하면 멈춤 |
| LUN 등록 | 고른 WWID 를 모든 노드에 `multipath -a` → `multipath -r` → FC 면 initramfs. **SAN 상태 탭(재스캔 후 "멀티패스 미등록 LUN")과 공유 스토리지 추가 > 공유 LVM 장치 단계에서도 바로 등록** (2026-11-23, 같은 표 `RegisterLuns`). multipath-tools 없는 노드가 있으면 멀티패스 설정 탭으로 안내 |
| 다시 읽기 | 재스캔에 포함 (`multipathd reconfigure`, 크기 갱신) |
| 공유 LVM 해제 (2026-11-24) | SAN 상태 LUN 표의 [해제] → 점검(`lvm-remove-check`: VG, 이 VG 를 쓰는 Proxmox 스토리지, 남은 LV) → 고른 단계만 → VG 이름(VG 가 없으면 장치 이름) 입력. 순서: ① Proxmox 스토리지 등록 해제 ② VG·PV 삭제(노드 한 대, `vgremove`·`pvremove`, 다른 노드 `pvscan --cache`) ③ 모든 노드에서 멀티패스 장치 빼기(`multipath -w` → `multipath -f` → 경로 sd 장치 `delete` → FC 면 initramfs, 한 대씩, 실패하면 멈춤) ④ 관리자가 어레이에서 LUN 매핑 해제 ⑤ 재스캔. **LV 가 하나라도 있으면(VM 디스크) 아무것도 하지 않음**, 이 장치 하나로 된 VG 만, 파티션·파일 시스템 용도는 다루지 않음, ③ 은 모든 노드가 응답할 때만. 감사 로그 delete. 화면 전용 — AI·MCP 도구 없음 |

- **제조사 권장값은 미리 넣지 않음 (2026-11-24 사용자 결정)**: 관리자가 제조사 문서(호스트 연결 가이드)의 `device { … }` 항목을 멀티패스 설정 탭에 직접 붙여 넣고, 비우면 multipath-tools 내장 기본값. 장비별 실장비 검증이 필요 없어 "실장비 검증 전" 표시·`VENDOR_VERIFIED`·`VENDOR_OVERRIDES` 를 없앰. 위 표는 문서 조사 기록(참고)으로만 남김.
- **노드의 현재 설정 확인 (2026-11-24)**: 멀티패스 설정 탭을 열면 노드마다 `/etc/multipath.conf` 유무·크기·수정 시각·sha256(앞 16자)·MOAVI 가 만든 것인지, `/etc/multipath/conf.d/*.conf`, multipathd 실행 여부를 읽어 보여 줌(읽기만, `multipath-current`). 노드 간 같은지(없음 포함) 비교해 "모두 같음 / 노드마다 다름 / 없음" 표시. 내용 보기, 실제 적용 값(`multipathd show config` 중 이 SAN 장비 vendor 의 device 항목), 입력란으로 불러오기(불러오면 '그대로 둠' 체크 해제 — 백업 후 교체). '그대로 둠' 이 켜져 있으면 기존 파일이 있는 노드는 입력 내용을 쓰지 않는다는 설명을 체크 아래에 표시.
- **멀티패스 설정 화면 정리 (2026-11-24)**: 번호 단계 — ① 노드의 현재 설정(표: 파일·작성·수정 시각·sha256·multipathd, 펼치면 내용과 실제 적용 값 나란히) ② 적용 방식(기존 파일이 있을 때만: 기존 설정 유지(기본) / 새 설정으로 교체, 카드형 선택) ③ 제조사 권장 설정(교체·새로 만들 때만, 장비별 빈 틀 칩, '현재 설정 불러오기'는 노드가 모두 같을 때만) ④ 옵션·적용할 노드(칩) → '확인 후 적용' 이 서버 검사·미리보기 후 확인 창(대상 노드·만들 설정·백업 안내)에서 실행. 긴 설명은 '동작 방식' 버튼으로 접음.
- **여러 스토리지 (2026-11-24)**: 장비(제조사·모델)마다 빈 틀 버튼. 구역 밖의 `device { }` 블록은 검사기가 `devices { }` 안으로 모음 — 넣은 글에 devices 구역이 있으면 그 안 끝에, 없으면 하나 만들어 넣음(기존 설정을 불러온 뒤 다른 장비 틀을 더해도 오류 없음). 현재 설정 확인의 실제 적용 값은 보이는 모든 제조사 항목.
  - SAN 에 보이는 장비(SCSI vendor·product)로 **빈 틀**(`device { vendor … product … }`)만 넣어 주는 버튼 — 값은 넣지 않음.
  - 검사(`customMultipath`): 구역은 defaults · devices(device) · blacklist · blacklist_exceptions · overrides, 한 줄에 `구역 {`·`}`·`항목 값`. `*_callout`·`config_dir` 금지, 16,000자까지. `device {` 로 시작하면 `devices { }` 로 감쌈. 적용 때 `multipath -t` 문법 오류면 이전 설정으로 되돌림(기존 동작).
  - 이미 적용된 노드 설정은 그대로(Pure 권장값이 들어간 virtdev 시험 클러스터 포함) — 다시 적용할 때만 바뀜.
- 남은 확인: Dell E-Lab·HPE 구현 가이드·Hitachi Host Attachment Guide·IBM udev timeout, Debian(Proxmox) 의 multipath-tools 버전별 기본 장치 표 값(`multipathd show config`)을 실장비에서 비교.
- 격리망: `multipath-tools`(·`-boot`) 가 없으면 설치 실패로 멈추고 내부 저장소가 필요하다고 안내.

## 5. 공유 LVM 마법사 (iSCSI·FC 공통)

| 단계 | 내용 |
|---|---|
| 장치 선택 | 멀티패스 장치(`/dev/mapper/…`) 목록. **모든 노드에서 같은 WWID 로 보이는 장치만** 선택 가능 |
| 사용 중 검사 | 파티션·PV·파일 시스템 흔적이 있거나 OS·로컬 디스크면 제외 (이유 표시) |
| 확인 | WWID·크기를 보여 주고 **장치 이름을 직접 입력**해야 진행 |
| 실행 | 노드 한 대에서 `pvcreate`·`vgcreate` (SSH) → `POST /storage` (`type=lvm`, `vgname`, `shared=1`, 노드 지정) |
| 확인 | 모든 노드에서 VG·스토리지 상태 확인 |

- Proxmox VE 9 이상이면 "볼륨 체인 스냅샷" 옵션을 보여 주되 **기술 미리보기(운영 비권장)** 라고 표시하고 기본은 끈다.
- LUN 확장: 재스캔 → 멀티패스 크기 갱신(`multipathd resize map`) → `pvresize` 를 한 번에. 확인 단계를 둔다.

## 6. 스냅샷 (따로 검토)

공유 LVM 에서 `lvcreate -s` 로 직접 스냅샷을 만드는 방식은 **채택하지 않는다**. 이유:
- Proxmox 의 클러스터 잠금을 거치지 않아 다른 노드 작업과 겹치면 VG 메타데이터가 깨질 수 있다.
- 스냅샷이 있는 동안 라이브 마이그레이션·HA 장애 조치가 일어나면 일관성이 깨질 수 있다.
- Proxmox 가 스냅샷을 몰라 VM 삭제·디스크 이동·백업에서 문제가 생긴다.

대신 Proxmox VE 9 볼륨 체인 스냅샷이 정식 기능이 되면 화면에서 쉽게 쓰게 한다.

## 7. 서버 API (overlay)

`overlay/src/app/api/v1/moavi/storage/…` — 모두 로그인·관리자 확인, 변경 작업은 감사 기록.

| API | 하는 일 | 방식 |
|---|---|---|
| `POST …/scan` | NFS·iSCSI 찾기 | Proxmox API |
| `POST …/shared` | 스토리지 등록 (nfs·iscsi·lvm) | Proxmox API |
| `GET …/san/status` | 클러스터 전체 HBA·iSCSI 세션·멀티패스·LUN 요약 | SSH 읽기 (`executeSSH`) |
| `GET …/san/nodes/{node}` | 노드 하나 상세 | SSH 읽기 |
| `POST …/san/nodes/{node}/rescan` | SCSI 재스캔 (+ 멀티패스 갱신, PV 확장 선택) | SSH |
| `POST …/san/multipath/setup` | 멀티패스 간편 설정 (미리보기·노드 지정) | SSH |
| `POST …/san/lvm` | 공유 LVM 만들기 | SSH + Proxmox API |

- 노드 SSH 는 기존 `@/lib/ssh/exec` 의 `executeSSH` 를 쓴다 (오케스트레이터 없이 앱의 ssh2 로 동작 → 커뮤니티판에서도 됨). SSH 가 꺼진 연결은 조회 화면에 "노드 SSH 필요" 를 안내한다.
- 노드에서 실행하는 명령은 고정 문자열 + 검사한 값만 넣는다 (경로·WWID·IQN·포털 형식 검사).
- 지원 번들: 노드별 `multipath -ll`, iSCSI 세션, HBA 상태를 추가한다 (비밀값 제외).
- AI·MCP: `san_status` 조회 도구만 추가한다. 변경·삭제 도구는 만들지 않는다 (공유 LVM 해제도 화면에서 사람만).

## 8. 단계별 계획

| 단계 | 내용 | 위험 | 완료 기준 |
|---|---|---|---|
| 1 | **NFS 마법사** + 노드별 마운트 확인 | 낮음 (Proxmox API 만) | 시험 클러스터에 NFS 등록·해제, 실패 원인 표시 |
| 2 | **SAN 상태 조회**: HBA·iSCSI 세션·멀티패스·LUN, 끊긴 경로 표시, 지원 번들 | 낮음 (읽기만) | 가상 SAN 에서 경로 하나 끊으면 화면에 표시 |
| 3 | **iSCSI 마법사** (찾기·등록·CHAP), **재스캔·LUN 확장** | 중간 | 포털 2개 → 멀티패스 장치 1개 인식, LUN 확장 반영 |
| 4 | **공유 LVM 마법사**, **멀티패스 간편 설정** | 중간~높음 (노드 설정 변경) | 사용 중 장치 차단, 노드별 적용·중단, 3노드 HA·라이브 마이그레이션 확인 |
| 5 | **실장비 검증** — 사내 Pure (FC·iSCSI). 다른 제조사는 확보되는 장비·고객 현장 순서대로 | 시험용 볼륨만 사용 | FC·iSCSI 로 스캔·멀티패스·공유 LVM 만들기·LUN 확장 |
| 6 | 커뮤니티 번들 배포 → 안정화 → **다음 Enterprise 릴리스 포함** | — | 릴리스 노트·문서·데모 반영 |

## 9. 시험 환경

- **별도 시험 클러스터**(Proxmox VE 3노드, 중첩 가상화 가능)를 쓴다. **GS 시험 서버(virtdev `/opt/moavi`)·운영 서버는 쓰지 않는다.**
- NFS: 시험용 리눅스 VM 하나.
- iSCSI·멀티패스 개발: 시험용 VM 에 `targetcli` 로 LUN 을 만들고 네트워크 2개(포털 2개)로 경로 이중화. 경로 끊기·복구 시험.
- **실장비: 사내 Pure Storage (FC·iSCSI 둘 다 구성 가능)**.
  - 시험 전용 호스트·볼륨을 새로 만들어 쓴다. **기존 볼륨·호스트 매핑은 건드리지 않는다.**
  - FC 는 시험 노드의 FC HBA·스위치 조닝이 필요 — 연결 여부를 먼저 확인한다.
  - ~~멀티패스 제조사 설정은 Pure 부터 검증~~ → 2026-11-24 부터 제조사 권장값은 관리자가 직접 넣으므로 제조사별 검증 표시는 없음.
- 데모: `moavi/demo` 에 마법사·SAN 상태용 가상 응답을 넣어 demo.makussystems.co.kr 에서 보여 준다 (실행 단계는 시연용 결과만).

## 10. 남은 결정

- SAN 상태 조회의 경로 끊김 **알림**은 경보 기능(Enterprise)과 연결할지 — 커뮤니티는 화면 표시만.
- Pure 와 연결할 시험용 Proxmox 노드 (FC HBA 유무, iSCSI 네트워크 2개).
- 스토리지 장비 API 연동(볼륨·호스트 매핑 등)은 **하지 않는다**. 장비 쪽 볼륨 생성·매핑·조닝은 장비 관리 화면에서 하고, MOAVI 는 노드에서 스캔·멀티패스·공유 LVM 까지만 맡는다.
- 제조사별 `multipath.conf` 권장값은 MOAVI 가 넣지 않는다 — 관리자가 제조사 문서에서 가져와 넣음 (2026-11-24).
