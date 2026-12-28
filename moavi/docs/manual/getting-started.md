# 첫 설정

설치가 끝난 뒤 처음 한 번 하는 일입니다. 순서대로 하면 10분 안에 Proxmox 클러스터를 MOAVI 에서 볼 수 있습니다.

## 1. 관리자 계정 만들기

1. 브라우저로 `https://<서버 주소>` 에 접속합니다. 자체 서명 인증서라면 브라우저의 보안 경고에서 계속 진행을 누릅니다.
2. **초기 설정** 화면에서 **이메일**, **비밀번호**(8자 이상), **비밀번호 확인**을 넣고 **관리자 계정 생성**을 누릅니다. **이름**은 넣지 않아도 됩니다.
3. 로그인 화면으로 넘어가면 방금 만든 계정으로 로그인합니다.

이 계정은 MOAVI 의 모든 권한을 가집니다. 다른 운영자는 나중에 [사용자](security.md)에서 따로 만들어 주세요.

!!! tip "로그인 상태 유지"
    로그인 화면의 **로그인 상태 유지**를 켜면 브라우저를 닫아도 로그인이 남습니다. 보안 정책에서 세션 시간을 정해 두었다면 그 시간이 지나면 다시 로그인해야 합니다.

## 2. 라이선스 활성화 (유료 판)

<figure markdown="span">
  ![설정 > 시스템 > 라이선스](../assets/manual/screens/settings-license.webp){ loading=lazy }
  <figcaption>설정 > 시스템 > 라이선스</figcaption>
</figure>

Community 로 쓰거나 평가판 기간이라면 이 단계를 건너뜁니다.

1. 왼쪽 아래 **설정**을 누르고 **라이선스**로 갑니다.
2. 매커스·파트너에게 받은 라이선스 키를 붙여 넣고 활성화합니다.
3. 인터넷 연결 없이 활성화됩니다. 라이선스는 이 설치(설치 ID)와 관리하는 Proxmox 클러스터에 묶입니다.

자세한 내용은 [판과 라이선스](editions.md)를 보세요.

## 3. Proxmox VE 연결하기

MOAVI 는 Proxmox VE 의 API 토큰으로 접속합니다. Proxmox 쪽에 에이전트를 설치할 필요는 없습니다.

### Proxmox 에서 전용 계정과 토큰 만들기

Proxmox VE 노드 한 대의 셸에서 실행합니다.

```bash
pveum user add moavi@pve --comment "MOAVI service account"
pveum user token add moavi@pve moavi-token --privsep=0
pveum aclmod / -user moavi@pve -role PVEAdmin
pveum role add MOAVI -privs "Sys.Modify,Sys.PowerMgmt,Sys.Incoming"
pveum aclmod / -user moavi@pve -role MOAVI
```

두 번째 명령이 보여 주는 토큰 값(secret)은 다시 볼 수 없으니 바로 적어 둡니다. 마지막 두 줄의 권한은 롤링 업데이트, 노드 재부팅·종료, 클러스터 간 이관에 필요합니다.

### MOAVI 에 등록하기

<figure markdown="span">
  ![설정 > 인프라 > 연결 — 등록한 Proxmox VE·PBS·다른 하이퍼바이저 연결 목록](../assets/manual/screens/settings-connections.webp){ loading=lazy }
  <figcaption>설정 > 인프라 > 연결 — 등록한 Proxmox VE·PBS·다른 하이퍼바이저 연결 목록</figcaption>
</figure>

1. **설정 > 연결**로 가서 **연결 추가**를 누릅니다.
2. **기본 URL**에 `https://<Proxmox 노드 IP>:8006` 을 넣습니다.
3. **토큰 ID**에 `moavi@pve!moavi-token`, **토큰 시크릿**에 앞에서 적어 둔 값을 넣습니다.
4. 온도 센서, vGPU 호스트 준비처럼 노드에 직접 들어가야 하는 기능을 쓰려면 **SSH** 탭에서 SSH 접속을 켭니다.
5. 저장하면 연결 상태가 온라인으로 바뀌고, 클러스터의 노드·VM 이 **인벤토리**에 나타납니다.

클러스터가 여러 개면 클러스터마다 한 번씩 등록합니다. Proxmox Backup Server(포트 8007)도 같은 화면에서 등록합니다.

## 4. 그다음 할 일

| 할 일 | 읽을 곳 |
|---|---|
| 서버 하드웨어(BMC)·UPS 감시 켜기 | [하드웨어 감시](../hardware-monitoring.md) |
| 경보를 메일·메신저로 받기 | [모니터링 · 알림](monitoring.md), [설정](settings.md) |
| 다른 운영자 계정과 권한 만들기 | [보안 · 계정](security.md) |
| 쿠버네티스 클러스터 만들기·등록 (별도 라이선스) | [쿠버네티스](kubernetes.md) |
| VMware 등 다른 하이퍼바이저 함께 보기 | [다른 하이퍼바이저](hypervisors.md) |
| 기관 인증서로 바꾸기 | [설치 — 인증서와 접속 주소](install.md#인증서와-접속-주소) |

## 화면 사용 요령

- **매뉴얼 보기**: 위쪽 막대의 책 모양 **문서** 아이콘을 누르면 이 매뉴얼이 새 탭으로 열립니다. 매뉴얼은 MOAVI 서버에 함께 설치되어 인터넷이 없는 망에서도 열리고, 설치된 버전과 내용이 같습니다.
- **언어 바꾸기**: 위쪽 막대의 언어 아이콘에서 한국어·영어를 고릅니다.
- **밝은·어두운 화면**: 위쪽 막대의 테마 아이콘으로 바꿉니다. 어느 모드·색상(MOAVI·Sunrise·Amber 등)을 골라도 글자는 바탕과 대비 4.5:1 이상으로 보이도록 색을 맞춥니다 — 밝은 화면에서는 주색·상태색(성공·경고·오류·정보)이 조금 진하게, 어두운 화면에서는 조금 밝게 나오고, 색을 채운 칩·단추의 글자는 흰색과 짙은 남색 중 더 또렷한 쪽을 씁니다. 밝은 화면에서는 가는 글자 획도 조금 굵게 그려 작은 글자가 흐려 보이지 않게 합니다. 화면마다 따로 정해 둔 상태 글자색(초록·빨강·주황 등)도 같은 테마 색을 따르고, 설정의 전역 테마(Glassmorphism·Nord·Dracula 등)도 보조 글자·강조색이 바탕과 4.5:1 이상이 되게 맞춰 두었습니다.
- **검색**: 위쪽 가운데 검색 칸에서 VM·노드 이름으로 바로 찾습니다.
- **AI 운영 도우미**: 화면 오른쪽 AI 패널에서 질문합니다 (Enterprise, [AI 운영 도우미](ai.md)).
- **작업 진행 보기**: 화면 맨 아래 작업 막대에 진행 중인 Proxmox 작업이 나옵니다.
