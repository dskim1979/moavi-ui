# MOAVI 설치

**MOAVI** — Proxmox VE 기반 서버 가상화 통합 운영·관리 플랫폼
(주)매커스시스템즈 MAKUS SYSTEMS

## 설치

(주)매커스시스템즈·파트너에게 받은 **설치 코드**로 아래 한 줄을 실행합니다.

```bash
curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo bash -s -- --code <설치 코드>
```

화면(`ghcr.io/dskim1979/moavi-ui`)·PDF 변환(`moavi-pdf`)·Pure MCP(`moavi-pure-mcp`) 이미지는 공개 이미지이고, **엔진(`moavi-engine`)은 MOAVI 포털(`partner.makussystems.co.kr`)에서 설치 코드로 받습니다.**
설치 코드는 **한 번만** 쓸 수 있고 사용 기한이 있습니다. 설치 중에 실패하면 30분 안에는 같은 명령을 다시 실행해 이어서 받을 수 있습니다. 서버에는 코드나 토큰이 저장되지 않습니다.
처음 30일은 평가판(모든 기능)으로 동작하고, 그 뒤 라이선스가 없으면 커뮤니티 기능만 동작합니다.
라이선스는 설치 후 화면의 **설정 > 라이선스**에서 활성화합니다 (`--license` 옵션은 `.env` 에 기록만 합니다).
설치가 끝나면 `https://<서버 주소>` 에 접속해 첫 관리자 계정을 만듭니다.

## Community 에디션 (무료, 설치 코드 없이)

설치 코드 없이 **엔진 없이** 화면만 설치합니다. 무료 기능(인벤토리·VM 운영·콘솔·스토리지·네트워크·백업 콘솔·하드웨어 감시 등)으로 동작합니다.

```bash
curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo bash -s -- --community
```

- 엔진이 없으므로 30일 평가판, 유료 기능(경보·보고서·RBAC·DRS 등), sFlow 수집·방화벽 로그 수신은 없습니다. 모든 계정이 관리자 권한을 가집니다 (권한 관리는 유료 기능).
- 업그레이드: `--upgrade` 만 주면 엔진 없이 그대로 올라갑니다.
- **Standard·Enterprise 로 바꾸기**: 설치 코드를 받아 `--upgrade --code <설치 코드>` 로 엔진을 더한 뒤, 화면의 **설정 > 라이선스**에서 활성화합니다 (설정·데이터 유지).
- 평가판(30일, 모든 기능)을 써 보려면 Community 설치 코드를 받아 `--code` 로 설치합니다 (support@makussystems.co.kr, 무료).

## HTTPS

기본으로 HTTPS(443)로 설치되고, HTTP(80) 접속은 HTTPS 로 넘어갑니다. 3000 포트는 서버 내부에서만 쓰입니다.

| 옵션 | 설명 |
|---|---|
| (기본) | 자체 서명 인증서를 자동 생성 — 브라우저에 보안 경고가 표시됩니다 |
| `--cert <인증서> --key <개인키>` | 기관 인증서 사용 (설치 후 교체도 `--upgrade --cert … --key …`) |
| `--domain <이름>` | 접속 주소로 쓸 도메인 (기본: 서버 IP) |

```bash
curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo bash -s -- --code <설치 코드> --domain moavi.example.go.kr --cert /root/moavi.crt --key /root/moavi.key
```

## 업그레이드

```bash
curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo bash -s -- --upgrade
```

설정과 데이터는 유지되고, 설치된 버전의 최신 이미지로 갱신됩니다. 특정 버전으로 바꾸려면 `--version 1.0.1` 처럼 지정합니다.
- **라이선스를 활성화한 설치**는 라이선스로 MOAVI 포털에 인증해 엔진을 받습니다 (코드 필요 없음).
- **라이선스가 없는 설치**(평가판·커뮤니티)는 새 설치 코드를 받아 `--upgrade --code <설치 코드>` 로 실행합니다.
- 예전에 설치 토큰으로 설치한 서버는 포털 방식으로 한 번 업그레이드하면 저장돼 있던 토큰이 지워집니다. 설치 코드가 없으면 `--upgrade --token <설치 토큰>` 으로도 됩니다.

업그레이드는 이렇게 진행됩니다.

1. **서명 확인** — GitHub 릴리스의 서명된 릴리스 목록(`moavi-release.txt`·`.sig`·`.crt`)을 받아 (주)매커스시스템즈 루트 인증서로 확인하고, 설치 파일·이미지가 목록과 같은지 봅니다. 다르면 아무것도 바꾸지 않고 멈춥니다.
2. **백업** — 설정·이미지·DB·볼륨을 `/opt/moavi/backups/upgrade-<시각>/` 에 저장합니다 (최근 2세트 보관, root 만 읽기).
3. **교체·기동 확인** — 새 이미지로 바꾸고 정상 기동을 확인합니다. DB·PDF 변환·HTTPS 프록시도 쓰는 이미지가 릴리스 이미지와 다르면 모두 새로 만듭니다. DB 와 프록시는 1.1.0 부터 공식 PostgreSQL 16·nginx 에 보안 수정만 더한 MOAVI 이미지(`moavi-postgres`·`moavi-proxy`)로 바뀌며, DB 데이터는 그대로 씁니다 (업그레이드 때 DB 가 잠깐 다시 시작됨).
4. 도중에 실패하면 **자동으로 이전 버전으로 되돌리고**, 결과를 설치 로그와 감사 로그에 남깁니다.
5. 성공하면 **예전 버전 MOAVI 이미지를 정리**합니다. 지금 설정이 쓰는 이미지와 되돌리기용 최근 2세트만 남기고, 이름 없는 이미지도 지웁니다 (다른 이미지·볼륨·DB·백업은 그대로).
예전 버전의 `moavi-orchestrator` 컨테이너는 업그레이드 때 지워지고 `moavi-engine` 으로 바뀝니다 (데이터 볼륨은 유지).

## 프록시 환경

프록시를 거쳐야 하는 서버는 `sudo -E` 로 실행하면 프록시 설정이 Docker에도 적용됩니다.

```bash
curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo -E bash
```

이미지를 내려받지 못하면 네트워크·프록시 설정을 확인하세요. 서버에서 `https://partner.makussystems.co.kr`(MOAVI 포털)과 `ghcr.io` 에 접속할 수 있어야 합니다.

## 격리망(오프라인) 설치

인터넷이 되지 않는 망분리·폐쇄망 환경은 **오프라인 번들**(`moavi-offline-<버전>.tar`)로 설치합니다.
번들에는 설치 스크립트, 컨테이너 이미지(PDF 보고서 한글 글꼴 포함), Docker 가 모두 들어 있어 설치 중 인터넷에 접속하지 않습니다.

```
[인터넷 되는 PC·서버]  번들 만들기 ── moavi-offline-1.1.0.tar + .sha256
        │  기관 반입 절차 (망연계 자료전송·백신 검사) — 반입 신청서에 SHA256 기재
        ▼
[격리망 설치 서버]      SHA256 확인 → 압축 풀기 → 설치
```

### 1. 번들 받기

번들은 크기가 커서(약 0.6~1GB) 저장소에 파일로 올리지 않습니다. 아래 두 방법 중 하나로 받습니다.

**방법 A — 직접 만들기**

인터넷이 되는 Linux 서버·PC(x86_64, Docker 설치, 디스크 여유 5GB 이상)에서 (설치 토큰 필요 — 엔진 이미지가 비공개, 로그인 정보는 남기지 않음):

```bash
mkdir moavi-bundle && cd moavi-bundle
for f in install-moavi.sh make-offline-bundle.sh docker-compose.yml; do curl -fsSLO https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/$f; done
sudo bash make-offline-bundle.sh --token <설치 토큰> --version 1.1.0 --out /var/tmp
```

- 저장소 전체를 받아도 됩니다: `git clone https://github.com/dskim1979/moavi-ui.git && cd moavi-ui/install` 후 세 번째 줄 실행
- 결과: `/var/tmp/moavi-offline-1.1.0.tar` (약 0.6~1GB) 와 `/var/tmp/moavi-offline-1.1.0.tar.sha256`
- `--version` 에는 설치할 MOAVI 버전을 넣습니다 — 버전 목록: [Releases](https://github.com/dskim1979/moavi-ui/releases)

**방법 B — 매커스에 요청**

support@makussystems.co.kr 로 기관명·설치할 버전·전달 방법(다운로드 링크 / 매체 직접 전달)을 보내 주세요.
번들은 기간이 정해진 다운로드 링크로, SHA256 값은 메일로 따로 보내 드립니다.

### 2. 받은 번들 확인 (반입 전)

번들과 `.sha256` 파일이 같은 폴더에 있을 때:

```bash
sha256sum -c moavi-offline-1.1.0.tar.sha256
```

`moavi-offline-1.1.0.tar: OK` 가 나와야 합니다. Windows PC 에서는 `certutil -hashfile moavi-offline-1.1.0.tar SHA256` 의 값이 `.sha256` 파일의 값과 같은지 봅니다.

### 3. 설치 (격리망 서버)

번들과 SHA256 값을 기관 반입 절차로 반입한 뒤, 설치 서버(디스크 여유 15GB 이상)에서:

```bash
tar -xf moavi-offline-1.1.0.tar
sudo bash moavi-offline-1.1.0/install-moavi.sh --offline moavi-offline-1.1.0
```

- 설치 스크립트가 번들 안의 파일 SHA256 을 다시 확인하고, Docker 가 없으면 번들의 Docker 를 설치합니다.
- HTTPS·인증서 옵션은 온라인 설치와 같습니다 (`--cert`, `--key`, `--domain`).
- 라이선스는 설치 후 **설정 > 라이선스** 에서 활성화합니다 (인터넷 없이 활성화 가능).
- 설치가 끝나면 `https://<서버 주소>` 에 접속해 첫 관리자 계정을 만듭니다.

### 4. 업그레이드 (격리망)

새 버전 번들을 같은 방법으로 받아 반입한 뒤:

```bash
tar -xf moavi-offline-<새 버전>.tar
sudo bash moavi-offline-<새 버전>/install-moavi.sh --offline moavi-offline-<새 버전> --upgrade
```

번들의 버전으로 바뀌고 설정·데이터는 유지됩니다. 업그레이드 전에 서버 스냅숏(가상머신이면) 또는 백업을 권장합니다.

### 번들 내용

| 파일 | 내용 |
|---|---|
| `install-moavi.sh` | 설치 스크립트 (온라인 설치와 같은 파일) |
| `bundle.env` | 번들 정보 (MOAVI 버전, 이미지 목록, 만든 날짜) |
| `docker-compose.yml` | MOAVI 구성 |
| `images.tar.gz` | 컨테이너 이미지 (`moavi-ui`, `moavi-engine`, `moavi-pdf`, `moavi-pure-mcp`, DB, 웹 프록시) |
| `docker/` | Docker 정적 바이너리 + compose 플러그인 (서버에 Docker 가 없을 때) |
| `SHA256SUMS` | 파일별 해시 — 설치 스크립트가 자동 확인 |
| `README-OFFLINE.txt` | 기관 담당자용 반입·설치 안내 |

## 관리 서버 이중화 (2대 액티브-스탠바이)

Enterprise 추가 옵션(MOAVI HA). 주 서버가 멈추면 대기 서버가 DB 를 승격하고 MOAVI 를 켠 뒤 가상 IP 를 가져갑니다 (약 1분).

- 필요한 것: 대기 서버 1대(같은 MOAVI 버전으로 먼저 설치), 같은 네트워크의 비어 있는 IP 1개(가상 IP), 두 서버 사이 TCP 5432(PostgreSQL 복제)·VRRP(IP 프로토콜 112) 허용
- 증인: 기본 게이트웨이에 ping 이 되는 서버만 주인이 됩니다 — 두 서버 사이만 끊겼을 때 둘 다 주인이 되는 일을 막음 (`--witness` 로 바꿀 수 있음)
- 부하: DB 복제는 평소 초당 수십 KB, 대기 서버가 처음 붙을 때 DB 전체를 한 번 복사. 대기 서버는 평소 CPU 몇 %·메모리 1 GB 안쪽 (전환 뒤를 생각하면 주 서버와 같은 사양 권장)

```bash
# 1) 두 서버 모두 — MOAVI 를 같은 버전으로 설치하면 이중화 도구(moavi-ha)도 서명 확인 뒤 함께 설치됨
sudo moavi-ha version

# 2) 주 서버 — 가상 IP 와 대기 서버 IP
sudo moavi-ha setup-primary --vip 192.168.0.150/24 --peer 192.168.0.152

# 3) /root/moavi-ha-join.tar 를 대기 서버로 옮긴 뒤(비밀값 포함 — 주 서버의 파일은 지우세요) 대기 서버에서 (다 쓰면 묶음은 자동으로 지워짐)
sudo moavi-ha setup-standby --bundle /root/moavi-ha-join.tar
```

- 두 서버 사이 DB 복제는 TLS(1.2 이상)로 암호화되고, 대기 서버는 주 서버 인증서를 확인(verify-full)합니다. 인증서는 구성 때 이 두 서버 전용으로 만들어집니다 (`/opt/moavi/ha-tls`)
- 두 서버의 5432 포트는 상대 서버의 TLS 복제 접속만 받고, 일반 DB 접속은 서버 안 컨테이너 내부망에서만 받습니다 (pg_hba `host all all samenet`). 이미 구성된 이중화도 업그레이드로 새 `moavi-ha` 가 설치되면 감시 타이머가 10초 안에 같은 규칙으로 맞추고, 전환·다시 맞추기 뒤에도 유지합니다
- 예전 버전으로 구성한 이중화(복제가 암호화되지 않음)는 `sudo moavi-ha uninstall` 뒤 다시 구성하세요
- 그 뒤 화면 주소·Proxmox 의 sFlow 수집 주소는 가상 IP 로 바꾸세요
- 상태·수동 전환·대기 서버 다시 맞추기: 화면의 **설정 > 플랫폼 > 관리 서버 이중화**, 또는 `sudo moavi-ha status | switchover | rejoin`
- 장애 뒤 돌아온 예전 주 서버는 자동으로 주인 자리를 되찾지 않고, 1분 뒤 새 주 서버에서 DB 를 다시 받아 대기 서버가 됩니다 (이전 DB 는 `postgres_data_before_rejoin` 볼륨에 한 벌 남음). 새 주 서버 접속과 복제 인증을 먼저 확인하고 안 되면 지금 DB 를 건드리지 않으며, 다시 받다가 실패해 재시도해도 보관본은 지워지지 않습니다
- 주 서버의 DB 만 멈춘 경우: 감시가 10초 안에 다시 켜 보고, 30초 넘게 응답이 없으면(대기 서버가 살아 있을 때) 대기 서버로 넘어갑니다. 업그레이드 중에는 넘기지 않습니다
- 이미 구성된 서버에서 `setup-primary` 를 다시 실행하면 멈춥니다 (다시 하면 복제 계정 암호·인증서가 바뀌어 대기 서버 연결이 끊기므로). 처음부터 다시 구성할 때만 `--force` 를 주고, 대기 서버도 새 묶음으로 `setup-standby` 를 다시 합니다
- 진행 중이던 이관은 전환 때 끊기므로 다시 시도하세요 (Proxmox 로 복제는 이어집니다)
- 업그레이드: 주 서버 → 대기 서버 순서로 각각 `--upgrade`. 업그레이드·되돌리기 동안 설치 스크립트가 이중화 감시 타이머를 멈췄다가 끝나면 다시 켭니다 (감시가 컨테이너를 같이 다시 만들거나, 되돌리는 DB 에 화면을 켜지 않게). 이중화 설정은 유지되고, 대기 서버는 DB 만 새 이미지로 바꾸며 화면·엔진은 켜지 않습니다 (주인이 될 때 새 버전으로 켜짐). DB 가 멈춘 이중화 서버(다시 맞추기 대기 등)에서는 업그레이드가 멈추니 `sudo moavi-ha status` 로 먼저 맞추세요
- 화면에서 구성: **설정 > 플랫폼 > 관리 서버 이중화** 에서 (1) 이 서버를 주 서버로 구성하고 일회용 등록 코드(30분, 한 번)를 받아 대기 서버 화면(또는 `sudo moavi-ha join`)에 넣거나, (2) **새 대기 서버 준비** 에서 VM 사양·오프라인 설치 명령·등록 코드 연결 순서를 안내받거나(기본, 격리망), 인터넷이 되는 환경이면 Proxmox 에 대기 서버 VM 을 자동으로 만들어 설치·구성까지 할 수 있습니다. 작업은 설치 때 켜지는 `moavi-ha-agent` 타이머(5초)가 컨테이너 밖에서 합니다. 대기 서버용 묶음은 코드로만 풀리게 암호화되고, 대기 서버는 코드의 주 서버 HTTPS 공개키 지문이 맞을 때만 받습니다. 셸 방식은 그대로입니다
- 화면에서 해제: 대기 서버가 먼저 빠진 것(복제 연결로 확인)을 본 뒤에만 주 서버를 해제합니다. 빠진 대기 서버의 MOAVI 는 꺼진 채로 남습니다
- 해제: `sudo moavi-ha uninstall` (각 서버, 대기 서버 먼저). 컨테이너 자동 시작 설정도 원래대로 돌아가고, 주 서버는 DB 포트 공개·복제 설정을 걷어 낸 원래 구성으로 다시 만들어집니다

## 요구 사항

- Linux (Ubuntu, Debian, Rocky, AlmaLinux, RHEL), root 권한
- 메모리 2 GB, 디스크 10 GB 이상
- 포트: 443·80 인바운드 / Proxmox VE 8006, PBS 8007 아웃바운드
  (sFlow·방화벽 로그 전달을 쓰면 Proxmox 노드 → MOAVI 6343/udp·6344/tcp 인바운드 — `moavi-engine` 이 받음. 6344 는 암호화되어 전달됨)
- Proxmox VE 8.x / 9.x

Docker가 없으면 설치 스크립트가 함께 설치합니다.
PDF 보고서용 한글 글꼴은 MOAVI 이미지(`moavi-pdf`)에 포함되어 있습니다.

## 되돌리기

업그레이드 뒤 문제가 있으면 업그레이드 전 상태로 직접 되돌릴 수 있습니다 (설정·이미지·DB·볼륨을 백업 시점으로 — 그 뒤에 바뀐 데이터는 없어집니다).

```bash
curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo bash -s -- --rollback
```

특정 백업으로 되돌리려면 `--rollback /opt/moavi/backups/upgrade-<시각>` 처럼 폴더를 줍니다.

확인 문구("되돌리기")를 입력해야 진행됩니다.

## 제거

```bash
curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo bash -s -- --uninstall
```

- 컨테이너와 **데이터 볼륨(DB·감사 로그·설정)을 모두 지웁니다 — 되돌릴 수 없습니다.** 필요한 데이터는 먼저 백업하세요 (설정 › 설정 백업).
- 최종 키·`.env`·`.env` 백업·HTTPS 개인키는 3회 덮어쓴 뒤 지웁니다.
- 확인 문구("MOAVI 제거")를 입력해야 진행됩니다. 지우지 못한 볼륨이 있으면 이름을 알려 주고 실패로 끝납니다.
- 관리 서버 이중화 구성은 먼저 각 서버에서 `sudo moavi-ha uninstall` 로 해제합니다.

## 관리

```bash
cd /opt/moavi
docker compose ps          # 상태
docker compose logs -f     # 로그
docker compose down        # 중지
```

설치 로그: `/var/log/moavi-install.log`

## 문의

- 기술 지원: support@makussystems.co.kr
