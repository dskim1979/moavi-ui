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
| 다른 하이퍼바이저 | vSphere 6.5 이상, Windows Server 2016 이상(Hyper-V), AOS 6.0 이상, XenServer 7.1 이상 — [지원 버전](hypervisors.md#supported-versions) |

전체 포트 표는 [설치 요구 사항 · 방화벽 포트](../requirements.md)를 보세요.

## 어떤 방법으로 설치할까요

| 상황 | 방법 |
|---|---|
| 기본 기능만 계속 무료로 쓰기 (Community) | [Community 설치](#community-설치) — 설치 코드가 필요 없습니다 |
| Enterprise 의 모든 기능을 30일 동안 써 보기 (평가판) | [설치 코드로 설치](#install-code) — 설치 코드를 먼저 요청합니다 |
| 구매한 Standard·Enterprise 쓰기 | [설치 코드로 설치](#install-code) — 구매할 때 받은 설치 코드를 씁니다 |
| 인터넷이 없는 격리망 | [격리망(오프라인) 설치](#격리망오프라인-설치) |

## Community 설치

기본 기능을 기간 제한 없이 무료로 씁니다. 설치 코드를 요청할 필요 없이 아래 한 줄로 설치합니다.

```bash
curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo bash -s -- --community --version 1.2
```

설치가 끝나면 브라우저로 `https://<서버 주소>` 에 접속해 [첫 설정](getting-started.md)을 합니다.

!!! note "이 방법으로 설치하면 쓸 수 없는 것"
    유료 기능과 sFlow 수집·방화벽 로그 수신은 쓸 수 없습니다. 권한 관리도 유료 기능이라 모든 계정이 관리자 권한을 가집니다. 유료 기능을 30일 동안 써 보려면 이 방법 대신 [설치 코드로 설치](#install-code)하세요.

## 설치 코드로 설치 (Standard · Enterprise · 평가판) {#install-code}

1. **설치 코드**를 준비합니다. 구매했다면 (주)매커스시스템즈나 파트너에게 받은 코드를 씁니다. 평가판을 써 보려면 support@makussystems.co.kr 또는 파트너에게 코드를 요청합니다(비용 없음).
2. 설치 서버에서 실행합니다.

    ```bash
    curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo bash -s -- --code <설치 코드> --version 1.2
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
| `--national` | [국가용 모드](security.md#national-mode)를 켠 채로 설치 (암호화되지 않은 통신을 모두 막음) |

```bash
curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo bash -s -- --code <설치 코드> --version 1.2 --domain moavi.example.go.kr --cert /root/moavi.crt --key /root/moavi.key
```

## 격리망(오프라인) 설치

인터넷이 없는 서버에는 오프라인 번들로 설치합니다. 설치 중에는 인터넷에 접속하지 않습니다.

=== "Community"

    1. 인터넷이 되는 PC 에서 [GitHub 릴리스](https://github.com/dskim1979/moavi-ui/releases/tag/v1.2.3)의 `moavi-community-offline-<버전>.tar` 와 `.sha256` 파일을 받습니다.
    2. 두 파일을 설치 서버로 옮긴 뒤 확인하고 설치합니다.

        ```bash
        sha256sum -c moavi-community-offline-1.2.3.tar.sha256
        tar -xf moavi-community-offline-1.2.3.tar && sudo bash moavi-community-offline-1.2.3/install-moavi.sh --offline moavi-community-offline-1.2.3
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
curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo bash -s -- --upgrade --version 1.2
```

- **1.2.x 를 설치·업그레이드하려면** `--version 1.2` 를 덧붙입니다. GitHub 에 올라온 1.2 줄의 가장 새 정식 판(지금 1.2.3)이 설치됩니다. 이미 1.2.x 가 설치된 서버는 `--upgrade` 만 해도 가장 새 1.2.x 로 올라갑니다. 특정 판에 고정하려면 `--version 1.2.3` 처럼 번호를 적습니다. 적지 않으면 1.1.x(GS 인증용)에 머뭅니다.
- **라이선스를 활성화한 서버**는 코드 없이 라이선스로 인증해 받습니다.
- **라이선스가 없는 서버**(평가판)는 새 설치 코드로 `--upgrade --code <설치 코드>` 를 실행합니다.
- **Community 서버를 유료 판으로** 바꿀 때도 다시 설치하지 않습니다. `--upgrade --code <설치 코드>` 로 엔진을 더한 뒤 **설정 > 라이선스**에서 활성화합니다.

### 업데이트 파일 서명 확인 {#update-signature}

설치와 업그레이드는 MOAVI 가 서명한 파일만 씁니다. 따로 할 일은 없고, 설치 스크립트가 알아서 확인합니다.

1. 릴리스 목록(`moavi-release.txt`)의 서명과 서명 인증서를 확인합니다. 인증서는 MOAVI 릴리스 루트가 발급했고, 유효기간 안이며, 코드서명 용도여야 합니다. 온라인 설치는 GitHub 릴리스에서, 격리망은 번들 안의 파일로 확인합니다.
2. compose 파일과 키 관리 명령이 목록의 해시와 같은지 확인합니다. 번들이면 설치 스크립트도 확인합니다.
3. 이미지는 태그가 아니라 목록의 digest 로 받고, 받은 이미지(또는 번들에서 불러온 이미지)의 ID 가 목록과 같은지 확인합니다.

하나라도 맞지 않으면 아무것도 바꾸지 않고 멈춥니다. 결과는 설치 로그(`/var/log/moavi-install.log`)와 감사 로그(**업데이트 파일 서명 확인**)에 남습니다. 루트 인증서는 처음 설치할 때 `/opt/moavi/trust/` 에 두고, 그 뒤 업그레이드는 그 파일로 확인합니다.

### 업그레이드 실패 시 자동 복구 {#upgrade-rollback}

업그레이드는 다음 순서로 진행합니다.

1. **백업**: 설정(`.env`, compose, 프록시 인증서), 지금 쓰는 이미지, DB(`pg_dump`), 데이터 볼륨을 `/opt/moavi/backups/upgrade-<시각>/` 에 저장합니다. 폴더는 0700, 파일은 0600 이고, 최근 2세트만 남깁니다. 디스크가 부족하거나 DB 를 백업하지 못하면 아무것도 바꾸지 않고 멈춥니다.
2. **검증**: 위의 서명 확인.
3. **교체**: 새 설정과 이미지로 바꿉니다.
4. **확인**: 화면·엔진·HTTPS 가 정상인지 5분까지 기다립니다.
5. **원복**: 어느 단계에서든 실패하면(Ctrl+C 포함) 이전 설정과 이미지로 되돌립니다. 새 버전이 이미 기동했다면 DB 와 볼륨도 백업 시점으로 되돌린 뒤 이전 버전이 뜨는지 확인합니다.
6. **기록**: 결과와 실패 사유를 설치 로그, 백업 폴더의 `result.txt`, 감사 로그(**업데이트 설치**)에 남깁니다. 관리 서버 이중화의 대기 서버는 DB 가 읽기 전용이라 직접 쓰지 않고, 결과를 복제 연결 이름에 실어 주 서버로 넘깁니다. 주 서버의 이중화 도구가 이를 감사 로그 **업데이트 설치**(대상 `대기 서버 <IP> (moavi-ha 전달)`, 업그레이드한 시각)로 한 번 남깁니다. 대기 서버를 먼저 올리고 주 서버를 나중에 올리면, 대기 서버 기록은 주 서버를 올린 뒤에 나타납니다.
7. **이미지 정리**: 성공하면 예전 버전 MOAVI 이미지를 지워 업그레이드할 때마다 디스크가 늘지 않게 합니다. 지금 설정이 쓰는 이미지와 되돌리기용 최근 2세트(위 백업과 같은 세트)는 남기고, 이름 없는 이미지도 함께 지웁니다. 대기 서버처럼 컨테이너가 꺼져 있어도 설정이 쓰는 이미지는 지우지 않습니다. MOAVI 가 아닌 이미지, 볼륨, DB, 백업 파일은 건드리지 않습니다. 정리한 양은 설치 로그에 남습니다.

### 수동 복구 {#manual-rollback}

자동 원복도 실패했거나, 업그레이드가 끝난 뒤 이전 버전으로 돌아가야 하면 다음을 실행합니다.

```bash
sudo bash install-moavi.sh --rollback                      # 가장 최근 업그레이드 백업으로
sudo bash install-moavi.sh --rollback /opt/moavi/backups/upgrade-20261215-090000
```

- "되돌리기" 를 입력해야 진행됩니다. 설정·이미지·DB·볼륨을 백업 시점으로 되돌리므로, **그 뒤에 바뀐 데이터는 없어집니다**.
- 결과는 감사 로그에 **업데이트 수동 복구**로 남습니다.
- 내부 비밀값을 봉인하기 전 버전에서 올라온 경우에는, 업그레이드가 끝나면 평문 비밀값이 든 백업 설정 파일을 지웁니다. 그 백업으로는 수동 복구할 수 없습니다.

### 버전과 빌드 번호 {#build-number}

프로필 메뉴 > **정보**, 로그인 화면, **설정 > 플랫폼 상태**에 버전과 빌드 번호(예: `1.2.3 · 20261215.0905-bb38470`)가 보입니다. 빌드 번호는 빌드 일시(UTC)와 커밋으로, 같은 버전 번호라도 빌드마다 다릅니다. 정식 릴리스가 아닌 빌드는 `1.2.3-dev` 처럼 표시됩니다. 지원을 요청할 때 이 값을 알려 주세요.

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
