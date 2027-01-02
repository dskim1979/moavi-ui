#!/usr/bin/env python3
"""MOAVI 데모 이미지 준비 — CI 데모 빌드(.github/workflows/moavi-demo.yml)에서만 실행

개발 소스(moavi/overlay, rebrand-moavi.py)와 저장소의 frontend 는 바꾸지 않습니다.
CI 의 임시 작업 폴더에서만 frontend 를 데모용으로 고친 뒤 이미지를 만들고 버립니다 (커밋하지 않음).

  1) moavi/demo/overlay/src → frontend/src  (MOAVI 전용 API 가짜 응답: lib/moavi/demo/moaviDemo.ts,
     상단 '데모 모드' 띠를 MOAVI 색·한국어로: components/DemoBanner.tsx — 원래 파일을 바꿈)
  2) lib/demo/demo-api.ts 의 demoResponse() 앞단에 MOAVI 가짜 응답을 끼움
  3) 데모 자료 이름을 한국식으로 (클러스터·테넌트·데이터센터·사용자)
  4) 데이터센터 위치(지도 좌표)·국가·전기요금 단위를 한국으로 (서울·대전)

실행: 저장소 최상위에서  python3 moavi/demo/apply-demo.py
     (rebrand-moavi.py 가 적용된 상태에서 — CI 는 리브랜딩 확인 단계 뒤에 실행)
"""
import json
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
KIT = ROOT / "moavi" / "demo"
FE = ROOT / "frontend"
SRC = FE / "src"


def fail(msg: str):
    sys.exit(f"::error::apply-demo: {msg}")


def read(p: Path) -> str:
    return p.read_text(encoding="utf-8")


def write(p: Path, s: str):
    p.write_text(s, encoding="utf-8", newline="\n")


# 1) 데모 전용 파일 복사 (DemoBanner.tsx 는 원래 파일을 바꿈 — 원래 파일이 쓰는 높이 모듈이 있는지 먼저 확인)
if not (SRC / "components/broadcast/bannerHeight.ts").exists() and not (SRC / "components/broadcast/bannerHeight.tsx").exists():
    fail("components/broadcast/bannerHeight 가 없음 (upstream 데모 띠 구조 변경) — overlay/src/components/DemoBanner.tsx 확인")
for f in (KIT / "overlay" / "src").rglob("*"):
    if f.is_file():
        dst = SRC / f.relative_to(KIT / "overlay" / "src")
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(f, dst)
        print("  + ", dst.relative_to(ROOT))

# 1-1) 변경 차단 알림을 화면 언어로, 읽을 수 있게 조금 더 오래 (원래는 영어 4초)
di = SRC / "components/DemoInterceptor.tsx"
s = read(di)
if "moaviDemoBlocked" not in s:
    old = "toastRef.current.warning('This action is disabled in demo mode')"
    if old not in s:
        fail("DemoInterceptor.tsx 의 차단 알림을 찾지 못함 (upstream 구조 변경)")
    s = s.replace(old, "const moaviDemoBlocked = document.documentElement.lang === 'en' ? 'Demo mode: this action does not run. Nothing was changed.' : '데모에서는 이 작업이 실행되지 않습니다. 변경된 내용은 없습니다.'\n            toastRef.current.warning(moaviDemoBlocked, 6000)", 1)
    write(di, s)
    print("  ~  frontend/src/components/DemoInterceptor.tsx (차단 알림 언어)")

# 1-2) 쿠버네티스 만들기 창: 보기 값을 채워 둠 — 방문자가 주소나 SSH 공개키를 몰라도 '다음' 만 눌러 끝까지 볼 수 있게
bw = SRC / "components/moavi/kube/BuildWizard.tsx"
s = read(bw)
if "moavi-demo-fill" not in s:
    # 공개키는 보기용 (짝이 되는 개인키는 버렸음)
    for old, new in (
        ("useState('')\n  const [connection, setConnection] = useState('')", "useState(forAccordion ? 'accordion' : 'my-k8s') // moavi-demo-fill\n  const [connection, setConnection] = useState('demo-pve-cluster-001')"),
        ("first: '', prefix: '24', gateway: '', dns: '', vip: '' })", "...(forAccordion ? { first: '10.10.50.21', gateway: '10.10.50.1', vip: '10.10.50.20' } : { first: '10.10.40.21', gateway: '10.10.40.1', vip: '10.10.40.20' }), prefix: '24', dns: '' })"),
        ("const [sshKey, setSshKey] = useState('')", "const [sshKey, setSshKey] = useState(forAccordion ? 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMUO2lyHaoyu99Gs4hizbMb80g4hLTSp/qw5iOwcUGxi demo@moavi' : '')"),
    ):
        if s.count(old) != 1:
            fail("BuildWizard.tsx 의 처음 값을 찾지 못함 (만들기 창 구조 변경): " + old[:60])
        s = s.replace(old, new, 1)
    write(bw, s)
    print("  ~  frontend/src/components/moavi/kube/BuildWizard.tsx (만들기 창에 보기 값)")

# 2) demo-api.ts 에 MOAVI 가짜 응답 연결
api = SRC / "lib/demo/demo-api.ts"
s = read(api)
if "moaviDemoResponse" not in s:
    anchor = "import mockDataJson from './mock-data.json'\n"
    if anchor not in s:
        fail("demo-api.ts 의 mock-data import 를 찾지 못함 (upstream 구조 변경)")
    s = s.replace(anchor, anchor + "import { moaviDemoResponse } from '@/lib/moavi/demo/moaviDemo' // MOAVI 데모\n", 1)
    anchor = "  const cleanPath = stripQuery(pathname)\n"
    if s.count(anchor) != 1:
        fail("demo-api.ts 의 cleanPath 줄을 찾지 못함 (upstream 구조 변경)")
    s = s.replace(anchor, anchor +
                  "\n  // MOAVI 데모: MOAVI 전용 API(하드웨어·GPU·AI·한국형 보고서) 가짜 응답\n"
                  "  const moaviDemo = moaviDemoResponse(req, cleanPath, method)\n"
                  "  if (moaviDemo) return moaviDemo\n", 1)
    write(api, s)
    print("  ~  frontend/src/lib/demo/demo-api.ts (MOAVI 가짜 응답 연결)")

# 2-1) 대시보드 알림 목록·경보 숫자 위젯에 MOAVI 데모 경보(VM 상태 감시·하드웨어 BMC) — 실제 설치와 같게
s = read(api)
if "moaviDemoDashboardAlerts" not in s:
    old = "function demoDashboardAlerts(): any[] {\n"
    if s.count(old) != 1:
        fail("demo-api.ts 의 demoDashboardAlerts 를 찾지 못함 (upstream 구조 변경)")
    s = s.replace(old, "// MOAVI 데모: MOAVI 경보(VM 상태 감시·BMC)를 앞에\n"
                       "function demoDashboardAlerts(): any[] {\n"
                       "  return [...moaviDemoDashboardAlerts(), ...upstreamDemoDashboardAlerts()]\n"
                       "}\n\n"
                       "function upstreamDemoDashboardAlerts(): any[] {\n", 1)
    s = s.replace("import { moaviDemoResponse } from '@/lib/moavi/demo/moaviDemo' // MOAVI 데모\n",
                  "import { moaviDemoDashboardAlerts, moaviDemoResponse } from '@/lib/moavi/demo/moaviDemo' // MOAVI 데모\n", 1)
    if "import { moaviDemoDashboardAlerts, moaviDemoResponse }" not in s:
        fail("demo-api.ts 의 MOAVI 데모 import 를 찾지 못함")
    write(api, s)
    print("  ~  frontend/src/lib/demo/demo-api.ts (대시보드 알림 목록에 MOAVI 경보)")

# 3) 한국식 이름 — 화면에 보이는 이름만 (ID·slug 는 그대로). 긴 문자열부터 바꿈
NAMES = [
    ("Production Cluster", "○○시청 운영 클러스터"),
    ("DR Cluster (GRA)", "○○시청 재해복구(DR) 클러스터"),
    ("ESXi Datacenter", "기존 VMware 데이터센터"),
    ("PBS Master", "백업 서버(PBS) 주센터"),
    ("PBS Replica", "백업 서버(PBS) 복제"),
    ("MOAVI Demo MSP", "MOAVI 데모 (관리 기관)"),
    ("Acme Disaster Recovery", "가람구청 재해복구"),
    ("Acme Production", "가람구청 운영"),
    ("Globex Production", "누리교육청 운영"),
    ("Initech Production", "다솜공단 운영"),
    ("Acme Corporation", "가람구청"),
    ("Globex SAS", "누리교육청"),
    ("Acme", "가람구청"),
    ("Globex", "누리교육청"),
    ("Initech", "다솜공단"),
    ("Paris North 1", "서울 주전산센터"),
    ("Frankfurt East 1", "대전 백업센터"),
    ("Paris, FR", "서울, KR"),
    ("Frankfurt, DE", "대전, KR"),
    ("Provider workspace, manages every tenant.", "전체 테넌트를 관리하는 기관 작업 공간"),
    ("Customer with prod + DR vDCs.", "운영 + 재해복구 vDC 를 쓰는 고객 기관"),
    ("Customer with a single production vDC.", "운영 vDC 1개를 쓰는 고객 기관"),
    ("Admin Demo", "데모 관리자"),
    ("demo.proxcenter.io", "demo.moavi.local"),
    ("ciuser: 'proxcenter'", "ciuser: 'moavi'"),
    ("/var/lib/proxcenter/", "/var/lib/moavi/"),
    ("proxcenter@pbs!", "moavi@pbs!"),
    ("['VM Start','VM Stop','Backup','Migration','VM Reboot','CT Start','Sync Pull','Verify','GC']",
     "['VM 시작','VM 중지','백업','마이그레이션','VM 재부팅','CT 시작','동기화 가져오기','검증','GC']"),
]
for rel in ("lib/demo/demo-api.ts", "lib/demo/mock-data.json", "proxy.ts"):
    p = SRC / rel
    s0 = s = read(p)
    for a, b in NAMES:
        s = s.replace(a, b)
    if s != s0:
        write(p, s)
        print(f"  ~  frontend/src/{rel} (한국식 이름)")

# 3-1) 여러 하이퍼바이저 — 연결 목록·인벤토리 트리에 Hyper-V · Nutanix · XenServer (자료는 overlay lib/moavi/demo/hvDemo.ts, id·이름을 같게)
#      VMware 는 호스트 4대 vCenter. Proxmox VM 목록에는 MAC·IP (guestNet.ts)
HV_CONNS = [
    ("demo-hyperv-001", "행정업무 Hyper-V 클러스터", "hyperv", "https://10.10.10.70:5986"),
    ("demo-nutanix-001", "민원서비스 Nutanix 클러스터", "nutanix", "https://10.10.10.80:9440"),
    ("demo-xcpng-001", "교육지원 XenServer 풀", "xcpng", "https://10.10.10.90"),
]
mock_path = SRC / "lib/demo/mock-data.json"
mock = json.loads(read(mock_path))
conns = mock["/api/v1/connections"]["data"]
esxi = next((c for c in conns if c["id"] == "demo-esxi-001"), None)
if esxi is None:
    fail("데모 연결 목록에서 demo-esxi-001 을 찾지 못함 (upstream 구조 변경)")
have = {c["id"] for c in conns}
extra = [{**esxi, "id": i, "name": n, "type": t, "baseUrl": u} for i, n, t, u in HV_CONNS if i not in have]
if extra:
    at = conns.index(esxi) + 1
    conns[at:at] = extra
    write(mock_path, json.dumps(mock, ensure_ascii=False, indent=2) + "\n")
    print(f"  ~  frontend/src/lib/demo/mock-data.json (다른 하이퍼바이저 연결 {len(extra)}개)")
users = (mock.get("/api/v1/users") or {}).get("data") or []
if not users:
    fail("데모 사용자 목록을 찾지 못함 (upstream 구조 변경)")
if not any(u["id"] == "demo-user-invited" for u in users):
    users.append({**users[-1], "id": "demo-user-invited", "email": "new.user@demo.moavi.local", "name": "", "role": "user",
                  "is_super_admin": False, "password_set": False, "last_login_at": None,
                  "tenants": [{"id": "default", "name": "MOAVI 데모 (관리 기관)", "isDefault": True}]})
    write(mock_path, json.dumps(mock, ensure_ascii=False, indent=2) + "\n")
    print("  ~  frontend/src/lib/demo/mock-data.json (초대 대기 사용자 1명)")
s = read(api)
for old, new in (
    ("connections.filter((c: any) => c.type === 'vmware' || c.type === 'xcpng')",
     "connections.filter((c: any) => ['vmware', 'xcpng', 'hyperv', 'nutanix'].includes(c.type)) // MOAVI 데모"),
    ("      ...microsegGuestOverlay(Number(r.vmid), r.tags),\n",
     "      ...microsegGuestOverlay(Number(r.vmid), r.tags),\n"
     "      ...demoGuestNet(r, microsegGuestOverlay(Number(r.vmid), r.tags).ips), // MOAVI 데모: MAC·IP\n"),
    ("`BC:24:11:${((vmid * 7) % 256)", "`BC:24:11:${((vmid * 7 + (vmid >> 8)) % 256)"),
    ("      isVcenter: false,\n      subType: 'esxi',\n", "      isVcenter: true,\n      subType: 'vcenter',\n"),
    # 네트워크 구성은 PBS 를 pbsServers 에서 읽음 (실제 /api/v1/inventory 와 같은 이름)
    ("      id: c.id, name: c.name, type: 'pbs', status: 'online',\n    }))\n\n    return { data: { clusters, pbs } }\n",
     "      id: c.id, name: c.name, type: 'pbs', status: 'online', version: '3.2-1', datastores: [],\n"
     "      stats: { totalSize: 10995116277760, totalUsed: 5497558138880, datastoreCount: 1, backupCount: 342 },\n    }))\n\n"
     "    return { data: { clusters, pbs, pbsServers: pbs } } // MOAVI 데모\n"),
    # 사용자 목록: 초대를 보냈고 아직 수락하지 않은 사용자 한 명 (초대 · 다시 보내기 화면)
    ("        updated_at: new Date(now - (hoursAgo[i % hoursAgo.length]) * 3600 * 1000).toISOString(),\n",
     "        updated_at: new Date(now - (hoursAgo[i % hoursAgo.length]) * 3600 * 1000).toISOString(),\n"
     "        ...(u.password_set === false ? { last_login_at: null, invite_expires_at: new Date(now + 50 * 3600 * 1000).toISOString() } : {}), // MOAVI 데모\n"),
    ("import mockDataJson from './mock-data.json'\n",
     "import mockDataJson from './mock-data.json'\nimport { demoGuestNet } from '@/lib/moavi/demo/guestNet' // MOAVI 데모\n"),
):
    if new in s:
        continue
    if s.count(old) != 1:
        fail(f"demo-api.ts 에서 바꿀 자리를 찾지 못함: {old.strip()[:60]}")
    s = s.replace(old, new, 1)
write(api, s)
print("  ~  frontend/src/lib/demo/demo-api.ts (여러 하이퍼바이저 · VM MAC·IP)")

# 데모에 보이는 제품 버전: 글자로 박힌 번호 대신 이 이미지의 버전 (빌드의 APP_VERSION → MOAVI_APP_VERSION)
_VER = "(process.env.MOAVI_APP_VERSION || process.env.NEXT_PUBLIC_APP_VERSION || 'dev')"
for rel, pairs in (
    ("lib/demo/demo-api.ts", (("const DEMO_APP_VERSION = '1.4.9'", f"const DEMO_APP_VERSION = {_VER} // MOAVI 데모", 1),
                              ("{ from: '1.4.8', to: '1.4.9', restartSec: 12 }", "{ from: '1.1.0', to: DEMO_APP_VERSION, restartSec: 12 }", 1))),
    ("lib/demo/mocks/settings.ts", (("version: '1.1.0'", f"version: {_VER}", 4),)),
):
    s = read(SRC / rel)
    for old, new, n in pairs:
        if new in s:
            continue
        if s.count(old) != n:
            fail(f"{rel} 에서 데모 버전 자리를 찾지 못함: {old}")
        s = s.replace(old, new)
    write(SRC / rel, s)
print("  ~  frontend/src/lib/demo (제품 버전: 이미지 버전)")

# 데모 가짜 자료의 원제품 이름 (계정·토큰·주소·메일) — 나중에 추가된 mocks/ 도 빠지지 않게 lib/demo 전체
DEMO_BRAND = [
    (r"\bproxcenter(?=@p(?:ve|bs)\b)", "moavi"),
    (r"(moavi@p(?:ve|bs)!)proxcenter\b", r"\1moavi"),
    (r"tokenid: 'proxcenter'", "tokenid: 'moavi'"),
    (r"scope: 'proxcenter'", "scope: 'moavi'"),
    (r"demo@proxcenter\.io", "demo@moavi.local"),
    (r"demo\.proxcenter\.io", "demo.moavi.local"),
    (r"\bproxcenter\.local\b", "moavi.local"),
]
for p in sorted((SRC / "lib/demo").rglob("*")):
    if p.suffix not in (".ts", ".json") or ".test." in p.name:
        continue
    s0 = s = read(p)
    for a, b in DEMO_BRAND:
        s = re.sub(a, b, s)
    if s != s0:
        write(p, s)
        print(f"  ~  frontend/src/{p.relative_to(SRC).as_posix()} (제품 이름)")

# 데모 가짜 자료의 설명 칸(comment·description 등) 한국어로 — 설명 칸에 있는 문자열만 바꿈
#   그대로 두는 것: Proxmox 서비스 이름·CVE 원문·Ceph 설정 원문, HTTPS·Corosync 같은 고유명사
DEMO_DESC = {
    # 백업 서버(PBS) — 사용자·토큰·알림·트래픽·테이프
    "Superuser": "최고 관리자",
    "MOAVI integration": "MOAVI 연동 계정",
    "Read and backup access for MOAVI": "MOAVI 조회·백업 권한",
    "PVE clusters backup user": "PVE 클러스터 백업 계정",
    "Pulls from pbs-master": "pbs-master 에서 가져옴",
    "Quarterly audit": "분기 감사",
    "Left the company": "퇴사",
    "Send mails to root@pam\\'s email address": "root@pam 의 메일 주소로 보냄",
    "Infra team mailbox": "인프라팀 메일함",
    "On-call push notifications": "당직자 푸시 알림",
    "Ops channel": "운영 채널",
    "Route all notifications to mail-to-root": "모든 알림을 mail-to-root 로 보냄",
    "Failed jobs page the on-call team": "실패한 작업은 당직팀에 알림",
    "Sync job reports": "동기화 작업 보고",
    "Source of the nightly pull sync": "야간 동기화 원본",
    "Off-site replica, used for restore tests": "원격지 복제본, 복원 시험에 사용",
    "Keep the off-site sync from saturating the WAN by day": "주간에 원격지 동기화가 WAN 을 다 쓰지 않도록 제한",
    "Production cluster backup traffic": "운영 클러스터 백업 트래픽",
    "Daytime pull cap": "주간 가져오기 제한",
    "Shipped to the vault every Monday": "매주 월요일 금고로 반출",
    "Kept forever": "영구 보관",
    "Latest snapshot of every guest": "모든 게스트의 최신 스냅샷",
    "Month-end archive": "월말 보관",
    # 설정
    "Latency-sensitive databases": "지연에 민감한 데이터베이스",
    "General purpose workloads": "일반 업무",
    "Archive and cold data": "보관·저빈도 데이터",
    "Replica disks": "복제 디스크",
    "CIS compliance profile": "CIS 준수 프로필",
    "Layer 2 domain shared by the Acme production and DR sites": "가람구청 운영·재해복구 사이트가 함께 쓰는 L2 도메인",
    "Directory, DNS and monitoring reachable from every Globex vDC": "누리교육청의 모든 vDC 에서 접근하는 디렉터리·DNS·모니터링",
    "Reserved for the upcoming Initech lab vDC": "다솜공단 시험용 vDC 예약",
    "Provider workspace, manages every tenant.": "전체 테넌트를 관리하는 기관 작업 공간",
    "Customer with prod + DR vDCs.": "운영 + 재해복구 vDC 를 쓰는 고객 기관",
    "Customer with a single production vDC.": "운영 vDC 1개를 쓰는 고객 기관",
    "Provisioning pipeline of the platform team": "플랫폼팀 배포 파이프라인",
    "Read-only metrics scrape": "지표 읽기 전용 수집",
    "Nightly restore tests run by Acme": "가람구청 야간 복원 시험",
    "Replaced by the Grafana exporter": "Grafana 수집기로 대체됨",
    "Read-only probes run by the dashboards": "대시보드의 읽기 전용 점검",
    "Cluster flags and health": "클러스터 플래그와 상태",
    "Package updates during a rolling update": "순차 업데이트 중 패키지 갱신",
    "Disk conversion during VMware and Hyper-V imports": "VMware·Hyper-V 가져오기 중 디스크 변환",
    "switchover during rolling update": "순차 업데이트 중 전환",
    "leader node rebooted": "리더 노드 재부팅",
    # 인벤토리
    "NVIDIA L40S for AI workloads": "AI 업무용 NVIDIA L40S",
    "Sentinel HASP license key": "Sentinel HASP 라이선스 키",
    "virtiofs ISO share": "virtiofs ISO 공유",
    "Default mail target": "기본 메일 대상",
    "Ops team mailbox": "운영팀 메일함",
    "On-call phone": "당직 전화",
    "Errors page the on-call": "오류는 당직자에게 알림",
    "Backup reports": "백업 보고",
    "Before the OS upgrade": "OS 업그레이드 전",
    "Release candidate deployed": "출시 후보 배포",
    "Default deny": "기본 차단",
    "VLAN 20, production servers": "VLAN 20, 운영 서버",
    "Untagged application guests": "태그 없는 업무 게스트",
    "Management ipset": "관리망 IP 집합",
    # 운영·변경 이력
    "No verified backup in the window": "기간 내 검증된 백업 없음",
    "HTTPS from office": "사무실에서 HTTPS",
    "legacy app": "기존 업무 시스템",
    "Paris office": "서울 사무실",
    "Database tier": "데이터베이스 계층",
    "Scratch rules": "임시 규칙",
    "Known scanners": "알려진 스캐너",
    "Former partner VPN": "이전 협력사 VPN",
    "Operations": "운영",
    "Summer interns": "하계 인턴",
    "Offsite backup": "원격지 백업",
    "Old CI runner": "이전 CI 실행 서버",
    "Kernel update": "커널 업데이트",
    # 방화벽
    "SSH from the management network": "관리망에서 SSH",
    "No RDP from anywhere": "RDP 전체 차단",
    "Proxmox web UI from the management network": "관리망에서 Proxmox 웹 화면",
    "SSH from the management IP set": "관리 IP 집합에서 SSH",
    "Ceph public and cluster network": "Ceph 공개·클러스터 네트워크",
    "Default deny, logged": "기본 차단, 기록",
    "Management security group": "관리 보안 그룹",
    "Management network": "관리망",
    "Ceph public network": "Ceph 공개 네트워크",
    "PBS Server": "PBS 서버",
    "DR Cluster (GRA)": "재해복구 클러스터",
    "Office VPN pool": "사무실 VPN 대역",
    "Operators allowed to reach the API and SSH": "API·SSH 접근이 허용된 운영자",
    "Jump host": "점프 서버",
    "Backup jump host": "예비 점프 서버",
    "Front-end reverse proxies": "앞단 리버스 프록시",
    "Edge proxy 1": "경계 프록시 1",
    "Edge proxy 2": "경계 프록시 2",
    "Manually blocked sources": "직접 차단한 출발지",
    "Repeated failed logins": "로그인 반복 실패",
    "repeated failed logins": "로그인 반복 실패",
    "bad password": "잘못된 비밀번호",
    "retention policy": "보존 정책",
    "DR test cleanup": "재해복구 시험 정리",
    # 보고서
    "High-level overview": "전체 요약",
    "Overview of clusters, nodes, VMs, and storage": "클러스터·노드·VM·스토리지 요약",
    "Cluster status and configuration": "클러스터 상태와 구성",
    "Node details and health": "노드 상세와 상태",
    "VM inventory and status": "VM 목록과 상태",
    "Storage pools and usage": "스토리지 풀과 사용량",
    "Alert history, statistics, and trends": "경보 이력·통계·추세",
    "Currently active alerts": "현재 경보",
    "Historical alerts": "지난 경보",
    "Alert statistics by type and severity": "유형·심각도별 경보 통계",
    "Alert trends over time": "기간별 경보 추세",
    "Resource utilization metrics and trends": "자원 사용 지표와 추세",
    "CPU usage across resources": "자원별 CPU 사용량",
    "Memory usage across resources": "자원별 메모리 사용량",
    "Storage usage and growth": "스토리지 사용량과 증가",
    "Network traffic metrics": "네트워크 트래픽 지표",
    "Utilization trends over time": "기간별 사용 추세",
    "Complete inventory of VMs, containers, and templates": "VM·컨테이너·템플릿 전체 목록",
    "Complete VM list with specifications": "사양을 포함한 전체 VM 목록",
    "LXC container inventory": "LXC 컨테이너 목록",
    "Available VM and CT templates": "사용 가능한 VM·CT 템플릿",
    "Hardware specifications summary": "하드웨어 사양 요약",
    "Capacity planning with predictions and recommendations": "예측과 권장 사항을 포함한 용량 계획",
    "Current resource allocation": "현재 자원 할당",
    "Capacity growth predictions": "용량 증가 예측",
    "Capacity planning recommendations": "용량 계획 권장 사항",
    "CVE vulnerability analysis across all nodes": "전체 노드 CVE 취약점 분석",
    "Critical and high severity vulnerabilities": "심각·높음 취약점",
    "Complete vulnerability listing": "전체 취약점 목록",
    "Vulnerabilities grouped by node": "노드별 취약점",
    "Security recommendations": "보안 권장 사항",
    "DR readiness with RPO compliance, protection coverage, and replication jobs": "RPO 준수·보호 범위·복제 작업을 포함한 재해복구 준비 상태",
    "Per-job RPO target vs actual analysis": "작업별 RPO 목표와 실제 비교",
    "Protected and unprotected VMs": "보호·미보호 VM",
    "Job details, status, and performance": "작업 상세·상태·성능",
    "DR improvement suggestions": "재해복구 개선 제안",
    "Hardening compliance analysis with framework mapping and recommendations": "기준 매핑과 권장 사항을 포함한 보안 강화 분석",
    "Score breakdown by framework category": "기준 분류별 점수",
    "Detailed results per connection": "연결별 상세 결과",
    "Checks grouped by framework category": "기준 분류별 점검 항목",
    "Remediation recommendations": "조치 권장 사항",
    "Backup job results per VM: status, duration, size and transferred data": "VM별 백업 결과: 상태·시간·크기·전송량",
    "Per-VM backup status, duration, size and transferred data": "VM별 백업 상태·시간·크기·전송량",
    "Objective, availability, coverage and budget per policy": "정책별 목표·가용성·적용 범위·허용 시간",
    "Guests under the objective of each policy": "정책 목표에 못 미친 게스트",
    "Down time of the covered guests during the period": "기간 중 대상 게스트의 중단 시간",
    "Declared maintenance windows of the period": "기간 중 등록된 유지보수 시간",
    "Per-vDC ownership, cluster, pool, nodes and primary storage": "vDC별 소유자·클러스터·풀·노드·주 스토리지",
    "vCPU/RAM/storage/VM allocation and current consumption per vDC": "vDC별 vCPU·RAM·스토리지·VM 할당과 사용량",
    "Tenant SDN VNets, VXLAN tags and firewall flag": "테넌트 SDN VNet·VXLAN 태그·방화벽 설정",
    "Subnets per VNet: CIDR, gateway, DHCP range and addressable host count": "VNet별 서브넷: CIDR·게이트웨이·DHCP 범위·주소 수",
    "PBS datastore + namespace bindings per vDC": "vDC별 PBS 데이터스토어·네임스페이스 연결",
    "Availability of the guests covered by each SLA policy: objective, measured availability, coverage, downtime budget, incidents and maintenance windows": "SLA 정책별 게스트 가용성: 목표, 측정 가용성, 적용 범위, 허용 중단 시간, 장애, 유지보수 시간",
    "Cross-tenant view of every Virtual Data Center: tenant ownership, quota vs usage, network, IPAM and backup bindings": "전체 가상 데이터센터 현황: 테넌트 소유, 할당량과 사용량, 네트워크, IPAM, 백업 연결",
    # 권한
    "View infrastructure connections and overview": "인프라 연결과 개요 조회",
    "Add, edit and remove infrastructure connections": "인프라 연결 추가·수정·제거",
    "View node details and metrics": "노드 상세와 지표 조회",
    "View virtual machines list and details": "가상 머신 목록과 상세 조회",
    "Start virtual machines": "가상 머신 시작",
    "Stop virtual machines": "가상 머신 중지",
    "Migrate virtual machines between nodes": "노드 간 가상 머신 이동",
    "Create and manage VM snapshots": "VM 스냅샷 생성·관리",
    "Access VM console (noVNC / xterm)": "VM 콘솔 접속 (noVNC / xterm)",
    "View storage pools and usage": "스토리지 풀과 사용량 조회",
    "Create and configure storage pools": "스토리지 풀 생성·설정",
    "Manage Ceph cluster and replication": "Ceph 클러스터와 복제 관리",
    "View backup jobs and history": "백업 작업과 이력 조회",
    "Create backup jobs": "백업 작업 생성",
    "Restore from backups": "백업에서 복원",
    "Manage PBS connections and settings": "PBS 연결과 설정 관리",
    "Create and run automation playbooks": "자동화 플레이북 생성·실행",
    "Manage scheduled tasks": "예약 작업 관리",
    "Configure Dynamic Resource Scheduling": "동적 자원 배치(DRS) 설정",
    "View audit logs": "감사 로그 조회",
    "Run compliance scans and view reports": "준수 점검 실행과 보고서 조회",
    "View CVE scanning results": "CVE 점검 결과 조회",
    "Manage general application settings": "일반 설정 관리",
    "Manage users and roles": "사용자와 역할 관리",
    "Configure white-label branding": "화이트 라벨 설정",
    "Configure SSO, LDAP and OIDC providers": "SSO·LDAP·OIDC 설정",
    "Configure notification channels and templates": "알림 채널과 템플릿 설정",
    # 기타
    "Security policy for production clusters": "운영 클러스터 보안 정책",
    "Provider shared infrastructure": "공용 인프라",
    "Main backup store": "주 백업 저장소",
    "Replica store": "복제 저장소",
    "Daily backup - all VMs": "일일 백업 - 전체 VM",
    "Weekly backup - critical VMs": "주간 백업 - 중요 VM",
    "Homogenization: reduce load from ${params.from}% to ${params.to}%": "부하 균형: ${params.from}%에서 ${params.to}%로 낮춤",
    "Failover plan for critical production VMs (web, db, api, cache)": "중요 운영 VM(웹·DB·API·캐시) 전환 계획",
}
_DESC_RE = re.compile(r"\b(comment|description|desc|notes?|reason|summary)(\s*:\s*)(['\"`])((?:\\.|(?!\3).)*?)\3")
_seen_desc = set()


def _ko_desc(m):
    ko = DEMO_DESC.get(m.group(4))
    if ko is None:
        return m.group(0)
    _seen_desc.add(m.group(4))
    return f"{m.group(1)}{m.group(2)}{m.group(3)}{ko}{m.group(3)}"


for p in sorted((SRC / "lib/demo").rglob("*.ts")):
    if ".test." in p.name:
        continue
    s0 = read(p)
    s = _DESC_RE.sub(_ko_desc, s0)
    if s != s0:
        write(p, s)
        print(f"  ~  frontend/src/{p.relative_to(SRC).as_posix()} (설명 한국어)")
print(f"  설명 한국어: 표 {len(DEMO_DESC)}개 중 {len(_seen_desc)}개 적용")

# 4) 데이터센터 위치를 한국으로 — 지도(vDC·데이터센터)가 좌표로 그려짐 (원래: 파리·프랑크푸르트)

DC_KR = {
    "demo-dc-paris": {"latitude": 37.5665, "longitude": 126.9780, "country": "KR", "co2CountryPreset": "korea_ets", "pue": 1.6},  # 서울
    "demo-dc-frankfurt": {"latitude": 36.3504, "longitude": 127.3845, "country": "KR", "co2CountryPreset": "korea_ets", "pue": 1.4},  # 대전
}


# 클러스터(연결)의 위치 — 홈의 지도 위젯 · 토폴로지 지도 · 관제 화면
CONN_KR = {
    "demo-pve-cluster-001": {"latitude": 37.5665, "longitude": 126.9780, "locationLabel": "서울"},
    "demo-pve-dr-001": {"latitude": 36.3504, "longitude": 127.3845, "locationLabel": "대전"},
}


def _korea(o):
    if isinstance(o, dict):
        if o.get("id") in CONN_KR and "latitude" in o:
            o.update(CONN_KR[o["id"]])
        if o.get("id") in DC_KR:
            o.update(DC_KR[o["id"]])
            o["co2Factor"] = 0.4173  # 국가 전력 배출계수 (kgCO2eq/kWh, 2023년도·2025-12 공표 — 제품 koreaGrid.ts 와 같게)
            if "overheadPerNodeW" in o:
                o["overheadPerNodeW"] = 150  # 서버당 기본 전력 (제품 기본값과 같게)
        if o.get("currency") == "EUR":
            o["currency"] = "KRW"
            if isinstance(o.get("electricityPrice"), (int, float)) and o["electricityPrice"] < 10:
                o["electricityPrice"] = 180  # 원/kWh (산업용 평균 수준, 제품 기본값과 같게)
        for v in o.values():
            _korea(v)
    elif isinstance(o, list):
        for v in o:
            _korea(v)


mock_p = SRC / "lib/demo/mock-data.json"
mock = json.loads(read(mock_p))
before = json.dumps(mock, ensure_ascii=False, sort_keys=True)
_korea(mock)
if json.dumps(mock, ensure_ascii=False, sort_keys=True) != before:
    write(mock_p, json.dumps(mock, ensure_ascii=False, indent=2) + chr(10))
    print("  ~  frontend/src/lib/demo/mock-data.json (데이터센터 위치: 서울·대전)")

# 5) 지도(토폴로지·vDC): 브이월드의 확대 단계 보정은 이제 제품(lib/map/basemap.ts 의 nativeZoom)에 있음

# 5-1) 비밀값: 데모에는 .env 가 없는데 화면을 그릴 때 NEXTAUTH_SECRET 을 찾음 (없으면 모든 화면이 500)
#      → 컨테이너가 켜질 때마다 임의의 값을 새로 만듦 (이미지에 고정값을 넣지 않음, 이미 있으면 그대로)
ENTRY = FE / "docker-entrypoint.sh"
ENTRY_OLD = '  echo "[entrypoint] DEMO_MODE=true, skipping Prisma migrations and seed"\n'
ENTRY_MARK = "# MOAVI 데모: 임시 비밀값"
ENTRY_NEW = ENTRY_OLD + f"""  {ENTRY_MARK}
  for demo_var in NEXTAUTH_SECRET APP_SECRET; do
    eval demo_val=\\"\\$$demo_var\\"
    [ -n "$demo_val" ] || export "$demo_var=$(node -p 'require("crypto").randomBytes(48).toString("hex")')"
  done
"""
t = read(ENTRY)
if ENTRY_MARK not in t:
    if t.count(ENTRY_OLD) != 1:
        sys.exit("::error::apply-demo: docker-entrypoint.sh 의 DEMO_MODE 자리를 찾지 못함 — 데모 화면이 모두 500 이 됨")
    write(ENTRY, t.replace(ENTRY_OLD, ENTRY_NEW))
    print("  ~  frontend/docker-entrypoint.sh (데모 임시 비밀값)")

# 6) 보고서 견본 (moavi/demo/samples → public/demo-reports) — 데모의 보고서 만들기가 이 파일을 내려줌 (moaviDemo.ts reports)
samples = KIT / "samples"
if samples.is_dir():
    dst = FE / "public" / "demo-reports"
    dst.mkdir(parents=True, exist_ok=True)
    count = 0
    for f in samples.iterdir():
        if f.is_file() and f.suffix in (".html", ".pdf", ".hwpx", ".docx", ".xlsx"):
            shutil.copyfile(f, dst / f.name)
            count += 1
    print(f"  +  frontend/public/demo-reports (보고서 견본 {count}개)")
else:
    print("::warning::apply-demo: moavi/demo/samples 가 없음 — 데모 보고서 만들기는 안내 문구로 답함")

# 확인: 데모 자료가 JSON 으로 읽히는지, 연결이 들어갔는지
json.loads(read(SRC / "lib/demo/mock-data.json"))
if "moaviDemoResponse(req, cleanPath, method)" not in read(api) or "moaviDemoDashboardAlerts()" not in read(api):
    fail("MOAVI 가짜 응답 연결 실패")
print("데모 준비 완료")
