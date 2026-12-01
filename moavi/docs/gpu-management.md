# GPU 관리 기능

> 상태: **1단계(모니터링) 배포·실측 완료 (Tesla P100 ×2)**, **2단계 패스스루 할당·3단계 vGPU 할당 구현 — 실장비 검증 대기**
> **서버·VM 준비 절차(Proxmox 호스트·GPU VM 에서 할 일)는 [GPU 서버·VM 준비 절차](gpu-setup-guide.md)** — VM 안 설정 스크립트 `moavi/scripts/gpu-guest-setup.sh`
> **Enterprise 전용** (2026-10-29) — 커뮤니티판·라이선스 없음·만료면 메뉴·화면·API·AI 도구·위젯이 꺼짐 (`overlay/src/lib/moavi/edition.ts`)
> 최종 갱신: 2026-10-29

## 1. 목표 범위 (로드맵)

| 단계 | 기능 | 호스트 NVIDIA 드라이버 | 상태 |
|---|---|---|---|
| 1 | 클러스터 통합 GPU 인벤토리, 할당 현황, 게스트 사용률, 대시보드 위젯 | 불필요 | **구현 완료** (GPU 서버 검증 대기) |
| 2 | GPU 패스스루 할당·해제 화면 (매핑 자동 생성) | 불필요 | **구현 완료** (검증 대기) — 사용률 이력·용량 계획·IOMMU 그룹 검사는 계획 |
| 3 | vGPU(mdev) 프로필 조회·할당·해제 (SR-IOV VF 포함) | **vGPU 매니저 드라이버 필요** (라이선스는 VM 쪽) | **구현 완료** (vGPU 호스트에서 검증 대기) — MIG 가시성·호스트 측 사용률은 계획 |
| 4 | AI 인프라 관리 (CUDA VM 템플릿, 테넌트별 GPU 할당량, 예약·스케줄링) | 3단계 기반 | 계획 |

## 2. 1단계 구현 내용

소스는 upstream 머지 충돌을 피하기 위해 **새 파일(overlay)** 로 두고, `rebrand-moavi.py` 가 frontend 로 복사합니다.

| 파일 | 역할 |
|---|---|
| `moavi/overlay/src/app/api/v1/moavi/gpu/route.ts` | GPU API (`GET /api/v1/moavi/gpu`) |
| `moavi/overlay/src/components/dashboard/widgets/MoaviGpuWidget.jsx` | 대시보드 위젯 "GPU 모니터링" |
| `moavi/scripts/rebrand-moavi.py` | 위젯 등록부(`widgetRegistry.js`)와 이름 번역(ko/en `widgetNames.moaviGpu`)에 한 줄씩 추가 |

### 2.1 API 동작

1. **연결 범위**: 대시보드 API 와 같은 규칙 (provider 전체 / msp 소유 / iaas vDC), RBAC 인프라 범위 적용
2. **GPU 탐지**: 노드별 `GET /nodes/{node}/hardware/pci`
   - 클래스 코드 `0x03xxxx`(디스플레이 컨트롤러) — **6자리** 비교
   - 벤더 `0x10de`(NVIDIA), `0x1002`(AMD) 만 — BMC 칩(ASPEED `0x1a03`, Matrox `0x102b`)은 같은 클래스라 벤더로 제외
3. **할당 대조**: 해당 노드 VM 의 `config` 에서 `hostpciN` 을 읽어 PCI 주소와 비교
   - 직접 주소(`0000:01:00.0`, `01:00`, 기능 번호 생략 = 전체 기능) 와 `mapping=이름`(클러스터 리소스 매핑 `/cluster/mapping/pci` 에서 이 노드의 `path`) 모두 처리
4. **사용률**: GPU 가 붙은 **실행 중** VM 안에서 QEMU 게스트 에이전트로 `nvidia-smi` 실행
   - `POST /nodes/{node}/qemu/{vmid}/agent/exec` — 인자는 **form 필드 `command` 반복**(JSON 단일 문자열 아님)
   - `GET .../agent/exec-status?pid=` 를 최대 약 3.6초 폴링
   - 조회 항목: `index,name,utilization.gpu,utilization.memory,memory.used,memory.total,temperature.gpu,power.draw`
   - VM 안 GPU 순서 ↔ 호스트 PCI 주소 순서로 대응
   - 명령은 **고정**(임의 명령 실행 불가). `MOAVI_GPU_GUEST_EXEC=0` 이면 수집 끔 (탐지·할당만)
5. **권한**: 노드 조회 권한(`NODE_VIEW`)이 있는 GPU 만, VM 조회 권한(`VM_VIEW`)이 없으면 VM 이름·사용률 숨김
6. **캐시**: 연결별 원자료 15초 (권한 필터는 요청마다)

### 2.2 응답 형식

```json
{
  "summary": { "total": 2, "assigned": 2, "idle": 0, "vgpuVms": 2, "vgpuCapable": 1, "reporting": 3, "avgUtil": 41, "guestExec": true },
  "gpus": [{
    "connId": "…", "cluster": "…", "node": "pve1", "pciId": "0000:01:00.0",
    "vendor": "NVIDIA", "model": "…", "iommuGroup": 14, "mdev": false, "vfs": 0,
    "mode": "passthrough",
    "vm": { "vmid": 101, "name": "ai-01", "status": "running", "slot": "hostpci0" },
    "vgpus": [],
    "metrics": { "util": 37, "memUtil": 12, "memUsedMiB": 5120, "memTotalMiB": 49140, "tempC": 54, "powerW": 110.5 },
    "metricsNote": null
  }, {
    "pciId": "0000:02:00.0", "mdev": true, "mode": "vgpu", "vm": null,
    "vgpus": [{ "vmid": 201, "name": "vdi-01", "status": "running", "slot": "hostpci0", "profile": "nvidia-63", "metrics": { "util": 22 }, "metricsNote": null }]
  }],
  "errors": [{ "connection": "…", "error": "…" }],
  "updatedAt": "2026-09-30T14:00:00.218Z"
}
```

`mode`: `passthrough`(VM 1대가 GPU 전체) / `vgpu`(`vgpus` 의 VM 들이 공유) / `null`(미할당). `mdev`: 호스트가 vGPU 프로필을 제공하는지. `?fresh=1` 은 15초 캐시를 건너뜀.

`metricsNote` 예: `게스트 에이전트 응답 없음`, `게스트 에이전트 실행 권한 없음`, `게스트 에이전트 비활성`, `VM 정지`, `nvidia-smi 종료 코드 N`, `사용률 수집 꺼짐`

### 2.3 위젯

- 대시보드 편집 → 위젯 추가 → **모니터링** → "GPU 모니터링" (기본 6×5)
- 상단: 전체 / 할당 / 유휴 / 평균 사용률
- 표: GPU(모델·노드·PCI) / VM / 사용률 막대 / 메모리 % / 온도, 30초 갱신
- 사용률을 못 읽으면 사유 표시, 일부 클러스터 조회 실패 시 경고 표시
- 화면 문구 한국어·영어

## 2-1. GPU 관리 화면 — 패스스루·vGPU 할당 (2·3단계)

메뉴 **인프라 > GPU 관리** (provider 테넌트, 노드 조회 권한). GPU 목록에서 **[할당]**, VM 옆 **[해제]** 로 관리합니다.

| 항목 | 동작 |
|---|---|
| 목록 | GPU 별 방식(패스스루 / vGPU ×N / 미할당), 할당 VM 과 vGPU 프로필, VM 별 사용률, `vGPU 가능`·`SR-IOV VF` 표시 |
| 패스스루 할당 | GPU 전체를 VM 1대에. `hostpciN = mapping=gpu-<노드>-<버스>[,pcie=1]` (q35 머신이면 pcie=1) |
| vGPU 할당 | 프로필(예 `nvidia-63`)과 **남은 수**를 보고 선택 → `hostpciN = mapping=vgpu-<노드>-<버스>,mdev=<프로필>`. 한 GPU 를 여러 VM 이 공유 |
| SR-IOV GPU (Ampere 이후) | VF 들을 물리 GPU 아래로 묶어 표시, vGPU 매핑에 VF 를 모두 넣고 Proxmox 가 빈 VF 를 고름. 남은 수 = 프로필을 제공하는 빈 VF 수 |
| 리소스 매핑 | Proxmox 는 PCI 주소 직접 지정을 `root@pam` 에게만 허용 → **매핑으로 할당**. 이 GPU 를 가리키는 매핑이 있으면 그대로 쓰고, 없으면 자동 생성 (vGPU 는 mdev 사용 매핑) |
| 해제 | 선택한 VM 의 해당 `hostpciN` 만 삭제 (GPU 를 가리키는 항목만 지울 수 있음) |
| 실행 중 VM | 설정은 즉시 저장되고 **VM 정지 후 시작** 때 적용 (Proxmox 보류 변경) |
| 충돌 방지 | 패스스루 중인 GPU 는 추가 할당 불가, vGPU 사용 중인 GPU 는 패스스루 불가, 같은 VM 중복 할당 불가, 남은 수 0 인 프로필 선택 불가 |
| 권한 | 대상 VM 의 `vm.config.hardware`, 매핑 자동 생성은 연결 관리(`connection.manage`), provider 테넌트만 |
| 감사 로그 | VM 설정 변경(할당·해제·실패)과 매핑 생성이 감사 로그에 남음 |
| AI 운영 도우미 | `gpu_status` 도구가 방식·vGPU 프로필·VM 별 사용률까지 답함 (조회 전용) |
| 언어 | 화면·안내·오류 문구와 위젯의 사용률 사유 문구가 화면 언어(한국어/English)를 따름 — 사유는 캐시에 코드로 두고 요청마다 번역 |

**vGPU 가 되려면 (호스트)**: Proxmox 호스트에 **NVIDIA vGPU 매니저(호스트) 드라이버**가 올라가 GPU 가 mdev 프로필을 내놓아야 합니다 — 없으면 화면에 `패스스루만` 으로 표시되고 vGPU 선택이 막힙니다.
**라이선스는 VM 쪽 문제**: NVIDIA vGPU 라이선스(라이선스 서버·클라이언트 토큰)는 VM 안 게스트 드라이버가 받는 것이며, MOAVI 의 할당·해제와는 무관합니다. 라이선스가 없으면 VM 안에서 GPU 성능이 제한됩니다.

소스: `api/v1/moavi/gpu/manage/route.ts`(할당·해제·프로필), `lib/moavi/gpu/pci.ts`(PCI·hostpci 해석, 모니터링 API 와 공용), `app/(dashboard)/infrastructure/gpu/page.tsx`(화면), 메뉴는 `rebrand-moavi.py`.

아직 하지 않은 것: IOMMU 그룹 공유 검사(같은 그룹 장치 경고), `x-vga`(주 GPU) 옵션, MIG 인스턴스 표시, 호스트 `nvidia-smi` 기반 vGPU 별 사용률.

## 3. 검증 현황

| 항목 | 결과 |
|---|---|
| 빌드·배포 (`main`, 커밋 21dfa4c4) | 완료 |
| API 인증·권한·연결 범위 처리 | 정상 (`/api/v1/moavi/gpu` 가 연결 없음 상태에서 빈 결과 + errors 없음) |
| GPU 탐지·할당 대조 | **GPU 서버 연결 후 검증 필요** |
| 게스트 에이전트 사용률 | **GPU 서버 연결 후 검증 필요** |

### 3.1 GPU 서버 연동 시 사전 확인

GPU 노드 셸에서:

```bash
# PCI 클래스·벤더 형식 확인 (NVIDIA 가 0x030000 0x10de, BMC 는 다른 벤더여야 함)
pvesh get /nodes/$(hostname)/hardware/pci --output-format json | python3 -c 'import sys,json; [print(d["id"], d.get("class"), d.get("vendor"), d.get("device_name","")) for d in json.load(sys.stdin) if str(d.get("class","")).startswith("0x03")]'

# VM 안 nvidia-smi 동작 확인 (API 와 같은 명령)
qm guest exec <vmid> -- nvidia-smi --query-gpu=index,name,utilization.gpu,utilization.memory,memory.used,memory.total,temperature.gpu,power.draw --format=csv,noheader,nounits
```

### 3.2 필요 조건

| 조건 | 내용 |
|---|---|
| VM | `qemu-guest-agent` 설치, VM 옵션 "QEMU Guest Agent" 활성, NVIDIA 드라이버(`nvidia-smi`) |
| API 토큰 권한 | 사용률: `VM.GuestAgent.Unrestricted` (PVE 9) / `VM.Monitor` (PVE 8) |

## 4. 2단계 이후 설계 메모

### 4.1 패스스루 할당 (2단계 — 구현됨, 2-1 참고)

- Proxmox 는 **PCI 주소 직접 지정 할당을 `root@pam` 비밀번호 로그인에만 허용**합니다. MOAVI 는 API 토큰을 쓰므로 **리소스 매핑(`mapping=이름`) 방식만 가능**합니다 (upstream `components/hardware/utils.ts` `isRawPassthrough` 주석 참고).
- 흐름: GPU 선택 → 매핑이 없으면 `/cluster/mapping/pci` 에 생성 → VM 선택 → IOMMU 그룹·사용 중 검사 → `hostpciN = mapping=…,pcie=1[,x-vga=1]` → 실행 중이면 재시작 안내
- 필요 권한: `Mapping.Use`, `VM.Config.HWType`, (매핑 생성) `Mapping.Modify`
- 기존 VM 하드웨어 화면: `components/hardware/AddOtherHardwareDialog.tsx` (매핑 기반 PCI 추가 지원, mdev 미지원) — vGPU 는 GPU 관리 화면에서

### 4.2 vGPU (3단계 — 할당 구현됨, 2-1 참고)

- Proxmox API: `GET /nodes/{node}/hardware/pci/{pciid}/mdev` 로 프로필 조회, 할당은 `hostpciN = mapping=…,mdev=<프로필>` (매핑에 mdev 사용 설정)
- 호스트 조건: vGPU 지원 GPU(데이터센터급), **NVIDIA vGPU 매니저(호스트) 드라이버**, Ampere 이후는 SR-IOV VF 활성화. 라이선스(라이선스 서버·클라이언트 토큰)는 **VM 안 게스트 드라이버**에 필요 — 관리 기능과는 별개
- **알려진 장벽 (Makus Virt 경험)**: Proxmox 커널 7.0.x 와 NVIDIA 550.163.01 드라이버 간 커널 심볼 비호환(`__vm_flags`, `in_irq` 등)으로 DKMS 빌드 실패. Proxmox 가 NVIDIA vGPU 지원 조합으로 안내하는 커널·드라이버로 맞춰야 함
- 호스트 드라이버가 올라가면 호스트 `nvidia-smi` 로 MIG·vGPU별 사용률을 게스트 에이전트 없이 수집 가능

## 5. Makus Virt 에서 옮겨온 교훈

1. PCI 클래스 코드는 **6자리**(`030000`) — 4자리 비교는 매칭 실패
2. `pci-class` 파라미터를 빈 문자열로 보내면 결과 없음 — 파라미터 없이 전체 조회 후 필터
3. BMC 칩(ASPEED/Matrox)도 디스플레이 클래스 — **벤더 ID 로 필터**
4. 패스스루 GPU 는 호스트 `nvidia-smi` 로 보이지 않음 — **게스트 에이전트 exec**
5. exec 인자는 **반복 form 필드**

## 부록. 사용률이 표시되지 않을 때 (위젯 문구별 조치)

| 위젯 문구 | 원인 | 조치 |
|---|---|---|
| 게스트 에이전트 비활성 | VM 설정에서 QEMU 게스트 에이전트가 꺼짐 | VM 옵션 → QEMU Guest Agent 사용 → VM **종료 후 시작** |
| 게스트 에이전트 응답 없음 | VM 안에 `qemu-guest-agent` 미설치·중지 | VM 안에서 설치 후 `systemctl enable --now qemu-guest-agent` |
| VM 안에서 명령 실행 차단됨 | Rocky·RHEL 계열 기본값으로 guest-exec 차단 (확인: 호스트에서 `qm guest exec <vmid> -- nvidia-smi` → "has been disabled") | 기관 보안 정책 허용 시 `/etc/sysconfig/qemu-ga` 의 허용 목록(`--allow-rpcs`)에 `guest-exec,guest-exec-status` 추가 또는 차단 목록에서 제거 후 에이전트 재시작 |
| VM 안에 nvidia-smi 없음 | VM 에 NVIDIA 드라이버 미설치 | VM 안에 NVIDIA 드라이버 설치 |
| NVML 권한 부족 — SELinux … | Rocky·RHEL 의 SELinux 가 에이전트(virt_qemu_ga_t)에서 실행한 nvidia-smi 의 GPU 접근을 차단 | VM 안에서 `semanage fcontext -a -t virt_qemu_ga_unconfined_exec_t <nvidia-smi 실제 경로>`, `restorecon`, `setsebool -P virt_qemu_ga_run_unconfined on` (SELinux 는 유지) |
| 게스트 에이전트 실행 권한 없음 | MOAVI 연결 토큰에 VM 에이전트 권한 없음 | PVE 9: `VM.GuestAgent.Unrestricted`, PVE 8: `VM.Monitor` 권한 부여 |

실측 사례 (2026-09-30, makus-pve01): Tesla P100 2장 탐지·할당 정상, VM 110 사용률·온도 표시, VM 100(Rocky 9.5)은 guest-exec 차단 → 허용 후 SELinux 로 NVML 권한 부족 → nvidia-smi 에만 SELinux 예외를 두어 **해결 (두 GPU 모두 사용률 표시 확인)**.
