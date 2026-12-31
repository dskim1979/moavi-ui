# 문제 해결 · 자주 묻는 질문

MOAVI 를 쓰다 자주 만나는 문제와 확인할 점을 모았습니다. 해결되지 않으면 [지원 번들](#support-bundle)을 만들어 기술 지원에 보내 주세요.

## 서버에서 먼저 확인할 것

MOAVI 는 `/opt/moavi` 에 설치되며 컨테이너로 동작합니다. MOAVI 서버에서 아래 명령으로 상태와 로그를 봅니다.

```bash
cd /opt/moavi
docker compose ps          # 상태
docker compose logs -f     # 로그
```

설치 로그는 `/var/log/moavi-install.log` 에 있습니다.

## 화면에 접속이 안 됩니다

1. 주소가 `https://<서버 주소>` 인지 확인합니다. 기본 설치는 HTTPS(443)이며, HTTP(80) 로 들어오면 HTTPS 로 넘어갑니다.
2. 사용자 PC 에서 MOAVI 서버로 **443/TCP** 가 열려 있어야 합니다. 3000 포트는 서버 안에서만 쓰므로 열지 않습니다.
3. `docker compose ps` 로 컨테이너가 모두 실행 중인지 봅니다. 계속 다시 시작되는 컨테이너가 있으면 `docker compose logs` 로 오류를 확인하고 서버 번들(`sudo moavi-support`)을 만들어 보내 주세요.
4. 관리 접속은 항상 HTTPS 입니다. 예전에 HTTP(3000) 로 설치한 서버도 업그레이드하면 `https://<서버>` 로 바뀝니다.

자세한 포트는 [설치 요구 사항 · 방화벽 포트](../requirements.md) 를 보세요.

접속은 되는데 화면 전체에 **심각한 오류** 화면이 나오면 **다시 시도**를 누르고, 그래도 같으면 **홈으로**를 누릅니다. 계속 나오면 브라우저 주소와 시각을 적어 [지원 번들](#support-bundle)과 함께 보내 주세요. 이 화면은 화면 언어가 영어일 때만 영어로, 그 밖에는 한국어로 나옵니다.

## 브라우저에 "안전하지 않음" 인증서 경고가 뜹니다 {#cert-warning}

기본 설치는 MOAVI 가 **자체 서명 인증서**(RSA 3072, 10년)를 직접 만들어 씁니다. 통신은 그대로 암호화되지만, 브라우저가 아는 인증 기관(CA)이 서명한 것이 아니라서 **연결이 비공개로 설정되어 있지 않습니다**(`NET::ERR_CERT_AUTHORITY_INVALID`) 같은 경고가 뜹니다. 공인 인증서가 없어도 아래 방법 중 하나로 경고를 없앨 수 있습니다.

| 상황 | 방법 |
|---|---|
| 공인 인증서나 기관 내부 인증 기관(사설 CA)이 발급한 인증서가 있음 | [방법 1](#cert-org) — 그 인증서로 바꾸기 (권장) |
| 인증서가 없고, MOAVI 에 접속하는 PC 가 정해져 있음 | [방법 2](#cert-trust) — MOAVI 인증서를 PC 에 신뢰하는 인증서로 등록 |

경고 화면에서 **고급 → 계속 진행** 을 눌러 그냥 써도 암호화는 됩니다. 다만 매번 경고가 뜨고, 가짜 서버와 구별할 수 없으므로 운영에서는 위 방법을 쓰세요.

### 방법 1: 기관 인증서로 바꾸기 {#cert-org}

기관 인증서는 공인 인증서뿐 아니라 기관 내부 인증 기관(사설 CA)이 발급한 것도 됩니다. 사내 PC 에 그 인증 기관이 이미 배포되어 있으면 PC 마다 할 일이 없습니다. 인증서는 PEM 형식(`-----BEGIN CERTIFICATE-----`)이어야 하고, 중간 인증서가 있으면 서버 인증서 뒤에 이어 붙인 한 파일로 줍니다. 인증서의 이름(SAN)에 사용자가 접속하는 주소(도메인 또는 IP)가 들어 있어야 합니다.

```bash
curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo bash -s -- --upgrade --cert /root/moavi.crt --key /root/moavi.key
```

접속 주소를 도메인으로 쓰려면 `--domain <이름>` 을 함께 줍니다. 설정과 데이터는 그대로 유지됩니다.

### 방법 2: MOAVI 인증서를 PC 에 등록하기 {#cert-trust}

공인 인증서도, 기관 인증 기관도 없을 때 씁니다. MOAVI 가 만든 인증서를 각 PC 의 **신뢰할 수 있는 루트 인증 기관** 에 넣으면 그 PC 에서는 경고가 사라집니다.

1. MOAVI 서버의 `/opt/moavi/proxy/ssl/moavi.crt` 를 PC 로 복사합니다. 이 파일은 공개 인증서라 나눠 줘도 됩니다. 같은 폴더의 `moavi.key`(개인키)는 PC 로 **절대 복사하지 마세요**.

    ```bash
    scp 관리자@<MOAVI 서버>:/opt/moavi/proxy/ssl/moavi.crt .
    ```

2. PC 에 등록합니다.

=== "Windows"

    `moavi.crt` 를 두 번 누르고 **인증서 설치 → 로컬 컴퓨터 → 모든 인증서를 다음 저장소에 저장 → 신뢰할 수 있는 루트 인증 기관** 을 고릅니다. 또는 관리자 명령 프롬프트에서:

    ```bat
    certutil -addstore -f Root moavi.crt
    ```

    PC 가 많으면 그룹 정책(GPO)의 **컴퓨터 구성 > 정책 > Windows 설정 > 보안 설정 > 공개 키 정책 > 신뢰할 수 있는 루트 인증 기관** 에 넣어 한 번에 배포합니다. Chrome·Edge 는 Windows 저장소를 그대로 씁니다.

=== "macOS"

    ```bash
    sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain moavi.crt
    ```

=== "Linux"

    ```bash
    sudo cp moavi.crt /usr/local/share/ca-certificates/moavi.crt
    sudo update-ca-certificates
    # Chrome·Chromium 은 따로 등록 (libnss3-tools 필요)
    certutil -d sql:$HOME/.pki/nssdb -A -t "C,," -n MOAVI -i moavi.crt
    ```

=== "Firefox"

    Firefox 는 자체 인증서 목록을 씁니다. **설정 > 개인 정보 및 보안 > 인증서 보기 > 인증 기관 > 가져오기** 에서 `moavi.crt` 를 고르고 **이 CA 가 웹 사이트를 식별하도록 신뢰** 를 켭니다.

3. 브라우저를 모두 닫았다가 다시 열고 접속합니다.

!!! warning "등록했는데도 경고가 남으면 — 접속 주소가 인증서에 없음"
    자체 서명 인증서에는 처음 설치할 때의 **서버 이름, 첫 번째 IP, `--domain` 으로 준 도메인** 만 들어 있습니다. 다른 IP·이름으로 접속하면 (예: [관리 서버 이중화](settings.md#ha)의 가상 IP) 주소가 맞지 않는다는 경고(`NET::ERR_CERT_COMMON_NAME_INVALID`)가 남습니다. 인증서에 들어 있는 이름은 서버에서 확인합니다.

    ```bash
    sudo openssl x509 -in /opt/moavi/proxy/ssl/moavi.crt -noout -ext subjectAltName
    ```

    접속할 주소로 인증서를 다시 만들려면, 지금 인증서를 옮겨 두고 업그레이드를 `--domain` 과 함께 실행한 뒤 프록시를 다시 시작합니다. 그다음 새 `moavi.crt` 를 PC 에 다시 등록합니다 (이전 인증서는 지워도 됩니다).

    ```bash
    sudo mv /opt/moavi/proxy/ssl/moavi.crt /opt/moavi/proxy/ssl/moavi.crt.old
    sudo mv /opt/moavi/proxy/ssl/moavi.key /opt/moavi/proxy/ssl/moavi.key.old
    curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo bash -s -- --upgrade --domain moavi.example.go.kr
    sudo docker restart moavi-proxy
    ```

    이중화를 쓰면 가상 IP 에 도메인 이름을 붙이고(DNS 또는 PC 의 hosts 파일) 그 이름으로 접속하는 것이 가장 간단합니다. 이중화 도구는 이 인증서를 대기 서버로 옮기지 않으므로, 주 서버의 `moavi.crt`·`moavi.key` 를 대기 서버로 안전하게 옮긴 뒤 대기 서버에서 `--upgrade --cert moavi.crt --key moavi.key` 로 같은 인증서를 두어야 전환 뒤에도 경고가 없습니다.

!!! tip
    외부 AI 도구를 MOAVI MCP 서버에 연결할 때도 자체 서명 인증서면 접속이 거부됩니다. [AI 운영 도우미](ai.md#moavi-mcp-server) 를 보세요.

## SSO 가 고장 나 로그인할 수 없습니다

OIDC 설정에서 로컬 로그인을 숨겼거나 자동 리디렉션을 켰어도, 관리자는 `https://<서버>/access` 에서 로컬 계정으로 로그인할 수 있습니다. [보안 및 액세스](security.md) 를 보세요.

## 설치·업그레이드 중 이미지를 받지 못합니다

- 서버에서 `https://partner.makussystems.co.kr`(MOAVI 포털)과 `ghcr.io` 에 접속할 수 있어야 합니다.
- 프록시를 거쳐야 하는 서버는 `sudo -E` 로 실행해야 프록시 설정이 Docker 에도 적용됩니다.
- 설치 코드는 **한 번만** 쓸 수 있고 사용 기한이 있습니다. 설치 중 실패했다면 **30분 안에** 같은 명령을 다시 실행하면 이어서 받습니다.
- 인터넷이 안 되는 망은 오프라인 번들로 설치·업그레이드합니다 ([설치](install.md)).

## Proxmox 연결이 안 됩니다

1. MOAVI 서버에서 Proxmox VE **8006/TCP**, PBS **8007/TCP** 로 나가는 연결이 열려 있는지 확인합니다.
2. **설정 > 인프라 연결 > 연결 관리** 에서 **기본 URL** 이 `https://<주소>:8006`(PBS 는 8007) 형식인지 봅니다.
3. Proxmox 가 자체 서명 인증서를 쓰면 연결 편집의 **TLS 인증서 오류 무시** 를 켭니다. 오류에 **인증서를 신뢰할 수 없습니다** 또는 **고정된 인증서와 다릅니다** 가 나오면 아래 [서버 인증서 때문에 연결이 거부됩니다](#server-certificate-refused) 를 보세요.
4. **토큰 ID**(`user@realm!tokenid`)와 **토큰 시크릿** 이 맞는지, 토큰에 권한이 있는지 확인합니다. 연결 편집의 **API 토큰 생성 방법** 에 필요한 권한과 명령이 있습니다.
5. 연결 목록의 **연결 점검**(Proxmox VE) 또는 **진단 실행** 아이콘을 눌러 어느 단계에서 실패하는지 봅니다.

**SSH 가 필요한 기능(온도, vGPU 호스트 준비, 노드 자동 연결, sFlow 등)만 안 될 때**: 연결의 **SSH** 탭에서 **SSH 액세스 활성화** 가 켜져 있는지, MOAVI 서버에서 노드 **22/TCP** 로 접속되는지, **SSH 연결 테스트** 가 성공하는지 확인합니다. 노드를 다시 설치했다면 호스트 키가 바뀌었으므로 지문을 확인하고 **새 키 신뢰** 를 누릅니다. → [설정 > 연결](settings.md#connections)

## 서버 인증서 때문에 연결이 거부됩니다 {#server-certificate-refused}

MOAVI 는 접속하는 서버의 인증서가 고정한 지문과 다르면 연결하지 않습니다 (인증서를 바꿔치기하는 공격 방지). 알림 종에 **[보안] 신뢰할 수 없는 서버 인증서** 가 뜹니다.

1. 그 서버의 인증서를 최근에 바꿨는지 확인합니다 (Proxmox 노드 재설치, 인증서 갱신, BMC 펌웨어 업데이트 등).
2. 바꿨다면 **설정 > 로그인과 보안 > 접속 · 인증서 > 서버 인증서** 에서 **승인 대기** 줄의 **확인·승인** 을 누르고, 서버에서 보이는 지문과 **새 지문** 이 같으면 **이 인증서 승인** 을 누릅니다.
3. 바꾼 적이 없다면 승인하지 말고 네트워크 경로(중간 장비, DNS)를 점검하세요.

기관 사설 CA 로 인증서를 관리하면 같은 카드의 **CA 인증서 등록** 에 루트 인증서를 넣어 두면, 인증서를 갱신해도 다시 승인할 필요가 없습니다. → [서버 인증서](security.md#server-certificates)

## 알림 종에 "암호화되지 않은 통신" 이 뜹니다

LDAP·메일·syslog·웹훅·AI·연결 중 상대 서버가 암호화를 지원하지 않아 그대로 보내는 곳이 있다는 뜻입니다. 기능은 그대로 동작합니다. 경고에 나온 기능과 주소를 보고 상대 쪽을 암호화로 바꾸면 7일 뒤 경고가 사라집니다 (메일·LDAP·syslog 는 암호화로 바뀌면 바로 사라짐). → [암호화되지 않은 통신 경고](security.md#plaintext-warning)

## 하드웨어(BMC) 감시가 안 됩니다

- MOAVI 는 **Redfish** 로만 하드웨어 상태를 읽습니다. 대략 2015년 이후 서버가 대상이며, IPMI 만 지원하는 오래된 장비(Dell iDRAC 7, Supermicro X9 등)는 지원하지 않습니다.
- MOAVI 서버에서 BMC 관리망 **443/TCP** 로 접속할 수 있어야 합니다.
- 등록할 때 **연결 시험** 이 원인을 나눠 보여 줍니다 — 라이선스 미적용(일부 Supermicro), 계정 권한 부족, 계정 잠김, 비밀번호 변경 필요, 인증 실패, 404(Redfish 없음 — 펌웨어가 낮음), 시간 초과·연결 거부·인증서.
- 등록은 했는데 알림이 오지 않으면 **설정 > 인프라 연결 > 하드웨어 감시** 의 **하드웨어 감시** 카드에서 **하드웨어 감시 사용** 이 켜져 있는지, **설정 > 알림과 공지 > 알림 발송** 에서 메일(SMTP)이 설정되어 있는지 확인합니다.
- 노드와 자동으로 짝지어지지 않으면 해당 연결의 SSH 를 켜거나, BMC 편집에서 연결 노드를 직접 고릅니다.
- UPS 는 SNMP v2c 만 지원하며 MOAVI 서버에서 UPS 로 **161/UDP** 가 열려 있어야 합니다.

지원 장비와 제조사별 조건은 [하드웨어 감시](../hardware-monitoring.md) 를 보세요.

## 라이선스 · 평가판

**평가판 30일이 지나면 어떻게 되나요?**
라이선스를 넣지 않으면 **Community** 로 동작합니다. 데이터와 설정은 그대로이며, 유료 기능만 쓸 수 없게 됩니다. 언제든 **설정 > 라이선스** 에서 라이선스를 활성화하면 다시 설치하지 않고 Standard·Enterprise 로 바뀝니다.

**라이선스 노드 수를 넘으면?**
30일 동안 경고한 뒤 유료 기능을 잠급니다. 기본 관리 기능(인벤토리·VM 운영·콘솔 등)은 판과 관계없이 그대로 동작합니다.

**영구 라이선스인데 새 버전을 쓸 수 있나요?**
영구 라이선스는 유지보수 기간 안에 나온 버전까지 씁니다. 기간제 라이선스는 그 기간 동안 유료 기능을 씁니다.

**인터넷이 없는 망에서 매뉴얼을 보려면?**
위쪽 막대의 책 모양 **문서** 아이콘을 누릅니다. 서버에 함께 설치된 매뉴얼이 열리므로 인터넷이 필요 없습니다.

**인터넷이 안 되는 서버입니다.**
라이선스는 오프라인으로 활성화합니다. [설정 > 라이선스](settings.md) 의 오프라인 활성화 절차를 보세요.

**코드 없이 설치한 Community 를 유료 판으로 바꾸려면?**
설치 코드를 받아 `--upgrade --code <설치 코드>` 로 엔진을 더한 뒤 **설정 > 라이선스** 에서 활성화합니다. 설정·데이터는 그대로입니다.

판별 기능은 [판과 라이선스](editions.md) 를 보세요.

## 업그레이드

설정과 데이터는 유지되고, 설치된 버전의 최신 이미지로 바뀝니다. 업그레이드 전에 서버 스냅숏(가상머신이면) 또는 백업을 권장합니다. **설정 > 구성 백업** 으로 설정을 따로 받아 두면 더 안전합니다.

```bash
curl -fsSL https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/install-moavi.sh | sudo bash -s -- --upgrade --version 1.2
```

- `--version 1.2` 는 GitHub 의 1.2 줄 가장 새 정식 판입니다. 이미 1.2.x 면 `--version` 없이 `--upgrade` 만 해도 가장 새 1.2.x 로 올라갑니다. 특정 판에 고정하려면 `--version 1.2.3` 처럼 번호를 적습니다.
- **라이선스를 활성화한 설치** 는 라이선스로 인증해 받으므로 코드가 필요 없습니다.
- **라이선스가 없는 설치**(평가판)는 새 설치 코드를 받아 `--upgrade --code <설치 코드>` 로 실행합니다.
- 코드 없이 설치한 Community 는 `--upgrade` 만 주면 엔진 없이 그대로 올라갑니다.
- 격리망은 새 버전 오프라인 번들을 반입한 뒤 아래처럼 실행합니다.

```bash
tar -xf moavi-offline-<새 버전>.tar
sudo bash moavi-offline-<새 버전>/install-moavi.sh --offline moavi-offline-<새 버전> --upgrade
```

## 지원 번들 만들어 보내기 {#support-bundle}

1. 화면이 열리면 **설정 > 제품과 지원 > 지원 번들** 에서 문제가 생긴 시각이 들어가게 **수집 기간** 을 고르고 **지원 번들 만들기** 를 누릅니다 (ZIP).
2. 화면이 열리지 않거나 컨테이너가 계속 다시 시작되면 MOAVI 서버에서 서버 번들을 만듭니다.

    ```bash
    sudo moavi-support              # 컨테이너 로그 최근 3,000줄
    sudo moavi-support --days 3     # 최근 3일 (1~7)
    ```

    결과는 `/var/tmp/moavi-support-<서버>-<시각>.tar.gz` 에 생깁니다.

3. 파일을 support@makussystems.co.kr 로 보냅니다. **문제가 생긴 시각과 증상** 을 함께 적어 주세요.

두 번들 모두 비밀번호·토큰·키 같은 비밀값을 가립니다. 보내기 전에 압축을 풀어 내용을 확인할 수 있습니다. 자세한 내용은 [지원 번들](../support-bundle.md) 을 보세요.

## 문의

| 내용 | 연락처 |
|---|---|
| 제품·기술 지원, 오프라인 번들 요청, 보안 취약점 신고 | support@makussystems.co.kr |
| 구매·견적 | sales@makussystems.co.kr |
