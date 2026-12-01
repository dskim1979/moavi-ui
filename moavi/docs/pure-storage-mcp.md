# Pure Storage 연동 설정 (Fusion MCP · AI 정기 점검)

MOAVI 에는 Pure Storage 의 [Fusion MCP Server](https://github.com/PureStorage-OpenConnect/fusion-mcp-server)(Apache-2.0)가
**포함**되어 있습니다(`moavi-fusion-mcp` 컨테이너). 설치나 명령줄 작업 없이 **화면에서 어레이 주소와 API 토큰만 등록**하면,
AI 운영 도우미가 FlashArray·FlashBlade 를 조회하고 **AI 정기 점검**이 정해진 주기로 이상을 찾아 알림과 보고서에 올립니다.

```
MOAVI 화면 (설정 > MCP 연동: Pure Storage · AI 정기 점검 / AI 도우미 / 운영 현황 보고서)
   └ moavi-frontend ──(MOAVI 내부망)──▶ moavi-fusion-mcp ──(HTTPS 443, API 토큰)──▶ FlashArray / FlashBlade
```

| 항목 | 내용 |
|---|---|
| 포함 방식 | MOAVI 설치·업그레이드 때 `moavi-fusion-mcp` 컨테이너가 함께 실행됨. 어레이를 등록하기 전에는 기다리기만 함 |
| 보안 | Fusion MCP 서버는 인증이 없으므로 포트를 밖으로 열지 않고 MOAVI 내부망에서만 사용 |
| 쓰기 | 쓰기 도구(워크로드 배포 등)는 켜지 않음 — 조회 전용 |
| 토큰 | 화면에서 입력 → MOAVI DB 에 암호화 저장, 화면에 다시 보이지 않음. 감사 로그에도 남지 않음 |

---

## 1. 준비

1. **MOAVI 1.1.0 이상** (이 기능이 들어간 버전으로 업그레이드)
2. MOAVI 서버에서 각 어레이 관리 주소로 **HTTPS(443)** 접속이 되는지 확인 (방화벽)
3. 어레이 관리 화면에서 **API 토큰** 만들기
   - FlashArray·FlashBlade 관리 화면의 사용자 설정(Settings > Users)에서 점검용 사용자를 만들고 API 토큰 생성
     (Purity 버전에 따라 메뉴 이름이 조금 다를 수 있음)
   - 권한
     - 어레이마다 토큰을 넣을 때: **읽기 전용(readonly)** 역할로 충분 — 권장
     - 한 대의 토큰으로 같은 fleet 의 다른 어레이까지 조회하려면 그 토큰은 `array_admin` 역할 필요
   - 성능 정보는 어레이마다 토큰이 있어야 나옵니다

## 2. 어레이 등록 (설정 > MCP 연동 > Pure Storage)

1. **설정 > MCP 연동** 화면 위쪽의 **Pure Storage (FlashArray · FlashBlade)** 카드에서 **어레이 추가**
2. 입력

   | 항목 | 예 |
   |---|---|
   | 종류 | FlashArray 또는 FlashBlade |
   | 관리 주소 | `https://fa1.example.com` — 인증서에 든 호스트 이름 권장 (IP 는 인증서 오류가 날 수 있음) |
   | API 토큰 | 1단계에서 만든 토큰 (붙여 넣기) |

3. 어레이가 여러 대면 반복해서 추가
4. 어레이 인증서가 사설 인증서면 **어레이 인증서를 확인하지 않음** 체크
5. **저장하고 연결** → MOAVI 가 토큰으로 어레이에 접속해 확인합니다 (최대 1분)
   - 성공: 어레이 이름·API 버전이 표에 채워지고, 아래 **MCP 서버 목록에 'Pure Storage' 가 자동 등록**됩니다 (조회 도구 허용됨, 관리자만 사용)
   - 실패: 오류 문구와 **접속 기록**이 보이고, 이전 설정은 그대로 유지됩니다

나중에 바꾸기: 같은 카드에서 추가·수정(토큰을 비워 두면 기존 토큰 유지)·삭제 후 **저장하고 연결**.
모두 삭제하고 저장하면 Pure Storage 연동 설정이 지워집니다.

## 3. AI 정기 점검 (설정 > MCP 연동 > **AI 정기 점검**)

MCP 연동에 등록한 모든 외부 시스템(벤더 무관 — Pure Storage, 모니터링, 네트워크 등)에 공통으로 쓰는 기능입니다.
같은 화면 아래쪽 **AI 정기 점검** 카드에서:

| 항목 | 권장 값 |
|---|---|
| 정기 점검 사용 | 켬 |
| 주기 | 하루 1회 (점검마다 AI 호출 비용이 듦) |
| 점검할 MCP 서버 | Pure Storage (다른 시스템도 함께 고를 수 있음) |
| 주의 / 위험 기준 | 85% / 95% (용량·자원 사용률) |
| 결과 언어 | 한국어 |
| 추가 지시 | (선택) 예: `복제 지연이 5분을 넘으면 주의로 보고` |

**저장** 후 **지금 점검**으로 한 번 실행해 같은 카드의 '마지막 점검'에서 결과를 확인합니다.
설정 > AI 의 **AI 운영 도우미가 켜져 있어야** 하고, 도구 호출을 지원하는 모델이어야 합니다.

## 4. 결과 보기

| 위치 | 내용 |
|---|---|
| 설정 > MCP 연동 > AI 정기 점검 | 마지막 점검 결과·요약, 찾은 항목(등급·시스템·대상·구분·내용·조치), 최근 기록 |
| 한국형 보고서 > **운영 현황 보고** | '운영 현황'의 **외부 시스템 점검 (AI)** 표, 찾은 항목은 **종합 판정·점검 결과**에도 반영 (PDF·한글·워드·엑셀) |
| AI 운영 도우미 (채팅) | "Pure 스토리지 용량 상태 알려줘", "FlashArray 활성 알림 보여줘", "지연 시간이 높은 볼륨은?" |

- 점검 결과는 알림으로 올리지 않고 보고서에만 반영합니다 (보고서는 가장 최근 점검 결과를 씀).

## 5. 문제 해결

| 증상 (화면 문구) | 확인 |
|---|---|
| '컨테이너가 아직 준비되지 않았습니다' | MOAVI 를 최신 버전으로 업그레이드 — 업그레이드하면 `moavi-fusion-mcp` 가 함께 설치됨 |
| '컨테이너가 응답하지 않습니다' | 서버에서 `sudo docker ps \| grep fusion`, `sudo docker logs moavi-fusion-mcp` |
| 접속 확인 실패 — 401 / unauthorized | 토큰을 앞뒤 공백 없이 그대로(접두어 포함) 넣었는지, 만료되지 않았는지 |
| 접속 확인 실패 — timeout / refused | MOAVI 서버 → 어레이 443 방화벽, 주소 오타 |
| 접속 확인 실패 — certificate / x509 | 인증서에 든 호스트 이름으로 주소를 쓰거나 '어레이 인증서를 확인하지 않음' 체크 |
| AI 점검 'AI 답변에서 점검 결과(JSON)를 읽지 못했습니다' | 모델이 형식을 지키지 않음 — 도구 호출을 지원하는 모델로, 추가 지시는 짧게 |
| 성능 정보가 일부 어레이만 | 성능 조회는 어레이마다 토큰 필요 — 해당 어레이 추가 |
| 기능이 일부만 동작 (404) | 어레이 Purity 버전이 그 API 를 지원하지 않음 — 어레이 업데이트 검토 |

## 6. 관리자 참고 (MOAVI 개발)

- 이미지: `moavi/fusion-mcp/Dockerfile` — 원본 소스를 수정 없이 빌드 (`FUSION_VERSION`, 현재 `v1.2.5-public`),
  태그 = Fusion 버전-MOAVI 수정 번호 (`MOAVI_REV`, 예 `1.2.5-1`). `MOAVI backend` 워크플로가 빌드하고 같은 태그가 있으면 건너뜀
  - 새 Fusion 버전: `FUSION_VERSION` 변경 + `MOAVI_REV=1` / 실행기만 수정: `MOAVI_REV` +1
  - 바꾼 태그는 `installer/docker-compose.yml` 의 `FUSION_MCP_TAG` 기본값에도 반영 (워크플로가 다르면 경고), 격리망 번들은 자동
- 화면 ↔ 컨테이너: 볼륨 `moavi_fusion_mcp` (화면 `/app/data/fusion-mcp`, 컨테이너 `/data`)
  - 화면이 `request.args`(요청 ID + generate-config 인자, 토큰 포함)를 쓰면 실행기(`moavi/fusion-mcp/entrypoint.sh`)가
    바로 지우고 `generate-config` → 성공하면 `auth-config.json`(600) 교체·서버 재시작 → `status`·`generate.log` 로 결과
  - 화면은 로그 속 토큰을 가리고, 성공하면 MCP 연동에 `http://fusion-mcp:8080/mcp` 를 등록
- 라이선스: Apache-2.0, 이미지의 `/licenses/fusion-mcp-server/` 에 LICENSE·NOTICE, MOAVI `NOTICE.md` 에 고지
- 관련 코드: `overlay/src/lib/moavi/pure/store.ts`, `app/api/v1/moavi/pure`, `components/moavi/PureStorageCard.tsx`,
  `lib/moavi/ai/mcpClient.ts`(HTTP+SSE 자동 판별), 정기 점검(MOAVI 엔진), `components/moavi/McpAiChecks.tsx`
