# 설치

MOAVI 는 Linux 서버 한 대에 Docker 컨테이너로 설치합니다. 모든 판이 같은 설치 스크립트를 쓰며, Docker 가 없으면 스크립트가 함께 설치합니다.

## 준비

| 항목 | 내용 |
|---|---|
| 운영체제 | Linux 64비트 — Ubuntu, Debian, Rocky, AlmaLinux, RHEL |
| 권한 | root (또는 sudo) |
| 사양 | 최소 2 vCPU · 메모리 4GB · 디스크 40GB / 권장 4 vCPU · 8GB · 100GB (노드 50대·VM 1,000대 이하) |
| 시간 | NTP 로 시간 동기화 |
| 들어오는 포트 | 443 (80 은 443 으로 넘김, 선택) |
| 나가는 포트 | Proxmox VE 8006 (선택: PBS 8007, SSH 22, BMC 443, UPS 161/UDP 등) |
| Proxmox | Proxmox VE 8.x, 9.x |

전체 포트 표는 [설치 요구 사항 · 방화벽 포트](../requirements.md)를 보세요.

## 어떤 방법으로 설치할까요

| 상황 | 방법 |
|---|---|
| 무료로 쓰기 | [Community 설치](#community-설치) — 설치 코드 없이 |
| 30일 동안 모든 기능을 써 보기 | [설치 코드로 설치](#install-code) — 매커스·파트너에게 무료 설치 코드를 받아서 |
| 구매한 Standard·Enterprise | [설치 코드로 설치](#install-code) |
| 인터넷이 없는 격리망 | [격리망(오프라인) 설치](#격리망오프라인-설치) |

## Community 설치

설치 코드 없이 한 줄로 설치합니다. 무료 기능으로 동작합니다.

```bash
curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo bash -s -- --community
```

설치가 끝나면 브라우저로 `https://<서버 주소>` 에 접속해 [첫 설정](getting-started.md)을 합니다.

!!! note "Community 설치에는 없는 것"
    30일 평가판, 유료 기능, sFlow 수집·방화벽 로그 수신은 없습니다. 권한 관리가 유료 기능이라 모든 계정이 관리자 권한을 가집니다.

## 설치 코드로 설치 (Standard · Enterprise · 평가판) {#install-code}

1. (주)매커스시스템즈 또는 파트너에게 **설치 코드**를 받습니다. 평가판 코드는 support@makussystems.co.kr 로 무료로 요청할 수 있습니다.
2. 설치 서버에서 실행합니다.

    ```bash
    curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo bash -s -- --code <설치 코드>
    ```

3. `https://<서버 주소>` 에 접속해 [첫 설정](getting-started.md)을 합니다.

설치 코드로 설치하면 그날부터 **30일 동안 Enterprise 의 모든 기능**을 노드 제한 없이 씁니다. 그 사이 **설정 > 라이선스**에서 라이선스를 활성화하면 구매한 판으로 바뀝니다. 라이선스 없이 30일이 지나면 Community 로 동작하며 데이터와 설정은 그대로 남습니다.

!!! warning "설치 코드는 한 번만 쓸 수 있습니다"
    코드에는 사용 기한이 있습니다. 설치 도중 실패하면 30분 안에 같은 명령을 다시 실행해 이어서 받을 수 있습니다. 설치가 끝나면 서버에 코드·토큰이 남지 않습니다.

설치 서버는 `https://partner.makussystems.co.kr`(MOAVI 포털)과 `ghcr.io` 에 접속할 수 있어야 합니다. 프록시를 거쳐야 하면 `sudo -E` 로 실행합니다.

## 인증서와 접속 주소

기본은 HTTPS(443)이며 자체 서명 인증서를 만들어 씁니다. 처음 접속하면 브라우저에 보안 경고가 나오는데, 기관 인증서로 바꾸면 사라집니다.

| 옵션 | 뜻 |
|---|---|
| `--cert <인증서> --key <개인키>` | 기관 인증서 사용. 설치 뒤에는 `--upgrade --cert … --key …` 로 바꿉니다 |
| `--domain <이름>` | 접속 주소로 쓸 도메인 (기본: 서버 IP) |
| `--no-https` | HTTPS 없이 `http://<서버>:3000` 으로 운영 (권장하지 않음) |

```bash
curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo bash -s -- --code <설치 코드> --domain moavi.example.go.kr --cert /root/moavi.crt --key /root/moavi.key
```

## 격리망(오프라인) 설치

인터넷이 없는 서버에는 오프라인 번들로 설치합니다. 설치 중에는 인터넷에 접속하지 않습니다.

=== "Community"

    1. 인터넷이 되는 PC 에서 [GitHub 릴리스](https://github.com/dskim1979/moavi-ui/releases/latest)의 `moavi-community-offline-<버전>.tar` 와 `.sha256` 파일을 받습니다.
    2. 두 파일을 설치 서버로 옮긴 뒤 확인하고 설치합니다.

        ```bash
        sha256sum -c moavi-community-offline-1.1.0.tar.sha256
        tar -xf moavi-community-offline-1.1.0.tar && sudo bash moavi-community-offline-1.1.0/install-moavi.sh --offline moavi-community-offline-1.1.0
        ```

=== "Standard · Enterprise"

    1. 매커스·파트너에게 오프라인 번들 `moavi-offline-<버전>.tar` 를 받습니다.
    2. 설치 서버로 옮긴 뒤 설치합니다.

        ```bash
        sudo bash install-moavi.sh --offline moavi-offline-<버전>.tar
        ```

자세한 절차는 [설치 안내의 격리망 설치](https://github.com/dskim1979/moavi-ui/blob/main/install/README.md#격리망오프라인-설치)를 보세요.

## 업그레이드

설정과 데이터는 그대로 두고 새 이미지로 바꿉니다.

```bash
curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo bash -s -- --upgrade
```

- 특정 버전으로 맞추려면 `--version 1.1.0` 을 덧붙입니다.
- **라이선스를 활성화한 서버**는 코드 없이 라이선스로 인증해 받습니다.
- **라이선스가 없는 서버**(평가판)는 새 설치 코드로 `--upgrade --code <설치 코드>` 를 실행합니다.
- **Community 서버를 유료 판으로** 바꿀 때도 다시 설치하지 않습니다. `--upgrade --code <설치 코드>` 로 엔진을 더한 뒤 **설정 > 라이선스**에서 활성화합니다.

## 관리 서버 이중화

!!! note "판"
    Enterprise 추가 옵션입니다.

MOAVI 서버 2대를 액티브-스탠바이로 묶습니다. 주 서버가 멈추면 약 1분 안에 대기 서버가 이어받습니다. 대기 서버 1대와 비어 있는 IP 1개(가상 IP)가 필요합니다. 절차는 [설치 안내의 관리 서버 이중화](https://github.com/dskim1979/moavi-ui/blob/main/install/README.md#관리-서버-이중화-2대-액티브-스탠바이)를 보세요.

## 서버에서 상태 보기

```bash
cd /opt/moavi
docker compose ps          # 컨테이너 상태
docker compose logs -f     # 로그
```

설치 기록은 `/var/log/moavi-install.log` 에 남습니다.
