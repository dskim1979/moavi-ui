# GPU 서버·VM 준비 절차

> MOAVI GPU 모니터링을 쓰기 위해 **Proxmox 호스트**와 **GPU VM** 에서 해야 할 일
> 최종 갱신: 2026-09-30 · 실측: makus-pve01, Tesla P100 ×2 (Ubuntu VM·Rocky 9.5 VM)
> 기능 설명은 [GPU 관리 기능](gpu-management.md)

## 한눈에 보기

| 단계 | 어디서 | 할 일 | MOAVI 에서 보이는 것 |
|---|---|---|---|
| 1 | Proxmox 호스트 | IOMMU·VFIO 로 GPU 패스스루 준비 | — |
| 2 | Proxmox (웹) | GPU 리소스 매핑 만들기 | — |
| 3 | Proxmox (웹) | VM 에 GPU 연결, QEMU 게스트 에이전트 켜기 | **GPU 탐지·할당 현황** |
| 4 | Proxmox (웹) | MOAVI 연결 토큰에 게스트 에이전트 권한 | — |
| 5~6 A | GPU VM 안 — **Ubuntu·Debian** | NVIDIA 드라이버, 게스트 에이전트 | **GPU 사용률·메모리·온도** |
| 5~6 B | GPU VM 안 — **Rocky·RHEL·AlmaLinux** | NVIDIA 드라이버, 게스트 에이전트, **명령 실행 허용, SELinux 예외** | **GPU 사용률·메모리·온도** |
| 7 | Proxmox 호스트 | `qm guest exec` 로 확인 | — |
| 8 (선택) | Proxmox 호스트·VM | vGPU: 호스트 vGPU 매니저 드라이버, VM 게스트 드라이버·라이선스 | **vGPU 프로필 할당** (GPU 관리 화면) |

1~3단계만 해도 MOAVI 에 GPU 목록과 어느 VM 에 할당됐는지가 표시됩니다. **사용률**까지 보려면 4~6단계가 필요합니다.
2~3단계(매핑·VM 연결)는 MOAVI **인프라 > GPU 관리**의 [할당] 으로도 할 수 있습니다 (4단계의 할당 권한 필요).

---

## 1. Proxmox 호스트 — GPU 패스스루 준비

**BIOS**: Intel VT-d / AMD IOMMU(AMD-Vi) 사용, 큰 메모리 GPU 는 Above 4G Decoding 사용.

호스트 쉘에서:

```bash
# IOMMU 켜짐 확인 (PVE 8.2 이상 커널은 Intel 도 기본 켜짐)
dmesg | grep -e DMAR -e IOMMU | head
```

켜져 있지 않으면 커널 옵션을 추가합니다 (Intel: `intel_iommu=on iommu=pt`, AMD: `iommu=pt`).

```bash
# GRUB 부팅: /etc/default/grub 의 GRUB_CMDLINE_LINUX_DEFAULT 에 추가 후
update-grub
# systemd-boot(ZFS 루트 등): /etc/kernel/cmdline 에 추가 후
proxmox-boot-tool refresh
```

VFIO 모듈과 호스트 GPU 드라이버 차단 (호스트가 GPU 를 쓰지 않도록):

```bash
printf 'vfio\nvfio_iommu_type1\nvfio_pci\n' >> /etc/modules
printf 'blacklist nouveau\nblacklist nvidia\nblacklist nvidiafb\n' > /etc/modprobe.d/blacklist-gpu.conf
update-initramfs -u -k all && reboot
```

재부팅 후 확인 — `Kernel driver in use: vfio-pci` 면 정상:

```bash
lspci -nnk | grep -A3 -i nvidia
```

> vGPU(mdev)·MIG 기반 vGPU 는 이 방식이 아니라 호스트에 NVIDIA vGPU 드라이버와 라이선스가 필요합니다 ([GPU 관리 기능](gpu-management.md) 3단계).

## 2. Proxmox — GPU 리소스 매핑

**Datacenter → Resource Mappings → PCI Devices → Add**

- 이름 예: `gpu-p100-1`, 노드별로 해당 GPU 의 PCI 주소 선택
- MOAVI 는 원시 PCI 주소 할당(root@pam 전용) 대신 **매핑으로 할당**합니다 — 매핑이 있어야 이후 MOAVI 화면에서 할당·해제(로드맵 2단계)가 가능하고, 현재 할당 현황도 정확히 표시됩니다.

## 3. Proxmox — VM 에 GPU 연결

VM → **Hardware → Add → PCI Device** → **Mapped Device** 에서 2단계 매핑 선택

| 설정 | 권장 |
|---|---|
| Machine | `q35` |
| BIOS | OVMF (UEFI) |
| PCI Device 옵션 | All Functions, ROM-Bar, PCI-Express 사용 |
| CPU 유형 | `host` |
| Options → QEMU Guest Agent | **사용** |

> 게스트 에이전트를 새로 켰다면 VM 을 **종료(Shutdown) 후 시작(Start)** 하세요. 재부팅만으로는 에이전트 통신 장치가 붙지 않습니다.

## 4. Proxmox — MOAVI 연결 토큰 권한

MOAVI 가 VM 안 `nvidia-smi` 를 실행하려면 연결에 쓰는 API 토큰(예: `moavi@pve!moavi-token`)에 권한이 필요합니다.

| Proxmox 버전 | 필요 권한 (VM 경로 `/vms` 또는 해당 VM) |
|---|---|
| PVE 9 | `VM.GuestAgent.Unrestricted` |
| PVE 8 | `VM.Monitor` |

권한이 없으면 위젯에 "게스트 에이전트 실행 권한 없음" 이 표시됩니다.

**GPU 관리 화면에서 할당·해제까지 하려면** (인프라 > GPU 관리) 같은 토큰에 아래 권한을 더합니다.

| 용도 | 경로 | 권한 |
|---|---|---|
| VM 에 GPU(패스스루·vGPU) 연결·해제 | `/vms` (또는 해당 VM) | `VM.Config.HWType` |
| 매핑으로 연결 | `/mapping/pci` | `Mapping.Use` |
| 매핑 자동 생성 (이 GPU 매핑이 없을 때) | `/mapping/pci` | `Mapping.Modify` — 2단계에서 매핑을 미리 만들어 두면 불필요 |

vGPU 는 추가로 **호스트에 NVIDIA vGPU 매니저 드라이버**가 있어야 프로필이 보입니다 (아래 8단계). 라이선스는 VM 안 게스트 드라이버에 필요하며 MOAVI 할당과는 무관합니다.

## 5~6. GPU VM 안 — OS 별 설정

VM 의 OS 계열에 따라 **A** 또는 **B** 를 따르세요. 차이는 Rocky·RHEL 계열에만 있는 두 가지 보안 기본값(에이전트 명령 실행 차단, SELinux)입니다.

| 항목 | A. Ubuntu·Debian | B. Rocky·RHEL·AlmaLinux |
|---|---|---|
| NVIDIA 드라이버 | `ubuntu-drivers` | NVIDIA CUDA 저장소 + DKMS |
| 게스트 에이전트 | 설치·실행 | 설치·실행 |
| 에이전트 명령 실행(guest-exec) | **기본 허용** — 조치 없음 | **기본 차단** — 허용 목록에 추가 |
| SELinux | 해당 없음 (AppArmor 는 영향 없음) | **nvidia-smi 예외 필요** (Enforcing 일 때) |
| 실측 | VM 110 makus-diag-gpu — 추가 조치 없이 동작 | VM 100 makus-erp (Rocky 9.5) — 두 조치 후 동작 |

공통 주의 — **Secure Boot**: Proxmox 의 OVMF 에서 "Pre-Enroll keys" 로 VM 을 만들면 Secure Boot 가 켜져, 서명되지 않은 NVIDIA 드라이버가 올라오지 않습니다(`nvidia-smi` 가 "couldn't communicate with the NVIDIA driver").
VM 의 UEFI 설정(부팅 시 Esc → Device Manager → Secure Boot Configuration)에서 끄거나, 드라이버 설치 중 MOK 키를 등록하세요.

---

### A. Ubuntu·Debian

**A-1. NVIDIA 드라이버**

```bash
sudo apt update && sudo apt install -y ubuntu-drivers-common
sudo ubuntu-drivers install --gpgpu        # 서버용(데이터센터 GPU) 드라이버 — 데스크톱이면 --gpgpu 없이
sudo reboot
```

Debian 은 `non-free` 저장소를 켜고 `sudo apt install -y nvidia-driver` 후 재부팅합니다.
확인: `nvidia-smi` 가 GPU 목록을 보여야 합니다.

**A-2. 게스트 에이전트**

```bash
sudo apt install -y qemu-guest-agent
sudo systemctl start qemu-guest-agent
systemctl is-active qemu-guest-agent        # active
```

> Ubuntu 의 qemu-guest-agent 는 에이전트 장치가 있으면 부팅 때 자동 시작되는 서비스라 `enable` 경고가 나와도 정상입니다.

A 는 여기까지입니다 — 명령 실행 허용·SELinux 조치가 필요 없습니다. **7단계**로 확인하세요.

---

### B. Rocky·RHEL·AlmaLinux (8·9)

**B-1. NVIDIA 드라이버** (Rocky·RHEL 9 예, 8 이면 저장소 주소의 `rhel9` → `rhel8`)

```bash
sudo dnf install -y epel-release
sudo dnf config-manager --add-repo https://developer.download.nvidia.com/compute/cuda/repos/rhel9/x86_64/cuda-rhel9.repo
sudo dnf install -y kernel-devel-$(uname -r) kernel-headers-$(uname -r)
sudo dnf module install -y nvidia-driver:latest-dkms
sudo reboot
```

확인: `nvidia-smi` 가 GPU 목록을 보여야 합니다. 격리망이면 드라이버 RPM 을 별도 반입해 `dnf install ./*.rpm` 으로 설치합니다.

**B-2. 게스트 에이전트**

```bash
sudo dnf install -y qemu-guest-agent
sudo systemctl enable --now qemu-guest-agent
```

**B-3. 에이전트 명령 실행 허용** — 기본값이 차단 (`qm guest exec` → "Command guest-exec has been disabled")

```bash
grep -- '--allow-rpcs=' /etc/sysconfig/qemu-ga      # 허용 목록 형식인지 확인 (RHEL·Rocky 9)
sudo cp -p /etc/sysconfig/qemu-ga /etc/sysconfig/qemu-ga.bak
sudo sed -i -E '/--allow-rpcs=/{/guest-exec-status/!s/(--allow-rpcs=)/\1guest-exec,guest-exec-status,/}' /etc/sysconfig/qemu-ga
sudo systemctl restart qemu-guest-agent
```

설정이 `--block-rpcs=` / `BLACKLIST_RPC=` (차단 목록) 형식이면(8 계열 일부) 목록에서 `guest-exec`, `guest-exec-status` 를 지웁니다:
`sudo sed -i -E 's/guest-exec-status,?//g; s/guest-exec,?//g' /etc/sysconfig/qemu-ga`

**B-4. SELinux 예외** — `getenforce` 가 `Enforcing`/`Permissive` 일 때 (`qm guest exec` → "Failed to initialize NVML: Insufficient Permissions")

```bash
sudo dnf install -y policycoreutils-python-utils        # semanage 가 없으면
sudo semanage fcontext -a -t virt_qemu_ga_unconfined_exec_t "$(readlink -f /usr/bin/nvidia-smi)"
sudo restorecon -v "$(readlink -f /usr/bin/nvidia-smi)"
sudo setsebool -P virt_qemu_ga_run_unconfined on
```

`nvidia-smi` 실행 파일 **하나에만** "에이전트가 격리 없이 실행해도 되는 프로그램" 표시를 붙이고 그 허용 스위치를 켜는 방식입니다. **SELinux 는 끄지 않습니다.**
NVIDIA 드라이버를 업데이트해 `nvidia-smi` 가 새 파일로 바뀌면 `restorecon` 줄을 다시 실행하세요 (등록한 규칙은 유지됨).

---

### 스크립트로 한 번에 (A·B 공통)

`moavi/scripts/gpu-guest-setup.sh` 가 OS 를 알아서 판단해 위 A-2 또는 B-2~B-4 를 적용합니다 (드라이버 설치는 제외).

```bash
sudo bash gpu-guest-setup.sh --check   # 무엇이 필요한지 확인만 (변경 없음)
sudo bash gpu-guest-setup.sh           # 적용 (이미 된 항목은 건너뜀, 원본 설정 백업)
```

> **보안**: B-3·B-4 는 Proxmox 관리 권한(API 토큰)으로 이 VM 안에서 명령을 실행할 수 있게 합니다.
> 공공기관은 보안 정책상 허용 여부를 먼저 확인하세요. 허용되지 않으면 생략하고, MOAVI 는 사용률 없이 탐지·할당 현황만 표시합니다.

Windows VM: virtio-win 의 QEMU 게스트 에이전트를 설치하면 되며, `nvidia-smi` 는 NVIDIA 드라이버와 함께 설치됩니다 (실측 전).

## 7. Proxmox 호스트 — 확인

```bash
qm agent <VMID> ping && echo "에이전트 OK"
qm guest exec <VMID> -- nvidia-smi --query-gpu=name,utilization.gpu --format=csv
```

GPU 이름과 사용률이 나오면 MOAVI 대시보드 **GPU 모니터링** 위젯에도 30초 안에 표시됩니다.

## 8. (선택) vGPU — 한 GPU 를 여러 VM 이 나눠 쓰기

패스스루(1~3단계)는 GPU 1장을 VM 1대가 씁니다. **vGPU** 는 프로필(예: 4GB·8GB 조각) 단위로 여러 VM 에 나눠 줍니다. MOAVI 는 **인프라 > GPU 관리**에서 프로필 선택·할당·해제를 하며, 준비는 아래와 같습니다.

| 어디서 | 할 일 | 비고 |
|---|---|---|
| Proxmox 호스트 | **NVIDIA vGPU 매니저(호스트) 드라이버** 설치 (NVIDIA 라이선스 포털의 vGPU 소프트웨어 — Linux KVM 용) | Proxmox 가 안내하는 커널·드라이버 지원 조합으로 맞춤. 1단계의 `vfio-pci` 바인딩·nouveau 차단 중 **vGPU 로 쓸 GPU 는 vfio 바인딩에서 제외** |
| Proxmox 호스트 | (Ampere 이후 SR-IOV GPU) VF 활성화: `/usr/lib/nvidia/sriov-manage -e ALL` (부팅 때 자동 실행 설정) | Pascal·Volta·Turing 은 VF 없이 GPU 자체가 프로필 제공 |
| Proxmox 호스트 | 프로필 확인: `pvesh get /nodes/<노드>/hardware/pci/<PCI 주소>/mdev` | 목록이 나오면 MOAVI 에 `vGPU 가능` 으로 표시 |
| MOAVI | 인프라 > GPU 관리 → [할당] → vGPU → 프로필·VM 선택 | vGPU 매핑(mdev 사용)은 없으면 자동 생성 (4단계 권한) |
| GPU VM 안 | NVIDIA **vGPU 게스트 드라이버** 설치 + **라이선스** 설정 (라이선스 서버 또는 클라이언트 설정 토큰) | 라이선스는 여기서만 필요. 확인: `nvidia-smi -q \| grep -i -A2 license` |

- 한 GPU 에는 보통 **같은 프로필만** 섞어 쓸 수 있습니다 (다른 프로필이 쓰이면 남은 수가 0 으로 보임).
- 지원 GPU·버전은 NVIDIA vGPU 지원 목록을 확인하세요. 오래된 세대(예: Pascal P100)는 최신 vGPU 버전에서 지원이 빠졌을 수 있습니다.
- 사용률은 패스스루와 같이 VM 안 게스트 에이전트의 `nvidia-smi` 로 VM 별로 보입니다 (5~6단계).

## 문제 해결 — 위젯 문구별

| 위젯 문구 | 확인 결과 | Ubuntu·Debian | Rocky·RHEL·AlmaLinux |
|---|---|---|---|
| 게스트 에이전트 비활성 | VM 옵션의 QEMU Guest Agent 꺼짐 | 3단계 — 켜고 VM 종료 후 시작 | 같음 |
| 게스트 에이전트 응답 없음 | `qm agent <VMID> ping` 실패 | A-2 | B-2 |
| VM 안에서 명령 실행 차단됨 | `qm guest exec` → "Command guest-exec has been disabled" | (해당 없음 — 기본 허용) | **B-3** |
| NVML 권한 부족 — SELinux … | `qm guest exec` → "Failed to initialize NVML: Insufficient Permissions" (exit 4) | (해당 없음) | **B-4** |
| VM 안에 nvidia-smi 없음 / NVIDIA 드라이버 동작 안 함 | VM 에서 `nvidia-smi` 실패 | A-1, Secure Boot 확인 | B-1, Secure Boot 확인 |
| 게스트 에이전트 실행 권한 없음 | MOAVI 토큰 권한 부족 | 4단계 | 4단계 |
| VM 정지 | VM 이 꺼져 있음 | VM 시작 | VM 시작 |

### 실측 기록 (2026-09-30, makus-pve01)

| VM | OS | 결과 |
|---|---|---|
| 110 makus-diag-gpu | Ubuntu | 추가 설정 없이 사용률·온도 표시 |
| 100 makus-erp | Rocky 9.5 | ① guest-exec 차단 → 허용 목록 추가 ② NVML 권한 부족(SELinux) → nvidia-smi 예외 → **사용률 표시** |
