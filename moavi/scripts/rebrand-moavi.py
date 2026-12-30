#!/usr/bin/env python3
"""
MOAVI 리브랜딩 스크립트 (ProxCenter frontend -> MOAVI)

저장소 루트에서 실행:
    python3 moavi/scripts/rebrand-moavi.py

- 여러 번 실행해도 결과가 같습니다(idempotent). upstream 머지 후 다시 실행하면 됩니다.
- 화면(frontend)은 ProxCenter 포크이므로 LICENSE 는 AGPL-3.0 원문(moavi/legal/LICENSE) 그대로 두고, package.json 라이선스도 AGPL 로 표기합니다.
  EULA.md 는 매커스가 자체 개발한 엔진·라이선스 키에만 적용됩니다. NOTICE.md 에 출처(Based on ProxCenter)와 오픈소스 고지를 둡니다.
  THIRD_PARTY_LICENSES 와 vendor 소스는 유지합니다.
- 라이선스 판정은 MOAVI 엔진(engine/, 프론트가 upstream 그대로 ORCHESTRATOR_URL·ORCHESTRATOR_API_KEY 로 연결)이 합니다.
  프론트의 기능 게이팅은 upstream 방식(라이선스 상태의 edition·features)을 따르고, MOAVI 가 고치는 곳은
  스탠다드 판 기능 목록(EDITION_FEATURES.standard), 'Enterprise 판' 대신 '그 기능' 확인, 엔진이 주는 무료 기능 표시(moavi_engine) 뿐입니다.
  (프론트 안의 '로컬 엔진'·로컬 라이선스 판정은 없앴습니다)
"""
import re
import shutil
import sys
from datetime import date
from pathlib import Path

ROOT = Path.cwd()
FE = ROOT / "frontend"
KIT = Path(__file__).resolve().parent.parent  # moavi/
ASSETS = KIT / "assets"

if not (FE / "package.json").exists():
    sys.exit("저장소 루트(frontend/ 폴더가 있는 곳)에서 실행하세요.")

changed = []

# upstream 기반 버전 (패턴이 버전마다 다른 곳에서 고름) — 예: (1, 4, 13)
UP = tuple(int(x) for x in re.search(r'"version":\s*"(\d+)\.(\d+)\.(\d+)', (FE / "package.json").read_text(encoding="utf-8")).groups())

# 문구 줄이기(맨 끝 9번, moavi/i18n/ko-short.json)는 upstream 문구만 — MOAVI 가 이 스크립트에서 넣는 문구(원문이 이 파일에 있음)는 제외
#   이 스크립트의 패치들이 그 문구 자체를 '이미 넣었는지' 표시로 쓰므로, 줄이면 다음 실행에 같은 항목을 또 넣음 (2026-11-03 위젯 설명 중복)
#   → 예전에 줄여 커밋된 MOAVI 문구는 여기서(패치보다 먼저) 원문으로 되돌림. MOAVI 문구를 줄이려면 이 스크립트의 원문을 직접 고침
import json as _json
_SELF_SRC = Path(__file__).read_text(encoding="utf-8")
_SHORT = KIT / "i18n" / "ko-short.json"
_SHORT_DATA = _json.loads(_SHORT.read_text(encoding="utf-8")) if _SHORT.exists() else {}
_MOAVI_OWN = {k for k, e in _SHORT_DATA.items() if e[0] in _SELF_SRC}
if _MOAVI_OWN:
    _ko0 = FE / "src/messages/ko.json"
    _t0 = _t = _ko0.read_text(encoding="utf-8")
    for _k in _MOAVI_OWN:
        _e = _SHORT_DATA[_k]
        _leaf = _json.dumps(_k.rsplit(".", 1)[-1], ensure_ascii=False)
        for _s in _e[1:]:
            _t = _t.replace(f"{_leaf}: {_json.dumps(_s, ensure_ascii=False)}", f"{_leaf}: {_json.dumps(_e[0], ensure_ascii=False)}")
    if _t != _t0:
        _ko0.write_text(_t, encoding="utf-8")


# upstream 이 JS → TS 로 바꾼 파일(v1.4.13~)도 같은 패치가 맞게: 없으면 확장자만 바꿔 찾음 (.js↔.ts, .jsx↔.tsx)
_EXT_ALT = {".js": (".ts", ".tsx"), ".jsx": (".tsx", ".ts"), ".ts": (".js",), ".tsx": (".jsx",)}


def fe_path(path: Path) -> Path:
    if path.exists():
        return path
    for ext in _EXT_ALT.get(path.suffix, ()):
        alt = path.with_suffix(ext)
        if alt.exists():
            return alt
    return path


def sub_file(path: Path, pattern: str, repl: str, count: int = 0, flags: int = 0):
    path = fe_path(path)
    text = path.read_text(encoding="utf-8")
    new = re.sub(pattern, repl, text, count=count, flags=flags)
    if new != text:
        path.write_text(new, encoding="utf-8")
        changed.append(str(path.relative_to(ROOT)))


def copy(src: Path, dst: Path):
    if not dst.exists() or dst.read_bytes() != src.read_bytes():
        shutil.copyfile(src, dst)
        changed.append(str(dst.relative_to(ROOT)))


# 1) 제품명
sub_file(FE / "src/configs/themeConfig.js", r"templateName:\s*'ProxCenter'", "templateName: 'MOAVI'")
sub_file(FE / "src/app/layout.jsx", r"title:\s*'PROXCENTER'", "title: 'MOAVI'")

# 2) 파비콘 / 앱 아이콘
copy(ASSETS / "favicon.ico", FE / "src/app/favicon.ico")
copy(ASSETS / "favicon.svg", FE / "src/app/icon.svg")

# 3) 화면 곳곳에서 참조하는 로고 파일은 경로를 유지한 채 내용만 교체
img = FE / "public/images"
copy(ASSETS / "moavi-symbol.svg", img / "proxcenter-logo.svg")        # 토폴로지 노드 등 작은 심볼
copy(ASSETS / "moavi-logo.svg", img / "proxcenter-logo-light.svg")    # 밝은 배경용
copy(ASSETS / "moavi-logo-white.svg", img / "proxcenter-logo-dark.svg")  # 어두운 배경용
copy(ASSETS / "moavi-symbol-512.png", img / "proxcenter.png")

# 3-1) 화면 글꼴 Pretendard (SIL OFL 1.1, orioncactus/pretendard v1.3.9 가변 글꼴)
#   원래 기본 글꼴 Inter 에는 한글이 없어 한글은 브라우저 기본(Windows 맑은 고딕)으로 대체 → 작은 글씨가 가늘고 흐리게,
#   영문(Inter)·한글(맑은 고딕) 굵기·높이도 들쭉날쭉. Pretendard 는 Inter 기반 한글 UI 글꼴이라 영문 모양은 그대로
#   이미지(public/images/fonts)에 포함 — 격리망에서도 같게. images/ 는 로그인 전에도 열리는 경로
fonts_dir = img / "fonts"
fonts_dir.mkdir(parents=True, exist_ok=True)
copy(ASSETS / "fonts/PretendardVariable.woff2", fonts_dir / "PretendardVariable.woff2")
copy(ASSETS / "fonts/Pretendard-LICENSE.txt", fonts_dir / "Pretendard-LICENSE.txt")
# 3-1b) 화면 글꼴 1순위 페이퍼로지(Paperlogy, SIL OFL 1.1, Copyright (c) 2024 PT&) — MOAVI Desk 콘솔과 같은 글꼴로 제품 모양 통일
#   굵기 5종(400·500·600·700·800) 정적 woff2, 없는 굵기·글자는 Pretendard 로 대체
for _w in ("4Regular", "5Medium", "6SemiBold", "7Bold", "8ExtraBold"):
    copy(ASSETS / f"fonts/Paperlogy-{_w}.woff2", fonts_dir / f"Paperlogy-{_w}.woff2")
copy(ASSETS / "fonts/Paperlogy-LICENSE.txt", fonts_dir / "Paperlogy-LICENSE.txt")
# CSS·테마 연결은 patch() 정의 뒤 '기본 테마' 절에서

# 4) 사이드바 로고 아이콘(LogoIcon 컴포넌트) 교체
LOGO_ICON = """export const LogoIcon = ({ size = 24 }) => (
  // MOAVI symbol (MAKUS SYSTEMS)
  <svg width={size} height={size} viewBox='0 0 64 64' fill='none' xmlns='http://www.w3.org/2000/svg'>
    <defs>
      <linearGradient id='moaviLogoGrad' x1='0' y1='0' x2='1' y2='1'>
        <stop offset='0' stopColor='#0A2A66' />
        <stop offset='1' stopColor='#1668E3' />
      </linearGradient>
    </defs>
    <rect width='64' height='64' rx='15' fill='url(#moaviLogoGrad)' />
    <path d='M16 46 V20 L32 37 L48 20 V46' fill='none' stroke='#FFFFFF' strokeWidth='7' strokeLinecap='round' strokeLinejoin='round' />
    <circle cx='16' cy='20' r='3.8' fill='#2FD4C4' />
    <circle cx='48' cy='20' r='3.8' fill='#2FD4C4' />
    <circle cx='32' cy='37' r='7.4' fill='#FFFFFF' />
    <circle cx='32' cy='37' r='5.6' fill='#2FD4C4' />
  </svg>
)
"""
logo = fe_path(FE / "src/components/layout/shared/Logo.jsx")   # v1.5.1~ Logo.tsx
text = logo.read_text(encoding="utf-8")
if "MOAVI symbol" not in text:
    new, n = re.subn(r"(// Logo SVG ProxCenter[^\n]*\n)?export const LogoIcon = .*?\n}\n(?=\nconst Logo = )",
                     LOGO_ICON, text, count=1, flags=re.S)
    if n != 1:
        sys.exit("Logo.jsx 구조가 바뀌었습니다. LogoIcon을 수동으로 교체하세요.")
    logo.write_text(new, encoding="utf-8")
    changed.append(str(logo.relative_to(ROOT)))
# 원래 호출(<LogoIcon size accentColor>)과 타입이 맞게 accentColor 도 받음 — v1.4.13 의 TypeScript 화면(AIChatWidget)이 넘김
sub_file(logo, r"export const LogoIcon = \(\{ size = 24 \}\) => \(",
         "// MOAVI: accentColor 는 원래 호출과 맞추려고 받기만 함 (MOAVI 로고는 고정 색)\n"
         "export const LogoIcon = ({ size = 24, accentColor = '' }) => (", count=1)

# 5) 화면 문구: 독립된 단어 ProxCenter / PROXCENTER → MOAVI
#    - 식별자(ProxCenterTasks…), 환경변수(PROXCENTER_…), 소문자 경로/계정(proxcenter@pve)은 유지
#    - 주석 줄과 테스트 파일은 건드리지 않음 (upstream 머지 충돌 최소화)
WORD = re.compile(r"(?<![A-Za-z0-9_])(?:ProxCenter|PROXCENTER)(?![A-Za-z0-9_])")
COMMENT = re.compile(r"^\s*(//|/\*|\*|\{/\*|#)")
TEXT_EXT = {".js", ".jsx", ".ts", ".tsx", ".mjs", ".json", ".html", ".yml"}


# 출처를 적은 문구 — ProxCenter 가 만들어 배포하는 것(virt-v2v 빌드)이라 이름을 바꾸지 않음
ORIGIN_KEEP = ('"virtV2vBackportOffer"',)


def is_test(p: Path) -> bool:
    return "__tests__" in p.parts or ".test." in p.name or ".spec." in p.name


def rebrand_text(path: Path):
    lines = path.read_text(encoding="utf-8").splitlines(keepends=True)
    new = [ln if COMMENT.match(ln) or any(k in ln for k in ORIGIN_KEEP) else WORD.sub("MOAVI", ln) for ln in lines]
    if new != lines:
        path.write_text("".join(new), encoding="utf-8")
        changed.append(str(path.relative_to(ROOT)))


OVERLAY = KIT / "overlay"
# upstream 이 같은 주소에 자체 화면을 갖게 된 버전부터는 MOAVI 화면을 덮어쓰지 않음
#   GPU 관리: v1.5.0~ upstream GPU 페이지(부하·이력·알림·vGPU 프로필·워크로드·vDC 할당, 라이선스 gpu_management) 사용
OVERLAY_SKIP = {"src/app/(dashboard)/infrastructure/gpu/page.tsx"} if UP >= (1, 5, 0) else set()


def from_overlay(p: Path) -> bool:
    # overlay 가 6-1) 에서 덮어쓰는 파일은 치환하지 않음 (치환 → 복사로 되돌림이 매번 '변경'으로 잡힘)
    rel = p.relative_to(FE).as_posix()
    return rel not in OVERLAY_SKIP and (OVERLAY / rel).is_file()


targets = [p for base in ("src", "public/integrations", "public/openapi", "public/spice")
           for p in (FE / base).rglob("*") if p.is_file() and p.suffix in TEXT_EXT and not is_test(p) and not from_overlay(p)]
targets.append(FE / "start.js")  # 컨테이너 시작 배너
for p in sorted(targets):
    if p.exists():
        rebrand_text(p)

# 6) 라이선스: 화면은 AGPL-3.0 (ProxCenter 포크), 엔진은 매커스 상용 (engine/LICENSE — 이 스크립트 대상 아님)
#    - LICENSE → moavi/legal/LICENSE (원저작자 AdminSysPro·매커스 저작권 표시 + AGPL-3.0 원문), EULA.md → 엔진·라이선스 키에만 적용되는 사용권 계약
#    - NOTICE.md → 출처(Based on ProxCenter)·저작권·소스 위치 + 오픈소스 구성요소 고지 (구 NOTICE-MOAVI.md 는 삭제)
#    - package.json(·lock) 의 license → AGPL-3.0-or-later
#    - 오픈소스 라이브러리 고지(THIRD_PARTY_LICENSES.txt)와 vendor 소스는 각 라이선스 조건이라 유지
LEGAL = KIT / "legal"
copy(LEGAL / "LICENSE", ROOT / "LICENSE")
copy(LEGAL / "EULA.md", ROOT / "EULA.md")
old_notice = ROOT / "NOTICE-MOAVI.md"
if old_notice.exists():
    old_notice.unlink()
    changed.append(str(old_notice.relative_to(ROOT)) + " (삭제)")
notice = ROOT / "NOTICE.md"
body = """# 오픈소스 고지 (Open Source Notices)

## MOAVI 화면 — Based on ProxCenter

MOAVI 화면(moavi-frontend)은 오픈소스 ProxCenter(https://github.com/adminsyspro/proxcenter-ui, AGPL-3.0)를 포크해
(주)매커스시스템즈 MAKUS SYSTEMS Co., Ltd. 가 수정한 것으로, **GNU Affero General Public License v3.0 이상(AGPL-3.0-or-later)** 을 따릅니다 — [LICENSE](LICENSE).

- ProxCenter 에서 온 부분: Copyright (C) 2026 AdminSysPro (ProxCenter Community Edition, https://github.com/adminsyspro/proxcenter-ui) — 원본의 저작권 표시와 라이선스를 그대로 유지합니다
- 수정·추가한 부분(한국어화, MOAVI 화면 등): Copyright (c) 2026 (주)매커스시스템즈 — 변경 내용은 moavi/docs/about-moavi.md
- 소스: https://github.com/dskim1979/moavi-ui

MOAVI 엔진(moavi-engine)은 매커스가 자체 개발한 별도 프로그램으로, 상용 라이선스와 [EULA.md](EULA.md) 를 따릅니다.

## 오픈소스 구성요소

MOAVI 에는 아래 오픈소스 구성요소가 포함되어 있으며, 각 구성요소에는 해당 라이선스가 적용됩니다.

| 구성요소 | 라이선스 | 비고 |
|---|---|---|
| spice-html5 | LGPL-3.0 | 수정하지 않은 전체 소스를 `frontend/vendor/spice-html5/` 에 포함, 호환 빌드로 교체 가능 |
| noVNC | MPL-2.0 | |
| xterm.js | MIT | |
| libvips (화면 서버의 이미지 처리, `@img/sharp-libvips-*`) | LGPL-3.0-or-later | sharp 가 불러 쓰는 별도 공유 라이브러리, 수정하지 않음. 소스와 함께 묶인 라이브러리 목록: https://github.com/lovell/sharp-libvips |
| Leaflet (타일 지도) | BSD-2-Clause | |
| 그 밖의 npm 라이브러리 | 각 패키지 라이선스 (MIT·Apache-2.0·BSD 등) | `frontend/package-lock.json` 참조, 라이선스 원문은 화면 이미지의 `/app/node_modules/<패키지>/` |
| 나눔고딕·나눔명조 (PDF 보고서 글꼴) | SIL Open Font License 1.1 | PDF 변환 이미지(moavi-weasyprint)에 포함 |
| Pretendard (화면 글꼴) | SIL Open Font License 1.1 | `frontend/public/images/fonts/` — 라이선스 전문 동봉 |
| 페이퍼로지 Paperlogy (화면 글꼴) | SIL Open Font License 1.1 | `frontend/public/images/fonts/` — 라이선스 전문 동봉 (Copyright (c) 2024 PT&, Paperlogy 는 이주임의 상표) |
| 지도 자료 (MOAVI 지도) | 원자료 Natural Earth: 공개 자료(제한 없음), 변환본 world-atlas: ISC | `lib/moavi/map/land/` — 만드는 법은 `moavi/scripts/build-map-data.mjs` |
| Pure Storage Fusion MCP Server | Apache-2.0 | 선택 구성요소 moavi-fusion-mcp 이미지 — 원본 소스를 수정 없이 빌드, LICENSE·NOTICE 는 이미지의 /licenses/fusion-mcp-server/ |

상세 고지는 제품에 포함된 [THIRD_PARTY_LICENSES.txt](frontend/public/THIRD_PARTY_LICENSES.txt) 에 있습니다.
오픈소스 구성요소의 소스 요청: support@makussystems.co.kr
"""
if not notice.exists() or notice.read_text(encoding="utf-8") != body:
    notice.write_text(body, encoding="utf-8")
    changed.append(str(notice.relative_to(ROOT)))
# 라이선스 원문과 고지를 화면 이미지에도 넣음 (public/ 은 그대로 이미지에 들어감) — 제품 정보 창에서 열림
licenses_dir = FE / "public/licenses"
licenses_dir.mkdir(parents=True, exist_ok=True)
copy(LEGAL / "LICENSE", licenses_dir / "LICENSE.txt")
copy(notice, licenses_dir / "NOTICE.txt")
copy(FE / "vendor/spice-html5/COPYING", licenses_dir / "GPL-3.0.txt")
copy(LEGAL / "LGPL-3.0.txt", licenses_dir / "LGPL-3.0.txt")
sub_file(FE / "public/THIRD_PARTY_LICENSES.txt", r"^ProxCenter bundles", "MOAVI bundles", flags=re.M)
for pj in ("package.json", "package-lock.json"):
    # 화면은 AGPL 포크 — 처음 나오는 license 값(패키지 자신)만
    sub_file(FE / pj, r'"license": "Commercial"', '"license": "AGPL-3.0-or-later"', count=1)

# 6-1) 초기 설정 화면: 작은 공용 Logo(24px) 대신 MOAVI 전체 로고를 크게
# OVERLAY·OVERLAY_SKIP 은 5) 화면 문구 절 앞에서 정의
for src in OVERLAY.rglob("*"):
    if src.is_file() and src.relative_to(OVERLAY).as_posix() not in OVERLAY_SKIP:
        dst = FE / src.relative_to(OVERLAY)
        dst.parent.mkdir(parents=True, exist_ok=True)
        copy(src, dst)

setup = fe_path(FE / "src/app/(blank-layout-pages)/setup/page.jsx")   # v1.5.1~ .tsx
text = setup.read_text(encoding="utf-8")
if "MoaviWordmark" not in text:
    new = text.replace("import Logo from '@components/layout/shared/Logo'\n",
                       "import MoaviWordmark from '@components/moavi/MoaviWordmark'\n", 1)
    new = new.replace("<Logo />", "<MoaviWordmark height={56} />", 1)
    if "<MoaviWordmark" not in new or "import MoaviWordmark" not in new:
        sys.exit("setup/page.jsx 구조가 바뀌었습니다. <Logo />를 <MoaviWordmark />로 수동 교체하세요.")
    setup.write_text(new, encoding="utf-8")
    changed.append(str(setup.relative_to(ROOT)))

# 6-2) 로그인 화면·브랜드 색
#   패턴이 사라지면(upstream 변경) 경고만 내고 계속 진행 — 경고가 보이면 해당 부분을 확인하세요.
def patch(path: Path, pairs, flags=0):
    path = fe_path(path)
    if not path.exists():  # upstream 이 파일을 옮기거나 지움 → 경고 (sync-upstream.sh 가 커밋하지 않고 멈춤)
        print(f"::warning::{path.relative_to(ROOT)}: 파일이 없음 (upstream 에서 옮기거나 지움)")
        return
    text = path.read_text(encoding="utf-8")
    new = text
    for pattern, repl, done_marker in pairs:
        if done_marker and done_marker in new:
            continue
        new2, n = re.subn(pattern, repl, new, count=1, flags=flags)
        if n == 0:
            print(f"::warning::{path.relative_to(ROOT)}: 패턴을 찾지 못함 → {pattern[:60]}")
        new = new2
    if new != text:
        path.write_text(new, encoding="utf-8")
        changed.append(str(path.relative_to(ROOT)))


# 네트워크 보안 — 조회 실패를 빈 결과와 구분하고 좁은 화면에서 도구 줄바꿈
patch(FE / "src/app/(dashboard)/automation/network/components/microseg/HistoryPanel.tsx", [(re.escape(old), new, new) for old, new in [
    ('const empty = !loading && rows.length === 0', "const unread = (kind !== 'runs' && !!revisions.error) || (kind !== 'revisions' && Object.keys(runReads.errors).length > 0)\n  const empty = !loading && !unread && rows.length === 0"),
    ('revisions.error && !revisions.data && <MicrosegErrorAlert', 'revisions.error && <MicrosegErrorAlert'),
    ('!!runs.error && !runs.data && <MicrosegErrorAlert', '!!runs.error && <MicrosegErrorAlert'),
    ("data-testid='history-footer' sx={{ display: 'flex',", "data-testid='history-footer' sx={{ display: 'flex', flexWrap: 'wrap',"),
    ('sx={{ flex: 1, minWidth: 0 }} noWrap>\n              {((revisions', "sx={{ flex: '1 1 auto', minWidth: 0, maxWidth: '100%' }}>\n              {((revisions"),
]])

# 아래 세 화면의 초기 패치는 새 패널에서 대체한 도구 모음과 빈 상태를 포함한다.
# 처음 가져올 때만 이 순서를 거쳐야 재실행 시 이미 사라진 패턴을 찾지 않는다.
def network_before_panels(path, pairs):
    view = fe_path(path)
    if view.is_file() and "from '@/components/moavi/enterprise/network/NetPanels'" in view.read_text(encoding="utf-8"):
        return
    patch(path, pairs)


network_before_panels(FE / "src/app/(dashboard)/automation/network/components/microseg/DriftsPanel.tsx", [(re.escape(old), new, new) for old, new in [
    ('gap: 1, minHeight: 36, mb: 1', "gap: 1, minHeight: 40, flexWrap: 'wrap', mb: 1"),
    ("noWrap variant='body2' color='text.secondary' sx={{ flex: 1, minWidth: 0 }}>{asOf}", "variant='body2' color='text.secondary' sx={{ flex: '1 1 200px', minWidth: 0 }}>{asOf}"),
    ('!waiting && visible.length === 0', '!waiting && !error && visible.length === 0'),
    ("data-testid='drift-bulk' sx={{ display: 'flex',", "data-testid='drift-bulk' sx={{ display: 'flex', flexWrap: 'wrap',"),
    ("sx={{ flex: 1, minWidth: 0 }} noWrap>{t('bulkSelected'", "sx={{ flex: '1 1 auto' }}>{t('bulkSelected'"),
]])

network_before_panels(FE / "src/app/(dashboard)/automation/network/components/microseg/ObservationPanel.tsx", [(re.escape(old), new, new) for old, new in [
    ('One row: the legend, the bulk actions of a selection, the pager.', 'Allow the legend, bulk actions and pager to wrap on narrow screens.'),
    ('gap: 2, minHeight: 40 }}>\n        <ObservationLegend', "gap: 2, minHeight: 40, flexWrap: 'wrap' }}>\n        <ObservationLegend"),
    ('          {rows.length === 0 ? (', '          {rows.length === 0 ? error ? null : ('),
]])

patch(FE / "src/app/(dashboard)/automation/network/components/microseg/ObservationActions.tsx", [(re.escape(old), new, new) for old, new in [
    ("gap: 0.75, minWidth: 0, px: 1, py: 0.5, borderRadius: 1, bgcolor: 'action.selected'", "gap: 0.75, flexWrap: 'wrap', minWidth: 0, px: 1, py: 0.5, borderRadius: 1, bgcolor: 'action.selected'"),
]])

patch(FE / "src/app/(dashboard)/automation/network/components/microseg/DriftsPanel.test.tsx", [(re.escape(old), new, new) for old, new in [
    ("findByText('No drift: Proxmox matches the policy.')", 'findByText(/^No drift: the cluster firewall is on[.]/)'),
    ("queryByText('No drift: Proxmox matches the policy.')", 'queryByText(/^No drift: the cluster firewall is on[.]/)'),
]])

# 네트워크 보안 — VM 흐름 지도에서 빈 결과에도 필터를 유지하고 긴 경로를 줄바꿈
patch(FE / "src/app/(dashboard)/automation/network/components/flows/SankeyChart.tsx", [(re.escape(old), new, new) for old, new in [
    ('if (pairs.length === 0 || (!layout && !q))', 'if (pairs.length === 0 && !anomalyOnly && !q)'),
    ('!!anomalyKeys?.size && (', '(anomalyOnly || !!anomalyKeys?.size) && ('),
    ('data-testid="sankey-anomaly-only"', 'data-testid="sankey-anomaly-only"\n                  aria-pressed={anomalyOnly}'),
    ('aria-label="clear"', "aria-label={ko ? '검색어 지우기' : 'Clear search'}"),
    ('<Box sx={{ textAlign: \'center\', opacity: 0.5 }}>\n          <i className="ri-flow-chart" ', '<Box role="status" sx={{ textAlign: \'center\', color: \'text.secondary\' }}>\n          <i className="ri-flow-chart" '),
    ('<Box sx={{ textAlign: \'center\', opacity: 0.5 }}>\n                <i className="ri-search-line" ', '<Box role="status" sx={{ textAlign: \'center\', color: \'text.secondary\', overflowWrap: \'anywhere\' }}>\n                <i className="ri-search-line" '),
    ('<Typography variant="body2" sx={{ mt: 1 }}>{t(\'networkFlows.searchNoMatch\', { query })}</Typography>', '<Typography variant="body2" sx={{ mt: 1 }}>\n                  {!pairs.length ? t(\'networkFlows.waitingForData\')\n                    : sankeyData?.links.length ? (ko ? \'흐름 지도를 그리지 못했습니다.\' : \'Could not draw the flow map.\')\n                      : q ? t(\'networkFlows.searchNoMatch\', { query })\n                        : anomalyOnly ? (ko ? \'현재 표시할 이상 경로가 없습니다. 이상만 보기를 해제하면 전체 흐름을 볼 수 있습니다.\' : \'No anomalous paths to display. Turn off Anomalies only to see all flows.\')\n                          : t(\'networkFlows.noSearchMatch\')}\n                </Typography>'),
    ("ko ? '가장 큰 길'", "ko ? '통신량이 가장 많은 경로'"),
    ('<Typography noWrap sx={{ fontSize: 13, fontWeight: 700 }}>', "<Typography sx={{ fontSize: 13, fontWeight: 700, overflowWrap: 'anywhere' }}>"),
    ("<Typography noWrap sx={{ fontSize: 11, color: 'text.secondary' }}>{svcs", "<Typography sx={{ fontSize: 11, color: 'text.secondary', overflowWrap: 'anywhere' }}>{svcs"),
    ("<Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>\n                <Box sx={{ width: 10", "<Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0, flexWrap: 'wrap', overflowWrap: 'anywhere' }}>\n                <Box sx={{ width: 10"),
    ("justifyContent: 'center', gap: 1.5, p: 2, mb: 2,", "justifyContent: 'center', gap: 1.5, p: 2, mb: 2, flexWrap: 'wrap', overflowWrap: 'anywhere',"),
    ("ref={containerRef} sx={{ width: '100%', minWidth: 0, overflow: 'hidden'", "ref={containerRef} sx={{ width: '100%', minWidth: 0, overflowX: 'auto'"),
    ("style={{ display: 'block', maxWidth: '100%' }}", "style={{ display: 'block' }}"),
    ('const svgWidth = containerWidth || 900', 'const svgWidth = Math.max(400, containerWidth)'),
    ('                />\n              </Box>\n              <IconButton size="small" onClick={() => setDetail(null)}>', '                />\n              </Box>\n              <IconButton size="small" aria-label={t(\'common.close\')} onClick={() => setDetail(null)}>'),
    ('                <Typography variant="h6" fontSize={16}>{t(\'networkFlows.flowDetails\')}</Typography>\n              </Box>\n              <IconButton size="small" onClick={() => setDetail(null)}>', '                <Typography variant="h6" fontSize={16}>{t(\'networkFlows.flowDetails\')}</Typography>\n              </Box>\n              <IconButton size="small" aria-label={t(\'common.close\')} onClick={() => setDetail(null)}>'),
    ('  // Track container width (the container only mounts once data is loaded)\n  useEffect(() => {\n    if (!containerRef.current) return\n    const observer = new ResizeObserver(entries => {\n      for (const entry of entries) {\n        setContainerWidth(Math.max(400, Math.floor(entry.contentRect.width)))\n      }\n    })\n    observer.observe(containerRef.current)\n    return () => observer.disconnect()\n  }, [loading])\n\n  // SVG dimensions', '  // SVG dimensions (responsive)'),
    ('  if (loading) {', '  const hasLayout = !!layout\n  // Track container width (the container only mounts once data is loaded)\n  useEffect(() => {\n    if (!containerRef.current) return\n    const observer = new ResizeObserver(entries => {\n      for (const entry of entries) {\n        setContainerWidth(Math.max(400, Math.floor(entry.contentRect.width)))\n      }\n    })\n    observer.observe(containerRef.current)\n    return () => observer.disconnect()\n  }, [hasLayout])\n\n  if (loading) {'),
]])

# 네트워크 보안 — 그래프와 범례가 겹치지 않게 하고 선택한 단위에 맞는 영역 이름을 표시
_timeline_done = {
    "textAnchor={tickAnchor(i, buckets.length)}": "textAnchor={(overview || longRange)",
    "Math.max(4, Math.min(10, Math.floor(box.width / 110)))": "box.width / (dates || longRange",
    "const height = fill ? Math.max(base, size?.height ?? 0) : base": "const height = overview ?",
}
_timeline_path = FE / "src/app/(dashboard)/automation/network/components/TrafficTimeline.tsx"
_timeline_patched = _timeline_path.exists() and "import { OverviewTitle, OverviewTrend }" in _timeline_path.read_text(encoding="utf-8")
patch(_timeline_path, [(re.escape(old), new, _timeline_done.get(old, new) if _timeline_patched else new) for old, new in [
    ('  const n = Math.max(2, Math.min(slots, count - 1))', '  // 반올림해도 끝의 두 눈금이 최소 간격보다 가까워지지 않게 합니다.\n  const stride = Math.ceil((count - 1) / Math.max(1, slots))\n  const n = Math.floor((count - 1) / stride)'),
    ('textAnchor={tickAnchor(i, buckets.length)}', "textAnchor={longRange && i === 0 ? 'start' : tickAnchor(i, buckets.length)}"),
    ('Math.max(4, Math.min(10, Math.floor(box.width / 110)))', 'Math.max(1, Math.min(10, Math.floor(box.width / (longRange ? 135 : 95))))'),
    ('left: tipLeft, width: TIP_WIDTH, pointerEvents', "left: tipLeft, width: TIP_WIDTH, maxWidth: '100%', pointerEvents"),
    ("display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>\n            <i", "display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 0.75, minWidth: 0 }}>\n            <i"),
    ("variant='caption' noWrap sx={{ ml: 'auto', color: 'text.secondary', flexShrink: 0 }}>{span}", "variant='caption' sx={{ ml: 'auto', color: 'text.secondary' }}>{span}"),
    ('as one row of chips (dot and name), cut at the end of the row', 'as wrapping chips (dot and name)'),
    ("gap: 0.5, overflow: 'hidden', flexWrap: 'nowrap', minWidth: 0", "gap: 0.5, flexWrap: 'wrap', flexShrink: 0, minWidth: 0"),
    ('sx={{ flexShrink: 0, height: 22, fontSize: 11 }}', "sx={{ minHeight: 22, height: 'auto', fontSize: 11, '& .MuiChip-label': { whiteSpace: 'normal', overflowWrap: 'anywhere' } }}"),
    ('const height = fill ? Math.max(base, size?.height ?? 0) : base', 'const minimum = fill && compact && !tall ? TIMELINE_HEIGHT : base\n  const height = fill ? Math.max(minimum, size?.height ?? 0) : base'),
    ("flex: '1 1 0', minHeight: base, overflow: 'hidden'", "flex: '1 0 auto', flexBasis: minimum, minHeight: minimum"),
    ('gap: 0.75, minWidth: 0 }}>\n        {captionLine}', "gap: 0.75, minWidth: 0, ...(fill && { flex: '1 0 auto' }) }}>\n        {captionLine}"),
    ('  if (compact) {\n    // The groups', "  if (compact) {\n    const legend = unit === 'bytes' ? volume : phase === 'ready' ? timeline : null\n    const below = unit === 'events' ? mirror : null\n    // The groups"),
    ("{phase === 'ready' && (timeline.total > 0 || !!mirror?.total) && <LegendChips timeline={timeline} below={mirror} />}", '{legend && (legend.total > 0 || !!below?.total) && <LegendChips timeline={legend} below={below} />}'),
]])

# 네트워크 한눈에 보기에서만 그래프 비율과 눈금, 머리줄을 조정
# 기존 그라데이션과 축 여백 보정이 있는 파일도 같은 화면으로 인식한다.
_overview_done = {
    "import { useState } from 'react'": "import { OverviewTitle, OverviewTrend }",
    "  const left = unit === 'bytes' ? LEFT_BYTES : LEFT": "const left = overview ?",
}
patch(_timeline_path, [(re.escape(old), new, "textAnchor={(overview || longRange)" if "boardClock(buckets" in new else _overview_done.get(old, new)) for old, new in [
    ("import { useState } from 'react'", "import { useContext, useState } from 'react'\nimport { OverviewTitle, OverviewTrend } from '@/components/moavi/enterprise/network/OverviewTrend'\nimport { useDashboardClock } from '@/components/moavi/enterprise/DashboardParts'"),
    ("  const left = unit === 'bytes' ? LEFT_BYTES : LEFT", "  const overview = useContext(OverviewTitle)\n  const boardClock = useDashboardClock()\n  const first = buckets[0]?.start\n  const last = buckets[buckets.length - 1]?.start\n  const dates = overview && new Date(first).toDateString() !== new Date(last).toDateString()\n  const left = overview ? (unit === 'bytes' ? 81 : 52) : unit === 'bytes' ? LEFT_BYTES : LEFT"),
    ('width - left - RIGHT), top: TOP, height: height - TOP - BOTTOM', 'width - left - (overview ? 20 : RIGHT)), top: TOP, height: height - TOP - (overview ? 30 : BOTTOM)'),
    ('box.width / (longRange ? 135 : 95)', 'box.width / (dates || longRange ? 135 : 95)'),
    ("y={height - 4} textAnchor={longRange && i === 0 ? 'start' : tickAnchor(i, buckets.length)} fontSize={10} fill={theme.palette.text.secondary}>{clock(buckets[i].start)}", "y={height - (overview ? 8 : 4)} textAnchor={(overview || longRange) && i === 0 ? 'start' : tickAnchor(i, buckets.length)} fontSize={overview ? 13 : 10} fill={theme.palette.text.secondary}>\n            {overview ? boardClock(buckets[i].start, !!dates && (longRange || i === 0 || i === buckets.length - 1)) : clock(buckets[i].start)}\n          "),
    ('  const height = fill ? Math.max(minimum, size?.height ?? 0) : base', '  const overview = useContext(OverviewTitle)\n  const height = overview ? Math.max(140, Math.round((measured ?? FALLBACK_WIDTH) / 3.35))\n    : fill ? Math.max(minimum, size?.height ?? 0) : base'),
    ("...(fill && { flex: '1 0 auto', flexBasis: minimum, minHeight: minimum })", "...(fill && !overview && { flex: '1 0 auto', flexBasis: minimum, minHeight: minimum })"),
    ("    return (\n      <Box data-testid='timeline' sx={{ display: 'flex', flexDirection: 'column', gap: 0.75", "    if (overview) return (\n      <OverviewTrend title={overview} caption={captionLine} controls={<>{unitToggle}{toggles}</>}>\n        {chart}\n        {legend && (legend.total > 0 || !!below?.total) && <LegendChips timeline={legend} below={below} />}\n      </OverviewTrend>\n    )\n    return (\n      <Box data-testid='timeline' sx={{ display: 'flex', flexDirection: 'column', gap: 0.75"),
]])

# 주간 추이에는 시간과 요일을 함께 표기한다.
patch(_timeline_path, [
    (re.escape('overview ? boardClock(buckets[i].start, !!dates && (longRange || i === 0 || i === buckets.length - 1))'),
     'overview && !longRange ? boardClock(buckets[i].start, !!dates && (i === 0 || i === buckets.length - 1))',
     'overview && !longRange ? boardClock'),
])

# 현황 화면의 날짜 표기
for _lang, _labels in (
    ("ko.json", {"today": "오늘", "yesterday": "어제", "snapshotEmpty": "최근 스냅샷 없음", "snapshotLoading": "최근 스냅샷을 불러오는 중…", "snapshotError": "최근 스냅샷을 불러오지 못했습니다.", "bandwidthError": "대역폭 로그를 불러오지 못했습니다."}),
    ("en.json", {"today": "Today", "yesterday": "Yesterday", "snapshotEmpty": "No recent snapshots", "snapshotLoading": "Loading recent snapshots…", "snapshotError": "Could not load recent snapshots.", "bandwidthError": "Could not load the bandwidth log."}),
):
    _anchor = '  "platformStatus": {'
    _display = _json.dumps({"dashboardDisplay": _labels}, ensure_ascii=False, indent=2)[2:-2]
    patch(FE / "src/messages" / _lang, [(re.escape(_anchor), _display + ",\n" + _anchor, '"dashboardDisplay":')])

# 네트워크 보안 — 연결 미선택과 정책·통신 조회 실패를 빈 목록과 구분
_dashboard_path = FE / "src/app/(dashboard)/automation/network/components/DashboardTab.tsx"
_dashboard_layout = _dashboard_path.exists() and "nt('connect')" in _dashboard_path.read_text(encoding="utf-8")
patch(_dashboard_path, [(re.escape(old), new, "nt('connect')" if _dashboard_layout and old.startswith('if (!selectedConnection)') else new) for old, new in [
    ("          coverage: postureCoverage,", "          coverage: postureCoverage && coverageShown.length === shown.length ? {\n            ...postureCoverage,\n            disabled: coverageShown.reduce((n, c) => n + c.disabled, 0),\n            unknown: coverageShown.reduce((n, c) => n + c.unknown, 0),\n          } : null,\n          tagPrefix: policy?.policy.tag_prefix,\n          guestRows: shown.flatMap(id => (coverage.byCluster[id]?.guests ?? []).map(g => ({ ...g, cluster: id }))),"),
    ("          suggestions: observed ?? NO_SUGGESTIONS,", "          suggestions: observed ?? NO_SUGGESTIONS,\n          range, onRange: setRange, rangeLock,\n          refreshing: pending.validating,\n          refreshError: !!pending.error || !!microsegPolicy.error,\n          onRefresh: () => Promise.all([pending.reload(), microsegPolicy.reload()]),\n          onOpenMap: () => openMicroseg('overview'),"),
    ("timeline: <TrafficTimeline fill compact phase=", "timeline: <TrafficTimeline fill compact showRange={!!rangeLock} phase="),
    ("count => <MoaviNetBoard {...props} pendingChanges={count}", "(count, _, diff) => <MoaviNetBoard key={JSON.stringify([connection, policyId, shownKey])} {...props} diff={diff} pendingChanges={count}"),
    ("<MoaviNetBoard {...props} pendingChanges={null}", "<MoaviNetBoard key={connection} {...props} pendingChanges={null}"),
    ('if (!selectedConnection) return <Box sx={{ p: 3 }} />', "if (!selectedConnection) return <Box role='status' sx={{ p: 3, color: 'text.secondary' }}>\n    {locale === 'en' ? 'Select a connection to see network security status.' : '네트워크 보안 현황을 보려면 상단에서 연결을 선택하세요.'}\n  </Box>"),
    ("loading: listsPhase === 'loading',", "loading: listsPhase === 'loading',\n          unavailable: listsPhase === 'unavailable',\n          policyUnavailable: !policy && !!microsegPolicy.error,"),
]])

# 네트워크 보안 — 통신량 표·상세와 검색 결과 안내
network_before_panels(FE / "src/app/(dashboard)/automation/network/components/flows/FlowsTab.tsx", [(re.escape(old), new, new) for old, new in [
    ('topTalkers.filter(t => !talkerSearch || (t.vm_name || `VM ${t.vmid}`).toLowerCase().includes(talkerSearch.toLowerCase()) || String(t.vmid).includes(talkerSearch)).map((talker)', 'visibleTalkers.map((talker)'),
    ('(lensRows ?? topPairs)\n                          .filter(p => !pairSearch || p.src_ip.includes(pairSearch) || p.dst_ip.includes(pairSearch) || String(p.dst_port).includes(pairSearch))\n                          .map((pair, idx)', 'visiblePairs.map((pair, idx)'),
    ('  const talkerMax =', '  const visibleTalkers = topTalkers.filter(t => !talkerSearch || (t.vm_name || `VM ${t.vmid}`).toLowerCase().includes(talkerSearch.toLowerCase()) || String(t.vmid).includes(talkerSearch))\n  const visiblePairs = (lensRows ?? topPairs).filter(p => !pairSearch || p.src_ip.includes(pairSearch) || p.dst_ip.includes(pairSearch) || String(p.dst_port).includes(pairSearch))\n  const talkerMax ='),
    ('                ) : (\n                  <TableContainer sx={{ maxHeight: 400 }}>', '                ) : !visibleTalkers.length ? (\n                  <Typography role="status" color="text.secondary" sx={{ p: 2 }}>{t(\'networkFlows.noSearchMatch\')}</Typography>\n                ) : (\n                  <TableContainer sx={{ maxHeight: 400 }}>'),
    ('                ) : (\n                  <MicrosegAccessProvider value={microsegAccess}>', '                ) : !visiblePairs.length ? (\n                  <Typography role="status" color="text.secondary" sx={{ p: 2 }}>{t(\'networkFlows.noSearchMatch\')}</Typography>\n                ) : (\n                  <MicrosegAccessProvider value={microsegAccess}>'),
    ('value={talkerSearch}', "inputProps={{ 'aria-label': t('networkFlows.searchVM') }}\n                  value={talkerSearch}"),
    ('value={pairSearch}', "inputProps={{ 'aria-label': t('networkFlows.searchPair') }}\n                  value={pairSearch}"),
    ('label={`${status?.total_flows || 0} flows`}', "label={t('networkFlows.flowCount', { count: status?.total_flows || 0 })}"),
    ("gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 2, mb: 2", "gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(4, minmax(0, 1fr))' }, gap: 2, mb: 2, overflowWrap: 'anywhere'"),
    ("gridTemplateColumns: '1fr 1fr', gap: 2", "gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 2, overflowWrap: 'anywhere'"),
    ("md: lens ? '1fr' : '1fr 1fr'", "md: lens ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))'"),
    (' /> Inbound', " /> {t('networkFlows.received')}"),
    (' /> Outbound', " /> {t('networkFlows.sent')}"),
    ("name === 'in' ? '↓ Inbound' : '↑ Outbound'", "name === 'in' ? `↓ ${t('networkFlows.received')}` : `↑ ${t('networkFlows.sent')}`"),
    ('>In</TableCell>', ">{t('networkFlows.received')}</TableCell>"),
    ('>Out</TableCell>', ">{t('networkFlows.sent')}</TableCell>"),
    ('>Trend</TableCell>', ">{t('networkFlows.trend')}</TableCell>"),
    ('py: 0.5 }}>Source</TableCell>', "py: 0.5 }}>{t('networkFlows.source')}</TableCell>"),
    ('py: 0.5 }}>Destination</TableCell>', "py: 0.5 }}>{t('networkFlows.destination')}</TableCell>"),
    ('>Proto</TableCell>', ">{t('networkFlows.protocol')}</TableCell>"),
    ('py: 0.5 }}>Bytes</TableCell>', "py: 0.5 }}>{t('networkFlows.volume')}</TableCell>"),
    ('>Node</TableCell>', ">{t('networkFlows.node')}</TableCell>"),
    ('>Target</TableCell>', ">{t('networkFlows.target')}</TableCell>"),
    ('>Sampling</TableCell>', ">{t('networkFlows.sampling')}</TableCell>"),
    ('>Flow Rate</TableCell>', ">{t('networkFlows.flowRate')}</TableCell>"),
    ('>Samples</TableCell>', ">{t('networkFlows.samples')}</TableCell>"),
]])

# 네트워크 보안 — 통신량 표와 검색 안내 번역
patch(FE / "src/messages/ko.json", [(re.escape(old), new, new) for old, new in [
    ('  "networkFlows": {', '  "networkFlows": {\n    "received": "수신",\n    "sent": "송신",\n    "trend": "추이",\n    "node": "노드",\n    "sampling": "표본 비율",\n    "samples": "표본 수",\n    "searchVM": "VM 이름 또는 번호 검색",\n    "searchPair": "출발지·목적지 IP 또는 목적지 포트 검색",\n    "noSearchMatch": "검색 결과가 없습니다. 검색어를 변경하거나 지우세요.",\n    "flowCount": "흐름 {count, number}개",'),
    ('"source": "소스",\n    "application": "애플리케이션",\n    "destination": "목적지",', '"source": "출발지",\n    "application": "애플리케이션",\n    "destination": "목적지",'),
    ('"volume": "볼륨",\n    "flowDetails": "플로우 상세"', '"volume": "통신량",\n    "flowDetails": "통신 흐름 상세"'),
]])

# 네트워크 보안 — 통신량 표와 검색 안내 번역
patch(FE / "src/messages/en.json", [(re.escape(old), new, new) for old, new in [
    ('  "networkFlows": {', '  "networkFlows": {\n    "received": "Inbound",\n    "sent": "Outbound",\n    "trend": "Trend",\n    "node": "Node",\n    "sampling": "Sampling",\n    "samples": "Samples",\n    "searchVM": "Search by VM name or ID",\n    "searchPair": "Search by source or destination IP or destination port",\n    "noSearchMatch": "No matches. Change or clear the search.",\n    "flowCount": "{count, plural, one {# flow} other {# flows}}",'),
]])

# 네트워크 보안 — 별칭과 IP 세트 제목 및 편집 단추 줄바꿈
network_before_panels(FE / "src/app/(dashboard)/automation/network/components/ObjectsTab.tsx", [(re.escape(old), new, new) for old, new in [
    ("justifyContent: 'space-between', alignItems: 'center', bgcolor: alpha(theme.palette.background.default, 0.5), borderLeft:", "justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1, overflowWrap: 'anywhere', bgcolor: alpha(theme.palette.background.default, 0.5), borderLeft:"),
    ("display: 'flex', gap: 1, alignItems: 'center' }}>\n                    <Chip label={`${ipset.members", "display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>\n                    <Chip label={`${ipset.members"),
    ('display: \'flex\', alignItems: \'center\', gap: 1 }}>\n                      <Box component="span" data-testid={`ipset-dot-', 'display: \'flex\', alignItems: \'center\', gap: 1, flexWrap: \'wrap\' }}>\n                      <Box component="span" data-testid={`ipset-dot-'),
    ('alignItems: \'center\', borderBottom: `1px solid ${paletteAlpha(theme, \'divider\', 0.15)}` }}>\n          <Box sx={{ display: \'flex\', alignItems: \'center\', gap: 2 }}>\n            <Typography variant="h6" sx={{ fontWeight: 700 }}>{t(\'firewall.aliases\')}', 'alignItems: \'center\', flexWrap: \'wrap\', gap: 1, minHeight: 54, borderBottom: `1px solid ${paletteAlpha(theme, \'divider\', 0.15)}` }}>\n          <Box sx={{ display: \'flex\', flexWrap: \'wrap\', alignItems: \'center\', gap: 2 }}>\n            <Typography variant="h6" sx={{ fontWeight: 700 }}>{t(\'firewall.aliases\')}'),
    ('alignItems: \'center\', borderBottom: `1px solid ${paletteAlpha(theme, \'divider\', 0.15)}` }}>\n          <Box sx={{ display: \'flex\', alignItems: \'center\', gap: 2 }}>\n            <Typography variant="h6" sx={{ fontWeight: 700 }}>{t(\'firewall.ipSets\')}', 'alignItems: \'center\', flexWrap: \'wrap\', gap: 1, minHeight: 54, borderBottom: `1px solid ${paletteAlpha(theme, \'divider\', 0.15)}` }}>\n          <Box sx={{ display: \'flex\', flexWrap: \'wrap\', alignItems: \'center\', gap: 2 }}>\n            <Typography variant="h6" sx={{ fontWeight: 700 }}>{t(\'firewall.ipSets\')}'),
]])

# 네트워크 보안 — 로그 대상 이름과 선택 안내 가독성
patch(FE / "src/app/(dashboard)/automation/network/components/LoggingTab.tsx", [(re.escape(old), new, new) for old, new in [
    ('maxWidth: 520, flexShrink: 0', "maxWidth: 'min(520px, 100%)', flexShrink: 0"),
    ('variant="body2" noWrap>{o.label}', 'variant="body2" noWrap title={o.label}>{o.label}'),
    ('variant="caption" noWrap sx={{ color: \'text.disabled\', ml: \'auto\', pl: 2 }}>', 'variant="caption" noWrap title={caption(o)} sx={{ color: \'text.secondary\', ml: \'auto\', pl: 2 }}>'),
    ("color: 'text.disabled', display: 'block', mt: 0.5, maxWidth: 520", "color: 'text.secondary', display: 'block', mt: 0.5, maxWidth: 520"),
]])

# 네트워크 보안 — 보안 그룹 이름과 설명을 읽을 수 있게 표시
patch(FE / "src/app/(dashboard)/automation/network/components/rules/SecurityGroupsPanel.tsx", [(re.escape(old), new, new) for old, new in [
    ('variant="caption" sx={{ color: \'text.secondary\', whiteSpace: \'nowrap\', overflow: \'hidden\', textOverflow: \'ellipsis\' }}>\n                  · {section.comment}', 'variant="caption" title={section.comment} sx={{ color: \'text.secondary\', whiteSpace: \'nowrap\', overflow: \'hidden\', textOverflow: \'ellipsis\' }}>\n                  · {section.comment}'),
    ("fontWeight: 700, whiteSpace: 'nowrap' }}>{section.name}", "fontWeight: 700, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{section.name}"),
]])


# 검수한 네트워크 화면. 한 파일의 여러 변경을 순서대로 적용하고, 이미 적용한 파일은 건너뛴다.
def network_view(file, marker, pairs):
    path = FE / "src/app/(dashboard)/automation/network/components" / file
    if fe_path(path).exists():
        source = fe_path(path).read_text(encoding="utf-8")
        # B안에서 같은 import에 NetDialog를 추가한 파일은 이전 패널 변환이 이미 끝났다.
        if marker in source or (file in {"ObjectsTab.tsx", "microseg/PolicyPanel.tsx", "microseg/ObservationPanel.tsx"}
                                and "import { NetDialog," in source):
            return
    patch(path, [(re.escape(old), lambda match, value=new: value, None) for old, new in pairs])

network_view('ObjectsTab.tsx', "import { NetMetrics, NetPanel, NetSearch, NetSelect, netSplit, useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { NetMetrics, NetPanel, NetSearch, NetSelect, netSplit, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ("  const [newAlias, setNewAlias] = useState({ name: '', cidr: '', comment: '' })\n\n", "  const [newAlias, setNewAlias] = useState({ name: '', cidr: '', comment: '' })\n\n  const tr = useNetText()\n  const [query, setQuery] = useState('')\n  const [kind, setKind] = useState('')\n  const ranges = aliases.filter(a => a.cidr.includes('/')).length\n  const single = tr('단일 주소', 'Single address')\n  const range = tr('주소 대역', 'Address range')\n  const visible = aliases.filter(a => (!kind || (a.cidr.includes('/') ? 'range' : 'single') === kind)\n    && [a.name, a.cidr, a.comment].join(' ').toLowerCase().includes(query.trim().toLowerCase()))\n\n"),
    ('      {/* ── Aliases Section ── */}\n      {(!view || view === \'aliases\') && <Paper sx={{ border: `1px solid ${paletteAlpha(theme, \'divider\', 0.15)}`, mb: 3 }}>\n        <Box sx={{ p: 2, display: \'flex\', justifyContent: \'space-between\', alignItems: \'center\', flexWrap: \'wrap\', gap: 1, minHeight: 54, borderBottom: `1px solid ${paletteAlpha(theme, \'divider\', 0.15)}` }}>\n          <Box sx={{ display: \'flex\', flexWrap: \'wrap\', alignItems: \'center\', gap: 2 }}>\n            <Typography variant="h6" sx={{ fontWeight: 700 }}>{t(\'firewall.aliases\')}</Typography>\n            <Chip label={t(\'firewall.aliasesCount\', { count: aliases.length })} size="small" />\n          </Box>\n          <WriteTip>\n            <Button variant="contained" startIcon={<i className="ri-add-line" />} onClick={() => setAliasDialogOpen(true)} disabled={!writable}>\n              {t(\'networkPage.new\')}\n', '      {/* ── Aliases Section ── */}\n      {(!view || view === \'aliases\') && <Box sx={{ mb: 2 }}>\n        <NetMetrics items={[\n          { label: tr(\'전체 별칭\', \'Total aliases\'), value: aliases.length, icon: \'price-tag-3-line\', onClick: () => setKind(\'\'), active: !kind },\n          { label: single, value: aliases.length - ranges, total: aliases.length, color: \'success.main\', onClick: () => setKind(\'single\'), active: kind === \'single\' },\n          { label: range, value: ranges, total: aliases.length, icon: \'global-line\', onClick: () => setKind(\'range\'), active: kind === \'range\' },\n          { label: tr(\'설명 등록\', \'Documented\'), value: aliases.filter(a => a.comment?.trim()).length, total: aliases.length, icon: \'file-text-line\' },\n        ]} />\n        <Box sx={netSplit}>\n        <NetPanel title={t(\'firewall.aliases\')} action={<>\n          <Chip label={t(\'firewall.aliasesCount\', { count: aliases.length })} size="small" />\n          <NetSearch label={tr(\'이름, 주소, 설명 검색\', \'Name, address, description\')} value={query} onChange={setQuery} />\n          <NetSelect label={tr(\'유형\', \'Type\')} value={kind} onChange={setKind} options={[[\'\', tr(\'모든 유형\', \'All types\')], [\'single\', single], [\'range\', range]]} />\n          <WriteTip>\n            <Button variant="contained" startIcon={<i className="ri-add-line" />} onClick={() => { setEditingAlias(null); setAliasDialogOpen(true) }} disabled={!writable || busy}>\n              {t(\'networkPage.new\')}\n'),
    ('          </WriteTip>\n        </Box>\n\n        <TableContainer>\n', '          </WriteTip>\n        </>}>\n        <TableContainer>\n'),
    ("                <TableCell sx={{ fontWeight: 700 }}>{t('firewall.cidr')}</TableCell>\n                <TableCell sx={{ fontWeight: 700 }}>{t('firewall.description')}</TableCell>\n", "                <TableCell sx={{ fontWeight: 700 }}>{t('firewall.cidr')}</TableCell>\n                <TableCell sx={{ fontWeight: 700 }}>{tr('유형', 'Type')}</TableCell>\n                <TableCell sx={{ fontWeight: 700 }}>{t('firewall.description')}</TableCell>\n"),
    ('            <TableBody>\n              {aliases.map((alias) => (\n                <TableRow key={alias.name} hover>\n', '            <TableBody>\n              {visible.map((alias) => (\n                <TableRow key={alias.name} hover>\n'),
    ("                  <TableCell><span style={{ fontSize: 13 }}>{alias.cidr}</span></TableCell>\n                  <TableCell sx={{ color: 'text.secondary', fontSize: 13 }}>{alias.comment || '-'}</TableCell>\n", "                  <TableCell><span style={{ fontSize: 13 }}>{alias.cidr}</span></TableCell>\n                  <TableCell>{alias.cidr.includes('/') ? range : single}</TableCell>\n                  <TableCell sx={{ color: 'text.secondary', fontSize: 13 }}>{alias.comment || '-'}</TableCell>\n"),
    ('                      <WriteTip title={t(\'networkPage.edit\')} {...lockTip(alias.name)}>\n                        <IconButton size="small" aria-label={t(\'networkPage.edit\')} disabled={!objectWritable(alias.name)} onClick={() => setEditingAlias({ ...alias })}>\n                          <i className="ri-edit-line" style={{ fontSize: 16 }} />\n', '                      <WriteTip title={t(\'networkPage.edit\')} {...lockTip(alias.name)}>\n                        <IconButton size="small" aria-label={t(\'networkPage.edit\')} disabled={!objectWritable(alias.name) || busy} onClick={() => { setAliasDialogOpen(false); setEditingAlias({ ...alias }) }}>\n                          <i className="ri-edit-line" style={{ fontSize: 16 }} />\n'),
    ("              ))}\n              {aliases.length === 0 && (\n                <TableRow>\n                  <TableCell colSpan={4} sx={{ textAlign: 'center', py: 4, color: 'text.secondary' }}>\n                    {t('networkPage.noAliasConfiguredLabel')}\n                  </TableCell>\n", "              ))}\n              {visible.length === 0 && !loading && !loadError && (\n                <TableRow>\n                  <TableCell colSpan={5} sx={{ textAlign: 'center', py: 4, color: 'text.secondary' }}>\n                    {aliases.length ? tr('검색 결과가 없습니다.', 'No matches.') : t('networkPage.noAliasConfiguredLabel')}\n                  </TableCell>\n"),
    ('        </TableContainer>\n      </Paper>}\n\n', '        </TableContainer>\n        </NetPanel>\n        <Stack spacing={1.5}>\n      {/* Create Alias */}\n       {aliasDialogOpen && <Box role="dialog" aria-label={t(\'networkPage.createAliasTitle\')}>\n        <NetPanel title={t(\'networkPage.createAliasTitle\')} icon="edit-line">\n        <Box sx={{ px: 2 }}>\n          <Stack spacing={2} sx={{ mt: 2 }}>\n            <TextField autoFocus label={t(\'common.name\')} value={newAlias.name} onChange={(e) => setNewAlias({ ...newAlias, name: e.target.value })} placeholder="net-mgmt" fullWidth size="small"\n              error={!!nameError(newAlias.name)} helperText={nameError(newAlias.name)} />\n            <TextField label={t(\'firewall.cidr\')} value={newAlias.cidr} onChange={(e) => setNewAlias({ ...newAlias, cidr: e.target.value })} placeholder="10.99.99.0/24" fullWidth size="small"\n              error={!!cidrError(newAlias.cidr)} helperText={cidrError(newAlias.cidr)} />\n            <TextField label={t(\'common.description\')} value={newAlias.comment} onChange={(e) => setNewAlias({ ...newAlias, comment: e.target.value })} fullWidth size="small" />\n          </Stack>\n          <Typography sx={{ my: 2, fontSize: 12, color: \'text.secondary\' }}>{tr(\'규칙의 출발지와 도착지에 사용할 주소나 대역을 입력하세요.\', \'Enter an address or range to use as a rule source or destination.\')}</Typography>\n        </Box>\n        <DialogActions>\n          <Button onClick={() => setAliasDialogOpen(false)}>{t(\'common.cancel\')}</Button>\n          <Button variant="contained" onClick={() => { void handleCreateAlias() }} disabled={!writable || busy || !newAlias.name || !newAlias.cidr || !!nameError(newAlias.name) || !!cidrError(newAlias.cidr)}>{t(\'networkPage.createButton\')}</Button>\n        </DialogActions>\n        </NetPanel>\n      </Box>}\n\n      {/* Edit Alias */}\n       {!!editingAlias && <Box role="dialog" aria-label={t(\'networkPage.editAlias\')}>\n        <NetPanel title={t(\'networkPage.editAlias\')} icon="edit-line">\n        <Box sx={{ px: 2 }}>\n          <Stack spacing={2} sx={{ mt: 2 }}>\n            <TextField label={t(\'common.name\')} value={editingAlias?.name || \'\'} disabled fullWidth size="small" />\n            <TextField autoFocus label={t(\'firewall.cidr\')} value={editingAlias?.cidr || \'\'} onChange={(e) => setEditingAlias(prev => prev ? { ...prev, cidr: e.target.value } : null)} fullWidth size="small"\n              error={!!cidrError(editingAlias?.cidr || \'\')} helperText={cidrError(editingAlias?.cidr || \'\')} />\n            <TextField label={t(\'common.description\')} value={editingAlias?.comment || \'\'} onChange={(e) => setEditingAlias(prev => prev ? { ...prev, comment: e.target.value } : null)} fullWidth size="small" />\n          </Stack>\n          <Typography sx={{ my: 2, fontSize: 12, color: \'text.secondary\' }}>{tr(\'규칙의 출발지와 도착지에 사용할 주소나 대역을 입력하세요.\', \'Enter an address or range to use as a rule source or destination.\')}</Typography>\n        </Box>\n        <DialogActions>\n          <Button onClick={() => setEditingAlias(null)}>{t(\'common.cancel\')}</Button>\n          <Button variant="contained" onClick={() => { void handleUpdateAlias() }} disabled={!editingAlias || !objectWritable(editingAlias.name) || busy || !editingAlias?.cidr || !!cidrError(editingAlias?.cidr || \'\')}>{t(\'common.save\')}</Button>\n        </DialogActions>\n        </NetPanel>\n      </Box>}\n\n          <NetPanel title={tr(\'등록한 주소\', \'Registered addresses\')} icon="global-line">\n            <Box sx={{ p: 2, fontSize: 13 }}>{tr(\'IP 세트\', \'IP sets\')} {ipsets.length}</Box>\n          </NetPanel>\n        </Stack>\n        </Box>\n      </Box>}\n\n'),
    ('\n      {/* Create Alias */}\n      <Dialog open={aliasDialogOpen} onClose={() => setAliasDialogOpen(false)} maxWidth="sm" fullWidth>\n        <DialogTitle>{t(\'networkPage.createAliasTitle\')}</DialogTitle>\n        <DialogContent>\n          <Stack spacing={2} sx={{ mt: 2 }}>\n            <TextField label={t(\'common.name\')} value={newAlias.name} onChange={(e) => setNewAlias({ ...newAlias, name: e.target.value })} placeholder="net-mgmt" fullWidth size="small"\n              error={!!nameError(newAlias.name)} helperText={nameError(newAlias.name)} />\n            <TextField label={t(\'firewall.cidr\')} value={newAlias.cidr} onChange={(e) => setNewAlias({ ...newAlias, cidr: e.target.value })} placeholder="10.99.99.0/24" fullWidth size="small"\n              error={!!cidrError(newAlias.cidr)} helperText={cidrError(newAlias.cidr)} />\n            <TextField label={t(\'common.description\')} value={newAlias.comment} onChange={(e) => setNewAlias({ ...newAlias, comment: e.target.value })} fullWidth size="small" />\n          </Stack>\n        </DialogContent>\n        <DialogActions>\n          <Button onClick={() => setAliasDialogOpen(false)}>{t(\'common.cancel\')}</Button>\n          <Button variant="contained" onClick={() => { void handleCreateAlias() }} disabled={busy || !newAlias.name || !newAlias.cidr || !!nameError(newAlias.name) || !!cidrError(newAlias.cidr)}>{t(\'networkPage.createButton\')}</Button>\n        </DialogActions>\n      </Dialog>\n\n      {/* Edit Alias */}\n      <Dialog open={!!editingAlias} onClose={() => setEditingAlias(null)} maxWidth="sm" fullWidth>\n        <DialogTitle>{t(\'networkPage.editAlias\')}</DialogTitle>\n        <DialogContent>\n          <Stack spacing={2} sx={{ mt: 2 }}>\n            <TextField label={t(\'common.name\')} value={editingAlias?.name || \'\'} disabled fullWidth size="small" />\n            <TextField label={t(\'firewall.cidr\')} value={editingAlias?.cidr || \'\'} onChange={(e) => setEditingAlias(prev => prev ? { ...prev, cidr: e.target.value } : null)} fullWidth size="small"\n              error={!!cidrError(editingAlias?.cidr || \'\')} helperText={cidrError(editingAlias?.cidr || \'\')} />\n            <TextField label={t(\'common.description\')} value={editingAlias?.comment || \'\'} onChange={(e) => setEditingAlias(prev => prev ? { ...prev, comment: e.target.value } : null)} fullWidth size="small" />\n          </Stack>\n        </DialogContent>\n        <DialogActions>\n          <Button onClick={() => setEditingAlias(null)}>{t(\'common.cancel\')}</Button>\n          <Button variant="contained" onClick={() => { void handleUpdateAlias() }} disabled={busy || !editingAlias?.cidr || !!cidrError(editingAlias?.cidr || \'\')}>{t(\'common.save\')}</Button>\n        </DialogActions>\n      </Dialog>\n\n      {/* Create IP Set */}\n', '\n      {/* Create IP Set */}\n'),
])


network_view('DeploymentWizard.tsx', "import { NetMetrics, NetPanel, netDialog, netSplit, useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { NetMetrics, NetPanel, netDialog, netSplit, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ('import {\n  Alert, Avatar, Box, Button, Chip, CircularProgress, Dialog, DialogContent, DialogTitle, IconButton, Step, StepLabel, Stepper,\n  Typography, useTheme, alpha,\n', 'import {\n  TextField, Alert, Avatar, Box, Button, Chip, CircularProgress, Dialog, DialogContent, DialogTitle, IconButton, Step, StepLabel, Stepper,\n  Typography, useTheme, alpha,\n'),
    ('  onClose: () => void\n  selectedConnection: string\n', '  onClose: () => void\n  connectionName?: string\n  selectedConnection: string\n'),
    ('/** Reads the firewall options of each node once the wizard opens; a node that cannot be read is `unknown`. */\nfunction useNodeFirewalls(open: boolean, connection: string, nodes: string[]) {\n  const [states, setStates] = useState<Record<string, NodeFirewall> | null>(null)\n', '/** Reads the firewall options of each node once the wizard opens; a node that cannot be read is `unknown`. */\nfunction useNodeFirewalls(open: boolean, round: number, connection: string, nodes: string[]) {\n  const [states, setStates] = useState<Record<string, NodeFirewall> | null>(null)\n'),
    ('    let cancelled = false\n    void Promise.all(nodes.map(async node => {\n', '    let cancelled = false\n    setStates(null)\n    void Promise.all(nodes.map(async node => {\n'),
    ('    // eslint-disable-next-line react-hooks/exhaustive-deps\n  }, [open, connection, key])\n  return open ? states : null\n', '    // eslint-disable-next-line react-hooks/exhaustive-deps\n  }, [open, round, connection, key])\n  return open ? states : null\n'),
    (' */\nfunction useTrafficCut(open: boolean, connection: string) {\n  const [cut, setCut] = useState<{ connection: string; lines: TrafficLine[] } | null>(null)\n', ' */\nfunction useTrafficCut(open: boolean, round: number, connection: string) {\n  const [cut, setCut] = useState<{ connection: string; lines: TrafficLine[] } | null>(null)\n'),
    ('    let cancelled = false\n    microsegApi(connection).getPreflight().then(\n', '    let cancelled = false\n    setCut(null)\n    microsegApi(connection).getPreflight().then(\n'),
    ('    return () => { cancelled = true }\n  }, [open, connection])\n  return open && cut?.connection === connection ? cut.lines : null\n', '    return () => { cancelled = true }\n  }, [open, round, connection])\n  return open && cut?.connection === connection ? cut.lines : null\n'),
    (" */\nexport default function DeploymentWizard({ open, onClose, selectedConnection, nodesList, onComplete }: DeploymentWizardProps) {\n  const theme = useTheme()\n  const t = useTranslations('deployWizard')\n", " */\nexport default function DeploymentWizard({ open, onClose, selectedConnection, connectionName, clusterOptions, nodesList, onComplete }: DeploymentWizardProps) {\n  const theme = useTheme()\n  const tr = useNetText()\n  const [typed, setTyped] = useState('')\n  const [round, setRound] = useState(0)\n  const t = useTranslations('deployWizard')\n"),
    ("  const [activated, setActivated] = useState(false)\n  const nodeFirewalls = useNodeFirewalls(open, selectedConnection, nodesList)\n  const trafficCut = useTrafficCut(open, selectedConnection)\n  const cutText = (trafficCut ?? []).map(line => tPreflight(line.key, line.values)).join(' ')\n", "  const [activated, setActivated] = useState(false)\n  const nodeFirewalls = useNodeFirewalls(open, round, selectedConnection, nodesList)\n  const trafficCut = useTrafficCut(open, round, selectedConnection)\n  const cutText = (trafficCut ?? []).map(line => tPreflight(line.key, line.values)).join(' ')\n"),
    ('    onClose()\n    setTimeout(() => {\n', "    onClose()\n    setTyped('')\n    setTimeout(() => {\n"),
    ("    <Box sx={{ py: 2 }}>\n      <Typography variant='h6' sx={{ fontWeight: 700, mb: 3 }}>{t('analysisTitle')}</Typography>\n      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, mb: 3 }}>\n", '    <Box sx={{ py: 2 }}>\n      <NetMetrics items={[\n        { label: tr(\'클러스터 방화벽\', \'Cluster firewall\'), value: clusterOptions == null ? \'—\' : Number(clusterOptions.enable) ? tr(\'켜짐\', \'On\') : tr(\'꺼짐\', \'Off\'), icon: \'shield-line\' },\n        { label: tr(\'전체 노드\', \'Nodes\'), value: nodesList.length, icon: \'server-line\' },\n        { label: tr(\'클러스터 설정 따름\', \'Follows cluster\'), value: nodeFirewalls ? following.length : \'—\', total: nodesList.length },\n        { label: tr(\'꺼진 노드\', \'Disabled\'), value: nodeFirewalls ? Object.values(nodeFirewalls).filter(s => s === \'off\').length : \'—\', color: \'warning.main\', total: nodesList.length },\n        { label: tr(\'확인 불가\', \'Unknown\'), value: nodeFirewalls ? unknown.length : \'—\', color: \'warning.main\', icon: \'question-line\' },\n      ]} />\n      <Box sx={{ ...netSplit, gridTemplateColumns: { xs: \'minmax(0,1fr)\', md: \'1fr 1fr\' }, mb: 2 }}>\n      <NetPanel title={tr(\'노드별 적용 영향\', \'Impact by node\')} icon="server-line" action={<Button size="small" disabled={!nodeFirewalls || !trafficCut} onClick={() => setRound(v => v + 1)}>{tr(\'다시 확인\', \'Recheck\')}</Button>}>\n        <Box component="table" sx={{ width: \'100%\', textAlign: \'left\', borderCollapse: \'collapse\', \'& td\': { borderTop: \'1px solid var(--mui-palette-divider)\' } }}>\n          <thead><tr><th>{tr(\'노드\', \'Node\')}</th><th>{tr(\'현재 설정\', \'Current\')}</th><th>{tr(\'활성화 후\', \'After activation\')}</th></tr></thead>\n          <tbody>{nodesList.map(node => {\n            const state = nodeFirewalls?.[node]\n            const follows = state === \'follows\'\n            const known = state && state !== \'unknown\'\n            return <tr key={node}><td>{node}</td><td>{known ? follows ? tr(\'클러스터 설정 따름\', \'Follows cluster\') : tr(\'꺼짐\', \'Off\') : \'—\'}</td>\n              <td>{known ? follows ? tr(\'켜짐\', \'On\') : tr(\'꺼짐 유지\', \'Stays off\') : \'—\'}</td></tr>\n          })}</tbody>\n        </Box>\n      </NetPanel>\n      <NetPanel title={t(\'analysisTitle\')} icon="shield-check-line">\n      <Box sx={{ p: 1.5 }}>\n      <Box sx={{ display: \'flex\', flexDirection: \'column\', gap: 1.5, mb: 3 }}>\n'),
    ("      {cutText !== '' && <Alert severity='error' data-testid='wizard-traffic-cut' sx={{ mb: 2 }}>{t('trafficCut')} {cutText}</Alert>}\n      <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1 }}>\n", "      {cutText !== '' && <Alert severity='error' data-testid='wizard-traffic-cut' sx={{ mb: 2 }}>{t('trafficCut')} {cutText}</Alert>}\n      </Box></NetPanel></Box>\n      <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1 }}>\n"),
    ("      <Typography variant='body2' sx={{ mb: 2 }}>{t('activateDescription')}</Typography>\n      {activateError && <Alert severity='error' sx={{ mb: 2 }}>{t('activateFailed')}</Alert>}\n", '      <Typography variant=\'body2\' sx={{ mb: 2 }}>{t(\'activateDescription\')}</Typography>\n      {connectionName && <TextField fullWidth size="small" sx={{ mb: 2 }} label={tr(\'확인할 사이트 이름\', \'Confirm site name\')} helperText={tr(\'다음 이름을 입력하세요. \', \'Enter the following name. \') + connectionName} value={typed} onChange={e => setTyped(e.target.value)} />}\n      <Button disabled={activating} onClick={() => setActiveStep(0)}>{tr(\'이전\', \'Back\')}</Button>\n      {activateError && <Alert severity=\'error\' sx={{ mb: 2 }}>{t(\'activateFailed\')}</Alert>}\n'),
    ("          onClick={handleActivate}\n          disabled={activating}\n          startIcon={activating ? <CircularProgress size={16} color='inherit' /> : <i className='ri-shield-flash-line' />}\n", "          onClick={handleActivate}\n          disabled={activating || (!!connectionName && typed !== connectionName)}\n          startIcon={activating ? <CircularProgress size={16} color='inherit' /> : <i className='ri-shield-flash-line' />}\n"),
    ("  return (\n    <Dialog open={open} onClose={activating ? undefined : handleClose} maxWidth='md' fullWidth>\n      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pb: 1 }}>\n", "  return (\n    <Dialog sx={netDialog} open={open} onClose={activating ? undefined : handleClose} maxWidth='md' fullWidth>\n      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pb: 1 }}>\n"),
    ("          <i className='ri-shield-flash-line' style={{ fontSize: 22, color: theme.palette.warning.main }} />\n          <Typography variant='h6' sx={{ fontWeight: 700 }}>{t('dialogTitle')}</Typography>\n        </Box>\n", "          <i className='ri-shield-flash-line' style={{ fontSize: 22, color: theme.palette.warning.main }} />\n          <Typography variant='h6' sx={{ fontWeight: 700 }}>{t('dialogTitle')}{connectionName && ' · ' + connectionName}</Typography>\n        </Box>\n"),
])

network_view('microseg/MicrosegTab.tsx', '          connectionName={connectionName}', [
    ('        <DeploymentWizard\n          open={wizardOpen}\n', '        <DeploymentWizard\n          connectionName={connectionName}\n          open={wizardOpen}\n'),
])


network_view('microseg/ZoneMap.tsx', '                members={input.members}', [
    ('              <MoaviZoneBlast\n                zones={zones.map(z => ({ id: z.id, name: z.name, color: z.color, isolate: z.isolate_members, members: membersByZone.get(z.id)?.length ?? 0 }))}\n', '              <MoaviZoneBlast\n                members={input.members}\n                onOpenVm={key => { const guest = candidates.find(c => c.key === key); if (guest) changeTarget(guest) }}\n                zones={zones.map(z => ({ id: z.id, name: z.name, color: z.color, isolate: z.isolate_members, members: membersByZone.get(z.id)?.length ?? 0 }))}\n'),
])


network_view('microseg/FlowDialog.tsx', "import { NetPanel, netDialog, useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { NetPanel, netDialog, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ("  return (\n    <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start', minWidth: 0 }}>\n      <ToggleButtonGroup\n", "  return (\n    <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 1.5, alignItems: 'flex-start', minWidth: 0 }}>\n      <ToggleButtonGroup\n"),
    ("  const td = useTranslations('microsegPilot.policy.flowDialog')\n  const editing = flow !== null\n", "  const td = useTranslations('microsegPilot.policy.flowDialog')\n  const tr = useNetText()\n  const editing = flow !== null\n"),
    ("  return (\n    <Dialog open onClose={busy ? undefined : onClose} maxWidth='sm' fullWidth aria-labelledby='microseg-flow-title'>\n      <DialogTitle id='microseg-flow-title' sx={ONE_LINE_SX}>{editing ? td('editTitle') : td('createTitle')}</DialogTitle>\n", "  return (\n    <Dialog sx={netDialog} open onClose={busy ? undefined : onClose} maxWidth='lg' fullWidth aria-labelledby='microseg-flow-title'>\n      <DialogTitle id='microseg-flow-title' sx={ONE_LINE_SX}>{editing ? td('editTitle') : td('createTitle')}</DialogTitle>\n"),
    ("      <DialogContent sx={{ '&&': { pt: 2.5 } }}>\n        <Stack spacing={2}>\n          <FlowSide\n", '      <DialogContent sx={{ \'&&\': { pt: 2.5 } }}>\n        <Box sx={{ display: \'grid\', gap: 1.5, gridTemplateColumns: { xs: \'minmax(0,1fr)\', lg: \'1fr 1fr\' }, mb: 1.5 }}>\n          <NetPanel title={tr(\'출발\', \'Source\')} icon="arrow-right-up-line">\n          <Box sx={{ p: 2 }}>\n          <FlowSide\n'),
    ('          />\n          <FlowSide\n', '          />\n          </Box></NetPanel>\n          <NetPanel title={tr(\'도착\', \'Destination\')} icon="arrow-right-down-line">\n          <Box sx={{ p: 2 }}>\n          <FlowSide\n'),
    ("          />\n          {/* MOAVI: 실제로 오간 통신(누르면 아래 칸을 채움) · 이미 있는 흐름 · 적용하면 풀리는 것 */}\n          {connectionId && flows && (\n            <MoaviFlowAssist\n              connectionId={connectionId} flows={flows} zones={zones} values={values} editingId={flow?.id}\n              onPick={(p, port) => { setProto(p); setDport(port) }}\n            />\n          )}\n          <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>\n            <FormControl size='small' sx={{ ...SMALL_SELECT_SX, width: 140, flexShrink: 0 }} disabled={busy}>\n", '          />\n          </Box></NetPanel>\n        </Box>\n        <Box sx={{ display: \'grid\', gap: 1.5, gridTemplateColumns: { xs: \'minmax(0,1fr)\', md: connectionId && flows ? \'1fr 1fr\' : \'1fr\' } }}>\n          <NetPanel title={tr(\'서비스\', \'Service\')} icon="plug-line">\n          <Stack spacing={2} sx={{ p: 2 }}>\n          <Box sx={{ display: \'flex\', flexDirection: { xs: \'column\', sm: \'row\' }, gap: 1.5, alignItems: \'flex-start\' }}>\n            <FormControl size=\'small\' sx={{ ...SMALL_SELECT_SX, width: 140, flexShrink: 0 }} disabled={busy}>\n'),
    ("          {error && <DialogErrorLine message={error} />}\n        </Stack>\n      </DialogContent>\n      <DialogActions sx={{ px: 3, pb: 2 }}>\n        <Button onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>\n", "          {error && <DialogErrorLine message={error} />}\n          <Box sx={{ color: 'text.secondary', fontSize: 13, overflowWrap: 'anywhere' }}>\n            {zones.find(z => z.id === values.src_zone_id)?.name || values.src_cidr || '—'} → {zones.find(z => z.id === values.dst_zone_id)?.name || values.dst_cidr || '—'} · {proto} {dport}\n          </Box>\n          </Stack>\n          </NetPanel>\n          {/* MOAVI: 실제로 오간 통신(누르면 서비스 칸을 채움) · 이미 있는 흐름 · 적용하면 풀리는 것 */}\n          {connectionId && flows && (\n            <MoaviFlowAssist\n              connectionId={connectionId} flows={flows} zones={zones} values={values} editingId={flow?.id}\n              onPick={(p, port) => { setProto(p); setDport(port) }}\n            />\n          )}\n        </Box>\n      </DialogContent>\n      <DialogActions sx={{ px: 3, pb: 2 }}>\n        <Box sx={{ mr: 'auto', color: 'text.secondary', fontSize: 13 }}>{tr('저장한 흐름은 정책을 적용한 뒤 허용됩니다.', 'The saved flow is allowed once you apply the policy.')}</Box>\n        <Button onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>\n"),
])


network_view('microseg/ExceptionDialog.tsx', "import { NetPanel, netDialog, netSplit, useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { NetPanel, netDialog, netSplit, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ("  const td = useTranslations('microsegPilot.policy.zoneDialog')\n  const editing = !!exception?.id\n", "  const td = useTranslations('microsegPilot.policy.zoneDialog')\n  const serviceName = useExceptionServiceName()\n  const tr = useNetText()\n  const editing = !!exception?.id\n"),
    ("  return (\n    <Dialog open onClose={busy ? undefined : onClose} maxWidth='sm' fullWidth aria-labelledby='microseg-exception-title'>\n      <DialogTitle sx={{ ...ONE_LINE_SX, display: 'flex', alignItems: 'center', gap: 1 }}>\n", "  return (\n    <Dialog sx={netDialog} open onClose={busy ? undefined : onClose} maxWidth='lg' fullWidth aria-labelledby='microseg-exception-title'>\n      <DialogTitle sx={{ ...ONE_LINE_SX, display: 'flex', alignItems: 'center', gap: 1 }}>\n"),
    ("      </DialogTitle>\n      <DialogContent sx={{ '&&': { pt: 5 } }}>\n        <Stack spacing={4}>\n          {clusters && <ClusterRow clusters={clusters} value={cluster} editing={editing} note={clusterNote} disabled={busy} onChange={changeCluster} />}\n", '      </DialogTitle>\n      <DialogContent sx={{ \'&&\': { pt: 1 } }}>\n        <Box sx={netSplit}>\n        <NetPanel title={tr(\'통신 범위\', \'Traffic scope\')} icon="route-line">\n        <Stack spacing={3} sx={{ p: 2 }}>\n          {clusters && <ClusterRow clusters={clusters} value={cluster} editing={editing} note={clusterNote} disabled={busy} onChange={changeCluster} />}\n'),
    ('        </Stack>\n      </DialogContent>\n', '        </Stack>\n        </NetPanel>\n        <NetPanel title={tr(\'예외 확인\',\'Review exception\')} icon="shield-check-line">\n          <Box sx={{ p: 2, fontSize: 13 }}>\n            {[ [tr(\'출발 VM\', \'Source VMs\'), recorded(sources).map(r => r.name || r.vmid).join(\', \')],\n               [tr(\'도착 VM\', \'Destination VMs\'), recorded(destinations).map(r => r.name || r.vmid).join(\', \')],\n               [tr(\'선택한 서비스\', \'Selected services\'), services.map(serviceName).join(\', \')] ].map(([label,value]) => (\n              <Box key={label} sx={{ mb: 1.5, overflowWrap: \'anywhere\' }}><b>{label}</b><div>{value || \'—\'}</div></Box>\n            ))}\n            <Box sx={{ py: 1.5, borderTop: \'1px solid var(--mui-palette-divider)\', color: tooMany || overlap.length ? \'error.main\' : \'text.primary\' }}>\n              {tr(\'만들 규칙\', \'Rules to create\')} · {count} / {MAX_EXCEPTION_RULES}\n            </Box>\n            {tr(\'예외를 저장한 뒤 정책을 적용하세요.\', \'Apply the policy after saving the exception.\')}\n          </Box>\n        </NetPanel>\n        </Box>\n      </DialogContent>\n'),
])

network_view('microseg/ExceptionsTableDialog.tsx', "import { NetMetrics, netDialog, useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { NetMetrics, netDialog, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ("  const serviceName = useExceptionServiceName()\n  const [filter, setFilter] = useState('')\n", "  const serviceName = useExceptionServiceName()\n  const tr = useNetText()\n  const [filter, setFilter] = useState('')\n"),
    ("  return (\n    <Dialog open onClose={onClose} maxWidth='md' fullWidth>\n      <DialogTitle sx={{ ...ONE_LINE_SX, display: 'flex', alignItems: 'center', gap: 1 }}>\n", "  return (\n    <Dialog sx={netDialog} open onClose={onClose} maxWidth='lg' fullWidth>\n      <DialogTitle sx={{ ...ONE_LINE_SX, display: 'flex', alignItems: 'center', gap: 1 }}>\n"),
    ("      <DialogContent>\n        <Box data-testid='exceptions-table-toolbar' sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'nowrap', minWidth: 0, pt: 1, pb: 1.5 }}>\n", "      <DialogContent>\n        <NetMetrics items={[\n          { label: tr('전체 예외','Total exceptions'), value: values.length, icon: 'door-open-line' },\n          { label: tr('출발 VM 선택 수','Source selections'), value: values.reduce((n,e) => n + e.sources.length, 0), icon: 'arrow-right-up-line' },\n          { label: tr('도착 VM 선택 수','Destination selections'), value: values.reduce((n,e) => n + e.destinations.length, 0), icon: 'arrow-right-down-line' },\n          { label: tr('서비스 종류','Distinct services'), value: new Set(values.flatMap(e => e.services)).size, icon: 'plug-line' },\n        ]} />\n        <Box data-testid='exceptions-table-toolbar' sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'nowrap', minWidth: 0, pt: 1, pb: 1.5 }}>\n"),
    ("        </Box>\n        <TableContainer sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>\n          {/* Not a fixed layout: the status column fits its chip, the VM and service columns share the rest. */}\n", "        </Box>\n        <TableContainer sx={{ border: 1, borderColor: 'divider', borderRadius: '3px', '& th': { bgcolor: 'action.hover', height: 42 } }}>\n          {/* Not a fixed layout: the status column fits its chip, the VM and service columns share the rest. */}\n"),
])


network_view('microseg/CheckDialog.tsx', "import { NetPanel, NetMetrics, NetSelect, netSplit, netDialog, useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("\nimport { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, Typography } from '@mui/material'\nimport type { ReactNode } from 'react'\nimport { useTranslations } from 'next-intl'\n", "\nimport { NetPanel, NetMetrics, NetSelect, netSplit, netDialog, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\nimport { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, Typography } from '@mui/material'\nimport { useState, type ReactNode } from 'react'\nimport { useTranslations } from 'next-intl'\n"),
    ("  const failed = run.status === 'failed'\n  return (\n", "  const failed = run.status === 'failed'\n  const tr = useNetText()\n  const [status, setStatus] = useState('')\n  const rows = checkRows(run, check.companions)\n  const visible = rows.filter(row => !status || row.status === status)\n  const log = check.companions.log\n  const steps = stepLog(run)\n  return (\n"),
    ("      {failed && <DialogErrorLine message={run.error ? t('failed', { error: run.error }) : t('failedNoError')} />}\n      <CheckRowList rows={checkRows(run, check.companions)} guests={guests} onOpenDrifts={onOpenDrifts} />\n      <Typography variant='caption' color='text.secondary' sx={{ display: 'block', mt: 1 }}>{t('log')}</Typography>\n      <CheckLog steps={stepLog(run)} guests={guests} />\n    </Box>\n", '      {failed && <DialogErrorLine message={run.error ? t(\'failed\', { error: run.error }) : t(\'failedNoError\')} />}\n      <NetMetrics items={[\n        { label: tr(\'점검한 VM\', \'Guests checked\'), value: run.result?.guests ?? \'—\', icon: \'computer-line\' },\n        { label: tr(\'설정 불일치\', \'Detected drifts\'), value: run.result?.drifts ?? \'—\', color: \'warning.main\', icon: \'alert-line\' },\n        { label: tr(\'수집한 기록\', \'Log events\'), value: log?.result?.events ?? \'—\', icon: \'file-list-line\' },\n        { label: tr(\'실행 단계\', \'Logged steps\'), value: steps.length, icon: \'list-check\' },\n        { label: tr(\'점검 시작\', \'Check started\'), value: new Date(run.started_at).toLocaleTimeString(), icon: \'time-line\' },\n      ]} />\n      <Box sx={{ ...netSplit, gridTemplateColumns: { xs: \'minmax(0,1fr)\', lg: \'minmax(0, 3fr) minmax(0, 2fr)\' } }}>\n        <NetPanel title={tr(\'최근 점검\', \'Latest check\')} icon="shield-check-line" action={<NetSelect label={tr(\'결과\', \'Result\')} value={status} onChange={setStatus}\n          options={[[ \'\',tr(\'모든 결과\',\'All results\') ], ...Array.from(new Set(rows.map(r => r.status)), (key): [string, string] => [key,t(\'status.\' + key)])]} />}>\n          <Box sx={{ px: 1.5 }}><CheckRowList rows={visible} guests={guests} onOpenDrifts={onOpenDrifts} /></Box>\n          {!visible.length && <Box sx={{ p: 2 }}>{tr(\'조건에 맞는 항목이 없습니다.\', \'No matching results.\')}</Box>}\n        </NetPanel>\n        <NetPanel title={t(\'log\')} icon="file-list-line">\n          <Box sx={{ p: 1.5 }}><CheckLog steps={steps} guests={guests} /></Box>\n        </NetPanel>\n      </Box>\n    </Box>\n'),
    ("  const ended = group.clusters.filter(c => c.phase === 'failed' || group.polled.find(p => p.connection_id === c.connection_id)?.ended)\n  const checked = group.polled.filter(p => p.run?.status === 'done').length\n", "  const ended = group.clusters.filter(c => c.phase === 'failed' || group.polled.find(p => p.connection_id === c.connection_id)?.ended)\n  const tr = useNetText()\n  const [cluster, setCluster] = useState('')\n  const checked = group.polled.filter(p => p.run?.status === 'done').length\n"),
    ("    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>\n      <OneLine text={summary} />\n", "    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>\n      <NetMetrics items={[\n        { label: tr('연결 클러스터', 'Clusters'), value: group.clusters.length, icon: 'server-line' },\n        { label: tr('점검 종료', 'Finished'), value: ended.length, total: group.clusters.length },\n        { label: tr('점검 성공', 'Successful checks'), value: checked, total: group.clusters.length, color: 'success.main' },\n        { label: tr('실패', 'Failed checks'), value: ended.filter(c => c.phase === 'failed' || group.polled.some(p => p.connection_id === c.connection_id && p.run?.status === 'failed')).length, color: 'error.main' },\n      ]} />\n      <NetSelect label={tr('클러스터', 'Cluster')} value={cluster} onChange={setCluster} options={[[ '',tr('모든 클러스터', 'All clusters') ], ...group.clusters.map((c): [string,string] => [c.connection_id,shownClusterName(c.connection_id,connectionId,clusterName,tAll('microsegPilot.plan.cluster.other'))])]} />\n      <OneLine text={summary} />\n"),
    ("      <Box role='list' aria-label={t('group.clusters')}>\n        {group.clusters.map(c => {\n          const p = group.polled.find(r => r.connection_id === c.connection_id)\n", "      <Box role='list' aria-label={t('group.clusters')}>\n        {group.clusters.filter(c => !cluster || cluster === c.connection_id).map(c => {\n          const p = group.polled.find(r => r.connection_id === c.connection_id)\n"),
    ("  return (\n    <Dialog open onClose={onClose} maxWidth='md' fullWidth aria-labelledby='microseg-check-title'>\n      <DialogTitle id='microseg-check-title' sx={ONE_LINE_SX}>{t('title')}</DialogTitle>\n", "  return (\n    <Dialog sx={netDialog} open onClose={onClose} maxWidth='lg' fullWidth aria-labelledby='microseg-check-title'>\n      <DialogTitle id='microseg-check-title' sx={ONE_LINE_SX}>{t('title')}</DialogTitle>\n"),
])

network_view('microseg/CheckRows.tsx', "import { netRow } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { netRow } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ("    <Box role='listitem' aria-label={`${label}: ${statusText}`} sx={{ borderBottom: 1, borderColor: 'divider' }}>\n      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minHeight: 44, minWidth: 0 }}>\n        <IconButton size='small' aria-expanded={open} aria-label={open ? tp('hideDetails') : tp('showDetails')} onClick={() => setOpen(v => !v)}>\n", "    <Box role='listitem' aria-label={`${label}: ${statusText}`} sx={{ borderBottom: 1, borderColor: 'divider' }}>\n      <Box sx={{ ...netRow, minHeight: 44, py: 0.5 }}>\n        <IconButton size='small' aria-expanded={open} aria-label={open ? tp('hideDetails') : tp('showDetails')} onClick={() => setOpen(v => !v)}>\n"),
    ("        <StatusGlyph status={row.status} />\n        <TruncatedText text={label} fontWeight={600} sx={{ flex: '0 0 auto', width: 200 }} />\n        <TruncatedText text={figure} color='text.secondary' sx={{ flex: '1 1 0', minWidth: 0 }} />\n        {row.id === 'drifts' && row.status === 'warn' && (\n", "        <StatusGlyph status={row.status} />\n        <TruncatedText text={label} fontWeight={600} sx={{ flex: '0 1 170px', minWidth: 0 }} />\n        <TruncatedText text={figure} color='text.secondary' sx={{ flex: '1 1 140px', minWidth: 0 }} />\n        {row.id === 'drifts' && row.status === 'warn' && (\n"),
    ("            <Tooltip key={step.index} title={full}>\n              <Box role='listitem' sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 32, minWidth: 0, borderBottom: 1, borderColor: 'divider' }}>\n                <Chip size='small' variant='outlined' color={OUTCOME_COLOR[step.outcome]} label={t(`outcome.${step.outcome}`)} sx={{ flexShrink: 0 }} />\n                <Typography noWrap variant='body2' fontWeight={600} sx={{ flex: '0 0 auto', width: 150 }}>{step.kind}</Typography>\n                <Typography noWrap variant='body2' color='text.secondary' sx={{ flex: '1 1 0', minWidth: 0 }}>{target}</Typography>\n", "            <Tooltip key={step.index} title={full}>\n              <Box role='listitem' sx={{ ...netRow, minHeight: 36, borderBottom: 1, borderColor: 'divider' }}>\n                <Chip size='small' variant='outlined' color={OUTCOME_COLOR[step.outcome]} label={t(`outcome.${step.outcome}`)} sx={{ flexShrink: 0 }} />\n                <Typography noWrap variant='body2' fontWeight={600} sx={{ flex: '0 1 125px', minWidth: 0 }}>{step.kind}</Typography>\n                <Typography noWrap variant='body2' color='text.secondary' sx={{ flex: '1 1 0', minWidth: 0 }}>{target}</Typography>\n"),
])


network_view('microseg/PlanDialog.tsx', "import { NetPanel, NetMetrics, netSplit, netDialog, useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { NetPanel, NetMetrics, netSplit, netDialog, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ('  // A disabled button shows no tooltip: why Apply is refused is said on the line, next to it.\n  const blockReason = group && !applyRuns && canWrite ? groupState.blockReason : null\n', '  // A disabled button shows no tooltip: why Apply is refused is said on the line, next to it.\n  const tr = useNetText()\n  const stepsByCluster = planPolled.map(p => planState(p.run, policy.version, policy.pending_changes, conflict))\n  const ready = stepsByCluster.length > 0 && stepsByCluster.every(state => state.showDiff)\n  const running = applyRuns ? applyPolled : planPolled\n  const blockReason = group && !applyRuns && canWrite ? groupState.blockReason : null\n'),
    ("    <>\n      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>\n        {error instanceof MicrosegApiError && error.code === 'CLUSTER_FIREWALL_OFF'\n", '    <>\n      <DialogContent>\n        <NetMetrics items={[\n          { label: tr(\'정책 버전\', \'Policy version\'), value: policy.version, icon: \'git-branch-line\' },\n          { label: tr(\'대상 클러스터\', \'Target clusters\'), value: planRuns?.length ?? \'—\', icon: \'server-line\' },\n          { label: tr(\'변경 단계\', \'Planned changes\'), value: ready ? stepsByCluster.reduce((n,p) => n + p.steps.length, 0) : \'—\', icon: \'list-check\' },\n          { label: tr(\'대상 VM\', \'Affected guests\'), value: ready ? stepsByCluster.reduce((n,p) => n + groupPlanSteps(p.steps).byGuest.length, 0) : \'—\', icon: \'computer-line\' },\n          { label: tr(\'방화벽 꺼짐 감지\', \'Disabled firewalls detected\'), value: Object.keys(firewall).length ? offIds.length : \'—\', color: \'warning.main\', icon: \'shield-line\' },\n        ]} />\n        <Box sx={netSplit}>\n        <NetPanel title={applyRuns ? tr(\'적용 결과\', \'Application result\') : tr(\'적용할 변경\', \'Changes to apply\')} icon="list-check">\n        <Box sx={{ display: \'flex\', flexDirection: \'column\', gap: 1.5, p: 1.5 }}>\n        {error instanceof MicrosegApiError && error.code === \'CLUSTER_FIREWALL_OFF\'\n'),
    ('          )}\n      </DialogContent>\n', '          )}\n        </Box>\n        </NetPanel>\n        <Box sx={{ display: \'grid\', gap: 1.5 }}>\n          <NetPanel title={tr(\'사전 점검\', \'Preflight\')} icon="shield-check-line">\n            <Box sx={{ p: 1.5, fontSize: 13 }}>\n              {tr(\'점검 결과 수신\', \'Checks received\')} · {Object.keys(firewall).length} / {planRuns?.length ?? \'—\'}\n              <Box sx={{ mt: 1 }}>{tr(\'방화벽 서비스 중지 노드\', \'Nodes with stopped firewall service\')} · {Object.keys(firewall).length ? Object.values(firewall).reduce((n, f) => n + f.serviceNodes.length, 0) : \'—\'}</Box>\n            </Box>\n          </NetPanel>\n          <NetPanel title={tr(\'실행 상태\', \'Run status\')} icon="pulse-line">\n            <Box sx={{ p: 1.5, fontSize: 13 }}>\n              {running.map(p => <Box key={p.connection_id} sx={{ mb: 1 }}>\n                {nameOf(p.connection_id)} · {p.run?.status === \'failed\' || p.error || p.fatal ? tr(\'실패\', \'Failed\') : p.run?.status === \'done\' ? tr(\'완료\', \'Complete\') : p.run?.status === \'running\' ? tr(\'진행 중\', \'In progress\') : tr(\'대기\', \'Waiting\')}\n              </Box>)}\n              {!applyRuns && <Typography variant="body2" color="text.secondary">{tr(\'변경한 규칙에 따라 기존 연결이 끊길 수 있습니다. 적용할 대상과 변경 내용을 확인하세요.\', \'Rule changes can interrupt existing connections. Check the targets and changes before applying.\')}</Typography>}\n            </Box>\n          </NetPanel>\n        </Box>\n        </Box>\n      </DialogContent>\n'),
    ("  return (\n    <Dialog open={open} onClose={onClose} maxWidth='md' fullWidth aria-labelledby='microseg-plan-title'>\n      <DialogTitle id='microseg-plan-title' sx={ONE_LINE_SX}>{t('title')}</DialogTitle>\n", "  return (\n    <Dialog sx={netDialog} open={open} onClose={onClose} maxWidth='lg' fullWidth aria-labelledby='microseg-plan-title'>\n      <DialogTitle id='microseg-plan-title' sx={ONE_LINE_SX}>{t('title')}</DialogTitle>\n"),
])


network_view('microseg/GuestPanel.tsx', "import { NetSelect, netCard, netHead, netRow, useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { NetSelect, netCard, netHead, netRow, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ('  const format = useFormatter()\n  const { parsed, raw } = line\n', '  const format = useFormatter()\n  const tr = useNetText()\n  const { parsed, raw } = line\n'),
    ("            <TruncatedText text={lineSummary(parsed)} variant='caption' sx={{ flex: '1 1 0', minWidth: 0 }} />\n          </>\n", '            <TruncatedText text={lineSummary(parsed)} variant=\'caption\' sx={{ flex: \'1 1 0\', minWidth: 0 }} />\n            <IconButton size="small" aria-label={tr(\'기록 원문\', \'Raw entry\')} onClick={() => onOpen(line)}><i className="ri-file-text-line" style={{ fontSize: 15 }} /></IconButton>\n          </>\n'),
    ("  const [query, setQuery] = useState('')\n  const searching = query.trim() !== ''\n  const [hideNoise, setHideNoise] = useState(true)\n", "  const [query, setQuery] = useState('')\n  const tr = useNetText()\n  const [verdict, setVerdict] = useState('')\n  const searching = !!verdict || query.trim() !== ''\n  const [hideNoise, setHideNoise] = useState(true)\n"),
    ('  const block = useMemo(() => newestFirst(searchRead?.data ?? null).filter(keep), [searchRead, keep])\n  const found = useMemo(() => matchLines(block, query), [block, query])\n\n', "  const block = useMemo(() => newestFirst(searchRead?.data ?? null).filter(keep), [searchRead, keep])\n  const decision = (line: Line) => {\n    const action = line.parsed?.action\n    return action === 'ACCEPT' ? 'allow' : action === 'DROP' || action === 'REJECT' ? 'block' : 'other'\n  }\n  const found = useMemo(() => matchLines(block, query).filter(line => !verdict || decision(line) === verdict), [block, query, verdict])\n\n"),
    ('  )\n  const scanned = searchRead?.data?.lines.length ?? 0\n', '  )\n  const counted = live && liveState ? liveState.lines : blockMode ? block : newestFirst(pageRead?.data ?? null)\n  const scanned = searchRead?.data?.lines.length ?? 0\n'),
    ("    <PanelFrame label={t('label', { name: guest.name })} width={400} header={header}>\n      <GuestIPFilterSection connectionId={connectionId} guest={{ connectionId: conn, type: guest.type, vmid: guest.vmid, name: guest.name }} />\n", '    <PanelFrame label={t(\'label\', { name: guest.name })} width={400} header={header}>\n      <Box sx={{ ...netCard, mb: 1.5, p: 1.25, fontSize: 13 }}>\n        <Box sx={{ ...netRow, mb: 0.75 }}><b>{tr(\'VM 주소\',\'VM addresses\')}</b>{guest.ips?.join(\' · \') || \'—\'}</Box>\n        <Box sx={{ color: \'text.secondary\', fontSize: 12 }}>\n          {tr(\'현재 읽은 기록\', \'Loaded log lines\')} · {head?.data ? counted.length : \'—\'}\n          {\' · \'}{tr(\'차단\', \'Blocked\')} {head?.data ? counted.filter(l => decision(l) === \'block\').length : \'—\'}\n          {\' · \'}{tr(\'허용\', \'Allowed\')} {head?.data ? counted.filter(l => decision(l) === \'allow\').length : \'—\'}\n        </Box>\n      </Box>\n      <Box sx={{ display: \'grid\', containerType: \'inline-size\', gap: 1.25, \'& > section\': { ...netCard, \'& > div:first-of-type\': netHead, \'& > div:nth-of-type(2)\': { px: 1 } },\n        \'@container (min-width: 760px)\': { \'& > section\': { gridRow: 1 }, \'& > [data-section="guest.log"]\': { gridColumn: 1 } } }}>\n      <GuestIPFilterSection connectionId={connectionId} guest={{ connectionId: conn, type: guest.type, vmid: guest.vmid, name: guest.name }} />\n'),
    ("        />\n        <Tooltip title={t('hideNoiseTip', { count: format.number(SEARCH_LINES) })} placement='left' disableInteractive describeChild>\n", "        />\n        <Box sx={netRow}>\n        <NetSelect label={tr('판정', 'Verdict')} value={verdict} onChange={v => { setVerdict(v); setPage(0) }}\n          options={[[ '', tr('모든 판정', 'All verdicts') ], ['block', tr('차단', 'Blocked')], ['allow', tr('허용', 'Allowed')], ['other', tr('기타', 'Other')]]} />\n        <Tooltip title={t('hideNoiseTip', { count: format.number(SEARCH_LINES) })} placement='left' disableInteractive describeChild>\n"),
    ('        </Tooltip>\n        <div ref={anchor} />\n', '        </Tooltip>\n        </Box>\n        <div ref={anchor} />\n'),
    ('      </PanelSection>\n      {opened?.parsed && <GuestLogLineDialog guest={guest} line={opened.parsed} lineKey={opened.key} onClose={() => setOpened(null)} />}\n', '      </PanelSection>\n      </Box>\n      {opened?.parsed && <GuestLogLineDialog guest={guest} line={opened.parsed} lineKey={opened.key} onClose={() => setOpened(null)} />}\n'),
])


network_view('microseg/DriftsPanel.tsx', "import { NetMetrics, NetSearch, NetSelect, NetPanel, netCard, netHead, netSplit, useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { NetMetrics, NetSearch, NetSelect, NetPanel, netCard, netHead, netSplit, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ('  rowKey: (drift: ClusterDrift) => string\n  selectedKeys: ReadonlySet<string>\n', '  rowKey: (drift: ClusterDrift) => string\n  open: boolean\n  toggleOpen: () => void\n  selectedKeys: ReadonlySet<string>\n'),
    ('/** One kind of drift: a header row (chevron, kind chip, "Running guests in no zone (10)", group checkbox), its rows ten per page. */\nfunction DriftGroupBody({ group, render, rowKey, selectedKeys, onSelectAll }: GroupProps) {\n  const t = useTranslations(\'microsegPilot.drifts\')\n  const tk = useTranslations(\'microsegPilot.drifts.kind\')\n  const [open, setOpen] = useState(true)\n  const paged = usePaged(group.drifts)\n', '/** One kind of drift: a header row (chevron, kind chip, "Running guests in no zone (10)", group checkbox), its rows ten per page. */\nfunction DriftGroupBody({ group, render, rowKey, open, toggleOpen, selectedKeys, onSelectAll }: GroupProps) {\n  const t = useTranslations(\'microsegPilot.drifts\')\n  const tk = useTranslations(\'microsegPilot.drifts.kind\')\n  const paged = usePaged(group.drifts)\n'),
    ("          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>\n            <IconButton size='small' aria-expanded={open} aria-label={open ? t('foldGroup') : t('unfoldGroup')} onClick={() => setOpen(v => !v)}>\n              <i className={open ? 'ri-arrow-down-s-line' : 'ri-arrow-right-s-line'} />\n", "          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>\n            <IconButton size='small' aria-expanded={open} aria-label={open ? t('foldGroup') : t('unfoldGroup')} onClick={toggleOpen}>\n              <i className={open ? 'ri-arrow-down-s-line' : 'ri-arrow-right-s-line'} />\n"),
    ('  const { canWriteSome: canWrite } = useMicrosegClusterWrite()\n  const [showIgnored, setShowIgnored] = useState(false)\n', "  const { canWriteSome: canWrite } = useMicrosegClusterWrite()\n  const tr = useNetText()\n  const [folded, setFolded] = useState<Set<string>>(new Set())\n  const [query, setQuery] = useState('')\n  const [zone, setZone] = useState('')\n  const [showIgnored, setShowIgnored] = useState(false)\n"),
    ('  }, [filterZone, guests, policy.policy.tag_prefix])\n  const visible = useMemo(\n    () => (drifts ?? []).filter(d => (showIgnored || !ignoredOf(d))\n', '  }, [filterZone, guests, policy.policy.tag_prefix])\n  const scoped = useMemo(\n    () => (drifts ?? []).filter(d => (showIgnored || !ignoredOf(d))\n'),
    ('  )\n  const counts = useMemo(() => kindCounts(visible), [visible])\n', "  )\n  const visible = useMemo(() => scoped.filter(d => {\n    const guest = d.guest ? guestsById.get(driftGuestId(d)!) : null\n    const assigned = zoneOfDrift(d, policy.zones)\n    const selectedZone = policy.zones.find(z => z.id === zone)\n    if (selectedZone && assigned?.id !== zone && !guest?.tags.some(tag => tag.toLowerCase() === (policy.policy.tag_prefix + selectedZone.name).toLowerCase())) return false\n    return [guest?.name, d.guest?.vmid, d.guest?.node, d.detail?.name, d.object, assigned?.name].join(' ').toLowerCase().includes(query.trim().toLowerCase())\n  }), [scoped, query, zone, policy, guestsById])\n  const counts = useMemo(() => kindCounts(visible), [visible])\n"),
    ('\n  const renderRow = (drift: ClusterDrift) => {\n', '\n  const focus = chosen.at(-1)\n  const countKind = (kind: string) => scoped.filter(d => d.kind === kind).length\n  const renderRow = (drift: ClusterDrift) => {\n'),
    ("  return (\n    <Box sx={{ px: 3, pb: 3, flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>\n      {!shared && !!error && <MicrosegErrorAlert error={error} onRetry={reload} />}\n      <ClusterUnreadLines errors={failed} tabConnection={connectionId} clusterName={clusterName} />\n      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 40, flexWrap: 'wrap', mb: 1 }}>\n        <Typography variant='body2' color='text.secondary' sx={{ flex: '1 1 200px', minWidth: 0 }}>{asOf}</Typography>\n", '  return (\n    <Box sx={{ px: 1.5, pb: 2, flex: 1, display: \'flex\', flexDirection: \'column\', minHeight: 0, overflow: \'auto\' }}>\n      {!waiting && <NetMetrics items={[\n        { label: tr(\'설정 불일치\', \'Configuration drifts\'), value: scoped.length, icon: \'alert-line\', color: \'warning.main\' },\n        { label: tr(\'영역 미배정\', \'Unassigned guests\'), value: countKind(\'unzoned_running\'), total: scoped.length },\n        { label: tr(\'VM 방화벽 꺼짐\', \'Guest firewall disabled\'), value: countKind(\'nic_firewall_off\'), color: \'error.main\', total: scoped.length },\n        { label: tr(\'IP 필터 꺼짐\', \'IP filtering disabled\'), value: countKind(\'ipfilter_off\'), total: scoped.length },\n        { label: tr(\'주소 확인\', \'Check addresses\'), value: countKind(\'ipfilter_address_held\') + countKind(\'ipfilter_list_changed\'), total: scoped.length },\n        { label: tr(\'무시한 항목\', \'Ignored items\'), value: ignoredCount, icon: \'eye-off-line\' },\n      ]} />}\n      {!shared && !!error && <MicrosegErrorAlert error={error} onRetry={reload} />}\n      <ClusterUnreadLines errors={failed} tabConnection={connectionId} clusterName={clusterName} />\n      <Box sx={{ ...netHead, mb: 1 }}>\n        <NetSearch label={tr(\'VM 또는 노드 검색\', \'Search VM or node\')} value={query} onChange={v => { setQuery(v); setSelected(new Set()) }} />\n        {!filterZone && <NetSelect label={tr(\'영역\', \'Zone\')} value={zone} onChange={v => { setZone(v); setSelected(new Set()) }} options={[[ \'\',tr(\'전체 영역\',\'All zones\') ], ...policy.zones.map((z): [string,string] => [z.id,z.name])]} />}\n        <Button size="small" onClick={() => setFolded(new Set())}>{tr(\'모두 펼치기\',\'Expand all\')}</Button>\n        <Button size="small" onClick={() => setFolded(new Set(counts.map(c => c.kind)))}>{tr(\'모두 접기\',\'Collapse all\')}</Button>\n        <Typography variant=\'body2\' color=\'text.secondary\' sx={{ flex: \'1 1 200px\', minWidth: 0 }}>{asOf}</Typography>\n'),
    ("      {waiting && <Alert severity='info' sx={{ '& .MuiAlert-message': { minWidth: 0 } }}>{tm('waitingFirstCheck')}</Alert>}\n      {!waiting && !error && visible.length === 0 && <Alert severity='success' sx={{ '& .MuiAlert-message': { minWidth: 0 } }}>{t('empty')}</Alert>}\n      {!waiting && visible.length > 0 && (\n", '      {waiting && <Alert severity=\'info\' sx={{ \'& .MuiAlert-message\': { minWidth: 0 } }}>{tm(\'waitingFirstCheck\')}</Alert>}\n      {!waiting && !error && !visible.length && (query || zone) && <Alert severity="info">{tr(\'검색 결과가 없습니다.\', \'No matches.\')}</Alert>}\n      {!waiting && !error && !query && !zone && visible.length === 0 && <Alert severity=\'success\' sx={{ \'& .MuiAlert-message\': { minWidth: 0 } }}>{t(\'empty\')}</Alert>}\n      {!waiting && visible.length > 0 && (\n'),
    ("          {/* The groups scroll inside the sub-tab; the bulk bar stays pinned under them. */}\n          <Box data-testid='drift-scroll' sx={{ flex: '1 1 0', minHeight: 240, overflow: 'auto' }}>\n            <Table size='small' stickyHeader aria-label={t('tableLabel')} sx={{ '& td, & th': { px: 1 } }}>\n", "          {/* The groups scroll inside the sub-tab; the bulk bar stays pinned under them. */}\n          <Box sx={{ ...netSplit, gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: focus ? 'minmax(0,1fr) 300px' : 'minmax(0,1fr)' }, flex: '1 0 260px', alignItems: 'stretch', minHeight: 260 }}>\n          <Box data-testid='drift-scroll' sx={{ ...netCard, minHeight: 240, overflow: 'auto' }}>\n            <Table size='small' stickyHeader aria-label={t('tableLabel')} sx={{ '& td, & th': { px: 1 } }}>\n"),
    ('              {groups.map(group => (\n                <DriftGroupBody key={group.kind} group={group} render={renderRow} rowKey={rowKey} selectedKeys={selected} onSelectAll={select} />\n              ))}\n', '              {groups.map(group => (\n                <DriftGroupBody key={group.kind} group={group} open={!folded.has(group.kind)} toggleOpen={() => setFolded(prev => {\n                  const next = new Set(prev)\n                  if (!next.delete(group.kind)) next.add(group.kind)\n                  return next\n                })} render={renderRow} rowKey={rowKey} selectedKeys={selected} onSelectAll={select} />\n              ))}\n'),
    ("          </Box>\n          {chosen.length > 0 && (\n            <Box data-testid='drift-bulk' sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, minHeight: 40, px: 1.5, mt: 1, flexShrink: 0, borderRadius: 1, bgcolor: 'action.selected' }}>\n              <Typography variant='body2' fontWeight={600} sx={{ flex: '1 1 auto' }}>{t('bulkSelected', { count: chosen.length })}</Typography>\n", '          </Box>\n          {focus && <NetPanel title={tr(\'대상 상세\',\'Target details\')} icon="computer-line" sx={{ overflowY: \'auto\' }}>\n            <Box sx={{ p: 1.5, fontSize: 13 }}>\n              <b>{subjectOf(focus)}</b>\n              <Box sx={{ my: 1, color: \'text.secondary\' }}>{[shared && nameOf(focus.connection_id), focus.guest?.node, sinceOf(focus.connection_id)].filter(Boolean).join(\' · \')}</Box>\n              <b>{labelOf(focus).title}</b>\n              {[labelOf(focus).detail, labelOf(focus).hint, labelOf(focus).note].map((text,i) => text && <Box sx={{ mt: 1 }} key={i}>{text}</Box>)}\n            </Box>\n          </NetPanel>}\n          </Box>\n          {chosen.length > 0 && (\n            <Box data-testid=\'drift-bulk\' sx={{ display: \'flex\', flexWrap: \'wrap\', alignItems: \'center\', gap: 1, minHeight: 40, px: 1.5, mt: 1, flexShrink: 0, borderRadius: \'3px\', bgcolor: \'action.selected\' }}>\n              <Typography variant=\'body2\' fontWeight={600} sx={{ flex: \'1 1 auto\' }}>{t(\'bulkSelected\', { count: chosen.length })}</Typography>\n'),
])


network_view('microseg/ObservationPanel.test.tsx', "    expect(within(exceptionDialog).getByTestId('exception-services-value').textContent).toBe('PostgreSQL')", [
    ("    expect(within(exceptionDialog).getByTestId('exception-destinations-value').textContent).toContain('db-01')\n    expect(within(exceptionDialog).getByText('PostgreSQL')).toBeTruthy()\n\n", "    expect(within(exceptionDialog).getByTestId('exception-destinations-value').textContent).toContain('db-01')\n    expect(within(exceptionDialog).getByTestId('exception-services-value').textContent).toBe('PostgreSQL')\n\n"),
    ("    expect(within(exceptionDialog).getByTestId('exception-destinations-value').textContent).toContain('db-01')\n    expect(within(exceptionDialog).getByText('PostgreSQL')).toBeTruthy()\n    fireEvent.click(within(exceptionDialog).getByRole('button', { name: 'Cancel' }))\n", "    expect(within(exceptionDialog).getByTestId('exception-destinations-value').textContent).toContain('db-01')\n    expect(within(exceptionDialog).getByTestId('exception-services-value').textContent).toBe('PostgreSQL')\n    fireEvent.click(within(exceptionDialog).getByRole('button', { name: 'Cancel' }))\n"),
])

network_view('microseg/ObservationPanel.tsx', "import { NetMetrics, NetSearch, NetPanel, netSplit, netHead, netCard, useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("\nimport { useMemo, useState } from 'react'\nimport { Alert, Box, CircularProgress, Typography } from '@mui/material'\nimport { useTranslations } from 'next-intl'\n\nimport { rowCluster } from '@/lib/microseg/pendingChanges'\n", "\nimport { NetMetrics, NetSearch, NetPanel, netSplit, netHead, netCard, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\nimport { useMemo, useState } from 'react'\nimport { Alert, Button, Box, CircularProgress, Typography } from '@mui/material'\nimport { useTranslations } from 'next-intl'\n\nimport { serviceLabelIn } from '@/lib/network/serviceNames'\nimport { rowCluster } from '@/lib/microseg/pendingChanges'\n"),
    ("  const [unknownSource, setUnknownSource] = useState(() => observationFocus?.source === 'unknown')\n  const [page, setPage] = useState(0)\n", "  const [unknownSource, setUnknownSource] = useState(() => observationFocus?.source === 'unknown')\n  const tr = useNetText()\n  const [query, setQuery] = useState('')\n  const [page, setPage] = useState(0)\n"),
    ('  const zonesById = useMemo(() => new Map(policy.zones.map(z => [z.id, z])), [policy.zones])\n  const rows = useMemo(() => (data ?? []).slice(0, OBSERVATION_PAGE_SIZE), [data])\n  const hasNext = (data?.length ?? 0) > OBSERVATION_PAGE_SIZE\n', "  const zonesById = useMemo(() => new Map(policy.zones.map(z => [z.id, z])), [policy.zones])\n  const pageRows = useMemo(() => (data ?? []).slice(0, OBSERVATION_PAGE_SIZE), [data])\n  const rows = pageRows.filter(r => !query.trim() || [r.src_ip, r.dst_ip, r.proto, r.dport, serviceLabelIn(r.proto, r.dport, new Set()),\n    zonesById.get(r.src_zone_id)?.name, zonesById.get(r.dst_zone_id)?.name, guestName(r.src_ip), guestName(r.dst_ip)]\n    .join(' ').toLowerCase().includes(query.trim().toLowerCase()))\n  const hasNext = (data?.length ?? 0) > OBSERVATION_PAGE_SIZE\n"),
    ('\n  if (inbox) {\n', '\n  const review = chosen.at(-1) ?? pending[0]\n  const hits = rows.reduce((sum, r) => sum + r.hits, 0)\n  if (inbox) {\n'),
    ('    <Box sx={{ px: 3, pb: 3 }}>\n      <ObservationFilters values={filters} zones={policy.zones} onChange={changeFilters} clusters={clusterOptions} />\n      {filters.zone && <ZoneFilterBanner connectionId={connectionId} clusterIds={ids} policy={policy} zoneId={filters.zone} />}\n', "    <Box sx={{ px: 3, pb: 3 }}>\n      {data && <NetMetrics items={[\n        { label: tr('결정할 통신','Pending decisions'), value: rows.filter(r => r.status === 'pending').length, hint: tr('현재 페이지','Current page'), icon: 'inbox-line' },\n        { label: tr('차단 종류','Blocked flows'), value: rows.filter(r => r.kind === 'blocked').length, color: 'error.main', total: rows.length, icon: 'forbid-line' },\n        { label: tr('적용 시 차단','Would block'), value: rows.filter(r => r.kind === 'would_block').length, total: rows.length, color: 'warning.main' },\n        { label: tr('미확인 출발지','Unknown sources'), value: new Set(rows.filter(r => r.direction !== 'out' && !r.src_zone_id && r.src_ip).map(r => r.src_ip)).size, icon: 'question-line' },\n        { label: tr('통신 횟수','Observed hits'), value: hits, icon: 'pulse-line' },\n        { label: tr('처리됨','Resolved flows'), value: rows.filter(r => r.status !== 'pending').length, total: rows.length, color: 'success.main', icon: 'check-line' },\n      ]} />}\n      <Box sx={{ ...netCard, p: 1.5, mb: 1.5 }}>\n      <ObservationFilters values={filters} zones={policy.zones} onChange={changeFilters} clusters={clusterOptions} />\n      <NetSearch label={tr('현재 쪽 영역, 주소, 서비스 검색','Search this page by zone, address or service')} value={query} onChange={v => { setQuery(v); setSelected(new Set()) }} />\n      </Box>\n      {filters.zone && <ZoneFilterBanner connectionId={connectionId} clusterIds={ids} policy={policy} zoneId={filters.zone} />}\n"),
    ("      {/* Allow the legend, bulk actions and pager to wrap on narrow screens. */}\n      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, minHeight: 40, flexWrap: 'wrap' }}>\n        <ObservationLegend onOpenSettings={onOpenSettings} />\n", '      {/* Allow the legend, bulk actions and pager to wrap on narrow screens. */}\n      <Box sx={netHead}>\n        <ObservationLegend onOpenSettings={onOpenSettings} />\n'),
    ("          {rows.length === 0 ? error ? null : (\n            <Typography color='text.secondary' sx={{ py: 2 }}>{t('empty')}</Typography>\n          ) : (\n            // MOAVI: 표는 흰 카드 안에 (페이지 바탕과 구분)\n            <Box sx={moaviView ? { bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: 3, overflow: 'hidden' } : undefined}>\n            <ObservationTable\n", "          {rows.length === 0 ? error ? null : (\n            <Typography color='text.secondary' sx={{ py: 2 }}>{query ? tr('이 페이지에 검색 결과가 없습니다.', 'No matches on this page.') : t('empty')}</Typography>\n          ) : (\n            <Box sx={{ ...netSplit, gridTemplateColumns: { xs: 'minmax(0,1fr)', xl: review ? 'minmax(0,1fr) 300px' : 'minmax(0,1fr)' } }}>\n            <Box sx={{ ...netCard, overflow: 'auto' }}>\n            <ObservationTable\n"),
    ('            />\n            </Box>\n', '            />\n            </Box>\n            {review && <NetPanel title={tr(\'통신 검토\',\'Traffic review\')} icon="route-line">\n              <Box sx={{ p: 1.5, fontSize: 13 }}>\n                <b>{endName(review.src_zone_id, review.src_ip)} → {destinationName(review, zonesById, guestName, t as (key: string) => string)}</b>\n                <Box sx={{ my: 1 }}>{serviceLabelIn(review.proto, review.dport, new Set())} · {review.hits.toLocaleString()} {tr(\'회\',\'hits\')}</Box>\n                <Box sx={{ color: \'text.secondary\', mb: 1 }}>{review.kind === \'blocked\'\n                  ? tr(\'방화벽이 막은 통신입니다. 용도를 확인한 뒤 허용 여부를 결정하세요.\', \'The firewall blocked this traffic. Check its purpose before allowing it.\')\n                  : tr(\'현재는 지나가지만 정책을 적용하면 차단됩니다.\', \'This traffic passes now but will be blocked on enforcement.\')}</Box>\n                <Button size="small" variant="outlined" onClick={() => setDetail(review)}>{tr(\'주소와 처리 방법 보기\', \'Review addresses and actions\')}</Button>\n              </Box>\n            </NetPanel>}\n            </Box>\n'),
])


network_view('flows/FlowsTab.tsx', "import { NetMetrics, NetPanel, NetSearch, NetSelect, netDialog, netHead, netSplit, useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { NetMetrics, NetPanel, NetSearch, NetSelect, netDialog, netHead, netSplit, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ('  } | null>(null)\n  const [agentsLoading, setAgentsLoading] = useState(true)\n', "  } | null>(null)\n  const tr = useNetText()\n  const [agentQuery, setAgentQuery] = useState('')\n  const [agentState, setAgentState] = useState('')\n  const [targetNode, setTargetNode] = useState('')\n  const [agentsLoading, setAgentsLoading] = useState(true)\n"),
    ('  // the collector keeps an agent forever, also after the node was reconfigured.\n  const unmatchedAgents = (status?.agents || []).filter(a => a.active && !nodeAgents.some(n => n.ip === a.agent_ip))\n', "  // the collector keeps an agent forever, also after the node was reconfigured.\n  const agentChip = (agent: typeof nodeAgents[number]) => telemetryChip(agent, telemetryOf(health, agent), collectorEnabled)\n  const agentStates = new Map(nodeAgents.map(agent => {\n    const chip = agentChip(agent)\n    return [chip.kind, t('networkFlows.' + chip.labelKey)] as const\n  }))\n  const agentKey = (agent: typeof nodeAgents[number]) => JSON.stringify([agent.connectionId, agent.node])\n  const configurable = nodeAgents.filter(agent => agent.hasOvs)\n  const selectedNode = configurable.find(agent => agentKey(agent) === targetNode)\n  const visibleAgents = nodeAgents.filter(a => (!agentState || agentChip(a).kind === agentState)\n    && [a.node, a.ip, a.connectionName].join(' ').toLowerCase().includes(agentQuery.trim().toLowerCase()))\n  const samples = status?.agents?.filter(a => a.active).reduce((sum,a) => sum + a.sample_count, 0)\n  const rates = new Set(nodeAgents.filter(a => a.sflowConfigured && a.sflowSampling > 0).map(a => a.sflowSampling))\n  const unmatchedAgents = (status?.agents || []).filter(a => a.active && !nodeAgents.some(n => n.ip === a.agent_ip))\n"),
    ('          {!agentsLoading && nodeAgents.length > 0 && (\n            <Card variant="outlined" sx={{ ...panelSx(\'#1D9E75\'), \'--moavi-panel-line\': theme.palette.mode === \'dark\' ? \'rgba(255,255,255,0.16)\' : \'#C9D1DD\', \'--moavi-panel-head\': theme.palette.mode === \'dark\' ? \'rgba(255,255,255,0.05)\' : \'#EEF2F7\' }}>\n              <CardContent sx={{ p: 0, \'&:last-child\': { pb: 0 } }}>\n                <Box\n                  sx={{ display: \'flex\', alignItems: \'center\', justifyContent: \'space-between\', px: 2, minHeight: 46, cursor: \'pointer\', userSelect: \'none\', bgcolor: \'var(--moavi-panel-head)\', \'&:hover\': { bgcolor: \'action.hover\' } }}\n                  onClick={() => setAgentsExpanded(prev => !prev)}\n                >\n                  <Box sx={{ display: \'flex\', alignItems: \'center\', gap: 1 }}>\n                    <i className="ri-radar-line" style={{ fontSize: 18, color: \'#1D9E75\' }} />\n                    <Typography sx={panelTitleSx}>\n', '          {!agentsLoading && nodeAgents.length > 0 && (\n            <Card variant="outlined" sx={{ ...panelSx(\'#1D9E75\'), borderRadius: \'3px\', \'--moavi-panel-line\': theme.palette.mode === \'dark\' ? \'rgba(255,255,255,0.16)\' : \'#C9D1DD\', \'--moavi-panel-head\': theme.palette.mode === \'dark\' ? \'rgba(255,255,255,0.05)\' : \'#EEF2F7\' }}>\n              <CardContent sx={{ p: 0, \'&:last-child\': { pb: 0 } }}>\n                <Box\n                  sx={{ ...netHead, justifyContent: \'space-between\', cursor: \'pointer\' }}\n                  onClick={() => setAgentsExpanded(prev => !prev)}\n                >\n                  <Box component="button" type="button" aria-expanded={agentsExpanded} sx={{ display: \'flex\', alignItems: \'center\', flexWrap: \'wrap\', gap: 1, color: \'inherit\', bgcolor: \'transparent\', cursor: \'pointer\', border: 0 }}>\n                    <i className="ri-radar-line"  style={{ fontSize: 18, color: \'#1D9E75\' }} />\n                    <Typography sx={panelTitleSx}>\n'),
    ("                  </Box>\n                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>\n                    {collectorEnabled && nodeAgents.some(n => n.hasOvs && n.sflowConfigured) && (\n", "                  </Box>\n                  <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>\n                    {collectorEnabled && nodeAgents.some(n => n.hasOvs && n.sflowConfigured) && (\n"),
    ('                <Collapse in={agentsExpanded}>\n                  <TableContainer sx={{ px: 1, pb: 1.5 }}>\n', '                <Collapse in={agentsExpanded}>\n                  <Box sx={{ p: 1.5 }}>\n                  <NetMetrics items={[\n                    { label: tr(\'전체 노드\', \'Total nodes\'), value: nodeAgents.length, icon: \'server-line\' },\n                    { label: tr(\'수신 중\', \'Receiving now\'), value: health?.agents ? nodeAgents.filter(a => agentChip(a).kind === \'receiving\').length : \'—\', total: nodeAgents.length, color: \'success.main\' },\n                    { label: tr(\'수신 대기\', \'Awaiting data\'), value: health?.agents ? nodeAgents.filter(a => agentChip(a).kind === \'awaiting\').length : \'—\', total: nodeAgents.length, color: \'warning.main\', icon: \'time-line\' },\n                    { label: tr(\'수신 표본\', \'Collected samples\'), value: samples ?? \'—\', icon: \'pulse-line\' },\n                    { label: tr(\'표본 비율\', \'Sampling ratio\'), value: rates.size === 1 ? \'1 : \' + [...rates][0].toLocaleString() : rates.size ? tr(\'노드별 상이\', \'Varies by node\') : \'—\' },\n                    { label: tr(\'미연결 에이전트\', \'Unmatched agents\'), value: status?.agents ? unmatchedAgents.length : \'—\', icon: \'link-unlink\' },\n                  ]} />\n                  <Box sx={netSplit}>\n                  <NetPanel title={tr(\'노드 수신 상태\', \'Node reception\')} icon="server-line" action={<>\n                    <NetSearch label={tr(\'노드, 주소 검색\', \'Search node or IP\')} value={agentQuery} onChange={setAgentQuery} />\n                    <NetSelect label={tr(\'수신 상태\',\'Reception state\')} value={agentState} onChange={setAgentState} options={[[ \'\', tr(\'모든 상태\', \'All states\') ], ...agentStates.entries()]} />\n                  </>}>\n                  <TableContainer sx={{ px: 1, pb: 1.5 }}>\n'),
    ('                      <TableBody>\n                        {Array.from(new Set(nodeAgents.map(a => a.connectionName))).map((connName) => {\n                          const connAgents = nodeAgents.filter(a => a.connectionName === connName)\n                          const multipleConnections = new Set(nodeAgents.map(a => a.connectionName)).size > 1\n', '                      <TableBody>\n                        {Array.from(new Set(visibleAgents.map(a => a.connectionName))).map((connName) => {\n                          const connAgents = visibleAgents.filter(a => a.connectionName === connName)\n                          const multipleConnections = new Set(nodeAgents.map(a => a.connectionName)).size > 1\n'),
    ("                            ...connAgents.map((agent) => (\n                              <TableRow key={agent.ip}>\n                                <TableCell sx={{ py: 0.75, fontSize: '0.8rem' }}>\n", "                            ...connAgents.map((agent) => (\n                              <TableRow key={agentKey(agent)} selected={agent === selectedNode} hover>\n                                <TableCell sx={{ py: 0.75, fontSize: '0.8rem' }}>\n"),
    ('                                    <img src={theme.palette.mode === \'dark\' ? \'/images/proxmox-logo-dark.svg\' : \'/images/proxmox-logo.svg\'} alt="" style={{ width: 14, height: 14, opacity: 0.7 }} />\n                                    {agent.node}\n                                  </Box>\n', '                                    <img src={theme.palette.mode === \'dark\' ? \'/images/proxmox-logo-dark.svg\' : \'/images/proxmox-logo.svg\'} alt="" style={{ width: 14, height: 14, opacity: 0.7 }} />\n                                    <Button size="small" color="inherit" disabled={!agent.hasOvs} onClick={() => setTargetNode(agentKey(agent))}>{agent.node}</Button>\n                                  </Box>\n'),
    ('                  </TableContainer>\n                </Collapse>\n', '                  </TableContainer>\n                  {!visibleAgents.length && <Box sx={{ p: 2 }}>{t(\'networkFlows.noSearchMatch\')}</Box>}\n                  </NetPanel>\n                  <Box sx={{ display: \'grid\', gridTemplateColumns: \'minmax(0,1fr)\', gap: 1.5 }}>\n                    <NetPanel title={tr(\'수집기 설정\',\'Collector settings\')} icon="equalizer-line">\n                      <Box sx={{ p: 1.5, display: \'grid\', gap: 1.5 }}>\n                        <NetSelect label={tr(\'구성 대상\', \'Configuration target\')} value={targetNode} onChange={setTargetNode}\n                          options={[[ \'\',tr(\'미구성 노드 전체\',\'All unconfigured nodes\') ], ...configurable.map((a): [string, string] => [agentKey(a), a.connectionName + \' · \' + a.node])]} />\n                        <TextField size="small" label={t(\'networkFlows.collectorTarget\')} value={collectorTarget} onChange={e => setCollectorTarget(e.target.value)} />\n                        <NumericTextField size="small" type="number" label={t(\'networkFlows.sampling\')} value={samplingRate} onChange={setSamplingRate} fallback={512} min={SFLOW_MIN_SAMPLING} />\n                        <Button variant="outlined" disabled={configuringNodes || (targetNode ? !selectedNode : !configurable.some(a => !a.sflowConfigured))}\n                          onClick={() => { handleOpenConfigDialog(); if (selectedNode) setConfigSingleNode(selectedNode) }}>{tr(\'구성 대상 확인\', \'Review configuration\')}</Button>\n                      </Box>\n                    </NetPanel>\n                    <NetPanel title={tr(\'수신 진단\',\'Reception diagnostics\')} icon="pulse-line">\n                      <Box sx={{ p: 1.5, fontSize: 13 }}>\n                        {tr(\'경보\',\'Alerts\')} · {health?.alerts_enabled == null ? \'—\' : health.alerts_enabled ? tr(\'켜짐\',\'On\') : tr(\'꺼짐\',\'Off\')}\n                        {health?.evaluated_at && <div>{tr(\'확인 시각\', \'Checked\')} · {new Date(health.evaluated_at).toLocaleString()}</div>}\n                        {nodeAgents.filter(a => [\'missing\',\'awaiting\',\'identity_unknown\'].includes(agentChip(a).kind)).map(a =>\n                          <Box key={agentKey(a)} sx={{ mt: 1 }}>{a.node} · {t(\'networkFlows.\' + agentChip(a).labelKey)}</Box>)}\n                      </Box>\n                    </NetPanel>\n                  </Box>\n                  </Box>\n                  </Box>\n                </Collapse>\n'),
    ('      {/* Configure sFlow Dialog */}\n      <Dialog open={configDialogOpen} onClose={() => setConfigDialogOpen(false)} maxWidth="sm" fullWidth>\n        <DialogTitle sx={{ display: \'flex\', alignItems: \'center\', gap: 1 }}>\n', '      {/* Configure sFlow Dialog */}\n      <Dialog sx={netDialog} open={configDialogOpen} onClose={() => setConfigDialogOpen(false)} maxWidth="sm" fullWidth>\n        <DialogTitle sx={{ display: \'flex\', alignItems: \'center\', gap: 1 }}>\n'),
    ('            type="number"\n            label="Sampling Rate"\n            value={samplingRate}\n', '            type="number"\n            label={t(\'networkFlows.sampling\')}\n            value={samplingRate}\n'),
    ("          >\n            {t('networkFlows.configureAll')}\n          </Button>\n", "          >\n            {configSingleNode ? t('networkFlows.configure') : t('networkFlows.configureAll')}\n          </Button>\n"),
])


network_view('rules/SecurityGroupsPanel.tsx', "import { NetMetrics, NetPanel, netSplit, netHead, netRow, useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { NetMetrics, NetPanel, netSplit, netHead, netRow, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ("  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set())\n  const [search, setSearch] = useState('')\n", "  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set())\n  const tr = useNetText()\n  const [focus, setFocus] = useState('')\n  const [usage, setUsage] = useState<'all' | 'used' | 'unused' | 'zone'>('all')\n  const [search, setSearch] = useState('')\n"),
    ('\n  // ── Filter by search ──\n  const filteredSections = useMemo(() => {\n    if (!search.trim()) return sections\n    const q = search.toLowerCase()\n    return sections.filter(s =>\n      s.name.toLowerCase().includes(q) ||\n', "\n  const known = (s: PolicySection) => !membersPending(s.id) && s.appliedToKnown !== false && guestsNotScanned === 0 && !loadError\n  const linked = new Set(sections.flatMap(s => s.appliedTo.map(vm => vm.vmid)))\n  const used = sections.filter(s => s.appliedTo.length > 0)\n  const unused = sections.filter(s => known(s) && s.appliedTo.length === 0)\n  const managed = sections.filter(s => isZoneGroup(s.id))\n  // ── Filter by search ──\n  const filteredSections = useMemo(() => {\n    const source = usage === 'all' ? sections : usage === 'zone' ? managed : usage === 'used' ? used : unused\n    if (!search.trim()) return source\n    const q = search.toLowerCase()\n    return source.filter(s =>\n      s.name.toLowerCase().includes(q) ||\n"),
    ('    )\n  }, [sections, search])\n\n', '    )\n  }, [sections, search, usage, managed, used, unused])\n  const selectedGroup = filteredSections.find(s => s.id === focus)\n\n'),
    ('  const toggleSection = (id: string) => {\n    setExpandedSections(prev => {\n', '  const toggleSection = (id: string) => {\n    setFocus(id)\n    setExpandedSections(prev => {\n'),
    ('        }}\n        onClick={() => toggleSection(section.id)}\n', "        }}\n        tabIndex={0}\n        aria-expanded={isExpanded}\n        onKeyDown={e => {\n          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggleSection(section.id) }\n        }}\n        onClick={() => toggleSection(section.id)}\n"),
    ("\n      {/* Toolbar */}\n      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2, flexWrap: 'wrap', gap: 2 }}>\n        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>\n          <TextField\n", "\n      <NetMetrics items={[\n        { label: tr('보안 그룹', 'Security groups'), value: sections.length, icon: 'shield-line', active: usage === 'all', onClick: () => setUsage('all') },\n        { label: tr('그룹 규칙', 'Group rules'), value: sections.reduce((n,s) => n + s.ruleCount, 0), icon: 'list-check' },\n        { label: tr('연결된 VM', 'Linked guests'), value: sections.every(known) ? linked.size : linked.size ? linked.size + '+' : '—', icon: 'computer-line' },\n        { label: tr('영역 관리', 'Managed by zones'), value: managed.length, total: sections.length, active: usage === 'zone', onClick: () => setUsage(usage === 'zone' ? 'all' : 'zone') },\n        { label: tr('미사용 그룹', 'No linked guests'), value: unused.length, total: sections.length, color: 'warning.main', hint: tr('조회 완료 기준','Verified groups only'), active: usage === 'unused', onClick: () => setUsage(usage === 'unused' ? 'all' : 'unused') },\n        { label: tr('사용 중인 그룹', 'Groups in use'), value: used.length, total: sections.length, color: 'success.main', active: usage === 'used', onClick: () => setUsage(usage === 'used' ? 'all' : 'used') },\n      ]} />\n      {/* Toolbar */}\n      <Box sx={{ ...netHead, justifyContent: 'space-between', mb: 1 }}>\n        <Box sx={netRow}>\n          <TextField\n"),
    ('            }}\n            sx={{ width: 240 }}\n          />\n', "            }}\n            sx={{ width: 'min(240px,100%)' }}\n          />\n"),
    ('\n      {/* SG flat table */}\n      {filteredSections.length > 0 ? (\n        <TableContainer component={Paper} sx={{ border: `1px solid ${paletteAlpha(theme, \'divider\', 0.1)}` }}>\n          <Table size="small">\n', '\n      <Box sx={{ ...netSplit, gridTemplateColumns: { xs: \'minmax(0,1fr)\', xl: selectedGroup ? \'minmax(0,1fr) 300px\' : \'minmax(0,1fr)\' } }}>\n      {/* SG flat table */}\n      {filteredSections.length > 0 ? (\n        <TableContainer component={Paper} sx={{ borderRadius: \'3px\', border: `1px solid ${paletteAlpha(theme, \'divider\', 0.1)}` }}>\n          <Table size="small">\n'),
    ('\n      {/* ══ DIALOGS ══ */}\n', '\n      {selectedGroup && <NetPanel title={tr(\'그룹 상세\', \'Group details\')} icon="shield-line">\n        <Box sx={{ p: 1.5, fontSize: 13 }}>\n          <b>{tr(\'이름\', \'Name\')} · {selectedGroup.name}</b>\n          <Box sx={{ color: \'text.secondary\', my: 1 }}>{selectedGroup.comment}</Box>\n          {isZoneGroup(selectedGroup.id) && <Alert severity="info">{zoneLock}</Alert>}\n          <Box sx={{ my: 1 }}>{tr(\'활성 규칙\', \'Enabled rules\')} · {selectedGroup.activeRuleCount} / {selectedGroup.ruleCount}</Box>\n          <Box sx={netHead}>{tr(\'연결된 VM\', \'Linked guests\')}</Box>\n          {selectedGroup.appliedTo.map(vm => <Box key={vm.vmid} sx={{ py: 1, borderBottom: \'1px solid var(--mui-palette-divider)\' }}>{vm.name} · {vm.vmid} · {vm.node}</Box>)}\n          {!known(selectedGroup) ? <Typography variant="caption">{t(\'networkPage.rulesOnDemand.membersUnknown\')}</Typography> : !selectedGroup.appliedTo.length && <Typography variant="caption">{t(\'networkPage.noVmsReferencing\')}</Typography>}\n          <Box sx={{ ...netRow, mt: 1.5 }}>\n            <Button size="small" variant="outlined" onClick={() => setMembersOf(selectedGroup.id)}>{tr(\'구성원 보기\',\'View members\')}</Button>\n            <Button size="small" onClick={() => setLogsOf(selectedGroup.id)}>{tr(\'방화벽 기록 보기\',\'View firewall logs\')}</Button>\n            <Button size="small" color="inherit" onClick={() => setFocus(\'\')}>{tr(\'상세 닫기\',\'Hide details\')}</Button>\n          </Box>\n        </Box>\n      </NetPanel>}\n      </Box>\n      {/* ══ DIALOGS ══ */}\n'),
])


network_view('rules/FirewallingView.test.tsx', "  it('filters the loaded rules without changing their positions or the pending draft', () => {", [
    ("\n  it('a switch toggled twice is no change', () => {\n", "\n  it('filters the loaded rules without changing their positions or the pending draft', () => {\n    renderView()\n    const state = screen.getByRole('combobox', { name: 'Filter by state' })\n    fireEvent.change(state, { target: { value: 'disabled' } })\n    expect(ruleRow('Old Zabbix')).toBeInTheDocument()\n    expect(within(ruleRow('Old Zabbix')).getByRole('button', { name: 'Delete rule 2' })).toBeEnabled()\n    expect(ruleRow('Admin SSH')).toBeUndefined()\n    fireEvent.change(state, { target: { value: '' } })\n    expect(ruleRow('Admin SSH')).toBeInTheDocument()\n    expect(publishButton()).toBeDisabled()\n  })\n\n  it('a switch toggled twice is no change', () => {\n"),
    ("\n  it('sends 100 changes at most per call and keeps the rest for the next publish', async () => {\n    let d = EMPTY_DRAFT\n", "\n  it('sends 100 changes at most per call and keeps the rest for the next publish', { timeout: 60_000 }, async () => {\n    let d = EMPTY_DRAFT\n"),
])

network_view('rules/FirewallingView.tsx', "import { NetMetrics, NetSelect, NetPanel, netHead, netSplit, netRow, useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { NetMetrics, NetSelect, NetPanel, netHead, netSplit, netRow, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ("  const [scope, setScope] = useState<ScopeFilter>(p.initialScope)\n  const [filter, setFilter] = useState('')\n", "  const [scope, setScope] = useState<ScopeFilter>(p.initialScope)\n  const tr = useNetText()\n  const [decision, setDecision] = useState('')\n  const [ruleState, setRuleState] = useState('')\n  const [filter, setFilter] = useState('')\n"),
    ('  const q = filter.trim()\n  const visibleEntries = (s: Section) => s.entries.map((e, i) => ({ e, i })).filter(({ e }) => ruleMatches(e.rule, q))\n  const sectionShown = (s: Section) => !q || s.title.toLowerCase().includes(q.toLowerCase()) || visibleEntries(s).length > 0\n', "  const q = filter.trim()\n  const filtered = !!(q || decision || ruleState)\n  const visibleEntries = (s: Section) => s.entries.map((e, i) => ({ e, i })).filter(({ e }) => {\n    if (decision && (decision === 'deny' ? !['DROP', 'REJECT'].includes(e.rule.action) : e.rule.action !== decision)) return false\n    if (ruleState === 'draft' && !s.states.get(e.id)) return false\n    if (ruleState === 'enabled' && !e.rule.enable) return false\n    if (ruleState === 'disabled' && e.rule.enable) return false\n    return ruleMatches(e.rule, q)\n  })\n  const sectionShown = (s: Section) => !q || s.title.toLowerCase().includes(q.toLowerCase()) || visibleEntries(s).length > 0\n"),
    ('    const engine = isEngineComment(entry.rule.comment)\n    const enabled = canEdit && !s.managed && !engine && !q\n    return {\n', '    const engine = isEngineComment(entry.rule.comment)\n    const enabled = canEdit && !s.managed && !engine && !filtered\n    return {\n'),
    ("    const deployedZone = s.zone?.state === 'enforce' || s.zone?.state === 'observe'\n    const deny = s.zone && deployedZone ? <DefaultDenyRow key={`${s.key}|deny`} enforce={s.zone.state === 'enforce'} appliedTo={s.appliedTo} hits={zoneDenyHits(hits, s.zone.zone)} hitsTitle={denyTitle()} /> : null\n    if (rows.length === 0) {\n      const add = s.scope && !q ? { label: t('addARule'), onClick: () => startAddRule(s), disabled: !canEdit } : undefined\n      return deny ?? <EmptyRulesRow text={q ? t('noMatch') : tg('networkPage.noRules')} action={add} />\n    }\n", "    const deployedZone = s.zone?.state === 'enforce' || s.zone?.state === 'observe'\n    const deny = s.zone && deployedZone && (!decision || (decision === 'deny' && s.zone.state === 'enforce')) && !ruleState ? <DefaultDenyRow key={`${s.key}|deny`} enforce={s.zone.state === 'enforce'} appliedTo={s.appliedTo} hits={zoneDenyHits(hits, s.zone.zone)} hitsTitle={denyTitle()} /> : null\n    if (rows.length === 0) {\n      const add = s.scope && !filtered ? { label: t('addARule'), onClick: () => startAddRule(s), disabled: !canEdit } : undefined\n      return deny ?? <EmptyRulesRow text={filtered ? t('noMatch') : tg('networkPage.noRules')} action={add} />\n    }\n"),
    ('  const menuSection = sectionOrNull(menuFor?.key)\n\n', '  const menuSection = sectionOrNull(menuFor?.key)\n  // Only count loaded scopes. Expanding a section remains the only way to request its rules.\n  const loaded = [...inScope, ...(guestsShown ? p.guests.filter(vm => vm.rulesLoaded || scopeDraftOf(fw.draft, guestScope(vm))?.rules).map(guestSection) : [])].filter(hasRules)\n  const rules = loaded.flatMap(s => s.entries.map(e => e.rule))\n  const activeCount = rules.filter(r => r.enable === 1).length\n  const cluster = !standalone && p.clusterOptions ? currentOptions(clusterSection) : null\n  const changes = new Map<string, number>()\n  fw.ops.forEach(op => {\n    const key = scopeKey(op.scope)\n    changes.set(key, (changes.get(key) ?? 0) + 1)\n  })\n\n'),
    ("    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.75 }}>\n      <ViewToolbar\n", "    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.75 }}>\n      <NetMetrics items={[\n        { label: tr('조회한 규칙', 'Loaded rules'), value: rules.length, hint: tr('선택 범위 기준', 'Within scope'), icon: 'list-check' },\n        { label: tr('활성 규칙', 'Enabled rules'), value: activeCount, total: rules.length, color: 'success.main', icon: 'checkbox-circle-line' },\n        { label: tr('비활성 규칙', 'Disabled rules'), value: rules.length - activeCount, total: rules.length, icon: 'pause-circle-line' },\n        { label: tr('허용 규칙', 'Allow rules'), value: rules.filter(r => r.action === 'ACCEPT').length, total: rules.length, color: 'success.main' },\n        { label: tr('차단 규칙', 'Deny rules'), value: rules.filter(r => ['DROP','REJECT'].includes(r.action)).length, total: rules.length, color: 'error.main' },\n        { label: tr('게시 대기', 'Pending changes'), value: fw.count, hint: tr('전체 범위', 'All scopes'), icon: 'draft-line', color: 'warning.main' },\n      ]} />\n      <Box sx={{ ...netHead, '& > div': { flex: '1 1 100%' } }}>\n      <ViewToolbar\n"),
    ('\n      <Notices error={fw.error} onCloseError={fw.clearError} notice={notice} onCloseNotice={() => setNotice(null)}\n', '\n      <Box sx={netRow}>\n        <NetSelect label={tr(\'규칙 동작\', \'Filter by action\')} value={decision} onChange={v => { setDecision(v); pager.reset() }}\n          options={[[ \'\',tr(\'모든 동작\', \'All actions\') ], [\'ACCEPT\',tr(\'허용\',\'Allow\')], [\'deny\',tr(\'차단\',\'Deny\')]]} />\n        <NetSelect label={tr(\'규칙 상태\',\'Filter by state\')} value={ruleState} onChange={v => { setRuleState(v); pager.reset() }}\n          options={[[ \'\',tr(\'모든 상태\',\'All states\') ], [\'enabled\',tr(\'활성\',\'Enabled\')], [\'disabled\',tr(\'비활성\',\'Disabled\')], [\'draft\',tr(\'초안\',\'Draft\')]]} />\n        <Typography variant="caption" color="text.secondary">{tr(\'범위를 펼치면 해당 규칙을 읽어 지표에 반영합니다.\', \'Expand a section to include its rules in the totals.\')}</Typography>\n      </Box>\n      </Box>\n      <Notices error={fw.error} onCloseError={fw.clearError} notice={notice} onCloseNotice={() => setNotice(null)}\n'),
    ("\n      <ZoneTools connectionId={p.connectionId} policy={policy} deployed={deployed} reloadPolicy={reloadPolicy} onRunFinished={p.reloadFirewall}>\n      <TableContainer component={Paper} variant='outlined' sx={{ borderRadius: 2.5 }}>\n        <Table size='small' sx={{ minWidth: 1180 }}>\n", "\n      <Box sx={netSplit}>\n      <Box sx={{ minWidth: 0 }}>\n      <ZoneTools connectionId={p.connectionId} policy={policy} deployed={deployed} reloadPolicy={reloadPolicy} onRunFinished={p.reloadFirewall}>\n      <TableContainer component={Paper} variant='outlined' sx={{ borderRadius: '3px' }}>\n        <Table size='small' sx={{ minWidth: 1180 }}>\n"),
    ('      </ZoneTools>\n\n', '      </ZoneTools>\n      </Box>\n      <Box sx={{ display: \'grid\', gridTemplateColumns: \'minmax(0,1fr)\', gap: 1.5 }}>\n        <NetPanel title={tr(\'게시 전 검토\', \'Review before publishing\')} icon="draft-line">\n          <Box sx={{ p: 1.5, fontSize: 13 }}>\n            {[...changes].map(([key,count]) => <Box key={key} sx={{ ...netRow, justifyContent: \'space-between\', py: 1, borderBottom: \'1px solid var(--mui-palette-divider)\' }}>\n              {sectionByKey(key)?.title ?? tr(\'다른 범위\',\'Other scope\')}<b>{count}</b>\n            </Box>)}\n            <Box sx={{ mt: 1, color: \'text.secondary\' }}>{fw.count\n              ? tr(\'게시하면 모든 범위의 초안이 반영됩니다. 기존 연결이 끊길 수 있습니다.\', \'Publishing applies all pending changes. Existing connections may be interrupted.\')\n              : tr(\'게시할 변경이 없습니다.\', \'No changes to publish.\')}</Box>\n          </Box>\n        </NetPanel>\n        {cluster && <NetPanel title={tr(\'클러스터 설정\', \'Cluster settings\')} icon="shield-line">\n          <Box sx={{ p: 1.5, fontSize: 13 }}>\n            <b>{tr(\'방화벽\', \'Firewall\')} · {cluster.enable === 1 ? tr(\'켜짐\',\'On\') : tr(\'꺼짐\',\'Off\')}</b>\n            <Box sx={{ mt: 1 }}>{tr(\'들어오기\',\'Inbound\')} · {cluster.policy_in || \'—\'}</Box>\n            <Box sx={{ mt: 1 }}>{tr(\'나가기\',\'Outbound\')} · {cluster.policy_out || \'—\'}</Box>\n            <Link component="button" sx={{ mt: 1 }} onClick={() => setOptionsFor(\'cluster\')}>{tr(\'옵션 보기\',\'View options\')}</Link>\n          </Box>\n        </NetPanel>}\n      </Box>\n      </Box>\n\n'),
])


network_view('ObjectsTab.test.tsx', "  it('closes the inline alias editor and clears the filter on a connection change', () => {", [
    ("    expect(screen.queryByText('Aliases')).not.toBeInTheDocument()\n  })\n", '    expect(screen.queryByText(\'Aliases\')).not.toBeInTheDocument()\n  })\n\n  it(\'closes the inline alias editor and clears the filter on a connection change\', () => {\n    const p = props({ view: \'aliases\' })\n    const { rerender } = renderWithProviders(<ObjectsTab {...p} />)\n    fireEvent.change(screen.getByRole(\'searchbox\'), { target: { value: \'management\' } })\n    expect(screen.queryByText(\'net-dmz\')).not.toBeInTheDocument()\n    fireEvent.click(within(rowOf(\'net-mgmt\')).getByRole(\'button\', { name: \'Edit\' }))\n    expect(dialog().getByRole(\'button\', { name: \'Save\' })).toBeEnabled()\n    rerender(<ObjectsTab {...p} selectedConnection="conn-2" />)\n    expect(screen.queryByRole(\'dialog\')).not.toBeInTheDocument()\n    expect(screen.getByText(\'net-dmz\')).toBeInTheDocument()\n    expect(api.updateAlias).not.toHaveBeenCalled()\n  })\n'),
])

network_view('ObjectsTab.tsx', "import { useEffect, useRef, useState } from 'react'", [
    ("import { paletteAlpha } from './paletteAlpha'\nimport { useRef, useState } from 'react'\nimport { useTranslations } from 'next-intl'\n", "import { paletteAlpha } from './paletteAlpha'\nimport { useEffect, useRef, useState } from 'react'\nimport { useTranslations } from 'next-intl'\n"),
    ("  const [kind, setKind] = useState('')\n  const ranges = aliases.filter(a => a.cidr.includes('/')).length\n", "  const [kind, setKind] = useState('')\n  useEffect(() => {\n    setAliasDialogOpen(false)\n    setEditingAlias(null)\n    setNewAlias({ name: '', cidr: '', comment: '' })\n    setQuery('')\n    setKind('')\n  }, [selectedConnection])\n\n  const ranges = aliases.filter(a => a.cidr.includes('/')).length\n"),
])


network_view('DeploymentWizard.test.tsx', 'function renderWizard(onComplete = vi.fn(), connectionName?: string) {', [
    ('\nfunction renderWizard(onComplete = vi.fn()) {\n  return renderWithProviders(\n', '\nfunction renderWizard(onComplete = vi.fn(), connectionName?: string) {\n  return renderWithProviders(\n'),
    ("      selectedConnection='conn-1'\n      clusterOptions={null}\n", "      selectedConnection='conn-1'\n      connectionName={connectionName}\n      clusterOptions={null}\n"),
    ("    expect(screen.queryByTestId('wizard-nodes-follow')).toBeNull()\n  })\n", "    expect(screen.queryByTestId('wizard-nodes-follow')).toBeNull()\n  })\n\n  it('rechecks without writing and requires the selected site name before activation', async () => {\n    nodes()\n    api.updateClusterOptions.mockResolvedValue(undefined)\n    renderWizard(vi.fn(), 'Site A')\n    await waitFor(() => expect(screen.getByRole('button', { name: 'Recheck' })).toBeEnabled())\n    fireEvent.click(screen.getByRole('button', { name: 'Recheck' }))\n    await waitFor(() => expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled())\n    expect(api.getNodeOptions).toHaveBeenCalledTimes(6)\n    expect(getPreflight).toHaveBeenCalledTimes(2)\n    fireEvent.click(screen.getByRole('button', { name: 'Next' }))\n    const activate = screen.getByRole('button', { name: 'Activate' })\n    expect(activate).toBeDisabled()\n    const field = screen.getByRole('textbox', { name: 'Confirm site name' })\n    fireEvent.change(field, { target: { value: 'Site B' } })\n    expect(activate).toBeDisabled()\n    fireEvent.change(field, { target: { value: 'Site A' } })\n    expect(activate).toBeEnabled()\n    expect(api.updateClusterOptions).not.toHaveBeenCalled()\n    fireEvent.click(activate)\n    expect(await screen.findByText('Cluster firewall enabled')).toBeInTheDocument()\n    expect(api.updateClusterOptions).toHaveBeenCalledTimes(1)\n    expect(api.updateClusterOptions).toHaveBeenCalledWith('conn-1', { enable: 1 })\n  })\n"),
])


network_view('microseg/HistoryPanel.tsx', "import { NetSearch, NetSelect, NetPanel, netCard, netSplit, netHead, useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { NetSearch, NetSelect, NetPanel, netCard, netSplit, netHead, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ('/** A revision on one row: when, "Revision applied v9", who, its counts and diff, Applied (Latest), Restore. */\nfunction RevisionLine({ row, latestId, onRestore, onDetails, clusterOf }: RowProps & { row: Extract<HistoryRow, { type: \'revision\' }> }) {\n  const t = useTranslations(\'microsegPilot.history\')\n', '/** A revision on one row: when, "Revision applied v9", who, its counts and diff, Applied (Latest), Restore. */\nfunction RevisionLine({ selected, pick, row, latestId, onRestore, onDetails, clusterOf }: RowProps & { selected: boolean; pick: () => void; row: Extract<HistoryRow, { type: \'revision\' }> }) {\n  const t = useTranslations(\'microsegPilot.history\')\n'),
    ("    <>\n    <TableRow aria-label={version} data-row='revision'>\n      <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatWhen(format, revision.created_at)}</TableCell>\n      <TableCell sx={{ whiteSpace: 'nowrap' }}>\n", "    <>\n    <TableRow selected={selected} hover onClick={pick} sx={{ cursor: 'pointer' }} aria-label={version} data-row='revision'>\n      <TableCell sx={{ whiteSpace: 'nowrap' }}><Button size='small' aria-pressed={selected} onClick={pick}>{formatWhen(format, revision.created_at)}</Button></TableCell>\n      <TableCell sx={{ whiteSpace: 'nowrap' }}>\n"),
    ('/** A run on one row: when, "Run: Apply", the engine or an administrator, what an engine run read then its writes and calls (its error), its status, its duration, Details when the row does not say it all. */\nfunction RunLine({ row, onDetails, clusterOf }: Pick<RowProps, \'onDetails\' | \'clusterOf\'> & { row: Extract<HistoryRow, { type: \'run\' }> }) {\n  const t = useTranslations(\'microsegPilot.history\')\n', '/** A run on one row: when, "Run: Apply", the engine or an administrator, what an engine run read then its writes and calls (its error), its status, its duration, Details when the row does not say it all. */\nfunction RunLine({ selected, pick, row, onDetails, clusterOf }: Pick<RowProps, \'onDetails\' | \'clusterOf\'> & { selected: boolean; pick: () => void; row: Extract<HistoryRow, { type: \'run\' }> }) {\n  const t = useTranslations(\'microsegPilot.history\')\n'),
    ("  return (\n    <TableRow aria-label={t('runs.rowLabel', { kind, time: started })} data-row='run'>\n      <TableCell sx={{ whiteSpace: 'nowrap' }}>{started}</TableCell>\n      <TableCell sx={{ whiteSpace: 'nowrap' }}>\n", "  return (\n    <TableRow selected={selected} hover onClick={pick} sx={{ cursor: 'pointer' }} aria-label={t('runs.rowLabel', { kind, time: started })} data-row='run'>\n      <TableCell sx={{ whiteSpace: 'nowrap' }}><Button size='small' aria-pressed={selected} onClick={pick}>{started}</Button></TableCell>\n      <TableCell sx={{ whiteSpace: 'nowrap' }}>\n"),
    ('  const { ref: scrollRef, size: pageSize, choice: rowsChoice, setChoice: setRowsChoice } = useRowsPerPage(HISTORY_ROWS_KEY)\n  const paged = usePaged(rows, pageSize)\n\n', "  const { ref: scrollRef, size: pageSize, choice: rowsChoice, setChoice: setRowsChoice } = useRowsPerPage(HISTORY_ROWS_KEY)\n  const tr = useNetText()\n  const { canWrite: canRestore } = useMicrosegWrite()\n  const [query, setQuery] = useState('')\n  const [status, setStatus] = useState('')\n  const [picked, setPicked] = useState('')\n  const visible = rows.filter(row => {\n    const run = row.type === 'run' ? row.run : null\n    const actor = run?.result?.trigger === 'peer' ? 'peer' : run && ENGINE_KINDS.has(run.kind) && run.result?.trigger !== 'check' ? 'engine' : 'admin'\n    const description = row.type === 'revision'\n      ? [row.revision.author, 'v' + row.revision.version, t('revisions.version', { version: row.revision.version })]\n      : [t('table.' + actor), run?.error, run && (KNOWN_RUN_KINDS.has(run.kind) ? t('runs.kind.' + run.kind) : run.kind)]\n    return (!status || (run?.status ?? 'done') === status) && description.join(' ').toLowerCase().includes(query.trim().toLowerCase())\n  })\n  const paged = usePaged(visible, pageSize)\n  const current = paged.rows.find(row => row.type + row.id === picked) ?? paged.rows[0]\n  const tb = useTranslations('microsegPilot.banner.runStatus')\n  const duration = useDuration()\n  const format = useFormatter()\n\n"),
    ("  return (\n    <Box sx={{ px: 3, pb: 3, flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>\n      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 40, mb: 1, flexWrap: 'wrap' }}>\n        <Typography variant='subtitle1' fontWeight={600} sx={{ flex: 1 }}>{t('table.title')}</Typography>\n        <ToggleButtonGroup\n", "  return (\n    <Box sx={{ ...netSplit, px: 2, pb: 2, overflow: 'auto', minHeight: 0, flex: 1, alignItems: 'stretch' }}>\n      <Box sx={{ ...netCard, display: 'flex', flexDirection: 'column' }}>\n      <Box sx={{ ...netHead }}>\n        <Typography variant='subtitle1' fontWeight={600} sx={{ flex: 1 }}>{t('table.title')} · {visible.length}</Typography>\n        <NetSearch label={tr('버전, 실행자 검색', 'Version or actor')} value={query} onChange={setQuery} />\n        <NetSelect label={tr('결과', 'Result')} value={status} onChange={setStatus} options={[['', tr('전체 결과', 'All results')], ['done', tb('done')], ['failed', tb('failed')], ['running', tb('running')]]} />\n        <ToggleButtonGroup\n"),
    ("      {empty && <Typography color='text.secondary' sx={{ py: 2 }}>{emptyText[kind]}</Typography>}\n      {rows.length > 0 && (\n        <>\n", "      {empty && <Typography color='text.secondary' sx={{ py: 2 }}>{emptyText[kind]}</Typography>}\n      {!!rows.length && !visible.length && <Typography sx={{ p: 2 }}>{tr('조건에 맞는 이력이 없습니다.', 'No matching records.')}</Typography>}\n      {visible.length > 0 && (\n        <>\n"),
    ("                {paged.rows.map(row => (row.type === 'revision'\n                  ? <RevisionLine key={`rev:${row.id}`} row={row} latestId={latestId} onRestore={r => { restore.reset(); setRestoring(r) }} onDetails={setDetails} clusterOf={clusterOf} />\n                  : <RunLine key={`run:${row.id}`} row={row} onDetails={setDetails} clusterOf={clusterOf} />))}\n              </TableBody>\n", "                {paged.rows.map(row => (row.type === 'revision'\n                  ? <RevisionLine key={`rev:${row.id}`} selected={current === row} pick={() => setPicked(row.type + row.id)} row={row} latestId={latestId} onRestore={r => { restore.reset(); setRestoring(r) }} onDetails={setDetails} clusterOf={clusterOf} />\n                  : <RunLine key={`run:${row.id}`} selected={current === row} pick={() => setPicked(row.type + row.id)} row={row} onDetails={setDetails} clusterOf={clusterOf} />))}\n              </TableBody>\n"),
    ("\n      <Drawer anchor='right' open={details !== null} onClose={() => setDetails(null)} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 520 }, p: 2.5 } } }}>\n", "\n      </Box>\n      <Box sx={{ display: 'grid', alignContent: 'start', gap: 1.5 }}>\n        {current?.type === 'revision' && (\n          <NetPanel icon='shield-line' title={t('revisions.version', { version: current.revision.version })}>\n            <Box sx={{ p: 2, display: 'grid', gap: 1, fontSize: 13 }}>\n              <strong>{current.revision.author} · {formatWhen(format, current.revision.created_at)}</strong>\n              {current.zones !== null && current.flows !== null && t('revisions.countsWithExceptions', { counts: t('revisions.counts', { zones: current.zones, flows: current.flows }), exceptions: current.exceptions })}\n              <Box>{current.revision.snapshot?.zones?.map(zone => zone.name).join(', ')}</Box>\n              {current.diff && <Box>{t('table.diff', { added: current.diff.added, removed: current.diff.removed, changed: current.diff.changed })}</Box>}\n              <WriteTip><Button size='small' disabled={!canRestore} variant='outlined' onClick={() => { restore.reset(); setRestoring(current.revision) }}>{tr('이 버전 복원', 'Restore this version')}</Button></WriteTip>\n            </Box>\n          </NetPanel>\n        )}\n        {(current?.type === 'run' ? [current.run] : (runs.data ?? []).filter(run => current && run.revision_id === current.id)).map(run => (\n          <NetPanel key={run.connection_id + run.id} icon='server-line' title={tr('실행 상세', 'Run summary')} action={clusterOf?.(run).name}>\n            <Box sx={{ p: 2, display: 'grid', gap: 1, fontSize: 13 }}>\n              <strong>{tb(run.status)} · {duration(run)}</strong>\n              {formatWhen(format, run.started_at)}\n              <Box>{t('runs.writes', { count: run.writes })}</Box>\n              {run.error && <Typography color='error'>{run.error}</Typography>}\n              {runHasDetails(run) && <Button size='small' onClick={() => setDetails(run)}>{tr('단계별 결과', 'View steps')}</Button>}\n            </Box>\n          </NetPanel>\n        ))}\n      </Box>\n      <Drawer anchor='right' open={details !== null} onClose={() => setDetails(null)} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 520 }, p: 2.5 } } }}>\n"),
])


network_view('ObjectsTab.test.tsx', "    const card = screen.getByTestId('ipset-header-trusted')", [
    ("\n    const card = screen.getByText('trusted').closest('div')!\n\n    fireEvent.click(within(card.parentElement!.parentElement!).getByRole('button', { name: 'Edit' }))\n    await waitFor(() => expect(screen.getByText('Edit IP Set')).toBeInTheDocument())\n\n    expect(dialog().getByLabelText('Name')).toHaveValue('trusted')\n", "\n    const card = screen.getByTestId('ipset-header-trusted')\n\n    fireEvent.click(within(card).getByRole('button', { name: 'Edit' }))\n    await waitFor(() => expect(screen.getByText('Edit IP Set')).toBeInTheDocument())\n\n    expect(dialog().getByLabelText('Name')).toHaveValue('trusted')\n"),
    ("\n    const card = screen.getByText('trusted').closest('div')!\n\n    fireEvent.click(within(card.parentElement!.parentElement!).getByRole('button', { name: 'Edit' }))\n    await waitFor(() => expect(screen.getByText('Edit IP Set')).toBeInTheDocument())\n", "\n    const card = screen.getByTestId('ipset-header-trusted')\n\n    fireEvent.click(within(card).getByRole('button', { name: 'Edit' }))\n    await waitFor(() => expect(screen.getByText('Edit IP Set')).toBeInTheDocument())\n"),
    ("\n    const card = screen.getByText('blocklist').closest('div')!\n\n    fireEvent.click(within(card.parentElement!.parentElement!).getByRole('button', { name: 'Delete' }))\n\n", "\n    const card = screen.getByTestId('ipset-header-blocklist')\n\n    fireEvent.click(within(card).getByRole('button', { name: 'Delete' }))\n\n"),
])

network_view('ObjectsTab.tsx', "import { netDialog } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("\nimport { paletteAlpha } from './paletteAlpha'\nimport { useEffect, useRef, useState } from 'react'\n", "\nimport { netDialog } from '@/components/moavi/enterprise/network/NetPanels'\nimport PolicyPager, { usePaged } from './microseg/PolicyPager'\nimport { useEffect, useRef, useState } from 'react'\n"),
    ('  Box, Button, Chip, Dialog, DialogTitle, DialogContent, DialogActions,\n  IconButton, Paper, Stack, Table, TableBody, TableCell, TableContainer,\n  TableHead, TableRow, TextField, Tooltip, Typography, useTheme, alpha\n', '  Box, Button, Chip, Dialog, DialogTitle, DialogContent, DialogActions,\n  IconButton, Stack, Table, TableBody, TableCell, TableContainer,\n  TableHead, TableRow, TextField, Tooltip, Typography, useTheme, alpha\n'),
    ("  const isZoneObject = (name: string) => name.toLowerCase().startsWith(ZONE_GROUP_PREFIX)\n  const zoneLock = t('networkPage.zoneObjectLocked')\n", "  const isZoneObject = (name: string) => name.toLowerCase().startsWith(ZONE_GROUP_PREFIX)\n  const [searchSet, setSearchSet] = useState('')\n  const [source, setSource] = useState('')\n  const [picked, setPicked] = useState('')\n  const managed = ipsets.filter(item => isZoneObject(item.name)).length\n  const setList = usePaged(ipsets.filter(item =>\n    (!source || isZoneObject(item.name) === (source === 'zone')) &&\n    [item.name, item.comment, ...((item.members ?? []).map(entry => entry.cidr))].join(' ').toLowerCase().includes(searchSet.trim().toLowerCase())\n  ))\n  const selected = setList.rows.find(item => item.name === picked) ?? setList.rows[0]\n  useEffect(() => {\n    setSearchSet('')\n    setSource('')\n    setPicked('')\n    setIPSetDialogOpen(false)\n    setEditingIPSet(null)\n    setNewIPSet({ name: '', comment: '' })\n    setIPSetEntryDialog({ open: false, ipsetName: '' })\n    setNewIPSetEntry({ cidr: '', comment: '' })\n    setToDelete(null)\n  }, [selectedConnection])\n  const zoneLock = t('networkPage.zoneObjectLocked')\n"),
    ('      {/* ── IP Sets Section ── */}\n      {(!view || view === \'ipsets\') && <Paper sx={{ border: `1px solid ${paletteAlpha(theme, \'divider\', 0.15)}` }}>\n        <Box sx={{ p: 2, display: \'flex\', justifyContent: \'space-between\', alignItems: \'center\', flexWrap: \'wrap\', gap: 1, minHeight: 54, borderBottom: `1px solid ${paletteAlpha(theme, \'divider\', 0.15)}` }}>\n          <Box sx={{ display: \'flex\', flexWrap: \'wrap\', alignItems: \'center\', gap: 2 }}>\n            <Typography variant="h6" sx={{ fontWeight: 700 }}>{t(\'firewall.ipSets\')}</Typography>\n            <Chip label={t(\'networkPage.setsAndEntries\', { sets: ipsets.length, entries: totalIPSetEntries })} size="small" />\n          </Box>\n          <WriteTip>\n            <Button variant="contained" startIcon={<i className="ri-add-line" />} onClick={() => setIPSetDialogOpen(true)} disabled={!writable}>\n              {t(\'networkPage.new\')}\n            </Button>\n          </WriteTip>\n        </Box>\n\n        <Box sx={{ p: 2 }}>\n          <Stack spacing={2}>\n            {ipsets.map((ipset) => {\n              const colour = objectColour(ipset.name, zones)\n              return (\n              <Paper key={ipset.name} sx={{ border: `1px solid ${paletteAlpha(theme, \'divider\', 0.15)}`, overflow: \'hidden\' }}>\n                <Box\n                  data-testid={`ipset-header-${ipset.name}`}\n                  sx={{ p: 2, display: \'flex\', justifyContent: \'space-between\', alignItems: \'center\', flexWrap: \'wrap\', gap: 1, overflowWrap: \'anywhere\', bgcolor: alpha(theme.palette.background.default, 0.5), borderLeft: `4px solid ${colour}` }}\n                >\n                  <Box sx={{ minWidth: 0 }}>\n                    <Box sx={{ display: \'flex\', alignItems: \'center\', gap: 1, flexWrap: \'wrap\' }}>\n                      <Box component="span" data-testid={`ipset-dot-${ipset.name}`} sx={objectDotSx(colour)} />\n                      <span style={{ fontSize: 14, fontWeight: 600 }}>{ipset.name}</span>\n                      {lockChip(ipset.name)}\n                    </Box>\n                    <Typography variant="caption" sx={{ color: \'text.secondary\', fontSize: 12, display: \'block\' }}>{ipset.comment || t(\'networkPage.noDescription\')}</Typography>\n                  </Box>\n                  <Box sx={{ display: \'flex\', gap: 1, alignItems: \'center\', flexWrap: \'wrap\' }}>\n                    <Chip label={`${ipset.members?.length || 0} ${t(\'networkPage.entries\')}`} size="small" />\n                    <WriteTip {...lockTip(ipset.name)}>\n', "      {/* ── IP Sets Section ── */}\n      {(!view || view === 'ipsets') && <Box>\n        <NetMetrics items={[\n          { label: tr('전체 세트', 'All sets'), value: ipsets.length, active: !source, onClick: () => setSource('') },\n          { label: tr('영역 관리', 'Zone managed'), value: managed, total: ipsets.length, icon: 'lock-line', active: source === 'zone', onClick: () => setSource('zone') },\n          { label: tr('직접 관리', 'Manual'), value: ipsets.length - managed, total: ipsets.length, icon: 'edit-line', active: source === 'manual', onClick: () => setSource('manual') },\n          { label: tr('주소 항목', 'Addresses'), value: totalIPSetEntries, icon: 'list-check' }\n        ]} />\n        <Box sx={{ ...netSplit, gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: 'minmax(0, 1.3fr) minmax(0, 1fr)' } }}>\n          <NetPanel title={t('firewall.ipSets')} action={<>\n            <NetSearch label={tr('세트 이름, 설명, 주소 검색', 'Search sets, descriptions, addresses')} value={searchSet} onChange={v => { setSearchSet(v); setList.setPage(0) }} />\n            <WriteTip><Button size='small' variant='contained' onClick={() => setIPSetDialogOpen(true)} disabled={!writable}>{t('networkPage.new')}</Button></WriteTip>\n          </>}>\n            <Box sx={{ p: 1.5, fontSize: 12 }}>{t('networkPage.setsAndEntries', { sets: ipsets.length, entries: totalIPSetEntries })}</Box>\n            <Table size='small'>\n              <TableHead><TableRow><TableCell>{t('common.name')}</TableCell><TableCell>{t('common.description')}</TableCell><TableCell>{t('networkPage.entries')}</TableCell><TableCell align='right'>{tr('동작', 'Actions')}</TableCell></TableRow></TableHead>\n              <TableBody>{setList.rows.map(ipset => {\n                const colour = objectColour(ipset.name, zones)\n                return <TableRow hover selected={ipset === selected} key={ipset.name} onClick={() => setPicked(ipset.name)}\n                  data-testid={`ipset-header-${ipset.name}`} sx={{ cursor: 'pointer', borderLeft: `4px solid ${colour}` }}>\n                  <TableCell>\n                    <Button size='small' aria-pressed={ipset === selected} sx={{ textTransform: 'none' }} onClick={() => setPicked(ipset.name)}>\n                      <Box component='span' data-testid={`ipset-dot-${ipset.name}`} sx={objectDotSx(colour)} />{ipset.name}\n                    </Button>{lockChip(ipset.name)}\n                  </TableCell>\n                  <TableCell>{ipset.comment || t('networkPage.noDescription')}</TableCell>\n                  <TableCell>{ipset.members?.length ?? 0}</TableCell>\n                  <TableCell align='right' sx={{ whiteSpace: 'nowrap' }}>\n                    <WriteTip {...lockTip(ipset.name)}>\n"),
    ('                    </WriteTip>\n                  </Box>\n                </Box>\n                {ipset.members && ipset.members.length > 0 && (\n                  <Box sx={{ p: 2, pt: 1 }}>\n                    <Box sx={{ display: \'flex\', flexWrap: \'wrap\', gap: 1 }}>\n                      {ipset.members.map((member, idx) => (\n                        <Chip\n                          key={idx}\n                          label={<span style={{ fontSize: 12 }}>{member.cidr}</span>}\n                          size="small"\n                          variant="outlined"\n                          onDelete={objectWritable(ipset.name) ? () => askDelete(\'ipsetEntry\', ipset.name, member.cidr) : undefined}\n                          data-testid={`ipset-entry-${ipset.name}`}\n                          sx={objectChipSx(colour, theme)}\n                        />\n                      ))}\n                    </Box>\n                  </Box>\n                )}\n              </Paper>\n              )\n            })}\n            {ipsets.length === 0 && !loading && (\n              <Paper sx={{ p: 4, textAlign: \'center\', border: `1px dashed ${paletteAlpha(theme, \'divider\', 0.4)}` }}>\n                <Typography variant="body2" sx={{ color: \'text.secondary\' }}>{t(\'networkPage.noIpSetConfigured\')}</Typography>\n              </Paper>\n            )}\n          </Stack>\n        </Box>\n      </Paper>}\n\n', "                    </WriteTip>\n\n                  </TableCell>\n                </TableRow>\n              })}</TableBody>\n            </Table>\n            {!setList.count && !loading && !loadError && <Box sx={{ p: 2 }}>{ipsets.length ? tr('검색 결과가 없습니다.', 'No matches.') : t('networkPage.noIpSetConfigured')}</Box>}\n            <PolicyPager {...setList} onPage={setList.setPage} />\n          </NetPanel>\n          {selected && <Stack spacing={1.5}>\n            <NetPanel title={tr('선택한 세트', 'Selected set')} icon='settings-3-line'>\n              <Box sx={{ p: 2, fontSize: 13 }}>\n                <strong>{tr('이름', 'Name')} · {selected.name}</strong>\n                {isZoneObject(selected.name) && <Typography variant='body2'>{zoneLock}</Typography>}\n                {selected.comment && <Typography variant='body2'>{t('common.description')} · {selected.comment}</Typography>}\n              </Box>\n            </NetPanel>\n            <NetPanel title={tr('주소 목록', 'Address list') + ' · ' + (selected.members?.length ?? 0)}\n              action={<WriteTip {...lockTip(selected.name)}><Button size='small' variant='outlined' disabled={!objectWritable(selected.name)}\n                onClick={() => setIPSetEntryDialog({ open: true, ipsetName: selected.name })}>{tr('항목 추가', 'Add entry')}</Button></WriteTip>}>\n              <Table size='small'>\n                <TableHead><TableRow><TableCell>{t('firewall.cidr')}</TableCell><TableCell>{t('networkPage.comment')}</TableCell></TableRow></TableHead>\n                <TableBody>{selected.members?.map(member => (\n                  <TableRow key={member.cidr}>\n                    <TableCell><Chip size='small' label={member.cidr} variant='outlined'\n                      onDelete={objectWritable(selected.name) ? () => askDelete('ipsetEntry', selected.name, member.cidr) : undefined}\n                      data-testid={`ipset-entry-${selected.name}`} sx={objectChipSx(objectColour(selected.name, zones), theme)} />\n                      {member.nomatch && tr('제외', 'Excluded')}\n                    </TableCell>\n                    <TableCell>{member.comment || '—'}</TableCell>\n                  </TableRow>\n                ))}</TableBody>\n              </Table>\n              {!selected.members?.length && <Box sx={{ p: 2 }}>{tr('등록된 주소가 없습니다.', 'No addresses.')}</Box>}\n            </NetPanel>\n          </Stack>}\n        </Box>\n      </Box>}\n\n"),
    ('      {/* Create IP Set */}\n      <Dialog open={ipsetDialogOpen} onClose={() => setIPSetDialogOpen(false)} maxWidth="sm" fullWidth>\n        <DialogTitle>{t(\'networkPage.createIpSetTitle\')}</DialogTitle>\n', '      {/* Create IP Set */}\n      <Dialog sx={netDialog} open={ipsetDialogOpen} onClose={() => setIPSetDialogOpen(false)} maxWidth="sm" fullWidth>\n        <DialogTitle>{t(\'networkPage.createIpSetTitle\')}</DialogTitle>\n'),
    ('      {/* Edit IP Set */}\n      <Dialog open={!!editingIPSet} onClose={() => setEditingIPSet(null)} maxWidth="sm" fullWidth>\n        <DialogTitle>{t(\'networkPage.editIpSet\')}</DialogTitle>\n', '      {/* Edit IP Set */}\n      <Dialog sx={netDialog} open={!!editingIPSet} onClose={() => setEditingIPSet(null)} maxWidth="sm" fullWidth>\n        <DialogTitle>{t(\'networkPage.editIpSet\')}</DialogTitle>\n'),
    ('      {/* Add IP Set Entry */}\n      <Dialog open={ipsetEntryDialog.open} onClose={() => setIPSetEntryDialog({ open: false, ipsetName: \'\' })} maxWidth="sm" fullWidth>\n        <DialogTitle>{t(\'networkPage.addToTitle\', { name: ipsetEntryDialog.ipsetName })}</DialogTitle>\n', '      {/* Add IP Set Entry */}\n      <Dialog sx={netDialog} open={ipsetEntryDialog.open} onClose={() => setIPSetEntryDialog({ open: false, ipsetName: \'\' })} maxWidth="sm" fullWidth>\n        <DialogTitle>{t(\'networkPage.addToTitle\', { name: ipsetEntryDialog.ipsetName })}</DialogTitle>\n'),
])

def component_view(file, marker, pairs):
    path = FE / "src/components" / file
    if fe_path(path).exists() and marker in fe_path(path).read_text(encoding="utf-8"):
        return
    patch(path, [(re.escape(old), lambda match, value=new: value, None) for old, new in pairs])


network_view('LoggingTab.tsx', "import { netHead, netCard, useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { netHead, netCard, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ("\nimport { Autocomplete, Box, InputAdornment, TextField, Tooltip, Typography, useTheme } from '@mui/material'\n\n", "\nimport { Autocomplete, Box, Button, InputAdornment, TextField, Tooltip, Typography, useTheme } from '@mui/material'\n\n"),
    ("  const t = useTranslations()\n  const dark = theme.palette.mode === 'dark'\n", "  const t = useTranslations()\n  const tr = useNetText()\n  const [kind, setKind] = useState<Target['kind'] | ''>('')\n  const dark = theme.palette.mode === 'dark'\n"),
    ('    <Autocomplete\n      options={options}\n      value={target}\n', '    <Autocomplete\n      options={options.filter(o => !kind || kind === o.kind)}\n      value={target}\n'),
    ("  return (\n    <Box sx={{ flex: '1 1 auto', display: 'flex', flexDirection: 'column', minHeight: 0 }}>\n      {!target && <Box sx={{ px: 2, pt: 2, pb: 2 }}>{picker}</Box>}\n", "  return (\n    <Box sx={{ ...netCard, flex: '1 1 auto', display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'auto',\n      '& .MuiOutlinedInput-root, & .MuiButton-root': { borderRadius: '3px' },\n      '& .MuiTableCell-head': { fontWeight: 700, fontSize: 12 },\n      '& .MuiTableCell-body': { fontSize: 13 } }}>\n      <Box sx={netHead}>\n        <i className='ri-file-list-3-line' aria-hidden />\n        {target?.kind === 'microseg' ? tr('영역 이벤트', 'Zone events') : tr('방화벽 기록', 'Firewall records')}\n        {(['', 'cluster', 'node', 'vm', 'group', 'microseg'] as const).map(key => {\n          const available = options.filter(option => !key || option.kind === key)\n          if (key === 'cluster' && !available.length) return null\n          return <Button key={key} size='small' aria-pressed={kind === key} variant={kind === key ? 'contained' : 'text'}\n            disabled={key === 'microseg' ? !microsegAvailable : !available.length}\n            onClick={() => {\n              setKind(key)\n              setTarget(key === 'cluster' || key === 'microseg' ? available[0] : null)\n            }}>\n            {key ? groupLabel(key) : tr('전체 대상', 'All targets')}\n          </Button>\n        })}\n      </Box>\n      {!target && <Box sx={{ px: 2, pt: 2, pb: 2 }}>{picker}</Box>}\n"),
])

component_view('firewall/FirewallLogView.tsx', '  Alert, Box, Button, IconButton, InputAdornment, LinearProgress,', [
    ('import {\n  Alert, Box, IconButton, InputAdornment, LinearProgress,\n  MenuItem, Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow,\n', 'import {\n  Alert, Box, Button, IconButton, InputAdornment, LinearProgress,\n  MenuItem, Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow,\n'),
    ('  const [expanded, setExpanded] = useState<Set<string>>(new Set())\n  const [data, setData] = useState<FirewallLogResult | null>(null)\n', '  const [expanded, setExpanded] = useState<Set<string>>(new Set())\n  const [frozen, setFrozen] = useState<FirewallLogResult | null>(null)\n  const [data, setData] = useState<FirewallLogResult | null>(null)\n'),
    ('\n    return (data?.rows || []).filter(r => {\n      if (ruleFilter && !matchesRule(r, ruleFilter)) return false\n', '\n    return ((frozen ?? data)?.rows || []).filter(r => {\n      if (ruleFilter && !matchesRule(r, ruleFilter)) return false\n'),
    ('    })\n  }, [data, search, actionFilter, directionFilter, guestName, ruleFilter])\n\n', '    })\n  }, [data, frozen, search, actionFilter, directionFilter, guestName, ruleFilter])\n\n'),
    ("\n  const warnings = data?.warnings || []\n  const permissionNodes = warnings.filter(w => w.kind === 'permission').map(w => w.node)\n", "\n  const warnings = (frozen ?? data)?.warnings || []\n  const permissionNodes = warnings.filter(w => w.kind === 'permission').map(w => w.node)\n"),
    ('\n      {/* Filters */}\n', "\n      {filtersStart && <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, pt: 1, fontSize: 13 }}>\n        {locale === 'en' ? 'Matching records' : '조회 결과'} · {rows.length.toLocaleString()}\n        {windowSec <= LIVE_MAX_WINDOW && <Button size='small' variant='outlined' disabled={!data}\n          aria-pressed={!!frozen} onClick={() => setFrozen(frozen ? null : data)}>\n          {locale === 'en' ? (frozen ? 'Resume display' : 'Pause display') : (frozen ? '실시간 표시 시작' : '실시간 표시 정지')}\n        </Button>}\n      </Box>}\n      {/* Filters */}\n"),
    ('        </TextField>\n        <TextField select size="small" label={t(\'firewallLog.period\')} value={windowSec} onChange={e => { setLoading(true); filterSetter(setWindowSec)(Number(e.target.value)) }} sx={{ minWidth: 170, ...SMALL_SELECT_SX }}>\n          {WINDOWS.map(w => <MenuItem key={w.sec} value={w.sec}>{t(`firewallLog.${w.key}`)}</MenuItem>)}\n', '        </TextField>\n        <TextField select size="small" label={t(\'firewallLog.period\')} value={windowSec} onChange={e => { setFrozen(null); setLoading(true); filterSetter(setWindowSec)(Number(e.target.value)) }} sx={{ minWidth: 170, ...SMALL_SELECT_SX }}>\n          {WINDOWS.map(w => <MenuItem key={w.sec} value={w.sec}>{t(`firewallLog.${w.key}`)}</MenuItem>)}\n'),
    ('          <span>\n            <IconButton aria-label={t(\'common.refresh\')} size="small" onClick={() => { setLoading(true); void load(false) }} disabled={loading}>\n              <i className={`ri-refresh-line ${loading ? \'animate-spin\' : \'\'}`} style={{ fontSize: 18 }} />\n', '          <span>\n            <IconButton aria-label={t(\'common.refresh\')} size="small" onClick={() => { setFrozen(null); setLoading(true); void load(false) }} disabled={loading}>\n              <i className={`ri-refresh-line ${loading ? \'animate-spin\' : \'\'}`} style={{ fontSize: 18 }} />\n'),
    ("                    <TableCell sx={{ px: 1, py: 0.5 }}>\n                      <i className={isOpen ? 'ri-arrow-down-s-line' : 'ri-arrow-right-s-line'} style={{ fontSize: 16, opacity: 0.6 }} />\n", "                    <TableCell sx={{ px: 1, py: 0.5 }}>\n                      {filtersStart && <Button size='small' sx={{ minWidth: 44 }} aria-expanded={isOpen}>\n                        {locale === 'en' ? 'Raw' : '원문'}\n                      </Button>}\n                      <i className={isOpen ? 'ri-arrow-down-s-line' : 'ri-arrow-right-s-line'} style={{ fontSize: 16, opacity: 0.6 }} />\n"),
])


network_view('microseg/MatrixCell.tsx', "import { useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ("  const t = useTranslations('microsegPilot.overview.matrix')\n  const allowed = view.services.map(s => ({ key: s, label: serviceTokenLabel(s), tip: serviceTokenTitle(s) }))\n", "  const t = useTranslations('microsegPilot.overview.matrix')\n  const tr = useNetText()\n  const allowed = view.services.map(s => ({ key: s, label: serviceTokenLabel(s), tip: serviceTokenTitle(s) }))\n"),
    ('      )}\n      <ChipLine items={allowed} color={EDGE_COLORS.allowed} dashed={false} draft={view.draft} shown={chips} />\n', "      )}\n      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, justifyContent: 'center', fontWeight: 700, fontSize: 11 }}>\n        {!!allowed.length && <Box sx={{ color: 'success.main' }}>{tr('허용', 'Allowed')} {allowed.length}</Box>}\n        {(['blocked', 'unprotected'] as const).map(kind => {\n          const count = view.observedChips.filter(c => c.kind === kind).length\n          return count ? <Box key={kind} sx={{ color: kind === 'blocked' ? 'error.main' : 'warning.main' }}>\n            {kind === 'blocked' ? tr('차단', 'Blocked') : tr('적용 시 차단', 'Would block')} {count}\n          </Box> : null\n        })}\n      </Box>\n      <ChipLine items={allowed} color={EDGE_COLORS.allowed} dashed={false} draft={view.draft} shown={chips} />\n"),
    ("      {marker && <TargetMarker label={marker} />}\n      {view ? <CellBody view={view} chips={chips} volume={volume ?? null} /> : <Typography variant='caption' color='text.disabled' aria-hidden sx={{ textAlign: 'center' }}>·</Typography>}\n    </Box>\n", "      {marker && <TargetMarker label={marker} />}\n      {view ? <CellBody view={view} chips={chips} volume={volume ?? null} /> : <Typography variant='caption' color='text.disabled' aria-hidden sx={{ textAlign: 'center' }}>—</Typography>}\n    </Box>\n"),
])

network_view('microseg/ZoneMap.tsx', '                onOpenPath={() => setPathOpen(true)}', [
    ('              <ZoneMatrix\n                model={matrix}\n', '              <ZoneMatrix\n                onOpenPath={() => setPathOpen(true)}\n                model={matrix}\n'),
    ("            {/* MOAVI: 흐름 한눈에 · 입체 구역 지도 · 침해 확산 범위 */}\n            {!matrix && shown === 'pulse' && pathOpen && (\n              <MoaviPathSearch zones={policy.zones} flows={policy.flows} suggestions={suggestions.data} canWrite={pathAccess.canWrite}\n", "            {/* MOAVI: 흐름 한눈에 · 입체 구역 지도 · 침해 확산 범위 */}\n            {((matrix && !sankey) || (!matrix && shown === 'pulse')) && pathOpen && (\n              <MoaviPathSearch zones={policy.zones} flows={policy.flows} suggestions={suggestions.data} canWrite={pathAccess.canWrite}\n"),
])

# 영역 지도에만 대상·판정·기간 도구를 넣고 기존 선택 패널과 연결한다.
network_view('microseg/ZoneMap.tsx', 'onFilters={setFilters} period={seenPeriod}', [
    ('import MapToolbar, { useExternalAddresses', 'import MapToolbar, { ViewSwitch, useExternalAddresses'),
    ('const filterEmpty = filtering && (matrix ?', "const filterEmpty = filtering && (shown === 'pulse' ? !shownInput.zones.length && !shownInput.unzoned?.length : matrix ?"),
    ('  const insideCentreSelected = !!insideZone && selectedNode === zoneNodeId(insideZone.id)', '  const insideCentreSelected = !!insideZone && selectedNode === zoneNodeId(insideZone.id)\n  const targetPicker = <TargetPicker items={filterOptions} picked={mapTarget.picked} onPicked={changeFilter} zonesById={zonesById} target={target} onShowPanel={showTarget} observedCount={targetFlowCount} peers={mapTarget.withPeers} onPeers={mapTarget.setWithPeers} clusterName={memberCluster} nodeStatus={nodeStatusOf} />'),
    ('            lead={<TargetPicker items={filterOptions} picked={mapTarget.picked} onPicked={changeFilter} zonesById={zonesById} target={target} onShowPanel={showTarget} observedCount={targetFlowCount} peers={mapTarget.withPeers} onPeers={mapTarget.setWithPeers} clusterName={memberCluster} nodeStatus={nodeStatusOf} />}', '            lead={targetPicker}'),
    ("        <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>\n          <MapToolbar", "        {shown !== 'pulse' && <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>\n          <MapToolbar"),
    ('            onAddresses={setAddresses}\n          />\n        </Box>', '            onAddresses={setAddresses}\n          />\n        </Box>}'),
    ("{shown !== 'matrix' && shown !== 'sankey' && (", "{shown !== 'matrix' && shown !== 'sankey' && shown !== 'pulse' && ("),
    ("minHeight: 560, border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden'", "minHeight: 560, border: shown === 'pulse' ? 0 : 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden'"),
    ('{partial && (', "{partial && shown !== 'pulse' && ("),
    ('<MoaviFlowPulse input={shownInput} filters={filters} headerAction={pathOpen ? null : (', "<MoaviFlowPulse key={connectionId} input={shownInput}\n              filters={filters} onFilters={setFilters} period={seenPeriod} onPeriod={setSeenPeriod} now={now}\n              activeZone={selectedZone?.id} targetKey={targetKey} targetZone={targetZone}\n              onClearPanel={() => { clear(); hidePanel() }}\n              lead={<>\n                {partial && <Typography role='note' data-testid='map-partial' variant='caption'>{partial}</Typography>}\n                {targetPicker}\n                <ViewSwitch view={view} onView={changeView} />\n              </>}\n              headerAction={pathOpen ? null : ("),
    ("locale === 'en' ? 'Policy & path search' : '정책 및 경로 검색'", "locale === 'ko' ? '정책 및 경로 검색' : 'Policy & path search'"),
    ('!matrix && !lock && selectedNode && !insideCentreSelected', "shown !== 'pulse' && !matrix && !lock && selectedNode && !insideCentreSelected"),
    ('activeZone={selectedZone?.id}', "activeZone={selectedZone?.id} emptyMessage={filterEmpty ? t('target.empty') : undefined}"),
    ('{filterEmpty && (', "{filterEmpty && shown !== 'pulse' && ("),
    ('                {targetPicker}\n                <ViewSwitch view={view} onView={changeView} />', "                <Box sx={{ maxWidth: '100%', '& > div': { flexWrap: 'wrap' }, '& > div > div': { maxWidth: '100%' } }}>\n                  {targetPicker}\n                </Box>\n                <ViewSwitch view={view} onView={changeView} />"),
])

network_view('microseg/ZoneMap.tsx', 'input={shownInput} volume={volume}', [
    ('<MoaviFlowPulse key={connectionId} input={shownInput}', '<MoaviFlowPulse key={connectionId} input={shownInput} volume={volume}'),
])

network_view('../networkLink.ts', "params?.get('view') === 'noc'", [
    ('if (vm !== null) return { tab: MICROSEG_TAB_INDEX', "if (vm !== null || params?.get('view') === 'noc') return { tab: MICROSEG_TAB_INDEX"),
])

network_view('microseg/ZoneMap.tsx', 'const [monitorLink, setMonitorLink]', [
    ('import MoaviFlowPulse from', "import { isNocLink } from '@/components/moavi/enterprise/network/useNocMode'\nimport MoaviFlowPulse from"),
    ('const [view, setView] = useMapView()', "const [savedView, setView] = useMapView()\n  // 즐겨찾기로 연 지도에서는 저장된 보기 설정을 덮어쓰지 않는다.\n  const [monitorLink, setMonitorLink] = useState(isNocLink)\n  const view = monitorLink ? 'pulse' : savedView"),
    ('    setView(next)', '    setMonitorLink(false)\n    setView(next)'),
    ('input={shownInput} volume={volume}', "input={shownInput} volume={volume}\n              noc={{\n                connectionId, name: clusterName?.(connectionId), readIds, policy, filtered: filtering, partial: !!partial,\n                pending: suggestions.error ? null : suggestions.data?.length ?? null,\n                loading: suggestions.loading || guestsStatus === 'loading',\n                mapError: !!suggestions.error || guestsStatus === 'error' || Object.keys(guestErrors).length > 0,\n              }}"),
])

network_view('microseg/ZoneMap.tsx', "if (zones.length === 0 && shown !== 'pulse')", [
    ('  if (zones.length === 0) {', "  const createZone = <Button variant='contained' size='small' startIcon={<i className='ri-add-line' />} onClick={() => goToSubTab('policy')}>{t('createZone')}</Button>\n  if (zones.length === 0 && shown !== 'pulse') {"),
    ("        <Button variant='contained' size='small' startIcon={<i className='ri-add-line' />} onClick={() => goToSubTab('policy')}>{t('createZone')}</Button>", '        {createZone}'),
    ('emptyMessage={filterEmpty ?', "emptyMessage={!zones.length ? t('empty') : filterEmpty ?"),
    ('headerAction={pathOpen ? null : (', 'headerAction={!zones.length ? createZone : pathOpen ? null : ('),
])

network_view('microseg/ZoneMatrix.tsx', "import { netHead, netCard, useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("\nimport { paletteAlpha } from '../paletteAlpha'\nimport { useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent } from 'react'\nimport { Box, ToggleButton, ToggleButtonGroup, Tooltip, Typography, alpha, useTheme, type Theme } from '@mui/material'\nimport { useTranslations } from 'next-intl'\n", "\nimport { netHead, netCard, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\nimport NetObserved from '@/components/moavi/enterprise/network/NetObserved'\nimport { paletteAlpha } from '../paletteAlpha'\nimport { useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent } from 'react'\nimport { Box, Button, ToggleButton, ToggleButtonGroup, Tooltip, Typography, alpha, useTheme, type Theme } from '@mui/material'\nimport { useTranslations } from 'next-intl'\n"),
    ('type Props = {\n  model: MatrixModel\n', 'type Props = {\n  onOpenPath?: () => void\n  model: MatrixModel\n'),
    (" */\nexport default function ZoneMatrix({ model, filters, unapplied, selectedCell, selectedZone, narrow = false, onSelectCell, onSelectZone, names, target = null, volume = null }: Props) {\n  const t = useTranslations('microsegPilot.overview')\n", " */\nexport default function ZoneMatrix({ onOpenPath, model, filters, unapplied, selectedCell, selectedZone, narrow = false, onSelectCell, onSelectZone, names, target = null, volume = null }: Props) {\n  const t = useTranslations('microsegPilot.overview')\n"),
    ("\n  return (\n    <Box data-testid='matrix-frame' sx={{ width: '100%', height: '100%', overflow: 'auto' }} onMouseLeave={() => setHover({ row: null, col: null })}>\n      <Box\n", "\n  const tr = useNetText()\n  const current = selectedCell ? views.get(selectedCell) : null\n  const name = (id: string) => rows.find(row => row.zone?.id === id)?.zone?.name ?? id\n\n  return (\n    <Box sx={{ ...netCard, height: '100%', display: 'flex', flexDirection: 'column', overflow: 'auto' }}>\n      <Box sx={netHead}>\n        <i className='ri-grid-line' aria-hidden />{tr('영역 간 서비스', 'Services between zones')}\n        <Box sx={{ color: 'success.main' }}>{tr('허용', 'Allowed')}</Box>\n        <Box sx={{ color: 'error.main' }}>{tr('차단', 'Blocked')}</Box>\n        <Box sx={{ color: 'warning.main' }}>{tr('적용 시 차단', 'Would block')}</Box>\n        {onOpenPath && <Button size='small' variant='outlined' sx={{ ml: 'auto' }} onClick={onOpenPath}>{tr('경로 검색', 'Path search')}</Button>}\n      </Box>\n    <Box data-testid='matrix-frame' sx={{ width: '100%', height: '100%', flex: 1, minHeight: 230, overflow: 'auto' }} onMouseLeave={() => setHover({ row: null, col: null })}>\n      <Box\n"),
    ('    </Box>\n  )\n', "    </Box>\n    <Typography variant='caption' sx={{ px: 1.5, py: 0.75 }}>{tr('숫자는 서비스 수입니다. — 표시는 현재 조건에서 표시할 흐름이 없는 칸입니다.', 'Counts are services. A dash means no flows match the current filters.')}</Typography>\n    {current && <Box sx={{ flexShrink: 0 }}><NetObserved key={current.id} rows={current.observed} name={name} /></Box>}\n    </Box>\n  )\n"),
])


network_view('rules/RuleFormDialog.tsx', "import { NetPanel, netDialog, netSplit, useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { NetPanel, netDialog, netSplit, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ("\n  const isGroup = rule.type === 'group'\n", "\n  const tr = useNetText()\n  const isGroup = rule.type === 'group'\n"),
    ('  return (\n    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>\n      <DialogTitle sx={{ pb: 1 }}>\n', '  return (\n    <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth sx={netDialog}>\n      <DialogTitle sx={{ pb: 1 }}>\n'),
    ('        {header}\n        <Grid container spacing={2}>\n          <Grid size={{ xs: 12, sm: 4 }}>\n', "        {header}\n        <Box sx={netSplit}>\n        <Box sx={{ display: 'grid', gap: 1.5 }}>\n        <NetPanel title={tr('규칙 조건', 'Rule conditions')} icon='shield-line'>\n        <Grid container spacing={2} sx={{ p: 2 }}>\n          <Grid size={{ xs: 12, sm: 4 }}>\n"),
    ('          </Grid>\n          {!isGroup && (\n            <>\n              <Grid size={{ xs: 12, sm: 4 }}>\n', "          </Grid>\n        </Grid>\n        </NetPanel>\n          {!isGroup && (\n            <NetPanel title={tr('출발과 도착', 'Endpoints')} icon='route-line'>\n            <Grid container spacing={2} sx={{ p: 2 }}>\n              <Grid size={{ xs: 12, sm: 4 }}>\n"),
    ("              </Grid>\n              <Grid size={{ xs: 12, sm: 4 }}>\n                <LogLevelSelect value={rule.log} onChange={(v) => set('log', v)} />\n", "              </Grid>\n            </Grid>\n            </NetPanel>\n          )}\n          <NetPanel title={tr('기록 및 설명', 'Logging and description')} icon='settings-3-line'>\n          <Grid container spacing={2} sx={{ p: 2 }}>\n            {!isGroup && (\n              <Grid size={{ xs: 12, sm: 4 }}>\n                <LogLevelSelect value={rule.log} onChange={(v) => set('log', v)} />\n"),
    ('              </Grid>\n            </>\n          )}\n', '              </Grid>\n          )}\n'),
    ('        </Grid>\n      </DialogContent>\n', "        </Grid>\n          </NetPanel>\n        </Box>\n        <NetPanel title={tr('규칙 요약', 'Rule summary')}>\n          <Box sx={{ p: 2, display: 'grid', gap: 1.5, fontSize: 13 }} aria-live='polite'>\n            <strong>{scopeLabel} · {rule.type.toUpperCase()} · {rule.action}</strong>\n            <Box sx={{ color: rule.enable ? 'success.main' : 'text.secondary' }}>{tr('상태', 'Status')} · {t(rule.enable ? 'networkPage.active' : 'networkPage.inactive')}</Box>\n            {!isGroup && <>\n              <Box>{t('network.source')} · {rule.source || tr('전체', 'Any')} {rule.sport}</Box>\n              <Box>{t('network.destination')} · {rule.dest || tr('전체', 'Any')} {rule.dport}</Box>\n              <Box>{tr('서비스 유형', 'Service type')} · {rule.proto || tr('전체', 'Any')}</Box>\n              {rule.iface && <Box>{t('firewall.interface')} · {rule.iface}</Box>}\n              {rule.log && <Box>{tr('로그 수준', 'Log level')} · {rule.log}</Box>}\n            </>}\n            {rule.comment && <Box>{t('network.comment')} · {rule.comment}</Box>}\n          </Box>\n        </NetPanel>\n        </Box>\n      </DialogContent>\n"),
])


network_view('microseg/SettingsDialog.tsx', "import { netCard, netDialog } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { netCard, netDialog } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ("    <>\n      <Dialog open onClose={busy ? undefined : onClose} maxWidth='sm' fullWidth scroll='paper' aria-labelledby='microseg-settings-title'>\n        <DialogTitle id='microseg-settings-title' sx={{ ...ONE_LINE_SX, display: 'flex', alignItems: 'center', gap: 1 }}>\n", "    <>\n      <Dialog open onClose={busy ? undefined : onClose} maxWidth='xl' sx={netDialog} fullWidth scroll='paper' aria-labelledby='microseg-settings-title'>\n        <DialogTitle id='microseg-settings-title' sx={{ ...ONE_LINE_SX, display: 'flex', alignItems: 'center', gap: 1 }}>\n"),
    ("          />\n          <SectionTitle>{t('sections.removal')}</SectionTitle>\n", "          />\n          <Box sx={{ ...netCard, p: 1.5, mt: 1.5, borderColor: 'error.main' }}>\n          <SectionTitle>{t('sections.removal')}</SectionTitle>\n"),
    ('          </FormRow>\n        </DialogContent>\n', '          </FormRow>\n          </Box>\n        </DialogContent>\n'),
])

network_view('microseg/SettingsFields.tsx', "import { netCard, netHead } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { netCard, netHead } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ("  return (\n    <Box data-testid='settings-section' sx={{ mt: first ? 0 : 2.5, mb: 1 }}>\n      {!first && <Divider data-testid='settings-section-divider' sx={{ mb: 2 }} />}\n      <Typography variant='caption' color='text.primary' sx={SECTION_TITLE_SX}>\n", "  return (\n    <Box data-testid='settings-section' sx={{ ...netHead, position: 'relative', mx: -1.5, mt: -1.5, mb: 1.5 }}>\n      {!first && <Divider data-testid='settings-section-divider' sx={{ position: 'absolute', inset: '0 0 auto' }} />}\n      <Typography variant='caption' color='text.primary' sx={SECTION_TITLE_SX}>\n"),
    ("        aria-expanded={open}\n        sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 1, borderRadius: 1, color: 'text.primary' }}\n      >\n", "        aria-expanded={open}\n        sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 1, borderRadius: '3px', color: 'text.primary' }}\n      >\n"),
    ("\n  return (\n    <Box>\n      <SectionTitle first>{t('sections.general')}</SectionTitle>\n", "\n  const card = { ...netCard, p: 1.5, overflowX: 'auto' }\n  return (\n    <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: 'repeat(2,minmax(0,1fr))' }, alignItems: 'start' }}>\n      <Box sx={{ display: 'grid', gap: 1.5, minWidth: 0 }}>\n      <Box sx={card}>\n      <SectionTitle first>{t('sections.general')}</SectionTitle>\n"),
    ('      {generalRows}\n\n      {NUMBER_SECTIONS.map(section => (\n        <Box key={section.title}>\n          <SectionTitle>{t(`sections.${section.title}`)}</SectionTitle>\n', '      {generalRows}\n      </Box>\n\n      {NUMBER_SECTIONS.map(section => (\n        <Box key={section.title} sx={card}>\n          <SectionTitle>{t(`sections.${section.title}`)}</SectionTitle>\n'),
    ("\n      <SectionTitle>{t('sections.observation')}</SectionTitle>\n", "\n      </Box>\n      <Box sx={{ display: 'grid', gap: 1.5, minWidth: 0 }}>\n      <Box sx={card}>\n      <SectionTitle>{t('sections.observation')}</SectionTitle>\n"),
    ("\n      <SectionTitle>{t('sections.notifications')}</SectionTitle>\n", "\n      </Box>\n      <Box sx={card}>\n      <SectionTitle>{t('sections.notifications')}</SectionTitle>\n"),
    ("\n      <SectionTitle>{t('sections.networks')}</SectionTitle>\n", "\n      </Box>\n      <Box sx={card}>\n      <SectionTitle>{t('sections.networks')}</SectionTitle>\n"),
    ('      </CollapsibleSection>\n    </Box>\n', '      </CollapsibleSection>\n      </Box>\n      </Box>\n    </Box>\n'),
])


network_view('microseg/ZoneDialog.tsx', "import { NetPanel, netDialog, NetSearch, useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { NetPanel, netDialog, NetSearch, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ('import {\n  Autocomplete, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Divider, FormControl, FormControlLabel, IconButton, ListItemText,\n  Radio, RadioGroup, Stack, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography,\n', 'import {\n  Autocomplete, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, FormControlLabel, IconButton, ListItemText,\n  Radio, RadioGroup, Stack, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography,\n'),
    ('  const t = useTranslations()\n  const editing = zone !== null\n', "  const t = useTranslations()\n  const tr = useNetText()\n  const [query, setQuery] = useState('')\n  const editing = zone !== null\n"),
    ('  }\n  const submit = () => {\n', "  }\n  const visible = members.filter(m => [m.guest?.name, m.ref.vmid, m.guest?.node, ...(m.guest?.ips ?? [])].join(' ').toLowerCase().includes(query.trim().toLowerCase()))\n  const submit = () => {\n"),
    ("  return (\n    <Dialog open onClose={busy ? undefined : onClose} maxWidth='sm' fullWidth aria-labelledby='microseg-zone-title'>\n      <DialogTitle id='microseg-zone-heading' sx={{ ...ONE_LINE_SX, display: 'flex', alignItems: 'center', gap: 1 }}>\n", "  return (\n    <Dialog open onClose={busy ? undefined : onClose} maxWidth='lg' fullWidth sx={netDialog} aria-labelledby='microseg-zone-title'>\n      <DialogTitle id='microseg-zone-heading' sx={{ ...ONE_LINE_SX, display: 'flex', alignItems: 'center', gap: 1 }}>\n"),
    ("      </DialogTitle>\n      <DialogContent sx={{ '&&': { pt: 5 } }}>\n        <Stack spacing={4}>\n          <FormRow label={t('microsegPilot.policy.zoneDialog.name')} htmlFor={nameId}>\n", "      </DialogTitle>\n      <DialogContent sx={{ '&&': { pt: 1 } }}>\n        <Box sx={{ display: 'grid', gap: 1.5, alignItems: 'start', gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: 'minmax(0,1.2fr) minmax(0,1fr)' } }}>\n        <NetPanel title={tr('보호 설정', 'Protection settings')} icon='shield-line'>\n        <Stack spacing={2} sx={{ p: 2 }}>\n          <FormRow label={t('microsegPilot.policy.zoneDialog.name')} htmlFor={nameId}>\n"),
    ('          />\n          <GatewayRows values={values} zoneId={zone?.id ?? null} flows={flows} disabled={busy} error={errors.gateway} set={set} />\n          <Divider />\n          {/* A new zone is created disabled: its states are changed once it exists. */}\n', '          />\n          {/* A new zone is created disabled: its states are changed once it exists. */}\n'),
    ('        </Stack>\n      </DialogContent>\n', "        </Stack>\n        </NetPanel>\n        <Stack spacing={1.5} sx={{ minWidth: 0 }}>\n          <NetPanel title={tr('게이트웨이 허용', 'Gateway access')} icon='route-line'>\n            <Stack spacing={2} sx={{ p: 2 }}>\n          <GatewayRows values={values} zoneId={zone?.id ?? null} flows={flows} disabled={busy} error={errors.gateway} set={set} />\n            </Stack>\n          </NetPanel>\n          {zone && policy && <>\n            <NetPanel title={tr('적용 준비', 'Before applying')}>\n              <Box sx={{ display: 'grid', p: 1.5, gap: 1, fontSize: 13 }}>\n                <Box>{tr('적용 방식', 'Enforced on')} · {zone.enforcement === 'vnet' ? tr('가상 네트워크', 'Virtual network') : tr('VM 방화벽', 'VM firewall')}</Box>\n                <Box>{tr('들어오는 흐름', 'Inbound flows')} · {policy.flows.filter(f => f.dst_zone_id === zone.id).length}</Box>\n                <Box>{tr('나가는 흐름', 'Outbound flows')} · {policy.flows.filter(f => f.src_zone_id === zone.id).length}</Box>\n                {gate?.count != null && <Box>{tr('전체 정책 변경 대기', 'Pending policy changes')} · {gate.count}</Box>}\n              </Box>\n            </NetPanel>\n            <NetPanel title={tr('영역 구성원', 'Zone members')} icon='computer-line'\n              action={<NetSearch label={tr('VM, 노드, 주소 검색', 'Search VM, node or address')} value={query} onChange={setQuery} />}>\n              {guestsStatus !== 'ready' ? <Box sx={{ p: 2 }}>{guestsStatus === 'error' ? tr('구성원을 읽지 못했습니다.', 'Unable to read members.') : tr('구성원 조회 중', 'Loading members')}</Box> :\n                <Box sx={{ maxHeight: 300, overflow: 'auto' }}>\n                  <Box component='table' sx={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse' }}>\n                    <thead><tr><th>VM</th><th>{tr('노드', 'Node')}</th><th>{tr('주소', 'Address')}</th><th>{tr('변경', 'Change')}</th></tr></thead>\n                    <tbody>{visible.map(m => <tr key={m.connectionId + '/' + m.ref.type + '/' + m.ref.vmid}>\n                      <td>{m.guest?.name} #{m.ref.vmid}</td>\n                      <td>{clusterName?.(m.connectionId)} {m.guest?.node}</td>\n                      <td>{m.guest?.ips?.join(', ') || '—'}</td>\n                      <td>{m.change ? tr('제외 예정', 'Leaving') : m.pending ? tr('추가 예정', 'Joining') : '—'}</td>\n                    </tr>)}</tbody>\n                  </Box>\n                  {!visible.length && <Box sx={{ p: 2 }}>{tr('표시할 구성원이 없습니다.', 'No members to display.')}</Box>}\n                </Box>}\n            </NetPanel>\n          </>}\n        </Stack>\n        </Box>\n      </DialogContent>\n"),
])


network_view('microseg/PolicyPanel.tsx', "import { NetPanel, netRow, useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("\nimport { useContext, useMemo, useState } from 'react'\nimport { Box, Button } from '@mui/material'\nimport { useLocale, useTranslations } from 'next-intl'\n", "\nimport { NetPanel, netRow, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\nimport { useContext, useMemo, useRef, useState } from 'react'\nimport { Alert, Box, Button } from '@mui/material'\nimport { useLocale, useTranslations } from 'next-intl'\n"),
    ("\nimport AssignGuestsDialog from './AssignGuestsDialog'\n", "\nimport { FlowActions } from './ObservationActions'\nimport { useResolveSuggestions } from './observationParts'\nimport DiscardDraft from './DiscardDraft'\nimport AssignGuestsDialog from './AssignGuestsDialog'\n"),
    ("  // MOAVI: 기본은 표(영역 목록 + 허용 흐름 표) — 상용 방화벽 정책 화면처럼\n  const ko = useLocale() !== 'en'\n", "  // MOAVI: 기본은 표(영역 목록 + 허용 흐름 표) — 상용 방화벽 정책 화면처럼\n  const tr = useNetText()\n  const reloadList = useRef<() => Promise<unknown>>(async () => undefined)\n  const suggestions = useResolveSuggestions(connectionId, policy.version, reloadPolicy, () => reloadList.current())\n  const ko = useLocale() !== 'en'\n"),
    ('        <MoaviZoneFocus\n          zone={focusZone}\n          zones={policy.zones}\n', "        <MoaviZoneFocus\n          key={focusZone.id}\n          zone={focusZone}\n          renderActions={(suggestion, source, reload) => (\n            <FlowActions suggestion={suggestion} source={source} destination={focusZone.name} busy={suggestions.busy}\n              onResolve={(action, prefix) => {\n                reloadList.current = reload\n                void suggestions.resolve([suggestion.id], action, prefix)\n              }} />\n          )}\n          pendingPanel={<NetPanel title={tr('전체 정책 변경 대기', 'Pending policy changes')} icon='time-line'>\n            <Box sx={{ ...netRow, p: 1.5 }}>\n              <strong>{pendingCount ?? '—'}</strong>\n              {!!pendingCount && <DiscardDraft connectionId={connectionId} policy={policy} count={pendingCount} />}\n              <Button size='small' variant='contained' disabled={!canWrite || !pendingCount || !onOpenPlan} onClick={onOpenPlan}>{tr('미리 보고 적용', 'Preview and apply')}</Button>\n              {onOpenPreflight && <Button size='small' onClick={onOpenPreflight}>{t('preflightButton')}</Button>}\n            </Box>\n          </NetPanel>}\n          zones={policy.zones}\n"),
    ('          />\n          <Box sx={{ minWidth: 0 }}>{focus || right}</Box>\n        </Box>\n', "          />\n          <Box sx={{ minWidth: 0 }}>\n            {suggestions.failure && <Alert severity='error' onClose={suggestions.clearFailure}>{suggestions.failure}</Alert>}\n            {focus || right}</Box>\n        </Box>\n"),
])


network_view('flows/SankeyChart.tsx', "import { NetPanel, netSplit, netCard, netHead, netDialog, useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { NetPanel, netSplit, netCard, netHead, netDialog, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ('  Box,\n  Card,\n  CardContent,\n', '  Box,\n  Button, Pagination, Card,\n  CardContent,\n'),
    ("  const ko = useLocale() !== 'en'\n  const anomalyLabel = ko ? '이상만 보기' : 'Anomalies only'\n", "  const ko = useLocale() !== 'en'\n  const tr = useNetText()\n  const [picked, pick] = useState('')\n  const [page, setPage] = useState(1)\n  const anomalyLabel = ko ? '이상만 보기' : 'Anomalies only'\n"),
    ("  // (a width change, an orientation change, a hover)\n  const svgHeight = Math.max(350, typeof window === 'undefined' ? 500 : window.innerHeight - 200)\n\n", "  // (a width change, an orientation change, a hover)\n  const svgHeight = Math.max(350, Math.min(570, typeof window === 'undefined' ? 440 : window.innerHeight * 0.48))\n\n"),
    ('  const layoutLinks = (layout?.links ?? []) as any[]\n  const margin = layout?.margin ?? { top: 30, right: 120, bottom: 10, left: 120 }\n', '  const layoutLinks = (layout?.links ?? []) as any[]\n  // 한 경로의 두 띠를 한 행으로 묶고 갱신 후에도 주소와 서비스로 선택을 유지한다.\n  const paths = layoutLinks.flatMap((link, i) => {\n    const next = layoutLinks[i + 1]\n    if (i % 2 || !next) return []\n    const id = JSON.stringify([link.source.name, link.target.name, next.target.name])\n    return [{ id, i, link, from: link.source, to: next.target, service: link.target.name as string }]\n  }).sort((a, b) => Number(b.link.matched) - Number(a.link.matched) || b.link.value - a.link.value)\n  const selected = paths.find(path => path.id === picked) ?? paths[0]\n  const pages = Math.ceil(paths.length / 7)\n  const shownPage = Math.min(page, pages)\n  const selectPath = (index: number) => {\n    const at = paths.findIndex(path => path.i === index - index % 2)\n    if (at < 0) return\n    pick(paths[at].id)\n    setPage(Math.floor(at / 7) + 1)\n  }\n  const margin = layout?.margin ?? { top: 30, right: 120, bottom: 10, left: 120 }\n'),
    ('    <>\n      <Card variant="outlined" sx={{ borderRadius: 2, overflow: \'hidden\', width: \'100%\' }}>\n        <CardContent sx={{ p: 2, \'&:last-child\': { pb: 2 } }}>\n          <Box sx={{ display: \'flex\', alignItems: \'center\', justifyContent: \'space-between\', flexWrap: \'wrap\', gap: 1, mb: 1 }}>\n            <Typography variant="subtitle2" fontWeight={700}>\n', '    <>\n      <Box sx={netSplit}>\n      <Card variant="outlined" sx={{ ...netCard, overflow: \'hidden\', width: \'100%\' }}>\n        <CardContent sx={{ p: 2, \'&:last-child\': { pb: 2 } }}>\n          <Box sx={{ ...netHead, mx: -2, mt: -2, mb: 1.5 }}>\n            <Typography variant="subtitle2" fontWeight={700}>\n'),
    ('            return (\n              <Box data-testid="sankey-summary" sx={{ display: \'grid\', gridTemplateColumns: { xs: \'1fr\', md: \'1.3fr 1fr auto\' }, gap: 2, alignItems: \'center\', mb: 1.5, px: 1.5, py: 1, borderRadius: 2.5, bgcolor: \'action.hover\' }}>\n                <Box sx={{ minWidth: 0 }}>\n', '            return (\n              <Box data-testid="sankey-summary" sx={{ display: \'grid\', gridTemplateColumns: { xs: \'1fr\', md: \'1.3fr 1fr auto\' }, gap: 2, alignItems: \'center\', mb: 1.5, px: 1.5, py: 1, borderRadius: \'3px\', bgcolor: \'action.hover\' }}>\n                <Box sx={{ minWidth: 0 }}>\n'),
    ("                  <Typography sx={{ fontSize: 11, color: 'text.secondary' }}>{ko ? '서비스 비율' : 'By service'}</Typography>\n                  <Box sx={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', my: 0.5 }}>\n                    {svcs.map(([name, v], i) => <Box key={name} sx={{ width: `${(v / total) * 100}%`, bgcolor: SVC_COLORS[i] }} />)}\n", "                  <Typography sx={{ fontSize: 11, color: 'text.secondary' }}>{ko ? '서비스 비율' : 'By service'}</Typography>\n                  <Box sx={{ display: 'flex', height: 8, borderRadius: '3px', overflow: 'hidden', my: 0.5 }}>\n                    {svcs.map(([name, v], i) => <Box key={name} sx={{ width: `${(v / total) * 100}%`, bgcolor: SVC_COLORS[i] }} />)}\n"),
    ("                </Box>\n                <Box sx={{ px: 1.25, py: 0.5, borderRadius: 2, bgcolor: odd ? `${ANOMALY_RED}1F` : 'transparent', color: moaviText(odd ? ANOMALY_RED : 'text.secondary'), fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>\n                  {ko ? `이상 경로 ${odd}` : `${odd} anomalous`}\n", "                </Box>\n                <Box sx={{ px: 1.25, py: 0.5, borderRadius: '3px', bgcolor: odd ? `${ANOMALY_RED}1F` : 'transparent', color: moaviText(odd ? ANOMALY_RED : 'text.secondary'), fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>\n                  {ko ? `이상 경로 ${odd}` : `${odd} anomalous`}\n"),
    ("                        strokeWidth={linkWidth}\n                        strokeOpacity={baseOpacity}\n                        onMouseEnter={() => setHoveredLink(idx)}\n                        onMouseLeave={() => setHoveredLink(null)}\n                        onClick={() => handleLinkClick(link, idx)}\n                        style={{ cursor: 'pointer', transition: 'stroke-opacity 0.2s' }}\n", '                        strokeWidth={linkWidth}\n                        strokeOpacity={!hovering && selected?.id === picked && selected.i === idx - idx % 2 ? 0.85 : baseOpacity}\n                        onMouseEnter={() => setHoveredLink(idx)}\n                        onMouseLeave={() => setHoveredLink(null)}\n                        role="button"\n                        tabIndex={0}\n                        aria-label={link.source.label + \' → \' + link.target.label}\n                        aria-pressed={selected?.i === idx - idx % 2}\n                        onKeyDown={event => {\n                          if (event.key === \'Enter\' || event.key === \' \') { event.preventDefault(); selectPath(idx) }\n                        }}\n                        onClick={() => selectPath(idx)}\n                        style={{ cursor: \'pointer\', transition: \'stroke-opacity 0.2s\' }}\n'),
    ('\n      {/* Detail Modal */}\n', "\n      {selected && <NetPanel title={tr('선택한 통신', 'Selected connection')} icon='route-line'>\n        <Box sx={{ p: 2, display: 'grid', gap: 1.5, fontSize: 13 }} aria-live='polite'>\n          <strong>{selected.from.label} → {selected.to.label}</strong>\n          {!lens && <Box sx={{ color: 'text.secondary' }}>{selected.from.name} → {selected.to.name}</Box>}\n          {selected.link.anomaly && <Box sx={{ color: 'error.main' }}>{tr('이상 통신', 'Anomaly')}</Box>}\n          <Box>{tr('서비스', 'Service')} · {selected.service}</Box>\n          <Box>{tr('통신량', 'Traffic')} · {formatBytes(selected.link.value)}</Box>\n          {Number.isFinite(selected.link.packets) && <Box>{tr('패킷', 'Packets')} · {selected.link.packets.toLocaleString()}</Box>}\n          {totalBytes > 0 && <Box>{tr('표시 경로 중 비중', 'Share of visible paths')} · {(100 * selected.link.value / totalBytes).toFixed(1)}%</Box>}\n          <Button size='small' variant='contained' onClick={() => handleLinkClick(selected.link, selected.i)}>{tr('연결 상세', 'Connection details')}</Button>\n          <Button size='small' variant='outlined' onClick={() => handleNodeClick(selected.from, selected.from.index)}>{tr('출발지 상세', 'Source details')}</Button>\n        </Box>\n      </NetPanel>}\n      </Box>\n      {selected && <Box sx={{ ...netSplit, mt: 1.5, gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: 'minmax(0,1.3fr) minmax(0,1fr)' } }}>\n        <NetPanel title={tr('통신 쌍', 'Connections') + ' · ' + paths.length} icon='list-check'>\n          <Table size='small'>\n            <TableHead><TableRow><TableCell>{tr('출발', 'Source')}</TableCell><TableCell>{tr('도착', 'Destination')}</TableCell><TableCell>{tr('통신량', 'Traffic')}</TableCell><TableCell>{tr('서비스', 'Service')}</TableCell></TableRow></TableHead>\n            <TableBody>{paths.slice((shownPage - 1) * 7, shownPage * 7).map(path => (\n              <TableRow key={path.id} hover selected={selected.id === path.id} sx={{ cursor: 'pointer' }} onClick={() => selectPath(path.i)}>\n                <TableCell><Button size='small' aria-pressed={selected.id === path.id} sx={{ textTransform: 'none' }} onClick={() => selectPath(path.i)}>{path.from.label}</Button></TableCell>\n                <TableCell>{path.to.label}</TableCell>\n                <TableCell>{formatBytes(path.link.value)}</TableCell>\n                <TableCell>{path.service} {path.link.anomaly && tr('이상', 'Anomaly')}</TableCell>\n              </TableRow>\n            ))}</TableBody>\n          </Table>\n          {pages > 1 && <Pagination size='small' count={pages} page={shownPage} onChange={(_, v) => setPage(v)} sx={{ p: 1 }} />}\n        </NetPanel>\n        <NetPanel title={tr('출발지의 연결별 통신량', 'Connections from source')} icon='bar-chart-line'>\n          <Box sx={{ p: 1.5, display: 'grid', gap: 1, maxHeight: 340, overflow: 'auto' }}>\n            <strong>{selected.from.label}</strong>\n            {paths.filter(path => path.from.name === selected.from.name).map(path => (\n              <Button size='small' key={path.id} onClick={() => handleLinkClick(path.link, path.i)} sx={{ justifyContent: 'space-between', textTransform: 'none', gap: 1 }}>\n                {path.to.label} · {path.service}<strong>{formatBytes(path.link.value)}</strong>\n              </Button>\n            ))}\n          </Box>\n        </NetPanel>\n      </Box>}\n      {/* Detail Modal */}\n"),
    ('        fullWidth\n        PaperProps={{ sx: { borderRadius: 2 } }}\n      >\n', '        fullWidth\n        sx={netDialog}\n      >\n'),
    ('              <Box sx={{ display: \'flex\', gap: 2, mb: 2 }}>\n                <Box sx={{ flex: 1, p: 1.5, borderRadius: 1.5, bgcolor: theme.palette.action.hover }}>\n                  <Typography variant="caption" color="text.secondary">{t(\'networkFlows.totalTraffic\')}</Typography>\n', '              <Box sx={{ display: \'flex\', gap: 2, mb: 2 }}>\n                <Box sx={{ flex: 1, p: 1.5, borderRadius: \'3px\', bgcolor: theme.palette.action.hover }}>\n                  <Typography variant="caption" color="text.secondary">{t(\'networkFlows.totalTraffic\')}</Typography>\n'),
    ('                </Box>\n                <Box sx={{ flex: 1, p: 1.5, borderRadius: 1.5, bgcolor: theme.palette.action.hover }}>\n                  <Typography variant="caption" color="text.secondary">{t(\'networkFlows.packets\')}</Typography>\n', '                </Box>\n                <Box sx={{ flex: 1, p: 1.5, borderRadius: \'3px\', bgcolor: theme.palette.action.hover }}>\n                  <Typography variant="caption" color="text.secondary">{t(\'networkFlows.packets\')}</Typography>\n'),
    ('                </Box>\n                <Box sx={{ flex: 1, p: 1.5, borderRadius: 1.5, bgcolor: theme.palette.action.hover }}>\n                  <Typography variant="caption" color="text.secondary">{t(\'networkFlows.connections\')}</Typography>\n', '                </Box>\n                <Box sx={{ flex: 1, p: 1.5, borderRadius: \'3px\', bgcolor: theme.palette.action.hover }}>\n                  <Typography variant="caption" color="text.secondary">{t(\'networkFlows.connections\')}</Typography>\n'),
    ("                                height: 6,\n                                borderRadius: 3,\n                                bgcolor: theme.palette.action.hover,\n                                '& .MuiLinearProgress-bar': {\n                                  borderRadius: 3,\n                                  bgcolor: conn.direction === 'out' ? theme.palette.info.main : theme.palette.success.main,\n", "                                height: 6,\n                                borderRadius: '3px',\n                                bgcolor: theme.palette.action.hover,\n                                '& .MuiLinearProgress-bar': {\n                                  borderRadius: '3px',\n                                  bgcolor: conn.direction === 'out' ? theme.palette.info.main : theme.palette.success.main,\n"),
    ("                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1.5, p: 2, mb: 2, flexWrap: 'wrap', overflowWrap: 'anywhere',\n                borderRadius: 1.5, bgcolor: theme.palette.action.hover,\n              }}>\n", "                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1.5, p: 2, mb: 2, flexWrap: 'wrap', overflowWrap: 'anywhere',\n                borderRadius: '3px', bgcolor: theme.palette.action.hover,\n              }}>\n"),
    ('              <Box sx={{ display: \'grid\', gridTemplateColumns: \'1fr 1fr\', gap: 2, mb: 2 }}>\n                <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: theme.palette.action.hover }}>\n                  <Typography variant="caption" color="text.secondary">{t(\'networkFlows.volume\')}</Typography>\n', '              <Box sx={{ display: \'grid\', gridTemplateColumns: \'1fr 1fr\', gap: 2, mb: 2 }}>\n                <Box sx={{ p: 1.5, borderRadius: \'3px\', bgcolor: theme.palette.action.hover }}>\n                  <Typography variant="caption" color="text.secondary">{t(\'networkFlows.volume\')}</Typography>\n'),
    ('                </Box>\n                <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: theme.palette.action.hover }}>\n                  <Typography variant="caption" color="text.secondary">{t(\'networkFlows.packets\')}</Typography>\n', '                </Box>\n                <Box sx={{ p: 1.5, borderRadius: \'3px\', bgcolor: theme.palette.action.hover }}>\n                  <Typography variant="caption" color="text.secondary">{t(\'networkFlows.packets\')}</Typography>\n'),
    ('                </Box>\n                <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: theme.palette.action.hover }}>\n                  <Typography variant="caption" color="text.secondary">{t(\'networkFlows.protocol\')}</Typography>\n', '                </Box>\n                <Box sx={{ p: 1.5, borderRadius: \'3px\', bgcolor: theme.palette.action.hover }}>\n                  <Typography variant="caption" color="text.secondary">{t(\'networkFlows.protocol\')}</Typography>\n'),
    ('                </Box>\n                <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: theme.palette.action.hover }}>\n                  <Typography variant="caption" color="text.secondary">{t(\'networkFlows.port\')}</Typography>\n', '                </Box>\n                <Box sx={{ p: 1.5, borderRadius: \'3px\', bgcolor: theme.palette.action.hover }}>\n                  <Typography variant="caption" color="text.secondary">{t(\'networkFlows.port\')}</Typography>\n'),
    ("              {detail.totalBytes > 0 && (\n                <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: theme.palette.action.hover, mb: 2 }}>\n                  <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>\n", "              {detail.totalBytes > 0 && (\n                <Box sx={{ p: 1.5, borderRadius: '3px', bgcolor: theme.palette.action.hover, mb: 2 }}>\n                  <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>\n"),
    ("                      height: 8,\n                      borderRadius: 4,\n                      bgcolor: theme.palette.action.hover,\n                      '& .MuiLinearProgress-bar': { borderRadius: 4 },\n                    }}\n", "                      height: 8,\n                      borderRadius: '3px',\n                      bgcolor: theme.palette.action.hover,\n                      '& .MuiLinearProgress-bar': { borderRadius: '3px' },\n                    }}\n"),
])


network_view('flows/FlowsTab.tsx', "import TrafficTrend from '@/components/moavi/enterprise/network/traffic/TrafficTrend'", [
    ("import { useTranslations } from 'next-intl'\nimport { AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip as RechartsTooltip, CartesianGrid, Cell } from 'recharts'\nimport ChartContainer from '@/components/ChartContainer'\n", "import { useTranslations } from 'next-intl'\nimport TrafficTrend from '@/components/moavi/enterprise/network/traffic/TrafficTrend'\nimport { groupKeyOf, sourceZoneSlices } from '@/lib/microseg/trafficLens'\nimport { AreaChart, Area, XAxis, YAxis, Tooltip as RechartsTooltip, CartesianGrid } from 'recharts'\nimport ChartContainer from '@/components/ChartContainer'\n"),
    ("const panelSx = (accent: string) => ({\n  borderRadius: 1.5, borderColor: 'var(--moavi-panel-line)', borderLeft: `4px solid ${accent}`,\n  boxShadow: '0 1px 3px rgba(16,24,40,0.08)', overflow: 'hidden',\n}) as const\nconst panelHeadSx = { mx: -2, mt: -2, mb: 1.5, px: 2, minHeight: 46, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, bgcolor: 'var(--moavi-panel-head)', borderBottom: '1px solid var(--moavi-panel-line)' } as const\nconst panelTitleSx = { fontSize: 14.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 0.75 } as const\n", "const panelSx = (accent: string) => ({\n  borderRadius: '3px', borderColor: 'divider', borderLeft: `4px solid ${accent}`,\n  boxShadow: '0 1px 3px rgba(16,24,40,0.08)', overflow: 'hidden',\n}) as const\nconst panelHeadSx = { mx: -2, mt: -2, mb: 1.5, px: 2, minHeight: 42, flexWrap: 'wrap', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, bgcolor: 'var(--moavi-panel-head)', borderBottom: '1px solid var(--moavi-panel-line)' } as const\nconst panelTitleSx = { fontSize: 14.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 0.75 } as const\n"),
    ("  const [talkerSearch, setTalkerSearch] = useState('')\n  const [pairSearch, setPairSearch] = useState('')\n", "  const [talkerSearch, setTalkerSearch] = useState('')\n  const [origin, setOrigin] = useState('')\n  const [pairSearch, setPairSearch] = useState('')\n"),
    ('  const visibleTalkers = topTalkers.filter(t => !talkerSearch || (t.vm_name || `VM ${t.vmid}`).toLowerCase().includes(talkerSearch.toLowerCase()) || String(t.vmid).includes(talkerSearch))\n  const visiblePairs = (lensRows ?? topPairs).filter(p => !pairSearch || p.src_ip.includes(pairSearch) || p.dst_ip.includes(pairSearch) || String(p.dst_port).includes(pairSearch))\n  const talkerMax = Math.max(1, ...topTalkers.map(t => t.bytes_in + t.bytes_out))\n', "  const visibleTalkers = topTalkers.filter(t => !talkerSearch || (t.vm_name || `VM ${t.vmid}`).toLowerCase().includes(talkerSearch.toLowerCase()) || String(t.vmid).includes(talkerSearch))\n  const originRows = lens && lensRows ? sourceZoneSlices(lensRows, lens.resolve, lensRows.length) : []\n  const source = originRows.some(row => row.key === origin) ? origin : ''\n  const names = new Map(topTalkers.map(vm => [vm.vmid, vm.vm_name]))\n  const visiblePairs = (lensRows ?? topPairs).filter(p => {\n    if (source && lens && groupKeyOf(lens.resolve(p.src_ip, p.src_vmid)) !== source) return false\n    return [p.src_ip, p.dst_ip, p.dst_port, p.src_vmid && names.get(p.src_vmid), p.dst_vmid && names.get(p.dst_vmid),\n      lens?.labelOf(groupKeyOf(lens.resolve(p.src_ip, p.src_vmid))), lens?.labelOf(groupKeyOf(lens.resolve(p.dst_ip, p.dst_vmid)))]\n      .join(' ').toLowerCase().includes(pairSearch.trim().toLowerCase())\n  })\n  const talkerMax = Math.max(1, ...topTalkers.map(t => t.bytes_in + t.bytes_out))\n"),
    ('\n      {lens && lensRows && lensRows.length > 0 && <TrafficByZoneStrip pairs={lensRows} lens={lens} />}\n\n', '\n      {subTab !== 0 && lens && lensRows && lensRows.length > 0 && <TrafficByZoneStrip pairs={lensRows} lens={lens} />}\n\n'),
    ('\n          {/* KPI — MOAVI: 한 줄 요약 칸 (아이콘 상자 · 큰 숫자) */}\n          <Box sx={{ display: \'grid\', gridTemplateColumns: { xs: \'repeat(2, minmax(0, 1fr))\', md: \'repeat(4, minmax(0, 1fr))\' }, border: 1, borderColor: theme.palette.mode === \'dark\' ? \'rgba(255,255,255,0.16)\' : \'#C9D1DD\', borderRadius: 1.5, overflow: \'hidden\', bgcolor: \'background.paper\', boxShadow: \'0 1px 3px rgba(16,24,40,0.08)\' }}>\n            {[\n              { icon: \'ri-speed-up-line\', color: \'#1668E3\', label: t(\'networkFlows.flowRate\'), value: status?.flow_rate ? status.flow_rate.toFixed(1) : \'0\', hint: t(\'networkFlows.flowsPerSecond\') },\n              { icon: \'ri-computer-line\', color: \'#7F77DD\', label: t(\'networkFlows.activeVms\'), value: String(topTalkers.length || status?.active_vms || 0), hint: t(\'networkFlows.withTraffic\') },\n              { icon: \'ri-exchange-line\', color: \'#1D9E75\', label: t(\'networkFlows.totalBandwidth\'), value: topTalkers.length > 0 ? formatBytes(topTalkers.reduce((sum, t) => sum + t.bytes_in + t.bytes_out, 0)) : \'0 B\', hint: t(\'networkFlows.currentWindow\') },\n              { icon: \'ri-radar-line\', color: activeAgents > 0 && activeAgents === totalAgents ? \'#1D9E75\' : activeAgents > 0 ? \'#EF9F27\' : \'#888780\', label: t(\'networkFlows.agents\'), value: `${activeAgents}/${totalAgents}`, hint: t(\'networkFlows.sflowAgents\') },\n            ].map((k, i) => (\n              <Box key={k.label} sx={{ display: \'flex\', alignItems: \'center\', gap: 1.5, px: 2, py: 1.5, borderLeft: { md: i ? \'1px solid var(--mui-palette-divider)\' : 0 }, borderTop: { xs: i > 1 ? \'1px solid var(--mui-palette-divider)\' : 0, md: 0 }, borderColor: \'divider\', minWidth: 0 }}>\n                <Box sx={{ width: 36, height: 36, borderRadius: 2, display: \'grid\', placeItems: \'center\', bgcolor: `${k.color}1F`, color: k.color, flexShrink: 0 }}>\n                  <i className={k.icon} style={{ fontSize: 19 }} aria-hidden="true" />\n                </Box>\n                <Box sx={{ minWidth: 0 }}>\n                  <Typography sx={{ fontSize: 13, fontWeight: 600, color: \'text.primary\' }} noWrap>{k.label}</Typography>\n                  <Typography sx={{ fontSize: 22, fontWeight: 800, lineHeight: 1.2, color: \'text.primary\' }}>{k.value}</Typography>\n                  <Typography sx={{ fontSize: 12, color: \'text.secondary\' }} noWrap>{k.hint}</Typography>\n                </Box>\n              </Box>\n            ))}\n          </Box>\n\n          {/* sFlow Agents Status */}\n', "\n          <NetMetrics items={[\n              { icon: 'speed-up-line', color: '#1668E3', label: t('networkFlows.flowRate'), value: status?.flow_rate ? status.flow_rate.toFixed(1) : '0', hint: t('networkFlows.flowsPerSecond') },\n              { icon: 'computer-line', color: '#7F77DD', label: t('networkFlows.activeVms'), value: String(topTalkers.length || status?.active_vms || 0), hint: t('networkFlows.withTraffic') },\n              { icon: 'exchange-line', color: '#1D9E75', label: t('networkFlows.totalBandwidth'), value: topTalkers.length > 0 ? formatBytes(topTalkers.reduce((sum, t) => sum + t.bytes_in + t.bytes_out, 0)) : '0 B', hint: t('networkFlows.currentWindow') },\n              { icon: 'radar-line', color: activeAgents > 0 && activeAgents === totalAgents ? '#1D9E75' : activeAgents > 0 ? '#EF9F27' : '#888780', label: t('networkFlows.agents'), value: `${activeAgents}/${totalAgents}`, hint: t('networkFlows.sflowAgents') },\n          ]} />\n          {/* sFlow Agents Status */}\n"),
    ("\n          {/* Top Talkers + Top Sources/Destinations */}\n          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: lens ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))' }, gap: 2 }}>\n\n", "\n          <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: lens ? 'repeat(3,minmax(0,1fr))' : 'repeat(2,minmax(0,1fr))' } }}>\n            <TrafficTrend ids={topTalkers.slice(0,10).map(vm => vm.vmid)} samples={sparklineData} />\n            <NetPanel title={t('networkFlows.topPorts')} icon='bar-chart-horizontal-line'>\n              <Box sx={{ p: 1.5, maxHeight: 250, overflow: 'auto' }}>\n                {!topPorts.length && <FlowPanelEmptyState totalFlows={status?.total_flows ?? 0} activeVMs={status?.active_vms ?? 0} />}\n                {topPorts.map(port => (\n                  <Button key={port.protocol + port.port} fullWidth onClick={() => void handlePortClick(port)}\n                    sx={{ display: 'grid', gridTemplateColumns: 'minmax(62px,1fr) minmax(50px,2fr) auto', gap: 1, textAlign: 'left', textTransform: 'none', color: 'text.primary', fontSize: 12 }}>\n                    <span>{port.port} {port.service}</span>\n                    <Box sx={{ height: 7, bgcolor: 'action.selected' }}>\n                      <Box sx={{ height: 1, width: (100 * port.bytes / Math.max(1, ...topPorts.map(x => x.bytes))) + '%', bgcolor: RISKY_PORTS.has(Number(port.port)) ? 'warning.main' : 'primary.main' }} />\n                    </Box>\n                    {formatBytes(port.bytes)}\n                  </Button>\n                ))}\n              </Box>\n            </NetPanel>\n            {lens && lensRows && lensRows.length > 0 && <TrafficByZoneStrip pairs={lensRows} lens={lens} />}\n          </Box>\n          {/* Top Talkers + Top Sources/Destinations */}\n          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0,1.25fr) minmax(0,1fr)' }, gap: 2 }}>\n\n"),
    ("                        {visibleTalkers.map((talker) => (\n                          <TableRow key={talker.vmid} hover sx={{ cursor: 'pointer' }} onClick={() => setSelectedVM(talker)}>\n                            <TableCell sx={{ py: 0.75, fontSize: '0.8rem' }}>\n", "                        {visibleTalkers.map((talker) => (\n                          <TableRow key={talker.vmid} hover tabIndex={0} onKeyDown={e => { if (e.target === e.currentTarget && e.key === 'Enter') setSelectedVM(talker) }} sx={{ cursor: 'pointer' }} onClick={() => setSelectedVM(talker)}>\n                            <TableCell sx={{ py: 0.75, fontSize: '0.8rem' }}>\n"),
    ('            {/* Top Pairs */}\n            <Card variant="outlined" sx={{ ...panelSx(\'#7F77DD\'), \'--moavi-panel-line\': theme.palette.mode === \'dark\' ? \'rgba(255,255,255,0.16)\' : \'#C9D1DD\', \'--moavi-panel-head\': theme.palette.mode === \'dark\' ? \'rgba(255,255,255,0.05)\' : \'#EEF2F7\' }}>\n              <CardContent sx={{ p: 2, \'&:last-child\': { pb: 2 } }}>\n', '            {/* Top Pairs */}\n            <Card variant="outlined" sx={{ order: -1, ...panelSx(\'#7F77DD\'), \'--moavi-panel-line\': theme.palette.mode === \'dark\' ? \'rgba(255,255,255,0.16)\' : \'#C9D1DD\', \'--moavi-panel-head\': theme.palette.mode === \'dark\' ? \'rgba(255,255,255,0.05)\' : \'#EEF2F7\' }}>\n              <CardContent sx={{ p: 2, \'&:last-child\': { pb: 2 } }}>\n'),
    ('                  </Typography>\n                </Box>\n                <TextField\n', "                  </Typography>\n                  {lens && <NetSelect label={tr('출발 영역', 'Source zone')} value={source} onChange={setOrigin}\n                    options={[['', tr('전체 출발 영역','All source zones')], ...originRows.map((row): [string,string] => [row.key, lens.labelOf(row.key)])]} />}\n                  <Button size='small' variant='outlined' onClick={() => (onSubTabChange ?? setSubTab)(1)}>{tr('흐름 지도', 'Flow map')}</Button>\n                </Box>\n                <TextField\n"),
    ("                        {visiblePairs.map((pair, idx) => (\n                          <TableRow key={idx} hover sx={{ cursor: 'pointer' }} onClick={() => setSelectedPair(pair)}>\n                            <TableCell sx={{ py: 0.75, maxWidth: 260 }}>\n", "                        {visiblePairs.map((pair, idx) => (\n                          <TableRow key={idx} hover tabIndex={0} onKeyDown={e => { if (e.target === e.currentTarget && e.key === 'Enter') setSelectedPair(pair) }} sx={{ cursor: 'pointer' }} onClick={() => setSelectedPair(pair)}>\n                            <TableCell sx={{ py: 0.75, maxWidth: 260 }}>\n"),
    ('\n          {/* Top Ports */}\n          <Card variant="outlined" sx={{ ...panelSx(\'#EF9F27\'), \'--moavi-panel-line\': theme.palette.mode === \'dark\' ? \'rgba(255,255,255,0.16)\' : \'#C9D1DD\', \'--moavi-panel-head\': theme.palette.mode === \'dark\' ? \'rgba(255,255,255,0.05)\' : \'#EEF2F7\' }}>\n            <CardContent sx={{ p: 2, \'&:last-child\': { pb: 2 } }}>\n              <Box sx={panelHeadSx}>\n                <Typography sx={panelTitleSx}>\n                  <i className="ri-router-line" style={{ fontSize: 18, color: \'#EF9F27\' }} />\n                  {t(\'networkFlows.topPorts\')}\n                </Typography>\n                <Typography sx={{ fontSize: \'0.7rem\', color: \'text.secondary\', display: \'flex\', alignItems: \'center\', gap: 0.5 }}>\n                  <Box component="span" sx={{ width: 10, height: 10, borderRadius: 0.5, bgcolor: \'#EF9F27\' }} />RDP · SMB · DB …\n                </Typography>\n              </Box>\n              {topPorts.length === 0 ? (\n                <FlowPanelEmptyState totalFlows={status?.total_flows ?? 0} activeVMs={status?.active_vms ?? 0} />\n              ) : (\n                <Box sx={{ height: Math.max(200, topPorts.length * 32 + 40) }}>\n                  <ChartContainer>\n                    <BarChart\n                      data={topPorts.map(p => ({\n                        name: `${p.port}/${p.protocol}${p.service ? ` (${p.service})` : \'\'}`,\n                        bytes: p.bytes,\n                        percent: p.percent,\n                      }))}\n                      layout="vertical"\n                      margin={{ top: 5, right: 60, left: 10, bottom: 5 }}\n                    >\n                      <XAxis type="number" tickFormatter={(v) => formatBytes(v)} tick={{ fontSize: 11 }} />\n                      <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} width={140} />\n                      <RechartsTooltip\n                        cursor={{ fill: theme.palette.action.hover }}\n                        formatter={(value: number) => [formatBytes(value), \'Traffic\']}\n                        contentStyle={{\n                          fontSize: 12,\n                          borderRadius: 8,\n                          backgroundColor: theme.palette.background.paper,\n                          borderColor: theme.palette.divider,\n                          color: theme.palette.text.primary,\n                        }}\n                        itemStyle={{ color: theme.palette.text.primary }}\n                        labelStyle={{ color: theme.palette.text.secondary }}\n                      />\n                      <Bar dataKey="bytes" radius={[0, 4, 4, 0]} maxBarSize={20} onClick={(_data: any, idx: number) => handlePortClick(topPorts[idx])} style={{ cursor: \'pointer\' }}>\n                        {topPorts.map((_, idx) => (\n                          <Cell key={idx} fill={RISKY_PORTS.has(Number(topPorts[idx].port)) ? \'#EF9F27\' : idx === 0 ? \'#1D9E75\' : `#1D9E75${Math.max(40, 99 - idx * 8)}`} />\n                        ))}\n                      </Bar>\n                    </BarChart>\n                  </ChartContainer>\n                </Box>\n              )}\n            </CardContent>\n          </Card>\n        </Box>\n', '\n        </Box>\n'),
])

network_view('flows/TrafficByZoneStrip.tsx', "import { netHead } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { netHead } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ("  return (\n    <Box data-testid={testId} sx={{ minWidth: 0, p: 1.25, borderRadius: 1.5, bgcolor: 'action.hover' }}>\n      <Typography variant='caption' color='text.secondary' noWrap component='div'>{label}</Typography>\n", "  return (\n    <Box data-testid={testId} sx={{ minWidth: 0, p: 1.25, borderRadius: '3px', bgcolor: 'action.hover' }}>\n      <Typography variant='caption' color='text.secondary' noWrap component='div'>{label}</Typography>\n"),
    ("  return (\n    <Card variant='outlined' sx={{ borderRadius: 2 }} data-testid='traffic-by-zone'>\n      <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>\n        <Typography variant='subtitle2' fontWeight={700} sx={{ mb: 1.5 }}>\n          <i className='ri-shield-keyhole-line' style={{ fontSize: 16, marginRight: 6 }} />\n", "  return (\n    <Card variant='outlined' sx={{ borderRadius: '3px' }} data-testid='traffic-by-zone'>\n      <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>\n        <Typography variant='subtitle2' fontWeight={700} sx={{ ...netHead, mx: -2, mt: -2, mb: 1.5 }}>\n          <i className='ri-shield-keyhole-line' style={{ fontSize: 16, marginRight: 6 }} />\n"),
    ("        </Typography>\n        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 3fr) minmax(0, 2fr)' }, gap: 2, alignItems: 'center' }}>\n          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 1.5 }}>\n", "        </Typography>\n        <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 2, alignItems: 'center' }}>\n          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 1.5 }}>\n"),
])

# 탭 개편은 기존 네트워크 화면 패치 다음에 적용한다.
def network_layout(file, marker, pairs):
    path = FE / "src/app/(dashboard)/automation/network" / file
    if path.is_file() and marker in path.read_text(encoding="utf-8"):
        return
    patch(path, [(pattern, lambda match, value=new: value, None) for pattern, new in pairs])


# 네트워크 보안 B안 — 탭과 화면 이동
for _lang in ('ko', 'en', 'de', 'es', 'fr', 'zh-CN'):
    _layout = '''{
    "summary": "현황",
    "policy": "정책",
    "records": "기록",
    "home": "한눈에 보기",
    "map": "흐름 지도",
    "vmMap": "VM 흐름 지도",
    "stats": "통신 분석",
    "vms": "VM 보호 상태",
    "allowed": "허용 흐름",
    "history": "적용 이력",
    "drifts": "설정 불일치",
    "zones": "영역",
    "groups": "보안 그룹",
    "ipsets": "IP 세트",
    "aliases": "별칭",
    "rules": "Proxmox 방화벽 규칙",
    "blocked": "막힌 통신",
    "anomaly": "이상 트래픽",
    "flows": "sFlow 양",
    "logs": "방화벽 로그",
    "events": "영역 이벤트",
    "decisions": "처리 내역",
    "objects": "규칙과 객체",
    "related": "관련 기록",
    "navigate": "화면 이동",
    "details": "상세 보기",
    "close": "닫기",
    "refresh": "새로 고침",
    "fwOn": "방화벽 켜짐",
    "fwOff": "방화벽 꺼짐",
    "inbound": "들어오기 {policy, select, ACCEPT {허용} REJECT {거부} other {막음}}",
    "firewall": "방화벽",
    "suspect": "의심 흐름",
    "all": "전체 보기",
    "path": "정책 및 경로 검색",
    "expand": "지도 크게 보기",
    "settings": "정책 설정",
    "version": "정책 v{version}",
    "updated": "{time} 기준",
    "updating": "통신 목록 자동 갱신 · 1분",
    "showList": "목록 보기",
    "change": "적용 대기",
    "filters": "필터",
    "tools": "정책 도구",
    "unavailable": "확인할 수 없음",
    "connect": "네트워크 보안 현황을 보려면 상단에서 연결을 선택하세요."
  }''' if _lang == 'ko' else '''{
    "summary": "Summary",
    "policy": "Policy",
    "records": "Records",
    "home": "Overview",
    "map": "Flow map",
    "vmMap": "VM flow map",
    "stats": "Traffic analysis",
    "vms": "VM protection",
    "allowed": "Allowed flows",
    "history": "Apply history",
    "drifts": "Drifts",
    "zones": "Zones",
    "groups": "Security groups",
    "ipsets": "IP sets",
    "aliases": "Aliases",
    "rules": "Proxmox firewall rules",
    "blocked": "Blocked traffic",
    "anomaly": "Anomalies",
    "flows": "sFlow volume",
    "logs": "Firewall logs",
    "events": "Zone events",
    "decisions": "Decisions",
    "objects": "Rules and objects",
    "related": "Related records",
    "navigate": "Go to view",
    "details": "Details",
    "close": "Close",
    "refresh": "Refresh firewall data",
    "fwOn": "Firewall on",
    "fwOff": "Firewall off",
    "inbound": "Inbound {policy, select, ACCEPT {accept} REJECT {reject} other {drop}}",
    "firewall": "Firewall",
    "suspect": "Suspicious flows",
    "all": "See all",
    "path": "Policy and path search",
    "expand": "Open full map",
    "settings": "Policy settings",
    "version": "Policy v{version}",
    "updated": "As of {time}",
    "updating": "Traffic list refreshes every minute",
    "showList": "Open list",
    "change": "Pending changes",
    "filters": "Filters",
    "tools": "Policy tools",
    "unavailable": "Unavailable",
    "connect": "Select a connection to see network security status."
  }'''
    _key = '  "networkPage": {'
    patch(FE / "src/messages" / (_lang + ".json"), [
        (re.escape(_key), '  "networkLayout": ' + _layout + ',\n' + _key, '"networkLayout":'),
    ])


    _extra = '''  "pulseScale": {
    "width": "굵기",
    "packets": "패킷/분 (sFlow)",
    "bytes": "MB/분 (sFlow)",
    "hits": "관찰 횟수",
    "under": "{value} 미만",
    "above": "{value} 이상",
    "level": "{n}단계",
    "missing": "측정값 없음",
    "counts": "패킷 {packets} · 바이트 {bytes} · 관찰 {hits}회"
  },
''' if _lang == 'ko' else '''  "pulseScale": {
    "width": "Width",
    "packets": "packets/min (sFlow)",
    "bytes": "MB/min (sFlow)",
    "hits": "observations",
    "under": "< {value}",
    "above": "≥ {value}",
    "level": "Level {n}",
    "missing": "No measurement",
    "counts": "Packets {packets} · Bytes {bytes} · Observations {hits}"
  },
'''
    patch(FE / "src/messages" / (_lang + ".json"), [
        (re.escape('  "networkLayout": {'), _extra + '  "networkLayout": {', '"pulseScale":'),
    ])

    _extra = '''  "pulseNoc": {
    "title": "네트워크 보안 관제",
    "zones": "영역 흐름 지도",
    "live": "자동 갱신",
    "offline": "연결 끊김",
    "partial": "일부 조회 실패",
    "unknown": "방화벽 상태 미확인",
    "enabled": "방화벽 켜짐",
    "disabled": "방화벽 꺼짐",
    "stopped": "긴급 중지",
    "blocked": "막힌 통신",
    "pending": "결정 대기",
    "anomaly": "이상 트래픽",
    "apply": "적용 대기",
    "recent": "실시간 막힌 통신",
    "ten": "최근 10건",
    "alerts": "주의 경고",
    "hour": "최근 1시간 · 5분 단위",
    "trend": "막힌 통신 추이",
    "sum": "총 {n}회",
    "hits": "{n}회",
    "loading": "데이터를 읽는 중입니다.",
    "empty": "표시할 기록이 없습니다.",
    "error": "기록을 불러오지 못했습니다.",
    "limited": "대기 관찰 일부만 표시",
    "scope": "필터 적용 중",
    "unavailable": "사용할 수 없음",
    "denied": "브라우저에서 전체 화면을 허용하지 않아 창에 표시합니다.",
    "enter": "브라우저 전체 화면 (F)",
    "exit": "관제 화면 닫기 (Esc)",
    "clear": "상세 닫기",
    "details": "상세 정보",
    "sample": "입장 후 1분마다 표시된 값의 추이",
    "readOnly": "읽기 전용",
    "scan": "스캔 의심",
    "exfil": "유출 의심",
    "risky": "주의 포트",
    "new": "새 연결",
    "spike": "급증",
    "drop": "급감"
  },
''' if _lang == 'ko' else '''  "pulseNoc": {
    "title": "Network security monitor",
    "zones": "Zone flow map",
    "live": "Auto refresh",
    "offline": "Offline",
    "partial": "Some reads failed",
    "unknown": "Firewall unknown",
    "enabled": "Firewall on",
    "disabled": "Firewall off",
    "stopped": "Emergency stop",
    "blocked": "Blocked flows",
    "pending": "Awaiting decision",
    "anomaly": "Anomalies",
    "apply": "Pending changes",
    "recent": "Live blocked traffic",
    "ten": "Latest 10",
    "alerts": "Alerts",
    "hour": "Last hour · 5 min intervals",
    "trend": "Blocked traffic",
    "sum": "{n} hits",
    "hits": "{n} hits",
    "loading": "Loading data…",
    "empty": "No records to display.",
    "error": "Could not load records.",
    "limited": "Partial pending list",
    "scope": "Filters active",
    "unavailable": "Unavailable",
    "denied": "Browser full screen unavailable. Showing the monitor in this window.",
    "enter": "Browser full screen (F)",
    "exit": "Close monitor (Esc)",
    "clear": "Close details",
    "details": "Details",
    "sample": "Values sampled every minute since opening",
    "readOnly": "Read only",
    "scan": "Possible scan",
    "exfil": "Possible exfiltration",
    "risky": "Risky port",
    "new": "New links",
    "spike": "Spike",
    "drop": "Drop"
  },
'''
    patch(FE / "src/messages" / (_lang + ".json"), [
        (re.escape('  "networkLayout": {'), _extra + '  "networkLayout": {', '"pulseNoc":'),
    ])

    # 흐름 지도(영역)에는 오른쪽 고정 규칙 목록 대신 아래 탭과 선택 상세가 있다.
    _pulse = '흐름 한눈에' if _lang == 'ko' else 'Flows at a glance'
    _pulse_hint = ('카드에서 영역과 VM을 확인하고 곡선을 눌러 상세를 엽니다. VM 별 규칙은 지도 아래에 있습니다.'
                   if _lang == 'ko' else 'Select a card or VM dot for details, or a curve to inspect a flow. Rules per VM are below the map.')
    patch(FE / "src/messages" / (_lang + ".json"), [
        (r'"pulse": "[^"]*"', f'"pulse": "{_pulse}"', None),
        (r'"pulseHint": "[^"]*"', f'"pulseHint": "{_pulse_hint}"', None),
    ])

network_layout('page.tsx', 'import NetworkShell,', [
    (re.escape("import { useLocale, useTranslations } from 'next-intl'\n\nimport {\n  Alert, Box, Button, Card, Divider, FormControl, IconButton, InputLabel, Menu, MenuItem,\n  Select, useTheme, alpha\n"), "import { useTranslations } from 'next-intl'\n\nimport {\n  Alert, Box, Card, FormControl, IconButton, MenuItem, Select\n"),
    (re.escape("import MoaviEnterpriseModule, { type MoaviModuleGroup } from '@/components/moavi/enterprise/MoaviEnterpriseModule'\n"), "import NetworkShell, {\n  DECISIONS, EVENTS, FLOW_BASE, MS_BASE, STATS, VMS, ZONES_TAB, msValue,\n} from '@/components/moavi/enterprise/network/NetworkShell'\n"),
    (re.escape('/* ═══════════════════════════════════════════════════════════════════════════\n   MAIN PAGE, 8 tabs:') + r'(?s:.*?)' + re.escape("seTranslations()\n  const NT = NET_TEXT[useLocale() === 'en' ? 'en' : 'ko']\n"), "export default function NetworkAutomationPage() {\n  const { setPageInfo } = usePageTitle()\n  const t = useTranslations()\n  const nt = useTranslations('networkLayout')\n"),
    (re.escape('  const [rulesSubTab, setRulesSubTab] = useState(0)\n'), '  const dashboardView = [TAB.dashboard, STATS, VMS, DECISIONS].includes(activeTab)\n  const [rulesSubTab, setRulesSubTab] = useState(0)\n'),
    (re.escape('  const [moreAnchor, setMoreAnchor] = useState<HTMLElement | null>(null)\n'), ''),
    (re.escape('  const groupsShown = (activeTab === TAB.microseg || activeTab === TAB.dashboard) && connections.length > 1\n'), '  const groupsShown = (activeTab === TAB.microseg || dashboardView) && connections.length > 1\n'),
    (re.escape("      ? { label: `${NT.fwOn} · ${NT.policyIn(currentOptions.policy_in || 'DROP')}`, tone: 'ok' as const }\n      : { label: NT.fwOff, tone: 'warn' as const }\n"), "      ? { label: `${nt('fwOn')} · ${nt('inbound', { policy: currentOptions.policy_in || 'DROP' })}`, tone: 'ok' as const }\n      : { label: nt('fwOff'), tone: 'warn' as const }\n"),
    (re.escape('  // MOAVI: 일하는 순서대로 네 묶음 — 현황(보기) · 정책(허용 흐름 정하고 적용) · 통신 기록(막힌 · 이상 · 양 · 로그) · 객체 · 설정.\n  //  지운 ') + r'(?s:.*?)' + re.escape('g }[] = []\n  const moreShown = moreItems.find(m => m.value === shellValue)\n'), ''),
    (re.escape("        <MoaviEnterpriseModule\n          title={t('network.title')}\n          status={netStatus}\n          groups={netGroups}\n"), "        <NetworkShell\n          title={t('network.title')}\n          status={netStatus}\n          flowsLicensed={flowsLicensed}\n"),
    (re.escape("                <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexShrink: 0, pt: 0.75 }}") + r'(?s:.*?)' + re.escape(')}\n                  </Menu>\n                  </>}\n                </Box>\n'), '            <>\n              <FormControl size="small" sx={{ width: { xs: 150, sm: 185 }, maxWidth: \'100%\' }}>\n                {/* A group\'s label ("PVE-PROD + PVE-DR") is cut with an ellipsis; the whole label shows on hover. */}\n                <Select\n                  value={selectorValue}\n                  inputProps={{ \'aria-label\': t(\'firewall.connection\') }}\n                  onChange={(e) => {\n                    setPickedConnection(e.target.value)\n                    setVMFirewallData([])\n                  }}\n                  renderValue={(value) => {\n                    const entry = selectorItems.find(c => c.value === value)\n                    return entry ? <ConnectionsLabel connections={visible(entry.ids, connections)} kinds={connectionKinds} title={entry.label} /> : null\n                  }}\n                  sx={{ bgcolor: \'background.paper\', borderRadius: \'8px\', minHeight: 37 }}\n                >\n                  {selectorItems.map((c) => (\n                    <MenuItem key={c.value} value={c.value} title={c.label} sx={{ maxWidth: 420 }}>\n                      <ConnectionsLabel connections={visible(c.ids, connections)} kinds={connectionKinds} />\n                    </MenuItem>\n                  ))}\n                </Select>\n              </FormControl>\n              {groupsShown && connections.map(c => <ClusterGroupProbe key={c.id} connectionId={c.id} onGroup={reportGroup} />)}\n              <IconButton aria-label={nt(\'refresh\')} title={nt(\'refresh\')} sx={{ border: 1, borderColor: \'divider\', bgcolor: \'background.paper\', borderRadius: \'8px\', width: 37, height: 37 }} onClick={loadFirewallData} disabled={loading || !selectedConnection} size="small">\n                <i className={`ri-refresh-line ${loading ? \'animate-spin\' : \'\'}`} />\n              </IconButton>\n            </>\n'),
    (re.escape('          {/* MOAVI: 더보기에서 연 화면 — 위치와 닫기 */}\n          {moreShown && (\n            <Box data-testid=') + r'(?s:.*?)' + re.escape('        {/* Tab: Dashboard */}\n          {activeTab === TAB.dashboard && (\n'), '          {/* Tab: Dashboard */}\n          {dashboardView && (\n'),
    (re.escape('              onOpenAnomaly={() => changeTab(FLOW_BASE + 2)}\n'), '              onOpenAnomaly={flowsLicensed ? () => onShellChange(FLOW_BASE + 2) : undefined}\n'),
    (re.escape('          {/* MOAVI: 객체 · 설정 > 영역 — 영역마다 무엇을 막는지 한 줄 (고치기는 정책에서) */}\n'), '          {/* MOAVI: 정책 > 영역 — 영역마다 무엇을 막는지 한 줄 (고치기는 정책에서) */}\n'),
    (re.escape('          {activeTab === TAB.logging && selectedConnection && (\n            <LoggingTab\n              key={selectedConnection}\n'), '          {(activeTab === TAB.logging || activeTab === EVENTS) && selectedConnection && (\n            <LoggingTab\n              key={JSON.stringify([selectedConnection, activeTab])}\n              openEvents={activeTab === EVENTS}\n'),
    (re.escape('        </MoaviEnterpriseModule>\n'), '        </NetworkShell>\n'),
])

network_layout('page.links.test.tsx', 'const DESTINATION:', [
    (re.escape('/**\n'), "import { within } from '@testing-library/react'\n/**\n"),
    (re.escape('// MOAVI: 네 묶음(Summary · Policy · Traffic log · Objects & settings), 예전 More 메뉴 화면도 이 안에\nconst GROUP') + r'(?s:.*?)' + re.escape("(group)\n  if (sub) fireEvent.click(screen.getByRole('tab', { name: sub }))\n"), "const DESTINATION: Record<string, string> = {\n  'Network Flows': 'sFlow volume', Firewalling: 'Proxmox firewall rules', Logging: 'Firewall logs',\n  'Security Groups': 'Security groups', 'IP Sets': 'IP sets', Aliases: 'Aliases',\n}\nasync function goTo(tab: string) {\n  if (tab === 'Dashboard' || tab === 'Micro-segmentation') {\n    fireEvent.click(screen.getByRole('tab', { name: tab === 'Dashboard' ? 'Summary' : 'Policy' }))\n    return\n  }\n  fireEvent.click(screen.getByTestId('network-picker'))\n  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: DESTINATION[tab] }))\n  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())\n"),
    (re.escape("  it('is its own section, second, and groups the pairs by the zones of the connection selected on th") + r'(?s:.*?)' + re.escape("'tab', { name: 'sFlow volume' })).toHaveAttribute('aria-selected', 'true')\n"), "  it('opens in Records and groups the pairs by the zones of the connection selected on the page', async () => {\n    open('tab=flows&connection=dr')\n    expect((await screen.findByTestId('flows')).dataset.connection).toBe('dr')\n    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['Summary', 'Policy', 'Records'])\n    expect(screen.getByRole('tab', { name: 'Records' })).toHaveAttribute('aria-selected', 'true')\n    expect(screen.getByTestId('network-picker')).toHaveTextContent('sFlow volume')\n    for (const name of ['Blocked traffic', 'Anomalies', 'Firewall logs', 'Zone events', 'Decisions'])\n      expect(screen.getByRole('button', { name })).toBeEnabled()\n"),
    (re.escape("    expect(screen.queryByRole('tab', { name: 'sFlow volume' })).toBeNull()\n    expect(screen.queryByText('flows tab')).toBeNull()\n    goTo('Firewalling')\n"), "    fireEvent.click(screen.getByTestId('network-picker'))\n    for (const name of ['sFlow volume', 'VM flow map', 'Anomalies'])\n      expect(within(screen.getByRole('dialog')).queryByRole('button', { name })).toBeNull()\n    fireEvent.click(screen.getByRole('button', { name: 'Close' }))\n    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())\n    expect(screen.queryByText('flows tab')).toBeNull()\n    await goTo('Firewalling')\n"),
    (re.escape("  it('opens Micro-segmentation on the sub-tab of the link, over the one remembered', async () => {\n"), "  it.each([\n    ['overview', 'Summary', 'Flow map'], ['policy', 'Policy', 'Allowed flows'],\n    ['observation', 'Records', 'Blocked traffic'], ['history', 'Policy', 'Apply history'], ['drifts', 'Policy', 'Drifts'],\n  ])('keeps the old %s destination and returns to the section start', (sub, group, title) => {\n    open(`tab=microseg&sub=${sub}`)\n    const tab = screen.getByRole('tab', { name: group })\n    expect(tab).toHaveAttribute('aria-selected', 'true')\n    expect(screen.getByTestId('network-picker')).toHaveTextContent(title)\n    fireEvent.click(tab)\n    expect(screen.getByTestId('network-picker')).toHaveTextContent(group === 'Summary' ? 'Details' : group === 'Policy' ? 'Allowed flows' : 'Blocked traffic')\n  })\n\n  it('opens Micro-segmentation on the sub-tab of the link, over the one remembered', async () => {\n"),
    (re.escape("    expect(screen.getByRole('tab', { name: 'Flow map (zones)' })).toHaveAttribute('aria-selected', 'true')\n"), "    expect(screen.getByTestId('network-picker')).toHaveTextContent('Flow map')\n"),
    (re.escape("    goTo('Micro-segmentation')\n    expect((await screen.findByTestId('microseg')).dataset.connection).toBe('dr')\n    expect(selectedName()).toBe('PVE-DR + PVE9-A5000')\n    goTo('Dashboard')\n"), "    await goTo('Micro-segmentation')\n    expect((await screen.findByTestId('microseg')).dataset.connection).toBe('dr')\n    expect(selectedName()).toBe('PVE-DR + PVE9-A5000')\n    await goTo('Dashboard')\n"),
    (re.escape("    goTo('Firewalling')\n"), "    await goTo('Firewalling')\n"),
])

network_layout('page.test.tsx', 'const DESTINATION:', [
    (re.escape('/**\n'), "import { waitFor, within } from '@testing-library/react'\n/**\n"),
    (re.escape('// MOAVI: 네 묶음(Summary · Policy · Traffic log · Objects & settings), 예전 More 메뉴 화면도 이 안에\nconst GROUP') + r'(?s:.*?)' + re.escape("(group)\n  if (sub) fireEvent.click(screen.getByRole('tab', { name: sub }))\n"), "const DESTINATION: Record<string, string> = {\n  'Network Flows': 'sFlow volume', Firewalling: 'Proxmox firewall rules', Logging: 'Firewall logs',\n  'Security Groups': 'Security groups', 'IP Sets': 'IP sets', Aliases: 'Aliases',\n}\nasync function goTo(tab: string) {\n  if (tab === 'Dashboard' || tab === 'Micro-segmentation') {\n    fireEvent.click(screen.getByRole('tab', { name: tab === 'Dashboard' ? 'Summary' : 'Policy' }))\n    return\n  }\n  fireEvent.click(screen.getByTestId('network-picker'))\n  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: DESTINATION[tab] }))\n  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())\n"),
    (re.escape("  it('puts the connection selector on the row of the tabs, at its right end', async () => {\n    rend") + r'(?s:.*?)' + re.escape('))\n    expect(children[children.length - 1].contains(selector)).toBe(true)\n'), "  it('keeps the connection, refresh and navigation together above three tabs', async () => {\n    renderWithProviders(<NetworkAutomationPage />)\n    await screen.findByText(/dashboard tab/)\n    const header = within(screen.getByTestId('network-header'))\n    expect(header.getByRole('combobox')).toHaveTextContent('lab')\n    expect(header.getByRole('button', { name: 'Refresh firewall data' })).toBeEnabled()\n    expect(header.getByRole('button', { name: 'Details' })).toBeEnabled()\n    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['Summary', 'Policy', 'Records'])\n"),
    (re.escape("    expect(screen.getByRole('button', { name: '' })).toBeEnabled()\n"), "    expect(screen.getByRole('button', { name: 'Refresh firewall data' })).toBeEnabled()\n"),
    (re.escape('      goTo(tab)\n      expect(await screen.findByText(new RegExp(content))).toBeInTheDocument()\n'), '      await goTo(tab)\n      expect(await screen.findByText(new RegExp(content))).toBeInTheDocument()\n'),
    (re.escape('      goTo(tab)\n'), '      await goTo(tab)\n'),
    (re.escape("    // MOAVI: 객체 · 설정 묶음은 보안 그룹이 첫 탭(그 탭도 게스트 목록을 읽음) — 방화벽 규칙 탭으로 옮긴 뒤의 읽기만 셈\n    fireEvent.click(screen.getByRole('tab', { name: 'Objects & settings' }))\n    loadVMFirewallData.mockClear()\n    fireEvent.click(screen.getByRole('tab', { name: 'Proxmox firewall rules' }))\n"), "    fireEvent.click(screen.getByRole('tab', { name: 'Policy' }))\n    expect(loadVMFirewallData).not.toHaveBeenCalled()\n    fireEvent.click(screen.getByRole('button', { name: 'Proxmox firewall rules' }))\n"),
    (re.escape("    goTo('Security Groups')\n"), "    await goTo('Security Groups')\n"),
    (re.escape("    goTo('Dashboard')\n    goTo('Firewalling')\n"), "    await goTo('Dashboard')\n    await goTo('Firewalling')\n"),
    (re.escape("    await screen.findByRole('tab', { name: 'Objects & settings' })\n    goTo('Firewalling')\n"), "    await screen.findByRole('tab', { name: 'Policy' })\n    await goTo('Firewalling')\n"),
])

network_layout('components/LoggingTab.tsx', 'openEvents?: boolean', [
    (re.escape('  selectedConnection: string\n'), '  openEvents?: boolean\n  selectedConnection: string\n'),
    (re.escape('export default function LoggingTab({ selectedConnection, nodesList, securityGroups, firewallMode, connections }: Props) {\n'), 'export default function LoggingTab({ openEvents, selectedConnection, nodesList, securityGroups, firewallMode, connections }: Props) {\n'),
    (re.escape('  // Without the licence the relay refuses with FEATURE_REQUIRED: say that, not "apply a revision first".\n'), '  const [awaitingEvents, setAwaitingEvents] = useState(!!openEvents)\n  useEffect(() => {\n    if (!awaitingEvents || !microsegAvailable) return\n    setKind(\'microseg\')\n    setTarget({ kind: \'microseg\', key: \'microseg\', label: t(\'firewallLog.microseg.option\') })\n    setAwaitingEvents(false)\n  }, [awaitingEvents, microsegAvailable, t])\n  // Without the licence the relay refuses with FEATURE_REQUIRED: say that, not "apply a revision first".\n'),
    (re.escape("      onChange={(_, v) => { if (v?.kind !== 'microseg' || microsegAvailable) setTarget(v) }}\n"), "      onChange={(_, v) => { setAwaitingEvents(false); if (v?.kind !== 'microseg' || microsegAvailable) setTarget(v) }}\n"),
    (re.escape("    <Box sx={{ ...netCard, flex: '1 1 auto', display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'auto',\n"), "    <Box sx={{ ...netCard, flex: '1 1 auto', display: 'flex', flexDirection: 'column', minHeight: 0,\n"),
    (re.escape('              setKind(key)\n'), '              setAwaitingEvents(false)\n              setKind(key)\n'),
    (re.escape('      {!target && <Box sx={{ px: 2, pt: 2, pb: 2 }}>{picker}</Box>}\n'), '      {awaitingEvents && (policy || policyError) && <Typography role="status" sx={{ px: 2, pt: 2 }}>{unavailableReason}</Typography>}\n      {!target && <Box sx={{ px: 2, pt: 2, pb: 2 }}>{picker}</Box>}\n'),
])

network_layout('components/LoggingTab.test.tsx', 'openEvents={openEvents}', [
    (re.escape("function renderTab(firewallMode: 'cluster' | 'standalone' = 'cluster') {\n"), "function renderTab(firewallMode: 'cluster' | 'standalone' = 'cluster', openEvents = false) {\n"),
    (re.escape('        selectedConnection="conn-1"\n'), '        openEvents={openEvents}\n        selectedConnection="conn-1"\n'),
    (re.escape("  it('lists the cluster, the nodes, the guests and the groups, and reads nothing yet', async () => {\n"), "  it('opens zone events from Records only after a revision is available', async () => {\n    renderTab('cluster', true)\n    await waitFor(() => expect(eventReads()).toBeGreaterThan(0))\n    expect(api.getFirewallLog).not.toHaveBeenCalled()\n    cleanup()\n    policy = { ...POLICY, last_revision: null }\n    fetchMock.mockClear()\n    renderTab('cluster', true)\n    expect(await screen.findByRole('status')).toHaveTextContent(/revision|policy/i)\n    expect(eventReads()).toBe(0)\n  })\n\n  it('lists the cluster, the nodes, the guests and the groups, and reads nothing yet', async () => {\n"),
])

# 네트워크 보안 B안 — 현황
network_layout('components/DashboardTab.tsx', "const nt = useTranslations('networkLayout')", [
    (re.escape('\n      {/* 0. The clusters of a shared policy, one tile each, that filter the blocks (nothing for a ') + r'(?s:.*?)' + re.escape("rifts={() => openMicroseg('drifts')}\n          />\n        </Box>\n      )}\n\n"), ''),
    (re.escape("    <Box data-testid='dashboard' sx={{ p: 3, flex: '1 1 auto', display: 'flex', flexDirection: 'column', minHeight: 0 }}>\n      <FirewallLoadAlert error={loadError} onRetry={reload} />\n"), "    <Box data-testid='dashboard' sx={{ flex: '1 1 auto', display: 'flex', flexDirection: 'column', minHeight: 0 }}>\n      <FirewallLoadAlert error={loadError} onRetry={reload} />\n\n      {/* 0. The clusters of a shared policy, one tile each, that filter the blocks (nothing for a policy of one cluster) */}\n      {scope.shared && policy?.clusters && policyId && (\n        <Box sx={{ mb: 2.5 }}>\n          <ClusterStrip\n            connectionId={selectedConnection}\n            connectionName={connectionName}\n            links={policy.clusters}\n            connections={connections}\n            selected={filter}\n            missing={missing}\n            onSelect={cluster => setPicked(cluster ? { policyId, cluster } : null)}\n            onOpenDrifts={() => openMicroseg('drifts')}\n          />\n        </Box>\n      )}\n"),
    (re.escape("    {locale === 'en' ? 'Select a connection to see network security status.' : '네트워크 보안 현황을 보려면 상단에서 연결을 선택하세요.'}\n"), "    {nt('connect')}\n"),
    (re.escape('  const locale = useLocale()\n'), "  const nt = useTranslations('networkLayout')\n"),
    (re.escape("import { useLocale, useTranslations } from 'next-intl'\n"), "import { useTranslations } from 'next-intl'\n"),
])

# 네트워크 보안 B안 — 정책과 기록
network_layout('components/ObjectsTab.tsx', '<NetDialog open={aliasDialogOpen}', [
    (re.escape('          <Button variant="contained" onClick={() => { void handleUpdateAlias() }} disabled={!editingAlias || !objectWritable(editingAlias.name) || busy || !editingAlias?.cidr || !!cidrError(editingAlias?.cidr || \'\')}>{t(\'common.save\')}</Button>\n        </DialogActions>\n        </NetPanel>\n      </Box>}\n'), '          <Button variant="contained" onClick={() => { void handleUpdateAlias() }} disabled={!editingAlias || !objectWritable(editingAlias.name) || busy || !editingAlias?.cidr || !!cidrError(editingAlias?.cidr || \'\')}>{t(\'common.save\')}</Button>\n        </DialogActions>\n        </NetDialog>\n'),
    (re.escape('        </NetPanel>\n      </Box>}\n\n      {/* Edit Alias */}\n       {!!editingAlias && <Box role="dialog" aria-label={t(\'networkPage.editAlias\')}>\n        <NetPanel title={t(\'networkPage.editAlias\')} icon="edit-line">\n'), "        </NetDialog>\n\n      {/* Edit Alias */}\n        <NetDialog open={!!editingAlias} title={t('networkPage.editAlias')} close={() => setEditingAlias(null)}>\n"),
    (re.escape('       {aliasDialogOpen && <Box role="dialog" aria-label={t(\'networkPage.createAliasTitle\')}>\n        <NetPanel title={t(\'networkPage.createAliasTitle\')} icon="edit-line">\n'), "        <NetDialog open={aliasDialogOpen} title={t('networkPage.createAliasTitle')} close={() => setAliasDialogOpen(false)}>\n"),
    (re.escape('        <Box sx={netSplit}>\n'), "        <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: 'minmax(0,1fr)' }}>\n"),
    (re.escape('    <Box sx={{ p: 3 }}>\n'), '    <Box>\n'),
    (re.escape("import { netDialog } from '@/components/moavi/enterprise/network/NetPanels'\n"), "import { NetDialog, netDialog } from '@/components/moavi/enterprise/network/NetPanels'\n"),
])

network_layout('components/microseg/HistoryPanel.tsx', "id='run-detail-title'", [
    (re.escape('      </Drawer>\n'), '      </Dialog>\n'),
    (re.escape("              <Typography variant='subtitle1' fontWeight={600} sx={{ flex: 1 }}>\n"), "              <Typography id='run-detail-title' variant='subtitle1' fontWeight={600} sx={{ flex: 1 }}>\n"),
    (re.escape("      <Drawer anchor='right' open={details !== null} onClose={() => setDetails(null)} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 520 }, p: 2.5 } } }}>\n"), "      <Dialog fullWidth maxWidth='md' scroll='body' open={details !== null} onClose={() => setDetails(null)} aria-labelledby='run-detail-title' slotProps={{ paper: { sx: { p: 2.5 } } }}>\n"),
    (re.escape("          <Box ref={scrollRef} data-testid='history-scroll' sx={{ flex: '1 1 0', minHeight: 240, overflow: 'auto' }}>\n"), "          <Box ref={scrollRef} data-testid='history-scroll' sx={{ flex: '1 1 auto', minHeight: 240, overflowX: 'auto' }}>\n"),
    (re.escape("    <Box sx={{ ...netSplit, px: 2, pb: 2, overflow: 'auto', minHeight: 0, flex: 1, alignItems: 'stretch' }}>\n"), "    <Box sx={{ ...netSplit, minHeight: 0, flex: 1, alignItems: 'stretch' }}>\n"),
    (re.escape('  Box, Button, Chip, CircularProgress, Drawer, IconButton, Table, TableBody, TableCell, TableHead, TableRow, ToggleButton, ToggleButtonGroup, Tooltip, Typography,\n'), '  Box, Button, Chip, CircularProgress, Dialog, IconButton, Table, TableBody, TableCell, TableHead, TableRow, ToggleButton, ToggleButtonGroup, Tooltip, Typography,\n'),
])

network_layout('components/microseg/MicrosegTab.tsx', 'const [toolsOpen, setToolsOpen]', [
    (re.escape('        actions={onSubTabChange ? actionButtons : undefined}\n'), ''),
    (re.escape("    <Box sx={{ p: 3, flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>\n"), "    <Box sx={{ p: onSubTabChange ? 0 : 3, flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>\n      {onSubTabChange && (\n        <Box data-testid='microseg-actions' sx={{ ...netCard, ...netRow, px: 2, py: 1, minHeight: 58, mb: 1.5,\n          backgroundImage: 'linear-gradient(105deg, rgba(var(--mui-palette-primary-mainChannel) / .08), transparent)' }}>\n          <i className='ri-shield-check-line' />\n          <strong>{nt('version', { version: policy.version })}</strong>\n          {policy.last_revision?.created_at && <Typography variant='caption' color='text.secondary'>\n            {new Date(policy.last_revision.created_at).toLocaleString()}\n          </Typography>}\n          <Button size='small' onClick={() => goToSubTab('history')}>{nt('history')} ›</Button>\n          <Button size='small' onClick={() => goToSubTab('drifts')}>{nt('drifts')} ›</Button>\n          <Box sx={{ ...netRow, ml: 'auto', justifyContent: 'flex-end' }}>{actionButtons}</Box>\n        </Box>\n      )}\n"),
    (re.escape("            <IconButton aria-label={moaviKo ? '더 보기' : 'More'} onClick={e => setMoreMenu(e.currentTa") + r'(?s:.*?)' + re.escape("{{ marginRight: 8 }} />{t('settings.open')}</MenuItem>\n            </Menu>\n"), "            <IconButton aria-label={nt('tools')} aria-haspopup='dialog' onClick={() => setToolsOpen(true)}>\n              <i className='ri-more-2-fill' />\n            </IconButton>\n            <NetDialog title={nt('tools')} open={toolsOpen} close={() => setToolsOpen(false)}>\n              <Box sx={netRow}>\n                <Button variant='outlined' onClick={() => { setToolsOpen(false); onOpenPreflight() }} startIcon={<i className='ri-heart-pulse-line' />}>{t('policy.preflightButton')}</Button>\n                <Button variant='outlined' onClick={() => { setToolsOpen(false); onOpenSettings() }} startIcon={<i className='ri-settings-3-line' />}>{nt('settings')}</Button>\n              </Box>\n            </NetDialog>\n"),
    (re.escape("          <Box ref={setActionsSlot} data-testid='microseg-actions-slot' sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', flex: '1 1 auto', minWidth: 0, justifyContent: 'flex-end' }} />\n"), "          {!onSubTabChange && <Box ref={setActionsSlot} data-testid='microseg-actions-slot' sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', flex: '1 1 auto', minWidth: 0, justifyContent: 'flex-end' }} />}\n"),
    (re.escape("  const [moreMenu, setMoreMenu] = useState<HTMLElement | null>(null)\n  const moaviKo = useLocale() !== 'en'\n"), "  const [toolsOpen, setToolsOpen] = useState(false)\n  const nt = useTranslations('networkLayout')\n  const moaviKo = useLocale() === 'ko'\n"),
    (re.escape("  return (\n    <Box role='tabpanel' id={`microseg-panel-${tab}`} aria-labelledby={`microseg-tab-${tab}`} sx={{ pt: 3, flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>\n"), "  const t = useTranslations('microsegPilot')\n  return (\n    <Box role='tabpanel' id={`microseg-panel-${tab}`} aria-label={props.moaviView ? t(`subTabs.${tab}`) : undefined} aria-labelledby={props.moaviView ? undefined : `microseg-tab-${tab}`} sx={{ pt: props.moaviView ? 0 : 3, flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>\n"),
    (re.escape("import { Alert, Box, Button, CircularProgress, IconButton, Menu, MenuItem, Tab, Tabs, Tooltip, Typography } from '@mui/material'\n"), "import { NetDialog, netCard, netRow } from '@/components/moavi/enterprise/network/NetPanels'\nimport { Alert, Box, Button, CircularProgress, IconButton, Tab, Tabs, Tooltip, Typography } from '@mui/material'\n"),
])

network_layout('components/microseg/MicrosegTab.test.tsx', "describe('network policy toolbar'", [
    (re.escape("    expect(calls('GET /api/v1/firewall/microseg//policy')).toHaveLength(0)\n  })\n"), '    expect(calls(\'GET /api/v1/firewall/microseg//policy\')).toHaveLength(0)\n  })\n})\n\ndescribe(\'network policy toolbar\', () => {\n  it(\'keeps zone search, all flows and preflight accessible through centered dialogs\', async () => {\n    const change = vi.fn()\n    renderTab(<MicrosegTab connectionId="c1" subTab="policy" onSubTabChange={change} />)\n    const toolbar = within(await screen.findByTestId(\'microseg-actions\'))\n    expect(toolbar.getByTestId(\'moavi-apply\')).toBeInTheDocument()\n    fireEvent.click(toolbar.getByRole(\'button\', { name: /Apply history/ }))\n    expect(change).toHaveBeenCalledWith(\'history\')\n    fireEvent.click(toolbar.getByRole(\'button\', { name: /Drifts/ }))\n    expect(change).toHaveBeenCalledWith(\'drifts\')\n    fireEvent.click(toolbar.getByRole(\'button\', { name: \'Policy tools\' }))\n    const tools = within(screen.getByRole(\'dialog\', { name: \'Policy tools\' }))\n    expect(tools.getByRole(\'button\', { name: \'Pre-flight checks\' })).toBeEnabled()\n    expect(tools.getByRole(\'button\', { name: \'Policy settings\' })).toBeEnabled()\n    fireEvent.click(tools.getByRole(\'button\', { name: \'Close\' }))\n    await waitFor(() => expect(screen.queryByRole(\'dialog\')).toBeNull())\n    fireEvent.click(screen.getByTestId(\'policy-zones\'))\n    const zones = within(screen.getByRole(\'dialog\', { name: \'Zones\' }))\n    expect(zones.getByRole(\'textbox\')).toBeEnabled()\n    fireEvent.click(zones.getByTestId(\'moavi-zone-rail-all\'))\n    await waitFor(() => expect(screen.queryByRole(\'dialog\')).toBeNull())\n    expect(screen.getByRole(\'button\', { name: \'New flow\' })).toBeEnabled()\n  })\n\n  it(\'keeps the observation filter controls in a dialog with the page navigation\', async () => {\n    renderTab(<MicrosegTab connectionId="c1" subTab="observation" onSubTabChange={vi.fn()} />)\n    fireEvent.click(await screen.findByRole(\'button\', { name: /Filters ·/ }))\n    const filters = within(screen.getByRole(\'dialog\', { name: \'Filters\' }))\n    expect(filters.getByTestId(\'observation-filters\')).toBeInTheDocument()\n    expect(filters.getAllByRole(\'combobox\').length).toBeGreaterThanOrEqual(4)\n  })\n'),
])

network_layout('components/microseg/PolicyPanel.tsx', "data-testid='policy-zones'", [
    (re.escape('            onSelect={setRailPick}\n            onAdd={canWrite ? () => setZoneDialog({ item: null }) : undefined}\n            onReload={reloadPolicy}\n          />\n'), '            onSelect={id => { setRailPick(id); setZonesOpen(false) }}\n            onAdd={canWrite ? () => { setZonesOpen(false); setZoneDialog({ item: null }) } : undefined}\n            onReload={reloadPolicy}\n          />\n          </NetDialog>\n'),
    (re.escape("        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '340px minmax(0, 1fr)' }, gap: 1.5, alignItems: 'stretch' }}>\n"), "        <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 1.5 }}>\n          <Box sx={{ ...netCard, ...netHead }}>\n            <i className='ri-shield-check-line' /><strong>{nt('allowed')}</strong>\n            <Button data-testid='policy-zones' size='small' variant='outlined' onClick={() => setZonesOpen(true)} aria-haspopup='dialog'\n              endIcon={<i className='ri-arrow-down-s-line' />} sx={{ ml: 'auto', maxWidth: '100%' }}>\n              {focusZone?.name ?? nt('zones')}\n            </Button>\n            <WriteTip>\n              <Button size='small' variant='outlined' disabled={!canWrite} onClick={() => setZoneDialog({ item: null })}\n                startIcon={<i className='ri-add-line' />}>{t('addZone')}</Button>\n            </WriteTip>\n            {onOpenSettings && <Button size='small' onClick={onOpenSettings}>{nt('settings')}</Button>}\n          </Box>\n          <NetDialog open={zonesOpen} title={nt('zones')} close={() => setZonesOpen(false)}>\n"),
    (re.escape('      // MOAVI: 왼쪽 영역 목록 · 오른쪽 고른 영역(VM · 상태)과 그 영역의 허용 흐름. MOAVI 화면이 아니면 원래대로 모두 위아래로\n'), '      // MOAVI: 영역 선택과 그 영역의 허용 흐름. MOAVI 화면이 아니면 원래대로 모두 위아래로\n'),
    (re.escape("  const ko = useLocale() !== 'en'\n"), "  const ko = useLocale() === 'ko'\n"),
    (re.escape('  // MOAVI 표 보기: 왼쪽에서 고른 영역 (처음엔 첫 영역 — 영역과 그 VM 이 바로 보이게)\n'), "  const nt = useTranslations('networkLayout')\n  const [zonesOpen, setZonesOpen] = useState(false)\n  // 영역 선택은 중앙 창에서 한다. 기존의 첫 영역과 전체 보기 선택을 유지한다.\n"),
    (re.escape('export default function PolicyPanel({ connectionId, policy, reloadPolicy, goToSubTab, startRun, onOpenPlan, onOpenPreflight, anchor, clusterIds, clusterName, moaviView }: MicrosegSubTabProps) {\n'), 'export default function PolicyPanel({ connectionId, policy, reloadPolicy, goToSubTab, startRun, onOpenPlan, onOpenPreflight, onOpenSettings, anchor, clusterIds, clusterName, moaviView }: MicrosegSubTabProps) {\n'),
    (re.escape("import { MicrosegActionsSlot, SlotActions, useMicrosegWrite } from './microsegAccess'\n"), "import { MicrosegActionsSlot, SlotActions, WriteTip, useMicrosegWrite } from './microsegAccess'\n"),
    (re.escape("import { NetPanel, netRow, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n"), "import { NetDialog, NetPanel, netCard, netHead, netRow, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n"),
])

network_layout('components/microseg/ObservationPanel.tsx', 'setFiltersOpen(true)', [
    (re.escape('        {/* MOAVI: 그림으로 · 표로 는 따로 줄을 두지 않고 쪽 넘김 옆에 */}\n        {moaviView && <MoaviViewSwitch inline value={moaviShown} onChange={setMoaviShown} />}\n'), ''),
    (re.escape("      <Box sx={{ ...netCard, p: 1.5, mb: 1.5 }}>\n      <ObservationFilters values={filters} zones={policy.zones} onChange={changeFilters} clusters={clusterOptions} />\n      <NetSearch label={tr('현재 쪽 영역, 주소, 서비스 검색','Search this page by zone, address or service')} value={query} onChange={v => { setQuery(v); setSelected(new Set()) }} />\n"), "      <Box sx={{ ...netCard, ...netHead, mb: 1.5 }}>\n        {moaviView && <><i className='ri-shield-cross-line' /><strong style={{ marginRight: 'auto' }}>{nt('blocked')}</strong></>}\n        <NetSearch label={tr('현재 쪽 영역, 주소, 서비스 검색','Search this page by zone, address or service')} value={query} onChange={v => { setQuery(v); setSelected(new Set()) }} />\n        {moaviView ? <>\n          <Button size='small' variant='outlined' startIcon={<i className='ri-filter-line' />} aria-haspopup='dialog' onClick={() => setFiltersOpen(true)}>\n            {nt('filters')} · {Object.values(filters).filter(Boolean).length}\n          </Button>\n          <NetDialog open={filtersOpen} title={nt('filters')} close={() => setFiltersOpen(false)}>\n            <ObservationFilters values={filters} zones={policy.zones} onChange={changeFilters} clusters={clusterOptions} />\n          </NetDialog>\n          <MoaviViewSwitch inline value={moaviShown} onChange={setMoaviShown} />\n        </> : <ObservationFilters values={filters} zones={policy.zones} onChange={changeFilters} clusters={clusterOptions} />}\n"),
    (re.escape('    <Box sx={{ px: 3, pb: 3 }}>\n      {data && <NetMetrics items={[\n'), '    <Box sx={{ px: moaviView ? 0 : 3, pb: moaviView ? 0 : 3 }}>\n      {data && <NetMetrics items={[\n'),
    (re.escape('      <Box sx={{ px: 3, pb: 3 }}>\n'), '      <Box sx={{ px: moaviView ? 0 : 3, pb: moaviView ? 0 : 3 }}>\n'),
    (re.escape('  // MOAVI: 받은 편지함(그림) / 표 — 페이지 틀 안에서만, 기본 그림. 현황에서 특정 영역·종류로 열면 그 표\n'), "  const nt = useTranslations('networkLayout')\n  const [filtersOpen, setFiltersOpen] = useState(false)\n  // MOAVI: 받은 편지함(그림) / 표 — 페이지 틀 안에서만, 기본 표. 현황에서 특정 영역·종류로 열면 그 표\n"),
    (re.escape("import { NetMetrics, NetSearch, NetPanel, netSplit, netHead, netCard, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n"), "import { NetDialog, NetMetrics, NetSearch, NetPanel, netSplit, netHead, netCard, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n"),
])

network_layout('components/flows/FlowsTab.tsx', '<Box sx={{ p: 1.5, minWidth: 0 }}>', [
    (re.escape('                  <MicrosegAccessProvider value={microsegAccess}>\n                  <TableContainer sx={{ maxHeight: 400 }}>\n'), '                  <MicrosegAccessProvider value={microsegAccess}>\n                  <TableContainer>\n'),
    (re.escape('                  <TableContainer sx={{ maxHeight: 400 }}>\n'), '                  <TableContainer>\n'),
    (re.escape("              <Box sx={{ p: 1.5, maxHeight: 250, overflow: 'auto' }}>\n"), '              <Box sx={{ p: 1.5, minWidth: 0 }}>\n'),
])

network_layout('components/flows/SankeyChart.tsx', "<Box sx={{ p: 1.5, display: 'grid', gap: 1, minWidth: 0 }}>", [
    (re.escape("          <Box sx={{ p: 1.5, display: 'grid', gap: 1, maxHeight: 340, overflow: 'auto' }}>\n"), "          <Box sx={{ p: 1.5, display: 'grid', gap: 1, minWidth: 0 }}>\n"),
])

# 네트워크 보안 B안 — 방화벽 규칙 표와 더 보기 창
network_layout('components/rules/FirewallingView.tsx', "md: cluster ? 'repeat(2, minmax(0,1fr))'", [
    (re.escape("      <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 1.5 }}>\n"), "      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0,1fr)', md: cluster ? 'repeat(2, minmax(0,1fr))' : 'minmax(0,1fr)' }, gap: 1.5 }}>\n"),
    (re.escape("        <Table size='small' sx={{ minWidth: 1180 }}>\n"), "        <Table size='small' sx={{ width: '100%', '& th, & td': { whiteSpace: 'normal', overflowWrap: 'anywhere' } }}>\n"),
    (re.escape('      <Box sx={netSplit}>\n'), "      <Box sx={{ ...netSplit, gridTemplateColumns: 'minmax(0,1fr)' }}>\n"),
])

network_layout('components/rules/FirewallingView.test.tsx', "within(await screen.findByRole('dialog', { name: 'More' }))", [
    (re.escape("    renderView(props({ clusterOptions: { enable: 1, policy_in: 'DROP', policy_out: 'ACCEPT' } }))\n    fireEvent.click(screen.getByRole('button', { name: 'More' }))\n    fireEvent.click(await screen.findByRole('menuitem', { name: 'Cluster firewall options' }))\n"), "    renderView(props({ clusterOptions: { enable: 1, policy_in: 'DROP', policy_out: 'ACCEPT' } }))\n    fireEvent.click(screen.getByRole('button', { name: 'More' }))\n    fireEvent.click(within(await screen.findByRole('dialog', { name: 'More' })).getByRole('button', { name: 'Cluster firewall options' }))\n"),
    (re.escape("    fireEvent.click(screen.getByRole('button', { name: 'More' }))\n    fireEvent.click(await screen.findByRole('menuitem', { name: 'Cluster firewall options' }))\n"), "    fireEvent.click(screen.getByRole('button', { name: 'More' }))\n    fireEvent.click(within(await screen.findByRole('dialog', { name: 'More' })).getByRole('button', { name: 'Cluster firewall options' }))\n"),
])

network_layout('components/rules/DfwToolbar.tsx', 'const [moreOpen, setMoreOpen]', [
    (re.escape("        <Button variant='outlined' size='small' onClick={e => setAnchor(e.currentTarget)} endIcon={<") + r'(?s:.*?)' + re.escape('        {item.label}\n            </MenuItem>\n          ))}\n        </Menu>\n'), "        <Button variant='outlined' size='small' onClick={() => setMoreOpen(true)} endIcon={<i className='ri-more-line' />} aria-haspopup='dialog'>\n          {tg('common.more')}\n        </Button>\n        <NetDialog open={moreOpen} close={() => setMoreOpen(false)} title={tg('common.more')}>\n          <Box sx={{ display: 'grid', gap: 1 }}>\n            {menu.map(item => (\n              <Button key={item.label} variant='outlined' disabled={item.disabled || (item.write && !canWrite)}\n                onClick={() => { setMoreOpen(false); item.onClick() }} sx={{ justifyContent: 'flex-start' }}>\n                {item.label}\n              </Button>\n            ))}\n          </Box>\n        </NetDialog>\n"),
    (re.escape("  const [anchor, setAnchor] = useState<HTMLElement | null>(null)\n  return (\n    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px 24px' }}>\n      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, minWidth: 0 }}>\n"), "  const [moreOpen, setMoreOpen] = useState(false)\n  return (\n    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>\n      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, flex: '1 1 auto', minWidth: 0 }}>\n"),
    (re.escape("        sx={{ width: 240, '& fieldset': { borderColor: paletteAlpha(theme, 'divider', 0.6) } }} />\n"), "        sx={{ flex: '1 1 160px', minWidth: 125, maxWidth: 280, '& fieldset': { borderColor: paletteAlpha(theme, 'divider', 0.6) } }} />\n"),
    (re.escape("import { WriteTip } from '../microseg/microsegAccess'\n"), "import { NetDialog } from '@/components/moavi/enterprise/network/NetPanels'\nimport { WriteTip } from '../microseg/microsegAccess'\n"),
    (re.escape("import { Box, Button, Menu, MenuItem, Select, TextField, useTheme } from '@mui/material'\n"), "import { Box, Button, MenuItem, Select, TextField, useTheme } from '@mui/material'\n"),
])

# 네트워크 보안 B안 끝



# 사이트 복구 페이지의 표시 부분만 바꾼다. 요청·실행 처리기는 upstream을 유지한다.
_sr_page = FE / 'src/app/(dashboard)/automation/site-recovery/page.tsx'
_sr_source = _sr_page.read_text(encoding="utf-8")
if 'import RecoveryNavigation ' not in _sr_source:
    for _start, _end, _replacement in [
        ('import MoaviEnterpriseModule', 'import ProviderTenantGuard', """import RecoveryNavigation from '@/components/automation/site-recovery/RecoveryNavigation'
import type { MoaviModuleTone } from '@/components/moavi/enterprise/MoaviEnterpriseModule'
"""),
        ('  // MOAVI: 복제하는 쪽에 따라', '  const moduleStatus', ''),
        ('        <MoaviEnterpriseModule', '        {tab < 6 && discoveryLoading', """        <RecoveryNavigation tab={tab} select={setTab} available={canAccessRecovery} hasPlans={!!plans?.length}
          status={moduleStatus} errors={errorCount}
          createJob={<Button variant='contained' startIcon={<i className='ri-add-line' />}
            disabled={tab < 6 && !canCreateProtection} data-testid={tab >= 6 ? 'dr-header-new-job' : undefined}
            onClick={() => tab >= 6 ? setHvNewJob(n => n + 1) : setCreateJobOpen(true)}>
            {t('siteRecovery.createJob.title')}
          </Button>}
          createPlan={<Button variant='contained' startIcon={<i className='ri-add-line' />}
            disabled={tab < 6 && !jobs?.length} data-testid={tab >= 6 ? 'dr-header-new-plan' : undefined}
            onClick={() => tab >= 6 ? setHvNewPlan(n => n + 1) : setCreatePlanOpen(true)}>
            {t('siteRecovery.createPlan.title')}
          </Button>}
        >
"""),
        ('<SnapshotsTab connections=', '{connections}', '<SnapshotsTab jobs={jobs || []} connections='),
        ('        {tab === 3 && canAccessRecovery', '            plans={plans', """        {(tab === 3 || (tab === 5 && !!plans?.length)) && canAccessRecovery && (
          <RecoveryPlansTab
            training={tab === 5}
"""),
        ('        </MoaviEnterpriseModule>', '        {/* Dialogs */}', """        </RecoveryNavigation>

"""),
        ('  Alert, Box, Button, Chip,', ' CircularProgress', """  Alert, Box, Button,"""),
        ('    clusterDr:', 'subtitle:', """    """),
        ('    clusterDr:', 'subtitle:', """    """),
        ('    overview:', '    ok:', ''),
        ('    overview:', '    ok:', ''),
    ]:
        _i = _sr_source.index(_start)
        _j = _sr_source.index(_end, _i + len(_start))
        _sr_source = _sr_source[:_i] + _replacement + _sr_source[_j:]
    _sr_page.write_text(_sr_source, encoding="utf-8")
    changed.append(str(_sr_page.relative_to(ROOT)))


_sr_test = FE / 'src/app/(dashboard)/automation/site-recovery/page.test.tsx'
if _sr_test.exists() and 'keeps the selected task across products' not in _sr_test.read_text(encoding="utf-8"):
    patch(_sr_test, [(re.escape(a), lambda match, value=b: value, None) for a, b in [
        ("\n// MOAVI: 탭은 묶음(클러스터 간 DR · VMware → Proxmox DR) 안에 있음 — 묶음을 먼저 고른 뒤 탭을 엶\nasync function openSection(group: string, tab: string) {\n  await userEvent.click(screen.getByRole('tab', { name: group }))\n  await userEvent.click(screen.getByRole('tab', { name: tab }))\n}\n", "\nvi.mock('@/components/moavi/dr/MoaviDrTab', () => ({ default: ({ view }: { view: string }) => <div>VMware {view}</div> }))\n\nasync function openSection(group: string, tab: string) {\n  await userEvent.click(screen.getByRole('button', { name: group }))\n  const recovery = tab === 'Recovery plans' || tab === 'Emergency recovery'\n  await userEvent.click(screen.getByRole('tab', { name: recovery ? 'Recovery' : tab }))\n  if (recovery) await userEvent.click(screen.getByRole('button', { name: tab === 'Recovery plans' ? 'Recover the full plan' : 'Start a single VM' }))\n}\n"),
        ("\n  await openSection('Cluster-to-cluster DR', 'Emergency recovery')\n\n", "\n  await openSection('Between Proxmox clusters', 'Emergency recovery')\n\n"),
        ("  renderWithProviders(<SiteRecoveryPage />)\n  await waitFor(() => expect(screen.getByRole('button', { name: 'Create Replication Job' })).toBeEnabled())\n", "  renderWithProviders(<SiteRecoveryPage />)\n  await openSection('Between Proxmox clusters', 'Replication')\n  await waitFor(() => expect(screen.getByRole('button', { name: 'Create Replication Job' })).toBeEnabled())\n"),
        ("  expect(screen.getByText('Create job dialog')).toBeInTheDocument()\n  await openSection('Cluster-to-cluster DR', 'Failure simulation')\n  expect(screen.getByText('Simulation: false')).toBeInTheDocument()\n", "  expect(screen.getByText('Create job dialog')).toBeInTheDocument()\n  await openSection('Between Proxmox clusters', 'Drills')\n  expect(screen.getByText('Simulation: false')).toBeInTheDocument()\n"),
        ("  expect(screen.queryByRole('button', { name: 'Create Replication Job' })).not.toBeInTheDocument()\n  // MOAVI: 복구 기능을 쓸 수 없으면 클러스터 간 DR 의 탭은 막히고 장애 시뮬레이션만 열림 (VMware → Proxmox DR 묶음은 따로 열림)\n  expect(screen.getByRole('tab', { name: 'Replication jobs' })).toBeDisabled()\n  expect(screen.getByRole('tab', { name: 'Recovery plans' })).toBeDisabled()\n  expect(screen.getByRole('tab', { name: 'Failure simulation' })).toHaveAttribute('aria-selected', 'true')\n  expect(screen.getByRole('tab', { name: 'VMware → Proxmox DR' })).not.toBeDisabled()\n})\n", "  expect(screen.queryByRole('button', { name: 'Create Replication Job' })).not.toBeInTheDocument()\n  // MOAVI: 복구 기능을 쓸 수 없으면 클러스터 간 DR 의 탭은 막히고 장애 시뮬레이션만 열림 (VMware → Proxmox 묶음은 따로 열림)\n  expect(screen.getByRole('tab', { name: 'Replication' })).toBeDisabled()\n  expect(screen.getByRole('tab', { name: 'Recovery' })).toBeDisabled()\n  expect(screen.getByRole('tab', { name: 'Drills' })).toHaveAttribute('aria-selected', 'true')\n  expect(screen.getByRole('button', { name: 'VMware → Proxmox' })).not.toBeDisabled()\n})\n"),
        ("  renderWithProviders(<SiteRecoveryPage />)\n  await openSection('Cluster-to-cluster DR', 'Recovery plans')\n  expect(screen.getByText('Recovery plans content')).toBeInTheDocument()\n  await openSection('Cluster-to-cluster DR', 'Emergency recovery')\n  expect(screen.getByText('Emergency content')).toBeInTheDocument()\n  expect(screen.getByRole('button', { name: 'Create Replication Job' })).toBeDisabled()\n", "  renderWithProviders(<SiteRecoveryPage />)\n  await openSection('Between Proxmox clusters', 'Recovery plans')\n  expect(screen.getByText('Recovery plans content')).toBeInTheDocument()\n  await openSection('Between Proxmox clusters', 'Emergency recovery')\n  expect(screen.getByText('Emergency content')).toBeInTheDocument()\n  await openSection('Between Proxmox clusters', 'Replication')\n  expect(screen.getByRole('button', { name: 'Create Replication Job' })).toBeDisabled()\n"),
        ("  renderWithProviders(<SiteRecoveryPage />)\n  await openSection('Cluster-to-cluster DR', 'Recovery plans')\n  await userEvent.click(screen.getByRole('button', { name: 'Delete plan' }))\n", "  renderWithProviders(<SiteRecoveryPage />)\n  await openSection('Between Proxmox clusters', 'Recovery plans')\n  await userEvent.click(screen.getByRole('button', { name: 'Delete plan' }))\n"),
        ("  await screen.findByText(/Storage discovery failed for a connection/)\n  expect(screen.getByRole('tab', { name: 'Cluster-to-cluster DR' })).toBeEnabled()\n  await userEvent.click(screen.getByRole('tab', { name: 'Cluster-to-cluster DR' }))\n  expect(screen.getByRole('tab', { name: 'Recovery plans' })).toBeEnabled()\n  expect(screen.getByRole('tab', { name: 'Emergency recovery' })).toBeEnabled()\n  expect(screen.getByRole('button', { name: 'Create Replication Job' })).toBeDisabled()\n", "  await screen.findByText(/Storage discovery failed for a connection/)\n  expect(screen.getByRole('button', { name: 'Between Proxmox clusters' })).toBeEnabled()\n  await userEvent.click(screen.getByRole('button', { name: 'Between Proxmox clusters' }))\n  expect(screen.getByRole('tab', { name: 'Recovery' })).toBeEnabled()\n  await openSection('Between Proxmox clusters', 'Emergency recovery')\n  expect(screen.getByRole('button', { name: 'Start a single VM' })).toBeEnabled()\n  await openSection('Between Proxmox clusters', 'Replication')\n  expect(screen.getByRole('button', { name: 'Create Replication Job' })).toBeDisabled()\n"),
        ("  view.rerender(<SiteRecoveryPage />)\n  await waitFor(() => expect(screen.getByRole('tab', { name: 'Failure simulation' })).toHaveAttribute('aria-selected', 'true'))\n})\n", "  view.rerender(<SiteRecoveryPage />)\n  await waitFor(() => expect(screen.getByRole('tab', { name: 'Drills' })).toHaveAttribute('aria-selected', 'true'))\n})\n"),
        ("  renderWithProviders(<SiteRecoveryPage />)\n  if (label === 'Resume job') await userEvent.click(screen.getByRole('tab', { name: 'Replication jobs' }))\n  await userEvent.click(screen.getByRole('button', { name: label }))\n", "  renderWithProviders(<SiteRecoveryPage />)\n  if (label === 'Resume job') await userEvent.click(screen.getByRole('tab', { name: 'Replication' }))\n  await userEvent.click(screen.getByRole('button', { name: label }))\n"),
        ("  renderWithProviders(<SiteRecoveryPage />)\n  await userEvent.click(screen.getByRole('tab', { name: 'Replication jobs' }))\n  await userEvent.click(screen.getByRole('button', { name: 'Pause job' }))\n", "  renderWithProviders(<SiteRecoveryPage />)\n  await userEvent.click(screen.getByRole('tab', { name: 'Replication' }))\n  await userEvent.click(screen.getByRole('button', { name: 'Pause job' }))\n"),
        ("  renderWithProviders(<SiteRecoveryPage />)\n  await userEvent.click(screen.getByRole('tab', { name: 'Replication jobs' }))\n  await userEvent.click(screen.getByRole('button', { name: 'Pause job' }))\n", "  renderWithProviders(<SiteRecoveryPage />)\n  await userEvent.click(screen.getByRole('tab', { name: 'Replication' }))\n  await userEvent.click(screen.getByRole('button', { name: 'Pause job' }))\n"),
        ("  renderWithProviders(<SiteRecoveryPage />)\n  await openSection('Cluster-to-cluster DR', 'Emergency recovery')\n  await userEvent.click(screen.getByRole('button', { name: 'Start DR VM' }))\n", "  renderWithProviders(<SiteRecoveryPage />)\n  await openSection('Between Proxmox clusters', 'Emergency recovery')\n  await userEvent.click(screen.getByRole('button', { name: 'Start DR VM' }))\n"),
        ("\n  await userEvent.click(screen.getByRole('button', { name: 'Create Recovery Plan' }))\n", "\n  await openSection('Between Proxmox clusters', 'Recovery plans')\n  await userEvent.click(screen.getByRole('button', { name: 'Create Recovery Plan' }))\n"),
        ("\n  await openSection('Cluster-to-cluster DR', 'Recovery plans')\n  await userEvent.click(screen.getByRole('button', { name: 'Edit plan' }))\n", "\n  await openSection('Between Proxmox clusters', 'Recovery plans')\n  await userEvent.click(screen.getByRole('button', { name: 'Edit plan' }))\n"),
        ("\n  await openSection('Cluster-to-cluster DR', 'Recovery plans')\n  expect(screen.queryByRole('button', { name: 'Submit plan' })).not.toBeInTheDocument()\n", "\n  await openSection('Between Proxmox clusters', 'Recovery plans')\n  expect(screen.queryByRole('button', { name: 'Submit plan' })).not.toBeInTheDocument()\n"),
        ("\n  await openSection('Cluster-to-cluster DR', 'Recovery plans')\n  await userEvent.click(screen.getByRole('button', { name: 'Edit plan' }))\n", "\n  await openSection('Between Proxmox clusters', 'Recovery plans')\n  await userEvent.click(screen.getByRole('button', { name: 'Edit plan' }))\n"),
        ("\n  await userEvent.click(screen.getByRole('tab', { name: 'Replication jobs' }))\n  expect(screen.queryByText(/Edit job dialog/)).not.toBeInTheDocument()\n", "\n  await userEvent.click(screen.getByRole('tab', { name: 'Replication' }))\n  expect(screen.queryByText(/Edit job dialog/)).not.toBeInTheDocument()\n"),
        ('  // The plans are still refreshed: the action did reach the orchestrator.\n  expect(state.mutate).toHaveBeenCalled()\n})\n', "  // The plans are still refreshed: the action did reach the orchestrator.\n  expect(state.mutate).toHaveBeenCalled()\n})\n\nit('keeps the selected task across products and limits creation to its task', async () => {\n  state.discovery = { src: storage(['zfs']), dst: storage(['zfs']) }\n  renderWithProviders(<SiteRecoveryPage />)\n  expect(screen.getAllByRole('tab')).toHaveLength(4)\n  expect(screen.queryByRole('button', { name: 'Create Replication Job' })).toBeNull()\n  await openSection('Between Proxmox clusters', 'Replication')\n  await userEvent.click(screen.getByRole('button', { name: 'VMware → Proxmox' }))\n  expect(screen.getByText('VMware jobs')).toBeVisible()\n  await userEvent.click(screen.getByRole('tab', { name: 'Drills' }))\n  await userEvent.click(screen.getByRole('button', { name: 'Between Proxmox clusters' }))\n  expect(screen.getByRole('tab', { name: 'Drills' })).toHaveAttribute('aria-selected', 'true')\n})\n\nit('opens the VMware overview from the dashboard link', async () => {\n  window.history.replaceState(null, '', '?tab=hypervisor')\n  try {\n    state.discovery = discovered()\n    renderWithProviders(<SiteRecoveryPage />)\n    expect(await screen.findByText('VMware dashboard')).toBeVisible()\n  } finally {\n    window.history.replaceState(null, '', window.location.pathname)\n  }\n})\n"),
    ]])


_sr_test = FE / 'src/components/automation/site-recovery/EmergencyDRTab.test.tsx'
if _sr_test.exists() and 'fireEvent.click(bodyRow())' not in _sr_test.read_text(encoding="utf-8"):
    patch(_sr_test, [(re.escape(a), lambda match, value=b: value, None) for a, b in [
        ('    const { props } = harness({ plans: [plan()] })\n\n', '    const { props } = harness({ plans: [plan()] })\n    fireEvent.click(bodyRow())\n\n'),
        ("    const { props } = harness({ plans: [plan({ status: 'failed_over' })] })\n\n", "    const { props } = harness({ plans: [plan({ status: 'failed_over' })] })\n    fireEvent.click(bodyRow())\n\n"),
        ("    const { props } = harness({ plans: [plan({ status: 'failing_back' })] })\n\n", "    const { props } = harness({ plans: [plan({ status: 'failing_back' })] })\n    fireEvent.click(bodyRow())\n\n"),
        ("    harness({ plans: [plan({ status: 'executing' })] })\n\n", "    harness({ plans: [plan({ status: 'executing' })] })\n    fireEvent.click(bodyRow())\n\n"),
        ("    harness({ plans: [plan({ status: 'brand-new-state' as RecoveryPlan['status'] })] })\n\n", "    harness({ plans: [plan({ status: 'brand-new-state' as RecoveryPlan['status'] })] })\n    fireEvent.click(bodyRow())\n\n"),
        ('    harness({ plans: [plan()] })\n\n', '    harness({ plans: [plan()] })\n    fireEvent.click(bodyRow())\n\n'),
        ("\n    expect(screen.getByText('1 of 2 guests failed over')).toBeInTheDocument()\n", "\n    fireEvent.click(bodyRow())\n    expect(screen.getByText('1 of 2 guests failed over')).toBeInTheDocument()\n"),
    ]])


_sr_test = FE / 'src/components/automation/site-recovery/DashboardTab.test.tsx'
if _sr_test.exists() and 'drcards-view-cards' not in _sr_test.read_text(encoding="utf-8"):
    patch(_sr_test, [(re.escape(a), lambda match, value=b: value, None) for a, b in [
        ("import { afterEach, describe, expect, it, vi } from 'vitest'\nimport { cleanup } from '@testing-library/react'\n\n", "import { afterEach, describe, expect, it, vi } from 'vitest'\nimport { cleanup, fireEvent } from '@testing-library/react'\n\n"),
        ("  renderWithProviders(<DashboardTab health={value} loading={false} jobs={jobs as ReplicationJob[]} connections={[]} onSyncJob={vi.fn()} />)\n  expect(screen.getAllByRole('img', { name: 'ZFS' }).length).toBeGreaterThanOrEqual(2)\n  expect(screen.getByText(/local-zfs · dr1/)).toBeInTheDocument()\n  if (mode === 'mixed') expect(screen.getAllByRole('img', { name: 'Ceph RBD' }).length).toBeGreaterThanOrEqual(2)\n", "  renderWithProviders(<DashboardTab health={value} loading={false} jobs={jobs as ReplicationJob[]} connections={[]} onSyncJob={vi.fn()} />)\n  fireEvent.click(screen.getByTestId('drcards-view-cards'))\n  expect(screen.getAllByRole('img', { name: 'ZFS' }).length).toBeGreaterThanOrEqual(2)\n  expect(screen.getAllByText(/local-zfs · dr1/)[0]).toBeInTheDocument()\n  if (mode === 'mixed') expect(screen.getAllByRole('img', { name: 'Ceph RBD' }).length).toBeGreaterThanOrEqual(2)\n"),
    ]])

# 사이트 복구 화면 문구 (기존 번역 파일의 다른 항목과 서식은 유지)
_sr_labels = _json.loads((KIT / "i18n/site-recovery.json").read_text(encoding="utf-8"))
for _lang in ("ko", "en", "de", "es", "fr", "zh-CN"):
    _file = FE / f"src/messages/{_lang}.json"
    _before = _file.read_text(encoding="utf-8")
    _labels = {k: pair[0 if _lang == "ko" else 1] for k, pair in _sr_labels.items()}
    _block = _json.dumps(_labels, ensure_ascii=False, indent=2).replace("\n", "\n    ")
    _after = re.sub(r'(^  "siteRecovery": \{\n)(?:    "workspace": \{\n.*?^    \},\n)?',
                    lambda m: m[1] + '    "workspace": ' + _block + ',\n', _before, count=1, flags=re.M | re.S)
    if _lang == "ko":
        _after = _after.replace("스냅샷 탭의 고아 스냅샷 정리", "복제 탭의 관리 > 고아 스냅샷 정리")
    _after = _after.replace('스냅샷 탭에서 정리하세요.', '복제 → 관리에서 정리하세요.')
    _after = _after.replace('orphaned snapshots in the Snapshots tab', 'Replication → Manage')
    _after = _after.replace('clean them up from the Snapshots tab', 'clean them up under Replication → Manage')
    if _after != _before:
        _json.loads(_after)
        _file.write_text(_after, encoding="utf-8")
        changed.append(str(_file.relative_to(ROOT)))
# 사이트 복구 화면 끝

# 사이트 복구의 목록과 전환 창은 6-1에서 overlay 원본을 복사한다.
# 여러 창에서 공유하는 실행 기록과 캡처는 upstream 구현에 표시 변경만 적용한다.
component_view('automation/site-recovery/ExecutionTrace.tsx', "role='log'", [
    ("borderColor: 'divider', borderRadius: 2", "borderColor: 'divider', borderRadius: '3px'"),
    ('px: 0.75, borderRadius: 1', "px: 0.75, borderRadius: '3px'"),
    ("data-testid='trace-log'", "data-testid='trace-log'\n          role='log'\n          aria-label={t('siteRecovery.guestDR.traceLog')}\n          tabIndex={0}"),
    ("            borderRadius: 2,\n            // MOAVI: 기록은 어두운 콘솔 모양 (밝은 테마에서도)\n            bgcolor: '#0F1B33',\n            color: '#DCE6F5',\n            border: '1px solid rgba(255,255,255,0.06)',\n            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',\n            fontSize: '0.72rem',", "            borderRadius: '3px',\n            bgcolor: 'background.paper',\n            color: 'text.primary',\n            border: '1px solid var(--mui-palette-divider)',\n            fontSize: 13,\n            '& > [data-level]': { py: 0.75, borderBottom: '1px solid var(--mui-palette-divider)' },"),
    ("color: '#8FA3C0', fontFamily", "color: 'text.secondary', fontFamily"),
    ("color: '#8FA3C0', flexShrink", "color: 'text.secondary', flexShrink"),
    ("event.level === 'error' ? '#FF8A8A' : event.level === 'warning' ? '#FFC870' : 'inherit', wordBreak: 'break-word'", "event.level === 'error' ? 'error.main' : 'inherit', fontWeight: event.level === 'warning' ? 700 : 400, overflowWrap: 'anywhere'"),
])

component_view('automation/site-recovery/ExecutionScreenshots.tsx', 'import { Box, ButtonBase, Tooltip }', [
    ('import { Box, Tooltip }', 'import { Box, ButtonBase, Tooltip }'),
    ("          <Box\n            component='img'", "          <ButtonBase onClick={() => setPreview(s)} sx={{ borderRadius: '3px', '&:focus-visible': { outline: '2px solid var(--mui-palette-primary-main)' } }}>\n          <Box\n            component='img'"),
    ('            onClick={() => setPreview(s)}\n', ''),
    ('              borderRadius: 1.5,', "              borderRadius: '3px',"),
    ('          />\n        </Tooltip>', '          />\n          </ButtonBase>\n        </Tooltip>'),
])

component_view('automation/site-recovery/CreateJobDialog.tsx', "import { NetPanel, netDialog, useNetText } from '@/components/moavi/enterprise/network/NetPanels'", [
    ("'use client'\n\n", "'use client'\n\nimport { NetPanel, netDialog, useNetText } from '@/components/moavi/enterprise/network/NetPanels'\n\n"),
    ("import EngineGlyph from './EngineGlyph'\nimport { MoaviDialogHead, MoaviSection } from '@/components/moavi/enterprise/MoaviDialogParts'\n\n", "import EngineGlyph from './EngineGlyph'\nimport { MoaviDialogHead } from '@/components/moavi/enterprise/MoaviDialogParts'\n\n"),
    ("    sub: '원본 클러스터의 VM 을 대상 클러스터로 계속 복제해 둡니다',\n    s1: '작업 정보', s1h: '이름과 복제 방식',\n    s2: '보호할 VM', s2h: '원본 클러스터와 VM(또는 태그)',\n    s3: '복구될 곳', s3h: '대상 클러스터 · 저장소 · 연결 점검',\n    s4: '일정과 보존', s4h: '얼마나 자주, 몇 개를 남길지',\n  },\n", "    sub: '원본 클러스터의 VM 을 대상 클러스터로 계속 복제해 둡니다',\n    s4: '일정과 보존',\n  },\n"),
    ("    sub: 'Continuously replicate VMs from a source cluster to a target cluster',\n    s1: 'Job details', s1h: 'name and replication engine',\n    s2: 'VMs to protect', s2h: 'source cluster and VMs (or tags)',\n    s3: 'Recovery site', s3h: 'target cluster · storage · connectivity',\n    s4: 'Schedule & retention', s4h: 'how often, how many to keep',\n  },\n", "    sub: 'Continuously replicate VMs from a source cluster to a target cluster',\n    s4: 'Schedule & retention',\n  },\n"),
    ("  const t = useTranslations()\n  const CJ = CJ_TEXT[useLocale() === 'en' ? 'en' : 'ko']\n", "  const t = useTranslations()\n  const tr = useNetText()\n  const CJ = CJ_TEXT[useLocale() === 'en' ? 'en' : 'ko']\n"),
    ("  return (\n    <Dialog open={open} onClose={handleClose} maxWidth='sm' fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>\n      <MoaviDialogHead icon='ri-file-copy-2-line' title={t('siteRecovery.createJob.title')} subtitle={CJ.sub} />\n      <DialogContent>\n        <Stack spacing={2.5} sx={{ mt: 2 }}>\n          <MoaviSection n={1} title={CJ.s1} hint={CJ.s1h} />\n          {/* Job Name */}\n", "  return (\n    <Dialog open={open} onClose={handleClose} maxWidth='xl' fullWidth sx={netDialog}>\n      <MoaviDialogHead icon='ri-file-copy-2-line' title={t('siteRecovery.createJob.title')} subtitle={CJ.sub} />\n      <DialogContent>\n        <Box sx={{ display: 'grid', gap: 1.5, alignItems: 'start', gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: 'repeat(2,minmax(0,1fr))' } }}>\n          <NetPanel title={tr('원본과 VM 선택', 'Source and VM selection')} icon='computer-line'>\n          <Stack spacing={2} sx={{ p: 2 }}>\n          {/* Job Name */}\n"),
    ('\n          <MoaviSection n={2} title={CJ.s2} hint={CJ.s2h} />\n          {/* Source Cluster */}\n', '\n\n          {/* Source Cluster */}\n'),
    ("\n                  <Box sx={{ maxHeight: 200, overflow: 'auto', border: '1px solid', borderColor: 'divider', borderRadius: 1, p: 0.5 }}>\n                    {filteredVMs.length === 0 ? (\n", "\n                  <Box sx={{ maxHeight: 200, overflow: 'auto', border: '1px solid', borderColor: 'divider', borderRadius: '3px', p: 0.5 }}>\n                    {filteredVMs.length === 0 ? (\n"),
    ("                            }\n                            sx={{ display: 'flex', m: 0, py: 0.25, px: 0.5, borderRadius: 1, '&:hover': { bgcolor: 'action.hover' } }}\n                          />\n", "                            }\n                            sx={{ display: 'flex', m: 0, py: 0.25, px: 0.5, borderRadius: '3px', '&:hover': { bgcolor: 'action.hover' } }}\n                          />\n"),
    ("                <>\n                  <Box sx={{ maxHeight: 200, overflow: 'auto', border: '1px solid', borderColor: 'divider', borderRadius: 1, p: 0.5 }}>\n                    {allTags.length === 0 ? (\n", "                <>\n                  <Box sx={{ maxHeight: 200, overflow: 'auto', border: '1px solid', borderColor: 'divider', borderRadius: '3px', p: 0.5 }}>\n                    {allTags.length === 0 ? (\n"),
    ("                          }\n                          sx={{ display: 'flex', m: 0, py: 0.25, px: 0.5, borderRadius: 1, '&:hover': { bgcolor: 'action.hover' } }}\n                        />\n", "                          }\n                          sx={{ display: 'flex', m: 0, py: 0.25, px: 0.5, borderRadius: '3px', '&:hover': { bgcolor: 'action.hover' } }}\n                        />\n"),
    ('\n          <MoaviSection n={3} title={CJ.s3} hint={CJ.s3h} />\n          {/* Target Cluster */}\n', "\n          </Stack>\n          </NetPanel>\n          <Stack spacing={1.5} sx={{ minWidth: 0 }}>\n          <NetPanel title={tr('복제 대상', 'Replication target')} icon='server-line'>\n          <Stack spacing={2} sx={{ p: 2 }}>\n          {/* Target Cluster */}\n"),
    ('                    p: 1.5,\n                    borderRadius: 1,\n                    border: 1,\n', "                    p: 1.5,\n                    borderRadius: '3px',\n                    border: 1,\n"),
    ("                    <Box sx={{\n                      flex: 1, height: 2, borderRadius: 1,\n                      background: theme => `repeating-linear-gradient(90deg, ${theme.palette.success.main} 0 6px, transparent 6px 12px)`,\n                      backgroundSize: '12px 2px',\n                      animation: 'sshFlow 1.2s linear infinite',\n                      '@keyframes sshFlow': {\n", "                    <Box sx={{\n                      flex: 1, height: 2, borderRadius: '3px',\n                      background: theme => `repeating-linear-gradient(90deg, ${theme.palette.success.main} 0 6px, transparent 6px 12px)`,\n                      backgroundSize: '12px 2px',\n                      animation: 'sshFlow 1.2s linear infinite',\n                      '@keyframes sshFlow': {\n"),
    ('                    <Box sx={{\n                      flex: 1, height: 2, borderRadius: 1,\n                      background: theme => `repeating-linear-gradient(90deg, ${theme.palette.success.main} 0 6px, transparent 6px 12px)`,\n', "                    <Box sx={{\n                      flex: 1, height: 2, borderRadius: '3px',\n                      background: theme => `repeating-linear-gradient(90deg, ${theme.palette.success.main} 0 6px, transparent 6px 12px)`,\n"),
    ("              {sshChecks.length > 1 && (\n                <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5 }}>\n                  <Typography variant='subtitle2'>{t('siteRecovery.createJob.sshChecks')}</Typography>\n", "              {sshChecks.length > 1 && (\n                <Box sx={{ border: 1, borderColor: 'divider', borderRadius: '3px', p: 1.5 }}>\n                  <Typography variant='subtitle2'>{t('siteRecovery.createJob.sshChecks')}</Typography>\n"),
    ('                              color={barColor as any}\n                              sx={{ flex: 1, height: 4, borderRadius: 2 }}\n                            />\n', "                              color={barColor as any}\n                              sx={{ flex: 1, height: 4, borderRadius: '3px' }}\n                            />\n"),
    ("\n          {/* Pre-flight checks — run once source/target/pool are selected */}\n          {(preflight || preflightLoading) && (\n            <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5 }}>\n              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>\n                <i className='ri-shield-check-line' style={{ opacity: 0.7 }} />\n                <Typography variant='subtitle2'>{t('siteRecovery.preflight.title')}</Typography>\n                {preflightLoading && <CircularProgress size={14} sx={{ ml: 'auto' }} />}\n", "\n          </Stack>\n          </NetPanel>\n          <NetPanel title={t('siteRecovery.preflight.title')} icon='shield-check-line'>\n          <Box sx={{ p: 1.5 }}>\n          {!preflight && !preflightLoading && <Typography variant='body2' color='text.secondary'>\n            {tr('원본, 보호 대상과 복제 저장소를 선택하면 점검 결과가 표시됩니다.', 'Choose a source, VMs or tags and target storage to see check results.')}\n          </Typography>}\n          {/* Pre-flight checks — run once source/target/pool are selected */}\n          {(preflight || preflightLoading) && (\n            <Box sx={{ border: 1, borderColor: 'divider', borderRadius: '3px', p: 1.5 }}>\n              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>\n                <i className='ri-shield-check-line' style={{ opacity: 0.7 }} />\n\n                {preflightLoading && <CircularProgress size={14} sx={{ ml: 'auto' }} />}\n"),
    ('\n          <MoaviSection n={4} title={CJ.s4} hint={CJ.s4h} />\n          <ScheduleBuilder value={scheduleValue} onChange={setScheduleValue} />\n', "\n          </Box>\n          </NetPanel>\n          </Stack>\n          <NetPanel title={CJ.s4} icon='time-line' sx={{ gridColumn: '1 / -1' }}>\n          <Box sx={{ p: 2, display: 'grid', alignItems: 'start', gap: 2, gridTemplateColumns: { xs: 'minmax(0,1fr)', lg: 'repeat(2,minmax(0,1fr))' } }}>\n          <Stack spacing={2} sx={{ minWidth: 0 }}>\n          <ScheduleBuilder value={scheduleValue} onChange={setScheduleValue} />\n"),
    ('\n          {/* Snapshot retention */}\n', '\n          </Stack>\n          <Stack spacing={2} sx={{ minWidth: 0 }}>\n          {/* Snapshot retention */}\n'),
    ("          {sshCheck === 'success' ? (\n            <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, p: 1.5 }}>\n              <FormControlLabel\n", "          {sshCheck === 'success' ? (\n            <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: '3px', p: 1.5 }}>\n              <FormControlLabel\n"),
    ("          )}\n        </Stack>\n      </DialogContent>\n      <DialogActions sx={{ px: 3, py: 1.5, borderTop: 1, borderColor: 'divider' }}>\n        <Button onClick={handleClose}>{t('common.cancel')}</Button>\n", "          )}\n          </Stack>\n          </Box>\n          </NetPanel>\n        </Box>\n      </DialogContent>\n      <DialogActions sx={{ px: 3, py: 1.5, borderTop: 1, borderColor: 'divider' }}>\n        <Typography variant='body2' sx={{ mr: 'auto', overflowWrap: 'anywhere' }}>\n          {selectionMode === 'vms' ? 'VM ' + selectedVMs.length : tr('태그 ', 'Tags ') + selectedTags.length}\n          {targetPool && ' → ' + [targetNode, targetPool].filter(Boolean).join(' · ')}\n        </Typography>\n        <Button onClick={handleClose}>{t('common.cancel')}</Button>\n"),
])

# 4-0) PDF 변환 이미지(moavi-weasyprint): 한글 글꼴(나눔고딕·나눔명조, Debian fonts-nanum)을 이미지에 포함
#      → 설치 때 글꼴을 따로 받지 않아도 됨 (moavi-backend 워크플로가 weasyprint/ 를 빌드)
#      fonts-nanum-extra: 보고서 제목·KPI 숫자에 쓰는 나눔고딕 ExtraBold(800)
patch(ROOT / "weasyprint/Dockerfile", [
    (r"(\n(\s*)fonts-liberation \\\n)", r"\1\2fonts-nanum \\\n", "fonts-nanum"),
    (r"(\n(\s*)fonts-nanum \\\n)", r"\1\2fonts-nanum-extra \\\n", "fonts-nanum-extra"),
])

# 4-1) 사이드바 왼쪽 위 로고는 '이미지'로만: 화이트라벨 로고 이미지를 올리면 그 이미지, 없으면 MOAVI 통합 로고(심볼+글자).
#      앱 이름(글자)은 로고로 쓰지 않음 (브라우저 제목·하단 문구용). 접힌 메뉴에서는 파비콘(없으면 로고 축소) / MOAVI 심볼
#      MOAVI 로고 색: 사이드바 배경 기준 — 다크 모드이거나 '반쯤 어두운 메뉴(semiDark, 기본 켜짐)'면 흰 글자 로고
#      기존 글자 로고 경로는 브랜딩을 불러오는 동안(투명)에만 쓰임
SIDEBAR_LOGO_MARK = "moaviDarkBg"
SIDEBAR_LOGO = (
    "\n  // MOAVI: 사이드바 로고는 이미지 — 화이트라벨 로고를 올리면 그 이미지, 없으면 MOAVI 통합 로고(심볼+글자)\n"
    "  //        앱 이름(글자)은 로고로 쓰지 않음. 접힌 메뉴에서는 파비콘(없으면 로고 축소) 또는 MOAVI 심볼\n"
    "  //        로고 색은 사이드바 배경 기준: 다크 모드 또는 반쯤 어두운 메뉴(semiDark)면 흰 글자 로고\n"
    "  const moaviCollapsed = layout === 'collapsed' && !isHovered && !isBreakpointReached\n"
    "  const moaviAlt = branding.appName || themeConfig.templateName\n"
    "  const moaviDarkBg = theme.palette.mode === 'dark' || !!settings.semiDark\n"
    "\n"
    "  if (!brandingLoading) {\n"
    "    return (\n"
    "      <div className='flex items-center min-bs-[24px]'>\n"
    "        {branding.logoUrl ? (\n"
    "          moaviCollapsed ? (\n"
    "            <img src={branding.faviconUrl || branding.logoUrl} alt={moaviAlt} style={{ height: 28, width: 28, objectFit: 'contain', display: 'block' }} />\n"
    "          ) : (\n"
    "            <img src={branding.logoUrl} alt={moaviAlt} style={{ height: 30, width: 'auto', maxWidth: 200, objectFit: 'contain', display: 'block' }} />\n"
    "          )\n"
    "        ) : moaviCollapsed ? (\n"
    "          <LogoIcon size={28} accentColor={accentColor} />\n"
    "        ) : (\n"
    "          <img\n"
    "            src={moaviDarkBg ? '/images/proxcenter-logo-dark.svg' : '/images/proxcenter-logo-light.svg'}\n"
    "            alt={moaviAlt}\n"
    "            style={{ height: 30, width: 'auto', display: 'block' }}\n"
    "          />\n"
    "        )}\n"
    "      </div>\n"
    "    )\n"
    "  }\n"
)
logo_jsx = fe_path(FE / "src/components/layout/shared/Logo.jsx")   # v1.5.1~ .tsx
# 이전 버전의 MOAVI 블록(글자 로고 전환판·테마 모드만 보던 판)이 있으면 최신 블록으로 교체
SIDEBAR_OLD_RE = (r"\n  // MOAVI: (?:기본 브랜딩이면 심볼\+글자 통합 로고|사이드바 로고는 이미지)[\s\S]*?\n  \}\n"
                  r"(?=\n  return \(\n    <div className='flex items-center min-bs-\[24px\]')")
_logo_text = logo_jsx.read_text(encoding="utf-8")
if SIDEBAR_LOGO_MARK not in _logo_text and re.search(SIDEBAR_OLD_RE, _logo_text):
    patch(logo_jsx, [(SIDEBAR_OLD_RE, lambda m: SIDEBAR_LOGO, SIDEBAR_LOGO_MARK)])
patch(logo_jsx, [
    (r"(\n  return \(\n    <div className='flex items-center min-bs-\[24px\]')", lambda m: SIDEBAR_LOGO + m.group(1), SIDEBAR_LOGO_MARK),
])

# 기본 로그인 배경 → MOAVI 배경 (관리자가 업로드한 배경은 그대로 우선)
patch(FE / "src/components/LoginBackground.jsx", [
    (r"'/images/login-background\.jpg'", "'/images/moavi-login-background.svg'", "moavi-login-background"),
])
patch(FE / "src/components/login/LoginShell.jsx", [
    (r"<LoginBackground inPanel overlayOpacity=\{0\.55\} />", "<LoginBackground inPanel overlayOpacity={0.3} />", "overlayOpacity={0.3}"),
    # 라이트 모드에서 입력창 글자·테두리가 안 보임: 이 앱의 MUI 색 범위 선택자는 [data-dark](colorSchemeSelector 'data')라
    #   data-mui-color-scheme='dark' 는 효과가 없음 → data-dark 도 달아 입력창이 다크 색 변수를 쓰게 (화이트라벨 로그인 화면)
    (r"(\n([ \t]*)data-mui-color-scheme='dark'\n)", r"\1\2data-dark=''\n", "data-dark=''"),
])

# (2026-11-03 첫 반영본의 주석에는 아래 완료 표시 NEXT_PUBLIC_APP_VERSION 이 빠져 있었음 → 넣어 줌. 없으면 아무것도 안 함)
sub_file(FE / "src/components/login/LoginFormPanel.jsx",
         r"// MOAVI: 제품 버전 — 정식 릴리스 번호, main·시험 빌드는",
         "// MOAVI: 제품 버전 — 정식 릴리스 번호(NEXT_PUBLIC_APP_VERSION), main·시험 빌드는")
# 로고: 아이콘+글자 → MOAVI 전체 로고, 버전: upstream package.json → MOAVI 릴리스 버전(개발 빌드는 숨김)
patch(FE / "src/components/login/LoginFormPanel.jsx", [
    # 순서 중요: 글자(appName) 제거를 LogoIcon 교체보다 먼저 (완료 표시가 <MoaviWordmark)
    (r"\n[ \t]*<Typography variant='h5' sx=\{\{ fontWeight: 700, letterSpacing: 0\.5, textTransform: 'uppercase', color: '#e7eaf3' \}\}>\s*\{appName\}\s*</Typography>",
     "", "<MoaviWordmark"),
    (r"<LogoIcon size=\{40\} accentColor=\{theme\.palette\.primary\.main\} />",
     "<MoaviWordmark height={64} />", "<MoaviWordmark"),
    (r"import \{ LogoIcon \} from '@components/layout/shared/Logo'\n",
     "import MoaviWordmark from '@components/moavi/MoaviWordmark'\n", "import MoaviWordmark"),
    (r"const APP_VERSION = packageJson\.version\n",
     "// MOAVI: 릴리스 빌드의 버전(NEXT_PUBLIC_APP_VERSION)만 표시, 개발 빌드(dev)는 숨김\n"
     "const APP_VERSION = ['', 'dev'].includes(process.env.NEXT_PUBLIC_APP_VERSION || '') ? '' : process.env.NEXT_PUBLIC_APP_VERSION\n",
     "NEXT_PUBLIC_APP_VERSION"),
    (r"<Box sx=\{\{ display: 'flex', alignItems: 'baseline', gap: 1\.5, mb: 1\.5 \}\}>",
     "<Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1, mb: 1.5 }}>",
     "flexDirection: 'column', alignItems: 'center', gap: 1, mb: 1.5"),
    (r"\{!branding\.hideVersion && \(", "{!branding.hideVersion && APP_VERSION && (", "hideVersion && APP_VERSION"),
])

# 빌드 속도: MOAVI_SKIP_TYPECHECK=1 이면 next build 타입 검사 생략 (워크플로가 main 빌드에만 1로 넘김, 릴리스 태그는 0)
patch(FE / "Dockerfile", [
    (r"\n((?:# MOAVI: raise V8 heap[^\n]*\n)?(?:ARG NODE_OPTIONS=[^\n]*\n)?RUN npm run build\n)",
     r"\nARG MOAVI_SKIP_TYPECHECK=0\n\1", "ARG MOAVI_SKIP_TYPECHECK"),
])
# upstream 의 ignoreBuildErrors 줄에 조건을 합침. 따로 키를 넣으면 객체에서 뒤의 upstream 키가 이겨 MOAVI 값이 무시됨
_nc = fe_path(FE / "next.config.mjs")
if _nc.exists():  # 예전 방식(키 두 번)으로 넣은 줄 제거
    _t = _nc.read_text(encoding="utf-8")
    _t2 = _t.replace("        // MOAVI: 개발 빌드 속도용 (릴리스 태그 빌드는 항상 타입 검사)\n"
                     "        ignoreBuildErrors: process.env.MOAVI_SKIP_TYPECHECK === '1',\n", "")
    if _t2 != _t:
        _nc.write_text(_t2, encoding="utf-8")
        changed.append(str(_nc.relative_to(ROOT)))
patch(FE / "next.config.mjs", [
    (r"ignoreBuildErrors: process\.env\.PROXCENTER_SKIP_TYPECHECK === '1',",
     "ignoreBuildErrors: process.env.MOAVI_SKIP_TYPECHECK === '1' || process.env.PROXCENTER_SKIP_TYPECHECK === '1', // MOAVI: 개발 빌드 속도용",
     "MOAVI_SKIP_TYPECHECK === '1' ||"),
])

# 로그인 화면 레이아웃: MOAVI 전용(히어로 + 폼 카드). 화이트라벨 브랜드면 컴포넌트가 기존 LoginShell 로 되돌림
patch(FE / "src/views/Login.jsx", [
    (r"import LoginShell from '@components/login/LoginShell'",
     "import LoginShell from '@components/moavi/MoaviLoginShell'", "@components/moavi/MoaviLoginShell"),
])

# 초기 설정(슈퍼관리자 생성) 화면: 로그인과 같은 MOAVI 틀(MoaviAuthShell) 안에 기존 폼을 넣음
patch(FE / "src/app/(blank-layout-pages)/setup/page.jsx", [
    (r"import MoaviWordmark from '@components/moavi/MoaviWordmark'\n",
     "import MoaviWordmark from '@components/moavi/MoaviWordmark'\n"
     "import MoaviAuthShell from '@components/moavi/MoaviAuthShell'\n", "import MoaviAuthShell"),
    (r"  return \(\n    <Box\n      sx=\{\{\n        minHeight: '100vh',\n        display: 'flex',\n        alignItems: 'center',\n"
     r"        justifyContent: 'center',\n        bgcolor: 'background\.default',\n        p: 2,\n      \}\}\n    >\n"
     r"      <Box\n        sx=\{\{\n          width: '100%',\n          maxWidth: 480,\n          bgcolor: 'background\.paper',\n"
     r"          borderRadius: 2,\n          p: 4,\n          boxShadow: 3,\n        \}\}\n      >",
     "  return (\n    <MoaviAuthShell cardMaxWidth={480}>\n      <Box sx={{ width: '100%' }}>", "<MoaviAuthShell"),
    (r"      </Box>\n    </Box>\n  \)\n\}\n?\Z", "      </Box>\n    </MoaviAuthShell>\n  )\n}\n", "</MoaviAuthShell>"),
])

# 기본 테마 = MOAVI: 다크 모드 배경을 MOAVI 남색으로, 기본 모드는 다크
patch(FE / "src/@core/theme/colorSchemes.js", [
    (r"default: skin === 'bordered' \? '#1E1E2D' : '#151521',\n(\s*)paper: '#1E1E2D'",
     r"default: skin === 'bordered' ? '#0E1E42' : '#081530',\n\1paper: '#0E1E42'", "'#081530'"),
])
# 라이트 모드 대비: 원래는 흰 배경(#F8FAFC)·흰 카드·옅은 구분선이라 경계가 잘 안 보임
#   → 페이지 배경을 옅은 회청색으로, 구분선·글자를 더 진하게, 카드에 1px 윤곽(그림자 링 — 선택 강조 테두리는 그대로 보임)
patch(FE / "src/@core/theme/colorSchemes.js", [
    (r"default: skin === 'bordered' \? '#FFFFFF' : '#F8FAFC'", "default: skin === 'bordered' ? '#F4F6FA' : '#E9EDF3'", "'#F4F6FA' : '#E9EDF3'"),
    (r"divider: '#E2E8F0',\n(\s*)dividerChannel: '226 232 240'", r"divider: '#CFD6E1',\n\1dividerChannel: '207 214 225'", "divider: '#CFD6E1'"),
    (r"primary: '#1E293B',\n(\s*)secondary: '#475569',\n(\s*)disabled: '#94A3B8',\n(\s*)primaryChannel: '30 41 59',\n(\s*)secondaryChannel: '71 85 105'",
     r"primary: '#0F172A',\n\1secondary: '#2C394D',\n\2disabled: '#94A3B8',\n\3primaryChannel: '15 23 42',\n\4secondaryChannel: '44 57 77'",
     "primary: '#0F172A'"),
])
patch(FE / "src/components/theme/index.jsx", [
    (r"'0 2px 8px rgba\(0,0,0,0\.08\), 0 1px 2px rgba\(0,0,0,0\.06\)'",
     "'0 0 0 1px rgba(15,23,42,0.10), 0 1px 3px rgba(15,23,42,0.08), 0 4px 12px rgba(15,23,42,0.05)' /* MOAVI: 라이트 모드 카드 윤곽 */",
     "MOAVI: 라이트 모드 카드 윤곽"),
])
# 대시보드 위젯 카드: 원래 투명이라 페이지 배경(가장 어두운 남색)이 그대로 보여 다른 화면 카드보다 어두움
#   → 다른 화면과 같은 카드 색(background.paper). 라이트 모드에서도 회청색 배경 위 흰 카드로 통일
#   원본 위젯 대부분(noContainer)은 틀 없이 자체 반투명 배경(3%)·옅은 테두리(6%)를 그려 라이트 모드에서 경계가 안 보임
#   → 틀 없는 위젯도 감싸는 상자에 같은 카드(배경·테두리)를 두고, 위젯 자체의 반투명 바탕·테두리는 투명으로
patch(FE / "src/components/dashboard/WidgetGrid.jsx", [
    (r"(transition: 'all 0\.25s ease',\n\s*)background: 'transparent',",
     r"\1background: 'var(--mui-palette-background-paper)', // MOAVI: 다른 화면 카드와 같은 색",
     "MOAVI: 다른 화면 카드와 같은 색"),
    (r"borderColor: \(theme\) => theme\.palette\.mode === 'dark' \? 'rgba\(255,255,255,0\.08\)' : 'rgba\(0,0,0,0\.08\)',",
     "borderColor: (theme) => theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.08)' : 'var(--mui-palette-divider)', // MOAVI: 라이트 모드 테두리 진하게",
     "MOAVI: 라이트 모드 테두리 진하게"),
    (r"(      height: '100%', position: 'relative', overflow: 'hidden',\n      display: 'flex', flexDirection: 'column',\n)",
     r"\1      // MOAVI: 틀 없는 위젯도 다른 카드와 같은 배경·테두리 (위젯 자체의 반투명 바탕·테두리는 투명으로)\n"
     r"      bgcolor: 'background.paper', border: '1px solid', borderRadius: 'var(--proxcenter-card-radius)',\n"
     r"      borderColor: (theme) => theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.08)' : 'var(--mui-palette-divider)',\n"
     r"      '& .moavi-widget-body > *': { backgroundColor: 'transparent !important', borderColor: 'transparent !important' },\n",
     "MOAVI: 틀 없는 위젯도"),
    (r"<Box sx=\{\{ flex: 1, minHeight: 0, overflow: 'auto' \}\}>",
     "<Box className='moavi-widget-body' sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>",
     "className='moavi-widget-body'"),
    # 틀 없는 위젯도 카드형 위젯(하드웨어 상태·GPU 등 MUI Card)과 같은 카드 윤곽 그림자 — 테두리만 있어 더 옅어 보이던 것 (섹션 제목 줄은 제외)
    (r"(      '& \.moavi-widget-body > \*': \{ backgroundColor: 'transparent !important', borderColor: 'transparent !important' \},\n)",
     r"\1      boxShadow: config?.type === 'section-header' ? 'none' : 'var(--proxcenter-card-shadow)', // MOAVI: 카드형 위젯과 같은 윤곽" + "\n",
     "MOAVI: 카드형 위젯과 같은 윤곽"),
    # 대시보드 편집 중: 틀 없는 위젯은 파란 점선인데 카드형 위젯(GPU·하드웨어 등)은 점선이 없어 편집 대상인지 안 보임 → 같은 점선
    (r"(        borderRadius: 'var\(--proxcenter-card-radius\)',\n)(        '&:hover': editMode \? \{ boxShadow: 4 \} : \{\},\n)",
     r"\1        ...(editMode && { border: '2px dashed', borderColor: 'primary.main' }), // MOAVI: 편집 중 점선 (틀 없는 위젯과 같게)\n\2",
     "MOAVI: 편집 중 점선"),
])

# 반투명 글자 없애기: 흐릿해 보이는 원인
#   ① 다크 모드 글자색이 반투명(주 90%·보조 70%·비활성 40%) → 남색 배경에 맞춘 불투명 색
#   ② 대시보드 위젯 글자에 opacity 0.35~0.8 (칸 이름·보조 문구 약 100곳) → 테마 보조 글자색(text.secondary)
#      한 줄짜리 sx 의 Typography·span 만, 이미 색을 지정한 글자(초록 running 등)는 그대로
patch(FE / "src/@core/theme/colorSchemes.js", [
    (r"primary: `rgb\(var\(--mui-mainColorChannels-dark\) / 0\.9\)`,\n(\s*)secondary: `rgb\(var\(--mui-mainColorChannels-dark\) / 0\.7\)`,\n(\s*)disabled: `rgb\(var\(--mui-mainColorChannels-dark\) / 0\.4\)`,",
     r"primary: '#E6EAF2', // MOAVI: 불투명 글자색\n\1secondary: '#BCC6D8',\n\2disabled: '#66748C',",
     "MOAVI: 불투명 글자색"),
])
SOLID_TEXT_RE = r"(<(?:Typography|Box component='span')\s[^>\n]*?sx=\{\{)([^}\n]*?)opacity: 0\.\d+([^}\n]*\}\})"
def _solid_text(m):
    if "color" in m.group(2) + m.group(3):
        return m.group(0)
    return m.group(1) + m.group(2) + "color: 'text.secondary'" + m.group(3)
for _w in sorted((FE / "src/components/dashboard/widgets").glob("*.jsx")):
    sub_file(_w, SOLID_TEXT_RE, _solid_text)
#   ③ 위젯 공용 글자색(widgetColors)도 반투명(라이트 주 글자가 검정 55%) → 불투명, 툴팁·점 테두리는 MOAVI 카드 색
patch(FE / "src/components/dashboard/widgets/themeColors.js", [
    (r"    textPrimary: [^\n]*\n    textSecondary: [^\n]*\n    textMuted: [^\n]*\n    textFaint: [^\n]*\n",
     "    // MOAVI: 불투명 글자색 (반투명이라 흐릿하던 문제)\n"
     "    textPrimary: isDark ? '#E6EAF2' : '#0F172A',\n"
     "    textSecondary: isDark ? '#A9B4C8' : '#3E4C63',\n"
     "    textMuted: isDark ? '#8C98AE' : '#5B6780',\n"
     "    textFaint: isDark ? '#5F6C84' : '#94A3B8',\n",
     "MOAVI: 불투명 글자색 (반투명이라"),
    (r"tooltipBg: isDark \? '#1e1e2d'", "tooltipBg: isDark ? '#0E1E42'", "tooltipBg: isDark ? '#0E1E42'"),
    (r"dotBorder: isDark \? '#1e1e2d'", "dotBorder: isDark ? '#0E1E42'", "dotBorder: isDark ? '#0E1E42'"),
])

# 글자색 다크·라이트 대비 (화면 전체)
#   ① 흐린 글자색(text.disabled): 라이트 #94A3B8 은 흰 바탕 대비 2.6:1 로 안내 문구가 거의 안 보임 → 더 진하게, 다크도 한 단계 밝게
patch(FE / "src/@core/theme/colorSchemes.js", [
    (r"disabled: '#94A3B8',\n(\s*)primaryChannel: '15 23 42'", r"disabled: '#566176', // MOAVI: 흐린 글자도 읽히게 (흰 바탕 6.2:1)\n\1primaryChannel: '15 23 42'",
     "disabled: '#566176'"),
    (r"disabled: '#66748C',", "disabled: '#95A2B9', // MOAVI: 흐린 글자도 읽히게 (남색 바탕 6.3:1)", "disabled: '#95A2B9'"),
])
#   ② 툴팁은 두 모드 모두 어두운 바탕 → 안의 글자가 text.secondary 등을 써도 밝은 색이 되게 글자색 변수를 툴팁 안에서 다시 정의
patch(FE / "src/@core/theme/overrides/tooltip.js", [
    (r"(\n([ \t]*)color: 'var\(--mui-palette-customColors-tooltipText\)',\n)",
     r"\1\2// MOAVI: 툴팁(어두운 바탕) 안 글자색 — 보조·흐린 글자도 밝게\n"
     r"\2'--mui-palette-text-primary': 'var(--mui-palette-customColors-tooltipText)',\n"
     r"\2'--mui-palette-text-secondary': '#CBD5E1',\n"
     r"\2'--mui-palette-text-disabled': '#94A3B8',\n",
     "MOAVI: 툴팁(어두운 바탕) 안 글자색"),
])
#   ③ 화면 전체의 반투명 글자(opacity 0.3~0.8, 약 1,000곳) → 테마 글자색 (대시보드 위젯은 위에서 처리)
#      흐리게 둔 정도에 맞춰 0.5 미만은 text.disabled, 나머지는 text.secondary. 한 줄짜리 sx 의 Typography·span 만,
#      색을 이미 지정한 글자(sx color 또는 color= 속성)는 그대로. 툴팁 안 글자는 ②의 변수로 밝게 보임
SOLID_TEXT_ALL_RE = r"(<(?:Typography|Box component=['\"]span['\"])\s[^>\n]*?sx=\{\{)([^}\n]*?)opacity: ?(0?\.\d+)([^}\n]*\}\})"
def _solid_text_all(m):
    if "color" in m.group(0):
        return m.group(0)
    tone = "text.disabled" if float(m.group(3)) < 0.5 else "text.secondary"
    return m.group(1) + m.group(2) + f"color: '{tone}'" + m.group(4)
for _f in sorted(list((FE / "src").rglob("*.jsx")) + list((FE / "src").rglob("*.tsx"))):
    if ".test." not in _f.name:
        sub_file(_f, SOLID_TEXT_ALL_RE, _solid_text_all)
#   ③-2 흰 카드 툴팁(bgcolor background.paper)은 ②가 툴팁 안 글자색 변수를 밝게 바꿔 흰 바탕에 흰 글자가 됨
#        (설정 > 연결의 노드 +N, 테넌트 전환, 연결 창 도움말 등 16곳, 2026-11-10) → 화면 원래 글자색을 :root 에서
#        --moavi-ink* 로 고정해 두고(변수는 계산된 값이 상속됨), 흰 카드 툴팁에서는 글자색 변수를 그 값으로 되돌림
patch(FE / "src/app/globals.css", [
    (r"\s*\Z",
     "\n\n/* MOAVI: 흰 카드 툴팁용 화면 기본 글자색 — 어두운 툴팁이 글자색 변수를 밝게 바꿔도 이 값은 그대로 (rebrand ③-2) */\n"
     ":root {\n  --moavi-ink: var(--mui-palette-text-primary);\n  --moavi-ink-2: var(--mui-palette-text-secondary);\n  --moavi-ink-3: var(--mui-palette-text-disabled);\n}\n",
     "--moavi-ink:"),
])
LIGHT_TIP_RE = r"(tooltip:\s*\{\s*(?:className:[^,]*,\s*)?sx:\s*\{[^{}]*?bgcolor:\s*'background\.paper')(?!,\s*'--mui-palette-text-primary')"
LIGHT_TIP_VARS = r"\1, '--mui-palette-text-primary': 'var(--moavi-ink)', '--mui-palette-text-secondary': 'var(--moavi-ink-2)', '--mui-palette-text-disabled': 'var(--moavi-ink-3)'"
for _f in sorted(list((FE / "src").rglob("*.jsx")) + list((FE / "src").rglob("*.tsx")) + list((FE / "src").rglob("*.ts"))):
    if ".test." not in _f.name:
        sub_file(_f, LIGHT_TIP_RE, LIGHT_TIP_VARS)
#   ④ 막대 위 숫자(흰 글자 + 옅은 그림자): 라이트 모드의 밝은 빈 막대 위에서 안 보임 → 그림자를 진하게(두 모드 모두 읽힘)
for _f in sorted(list((FE / "src").rglob("*.jsx")) + list((FE / "src").rglob("*.tsx"))):
    if ".test." not in _f.name:
        sub_file(_f, r"textShadow: '0 0 2px rgba\(0,0,0,0\.5\)'", "textShadow: '0 0 3px rgba(0,0,0,0.9), 0 0 1px rgba(0,0,0,0.9)'")
#   ⑤ 사이트 복구 위젯: 흰색 반투명 글자를 그대로 써서 라이트 모드에서 안 보임 → 보조 글자색
sub_file(FE / "src/components/dashboard/widgets/SiteRecoveryWidget.jsx", r"color: 'rgba\(255,255,255,0\.4\)'", "color: 'text.secondary'")
#   ⑥ 전체 그래프 위젯 '초기화' 버튼: 마우스를 올리면 흰 글자 → 라이트 모드에서 사라짐
patch(FE / "src/components/dashboard/widgets/InfraGlobalChartWidget.jsx", [
    (r"'&:hover': \{ bgcolor: c\.surfaceSubtle, color: '#fff' \}", "'&:hover': { bgcolor: c.surfaceSubtle, color: c.textPrimary }", "bgcolor: c.surfaceSubtle, color: c.textPrimary"),
])

#   ⑦ 글자에 고정해 둔 색(약 180개 파일 850곳)·반투명 글자 → 테마 색 (2026-12-27, readable_text.py 설명 참고)
#      overlay 원본은 같은 규칙을 직접 넣어 두므로(python3 moavi/scripts/readable_text.py <파일>) 여기서는 upstream 파일만
sys.path.insert(0, str(Path(__file__).resolve().parent))
import readable_text  # noqa: E402
for _f in sorted(list((FE / "src").rglob("*.jsx")) + list((FE / "src").rglob("*.tsx"))):
    if not from_overlay(_f) and readable_text.apply(_f):
        changed.append(str(_f.relative_to(ROOT)))
#   ⑧ 전역 테마(Glassmorphism·Nord·Dracula 등 13개)의 글자·강조색 변수도 그 테마 바탕과 4.5:1 이상으로
_gt = fe_path(FE / "src/configs/globalThemesConfig.ts")
if _gt.exists() and readable_text.fix_global_themes(_gt):
    changed.append(str(_gt.relative_to(ROOT)))

# 화면 글꼴 Pretendard 연결 (글꼴 파일 복사는 3-1)
PRETENDARD_FACE = (
    "\n/* MOAVI: 화면 글꼴 Pretendard (SIL OFL 1.1) — 이미지에 포함, 격리망에서도 같게 */\n"
    "@font-face {\n"
    "  font-family: 'Pretendard Variable';\n"
    "  font-weight: 45 920;\n"
    "  font-style: normal;\n"
    "  font-display: swap;\n"
    "  src: url('/images/fonts/PretendardVariable.woff2') format('woff2-variations'), url('/images/fonts/PretendardVariable.woff2') format('woff2');\n"
    "}\n"
)
patch(FE / "src/app/globals.css", [
    # @font-face 는 모든 @import 뒤에 와야 함 (앞에 두면 뒤의 tailwind @import 가 무시됨) → 마지막 @import 다음
    (r"(@import \"tailwindcss/utilities\.css\" layer\(utilities\) important;\n)", lambda m: m.group(1) + PRETENDARD_FACE, "MOAVI: 화면 글꼴 Pretendard"),
])
patch(FE / "src/@core/theme/index.js", [
    (r"typography: typography\(inter\.style\.fontFamily\),",
     "typography: typography(`\"Pretendard Variable\", Pretendard, ${inter.style.fontFamily}, -apple-system, \"Segoe UI\", \"Malgun Gothic\", sans-serif`), // MOAVI: 한글 글꼴 Pretendard 우선",
     "MOAVI: 한글 글꼴 Pretendard 우선"),
])
# 화면 글꼴 1순위 페이퍼로지 (글꼴 파일 복사는 3-1b) — MOAVI Desk 콘솔과 같은 글꼴, Pretendard 는 대체 글꼴로 유지
PAPERLOGY_FACE = "\n/* MOAVI: 화면 글꼴 Paperlogy (SIL OFL 1.1, MOAVI Desk 와 같은 글꼴) — 이미지에 포함, 격리망에서도 같게 */\n" + "".join(
    f"@font-face {{ font-family: 'Paperlogy'; font-weight: {w}; font-style: normal; font-display: swap; src: url('/images/fonts/Paperlogy-{n}.woff2') format('woff2'); }}\n"
    for w, n in ((400, "4Regular"), (500, "5Medium"), (600, "6SemiBold"), (700, "7Bold"), (800, "8ExtraBold"))
)
patch(FE / "src/app/globals.css", [
    (r"(@import \"tailwindcss/utilities\.css\" layer\(utilities\) important;\n)", lambda m: m.group(1) + PAPERLOGY_FACE, "MOAVI: 화면 글꼴 Paperlogy"),
])
# 2026-12-28: 본문 글꼴은 Pretendard 로 되돌림 — Paperlogy 는 폭이 넓고 둥근 제목용 글꼴이라 업무 화면에서 크고 가볍게 보임
#   (사용자 확인 "좀 안어울리잖아"). Paperlogy 글꼴 파일 · @font-face 는 그대로 두고 화면 기본 글꼴 목록에서만 뺌

# 빌드·화면에서 Google Fonts 를 받지 않음 (로컬 글꼴만)
#   ① next/font/google 의 Inter: 빌드할 때 Google 에서 글꼴을 받아 넣는데, 받기에 실패하면 빌드가 통째로 실패
#      ('next/font/google queries have exactly one entry' 49건 — 2026-10-07 main 빌드) → 뺌.
#      Pretendard 의 영문 글자는 Inter 를 바탕으로 만들어 모양이 같고, 이미 이미지에 포함돼 있음
#   ② globals.css 의 fonts.googleapis.com @import: 브라우저가 화면을 열 때마다 외부에서 받음(격리망에서는 실패) → 뺌.
#      고정폭(JetBrains Mono 등)·스킨 글꼴은 PC 에 설치된 글꼴 → Consolas·Menlo 등으로 대체
sub_file(FE / "src/@core/theme/index.js", r"import \{ Inter \} from 'next/font/google'\n",
         "// MOAVI: Google Fonts(next/font/google) 대신 이미지에 포함한 Pretendard (빌드 때 외부 글꼴을 받지 않음)\n")
sub_file(FE / "src/@core/theme/index.js", r"\nconst inter = Inter\(\{[^\n]*\}\)\n", "\n")
sub_file(FE / "src/@core/theme/index.js", r"\$\{inter\.style\.fontFamily\}", "Inter")
sub_file(FE / "src/app/globals.css", r"@import url\('https://fonts\.googleapis\.com/[^\n]*\n",
         "/* MOAVI: Google Fonts 외부 호출 제거 — 화면 글꼴은 이미지에 포함한 Pretendard, 고정폭은 PC 글꼴 (격리망에서도 같게) */\n")
if re.search(r"from 'next/font/google'|\binter\.", fe_path(FE / "src/@core/theme/index.js").read_text(encoding="utf-8")):
    print("::warning::src/@core/theme/index.js: next/font/google(Inter) 제거가 끝나지 않았습니다 — 구조 확인 필요")
_gf = [str(x.relative_to(FE)) for x in (FE / "src").rglob("*") if x.suffix in (".js", ".jsx", ".ts", ".tsx", ".css")
       and ".test." not in x.name and re.search(r"from 'next/font/google'|fonts\.googleapis\.com", x.read_text(encoding="utf-8", errors="ignore"))]
if _gf:
    print("::warning::Google Fonts 를 쓰는 파일이 남았습니다 (빌드·격리망 문제) →", ", ".join(_gf))
# 상단 바: 라이트 모드에서 '반쯤 어두운 메뉴'(semiDark, 기본 켜짐)면 사이드바와 같은 남색 바
#   사이드바와 같은 방식(data-dark) — 안의 글자·아이콘·검색창은 다크 색 변수로 바뀜. 다크 모드·메뉴 밝게 설정이면 기존 그대로
# v1.5.1~ Navbar.tsx: CSS 변수(--mui-…)는 style 타입(CSSProperties)에 없어 타입 검사에서 막힘 → .tsx 면 as any
_NB_AS = " as any" if fe_path(FE / "src/@layouts/components/vertical/Navbar.jsx").suffix == ".tsx" else ""
patch(FE / "src/@layouts/components/vertical/Navbar.jsx", [
    (r"import \{ useTheme \} from '@mui/material/styles'", "import { useColorScheme, useTheme } from '@mui/material/styles'", "useColorScheme, useTheme"),
    (r"(  const theme = useTheme\(\)\n)",
     r"\1  // MOAVI: 라이트 모드 + 반쯤 어두운 메뉴면 상단 바도 사이드바와 같은 남색 (글자·아이콘은 다크 색)\n"
     r"  const { mode: moaviMode, systemMode: moaviSystemMode } = useColorScheme()\n"
     r"  const moaviDarkBar = !!settings.semiDark && (moaviMode === 'system' ? moaviSystemMode : moaviMode) === 'light'\n",
     "moaviDarkBar = "),
    (r"(    <StyledHeader\n      theme=\{theme\}\n      overrideStyles=\{overrideStyles\}\n)",
     r"\1      {...(moaviDarkBar && { 'data-dark': '', style: { backgroundColor: 'var(--mui-palette-background-paper)', color: 'var(--mui-palette-text-primary)', borderBlockEnd: '1px solid var(--mui-palette-divider)' } })}\n",
     "...(moaviDarkBar && {"),
    # 다크 모드: 상단 바를 본문 배경(#081530)에 맞추고 아래 경계만 얇은 선 (2026-11-17 사용자 A안 — 남색 3가지가 섞여 보이던 문제)
    (r"(  const moaviDarkBar = [^\n]*\n)",
     r"\1  const moaviDarkMode = (moaviMode === 'system' ? moaviSystemMode : moaviMode) === 'dark' // MOAVI: 다크 모드 상단 바\n",
     "moaviDarkMode = "),
    (r"(\n([ \t]*)\{\.\.\.\(moaviDarkBar && \{[^\n]*\n)",
     r"\1\2{...(moaviDarkMode && { style: { '--mui-palette-background-paper': '#081530', '--mui-palette-background-paperChannel': '8 21 48', backgroundColor: '#081530', borderBlockEnd: '1px solid var(--mui-palette-divider)' }" + _NB_AS + r" })}\n",
     "...(moaviDarkMode && {"),
])
# 사이드바 오른쪽 1px: 원래 투명 테두리라 뒤의 밝은 페이지 배경이 흰 선처럼 비침 (남색 상단 바 옆에서 두드러짐)
#   → 테두리를 사이드바 배경색으로 (반쯤 어두운 메뉴에서는 data-dark 범위라 남색). 숨김·보통 사이드바 두 곳 모두
nav_jsx = fe_path(FE / "src/components/layout/vertical/Navigation.jsx")   # v1.5.1~ .tsx
if "MOAVI: 사이드바 오른쪽 경계" not in nav_jsx.read_text(encoding="utf-8"):
    sub_file(nav_jsx, r"(\.\.\.navigationCustomStyles\(verticalNavOptions, theme\),\n)([ \t]*)",
             r"\1\2'& .ts-vertical-nav-container.ts-vertical-nav-container': { borderColor: 'var(--mui-palette-background-default)' }, // MOAVI: 사이드바 오른쪽 경계를 사이드바 색으로\n\2")
patch(FE / "src/configs/themeConfig.js", [
    (r"mode: 'system',", "mode: 'dark',", "mode: 'dark',"),
    # 쿠키 이름을 바꿔 기존 브라우저에도 MOAVI 기본 테마가 한 번 적용되게 함
    (r"settingsCookieName: '[^']*'", "settingsCookieName: 'moavi-settings'", "'moavi-settings'"),
])
patch(FE / "src/configs/globalThemesConfig.js", [
    (r"cardBg: 'linear-gradient\(135deg, #1e1e2d 0%, #252536 100%\)'",
     "cardBg: 'linear-gradient(135deg, #0E1E42 0%, #081530 100%)'", "#0E1E42 0%, #081530"),
])

# MOAVI MCP 서버 (overlay api/v1/moavi/mcp) — MOAVI 자체 토큰(mvt_…, 설정 > MCP 연동에서 발급)으로 인증, 원제작자 API 토큰은 쓰지 않음
#   proxy 는 로그인 쿠키가 없는 /api 요청을 401 로 막으므로 이 경로만 공개 API 로 둠 — 토큰 확인은 라우트(lib/moavi/mcp/tokens.ts)가 함
#   (startsWith 비교라 /api/v1/moavi/mcp 로 시작하는 다른 경로를 만들지 말 것 — 토큰 관리 API 는 /api/v1/moavi/ai/mcp-tokens)
patch(FE / "src/proxy.ts", [
    (r'(const publicApiRoutes = \[\n)',
     r'\1  "/api/v1/moavi/mcp", // MOAVI: MCP 서버 — 라우트가 MOAVI MCP 토큰을 직접 확인' + "\n",
     '"/api/v1/moavi/mcp", // MOAVI'),
    # 관리 서버 이중화: 대기 서버가 일회용 등록 코드로 묶음을 받는 곳 (overlay api/v1/moavi/ha/enroll — 코드·IP 는 라우트가 확인)
    (r'(  "/api/v1/moavi/mcp", // MOAVI[^\n]*\n)',
     r'\1  "/api/v1/moavi/ha/enroll", // MOAVI: 이중화 대기 서버 등록 — 라우트가 일회용 등록 코드·대기 서버 IP 를 직접 확인' + "\n",
     '"/api/v1/moavi/ha/enroll", // MOAVI'),
    # 초대 수락 · 비밀번호 재설정 링크 (TTA-26-03298 3차 결함 2 · 11) — 일회용 링크 값은 overlay api/v1/moavi/auth/email-link 가 확인
    (r'(  "/api/v1/moavi/ha/enroll", // MOAVI[^\n]*\n)',
     r'\1  "/api/v1/moavi/auth/email-link", // MOAVI: 초대 수락 · 비밀번호 재설정 링크 — 라우트가 일회용 링크 값을 직접 확인' + "\n",
     '"/api/v1/moavi/auth/email-link", // MOAVI'),
    (r'(  "/reset-password",\n)',
     r'\1  "/invite", // MOAVI: 초대 수락 — 링크 값은 /api/v1/moavi/auth/email-link 가 확인 (TTA-26-03298 3차 결함 2)' + "\n",
     '"/invite", // MOAVI'),
])
# 예전 빌드(원제작자 API 토큰 방식)에서 넣은 허용 목록 항목·API 문서 스키마를 걷어냄 (없으면 아무것도 안 함)
sub_file(FE / "src/lib/api-tokens/allowlist/monitoring.ts",
         r'  // MOAVI: MCP 서버 \(Model Context Protocol, JSON-RPC\)[^\n]*\n  \{\n    id: "moavi-mcp",[\s\S]*?\n  \},\n', "")
sub_file(FE / "src/lib/api-tokens/openapiSchemas/monitoring.ts",
         r'  // MOAVI: MCP 서버 응답\n  McpJsonRpcResponse: \{[\s\S]*?\n  \},\n', "")

# 설정 화면: SSH 명령·고가용성·API 탭 숨김 (allTabs 순서는 URL 탭 이름과 짝이므로 지우지 않고 표시만 달아 걸러냄)
settings_page = FE / "src/app/(dashboard)/settings/page.jsx"
_SETTINGS_COMMON = [
    (r"(component: SshCommandsTab, providerOnly: true)( \})", r"\1, moaviHidden: true\2", "SshCommandsTab, providerOnly: true, moaviHidden"),
    (r"(component: HaTab, providerOnly: true)( \})", r"\1, moaviHidden: true\2", "HaTab, providerOnly: true, moaviHidden"),
    (r"(component: ApiTokensTab, providerOnly: true)(?=[, ])", r"\1, moaviHidden: true", "ApiTokensTab, providerOnly: true, moaviHidden"),   # v1.5.1~ 뒤에 orCustomerTenantPermission 이 붙음
    (r"label: '(?:White Label|화이트라벨)',", "label: useLocale() === 'ko' ? '화이트라벨' : 'White Label',", "'화이트라벨' : 'White Label'"),
    (r"import \{ useTranslations \} from 'next-intl'", "import { useLocale, useTranslations } from 'next-intl'", "import { useLocale, useTranslations }"),
    # 보안 정책(overlay components/moavi/SecurityPolicyTab.tsx — 컴플라이언스의 '정책'을 옮겨 옴)·하드웨어(BMC)·MCP 연동 탭
    (r"(const WhiteLabelTab = dynamic\()",
     "const SecurityPolicyTab = dynamic(() => import('@/components/moavi/SecurityPolicyTab'), { // MOAVI\n"
     "  ssr: false,\n  loading: tabLoading\n})\n\n\\1", "const SecurityPolicyTab = dynamic"),
    (r"(const WhiteLabelTab = dynamic\()",
     "const AccessControlTab = dynamic(() => import('@/components/moavi/AccessControlTab'), { // MOAVI: 접속 · 인증서\n"
     "  ssr: false,\n  loading: tabLoading\n})\n\n\\1", "const AccessControlTab = dynamic"),
    (r"(const WhiteLabelTab = dynamic\()",
     "const HardwareTab = dynamic(() => import('@/components/moavi/HardwareTab'), { // MOAVI\n"
     "  ssr: false,\n  loading: tabLoading\n})\n\n\\1", "const HardwareTab = dynamic"),
    (r"(const WhiteLabelTab = dynamic\()",
     "const McpTab = dynamic(() => import('@/components/moavi/McpTab'), { // MOAVI\n"
     "  ssr: false,\n  loading: tabLoading\n})\n\n\\1", "const McpTab = dynamic"),
]
_KO = "useLocale() === 'ko'"
if UP < (1, 4, 13):
    # allTabs 순서는 URL 탭 이름(tabNames)과 짝이므로 지우지 않고 표시만 달아 걸러냄
    patch(settings_page, _SETTINGS_COMMON + [
        (r"(  const visibleIndices = allTabs\.reduce\(\(acc, tab, idx\) => \{\n)",
         r"\1    if (tab.moaviHidden) return acc // MOAVI: 숨긴 탭\n", "if (tab.moaviHidden)"),
        (r"('ldap', 'oidc', )", r"\1'security-policy', ", "'oidc', 'security-policy'"),
        (r"(\n(\s*)\{ label: 'OIDC / SSO',[^\n]*\n)",
         r"\1\2{ label: useLocale() === 'ko' ? '보안 정책' : 'Security Policy', icon: 'ri-lock-password-line', component: SecurityPolicyTab, superAdminOnly: true }, // MOAVI\n",
         "component: SecurityPolicyTab"),
        (r"('security-policy', )", r"\1'hardware', ", "'security-policy', 'hardware'"),
        (r"(component: SecurityPolicyTab, superAdminOnly: true \}, // MOAVI\n)",
         r"\1    { label: useLocale() === 'ko' ? '하드웨어(BMC)' : 'Hardware (BMC)', icon: 'ri-server-line', component: HardwareTab, providerOnly: true }, // MOAVI\n",
         "component: HardwareTab"),
        (r"('hardware', )", r"\1'mcp', ", "'hardware', 'mcp'"),
        (r"(component: HardwareTab, providerOnly: true \}, // MOAVI\n)",
         r"\1    { label: useLocale() === 'ko' ? 'MCP 연동' : 'MCP Integrations', icon: 'ri-plug-2-line', component: McpTab, requiredFeature: Features.AI_INSIGHTS, providerOnly: true }, // MOAVI\n",
         "component: McpTab"),
    ])
else:
    # v1.4.13~: 탭마다 name(URL 탭 이름)·group(왼쪽 묶음)이 있음 → 해당 묶음의 알맞은 자리에 한 줄씩 넣음
    #   내장 HTTPS(tls) 탭도 숨김 — MOAVI 는 설치 스크립트의 앞단 프록시(nginx)가 HTTPS·인증서를 맡음
    patch(settings_page, _SETTINGS_COMMON + [
        (r"(component: TlsTab, providerOnly: true)( \})", r"\1, moaviHidden: true\2", "TlsTab, providerOnly: true, moaviHidden"),
        # v1.4.13~14: filter(tab => { … }) 본문에 한 줄 · v1.5.0~: filter(tab =>\n isSettingsTabVisible(…)) 앞에 조건
        (r"(  const tabs = allTabs\.filter\(tab => \{\n)", r"\1    if (tab.moaviHidden) return false // MOAVI: 숨긴 탭\n", "if (tab.moaviHidden)")
        if UP < (1, 5, 0) else
        (r"(  const tabs = allTabs\.filter\(tab =>\n\s*)(isSettingsTabVisible\()", r"\1!tab.moaviHidden /* MOAVI: 숨긴 탭 */ && \2", "!tab.moaviHidden"),
        (r"(\n(\s*)\{ name: 'guest-file-restore', [^\n]*\n)",
         r"\1\2{ name: 'hardware', group: 'infrastructure', label: " + _KO + r" ? '하드웨어(BMC)' : 'Hardware (BMC)', icon: 'ri-server-line', component: HardwareTab, providerOnly: true }, // MOAVI\n",
         "component: HardwareTab"),
        (r"(\n(\s*)\{ name: 'oidc', [^\n]*\n)",
         r"\1\2{ name: 'security-policy', group: 'access', label: " + _KO + r" ? '보안 정책' : 'Security Policy', icon: 'ri-lock-password-line', component: SecurityPolicyTab, superAdminOnly: true }, // MOAVI\n"
         r"\2{ name: 'access-control', group: 'access', label: " + _KO + r" ? '접속 · 인증서' : 'Access & certificates', icon: 'ri-shield-check-line', component: AccessControlTab, superAdminOnly: true }, // MOAVI: 접속 허용 IP · 서버 인증서 · 잠긴 계정\n",
         "component: SecurityPolicyTab"),
        (r"(\n(\s*)\{ name: 'ai', group: 'insights', [^\n]*\n)",
         r"\1\2{ name: 'mcp', group: 'insights', label: " + _KO + r" ? 'MCP 연동' : 'MCP Integrations', icon: 'ri-plug-2-line', component: McpTab, requiredFeature: Features.AI_INSIGHTS, providerOnly: true }, // MOAVI\n",
         "component: McpTab"),
    ])

# 화이트라벨 탭 한글화 (upstream 이 영어를 코드에 직접 씀). 줄 단위 문구는 ^들여쓰기 를 유지
WL_TEXT = [  # (영어, 한국어) — 5)에서 ProxCenter 는 이미 MOAVI 로 바뀐 상태
    ("White Label / Branding", "화이트라벨 / 브랜딩"),
    ("`Customize the branding of the ${currentTenant.name} tenant. Replace the logo, name, colors and footer to match its brand.`",
     "`${currentTenant.name} 테넌트의 브랜딩을 설정합니다. 로고, 이름, 색상, 푸터를 해당 브랜드에 맞게 바꿀 수 있습니다.`"),
    ("'Customize the application branding for your organization. Replace the logo, name, colors and footer to match your brand.'",
     "'조직에 맞게 애플리케이션 브랜딩을 설정합니다. 로고, 이름, 색상, 푸터를 브랜드에 맞게 바꿀 수 있습니다.'"),
    ("When enabled, your custom branding replaces the default MOAVI branding across the entire application.",
     "사용하면 애플리케이션 전체에서 기본 MOAVI 브랜딩 대신 설정한 브랜딩이 표시됩니다."),
    ('label="App Name"', 'label="앱 이름"'),
    ('label="Browser Tab Title"', 'label="브라우저 탭 제목"'),
    ('helperText="Text shown in the browser tab. Leave empty to use the app name."', 'helperText="브라우저 탭에 표시되는 문구입니다. 비워 두면 앱 이름을 사용합니다."'),
    (">Sidebar Logo<", ">사이드바 로고<"),
    (">Default<", ">기본값<"),
    ('title="Remove"', 'title="삭제"'),
    ("Recommended: 200x50px, PNG or SVG with transparent background", "권장: 200x50px, 투명 배경의 PNG 또는 SVG"),
    (">Login Page Logo<", ">로그인 화면 로고<"),
    (">Same as sidebar<", ">사이드바와 동일<"),
    ("Optional. If not set, the sidebar logo is used on the login page.", "선택 사항입니다. 설정하지 않으면 로그인 화면에도 사이드바 로고가 쓰입니다."),
    (">Favicon<", ">파비콘<"),
    ("Recommended: 32x32px or 48x48px, PNG or ICO", "권장: 32x32px 또는 48x48px, PNG 또는 ICO"),
    ('label="Hex Color"', 'label="색상 코드 (Hex)"'),
    ("Enter a hex colour such as #00ECB2. The leading # is added for you if you leave it out.",
     "#00ECB2 같은 Hex 색상 코드를 입력하세요. 앞의 #은 생략해도 자동으로 붙습니다."),
    ("Overrides the primary color across the entire application (buttons, links, active states, etc.)",
     "애플리케이션 전체의 기본 색상(버튼, 링크, 선택 상태 등)을 바꿉니다."),
    ('label="Footer Text"', 'label="푸터 문구"'),
    ('helperText="Custom footer text. Leave empty for default."', 'helperText="푸터에 표시할 문구입니다. 비워 두면 기본 문구를 씁니다."'),
    ("Show &quot;Powered by MOAVI&quot; in footer", "푸터에 &quot;Powered by MOAVI&quot; 표시"),
    ("Customize the brand panel of the login page. Leave fields empty to fall back to defaults.",
     "로그인 화면의 브랜드 영역을 설정합니다. 비워 둔 항목은 기본값을 씁니다."),
    ("label='Tagline'", "label='소개 문구'"),
    ("'One short sentence shown next to the logo on the login page.'", "'로그인 화면 로고 아래에 표시되는 짧은 문장입니다.'"),
    ("label='Docs URL'", "label='문서 URL'"),
    ("label='Support URL'", "label='지원 URL'"),
    ("label='Changelog URL'", "label='변경 이력 URL'"),
    ("'Shown in the login footer. Hidden if empty.'", "'로그인 화면 하단에 표시됩니다. 비워 두면 숨겨집니다.'"),
    ("'Makes the version label clickable in the footer. Hidden if empty.'", "'하단의 버전 표시를 누르면 이 주소로 이동합니다. 비워 두면 링크가 없습니다.'"),
    ("label='Hide version label in the login footer'", "label='로그인 화면 하단의 버전 표시 숨기기'"),
    ("'Branding settings saved successfully'", "'브랜딩 설정을 저장했습니다'"),
    ("'File too large (max 5MB)'", "'파일이 너무 큽니다 (최대 5MB)'"),
    ("'Invalid primary colour: use a hex value such as #00ECB2'", "'기본 색상이 올바르지 않습니다. #00ECB2 같은 Hex 값을 입력하세요'"),
]
WL_LINES = [  # JSX 텍스트만 있는 줄
    ("Enable White Label", "화이트라벨 사용"), ("Application Name", "애플리케이션 이름"), ("Logos", "로고"),
    ("Upload", "업로드"), ("Primary Color", "기본 색상"), ("Footer", "푸터"), ("Preview", "미리보기"),
    ("Login page", "로그인 화면"), ("Reset to Default", "기본값으로 초기화"), ("Save Changes", "변경 사항 저장"),
]
# 화면 언어(<html lang>)에 따라 moaviT(영어, 한국어) 로 고름 — 예전 버전은 한국어로 바꿔 넣어 영어 화면에서도 한국어가 보였음
#   원본(영어) 또는 예전 결과(한국어) 어느 쪽이든 moaviT(...) 형태로 바꿈
WL_HELPER = ("// MOAVI: 화면 언어에 따라 영어/한국어 (화이트라벨 탭은 upstream 이 문구를 코드에 직접 씀)\n"
             "const moaviT = (en, ko) => (typeof document !== 'undefined' && (document.documentElement.lang || '').startsWith('ko') ? ko : en)\n\n")


def _js(s: str, q: str) -> str:
    """JSX 텍스트(&quot;) → JS 문자열 리터럴 내용"""
    return s.replace("&quot;", '"').replace("\\", "\\\\").replace(q, "\\" + q)


def wl_forms(en: str, ko: str):
    """(찾을 형태들, 바꿀 형태, 줄 단위 여부)"""
    m_en, m_ko = re.match(r'^(\w+)="(.*)"$', en), re.match(r'^(\w+)="(.*)"$', ko)
    if m_en and m_ko:
        return [en, ko], f'{m_en.group(1)}={{moaviT("{m_en.group(2)}", "{m_ko.group(2)}")}}', False
    m_en, m_ko = re.match(r"^(\w+)='(.*)'$", en), re.match(r"^(\w+)='(.*)'$", ko)
    if m_en and m_ko:
        return [en, ko], f"{m_en.group(1)}={{moaviT('{m_en.group(2)}', '{m_ko.group(2)}')}}", False
    if en[:1] in "'`" and en[-1:] == en[:1]:
        return [en, ko], f"moaviT({en}, {ko})", False
    if en.startswith(">") and en.endswith("<"):
        return [en, ko], f">{{moaviT('{_js(en[1:-1], chr(39))}', '{_js(ko[1:-1], chr(39))}')}}<", False
    return [en, ko], f'{{moaviT("{_js(en, chr(34))}", "{_js(ko, chr(34))}")}}', True


wl = FE / "src/components/settings/WhiteLabelTab.jsx"
wl_text = wl.read_text(encoding="utf-8")
wl_new = wl_text
if "const moaviT = " not in wl_new:
    wl_new, n = re.subn(r"^(export default function WhiteLabelTab\b)", WL_HELPER + r"\1", wl_new, count=1, flags=re.M)
    if n == 0:
        print("::warning::WhiteLabelTab.jsx: moaviT 도우미를 넣을 위치를 찾지 못함")
for en, ko in [*WL_TEXT, *WL_LINES]:
    finds, new, line_mode = wl_forms(en, ko) if (en, ko) in WL_TEXT else ([en, ko], None, True)
    if new is None:
        new = f"{{moaviT('{_js(en, chr(39))}', '{_js(ko, chr(39))}')}}"
    if new in wl_new:
        continue
    done = False
    for f in finds:
        if line_mode:
            wl_new, n = re.subn(rf"^(\s*){re.escape(f)}$", lambda m: m.group(1) + new, wl_new, flags=re.M)
        else:
            # helperText='…' 처럼 JSX 속성에 바로 붙은 문자열은 {…} 로 감싸야 함
            wl_new, n = re.subn(r"(=)?" + re.escape(f), lambda m: "={" + new + "}" if m.group(1) else new, wl_new)
        if n:
            done = True
            break
    if not done:
        print(f"::warning::WhiteLabelTab.jsx: 번역 대상 없음 → {en[:50]}")
# 앱 이름 안내: 로고는 이미지로만 바꿈(사이드바·로그인) — 앱 이름은 문구용
#   원본(영어)·예전 한국어·예전 moaviT 어느 형태든 새 안내로 교체
APPNAME_HELP = ('helperText={moaviT("Used in texts such as the footer and browser title. The sidebar and login logos change only with the logo images below.", '
                '"푸터·브라우저 제목 등 문구에 쓰입니다. 사이드바·로그인 화면의 로고는 아래 로고 이미지로 바꿉니다.")}')
if APPNAME_HELP not in wl_new:
    wl_new, n = re.subn(
        r'helperText=(?:"Displayed in sidebar, login page, footer, and browser title"|"사이드바, 로그인 화면, 푸터, 브라우저 제목에 표시됩니다"'
        r'|\{moaviT\("Displayed in sidebar, login page, footer, and browser title", "사이드바, 로그인 화면, 푸터, 브라우저 제목에 표시됩니다"\)\})',
        lambda m: APPNAME_HELP, wl_new, count=1)
    if n == 0:
        print("::warning::WhiteLabelTab.jsx: 앱 이름 안내 문구를 찾지 못함")
if wl_new != wl_text:
    wl.write_text(wl_new, encoding="utf-8")
    changed.append(str(wl.relative_to(ROOT)))

# 정보(About) 창·업데이트 확인: 공급사 GitHub 대신 MOAVI 공개 저장소의 릴리스를 봄
patch(FE / "src/config/version.ts", [
    (r"export const GITHUB_REPO = '[^']*'",
     "export const GITHUB_REPO = 'dskim1979/moavi-ui' // MOAVI: 공개 저장소의 릴리스 (태그 moavi-vX.Y.Z 로 GitHub 릴리스를 만들면 화면이 새 버전을 알림)",
     "dskim1979/moavi-ui'"),
])
if UP < (1, 4, 13): patch(FE / "src/components/dialogs/AboutDialog.tsx", [
    (r"\{new Date\(\)\.getFullYear\(\)\} \{VERSION_NAME\}\. \{t\('about\.copyright'\)\}",
     "© {new Date().getFullYear()} (주)매커스시스템즈 MAKUS SYSTEMS. {t('about.copyright')}", "MAKUS SYSTEMS. {t('about.copyright')}"),
    # 오픈소스 고지 링크 (제품에 포함된 THIRD_PARTY_LICENSES.txt)
    (r"(MAKUS SYSTEMS\. \{t\('about\.copyright'\)\})",
     r"""\1{' · '}<a href='/THIRD_PARTY_LICENSES.txt' target='_blank' rel='noopener noreferrer' style={{ color: 'inherit' }}>Open Source Notices</a>""",
     "THIRD_PARTY_LICENSES.txt' target='_blank'"),
    # 기술 크레딧 'Based on ProxCenter Technology' (ProxCenter 계약) — 문구는 overlay lib/moavi/attribution.ts
    #   (여기 직접 쓰면 위 5) 단계의 ProxCenter → MOAVI 치환에 바뀜). 로그인 화면(MoaviAuthShell)에도 같은 표기
    (r"(import \{ useLicense \} from '@/contexts/LicenseContext'\n)",
     r"\1import { MOAVI_TECH_CREDIT } from '@/lib/moavi/attribution' // MOAVI: 기술 크레딧\n", "import { MOAVI_TECH_CREDIT }"),
    (r"(\n(\s*))(© \{new Date\(\)\.getFullYear\(\)\} \(주\)매커스시스템즈 MAKUS SYSTEMS\. \{t\('about\.copyright'\)\})",
     r"\1{MOAVI_TECH_CREDIT}<br />\1\3", "{MOAVI_TECH_CREDIT}<br />"),
])

# 상단 GitHub 별 표시, 프로필 메뉴의 '새로운 기능'(공급사 기능 소개) 숨김
patch(FE / "src/components/layout/vertical/NavbarContent.jsx", [
    (r"\{\(!branding\.enabled \|\| branding\.showGithubStars !== false\) && \(",
     "{/* MOAVI: GitHub 별 표시 숨김 */ false && (", "MOAVI: GitHub 별 표시 숨김"),
    (r"\{\(!branding\.enabled \|\| branding\.showWhatsNew !== false\) && \(",
     "{/* MOAVI: 새로운 기능 메뉴 숨김 */ false && (", "MOAVI: 새로운 기능 메뉴 숨김"),
] + ([
    # ✨ AI 버튼: 관리자 전용 설정 API 대신 MOAVI AI 상태 API — 일반 사용자도 AI 운영 도우미 사용 (overlay AIChatDrawer.jsx)
    (r"fetch\('/api/v1/settings/ai'\)", "fetch('/api/v1/moavi/ai/chat') // MOAVI", "fetch('/api/v1/moavi/ai/chat')"),
    # AI 운영 도우미를 화면 오른쪽 아래 떠 있는 버튼으로도 (작업 표시줄 위, 숨기면 '작업 표시줄 보기' 버튼 옆) — overlay MoaviAiFab.jsx
    (r"(import AIChatDrawer from '@components/layout/shared/AIChatDrawer'\n)",
     r"\1import MoaviAiFab from '@components/moavi/MoaviAiFab' // MOAVI: 떠 있는 AI 도우미 버튼\n", "import MoaviAiFab"),
    # 상단 바의 ✨ AI 버튼은 없애고 떠 있는 버튼만 — 설정 > 인공지능 '떠 있는 도우미 버튼 표시'(floatingButton, 기본 켜짐)로 숨길 수 있음
    (r"          \{/\* AI Assistant — hidden if feature not activated \*/\}\n          \{aiAvailable && \(\n[\s\S]*?\n          \)\}\n",
     "          {/* MOAVI: 상단 AI 버튼 제거 — 오른쪽 아래 떠 있는 도우미 버튼(MoaviAiFab)으로 */}\n",
     "MOAVI: 상단 AI 버튼 제거"),
] if UP < (1, 4, 13) else [
    # v1.4.13~: 원제작자 AI 채팅 위젯(AIChatWidget, 실행 제안 포함) 대신 MOAVI AI 운영 도우미(조회 전용·MCP·한국어 도구)를 그대로 씀
    #   → 위젯은 띄우지 않고, 예전 자리(AIChatDrawer — overlay)와 떠 있는 버튼(MoaviAiFab)을 넣음
    (r"fetch\('/api/v1/ai/status'\)", "fetch('/api/v1/moavi/ai/chat') // MOAVI", "fetch('/api/v1/moavi/ai/chat')"),
    (r"(import AIChatWidget from '@components/layout/shared/AIChatWidget'\n)",
     r"\1import AIChatDrawer from '@components/layout/shared/AIChatDrawer' // MOAVI: AI 운영 도우미 패널 (overlay)" + "\n"
     r"import MoaviAiFab from '@components/moavi/MoaviAiFab' // MOAVI: 떠 있는 AI 도우미 버튼" + "\n", "import MoaviAiFab"),
    (r"(  const \[aiEnabled, setAiEnabled\] = useState\(false\)\n)",
     r"\1  const [aiChatOpen, setAiChatOpen] = useState(false) // MOAVI: AI 운영 도우미 패널" + "\n", "const [aiChatOpen, setAiChatOpen]"),
    (r"\n([ \t]*)<AIChatWidget available=\{aiAvailable\} />\n",
     r"\n\1{/* MOAVI: 원제작자 AI 채팅 위젯 대신 MOAVI AI 운영 도우미 */}" + "\n"
     r"\1<AIChatDrawer open={aiChatOpen} onClose={() => setAiChatOpen(false)} />" + "\n",
     "MOAVI: 원제작자 AI 채팅 위젯 대신"),
]) + [
    (r"(\n(\s*)\{/\* AI Chat Drawer \*/\}\n)",
     r"\n\2{/* MOAVI: 떠 있는 AI 도우미 버튼 */}\n\2{aiAvailable && <MoaviAiFab open={aiChatOpen} onOpen={() => setAiChatOpen(true)} label={t('navbar.aiAssistant')} />}\n\1",
     "<MoaviAiFab open="),
    (r"(  const \[aiEnabled, setAiEnabled\] = useState\(false\)\n)",
     r"\1  const [moaviAiFab, setMoaviAiFab] = useState(true) // MOAVI: 설정 > 인공지능 '떠 있는 도우미 버튼 표시'\n",
     "const [moaviAiFab, setMoaviAiFab]"),
    (r"\.then\(json => \{ if \(json\?\.data\?\.enabled\) setAiEnabled\(true\) \}\)",
     ".then(json => { if (json?.data?.enabled) setAiEnabled(true); setMoaviAiFab(json?.data?.floatingButton !== false) })",
     "setMoaviAiFab(json?.data?.floatingButton !== false)"),
    (r"\{aiAvailable && <MoaviAiFab ", "{aiAvailable && moaviAiFab && <MoaviAiFab ", "moaviAiFab && <MoaviAiFab "),
])
# 설정 > 인공지능: 'AI 어시스턴트 활성화' 옆(2열)에 '떠 있는 도우미 버튼 표시' — AI 설정(ai)에 floatingButton 으로 저장, 없으면 켜짐
patch(FE / "src/app/(dashboard)/settings/page.jsx", [
    (r"(      \{/\* Enable/Disable \*/\}\n      <Card variant='outlined' sx=\{\{ mb: 3 \}\}>\n        <CardContent>\n)"
     r"(          <FormControlLabel\n            control=\{\n              <Switch\n                checked=\{settings\.enabled\}\n[\s\S]*?\n          />\n)"
     r"(        </CardContent>)",
     lambda m: m.group(1)
     + "          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 2, alignItems: 'start' }}>{/* MOAVI: 2열 — 떠 있는 도우미 버튼 */}\n"
     + m.group(2)
     + "          <FormControlLabel\n"
       "            control={\n"
       "              <Switch\n"
       "                checked={settings.floatingButton !== false}\n"
       "                disabled={!settings.enabled}\n"
       "                onChange={e => setSettings(s => ({ ...s, floatingButton: e.target.checked }))}\n"
       "              />\n"
       "            }\n"
       "            label={\n"
       "              <Box>\n"
       "                <Typography fontWeight={600}>{t('settings.moaviAiFloatingButton')}</Typography>\n"
       "                <Typography variant='caption' sx={{ color: 'text.secondary' }}>\n"
       "                  {t('settings.moaviAiFloatingButtonDesc')}\n"
       "                </Typography>\n"
       "              </Box>\n"
       "            }\n"
       "          />\n"
       "          </Box>\n"
     + m.group(3),
     "MOAVI: 2열 — 떠 있는 도우미 버튼"),
])
for lang, title, desc in (
    ("ko.json", "떠 있는 도우미 버튼 표시", "화면 오른쪽 아래의 ✨ 버튼으로 AI 운영 도우미를 엽니다"),
    ("en.json", "Show floating assistant button", "Opens the AI assistant from the ✨ button at the bottom right of the screen"),
):
    patch(FE / "src/messages" / lang, [
        (r'(\n(\s*)"enableAiAssistantDesc": "[^"]*",\n)',
         rf'\1\2"moaviAiFloatingButton": "{title}",\n\2"moaviAiFloatingButtonDesc": "{desc}",\n', '"moaviAiFloatingButton"'),
    ])

# 가로(상단 메뉴) 레이아웃 제외: MOAVI 는 세로 사이드바 레이아웃만 (펼침·접힘)
#   상단 바의 레이아웃 전환 버튼·설정 > 화면의 '가로' 선택 제거, 이미 가로로 저장된 사용자는 세로로 되돌림
patch(FE / "src/components/layout/vertical/NavbarContent.jsx", [
    (r"          \{/\* Toggle Layout \*/\}\n          <Tooltip title=\{t\(targetLayout === 'vertical'[\s\S]*?</Tooltip>\n",
     "          {/* MOAVI: 레이아웃 전환(가로 메뉴) 버튼 제거 — 세로 레이아웃만 */}\n",
     "MOAVI: 레이아웃 전환(가로 메뉴) 버튼 제거"),
])
patch(FE / "src/components/settings/AppearanceTab.jsx", [
    (r"\n(\s*)<ToggleButton value='horizontal'>[^\n]*</ToggleButton>", r"\n\1{/* MOAVI: 가로 레이아웃 제외 */}", "MOAVI: 가로 레이아웃 제외 */}"),
])
patch(FE / "src/@layouts/LayoutWrapper.jsx", [
    (r"(// Hook Imports\n)", r"\1import { useEffect } from 'react'\n", "import { useEffect } from 'react'"),
    (r"  const \{ settings \} = useSettings\(\)\n",
     "  const { settings, updateSettings } = useSettings()\n\n"
     "  // MOAVI: 가로 레이아웃 제외 — 예전에 가로로 저장된 설정은 세로로\n"
     "  useEffect(() => {\n"
     "    if (settings.layout === 'horizontal') updateSettings({ layout: 'vertical' })\n"
     "  }, [settings.layout, updateSettings])\n",
     "MOAVI: 가로 레이아웃 제외"),
    (r"\{settings\.layout === 'horizontal' \? horizontalLayout : verticalLayout\}",
     "{verticalLayout /* MOAVI: 세로 레이아웃만 (horizontalLayout 미사용) */}", "MOAVI: 세로 레이아웃만"),
])

# 언어: 한국어·영어만 (Locale 타입은 전체 유지 — 다른 파일의 Record<Locale, …> 가 fr/de 키를 가짐)
patch(FE / "src/i18n/config.ts", [
    (r"export const locales = (\[[^\]]*\]) as const\nexport type Locale = \(typeof locales\)\[number\]",
     r"export const allLocales = \1 as const\nexport type Locale = (typeof allLocales)[number]\n"
     r"// MOAVI: 화면에서 고를 수 있는 언어는 한국어·영어만\nexport const locales: readonly Locale[] = ['ko', 'en']",
     "export const allLocales"),
    (r"export const defaultLocale: Locale = 'en'", "export const defaultLocale: Locale = 'ko'", "defaultLocale: Locale = 'ko'"),
])

# GPU 모니터링 위젯 등록 (API·위젯 파일은 overlay 로 복사됨: api/v1/moavi/gpu, widgets/MoaviGpuWidget.jsx)
patch(FE / "src/components/dashboard/widgetRegistry.js", [
    (r"(const CephStatusWidget = dynamic\([^\n]*\n)",
     r"\1const MoaviGpuWidget = dynamic(() => import('./widgets/MoaviGpuWidget'), { ssr: false }) // MOAVI\n",
     "const MoaviGpuWidget"),
    (r"(export const WIDGET_REGISTRY = \{\n)",
     r"\1  // MOAVI: GPU 탐지·할당·사용률\n  'moavi-gpu': {\n    type: 'moavi-gpu',\n    name: 'GPU Monitoring',\n"
     r"    description: 'GPU inventory, assignment and utilization',\n    icon: 'ri-cpu-line',\n    category: 'monitoring',\n"
     r"    defaultSize: { w: 6, h: 5 },\n    minSize: { w: 4, h: 3 },\n    maxSize: { w: 12, h: 20 },\n"
     r"    requiresInfraScope: true,\n    component: MoaviGpuWidget,\n  },\n",
     "'moavi-gpu': {"),
    # 하드웨어 상태 (BMC Redfish: iDRAC·iLO·XCC·Supermicro) — api/v1/moavi/hardware, widgets/MoaviHardwareWidget.jsx
    (r"(const MoaviGpuWidget = dynamic\([^\n]*\n)",
     r"\1const MoaviHardwareWidget = dynamic(() => import('./widgets/MoaviHardwareWidget'), { ssr: false }) // MOAVI\n",
     "const MoaviHardwareWidget"),
    (r"(  // MOAVI: GPU 탐지·할당·사용률\n)",
     r"  // MOAVI: 서버 하드웨어 상태 (BMC)\n  'moavi-hardware': {\n    type: 'moavi-hardware',\n    name: 'Hardware Health',\n"
     r"    description: 'Server hardware health from BMC (iDRAC, iLO, XCC, Redfish)',\n    icon: 'ri-server-line',\n    category: 'monitoring',\n"
     r"    defaultSize: { w: 6, h: 5 },\n    minSize: { w: 4, h: 3 },\n    maxSize: { w: 12, h: 20 },\n"
     r"    component: MoaviHardwareWidget,\n  },\n\1",
     "'moavi-hardware': {"),
])
for lang, name, desc in (("ko.json", "GPU 모니터링", "GPU 탐지·할당 현황과 사용률 (VM 게스트 에이전트의 nvidia-smi)"),
                         ("en.json", "GPU Monitoring", "GPU inventory, assignment and utilization (nvidia-smi via guest agent)")):
    patch(FE / "src/messages" / lang, [
        (r'("widgetNames": \{\n)(\s*)', rf'\1\2"moaviGpu": "{name}",\n\2', '"moaviGpu": "' + name),
        (r'("widgetDescs": \{\n)(\s*)', rf'\1\2"moaviGpu": "{desc}",\n\2', '"moaviGpu": "' + desc),
    ])
for lang, name, desc in (("ko.json", "하드웨어 상태", "서버 BMC(iDRAC·iLO·XCC 등)의 종합 상태·온도·팬·전원"),
                         ("en.json", "Hardware Health", "Server health, temperatures, fans and power from BMC (iDRAC, iLO, XCC)")):
    patch(FE / "src/messages" / lang, [
        (r'("widgetNames": \{\n)(\s*)', rf'\1\2"moaviHardware": "{name}",\n\2', '"moaviHardware": "' + name),
        (r'("widgetDescs": \{\n)(\s*)', rf'\1\2"moaviHardware": "{desc}",\n\2', '"moaviHardware": "' + desc),
    ])

# 다른 하이퍼바이저 DR 위젯 (VMware·Citrix XenServer → Proxmox 복제의 보호 상태) — widgets/MoaviDrWidget.jsx, api/v1/moavi/dr
patch(FE / "src/components/dashboard/widgetRegistry.js", [
    (r"(const MoaviGpuWidget = dynamic\([^\n]*\n)",
     r"\1const MoaviDrWidget = dynamic(() => import('./widgets/MoaviDrWidget'), { ssr: false }) // MOAVI\n",
     "const MoaviDrWidget"),
    (r"(  'site-recovery': \{\n)",
     r"  // MOAVI: 다른 하이퍼바이저 DR (VMware·Citrix XenServer → Proxmox 복제 · 테스트 VM · DR 훈련)\n  'moavi-dr': {\n    type: 'moavi-dr',\n    name: 'VMware → Proxmox DR',\n"
     r"    description: 'Protection of VMware and Citrix XenServer VMs replicated to Proxmox: RPO, drills, test VMs',\n    icon: 'ri-shield-flash-line',\n    category: 'automation',\n"
     r"    defaultSize: { w: 4, h: 4 },\n    minSize: { w: 3, h: 3 },\n    maxSize: { w: 12, h: 20 },\n"
     r"    noContainer: true,\n    requiresInfraScope: true,\n    component: MoaviDrWidget,\n  },\n\1",
     "'moavi-dr': {"),
])
for lang, name, desc in (("ko.json", "VMware → Proxmox DR", "VMware·Citrix XenServer 에서 Proxmox 로 복제한 VM 의 복구 시점(RPO)·DR 훈련·테스트 VM"),
                         ("en.json", "VMware → Proxmox DR", "VMware and Citrix XenServer VMs replicated to Proxmox: RPO, DR drills and test VMs")):
    patch(FE / "src/messages" / lang, [
        (r'("widgetNames": \{\n)(\s*)', rf'\1\2"moaviDr": "{name}",\n\2', '"moaviDr": "' + name),
        (r'("widgetDescs": \{\n)(\s*)', rf'\1\2"moaviDr": "{desc}",\n\2', '"moaviDr": "' + desc),
    ])

# 하이퍼바이저 현황 위젯 (VMware·Hyper-V·Nutanix·Citrix XenServer 연결마다 호스트·VM·사용률·경보) — widgets/MoaviHvWidget.jsx, api/v1/moavi/hv
patch(FE / "src/components/dashboard/widgetRegistry.js", [
    (r"(const MoaviGpuWidget = dynamic\([^\n]*\n)",
     r"\1const MoaviHvWidget = dynamic(() => import('./widgets/MoaviHvWidget'), { ssr: false }) // MOAVI\n",
     "const MoaviHvWidget"),
    (r"(  // MOAVI: GPU 탐지·할당·사용률\n)",
     r"  // MOAVI: 다른 하이퍼바이저 현황 (VMware · Hyper-V · Nutanix · Citrix XenServer)\n  'moavi-hv': {\n    type: 'moavi-hv',\n    name: 'Hypervisors',\n"
     r"    description: 'VMware, Hyper-V, Nutanix and Citrix XenServer: hosts, VMs, usage and alarms per connection',\n    icon: 'ri-server-line',\n    category: 'monitoring',\n"
     r"    defaultSize: { w: 6, h: 5 },\n    minSize: { w: 4, h: 3 },\n    maxSize: { w: 12, h: 20 },\n"
     r"    requiresInfraScope: true,\n    component: MoaviHvWidget,\n  },\n\1",
     "'moavi-hv': {"),
])
for lang, name, desc in (("ko.json", "하이퍼바이저 현황", "VMware · Hyper-V · Nutanix · Citrix XenServer 연결마다 호스트·VM·CPU·메모리·스토리지·경보 (모두 또는 한 종류)"),
                         ("en.json", "Hypervisors", "VMware, Hyper-V, Nutanix and Citrix XenServer: hosts, VMs, CPU, memory, storage and alarms per connection")):
    patch(FE / "src/messages" / lang, [
        (r'("widgetNames": \{\n)(\s*)', rf'\1\2"moaviHv": "{name}",\n\2', '"moaviHv": "' + name),
        (r'("widgetDescs": \{\n)(\s*)', rf'\1\2"moaviHv": "{desc}",\n\2', '"moaviHv": "' + desc),
    ])

# VM 상태 현황 위젯 (VM 상태 감시 — widgets/MoaviVmHealthWidget.jsx, api/v1/moavi/vm-health) — 신호등 숫자·노드별 상태 지도·이상 VM 표
_wr = FE / "src/components/dashboard/widgetRegistry.js"
sub_file(_wr, r"  // MOAVI: 이상 VM \(예기치 않은 종료·응답 없음\)\n", "  // MOAVI: VM 상태 현황 (관리자 종료·예기치 않은 종료·응답 없음·점검 중)\n")  # 예전 이름
sub_file(_wr, r"    name: 'Problem VMs',\n    description: 'VMs stopped unexpectedly or not responding',\n",
         "    name: 'VM Status',\n    description: 'Status map of all VMs: admin stop, unexpected stop, not responding, maintenance',\n")
sub_file(_wr, r"(type: 'moavi-vm-health',[\s\S]{0,400}?)defaultSize: \{ w: 4, h: 5 \},\n    minSize: \{ w: 3, h: 3 \},", r"\1defaultSize: { w: 6, h: 9 },\n    minSize: { w: 4, h: 6 },")
# 관제판(상황실 모니터)으로 크게 놓을 수 있게 최대 높이 40칸 (예전 20칸)
sub_file(_wr, r"(type: 'moavi-vm-health',[\s\S]{0,500}?)maxSize: \{ w: 12, h: 20 \}", r"\1maxSize: { w: 12, h: 40 }")
patch(_wr, [
    (r"(const MoaviHardwareWidget = dynamic\([^\n]*\n)",
     r"\1const MoaviVmHealthWidget = dynamic(() => import('./widgets/MoaviVmHealthWidget'), { ssr: false }) // MOAVI\n",
     "const MoaviVmHealthWidget"),
    (r"(  // MOAVI: 서버 하드웨어 상태 \(BMC\)\n)",
     r"  // MOAVI: VM 상태 현황 (관리자 종료·예기치 않은 종료·응답 없음·점검 중)\n  'moavi-vm-health': {\n    type: 'moavi-vm-health',\n    name: 'VM Status',\n"
     r"    description: 'Status map of all VMs: admin stop, unexpected stop, not responding, maintenance',\n    icon: 'ri-pulse-ai-line',\n    category: 'monitoring',\n"
     r"    defaultSize: { w: 6, h: 9 },\n    minSize: { w: 4, h: 6 },\n    maxSize: { w: 12, h: 40 },\n"
     r"    requiresInfraScope: true,\n    component: MoaviVmHealthWidget,\n  },\n\1",
     "'moavi-vm-health': {"),
])
for lang, name, desc, old_name, old_desc in (
        ("ko.json", "VM 상태 현황", "정상 운영·비정상(예기치 않은 종료·응답 없음)·주의·관리자 종료·점검 중을 신호등 숫자와 노드별 상태 지도, 이상 VM 표(경과 시간)로",
         "이상 VM", "예기치 않은 종료·응답 없음·응답 없음 의심 VM (점검 중 제외)"),
        ("en.json", "VM Status", "Traffic-light counts, per-node status map and problem VM table (admin stop, unexpected stop, not responding, maintenance)",
         "Problem VMs", "VMs stopped unexpectedly, not responding or possibly hung (maintenance excluded)")):
    _msg = FE / "src/messages" / lang
    sub_file(_msg, '"moaviVmHealth": "' + re.escape(old_name) + '"', '"moaviVmHealth": "' + name + '"')  # 예전 이름
    sub_file(_msg, r'\n[ \t]*"moaviVmHealth": "' + re.escape(old_desc) + '",', "")  # 예전 설명 줄 — 새 설명은 아래 patch 가 넣음
    patch(_msg, [
        (r'("widgetNames": \{\n)(\s*)', rf'\1\2"moaviVmHealth": "{name}",\n\2', '"moaviVmHealth": "' + name + '"'),
        (r'("widgetDescs": \{\n)(\s*)', rf'\1\2"moaviVmHealth": "{desc}",\n\2', '"moaviVmHealth": "' + desc[:20]),
    ])

# 화이트라벨 'UI 요소 표시 여부': 이미 제거한 GitHub Stars·새로운 기능 스위치 삭제 (정보·구독 정보는 유지)
patch(FE / "src/components/settings/WhiteLabelTab.jsx", [
    #   v1.4.13~ 두 스위치 사이에 '문서' 스위치가 들어와 따로 지움 (완료 표시는 예전 한 줄 주석과도 맞게)
    (r"\n[ \t]*<FormControlLabel\n[ \t]*control=\{<Switch checked=\{config\.showGithubStars\}[^\n]*\n[^\n]*\n[ \t]*/>",
     "\n            {/* MOAVI: GitHub Stars 스위치 제거 (기능 자체를 숨김) */}",
     "MOAVI: GitHub Stars"),
    (r"\n[ \t]*<FormControlLabel\n[ \t]*control=\{<Switch checked=\{config\.showWhatsNew\}[^\n]*\n[^\n]*\n[ \t]*/>",
     "\n            {/* MOAVI: 새로운 기능 스위치 제거 (기능 자체를 숨김) */}",
     "새로운 기능 스위치 제거"),
])

# 연결 추가: Nutanix 비밀번호 칸이 'ESXi 비밀번호'(VMware 기본값)로 표시되던 문제
patch(FE / "src/components/settings/ConnectionDialog.tsx", [
    (r"label=\{isHyperv \? 'Password' : isXcpng \?",
     "label={isNutanix ? `Prism ${t('auth.password')}` : isHyperv ? 'Password' : isXcpng ?",
     "isNutanix ? `Prism ${t('auth.password')}`"),
])

# 복사 버튼: HTTP 에서의 대체 복사(textarea)가 대화상자 포커스 트랩에 막혀 빈 값이 복사되던 문제
patch(FE / "src/lib/clipboard.ts", [
    (r"    document\.body\.appendChild\(ta\)\n",
     "    // MOAVI: 대화상자(포커스 트랩) 안에서도 복사되도록 포커스가 있는 dialog 안에 붙임\n"
     "    const host = ((document.activeElement as HTMLElement | null)?.closest('[role=\"dialog\"]') as HTMLElement | null) || document.body\n"
     "    host.appendChild(ta)\n", "MOAVI: 대화상자(포커스 트랩)"),
    (r"    ta\.select\(\)\n(?!    ta\.setSelectionRange)", "    ta.select()\n    ta.setSelectionRange(0, text.length)\n", "ta.setSelectionRange(0, text.length)"),
    (r"    document\.body\.removeChild\(ta\)\n", "    ta.remove()\n", "    ta.remove()\n"),
])

# SSH 호스트 키 확인 (기반 v1.5.0~ 호스트 키 등록부, v1.5.1~ 방화벽 로그 전달은 '관리자가 확인한' 키만 받음)
#   원본의 확인 화면(설정 > SSH 명령 > SSH 호스트 키)은 MOAVI 가 SSH 명령 탭을 숨겨 쓸 수 없음 →
#   연결 편집 > SSH 탭 > SSH 연결 테스트 결과 아래에 이 연결 노드의 '자동 고정' 키 확인 (overlay components/moavi/MoaviHostKeyConfirm.tsx)
if fe_path(FE / "src/app/api/v1/ssh/host-keys/confirm/route.ts").exists():
    patch(FE / "src/components/settings/ConnectionDialog.tsx", [
        (r"(\nimport type \{ SshHostKeyRefusal \} from '\./hostKeyRefusal'\n)",
         r"\1import MoaviHostKeyConfirm from '@/components/moavi/MoaviHostKeyConfirm' // MOAVI: 자동 고정 호스트 키 확인\n",
         "import MoaviHostKeyConfirm"),
        (r"\n([ \t]*)(\{sshTestResult\.sudoRulesPartial && \()",
         r"\n\1{sshTestResult.nodes?.length ? <MoaviHostKeyConfirm nodes={sshTestResult.nodes} defaultPort={Number(form.sshPort) || 22} /> : null}{/* MOAVI: 자동 고정 호스트 키 확인 */}\n\1\2",
         "<MoaviHostKeyConfirm nodes="),
    ])
# 방화벽 로그 전달 설치 거절 문구가 숨긴 탭(설정 > SSH 명령)을 가리킴 → 연결 편집 SSH 탭으로 (원문과 같을 때만)
if UP >= (1, 5, 1):
    for lang, old, new in (
        ("ko.json", "SSH 호스트 키가 확인되지 않음(설정, SSH 명령, SSH 호스트 키)",
         "SSH 호스트 키가 확인되지 않음(이 창의 SSH 탭 → SSH 연결 테스트 → 이 키 신뢰)"),
        ("en.json", "its SSH host key is not confirmed (Settings, SSH Commands, SSH host keys)",
         "its SSH host key is not confirmed (SSH tab of this dialog, Test SSH connection, Trust this key)"),
    ):
        patch(FE / "src/messages" / lang, [
            (r'"host_key_unconfirmed": "' + re.escape(old) + '"', '"host_key_unconfirmed": "' + new + '"', new),
        ])

# API 토큰 생성 안내의 서비스 계정 이름 (proxcenter@pve / proxcenter-token / proxcenter@pbs!proxcenter → moavi)
for p in (FE / "src/components/settings/ConnectionDialog.tsx",
          FE / "src/app/(dashboard)/infrastructure/inventory/tabs/ClusterTabs.tsx"):
    sub_file(p, r"\bproxcenter(?=@p(?:ve|bs)\b)", "moavi")
    sub_file(p, r"\bproxcenter-token\b", "moavi-token")
    sub_file(p, r"(moavi@pbs(?: |!))proxcenter\b", r"\1moavi")
sub_file(FE / "src/components/settings/OidcConfigTab.jsx", r"placeholder='proxcenter'", "placeholder='moavi'")
sub_file(FE / "src/lib/auth/principal.ts", r'realm="proxcenter"', 'realm="moavi"')
sub_file(FE / "src/lib/xcpng/xapi-client.ts", r'"2\.0", "proxcenter"\]', '"2.0", "moavi"]')

# 아바타 이니셜: 한글 이름(공백 없는 2~4자)은 이름 전체를 작게 표시 ('김대성' 이 '김대' 로 잘리던 문제)
#   글자는 줄이지 않고, 아바타를 가로로 늘어나는 둥근 사각형으로 (overlay components/moavi/avatarName.ts)
HANGUL_INITIALS = (
    "  // MOAVI: 한글 이름은 이름 전체를 표시 (예: 김대성) — 모양은 moaviNameAvatarSx\n"
    "  if (isKoreanName(name)) return name.trim()\n"
)
AVATAR_IMPORT = "import { isKoreanName, moaviNameAvatarSx } from '@components/moavi/avatarName' // MOAVI\n"
AVATAR_FILES = {
    # 파일: [(아바타 sx 끝에 moaviNameAvatarSx 를 넣는 패턴, 치환)]
    "src/app/(dashboard)/profile/page.jsx": [
        (r"(mb: 2,\n)(\s*\}\}\n\s*>\n\s*\{!user\?\.avatar && getInitials)", r"\1                  ...moaviNameAvatarSx(user?.name, 120),\n\2"),
    ],
    "src/components/layout/shared/UserDropdown.jsx": [
        (r"fontWeight: 600 \}\}(\n\s*>\n\s*\{!user\?\.avatar && getInitials)", r"fontWeight: 600, ...moaviNameAvatarSx(user?.name, 38) }}\1"),
    ],
    "src/components/layout/vertical/NavbarContent.jsx": [
        (r"(color: 'primary\.contrastText')(\n\s*\}\}\n\s*>\n\s*\{!user\?\.avatar && getInitials)", r"\1,\n                  ...moaviNameAvatarSx(user?.name, 32)\2"),
    ],
    "src/components/settings/TenantsTab.tsx": [
        (r"color: 'primary\.contrastText' \}\}>(\n\s*\{getInitials\((option|user)\.name)", r"color: 'primary.contrastText', ...moaviNameAvatarSx(\2.name) }}>\1"),
    ],
}
for rel, subs in AVATAR_FILES.items():
    p = fe_path(FE / rel)
    if not p.exists():  # v1.5.1 에서 쓰지 않던 UserDropdown 삭제 — 없는 파일은 건너뜀
        continue
    text = p.read_text(encoding="utf-8")
    # 이전 방식(글자를 줄여 원 안에 넣던 코드) 제거
    new = re.sub(r"[ \t]*// MOAVI: 한글 이름은 이름 전체를 표시 \(예: 김대성\)\n[ \t]*if \(name && /\^\[가-힣\]\{2,4\}\$/\.test\(name\.trim\(\)\)\) \{\n[ \t]*return <span[^\n]*\n[ \t]*\}\n", "", text)
    if "moavi/avatarName" not in new:
        new = re.sub(r"^(import )", AVATAR_IMPORT + r"\1", new, count=1, flags=re.M)
    if "MOAVI: 한글 이름은 이름 전체를 표시" not in new:
        new = re.sub(r"(const getInitials = \(name(?:: string)?, email(?:: string)?\) => \{\n)",
                     lambda m: m.group(1) + HANGUL_INITIALS, new, count=1)
    if "moaviNameAvatarSx(" not in new.replace("import { isKoreanName, moaviNameAvatarSx }", ""):
        for pattern, repl in subs:
            new, n = re.subn(pattern, repl, new)
            if n == 0:
                print(f"::warning::{rel}: 아바타 패턴을 찾지 못함 → {pattern[:50]}")
    if new != text:
        p.write_text(new, encoding="utf-8")
        changed.append(str(p.relative_to(ROOT)))

# 작업 표시줄 MOAVI 탭 아이콘: 전체 로고(심볼+글자) 대신 심볼만 ('MOAVI MOAVI' 로 겹쳐 보이던 문제)
patch(FE / "src/components/TasksFooter.tsx", [
    (r'<img src="/images/proxcenter-logo-dark\.svg" alt="" style=\{\{ height: 14, width: \'auto\' \}\} />',
     '<img src="/images/proxcenter-logo.svg" alt="" style={{ height: 14, width: \'auto\' }} />',
     'src="/images/proxcenter-logo.svg" alt="" style={{ height: 14'),
])

# 로그인 문구
for lang, tagline in (("ko.json", "가상화 인프라 통합 운영·관리 플랫폼"),
                      ("en.json", "Unified Virtualization Management Platform")):
    patch(FE / "src/messages" / lang, [
        (r'"defaultTagline": "[^"]*"', f'"defaultTagline": "{tagline}"', f'"defaultTagline": "{tagline}"'),
    ])

# 브랜드 색: 기본 테마 색(primary-1)을 MOAVI 블루로 (CPU 그래프 등 의미색 주황은 유지)
patch(FE / "src/configs/primaryColorConfig.js", [
    (r"light: '#F2A54A',\s*main: '#E57000',\s*dark: '#B85A00'",
     "light: '#5B95F0',\n    main: '#1668E3',\n    dark: '#0F4FB0'", "main: '#1668E3'"),
])
patch(FE / "src/configs/globalThemesConfig.js", [
    (r"accent: '#E57000'", "accent: '#1668E3'", "accent: '#1668E3'"),
])
for p in sorted(FE.joinpath("src").rglob("*")):
    if p.is_file() and p.suffix in {".js", ".jsx", ".ts", ".tsx"} and not is_test(p):
        sub_file(p, r"#F29221", "#1668E3")  # 원래 로고 주황 → MOAVI 블루

# 공급사 사이트 링크(가격·구독·문서) → MAKUS 문의 (라이선스 탭, Enterprise 안내, 업그레이드·마이그레이션 안내, 알림 메일 예시)
#   기능용 주소(클라우드 이미지 목록, VDDK 패키지 등)는 동작에 필요하므로 그대로 둠
MAKUS_CONTACT = "mailto:support@makussystems.co.kr?subject=MOAVI%20%EB%AC%B8%EC%9D%98"  # 제목 'MOAVI 문의'
VENDOR_LINK_FILES = [
    "src/app/(dashboard)/settings/page.jsx",
    "src/components/guards/EnterpriseGuard.tsx",
    "src/components/layout/vertical/NavbarContent.jsx",
    "src/app/(dashboard)/infrastructure/inventory/components/InventoryDialogs.tsx",
    "src/lib/license/features.ts",
]
for rel in VENDOR_LINK_FILES:
    p = fe_path(FE / rel)
    sub_file(p, r"https://(?:www\.|docs\.)?proxcenter\.io(?:/[A-Za-z0-9/_#.-]*)?", MAKUS_CONTACT)
    sub_file(p, r"(?<=>\n)(\s*)proxcenter\.io/pricing(?=\n)", r"\1support@makussystems.co.kr")
# 위쪽 막대의 문서(책) 아이콘은 문의 메일이 아니라 이미지에 든 매뉴얼로 (격리망에서도 열림, build-offline-manual.sh)
MOAVI_MANUAL = "/manual/index.html"
sub_file(FE / "src/components/layout/vertical/NavbarContent.jsx", r"(branding\.docsUrl\) \|\| ')" + re.escape(MAKUS_CONTACT) + "'", r"\g<1>" + MOAVI_MANUAL + "'")
sub_file(FE / "src/app/(dashboard)/settings/page.jsx", r"(href='" + re.escape(MAKUS_CONTACT) + r"' target='_blank' rel='noopener noreferrer' style=\{\{ color: )'#e57000'", r"\1'inherit'")
sub_file(FE / "src/components/settings/NotificationsTab.jsx", r"placeholder='noreply@proxcenter\.io'", "placeholder='noreply@example.go.kr'")

# 화면·안내에 남은 소문자 proxcenter → moavi (보이는 글자만)
#   그대로 두는 것: 지표 이름(proxcenter_*)·syslog 식별자·노드에 만드는 파일·설정 백업 형식 표시 — 외부 연동과 기존 설치에 물려 있음
for lang in ("ko.json", "en.json"):
    p = FE / "src/messages" / lang
    sub_file(p, r"/opt/proxcenter\b", "/opt/moavi")  # 설치 디렉터리 안내 (실제 경로)
    sub_file(p, r"harbor\.example\.com/proxcenter\b", "harbor.example.com/moavi")
    sub_file(p, r"/etc/sudoers\.d/proxcenter(?![A-Za-z0-9_-])", "/etc/sudoers.d/moavi")  # 한글 조사가 바로 붙음 — \b 안 됨
    sub_file(p, r"(SSH user to |SSH 사용자를 )proxcenter(?![A-Za-z0-9_-])", r"\1moavi")
    sub_file(p, r"\bproxcenter (ALL=\(ALL\))", r"moavi \1")
sub_file(FE / "src/messages/en.json", r"token issued by proxcenter\.io", "token issued by the license server")
# SSH 서비스 계정 안내: 사용자가 복사해 노드에 만드는 계정 이름일 뿐 — 코드는 연결 설정의 SSH 사용자를 씀, 이미 만든 계정은 그대로 동작
sub_file(FE / "src/components/settings/ssh-commands/sudoersTemplate.ts", r"\bproxcenter\b", "moavi")
_ha = FE / "src/components/settings/ha/HaDeployWizard.tsx"
sub_file(_ha, r"https://docs\.proxcenter\.io/operations/ha-conversion", MAKUS_CONTACT)
sub_file(_ha, r"name: 'proxcenter-(\d)'", r"name: 'moavi-\1'")
sub_file(_ha, r'placeholder="harbor\.example\.com/proxcenter"', 'placeholder="harbor.example.com/moavi"')
_bwr = FE / "src/app/(dashboard)/infrastructure/inventory/components/BulkWarmReadiness.tsx"
if _bwr.exists():  # upstream v1.4.13~
    sub_file(_bwr, r"https://docs\.proxcenter\.io/automation/migration#warm-migration-node-setup", MAKUS_CONTACT)
sub_file(FE / "src/components/settings/NotificationsTab.jsx", r"placeholder='https://proxcenter\.example\.com'", "placeholder='https://moavi.example.com'")
_ch = FE / "src/lib/notifications/channels.ts"
sub_file(_ch, r"https://ntfy\.sh/proxcenter-alerts", "https://ntfy.sh/moavi-alerts")
sub_file(_ch, r"https://relay\.example\.com/proxcenter\b", "https://relay.example.com/moavi")
# 코드에 영어로 박힌 제목 → 이미 있는 번역 키
sub_file(FE / "src/app/(dashboard)/infrastructure/inventory/RootInventoryView.tsx", r">Infrastructure Health<", ">{t('resources.infrastructureHealth')}<")
# 내려받는 파일 이름
for _rel, _a, _b in (  # 이전 upstream 에 없는 파일이 있어 있을 때만
    ("src/app/api/v1/admin/config-backup/export/route.ts", r'filename="proxcenter-config-', 'filename="moavi-config-'),
    ("src/components/settings/ConfigBackupTab.tsx", r"'proxcenter-config\.json'", "'moavi-config.json'"),
    ("src/app/api/v1/license/request/route.ts", r'filename="proxcenter-license-request\.json"', 'filename="moavi-license-request.json"'),
):
    if (FE / _rel).exists():
        sub_file(FE / _rel, _a, _b)
sub_file(FE / "src/components/dashboard/WidgetGrid.jsx", r"`proxcenter-dashboards-", "`moavi-dashboards-")
for _f in ("TwoFactorCard.jsx", "TwoFactorEnrollWizard.jsx"):
    sub_file(FE / "src/components/profile" / _f, r"`proxcenter-recovery-codes-", "`moavi-recovery-codes-")
# SMTP 보내는 사람 이름: 백엔드(orchestrator)의 기본값이 원 제품명 → 화면에서 MOAVI 로 보여 주고, 저장하면 메일에도 반영
#   ('Prox' + 'Center' 로 나눠 씀 — 5)의 제품명 치환이 비교 값까지 바꾸지 않게)
patch(FE / "src/components/settings/NotificationsTab.jsx", [
    (r"(\n(\s*))setSettings\(data\?\.email \? \{ \.\.\.data, email: \{ \.\.\.data\.email, default_recipients: recipients \} \} : data\)",
     lambda m: (f"{m.group(1)}// MOAVI: 백엔드 기본 보내는 사람 이름(원 제품명)은 MOAVI 로 — 저장하면 메일에도 반영"
                f"{m.group(1)}const fromName = data?.email?.smtp_from_name === 'Prox' + 'Center' ? 'MOAVI' : data?.email?.smtp_from_name"
                f"{m.group(1)}setSettings(data?.email ? {{ ...data, email: {{ ...data.email, smtp_from_name: fromName, default_recipients: recipients }} }} : data)"),
     "MOAVI: 백엔드 기본 보내는 사람 이름"),
])
for lang, pricing, sub in (("ko.json", "(주)매커스시스템즈 구매 문의", "라이선스 문의"), ("en.json", "Contact MAKUS SYSTEMS", "License inquiry")):
    sub_file(FE / "src/messages" / lang, r'"viewPricing": "[^"]*"', f'"viewPricing": "{pricing}"')
    sub_file(FE / "src/messages" / lang, r'"manageSubscription": "[^"]*"', f'"manageSubscription": "{sub}"')

# 그린 IT(에너지·탄소) 한국 기준: 기본값을 원화·한국 전력 배출계수로, 탭 이름 'RSE'(프랑스식 ESG 표현) 교체
#   전기요금 180원/kWh(산업용 평균 수준 — 기관 요금제에 맞게 수정), CO₂ 0.4594 kgCO₂/kWh(국가 전력 배출계수, 최신 고시 확인),
#   PUE 1.6(국내 중소 전산실 수준). 이미 저장된 데이터센터 값은 바꾸지 않음 → 화면에서 '대한민국' 프리셋 선택
KR_CO2 = "0.4594"
GREEN_DEFAULT_FILES = ["src/lib/green/compute.ts", "src/lib/green/resolve.ts", "src/hooks/useGreenSettings.ts",
                       "src/app/api/v1/settings/green/route.ts", "src/lib/db/datacenters.ts",
                       "src/components/settings/green/DatacenterDialog.tsx"]
for rel in GREEN_DEFAULT_FILES:
    p = fe_path(FE / rel)
    sub_file(p, r"\bpue: 1\.4,", "pue: 1.6,")
    sub_file(p, r"\blet pue = 1\.4\b", "let pue = 1.6")
    sub_file(p, r"\belectricityPrice: 0\.18\b", "electricityPrice: 180")
    sub_file(p, r"\blet electricityPrice = 0\.18\b", "let electricityPrice = 180")
    sub_file(p, r"\bcurrency: 'EUR'", "currency: 'KRW'")
    sub_file(p, r"\blet currency = 'EUR'", "let currency = 'KRW'")
    sub_file(p, r"(?<!key: 'france', )\bco2Factor: 0\.052\b", f"co2Factor: {KR_CO2}")  # 프랑스 프리셋 값은 유지
    sub_file(p, r"\blet co2Factor = 0\.052\b", f"let co2Factor = {KR_CO2}")
    sub_file(p, r"\bco2Country: 'france'", "co2Country: 'korea_ets'")
    sub_file(p, r"\bco2CountryPreset: 'france'", "co2CountryPreset: 'korea_ets'")
sub_file(FE / "src/app/api/v1/admin/datacenters/route.ts", r"(=== 'number' \? body\.electricityPrice : )0\.18\b", r"\g<1>180")
sub_file(FE / "src/app/api/v1/admin/datacenters/route.ts", r"(currency === 'string' \? body\.currency : )'EUR'", r"\1'KRW'")
sub_file(FE / "src/app/api/v1/admin/datacenters/route.ts", r"(co2Factor === 'number' \? body\.co2Factor : )0\.052\b", rf"\g<1>{KR_CO2}")
patch(FE / "src/components/settings/green/DatacenterDialog.tsx", [
    (r"(const CO2_COUNTRY_PRESETS: Array<\{ key: string; co2Factor: number \}> = \[\n)",
     rf"\1  {{ key: 'korea_ets', co2Factor: {KR_CO2} }}, // MOAVI: 국가 전력 배출계수\n", "key: 'korea_ets'"),
    (r"const CURRENCIES = \['EUR', ", "const CURRENCIES = ['KRW', 'EUR', ", "const CURRENCIES = ['KRW', 'EUR', "),
    (r"(, )'KRW', ('SEK')", r"\1\2", "'CNY', 'SEK'"),
    (r'helperText="1\.0 = perfect; typical 1\.2–1\.6"', "helperText={t('settings.green.dc.pueHelp')}", "settings.green.dc.pueHelp"),
])
patch(FE / "src/app/api/v1/settings/green/route.ts", [
    (r"(  co2Factors: \{\n)", rf"\1    korea_ets: {KR_CO2},  // MOAVI: 대한민국 국가 전력 배출계수\n", "korea_ets:"),
])
for lang, label, pue_help in (("ko.json", "대한민국 (국가 전력 배출계수)", "1.0 = 이상적 · 국내 중소 전산실 1.5~2.0, 대형 데이터센터 1.3~1.5"),
                              ("en.json", "South Korea (national grid factor)", "1.0 = perfect; typical 1.2–1.6 (small server rooms 1.5–2.0)")):
    patch(FE / "src/messages" / lang, [
        (r'("co2Countries": \{\n)(\s*)', rf'\1\2"korea_ets": "{label}",\n\2', '"korea_ets": "'),
        (r'(\n(\s*)"tdpPerCoreHelp": )', rf'\n\2"pueHelp": "{pue_help}",\1', '"pueHelp": "'),
    ])
patch(settings_page, [
    (r"label: 'RSE / Green IT',", "label: useLocale() === 'ko' ? '그린 IT (에너지·탄소)' : 'Green IT',", "'그린 IT (에너지·탄소)'"),
    (r"(  const co2FactorsByCountry = \{\n)",
     rf"\1    korea_ets: {{ label: t('settings.co2Countries.korea_ets'), value: {KR_CO2} }}, // MOAVI\n", "korea_ets: { label:"),
])

# 컴플라이언스(해외 보안 프레임워크 점검) 제외: 메뉴·클러스터/노드 탭 숨김, 주소는 overlay 페이지가 /home 으로 돌림
patch(FE / "src/@menu/menuData.js", [
    (r",\n\s*\{\n\s*label: t\('navigation\.compliance'\),\n[^}]*requiredFeature: 'compliance'\n\s*\}",
     " // MOAVI: 컴플라이언스 메뉴 제외", "MOAVI: 컴플라이언스 메뉴 제외"),
])
# GPU 관리(패스스루·vGPU 할당) 메뉴: 인프라 > 토폴로지 다음 (overlay: infrastructure/gpu/page.tsx, api/v1/moavi/gpu/manage)
patch(FE / "src/@menu/menuData.js", [
    (r"(label: t\('navigation\.topology'\),[\s\S]*?\n      \},\n)",
     r"\1      {\n        label: t('navigation.gpu'), // MOAVI: GPU 관리\n        icon: 'ri-cpu-line',\n"
     r"        href: '/infrastructure/gpu',\n        permissions: ['node.view'],\n"
     r"        requires: { isProviderTenant: true, infraScope: true }\n      },\n",
     "'/infrastructure/gpu'"),
])
# v1.5.0~ upstream GPU 화면(OVERLAY_SKIP) 툴바 정리 (2026-11-17 사용자 "설정 버튼과 vGPU 할당을 버튼으로", "상단 텍스트 박스가 이상")
#   ① MOAVI vGPU 호스트 준비 버튼(기본 provider 테넌트만)  ② 설정 톱니 → 글자 버튼('부하 측정 설정')
#   ③ 워크로드 필터(검색·클러스터·상태)는 탭 줄에서 빼 탭 아래 한 줄로 — 탭 줄에서 두 줄로 접히던 문제
if UP >= (1, 5, 0):
    patch(FE / "src/app/(dashboard)/infrastructure/gpu/page.tsx", [
        (r"(import EnterpriseGuard from '@/components/guards/EnterpriseGuard'\n)",
         r"\1import { MoaviGpuHostButton } from '@/components/moavi/MoaviGpuHost' // MOAVI\n", "MoaviGpuHostButton }"),
        (r"(\n([ \t]*)\{tab === 'profiles' && <ProfilesToggle)",
         r"\n\2{currentTenant?.id === 'default' && <MoaviGpuHostButton />}{/* MOAVI: vGPU 호스트 준비 */}\1", "<MoaviGpuHostButton />"),
        (r"<Tooltip title=\{t\('settings'\)\}>\n\s*<IconButton size='small' aria-label=\{t\('settings'\)\} onClick=\{\(\) => setSettingsOpen\(true\)\}>\n\s*<i className='ri-settings-3-line' />\n\s*</IconButton>\n\s*</Tooltip>",
         "<Button size='small' variant='outlined' onClick={() => setSettingsOpen(true)} startIcon={<i className='ri-settings-3-line' />} sx={{ flexShrink: 0 }}>{t('settings')}{/* MOAVI: 글자 버튼 */}</Button>",
         "MOAVI: 글자 버튼"),
        (r"\n\s*\{tab === 'workloads' && report && <WorkloadFilters report=\{report\} value=\{workloadFilter\} onChange=\{setWorkloadFilter\} />\}(?=\n)",
         "", "MOAVI: 필터는 탭 아래 줄"),
        (r"(\n([ \t]*)\{error && <Alert severity='error'>\{tg\('loadError'\)\}: \{error\}</Alert>\}\n)",
         r"\1\2{tab === 'workloads' && report && ( /* MOAVI: 필터는 탭 아래 줄 */\n\2  <Box sx={{ '& > div': { flexWrap: { xs: 'wrap', md: 'nowrap' } } }}>\n\2    <WorkloadFilters report={report} value={workloadFilter} onChange={setWorkloadFilter} />\n\2  </Box>\n\2)}\n",
         "MOAVI: 필터는 탭 아래 줄"),
        # ④ 내용이 왼쪽 사이드바에 붙음 → 다른 화면처럼 좌우 여백
        (r"(<Box sx=\{\{ display: 'flex', flexDirection: 'column', gap: 2)( \}\} data-testid='gpu-page'>)",
         r"\1, px: 1.5 /* MOAVI: 좌우 여백 */\2", "MOAVI: 좌우 여백"),
    ])
    # ⑤ 부하 카드 6개가 색마다 다른 바탕(파랑·보라·초록 그러데이션)이라 다크 모드에서 들쭉날쭉 → 같은 카드 바탕, 색은 아이콘·값·그래프에만
    patch(FE / "src/app/(dashboard)/infrastructure/gpu/components/LoadKpis.tsx", [
        (r"background: `linear-gradient\(135deg, \$\{alpha\(color, 0\.08\)\} 0%, \$\{alpha\(theme\.palette\.background\.paper, 0\)\} 60%\)`,",
         "background: theme.palette.background.paper, // MOAVI: 카드 바탕 통일", "MOAVI: 카드 바탕 통일"),
    ])
    # ⑥ 표 묶음(워크로드·GPU 맵)도 카드와 같은 바탕 — 다크 모드에서 카드만 떠 보이지 않게
    patch(FE / "src/components/gpu/GpuInventoryPanel.tsx", [
        (r"(export function Section\(\{[^\n]*\n\s*return \(\n\s*<Box sx=\{\{ border: 1, borderColor: 'divider', borderRadius: 2, overflow: 'hidden')( \}\}>)",
         r"\1, bgcolor: 'background.paper' /* MOAVI: 카드 바탕 통일 */\2", "MOAVI: 카드 바탕 통일"),
    ])
    patch(FE / "src/app/(dashboard)/infrastructure/gpu/components/GpuTileMap.tsx", [
        (r"(data-testid='gpu-server'\n\s*sx=\{\{ border: 1, borderColor: 'divider', borderRadius: 2, overflow: 'hidden')( \}\})",
         r"\1, bgcolor: 'background.paper' /* MOAVI: 카드 바탕 통일 */\2", "MOAVI: 카드 바탕 통일"),
    ])
    # ⑦ 행 끝 작업 아이콘(옮기기 회색 · 해제 주황)이 색이 달라 들쭉날쭉 → 같은 기본 색 (해제는 누르면 확인 창이 따로 뜸)
    for _f in ("WorkloadsTab.tsx", "VgpuTab.tsx"):
        patch(FE / "src/app/(dashboard)/infrastructure/gpu/components" / _f, [
            (r"(<IconButton\n\s*size='small'\n\s*)color='warning'(\n)", r"\1data-moavi-icon='neutral'\2", "data-moavi-icon='neutral'"),
        ])
for lang, label in (("ko.json", "GPU 관리"), ("en.json", "GPU Management")):
    patch(FE / "src/messages" / lang, [
        (r'(\n(\s*)"topology": "[^"]*",\n)', rf'\1\2"gpu": "{label}",\n', '"gpu": "'),
    ])
patch(FE / "src/app/(dashboard)/infrastructure/inventory/tabs/ClusterTabs.tsx", [
    (r"sx=\{!hasFeature\(Features\.COMPLIANCE\) \? \{ display: 'none' \} : undefined\}",
     "sx={{ display: 'none' }} /* MOAVI: 컴플라이언스 제외 */", "MOAVI: 컴플라이언스 제외"),
])
patch(FE / "src/app/(dashboard)/infrastructure/inventory/tabs/NodeTabs.tsx", [
    (r"const complianceAvailable = hasFeature\(Features\.COMPLIANCE\)",
     "const complianceAvailable = false // MOAVI: 컴플라이언스 제외", "MOAVI: 컴플라이언스 제외"),
    # 노드 > 디스크 탭: MOAVI 디스크 수명·SMART (overlay lib/moavi/disks, components/moavi/MoaviDiskBits.tsx)
    #   마모도 칸 — Proxmox 가 수명을 모르는 SSD(N/A)도 MOAVI 값(관리자 규칙이면 '추정')으로, 상태 칸 앞 — 이상이 있으면 경고 아이콘
    (r"(import SmartDetail from '@/components/hardware/SmartDetail'\n)",
     r"\1import { MoaviDiskFlag, MoaviDiskLifeMark } from '@/components/moavi/MoaviDiskBits' // MOAVI: 디스크 수명·SMART" + "\n",
     "import { MoaviDiskFlag, MoaviDiskLifeMark }"),
    (r"const wearoutRaw = disk\.wearout\n",
     "const wearoutRaw = disk.moaviLife ?? disk.wearout // MOAVI: 남은 수명 (Proxmox 값 또는 MOAVI 규칙)\n",
     "disk.moaviLife ?? disk.wearout"),
    (r"([ \t]*)(<Typography variant=\"caption\">\{pct\}%</Typography>\n)",
     r"\1\2\1<MoaviDiskLifeMark disk={disk} />" + "\n",
     "<MoaviDiskLifeMark disk={disk} />"),
    (r"(\n([ \t]*)\{disk\.health \? \(\n)",
     r"\n\2<MoaviDiskFlag disk={disk} />\1",
     "<MoaviDiskFlag disk={disk} />"),
])
#   디스크 탭 데이터: Proxmox 디스크 목록 각 줄에 MOAVI 값(moaviLife·moaviAlarms 등)을 더함 — 최대 8초 기다리고 늦으면 그대로
patch(FE / "src/app/api/v1/connections/[id]/nodes/[node]/disks/route.ts", [
    (r"(\n([ \t]*)filesystem: disk\.filesystem,\n[ \t]*\}\)\) : \[\]\n)",
     r"\1\2// MOAVI: 디스크 수명·SMART (lib/moavi/disks/view.ts)" + "\n"
     r"\2result.disks = await (await import('@/lib/moavi/disks/view')).mergeMoaviDiskInfo(id, node, result.disks, (await import('@/lib/moavi/i18n')).requestIsEnglish(req)).catch(() => result.disks)" + "\n",
     "mergeMoaviDiskInfo(id, node"),
])

# 보고서: 영문 보고서 화면 → 한국형 보고서(overlay: operations/reports/page.tsx, lib/moavi/reports, api/v1/moavi/reports)
#   PDF 한글 글꼴(나눔)은 설치 스크립트가 weasyprint 컨테이너에 넣음

# 로그인 세션: '로그인 상태 유지' 연동, 보안 정책의 세션 시간 제한 적용 (overlay lib/moavi/auth/session.ts)
#   ① 로그인 화면이 체크박스 선택을 로그인 요청에 함께 보냄 (원래는 화면에만 있고 서버로 가지 않았음)
patch(FE / "src/views/Login.jsx", [
    (r"signIn\('credentials', \{ email, password, redirect: false, callbackUrl \}\)",
     "signIn('credentials', { email, password, remember: rememberMe ? '1' : '0', redirect: false, callbackUrl })",
     "signIn('credentials', { email, password, remember:"),
    (r"signIn\('ldap', \{ username, password, redirect: false, callbackUrl \}\)",
     "signIn('ldap', { username, password, remember: rememberMe ? '1' : '0', redirect: false, callbackUrl })",
     "signIn('ldap', { username, password, remember:"),
    (r"(signIn\('credentials', \{\n\s*email, password, totpCode: totpCode\.trim\(\),)",
     r"\1 remember: rememberMe ? '1' : '0',", "email, password, totpCode: totpCode.trim(), remember:"),
    (r"(signIn\('ldap', \{\n\s*username, password, totpCode: totpCode\.trim\(\),)",
     r"\1 remember: rememberMe ? '1' : '0',", "username, password, totpCode: totpCode.trim(), remember:"),
])
#   ② next-auth 응답의 로그인 쿠키: 유지하지 않으면 만료일을 빼 브라우저를 닫을 때 사라지게
patch(FE / "src/app/api/auth/[...nextauth]/route.ts", [
    (r'(import \{ getAuthOptions \} from "@/lib/auth/config"\n)',
     r'\1import { applyRememberChoice, readRememberChoice } from "@/lib/moavi/auth/session" // MOAVI\n',
     "readRememberChoice } from"),
    (r"  const opts = await getAuthOptions\(req\)\n  return NextAuth\(opts\)\(req as any, ctx as any\)\n",
     "  const opts = await getAuthOptions(req)\n"
     "  // MOAVI: '로그인 상태 유지'를 체크하지 않으면 로그인 쿠키를 브라우저 세션 쿠키로 (본문은 next-auth 가 읽기 전에)\n"
     "  const remember = await readRememberChoice(req)\n"
     "  return applyRememberChoice(req, await NextAuth(opts)(req as any, ctx as any), remember)\n",
     "applyRememberChoice(req, await NextAuth"),
])
#   ③ 세션 확인(jwt 콜백): 마지막 요청 후 보안 정책의 세션 시간 제한이 지났으면 만료 (원래는 저장만 되고 적용 안 됨)
#      거절 문구는 원래 목록의 'Session not valid: idle' 그대로 (조용히 로그인 화면으로)
patch(FE / "src/lib/auth/config.ts", [
    (r'(import \{ sessionDurations \} from "\./durations"\n)',
     r'\1import { isPastPolicyTimeout } from "@/lib/moavi/auth/session" // MOAVI: 보안 정책 세션 시간 제한\n',
     "import { isPastPolicyTimeout }"),
    (r"(        throw new Error\(`Session not valid: \$\{reason\}`\)\n      \}\n)",
     r"\1"
     "\n      // MOAVI: 설정 > 보안 정책의 세션 시간 제한(분) — 그동안 요청이 없었으면(창을 닫아 둔 경우 등) 만료\n"
     "      let moaviTimedOut = false\n"
     "      try {\n"
     "        moaviTimedOut = await isPastPolicyTimeout(ctx.session?.lastSeenAt, ctx.tenantId)\n"
     "      } catch {}\n"
     "      if (moaviTimedOut) throw new Error('Session not valid: idle')\n",
     "moaviTimedOut = await isPastPolicyTimeout"),
])
#   ④ 화면을 열어 둔 채 쓰지 않는 경우: 자동 로그아웃(1분 전 알림) — overlay components/moavi/MoaviIdleLogout.jsx
patch(FE / "src/components/layout/vertical/NavbarContent.jsx", [
    (r"(import MoaviAiFab from '@components/moavi/MoaviAiFab'[^\n]*\n)",
     r"\1import MoaviIdleLogout from '@components/moavi/MoaviIdleLogout' // MOAVI: 보안 정책 자동 로그아웃\n",
     "import MoaviIdleLogout"),
    (r"(\n([ \t]*)\{/\* AI Chat Drawer \*/\}\n)",
     r"\n\2{/* MOAVI: 보안 정책의 세션 시간 제한 동안 쓰지 않으면 자동 로그아웃 */}\n\2<MoaviIdleLogout />\n\1",
     "<MoaviIdleLogout />"),
])
# 경보 알림음: 화면 위 종 아이콘 옆 (overlay components/moavi/MoaviAlarm.jsx) — 종 메뉴와 같은 경보 목록(오케스트레이터 + BMC)
patch(FE / "src/components/layout/vertical/NavbarContent.jsx", [
    (r"(import MoaviAiFab from '@components/moavi/MoaviAiFab'[^\n]*\n)",
     r"\1import MoaviAlarm from '@components/moavi/MoaviAlarm' // MOAVI: 경보 알림음" + "\n",
     "import MoaviAlarm"),
    (r"(\n([ \t]*)\{/\* Notifications \*/\}\n)",
     r"\n\2{/* MOAVI: 경보 알림음 — 확인하지 않은 위험(설정 시 주의) 경보가 있으면 소리·탭 제목·브라우저 알림 */}" + "\n"
     r"\2<MoaviAlarm items={[...notifications, ...bmcNotifications]} />" + "\n" + r"\1",
     "<MoaviAlarm items="),
])
#   ⑤ 보안 정책 화면 안내 문구: 무엇이 적용되는지
for lang, helper in (
    ("ko.json", "이 시간 동안 사용하지 않으면 자동 로그아웃 (창을 닫아 둔 시간 포함) · 0 = 제한 없음"),
    ("en.json", "Signs out after this long without use (including while the window is closed) · 0 = no timeout"),
):
    patch(FE / "src/messages" / lang, [
        (r'"sessionTimeoutHelper": "[^"]*"', f'"sessionTimeoutHelper": "{helper}"', f'"sessionTimeoutHelper": "{helper}"'),
    ])

# >>> MOAVI 국가용 보안요구사항 1단계 (보안기능 확인서) — 공통 모듈 overlay lib/moavi/auth/national.ts
#   ① 비밀번호 조합(9자 이상·4종류 모두·아이디·반복·순서 금지)을 비밀번호를 정하는 모든 곳에 적용
#      (원래는 보안 정책의 검사 함수 validatePassword 를 아무 곳에서도 부르지 않아 '8자 이상'만 확인했음)
#   ② 직전 비밀번호 재사용 금지, 본인 변경 때 현재 비밀번호 확인
#   ③ 동시 접속 제한 적용 (원래는 '최대 동시 세션'이 저장만 됨) — 로그인하면 넘는 이전 세션 종료
#   ④ 접속 허용 IP — 로그인과 로그인 뒤 요청마다 확인
#   ⑤ 로그인 실패 이유를 알리지 않음 (계정 비활성·다른 인증 방식·LDAP 그룹 — 계정이 있다는 것이 드러났음)
#   ⑥ 로그인 잠금이 걸리면 관리자에게 메일, ⑦ 새 설치의 보안 정책은 국가용 기본값
NATIONAL_IMPORT = 'import { checkLoginIp, enforceConcurrentSessions, IP_DENIED_MESSAGE, requestIpAllowed } from "@/lib/moavi/auth/national" // MOAVI: 국가용 보안요구사항\n'
patch(FE / "src/lib/auth/config.ts", [
    (r'(import \{ isPastPolicyTimeout \} from "@/lib/moavi/auth/session"[^\n]*\n)', r"\1" + NATIONAL_IMPORT.replace("\\", "\\\\"),
     "import { checkLoginIp, enforceConcurrentSessions"),
    # ④ 아이디·비밀번호 로그인: 접속 허용 IP 가 아니면 비밀번호를 확인하기 전에 거절
    (r"(        const email = credentials\.email\.toLowerCase\(\)\.trim\(\)\n)",
     r"\1\n        // MOAVI: 접속 허용 IP (설정 > 보안 정책) — 목록에 없는 IP 는 비밀번호를 확인하기 전에 거절\n"
     r'        if (!(await checkLoginIp(req, email, "credentials"))) throw new Error(IP_DENIED_MESSAGE)' "\n",
     'checkLoginIp(req, email, "credentials")'),
    # ⑤ 실패 이유를 알리지 않음
    (r'(await logFailure\("Account disabled", user\.password \? "account" : "ip"\)\n\s*)throw new Error\("Account disabled"\)',
     r'\1throw new Error("Invalid credentials") // MOAVI: 실패 이유(비활성 계정)를 알리지 않음',
     "실패 이유(비활성 계정)를 알리지 않음"),
    (r'throw new Error\("This account uses another authentication method"\)',
     'throw new Error("Invalid credentials") // MOAVI: 실패 이유(다른 인증 방식)를 알리지 않음',
     "실패 이유(다른 인증 방식)를 알리지 않음"),
    # ④ LDAP 로그인
    (r'(          throw new Error\("LDAP authentication is not configured"\)\n        \}\n)',
     r"\1\n        // MOAVI: 접속 허용 IP (설정 > 보안 정책)\n"
     r'        if (!(await checkLoginIp(req, credentials.username, "ldap"))) throw new Error(IP_DENIED_MESSAGE)' "\n",
     'checkLoginIp(req, credentials.username, "ldap")'),
    (r'throw new Error\("Access denied: your LDAP account is not in an authorized group"\)',
     'throw new Error("Invalid LDAP credentials") // MOAVI: 실패 이유(LDAP 그룹)를 알리지 않음 — 원인은 감사 기록에',
     "실패 이유(LDAP 그룹)를 알리지 않음"),
    (r'(          if \(!user\.enabled\) \{\n            )throw new Error\("Account disabled"\)(\n          \}\n\n          // The directory now owns)',
     r'\1throw new Error("Invalid LDAP credentials") // MOAVI: 실패 이유(비활성 계정)를 알리지 않음\2',
     'throw new Error("Invalid LDAP credentials") // MOAVI: 실패 이유(비활성 계정)'),
    # ③ 동시 접속 제한: 새 세션을 만든 직후 이전 세션 정리 (로그인 경로는 예외를 밖으로 내면 안 됨)
    (r"(\n          token\.authAt = Date\.now\(\)\n)",
     r"\1          // MOAVI: 동시 접속 제한 — 보안 정책의 최대 동시 세션을 넘으면 이전 세션부터 종료 (감사 기록)\n"
     r"          try {\n"
     r"            if (token.sid) await enforceConcurrentSessions(user.id, token.sid)\n"
     r"          } catch (e: any) {\n"
     r"            console.warn('[moavi-session] concurrent session limit failed:', e?.message ?? e)\n"
     r"          }\n",
     "await enforceConcurrentSessions(user.id, token.sid)"),
    # ④ 로그인 뒤 요청마다: 허용되지 않은 IP 에서 같은 세션을 쓰면 거절 (조용히 로그인 화면으로)
    (r"(      if \(moaviTimedOut\) throw new Error\('Session not valid: idle'\)\n)",
     r"\1\n      // MOAVI: 접속 허용 IP — 로그인 뒤 다른 IP 에서 같은 세션을 쓰면 거절\n"
     r"      let moaviIpDenied = false\n"
     r"      try {\n"
     r"        moaviIpDenied = !(await requestIpAllowed())\n"
     r"      } catch {}\n"
     r"      if (moaviIpDenied) throw new Error('Session not valid: ip')\n",
     "moaviIpDenied = !(await requestIpAllowed())"),
    (r"(\n  'Session not valid: idle',\n)", r"\1  'Session not valid: ip', // MOAVI: 접속 허용 IP\n", "'Session not valid: ip', // MOAVI"),
])
# ④ SSO(OIDC) 로그인
patch(FE / "src/lib/auth/config.ts", [
    (r"(    async signIn\(\{ user, account, profile \}\) \{\n)",
     r"\1      // MOAVI: 접속 허용 IP (설정 > 보안 정책) — SSO 로그인도 같은 목록\n"
     r"      try {\n"
     r"        const { headers } = await import('next/headers')\n"
     r"        if (!(await checkLoginIp(await headers(), (user as any)?.email || '', account?.provider || 'oidc'))) return false\n"
     r"      } catch {}\n",
     "checkLoginIp(await headers()"),
])

# ① 비밀번호를 정하는 곳: 첫 관리자(설치), 사용자 추가, 사용자 수정·본인 변경
NEWPW = 'import { newPasswordError } from "@/lib/moavi/auth/national" // MOAVI: 국가용 비밀번호 규칙\n'
patch(FE / "src/app/api/v1/auth/setup/route.ts", [
    (r'(import \{ hashPassword \} from "@/lib/auth/password"\n)',
     r'\1import { applyNationalDefaults, newPasswordError } from "@/lib/moavi/auth/national" // MOAVI: 국가용 보안요구사항' "\n",
     "import { applyNationalDefaults, newPasswordError }"),
    (r'    // Valider le mot de passe \(min 8 caractères\)\n    if \(password\.length < 8\) \{\n      return NextResponse\.json\(\n        \{ error: "Password must be at least 8 characters" \},\n        \{ status: 400 \}\n      \)\n    \}\n',
     "    // MOAVI: 국가용 비밀번호 규칙 (9자 이상, 영문 대·소문자·숫자·특수문자 모두, 아이디·반복·순서 금지)\n"
     "    const moaviPwError = await newPasswordError({ password: String(password), identifiers: [email], en: requestIsEnglish(req) })\n"
     "    if (moaviPwError) {\n"
     "      return NextResponse.json({ error: moaviPwError }, { status: 400 })\n"
     "    }\n",
     "const moaviPwError = await newPasswordError({ password: String(password), identifiers: [email]"),
    (r'(import \{ applyNationalDefaults, newPasswordError \}[^\n]*\n)',
     r'\1import { requestIsEnglish } from "@/lib/moavi/i18n"' "\n",
     'import { requestIsEnglish } from "@/lib/moavi/i18n"'),
    # ⑦ 새 설치: 보안 정책을 국가용 기본값으로 (첫 관리자를 만든 뒤 한 번)
    (r'(      \{ isolationLevel: "Serializable" \}\n    \)\n)',
     r"\1\n    // MOAVI: 새 설치의 보안 정책은 국가용 기본값 (비밀번호 9자·4종류, 세션 10분·1개, 로그인 5회 실패 시 잠금)\n"
     r"    try {\n"
     r"      await applyNationalDefaults()\n"
     r"    } catch (e: any) {\n"
     r"      console.warn('[moavi-setup] national security defaults not applied:', e?.message ?? e)\n"
     r"    }\n",
     "await applyNationalDefaults()"),
])
patch(FE / "src/app/api/v1/users/route.ts", [
    (r'(import \{ hashPassword \} from "@/lib/auth/password"\n)', r"\1" + NEWPW + 'import { requestIsEnglish } from "@/lib/moavi/i18n"\n',
     "import { newPasswordError }"),
    (r'    // Valider le mot de passe\n    if \(password\.length < 8\) \{\n      return NextResponse\.json\(\n        \{ error: "Password must be at least 8 characters" \},\n        \{ status: 400 \}\n      \)\n    \}\n',
     "    // MOAVI: 국가용 비밀번호 규칙\n"
     "    const moaviPwError = await newPasswordError({ password: String(password), identifiers: [email], en: requestIsEnglish(req) })\n"
     "    if (moaviPwError) {\n"
     "      return NextResponse.json({ error: moaviPwError }, { status: 400 })\n"
     "    }\n",
     "const moaviPwError = await newPasswordError({ password: String(password), identifiers: [email]"),
])
patch(FE / "src/app/api/v1/users/[id]/route.ts", [
    (r'(import \{ hashPassword \} from "@/lib/auth/password"\n)',
     r'\1import { newPasswordError, rememberCurrentPassword, verifyCurrentPassword } from "@/lib/moavi/auth/national" // MOAVI: 국가용 비밀번호 규칙' "\n"
     r'import { requestIsEnglish } from "@/lib/moavi/i18n"' "\n",
     "import { newPasswordError, rememberCurrentPassword"),
    # 본인 변경의 '현재 비밀번호'는 관리자 항목이 아님
    (r'const selfServiceFields = new Set\(\["name", "password"\]\)',
     'const selfServiceFields = new Set(["name", "password", "currentPassword"]) // MOAVI: 현재 비밀번호 확인',
     '"currentPassword"]) // MOAVI'),
    (r'    if \(password\) \{\n      if \(password\.length < 8\) \{\n        return NextResponse\.json\(\n          \{ error: "Password must be at least 8 characters" \},\n          \{ status: 400 \}\n        \)\n      \}\n      data\.password = await hashPassword\(password\)\n',
     "    if (password) {\n"
     "      const moaviEn = requestIsEnglish(req)\n"
     "      // MOAVI: 본인 비밀번호 변경은 현재 비밀번호를 확인\n"
     "      if (isSelf && !(await verifyCurrentPassword(id, body.currentPassword))) {\n"
     "        return NextResponse.json(\n"
     "          { error: moaviEn ? \"The current password is incorrect\" : \"현재 비밀번호가 맞지 않습니다\", code: \"E_CURRENT_PASSWORD\" },\n"
     "          { status: 400 }\n"
     "        )\n"
     "      }\n"
     "      // MOAVI: 국가용 비밀번호 규칙 + 지금·최근 비밀번호 재사용 금지\n"
     "      const moaviPwError = await newPasswordError({ password: String(password), identifiers: [], userId: id, en: moaviEn })\n"
     "      if (moaviPwError) {\n"
     "        return NextResponse.json({ error: moaviPwError }, { status: 400 })\n"
     "      }\n"
     "      await rememberCurrentPassword(id)\n"
     "      data.password = await hashPassword(password)\n",
     "await rememberCurrentPassword(id)"),
])

# 화면: 미리 걸러 내는 길이 8 → 9 (자세한 규칙은 서버가 문구로 알려 줌), 본인 변경에 '현재 비밀번호' 칸
patch(FE / "src/app/(blank-layout-pages)/setup/page.tsx", [
    (r"if \(password\.length < 8\) \{", "if (password.length < 9) { // MOAVI: 국가용 9자", "password.length < 9) { // MOAVI"),
])
patch(FE / "src/app/(dashboard)/security/users/page.jsx", [
    (r"if \(password && password\.length < 8\) \{", "if (password && password.length < 9) { // MOAVI: 국가용 9자", "password.length < 9) { // MOAVI"),
])
patch(FE / "src/app/(dashboard)/profile/page.jsx", [
    (r"(  const \[newPassword, setNewPassword\] = useState\(''\)\n)",
     r"  const [currentPassword, setCurrentPassword] = useState('') // MOAVI: 현재 비밀번호 확인\n\1",
     "const [currentPassword, setCurrentPassword]"),
    (r"if \(newPassword\.length < 8\) \{", "if (newPassword.length < 9) { // MOAVI: 국가용 9자", "newPassword.length < 9) { // MOAVI"),
    (r"body: JSON\.stringify\(\{ password: newPassword \}\)",
     "body: JSON.stringify({ password: newPassword, currentPassword })", "currentPassword })"),
    (r"(\n(\s*)<TextField\n\s*fullWidth\n\s*label=\{t\('profilePage\.newPassword'\)\})",
     r"\n\2<TextField\n\2  fullWidth\n\2  label={t('profilePage.currentPassword')}\n\2  type='password'\n"
     r"\2  autoComplete='current-password'\n\2  value={currentPassword}\n\2  onChange={e => setCurrentPassword(e.target.value)}\n"
     r"\2  size='small'\n\2/>\1",
     "label={t('profilePage.currentPassword')}"),
    (r"disabled=\{savingPassword \|\| !newPassword \|\| !confirmPassword\}",
     "disabled={savingPassword || !currentPassword || !newPassword || !confirmPassword}", "|| !currentPassword ||"),
])
for lang, cur, minc, minlen in (
    ("ko.json", "현재 비밀번호", "9자 이상, 영문 대·소문자·숫자·특수문자 모두 포함", "비밀번호는 9자 이상이어야 합니다"),
    ("en.json", "Current password", "9+ characters with upper case, lower case, digits and symbols", "Password must be at least 9 characters"),
):
    patch(FE / "src/messages" / lang, [
        (r'("profilePage": \{\n)', r'\1    "currentPassword": "' + cur + '",\n', '"currentPassword": "' + cur + '"'),
    ])
    sub_file(FE / "src/messages" / lang, r'"minChars": "[^"]*"', f'"minChars": "{minc}"')
    sub_file(FE / "src/messages" / lang, r'"passwordMinLength": "[^"]*8[^"]*"', f'"passwordMinLength": "{minlen}"')

# ⑥ 로그인 잠금이 걸리면 관리자에게 메일 (감사 기록을 남긴 뒤, 기다리지 않음)
patch(FE / "src/lib/audit/index.ts", [
    (r"(\n  // Syslog / SIEM fan-out \(#184\), fire-and-forget)",
     "\n  // MOAVI: 로그인 잠금 → 관리자에게 메일 (설정 > 알림의 받는 사람, 국가용 보안요구사항 '인증 실패 통보')\n"
     "  if (entry.action === \"login_locked\") {\n"
     "    void import(\"@/lib/moavi/auth/national\")\n"
     "      .then(m => m.notifyLoginLocked({ ...entry, ipAddress: ipAddress || null, details }))\n"
     "      .catch(() => {})\n"
     "  }\n\\1",
     "m.notifyLoginLocked("),
])
# 보안 정책 화면 안내: 동시 세션이 이제 실제로 적용됨
for lang, helper in (
    ("ko.json", "넘으면 새로 로그인할 때 이전 세션부터 종료 · 0 = 무제한"),
    ("en.json", "Signing in beyond this ends the oldest sessions · 0 = unlimited"),
):
    patch(FE / "src/messages" / lang, [
        (r'"maxConcurrentHelper": "[^"]*"', f'"maxConcurrentHelper": "{helper}"', f'"maxConcurrentHelper": "{helper}"'),
    ])
# 원래 시험: 실패 이유를 알리던 문구 → 같은 실패 문구 (MOAVI ⑤)
patch(FE / "src/lib/auth/config.messages.test.ts", [
    (r'(  it\("refuses a disabled account", async \(\) => \{\n.*?rejects\.toThrow\(\n\s*)/\^Account disabled\$/',
     r"\1/^Invalid credentials$/, // MOAVI: 실패 이유를 알리지 않음", "/^Invalid credentials$/, // MOAVI"),
    (r"/\^This account uses another authentication method\$/",
     "/^Invalid credentials$/, // MOAVI: 다른 인증 방식도 같은 문구", "다른 인증 방식도 같은 문구"),
    (r'(enabled: false \}\)\n    await expect\(authorizeOf\("ldap"\)\(\{ username: "jdoe", password: "x" \}, REQ\)\)\.rejects\.toThrow\()/\^Account disabled\$/\)',
     r"\1/^Invalid LDAP credentials$/) // MOAVI: 실패 이유를 알리지 않음", "/^Invalid LDAP credentials$/) // MOAVI"),
], flags=re.S)
patch(FE / "src/lib/auth/config.lockout.test.ts", [
    (r'rejects\.toThrow\(/not in an authorized group/\)',
     'rejects.toThrow(/^Invalid LDAP credentials$/) // MOAVI: 실패 이유(LDAP 그룹)를 알리지 않음', "실패 이유(LDAP 그룹)를 알리지 않음"),
])
patch(FE / "src/lib/auth/config.logger.test.ts", [
    (r"(    'Session not valid: idle',\n)", r"\1    'Session not valid: ip', // MOAVI: 접속 허용 IP\n", "'Session not valid: ip', // MOAVI"),
])
# 원래 경로 시험: 국가용 비밀번호 규칙(DB 이력 포함)은 가짜로 — 규칙 자체는 overlay lib/moavi/auth/national.test.ts 에서 시험
NATIONAL_MOCK = (
    '// MOAVI: 국가용 비밀번호 규칙은 lib/moavi/auth/national.test.ts 에서 시험 — 여기서는 9자 미만만 거절\n'
    'vi.mock("@/lib/moavi/auth/national", () => ({\n'
    '  newPasswordError: async ({ password }: any) => (String(password).length < 9 ? "비밀번호 규칙: 9자 이상" : null),\n'
    '  rememberCurrentPassword: async () => {},\n'
    '  verifyCurrentPassword: async () => true,\n'
    '  applyNationalDefaults: async () => {},\n'
    '}))\n'
)
for _t in ("src/app/api/v1/auth/setup/route.test.ts", "src/app/api/v1/users/route.test.ts",
           "src/app/api/v1/users/[id]/__tests__/emergency-access.test.ts", "src/app/api/v1/users/[id]/__tests__/route-messages.test.ts",
           "src/app/api/v1/users/[id]/__tests__/sessions-revoke.test.ts", "src/app/api/v1/users/[id]/__tests__/shared-account-guard.test.ts"):
    patch(FE / _t, [
        (r"""(vi\.mock\(["']@/lib/auth/password["'][^\n]*\n)""", lambda m: m.group(1) + NATIONAL_MOCK, 'vi.mock("@/lib/moavi/auth/national"'),
    ])
patch(FE / "src/app/api/v1/users/[id]/__tests__/route-messages.test.ts", [
    (r"""it\('400 "Password must be at least 8 characters"', async \(\) => \{\n(\s*)await expectError\(await call\('u2', \{ password: 'short' \}\), 400, 'Password must be at least 8 characters'\)""",
     r"""it('400 국가용 비밀번호 규칙 (MOAVI)', async () => {\n\1await expectError(await call('u2', { password: 'short' }), 400, '비밀번호 규칙: 9자 이상')""",
     "400 국가용 비밀번호 규칙 (MOAVI)"),
])
patch(FE / "src/app/api/v1/users/route.test.ts", [
    (r"""it\("POST 400 'Password must be at least 8 characters'", async \(\) => \{\n(\s*)await expectError\(await createUser\(\{ password: "short" \}\), 400, "Password must be at least 8 characters"\)""",
     r"""it("POST 400 국가용 비밀번호 규칙 (MOAVI)", async () => {\n\1await expectError(await createUser({ password: "short" }), 400, "비밀번호 규칙: 9자 이상")""",
     "POST 400 국가용 비밀번호 규칙 (MOAVI)"),
])
# <<< MOAVI 국가용 보안요구사항 1단계

# 사이드바 메뉴 숨김: Ctrl+Alt+Shift+M → 관리 키 → 메뉴별 표시/숨김 (모든 사용자에게 적용)
#   overlay components/moavi/MoaviMenuVisibility.jsx (창·목록), app/api/v1/moavi/menu-visibility (저장·관리 키 확인)
patch(FE / "src/components/layout/vertical/NavbarContent.jsx", [
    (r"(import MoaviIdleLogout from '@components/moavi/MoaviIdleLogout'[^\n]*\n)",
     r"\1import MoaviMenuVisibility from '@components/moavi/MoaviMenuVisibility' // MOAVI: 사이드바 메뉴 숨김 (단축키)\n",
     "import MoaviMenuVisibility"),
    (r"(\n([ \t]*)<MoaviIdleLogout />\n)",
     r"\1\2<MoaviMenuVisibility />\n",
     "<MoaviMenuVisibility />"),
])
patch(FE / "src/components/layout/vertical/VerticalMenu.jsx", [
    (r"(import \{ menuData \} from '@menu/menuData'\n)",
     r"\1import { filterHiddenMenus, useMoaviHiddenMenus } from '@components/moavi/MoaviMenuVisibility' // MOAVI: 숨긴 메뉴\n",
     "import { filterHiddenMenus, useMoaviHiddenMenus }"),
    (r"(\n([ \t]*)const t = useTranslations\(\)\n)",
     r"\1\2const moaviHiddenMenus = useMoaviHiddenMenus()\n",
     "const moaviHiddenMenus = useMoaviHiddenMenus()"),
    (r"<GenerateVerticalMenu menuData=\{menuData\(t\)\} />",
     "<GenerateVerticalMenu menuData={filterHiddenMenus(menuData(t), moaviHiddenMenus)} />",
     "filterHiddenMenus(menuData(t), moaviHiddenMenus)"),
])

# AI 정기 점검: MCP 연동에 등록한 외부 시스템(벤더 무관)을 AI 가 주기적으로 점검 → 운영 현황 보고서
#   화면은 설정 > MCP 연동 안 (overlay components/moavi/McpAiChecks.tsx), 실행·스케줄은 MOAVI 엔진(engine/)
#   ※ 이전 버전이 알림 화면에 넣었던 'AI 점검' 탭은 되돌림 (이미 적용된 저장소용) + 그 화면 파일 삭제
alerts_page = FE / "src/app/(dashboard)/operations/alerts/page.tsx"
if alerts_page.exists():
    sub_file(alerts_page, r"import MoaviAiCheckPanel, \{ MoaviAiCheckTabLabel \} from '@components/moavi/MoaviAiCheckPanel'[^\n]*\n", "")
    sub_file(alerts_page, r"\n[ \t]*<Tab label=\{<MoaviAiCheckTabLabel />\} />", "")
    sub_file(alerts_page, r"\n[ \t]*\{tab === 2 && <MoaviAiCheckPanel />\}", "")
for old_panel in (FE / "src/components/moavi/MoaviAiCheckPanel.tsx", KIT / "overlay/src/components/moavi/MoaviAiCheckPanel.tsx"):
    if old_panel.exists():
        old_panel.unlink()
        changed.append(str(old_panel.relative_to(ROOT)) + " (삭제)")
#   AI 정기 점검 실행부(lib/moavi/ai/checks)는 엔진(engine/)으로 옮김 — 서버 시작 때 프론트에서 돌리지 않음
#   (예전 패치가 넣은 instrumentation-node.ts 의 import·시작 블록은 저장소에서 직접 지웠고, 여기서 다시 넣지 않음)

# 하드웨어(BMC) 감시·알림: 등록한 BMC 를 주기적으로 확인 → 이상 시 대시보드 알림·메일, 복구 시 해제 (overlay lib/moavi/bmc/monitor.ts)
#   화면은 설정 > 하드웨어(BMC) 아래 카드 (overlay components/moavi/BmcMonitorCard.tsx), 메일은 설정 > 알림 의 SMTP (lib/moavi/mail/smtp.ts)
#   기준 줄: upstream 의 catalogStore import·'catalog refresher failed' 줄 (예전 AI 점검 줄 기준에서 바꿈)
patch(FE / "src/instrumentation-node.ts", [
    (r"(import \{ isCatalogAutoUpdateEnabled \} from '@/lib/templates/catalogStore'\n)",
     r"\1import { startMoaviBmcMonitor } from '@/lib/moavi/bmc/monitor' // MOAVI: 하드웨어(BMC) 감시\n",
     "import { startMoaviBmcMonitor }"),
    (r"(console\.error\('\[startup\] catalog refresher failed to start \(non-fatal\):', err\)\n  \}\n)",
     r"\1\n  try {\n    // MOAVI: 하드웨어(BMC) 감시 — 설정한 주기마다 BMC 를 확인해 이상 시 대시보드 알림·메일\n    startMoaviBmcMonitor()\n  } catch (err) {\n    console.error('[startup] MOAVI BMC monitor failed to start (non-fatal):', err)\n  }\n",
     "startMoaviBmcMonitor()"),
])
#   대시보드 알림 목록·알림 수에 BMC 이상 항목을 합침 (출처 'BMC', provider 테넌트)
#   노드와 연결되지 않은 BMC 는 제한 없는 사용자(rbacScope === null)에게만 — 하드웨어 위젯과 같은 범위
patch(FE / "src/app/api/v1/dashboard/route.ts", [
    (r"(import \{ getSetting \} from \"@/lib/db/settings\"\n)",
     r'\1import { moaviBmcDashboardAlerts } from "@/lib/moavi/bmc/monitor" // MOAVI: 하드웨어(BMC) 감시' + "\n"
     r'import { requestIsEnglish } from "@/lib/moavi/i18n"' + "\n",
     "import { moaviBmcDashboardAlerts }"),
    (r"\n([ \t]*)const severityOrder: Record<string, number> = \{ crit: 0, warn: 1, info: 2 \}\n",
     r"\n\1// MOAVI: 하드웨어(BMC) 감시의 현재 이상 항목 (provider 테넌트)\n"
     r"\1if (tenantId === 'default') {\n"
     r"\1  alerts.push(...(await moaviBmcDashboardAlerts(requestIsEnglish(req), rbacScope === null).catch(() => [])))\n"
     r"\1}\n\n"
     r"\1const severityOrder: Record<string, number> = { crit: 0, warn: 1, info: 2 }\n",
     "moaviBmcDashboardAlerts(requestIsEnglish(req)"),
])

#   대시보드 알림 목록·경보 숫자에 VM 상태 감시 경보도 (예기치 않은 종료·응답 없음·의심·재시작 — overlay lib/moavi/vmhealth/dashboard.ts)
#   권한 필터를 거친 화면용 목록(filteredAlerts)에만 더함 — 원래 제품의 경보 DB 동기화에는 넣지 않음 (경보 화면은 MOAVI 쪽에서 이미 합침)
patch(FE / "src/app/api/v1/dashboard/route.ts", [
    (r'(import \{ moaviBmcDashboardAlerts \} from "@/lib/moavi/bmc/monitor"[^\n]*\n)',
     r'\1import { moaviVmDashboardAlerts } from "@/lib/moavi/vmhealth/dashboard" // MOAVI: VM 상태 감시' + "\n",
     "import { moaviVmDashboardAlerts }"),
    (r"(\n([ \t]*)const filteredAlerts = mergeAndFilterDashboardAlerts\(\{\n[\s\S]*?\n\2\}\)\n)",
     r"\1\2// MOAVI: VM 상태 감시 경보 — 알림 목록·경보 숫자 위젯에도 (그 VM 조회 권한, 삭제·음소거 제외)" + "\n"
     r"\2if (tenantId === 'default') {" + "\n"
     r"\2  filteredAlerts.push(...(await moaviVmDashboardAlerts(userId, tenantId, requestIsEnglish(req)).catch(() => [])))" + "\n"
     r"\2  filteredAlerts.sort((a: any, b: any) => ((({ crit: 0, warn: 1, info: 2 }) as any)[a.severity] ?? 2) - ((({ crit: 0, warn: 1, info: 2 }) as any)[b.severity] ?? 2))" + "\n"
     r"\2}" + "\n",
     "moaviVmDashboardAlerts(userId"),
])

#   상단 알림(종)에도 BMC 이상 항목 — 목록·숫자·위험/주의 집계 (overlay hooks/useMoaviBmcAlerts.ts, components/moavi/MoaviBmcNotifItem.jsx,
#   api/v1/moavi/hardware/alerts). 백엔드 알림이 아니므로 확인·삭제 버튼 없이, 누르면 노드(또는 설정 > 하드웨어(BMC))로 이동
patch(FE / "src/components/layout/vertical/NavbarContent.jsx", [
    (r"(import \{ useActiveAlerts, useVersionCheck[^\n]*\n)",
     r"\1import { useMoaviBmcAlerts } from '@/hooks/useMoaviBmcAlerts' // MOAVI: 하드웨어(BMC) 감시" + "\n"
     r"import MoaviBmcNotifItem, { moaviBmcNotifications } from '@components/moavi/MoaviBmcNotifItem' // MOAVI" + "\n",
     "import { useMoaviBmcAlerts }"),
    (r"(\n([ \t]*)const \{ data: alertsResponse, mutate: \w+ \} = useActiveAlerts\([^\n]*\n)",  # v1.4.12: mutateAlerts → mutateAlertRows
     r"\1\2// MOAVI: 하드웨어(BMC) 감시 이상 항목 (provider 테넌트)" + "\n"
     r"\2const { data: moaviBmcResp } = useMoaviBmcAlerts(isProviderTenant && canViewAlerts)" + "\n",
     "useMoaviBmcAlerts(isProviderTenant"),
    # v1.5.1~ 주석이 '(reports + update + …)'
    (r"\n([ \t]*)(// Combined notifications \((?:reports \+ )?update \+ node limit \+ license \+ DRS \+ alerts\))\n",
     r"\n\1// MOAVI: 하드웨어(BMC) 감시" + "\n"
     r"\1const bmcNotifications = moaviBmcNotifications(moaviBmcResp)" + "\n\n"
     r"\1\2" + "\n",
     "const bmcNotifications = moaviBmcNotifications"),
    (r"\n([ \t]*)\.\.\.drsNotifications,\n([ \t]*)\.\.\.notifications\n",
     r"\n\1...drsNotifications,\n\1...bmcNotifications, // MOAVI\n\2...notifications\n",
     "...bmcNotifications, // MOAVI"),
    (r"(const totalNotifCount = notifCount \+[^\n]*\+ drsCount)\n",
     r"\1 + bmcNotifications.length // MOAVI: BMC" + "\n",
     "+ drsCount + bmcNotifications.length"),
    (r"(\n\s*crit: notifStats\.crit \+[^\n]*?)(,\n)",
     r"\1 + bmcNotifications.filter(b => b.severity === 'crit').length\2",
     "+ bmcNotifications.filter(b => b.severity === 'crit')"),
    (r"(\n\s*warn: notifStats\.warn \+[^\n]*?)(,\n)",
     r"\1 + bmcNotifications.filter(b => b.severity === 'warn').length\2",
     "+ bmcNotifications.filter(b => b.severity === 'warn')"),
    (r"\n([ \t]*)const \{ icon, color \} = getAlertIcon\(notif\)\n",
     r"\n\1// MOAVI: 하드웨어(BMC) 감시 항목" + "\n"
     r"\1if (notif.isMoaviBmc) {" + "\n"
     r"\1  return <MoaviBmcNotifItem key={notif.id} notif={notif} timeAgo={timeAgo} onOpen={href => { setNotifAnchor(null); router.push(href) }} />" + "\n"
     r"\1}" + "\n\n"
     r"\1const { icon, color } = getAlertIcon(notif)" + "\n",
     "if (notif.isMoaviBmc)"),
])

#   하드웨어(BMC) 알림 메일 설정은 설정 > 알림 안의 구역으로 (SMTP·기본 받는 사람과 한 곳) — overlay components/moavi/MoaviBmcMailSettings.tsx
#   '알림 종류' 카드 다음, '필터' 카드 앞. 관리자·provider 테넌트가 아니면 구역이 그려지지 않음
patch(FE / "src/components/settings/NotificationsTab.jsx", [
    (r"(import NumericTextField from '@/components/ui/NumericTextField'\n)",
     r"\1import MoaviBmcMailSettings from '@/components/moavi/MoaviBmcMailSettings' // MOAVI: 하드웨어(BMC) 알림 메일" + "\n",
     "import MoaviBmcMailSettings"),
    (r"\n([ \t]*)\{/\* Section Filtres \*/\}\n",
     r"\n\1{/* MOAVI: 하드웨어(BMC) 알림 메일 — 위의 SMTP·기본 받는 사람을 사용 */}" + "\n"
     r"\1<MoaviBmcMailSettings />" + "\n\n"
     r"\1{/* Section Filtres */}" + "\n",
     "<MoaviBmcMailSettings"),
])

#   인벤토리 노드 요약에 '하드웨어 상태 (BMC)' — VMware 호스트 요약처럼 상태·한 줄 요약, 이상이면 무엇이 이상인지(원인·BMC 이벤트 로그)
#   시스템 정보 칸의 '가동 시간' 다음 (overlay components/moavi/MoaviNodeHardware.jsx, api/v1/moavi/hardware/node)
patch(FE / "src/app/(dashboard)/infrastructure/inventory/components/InventorySummary.tsx", [
    (r"(import UsageBar from './UsageBar'\n)",
     r"\1import MoaviNodeHardware from '@/components/moavi/MoaviNodeHardware' // MOAVI: 노드 하드웨어 상태 (BMC)" + "\n",
     "import MoaviNodeHardware"),
    (r"(\{formatUptime\(hostInfo\.uptime\)\}</Typography>\n[ \t]*</Box>\n[ \t]*</Box>\n[ \t]*\) : null\}\n)([ \t]*)(</Stack>)",
     r"\1\2  {/* MOAVI: 하드웨어 상태 (BMC) — 연결된 BMC 가 있을 때 */}" + "\n"
     r"\2  {connId && nodeName ? <MoaviNodeHardware connId={connId} nodeName={nodeName} iconColor={primaryColor} /> : null}" + "\n"
     r"\2\3",
     "<MoaviNodeHardware connId"),
])
# v1.5.1~ InventorySummary 가 connId·nodeName 을 받지 않음 (구독 블록이 다른 곳으로 옮겨감) → 하드웨어 상태 표시용으로 다시 넘김
_isum = fe_path(FE / "src/app/(dashboard)/infrastructure/inventory/components/InventorySummary.tsx")
if _isum.exists() and not re.search(r"\n  connId\?: string\n", _isum.read_text(encoding="utf-8")):
    patch(_isum, [
        (r"\n  nodeVms,\n\}: \{\n",
         "\n  nodeVms,\n  connId, // MOAVI: 하드웨어 상태 (BMC)\n  nodeName, // MOAVI\n}: {\n  connId?: string // MOAVI\n  nodeName?: string // MOAVI\n",
         "connId, // MOAVI: 하드웨어 상태"),
    ])
    patch(FE / "src/app/(dashboard)/infrastructure/inventory/InventoryDetails.tsx", [
        (r"(\n([ \t]*)nodeVms=\{selection\?\.type === 'node' \? data\.vmsData : undefined\}\n)",
         r"\1\2connId={selection?.type === 'node' ? parseNodeId(selection.id).connId : undefined} /* MOAVI: 하드웨어 상태 (BMC) */" + "\n"
         r"\2nodeName={selection?.type === 'node' ? parseNodeId(selection.id).node : undefined}" + "\n",
         "undefined} /* MOAVI: 하드웨어 상태 (BMC) */"),
    ])

#   인벤토리 트리: 노드 이름 옆에 하드웨어(BMC) 이상 아이콘 (이상일 때만, 주의 주황·위험 빨강, 마우스를 올리면 내용)
#   overlay components/moavi/MoaviHwBadge.jsx — 상단 알림과 같은 데이터. 클러스터·단독 노드·테넌트 트리의 노드 항목 모두
_tree = FE / "src/app/(dashboard)/infrastructure/inventory/InventoryTree.tsx"
patch(_tree, [
    (r"(import \{ StatusIcon, NodeIcon, ClusterIcon, getVmIcon \} from './components/TreeIcons'\n)",
     r"\1import MoaviHwBadge from '@/components/moavi/MoaviHwBadge' // MOAVI: 노드 하드웨어(BMC) 이상 표시" + "\n",
     "import MoaviHwBadge"),
])
sub_file(_tree,
         r"(<NodeIcon status=\{n\.status\} maintenance=\{n\.maintenance\} size=\{16\} />\n([ \t]*)<span style=\{\{ fontSize: 13 \}\}>\{(?:clu\.name|n\.node)\}</span>\n)(?![ \t]*<MoaviHwBadge)",
         r"\1\2<MoaviHwBadge connId={clu.connId} node={n.node} />" + "\n")
if "<MoaviHwBadge connId" not in _tree.read_text(encoding="utf-8"):
    print("::warning::InventoryTree.tsx: 노드 하드웨어 이상 표시(MoaviHwBadge)를 넣을 자리를 찾지 못함")

#   노드 상태가 보이는 곳 어디서나 하드웨어(BMC) 이상 표시 — 노드 아이콘(NodeIcon) 오른쪽 위 느낌표 (overlay components/moavi/MoaviHwDot.jsx)
#   NodeIcon 에 hwNode·hwConn 을 받게 하고, 노드 이름·연결을 아는 곳에서 넘김. 노드 아이콘을 쓰지 않는 대시보드 위젯은 이름 옆 아이콘(MoaviHwBadge)
_icons = FE / "src/app/(dashboard)/infrastructure/inventory/components/TreeIcons.tsx"
patch(_icons, [
    (r"(import \{ vmIconOpacity \} from '\.\./helpers'\n)",
     r"\1import MoaviHwDot from '@/components/moavi/MoaviHwDot' // MOAVI: 하드웨어(BMC) 이상 표시" + "\n",
     "import MoaviHwDot"),
    (r"export function NodeIcon\(\{ status, maintenance, size = 16 \}: \{ status\?: string; maintenance\?: string; size\?: number \}\)",
     "export function NodeIcon({ status, maintenance, size = 16, hwNode, hwConn }: { status?: string; maintenance?: string; size?: number; hwNode?: string; hwConn?: string })",
     "hwNode, hwConn }"),
    (r"(\{dotIcon\}\n[ \t]*</Box>\n)([ \t]*)(</Box>)",
     r"\1\2  {/* MOAVI: 하드웨어(BMC) 이상 — 노드 이름을 넘긴 곳만 */}" + "\n"
     r"\2  {hwNode ? <MoaviHwDot node={hwNode} connId={hwConn} size={size} /> : null}" + "\n"
     r"\2\3",
     "<MoaviHwDot node={hwNode}"),
])
# NodeIcon 을 쓰는 곳: (파일, 원래 태그 정규식, 붙일 속성)
_HW_SITES = [
    ("src/app/(dashboard)/infrastructure/inventory/InventoryDetails.tsx",
     r"<NodeIcon status=\{data\.status === 'crit' \? 'offline' : 'online'\} maintenance=\{data\.hostInfo\?\.maintenance\} size=\{22\}",
     " hwConn={selection?.type === 'node' ? parseNodeId(selection.id).connId : undefined} hwNode={selection?.type === 'node' ? parseNodeId(selection.id).node : undefined}"),
    ("src/app/(dashboard)/infrastructure/inventory/InventoryTree.tsx",
     r"<NodeIcon status=\{nodeData\?\.status\} maintenance=\{nodeData\?\.maintenance\} size=\{14\}",
     " hwConn={entity.connId} hwNode={entity.node}"),
    ("src/app/(dashboard)/infrastructure/inventory/InventoryTree.tsx",
     r"<NodeIcon status=\{n\.status\} size=\{16\}(?= />\n[ \t]*<span style=\{\{ fontSize: 13, opacity: n\.status)",
     " hwConn={cs.connId} hwNode={n.node}"),
    ("src/app/(dashboard)/infrastructure/inventory/InventoryTree.tsx",
     r"<NodeIcon status=\{nodeStatus \|\| 'online'\} size=\{16\}(?= />\n[ \t]*<span style=\{\{ fontSize: 13 \}\}>\{node\}</span>)",
     " hwConn={cId} hwNode={node}"),
    ("src/components/layout/shared/CommandPalette.jsx",
     r"<NodeIcon status=\{node\.status\} maintenance=\{node\.maintenance\} size=\{18\}",
     " hwConn={node.connId} hwNode={node.node}"),
    ("src/components/mydc/HostsCard.tsx",
     r"<NodeIcon status=\{h\.status\} maintenance=\{h\.maintenance\} size=\{16\}",
     " hwConn={h.connId} hwNode={h.node}"),
    ("src/components/VmsTable.tsx",
     r"<NodeIcon status=\{nodeSt\} size=\{14\}",
     " hwConn={params.row.connId} hwNode={params.row.node}"),
]
for _rel, _pat, _attrs in _HW_SITES:
    _p = fe_path(FE / _rel)
    _t = _p.read_text(encoding="utf-8")
    if _attrs.strip() in _t:
        continue
    _n = len(re.findall(_pat, _t))
    if _n != 1:
        print(f"::warning::{_rel}: 노드 아이콘 하드웨어 표시 자리를 찾지 못함 ({_n}곳) → {_pat[:60]}")
        continue
    sub_file(_p, "(" + _pat + ")", lambda m, a=_attrs: m.group(1) + a, count=1)
# 대시보드 노드 위젯 (노드 아이콘 대신 직접 그린 로고) — 이름 옆에 아이콘
for _rel, _imp_pat, _pat, _repl, _marker in [
    ("src/components/dashboard/widgets/NodesTableWidget.jsx",
     r"(import \{ widgetColors \} from './themeColors'\n)",
     r"(<Typography variant='body2' sx=\{\{ fontWeight: 700, fontSize: '0\.8571rem' \}\}>\{node\.name\}</Typography>\n)",
     r"\1" + "                    <MoaviHwBadge connId={node.connId} node={node.name} />\n",
     "<MoaviHwBadge connId={node.connId} node={node.name}"),
    ("src/components/dashboard/widgets/NodesGaugesWidget.jsx",
     r"(import CircularGauge from './CircularGauge'\n)",
     r"(\n[ \t]*\{node\.name\}\n[ \t]*</Typography>\n)",
     r"\1" + "        <MoaviHwBadge connId={node.connId} node={node.node || node.name} />\n",
     "<MoaviHwBadge connId={node.connId} node={node.node || node.name}"),
    ("src/components/dashboard/widgets/UptimeNodesWidget.jsx",
     r"(import \{ widgetColors \} from './themeColors'\n)",
     r"(\n[ \t]*\{node\.name\}\n[ \t]*</Typography>\n)",
     r"\1" + "              <MoaviHwBadge connId={node.connId} node={node.name} />\n",
     "<MoaviHwBadge connId={node.connId} node={node.name}"),
]:
    _p = fe_path(FE / _rel)
    if not _p.exists():
        print(f"::warning::{_rel}: 파일 없음 — 하드웨어 표시 생략")
        continue
    patch(_p, [
        (_imp_pat, r"\1import MoaviHwBadge from '@/components/moavi/MoaviHwBadge' // MOAVI: 하드웨어(BMC) 이상 표시" + "\n", "import MoaviHwBadge"),
        (_pat, _repl, _marker),
    ])

#   클러스터 아이콘(ClusterIcon)도 — 그 클러스터 노드 중 하나라도 하드웨어 이상이면 느낌표, 도움말에 노드별 내용
#   (트리의 클러스터 항목·보기 모드별 목록·네트워크 트리·클러스터 상세 머리). MoaviHwDot 에 connId 만 넘기면 클러스터 전체
patch(_icons, [
    (r"export function ClusterIcon\(\{ nodes, size = 14 \}: \{ nodes: \{ status\?: string \}\[\]; size\?: number \}\)",
     "export function ClusterIcon({ nodes, size = 14, hwConn }: { nodes: { status?: string }[]; size?: number; hwConn?: string })",
     "size = 14, hwConn }"),
    (r"(\n[ \t]*bgcolor: dotColor,\n[ \t]*border: '1\.5px solid', borderColor: 'background\.paper',\n[ \t]*display: 'flex', alignItems: 'center', justifyContent: 'center',\n[ \t]*\}\} />\n)([ \t]*)(</Box>)",
     r"\1\2  {/* MOAVI: 하드웨어(BMC) 이상 — 이 클러스터 노드 중 하나라도 (연결 ID 를 넘긴 곳만) */}" + "\n"
     r"\2  {hwConn ? <MoaviHwDot connId={hwConn} size={size} /> : null}" + "\n"
     r"\2\3",
     "<MoaviHwDot connId={hwConn}"),
])
#   노드 아이콘을 쓰지만 앞에서 빠졌던 곳: 트리 '호스트별' 보기 머리, 검색 중 VM 줄의 노드 표시
#   (파일, 원래 태그 정규식, 붙일 속성) — _HW_SITES 와 같은 방식
_HW_SITES2 = [
    ("src/app/(dashboard)/infrastructure/inventory/InventoryDetails.tsx",
     r"<ClusterIcon nodes=\{data\.nodesData\?\.map\(\(n: any\) => \(\{ status: n\.status \}\)\) \|\| \[\]\} size=\{22\}",
     " hwConn={selection?.type === 'cluster' ? selection.id : undefined}"),
    ("src/app/(dashboard)/infrastructure/inventory/InventoryTree.tsx",
     r"<ClusterIcon nodes=\{clu\?\.nodes \|\| \[\]\} size=\{14\}",
     " hwConn={entity.connId}"),
    ("src/app/(dashboard)/infrastructure/inventory/InventoryTree.tsx",
     r"<ClusterIcon nodes=\{clu\.nodes\}(?= />)",
     " hwConn={clu.connId}"),
    ("src/app/(dashboard)/infrastructure/inventory/InventoryTree.tsx",
     r"<ClusterIcon nodes=\{clusters\.find\(c => c\.connId === cId\)\?\.nodes \|\| \[\]\}",
     " hwConn={cId}"),
    ("src/app/(dashboard)/infrastructure/inventory/InventoryTree.tsx",
     r"<NodeIcon status=\{host\.status \|\| 'online'\} size=\{16\}",
     " hwConn={host.key.split(':')[0]} hwNode={host.node}"),
    ("src/app/(dashboard)/infrastructure/inventory/components/VmItem.tsx",
     r"<NodeIcon status=\{nodeStatus\} size=\{14\}",
     " hwConn={connId} hwNode={node}"),
]
for _rel, _pat, _attrs in _HW_SITES2:
    _p = fe_path(FE / _rel)
    _t = _p.read_text(encoding="utf-8")
    if re.search(re.sub(r"\(\?=.*\)$", "", _pat) + re.escape(_attrs), _t):  # 이미 붙임 (같은 속성이 다른 줄에 있을 수 있어 자리로 확인)
        continue
    _n = len(re.findall(_pat, _t))
    if _n != 1:
        print(f"::warning::{_rel}: 하드웨어 표시 자리를 찾지 못함 ({_n}곳) → {_pat[:60]}")
        continue
    sub_file(_p, "(" + _pat + ")", lambda m, a=_attrs: m.group(1) + a, count=1)
#   클러스터 상세의 노드 목록 (노드 탭·업데이트의 노드 상태·클러스터 구성의 노드) — 아이콘을 직접 그려서 이름 옆에 아이콘(MoaviHwBadge)
_ctabs = FE / "src/app/(dashboard)/infrastructure/inventory/tabs/ClusterTabs.tsx"
patch(_ctabs, [
    (r"(import DOMPurify from 'dompurify'\n)",
     r"\1import MoaviHwBadge from '@/components/moavi/MoaviHwBadge' // MOAVI: 노드 하드웨어(BMC) 이상 표시" + "\n",
     "import MoaviHwBadge"),
    (r"(\n([ \t]*)<Typography fontWeight=\{600\}>\{node\.name\}</Typography>\n)(?=[ \t]*<Chip \n?[ \t]*size=\"small\" \n?[ \t]*label=\{`\$\{nodeVms\.length\} VMs`\})",
     r"\1\2<MoaviHwBadge connId={connId} node={node.name} />" + "\n",
     "<MoaviHwBadge connId={connId} node={node.name} />\n"),
    (r"(\n([ \t]*)<Typography variant=\"body2\" fontWeight=\{600\}>\{node\.node\}</Typography>\n)",
     r"\1\2<MoaviHwBadge connId={connId} node={node.node} />" + "\n",
     "<MoaviHwBadge connId={connId} node={node.node} />"),
    (r"(\n([ \t]*)\{node\.name\}\n)([ \t]*\{node\.local && <Chip)",
     r"\1\2<MoaviHwBadge connId={connId} node={node.name} size={13} />" + "\n" r"\3",
     "<MoaviHwBadge connId={connId} node={node.name} size={13} />"),
])

#   토폴로지 화면 — 서버(호스트)·클러스터 상자 이름 옆 하드웨어(BMC) 이상 아이콘(클러스터는 노드 중 하나라도),
#   오른쪽 상세 창(호스트)에 인벤토리 노드 요약과 같은 '하드웨어 상태 (BMC)' 블록, 지도 보기 상세 창의 클러스터·노드 목록에도 아이콘
_TOPO = FE / "src/app/(dashboard)/infrastructure/topology/components"
_HWB_IMPORT = r"\1import MoaviHwBadge from '@/components/moavi/MoaviHwBadge' // MOAVI: 하드웨어(BMC) 이상 표시" + "\n"
patch(_TOPO / "nodes/HostNode.tsx", [
    (r"(import \{ getStatusColor, getStatusBorderColor, getResourceStatus \} from '\.\./\.\./lib/topologyColors'\n)", _HWB_IMPORT, "import MoaviHwBadge"),
    (r"(\n([ \t]*)<Typography variant='body2' fontWeight=\{600\} noWrap sx=\{\{ flex: 1, fontSize: '0\.8rem' \}\}>\n[ \t]*\{d\.label\}\n[ \t]*</Typography>\n)",
     r"\1\2<MoaviHwBadge connId={d.connectionId} node={d.nodeName} size={14} />" + "\n",
     "<MoaviHwBadge connId={d.connectionId} node={d.nodeName}"),
])
patch(_TOPO / "nodes/ClusterNode.tsx", [
    (r"(import \{ getStatusColor, getStatusBorderColor \} from '\.\./\.\./lib/topologyColors'\n)", _HWB_IMPORT, "import MoaviHwBadge"),
    (r"(\n([ \t]*)<Typography variant='body2' fontWeight=\{700\} noWrap sx=\{\{ flex: 1 \}\}>\n[ \t]*\{d\.label\}\n[ \t]*</Typography>\n)",
     r"\1\2<MoaviHwBadge connId={d.connectionId} size={15} />" + "\n",
     "<MoaviHwBadge connId={d.connectionId} size={15}"),
])
patch(_TOPO / "TopologyDetailsSidebar.tsx", [
    (r"(import ChartContainer from '@/components/ChartContainer'\n)",
     r"\1import MoaviHwBadge from '@/components/moavi/MoaviHwBadge' // MOAVI: 하드웨어(BMC) 이상 표시" + "\n"
     r"import MoaviNodeHardware from '@/components/moavi/MoaviNodeHardware' // MOAVI: 노드 하드웨어 상태 (BMC)" + "\n",
     "import MoaviNodeHardware"),
    # 클러스터 상세: 이름 옆 (노드 중 하나라도 이상이면)
    (r"(\n([ \t]*)<Typography variant='subtitle1' fontWeight=\{700\}>\n[ \t]*\{data\.label\}\n[ \t]*</Typography>\n)(?=[ \t]*</Box>\n[ \t]*<Typography variant='caption' color='text\.secondary' display='block' sx=\{\{ mb: 1\.5 \}\}>\n[ \t]*\{data\.host\})",
     r"\1\2<MoaviHwBadge connId={data.connectionId} size={16} />" + "\n",
     "<MoaviHwBadge connId={data.connectionId} size={16}"),
    # 호스트 상세: 이름 옆 아이콘 + 가동 시간 아래 하드웨어 상태 블록
    (r"(\n([ \t]*)<Typography variant='subtitle1' fontWeight=\{700\}>\n[ \t]*\{data\.label\}\n[ \t]*</Typography>\n)(?=[ \t]*</Box>\n[ \t]*<Divider sx=\{\{ mb: 1\.5 \}\} />\n\n[ \t]*\{/\* Stats row \*/\})",
     r"\1\2<MoaviHwBadge connId={data.connectionId} node={data.nodeName} size={16} />" + "\n",
     "<MoaviHwBadge connId={data.connectionId} node={data.nodeName} size={16}"),
    (r"(\n([ \t]*)\{/\* Performance section \(collapsible\) \*/\}\n)",
     "\n" r"\2{/* MOAVI: 하드웨어 상태 (BMC) — 연결된 BMC 가 있을 때만 */}" "\n"
     r"\2<Box sx={{ mb: 1.5 }}><MoaviNodeHardware connId={data.connectionId} nodeName={data.nodeName} iconColor='var(--mui-palette-primary-main)' /></Box>" "\n" r"\1",
     "<MoaviNodeHardware connId={data.connectionId}"),
])
patch(_TOPO / "GeoDetailsSidebar.tsx", [
    (r"(import ChartContainer from '@/components/ChartContainer'\n)", _HWB_IMPORT, "import MoaviHwBadge"),
    (r"function NodeRow\(\{ node, trends \}: \{ node: InventoryNode; trends\?: TrendPoint\[\] \}\)",
     "function NodeRow({ node, trends, connId }: { node: InventoryNode; trends?: TrendPoint[]; connId?: string })",
     "trends, connId }"),
    (r"(\n([ \t]*)<Typography variant='body2' fontWeight=\{600\} sx=\{\{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' \}\}>\n[ \t]*\{node\.node\}\n[ \t]*</Typography>\n)",
     r"\1\2<MoaviHwBadge connId={connId} node={node.node} size={13} />" + "\n",
     "<MoaviHwBadge connId={connId} node={node.node}"),
    (r"<NodeRow key=\{node\.node\} node=\{node\} trends=\{nodeTrends\[node\.node\]\} />",
     "<NodeRow key={node.node} node={node} trends={nodeTrends[node.node]} connId={cluster.id} />",
     "connId={cluster.id} />"),
    (r"(\n([ \t]*)<Typography variant='subtitle2' fontWeight=\{700\} noWrap>\n[ \t]*\{cluster\.name\}\n[ \t]*</Typography>\n)",
     r"\1\2<MoaviHwBadge connId={cluster.id} size={15} />" + "\n",
     "<MoaviHwBadge connId={cluster.id} size={15}"),
])

# ── MOAVI 화면 구성 (원래 제품과 다르게 보이게) ─────────────────────────────────────────────
#   ① 메뉴: 운영자 업무 순서로 다시 묶음 (overlay @menu/moaviMenu.js — 항목별 권한·라이선스 조건은 그대로)
#   ② 사이드바: 네이비 (반쯤 어두운 메뉴·다크 모드일 때 — 사이드바 안의 배경 색 변수만 바꿔 그림자·경계도 같은 색)
#   ③ 홈 대시보드 기본 배치 (관제 순서): 운영 현황 숫자 → VM 상태 현황·하드웨어 상태·경보 → 클러스터·스토리지·백업 → 성능·자원·GPU
#      provider(기본) 테넌트도 처음부터 이 배치 (원래는 빈 화면). 저장된 배치가 있는 사용자는 그대로 — 대시보드 '프리셋 > Default' 로 바꿀 수 있음
patch(FE / "src/@menu/menuData.js", [
    (r"\A", "import { moaviMenu } from './moaviMenu' // MOAVI: 메뉴를 업무 순서로 다시 묶음\n\n", "import { moaviMenu }"),
    # v1.5.1~ menuData.ts: (t: (key: string) => string = key => key): MenuDataItem[] => [  — 머리 부분은 그대로 두고 이름만 바꿈
    (r"export const menuData = ([^\n]*?) => \[\n", r"const upstreamMenuData = \1 => [\n", "const upstreamMenuData"),
])
_md = fe_path(FE / "src/@menu/menuData.js")   # v1.5.1~ .ts
if "export const menuData = (t = (key) => key) => moaviMenu(" not in _md.read_text(encoding="utf-8"):
    _md.write_text(_md.read_text(encoding="utf-8").rstrip("\n") + "\n\n// MOAVI: 업무 순서 메뉴 (overlay @menu/moaviMenu.js)\nexport const menuData = (t = (key) => key) => moaviMenu(upstreamMenuData(t), t)\n", encoding="utf-8")
    changed.append(str(_md.relative_to(ROOT)))
_NAV_KEYS = {
    "ko.json": {"moaviResources": "자원 관리", "moaviProtection": "보호·복구", "moaviMonitoring": "모니터링·보고", "moaviAutomation": "자동화·최적화", "moaviHardware": "하드웨어 상태"},
    "en.json": {"moaviResources": "Resources", "moaviProtection": "Protection & Recovery", "moaviMonitoring": "Monitoring & Reports", "moaviAutomation": "Automation", "moaviHardware": "Hardware Health"},
}
for _lang in ("ko.json", "en.json", "de.json", "es.json", "fr.json", "zh-CN.json"):
    _keys = _NAV_KEYS.get(_lang, _NAV_KEYS["en.json"])
    _ins = "".join(f'"{k}": "{v}",\\n\\2' for k, v in _keys.items())
    patch(FE / "src/messages" / _lang, [
        (r'(\n  "navigation": \{\n)(\s*)', r"\1\2" + _ins, '"moaviResources": "'),
    ])

# 좁은 창에서 잘리던 곳 (화면 배치가 창 폭 기준이라, 트리 때문에 상세 영역이 좁아도 가로 배치가 유지돼 넘친 부분이 잘림)
#   ① VM 상단 줄(이름·VMID·노드·태그·작업 버튼): 한 줄 고정 → 모자라면 다음 줄로
#   ② VM 요약(자원 막대·IP·QEMU-GA·HA | 콘솔 미리보기): 콘솔 360px 고정 가로 배치 → 상세 영역이 좁으면 콘솔이 아래로
#   ③ 클러스터 요약 DRS 권고: 이유가 '…' 로 잘림 → 마우스를 올리면 전체 문구
patch(FE / "src/app/(dashboard)/infrastructure/inventory/InventoryDetails.tsx", [
    (r"<Box sx=\{\{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 \}\}>(\n\s*\{/\* Back \*/\})",
     r"<Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0, flexWrap: 'wrap', rowGap: 0.5 /* MOAVI: 좁으면 다음 줄로 */ }}>\1",
     "MOAVI: 좁으면 다음 줄로"),
])
patch(FE / "src/app/(dashboard)/infrastructure/inventory/components/InventorySummary.tsx", [
    (r"(flexDirection: \{ xs: 'column', md: 'row' \},\n)(\s*\}\}\n\s*>\n\s*<Box\n\s*sx=\{\{\n\s*)flex: 1,\n(\s*)minWidth: 0,\n\s*flexShrink: 0,\n",
     r"\1              flexWrap: 'wrap', // MOAVI: 상세 영역이 좁으면 콘솔 미리보기를 아래로\n\2flex: '1 1 420px',\n\3minWidth: 0,\n",
     "MOAVI: 상세 영역이 좁으면 콘솔 미리보기를 아래로"),
    (r"<Box sx=\{\{ width: consoleWidth, flex: '0 0 auto', display: 'flex', flexDirection: 'column' \}\}>",
     "<Box sx={{ width: consoleWidth, flex: '0 1 auto', minWidth: 260, minHeight: 210, display: 'flex', flexDirection: 'column' /* MOAVI: 좁은 창 */ }}>",
     "MOAVI: 좁은 창"),
])
patch(FE / "src/app/(dashboard)/infrastructure/inventory/tabs/ClusterTabs.tsx", [
    (r"<Typography variant=\"body2\" fontWeight=\{600\} noWrap sx=\{\{ flex: 1, minWidth: 0, fontSize: '0\.8rem' \}\}>(\n\s*\{rec\.vm_name)",
     "<Typography variant=\"body2\" fontWeight={600} noWrap title={rec.reason} sx={{ flex: 1, minWidth: 0, fontSize: '0.8rem' /* MOAVI: 잘린 이유 전체 */ }}>\\1",
     "MOAVI: 잘린 이유 전체"),
])
#   ④ 차트(recharts): 그려진 폭(px)이 그리드 칸의 최소 폭이 돼, 창을 줄여도 칸이 안 줄고 넘침(다른 화면 갔다 오면 정상)
#      → 차트 감싼 칸이 내용 폭을 최소 폭으로 쓰지 않게 해 창 폭을 따라 다시 그리게 함
patch(FE / "src/app/globals.css", [
    (r"\Z",
     "\n/* MOAVI: 창을 줄이면 차트도 따라 줄게 (그려진 폭에 칸이 묶이지 않게) */\n:has(> .recharts-wrapper) { contain: inline-size; }\n",
     "MOAVI: 창을 줄이면 차트도 따라 줄게"),
])

# 왼쪽 주 메뉴: 묶음(자원 관리·보호·복구…) 구분이 잘 안 보이던 것 → 묶음 제목 강조 (2026-11-03 시안 A)
#   제목을 강조색·굵게, 묶음 위에 구분선과 여백, 묶음 안 항목은 살짝 들여씀. 펼친 메뉴에서만 (접힌 메뉴는 아이콘만 — 원래대로)
#   남색 메뉴(반쯤 어두운 메뉴·어두운 화면 = [data-dark])는 하늘색, 흰 메뉴는 브랜드 블루
MENU_GROUP_CSS = """
/* MOAVI: 왼쪽 메뉴 묶음 제목 강조 (묶음 구분) */
.ts-vertical-nav-root:is(:not(.ts-collapsed), .ts-hovered) .ts-menusection-root { margin-block-start: 0.875rem; }
.ts-vertical-nav-root:is(:not(.ts-collapsed), .ts-hovered) .ts-menu-section-content {
  color: var(--mui-palette-primary-main) !important; border-block-start: 1px solid var(--mui-palette-divider);
  margin-inline: 0.75rem; padding-block: 0.75rem 0.25rem !important; gap: 0 !important;
}
:is([data-dark] .ts-vertical-nav-root, .ts-vertical-nav-root[data-dark]):is(:not(.ts-collapsed), .ts-hovered) .ts-menu-section-content { color: #7DD3FC !important; }
.ts-vertical-nav-root:is(:not(.ts-collapsed), .ts-hovered) .ts-menu-section-content::before,
.ts-vertical-nav-root:is(:not(.ts-collapsed), .ts-hovered) .ts-menu-section-content::after,
.ts-vertical-nav-root:is(:not(.ts-collapsed), .ts-hovered) .ts-menu-section-content .ts-menu-icon { display: none; }
.ts-vertical-nav-root:is(:not(.ts-collapsed), .ts-hovered) .ts-menu-section-label { font-weight: 600; letter-spacing: 0.02em; }
.ts-vertical-nav-root:is(:not(.ts-collapsed), .ts-hovered) .ts-menusection-root .ts-menuitem-root { margin-inline-start: 0.375rem; }
"""
patch(FE / "src/app/globals.css", [
    (r"\Z", MENU_GROUP_CSS, "MOAVI: 왼쪽 메뉴 묶음 제목 강조"),
])

# 설정 화면 (v1.4.13~): 왼쪽 묶음 메뉴(SettingsNav) 대신 위쪽 탭 한 줄 (overlay MoaviSettingsTabs.jsx — 같은 props)
#   왼쪽 주 메뉴와 겹쳐 사이드바가 두 겹이고 작업 영역이 좁던 것 → v1.4.12 처럼 (2026-11-03 사용자 선택)
if UP >= (1, 4, 13):
    patch(FE / "src/app/(dashboard)/settings/page.jsx", [
        (r"import SettingsNav from '@/components/settings/SettingsNav'\n",
         "import SettingsNav from '@/components/moavi/MoaviSettingsTabs' // MOAVI: 위쪽 탭 (왼쪽 묶음 메뉴 대신)\n",
         "@/components/moavi/MoaviSettingsTabs"),
        (r"(<CardContent sx=\{\{ height: '100%', display: 'flex', flexDirection: )\{ xs: 'column', md: 'row' \}",
         r"\1'column' /* MOAVI: 탭이 위 */", "flexDirection: 'column' /* MOAVI: 탭이 위 */"),
        # 설정 내용 영역에 이름표 → 아래 SETTINGS_CSS (카드 구분·설명 접기·칸 간격)
        (r"<Box sx=\{\{ flex: 1, minWidth: 0, overflow: 'auto', p: 3 \}\}>",
         "<Box className='moavi-settings-body' sx={{ flex: 1, minWidth: 0, overflow: 'auto', p: 3 }}>",
         "className='moavi-settings-body'"),
        (r"label: 'Tenants',", "label: useLocale() === 'ko' ? '테넌트' : 'Tenants',", "'테넌트' : 'Tenants'"),
    ])

# 설정 화면 가독성 (2026-11-03): 다크·라이트 모두 화면 색 변수(MUI)로 — 테마를 바꿔도 대비 유지
#   ① 내용 영역은 바탕색, 묶음(카드)은 종이색 + 테두리 + 왼쪽 강조 띠 → 묶음끼리 구분
#   ② 입력칸 아래 설명은 그 칸을 입력할 때만 칸 아래 말풍선으로 (오류 문구는 항상) → 문장이 줄고, 설명이 다음 칸 이름과 겹치지 않음
#   ③ 입력칸 사이 간격
SETTINGS_CSS = """
/* MOAVI: 설정 화면 가독성 (묶음 구분·설명 접기) */
.moavi-settings-body { background: var(--mui-palette-background-default); }
.moavi-settings-body .MuiCard-root {
  background: var(--mui-palette-background-paper); border: 1px solid var(--mui-palette-divider);
  border-inline-start: 3px solid var(--mui-palette-primary-main); border-radius: 8px; margin-block-end: 1rem;
}
.moavi-settings-body .MuiCard-root .MuiCard-root { border-inline-start-width: 1px; margin-block-end: 0.5rem; }
.moavi-settings-body .MuiCardHeader-title { font-weight: 600; }
.moavi-settings-body .MuiFormControl-root { position: relative; }
.moavi-settings-body :where(.MuiFormControl-root) { margin-block-start: 0.375rem; }
.moavi-settings-body .MuiFormControl-root > .MuiFormHelperText-root:not(.Mui-error) { display: none; }
.moavi-settings-body .MuiFormControl-root:focus-within > .MuiFormHelperText-root:not(.Mui-error) {
  display: block; position: absolute; inset-block-start: 100%; inset-inline: 0; z-index: 5; margin: 0.25rem 0 0; padding: 0.375rem 0.625rem;
  background: var(--mui-palette-background-paper); color: var(--mui-palette-text-secondary);
  border: 1px solid var(--mui-palette-divider); border-radius: 6px; box-shadow: var(--mui-shadows-3);
}
"""
patch(FE / "src/app/globals.css", [
    (r"\Z", SETTINGS_CSS, "MOAVI: 설정 화면 가독성"),
])
#      이미 반영된 globals.css 고침: 입력칸 위 여백 규칙이 입력칸 묶음(Stack)의 간격까지 덮어써 칸이 붙어 보이던 것 → :where 로 우선순위 낮춤
sub_file(FE / "src/app/globals.css",
         r"\.moavi-settings-body \.MuiFormControl-root \{ position: relative; margin-block-start: 0\.375rem; \}",
         ".moavi-settings-body .MuiFormControl-root { position: relative; }\n"
         ".moavi-settings-body :where(.MuiFormControl-root) { margin-block-start: 0.375rem; }")
#   ④ 꺼진 기능의 설정 묶음(화이트라벨 끔·메일 끔)이 40~50% 투명이라 글자가 거의 안 보이던 것 → 75% (꺼진 것은 알아보되 읽히게)
#      화이트라벨 화면 폭 800px → 1100px (넓은 화면에서 오른쪽이 비던 것)
sub_file(FE / "src/components/settings/WhiteLabelTab.jsx", r"opacity: config\.enabled \? 1 : 0\.4,", "opacity: config.enabled ? 1 : 0.75,")
sub_file(FE / "src/components/settings/WhiteLabelTab.jsx", r"<Box sx=\{\{ p: 3, maxWidth: (?:800|1100) \}\}>", "<Box sx={{ p: 3, maxWidth: 1600 }}>")
#   ⑤ 화이트라벨: 묶음 카드를 넓은 화면에서 두 칸 (한 칸으로 길게 늘어서 오른쪽이 비던 것), 좁으면 한 칸
sub_file(FE / "src/components/settings/WhiteLabelTab.jsx", r"<Box sx=\{\{ opacity: config\.enabled \? 1 : 0\.75,",
         "<Box className='moavi-wl-grid' sx={{ opacity: config.enabled ? 1 : 0.75,")
#   ⑦ 화이트라벨 사용성 (2026-11-03): 꺼져 있으면 아래 칸을 아예 누를 수 없던 것 → 꺼져 있어도 미리 설정(켜고 저장하면 적용) + 안내,
#      사용 스위치 제목 크게, 저장·초기화 버튼은 화면 아래에 붙어 있게 (끝까지 내려야 보이던 것)
sub_file(FE / "src/components/settings/WhiteLabelTab.jsx",
         r"opacity: config\.enabled \? 1 : 0\.75, pointerEvents: config\.enabled \? 'auto' : 'none',",
         "opacity: 1, pointerEvents: 'auto', /* MOAVI: 꺼져 있어도 미리 설정 (켜고 저장하면 적용) */")
patch(FE / "src/components/settings/WhiteLabelTab.jsx", [
    (r"<Typography variant=\"subtitle2\" sx=\{\{ fontWeight: 600 \}\}>(\n\s*<i className=\"ri-toggle-line\")",
     r'<Typography variant="subtitle1" sx={{ fontWeight: 700 }}>{/* MOAVI: 사용 스위치 강조 */}\1', "MOAVI: 사용 스위치 강조"),
    (r"(\{moaviT\(\"When enabled, your custom branding replaces[^\n]*\n([ \t]*)</Typography>\n)",
     r"\1\2{!config.enabled && (" + "\n"
     r"\2  <Typography variant='caption' sx={{ display: 'block', mt: 0.5, color: 'warning.main' }}>" + "\n"
     r"\2    {moaviT('Off now: you can set everything below in advance. Turn it on and save to apply.', '지금은 꺼져 있음 — 아래 항목을 미리 설정해 두고, 켜고 저장하면 적용됩니다.')}" + "\n"
     r"\2  </Typography>" + "\n"
     r"\2)}{/* MOAVI: 꺼져 있을 때 안내 */}" + "\n",
     "MOAVI: 꺼져 있을 때 안내"),
    (r"(\{/\* Actions \*/\}\n[ \t]*)<Box sx=\{\{ display: 'flex', gap: 2, justifyContent: 'flex-end' \}\}>",
     r"\1<Box sx={{ display: 'flex', gap: 2, justifyContent: 'flex-end', position: 'sticky', bottom: 0, zIndex: 2, py: 1.5, mt: 1, bgcolor: 'background.paper', borderTop: 1, borderColor: 'divider' }}>{/* MOAVI: 저장 버튼 항상 보이게 */}",
     "MOAVI: 저장 버튼 항상 보이게"),
])
#      카드 배치: 칸 높이가 달라 생기던 빈칸 없이 위에서부터 채움 (아래 SETTINGS_CSS2 의 두 칸 격자를 덮어씀)
SETTINGS_CSS3 = """
/* MOAVI: 화이트라벨 카드 빈칸 없이 */
.moavi-settings-body .moavi-wl-grid { display: block; columns: 2 480px; column-gap: 1rem; }
.moavi-settings-body .moavi-wl-grid > .MuiCard-root { break-inside: avoid; display: inline-block; width: 100%; margin: 0 0 1rem; }
"""
#   ⑥ 설정 카드의 묶음 제목(작은 회색 글씨 subtitle2)을 크게·진하게, 아이콘은 강조색 — 화면 색 변수라 다크·라이트 공통
SETTINGS_CSS2 = """
/* MOAVI: 설정 묶음 제목·화이트라벨 두 칸 */
.moavi-settings-body .MuiCardContent-root > .MuiTypography-subtitle2:first-child {
  font-size: 1rem; color: var(--mui-palette-text-primary); display: flex; align-items: center; gap: 0.25rem;
}
.moavi-settings-body .MuiCardContent-root > .MuiTypography-subtitle2:first-child > i { color: var(--mui-palette-primary-main); opacity: 1 !important; }
.moavi-settings-body .moavi-wl-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 520px), 1fr)); gap: 1rem; align-items: start; }
.moavi-settings-body .moavi-wl-grid > .MuiCard-root { margin: 0; }
"""
patch(FE / "src/app/globals.css", [
    (r"\Z", SETTINGS_CSS2, "MOAVI: 설정 묶음 제목·화이트라벨 두 칸"),
    (r"\Z", SETTINGS_CSS3, "MOAVI: 화이트라벨 카드 빈칸 없이"),
])
sub_file(FE / "src/components/settings/NotificationsTab.jsx", r"opacity: settings\.email\?\.enabled \? 1 : 0\.5,", "opacity: settings.email?.enabled ? 1 : 0.75,")

# 스토리지 현황에서만 쓸 설정과 관측값. 공용 집계, 순서, 통계는 유지한다.
patch(FE / "src/app/api/v1/storage/route.ts", [(re.escape(old), new, new) for old, new in [
    ('import { aggregateStorage } from "@/lib/proxmox/storage"',
     'import { aggregateStorage } from "@/lib/proxmox/storage"\nimport { collectStorageInfo, type StorageOverviewInfo } from "@/lib/moavi/storage/observations"'),
    ('const allStorages: any[] = []', 'const allStorages: any[] = []\n    const overview = new Map<string, StorageOverviewInfo>()'),
    ('          for (const r of storageResources) {',
     '          collectStorageInfo(overview, conn.id, resources, configMap)\n          for (const r of storageResources) {'),
    ('data: result,', 'data: result.map(s => ({ ...s, overview: overview.get(s.id) })),'),
]])

# 스토리지 한눈에 — upstream의 storage.admin 경계는 그대로 두고 본문만 교체.
patch(FE / "src/app/(dashboard)/storage/overview/page.jsx", [
    (r"(?s)\A.*?(?=export default function StorageOverviewPageGuarded)",
     "'use client'\n\nimport PermissionGuard from '@/components/guards/PermissionGuard'\n"
     "import StorageOverview from '@/components/moavi/MoaviStorageTabs'\n\n", "import StorageOverview from '@/components/moavi/MoaviStorageTabs'"),
    (r"(?:<MoaviStorageTabs>)?<StorageOverviewPage />(?:</MoaviStorageTabs>)?", "<StorageOverview />", "<StorageOverview />"),
])

_storage_text = _json.loads((KIT / 'i18n/storage-overview.json').read_text(encoding='utf-8'))
for _lang in ('ko', 'en', 'fr', 'es', 'de', 'zh-CN'):
    _labels = {k: pair[0 if _lang == 'ko' else 1] for k, pair in _storage_text.items()}
    _block = _json.dumps({'storageAtGlance': _labels}, indent=2, ensure_ascii=False)[2:-2] + ',\n'
    patch(FE / f'src/messages/{_lang}.json', [
        (r'(?ms)^(?:  "storageAtGlance": \{.*?^  \},\n)?(?=  "storageOverview": \{)', lambda _: _block, _block),
    ])

# VM 배포 메뉴 이름 (overlay @menu/moaviMenu.js 의 '/automation/deploy')
for _lang in ("ko.json", "en.json", "de.json", "es.json", "fr.json", "zh-CN.json"):
    _label = "VM 배포" if _lang == "ko.json" else "VM Deployment"
    patch(FE / "src/messages" / _lang, [
        (r'(\n  "navigation": \{\n)(\s*)', r"\1\2" + f'"moaviDeploy": "{_label}",\\n\\2', '"moaviDeploy": "'),
    ])

_nav = fe_path(FE / "src/components/layout/vertical/Navigation.jsx")   # v1.5.1~ .tsx
# 다크 모드는 본문 배경(#081530)과 같은 색 + 오른쪽 얇은 구분선, 라이트(반쯤 어두운 메뉴)는 브랜드 남색 (2026-11-17 A안)
_NAVY = ("'&&': isDark ? { '--mui-palette-background-default': '#081530', '& .ts-vertical-nav-container.ts-vertical-nav-container': { borderColor: 'var(--mui-palette-divider)' } }"
         " : isSemiDark ? { '--mui-palette-background-default': '#0B1F4D' } : {}, // MOAVI: 네이비 사이드바")
sub_file(_nav,
         r"(\n([ \t]*)'& \.ts-vertical-nav-container\.ts-vertical-nav-container': \{ borderColor: 'var\(--mui-palette-background-default\)' \}, // MOAVI: 사이드바 오른쪽 경계를 사이드바 색으로\n)(?![ \t]*'&&': )",
         lambda m: m.group(1) + m.group(2) + _NAVY + "\n")
if _nav.read_text(encoding="utf-8").count("MOAVI: 네이비 사이드바") != 2:
    print("::warning::Navigation.jsx: 네이비 사이드바 자리를 2곳 찾지 못함")

_types = FE / "src/components/dashboard/types.ts"
_MOAVI_DEFAULT = """export const DEFAULT_LAYOUT: WidgetConfig[] = [
  // MOAVI 기본 배치 (관제 순서) — 섹션 제목 'moavi:*' 는 SectionHeaderWidget 이 화면 언어로 표시
  { id: 'sec-1', type: 'section-header', x: 0, y: 0, w: 12, h: 1, settings: { title: 'moavi:overview' } },
  { id: 'kpi-1', type: 'kpi-clusters', x: 0, y: 1, w: 3, h: 3 },
  { id: 'kpi-2', type: 'kpi-vms', x: 3, y: 1, w: 3, h: 3 },
  { id: 'kpi-3', type: 'kpi-alerts', x: 6, y: 1, w: 3, h: 3 },
  { id: 'kpi-4', type: 'kpi-backups', x: 9, y: 1, w: 3, h: 3 },
  { id: 'vmh-1', type: 'moavi-vm-health', x: 0, y: 4, w: 5, h: 9 },
  { id: 'hw-1', type: 'moavi-hardware', x: 5, y: 4, w: 4, h: 9 },
  { id: 'alerts-1', type: 'alerts-list', x: 9, y: 4, w: 3, h: 9 },
  { id: 'sec-2', type: 'section-header', x: 0, y: 13, w: 12, h: 1, settings: { title: 'moavi:clusterStorage' } },
  { id: 'clusters-g', type: 'clusters-gauges', x: 0, y: 14, w: 6, h: 7 },
  { id: 'ceph-1', type: 'ceph-status', x: 6, y: 14, w: 3, h: 7 },
  { id: 'pbs-1', type: 'pbs-overview', x: 9, y: 14, w: 3, h: 7 },
  { id: 'sec-3', type: 'section-header', x: 0, y: 21, w: 12, h: 1, settings: { title: 'moavi:performance' } },
  { id: 'infra-1', type: 'infra-global-chart', x: 0, y: 22, w: 5, h: 9 },
  { id: 'resources-1', type: 'resources-gauges', x: 5, y: 22, w: 3, h: 9 },
  { id: 'gpu-1', type: 'moavi-gpu', x: 8, y: 22, w: 4, h: 9 },
]
"""
patch(_types, [
    (r"export const DEFAULT_LAYOUT: WidgetConfig\[\] = \[\n(?:(?!\n\]\n)[\s\S])*?\n\]\n", lambda m: _MOAVI_DEFAULT, "MOAVI 기본 배치 (관제 순서)"),
])
# 대시보드 프리셋 'VM 관제' (상황실 모니터) — VM 상태 현황 관제판을 가운데 크게, 오른쪽 알림·하드웨어·백업, 아래 클러스터 자원·Ceph
#  이름 'VM Watch' 는 메뉴에서 mt() 로 한국어('VM 관제', lib/moavi/uiKo.ts)
_MOAVI_VM_WATCH = """  // MOAVI: VM 관제 — VM 상태 현황(관제판)을 가운데 크게, 오른쪽 알림·하드웨어·백업, 아래 클러스터 자원·Ceph (상황실 모니터)
  'moavi-vm-watch': {
    id: 'moavi-vm-watch',
    name: 'VM Watch',
    widgets: [
      { id: 'kpi-1', type: 'kpi-clusters', x: 0, y: 0, w: 3, h: 3 },
      { id: 'kpi-2', type: 'kpi-vms', x: 3, y: 0, w: 3, h: 3 },
      { id: 'kpi-3', type: 'kpi-alerts', x: 6, y: 0, w: 3, h: 3 },
      { id: 'kpi-4', type: 'kpi-backups', x: 9, y: 0, w: 3, h: 3 },
      { id: 'vmh-1', type: 'moavi-vm-health', x: 0, y: 3, w: 8, h: 20, settings: { view: 'board' } },
      { id: 'alerts-1', type: 'alerts-list', x: 8, y: 3, w: 4, h: 8 },
      { id: 'hw-1', type: 'moavi-hardware', x: 8, y: 11, w: 4, h: 7 },
      { id: 'pbs-1', type: 'pbs-overview', x: 8, y: 18, w: 4, h: 5 },
      { id: 'clusters-g', type: 'clusters-gauges', x: 0, y: 23, w: 8, h: 7 },
      { id: 'ceph-1', type: 'ceph-status', x: 8, y: 23, w: 4, h: 7 },
    ],
  },
"""
patch(_types, [
    (r"export const PRESET_LAYOUTS: Record<string, DashboardLayout> = \{\n", lambda m: m.group(0) + _MOAVI_VM_WATCH, "'moavi-vm-watch': {"),
])
patch(FE / "src/components/dashboard/WidgetGrid.jsx", [
    (r"            \{preset\.name\}\n", "            {mt(preset.name)}{/* MOAVI: 프리셋 이름 한국어 표시 */}\n", "{mt(preset.name)}"),
    (r"message: t\('dashboard\.layoutApplied', \{ name: preset\.name \}\)", "message: t('dashboard.layoutApplied', { name: mt(preset.name) })", "name: mt(preset.name)"),
])
# 대시보드 프리셋 '지도 중심' — 데이터센터 지도를 가운데 크게, 양옆 알림·클러스터·Ceph·백업, 아래 VM·하드웨어 상태
_MOAVI_MAP_CENTER = """  // MOAVI: 지도 중심 — 데이터센터 지도를 가운데 크게, 양옆 알림·클러스터 자원·Ceph·백업, 아래 VM·하드웨어 상태
  'moavi-map-center': {
    id: 'moavi-map-center',
    name: 'Map Center',
    widgets: [
      { id: 'kpi-1', type: 'kpi-clusters', x: 0, y: 0, w: 3, h: 3 },
      { id: 'kpi-2', type: 'kpi-vms', x: 3, y: 0, w: 3, h: 3 },
      { id: 'kpi-3', type: 'kpi-alerts', x: 6, y: 0, w: 3, h: 3 },
      { id: 'kpi-4', type: 'kpi-backups', x: 9, y: 0, w: 3, h: 3 },
      { id: 'alerts-1', type: 'alerts-list', x: 0, y: 3, w: 3, h: 8 },
      { id: 'clusters-g', type: 'clusters-gauges', x: 0, y: 11, w: 3, h: 7 },
      { id: 'map-1', type: 'moavi-map', x: 3, y: 3, w: 6, h: 15 },
      { id: 'ceph-1', type: 'ceph-status', x: 9, y: 3, w: 3, h: 8 },
      { id: 'pbs-1', type: 'pbs-overview', x: 9, y: 11, w: 3, h: 7 },
      { id: 'vmh-1', type: 'moavi-vm-health', x: 0, y: 18, w: 7, h: 9 },
      { id: 'hw-1', type: 'moavi-hardware', x: 7, y: 18, w: 5, h: 9 },
    ],
  },
"""
patch(_types, [
    (r"export const PRESET_LAYOUTS: Record<string, DashboardLayout> = \{\n", lambda m: m.group(0) + _MOAVI_MAP_CENTER, "'moavi-map-center': {"),
])
# 위젯 놓기·저장 (overlay components/dashboard/layoutDrop.js)
#  ① 다른 위젯이 있는 자리에 놓으면 말없이 되돌아가던 것 → 놓은 자리에 들어가고 걸리는 위젯이 비켜 줌
#  ② 격자 폭이 1200px 보다 좁으면 옮기기 전 배치(allLayouts.lg)를 저장하던 것 → 놓은 위젯의 새 자리로 저장
#  ③ 끌기 한 번에 같은 저장이 여러 번 나가고 순서가 뒤바뀔 수 있던 것 → 놓을 때 한 번, 차례로
#  ④ 초기화가 서버에서 거절되는데(Default 는 지울 수 없음) 됐다고 나오던 것 → 기본 배치를 저장
patch(FE / "src/components/dashboard/WidgetGrid.jsx", [
    (r"(import \{ computeReclaimedRows, yShiftFor \} from './layoutReclaim'\n)",
     r"\1import { createSaveQueue, dropWidget } from './layoutDrop' // MOAVI: 놓은 자리 지키기·차례로 저장" + "\n",
     "from './layoutDrop'"),
    (r"// react-grid-layout v2 configures compaction[\s\S]*?const FREE_PLACEMENT_COMPACTOR = getCompactor\(null, false, true\)\n",
     "// react-grid-layout v2 configures compaction through a compactor object; the\n"
     "// v1 compactType/preventCollision props are silently ignored.\n"
     "// MOAVI: 끄는 동안에는 겹쳐 두고, 놓을 때 dropWidget 이 걸리는 위젯을 비켜 줌\n"
     "const FREE_PLACEMENT_COMPACTOR = getCompactor(null, true)\n",
     "getCompactor(null, true)"),
    (r"  // Sauvegarder le layout via l'API\n  const saveLayout = [\s\S]*?\n  \}, \[t, currentDashboard\]\)\n",
     lambda m: """  // MOAVI: 저장은 차례로 하나씩 (늦게 끝난 옛 저장이 새 배치를 덮어쓰지 않게)
  const saveQueue = useRef(null)

  if (saveQueue.current == null) {
    saveQueue.current = createSaveQueue(async (name, widgets) => {
      const res = await fetch('/api/v1/dashboard/layout', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, widgets })
      })

      if (!res.ok) throw new Error('Failed to save')
    })
  }

  // Sauvegarder le layout via l'API
  const savesInFlight = useRef(0)

  const saveLayout = useCallback(async (newLayout) => {
    setLayout(newLayout)
    savesInFlight.current++
    setSaving(true)

    try {
      await saveQueue.current(currentDashboard, newLayout)

      return true
    } catch (e) {
      console.error('Failed to save layout:', e)
      setSnackbar({ open: true, message: t('dashboard.saveError'), severity: 'error' })

      return false
    } finally {
      if (--savesInFlight.current === 0) setSaving(false)
    }
  }, [t, currentDashboard])
""",
     "const saveQueue = useRef(null)"),
    (r"never saved: handleLayoutChange is a no-op outside edit mode", "never saved: handleWidgetDrop is a no-op outside edit mode", "handleWidgetDrop is a no-op"),
    (r"  // Handler pour les changements de layout \(drag/resize\)\n  const handleLayoutChange = [\s\S]*?\n  \}, \[editMode, layout, saveLayout\]\)\n",
     lambda m: """  // MOAVI: 위젯을 놓거나 크기를 바꾼 뒤 한 번 (drag/resize)
  const handleWidgetDrop = (_grid, _old, item) => {
    if (!editMode || !item) return

    const next = dropWidget(layout, item, visibleIds)

    if (next !== layout) saveLayout(next)
  }
""",
     "const handleWidgetDrop ="),
    (r"onLayoutChange=\{\(currentLayout, allLayouts\) => handleLayoutChange\(allLayouts\.lg \|\| currentLayout\)\}",
     "onDragStop={handleWidgetDrop}\n            onResizeStop={handleWidgetDrop}",
     "onDragStop={handleWidgetDrop}"),
    (r"  // Reset layout\n  const handleResetLayout = async \(\) => \{[\s\S]*?\n    setLayoutMenuAnchor\(null\)\n  \}\n",
     lambda m: """  // Reset layout — MOAVI: 지금 대시보드를 처음 배치로 (이름·다른 대시보드는 그대로)
  const handleResetLayout = async () => {
    setLayoutMenuAnchor(null)

    if (await saveLayout(DEFAULT_LAYOUT.map(w => ({ ...w, id: generateId() })))) {
      setSnackbar({ open: true, message: t('dashboard.layoutReset'), severity: 'success' })
    }
  }
""",
     "이름·다른 대시보드는 그대로"),
])
patch(FE / "src/app/api/v1/dashboard/layout/route.ts", [
    (r"const defaultWidgets = tenant\?\.operatingModel === 'msp' \? DEFAULT_LAYOUT : \[\]",
     "const defaultWidgets = tenant?.operatingModel === 'msp' || tenantId === 'default' ? DEFAULT_LAYOUT : [] // MOAVI: provider 도 처음부터 MOAVI 기본 배치",
     "MOAVI: provider 도 처음부터"),
])
patch(FE / "src/app/api/v1/dashboard/layout/route.test.ts", [  # 위 변경에 맞춘 테스트 (provider 는 MOAVI 기본 배치)
    (r'it\("returns empty widgets when no layout exists and tenant is provider \(operatingModel null\)", async \(\) => \{\n([\s\S]*?)expect\(body\.data\.widgets\)\.toEqual\(\[\]\)',
     r'it("returns DEFAULT_LAYOUT widgets when no layout exists and tenant is provider (MOAVI)", async () => {\n\1expect(body.data.widgets).toEqual(DEFAULT_LAYOUT)',
     "tenant is provider (MOAVI)"),
])
patch(FE / "src/components/dashboard/widgets/SectionHeaderWidget.jsx", [
    (r"(import \{ Box, IconButton, InputBase, Typography, useTheme \} from '@mui/material'\n)",
     r"\1import { useLocale } from 'next-intl'" + "\n\n"
     "// MOAVI: 기본 배치의 섹션 제목 (저장값 'moavi:*' → 화면 언어로). 사용자가 고친 제목은 그대로\n"
     "const MOAVI_TITLES = {\n"
     "  'moavi:overview': { ko: '운영 현황', en: 'Operations overview' },\n"
     "  'moavi:clusterStorage': { ko: '클러스터 · 스토리지 · 백업', en: 'Clusters · Storage · Backup' },\n"
     "  'moavi:performance': { ko: '성능 · GPU', en: 'Performance · GPU' },\n"
     "}\n",
     "MOAVI_TITLES"),
    (r"  const title = config\?\.settings\?\.title \|\| 'Section'\n",
     "  const locale = useLocale()\n"
     "  const rawTitle = config?.settings?.title || 'Section'\n"
     "  const title = MOAVI_TITLES[rawTitle] ? MOAVI_TITLES[rawTitle][locale === 'ko' ? 'ko' : 'en'] : rawTitle\n",
     "const rawTitle = config?.settings?.title"),
])

#   ④ 대시보드 위젯 색·글꼴 → MOAVI 테마 (상태 색 정상·주의·위험은 그대로)
#      차트 계열: CPU 주황 → MOAVI 블루, RAM 파랑 → 청록, IO 대기·읽기 보라 → 하늘색, 다크 테두리 → MOAVI 네이비
#      숫자 글꼴: 불러오지 않던 JetBrains Mono(→ OS 고정폭 글꼴로 보였음) → 화면 글꼴 Pretendard + 고정폭 숫자(tabular-nums)
#      노드별 차트 색 순서도 MOAVI 블루·청록부터. MOAVI 위젯(Moavi*.jsx)·테스트 파일은 건드리지 않음
_WIDGET_COLORS = [
    ("#f97316", "#1668E3"), ("#E57000", "#1668E3"),
    ("#3b82f6", "#14B8A6"),
    ("#8b5cf6", "#38BDF8"), ("#ab47bc", "#38BDF8"), ("#9c27b0", "#38BDF8"), ("#7c3aed", "#38BDF8"), ("#a855f7", "#38BDF8"), ("#6366f1", "#38BDF8"),
    ("#1e1e2d", "#0E1E42"),
]
_WIDGET_FONT = ("fontFamily: '\"JetBrains Mono\", monospace'", "fontFamily: 'inherit', fontVariantNumeric: 'tabular-nums'")
_wdir = FE / "src/components/dashboard/widgets"
for _w in sorted(_wdir.glob("*.jsx")):
    if _w.name.startswith("Moavi") or ".test." in _w.name:
        continue
    _t0 = _w.read_text(encoding="utf-8")
    _t = _t0.replace(*_WIDGET_FONT)
    _t = _t.replace("const MONO = '\"JetBrains Mono\", monospace'", "const MONO = 'inherit' // MOAVI: 화면 글꼴")
    for _a, _b in _WIDGET_COLORS:
        _t = re.sub(re.escape(_a) + r"(?![0-9A-Fa-f])", _b, _t, flags=re.I)
    if _t != _t0:
        _w.write_text(_t, encoding="utf-8")
        changed.append(str(_w.relative_to(ROOT)))
patch(_wdir / "themeColors.js", [
    (r"export const NODE_COLORS(: string\[\])? = \[\n[\s\S]*?\n\]\n",  # v1.4.13~ TypeScript (: string[])
     "export const NODE_COLORS\\1 = [ // MOAVI: 브랜드 블루·청록부터\n"
     "  '#1668E3', '#14B8A6', '#38BDF8', '#F59E0B',\n"
     "  '#22C55E', '#0A5BD8', '#0D9488', '#0EA5E9',\n"
     "  '#EAB308', '#84CC16', '#2563EB', '#06B6D4',\n"
     "  '#64748B', '#F97316', '#EC4899', '#8B5CF6',\n"
     "]\n",
     "MOAVI: 브랜드 블루·청록부터"),
])
#   ⑤ 대시보드 위젯 상태 색 통일 — 위젯마다 옛 Material(#4caf50…)·Tailwind(#22c55e…) 색을 따로 적어 써서 초록·주황·빨강이
#      카드마다 달랐음 → MOAVI 테마 상태 색 하나로 (정상 #16A34A · 주의 #D97706 · 위험 #DC2626 · 중립 #94A3B8, 정보는 MOAVI 블루)
#      '#4caf5080' 처럼 뒤에 투명도 두 자리가 붙은 색도 같이. MOAVI 위젯(Moavi*.jsx)은 overlay 에서 같은 색을 씀
#      사용률 게이지(CPU·RAM·디스크·저장소)의 '보통' 단계는 초록 → MOAVI 블루: 초록은 '정상 상태'에만 쓰고, 사용률은 차트와 같은 블루로
#      보이다가 75% 주의·90% 위험에서만 색이 바뀜. 차트 계열의 Net In·Ceph 읽기(초록)는 상태가 아니므로 청록(RAM 과 같은 계열 색)
_STATUS_COLORS = [
    (("#4caf50", "#22c55e", "#43a047"), "#16A34A"),
    (("#ff9800", "#f59e0b", "#fb8c00"), "#D97706"),
    (("#f44336", "#ef4444", "#e53935"), "#DC2626"),
    (("#9e9e9e",), "#94A3B8"),
    (("#2196f3",), "#1668E3"),
]
for _w in sorted(_wdir.glob("*.jsx")):
    if _w.name.startswith("Moavi") or ".test." in _w.name:
        continue
    _t0 = _w.read_text(encoding="utf-8")
    _t = _t0
    for _olds, _new in _STATUS_COLORS:
        for _a in _olds:
            _t = re.sub(re.escape(_a) + r"(?=(?:[0-9A-Fa-f]{2})?(?![0-9A-Fa-f]))", _new, _t, flags=re.I)
    _t = re.sub(r"(>= 75\) return '#D97706'\s*return )'#16A34A'", r"\1'#1668E3' // MOAVI: 사용률 보통은 블루", _t)
    _t = _t.replace('name="Net In" stroke="#16A34A" fill="#16A34A"', 'name="Net In" stroke="#14B8A6" fill="#14B8A6"')
    # <MT> 는 뒤 단계(인벤토리 한국어)에서 붙으므로 있든 없든 맞춤 — 첫 실행에 바로 바뀌어야 두 번째 실행이 아무것도 바꾸지 않음(빌드 점검)
    _t = re.sub(r"(<span style=\{\{ color: )'#16A34A'(, fontWeight: 700 \}\}>(?:<MT>)?Net In)", r"\1'#14B8A6'\2", _t)
    _t = _t.replace('dataKey="read" stroke="#16A34A" fill="#16A34A"', 'dataKey="read" stroke="#14B8A6" fill="#14B8A6"')
    _t = _t.replace("<i className='ri-arrow-down-line' style={{ fontSize: '0.7143rem', color: '#16A34A' }} />", "<i className='ri-arrow-down-line' style={{ fontSize: '0.7143rem', color: '#14B8A6' }} />")
    if _t != _t0:
        _w.write_text(_t, encoding="utf-8")
        changed.append(str(_w.relative_to(ROOT)))

# 인벤토리 화면에 영어로 박혀 있던 문구(Storage Overview·Network Overview·표 머리·빈 화면 안내 등) → 한국어
#   사전 overlay lib/moavi/uiKo.ts, 표시 components/moavi/MT.tsx — 화면 언어가 English 면 원문 그대로
#   ① 글자 자리 >Storage Overview<  → <MT>Storage Overview</MT>
#   ② 문자열 속성 label="…" · label: '…' · title="…" · name: '…'  → mt('…')   (아래 대상 파일만)
#   사전에 없는 문구·기술 용어는 그대로. 이미 감싼 것은 다시 감싸지 않음
#   mt() 가 앱의 화면 언어를 읽을 수 있게 LocaleContext 를 내보냄 (서버 렌더·언어 전환 후 새로 고침 모두 같은 언어)
patch(FE / "src/contexts/LocaleContext.jsx", [
    (r"\nconst LocaleContext = createContext(?=[(<])", "\nexport const LocaleContext = createContext", "export const LocaleContext"),  # v1.4.13~ createContext<…>(
])


def _ui_ko_keys():
    src = (KIT / "overlay/src/lib/moavi/uiKo.ts").read_text(encoding="utf-8")
    return src.split("// ---- 확장:")
_UI_KO_RE = re.compile(r"^\s*'((?:[^'\\]|\\.)+)':\s*'", re.M)
_ui_parts = _ui_ko_keys()
# 아래 인벤토리 묶음은 name: '…' 까지 바꾸므로 처음 확인한 문구만, 확장 문구는 맨 아래 전체 화면 처리에서
_UI_KEYS = sorted((m.group(1).replace("\\'", "'") for m in _UI_KO_RE.finditer(_ui_parts[0])), key=len, reverse=True)
_UI_ALL = sorted((m.group(1).replace("\\'", "'") for part in _ui_parts for m in _UI_KO_RE.finditer(part)), key=len, reverse=True)
_INV = "src/app/(dashboard)/infrastructure/inventory/"
_MT_FILES = [_INV + f for f in (
    "StorageDashboard.tsx", "NetworkDashboard.tsx", "BackupDashboard.tsx", "MigrationDashboard.tsx", "RootInventoryView.tsx",
    "InventoryTree.tsx", "InventoryDetails.tsx", "HaGroupDialog.tsx", "HaRuleDialog.tsx", "CreateVmDialog.tsx", "BackupJobsPanel.tsx",
    "components/StorageDetailPanel.tsx", "components/NetworkDetailPanel.tsx", "components/StorageIntermediatePanel.tsx",
    "components/InventorySummary.tsx", "components/CephTopology.tsx", "components/PbsServerPanel.tsx", "components/UsageBar.tsx",
    "components/ExternalHypervisorDashboard.tsx", "components/StorageContentGroup.tsx", "components/InventoryDialogs.tsx",
    "components/TreeDialogs.tsx",
)]
# 문자열 속성은 표시용인 화면만 (데이터 키로 쓰는 곳이 없는 것을 확인한 파일)
_MT_PROP_FILES = {_INV + f for f in (
    "StorageDashboard.tsx", "NetworkDashboard.tsx", "BackupDashboard.tsx", "RootInventoryView.tsx",
    "components/StorageDetailPanel.tsx", "components/NetworkDetailPanel.tsx", "components/StorageIntermediatePanel.tsx",
    "components/InventorySummary.tsx", "components/PbsServerPanel.tsx", "components/ExternalHypervisorDashboard.tsx",
)}
for _rel in _MT_FILES:
    _p = fe_path(FE / _rel)
    if not _p.exists():
        print(f"::warning::{_rel}: 파일 없음 — 한국어 문구 생략")
        continue
    _t = _p.read_text(encoding="utf-8")
    _o = _t
    for _k in _UI_KEYS:
        _e = re.escape(_k)
        # ① 글자 자리: 앞이 '>' (단 <MT> 바로 뒤가 아님), 뒤가 '<' — 앞뒤 공백·줄바꿈 유지
        _t = re.sub(r"(?<!<MT)(?<![=\w])>(\s*)" + _e + r"(\s*)<(?![=])", lambda m, k=_k: f">{m.group(1)}<MT>{k}</MT>{m.group(2)}<", _t)
        if _rel in _MT_PROP_FILES:
            _q = _k.replace("'", "\\'")
            _t = re.sub(r"\b(label|title|name)=\"" + _e + "\"", lambda m, q=_q: f"{m.group(1)}={{mt('{q}')}}", _t)
            _t = re.sub(r"\b(label|title|name): '" + _e + "'", lambda m, q=_q: f"{m.group(1)}: mt('{q}')", _t)
            _t = re.sub(r"\b(label|title|name): \"" + _e + "\"", lambda m, q=_q: f"{m.group(1)}: mt('{q}')", _t)
    # 노드 요약의 'RAM usage (KSM: …)' 템플릿 문자열
    if _rel.endswith("InventorySummary.tsx"):
        _t = _t.replace("`RAM usage (KSM: ${", "`${mt('RAM usage')} (KSM: ${").replace(': "RAM usage"}', ": mt('RAM usage')}")
    if _t != _o:
        _need = [n for n, pat in (("MT", "<MT>"), ("mt", "mt('")) if pat in _t]
        if "from '@/components/moavi/MT'" not in _t and _need:
            _m = re.search(r"^import [^\n]*\n", _t, re.M)
            _imp = "import { " + ", ".join(_need) + " } from '@/components/moavi/MT' // MOAVI: 영어로 박힌 문구의 한국어 표시\n"
            _t = _t[:_m.start()] + _imp + _t[_m.start():] if _m else _imp + _t
        elif "from '@/components/moavi/MT'" in _t:
            # 이미 import 가 있으면 필요한 이름을 맞춤
            _t = re.sub(r"import \{[^}]*\} from '@/components/moavi/MT'", "import { " + ", ".join(_need) + " } from '@/components/moavi/MT'", _t, count=1)
        _p.write_text(_t, encoding="utf-8")
        changed.append(str(_p.relative_to(ROOT)))

# 화면 전체에서 코드에 영어로 박힌 문구 → 한국어 (사전에 있는 문구만, 영어 화면은 원문 그대로)
#   글자 자리 >Name< → <MT>Name</MT>  /  JSX 속성 label="Name" → label={mt('Name')}
#   건드리지 않음: 데이터로 쓰이는 name·value·key, 테스트, API, MOAVI 자체 화면, HTML 문자열을 만드는 파일
_ALL_E = "|".join(re.escape(k) for k in _UI_ALL)
# 'x > Port < y' 비교식은 제외: '>' 앞이 '글자+공백 하나'면 태그 끝이 아님
_TXT_RE = re.compile(r"(?<!<MT)(?<!=)(?<![^\s] )>(\s*)(" + _ALL_E + r")(\s*)<(?![=])")
_ATTR_RE = re.compile(r"(?<![\w-])(label|title|placeholder|helperText|aria-label)=(\"|')(" + _ALL_E + r")\2(?=[\s/>])")
_SERVER_FILE = re.compile(r"/(page|layout|loading|not-found|template|default)\.(tsx|jsx)$")


def _ko_text(m):
    s = m.string
    open_at = s.rfind("<", 0, m.start())
    tag = re.match(r"<\s*([A-Za-z.]+)", s[open_at:m.start()] + " ")
    name = tag.group(1) if tag else ""
    if name in ("code", "pre", "kbd", "style", "script", "textarea"):
        return m.group(0)
    k = m.group(2)
    if name in ("option", "title"):  # 안에 컴포넌트를 넣을 수 없는 태그
        return ">" + m.group(1) + "{mt('" + k.replace("'", "\\'") + "')}" + m.group(3) + "<"
    return ">" + m.group(1) + "<MT>" + k + "</MT>" + m.group(3) + "<"


def _ko_attr(m):
    return m.group(1) + "={mt('" + m.group(3).replace("'", "\\'") + "')}"


for _root in ("src/app", "src/components"):
    for _p in sorted((FE / _root).rglob("*")):
        if _p.suffix not in (".tsx", ".jsx") or ".test." in _p.name:
            continue
        _rel = _p.relative_to(FE).as_posix()
        if "/api/" in _rel or "/moavi/" in _rel or _rel.endswith("/MT.tsx"):
            continue
        _o = _p.read_text(encoding="utf-8")
        _client = re.match(r"\s*(?://[^\n]*\n\s*)*['\"]use client['\"]", _o) is not None
        if _SERVER_FILE.search("/" + _rel) and not _client:
            continue
        if "document.write" in _o or "innerHTML" in _o or "srcDoc" in _o or "<!DOCTYPE" in _o:
            continue
        _t = _ATTR_RE.sub(_ko_attr, _TXT_RE.sub(_ko_text, _o))
        if _p.name == "error.tsx":  # 오류 화면은 번역 공급자 없이 그려질 수 있어 mt() 만
            _t = re.sub(r"<MT>([^<]+)</MT>", lambda m: "{mt('" + m.group(1).replace("'", "\\'") + "')}", _t)
        if _t == _o:
            continue
        _need = [n for n, pat in (("MT", "<MT>"), ("mt", "mt('")) if pat in _t]
        if "from '@/components/moavi/MT'" in _t:
            _t = re.sub(r"import \{[^}]*\} from '@/components/moavi/MT'", "import { " + ", ".join(_need) + " } from '@/components/moavi/MT'", _t, count=1)
        else:
            _m = re.search(r"^import [^\n]*\n", _t, re.M)
            _imp = "import { " + ", ".join(_need) + " } from '@/components/moavi/MT' // MOAVI: 영어로 박힌 문구의 한국어 표시\n"
            _t = _t[:_m.start()] + _imp + _t[_m.start():] if _m else _imp + _t
        _p.write_text(_t, encoding="utf-8")
        changed.append(str(_p.relative_to(ROOT)))

# 외부에 보이는 이름 (지표·syslog·Grafana·API 문서·노드의 설정/로그 파일) → moavi
#   그대로 두는 것: 오케스트레이터가 쓰는 값(proxcenter-replica, HA 백업 경로)일 수 있는 것, 이전 작업의 임시 파일(다운로드 주소와 섞임)
_METRIC_RE = r"\bproxcenter_(?=(?:node|vm|pbs|storage|cluster|backup|up|build)(?:_|\b))"
for _root in ("src/lib/metrics", "src/app/api/v1/public", "src/components/settings/api-reference"):
    if (FE / _root).exists():
        for _p in sorted((FE / _root).rglob("*")):
            if _p.suffix in (".ts", ".tsx") and ".test." not in _p.name:
                sub_file(_p, _METRIC_RE, "moavi_")
sub_file(FE / "src/lib/api-tokens/allowlist/monitoring.ts", _METRIC_RE, "moavi_")  # API 문서에 보이는 설명
_pub = FE / "public"
for _p in sorted((_pub / "integrations").glob("*")) if (_pub / "integrations").exists() else []:
    if _p.suffix in (".json", ".yml"):
        sub_file(_p, _METRIC_RE, "moavi_")
        sub_file(_p, r"\bproxcenter\b", "moavi")
    if "proxcenter" in _p.name:
        _p.rename(_p.with_name(_p.name.replace("proxcenter", "moavi")))
        changed.append(str(_p.relative_to(ROOT)))
_spec = _pub / "openapi/proxcenter-public-api.json"
if _spec.exists():
    sub_file(_spec, _METRIC_RE, "moavi_")
    _spec.rename(_spec.with_name("moavi-public-api.json"))
    changed.append(str(_spec.relative_to(ROOT)))
sub_file(FE / "src/components/settings/api-reference/ApiReferenceViewer.tsx", r"/openapi/proxcenter-public-api\.json", "/openapi/moavi-public-api.json")
_sl = FE / "src/lib/syslog/format.ts"
sub_file(_sl, r"SYSLOG_SD_ID = 'proxcenter@", "SYSLOG_SD_ID = 'moavi@")
sub_file(_sl, r"SYSLOG_APP_NAME = 'proxcenter'", "SYSLOG_APP_NAME = 'moavi'")
_up = FE / "src/app/api/v1/connections/[id]/nodes/[node]/upgrade/route.ts"
sub_file(_up, r"/var/log/proxcenter-upgrade\.", "/var/log/moavi-upgrade.")
_vd = FE / "src/lib/migration/warm/vddk-provision.ts"
if _vd.exists():
    # 새 이름으로 만들기 전에 예전 이름 파일을 지움 — apt 소스가 두 벌이면 경고가 남
    sub_file(_vd, r"(> /etc/apt/sources\.list\.d/)proxcenter-nonfree\.list", r"\1moavi-nonfree.list; rm -f /etc/apt/sources.list.d/proxcenter-nonfree.list")
    sub_file(_vd, r"> /etc/modules-load\.d/proxcenter-nbd\.conf", "> /etc/modules-load.d/moavi-nbd.conf; rm -f /etc/modules-load.d/proxcenter-nbd.conf")
    sub_file(_vd, r"> /etc/modprobe\.d/proxcenter-nbd\.conf", "> /etc/modprobe.d/moavi-nbd.conf; rm -f /etc/modprobe.d/proxcenter-nbd.conf")
for _lang in ("ko.json", "en.json"):
    sub_file(FE / "src/messages" / _lang, r"/etc/apt/sources\.list\.d/proxcenter-nonfree\.list", "/etc/apt/sources.list.d/moavi-nonfree.list")

# 노드·원본 하이퍼바이저·게스트에 남는 이름(임시 파일, 소켓, 스냅샷, 태그, 디렉터리)은 moavi — ProxCenter 이름을 남기지 않음.
# 예전 이름은 정리용으로만 남김 (LEGACY 상수, (moavi|proxcenter) 패턴) → 그 줄은 건드리지 않음
_MIG_KEEP = ("LEGACY", "moavi|proxcenter", "proxcenter-${j}", "9000 nbdkit", "/tmp/proxcenter-vddk-${JOB_OLD}-*", "proxcenter-orchestrator", "adminsyspro/")
for _f in sorted((FE / "src/lib/migration").rglob("*.ts")):
    if _f.name.startswith(("vddk-provision", "virt-v2v-backport")):
        continue
    _t = _f.read_text(encoding="utf-8")
    _n = "".join(l if any(k in l for k in _MIG_KEEP) else l.replace("proxcenter-", "moavi-").replace("/var/lib/proxcenter", "/var/lib/moavi")
                 for l in _t.splitlines(keepends=True))
    if _n != _t:
        _f.write_text(_n, encoding="utf-8")
        changed.append(str(_f.relative_to(ROOT)))
if _vd.exists():
    sub_file(_vd, r'echo "proxcenter: ', 'echo "moavi: ')
    sub_file(_vd, r"\.proxcenter-openvddk\.", ".moavi-openvddk.")
    sub_file(_vd, r"\$LVMCONF\.proxcenter-bak", "$LVMCONF.moavi-bak")
    sub_file(_vd, r"chmod 0644 /etc/modules-load\.d/proxcenter-nbd\.conf /etc/modprobe\.d/proxcenter-nbd\.conf", "chmod 0644 /etc/modules-load.d/moavi-nbd.conf /etc/modprobe.d/moavi-nbd.conf")
    sub_file(_vd, r"SCRIPT_REASON = /\^proxcenter: ", "SCRIPT_REASON = /^(?:moavi|proxcenter): ")
    sub_file(_vd, r'export const CONTRIB_LIST = "/etc/apt/sources\.list\.d/proxcenter-contrib\.list"', 'export const CONTRIB_LIST = "/etc/apt/sources.list.d/moavi-contrib.list"\nexport const LEGACY_CONTRIB_LIST = "/etc/apt/sources.list.d/proxcenter-contrib.list"')
    sub_file(_vd, r'export const LEGACY_NONFREE_LIST = "/etc/apt/sources\.list\.d/proxcenter-nonfree\.list"\n(?![\s\S]*export const NONFREE_LIST)', 'export const LEGACY_NONFREE_LIST = "/etc/apt/sources.list.d/proxcenter-nonfree.list"\nexport const NONFREE_LIST = "/etc/apt/sources.list.d/moavi-nonfree.list"\n')
    sub_file(_vd, r"    `if \[ -f \$\{LEGACY_NONFREE_LIST\} \]; then chmod 0644 \$\{LEGACY_NONFREE_LIST\}; fi`,\n",
             "    `if [ -f ${LEGACY_NONFREE_LIST} ]; then mv -f ${LEGACY_NONFREE_LIST} ${NONFREE_LIST}; fi`,\n"
             "    `if [ -f ${NONFREE_LIST} ]; then chmod 0644 ${NONFREE_LIST}; fi`,\n"
             "    `if [ -f ${LEGACY_CONTRIB_LIST} ]; then mv -f ${LEGACY_CONTRIB_LIST} ${CONTRIB_LIST}; chmod 0644 ${CONTRIB_LIST}; fi`,\n")
for _m in sorted((FE / "src/messages").glob("*.json")):
    sub_file(_m, r"/etc/apt/sources\.list\.d/proxcenter-contrib\.list", "/etc/apt/sources.list.d/moavi-contrib.list")

# 고객이 받는 파일에 남은 옛 이름: Prometheus 설정 파일의 설명, API 문서의 서버 주소 자리
_scrape = _pub / "integrations/prometheus-scrape-config.yml"
if _scrape.exists():
    sub_file(_scrape, r"ProxCenter", "MOAVI")
for _f in (_pub / "openapi/moavi-public-api.json", FE / "src/lib/api-tokens/openapi.ts", FE / "src/components/settings/api-reference/ApiReferenceViewer.tsx"):
    if _f.exists():
        sub_file(_f, r"proxcenterBaseUrl", "moaviBaseUrl")
        sub_file(_f, r"proxcenter\.example\.com", "moavi.example.com")

# 표 아래 'Rows per page'·DataGrid 기본 문구: MUI 한국어 언어팩 (화면 언어가 ko 일 때만, English 는 원문)
patch(FE / "src/components/theme/index.jsx", [
    (r"import \{ useMemo \} from 'react'\n", "import { useContext, useMemo } from 'react'\n", "useContext, useMemo"),
    (r"(import \{ deepmerge \} from '@mui/utils'\n)",
     r"\1import { koKR as muiKoKR } from '@mui/material/locale'" + "\n"
     r"import { koKR as gridKoKR } from '@mui/x-data-grid/locales'" + "\n"
     r"import { LocaleContext } from '@/contexts/LocaleContext'" + "\n",
     "gridKoKR } from"),
    (r"(\n[ \t]*const theme = useMemo\(\(\) => \{)",
     "\n  const moaviLocale = useContext(LocaleContext).locale  // MOAVI: 표 기본 문구 언어\n" + r"\1",
     "const moaviLocale ="),
    (r"return createTheme\(coreTheme\)(\n[^\n]*\n[ \t]*\}, \[)",
     r"return moaviLocale === 'ko' ? createTheme(coreTheme, muiKoKR, gridKoKR) : createTheme(coreTheme)\1moaviLocale, ",
     "createTheme(coreTheme, muiKoKR"),
])

# 라이트·다크 어느 쪽에서도 글자가 또렷하게 (2026-12-27 전체 화면 점검: 라이트는 흐린 회색·밝은 초록/주황 글자,
#   다크는 남색 위 파랑·빨강 글자가 대비 4.5:1 미만)
#   ① 주색(색상 프리셋·브랜딩 색 포함)·상태색(성공·경고·오류·정보)을 그 모드 바탕과 대비 4.5:1 이상으로 맞추고,
#      채운 칩·단추 위 글자는 흰색·짙은 남색 중 더 또렷한 쪽 (lib/moavi/theme/readableColor.ts)
patch(FE / "src/components/theme/index.jsx", [
    (r"(import \{ resolveHexColor \} from '@/lib/theme/hexColor'\n)",
     r"\1import { readablePaletteColor, MOAVI_STATUS_BASE, MOAVI_DARK_BACKGROUNDS } from '@/lib/moavi/theme/readableColor' // MOAVI: 글자 대비" + "\n",
     "MOAVI: 글자 대비"),
    (r"(\n[ \t]*)const lightPalette = \{\n[ \t]*primary: \{\n[ \t]*main: effectivePrimaryColor,\n[ \t]*light: lighten\(effectivePrimaryColor, 0\.2\),\n[ \t]*dark: darken\(effectivePrimaryColor, 0\.1\)\n[ \t]*\},\n",
     r"\1// MOAVI: 주색·상태색을 바탕과 대비 4.5:1 이상으로 (라이트는 진하게, 다크는 밝게) — 어느 테마·색상에서도 글자가 읽히게"
     r"\1const moaviPal = (base, bgs) => {"
     r"\1  const c = readablePaletteColor(base, bgs)"
     r"\1  return { ...c, light: lighten(c.main, 0.2), dark: darken(c.main, 0.1) }"
     r"\1}"
     r"\1const moaviStatus = bgs => Object.fromEntries(Object.entries(MOAVI_STATUS_BASE).map(([k, v]) => [k, moaviPal(v, bgs)]))"
     r"\1const moaviLightBgs = [lightBg.colors.paper, lightBg.colors.body]"
     r"\1const lightPalette = {"
     r"\1  primary: moaviPal(effectivePrimaryColor, moaviLightBgs),"
     r"\1  ...moaviStatus(moaviLightBgs),"
     "\n",
     "const moaviLightBgs ="),
    (r"(\n[ \t]*dark: \{\n[ \t]*palette: \{\n([ \t]*))primary: \{\n[ \t]*main: effectivePrimaryColor,\n[ \t]*light: lighten\(effectivePrimaryColor, 0\.2\),\n[ \t]*dark: darken\(effectivePrimaryColor, 0\.1\)\n[ \t]*\}\n",
     r"\1primary: moaviPal(effectivePrimaryColor, MOAVI_DARK_BACKGROUNDS), // MOAVI: 남색 바탕에서도 읽히게" + "\n"
     r"\2...moaviStatus(MOAVI_DARK_BACKGROUNDS)" + "\n",
     "moaviPal(effectivePrimaryColor, MOAVI_DARK_BACKGROUNDS)"),
])
#   글꼴(Paperlogy) 보통 굵기는 Windows 100% 화면의 흰 바탕에서 획이 가늘어 작은 글자가 흐려 보임
#   → 라이트 모드에서만 글자 획을 아주 조금(0.2px) 굵게 (어두운 바탕에서는 밝은 글자가 번져 보여 넣지 않음)
#   2026-12-28: 위 보정은 뺌 — Pretendard 는 보통 굵기도 흰 바탕에서 또렷하고, 0.2px 를 더하면 글자가 뭉툭하고 두꺼워 보임
#   upstream 시험(#754)은 고른 색이 그대로 주색이길 기대 → 고른 색을 같은 대비 맞춤에 넣은 값과 비교
patch(FE / "src/components/theme/brandingPrimaryColor.test.tsx", [
    (r"(import \{ useTheme \} from '@mui/material/styles'\n)",
     r"\1import { readablePaletteColor } from '@/lib/moavi/theme/readableColor' // MOAVI: 주색 대비 맞춤" + "\n"
     r"import { getLightBackground } from '@configs/lightBackgroundConfig'" + "\n"
     r"const moaviBg = getLightBackground('neutral').colors" + "\n"
     r"const moaviReadable = (c: string) => readablePaletteColor(c, [moaviBg.paper, moaviBg.body]).main" + "\n",
     "MOAVI: 주색 대비 맞춤"),
])
sub_file(FE / "src/components/theme/brandingPrimaryColor.test.tsx",
         r"expect\(resolvedPrimary\(\)\)\.toBe\('(#[0-9A-F]{6})'\)", r"expect(resolvedPrimary()).toBe(moaviReadable('\1'))")
#   ② 보조·흐린 글자(text.secondary·disabled)는 위 colorSchemes 패치에서 바로 진하게(라이트)·밝게(다크)
#   ③ 대시보드 위젯 공용 글자색도 같은 기준 (라이트 흐린 글자 #94A3B8 은 흰 바탕 2.6:1)
patch(FE / "src/components/dashboard/widgets/themeColors.js", [
    (r"    textSecondary: isDark \? '#A9B4C8' : '#3E4C63',\n    textMuted: isDark \? '#8C98AE' : '#5B6780',\n    textFaint: isDark \? '#5F6C84' : '#94A3B8',\n",
     "    textSecondary: isDark ? '#BCC6D8' : '#2C394D',\n"
     "    textMuted: isDark ? '#A0ACC1' : '#4C576B',\n"
     "    textFaint: isDark ? '#95A2B9' : '#566176', // MOAVI: 흐린 글자도 4.5:1 이상\n",
     "MOAVI: 흐린 글자도 4.5:1 이상"),
])

# 세션 화면: 번역 파일에 영어로 남은 문구
for _k, _en, _ko in (
    ("cardTitle", "Active sessions", "활성 세션"),
    ("empty", "No active sessions.", "활성 세션이 없습니다."),
    ("currentChip", "This device", "이 기기"),
    ("ipLabel", "IP address", "IP 주소"),
    ("lastActiveLabel", "Last active", "마지막 활동"),
    ("signedInLabel", "Signed in", "로그인 시각"),
    ("revokeButton", "Sign out", "로그아웃"),
    ("revokeConfirmTitle", r"Sign out this session\?", "이 세션을 로그아웃할까요?"),
    ("revokeAllButton", "Sign out other sessions", "다른 세션 로그아웃"),
    ("columnHeader", "Sessions", "세션"),
    ("adminRevokeMenu", "Revoke sessions", "이 사용자의 모든 세션 종료"),
    ("adminAllTab", "All sessions", "전체 세션"),
    ("adminAllEmptyTitle", "No active sessions", "활성 세션 없음"),
    ("userHeader", "User", "사용자"),
    ("tenantHeader", "Tenant", "테넌트"),
    ("deviceHeader", "Device", "기기"),
    ("adminRevokeOneMenu", "Revoke session", "이 세션만 종료"),
    ("adminRevokeEveryButton", "Revoke all sessions", "전체 세션 종료"),
    ("adminRevokeEveryConfirmTitle", r"Revoke every session\?", "모든 세션을 종료할까요?"),
):
    sub_file(FE / "src/messages/ko.json", '"%s": "%s"' % (_k, _en), '"%s": "%s"' % (_k, _ko))

# 스토리지 종류 'Directory' (표시 이름 표 안에 있어 글자 자리 감싸기로는 못 잡음)
for _rel, _pat, _imp in (
    ("src/app/(dashboard)/infrastructure/inventory/components/StorageDetailPanel.tsx", r"dir: 'Directory'", "dir: mt('Directory')"),
    ("src/app/(dashboard)/infrastructure/inventory/helpers.ts", r"dir: 'Directory'", "dir: mt('Directory')"),
):
    patch(FE / _rel, [
        (_pat, _imp, "mt('Directory')"),
        (r"\A((?:['\"]use client['\"];?[ \t]*\n)?)", r"\1import { mt } from '@/components/moavi/MT'" + "\n", "mt } from '@/components/moavi/MT'"),
    ])

# PBS 테이프 백업 작업 '지금 실행' 이 실패하던 것 (PBS 자체 일정은 정상)
#   원래: POST /tape/backup 에 본문 { id } — 이 주소는 '데이터스토어를 테이프 풀로 바로 백업'(store·pool·drive 필수)이라 작업 ID 를 받지 않음
#   PBS API 의 저장된 테이프 작업 실행은 POST /tape/backup/{id} (동기화·검증 작업의 /admin/sync/{id}/run 과 같은 방식)
patch(FE / "src/app/api/v1/pbs/[id]/jobs/tape/[jobId]/run/route.ts", [
    (r"pbsFetch<any>\(conn, `/tape/backup`, \{\n([ \t]*)method: 'POST',\n[ \t]*headers: \{ 'Content-Type': 'application/json' \},\n[ \t]*body: JSON\.stringify\(\{ id: jobId \}\)\n([ \t]*)\}\)",
     r"pbsFetch<any>(conn, `/tape/backup/${encodeURIComponent(jobId)}`, {  // MOAVI: 저장된 테이프 작업 실행 (PBS API)" + "\n"
     r"\1method: 'POST'" + "\n"
     r"\2})",
     "`/tape/backup/${encodeURIComponent(jobId)}`"),
])

# PBS GC(가비지 컬렉션) 일정: 백업 > PBS 작업에서 GC 는 목록·'지금 실행'만 있고 일정을 바꿀 수 없던 것
#   일정은 데이터스토어 설정(/config/datastore/{store} 의 gc-schedule)에 있는데 /admin/datastore/{store}/gc(상태)에서 읽어 늘 비어 보였음
#   → 목록: 설정의 gc-schedule + /admin/gc(PBS 3.1+, 다음·마지막 실행) / 편집: overlay api/v1/pbs/[id]/jobs/gc/[jobId] (PUT)
patch(FE / "src/app/api/v1/pbs/[id]/jobs/route.ts", [
    (r"(\n([ \t]*)// Récupérer la GC config pour chaque datastore\n)",
     r"\n\2// MOAVI: GC 작업 상태(다음·마지막 실행) — PBS 3.1+ 의 /admin/gc, 없으면 빈 목록" + "\n"
     r"\2const moaviGcJobs = await pbsFetch<any[]>(conn, '/admin/gc').then(r => (Array.isArray(r) ? r : [])).catch(() => [] as any[])" + "\n\\1",
     "const moaviGcJobs"),
    (r"\n([ \t]*)return \{ datastore: store, \.\.\.gcStatus \}\n",
     r"\n\1// MOAVI: GC 일정은 데이터스토어 설정의 gc-schedule (/gc 상태에는 없음)" + "\n"
     r"\1const dsCfg = await pbsFetch<any>(conn, `/config/datastore/${encodeURIComponent(store)}`).catch(() => null)" + "\n"
     r"\1const gcJob = moaviGcJobs.find((j: any) => j?.store === store) || {}" + "\n"
     r"\1return { datastore: store, ...gcStatus, ...gcJob, schedule: dsCfg ? (dsCfg['gc-schedule'] || null) : (gcJob.schedule ?? gcStatus?.schedule ?? null) }" + "\n",
     "const dsCfg = await pbsFetch"),
])
patch(FE / "src/app/(dashboard)/operations/backups/BackupJobsTabs.jsx", [
    (r"const canEdit = \['sync', 'verify', 'prune', 'tape'\]\.includes\(jobType\)",
     "const canEdit = ['sync', 'verify', 'prune', 'tape', 'gc'].includes(jobType) // MOAVI: GC 일정 편집",
     "'tape', 'gc'].includes(jobType) // MOAVI: GC 일정 편집"),
] + ([
    (r"(\n([ \t]*): dialogType === 'tape' \? 'tape'\n)",
     r"\1\2: dialogType === 'gc' ? 'gc' // MOAVI: GC 일정 (데이터스토어 설정)" + "\n",
     "dialogType === 'gc' ? 'gc' // MOAVI"),
] if UP < (1, 4, 13) else [  # v1.4.13~ (TypeScript): 저장 주소 함수·대화상자 종류·폼 타입에 gc 추가
    (r"\['sync', 'verify', 'tape'\]\.includes\(type\) \? type : 'prune'\)",
     "['sync', 'verify', 'tape', 'gc'].includes(type) ? type : 'prune') // MOAVI: GC 일정 (데이터스토어 설정)",
     "'tape', 'gc'].includes(type) ? type : 'prune') // MOAVI"),
    (r"(type PbsDialogType = 'sync' \| 'verify' \| 'prune' \| 'tape')\n", r"\1 | 'gc' // MOAVI: GC 일정" + "\n", "| 'tape' | 'gc' // MOAVI"),
    (r"(\n  latestOnly: boolean\n)", r"\1  gcEnabled?: boolean // MOAVI: 자동 GC 켜짐 여부" + "\n", "gcEnabled?: boolean // MOAVI"),
]) + [
    (r"(\n([ \t]*)latestOnly: job\.latestOnly \|\| false)\n",
     r"\1," + "\n" r"\2gcEnabled: job.type === 'gc' ? !!job.schedule : true // MOAVI: 자동 GC 켜짐 여부" + "\n",
     "gcEnabled: job.type === 'gc'"),
    # GC 는 데이터스토어 전체 — 네임스페이스·설명 없음, 데이터스토어는 바꿀 수 없음
    (r"(\n([ \t]*)<FormControl fullWidth size=\"small\")(>\n[ \t]*<InputLabel>\{t\('backups\.datastore'\)\}</InputLabel>)",
     r"\1 disabled={dialogType === 'gc'}\3",
     "<FormControl fullWidth size=\"small\" disabled={dialogType === 'gc'}>"),
    (r"(\n([ \t]*)<TextField\n[ \t]*size=\"small\"\n[ \t]*label=\{t\('backups\.namespace'\)\}\n[ \t]*value=\{formData\.ns\}\n[^\n]*\n[ \t]*placeholder=\"production/web\"\n[ \t]*/>)",
     r"\n\2{dialogType !== 'gc' && ( // MOAVI: GC 는 데이터스토어 전체 (네임스페이스 없음)\1\n\2)}",
     "GC 는 데이터스토어 전체 (네임스페이스 없음)"),
    (r"(placeholder=\"production/web\"\n[\s\S]*?\{t\('backups\.scheduleSection'\)\}\n[ \t]*</Typography>\n)([ \t]*)(<BackupSchedulePicker\n[ \t]*value=\{formData\.schedule\}\n[ \t]*onChange=[^\n]*\n)[ \t]*/>\n",
     r"\1\2{dialogType === 'gc' && ( // MOAVI: 자동 GC 켜기/끄기" + "\n"
     r"\2  <FormControlLabel" + "\n"
     r"\2    control={<Switch checked={formData.gcEnabled !== false} onChange={(e) => setFormData(prev => ({ ...prev, gcEnabled: e.target.checked }))} />}" + "\n"
     r"\2    label={t('backups.moaviGcEnabled')}" + "\n"
     r"\2  />" + "\n"
     r"\2)}" + "\n"
     r"\2\3\2  disabled={dialogType === 'gc' && formData.gcEnabled === false}" + "\n"
     r"\2/>" + "\n"
     r"\2{dialogType === 'gc' && (" + "\n"
     r"\2  <Typography variant='caption' sx={{ display: 'block', mt: 0.5, color: 'text.secondary' }}>{t('backups.moaviGcHint')}</Typography>" + "\n"
     r"\2)}" + "\n",
     "t('backups.moaviGcEnabled')"),
    (r"(placeholder=\"production/web\"[\s\S]*?</Box>\n\n)([ \t]*)(<TextField\n[ \t]*size=\"small\"\n[ \t]*label=\{t\('network\.comment'\)\}\n[^\n]*\n[^\n]*\n[ \t]*/>)",
     r"\1\2{dialogType !== 'gc' && ( // MOAVI: GC 설정에는 설명 없음" + "\n" r"\2\3" + "\n" r"\2)}",
     "GC 설정에는 설명 없음"),
])
_GC_KEYS = {
    "ko.json": {"moaviGcEnabled": "자동 GC(가비지 컬렉션) 사용",
                "moaviGcHint": "GC 는 데이터스토어 전체에서 더 이상 쓰지 않는 백업 조각(청크)을 지워 공간을 돌려받습니다. 정리(Prune) 뒤에 돌아야 공간이 줄어듭니다. PBS 토큰에 Datastore.Modify 권한이 필요합니다."},
    "en.json": {"moaviGcEnabled": "Automatic garbage collection",
                "moaviGcHint": "GC removes unused chunks across the whole datastore to reclaim space. It frees space only after prune. The PBS token needs the Datastore.Modify privilege."},
}
for _lang in ("ko.json", "en.json", "de.json", "es.json", "fr.json", "zh-CN.json"):
    _keys = _GC_KEYS.get(_lang, _GC_KEYS["en.json"])
    _ins = "".join(f'"{k}": "{v}",\\n\\2' for k, v in _keys.items())
    patch(FE / "src/messages" / _lang, [
        (r'(\n  "backups": \{\n)(\s*)', r"\1\2" + _ins, '"moaviGcEnabled": "'),
    ])

# 백업 콘솔: 데이터스토어 상세 (detail=1, 관리자만). 없으면 기존 응답 그대로. verbose 의 counts 는 { groups, snapshots } 모양이라 개수로 바꿈
patch(FE / "src/app/api/v1/pbs/[id]/datastores/route.ts", [
    (r"(    // Enrichir chaque datastore avec des infos supplémentaires\n)",
     "    // MOAVI: 데이터 절감 배수·마지막 GC·백업 대상 수 (테넌트에게는 데이터스토어 전체 수치를 주지 않음)\n"
     "    const moaviDetail = access.kind === 'admin' && new URL(req.url).searchParams.get('detail') === '1'\n"
     r"\1",
     "moaviDetail"),
    (r"(            status = await pbsFetch<any>\(conn, `/admin/datastore/\$\{encodeURIComponent\(storeName\)\}/status)`\)\n",
     r"\1${moaviDetail ? '?verbose=true' : ''}`)" "\n"
     "            if (moaviDetail && status) {\n"
     "              const counts = status.counts || {}\n"
     "              status.counts = { vm: counts.vm?.groups ?? 0, ct: counts.ct?.groups ?? 0, host: counts.host?.groups ?? 0 }\n"
     "              const gcJob = await pbsFetch<any>(conn, `/admin/datastore/${encodeURIComponent(storeName)}/gc`).catch(() => null)\n"
     "              status['gc-status'] = { ...(status['gc-status'] || {}), ...(gcJob || {}) }\n"
     "            }\n",
     "?verbose=true"),
    # 백업 화면 속도: verbose 상태는 PBS 가 저장소를 훑어 느림 → 연결·저장소별로 캐시 (overlay lib/moavi/pbsStoreDetailCache.ts)
    #   대시보드와 기존 화면이 같은 상세를 동시에 불러도 PBS 에는 한 번만, 1분 안에는 다시 묻지 않고 30분까지는 예전 값을 먼저 줌
    (r'(import \{ pbsFetch \} from "@/lib/proxmox/pbs-client"\n)',
     r'\1import { moaviStoreDetail } from "@/lib/moavi/pbsStoreDetailCache" // MOAVI' "\n",
     "@/lib/moavi/pbsStoreDetailCache"),
    (r"            status = await pbsFetch<any>\(conn, `/admin/datastore/\$\{encodeURIComponent\(storeName\)\}/status\$\{moaviDetail \? '\?verbose=true' : ''\}`\)\n"
     r"            if \(moaviDetail && status\) \{\n"
     r"(              const counts = status\.counts \|\| \{\}\n"
     r"              status\.counts = .*\n"
     r"              const gcJob = .*\n"
     r"              status\['gc-status'\] = .*\n)"
     r"            \}\n",
     "            status = moaviDetail\n"
     "              ? await moaviStoreDetail(`${id}|${storeName}`, async () => {\n"
     "                  const detail = await pbsFetch<any>(conn, `/admin/datastore/${encodeURIComponent(storeName)}/status?verbose=true`)\n"
     "                  if (detail) {\n"
     "                    const counts = detail.counts || {}\n"
     "                    detail.counts = { vm: counts.vm?.groups ?? 0, ct: counts.ct?.groups ?? 0, host: counts.host?.groups ?? 0 }\n"
     "                    const gcJob = await pbsFetch<any>(conn, `/admin/datastore/${encodeURIComponent(storeName)}/gc`).catch(() => null)\n"
     "                    detail['gc-status'] = { ...(detail['gc-status'] || {}), ...(gcJob || {}) }\n"
     "                  }\n"
     "                  return detail\n"
     "                })\n"
     "              : await pbsFetch<any>(conn, `/admin/datastore/${encodeURIComponent(storeName)}/status`)\n",
     "moaviStoreDetail(`"),
])

# upstream 표 시험은 기존 화면 기준: 콘솔을 켠 뒤에도 스위치를 끈 동작을 시험 (콘솔은 그룹 행에도 최신 지점 동작을 보여 줌)
patch(FE / "src/app/(dashboard)/operations/backups/BackupGroupsTable.test.tsx", [
    (r"(import BackupGroupsTable from './BackupGroupsTable'\n)",
     r"\1" "\nvi.mock('@/lib/moavi/backupConsole', async importOriginal => ({ ...(await importOriginal<object>()), MOAVI_BACKUP_CONSOLE: false })) // MOAVI\n",
     "MOAVI_BACKUP_CONSOLE: false"),
])

# 백업 콘솔: 왼쪽 탐색 + 상단 동작 + 작업 영역 + 실행 상세, 작업·복구 마법사 (overlay components/moavi/backup, lib/moavi/backupConsole.ts)
#   lib/moavi/backupConsole.ts 의 MOAVI_BACKUP_CONSOLE 가 꺼져 있으면(정식 빌드) 기존 화면과 똑같음. 지금은 데모 빌드에서만 켜짐
#   기존 화면 조각은 그대로 두고 보기별로 감싸기만 함. 저장·복구 로직은 기존 API 사용
_BK = "src/app/(dashboard)/operations/backups/"
patch(FE / (_BK + "page.jsx"), [
    (r"(import BackupJobsTabs from '\./BackupJobsTabs'\n)",
     r"\1import MoaviBackupConsole, { MoaviBackupSection } from '@/components/moavi/backup/MoaviBackupConsole' // MOAVI: 백업 콘솔" + "\n"
     "import BackupRestoreWizard from '@/components/moavi/backup/BackupRestoreWizard'\n"
     "import { MOAVI_BACKUP_CONSOLE } from '@/lib/moavi/backupConsole'\n",
     "components/moavi/backup/MoaviBackupConsole"),
    (r"(  // KPI values\n)",
     r"  // MOAVI: 백업 콘솔의 PBS 서버 전환 (아래 목록의 서버 선택과 같은 초기화)" + "\n"
     "  const moaviSelectPbs = id => {\n"
     "    if (id === selectedPbs) return\n"
     "    setSelectedPbs(id)\n"
     "    setBackups([])\n"
     "    setPaginationModel(prev => ({ ...prev, page: 0 }))\n"
     "    setDatastoreFilter('all')\n"
     "    setNamespaceFilter('all')\n"
     "    setAvailableNamespaces([])\n"
     "  }\n\n" r"\1",
     "const moaviSelectPbs ="),
    (r"\n    <Box sx=\{\{ display: 'flex', flexDirection: 'column', gap: 2 \}\}>\n(      \{/\* Alerte si pas de PBS)",
     "\n    <MoaviBackupConsole\n"
     "      pveConnections={pveConnections}\n"
     "      pbsConnections={pbsConnections}\n"
     "      isVdcTenant={isVdcTenant}\n"
     "      canRestore={canRestoreSnapshot}\n"
     "      canRunDrill={canRunDrill}\n"
     "      totalPoints={backupStats?.total}\n"
     "      datastores={datastores}\n"
     "      selectedPbs={selectedPbs}\n"
     "      onSelectPbs={moaviSelectPbs}\n"
     "      jobCreateRequest={jobCreateRequest}\n"
     "      drillRequest={drillRequest}\n"
     "      refreshKey={coverageRefresh}\n"
     "      onJobsChanged={refreshCoverage}\n"
     "      onBrowsePoint={(pbsId, point) => { moaviSelectPbs(pbsId); setSelectedBackup(point); setDetailTab(1); setDetailOpen(true) }}\n"
     "      onDrillPoint={(pbsId, point) => { moaviSelectPbs(pbsId); setSelectedBackup(point); setDrillBackup(point) }}\n"
     "      onBulkRestore={pbsId => { moaviSelectPbs(pbsId); setBulkRestoreOpen(true) }}\n"
     "    >\n"
     r"\1",
     "<MoaviBackupConsole\n"),
    (r"\n    </Box>\n  \)\n\}\s*$", "\n    </MoaviBackupConsole>\n  )\n}\n", "</MoaviBackupConsole>"),
    (r"(      \{/\* KPIs \*/\}\n)", r"      <MoaviBackupSection view='storage'>" + "\n" r"\1", "<MoaviBackupSection view='storage'>"),
    (r"(      \{selectedPbs && <BackupTrendsChart pbsId=\{selectedPbs\} />\}\n)", r"\1      </MoaviBackupSection>" + "\n", "<BackupTrendsChart pbsId={selectedPbs} />}\n      </MoaviBackupSection>"),
    # 기존 작업 탭은 콘솔이 켜지면 쓰지 않음 (없는 보기 이름이라 그려지지 않음)
    (r"(      \{!isVdcTenant && \(pveConnections\.length > 0 \|\| pbsConnections\.length > 0\) && \(\n\s*<BackupJobsTabs)",
     r"      <MoaviBackupSection view='classic'>" + "\n" r"\1", "<MoaviBackupSection view='classic'>"),
    (r"(      \{/\* Invités couverts par aucun job)",
     r"      </MoaviBackupSection>" + "\n\n" r"      <MoaviBackupSection view='uncovered'>" + "\n" r"\1", "<MoaviBackupSection view='uncovered'>"),
    (r"(<BackupCoverageCard\n)", r"\1          defaultExpanded={MOAVI_BACKUP_CONSOLE}" + "\n", "defaultExpanded={MOAVI_BACKUP_CONSOLE}"),
    (r"(      \{/\* Filtres et liste des backups \*/\}\n)",
     r"      </MoaviBackupSection>" + "\n\n" r"      <MoaviBackupSection view='points'>" + "\n" r"\1", "<MoaviBackupSection view='points'>"),
    (r"(\n      <BackupDetailDialog\n\s*open=\{detailOpen\})", "\n      </MoaviBackupSection>\n" r"\1", "</MoaviBackupSection>\n\n      <BackupDetailDialog"),
    # 복구 버튼: 콘솔에서는 방식 선택부터 시작하는 마법사 (vDC 테넌트는 대상을 고르지 않으므로 기존 대화상자)
    (r"(\n      \{restoreOpen && selectedBackup && \(\(\) => \{\n)",
     "\n      {MOAVI_BACKUP_CONSOLE && !isVdcTenant && restoreOpen && selectedBackup && (\n"
     "        <BackupRestoreWizard\n"
     "          open\n"
     "          pbsConnections={pbsConnections}\n"
     "          initialPbsId={selectedPbs}\n"
     "          initialPoint={selectedBackup}\n"
     "          canRunDrill={canRunDrill}\n"
     "          onClose={() => setRestoreOpen(false)}\n"
     "          onBrowse={() => { setRestoreOpen(false); setDetailTab(1); setDetailOpen(true) }}\n"
     "          onDrill={(_, point) => { setRestoreOpen(false); setDrillBackup(point) }}\n"
     "        />\n"
     "      )}\n"
     "\n      {(!MOAVI_BACKUP_CONSOLE || isVdcTenant) && restoreOpen && selectedBackup && (() => {\n",
     "<BackupRestoreWizard\n"),
    (r"headerName: 'Namespace'", "headerName: t('backups.namespace')", "headerName: t('backups.namespace')"),
    # 미보호 판정 규칙 권한 전달
    (r"(      onBulkRestore=\{pbsId => \{ moaviSelectPbs\(pbsId\); setBulkRestoreOpen\(true\) \}\}\n)", r"\1      canEditCoverage={canEditCoverage}" + "\n", "canEditCoverage={canEditCoverage}\n      onBrowse" if False else "      canEditCoverage={canEditCoverage}"),
    # 데이터스토어를 추가·수정하면 목록 다시 읽기
    (r"(  useEffect\(\(\) => \{\n    if \(!selectedPbs\) return\n\n    const loadPbsMetadata)", r"  const [moaviStoresTick, setMoaviStoresTick] = useState(0) // MOAVI" + "\n" r"\1", "moaviStoresTick, setMoaviStoresTick"),
    (r"(    loadPbsMetadata\(\)\n  \}, \[selectedPbs)\]\)", r"\1, moaviStoresTick])", "[selectedPbs, moaviStoresTick]"),
    # 복구 지점 표에 데이터 절감 배수 (콘솔을 켠 빌드·관리자만. 끄면 기존 화면 그대로)
    (r"(import MoaviBackupConsole, \{ MoaviBackupSection \} from '@/components/moavi/backup/MoaviBackupConsole' // MOAVI: 백업 콘솔\n)",
     r"\1" "import { dedupLabel, useBackupText } from '@/components/moavi/backup/text' // MOAVI\nimport { storeEfficiency } from '@/lib/moavi/backupConsole' // MOAVI\n",
     "dedupLabel, useBackupText"),
    (r"(export default function BackupsPage\(\) \{\n)", r"\1" "  const moaviTx = useBackupText() // MOAVI\n", "moaviTx = useBackupText()"),
    (r"(fetch\(`/api/v1/pbs/\$\{encodeURIComponent\(selectedPbs\)\}/datastores)`\),", r"\1${MOAVI_BACKUP_CONSOLE ? '?detail=1' : ''}`),", "datastores${MOAVI_BACKUP_CONSOLE"),
    (r"(      field: 'sizeFormatted',\n      headerName: t\('common\.size'\),\n      width: 100,\n      renderCell: params => \(\n        <Box sx=\{\{ display: 'flex', alignItems: 'center', height: '100%' \}\}>\n          <Typography variant='body2'>\{params\.value\}</Typography>\n        </Box>\n      \)\n    \},\n)",
     r"\1" "    ...(MOAVI_BACKUP_CONSOLE && !isVdcTenant ? [{\n"
     "      field: 'moaviDedup',\n"
     "      headerName: moaviTx('colDedup'),\n"
     "      width: 110,\n"
     "      sortable: false,\n"
     "      renderCell: params => (\n"
     "        <Box sx={{ display: 'flex', alignItems: 'center', height: '100%' }} title={moaviTx('dsDedupHint')}>\n"
     "          <Typography variant='body2'>{dedupLabel(storeEfficiency(datastores.find(d => d.name === params.row.datastore)?.gcStatus), moaviTx)}</Typography>\n"
     "        </Box>\n"
     "      )\n"
     "    }] : []),\n",
     "field: 'moaviDedup'"),
    (r"\], \[t, locale, vdcByPair, canRunDrill\]\)", "], [t, locale, vdcByPair, canRunDrill, datastores, isVdcTenant])", "canRunDrill, datastores, isVdcTenant"),
    (r"(      canEditCoverage=\{canEditCoverage\}\n)", r"\1      onDatastoresChanged={() => setMoaviStoresTick(n => n + 1)}" + "\n", "onDatastoresChanged={"),
    # 콘솔은 표 폭이 좁음: 값이 하나도 없는 vDC·네임스페이스 열은 숨겨 복구 버튼이 스크롤 밖으로 밀리지 않게
    (r"(\n\s*backups=\{backups\}\n\s*)columns=\{columns\}",
     r"\1columns={MOAVI_BACKUP_CONSOLE ? columns.filter(c => (c.field !== 'vdc' || bindings.length > 0) && (c.field !== 'namespace' || backups.some(b => b.namespace))) : columns}",
     "columns.filter(c => (c.field !== 'vdc'"),
])
patch(FE / (_BK + "BackupGroupsTable.jsx"), [
    (r"(import BackupTypeIcon from '\./BackupTypeIcon'\n)", r"\1import { MOAVI_BACKUP_CONSOLE } from '@/lib/moavi/backupConsole' // MOAVI: 그룹 행에 최신 지점 표시" + "\n", "lib/moavi/backupConsole"),
    (r"else if \(!snapshotFields\.has\(column\.field\)\) content = renderCell\(column, row\)",
     "else if (!snapshotFields.has(column.field) || (MOAVI_BACKUP_CONSOLE && column.field !== 'protected')) content = renderCell(column, row)",
     "MOAVI_BACKUP_CONSOLE && column.field"),
    (r"return <TableCell key=\{column\.field\} align=\{column\.align\}>\{content\}</TableCell>",
     "return <TableCell key={column.field} align={column.align} onClick={column.field === 'actions' ? event => event.stopPropagation() : undefined}>{content}</TableCell>",
     "column.field === 'actions' ? event => event.stopPropagation() : undefined}>{content}"),
    (r"sx=\{\{ minWidth: 1050 \}\}", "sx={{ minWidth: MOAVI_BACKUP_CONSOLE ? 820 : 1050 }}", "MOAVI_BACKUP_CONSOLE ? 820 : 1050"),
])
patch(FE / (_BK + "BackupJobRunsDrawer.jsx"), [
    (r"\nfunction RunTaskDetail\(", "\nexport function RunTaskDetail(", "export function RunTaskDetail("),
])
patch(FE / (_BK + "BackupCoverageCard.jsx"), [
    (r"BackupCoverageCard\(\{ canEditSettings = false, canAddToJob = false, onCreateJob, refreshKey = 0 \}\)",
     "BackupCoverageCard({ canEditSettings = false, canAddToJob = false, onCreateJob, refreshKey = 0, defaultExpanded = false })",
     "defaultExpanded = false"),
    (r"const \[expandedCard, setExpandedCard\] = useState\(false\)", "const [expandedCard, setExpandedCard] = useState(defaultExpanded)", "useState(defaultExpanded)"),
    (r"\nfunction CoverageSettingsDialog\(", "\nexport function CoverageSettingsDialog(", "export function CoverageSettingsDialog("),
])
patch(FE / (_BK + "BackupJobsTabs.tsx"), [
    # 콘솔의 PBS 작업 만들기·편집: 기존 대화상자를 그대로 열어 씀
    (r"\nfunction PbsJobsTab\(\{ pbsConnections = \[\], isVdcTenant = false \}: Readonly<PbsJobsTabProps>\) \{",
     "\nexport function PbsJobsTab({ pbsConnections = [], isVdcTenant = false, moaviRequest = null, onMoaviChanged, onMoaviError }: Readonly<PbsJobsTabProps & { moaviRequest?: { action: 'create' | 'edit'; type: PbsDialogType; jobId?: string; nonce: number } | null; onMoaviChanged?: () => void; onMoaviError?: (message: string) => void }>) {",
     "export function PbsJobsTab("),
    (r"(\n  const handleSave = async \(\) => \{\n    setSaving\(true\)\n\s*\n    try \{\n      const endpoint = pbsJobEndpoint\(dialogType\))",
     "\n  // MOAVI: 백업 콘솔에서 요청한 대화상자 열기 (목록을 읽은 뒤 한 번만)\n"
     "  const moaviHandled = useRef<number | null>(null)\n"
     "  useEffect(() => {\n"
     "    if (!moaviRequest || !jobs || moaviHandled.current === moaviRequest.nonce) return\n"
     "    moaviHandled.current = moaviRequest.nonce\n"
     "    if (moaviRequest.action === 'create') { handleCreate(moaviRequest.type); return }\n"
     "    const job = (jobs.all ?? []).find(j => j.id === moaviRequest.jobId && j.type === moaviRequest.type)\n"
     "    if (job) handleEdit(job)\n"
     "  }, [moaviRequest, jobs]) // eslint-disable-line react-hooks/exhaustive-deps\n"
     "  useEffect(() => { if (error && moaviRequest) onMoaviError?.(error) }, [error]) // eslint-disable-line react-hooks/exhaustive-deps\n"
     r"\1",
     "moaviHandled"),
    (r"(      if \(json\.error\) \{\n        setError\(json\.error\)\n      \} else \{\n        setDialogOpen\(false\)\n        void loadJobs\(\)\n)(      \}\n    \} catch \(e\) \{\n      setError\(errorMessage\(e\) \|\| t\('backups\.saveError'\)\)\n    \} finally \{\n      setSaving\(false\)\n    \}\n  \}\n\n  const handleDeleteClick = \(job: PbsJob\))",
     r"\1        onMoaviChanged?.()" + "\n" r"\2",
     "onMoaviChanged?.()"),
    # PBS 작업 복제: 편집처럼 값을 채우고 새 ID 로 만듦
    (r"moaviRequest\?: \{ action: 'create' \| 'edit'; type:", "moaviRequest?: { action: 'create' | 'edit' | 'clone'; typeLabel?: string; type:", "'clone'; typeLabel"),
    (r"    if \(job\) handleEdit\(job\)\n  \}, \[moaviRequest, jobs\]",
     "    if (job) handleEdit(job)\n"
     "    if (job && moaviRequest.action === 'clone') { setDialogMode('create'); setEditingJob(null); setFormData(prev => ({ ...prev, id: '' })) }\n"
     "  }, [moaviRequest, jobs]",
     "moaviRequest.action === 'clone'"),
    # 콘솔이 요청한 작업이 목록에 없으면 아무 반응 없이 끝나지 않게 알림
    (r"moaviRequest\?: \{ action: 'create' \| 'edit' \| 'clone';", "moaviRequest?: { missingText?: string; action: 'create' | 'edit' | 'clone';", "missingText?: string"),
    (r"(    if \(job && moaviRequest\.action === 'clone'\) \{[^\n]*\n)(  \}, \[moaviRequest, jobs\])",
     r"\1    if (!job) onMoaviError?.(moaviRequest.missingText ?? 'Job not found')" + "\n" r"\2",
     "moaviRequest.missingText"),
    # 콘솔에서 연 대화상자: 작업 종류를 한글로, 라벨이 위 칸·제목과 겹치지 않는 간격 (제품 간격 단위 3.5px, 라벨은 상자 위로 8px 나옴). 기존 탭(moaviRequest 없음)은 그대로
    (r"t\('backups\.createJobType', \{ type: dialogType \}\) : t\('backups\.editJob', \{ type: dialogType \}\)\}\n(\s*</DialogTitle>\n\s*<DialogContent>\n\s*<Box sx=\{\{ display: 'flex', flexDirection: 'column', )gap: 2, pt: 1 \}\}",
     r"t('backups.createJobType', { type: moaviRequest?.typeLabel ?? dialogType }) : t('backups.editJob', { type: moaviRequest?.typeLabel ?? dialogType })}" + "\n" r"\1gap: moaviRequest ? 4 : 2, pt: moaviRequest ? 3 : 1 }}",
     "moaviRequest?.typeLabel ?? dialogType"),
    (r"(<Typography variant=\"caption\" sx=\{\{ display: 'block', )mb: 0\.5(, color: 'text\.secondary', fontWeight: 600 \}\}>\n\s*\{t\('backups\.scheduleSection'\)\}\n\s*</Typography>\n\s*\{dialogType === 'gc')",
     r"\1mb: moaviRequest ? 3 : 0.5\2", "mb: moaviRequest ? 3 : 0.5"),
    (r"<BackupSchedulePicker\n(\s*)value=\{formData\.schedule\}\n(\s*)onChange=\{\(v: string\) => setFormData\(prev => \(\{ \.\.\.prev, schedule: v \}\)\)\}\n(\s*)disabled=\{dialogType === 'gc'",
     r"<BackupSchedulePicker" + "\n" r"\1moaviRoomy={!!moaviRequest}" + "\n" r"\1value={formData.schedule}" + "\n" r"\2onChange={(v: string) => setFormData(prev => ({ ...prev, schedule: v }))}" + "\n" r"\3disabled={dialogType === 'gc'",
     "moaviRoomy={!!moaviRequest}"),
    (r"gridTemplateColumns: '1fr 1fr 1fr', gap: 2 \}\}>(\n\s*<NumericTextField\n\s*size=\"small\"\n\s*label=\{t\('backups\.keepLast'\)\}\n\s*type=\"number\"\n\s*value=\{formData\.keepLast\}\n\s*onChange=\{\(v\) => setFormData)",
     r"gridTemplateColumns: '1fr 1fr 1fr', gap: moaviRequest ? 4 : 2 }}>\1", "gridTemplateColumns: '1fr 1fr 1fr', gap: moaviRequest ? 4 : 2"),
    # 콘솔의 복제 작업: 원격 이름을 직접 입력하는 대신 원본 서버를 고름 (설정에 등록된 PBS 는 그 자리에서 연결). 기존 탭은 그대로
    (r"(import BackupSchedulePicker from '\./BackupSchedulePicker'\n)", r"\1import MoaviRemotePicker from '@/components/moavi/backup/MoaviRemotePicker'" + "\n", "backup/MoaviRemotePicker'"),
    (r"moaviRequest = null, onMoaviChanged, onMoaviError \}", "moaviRequest = null, moaviAllPbs = [], moaviCanLink = false, onMoaviChanged, onMoaviError }", "moaviAllPbs = []"),
    (r"'clone'; typeLabel\?: string; type:", "'clone'; typeLabel?: string; pbsId?: string; type:", "typeLabel?: string; pbsId?: string"),
    (r"\} \| null; onMoaviChanged\?: \(\) => void;", "} | null; moaviAllPbs?: Array<{ id: string; name?: string; baseUrl?: string }>; moaviCanLink?: boolean; onMoaviChanged?: () => void;", "moaviAllPbs?:"),
    (r"(<TextField\n\s*size=\"small\"\n\s*label=\{t\('backups\.remote'\)\}[\s\S]*?label=\{t\('backups\.remoteDatastore'\)\}[\s\S]*?/>)",
     "{moaviRequest?.pbsId ? (\n"
     "                  <MoaviRemotePicker\n"
     "                    pbsId={moaviRequest.pbsId}\n"
     "                    pbsConnections={moaviAllPbs}\n"
     "                    canLink={moaviCanLink}\n"
     "                    remote={formData.remote}\n"
     "                    remoteStore={formData.remoteStore}\n"
     "                    onChange={(v: { remote: string; remoteStore: string }) => setFormData(prev => ({ ...prev, ...v }))}\n"
     "                  />\n"
     "                ) : (\n"
     r"                <>\1</>" "\n"
     "                )}",
     "<MoaviRemotePicker"),
])
patch(FE / (_BK + "BackupSchedulePicker.jsx"), [
    (r"BackupSchedulePicker\(\{ value, onChange, disabled = false, structuredOnly = false \}\)",
     "BackupSchedulePicker({ value, onChange, disabled = false, structuredOnly = false, moaviRoomy = false })", "moaviRoomy = false"),
    (r"<Stack spacing=\{1\.5\}>\n(\s*)<Box sx=\{\{ display: 'grid', gridTemplateColumns: \{ xs: '1fr', sm: '1fr 1fr' \}, gap: 2 \}\}>",
     r"<Stack spacing={moaviRoomy ? 4 : 1.5}>" + "\n" r"\1<Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: moaviRoomy ? 4 : 2 }}>",
     "spacing={moaviRoomy ? 4 : 1.5}"),
])

# 지원 번들: 설정 > 지원 번들 (overlay components/moavi/SupportBundleTab.tsx, api/v1/moavi/support-bundle) — MCP 연동 다음
#   웹 서버 로그를 메모리에 보관해 번들에 넣음 (overlay lib/moavi/support/logRing.ts) → 서버 시작 때 가장 먼저 켬
#   컨테이너 전체 로그는 서버 명령 'sudo moavi-support' (install-moavi.sh 가 설치)
patch(FE / "src/app/(dashboard)/settings/page.jsx", [
    (r"(const WhiteLabelTab = dynamic\()",
     "const SupportBundleTab = dynamic(() => import('@/components/moavi/SupportBundleTab'), { // MOAVI\n"
     "  ssr: false,\n  loading: tabLoading\n})\n\n\\1", "const SupportBundleTab = dynamic"),
] + ([
    (r"('hardware', 'mcp', )", r"\1'support', ", "'mcp', 'support'"),
    (r"(component: McpTab, requiredFeature: Features\.AI_INSIGHTS, providerOnly: true \}, // MOAVI\n)",
     r"\1    { label: useLocale() === 'ko' ? '지원 번들' : 'Support Bundle', icon: 'ri-customer-service-2-line', component: SupportBundleTab, providerOnly: true }, // MOAVI\n",
     "component: SupportBundleTab"),
] if UP < (1, 4, 13) else [  # v1.4.13~: 시스템 묶음의 라이선스 다음
    (r"(\n(\s*)\{ name: 'license', group: 'system', [^\n]*\n)",
     r"\1\2{ name: 'support', group: 'system', label: useLocale() === 'ko' ? '지원 번들' : 'Support Bundle', icon: 'ri-customer-service-2-line', component: SupportBundleTab, providerOnly: true }, // MOAVI\n",
     "component: SupportBundleTab"),
]))
patch(FE / "src/instrumentation-node.ts", [
    (r"(import \{ isCatalogAutoUpdateEnabled \} from '@/lib/templates/catalogStore'\n)",  # 기준: upstream import 줄
     r"\1import { startMoaviLogRing } from '@/lib/moavi/support/logRing' // MOAVI: 지원 번들용 로그 보관" + "\n",
     "import { startMoaviLogRing }"),
    (r"(export async function registerNode\(\): Promise<void> \{\n)",
     r"\1  // MOAVI: 지원 번들용 웹 서버 로그 보관 — 다른 시작 작업의 로그도 담기게 가장 먼저" + "\n"
     r"  try { startMoaviLogRing() } catch {}" + "\n",
     "startMoaviLogRing()"),
])

# 상단 작업 목록: 시작한 사용자 표시가 번역 없이 프랑스어('par root@pam')로 박혀 있던 것 → 기존 번역 키(ko '…이(가) 시작함', en 'Started by …')
patch(FE / "src/components/layout/shared/TasksDropdown.tsx", [
    (r"\n([ \t]*)par \{task\.user\}\n",
     r"\n\1{t('tasks.shared.startedBy', { name: task.user })}\n",
     "t('tasks.shared.startedBy', { name: task.user })"),
])

# 로그인 화면 탭 제목 'Login'·'Local access' → MOAVI. 로그인 뒤 작업 알림·경보가 그 제목을 기본으로 기억해 탭에 'Login' 이 남던 것
for _p, _t in (("login/page.tsx", "Login"), ("login/[slug]/page.tsx", "Login"), ("access/page.tsx", "Local access")):
    patch(FE / "src/app/(blank-layout-pages)" / _p, [
        (rf"title: '{_t}',", "title: 'MOAVI',", "title: 'MOAVI'"),
    ])

# DRS 설정 > 고급 옵션: 두 칸이 나란히 있는 슬라이더의 끝 눈금 글자가 옆 칸과 붙음('10off'·'30m1')
#   → 끝 눈금은 트랙 안쪽으로, 칸 사이 넓힘, 제목 옆에 지금 값, 리소스 가중치에 0·1·2 눈금
_drs = FE / "src/components/automation/drs/DRSSettingsPanel.tsx"
_DRS_LABELED = r"""// MOAVI: 슬라이더 양 끝 눈금 글자를 트랙 안쪽으로 맞춤 — 두 칸이 나란히 있으면 '10off'·'30m1' 처럼 옆 칸 글자와 붙던 문제
const edgeMarkSx = (n: number) => ({
  '& .MuiSlider-markLabel': { fontSize: 12, color: 'text.secondary' },
  '& .MuiSlider-markLabel[data-index="0"]': { transform: 'translateX(0%)' },
  [`& .MuiSlider-markLabel[data-index="${n - 1}"]`]: { transform: 'translateX(-100%)' },
})
const WEIGHT_MARKS = [{ value: 0, label: '0' }, { value: 1, label: '1' }, { value: 2, label: '2' }]

// MOAVI: 제목 오른쪽에 지금 값 (끌지 않아도 보이게)
const LabeledSlider = ({ label, help, value, onChange, min, max, step = 1, marks, valueLabelFormat }: LabeledSliderProps) => (
  <>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        {label}
        <HelpTip text={help} />
      </Typography>
      <Chip size="small" label={valueLabelFormat ? valueLabelFormat(value) : String(value)} sx={{ ml: 'auto', height: 22, fontWeight: 700 }} />
    </Box>
    <Box sx={{ px: 1 }}>
      <Slider
        value={value}
        onChange={(_, val) => onChange(val as number)}
        min={min}
        max={max}
        step={step}
        marks={marks}
        valueLabelDisplay="auto"
        valueLabelFormat={valueLabelFormat}
        size="small"
        sx={edgeMarkSx(marks.length)}
      />
    </Box>
  </>
)
"""
patch(_drs, [
    (r"const LabeledSlider = \(\{ label, help, value, onChange, min, max, step = 1, marks, valueLabelFormat \}: LabeledSliderProps\) => \(\n.*?\n\)\n",
     lambda m: _DRS_LABELED, "const edgeMarkSx = (n: number)"),
], flags=re.S)
sub_file(_drs, r"<Grid container spacing=\{2\.5\} sx=\{\{ mb: 1 \}\}>", "<Grid container rowSpacing={2.5} columnSpacing={5} sx={{ mb: 1 }}>")
sub_file(_drs, r"step=\{0\.1\}\n(\s*)valueLabelDisplay=\"auto\"", r"step={0.1}\n\1marks={WEIGHT_MARKS}\n\1sx={edgeMarkSx(3)}\n\1valueLabelDisplay=\"auto\"")
sub_file(_drs, r"<Stack direction=\{\{ xs: 'column', sm: 'row' \}\} spacing=\{2\.5\}>", "<Stack direction={{ xs: 'column', sm: 'row' }} spacing={5}>")

# DRS 한눈에 — 공통 문구가 없는 언어는 영어로 제공
_DRS_OVERVIEW = {
    "ko": {
        "balance": "클러스터 균형",
        "balanced": "균형 양호",
        "optimize": "최적화 권장",
        "spread": "노드 부하 편차",
        "pending": "대기 중인 추천",
        "highCount": "높은 우선순위 {n}건",
        "recent": "최근 24시간 이동",
        "limited": "최근 200건 내 24시간",
        "outcome": "완료 {done}건 · 실패 {failed}건",
        "mode": "자동화 모드",
        "manual": "수동",
        "partial": "부분",
        "automatic": "자동",
        "override": "클러스터별 설정",
        "inherit": "전체 설정에서 상속 방식 바꾸기",
        "load": "노드 부하",
        "memory": "메모리",
        "cpu": "CPU",
        "mean": "{metric} 평균 {value}%",
        "band": "목표 ±{value}%p",
        "estimate": "추정",
        "preview": "이동 미리보기",
        "map": "배치 지도",
        "projection": "선택한 이동을 모두 반영한 {metric} 추정치",
        "extra": "외 {n}건",
        "effect": "게스트 {n}대를 옮기면 {metric} 편차가 {before}%p에서 <strong>{after}%p</strong>로 {change}.",
        "less": "줄어듭니다",
        "same": "유지됩니다",
        "more": "늘어납니다",
        "empty": "대기 중인 이동 없음",
        "none": "선택한 게스트 없음",
        "todo": "지금 할 일",
        "count": "{n}건",
        "total": "전체 {n}건",
        "selectAll": "전체 선택",
        "guest": "게스트",
        "path": "이동 경로",
        "reason": "추천 이유",
        "actions": "작업",
        "run": "실행",
        "selected": "선택한 {n}대 옮기기",
        "delta": "출발 노드 메모리 변화",
        "limit": "클러스터에서 동시에 최대 {n}대까지 옮길 수 있습니다.",
        "details": "노드 상세",
        "detailsHint": "VM 배치 지도 · 균형 점수 추이 · 배치 제약 · 서버별 상세",
        "rules": "배치 규칙",
        "rulesHint": "배치 규칙 열기 · 함께 두기, 따로 두기, 노드 고정",
        "addRule": "규칙 추가",
        "historyFilters": "검색 및 필터",
        "ruleCount": "{cluster} · {n}개",
        "history": "이동 기록",
        "settings": "DRS 설정",
        "settingsHint": "작동 방식 · 기준값 · 배치 규칙 · 고급",
        "openSettings": "설정 열기",
        "defaultMode": "기본 모드",
        "nodes": "노드 {n}대",
        "guests": "VM {n}대",
        "maintenance": "호스트를 비우려면 자원 관리 > 인벤토리에서 노드를 오른쪽 클릭하고 유지 관리 모드 시작 또는 모든 VM 마이그레이션을 선택하세요. 결과는 작업 센터에서 확인합니다.",
        "detailTitle": "이동 추천 상세",
        "nodeMemory": "현재 노드별 메모리",
        "avgLine": "점선은 평균 {value}% · 회색은 다른 노드",
        "from": "출발",
        "to": "도착",
        "historyLink": "이동 {n}건 보기",
        "scoreTrend": "균형 점수 추이",
        "hours": "−{n}시간",
        "baseline": "점선은 80점 기준입니다.",
        "off": "꺼짐",
        "excluded": "DRS에서 제외한 클러스터입니다.",
        "pp": "%p",
        "unit": "건",
        "warm": "높음",
        "high": "높음",
        "critical": "긴급",
        "medium": "보통",
        "low": "낮음",
        "score": "추천 점수",
        "scoreTitle": "클러스터 균형 점수",
        "scoreHint": "100점에 가까울수록 부하가 고릅니다.",
        "factor": "평가 항목",
        "value": "측정값",
        "penalty": "감점",
        "memSpread": "메모리 편차",
        "cpuSpread": "CPU 편차",
        "memAvg": "평균 메모리",
        "cpuAvg": "평균 CPU",
        "imbalance": "불균형",
        "seeTrend": "24시간 추이 보기",
        "metricHint": "온라인 노드 중 사용률이 가장 높은 노드와 가장 낮은 노드의 차이입니다.",
        "targetHint": "점선은 평균입니다. 연한 띠는 최대 편차 {n}%p를 평균 양쪽으로 반씩 나눈 참고 범위입니다.",
        "noBand": "점선은 평균입니다. 균등화가 꺼져 있거나 최대 편차 정보가 없으면 참고 범위를 표시하지 않습니다.",
        "toneHint": "평균보다 15%p 이상 높거나 사용률이 90% 이상이면 몰림, 평균보다 5%p 이상 높거나 사용률이 80% 이상이면 높음으로 표시합니다.",
        "resource": "기준",
        "after": "선택한 이동 후",
        "servers": "서버별 상세",
        "maintenanceLink": "유지 보수 안내",
        "drain": "점검 전 호스트 비우기",
        "drainMode": "유지 관리 모드 시작은 새 게스트 배치를 막고 노드를 비웁니다. 연결에 SSH 설정이 필요합니다. 게스트 비우기를 끄면 HA 관리 게스트만 옮깁니다. 모든 VM 마이그레이션은 게스트만 옮기고 새 배치는 계속 받습니다.",
        "drainSteps": "자동 분산 또는 단일 대상, 병렬 수, 메모리 상한과 중지된 게스트 포함 여부를 정하세요. 게스트마다 대상을 바꾸거나 원래 노드에 남길 수 있습니다. 예상 부하를 확인한 뒤 드레인을 시작하세요. 점검을 마치면 인벤토리에서 유지 관리 모드를 종료하세요.",
        "constraints": "배치 제약",
        "interval": "평가 주기　{interval}마다",
        "daily": "평가 주기　매일 {time}",
        "vmType": "가상 서버(QEMU)",
        "ctType": "컨테이너(LXC)",
        "ruleExample": "예시　DB 클러스터 분리"
    },
    "en": {
        "balance": "Cluster balance",
        "balanced": "Balanced",
        "optimize": "Optimize",
        "spread": "Node load spread",
        "pending": "Pending moves",
        "highCount": "High priority {n}",
        "recent": "Moves in 24 h",
        "limited": "24 h in last 200",
        "outcome": "{done} completed · {failed} failed",
        "mode": "Automation mode",
        "manual": "Manual",
        "partial": "Partial",
        "automatic": "Automatic",
        "override": "Cluster override",
        "inherit": "Change inheritance in settings",
        "load": "Node load",
        "memory": "Memory",
        "cpu": "CPU",
        "mean": "{metric} average {value}%",
        "band": "Target ±{value} pp",
        "estimate": "Estimate",
        "preview": "Move preview",
        "map": "Host map",
        "projection": "Estimated {metric} after all selected moves",
        "extra": "+{n} more",
        "effect": "Moving {n, plural, one {# guest} other {# guests}} {change} the {metric} spread from {before} pp to <strong>{after} pp</strong>.",
        "less": "reduces",
        "same": "keeps",
        "more": "increases",
        "empty": "No pending moves",
        "none": "No guests selected",
        "todo": "To do",
        "count": "{n}",
        "total": "{n} total",
        "selectAll": "Select all",
        "guest": "Guest",
        "path": "Route",
        "reason": "Reason",
        "actions": "Actions",
        "run": "Run",
        "selected": "Move {n, plural, one {# guest} other {# guests}}",
        "delta": "Source memory change",
        "limit": "Up to {n} concurrent moves in this cluster.",
        "details": "Node details",
        "detailsHint": "Host map · balance trend · placement constraints · host details",
        "rules": "Placement rules",
        "rulesHint": "Open placement rules · keep together, keep apart, pin to nodes",
        "addRule": "Add rule",
        "historyFilters": "Search and filters",
        "ruleCount": "{cluster} · {n}",
        "history": "Move history",
        "settings": "DRS settings",
        "settingsHint": "General · thresholds · placement rules · advanced",
        "openSettings": "Open settings",
        "defaultMode": "Default mode",
        "nodes": "{n} nodes",
        "guests": "{n} VMs",
        "maintenance": "To drain a host, right-click the node in Resource management > Inventory and choose Start maintenance mode or Migrate all VMs. Check the results in Task center.",
        "detailTitle": "Move recommendation",
        "nodeMemory": "Current memory per node",
        "avgLine": "Dashed line at {value}% average · other nodes in grey",
        "from": "From",
        "to": "To",
        "historyLink": "View moves ({n})",
        "scoreTrend": "Balance score trend",
        "hours": "−{n} h",
        "baseline": "The dashed line marks 80 points.",
        "off": "Off",
        "excluded": "This cluster is excluded from DRS.",
        "pp": "pp",
        "unit": "moves",
        "warm": "High",
        "high": "High",
        "critical": "Critical",
        "medium": "Medium",
        "low": "Low",
        "score": "Recommendation score",
        "scoreTitle": "Cluster balance score",
        "scoreHint": "A score closer to 100 means a more even load.",
        "factor": "Factor",
        "value": "Value",
        "penalty": "Penalty",
        "memSpread": "Memory spread",
        "cpuSpread": "CPU spread",
        "memAvg": "Average memory",
        "cpuAvg": "Average CPU",
        "imbalance": "Imbalance",
        "seeTrend": "View 24-hour trend",
        "metricHint": "The difference between the highest and lowest usage across online nodes.",
        "targetHint": "The dashed line marks the average. The shaded range extends half the maximum spread of {n} pp on each side.",
        "noBand": "The dashed line marks the average. The reference range is hidden when homogenization is off or the maximum spread is unavailable.",
        "toneHint": "Crowded means at least 15 pp above average or 90% usage. High means at least 5 pp above average or 80% usage.",
        "resource": "Metric",
        "after": "After selected moves",
        "servers": "Host details",
        "maintenanceLink": "Maintenance guide",
        "drain": "Drain a host before maintenance",
        "drainMode": "Start maintenance mode blocks new placements and drains the node. SSH must be configured. Turning off guest evacuation moves only HA-managed guests. Migrate all VMs allows new placements.",
        "drainSteps": "Choose automatic distribution or a single destination, concurrency, a memory limit and whether to include stopped guests. Override individual destinations or keep guests in place. Review the projected load before starting the drain. End maintenance mode in Inventory after the work is complete.",
        "constraints": "Placement constraints",
        "interval": "Evaluation interval　Every {interval}",
        "daily": "Daily evaluation at {time}",
        "vmType": "VMs (QEMU)",
        "ctType": "Containers (LXC)",
        "ruleExample": "Example　DB cluster anti-affinity"
    },
}
for _locale in ("ko", "en", "de", "es", "fr", "zh-CN"):
    _overview = _DRS_OVERVIEW.get(_locale, _DRS_OVERVIEW["en"])
    _overview_json = _json.dumps({"drsOverview": _overview}, ensure_ascii=False, indent=2)[2:-2]
    patch(FE / f"src/messages/{_locale}.json", [
        (r'  "drsPage": {', lambda m: _overview_json + ",\n" + m.group(), '"drsOverview":'),
    ])

# DRS 한눈에. 조회·검증·권한·작업 핸들러를 남기고 화면과 진입 경로만 바꾼다.
_drs_page = FE / "src/app/(dashboard)/automation/drs/page.tsx"
_drs_components = FE / "src/components/automation/drs"
for _view in (_drs_page, _drs, _drs_components / "AffinityRulesManager.tsx"):
    sub_file(_view, r"=== 'en' \? 'en' : 'ko'", "=== 'ko' ? 'ko' : 'en'")

if _drs_page.is_file() and 'id="drs-overview"' not in _drs_page.read_text(encoding="utf-8"):
    patch(_drs_page, [
        (r"import MoaviEnterpriseModule[^\n]+",
     """import { DrsDialog, DrsFold, DrsFoldTools, DrsRulesButton, DrsScope, useDrsSections } from '@/components/moavi/enterprise/drs/DrsLayout'
import { DrsMaintenance } from '@/components/moavi/enterprise/drs/DrsInfo'
import DrsRecommendation from '@/components/moavi/enterprise/drs/DrsRecommendation'
import { drsRecentMoves } from '@/components/moavi/enterprise/drs/drsModel'""", "import { DrsDialog, DrsFold"),
        (r"  const \[tab, setTab\] = useState\(0\)", """  const overview = useTranslations('drsOverview')
  const [settingsOpen, setSettingsOpen] = useState(false)""", "const [settingsOpen, setSettingsOpen]"),
        (r"  const \[showDetails, setShowDetails\] = useState\(false\)", """  const sections = useDrsSections(!metricsLoading)
  const ruleCluster = clusters.find(c => c.id === selectedCluster)
  const ruleCount = (id: string) => affinityRules.filter(r => r.connectionId === id).length
  const ruleLabel = (id: string, name: string) => overview('ruleCount', { cluster: name, n: ruleCount(id) })""", "const sections = useDrsSections"),
        (r"    maintenance_evacuation: r.maintenance_evacuation, rule_violation: r.rule_violation,",
     "    priority: getPriorityLabel(r.priority),\n    maintenance_evacuation: r.maintenance_evacuation, rule_violation: r.rule_violation,",
     "priority: getPriorityLabel(r.priority)"),
        (r"      <Box sx=\{\{ p: 3 \}\}>\n      <MoaviEnterpriseModule.*?\{tab === 0 && metricsLoading && \(",
     """      <div className="drs-a da-stack" data-theme={theme.palette.mode}>
      {sections.location}
      <div id="drs-overview" tabIndex={-1} className="da-toolbar">
        <h1>DRS</h1>
        {mapCluster && <>
          <DrsScope selected={mapCluster.id} onChange={setMapClusterId} options={clusters.map(c => ({
            id: c.id, label: c.name + ' · ' + overview('count', { n: c.recommendations.length }),
          }))} />
          <small>{overview('nodes', { n: mapCluster.metrics.nodes.length })}
            {mapCluster.metrics.summary?.total_vms != null && '　·　' + overview('guests', { n: mapCluster.metrics.summary.total_vms })}
          </small>
        </>}
        <span role="status" className={drsStatus.tone === 'warn' && pendingRecs.length === mapRows.length
          ? 'da-sr' : 'da-chip ' + (drsStatus.tone === 'ok' ? 'teal' : 'amber')}>{drsStatus.label}</span>
        <DrsRulesButton count={mapCluster && Array.isArray(affinityRulesRaw) ? ruleCount(mapCluster.id) : undefined}
          onClick={() => {
            if (mapCluster) setSelectedCluster(mapCluster.id)
            sections.jump('rules')
          }} />
        <button className="da-btn" aria-label={DT.settings} title={DT.settings}
          onClick={() => setSettingsOpen(true)}><i className="ri-settings-3-line" /><span>{DT.settings}</span></button>
        <button className="da-btn primary" onClick={handleTriggerEvaluation} disabled={!!actionLoading}
          aria-label={DT.evaluate} title={DT.evaluate}>
          {actionLoading === 'evaluate' ? <CircularProgress size={14} color="inherit" /> : <i className="ri-refresh-line" />}
          <span>{DT.evaluate}</span>
        </button>
      </div>
      {metricsLoading && (""", 'id="drs-overview"'),
        (r"      \{tab === 0 && !metricsLoading && \(.*?\{!mapCluster \? \(", "      {!metricsLoading && (!mapCluster ? (", "{!metricsLoading && (!mapCluster"),
        (r"              \{clusters.length > 1 && \(.*?              <MoaviDrsOverview\n",
     """              <MoaviDrsOverview
                clusterName={mapCluster.name}
                recent={Array.isArray(allMigrationsRaw) ? drsRecentMoves(historyMigrations, mapCluster.id) : undefined}
                spreadLimit={drsSettings?.homogenization_enabled ? drsSettings.max_load_spread : undefined}
                concurrentLimit={drsSettings?.max_concurrent_migrations_per_cluster}
                excluded={drsSettings?.excluded_clusters?.includes(mapCluster.id)}
                jump={sections.jump}
                onSettings={() => setSettingsOpen(true)}
                onExecute={id => { void handleRecommendationAction(id, 'execute') }}
""", "recent={Array.isArray(allMigrationsRaw)"),
        (r"                onWhyPinned=\{\(\) => \{.*?\n                \}\}",
     "                onWhyPinned={() => sections.jump('placement')}", "onWhyPinned={() => sections.jump"),
        (r"busy=\{actionLoading === 'execute-selected'\}", "busy={!!actionLoading}", "busy={!!actionLoading}"),
        (r'                  <Card variant="outlined" sx=\{\{ borderRadius: 3, borderColor: .info.main.*?<Stack spacing=\{1\}>',
     """                  <section className="da-card">
                    <div className="da-head"><i className="ri-exchange-line" />
                      <h2>{t('drsPage.migrationsInProgress', { count: mapRunning.length })}</h2>
                    </div>
                    <div className="da-progress">""", 'className="da-progress"'),
        (r'                      </Stack>\n                    </CardContent>\n                  </Card>\n                \)\}\n              </MoaviDrsOverview>.*?                  <MoaviDrsHostMap',
     """                    </div>
                  </section>
                )}
              </MoaviDrsOverview>
              <DrsFold {...sections.fold('details')} hint={overview('detailsHint')}>
                  <MoaviDrsHostMap""", "sections.fold('details')"),
        (r'<MoaviDrsTrend key=', "<MoaviDrsTrend onHistory={() => sections.jump('history')} key=", '<MoaviDrsTrend onHistory='),
        (r'<Box id="drs-placement"', '<Box id="drs-placement" tabIndex={-1}', 'id="drs-placement" tabIndex'),
        (r"                  onShowRecommendations=\{\(\) => document.*?\n                  />.*?          <AffinityRulesManager",
     """                  onShowRecommendations={() => sections.jump('moves')}
                  />
              </DrsFold>
            </>
      ))}

      <DrsFold {...sections.fold('rules')} hint={ruleCluster && affinityRulesRaw && ruleLabel(ruleCluster.id, ruleCluster.name)}>
          <AffinityRulesManager
            scope={clusters.length > 0 && <DrsScope selected={selectedCluster} onChange={setSelectedCluster}
              options={clusters.map(c => ({ id: c.id, label: ruleLabel(c.id, c.name) }))} />}""", "sections.fold('rules')"),
        (r"            loading=\{!affinityRulesRaw\}.*?            <DRSSettingsPanel",
     """            loading={!affinityRulesRaw}
          />
      </DrsFold>
      <DrsFold {...sections.fold('history')} hint={Array.isArray(allMigrationsRaw) && overview('total', { n: historyMigrations.length })}>
        <MigrationHistoryTab
          migrations={historyMigrations}
          connectionNames={connectionNames}
          vmStatus={historyVmStatus}
          nodeStatus={historyNodeStatus}
          loading={historyLoading}
        />
      </DrsFold>
      <DrsFold {...sections.fold('settings')} hint={overview('settingsHint')}>
        <DrsFoldTools>
          <button className="da-btn" onClick={() => setSettingsOpen(true)}>
            <i className="ri-settings-3-line" />{overview('openSettings')}
          </button>
        </DrsFoldTools>
        <div className="da-inline">
          {drsSettings?.mode && <>{overview('defaultMode')} <span className="da-chip blue">{overview(drsSettings.mode)}</span></>}
          {drsSettings?.rebalance_schedule === 'daily'
            ? overview('daily', { time: drsSettings.rebalance_time })
            : drsSettings?.rebalance_interval && overview('interval', { interval: drsSettings.rebalance_interval })}
        </div>
      </DrsFold>
      <DrsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} title={overview('settings')} icon="ri-settings-3-line" width={1060}>
        <div className="da-pad">
            <DRSSettingsPanel""", "sections.fold('settings')"),
        (r'              loading=\{!drsSettings\}.*?            \{/\* Maintenance badge \*/\}',
     """              loading={!drsSettings}
            />
        </div>
      </DrsDialog>
      <DrsDialog open={drawerOpen} onClose={handleCloseDrawer} title={overview('detailTitle')} icon="ri-route-line" width={750}>
        {selectedRec && (
          <div className="da-stack da-pad">
            <DrsRecommendation
              rec={selectedRec}
              cluster={metricsData?.[selectedRec.connection_id]}
              clusterName={connectionNames[selectedRec.connection_id] || selectedRec.connection_id}
              statuses={glyphStatuses(selectedRec)}
              priority={DT.priority[getPriorityLabel(selectedRec.priority)] || getPriorityLabel(selectedRec.priority)}
              status={DT.recStatus[selectedRec.status] || selectedRec.status}
              score={DT.scoreValue(selectedRec.score.toFixed(0))}
              reason={drsReasonText(selectedRec, t)}
              created={formatDate(selectedRec.created_at, dateLocale)}
            />
            {/* Maintenance badge */}""", '<DrsRecommendation\n'),
        (r'            \{/\* VM Info \*/\}.*?            \{/\* HA warning \*/\}', '', None),
        (r'            \{/\* Migration visualization \*/\}.*?            \{/\* Actions \*/\}', '', None),
        (r'          </Stack>\n          </Box>\n        \)\}\n      </Drawer>', """          </div>
        )}
      </DrsDialog>""", '      </DrsDialog>\n      <DrsActionNoticeDialog'),
        (r'    </Box>\n    </EnterpriseGuard>', '    </div>\n    </EnterpriseGuard>', '    </div>\n    </EnterpriseGuard>'),
        (r"  const drsGroups: MoaviModuleGroup\[\] = .*?  const drsStatus =", "  const drsStatus =", None),
        (r"import \{ BarChart, Bar, XAxis, YAxis, Cell \} from 'recharts'\nimport ChartContainer [^\n]*\n", "", None),
        (r"  Drawer,\n", "", None),
        (r"  Paper,\n", "", None),
        (r"drsHostTiles, drsRecImpact, type DrsMetric", "drsHostTiles, type DrsMetric", None),
        (r"const getPriorityColor = .*?// Helper pour", "// Helper pour", None),
        (r"// MOAVI: 권고 한 건을 적용했을 때.*?// Storage Warning Component pour le Drawer", "// Storage Warning Component", None),
        (r"<Stack spacing=\{1.5\}>\n                <Alert severity=\"info\" data-testid=\"drs-mode-hint\">",
     '<div className="da-actions">\n                <Alert severity="info" data-testid="drs-mode-hint">', None),
        (r"              </Stack>\n            \)\}\n\n            \{selectedRec.status === 'executed'",
     "              </div>\n            )}\n\n            {selectedRec.status === 'executed'", None),
        (r"                  fullWidth\n                  variant=\"contained\"\n                  color=\"primary\"\n                  size=\"large\"",
     """                  variant="contained"
                  color="primary"
                  sx={{ order: 1 }}""", None),
        (r"          flexWrap: \{ xs: 'wrap', md: 'nowrap' \}", "          flexWrap: 'wrap'", None),
        (r"gap: 2, ml: 'auto' \}\}>\n          <Box sx=\{\{ width: 72", "gap: 2, ml: 'auto', flexWrap: 'wrap' }}>\n          <Box sx={{ width: 72", None),
        (r"key=\{node.node\}\n                  sx=\{\{\n                    display: 'flex',",
     r"\g<0> flexWrap: 'wrap',", None),
        (r"flex: 1, minWidth: 0, display: 'flex', gap: 3", "flex: '1 1 180px', minWidth: 0, display: 'flex', gap: 3", None),
        (r"      \{/\* Header cliquable \*/\}", "      <DrsMaintenance />", None),
        (r"""    <Card\n      variant="outlined"\n      sx=\{\{\n        borderRadius: 2,""",
     """    <Card className="da-card da-servers"
      variant="outlined"
      sx={{
        borderRadius: 2,""", None),
        (r"expanded=\{expandedClusters.has", "expanded={!collapsedClusters.has", None),
        (r"const \[expandedClusters, setExpandedClusters\]", "const [collapsedClusters, setCollapsedClusters]", None),
        (r"setExpandedClusters\(prev", "setCollapsedClusters(prev", None),
        (r"// All clusters collapsed by default — no auto-expand", "// 노드 상세 안에서 서버별 표를 따로 접을 수 있다.", None),
        (r"RAM spread \{", "{t('drsOverview.memSpread')} {", None),
        (r"CPU spread \{", "{t('drsOverview.cpuSpread')} {", None),
        (r"RAM avg \{", "{t('drsOverview.memAvg')} {", None),
        (r"CPU avg \{", "{t('drsOverview.cpuAvg')} {", None),
        (r"borderRadius: barHeight, bgcolor: color", "borderRadius: barHeight, background: `linear-gradient(90deg, ${alpha(color, 0.6)}, ${color})`", None),
    ], flags=re.S)

# 큰 화면에서만 열을 고정하고 작은 화면에서는 페이지 흐름에 맞춘다.
patch(_drs_components / "AffinityRulesManager.tsx", [
    (r"interface AffinityRulesManagerProps {", "interface AffinityRulesManagerProps {\n  scope?: React.ReactNode", "scope?: React.ReactNode"),
    (r"function AffinityRulesManager\({", "function AffinityRulesManager({\n  scope,", "  scope,"),
])

# 접는 카드 제목은 DrsFold가 한 번만 그린다. 각 패널의 도구는 같은 줄에 표시한다.
_drs_tools_import = "import { DrsFoldTools } from '@/components/moavi/enterprise/drs/DrsLayout'"
_drs_rules = _drs_components / "AffinityRulesManager.tsx"
if _drs_rules.is_file() and _drs_tools_import not in _drs_rules.read_text(encoding="utf-8"):
    patch(_drs_rules, [
        (r"import \{ useState \}", _drs_tools_import + "\nimport { useState }", None),
        (r"  Card,\n  CardContent,\n", "", None),
        (r"const AddIcon = [^\n]+\n", "", None),
        (r"const LocalOfferIcon = [^\n]+\n", "", None),
        (r'      <Card variant="outlined" sx=\{\{ borderRadius: 2 \}\}>.*?      </Card>',
         """      <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
        <CircularProgress />
      </Box>""", None),
        (r'      <Card variant="outlined" sx=\{\{ borderRadius: 3 \}\}>.*?\{t\(.drs.addRule.\)\}.*?</Button>\n          </Box>',
         """      <DrsFoldTools>
        {scope}
        <button type="button" className="da-btn primary" onClick={openCreateDialog}>
          <i className="ri-add-line" aria-hidden="true" />{t('drsOverview.addRule')}
        </button>
      </DrsFoldTools>""", None),
        (r"        </CardContent>\n      </Card>\n", "", None),
    ], flags=re.S)
    sub_file(_drs_rules, r"    sub: '[^\n]+\n", "")

_drs_history = _drs_components / "MigrationHistoryTab.tsx"
_drs_history_import = "import { DrsHistoryTools } from '@/components/moavi/enterprise/drs/DrsLayout'"
patch(_drs_history, [
    (r"import \{ useMemo, useState \}", _drs_history_import + "\nimport { useMemo, useState }", _drs_history_import),
    (r"          \{/\* Filters \*/\}\n          <Box [^\n]+>", "          <DrsHistoryTools active={[cluster !== ALL, status !== ALL, search.trim()].filter(Boolean).length}>", "<DrsHistoryTools "),
    (r"          </Box>\n\n          \{days.length", "          </DrsHistoryTools>\n\n          {days.length", "</DrsHistoryTools>"),
])
sub_file(_drs_components / "AffinityRulesManager.tsx", r"<Dialog(?!\w| scroll=)", '<Dialog scroll="body"')
patch(_drs_components / "PlacementConstraintsCard.tsx", [
    (r"""<Box sx=\{\{ overflowX: 'auto' \}\}>\s*<Box sx=\{\{ minWidth: 640 \}\}>\{body\}</Box>\s*</Box>""",
     '<Box className="da-constraints">{body}</Box>', 'className="da-constraints"'),
])
patch(_drs_components / "MigrationHistoryTab.tsx", [
    (r"key=\{entry.id\}\n                          sx=", 'key={entry.id}\n                          className="da-log"\n                          sx=', 'className="da-log"'),
])
patch(_drs, [
    (r'            variant="scrollable"\n            scrollButtons="auto".*?\n          >',
     """            sx={{ mb: 2, borderBottom: 1, borderColor: 'divider', '& .MuiTabs-list': { flexWrap: 'wrap' } }}
          >""", "'& .MuiTabs-list'"),
], flags=re.S)
patch(_drs_components / "PlacementConstraintsCard.tsx", [
    (r"      <CardContent>\s*<Typography variant='subtitle2'.*?</Typography>",
     """      <div className="da-head"><i className="ri-git-branch-line" /><h2>{t('drsOverview.constraints')}</h2></div>
      <CardContent>""", 'drsOverview.constraints'),
    (r'<Box key=\{cluster.id\}>', '<Box key={cluster.id} className="da-groups">', 'className="da-groups"'),
], flags=re.S)
sub_file(_drs, r"<Box key=\{cluster.id\} sx=", '<Box key={cluster.id} className="da-setting-row" sx=')
sub_file(_drs, r"import \{ mt \} from '@/components/moavi/MT'[^\n]*\n", "")
sub_file(_drs, r"mt\('VMs \(QEMU\)'\)", "t('drsOverview.vmType')")
sub_file(_drs, r"mt\('Containers \(LXC\)'\)", "t('drsOverview.ctType')")
patch(_drs_components / "AffinityRulesManager.tsx", [
    (r'placeholder="Ex: DB Cluster Anti-Affinity"', """placeholder={t('drsOverview.ruleExample')}""", "drsOverview.ruleExample"),
])


# SSH 연결 시험: 원래는 orchestrator 에 연결이 안 될 때만 직접(ssh2) 시험 — MOAVI 엔진은 연결은 되지만 SSH 시험을 대신하지 않음(501)
#   → 501 이면 직접 시험으로 (그래야 노드 호스트 키를 확인·등록할 수 있음. 안 그러면 'This feature is not available…' 만 보이고
#     SAN 상태·멀티패스가 '호스트 키 미확인'으로 실패)
patch(FE / "src/app/api/v1/connections/[id]/test-ssh/route.ts", [
    (r"(\n(\s*)clearTimeout\(timeoutId\)\n)(\s*const result = await res\.json\(\)\n)",
     r"\1\2// MOAVI: 엔진은 SSH 시험을 대신하지 않음(501) → 아래 직접 시험으로 (노드 호스트 키 확인도 거기서)\n\2if (res.status === 501) throw new Error('orchestrator: SSH test not implemented')\n\3",
     "orchestrator: SSH test not implemented"),
])

# 라이선스 (v1.4.11~): 원제작자 포털(proxcenter.io) 연결 방식은 쓰지 않음 — 매커스가 발급한 라이선스 파일·키만
#   (포털 연결·매일 자동 갱신·리셀러 파트너 이름·로고 표시). orchestrator 는 설치 compose 의 PROXCENTER_OFFLINE=true 로 접속하지 않음
#   나중에 포털 연결을 쓰기로 하면 frontend 환경 변수 MOAVI_LICENSE_PORTAL=1 (아래 ①② 가 원래 동작으로)
#   ① 라이선스 상태 API 가 포털 연결 정보(connection)를 빼고 보냄 → 라이선스 탭이 연결 버튼·연결 상태·파트너 표시를 모두 숨김
#      ※ 1.1.0 은 'offline'(격리망 표시)을 항상 true 로 보내 숨겼는데, 그 표시를 정보 창(릴리스 이력)·토폴로지 지도(배경 타일)도
#        써서 둘 다 꺼졌음 → offline 은 실제 격리망 설치일 때만, 숨김은 connection 을 빼는 방식으로 (아래 이전 항목이 1.1.0 형태를 되돌림)
lic_status = FE / "src/app/api/v1/license/status/route.ts"
if lic_status.exists():
    sub_file(lic_status,
             r"  // MOAVI: 원제작자 포털 연결 방식은 쓰지 않음 — 라이선스 탭이 연결 기능을 숨기도록 항상 offline \(MOAVI_LICENSE_PORTAL=1 이면 원래대로\)\n"
             r"  const offline = isOfflineMode\(\) \|\| process\.env\.MOAVI_LICENSE_PORTAL !== \"1\"\n",
             "  const offline = isOfflineMode()\n")
    patch(lic_status, [
        (r"return NextResponse\.json\(\{ \.\.\.\(await withVisibleConnection\(data\)\), offline \}\)",
         "// MOAVI: 원제작자 포털 연결 정보는 화면에 주지 않음 → 연결 버튼·상태·파트너 숨김 (MOAVI_LICENSE_PORTAL=1 이면 원래대로)\n"
         "    //  엔진 응답의 moavi_engine(true = MOAVI 엔진)은 data 를 그대로 펼쳐 화면(LicenseContext)까지 감\n"
         "    const moaviConnection = process.env.MOAVI_LICENSE_PORTAL === \"1\" ? {} : { connection: null }\n"
         "    return NextResponse.json({ ...(await withVisibleConnection(data)), ...moaviConnection, offline })",
         "moaviConnection"),
    ])
#   ② 연결 요청 API 도 거절 (화면 밖에서 직접 부르는 경우)
lic_connect = FE / "src/app/api/v1/license/connect/route.ts"
if lic_connect.exists():
    patch(lic_connect, [
        (r"(import \{ forwardLicenseAction \} from \"@/lib/orchestrator/forwardLicenseAction\"\n)",
         r'\1import { pick, requestIsEnglish } from "@/lib/moavi/i18n" // MOAVI' + "\n",
         "requestIsEnglish } from"),
        # v1.4.13~: 감사 기록 래퍼(withAudit) 안의 handlePost — 이름만 다르고 내용은 같음
        (r"(export async function POST|async function handlePost)\(\) \{\n",
         "\\1(req: Request) {\n"
         "  // MOAVI: 원제작자 포털 연결 안 함 — 라이선스는 (주)매커스시스템즈가 발급한 파일·키로 등록\n"
         "  if (process.env.MOAVI_LICENSE_PORTAL !== \"1\") {\n"
         "    const msg = pick(requestIsEnglish(req))(\"라이선스는 (주)매커스시스템즈가 발급한 라이선스 파일 또는 키로 등록합니다\", \"Register the license file or key issued by MAKUS SYSTEMS\")\n"
         "    return Response.json({ error: msg }, { status: 403 })\n"
         "  }\n",
         "MOAVI: 원제작자 포털 연결 안 함"),
    ])
#   ③ 라이선스 탭의 포털 주소(계정·구독·갱신) → 매커스 문의, 라이선스 출처 표시 'proxcenter.io' → 'MOAVI'
lic_ui = FE / "src/components/settings/license"
if lic_ui.exists():
    for p in sorted(lic_ui.glob("*.js*")):
        if not is_test(p):
            sub_file(p, r"https://(?:www\.|docs\.)?proxcenter\.io(?:/[A-Za-z0-9/_#.-]*)?", MAKUS_CONTACT)
    sub_file(lic_ui / "LicenseSummaryCard.jsx", r": 'proxcenter\.io'\}", ": 'MOAVI'}")
#   ④ 알림·안내 문구의 'proxcenter.io' → 라이선스 서버 (주소 안의 proxcenter.io 는 건드리지 않음 — 앞뒤 영문·/ 확인,
#      뒤에 붙는 한글 조사 'proxcenter.io에' 는 바꿈)
for lang, word in (("ko.json", "라이선스 서버"), ("en.json", "the license server")):
    sub_file(FE / "src/messages" / lang, r"(?<![A-Za-z0-9_./@-])proxcenter\.io(?![A-Za-z0-9_/.-])", word)

# 원제작자 X 로고가 SVG 경로로 코드에 박혀 있는 곳(토폴로지 최상위 노드, 인벤토리 상세, 오류 화면 2곳, 테마 선택 미리보기)
#   → 같은 viewBox(220×170)의 MOAVI 'M' 으로 경로만 교체. 각 화면의 크기·색(테마 색·currentColor)은 그대로
#   원래 두 번째 경로(흰 화살표, #FCFCFC — 라이트 모드에서 안 보임)는 빈 경로로
MOAVI_M_PATH = "M 20 160 L 20 12 L 48 12 L 110 92 L 172 12 L 200 12 L 200 160 L 172 160 L 172 58 L 110 138 L 48 58 L 48 160 Z"
for _f in sorted(list((FE / "src").rglob("*.jsx")) + list((FE / "src").rglob("*.tsx"))):
    if is_test(_f):
        continue
    sub_file(_f, r"""d=(['"])M 174\.30 158\.91[^'"]*\1""", f"d='{MOAVI_M_PATH}'")
    sub_file(_f, r"""d=(['"])M 0\.03 164\.75[^'"]*\1""", "d='M 0 0'")
# 원제작자 주황 그림자·바탕 → MOAVI 파랑
for _rel in ("src/app/(dashboard)/infrastructure/topology/components/nodes/ProxCenterNode.tsx", "src/app/global-error.jsx"):
    if (FE / _rel).exists():
        sub_file(FE / _rel, r"rgba\(242, ?146, ?33,", "rgba(22, 104, 227,")

# 토폴로지: 최상위(MOAVI) 노드의 개수 표시 한/영, 클러스터·호스트·VM 요약 노드의 제품 로고 → 종류 아이콘
TOPO = FE / "src/app/(dashboard)/infrastructure/topology/components/nodes"
if TOPO.exists():
    patch(TOPO / "ProxCenterNode.tsx", [
        (r"(import \{ Box, Typography, useTheme \} from '@mui/material'\n)",
         r"\1import { useLocale } from 'next-intl' // MOAVI: 개수 표시 한/영" + "\n", "import { useLocale } from 'next-intl'"),
        (r"(  const primaryColor = theme\.palette\.primary\.main\n)",
         r"\1  const ko = String(useLocale()).startsWith('ko') // MOAVI" + "\n", "const ko = String(useLocale())"),
        (r"\{d\.clusterCount\} clusters", "{ko ? `클러스터 ${d.clusterCount}` : `${d.clusterCount} clusters`}", "`클러스터 ${d.clusterCount}`"),
        (r"\{d\.totalNodes\} nodes", "{ko ? `노드 ${d.totalNodes}` : `${d.totalNodes} nodes`}", "`노드 ${d.totalNodes}`"),
        (r"\{d\.totalVms\} VMs", "{ko ? `가상서버 ${d.totalVms}` : `${d.totalVms} VMs`}", "`가상서버 ${d.totalVms}`"),
        # 제품을 대표하는 최상위 노드는 단색 M 대신 MOAVI 심볼 이미지 (/images/proxcenter-logo.svg = MOAVI 심볼)
        (r"<LogoIcon size=\{44\} accentColor=\{primaryColor\} />",
         "<img src='/images/proxcenter-logo.svg' alt='MOAVI' width={40} height={40} style={{ flexShrink: 0, borderRadius: 9 }} />",
         "alt='MOAVI' width={40}"),
    ])
    # 노드마다 제품 로고(/images/proxcenter-logo.svg = MOAVI 심볼)가 붙어 있던 것 → 클러스터·서버·컴퓨터 아이콘
    for _name, _size, _icon, _extra in (("ClusterNode", 18, "ri-stack-line", ", color: 'var(--mui-palette-primary-main)'"),
                                        ("HostNode", 15, "ri-server-line", ", color: 'var(--mui-palette-primary-main)'"),
                                        ("VmSummaryNode", 13, "ri-computer-line", ", opacity: 0.6")):
        sub_file(TOPO / f"{_name}.tsx",
                 r"<img src='/images/proxcenter-logo\.svg' alt='' width=\{" + str(_size) + r"\} height=\{" + str(_size) + r"\} style=\{\{ flexShrink: 0(?:, opacity: 0\.5)? \}\} />",
                 f"<i className='{_icon}' style={{{{ fontSize: {_size}, lineHeight: 1, flexShrink: 0{_extra} }}}} />")

# 정보(About) 창: 릴리스 이력을 브라우저가 아니라 서버가 받음 (overlay api/v1/moavi/releases — 사내망·GitHub 호출 한도로 비던 문제),
#   '버그 신고'는 공개 설치 저장소의 GitHub 이슈 대신 매커스 기술 지원 메일
if UP < (1, 4, 13): patch(FE / "src/components/dialogs/AboutDialog.tsx", [
    (r"fetch\(`https://api\.github\.com/repos/\$\{GITHUB_REPO\}/releases\?per_page=10`, \{\n\s*headers: \{[^}]*\}\n\s*\}\)",
     "fetch('/api/v1/moavi/releases') // MOAVI: 서버가 GitHub 릴리스를 받음 (사내망·호출 한도)",
     "/api/v1/moavi/releases"),
    (r"href=\{`\$\{GITHUB_URL\}/issues`\}", f"href='{MAKUS_CONTACT}'", f"href='{MAKUS_CONTACT}'"),
])

# v1.4.13~: 원래 정보 창(AboutDialog)이 없어지고 '새로운 기능'(원제작자 변경 기록) 창만 남음 → MOAVI 정보 창(overlay MoaviAboutDialog.tsx)
#   프로필 메뉴에 '정보'(MOAVI 버전·공급사·기술 크레딧·오픈소스 고지·기술 지원·릴리스 이력), 업데이트 알림을 누르면 이 창
#   ('새로운 기능' 메뉴는 위에서 숨김 — 원제작자 변경 기록이라 MOAVI 릴리스와 다름)
if UP >= (1, 4, 13):
    patch(FE / "src/components/layout/vertical/NavbarContent.jsx", [
        (r"(import WhatsNewDialog, \{ useWhatsNew \} from '@components/dialogs/WhatsNewDialog'\n)",
         r"\1import MoaviAboutDialog from '@components/moavi/MoaviAboutDialog' // MOAVI: 정보 창" + "\n", "import MoaviAboutDialog"),
        (r"(\n([ \t]*)const \{ open: whatsNewOpen, [^\n]*\n)",
         r"\1\2const [moaviAboutOpen, setMoaviAboutOpen] = useState(false) // MOAVI: 정보 창" + "\n", "const [moaviAboutOpen, setMoaviAboutOpen]"),
        (r"(\n[ \t]*setNotifAnchor\(null\)\n[ \t]*)openWhatsNew\(\)\n",
         r"\1setMoaviAboutOpen(true) // MOAVI: 업데이트 알림 → 정보 창" + "\n", "setMoaviAboutOpen(true) // MOAVI: 업데이트 알림"),
        (r"(\n([ \t]*)<Divider />\n\n[ \t]*<MenuItem onClick=\{handleLogout\})",
         r"\n\2<MenuItem onClick={() => { setUserAnchor(null); setMoaviAboutOpen(true) }}>{/* MOAVI: 정보 */}" + "\n"
         r"\2  <ListItemIcon>" + "\n" + r"\2    <i className='ri-information-line' />" + "\n" + r"\2  </ListItemIcon>" + "\n"
         r"\2  {locale === 'en' ? 'About MOAVI' : 'MOAVI 정보'}" + "\n" + r"\2</MenuItem>" + "\n" + r"\1",
         "{/* MOAVI: 정보 */}"),
        (r"(\n([ \t]*)\{/\* What's New Dialog \*/\}\n)",
         r"\n\2<MoaviAboutDialog open={moaviAboutOpen} onClose={() => setMoaviAboutOpen(false)} />{/* MOAVI */}" + "\n" + r"\1",
         "<MoaviAboutDialog open="),
    ])

# 설정 > 인공지능 저장 즉시 상단 바에 반영 — 'AI 어시스턴트 활성화'·'떠 있는 도우미 버튼 표시'를 바꿔도 새로 고침해야 바뀌던 것
#   상단 바는 화면을 처음 열 때 한 번만 AI 상태를 읽었음 → 저장하면 'moavi-ai-settings' 신호, 상단 바가 다시 읽음 (끄기도 반영)
patch(FE / "src/components/layout/vertical/NavbarContent.jsx", [
    (r"\n([ \t]*)fetch\('/api/v1/moavi/ai/chat'\) // MOAVI\n",
     r"\n\1const moaviLoad = () => fetch('/api/v1/moavi/ai/chat') // MOAVI" + "\n", "const moaviLoad = () =>"),
    (r"\.then\(json => \{ if \(json\?\.data\?\.enabled\) setAiEnabled\(true\); setMoaviAiFab\(json\?\.data\?\.floatingButton !== false\) \}\)\n([ \t]*)\.catch\(\(\) => \{\}\)\n",
     ".then(json => { setAiEnabled(!!json?.data?.enabled); setMoaviAiFab(json?.data?.floatingButton !== false) })\n"
     r"\1.catch(() => {})" + "\n"
     "    moaviLoad()\n"
     "    window.addEventListener('moavi-ai-settings', moaviLoad) // MOAVI: 설정 > 인공지능 저장 즉시 반영\n"
     "    return () => window.removeEventListener('moavi-ai-settings', moaviLoad)\n",
     "addEventListener('moavi-ai-settings'"),
])
patch(FE / "src/app/(dashboard)/settings/page.jsx", [
    (r"(\n([ \t]*)if \(result\.success\) \{\n[ \t]*setTestResult\(\{ type: 'success', message: t\('settings\.saved'\) \}\)\n)",
     r"\1\2  window.dispatchEvent(new Event('moavi-ai-settings')) // MOAVI: 상단 바 AI 버튼 즉시 반영" + "\n",
     "new Event('moavi-ai-settings')"),
])

# 자원 관리 > Ceph 한눈에. 화면 전체를 바꾼 파일은 6-1에서 overlay로 복사한다.
_ceph = FE / "src/components/ceph/cockpit"
patch(_ceph / "HostMap.tsx", [
    (r"function CellSummary\(", "export function CellSummary(", "export function CellSummary("),
])
patch(_ceph / "HealthRail.tsx", [
    (r"\{fill && facts && <FactsBlock", "{facts && <FactsBlock", "{facts && <FactsBlock"),
])
# 한눈에와 OSD 활동 그래프가 같은 눈금·툴팁을 사용한다.
patch(_ceph / "PerformanceTab.tsx", [
    (r"import \{ useMemo,", "import { useId, useMemo,", "import { useId, useMemo,"),
    (r"const WASH_OPACITY = 0.1\n", "", "ceph-area-"),
    (r"interface ChartSeries \{", """type ChartRow = Pick<PerfRow, 't'> & Partial<PerfRow> & { average?: number | null; maximum?: number | null }

export interface ChartSeries {""", "type ChartRow ="),
    (r"key: Exclude<keyof PerfPoint", "key: Exclude<keyof ChartRow", "key: Exclude<keyof ChartRow"),
    (r"function useTimeFormat\(rows: PerfRow", "function useTimeFormat(rows: ChartRow", "function useTimeFormat(rows: ChartRow"),
    (r"rows: PerfRow\[\]; series:", "rows: ChartRow[]; series:", "rows: ChartRow[]; series:"),
    (r"  const time = useTimeFormat\(rows\)", """  const time = useTimeFormat(rows)
  const gradient = 'ceph-area-' + useId().replace(/:/g, '')""", "ceph-area-"),
    (r"margin=\{\{ top: 6, right: right \? 4 : 10, bottom: 0, left: 0 \}\}>", """margin={{ top: 12, right: right ? 10 : 40, bottom: 2, left: 6 }}>
          <defs>
            {series.map(s => (
              <linearGradient key={s.key} id={gradient + s.key} x1='0' y1='0' x2='0' y2='1'>
                <stop offset='0%' stopColor={s.color} stopOpacity={0.28} />
                <stop offset='100%' stopColor={s.color} stopOpacity={0.02} />
              </linearGradient>
            ))}
          </defs>""", "id={gradient + s.key}"),
    (r"<CartesianGrid vertical=", "<CartesianGrid strokeDasharray='4 4' vertical=", "<CartesianGrid strokeDasharray"),
    (r"fill=\{s.color\}\n              fillOpacity=\{s.bare \? 0 : WASH_OPACITY\}", "fill={s.bare ? 'none' : `url(#${gradient + s.key})`}\n              fillOpacity={1}", "url(#${gradient"),
    (r"function SlowestCard\(", "export function SlowestCard(", "export function SlowestCard("),
])
patch(_ceph / "LogsTab.tsx", [
    (r"ToggleButtonGroup, Typography }", "ToggleButtonGroup, Typography, useMediaQuery }", "Typography, useMediaQuery"),
    (r"  const columns = useMemo", """  const compact = useMediaQuery('(max-width: 960px)')
  const columns = useMemo""", "const compact = useMediaQuery"),
    (r"    \{ field: 'time', headerName", """    ...(compact ? [] : [
    { field: 'time', headerName""", "...(compact ? [] : ["),
    (r"    \{\n      field: 'message',", """    ] as GridColDef<CephLogEntry>[]),
    {
      field: 'message',""", "] as GridColDef<CephLogEntry>[]),"),
    (r"minWidth: 240,", "minWidth: compact ? 0 : 240,", "minWidth: compact ? 0 : 240"),
    (r"""<Box component='span' sx=\{\{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' \}\} title=\{p.row.message\}>""",
     """<Box component='span' sx={compact ? { display: 'block', whiteSpace: 'normal', overflowWrap: 'anywhere', py: 1 } : { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={p.row.message}>
          {compact && <Box component='span' sx={{ display: 'block', mb: 0.5 }}>{shownTime(p.row.time)} <LevelChip level={p.row.level} /> {p.row.daemon}</Box>}""", "shownTime(p.row.time)"),
    (r"  \], \[t\]\)", "  ], [t, compact])", "], [t, compact])"),
    (r"              rows=\{shown\}", """              getRowHeight={compact ? () => 'auto' : undefined}
              rows={shown}""", "getRowHeight={compact"),
    (r"""<Box data-testid='logs-grid-slot' sx=.*\n          <Box data-testid='logs-grid' sx=.*\n            <DataGrid""",
     """<Box data-testid='logs-grid-slot'>
          <Box data-testid='logs-grid'>
            <DataGrid
              autoHeight""", "autoHeight"),
])
patch(_ceph / "LogsTab.test.tsx", [
    (r"    // Out of the flow:.*\n.*logs-grid-slot.*\n.*logs-grid'.*\n",
     """    // MOAVI: 페이지 단위로 문서와 함께 스크롤한다.
    expect(screen.getByTestId('logs-grid')).not.toHaveStyle({ position: 'absolute' })
    expect(screen.getByRole('grid').closest('.MuiDataGrid-autoHeight')).toBeTruthy()
""", ".MuiDataGrid-autoHeight"),
])

_ceph_labels = _json.loads((KIT / "i18n/ceph-glance.json").read_text(encoding="utf-8"))
for _lang in ("ko", "en", "de", "es", "fr", "zh-CN"):
    _file = FE / f"src/messages/{_lang}.json"
    _labels = {k: pair[0 if _lang == "ko" else 1] for k, pair in _ceph_labels.items()}
    _block = _json.dumps(_labels, ensure_ascii=False, indent=2).replace("\n", "\n    ")
    _before = _file.read_text(encoding="utf-8")
    _after = re.sub(r'(^  "cephCockpit": \{\n)(?:    "glance": \{\n.*?^    \},\n)?',
                    lambda m: m[1] + '    "glance": ' + _block + ',\n', _before, count=1, flags=re.M | re.S)
    _cockpit = _json.loads(_after)["cephCockpit"]
    for _old, _ko, _en in (
        (_cockpit["pools"]["ruleOpen"], "CRUSH 열기, 규칙 {rule}", "Open CRUSH, rule {rule}"),
        (_cockpit["provision"]["deploy"]["monitors"]["none"],
         "다른 온라인 노드가 없습니다. 나중에 서비스·설정에서 모니터를 추가하세요.",
         "No other node is online. Add monitors later under Services & settings."),
    ):
        _after = _after.replace(_json.dumps(_old, ensure_ascii=False), _json.dumps(_ko if _lang == "ko" else _en, ensure_ascii=False), 1)
    if _json.loads(_after)["cephCockpit"]["glance"] != _labels:
        sys.exit(f"{_file} Ceph 문구 위치를 확인하세요.")
# 하드웨어 상태 한눈에 보기
_hardware_labels = _json.loads((KIT / "i18n/hardware.json").read_text(encoding="utf-8"))
for _lang in ("ko", "en", "de", "es", "fr", "zh-CN"):
    _file = FE / f"src/messages/{_lang}.json"
    _before = _file.read_text(encoding="utf-8")
    _labels = {k: pair[0 if _lang == "ko" else 1] for k, pair in _hardware_labels.items()}
    _block = _json.dumps(_labels, ensure_ascii=False, indent=2).replace("\n", "\n  ")
    _after = re.sub(r'^\{\n(?:  "hardwareHealth": \{\n.*?^  \},\n)?',
                    lambda m: '{\n  "hardwareHealth": ' + _block + ',\n', _before, count=1, flags=re.M | re.S)
    if _json.loads(_after)["hardwareHealth"] != _labels:
        sys.exit(f"{_file} 하드웨어 상태 문구 위치를 확인하세요.")
    if _after != _before:
        _file.write_text(_after, encoding="utf-8")
        changed.append(str(_file.relative_to(ROOT)))

# 리소스 한눈에 보기. 화면과 UI 시험은 6-1의 overlay에서 복사한다.
_resource_labels = _json.loads((KIT / "i18n/resources.json").read_text(encoding="utf-8"))
for _lang in ("ko", "en", "de", "es", "fr", "zh-CN"):
    _file = FE / f"src/messages/{_lang}.json"
    _before = _file.read_text(encoding="utf-8")
    _labels = {k: pair[0 if _lang == "ko" else 1] for k, pair in _resource_labels.items()}
    _block = _json.dumps(_labels, ensure_ascii=False, indent=2).replace("\n", "\n    ")
    _after = re.sub(r'(^  "resources": \{\n)(?:    "overview": \{\n.*?^    \},\n)?',
                    lambda m: m[1] + '    "overview": ' + _block + ',\n', _before, count=1, flags=re.M | re.S)
    if _json.loads(_after)["resources"]["overview"] != _labels:
        sys.exit(f"{_file} 리소스 문구 위치를 확인하세요.")
    if _after != _before:
        _file.write_text(_after, encoding="utf-8")
        changed.append(str(_file.relative_to(ROOT)))

# 리소스 화면 (v1.4.13~ 용량 콕핏)
#   ① 시뮬레이션: 작은 소제목(VM 템플릿·시나리오)과 첫 칸(클러스터)이 입력칸 이름표와 겹치던 것 → 간격
#   ② AI 권장 사항·예측 해석: 설명과 권장 조치를 한 문단에 이어 붙여 읽기 힘들던 것 → 두 줄, 조치는 옅은 바탕 상자, 줄 간격
if UP >= (1, 4, 13):
    _cockpit = FE / "src/app/(dashboard)/infrastructure/resources/components/cockpit"
    patch(_cockpit / "CapacitySimulator.tsx", [
        (r"<Stack spacing=\{2\}>", "<Stack spacing={2.5} sx={{ pt: 1 }}>{/* MOAVI: 이름표 겹침 */}", "MOAVI: 이름표 겹침"),
    ])
    sub_file(_cockpit / "CapacitySimulator.tsx", r"(<Typography variant=\"overline\" color=\"text\.secondary\" sx=\{\{ )lineHeight: 1( \}\}>)", r"\1lineHeight: 1.6\2")
    patch(_cockpit / "ui.tsx", [
        (r"<Typography variant=\"body2\" color=\"text\.secondary\">\n(\s*)\{explanation\}\n\s*\{explanation && action && ' '\}\n",
         "<Typography variant=\"body2\" component=\"div\" color=\"text.secondary\" sx={{ lineHeight: 1.7 }}>{/* MOAVI: 설명·조치 두 줄 */}\n\\1{explanation}\n",
         "MOAVI: 설명·조치 두 줄"),
        (r"<Box component=\"span\" sx=\{\{ color: 'text\.primary', fontWeight: 600, whiteSpace: 'normal' \}\}>",
         "<Box sx={{ mt: 0.75, px: 1.25, py: 0.75, borderRadius: 1, bgcolor: 'action.hover', color: 'text.primary', fontWeight: 600, whiteSpace: 'normal', lineHeight: 1.7 }}>",
         "bgcolor: 'action.hover', color: 'text.primary', fontWeight: 600"),
    ])
    #   ⑤ 예측 AI 해석·AI 권장 사항이 '제때 응답하지 않아 규칙 기반 해석'으로 떨어지던 것 (같은 모델로 권장 사항은 되는데 예측은 실패)
    #      한국어 응답은 토큰을 더 써 1500 토큰에서 JSON 이 잘림 → 해석 불가 / 45초 제한 → 4096 토큰·120초
    for _svc in ("forecastInsightsService.ts", "optimizationPlanService.ts"):
        patch(FE / "src/lib/resources" / _svc, [
            (r"const MODEL_TIMEOUT_MS = 45_000\n", "const MODEL_TIMEOUT_MS = 120_000 // MOAVI: 한국어 응답·느린 모델 (원래 45초)\n", "MOAVI: 한국어 응답·느린 모델"),
            (r"const MAX_TOKENS = 1500\n", "const MAX_TOKENS = 4096 // MOAVI: 한국어는 토큰을 더 써 1500 이면 JSON 이 잘림\n", "MOAVI: 한국어는 토큰을 더 써"),
        ])
    #   ③ 탭 이름 '지속 가능성'(Sustainability 직역) → '그린 IT' — 전력·CO₂·에너지 비용 화면, 설정의 '그린 IT (에너지·탄소)'와 같게
    sub_file(FE / "src/messages/ko.json", r'"sustainability": "지속 가능성",', '"sustainability": "그린 IT",')
    #   ④ 용량 보고서 PDF: PDF 변환기(weasyprint)가 flex 머리부를 겹쳐 그려 로고가 제목 위에 얹히던 것 → 로고는 오른쪽 위 고정,
    #      요약 카드는 4개씩 두 줄, 표 머리 바탕·줄무늬·소제목 강조 띠, 한글 글꼴(나눔고딕, 이미지에 포함) 먼저
    patch(FE / "src/lib/resources/capacityReportHtml.ts", [
        (r"  body \{ font-family: 'DejaVu Sans', Arial, sans-serif; font-size: 9pt; color: #222; \}\n",
         "  body { font-family: 'NanumGothic', 'Nanum Gothic', 'DejaVu Sans', sans-serif; font-size: 9pt; color: #1f2937; line-height: 1.45; } /* MOAVI: 보고서 가독성 */\n",
         "MOAVI: 보고서 가독성"),
        (r"  header \{ display: flex; align-items: center; justify-content: space-between; border-bottom: 3px solid (\$\{e\(input\.brandColor\)\}); padding-bottom: 8px; margin-bottom: 14px; \}\n  header img \{ height: 34px; \}\n",
         r"  header { position: relative; min-height: 34px; border-bottom: 3px solid \1; padding: 0 130px 8px 0; margin-bottom: 14px; }" + "\n"
         r"  header img { position: absolute; right: 0; top: 0; height: 30px; }" + "\n",
         "header img { position: absolute; right: 0; top: 0"),
        (r"  h2 \{ font-size: 11pt; color: (\$\{e\(input\.brandColor\)\}); margin: 18px 0 6px; \}\n",
         r"  h2 { font-size: 11pt; color: \1; margin: 18px 0 6px; border-left: 4px solid \1; padding-left: 6px; }" + "\n",
         "border-left: 4px solid"),
        (r"  \.kpis \{ display: flex; flex-wrap: wrap; gap: 6px; \}\n  \.kpi \{ flex: 1 1 22%; ",
         "  .kpis { overflow: hidden; }\n  .kpi:nth-child(4n) { margin-right: 0; }\n  .kpi { float: left; box-sizing: border-box; width: 23.8%; margin: 0 1.6% 6px 0; ",
         ".kpi:nth-child(4n) { margin-right: 0; }"),
        (r"  th \{ text-align: left; font-size: 8pt; color: #555; border-bottom: 1\.5px solid #bbb; padding: 4px; \}\n",
         "  th { text-align: left; font-size: 8pt; color: #334155; background: #f1f5f9; border-bottom: 1.5px solid #cbd5e1; padding: 5px 4px; }\n"
         "  tbody tr:nth-child(even) td { background: #f8fafc; }\n",
         "tbody tr:nth-child(even) td"),
    ])

# 게스트 파일 복원 기본 폴더(Linux) '~/proxcenter-restore' → '~/moavi-restore' (Windows 는 위 제품명 치환으로 이미 C:\MOAVI-Restore)
#   소문자라 제품명 치환에서 빠졌음. 기본값 정의·설정 화면·복원 창·데모 자료 모두
for _gfr in ("src/lib/guestFileRestore/settings.ts", "src/components/settings/GuestFileRestoreTab.tsx",
             "src/components/backups/RestoreToGuestDialog.tsx", "src/lib/demo/mocks/settings.ts"):
    if fe_path(FE / _gfr).exists():
        sub_file(FE / _gfr, r"~/proxcenter-restore", "~/moavi-restore")

# 화면에 보이는 버전 = MOAVI 제품 버전 (overlay lib/moavi/version.ts) — 정식 릴리스 번호, main('dev')·시험 빌드('test-…')는
#   마지막 정식 번호. 예전엔 로그인 화면은 dev 면 숨김, 화면 아래 문구는 'vdev'·'vtest-…' 가 그대로 보였음
patch(FE / "src/components/login/LoginFormPanel.jsx", [
    (r"// MOAVI: 릴리스 빌드의 버전\(NEXT_PUBLIC_APP_VERSION\)만 표시, 개발 빌드\(dev\)는 숨김\nconst APP_VERSION = [^\n]*\n",
     # 주석에 NEXT_PUBLIC_APP_VERSION 을 남김 — 위(로그인 화면 로고·버전) 패치의 완료 표시라, 지우면 다시 돌릴 때 경고
     "// MOAVI: 제품 버전 — 정식 릴리스 번호(NEXT_PUBLIC_APP_VERSION), main·시험 빌드는 마지막 정식 번호 (overlay lib/moavi/version.ts)\n"
     "import { MOAVI_VERSION as APP_VERSION } from '@/lib/moavi/version'\n",
     "MOAVI_VERSION as APP_VERSION"),
])
# v1.5.1 에서 쓰지 않던 vertical Footer·FooterContent 삭제 → 파일이 있을 때만
if fe_path(FE / "src/components/layout/vertical/FooterContent.jsx").exists():
    patch(FE / "src/components/layout/vertical/FooterContent.jsx", [
        (r"(import \{ APP_VERSION \} from '@/config/version'\n)",
         r"\1import { MOAVI_VERSION } from '@/lib/moavi/version' // MOAVI: 제품 버전" + "\n", "import { MOAVI_VERSION }"),
        (r"\$\{appName\} - v\$\{APP_VERSION\}`", "${appName} - v${MOAVI_VERSION}`", "v${MOAVI_VERSION}`"),
    ])

# 스토리지 내용 화면: 서버가 보낸 오류(Proxmox 메시지 — keyring 없음·모니터 연결 실패 등)를 버리고 'HTTP 500' 만 보여 주던 것
#   → 오류 문구를 함께 표시 (원인을 화면에서 바로 알 수 있게)
patch(FE / "src/components/storage/StorageContentBrowser.tsx", [
    (r"(/content`,\n(\s*)\{ cache: 'no-store' \}\n\s*\)\n\n(\s*))if \(!res\.ok\) throw new Error\(`HTTP \$\{res\.status\}`\)\n",
     r"\1// MOAVI: 서버가 준 오류 문구(Proxmox 메시지)를 함께 표시 — 원래는 'HTTP 500' 만" + "\n"
     r"\3if (!res.ok) {" + "\n"
     r"\3  const j = await res.json().catch(() => null)" + "\n"
     r"\3  throw new Error(j?.error ? `${j.error} (HTTP ${res.status})` : `HTTP ${res.status}`)" + "\n"
     r"\3}" + "\n",
     "서버가 준 오류 문구(Proxmox 메시지)를 함께 표시"),
])

# 모니터링 > 경보 화면에 하드웨어(BMC) 경보 함께 표시 + 확인(누가·언제)을 서버에 기록 (overlay components/moavi/moaviBmcAlertRows.tsx·moaviBmcAck.js)
#   표·요약(위험·주의·확인됨)에 BMC 행을 더함. BMC 행도 다른 경보와 같은 버튼 — 확인(누가·언제 서버 기록)·음소거(같은 지문)·삭제(이번 발생을 목록에서 지움)
#   상태 칸에 확인한 사람·시각 (BMC·백엔드 경보 모두)
if alerts_page.exists():
    # 이미 적용된 저장소 정리 (예전 import·BMC 전용 버튼·'지우지 않음' 줄) — patch 보다 먼저
    sub_file(alerts_page, r"import \{ ackBmcAlerts, isBmcAlertId, MoaviBmcAlertActions, moaviBmcSummary, useMoaviBmcAlertRows \}",
             "import { ackBmcAlerts, deleteBmcAlerts, isBmcAlertId, MoaviStatusCell, moaviBmcSummary, refreshBmcAlerts, useMoaviBmcAlertRows }")
    sub_file(alerts_page, r"\n\n        if \(p\.row\._moaviBmc\) return <MoaviBmcAlertActions [^\n]*\n", "\n")
    sub_file(alerts_page, r"    ids = ids\.filter\(i => !isBmcAlertId\(i\)\) // MOAVI: BMC 경보는 지우지 않음[^\n]*\n",
             "    if (ids.some(isBmcAlertId)) { const ok = await deleteBmcAlerts(ids.filter(isBmcAlertId)); if (!ok) showToast(t('alerts.errors.bmcActionFailed'), 'error'); ids = ids.filter(i => !isBmcAlertId(i)); if (!ids.length) { if (ok) setSelectionModel({ type: 'include', ids: new Set() }); return } } // MOAVI: BMC 삭제 (이번 발생을 목록에서 지움, 실패하면 알림)\n")
    # 예전 BMC 확인·삭제 줄(실패를 알리지 않음)을 실패 알림 줄로
    sub_file(alerts_page, "\\ \\ \\ \\ if\\ \\(isBmcAlertId\\(id\\)\\)\\ \\{\\ await\\ ackBmcAlerts\\(\\[id\\]\\);\\ void\\ moaviBmc\\.mutate\\(\\);\\ showToast\\(t\\('common\\.success'\\),\\ 'success'\\);\\ return\\ \\}\\ //\\ MOAVI:\\ BMC\\ 확인", "    if (isBmcAlertId(id)) { const ok = await ackBmcAlerts([id]); void moaviBmc.mutate(); showToast(ok ? t('common.success') : t('alerts.errors.bmcActionFailed'), ok ? 'success' : 'error'); return } // MOAVI: BMC 확인 (실패하면 false)")
    sub_file(alerts_page, "\\ \\ \\ \\ if\\ \\(ids\\.some\\(isBmcAlertId\\)\\)\\ \\{\\ await\\ ackBmcAlerts\\(ids\\.filter\\(isBmcAlertId\\)\\);\\ void\\ moaviBmc\\.mutate\\(\\);\\ ids\\ =\\ ids\\.filter\\(i\\ =>\\ !isBmcAlertId\\(i\\)\\);\\ if\\ \\(!ids\\.length\\)\\ \\{\\ setSelectionModel\\(\\{\\ type:\\ 'include',\\ ids:\\ new\\ Set\\(\\)\\ \\}\\);\\ showToast\\(t\\('common\\.success'\\),\\ 'success'\\);\\ return\\ \\}\\ \\}\\ //\\ MOAVI:\\ BMC\\ 확인", "    if (ids.some(isBmcAlertId)) { const ok = await ackBmcAlerts(ids.filter(isBmcAlertId)); void moaviBmc.mutate(); if (!ok) showToast(t('alerts.errors.bmcActionFailed'), 'error'); ids = ids.filter(i => !isBmcAlertId(i)); if (!ids.length) { if (ok) { setSelectionModel({ type: 'include', ids: new Set() }); showToast(t('common.success'), 'success') } return } } // MOAVI: BMC 확인 (실패하면 알림)")
    sub_file(alerts_page, "\\ \\ \\ \\ if\\ \\(ids\\.some\\(isBmcAlertId\\)\\)\\ \\{\\ await\\ deleteBmcAlerts\\(ids\\.filter\\(isBmcAlertId\\)\\);\\ ids\\ =\\ ids\\.filter\\(i\\ =>\\ !isBmcAlertId\\(i\\)\\);\\ if\\ \\(!ids\\.length\\)\\ \\{\\ setSelectionModel\\(\\{\\ type:\\ 'include',\\ ids:\\ new\\ Set\\(\\)\\ \\}\\);\\ return\\ \\}\\ \\}\\ //\\ MOAVI:\\ BMC\\ 삭제\\ \\(이번\\ 발생을\\ 목록에서\\ 지움\\)", "    if (ids.some(isBmcAlertId)) { const ok = await deleteBmcAlerts(ids.filter(isBmcAlertId)); if (!ok) showToast(t('alerts.errors.bmcActionFailed'), 'error'); ids = ids.filter(i => !isBmcAlertId(i)); if (!ids.length) { if (ok) setSelectionModel({ type: 'include', ids: new Set() }); return } } // MOAVI: BMC 삭제 (이번 발생을 목록에서 지움, 실패하면 알림)")
    patch(alerts_page, [
        (r"(import \{ useConnections \} from '@/hooks/useConnections'\n)",
         r"\1import { ackBmcAlerts, deleteBmcAlerts, isBmcAlertId, MoaviStatusCell, moaviBmcSummary, refreshBmcAlerts, useMoaviBmcAlertRows } from '@/components/moavi/moaviBmcAlertRows' // MOAVI: BMC 경보" + "\n",
         "from '@/components/moavi/moaviBmcAlertRows'"),
        (r"  const alerts: AlertData\[\] = alertsData\?\.data \|\| \[\]\n",
         "  const moaviBmc = useMoaviBmcAlertRows() // MOAVI: 하드웨어(BMC) 경보도 같은 표에\n"
         "  const alerts: AlertData[] = [...(alertsData?.data || []), ...(moaviBmc.rows as any[])]\n",
         "const moaviBmc = useMoaviBmcAlertRows()"),
        (r"  const summary: AlertSummary = summaryData \|\| \{",
         "  const summary: AlertSummary = moaviBmcSummary(moaviBmc, summaryData) || { // MOAVI: BMC 수 포함",
         "moaviBmcSummary(moaviBmc, summaryData)"),
        (r"(  const handleAcknowledgeSingle = async \(id: string\) => \{\n)",
         r"\1    if (isBmcAlertId(id)) { const ok = await ackBmcAlerts([id]); void moaviBmc.mutate(); showToast(ok ? t('common.success') : t('alerts.errors.bmcActionFailed'), ok ? 'success' : 'error'); return } // MOAVI: BMC 확인 (실패하면 false)" + "\n",
         "    if (isBmcAlertId(id)) {"),
        (r"(  const handleAcknowledgeSelected = async \(ids: string\[\]\) => \{\n)",
         r"\1    if (ids.some(isBmcAlertId)) { const ok = await ackBmcAlerts(ids.filter(isBmcAlertId)); void moaviBmc.mutate(); if (!ok) showToast(t('alerts.errors.bmcActionFailed'), 'error'); ids = ids.filter(i => !isBmcAlertId(i)); if (!ids.length) { if (ok) { setSelectionModel({ type: 'include', ids: new Set() }); showToast(t('common.success'), 'success') } return } } // MOAVI: BMC 확인 (실패하면 알림)" + "\n",
         "ackBmcAlerts(ids.filter(isBmcAlertId)); void moaviBmc.mutate()"),
        (r"(  const handleDeleteAlerts = async \(ids: string\[\]\) => \{\n)",
         r"\1    if (ids.some(isBmcAlertId)) { const ok = await deleteBmcAlerts(ids.filter(isBmcAlertId)); if (!ok) showToast(t('alerts.errors.bmcActionFailed'), 'error'); ids = ids.filter(i => !isBmcAlertId(i)); if (!ids.length) { if (ok) setSelectionModel({ type: 'include', ids: new Set() }); return } } // MOAVI: BMC 삭제 (이번 발생을 목록에서 지움, 실패하면 알림)" + "\n",
         "deleteBmcAlerts(ids.filter(isBmcAlertId))"),
        # 음소거·음소거 해제 뒤 BMC 목록도 새로 고침
        (r"(  const revalidateAll = useCallback\(\(\) => \{\n)",
         r"\1    void refreshBmcAlerts() // MOAVI: BMC 목록도" + "\n",
         "void refreshBmcAlerts() // MOAVI"),
        # 상태 칸에 확인한 사람·시각 (BMC·백엔드 경보 모두)
        (r"\{ field: 'status', headerName: t\('common\.status'\), width: 100, renderCell: \(p\) => <StatusChip status=\{p\.value\} t=\{t\} /> \},",
         "{ field: 'status', headerName: t('common.status'), width: 150, renderCell: (p) => <MoaviStatusCell row={p.row}><StatusChip status={p.value} t={t} /></MoaviStatusCell> }, // MOAVI: 확인한 사람·시각",
         "<MoaviStatusCell row={p.row}>"),
    ])
# 종 메뉴 '모두 확인': BMC 경보도 확인 기록, BMC 만 있어도 동작
patch(FE / "src/components/layout/vertical/NavbarContent.jsx", [
    (r"(  const handleAcknowledgeAll = async \(\) => \{\n)    if \(notifications\.length === 0\) return\n",
     r"\1    if (notifications.length === 0 && !bmcNotifications.some(b => !b.ack)) return // MOAVI: BMC 만 있어도" + "\n"
     r"    await ackMoaviBmcAlerts(bmcNotifications.filter(b => !b.ack).map(b => b.id)) // MOAVI: BMC 확인 기록" + "\n",
     "await ackMoaviBmcAlerts(bmcNotifications"),
    (r"(import MoaviBmcNotifItem, \{ moaviBmcNotifications \} from '@components/moavi/MoaviBmcNotifItem' // MOAVI\n)",
     r"\1import { ackBmcAlerts as ackMoaviBmcAlerts } from '@components/moavi/moaviBmcAck' // MOAVI: BMC 확인" + "\n",
     "import { ackBmcAlerts as ackMoaviBmcAlerts }"),
    (r"(\n(\s*))\{notifications\.length > 0 && \(\n(\s*)<Box sx=\{\{ px: 2, py: 1, display: 'flex', gap: 1, justifyContent: 'center' \}\}>",
     r"\1{(notifications.length > 0 || bmcNotifications.some(b => !b.ack)) && ( // MOAVI: BMC 만 있어도 '모두 확인'" + "\n" + r"\3<Box sx={{ px: 2, py: 1, display: 'flex', gap: 1, justifyContent: 'center' }}>",
     "(notifications.length > 0 || bmcNotifications.some(b => !b.ack))"),
])

# VM 상태 감시 — 관리자 종료·예기치 않은 종료·응답 없음 (overlay lib/moavi/vmhealth) — 서버 감시 시작
patch(FE / "src/instrumentation-node.ts", [
    (r"(import \{ startMoaviBmcMonitor \} from '@/lib/moavi/bmc/monitor'[^\n]*\n)",
     r"\1import { startMoaviVmHealthMonitor } from '@/lib/moavi/vmhealth/monitor' // MOAVI: VM 상태 감시" + "\n",
     "import { startMoaviVmHealthMonitor }"),
    (r"(console\.error\('\[startup\] MOAVI BMC monitor failed to start \(non-fatal\):', err\)\n  \}\n)",
     r"\1\n  try {\n    // MOAVI: VM 상태 감시 — 1분마다 클러스터 API 2회로 관리자 종료와 예기치 않은 종료를 구분\n    startMoaviVmHealthMonitor()\n  } catch (err) {\n    console.error('[startup] MOAVI VM health monitor failed to start (non-fatal):', err)\n  }\n",
     "startMoaviVmHealthMonitor()"),
])
# 백업 화면 미리 읽기 — PVE 실행 이력·PBS 스냅샷 목록 캐시를 서버가 미리 채움 (overlay lib/moavi/backupPrewarm.ts, 끄기 MOAVI_BACKUP_PREWARM=0)
patch(FE / "src/instrumentation-node.ts", [
    (r"(import \{ startMoaviVmHealthMonitor \} from '@/lib/moavi/vmhealth/monitor'[^\n]*\n)",
     r"\1import { startMoaviBackupPrewarm } from '@/lib/moavi/backupPrewarm' // MOAVI: 백업 화면 미리 읽기" + "\n",
     "import { startMoaviBackupPrewarm }"),
    (r"(console\.error\('\[startup\] MOAVI VM health monitor failed to start \(non-fatal\):', err\)\n  \}\n)",
     r"\1\n  try {\n    // MOAVI: 백업 화면 미리 읽기 — 처음 여는 사람이 30일 실행 이력·전체 스냅샷 목록을 기다리지 않게\n    startMoaviBackupPrewarm()\n  } catch (err) {\n    console.error('[startup] MOAVI backup prewarm failed to start (non-fatal):', err)\n  }\n",
     "startMoaviBackupPrewarm()"),
])
# 예전 'VM 상태 감시' 상황판 화면(메뉴)은 없앰 — 모두 'VM 상태 현황' 위젯 안에서
_vmh_old_page = FE / "src/app/(dashboard)/infrastructure/vm-health"
if _vmh_old_page.exists():
    shutil.rmtree(_vmh_old_page)
    changed.append(str(_vmh_old_page.relative_to(ROOT)))
# VM 상태 감시 화면은 MOAVI 'VM 상태 현황' 위젯에만 — 원래 위젯(VM 히트맵·노드별 VM·VM 요약)과 인벤토리 트리는 원래대로
#   예전 버전이 고쳐 둔 곳을 되돌림 (이미 원래대로면 아무것도 안 함). 표시는 MoaviVmHealthWidget.jsx
_VMH_IMPORT = r"import \{[^\n]*\} from '@/components/moavi/moaviVmHealth'[^\n]*\n"
_vmh_heat = FE / "src/components/dashboard/widgets/VmHeatmapWidget.jsx"
for _pat, _rep in (
    (_VMH_IMPORT, ""),
    (r"  [^\n]*: '#[0-9a-f]{6}', // MOAVI: (?:관리자 종료|예기치 않은 종료|응답 없음 의심|응답 없음|점검 중)\n", ""),
    (r"[ \t]*const moaviVmHealth = useMoaviVmHealth\(\)[^\n]*\n", ""),
    (r"return \{ \.\.\.g, cpuPct, ramPct, status: moaviGuestStatus\(g, moaviVmHealth\), moaviHealth: moaviHealthOf\(g, moaviVmHealth\) \} // MOAVI", "return { ...g, cpuPct, ramPct }"),
    (r"minThreshold, moaviVmHealth\]\)", "minThreshold])"),
    (r"if \(mode === 'status'\) return \{ total: guests\.length, running, stopped, unexpected:[^\n]*// MOAVI", "if (mode === 'status') return { total: guests.length, running, stopped }"),
    (r"\n[ \t]*\{stats\.unexpected > 0 && <Typography[^\n]*\{/\* MOAVI \*/\}", ""),
    (r"getStatusColor\(moaviTileStatus\(vm\)\) // MOAVI", "getStatusColor(vm.status)"),
    (r"opacity: mode === 'status' && !isRunning && vm\.status !== 'unexpected-stop' \? 0\.5 : 1,[^\n]*", "opacity: mode === 'status' && !isRunning ? 0.5 : 1,"),
    (r"<MoaviStatusText status=\{[^}\n]*\} />", "{vm.status}"),
    (r"\n[ \t]*<MoaviVmHealthNote vm=\{vm\} />", ""),
):
    sub_file(_vmh_heat, _pat, _rep)
_vmh_ng = FE / "src/components/dashboard/widgets/NodeGuestsWidget.jsx"
sub_file(_vmh_ng, _VMH_IMPORT, "")
sub_file(_vmh_ng, r"<MoaviGuestDot vm=\{vm\} fallbackColor=\{getStatusColor\(vm\.status\)\} border=\{c\.dotBorder\} />",
         "<Box sx={{ position: 'absolute', bottom: -1, right: -2, width: 6, height: 6, borderRadius: '50%', bgcolor: getStatusColor(vm.status), border: `1px solid ${c.dotBorder}` }} />")
_vmh_gs = FE / "src/components/dashboard/widgets/GuestsSummaryWidget.jsx"
sub_file(_vmh_gs, _VMH_IMPORT, "")
sub_file(_vmh_gs, r"\n[ \t]*<MoaviUnexpectedCount [^\n]*/>", "")
_vmh_ti = FE / "src/app/(dashboard)/infrastructure/inventory/components/TreeIcons.tsx"
sub_file(_vmh_ti, r", lock, moaviColor \}: \{", ", lock }: {")
sub_file(_vmh_ti, r"; lock\?: string; moaviColor\?: string /\* MOAVI: VM 상태 감시 색 \*/ \}\)", "; lock?: string })")
sub_file(_vmh_ti, r"const dotColor = moaviColor \|\| \((status === 'running' \? '#4caf50' : status === 'paused' \? '#ed6c02' : '#f44336')\)[^\n]*", r"const dotColor = \1")
_vmh_vi = FE / "src/app/(dashboard)/infrastructure/inventory/components/VmItem.tsx"
sub_file(_vmh_vi, _VMH_IMPORT, "")
sub_file(_vmh_vi, r"<MoaviTreeStatusIcon connId=\{connId\} vmid=\{vmid\} status=\{status\} type=\"vm\"", "<StatusIcon status={status} type=\"vm\"")

# 7) 저장소 첫 화면 README를 MOAVI용으로 교체 (upstream README는 머지 때마다 덮어씀)
copy(KIT / "README.root.md", ROOT / "README.md")

# 8) next build 힙 한도: Private 저장소의 GitHub 러너(7GB)는 Node 기본 한도(~2GB)로는 OOM 발생
dockerfile = FE / "Dockerfile"
if "ARG NODE_OPTIONS" not in dockerfile.read_text(encoding="utf-8"):
    sub_file(dockerfile, r"\nRUN npm run build\n",
             "\n# MOAVI: raise V8 heap for next build (override with --build-arg NODE_OPTIONS=...)\n"
             "ARG NODE_OPTIONS=--max-old-space-size=6144\n"
             "RUN npm run build\n", count=1)
    if "ARG NODE_OPTIONS" not in dockerfile.read_text(encoding="utf-8"):
        sys.exit("frontend/Dockerfile 구조가 바뀌었습니다. RUN npm run build 앞에 ARG NODE_OPTIONS를 수동으로 넣으세요.")

# 9) 긴 한국어 문구 줄이기 (2026-11-03 — "문장이 너무 길다") — moavi/i18n/ko-short.json {키: [원문, 줄인 문구]}
#    화면 문구 파일(ko.json)에서 그 키의 문구가 원문과 '똑같을 때만' 바꿈 → upstream 이 문구를 고치면 새 문구를 덮지 않음
#    (그런 키는 아래에 몇 개인지만 알림 — ko-short.json 을 새 원문 기준으로 다시 만들면 됨). 다른 MOAVI 패치보다 뒤에서 실행
if _SHORT_DATA:
    _ko = FE / "src/messages/ko.json"
    _txt = _ko.read_text(encoding="utf-8")
    _stale = 0
    #    [원문, 줄인 문구, (예전에 반영한 줄인 문구 …)] — 셋째부터는 이전 반영본이 남아 있을 때도 새 문구로 바꾸기 위함
    #    MOAVI 가 넣는 문구(_MOAVI_OWN)는 건너뜀 — 위(처음 부분) 설명
    for _key, _e in _SHORT_DATA.items():
        if _key in _MOAVI_OWN:
            continue
        _leaf = _json.dumps(_key.rsplit(".", 1)[-1], ensure_ascii=False)
        _n = f"{_leaf}: {_json.dumps(_e[1], ensure_ascii=False)}"
        _hit = False
        for _orig in [_e[0], *_e[2:]]:
            _o = f"{_leaf}: {_json.dumps(_orig, ensure_ascii=False)}"
            if _o in _txt:
                _txt = _txt.replace(_o, _n)
                _hit = True
        if not _hit and _n not in _txt:
            _stale += 1
    if _txt != _ko.read_text(encoding="utf-8"):
        _json.loads(_txt)  # 깨진 JSON 이면 여기서 멈춤
        _ko.write_text(_txt, encoding="utf-8")
        changed.append(str(_ko.relative_to(ROOT)))
    if _stale:
        print(f"(참고) ko-short.json 의 {_stale}개 키는 upstream 문구가 바뀌어 건너뜀 — 새 문구로 다시 만들 때 반영")

# 10) 네트워크 보안 용어 통일 (2026-11-17 — upstream 한국어가 '마이크로 세분화'·'Security Group'·'IP Set' 과 우리말이 섞임)
#     ko.json 문구에서만 바꿈 (키는 영문이라 영향 없음). 받침이 생기는 말은 뒤 조사도 함께
_KO_TERMS = [
    ("마이크로 세분화를", "마이크로 세그멘테이션을"), ("마이크로 세분화가", "마이크로 세그멘테이션이"),
    ("마이크로 세분화", "마이크로 세그멘테이션"),
    ("Security Groups", "보안 그룹"), ("Security Group", "보안 그룹"),
    ("IP Set이", "IP 세트가"), ("IP Sets", "IP 세트"), ("IP Set", "IP 세트"),
]
_ko = FE / "src/messages/ko.json"
_txt0 = _ko.read_text(encoding="utf-8")
_txt = _txt0
for _a, _b in _KO_TERMS:
    _txt = _txt.replace(_a, _b)
# 마이크로 세그멘테이션 아래 탭 이름 (2026-11-17 "용어가 직관적이지 못함") — 이 묶음(subTabs)에서만
#   정책 = 영역과 허용 흐름, 관찰 = 차단 예정·차단된 흐름, 편차 = Proxmox 방화벽이 정책과 다른 곳, 기록 = 실행·변경 이력
_SUBTABS = {"overview": ("개요", "현황"), "policy": ("정책", "영역·허용 규칙"), "observation": ("관찰", "트래픽 관찰"),
            "drifts": ("편차", "설정 불일치"), "history": ("기록", "적용 이력")}
def _subtabs(m):
    body = m.group(0)
    for _k, (_o, _n) in _SUBTABS.items():
        body = body.replace(f'"{_k}": "{_o}"', f'"{_k}": "{_n}"')
    return body
_txt = re.sub(r'"subTabs": \{\n\s*"label": "마이크로 세그멘테이션 섹션",[^}]*\}', _subtabs, _txt, count=1)
if _txt != _txt0:
    _json.loads(_txt)
    _ko.write_text(_txt, encoding="utf-8")
    changed.append(str(_ko.relative_to(ROOT)))

# v1.5.1~ API 권한 검사 범위 시험(src/lib/rbac/routeAuthzCoverage.test.ts): 권한 검사 함수를 부르지 않는 API 는
#   ROUTES_WITHOUT_PERMISSION_CHECK 에 이유를 적어야 함 → 로그인만 확인하는 MOAVI API 2개 등록
if fe_path(FE / "src/lib/rbac/routeAuthz.ts").exists():
    patch(FE / "src/lib/rbac/routeAuthz.ts", [
        (r"(export const ROUTES_WITHOUT_PERMISSION_CHECK: [^\n]*\{\n)",
         r"\1  // MOAVI: 로그인한 모든 사용자 (세션 확인만)" + "\n"
         r"  'v1/moavi/releases': `${EVERY_USER} the release history of the About dialog (public installer releases)`," + "\n"
         r"  'v1/moavi/session-policy': `${EVERY_USER} the session timeout the idle logout of the interface applies`," + "\n",
         "'v1/moavi/releases'"),
    ])

# MOAVI 엔진 연동 — 프론트는 upstream 그대로 ORCHESTRATOR_URL·ORCHESTRATOR_API_KEY 로 MOAVI 엔진(engine/, 설치 시 ORCHESTRATOR_URL=http://engine:8080)에 묻습니다.
#   예전의 '로컬 엔진'(프론트 프로세스 안의 lib/moavi/drs·alerts·license·cve·ldap·drills·rolling·drain·replication …)과
#   그것을 끼워 넣던 패치(orchestrator 클라이언트 가로채기, 로컬 라이선스·엔진 호출 함수, 로컬 엔진 여부 분기,
#   로컬 라이선스 판정, 서버 시작 때 DRS 엔진)는 모두 없앴습니다.
#   이미 적용된 저장소의 그 코드는 저장소에서 직접 되돌렸고(원래 fetch·requireEnterprise·getServerLicense), 이 스크립트는 다시 넣지 않습니다.

#   ① orchestrator 클라이언트: 엔진이 아직 구현하지 않은 API 는 501 + { code: 'NOT_IMPLEMENTED' } 로 답함
#      → 'orchestrator 없음'(code ORCHESTRATOR_UNAVAILABLE, 연결 실패와 같은 모양)으로 바꿔 방화벽·가용성 등 호출부가 커뮤니티판처럼 물러나게
#      orchestratorRelay 도 같게 — 그대로 중계하면 501 이 화면까지 가고, 호출부(마이크로세그멘테이션·로그 전달 중계)의 503 대체 경로를 못 탐
_ENGINE_501_HELPERS = (
    "  if (isConnError) return orchestratorUnavailableError()\n"
    "\n"
    "  return error\n"
    "}\n"
    "\n"
    "/** 연결할 수 없는 orchestrator 의 오류 (code ORCHESTRATOR_UNAVAILABLE — API 라우트가 조용히 물러나는 표시) */\n"
    "function orchestratorUnavailableError(): any {\n"
    "  const err: any = new Error('Orchestrator unavailable')\n"
    "\n"
    "  err.code = 'ORCHESTRATOR_UNAVAILABLE'\n"
    "\n"
    "  return err\n"
    "}\n"
    "\n"
    "/**\n"
    " * MOAVI: MOAVI 엔진(ORCHESTRATOR_URL)이 아직 구현하지 않은 API 는 501 + { code: 'NOT_IMPLEMENTED' } 로 답함.\n"
    " * 이것을 'orchestrator 없음'으로 보면 방화벽·가용성 등 호출부가 커뮤니티판과 같은 대체 경로로 감.\n"
    " */\n"
    "function isEngineNotImplemented(status: number, text: string): boolean {\n"
    "  if (status !== 501) return false\n"
    "\n"
    "  try {\n"
    "    return JSON.parse(text)?.code === 'NOT_IMPLEMENTED'\n"
    "  } catch {\n"
    "    return false\n"
    "  }\n"
    "}\n"
)
patch(FE / "src/lib/orchestrator/client.ts", [
    (r"(    if \(!res\.ok\) \{\n      const text = await res\.text\(\)\.catch\(\(\) => ''\)\n\n)(      throw new Error\(`Orchestrator \$\{res\.status\}: \$\{text\}`\)\n)",
     lambda m: m.group(1)
     + "      // MOAVI: 엔진에 없는 기능(501 NOT_IMPLEMENTED)은 orchestrator 가 없는 것과 같이 — 화면이 커뮤니티판처럼 물러남\n"
     + "      if (isEngineNotImplemented(res.status, text)) throw orchestratorUnavailableError()\n\n"
     + m.group(2),
     "if (isEngineNotImplemented(res.status, text))"),
    (r"  if \(isConnError\) \{\n    const err: any = new Error\('Orchestrator unavailable'\)\n\n    err\.code = 'ORCHESTRATOR_UNAVAILABLE'\n\n    return err\n  \}\n\n  return error\n\}\n",
     lambda m: _ENGINE_501_HELPERS,
     "function isEngineNotImplemented("),
    (r"    return await fetch\(url, \{ method, headers, body, signal: callSignal\(controller, signal\), cache: 'no-store' \}\)\n",
     lambda m: "    const res = await fetch(url, { method, headers, body, signal: callSignal(controller, signal), cache: 'no-store' })\n\n"
     "    // MOAVI: 엔진에 없는 기능(501 NOT_IMPLEMENTED)은 그대로 중계하지 않고 'orchestrator 없음'으로 — 호출부의 503 대체 경로\n"
     "    if (res.status === 501 && isEngineNotImplemented(501, await res.clone().text().catch(() => ''))) throw orchestratorUnavailableError()\n\n"
     "    return res\n",
     "isEngineNotImplemented(501,"),
])

#   ② 라이선스 상태: 엔진의 /license/status 답(moavi_engine: true 포함)을 api/v1/license/status 가 그대로 펼쳐 넘김(위 포털 숨김 패치 참고)
#      → 화면의 LicenseContext 형식에 표시를 적어 둠 (무료 기능을 켜는 신호)
patch(FE / "src/contexts/LicenseContext.tsx", [
    (r"(\n  offline\?: boolean\n)(  \[key: string\]: any\n)",
     r"\1  /** MOAVI: MOAVI 엔진(ORCHESTRATOR_URL)이 답함 — 무료 기능(대시보드 기록·디스크 지연·Ceph 이력)을 켜는 표시 */" + "\n"
     r"  moavi_engine?: boolean" + "\n" + r"\2",
     "moavi_engine?: boolean"),
])

#   ③ 스탠다드 판(최대 3노드)의 기능 목록 — 판정은 엔진이 라이선스로 하고 edition: 'standard' 로 줌 → upstream effectiveHasFeature 가 이 목록을 봄
STANDARD_FEATURES_TS = (
    "  // MOAVI: 스탠다드 (최대 3노드 — 엔진(engine/)의 라이선스 판정 STANDARD_FEATURES 와 같게)\n"
    "  standard: [\n"
    "    'alerts', 'notifications', 'incidents', 'reports', 'ldap', 'oidc', 'rbac', 'task_center', 'change_tracking',\n"
    "    'cve_scanner', 'rolling_updates', 'backup_restore_drills', 'vmware_migration', 'cross_cluster_migration',\n"
    "    'green_metrics', 'platform_status',\n"
    "  ],\n"
)
patch(FE / "src/lib/license/features.ts", [
    (r"(export const EDITION_FEATURES: Record<string, readonly FeatureId\[\]> = \{\n)",
     lambda m: m.group(1) + STANDARD_FEATURES_TS,
     "  standard: [\n"),
])


#   ④ 'Enterprise 판'(isEnterprise)으로 막은 화면을 'Enterprise 판 또는 그 기능'으로 — 스탠다드 판은 Enterprise 가 아니어도 기능이 있음
#      hasFeature?.() 인 까닭: upstream 시험이 useLicense 를 { isEnterprise } 만으로 흉내 냄 → 그때도 원래대로
def license_gate(rel, feature):
    patch(FE / rel, [
        (r"\n(\s*)const \{ isEnterprise \} = useLicense\(\)\n",
         r"\n\1const { isEnterprise: licensedEnterprise, hasFeature } = useLicense()\n"
         r"\1const isEnterprise = licensedEnterprise === true || hasFeature?.(" + feature + r") === true // MOAVI: Enterprise 판이 아니어도 라이선스가 그 기능을 주면 (스탠다드 판)" + "\n",
         "licensedEnterprise === true || hasFeature?."),
    ])


license_gate("src/app/(dashboard)/automation/drs/page.tsx", "Features.DRS")
license_gate("src/app/(dashboard)/infrastructure/inventory/RootInventoryView.tsx", "'drs'")
license_gate("src/app/(dashboard)/operations/alerts/page.tsx", "Features.ALERTS")
license_gate("src/app/(dashboard)/operations/task-center/page.jsx", "'task_center'")
license_gate("src/components/TasksFooter.tsx", "'task_center'")
license_gate("src/components/GuestSelection.tsx", "'task_center'")
license_gate("src/components/dashboard/widgets/StorageLatencyWidget.jsx", "'alerts'")
license_gate("src/components/dashboard/widgets/DrsStatusWidget.jsx", "'drs'")
patch(FE / "src/components/layout/vertical/NavbarContent.jsx", [
    (r"(\n  )(const \{ data: alertsResponse, mutate: mutateAlertRows \} = useActiveAlerts\()isEnterprise( && canViewAlerts\))",
     r"\1// MOAVI: Enterprise 판이 아니어도 라이선스가 경보·DRS 기능을 주면 (스탠다드 판)\1const alertsOn = isEnterprise || hasFeature(Features.ALERTS)\1const drsOn = isEnterprise || hasFeature(Features.DRS)\1\2alertsOn\3",
     "const alertsOn = "),
    (r"useAlertsSummary\(isEnterprise && canViewAlerts\)", "useAlertsSummary(alertsOn && canViewAlerts)", "useAlertsSummary(alertsOn"),
    (r"useDRSRecommendations\(isEnterprise && ", "useDRSRecommendations(drsOn && ", "useDRSRecommendations(drsOn"),
    (r"useDRSSettings\(isEnterprise && ", "useDRSSettings(drsOn && ", "useDRSSettings(drsOn"),
])
patch(FE / "src/app/(dashboard)/infrastructure/inventory/InventoryDetails.tsx", [
    (r"const \{ hasFeature, isEnterprise, loading: licenseLoading \} = useLicense\(\)",
     "const { hasFeature, loading: licenseLoading } = useLicense()",
     "const { hasFeature, loading: licenseLoading } = useLicense()"),
    (r"\{isEnterprise && !data\.isTemplate && connId && node && vmid && \(",
     "{hasFeature(Features.GREEN_METRICS) && !data.isTemplate && connId && node && vmid && ( /* MOAVI: 그린 IT 기능으로 (스탠다드 판도) */",
     "hasFeature(Features.GREEN_METRICS) && !data.isTemplate"),
])

#   ⑤ 대시보드 지표 (무료): Enterprise 판에서만 열던 상위 소비 게스트의 기간·IO 지표, 디스크 지연 열·그래프를
#      MOAVI 엔진이 답하면(라이선스 상태의 moavi_engine) 판과 관계없이 열기 — 엔진이 부하 기록·디스크 지연을 냄
for _rel, _note in (
    ("src/components/dashboard/widgets/TopConsumersWidget.jsx", "MOAVI 엔진이 부하 기록을 남기면 기간·IO 지표도 (무료 — 라이선스 상태의 moavi_engine)"),
    ("src/hooks/useDiskLatency.ts", "MOAVI 엔진도 디스크 지연을 냄 (무료 — 라이선스 상태의 moavi_engine)"),
    ("src/hooks/useVmDiskLatencySeries.ts", "MOAVI 엔진도 디스크 지연 이력을 냄 (무료 — 라이선스 상태의 moavi_engine)"),
):
    patch(FE / _rel, [
        (r"\n  const \{ isEnterprise \} = useLicense\(\)\n",
         f"\n  // MOAVI: {_note}\n"
         "  const { isEnterprise: licensedEnterprise, status: licenseStatus } = useLicense()\n"
         "  const isEnterprise = licensedEnterprise || licenseStatus?.moavi_engine === true\n",
         "licensedEnterprise"),
    ])

#   ⑥ Ceph 이력 (무료): 엔진이 Ceph 이력을 기록 → 서버는 ORCHESTRATOR_URL 이 있으면, 화면은 moavi_engine 이면 기간 그래프·OSD 이력
patch(FE / "src/app/api/v1/orchestrator/ceph/[connectionId]/history/route.ts", [
    (r"    if \(!license\.enterprise\) return notFound\(\)\n",
     "    if (!license.enterprise && !process.env.ORCHESTRATOR_URL) return notFound() // MOAVI: MOAVI 엔진(ORCHESTRATOR_URL)이 Ceph 이력을 기록 (무료)\n",
     "!license.enterprise && !process.env.ORCHESTRATOR_URL"),
])
patch(FE / "src/components/ceph/cockpit/hooks/useCockpitLicense.ts", [
    (r"  const \{ isEnterprise, loading \} = useLicense\(\)\n\n  return \{ enterprise: !loading && isEnterprise === true, resolved: !loading \}",
     "  const { isEnterprise, loading, status } = useLicense()\n"
     "  // MOAVI: MOAVI 엔진이 Ceph 이력을 기록하면 기간 그래프도 (무료 — 라이선스 상태의 moavi_engine)\n"
     "  const localHistory = status?.moavi_engine === true\n\n"
     "  return { enterprise: !loading && (isEnterprise === true || localHistory), resolved: !loading }",
     "localHistory"),
])

#   ⑦ upstream 의 SSH 호출 목록 시험(lib/ssh/ssh-call-sites.json)에 프론트에 남은 MOAVI SSH 호출 등록
#      BMC 노드 찾기, 스토리지(SAN·연결 정보), 지원 번들 (예전 로컬 엔진 모듈의 항목은 모듈과 함께 없앰)
patch(FE / "src/lib/ssh/ssh-call-sites.json", [
    (r'(\n(\s*)"files": \{\n)', r'\1\2  "lib/moavi/bmc/match.ts": 1,' + "\n", '"lib/moavi/bmc/match.ts"'),
    (r'(\n(\s*)"files": \{\n)', r'\1\2  "lib/moavi/storage/context.ts": 1,' + "\n", '"lib/moavi/storage/context.ts"'),
    (r'(\n(\s*)"files": \{\n)', r'\1\2  "lib/moavi/storage/san.ts": 1,' + "\n", '"lib/moavi/storage/san.ts"'),
    (r'(\n(\s*)"files": \{\n)', r'\1\2  "lib/moavi/support/proxmox.ts": 1,' + "\n", '"lib/moavi/support/proxmox.ts"'),
])

# ==== MOAVI-NODEVIEW-START: 노드 뷰 멈춤 (TTA GS 2026-12-14 11:08~11:14, GS-DC) ====
#   노드 상세는 응답 7개 + 무거운 /cluster 라우트(PVE 호출 5~6개를 차례로)를 모두 받아야 그려졌고 화면 쪽 시간 제한이 없었음.
#   PVE 가 바쁠 때 느린 답 하나(apt·Ceph 등)가 화면 전체를 붙잡음 → 각 요청에 시간 제한, 꼭 필요한 답만 기다리고
#   부가 정보(버전·구독·업데이트·유지보수·클러스터 이름)는 늦으면 먼저 그린 뒤 채움 (lib/moavi/inventory/nodeAux.ts)
#   여러 브라우저가 열려도 PVE 호출이 배로 늘지 않게 서버에서 같은 읽기를 합치고 짧게 캐시 (lib/moavi/pve/sharedRead.ts)
_INV = "src/app/(dashboard)/infrastructure/inventory"
patch(FE / f"{_INV}/helpers.ts", [
    (r"(import \{ mt \} from '@/components/moavi/MT'\n)",
     r"\1import { fetchNodeAux, moaviNodeLate, moaviSignal, withinGrace, NODE_AUX_GRACE_MS, NODE_ESSENTIAL_TIMEOUT_MS, NODE_LIST_TIMEOUT_MS } from '@/lib/moavi/inventory/nodeAux'\n",
     "@/lib/moavi/inventory/nodeAux"),
    (r"    const nodesR = await fetch\(`/api/v1/connections/\$\{encodeURIComponent\(connId\)\}/nodes`, \{ cache: 'no-store', signal \}\)\n"
     r"    let nodes: any\[\]\n    try \{\n      nodes = asArray<any>\(safeJson\(await nodesR\.json\(\)\)\)\n    \} catch \{\n      throw new Error\('Failed to load node data",
     "    // MOAVI: 노드 목록도 시간 제한 — 못 받으면 로딩 대신 다시 시도 안내 (nodeAux.ts)\n"
     "    const nodesR = await fetch(`/api/v1/connections/${encodeURIComponent(connId)}/nodes`, { cache: 'no-store', signal: moaviSignal(signal, NODE_LIST_TIMEOUT_MS) }).catch(() => null)\n"
     "    let nodes: any[]\n    try {\n      nodes = asArray<any>(safeJson(await nodesR!.json()))\n    } catch {\n"
     "      if (signal?.aborted) throw signal.reason ?? new Error('aborted')\n"
     "      throw new Error('Failed to load node data",
     "moaviSignal(signal, NODE_LIST_TIMEOUT_MS)"),
    (r"    // Node is online — fetch all details in parallel\n"
     r"    const \[statusR, resourcesR, versionR, subscriptionR, updatesR, maintenanceR\] = await Promise\.all\(\[\n(?:.*\n){6}    \]\)\n",
     "    // MOAVI: 꼭 필요한 답(status·resources)과 부가 정보를 나눔 — 요청마다 시간 제한, 부가 정보는 늦으면 먼저 그린 뒤 채움\n"
     "    //        (TTA GS 2026-12-14 노드 뷰 멈춤, lib/moavi/inventory/nodeAux.ts)\n"
     "    const moaviAux = fetchNodeAux(connId, node, signal, nodes.length > 1)\n"
     "    const [statusR, resourcesR] = await Promise.all([\n"
     "      fetch(`/api/v1/connections/${encodeURIComponent(connId)}/nodes/${encodeURIComponent(node)}/status`, { cache: 'no-store', signal: moaviSignal(signal, NODE_ESSENTIAL_TIMEOUT_MS) }).catch(() => null),\n"
     "      fetch(`/api/v1/connections/${encodeURIComponent(connId)}/resources`, { cache: 'no-store', signal: moaviSignal(signal, NODE_ESSENTIAL_TIMEOUT_MS) }).catch(() => null),\n"
     "    ])\n"
     "    const moaviAuxNow = await withinGrace(moaviAux, NODE_AUX_GRACE_MS)\n"
     "    const versionR = null as Response | null\n"
     "    const subscriptionR = null as Response | null\n"
     "    const updatesR = null as Response | null\n"
     "    const maintenanceR = null as Response | null\n",
     "const moaviAux = fetchNodeAux("),
    (r"    let versionData: any = null\n", "    let versionData: any = moaviAuxNow ? moaviAuxNow.versionData : null\n", "moaviAuxNow.versionData"),
    (r"    let subscriptionData: any = null\n", "    let subscriptionData: any = moaviAuxNow ? moaviAuxNow.subscriptionData : null\n", "moaviAuxNow.subscriptionData"),
    (r"    let updatesData: any\[\] = \[\]\n", "    let updatesData: any[] = moaviAuxNow ? moaviAuxNow.updatesData : []\n", "moaviAuxNow.updatesData"),
    (r"    let maintenanceValue: string \| undefined\n", "    let maintenanceValue: string | undefined = moaviAuxNow?.maintenanceValue\n", "moaviAuxNow?.maintenanceValue"),
    (r"    if \(isPartOfCluster\) \{\n      try \{\n        const clusterStatusR = await fetch\(.*\n(?:.*\n){7}    \}\n",
     "    // MOAVI: 클러스터 이름은 부가 정보와 같이 (예전에는 무거운 /cluster 라우트를 차례로 기다렸음) — 늦으면 나중에 채움\n"
     "    if (isPartOfCluster && moaviAuxNow) clusterName = moaviAuxNow.clusterName\n",
     "isPartOfCluster && moaviAuxNow"),
    (r"    return \{\n      kindLabel: 'HOST',\n      title: node,\n      subtitle: undefined,",
     "    return moaviNodeLate(moaviAuxNow ? null : moaviAux, {\n      kindLabel: 'HOST',\n      title: node,\n      subtitle: undefined,",
     "moaviNodeLate(moaviAuxNow"),
    (r"      nodeIp: n\.ip \?\? null,\n    \}\n  \}\n",
     "      nodeIp: n.ip ?? null,\n    })\n  }\n",
     "nodeIp: n.ip ?? null,\n    })"),
])
patch(FE / f"{_INV}/hooks/useDetailData.ts", [
    (r"(import \{ useSelectionGuard \} from '@/hooks/useSelectionGuard'\n)",
     r"\1import { moaviAwaitLate, moaviSignal, LIVE_POLL_TIMEOUT_MS } from '@/lib/moavi/inventory/nodeAux'\n",
     "@/lib/moavi/inventory/nodeAux"),
    (r"(        setData\(payload\)\n        setLocalTags\(payload\.tags \|\| \[\]\)\n)(      \} catch \(e: any\) \{\n        if \(!req\.isCurrent\(\)\) return\n)",
     r"\1        moaviAwaitLate(payload, req.isCurrent, setData) // MOAVI: 늦게 온 노드 부가 정보 채움 (nodeAux.ts)\n\2",
     "moaviAwaitLate(payload, req.isCurrent, setData) // MOAVI: 늦게 온"),
    (r"(        setData\(payload\)\n        setLocalTags\(payload\.tags \|\| \[\]\)\n)(      \}\n    \} catch \(e: any\) \{\n      if \(req\.isCurrent\(\)\) console\.error\('Refresh error:')",
     r"\1        moaviAwaitLate(payload, req.isCurrent, setData) // MOAVI: 새로 고침도 같음\n\2",
     "moaviAwaitLate(payload, req.isCurrent, setData) // MOAVI: 새로 고침도"),
    # 5초 실시간 폴링: 한 번에 4.5초까지만 기다려 느릴 때 요청이 쌓이지 않게
    (r"\{ cache: 'no-store', signal \}(\n          \)\n          const json = await res\.json\(\)\n          const g = json\?\.data)",
     r"{ cache: 'no-store', signal: moaviSignal(signal, LIVE_POLL_TIMEOUT_MS) }\1",
     "signal: moaviSignal(signal, LIVE_POLL_TIMEOUT_MS) }\n          )\n          const json = await res.json()\n          const g ="),
    (r"\{ cache: 'no-store', signal \}(\n          \)\n          const json = await res\.json\(\)\n          const n = json\?\.data)",
     r"{ cache: 'no-store', signal: moaviSignal(signal, LIVE_POLL_TIMEOUT_MS) }\1",
     "signal: moaviSignal(signal, LIVE_POLL_TIMEOUT_MS) }\n          )\n          const json = await res.json()\n          const n ="),
])
_CONN = "src/app/api/v1/connections/[id]"
_SHARED_IMPORT = 'import { invalidatingNodeRead, sharedPveRead, SHARE_TTL } from "@/lib/moavi/pve/sharedRead"\n'
#   노드 status (화면이 5초마다): 여러 화면이 같이 씀
patch(FE / f"{_CONN}/nodes/[node]/status/route.ts", [
    (r'(import \{ pveFetch \} from "@/lib/proxmox/client"\n)', r"\1" + _SHARED_IMPORT, "@/lib/moavi/pve/sharedRead"),
    (r"    const status = await pveFetch<any>\(\n      conn,\n      `/nodes/\$\{encodeURIComponent\(node\)\}/status`,\n      \{ method: \"GET\" \}\n    \)\n",
     "    // MOAVI: 여러 화면이 5초마다 읽어도 PVE 에는 한 번 (lib/moavi/pve/sharedRead.ts)\n"
     "    const status = await sharedPveRead(`${id}/nodes/${node}/status`, SHARE_TTL.liveStatus, () => pveFetch<any>(\n"
     "      conn,\n      `/nodes/${encodeURIComponent(node)}/status`,\n      { method: \"GET\" }\n    ))\n",
     "SHARE_TTL.liveStatus, () => pveFetch<any>("),
])
#   노드 업데이트 목록 (apt/update 는 pvedaemon): 공유, 새로 고침(POST) 뒤 지움
patch(FE / f"{_CONN}/nodes/[node]/apt/route.ts", [
    (r'(import \{ pveFetch \} from "@/lib/proxmox/client"\n)', r"\1" + _SHARED_IMPORT, "@/lib/moavi/pve/sharedRead"),
    (r"      pveFetch<any\[\]>\(conn, `/nodes/\$\{encodeURIComponent\(node\)\}/apt/update`, \{ method: \"GET\" \}\),\n"
     r"      pveFetch<any>\(conn, `/nodes/\$\{encodeURIComponent\(node\)\}/status`, \{ method: \"GET\" \}\),\n",
     "      // MOAVI: 여러 화면이 같이 씀 (lib/moavi/pve/sharedRead.ts)\n"
     "      sharedPveRead(`${id}/nodes/${node}/apt/update`, SHARE_TTL.apt, () => pveFetch<any[]>(conn, `/nodes/${encodeURIComponent(node)}/apt/update`, { method: \"GET\" })),\n"
     "      sharedPveRead(`${id}/nodes/${node}/status`, SHARE_TTL.liveStatus, () => pveFetch<any>(conn, `/nodes/${encodeURIComponent(node)}/status`, { method: \"GET\" })),\n",
     "SHARE_TTL.apt"),
    (r"(export const POST = withAudit\(\{ category: \"nodes\", action: \"sync\", resourceType: \"node\", resourceParam: \"node\" \}, )handlePost\)",
     r'\1invalidatingNodeRead("apt/", handlePost))',
     'invalidatingNodeRead("apt/", handlePost)'),
])
#   노드 구독 정보: 공유, 바꾸면 지움
patch(FE / f"{_CONN}/nodes/[node]/subscription/route.ts", [
    (r'(import \{ pveFetch \} from "@/lib/proxmox/client"\n)', r"\1" + _SHARED_IMPORT, "@/lib/moavi/pve/sharedRead"),
    (r"    // Proxmox: GET /nodes/\{node\}/subscription\n    const subscription = await pveFetch<any>\(\n      conn,\n      `/nodes/\$\{encodeURIComponent\(node\)\}/subscription`,\n      \{ method: \"GET\" \}\n    \)\n",
     "    // Proxmox: GET /nodes/{node}/subscription — MOAVI: 여러 화면이 같이 씀 (lib/moavi/pve/sharedRead.ts)\n"
     "    const subscription = await sharedPveRead(`${id}/nodes/${node}/subscription`, SHARE_TTL.subscription, () => pveFetch<any>(\n"
     "      conn,\n      `/nodes/${encodeURIComponent(node)}/subscription`,\n      { method: \"GET\" }\n    ))\n",
     "SHARE_TTL.subscription"),
    (r"(export const POST = withAudit\(\{ category: \"nodes\", resourceType: \"node\", resourceParam: \"node\" \}, )handlePost\)",
     r'\1invalidatingNodeRead("subscription", handlePost))', 'invalidatingNodeRead("subscription", handlePost)'),
    (r"(export const PUT = withAudit\(\{ category: \"nodes\", resourceType: \"node\", resourceParam: \"node\" \}, )handlePut\)",
     r'\1invalidatingNodeRead("subscription", handlePut))', 'invalidatingNodeRead("subscription", handlePut)'),
    (r"(export const DELETE = withAudit\(\{ category: \"nodes\", resourceType: \"node\", resourceParam: \"node\" \}, )handleDelete\)",
     r'\1invalidatingNodeRead("subscription", handleDelete))', 'invalidatingNodeRead("subscription", handleDelete)'),
])
#   VM·CT status (화면이 5초마다, pvedaemon 호출): 공유 + 노드당 pvedaemon 슬롯 안에서만
patch(FE / f"{_CONN}/guests/[type]/[node]/[vmid]/status/route.ts", [
    (r'(import \{ pveFetch \} from "@/lib/proxmox/client"\n)',
     r'\1import { readGuestStatusShared } from "@/lib/moavi/pve/sharedGuestStatus"' + "\n", "sharedGuestStatus"),
    (r"      statusData = await pveFetch<any>\(\n        conn,\n        `/nodes/\$\{encodeURIComponent\(node\)\}/\$\{encodeURIComponent\(type\)\}/\$\{encodeURIComponent\(vmid\)\}/status/current`\n      \)\n",
     "      statusData = await readGuestStatusShared(conn, id, node, type, vmid) // MOAVI: 공유 + pvedaemon 슬롯 (sharedGuestStatus.ts)\n",
     "readGuestStatusShared(conn, id, node, type, vmid)"),
    (r"      statusData = await pveFetch<any>\(\n        conn,\n        `/nodes/\$\{encodeURIComponent\(resolvedNode\)\}/\$\{encodeURIComponent\(type\)\}/\$\{encodeURIComponent\(vmid\)\}/status/current`\n      \)\n",
     "      statusData = await readGuestStatusShared(conn, id, resolvedNode, type, vmid)\n",
     "readGuestStatusShared(conn, id, resolvedNode, type, vmid)"),
])
#   VM 추세(rrddata, 노드 뷰의 VM 표가 노드의 VM 전부를 한 번에): 1분 공유
patch(FE / f"{_CONN}/guests/trends/route.ts", [
    (r'(import \{ pveFetch \} from "@/lib/proxmox/client"\n)', r"\1" + 'import { sharedPveRead, SHARE_TTL } from "@/lib/moavi/pve/sharedRead"\n', "@/lib/moavi/pve/sharedRead"),
    (r"        let rrd = await pveFetch<any\[\]>\(\n          conn,\n          `\$\{base\}/rrddata\?timeframe=\$\{encodeURIComponent\(timeframe\)\}&cf=AVERAGE`,\n          \{ method: \"GET\" \}\n        \)\n",
     "        // MOAVI: 여러 화면이 같이 씀 (lib/moavi/pve/sharedRead.ts)\n"
     "        let rrd = await sharedPveRead(`${id}${base}/rrddata?timeframe=${timeframe}`, SHARE_TTL.rrd, () => pveFetch<any[]>(\n"
     "          conn,\n          `${base}/rrddata?timeframe=${encodeURIComponent(timeframe)}&cf=AVERAGE`,\n          { method: \"GET\" }\n        ))\n",
     "SHARE_TTL.rrd"),
])
#   클러스터 요약 (/cluster: PVE 호출 5~6개를 차례로, Ceph 상태 포함): 권한 확인은 호출마다, 결과는 15초 공유
patch(FE / f"{_CONN}/cluster/route.ts", [
    (r'(import \{ pveFetch \} from "@/lib/proxmox/client"\n)', r"\1" + 'import { sharedPveRead, SHARE_TTL } from "@/lib/moavi/pve/sharedRead"\n', "@/lib/moavi/pve/sharedRead"),
    (r"export async function GET\(_req: Request, ctx: \{ params: Promise<\{ id: string \}> \| \{ id: string \} \}\) \{\n",
     "async function moaviClusterGET(_req: Request, ctx: { params: Promise<{ id: string }> | { id: string } }) {\n",
     "async function moaviClusterGET("),
    (r"\Z",
     "\n// MOAVI: 노드 뷰·클러스터 화면이 여러 브라우저에서 열려도 PVE 호출 5~6개를 매번 하지 않게 15초 공유 (TTA GS 2026-12-14)\n"
     "//        권한(IaaS·연결 보기)과 Ceph 공개 여부는 호출마다 확인하고, Ceph 여부는 공유 키에 넣음\n"
     "class MoaviClusterNotShared extends Error {\n"
     "  constructor(readonly status: number, readonly body: unknown) {\n    super(`cluster summary ${status}`)\n  }\n}\n\n"
     "export async function GET(req: Request, ctx: { params: Promise<{ id: string }> | { id: string } }) {\n"
     "  const iaasDenied = await denyIaasTenant()\n  if (iaasDenied) return iaasDenied\n"
     "  const id = ((await Promise.resolve(ctx.params)) as any)?.id\n"
     "  if (!id) return moaviClusterGET(req, ctx)\n"
     "  const denied = await checkPermission(PERMISSIONS.CONNECTION_VIEW, \"connection\", id)\n  if (denied) return denied\n"
     "  const ceph = await cephAllowedForCaller()\n\n"
     "  try {\n"
     "    const body = await sharedPveRead(`${id}/moavi:cluster-summary:${ceph ? \"ceph\" : \"noceph\"}`, SHARE_TTL.cluster, async () => {\n"
     "      const res = await moaviClusterGET(req, ctx)\n"
     "      const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))\n\n"
     "      if (!res.ok) throw new MoaviClusterNotShared(res.status, json)\n\n"
     "      return json\n"
     "    })\n\n"
     "    return NextResponse.json(body)\n"
     "  } catch (e) {\n"
     "    if (e instanceof MoaviClusterNotShared) return NextResponse.json(e.body, { status: e.status })\n"
     "    throw e\n  }\n}\n",
     "class MoaviClusterNotShared"),
])
# ==== MOAVI-NODEVIEW-END ====

# ==== MOAVI-SCREENSHOT-NOFRAME ====
# 콘솔 미리보기(screenshot): 노드에서 screendump 가 종료 0 인데 파일을 쓰지 않으면 (화면 없는 VM — GPU 패스스루 x-vga 등,
#   모니터 오류는 출력으로만 오고 > /dev/null 로 버려짐) base64 가 "No such file" 로 실패 → 10초 폴링마다 SSH·오류 기록이 계속됨
#   · 설정에 hostpciN: ...x-vga=1|on 이 있으면 vga 가 비어 있어도 화면 없음 (no_display) 으로 미리 판단
#   · 그래도 파일이 없으면 화면 없음으로 60초 기억하고 no_display 로 답함 → 화면은 폴링을 멈추고 오류 기록은 한 번만
_SHOT = f"{_CONN}/guests/[type]/[node]/[vmid]/screenshot/route.ts"
patch(FE / _SHOT, [
    (r"(const FRAMEBUFFER_TTL = 60_000 // 60 seconds\n)",
     r"\1\n// MOAVI: GPU passthrough as the primary display (hostpciN: ...,x-vga=1) leaves no QEMU console even\n"
     r"// when vga is unset, and screendump then writes no file (its monitor error is only output, exit 0).\n"
     r"export function moaviHasFramebuffer(cfg: Record<string, unknown> | null | undefined): boolean {\n"
     r'  const vga = String(cfg?.vga || "").toLowerCase().trim()\n'
     r'  if (vga.startsWith("serial") || vga === "none") return false\n'
     r"  if (vga) return true\n"
     r"  return !Object.entries(cfg || {}).some(([k, v]) => /^hostpci\\d+$/.test(k) && /(^|,)x-vga=(1|on|true|yes)(,|$)/i.test(String(v)))\n"
     r"}\n\n"
     r"/** MOAVI: the node ran screendump but no frame file came back — the VM has no graphical console */\n"
     r'export const moaviNoFrame = (error: unknown) => /pxc-screen-\\d+\\.ppm: No such file/.test(String(error || ""))\n',
     "moaviHasFramebuffer"),
    (r"      const cfg = await pveFetch<\{ vga\?: string \}>\(\n",
     "      const cfg = await pveFetch<Record<string, unknown>>(\n",
     "pveFetch<Record<string, unknown>>("),
    (r'      const vga = String\(cfg\?\.vga \|\| ""\)\.toLowerCase\(\)\.trim\(\)\n      const hasFramebuffer = !\(vga\.startsWith\("serial"\) \|\| vga === "none"\)\n',
     "      const hasFramebuffer = moaviHasFramebuffer(cfg)\n",
     "const hasFramebuffer = moaviHasFramebuffer(cfg)"),
    (r"(    if \(!sshResult\.success \|\| !sshResult\.output\) \{\n)",
     r"\1      if (moaviNoFrame(sshResult.error)) {\n"
     r"        // MOAVI: remembered like a serial-only VM, so the 10s poll stops and the log says it once\n"
     r"        hasFramebufferCache.set(fbKey, { value: false, timestamp: Date.now() })\n"
     r"        console.warn(`[screenshot] no frame from VM ${safeVmid} on ${safeLog(resolvedNode)}: screendump wrote no file (no graphical console)`)\n"
     r'        return NextResponse.json({ data: null, reason: "no_display" })\n'
     r"      }\n",
     "moaviNoFrame(sshResult.error)"),
])
# ==== MOAVI-SCREENSHOT-NOFRAME-END ====

# ==== MOAVI-NATIONAL-2 ====
# 국가용 공통보안요구사항(서버) — 「14. 적합 조사 결과」 기준 보완 (공통 모듈 overlay lib/moavi/auth/national.ts)
#  2.3.1 접속 허용 IP: 모든 요청을 proxy.ts 관문에서 확인 + start.js 가 소켓 상대 주소(x-moavi-peer)를 넣음 (프록시 없는 설치)
#  6.1.1 무활동: 사용자 입력 기준(sessionIdleExpired, 세션당 한 번 session_timeout) · 1.4.1 끊긴 세션 쿠키 재사용 감사
#  1.2.1 실패 누적: 잠금 시간이 아니라 하루 안의 연속 실패(로그인 성공하면 지움)
#  2.1.1·7.1.1 보안 정책: 범위 밖 저장 400, 감사에 바뀐 항목의 전·후 값 · 7.1.1 비밀번호 변경 감사 password_changed/password_reset
#  1.5.2 비활성 계정도 비밀번호를 확인한 뒤 같은 문구로 (응답 시간으로 계정 상태를 알 수 없게)
patch(FE / "src/proxy.ts", [
    (r"(\n  // === NORMAL MODE \(existing behavior\) ===\n)",
     "\n  // MOAVI: 접속 허용 IP (국가용 2.3.1) — 등록한 관리용 단말기 IP 에서만 모든 요청 (lib/moavi/auth/national.ts)\n"
     "  {\n    const { accessGate } = await import('@/lib/moavi/auth/national')\n"
     "    const moaviDenied = await accessGate(request)\n    if (moaviDenied) return moaviDenied as any\n  }\n" r"\1",
     "accessGate(request)"),
])
patch(FE / "start.js", [
    (r"(      const pathname = \(req\.url \|\| '/'\)\.split\('\?'\)\[0\]\n)",
     r"\1      // MOAVI: 소켓 상대 주소 — 접속 허용 IP(국가용 2.3.1)가 앞단 프록시 없이도 클라이언트 IP 를 알게. 클라이언트가 보낸 값은 덮어씀" "\n"
     "      req.headers['x-moavi-peer'] = req.socket?.remoteAddress || ''\n",
     "req.headers['x-moavi-peer']"),
])
patch(FE / "src/lib/auth/loginLockout.ts", [
    (r"  const windowStart = new Date\(now\.getTime\(\) - policy\.durationMs\)\n",
     "  // MOAVI: 실패는 로그인에 성공하기 전까지 누적 (국가용 1.2.1) — 잠금 시간이 아니라 하루 안의 연속 실패\n"
     "  const windowStart = new Date(now.getTime() - Math.max(STALE_ROW_MS, policy.durationMs))\n",
     "실패는 로그인에 성공하기 전까지 누적"),
])
patch(FE / "src/lib/auth/config.ts", [
    (r'(import \{ checkLoginIp, enforceConcurrentSessions[^\n]*\n)',
     r"\1" 'import { auditSessionReuse, sessionIdleExpired } from "@/lib/moavi/auth/national" // MOAVI: 국가용 6.1.1·1.4.1\n',
     "import { auditSessionReuse, sessionIdleExpired }"),
    (r"(      if \(moaviTimedOut\) throw new Error\('Session not valid: idle'\)\n)",
     "      // MOAVI: 국가용 6.1.1 — 사용자 입력(화면 알림) 기준 무활동, 세션당 한 번 감사 session_timeout\n"
     "      if (!moaviTimedOut) {\n"
     "        try { moaviTimedOut = await sessionIdleExpired(sid, ctx.session, ctx.tenantId) } catch {}\n"
     "      }\n" r"\1",
     "await sessionIdleExpired(sid, ctx.session"),
    (r"(        const \{ reason \} = verdict as \{ alive: false; reason: string \}\n)",
     r"\1" "        if (reason === 'revoked') await auditSessionReuse(sid, token.id as string) // MOAVI: 끊긴 세션 재사용 감사 (국가용 1.4.1)\n",
     "await auditSessionReuse(sid"),
    (r'(\n(\s*)await logFailure\("Account disabled", user\.password \? "account" : "ip"\)\n)',
     r"\n\2// MOAVI: 비활성 계정도 비밀번호를 확인한 뒤 같은 문구로 (응답 시간으로 계정 상태를 알 수 없게, 국가용 1.5.2)"
     r"\n\2if (user.password) await verifyPassword(credentials.password, user.password)"
     r"\n\2else await burnPasswordCheck(credentials.password)\1",
     "비활성 계정도 비밀번호를 확인한 뒤"),
])
patch(FE / "src/app/api/v1/compliance/policies/route.ts", [
    (r"(    const body = await req\.json\(\)\n    const tenantId = await getCurrentTenantId\(\)\n)",
     r"\1"
     "    // MOAVI: 국가용 보안요구사항 범위(2.1.1) — 범위 밖이면 저장하지 않음, 감사에는 바뀐 항목의 전·후 값(7.1.1)\n"
     "    const moaviNational = await import('@/lib/moavi/auth/national')\n"
     "    const moaviRangeError = moaviNational.nationalPolicyError(body, (await import('@/lib/moavi/i18n')).requestIsEnglish(req))\n"
     "    if (moaviRangeError) return NextResponse.json({ error: moaviRangeError, code: 'E_POLICY_RANGE' }, { status: 400 })\n"
     "    const moaviBefore = await getSecurityPolicies(tenantId).catch(() => null)\n",
     "moaviNational.nationalPolicyError(body"),
    (r"(      resourceName: 'Security Policies',\n)      details: body,\n",
     r"\1" "      details: { changes: moaviNational.policyChanges((moaviBefore || {}) as any, updated as any) }, // MOAVI: 바뀐 항목의 전·후 값\n",
     "moaviNational.policyChanges("),
])
patch(FE / "src/app/api/v1/users/[id]/route.ts", [
    (r'(\n    await audit\(\{\n      action: "update",\n      category: "users",\n      resourceType: "user",\n      resourceId: id,\n      resourceName: updated\.email,\n      details: changes,\n      status: "success",\n    \}\)\n)',
     r"\1"
     "    // MOAVI: 비밀번호 변경은 따로 감사 (국가용 7.1.1) — 본인 password_changed, 관리자가 바꿈 password_reset\n"
     "    if (password) {\n"
     '      await audit({ action: (isSelf ? "password_changed" : "password_reset") as any, category: "users", resourceType: "user", resourceId: id, resourceName: updated.email, details: { self: isSelf }, status: "success" })\n'
     "    }\n",
     '"password_changed" : "password_reset"'),
])
# 콘솔 창(상단 바 없음)에서도 입력이 있으면 서버에 '사용 중' 알림 (overlay components/moavi/MoaviActivityPing.jsx)
patch(FE / "src/app/(fullscreen)/layout.tsx", [
    (r"(import type \{ ReactNode \} from 'react'\n)",
     r"\1\nimport MoaviActivityPing from '@/components/moavi/MoaviActivityPing' // MOAVI: 무활동 판정(국가용 6.1.1)\n",
     "import MoaviActivityPing"),
    (r"(\n(\s*)\{children\}\n)", r"\n\2<MoaviActivityPing />\1", "<MoaviActivityPing />"),
])
# 시험: 보안 정책 감사는 바뀐 항목, 범위 밖은 400
patch(FE / "src/app/api/v1/compliance/policies/route.test.ts", [
    (r"details: \{ audit_retention_days: 45 \} \}\)\)\n  \}\)\n",
     "details: { changes: expect.any(Object) } }))\n  })\n\n"
     "  // MOAVI: 국가용 보안요구사항 범위 (2.1.1)\n"
     "  it('answers 400 E_POLICY_RANGE when a value is outside the national range, without saving', async () => {\n"
     "    const res = await callRoute(PUT, { method: 'PUT', body: { session_timeout_minutes: 0 } })\n\n"
     "    expect(res.status).toBe(400)\n"
     "    expect(((await readJson(res)) as any).code).toBe('E_POLICY_RANGE')\n"
     "    expect(updateMock).not.toHaveBeenCalled()\n"
     "    expect(auditMock).not.toHaveBeenCalled()\n"
     "  })\n",
     "E_POLICY_RANGE"),
])
# ==== MOAVI-NATIONAL-2-END ====

# ==== MOAVI-NATIONAL-3 ====
# 국가용 1.5.1 인증 정보 표시 금지 — 비밀번호 '보기' 버튼 없앰(로그인·처음 설치·내 정보·사용자 추가), OTP 입력란 가림
# 국가용 1.1.1(권고) 입력 길이 상한 — 로그인 아이디 254자·비밀번호 128자
MOAVI_NOREVEAL = "endAdornment: undefined, // MOAVI: 비밀번호 보기 버튼 없음 (국가용 1.5.1)"
for f, var in (
    ("src/components/login/LoginCredentialsForm.tsx", "isPasswordShown"),
    ("src/app/(blank-layout-pages)/setup/page.tsx", "isPasswordShown"),
    ("src/app/(dashboard)/profile/page.jsx", "showNewPassword"),
    ("src/app/(dashboard)/security/users/page.jsx", "showPassword"),
):
    sub_file(FE / f, r"type=\{" + var + r" \? 'text' : 'password'\}", "type='password'")
    sub_file(FE / f, r"endAdornment: (?:passwordLocked \? undefined : )?\(\n\s*<InputAdornment position='end'>\n\s*<IconButton[\s\S]*?</InputAdornment>\n\s*\),", MOAVI_NOREVEAL)
patch(FE / "src/components/login/LoginCredentialsForm.tsx", [
    (r"(        label=\{t\('auth\.password'\)\}\n        type='password'\n)",
     r"\1        inputProps={{ maxLength: 128 }} // MOAVI: 입력 길이 상한 (국가용 1.1.1)" "\n",
     "inputProps={{ maxLength: 128 }} // MOAVI"),
    (r"(\n(\s*)type='email'\n)", r"\1\2inputProps={{ maxLength: 254 }} // MOAVI: 입력 길이 상한" "\n", "inputProps={{ maxLength: 254 }} // MOAVI"),
])
patch(FE / "src/views/Login.tsx", [
    (r"(              placeholder='123456'\n)",
     r"\1              type='password' // MOAVI: OTP·복구 코드 가림 (국가용 1.5.1)" "\n",
     "OTP·복구 코드 가림"),
])
# 국가용 7.2.2 감사기록 검색 — 여러 조건(사용자·IP·작업·대상·기간), 모든 조건(AND)/하나라도(OR), 서버 정렬 (overlay lib/moavi/audit/query.ts, components/moavi/MoaviAuditFilters.jsx)
patch(FE / "src/lib/audit/index.ts", [
    (r"(  endDate\?: string\n  search\?: string\n)(\}\): Promise<\{)",
     r"\1  // MOAVI: 국가용 7.2.2 — 글자 조건(부분 일치), 결합 방식, 정렬" "\n"
     r'  userText?: string\n  ipText?: string\n  actionText?: string\n  resourceText?: string\n  match?: "all" | "any"\n  sort?: string\n  order?: string\n\2',
     "userText?: string"),
    (r"(  const where: Prisma\.AuditLogWhereInput = \{ tenantId: options\.tenantId \}\n)"
     r"(  if \(options\.category\) where\.category = options\.category\n  if \(options\.action\) where\.action = options\.action\n  if \(options\.userId\) where\.userId = options\.userId\n  if \(options\.resourceType\) where\.resourceType = options\.resourceType\n  if \(options\.resourceId\) where\.resourceId = options\.resourceId\n  if \(options\.status\) where\.status = options\.status\n)",
     r"\1"
     "  // MOAVI: 국가용 7.2.2 — 조건을 모아 모든 조건(AND)/하나라도(OR)로 묶음. 기간·검색어는 따로 항상 AND\n"
     "  const moaviConds: Prisma.AuditLogWhereInput[] = []\n"
     "  if (options.category) moaviConds.push({ category: options.category })\n"
     "  if (options.action) moaviConds.push({ action: options.action })\n"
     "  if (options.userId) moaviConds.push({ userId: options.userId })\n"
     "  if (options.resourceType) moaviConds.push({ resourceType: options.resourceType })\n"
     "  if (options.resourceId) moaviConds.push({ resourceId: options.resourceId })\n"
     "  if (options.status) moaviConds.push({ status: options.status })\n"
     "  if (options.userText) moaviConds.push({ userEmail: { contains: options.userText, mode: \"insensitive\" } })\n"
     "  if (options.ipText) moaviConds.push({ ipAddress: { contains: options.ipText } })\n"
     "  if (options.actionText) moaviConds.push({ action: { contains: options.actionText, mode: \"insensitive\" } })\n"
     "  if (options.resourceText) moaviConds.push({ OR: [{ resourceName: { contains: options.resourceText, mode: \"insensitive\" } }, { resourceId: { contains: options.resourceText } }, { resourceType: { contains: options.resourceText } }] })\n"
     "  const moaviCombined = combineConditions(moaviConds as Record<string, unknown>[], options.match) as Prisma.AuditLogWhereInput | null\n"
     "  const moaviAnd: Prisma.AuditLogWhereInput[] = moaviCombined ? [moaviCombined] : []\n",
     "const moaviConds: Prisma.AuditLogWhereInput[] = []"),
    (r"(    const term = options\.search\n)    where\.OR = \[\n      \{ userEmail: \{ contains: term \} \},\n      \{ resourceName: \{ contains: term \} \},\n      \{ action: \{ contains: term \} \},\n    \]\n  \}\n",
     r"\1    moaviAnd.push({ OR: [\n      { userEmail: { contains: term } },\n      { resourceName: { contains: term } },\n      { action: { contains: term } },\n    ] })\n  }\n  if (moaviAnd.length) where.AND = moaviAnd\n",
     "if (moaviAnd.length) where.AND = moaviAnd"),
    (r"(    prisma\.auditLog\.findMany\(\{\n      where,\n)      orderBy: \{ timestamp: \"desc\" \},\n",
     r"\1      orderBy: auditOrderBy(options.sort, options.order) as Prisma.AuditLogOrderByWithRelationInput[], // MOAVI: 서버 정렬 (국가용 7.2.2)" "\n",
     "orderBy: auditOrderBy(options.sort"),
    (r"(\nimport [^\n]*\n)(?!import)",
     r'\1import { auditOrderBy, combineConditions } from "@/lib/moavi/audit/query" // MOAVI: 국가용 7.2.2' "\n",
     "import { auditOrderBy, combineConditions }"),
])
patch(FE / "src/app/api/v1/audit/route.ts", [
    (r"(      search: searchParams\.get\(\"search\"\) \|\| undefined,\n)",
     r"\1"
     "      // MOAVI: 국가용 7.2.2 — 사용자·IP·작업·대상(부분 일치), 결합 방식, 정렬\n"
     "      userText: textParam(searchParams.get(\"user\")),\n"
     "      ipText: textParam(searchParams.get(\"ip\"), 64),\n"
     "      actionText: textParam(searchParams.get(\"actionText\")),\n"
     "      resourceText: textParam(searchParams.get(\"resource\")),\n"
     "      match: searchParams.get(\"match\") === \"any\" ? (\"any\" as const) : undefined,\n"
     "      sort: textParam(searchParams.get(\"sort\"), 40),\n"
     "      order: searchParams.get(\"order\") === \"asc\" ? \"asc\" : undefined,\n",
     "userText: textParam(searchParams.get(\"user\"))"),
    (r"(import \{ getCurrentTenantId \} from \"@/lib/tenant\"\n)",
     r'\1import { textParam } from "@/lib/moavi/audit/query" // MOAVI: 국가용 7.2.2' "\n", "import { textParam }"),
])
AUD = FE / "src/app/(dashboard)/security/audit/page.jsx"
patch(AUD, [] if from_overlay(AUD) else [
    (r"(import \{ toCsv \} from './csv'\n)",
     r"\1import MoaviAuditFilters, { MOAVI_AUDIT_EMPTY, moaviAuditParams } from '@/components/moavi/MoaviAuditFilters' // MOAVI: 국가용 7.2.2" "\n",
     "import MoaviAuditFilters"),
    (r"(  const \[paginationModel, setPaginationModel\] = useState\(\{ page: 0, pageSize: 25 \}\)\n)",
     r"\1  const [moaviF, setMoaviF] = useState(MOAVI_AUDIT_EMPTY) // MOAVI: 기간·사용자·IP·작업·대상, AND/OR" "\n"
     r"  const [sortModel, setSortModel] = useState([{ field: 'timestamp', sort: 'desc' }]) // MOAVI: 서버 정렬" "\n",
     "const [moaviF, setMoaviF]"),
    (r"(      if \(status !== 'all'\) params\.set\('status', status\)\n)",
     r"\1      moaviAuditParams(params, moaviF, sortModel)" "\n", "moaviAuditParams(params, moaviF, sortModel)"),
    (r"  \}, \[paginationModel, category, status\]\)\n",
     "  }, [paginationModel, category, status, sortModel]) // MOAVI: 정렬 바꾸면 다시 읽음\n\n"
     "  // MOAVI: 글자 조건은 입력이 멈추면(0.4초) 첫 쪽부터 다시 읽음\n"
     "  useEffect(() => {\n"
     "    const timer = setTimeout(() => {\n"
     "      if (paginationModel.page === 0) loadLogs()\n"
     "      else setPaginationModel(prev => ({ ...prev, page: 0 }))\n"
     "    }, 400)\n"
     "    return () => clearTimeout(timer)\n"
     "  }, [moaviF])\n",
     "}, [moaviF])"),
    (r"(    setStatus\('all'\)\n)", r"\1    setMoaviF(MOAVI_AUDIT_EMPTY)\n    setSortModel([{ field: 'timestamp', sort: 'desc' }])\n", "setMoaviF(MOAVI_AUDIT_EMPTY)"),
    (r"(\n(\s*)<Button variant='outlined' size='small' onClick=\{handleReset\}>\n)",
     r"\n\2<MoaviAuditFilters value={moaviF} onChange={setMoaviF} />\n\1", "<MoaviAuditFilters value={moaviF}"),
    (r"(              paginationMode='server'\n)",
     r"\1              sortingMode='server' // MOAVI: 서버 정렬 (국가용 7.2.2)" "\n"
     r"              sortModel={sortModel}" "\n"
     r"              onSortModelChange={m => setSortModel(m.length ? m : [{ field: 'timestamp', sort: 'desc' }])}" "\n",
     "sortingMode='server' // MOAVI"),
])
# 국가용 7.1.2 감사기록 주체 — 요청 밖(예약·시스템 작업)에서 쓴 기록은 system:<분류>, 처음 설치 기록은 만든 관리자 계정
patch(FE / "src/lib/audit/index.ts", [
    (r"(\n  if \(!ipAddress \|\| !userAgent\) \{\n    try \{\n      const headersList = await headers\(\)\n)",
     "\n  let moaviNoRequest = false // MOAVI: 요청 밖(예약·시스템 작업)에서 쓴 기록인지" r"\1",
     "let moaviNoRequest = false"),
    (r"(    \} catch \{\n      // Headers non disponibles\n)",
     r"\1      moaviNoRequest = true" "\n",
     "      moaviNoRequest = true\n"),
    (r"(\n  // Get tenant ID for scoping\n)",
     "\n  // MOAVI: 국가용 7.1.2 — 주체 없는 시스템 작업 기록에 주체 이름 (예: system:replication)\n"
     "  if (!userId && !userEmail && moaviNoRequest) userEmail = `system:${entry.category || \"system\"}`\n" r"\1",
     "userEmail = `system:${entry.category"),
])
patch(FE / "src/app/api/v1/auth/setup/route.ts", [
    (r"(\n    return NextResponse\.json\(\{\n      success: true,\n      message: \"Administrator account created\",\n)",
     "\n    // MOAVI: 국가용 7.1.2 — 처음 설치 기록의 주체는 만든 관리자 계정 (withAudit 의 주체 없는 기록 대신)\n"
     "    await (await import(\"@/lib/audit\")).audit({\n"
     "      action: \"create\", category: \"auth\", resourceType: \"setup\", resourceId: id, resourceName: normalisedEmail,\n"
     "      userId: id, userEmail: normalisedEmail, details: { role: \"super_admin\" }, status: \"success\",\n"
     "    }).catch(() => {})\n" r"\1",
     "처음 설치 기록의 주체는 만든 관리자 계정"),
])
# 국가용 7.4.1·7.5.1 저장 공간 — 디스크 80/90% 통보, 95% 오래된 감사기록 회전, 감사기록 저장 실패 재시도 (overlay lib/moavi/audit/storage.ts)
patch(FE / "src/lib/audit/index.ts", [
    (r"\n  await client\.auditLog\.create\(\{\n    data: \{\n([\s\S]*?)\n    \},\n  \}\)\n",
     "\n  // MOAVI: 국가용 7.5.1 — 저장 실패는 잠시 보관했다가 다시 저장(트랜잭션 안이면 그대로 실패)\n"
     "  const moaviRow = {\n\\1\n  }\n"
     "  try {\n"
     "    await client.auditLog.create({ data: moaviRow })\n"
     "  } catch (moaviErr) {\n"
     "    if (tx) throw moaviErr\n"
     "    ;(await import(\"@/lib/moavi/audit/storage\")).queueFailedAudit(moaviRow, moaviErr)\n"
     "    return\n"
     "  }\n",
     "queueFailedAudit(moaviRow, moaviErr)"),
])
patch(FE / "src/instrumentation-node.ts", [
    (r"(\n  try \{\n    // MOAVI: 네트워크 보안 이상 트래픽)",
     "\n  try {\n"
     "    // MOAVI: 저장 공간 감시 (국가용 7.4.1·7.5.1) — 5분마다 디스크 80/90% 통보, 95% 오래된 감사기록 회전\n"
     "    const { startMoaviStorageMonitor } = await import('@/lib/moavi/audit/storage')\n"
     "    startMoaviStorageMonitor()\n"
     "  } catch (err) {\n"
     "    console.error('[startup] storage monitor failed (non-fatal):', err)\n"
     "  }\n" r"\1",
     "startMoaviStorageMonitor()"),
])
# 감사 로그 화면: 국가용 보안 사건 이름 (한·영)
MOAVI_AUDIT_ACTIONS = [
    ("password_reset", "passwordReset", "비밀번호 재설정(관리자)", "Password reset (admin)"),
    ("session_timeout", "moaviSessionTimeout", "세션 무활동 종료", "Session idle timeout"),
    ("session_duplicate", "moaviSessionDuplicate", "중복 로그인으로 세션 종료", "Session ended by another sign-in"),
    ("session_reuse_denied", "moaviSessionReuseDenied", "끊긴 세션 재사용 거부", "Ended session reuse denied"),
    ("access_denied", "moaviAccessDenied", "허용되지 않은 IP 접속 차단", "Access from unlisted IP blocked"),
    ("access_ip_registered", "moaviAccessIpRegistered", "접속 허용 IP 자동 등록", "Allowed IP registered"),
    ("lock_notification", "moaviLockNotification", "로그인 잠금 통보", "Lockout notification"),
    ("security_policy_migrated", "moaviPolicyMigrated", "보안 정책 국가용 범위로 이전", "Security policy migrated"),
    ("storage_threshold", "moaviStorageThreshold", "저장 공간 경고", "Storage threshold reached"),
    ("storage_recovered", "moaviStorageRecovered", "저장 공간 정상", "Storage back to normal"),
    ("audit_rotated", "moaviAuditRotated", "오래된 감사기록 삭제(용량)", "Oldest audit records rotated"),
    ("audit_write_retry", "moaviAuditWriteRetry", "감사기록 다시 저장", "Audit records re-saved"),
]
patch(FE / "src/app/(dashboard)/security/audit/page.jsx", [
    (r"(const ACTION_KEYS = \{\n)",
     r"\1  // MOAVI: 국가용 보안 사건" "\n" + "".join(f"  {a}: 'audit.actions.{k}',\n" for a, k, _, _ in MOAVI_AUDIT_ACTIONS),
     "// MOAVI: 국가용 보안 사건"),
])
for lang, anchor, idx in (("ko.json", '"loginLocked": "로그인 잠김",', 2), ("en.json", '"loginLocked": "Sign-in locked",', 3)):
    patch(FE / "src/messages" / lang, [
        (r"(\n(\s*)" + re.escape(anchor) + r"\n)",
         r"\1" + "".join(f'\\2"{k}": "{row[idx]}",\n' for row in MOAVI_AUDIT_ACTIONS for k in [row[1]]),
         f'"{MOAVI_AUDIT_ACTIONS[-1][1]}"'),
    ])
# 국가용 9.2.1 알려진 취약점 — 실행 이미지에 들어가는 패키지 판 올림 (CI Trivy 검사 HIGH/CRITICAL)
#  cross-spawn ≥7.1.1, dompurify ≥3.5.0, exceljs 의 unzipper 0.10 → 0.12.5(예전 fstream·rimraf·glob·minimatch 경로도 빠짐)
#  upstream 동기화 뒤에는 frontend 에서 'npm install --package-lock-only --legacy-peer-deps --ignore-scripts' 로 잠금 파일을 다시 만들 것
patch(FE / "package.json", [
    (r'"dompurify": "\^3\.4\.\d+"', '"dompurify": "^3.5.0"', '"dompurify": "^3.5.0"'),
    (r'(\n    "@typescript-eslint/typescript-estree": \{)',
     '\n    "cross-spawn": "^7.1.1",\n    "exceljs": {\n      "unzipper": "^0.12.5"\n    },' r'\1',
     '"cross-spawn": "^7.1.1"'),
])
patch(FE / "next.config.mjs", [
    (r"(\n    turbopack: \{\n        root: resolveTurbopackRoot\(\),\n)",
     r"\1        // MOAVI: unzipper 0.12 의 'S3 에서 열기'용 모듈은 쓰지 않음 → 빈 모듈 (src/lib/moavi/empty-module.js)" "\n"
     r"        resolveAlias: { '@aws-sdk/client-s3': './src/lib/moavi/empty-module.js' }," "\n",
     "resolveAlias: { '@aws-sdk/client-s3'"),
])
# 국가용 9.2.1 PDF 변환 이미지 — Debian 에 수정판이 없는 고위험 취약점 중 실행에 필요 없는 패키지를 뺌
#  (login·mount·util-linux·bsdutils·lastlog2·smartcols·ncurses-bin·perl-base·sqlite3 — gunicorn·WeasyPrint 는 쓰지 않음)
#  빠지고 나서도 PDF 가 만들어지는지 빌드 중에 한 장 만들어 확인 (한글 포함). 남는 것은 Pango·fontconfig 가 쓰는 라이브러리
patch(ROOT / "weasyprint/Dockerfile", [
    (r"(\nUSER weasy\n)",
     "\n# MOAVI: 실행에 필요 없는 기본 패키지 제거 (수정판 없는 취약점, 국가용 9.2.1) → PDF 한 장 만들어 확인\n"
     "RUN dpkg --purge --force-remove-essential --force-remove-protected --force-depends \\\n"
     "        login mount util-linux bsdutils liblastlog2-2 libsmartcols1 ncurses-bin libsqlite3-0 \\\n"
     "    && dpkg --purge --force-remove-essential --force-remove-protected --force-depends perl-base \\\n"
     "    && rm -rf /var/lib/apt/lists/* /var/cache/debconf/* \\\n"
     "    && python -c \"import weasyprint, sys; pdf = weasyprint.HTML(string='<p style=\\\\\"font-family:NanumGothic\\\\\">MOAVI 보고서 확인</p>').write_pdf(); sys.exit(0 if pdf[:4] == b'%PDF' and len(pdf) > 1000 else 1)\"\n"
     r"\1",
     "실행에 필요 없는 기본 패키지 제거"),
])
# ==== MOAVI-NATIONAL-3-END ====

# ==== MOAVI-NATIONAL-4 ====
# 국가용 3.2.1·8.2.1·8.3.1·8.4.1 키 관리 — KEK/DEK 계층 (src/lib/moavi/keys/keyring.ts 설명 참고)
#  최종 KEK 는 서버의 /opt/moavi/keys/kek (설치 스크립트가 만듦, .env·백업과 분리). .env 에는 KEK 로 봉인한 값(…_SEALED)만
# 1) 저장 비밀값 암호화 키: SHA-256(APP_SECRET) 직접 사용 → 키 관리 모듈의 데이터 키(DEK). 풀 때는 현재 키 → 교체 중 키 → 예전 키
patch(FE / "src/lib/crypto/secret.ts", [
    (r'import crypto from "crypto"\n\nfunction getKey\(\) \{\n.*?\n\}\n',
     'import crypto from "crypto"\n\n'
     'import { activeDataKey, dataKeysForDecrypt } from "@/lib/moavi/keys/keyring"\n\n'
     'function getKey() {\n'
     '  // MOAVI: KEK 로 봉인된 데이터 키(DEK) (국가용 8.3.1). 예전 설치는 SHA-256(APP_SECRET) — src/lib/moavi/keys/keyring.ts\n'
     '  return activeDataKey()\n'
     '}\n',
     "return activeDataKey()"),
    (r'export function decryptSecret\(payload: string\) \{\n.*\Z',
     'export function decryptSecret(payload: string) {\n'
     '  const [ivB64, tagB64, dataB64] = payload.split(".")\n\n'
     '  if (!ivB64 || !tagB64 || !dataB64) throw new Error("Invalid secret payload")\n\n'
     '  const iv = Buffer.from(ivB64, "base64")\n'
     '  const tag = Buffer.from(tagB64, "base64")\n'
     '  const data = Buffer.from(dataB64, "base64")\n'
     '  // MOAVI: 현재 키 → 교체 중인 키 → (다시 암호화가 끝나기 전) 예전 키. GCM 인증 태그가 맞는 키가 그 값의 키\n'
     '  let lastErr: unknown = new Error("No data encryption key")\n\n'
     '  for (const key of dataKeysForDecrypt()) {\n'
     '    try {\n'
     '      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv)\n\n'
     '      decipher.setAuthTag(tag)\n\n'
     '      return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8")\n'
     '    } catch (e) {\n'
     '      lastErr = e\n'
     '    }\n'
     '  }\n'
     '  throw lastErr\n'
     '}\n',
     "lastErr: unknown = new Error(\"No data encryption key\")"),
], flags=re.S)
# 2) 내부 비밀값(APP_SECRET·NEXTAUTH_SECRET·ORCHESTRATOR_API_KEY)은 환경변수 대신 키 관리 모듈에서 (봉인 값을 KEK 로 풂)
#    하드코딩 대체값 "build-time-placeholder" 제거 — 빌드 중에는 그때만 쓰는 난수, 실행 중 값이 없으면 오류
MOAVI_SECRET_READ_FILES = [
    "src/proxy.ts", "src/lib/orchestrator/client.ts", "src/lib/orchestrator/headers.ts", "src/lib/ai/actions/token.ts",
    "src/lib/api-tokens/tokenCrypto.ts", "src/lib/auth/ldap.ts", "src/lib/auth/config.ts", "src/lib/auth/enforce-2fa.ts",
    "src/lib/config-backup/http.ts", "src/lib/internal-auth.ts",
    "src/app/api/v1/orchestrator/reports/preview/route.ts", "src/app/api/v1/orchestrator/reports/[id]/download/route.ts",
    "src/app/api/v1/orchestrator/replication/executions/[id]/screenshots/[vmid]/route.ts",
    "src/app/api/v1/auth/ldap/diagnose/route.ts", "src/app/api/v1/auth/ldap/test/route.ts",
    "src/app/api/v1/auth/2fa/enroll/start/route.ts", "src/app/api/v1/auth/2fa/enroll/verify/route.ts",
    "src/app/api/v1/auth/oidc/logout-url/route.ts", "src/app/api/v1/auth/sessions/route.ts",
    "src/app/api/v1/moavi/session-policy/route.ts", "src/app/api/v1/admin/sessions/route.ts",
    "src/app/api/internal/alert-config/route.ts",
]
_SECRET_READ = re.compile(r'process\.env\.(APP_SECRET|NEXTAUTH_SECRET|ORCHESTRATOR_API_KEY)\b(\s*(?:\|\||\?\?)\s*(?:""|\'\'|"build-time-placeholder"))?')
for rel in MOAVI_SECRET_READ_FILES:
    f = FE / rel
    if not f.exists():
        print(f"  ! 키 관리: {rel} 없음 (upstream 변경 확인)")
        continue
    txt = f.read_text(encoding="utf-8")
    if "@/lib/moavi/keys/keyring" in txt:
        continue
    used = set()
    def _rep(m):
        req = m.group(2) and "build-time-placeholder" in m.group(2)
        fn = "moaviSecret" if req else "moaviSecretOptional"
        used.add(fn)
        return f'{fn}("{m.group(1)}")'
    lines = []
    for line in txt.split("\n"):
        st = line.lstrip()
        lines.append(line if st.startswith(("*", "//", "/*")) else _SECRET_READ.sub(_rep, line))
    if not used:
        print(f"  ! 키 관리: {rel} 에 바꿀 곳 없음 (upstream 변경 확인)")
        continue
    imp = f'import {{ {", ".join(sorted(used))} }} from "@/lib/moavi/keys/keyring" // MOAVI: 키 관리 (국가용 8.3.1)'
    at = 0
    while at < len(lines) and re.match(r"""^\s*(['"]use [a-z]+['"];?\s*)?$""", lines[at]) and lines[at].strip():
        at += 1
    lines.insert(at, imp)
    f.write_text("\n".join(lines), encoding="utf-8")
    changed.append(str(f.relative_to(ROOT)))
# 3) 시작할 때 예전 키로 잠긴 DB 비밀값을 DEK 로 다시 암호화 (끝나면 예전 키 은퇴)
patch(FE / "src/instrumentation-node.ts", [
    (r"(\n  try \{\n    // MOAVI: 저장 공간 감시 \(국가용 7\.4\.1·7\.5\.1\))",
     "\n  try {\n"
     "    // MOAVI: 키 관리 (국가용 8.3.1) — 예전 키(SHA-256(APP_SECRET))로 잠긴 비밀값을 데이터 키(DEK)로 다시 암호화\n"
     "    const { startKeyringMaintenance } = await import('@/lib/moavi/keys/reencrypt')\n"
     "    startKeyringMaintenance()\n"
     "  } catch (err) {\n"
     "    console.error('[startup] keyring maintenance failed (non-fatal):', err)\n"
     "  }\n" r"\1",
     "startKeyringMaintenance()"),
])
# 4) 설치 스크립트가 쓰는 봉인 도구를 실행 이미지에
patch(FE / "Dockerfile", [
    (r"(COPY --from=builder --chown=nextjs:nodejs --chmod=0555 /app/scripts/migrate-with-lock\.js \./scripts/migrate-with-lock\.js\n)",
     r"\1" "\n# MOAVI: 키 봉인 도구 (설치 스크립트가 컨테이너 안에서 부름, 국가용 8.3.1)\n"
     "COPY --from=builder --chown=nextjs:nodejs --chmod=0555 /app/scripts/moavi-keytool.mjs ./scripts/moavi-keytool.mjs\n",
     "moavi-keytool.mjs"),
])
# 5) 감사 로그 이름
MOAVI_AUDIT_ACTIONS_4 = [
    ("key_reencrypted", "moaviKeyReencrypted", "비밀값 새 키로 다시 암호화", "Secrets re-encrypted with new key"),
]
patch(FE / "src/app/(dashboard)/security/audit/page.jsx", [
    (r"(  // MOAVI: 국가용 보안 사건\n)",
     r"\1" + "".join(f"  {a}: 'audit.actions.{k}',\n" for a, k, _, _ in MOAVI_AUDIT_ACTIONS_4),
     "audit.actions.moaviKeyReencrypted"),
])
for lang, idx in (("ko.json", 2), ("en.json", 3)):
    patch(FE / "src/messages" / lang, [
        (r'(\n(\s*)"moaviAuditWriteRetry": "[^"]*",\n)',
         r"\1" + "".join(f'\\2"{row[1]}": "{row[idx]}",\n' for row in MOAVI_AUDIT_ACTIONS_4),
         '"moaviKeyReencrypted"'),
    ])
# 6) 시작 스크립트: 봉인 값(…_SEALED)이 있으면 평문이 비어 있어도 됨 — KEK 를 못 읽으면 알아보기 쉽게 멈춤
patch(FE / "docker-entrypoint.sh", [
    (r'(check_secret\(\) \{\n  var_name=\$1\n)',
     r'\1'
     '  # MOAVI: KEK 로 봉인한 값이 있으면 평문은 없음 (국가용 8.3.1, src/lib/moavi/keys/keyring.ts)\n'
     '  eval sealed="\\$${var_name}_SEALED"\n'
     '  if [ -n "$sealed" ]; then\n'
     '    kek_file=${MOAVI_KEK_SOURCE:-file:/run/moavi/kek}; kek_file=${kek_file#file:}\n'
     '    if [ ! -r "$kek_file" ]; then\n'
     '      echo "[entrypoint] ERROR: $var_name is sealed but the KEK ($kek_file) is not readable." >&2\n'
     '      echo "[entrypoint]   Check /opt/moavi/keys/kek (root:1990, 0440) and the ./keys:/run/moavi mount." >&2\n'
     '      exit 1\n'
     '    fi\n'
     '    return 0\n'
     '  fi\n',
     "봉인한 값이 있으면 평문은 없음"),
    (r'if \[ -z "\$ORCHESTRATOR_API_KEY" \] && \[ -f /app/orchestrator_data/\.api_key \]; then',
     'if [ -z "$ORCHESTRATOR_API_KEY" ] && [ -z "$ORCHESTRATOR_API_KEY_SEALED" ] && [ -f /app/orchestrator_data/.api_key ]; then',
     '[ -z "$ORCHESTRATOR_API_KEY_SEALED" ]'),
])
# 7) ws-proxy.js(콘솔·셸 연결)의 내부 호출 비밀값 — 봉인된 APP_SECRET 을 KEK 로 풀어서 (Next 번들 밖이라 keyring.ts 를 못 씀, 같은 형식)
patch(FE / "ws-proxy.js", [
    (r"const INTERNAL_SECRET = process\.env\.APP_SECRET \|\| ''\nconst INTERNAL_HEADERS = \{\n  'Content-Type': 'application/json',\n  'X-Internal-Caller': 'proxcenter-ws-proxy',\n  \.\.\.\(INTERNAL_SECRET \? \{ 'X-Internal-Secret': INTERNAL_SECRET \} : \{\}\),\n\}\n",
     "// MOAVI: 봉인 값(APP_SECRET_SEALED)을 최종 키(KEK)로 풂 — 형식은 src/lib/moavi/keys/keyring.ts 와 같음 (국가용 8.3.1)\n"
     "let moaviInternalSecret = null\n"
     "function internalSecret() {\n"
     "  if (moaviInternalSecret !== null) return moaviInternalSecret\n"
     "  const sealed = process.env.APP_SECRET_SEALED || ''\n"
     "  if (!sealed) return (moaviInternalSecret = process.env.APP_SECRET || '')\n"
     "  const crypto = require('node:crypto')\n"
     "  const src = process.env.MOAVI_KEK_SOURCE || 'file:/run/moavi/kek'\n"
     "  const kek = Buffer.from(require('node:fs').readFileSync(src.replace(/^file:/, ''), 'utf8').trim(), 'hex')\n"
     "  try {\n"
     "    const [iv, tag, data] = sealed.slice(4).split('.').map(p => Buffer.from(p, 'base64'))\n"
     "    const d = crypto.createDecipheriv('aes-256-gcm', kek, iv)\n"
     "    d.setAAD(Buffer.from('APP_SECRET', 'utf8'))\n"
     "    d.setAuthTag(tag)\n"
     "    const plain = Buffer.concat([d.update(data), d.final()])\n"
     "    moaviInternalSecret = plain.toString('utf8')\n"
     "    plain.fill(0)\n"
     "  } finally {\n"
     "    kek.fill(0)\n"
     "  }\n"
     "  return moaviInternalSecret\n"
     "}\n"
     "function internalHeaders() {\n"
     "  const secret = internalSecret()\n"
     "  return {\n"
     "    'Content-Type': 'application/json',\n"
     "    'X-Internal-Caller': 'proxcenter-ws-proxy',\n"
     "    ...(secret ? { 'X-Internal-Secret': secret } : {}),\n"
     "  }\n"
     "}\n",
     "function internalHeaders()"),
])
sub_file(FE / "ws-proxy.js", r"headers: INTERNAL_HEADERS,", "headers: internalHeaders(),")
# 8) 방화벽 로그 전달기 토큰 재발급 (국가용 1.3.3) — 엔진이 토큰을 암호화 저장, 연결 설정 > 로그 수집에 '토큰 재발급'
#    라우트: src/app/api/v1/connections/[id]/log-collection/token/rotate (overlay)
patch(FE / "src/lib/logCollection/types.ts", [
    (r"(  run: LogCollectionRun \| null\n  busy: boolean\n)(\})",
     r"\1  /** MOAVI: 전달기 토큰을 마지막으로 재발급한 때 (없으면 null) */" "\n  token_rotated_at?: string | null\n" r"\2",
     "token_rotated_at?: string | null"),
])
patch(FE / "src/components/settings/connection/useLogCollection.ts", [
    (r"(  const check = useCallback\(\(\) => write\('POST', '/check'\), \[write\]\)\n)\n  return \{ state, loadError, pending, reload, apply, retry, check \}",
     r"\1  // MOAVI: 전달기 토큰 재발급 (국가용 1.3.3)" "\n"
     r"  const rotateToken = useCallback(() => write('POST', '/token/rotate'), [write])" "\n\n"
     r"  return { state, loadError, pending, reload, apply, retry, check, rotateToken }",
     "rotateToken = useCallback"),
])
patch(FE / "src/components/settings/connection/LogCollectionTab.tsx", [
    (r"const \{ state, loadError, pending, apply, retry, check \} = useLogCollection\(",
     "const { state, loadError, pending, apply, retry, check, rotateToken } = useLogCollection(",
     "check, rotateToken }"),
    (r"(  const \[confirming, setConfirming\] = useState\(false\)\n)",
     r"\1  const [rotating, setRotating] = useState(false) // MOAVI: 토큰 재발급 확인 창" "\n",
     "const [rotating, setRotating]"),
    (r"(  const onCheck = async \(\) => \{\n)",
     "  // MOAVI: 전달기 토큰 재발급 (국가용 1.3.3)\n"
     "  const onRotate = async () => {\n"
     "    setRotating(false)\n"
     "    setNotice(null)\n"
     "    const result = await rotateToken()\n"
     "    const refused = refusalOfResult(result)\n\n"
     "    setRefusal(refused)\n"
     "    setNotice(refused || (result.ok && result.run) ? null : t('settings.logCollection.rotateTokenDone'))\n"
     "  }\n"
     r"\1",
     "const onRotate = async"),
    (r"(            \{t\('settings\.logCollection\.check'\)\}\n          </Button>\n)(        \)\})",
     r"\1"
     "        )}\n"
     "        {state.mode === 'forwarder' && (\n"
     "          <Button variant='outlined' size='small' onClick={() => setRotating(true)} disabled={locked} data-testid='log-collection-rotate-token'>\n"
     "            {t('settings.logCollection.rotateToken')}\n"
     "          </Button>\n"
     r"\2",
     "data-testid='log-collection-rotate-token'"),
    (r"(      <Dialog open=\{confirming\} onClose=\{\(\) => setConfirming\(false\)\} maxWidth='xs' fullWidth>)",
     "      <Dialog open={rotating} onClose={() => setRotating(false)} maxWidth='xs' fullWidth>\n"
     "        <DialogTitle>{t('settings.logCollection.rotateTokenTitle')}</DialogTitle>\n"
     "        <DialogContent>\n"
     "          <Typography variant='body2'>{t('settings.logCollection.rotateTokenBody')}</Typography>\n"
     "          {state.token_rotated_at && (\n"
     "            <Typography variant='caption' sx={{ display: 'block', mt: 1, color: 'text.secondary' }}>\n"
     "              {t('settings.logCollection.tokenRotatedAt', { at: new Date(state.token_rotated_at).toLocaleString() })}\n"
     "            </Typography>\n"
     "          )}\n"
     "        </DialogContent>\n"
     "        <DialogActions>\n"
     "          <Button onClick={() => setRotating(false)}>{t('settings.logCollection.confirm.cancel')}</Button>\n"
     "          <Button variant='contained' onClick={() => void onRotate()}>{t('settings.logCollection.rotateToken')}</Button>\n"
     "        </DialogActions>\n"
     "      </Dialog>\n\n"
     r"\1",
     "<Dialog open={rotating}"),
])
for lang, texts in (
    ("ko.json", ("토큰 재발급", "전달기 토큰을 재발급할까요?",
                 "새 토큰을 만들고 설치된 노드에 새 설정을 다시 깝니다. 옛 토큰으로 붙어 있던 전달기는 끊기고 새 토큰으로 다시 붙습니다.",
                 "토큰을 재발급했습니다.", "마지막 재발급: {at}")),
    ("en.json", ("Reissue token", "Reissue the forwarder token?",
                 "A new token is made and the nodes that have the forwarder get a new configuration. Forwarders connected with the old token are dropped and reconnect with the new one.",
                 "Token reissued.", "Last reissued: {at}")),
):
    patch(FE / "src/messages" / lang, [
        (r'(\n(\s*)"checked": "[^"]*",\n)(\s*"loadFailed")',
         r"\1" + "".join(f'\\2"{k}": "{v}",\n' for k, v in zip(
             ("rotateToken", "rotateTokenTitle", "rotateTokenBody", "rotateTokenDone", "tokenRotatedAt"), texts)) + r"\3",
         '"rotateTokenTitle"'),
    ])
# 9) 화면 자체 서명 인증서 키 RSA 2048 → 3072 (국가용 8.2.1 권고, 설치 스크립트의 프록시 인증서와 같은 길이)
patch(FE / "src/lib/tls/x509.ts", [
    (r"/\*\* RSA 2048 with SHA-256: what every TLS client accepts, old ones included\. \*/\nconst RSA_ALGORITHM = \{ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', publicExponent: new Uint8Array\(\[1, 0, 1\]\), modulusLength: 2048 \}",
     "/** MOAVI: RSA 3072 with SHA-256 (국가용 8.2.1 — 112비트 이상 보안 강도 권고, 모든 TLS 클라이언트가 받음) */\n"
     "const RSA_ALGORITHM = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', publicExponent: new Uint8Array([1, 0, 1]), modulusLength: 3072 }",
     "modulusLength: 3072"),
])
sub_file(FE / "src/lib/tls/selfSigned.ts", r"settings page\. RSA 2048 so that any client can talk to it\.", "settings page. RSA 3072 (MOAVI, national 8.2.1) — any client can still talk to it.")
# 10) 교체된 HTTPS 인증서 키 정리 (국가용 8.4.1) — 새 인증서를 켤 때 만료된 옛 인증서와, 되돌리기용 직전 1개를 넘는 옛 인증서를 지움
patch(FE / "src/lib/tls/store.ts", [
    (r"(export async function getActiveSummary\(\))",
     "/**\n"
     " * MOAVI: 교체된 인증서의 개인키 정리 (국가용 8.4.1). 켜져 있지 않은 인증서 중 만료된 것과, 최근 것 하나(되돌리기용)를\n"
     " * 넘는 것을 지움. 지우기 전에 암호문 자리를 난수로 덮어씀 (DB 행 삭제만으로 남는 사본을 줄임)\n"
     " */\n"
     "async function purgeReplacedCertificates(tx: any): Promise<number> {\n"
     "  const inactive: { id: string; notAfter: Date }[] = (await tx.tlsCertificate.findMany({\n"
     "    where: { isActive: false }, orderBy: { createdAt: 'desc' }, select: { id: true, notAfter: true },\n"
     "  })) || []\n"
     "  const now = Date.now()\n"
     "  const drop = inactive.filter((r, i) => i >= 1 || new Date(r.notAfter).getTime() < now).map(r => r.id)\n\n"
     "  if (!drop.length) return 0\n"
     "  const { randomBytes } = await import('node:crypto')\n\n"
     "  for (const id of drop) await tx.tlsCertificate.update({ where: { id }, data: { keyEncrypted: randomBytes(64).toString('base64') } })\n"
     "  await tx.tlsCertificate.deleteMany({ where: { id: { in: drop } } })\n\n"
     "  return drop.length\n"
     "}\n\n"
     r"\1",
     "async function purgeReplacedCertificates"),
    (r"(        await tx\.tlsCertificate\.updateMany\(\{ where: \{ isActive: true \}, data: \{ isActive: false \} \}\)\n\n)(        return tx\.tlsCertificate\.create\(\{ data \}\))",
     "        await tx.tlsCertificate.updateMany({ where: { isActive: true }, data: { isActive: false } })\n"
     "        const created = await tx.tlsCertificate.create({ data })\n\n"
     "        await purgeReplacedCertificates(tx) // MOAVI: 국가용 8.4.1\n\n"
     "        return created",
     "const created = await tx.tlsCertificate.create({ data })"),
    (r"(    await tx\.tlsCertificate\.updateMany\(\{ where: \{ isActive: true \}, data: \{ isActive: false \} \}\)\n\n)(    return tx\.tlsCertificate\.update\(\{ where: \{ id \}, data: \{ isActive: true \} \}\))",
     "    await tx.tlsCertificate.updateMany({ where: { isActive: true }, data: { isActive: false } })\n"
     "    const activated = await tx.tlsCertificate.update({ where: { id }, data: { isActive: true } })\n\n"
     "    await purgeReplacedCertificates(tx) // MOAVI: 국가용 8.4.1\n\n"
     "    return activated",
     "const activated = await tx.tlsCertificate.update"),
])
# 11) 전달기 토큰 재발급 경로도 IaaS 테넌트 거부 목록에 (경로 분류 시험)
patch(FE / "src/lib/tenant/iaasGuard.routes.test.ts", [
    (r'(  "\[id\]/log-collection/nodes/\[node\]/retry/route\.ts",\n)',
     r'\1  "[id]/log-collection/token/rotate/route.ts", // MOAVI: 전달기 토큰 재발급\n',
     "log-collection/token/rotate/route.ts"),
])
# ==== MOAVI-NATIONAL-4-END ====

# ==== MOAVI-NATIONAL-5 ====
# 국가용 ⑤ 업데이트 서명·복구 (5.1.1·5.1.2·5.1.3)
# 1) 빌드 번호 (5.1.2): Dockerfile 이 빌드 일시를 화면에 넣고, 로그인·플랫폼 상태에 버전 + 빌드 번호 표시
patch(FE / "Dockerfile", [
    (r"(ARG GIT_SHA=\"\"\nENV NEXT_PUBLIC_GIT_SHA=\$\{GIT_SHA\}\n)",
     r"\1# MOAVI: 빌드 번호의 빌드 일시 (CI 가 UTC YYYYMMDD.HHMM 으로 넣음, 국가용 5.1.2)\nARG BUILD_DATE=\nENV NEXT_PUBLIC_BUILD_DATE=${BUILD_DATE}\n",
     "ENV NEXT_PUBLIC_BUILD_DATE"),
])
patch(FE / "src/components/login/LoginFormPanel.tsx", [
    (r"import \{ MOAVI_VERSION as APP_VERSION \} from '@/lib/moavi/version'",
     "import { MOAVI_VERSION_FULL as APP_VERSION } from '@/lib/moavi/version' // 국가용 5.1.2: 버전 · 빌드 번호",
     "MOAVI_VERSION_FULL as APP_VERSION"),
])
patch(FE / "src/lib/platform/status.ts", [
    (r"import \{ APP_VERSION, GIT_SHA \} from '@/config/version'\n",
     "import { GIT_SHA } from '@/config/version'\nimport { MOAVI_VERSION_FULL } from '@/lib/moavi/version' // MOAVI: 국가용 5.1.2 (버전 · 빌드 번호)\n",
     "import { MOAVI_VERSION_FULL }"),
    (r"    version: APP_VERSION,\n    gitSha: GIT_SHA,",
     "    version: MOAVI_VERSION_FULL,\n    gitSha: GIT_SHA,",
     "version: MOAVI_VERSION_FULL,"),
])
# 2) 감사 로그 이름 (설치 스크립트가 DB 에 직접 남김, 주체 system:installer)
MOAVI_AUDIT_ACTIONS_5 = [
    ("update_verify", "moaviUpdateVerify", "업데이트 파일 서명 확인", "Update package signature verified"),
    ("update_install", "moaviUpdateInstall", "업데이트 설치", "Update installed"),
    ("update_rollback", "moaviUpdateRollback", "업데이트 수동 복구", "Update rolled back by administrator"),
]
patch(FE / "src/app/(dashboard)/security/audit/page.jsx", [
    (r"(  // MOAVI: 국가용 보안 사건\n)",
     r"\1" + "".join(f"  {a}: 'audit.actions.{k}',\n" for a, k, _, _ in MOAVI_AUDIT_ACTIONS_5),
     "audit.actions.moaviUpdateInstall"),
])
for lang, idx in (("ko.json", 2), ("en.json", 3)):
    patch(FE / "src/messages" / lang, [
        (r'(\n(\s*)"moaviAuditWriteRetry": "[^"]*",\n)',
         r"\1" + "".join(f'\\2"{row[1]}": "{row[idx]}",\n' for row in MOAVI_AUDIT_ACTIONS_5),
         '"moaviUpdateInstall"'),
    ])
# 3) 화면의 업데이트 명령 안내: docker compose pull(검증 없이 이미지를 받음) → 서명 확인·백업·원복을 하는 설치 스크립트
sub_file(FE / "src/components/dialogs/WhatsNewDialog.tsx",
         r"const UPGRADE_COMMAND = 'docker compose pull && docker compose up -d'",
         "const UPGRADE_COMMAND = 'sudo bash install-moavi.sh --upgrade' // MOAVI: 국가용 5.1.1·5.1.3 (서명 확인·백업·자동 원복)")
sub_file(FE / "src/components/dialogs/WhatsNewDialog.test.tsx",
         r"docker compose pull && docker compose up -d",
         "sudo bash install-moavi.sh --upgrade")
# ==== MOAVI-NATIONAL-5-END ====

# ==== MOAVI-NATIONAL-6 ====
# 국가용 ③ 통신 암호화·인증서 검증 (1.1.3·3.1.3) — 외부 서버 HTTPS 의 "인증서 검증 끄기"를 공용 확인(lib/moavi/peertls)으로
#  연결 객체를 만드는 곳(rejectUnauthorized: false)을 모두 trustAgent()/trustHttpsAgent() 로 바꿈:
#  공인·등록 CA 로 확인되거나 고정한 지문과 같을 때만 연결 (자체 서명 인증서는 지문 고정으로 그대로 동작)
N6_IMPORT_UNDICI = "import { trustAgent } from '@/lib/moavi/peertls/agents' // MOAVI: 국가용 ③ 공용 TLS 확인\n"
def n6(path, pairs, import_after=None, imp=N6_IMPORT_UNDICI):
    """pairs: (찾을 글자 그대로, 바꿀 글자) — 정규식이 아니라 글자 그대로 찾음"""
    def mark(b):  # 이미 바뀌었는지 볼 글자: 바꾼 글의 MOAVI 주석이 있는 줄 (없으면 바꾼 글 전체)
        ls = [l.strip() for l in b.splitlines() if "MOAVI" in l or "국가용 ③" in l]
        return ls[0] if ls else (b.strip() or None)
    pp = [(re.escape(a), b.replace("\\", "\\\\"), mark(b)) for a, b in pairs]
    if import_after:
        pp.append((re.escape(import_after), (import_after + imp).replace("\\", "\\\\"), imp.strip()))
    patch(FE / path, pp)

# PVE
n6("src/lib/proxmox/client.ts", [
    ("    defaultAgent = new Agent({ connect: { timeout: CONNECT_TIMEOUT }, allowH2: false })",
     "    defaultAgent = trustAgent({ timeout: CONNECT_TIMEOUT }) // MOAVI: 국가용 ③ — CA 또는 고정 지문"),
    ("    insecureAgent = new Agent({ connect: { rejectUnauthorized: false, timeout: CONNECT_TIMEOUT }, allowH2: false })",
     "    insecureAgent = trustAgent({ timeout: CONNECT_TIMEOUT }) // MOAVI: 국가용 ③ — 검증 끄기 없음, 자체 서명은 지문 고정"),
    ("  const dispatcher = opts.insecureDev\n    ? getInsecureAgent()\n    : getDefaultAgent()",
     "  const dispatcher = trustAgent({ connectionId: opts.id, timeout: CONNECT_TIMEOUT }) // MOAVI: 국가용 ③ (연결별 — 장애 조치 노드도 같은 확인)"),
], import_after='import { Agent, request } from "undici"\n')
# PBS
n6("src/lib/proxmox/pbs-client.ts", [
    ("    insecureAgent ??= new Agent({ connect: { rejectUnauthorized: false, timeout: CONNECT_TIMEOUT }, allowH2: false })",
     "    insecureAgent ??= trustAgent({ timeout: CONNECT_TIMEOUT }) // MOAVI: 국가용 ③ — 검증 끄기 없음, 자체 서명은 지문 고정"),
    ("  defaultAgent ??= new Agent({ connect: { timeout: CONNECT_TIMEOUT }, allowH2: false })",
     "  defaultAgent ??= trustAgent({ timeout: CONNECT_TIMEOUT }) // MOAVI: 국가용 ③"),
], import_after='import { Agent, request } from "undici"\n')
# XenServer·BMC 등 공용 fetch
n6("src/lib/http/insecure-fetch.ts", [
    ('export async function makeInsecureDispatcher(): Promise<unknown> {\n  const { Agent } = await import("undici")\n  return new Agent({ connect: { rejectUnauthorized: false }, allowH2: false })\n}',
     'export async function makeInsecureDispatcher(): Promise<unknown> {\n  // MOAVI: 국가용 ③ — 인증서 검증을 끄지 않음. 공인·등록 CA 또는 고정 지문으로 확인 (자체 서명 인증서는 지문 고정)\n  const { trustAgent } = await import("@/lib/moavi/peertls/agents")\n  return trustAgent()\n}'),
    ("  } else if (insecureTLS) {\n    finalOpts.dispatcher = await makeInsecureDispatcher()\n  }",
     "  } else {\n    // MOAVI: 국가용 ③ — 검증 설정과 상관없이 항상 공용 확인 (등록 CA·고정 지문)\n    void insecureTLS\n    finalOpts.dispatcher = await makeInsecureDispatcher()\n  }"),
])
# VMware SOAP
n6("src/lib/vmware/soap.ts", [
    ("    dispatcher: insecureTLS\n      ? new Agent({ connect: { rejectUnauthorized: false }, allowH2: false })\n      : undefined,",
     "    dispatcher: (void insecureTLS, void Agent, (await import(\"@/lib/moavi/peertls/agents\")).trustAgent()), // MOAVI: 국가용 ③ 공용 TLS 확인"),
])
# Nutanix
n6("src/lib/nutanix/client.ts", [
    ('    if (this.insecureTLS) {\n      opts.dispatcher = new (await import("undici")).Agent({\n        connect: { rejectUnauthorized: false },\n        allowH2: false,\n      })\n    }',
     '    // MOAVI: 국가용 ③ — 인증서 검증을 끄지 않고 공용 확인 (등록 CA·고정 지문)\n    opts.dispatcher = (await import("@/lib/moavi/peertls/agents")).trustAgent()'),
])
# Hyper-V WinRM: 검증 끄기 제거 + insecureTLS 가 HTTP(5985) 평문으로 내려가던 것 제거
n6("src/lib/hyperv/winrm.ts", [
    ('        const { Agent } = await import("undici")\n        fetchOpts.dispatcher = new Agent({ connect: { rejectUnauthorized: false }, allowH2: false })',
     '        // MOAVI: 국가용 ③ — 공용 TLS 확인 (등록 CA·고정 지문)\n        fetchOpts.dispatcher = (await import("@/lib/moavi/peertls/agents")).trustAgent()'),
])
for f in ["src/lib/migration/v2v-pipeline.ts", "src/app/api/v1/hyperv/[id]/status/route.ts", "src/app/api/v1/hyperv/[id]/vms/[vmid]/route.ts", "src/app/api/v1/hyperv/[id]/vms/route.ts"]:
    patch(FE / f, [
        (r'(\w+)\.insecureTLS \? false : (\(?\1\.baseUrl[^\n]*?\.startsWith\("https"\))',
         r'\2 /* MOAVI: 국가용 ③ — 검증 끄기가 HTTP 평문으로 내려가지 않게 */', "국가용 ③ — 검증 끄기가 HTTP"),
    ])
# ESXi 등록 전 도달 확인
n6("src/app/api/v1/connections/route.ts", [
    ("        if (insecureTLS) {\n          fetchOpts.dispatcher = new (await import('undici')).Agent({ connect: { rejectUnauthorized: false }, allowH2: false })\n        }",
     "        // MOAVI: 국가용 ③ — 도달 확인도 공용 TLS 확인 (인증서를 아직 승인하지 않았으면 오류 응답도 도달로 봄)\n        fetchOpts.dispatcher = (await import('@/lib/moavi/peertls/agents')).trustAgent()"),
])
# PVE 업로드 (node:https)
n6("src/app/api/v1/connections/[id]/nodes/[node]/storage/[storage]/upload/route.ts", [
    ("      const agent = isHttps && conn.insecureDev\n        ? new https.Agent({ rejectUnauthorized: false })\n        : undefined",
     "      // MOAVI: 국가용 ③ — 공용 TLS 확인 (CA·고정 지문), 확인 전에는 파일을 보내지 않음\n      const agent = isHttps\n        ? (await import(\"@/lib/moavi/peertls/agents\")).trustHttpsAgent({ connectionId: conn.id })\n        : undefined"),
])
# 파일 복원·연결 점검
n6("src/lib/proxmox/fileRestoreTarget.ts", [
    ("  const dispatcher = conn.insecureDev\n    ? getInsecureAgent()\n    : undefined",
     "  const dispatcher = getInsecureAgent() // MOAVI: 국가용 ③ — 공용 TLS 확인 Agent (검증 끄기 아님)"),
])
n6("src/lib/connections/check/transport.ts", [
    ("    dispatcher: ctx.conn.insecureDev ? getInsecureAgent() : getDefaultAgent(),",
     "    dispatcher: (void getInsecureAgent, getDefaultAgent()), // MOAVI: 국가용 ③ — 둘 다 공용 TLS 확인 Agent"),
])
# 시험: 예전 동작("검증 끄기 Agent")을 확인하던 곳을 공용 확인 Agent 로
N6_TI = "import { trustInfo } from '@/lib/moavi/peertls/agents' // MOAVI: 국가용 ③\n"
n6("src/lib/proxmox/client.agents.test.ts", [
    ("    expect(agentOptions(agent).connect.rejectUnauthorized).toBeUndefined()\n    expect(agentOptions(agent).connect.timeout).toBeGreaterThan(0)",
     "    expect(trustInfo(agent)).toBeTruthy() // MOAVI: 국가용 ③ 공용 TLS 확인 Agent\n    expect(trustInfo(agent)!.timeout).toBeGreaterThan(0)"),
    ("    expect(agent).not.toBe(getDefaultAgent())\n    expect(agentOptions(agent).allowH2).toBe(false)\n    expect(agentOptions(agent).connect.rejectUnauthorized).toBe(false)\n    expect(agentOptions(agent).connect.timeout).toBe(agentOptions(getDefaultAgent()).connect.timeout)",
     "    expect(agent).toBe(getDefaultAgent()) // MOAVI: 국가용 ③ — 검증 끄기 Agent 는 없음, 둘 다 같은 공용 확인 Agent\n    expect(agentOptions(agent).allowH2).toBe(false)\n    expect(trustInfo(agent)).toBeTruthy()"),
], import_after='import { Agent } from "undici"\n', imp=N6_TI)
n6("src/lib/proxmox/pbs-client.test.ts", [
    ("    expect(agentOptions(init.dispatcher).connect.rejectUnauthorized).toBe(false)\n",
     "    expect(trustInfo(init.dispatcher)).toBeTruthy() // MOAVI: 국가용 ③ 공용 TLS 확인 Agent\n"),
    ("    expect(dispatcher).not.toBe(getPbsAgent(true))\n    expect(agentOptions(dispatcher).allowH2).toBe(false)\n    expect(agentOptions(dispatcher).connect.rejectUnauthorized).toBeUndefined()",
     "    expect(dispatcher).toBe(getPbsAgent(true)) // MOAVI: 국가용 ③ — 검증 끄기 Agent 는 없음\n    expect(agentOptions(dispatcher).allowH2).toBe(false)\n    expect(trustInfo(dispatcher)).toBeTruthy()"),
    ("      expect(agentOptions(getPbsAgent(insecure)).connect.timeout).toBe(5_000)",
     "      expect(trustInfo(getPbsAgent(insecure))!.timeout).toBe(5_000) // MOAVI: 국가용 ③"),
], import_after='import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"\n', imp=N6_TI)
n6("src/lib/http/insecure-fetch.test.ts", [
    ('    it("does not attach a dispatcher when insecureTLS is omitted", async () => {\n      await fetchWithInsecureTLS("https://example.test")\n\n      const [, opts] = fetchMock.mock.calls[0]\n      expect((opts as any).dispatcher).toBeUndefined()',
     '    it("always attaches the shared TLS trust Agent when insecureTLS is omitted (MOAVI 국가용 ③)", async () => {\n      await fetchWithInsecureTLS("https://example.test")\n\n      const [, opts] = fetchMock.mock.calls[0]\n      expect(trustInfo((opts as any).dispatcher)).toBeTruthy()'),
    ('    it("does not attach a dispatcher when insecureTLS is false", async () => {\n      await fetchWithInsecureTLS("https://example.test", { insecureTLS: false })\n\n      const [, opts] = fetchMock.mock.calls[0]\n      expect((opts as any).dispatcher).toBeUndefined()',
     '    it("always attaches the shared TLS trust Agent when insecureTLS is false (MOAVI 국가용 ③)", async () => {\n      await fetchWithInsecureTLS("https://example.test", { insecureTLS: false })\n\n      const [, opts] = fetchMock.mock.calls[0]\n      expect(trustInfo((opts as any).dispatcher)).toBeTruthy()'),
], import_after='import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"\n', imp=N6_TI)
n6("src/lib/nutanix/client.test.ts", [
    ("    expect(agentOptions(opts.dispatcher).connect.rejectUnauthorized).toBe(false)\n    await opts.dispatcher.destroy()",
     "    expect(trustInfo(opts.dispatcher)).toBeTruthy() // MOAVI: 국가용 ③ 공용 TLS 확인 Agent"),
    ('  it("passes no dispatcher when the certificate is validated", async () => {\n    const opts = await (new NutanixClient(conn) as any).fetchOpts()\n    expect(opts.dispatcher).toBeUndefined()',
     '  it("uses the same shared TLS trust Agent when the certificate is CA-validated (MOAVI 국가용 ③)", async () => {\n    const opts = await (new NutanixClient(conn) as any).fetchOpts()\n    expect(trustInfo(opts.dispatcher)).toBeTruthy()'),
], import_after='import { Agent } from "undici"\n', imp=N6_TI)
n6("src/lib/hyperv/winrm.test.ts", [
    ("    expect(agentOptions(init.dispatcher).connect.rejectUnauthorized).toBe(false)\n    await init.dispatcher.destroy()",
     "    expect(trustInfo(init.dispatcher)).toBeTruthy() // MOAVI: 국가용 ③ 공용 TLS 확인 Agent"),
], import_after='import { Agent } from "undici"\n', imp=N6_TI)
n6("src/app/api/v1/hyperv/[id]/vms/[vmid]/route.test.ts", [
    ("    ['https://hv01.lab.local/', 'hv01.lab.local', false, true],",
     "    ['https://hv01.lab.local/', 'hv01.lab.local', true, true], // MOAVI: 국가용 ③ — 검증 설정이 있어도 HTTPS 그대로"),
])
# 등록·수정 때 서버 인증서 확인 (lib/moavi/peertls/gate.ts) — 신뢰 안 된 인증서면 409 TLS_UNTRUSTED, 등록 창이 지문을 보여 주고 확인받음
n6("src/app/api/v1/connections/route.ts", [
    ("    // Validate PVE credentials before saving + auto-detect Ceph\n",
     "    // MOAVI: 국가용 ③ — 저장 전에 서버 인증서 확인 (공인·등록 CA 아니면 관리자가 지문을 확인해 고정)\n"
     "    {\n"
     "      const tlsGate = await (await import(\"@/lib/moavi/peertls/gate\")).connectionTlsGate({\n"
     "        url: data.baseUrl || baseUrl, type, fingerprint: (rawBody as any)?.tlsFingerprint, label: name, insecure: !!insecureTLS,\n"
     "        en: (await import(\"@/lib/moavi/i18n\")).requestIsEnglish(req),\n"
     "      })\n"
     "      if (tlsGate) return tlsGate\n"
     "    }\n\n"
     "    // Validate PVE credentials before saving + auto-detect Ceph\n"),
    ("    // Notify orchestrator to reload connections immediately\n    if (type === 'pve') {\n      orchestratorFetch",
     "    // MOAVI: 국가용 ③ — 고정한 지문에 이 연결을 붙임 (연결 삭제 때 같이 지움)\n"
     "    await (await import(\"@/lib/moavi/peertls/gate\")).attachPinToConnection((created as any).baseUrl || baseUrl, type, created.id, created.name)\n\n"
     "    // Notify orchestrator to reload connections immediately\n    if (type === 'pve') {\n      orchestratorFetch"),
])
n6("src/app/api/v1/connections/[id]/route.ts", [
    ("    if (data.baseUrl !== undefined || data.apiTokenEnc !== undefined || data.insecureTLS !== undefined) {\n      const existing = await prisma.connection.findUnique({",
     "    // MOAVI: 국가용 ③ — 주소를 저장할 때 서버 인증서 확인 (등록과 같은 관문)\n"
     "    if (data.baseUrl !== undefined || data.insecureTLS === true) {\n"
     "      const cur = await prisma.connection.findUnique({ where: { id }, select: { type: true, name: true, baseUrl: true, insecureTLS: true } })\n"
     "      const tlsGate = await (await import(\"@/lib/moavi/peertls/gate\")).connectionTlsGate({\n"
     "        url: data.baseUrl ?? cur?.baseUrl, type: cur?.type, fingerprint: (rawBody as any)?.tlsFingerprint, connectionId: id, label: data.name ?? cur?.name ?? null,\n"
     "        insecure: !!(data.insecureTLS ?? cur?.insecureTLS),\n"
     "        en: (await import(\"@/lib/moavi/i18n\")).requestIsEnglish(req),\n"
     "      })\n"
     "      if (tlsGate) return tlsGate\n"
     "    }\n\n"
     "    if (data.baseUrl !== undefined || data.apiTokenEnc !== undefined || data.insecureTLS !== undefined) {\n      const existing = await prisma.connection.findUnique({"),
    ("    // Invalidate caches after deletion\n",
     "    // MOAVI: 국가용 ③ — 이 연결의 고정 서버 인증서도 지움 (다시 등록하면 다시 확인)\n"
     "    await (async () => { const g = await import(\"@/lib/moavi/peertls/gate\"); await (await import(\"@/lib/moavi/peertls/trust\")).forgetConnection(id, await g.sessionEmail() || \"unknown\") })().catch(() => {})\n\n"
     "    // Invalidate caches after deletion\n"),
])
# 등록 창: 'TLS 인증서 오류 무시' 스위치는 그대로(켜면 자동 고정 + 확인 필요), 끈 채로 신뢰 안 된 인증서면 409 TLS_UNTRUSTED → 인증서 확인 상자
n6("src/components/settings/ConnectionDialog.tsx", [
    ("  const [error, setError] = useState<string | null>(null)\n",
     "  const [error, setError] = useState<string | null>(null)\n  const [tlsPrompt, setTlsPrompt] = useState<TlsPrompt | null>(null) // MOAVI: 국가용 ③ 서버 인증서 확인\n"),
    ("  const handleSave = async () => {\n",
     "  const handleSave = async (trustFp?: unknown) => { // MOAVI: 국가용 ③ trustFp = 관리자가 확인한 서버 인증서 지문\n"),
    ("    try {\n      await onSave(finalForm)\n      onClose()\n    } catch (e: any) {\n      setError(e.message || 'Error saving connection')\n    } finally {",
     "    try {\n      await onSave(typeof trustFp === 'string' ? ({ ...finalForm, tlsFingerprint: trustFp } as any) : finalForm) // MOAVI: 국가용 ③\n      setTlsPrompt(null)\n      onClose()\n    } catch (e: any) {\n      if (e?.body?.code === 'TLS_UNTRUSTED' && e.body.tls) { setTlsPrompt(e.body.tls); setError(null) } // MOAVI: 국가용 ③\n      else setError(e.message || 'Error saving connection')\n    } finally {"),
    ("            {error}\n          </Alert>\n        )}\n",
     "            {error}\n          </Alert>\n        )}\n        {tlsPrompt && <TlsTrustPrompt tls={tlsPrompt} busy={saving} onTrust={() => handleSave(tlsPrompt.fingerprint)} onCancel={() => setTlsPrompt(null)} />}{/* MOAVI: 국가용 ③ */}\n"),
], import_after="import CopyRateLimitField from '@/components/migration/CopyRateLimitField'\n",
   imp="import TlsTrustPrompt, { type TlsPrompt } from '@/components/moavi/TlsTrustPrompt' // MOAVI: 국가용 ③\n")
n6("src/app/(dashboard)/settings/page.jsx", [
    ("      ...(!editingConn?.id && formData.ownerTenantId && { ownerTenantId: formData.ownerTenantId }),\n",
     "      ...(!editingConn?.id && formData.ownerTenantId && { ownerTenantId: formData.ownerTenantId }),\n      ...(formData.tlsFingerprint && { tlsFingerprint: formData.tlsFingerprint }), // MOAVI: 국가용 ③ 등록 창에서 확인한 서버 인증서 지문\n"),
])
# 다른 곳(PVE 저장소 설정·원격 이관·PBS 원격)에 넘기는 지문은 확인된 연결(CA·고정 지문)에서만 읽음
n6("src/app/api/v1/connections/route.ts", [
    ("        data.fingerprint = await captureFingerprint(baseUrl)\n",
     "        data.fingerprint = await (await import('@/lib/moavi/peertls/trust')).verifiedFingerprint(parseHostPort(baseUrl)) // MOAVI: 국가용 ③ 확인된 연결에서만 지문\n        void captureFingerprint\n"),
    ('import { captureFingerprint } from "@/lib/proxmox/pbsFingerprint"\n',
     'import { captureFingerprint, parseHostPort } from "@/lib/proxmox/pbsFingerprint" // MOAVI: 국가용 ③\n'),
])
n6("src/app/api/v1/admin/pbs-connections/[id]/fingerprint/route.ts", [
    ("    const fingerprint = await captureFingerprint(conn.baseUrl)\n",
     "    const fingerprint = await (await import('@/lib/moavi/peertls/trust')).verifiedFingerprint({ ...parseHostPort(conn.baseUrl), connectionId: id }) // MOAVI: 국가용 ③ 확인된 연결에서만 지문\n    void captureFingerprint\n"),
    ("import { captureFingerprint } from '@/lib/proxmox/pbsFingerprint'\n",
     "import { captureFingerprint, parseHostPort } from '@/lib/proxmox/pbsFingerprint' // MOAVI: 국가용 ③\n"),
])
n6("src/app/api/v1/pbs/[id]/remote-link/route.ts", [
    ("      fingerprint = row?.fingerprint || await captureFingerprint(source.baseUrl)\n",
     "      fingerprint = row?.fingerprint || await (await import('@/lib/moavi/peertls/trust')).verifiedFingerprint({ ...parseHostPort(source.baseUrl), connectionId: sourceId }) // MOAVI: 국가용 ③ 확인된 연결에서만 지문\n      void captureFingerprint\n"),
    ('import { captureFingerprint } from "@/lib/proxmox/pbsFingerprint"\n',
     'import { captureFingerprint, parseHostPort } from "@/lib/proxmox/pbsFingerprint" // MOAVI: 국가용 ③\n'),
])
n6("src/lib/migration/remoteMigrateEndpoint.ts", [
    ("  const capturedFingerprint = await captureTlsFingerprint(targetHost, Number.parseInt(targetPort, 10))\n",
     "  // MOAVI: 국가용 ③ — 확인된 연결(CA·고정 지문·클러스터가 알려 준 지문)에서만 읽음, 신뢰 안 되면 '' (API 지문만 씀)\n"
     "  const capturedFingerprint = await (await import(\"@/lib/moavi/peertls/trust\")).verifiedFingerprint({ host: targetHost, port: Number.parseInt(targetPort, 10), connectionId: targetConn.id }).catch(() => '')\n"
     "  void captureTlsFingerprint\n"),
])
# 노드에서 도는 curl·VDDK: MOAVI 가 확인한 인증서의 공개키·SHA-1 을 넘겨 고정 (lib/moavi/peertls/vmware.ts)
n6("src/lib/migration/nfc-export.ts", [
    ("  probeScriptPath: string | null\n  tracker: NfcProgressTracker\n",
     "  probeScriptPath: string | null\n  /** MOAVI: 국가용 ③ — vCenter 가 알려 주는 ESXi 호스트 지문으로 lease 주소의 인증서를 확인 */\n  sourceVmId?: string\n  tracker: NfcProgressTracker\n"),
    ("          probeScriptPath,\n          tracker,\n",
     "          probeScriptPath,\n          sourceVmId: p.sourceVmId, // MOAVI: 국가용 ③\n          tracker,\n"),
    ("  const cookieEsc = curlConfigQuoted(`Cookie: ${session.cookie || \"\"}`)\n",
     "  const cookieEsc = curlConfigQuoted(`Cookie: ${session.cookie || \"\"}`)\n"
     "  // MOAVI: 국가용 ③ — 쿠키를 보내기 전에 lease 주소의 인증서를 MOAVI 가 확인하고, 노드의 curl 은 그 공개키에만 붙게 함\n"
     "  const tlsLines = await (await import(\"@/lib/moavi/peertls/vmware\")).curlTrustLines(device.url, { session, vmMor: d.sourceVmId })\n"),
    ("    session.insecureTLS ? \"insecure\" : \"\",\n  ].filter(Boolean).join(\"\\n\")",
     "    ...tlsLines, // MOAVI: 국가용 ③ (검증 끄기 대신 공개키 고정)\n  ].filter(Boolean).join(\"\\n\")"),
])
n6("src/lib/migration/warm/warm-pipeline.ts", [
    ("    const thumbprint = parseThumbprintProbe(tp.output, copy.server, config.targetNode)\n",
     "    const thumbprint = parseThumbprintProbe(tp.output, copy.server, config.targetNode)\n"
     "    // MOAVI: 국가용 ③ — 노드가 읽은 지문이 MOAVI 가 확인한 인증서(vCenter 가 알려 준 호스트 지문·고정 지문·CA)와 같아야 복사\n"
     "    await (await import(\"@/lib/moavi/peertls/vmware\")).assertVddkThumbprint({ host: copy.server, thumbprint, connectionId: config.sourceConnectionId, session: soapSession, vmMor: config.sourceVmId })\n"),
])
n6("src/lib/migration/v2v-pipeline.ts", [
    ("        const insecureFlag = insecureTLS ? \"-k\" : \"\"\n",
     "        // MOAVI: 국가용 ③ — 노드의 curl 은 MOAVI 가 확인한 Prism 인증서 공개키에만 붙음 (검증 끄기 없음)\n"
     "        const tlsLines = await (await import(\"@/lib/moavi/peertls/vmware\")).curlTrustLines(downloadUrl, { connectionId: config.sourceConnectionId, defaultPort: 9440 })\n"
     "        void insecureTLS\n"),
    ("\\nsilent\\n${insecureTLS ? \"insecure\" : \"\"}`\n",
     "\\nsilent\\n${tlsLines.join(\"\\n\")}` // MOAVI: 국가용 ③\n"),
])
# 콘솔·셸 중계(ws-proxy): 세션을 만들 때 대상 서버 인증서를 확인해 지문을 세션에 넣고, ws-proxy 는 그 지문에만 붙음 (확인 뒤에만 티켓을 보냄)
N6_CFP = "(await import('@/lib/moavi/peertls/trust'))"
n6("src/app/api/v1/connections/[id]/nodes/[node]/terminal/route.ts", [
    ("  upid: string\n  expiresAt: number\n",
     "  upid: string\n  /** MOAVI: 국가용 ③ — 확인한 서버 인증서 지문 (ws-proxy 가 이 지문에만 붙음) */\n  tlsFingerprint?: string | null\n  expiresAt: number\n"),
    ("      upid: termproxy.upid,\n      expiresAt,\n",
     "      upid: termproxy.upid,\n      tlsFingerprint: await " + N6_CFP + ".consoleFingerprint(host, pvePort, id), // MOAVI: 국가용 ③\n      expiresAt,\n"),
])
n6("src/app/api/v1/connections/[id]/guests/[type]/[node]/[vmid]/console/route.ts", [
    ("    port: data.port,\n    ticket: data.ticket,\n    expiresAt,\n",
     "    port: data.port,\n    ticket: data.ticket,\n    tlsFingerprint: await " + N6_CFP + ".consoleFingerprintOfUrl(responseBaseUrl, 8006, id), // MOAVI: 국가용 ③\n    expiresAt,\n"),
])
n6("src/app/api/internal/shell/consume/route.ts", [
    ("    upid: s.upid,\n  })",
     "    upid: s.upid,\n    tlsFingerprint: (s as any).tlsFingerprint ?? null, // MOAVI: 국가용 ③\n  })"),
])
n6("src/app/api/internal/console/consume/route.ts", [
    ("    type: s.type,\n    vmid: s.vmid,\n  })",
     "    type: s.type,\n    vmid: s.vmid,\n    tlsFingerprint: (s as any).tlsFingerprint ?? null, // MOAVI: 국가용 ③\n  })"),
])
n6("ws-proxy.js", [
    ("const tls = require('node:tls')\n",
     "const tls = require('node:tls')\n"
     "const https = require('node:https')\n"
     "// MOAVI: 국가용 ③ — Next 가 확인한 서버 인증서 지문(SHA-256, 또는 vCenter 티켓의 SHA-1)에만 붙는 Agent.\n"
     "//  TLS 연결을 맺고 지문이 맞을 때만 소켓을 넘김 → 지문이 다르면 티켓·토큰이 담긴 요청을 보내지 않음\n"
     "function moaviPinnedAgent(fp) {\n"
     "  const want = String(fp || '').replace(/[^0-9a-fA-F]/g, '').toUpperCase()\n"
     "  if (!want) return null\n"
     "  const agent = new https.Agent({ keepAlive: false })\n"
     "  agent.createConnection = (options, cb) => {\n"
     "    let done = false\n"
     "    const finish = (err, sock) => { if (!done) { done = true; cb(err, sock) } }\n"
     "    const s = tls.connect({ ...options, rejectUnauthorized: false })\n"
     "    s.once('secureConnect', () => {\n"
     "      const c = s.getPeerCertificate()\n"
     "      const got = String((want.length > 40 ? c && c.fingerprint256 : c && c.fingerprint) || '').replace(/[^0-9a-fA-F]/g, '').toUpperCase()\n"
     "      if (got && got === want) return finish(null, s)\n"
     "      const e = new Error(`server certificate does not match the confirmed fingerprint (${options.host})`)\n"
     "      s.destroy(e)\n"
     "      finish(e)\n"
     "    })\n"
     "    s.once('error', (e) => finish(e))\n"
     "  }\n"
     "  return agent\n"
     "}\n"),
    ("    // Mirror the connection's insecureTLS flag instead of accepting\n    // every certificate unconditionally. Default missing/undefined to\n    // the legacy permissive behaviour so an in-flight rolling deploy\n    // where an old session predates the field does not lock anyone out.\n    const rejectUnauthorized = insecure === false\n",
     "    // MOAVI: 국가용 ③ — Next 가 확인한 지문(tlsFingerprint)에 고정, 없으면 일반 CA 확인 (검증 끄기 없음)\n    void insecure\n    const rejectUnauthorized = true\n    const pinAgent = moaviPinnedAgent(session.tlsFingerprint)\n"),
    ("      // Mirror the connection's insecureTLS flag rather than blanket-\n      // accepting every cert. False means strict TLS verification.\n      // Default to permissive on missing field to survive rolling\n      // deploys where the consume route predates the change.\n      const rejectUnauthorized = insecure === false\n",
     "      // MOAVI: 국가용 ③ (VM 콘솔) — Next 가 확인한 지문(tlsFingerprint)에 고정, 없으면 일반 CA 확인 (검증 끄기 없음)\n      void insecure\n      const rejectUnauthorized = true\n      const pinAgent = moaviPinnedAgent(session.tlsFingerprint)\n"),
    ("      const pveWs = new WebSocket(pveWsUrl, ['binary'], {\n        rejectUnauthorized,\n        headers: wsHeaders\n      })",
     "      const pveWs = new WebSocket(pveWsUrl, ['binary'], {\n        ...(pinAgent ? { agent: pinAgent } : { rejectUnauthorized }), // MOAVI: 국가용 ③\n        headers: wsHeaders\n      })"),
    ("      const verifyTls = insecure !== true\n",
     "      const verifyTls = true // MOAVI: 국가용 ③ — PVE 가 준 CA·host-subject 로 항상 확인\n      void insecure\n"),
    ("  const pinned = Boolean(normalizeThumbprint(thumbprint))\n  const rejectUnauthorized = pinned ? false : insecure === false\n",
     "  // MOAVI: 국가용 ③ — 티켓의 지문(vCenter 가 알려 줌)이나 Next 가 확인한 지문에 고정, 확인이 끝난 뒤에만 티켓 주소로 요청\n"
     "  const pinFp = normalizeThumbprint(thumbprint) || normalizeThumbprint(session.tlsFingerprint)\n"
     "  const pinned = false\n  const rejectUnauthorized = true\n  void insecure\n"),
    ("  const esx = new WebSocket(wsUrl, ['binary'], {\n    rejectUnauthorized,\n",
     "  const esx = new WebSocket(wsUrl, ['binary'], {\n    ...(pinFp ? { agent: moaviPinnedAgent(pinFp) } : { rejectUnauthorized }), // MOAVI: 국가용 ③\n"),
])
n6("ws-proxy.js", [  # 같은 글이 셸·VM 콘솔 두 곳 — 남은 VM 콘솔 쪽
    ("      const pveWs = new WebSocket(pveWsUrl, ['binary'], {\n        rejectUnauthorized,\n        headers: wsHeaders\n      })",
     "      const pveWs = new WebSocket(pveWsUrl, ['binary'], {\n        ...(pinAgent ? { agent: pinAgent } : { rejectUnauthorized }), // MOAVI: 국가용 ③ (VM 콘솔 연결)\n        headers: wsHeaders\n      })"),
])
n6("server/console-proxy.mjs", [
    ("    rejectUnauthorized: conn.insecureDev ? false : true,\n",
     "    rejectUnauthorized: true, // MOAVI: 국가용 ③ — 검증 끄기 없음\n"),
])
# 시험: 가짜 주소를 쓰는 이관·원격 시험은 인증서 확인 모듈을 가짜로
N6_VMW_MOCK = ('vi.mock("@/lib/moavi/peertls/vmware", () => ({ // MOAVI: 국가용 ③ 시험용 — 인증서 확인은 lib/moavi/peertls 시험에서\n'
               '  curlTrustLines: async () => ["insecure", \'pinnedpubkey = "sha256//TEST"\'],\n'
               '  assertVddkThumbprint: async () => {},\n'
               '}))\n')
n6("src/lib/migration/nfc-export.test.ts", [],
   import_after='import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"\n', imp=N6_VMW_MOCK)
n6("src/lib/migration/warm/warm-pipeline.disks.test.ts", [],
   import_after='import { describe, it, expect, vi, beforeEach } from "vitest"\n', imp=N6_VMW_MOCK)
n6("src/app/api/v1/connections/[id]/guests/[type]/[node]/[vmid]/remote-migrate/remoteMigrateScope.test.ts", [],
   import_after='import { beforeEach, describe, expect, it, vi } from "vitest"\n',
   imp='vi.mock("@/lib/moavi/peertls/trust", () => ({ // MOAVI: 국가용 ③ 시험용 — 확인된 연결로 읽은 지문 = 가짜 tls 가 내미는 지문\n'
       '  verifiedFingerprint: async () => { if (!tlsState.fingerprint) throw new Error("no cert"); return tlsState.fingerprint },\n'
       '}))\n')
n6("src/app/api/v1/pbs/[id]/remote-link/route.test.ts", [
    ("vi.mock('@/lib/proxmox/pbsFingerprint', () => ({ captureFingerprint: captureMock }))\n",
     "vi.mock('@/lib/proxmox/pbsFingerprint', () => ({ captureFingerprint: captureMock, parseHostPort: () => ({ host: 'pbs', port: 8007 }) }))\n"
     "vi.mock('@/lib/moavi/peertls/trust', () => ({ verifiedFingerprint: () => captureMock() })) // MOAVI: 국가용 ③ 시험용\n"),
])
# 국가용 ③ — 평문으로 보내던 곳은 막지 않음 (설정·화면은 그대로, 안에서만 강화 — 사용자 결정 2026-12-15)
#  syslog: TLS 이고 '인증서 확인'을 끈 대상은 연결 직후 자동 고정 확인(lib/moavi/peertls/syslogTrust), UDP·TCP 는 보내고 경고만
n6("src/lib/syslog/transport.ts", [
    ("  send(message: string): void {\n    if (this.closed) return\n",
     "  send(message: string): void {\n    if (this.closed) return\n"
     "    syslogNoteTransport(this.dest) // MOAVI: 국가용 ③ 평문이면 알림 종에 경고만\n"),
    ("    socket.once(this.dest.transport === 'tls' ? 'secureConnect' : 'connect', onReady)\n",
     "    socket.once(this.dest.transport === 'tls' ? 'secureConnect' : 'connect', () => { // MOAVI: 국가용 ③ 확인을 끈 TLS 는 자동 고정 확인 뒤에 보냄\n"
     "      if (this.dest.transport !== 'tls') return onReady()\n"
     "      syslogPeerReady(this.dest, socket as tls.TLSSocket).then(onReady, err => socket.destroy(err))\n"
     "    })\n"),
    ("    socket.once(dest.transport === 'tls' ? 'secureConnect' : 'connect', () => {\n",
     "    socket.once(dest.transport === 'tls' ? 'secureConnect' : 'connect', async () => {\n"
     "      try { if (dest.transport === 'tls') await syslogPeerReady(dest, socket as tls.TLSSocket) } catch (err) { finish({ ok: false, error: errorText(err) }); cleanup(); return } // MOAVI: 국가용 ③ 전송 시험도 같은 확인\n"),
], import_after="import { emptySyslogStatus, type SyslogDestination, type SyslogDestinationStatus } from './types'\n",
   imp="import { syslogNoteTransport, syslogPeerReady, syslogRefusal } from '@/lib/moavi/peertls/syslogTrust' // MOAVI: 국가용 ③\n")
# 시험: 전송 계층 시험은 DB 없이 — 경고 기록·확인 모듈은 흉내
N6_SYSLOG_MOCK = "vi.mock('@/lib/moavi/peertls/syslogTrust', () => ({ syslogNoteTransport: () => {}, syslogPeerReady: async () => {}, syslogRefusal: () => null })) // MOAVI: 국가용 ③ 시험용\n"
n6("src/lib/syslog/transport.test.ts", [("import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'\n",
    "import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'\n" + N6_SYSLOG_MOCK)])
n6("src/lib/syslog/forwarder.test.ts", [("import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'\n",
    "import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'\n" + N6_SYSLOG_MOCK)])
# AI: 다른 서버의 http 주소는 동작 유지 + 경고 (같은 서버 안 localhost 는 경고 없음)
n6("src/lib/ai/url-guard.ts", [
    ("    throw new Error('Only http and https URLs are allowed')\n  }\n",
     "    throw new Error('Only http and https URLs are allowed')\n  }\n"
     "  if (parsed.protocol === 'http:' && !/^(localhost|127\\.|\\[::1\\])/i.test(parsed.host)) { // MOAVI: 국가용 ③ 다른 서버의 http AI 는 경고만\n"
     "    void import('@/lib/moavi/peertls/trust').then(m => m.notePlaintext('ai', parsed.host, null)).catch(() => {})\n"
     "  }\n"),
])
# 감사 로그 이름 (서버 인증서·CA)
MOAVI_AUDIT_ACTIONS_6 = [
    ("tls_peer_rejected", "moaviTlsPeerRejected", "신뢰할 수 없는 서버 인증서 연결 거부", "Untrusted server certificate refused"),
    ("tls_pin_auto", "moaviTlsPinAuto", "서버 인증서 자동 고정 (확인 필요)", "Server certificate pinned automatically"),
    ("tls_pin_confirm", "moaviTlsPinConfirm", "서버 인증서 지문 확인·고정", "Server certificate fingerprint confirmed"),
    ("tls_pin_remove", "moaviTlsPinRemove", "서버 인증서 고정 지움", "Server certificate pin removed"),
    ("tls_ca_add", "moaviTlsCaAdd", "기관 CA 인증서 등록", "CA certificate registered"),
    ("tls_ca_remove", "moaviTlsCaRemove", "기관 CA 인증서 지움", "CA certificate removed"),
]
patch(FE / "src/app/(dashboard)/security/audit/page.jsx", [
    (r"(  // MOAVI: 국가용 보안 사건\n)",
     r"\1" + "".join(f"  {a}: 'audit.actions.{k}',\n" for a, k, _, _ in MOAVI_AUDIT_ACTIONS_6),
     "audit.actions.moaviTlsPeerRejected"),
])
for lang, idx in (("ko.json", 2), ("en.json", 3)):
    patch(FE / "src/messages" / lang, [
        (r'(\n(\s*)"moaviAuditWriteRetry": "[^"]*",\n)',
         r"\1" + "".join(f'\\2"{row[1]}": "{row[idx]}",\n' for row in MOAVI_AUDIT_ACTIONS_6),
         '"moaviTlsPeerRejected"'),
    ])
# ==== MOAVI-NATIONAL-6-END ====
# ==== MOAVI-PC161 ====
# ProxCenter 1.6.1 의 이관 수정 중 1.1 에도 넣는 것 (사용자 결정 2026-12-28 "1.1 은 4건만")
#  ① 여러 소켓 VM 의 vCPU: Proxmox 는 cores×sockets 라 cores 에 소켓당 코어 수 (전체 vCPU 를 넣으면 소켓 수만큼 곱해짐)
n6("src/lib/migration/v2v-pipeline.ts", [
    ("        const realCpu = sourceVmwareConfig.numCPU || vmConfig.cores\n",
     "        const realCpu = sourceVmwareConfig.numCoresPerSocket || sourceVmwareConfig.numCPU || vmConfig.cores // MOAVI: 1.6.1 소켓당 코어 수 (cores×sockets = 원본 vCPU)\n"),
])
#  ② 디스크 복사·virt-v2v 시간 제한을 디스크 크기에 맞춤 (최소 4·8시간, 20 MB/s 로 다 쓸 시간까지) — lib/migration/disk-copy-timeout.ts (overlay)
n6("src/lib/migration/pipeline.ts", [
    ("        `qemu-img convert -f raw -O ${importFormat} \"${tmpFile}.vmdk\" \"${tmpFile}.${importFormat}\" 2>&1 && echo CONVERT_OK`,\n        14400000\n",
     "        `qemu-img convert -f raw -O ${importFormat} \"${tmpFile}.vmdk\" \"${tmpFile}.${importFormat}\" 2>&1 && echo CONVERT_OK`,\n"
     "        (await import(\"./disk-copy-timeout\")).diskCopyTimeoutMs(vmConfig.disks[i].capacityBytes), // MOAVI: 1.6.1 크기에 맞춘 시간 제한\n"),
])
n6("src/lib/migration/xcpng-pipeline.ts", [
    ("        `qemu-img convert -f vpc -O raw ${shellEscape(`${tmpFile}.vhd`)} ${shellEscape(devicePath)} 2>&1 && echo CONVERT_OK`,\n        14400000\n",
     "        `qemu-img convert -f vpc -O raw ${shellEscape(`${tmpFile}.vhd`)} ${shellEscape(devicePath)} 2>&1 && echo CONVERT_OK`,\n"
     "        (await import(\"./disk-copy-timeout\")).diskCopyTimeoutMs(vmConfig.disks[i].sizeBytes), // MOAVI: 1.6.1 크기에 맞춘 시간 제한 (블록 장치)\n"),
    ("        `qemu-img convert -f vpc -O ${importFormat} ${shellEscape(`${tmpFile}.vhd`)} ${shellEscape(`${tmpFile}.${importFormat}`)} 2>&1 && echo CONVERT_OK`,\n        14400000\n",
     "        `qemu-img convert -f vpc -O ${importFormat} ${shellEscape(`${tmpFile}.vhd`)} ${shellEscape(`${tmpFile}.${importFormat}`)} 2>&1 && echo CONVERT_OK`,\n"
     "        (await import(\"./disk-copy-timeout\")).diskCopyTimeoutMs(vmConfig.disks[i].sizeBytes), // MOAVI: 1.6.1 크기에 맞춘 시간 제한 (파일)\n"),
])
n6("src/lib/migration/v2v-pipeline.ts", [
    ("  const globalTimeoutMs = Number.parseInt(process.env.V2V_GLOBAL_TIMEOUT_MS || \"\", 10) || 8 * 60 * 60 * 1000\n",
     "  // MOAVI: 1.6.1 virt-v2v 전체 시간 제한도 VM 크기에 맞춤 (NFC 내려받기가 작업에 적어 둔 총 용량, 모르면 8시간)\n"
     "  const jobBytes = Number((await getPrismaForJob(jobId).migrationJob.findUnique({ where: { id: jobId }, select: { totalBytes: true } }).catch(() => null))?.totalBytes ?? 0)\n"
     "  const globalTimeoutMs = Number.parseInt(process.env.V2V_GLOBAL_TIMEOUT_MS || \"\", 10) || (await import(\"./disk-copy-timeout\")).conversionTimeoutMs(jobBytes)\n"),
    ("        const FOUR_HOURS_MS = 14_400_000\n",
     "        const FOUR_HOURS_MS = (await import(\"./disk-copy-timeout\")).diskCopyTimeoutMs(sizeBytes) // MOAVI: 1.6.1 크기에 맞춘 시간 제한 (이름만 옛것)\n"),
])
#  ③ 웜 이관: 원본을 끄기 전에 대상 노드 임시 공간 확인 — lib/migration/warm/conversion-space.ts·cutover-space.ts (overlay)
#     PVE 9 의 /tmp 는 메모리라, 원본을 끈 뒤 변환이 공간 부족으로 멈추면 VirtIO 드라이버·Windows 고정 IP 를 잃음.
#     작업 폴더는 디스크(/var/tmp)로, 모자라면 원본은 켠 채 복제를 이어 감 (복제 보호·DR 은 제외)
n6("src/lib/migration/warm/job-control.ts", [
    ("export function requestWarmCutover(jobId: string) { cutoverRequests.add(jobId) }\n",
     "export function requestWarmCutover(jobId: string) { cutoverRequests.add(jobId) }\n"
     "/** MOAVI: 1.6.1 공간이 모자라 시작하지 않은 전환 요청을 거둠 (기록의 신호도 지워 감시가 다시 켜지 않게) */\n"
     "export async function withdrawWarmCutover(jobId: string, prisma: any) { cutoverRequests.delete(jobId); await prisma.migrationJob.updateMany({ where: { id: jobId }, data: { cutoverRequestedAt: null } }).catch(() => {}) }\n"),
])
n6("src/lib/migration/warm/guest-conversion.ts", [
    ("export function conversionDir(jobId: string): string {\n  return `/tmp/",
     "export function conversionDir(jobId: string): string {\n  // MOAVI: 1.6.1 디스크(/var/tmp)에 — PVE 9 의 /tmp 는 메모리라 오버레이가 차면 원본을 끈 뒤 변환이 멈춤\n  return `/var/tmp/"),
    ("    if (unsupported) return { converted: false, reason: unsupportedWindowsReason(unsupported, virtV2v.version) }\n    viaNbd = canKeepTrimsOut(pf.output || \"\")\n",
     "    if (unsupported) return { converted: false, reason: unsupportedWindowsReason(unsupported, virtV2v.version) }\n"
     "    { // MOAVI: 1.6.1 전환 직전에 확인했어도 그 사이 찼을 수 있음 — 반쯤 하다 멈출 일은 시작하지 않음\n"
     "      const cs = await import(\"./conversion-space\")\n"
     "      const space = await cs.probeConversionSpace(a.connectionId, a.nodeIp, { overlays: !mode.overlayPaths })\n"
     "      if (space && !space.ok) return { converted: false, reason: cs.describeSpaceShortage(space) }\n"
     "    }\n"
     "    viaNbd = canKeepTrimsOut(pf.output || \"\")\n"),
])
n6("src/lib/migration/warm/warm-pipeline.ts", [
    ("      return typeof latest.convertGuest === \"boolean\" ? latest.convertGuest : config.convertGuest !== false\n    }\n",
     "      return typeof latest.convertGuest === \"boolean\" ? latest.convertGuest : config.convertGuest !== false\n    }\n"
     "    // MOAVI: 1.6.1 원본을 끄기 전 대상 노드 임시 공간 확인 (lib/migration/warm/cutover-space)\n"
     "    const cutoverSpace = (await import(\"./cutover-space\")).createCutoverSpaceGate({\n"
     "      jobId, connectionId: config.targetConnectionId, nodeIp, wantsConversion,\n"
     "      syncIntervalSec: config.syncIntervalSec, sourceConnectionId: config.sourceConnectionId,\n"
     "    })\n"),
    ("    if (useCbt) {\n      let throughput: number\n",
     "    if (useCbt) {\n      if (!replica && !resume) await cutoverSpace.warnBeforeCopy() // MOAVI: 1.6.1 복사 시작 때 미리 경고\n      let throughput: number\n"),
    ("      while (!operatorCutover) {\n",
     "      for (;;) { // MOAVI: 1.6.1 전환 전 공간 확인에서 막히면 복제 패스로 돌아감\n      while (!operatorCutover) {\n"),
    ("        pass++\n      }\n\n      // MOAVI: 복제의",
     "        pass++\n      }\n"
     "      // MOAVI: 1.6.1 원본을 끄기 전 마지막 확인 — 모자라면 원본은 켠 채 복제를 이어 감 (복제 보호·DR 은 그대로)\n"
     "      if (replica || await cutoverSpace.mayCutOver(operatorCutover ? \"operator\" : \"engine\")) break\n"
     "      operatorCutover = false\n"
     "      pass++\n"
     "      }\n\n      // MOAVI: 복제의"),
    ("      staticIps = await readWindowsStaticIps()\n      await cleanShutdownAndConfirm(jobId, powerOffOps,\n        \"Checksum fallback",
     "      { // MOAVI: 1.6.1 이 경로는 원본을 먼저 끄므로, 노드 공간이 모자라면 여기서 끝냄 (아직 복사 전)\n"
     "        const short = replica ? null : await cutoverSpace.shortage()\n"
     "        if (short) throw new Error(`${short}. The source VM was not stopped: free up space there and start the migration again, or migrate without the guest conversion`)\n"
     "      }\n"
     "      staticIps = await readWindowsStaticIps()\n      await cleanShutdownAndConfirm(jobId, powerOffOps,\n        \"Checksum fallback"),
])
#  ④ IP 관리(vDC IPAM): 사용자가 준 고정 IP 를 그대로 예약 — 예전엔 Proxmox 에는 그 IP, IPAM 에는 첫 빈 주소가 적혀
#     실제 쓰는 IP 가 비어 있는 것으로 남아 다음 VM 에 다시 배정됨 (IP 충돌). 쓸 수 없는 주소면 만들기 전에 거절
n6("src/lib/vdc/ipam.ts", [
    ("    throw new IpamHintUnavailableError(hint)\n  }\n  return insertAllocation(input, hint, hintInt)\n}\n",
     "    throw new IpamHintUnavailableError(hint)\n  }\n"
     "  try { // MOAVI: 1.6.1 다른 MAC 이 이미 가진 주소는 원시 UNIQUE 오류 대신 hint 오류로\n"
     "    return await insertAllocation(input, hint, hintInt)\n"
     "  } catch (err: any) {\n    if (err?.code === 'P2002') throw new IpamHintUnavailableError(hint)\n    throw err\n  }\n}\n"),
])
n6("src/app/api/v1/templates/deploy/route.ts", [
    ("import { allocateIp, allocateIpTracked, releaseIp, IpamExhaustedError } from \"@/lib/vdc/ipam\"\n",
     "import { allocateIp, allocateIpTracked, releaseIp, IpamExhaustedError, IpamHintUnavailableError } from \"@/lib/vdc/ipam\" // MOAVI: 1.6.1 고정 IP 예약\n"),
    ("        const subnet = await resolveSubnetForBridge(body.connectionId, hw.networkBridge)\n        if (subnet) {\n",
     "        const subnet = await resolveSubnetForBridge(body.connectionId, hw.networkBridge)\n        if (subnet) {\n"
     "          // MOAVI: 1.6.1 cloud-init 으로 준 고정 IP 가 손님이 실제로 쓰는 주소 — 첫 빈 주소가 아니라 그것을 예약\n"
     "          const callerIpconfig0 = (body.cloudInit?.ipconfig0 || '').trim()\n"
     "          const callerStaticIp = callerIpconfig0 && callerIpconfig0 !== 'ip=dhcp'\n"
     "            ? (await import(\"@/lib/vdc/ipamScan\")).parseIpconfigLine(callerIpconfig0).ip\n"
     "            : null\n"),
    ("              hostname: body.vmName || `vm-${body.vmid}`,\n              externalIps,\n            })\n",
     "              hostname: body.vmName || `vm-${body.vmid}`,\n              externalIps,\n"
     "              ...(callerStaticIp ? { hint: callerStaticIp } : {}), // MOAVI: 1.6.1\n            })\n"),
    ("            const msg = err instanceof IpamExhaustedError\n              ? `Subnet ${subnet.cidr} is full — no free IP available`\n              : `IPAM allocation failed: ${err?.message ?? String(err)}`\n",
     "            let msg = `IPAM allocation failed: ${err?.message ?? String(err)}`\n"
     "            if (err instanceof IpamExhaustedError) msg = `Subnet ${subnet.cidr} is full — no free IP available`\n"
     "            if (err instanceof IpamHintUnavailableError) { // MOAVI: 1.6.1\n"
     "              msg = `IP ${err.hint} passed in cloud-init ipconfig0 cannot be reserved in subnet ${subnet.cidr}: outside the subnet, the gateway, or already in use`\n"
     "            }\n"),
])
n6("src/app/api/v1/connections/[id]/guests/[type]/[node]/route.ts", [
    ("import { allocateIpTracked, releaseIp, IpamExhaustedError } from \"@/lib/vdc/ipam\"\n",
     "import { allocateIpTracked, releaseIp, IpamExhaustedError, IpamHintUnavailableError } from \"@/lib/vdc/ipam\" // MOAVI: 1.6.1 고정 IP 예약\n"
     "import { parseIpconfigLine, scanUsedIpsForSubnet, scannedToIntSet } from \"@/lib/vdc/ipamScan\"\n"),
    ("        if (typeof body[ipconfigKey] === 'string' && body[ipconfigKey].trim()) {\n          // User-provided ipconfigN — respect their choice (manual IP, dhcp, …).\n          continue\n        }\n",
     "        // MOAVI: 1.6.1 사용자가 준 ipconfigN 은 그대로 두되, 그 고정 IPv4 는 IPAM 에도 예약 (DHCP·주소 없음은 예약 안 함)\n"
     "        const callerIpconfig = typeof body[ipconfigKey] === 'string' ? body[ipconfigKey].trim() : ''\n"
     "        const callerStaticIp = callerIpconfig ? parseIpconfigLine(callerIpconfig).ip : null\n"
     "        if (callerIpconfig && !callerStaticIp) continue\n"),
    ("          const vmidNum = body.vmid != null ? Number(body.vmid) : null\n          const { allocation: allocated, created } = await allocateIpTracked({\n",
     "          const vmidNum = body.vmid != null ? Number(body.vmid) : null\n"
     "          // MOAVI: 1.6.1 vDC 풀의 손님이 IPAM 기록 없이 쓰는 주소(밖에서 만든·복원한 VM)는 다시 주지 않음 — 템플릿 배포와 같은 검사\n"
     "          const externalIps = scannedToIntSet(await scanUsedIpsForSubnet({ conn, vdcPoolName: subnet.pvePoolName, vnetPveName: subnet.pveName, subnetId: subnet.subnetId, connectionId: id }))\n"
     "          const { allocation: allocated, created } = await allocateIpTracked({\n"),
    ("            hostname: body.name || `vm-${body.vmid}`,\n          })\n          const cidrInfo = parseCidr(subnet.cidr)\n          const prefix = cidrInfo?.prefix\n          const ipconfig = [\n            `ip=${allocated.ip}${prefix !== undefined ? `/${prefix}` : ''}`,\n            `gw=${subnet.gateway}`,\n          ].join(',')\n          body[ipconfigKey] = ipconfig\n",
     "            hostname: body.name || `vm-${body.vmid}`,\n"
     "            externalIps,\n            ...(callerStaticIp ? { hint: callerStaticIp } : {}), // MOAVI: 1.6.1 사용자 고정 IP 그대로 예약\n          })\n"
     "          if (!callerStaticIp) {\n"
     "            const cidrInfo = parseCidr(subnet.cidr)\n            const prefix = cidrInfo?.prefix\n"
     "            body[ipconfigKey] = [\n              `ip=${allocated.ip}${prefix !== undefined ? `/${prefix}` : ''}`,\n              `gw=${subnet.gateway}`,\n            ].join(',')\n"
     "          }\n"),
    ("          const msg = e instanceof IpamExhaustedError\n            ? `Subnet ${subnet.cidr} is full — no free IP available`\n            : `IPAM allocation failed: ${e?.message ?? String(e)}`\n          return NextResponse.json({ error: msg }, { status: 500 })\n",
     "          if (e instanceof IpamHintUnavailableError) { // MOAVI: 1.6.1 쓸 수 없는 고정 IP 는 만들기 전에 409\n"
     "            return NextResponse.json({ error: `IP ${e.hint} of ${ipconfigKey} cannot be reserved in subnet ${subnet.cidr}: outside the subnet, the gateway, or already in use` }, { status: 409 })\n"
     "          }\n"
     "          const msg = e instanceof IpamExhaustedError\n            ? `Subnet ${subnet.cidr} is full — no free IP available`\n            : `IPAM allocation failed: ${e?.message ?? String(e)}`\n          return NextResponse.json({ error: msg }, { status: 500 })\n"),
])
#  ⑤ 로그인 잠금 기본 켜짐 (5회·15분, 사용자 결정 2026-12-28) — lib/moavi/auth/lockoutDefault.ts (overlay)
n6("src/lib/auth/loginLockout.ts", [
    ("export async function getLockoutPolicy(): Promise<LockoutPolicy | null> {\n  try {\n",
     "export async function getLockoutPolicy(): Promise<LockoutPolicy | null> {\n  try {\n"
     "    const lockoutDefault = await import(\"@/lib/moavi/auth/lockoutDefault\") // MOAVI: 1.6.1 잠금 기본 켜짐 (기존 설치는 한 번만 0 → 5)\n"
     "    await lockoutDefault.ensureLockoutDefault()\n"),
    ("    const maxAttempts = Number(row?.loginMaxFailedAttempts) > 0 ? Number(row?.loginMaxFailedAttempts) : 0\n",
     "    const maxAttempts = !row ? lockoutDefault.DEFAULT_LOGIN_MAX_FAILED_ATTEMPTS : Number(row?.loginMaxFailedAttempts) > 0 ? Number(row?.loginMaxFailedAttempts) : 0 // MOAVI: 1.6.1 정책 행이 없으면(새 설치) 5회\n"),
    ("    const minutes = Number(row?.loginLockoutDurationMinutes)\n",
     "    const minutes = !row ? lockoutDefault.DEFAULT_LOGIN_LOCKOUT_MINUTES : Number(row?.loginLockoutDurationMinutes) // MOAVI: 1.6.1 새 설치 15분\n"),
])
#  ⑥ 이미지·ISO 를 노드로 내려받을 때 서버 인증서 확인 (사용자 결정 2026-12-28 "기본으로") — 예전엔 확인을 꺼서
#     노드와 이미지 서버 사이에 끼어들면 root 로 부팅되는 VM 디스크를 바꿔 넣을 수 있었음
n6("src/app/api/v1/templates/deploy/route.ts", [
    ("              storage: downloadStorage,\n              \"verify-certificates\": \"0\",\n",
     "              storage: downloadStorage,\n              \"verify-certificates\": \"1\", // MOAVI: 1.6.1 이미지 서버 인증서 확인\n"),
    ("        storage: isoStorage,\n        \"verify-certificates\": \"0\",\n",
     "        storage: isoStorage,\n        \"verify-certificates\": \"1\", // MOAVI: 1.6.1 ISO 서버 인증서 확인\n"),
])
n6("src/app/api/v1/connections/[id]/nodes/[node]/storage/[storage]/download-url/route.ts", [
    ("      storage,\n      \"verify-certificates\": \"0\",\n",
     "      storage,\n      \"verify-certificates\": \"1\", // MOAVI: 1.6.1 주소로 내려받기도 서버 인증서 확인\n"),
])
#  ③ 시험도 변환 폴더 /var/tmp 를 따라감
for _t in ("src/lib/migration/warm/guest-conversion.test.ts", "src/lib/migration/warm/warm-pipeline.disks.test.ts",
           "src/lib/migration/warm/xcpng-warm-pipeline.integration.test.ts"):
    sub_file(FE / _t, r"(?<!/var)/tmp/moavi-convert", "/var/tmp/moavi-convert")
#  ④ 배포 시험의 ipamScan 가짜 모듈에 parseIpconfigLine (진짜) 추가 — upstream 1.6.1 시험과 같게
n6("src/app/api/v1/templates/deploy/route.test.ts", [
    ("vi.mock('@/lib/vdc/ipam', () => ({ allocateIp: vi.fn(), allocateIpTracked: vi.fn(), releaseIp: vi.fn(), IpamExhaustedError: class extends Error {} }))\n",
     "vi.mock('@/lib/vdc/ipam', () => ({ allocateIp: vi.fn(), allocateIpTracked: vi.fn(), releaseIp: vi.fn(), IpamExhaustedError: class extends Error {}, IpamHintUnavailableError: class extends Error { hint = '' } })) // MOAVI: 1.6.1\n"),
    ("vi.mock('@/lib/vdc/ipamScan', () => ({ scanUsedIpsForSubnet: vi.fn(), scannedToIntSet: vi.fn(() => new Set()) }))\n",
     "vi.mock('@/lib/vdc/ipamScan', async (io) => ({ // MOAVI: 1.6.1 고정 IP 예약은 진짜 parseIpconfigLine\n"
     "  parseIpconfigLine: (await io<typeof import('@/lib/vdc/ipamScan')>()).parseIpconfigLine,\n"
     "  scanUsedIpsForSubnet: vi.fn(), scannedToIntSet: vi.fn(() => new Set()),\n}))\n"),
])
# ==== MOAVI-PC161-END ====

# ==== MOAVI-STANDALONE-MIGRATE ====
# 단독 서버의 VM·컨테이너도 트리 오른쪽 클릭 메뉴에 마이그레이션 (upstream 은 클러스터만). 창은 크로스 마이그레이션으로 바로 열림 — 상세 화면 단추와 같게
patch(FE / "src/app/(dashboard)/infrastructure/inventory/components/TreeDialogs.tsx", [
    (r"(\n +)contextMenu\?\.isCluster && !tenantLoading && isFullClusterView \? \(",
     r"\1// MOAVI: 단독 서버도 다른 서버·클러스터로는 옮길 수 있어 메뉴를 보임\1!tenantLoading && isFullClusterView ? (",
     "// MOAVI: 단독 서버도 다른"),
    (r"(\n +)(vmType=\{migrateTarget\.type as 'qemu' \| 'lxc'\})",
     r"\1\2\1isCluster={migrateTarget.isCluster}", "isCluster={migrateTarget.isCluster}"),
])
# ==== MOAVI-STANDALONE-MIGRATE-END ====

# ==== MOAVI-LICENSES ====
# Prisma Studio 화면과 그 화면만 쓰는 elkjs(EPL-2.0)를 이미지에서 뺌 — CLI 는 migrate deploy 에만 씀 (lib/moavi/packageLicenses.test.ts 가 지킴)
# react-leaflet(Hippocratic-2.1, AGPL 과 맞지 않음)은 쓰지 않음 → 지도는 components/moavi/map/MoaviTileMap.tsx
patch(FE / "Dockerfile", [
    (r"(\n# Doing this here, in the same RUN layer,)",
     r"\n# MOAVI: Prisma Studio's web UI and elkjs (EPL-2.0), which only that UI uses,\n# are dropped too: the CLI is only run for `migrate deploy`.\1",
     "# MOAVI: Prisma Studio's web UI"),
    (r"(    rm -rf node_modules/next node_modules/@next node_modules/@swc)\n",
     r"\1 \\\n        node_modules/@prisma/studio-core/dist/ui node_modules/elkjs\n",
     "node_modules/elkjs"),
])
# ==== MOAVI-LICENSES-END ====

# ==== MOAVI-BANNER ====
# 컨테이너 시작 배너: upstream 은 package.json 버전(ProxCenter 1.5.1)과 「PXC」 글자를 찍음 → MOAVI 버전(태그 빌드 X.Y.Z, 그 밖엔 dev)과 MOAVI 글자
#   · runner 단계에 APP_VERSION 을 MOAVI_APP_VERSION 으로 넘김 (빌드 단계의 NEXT_PUBLIC_APP_VERSION 은 화면용이라 runner 에 없음)
patch(FE / "Dockerfile", [
    (r"(\nENV GIT_SHA=\$\{GIT_SHA\}\n)",
     r"\1# MOAVI: 시작 배너의 버전 (CI 가 태그 빌드에 X.Y.Z, 그 밖엔 dev)\nARG APP_VERSION=dev\nENV MOAVI_APP_VERSION=${APP_VERSION}\n",
     "ENV MOAVI_APP_VERSION="),
])
_PXC_ART = (" ██████╗ ██╗  ██╗ ██████╗\n ██╔══██╗╚██╗██╔╝██╔════╝\n ██████╔╝ ╚███╔╝ ██║\n"
            " ██╔═══╝  ██╔██╗ ██║\n ██║     ██╔╝ ██╗╚██████╗\n ╚═╝     ╚═╝  ╚═╝ ╚═════╝")
_MOAVI_ART = (" ███╗   ███╗ ██████╗  █████╗ ██╗   ██╗██╗\n ████╗ ████║██╔═══██╗██╔══██╗██║   ██║██║\n"
              " ██╔████╔██║██║   ██║███████║██║   ██║██║\n ██║╚██╔╝██║██║   ██║██╔══██║╚██╗ ██╔╝██║\n"
              " ██║ ╚═╝ ██║╚██████╔╝██║  ██║ ╚████╔╝ ██║\n ╚═╝     ╚═╝ ╚═════╝ ╚═╝  ╚═╝  ╚═══╝  ╚═╝")
patch(FE / "start.js", [
    (re.escape(_PXC_ART), _MOAVI_ART.replace("\\", "\\\\"), "███╗   ███╗ ██████╗  █████╗"),
    (r"  let appVersion = 'latest'\n  try \{ appVersion = require\('\./package\.json'\)\.version \} catch \{\}\n",
     "  // MOAVI: package.json 은 ProxCenter 버전이라 쓰지 않음\n  let appVersion = process.env.MOAVI_APP_VERSION || 'dev'\n",
     "process.env.MOAVI_APP_VERSION"),
    # 배너 색: ProxCenter 주황 → MOAVI 파랑 (#1668E3 에 가장 가까운 256색 26)
    (r"    orange: '\\x1b\[38;5;208m',\n", "    orange: '\\\\x1b[38;5;26m', // MOAVI 파랑 (#1668E3)\n", "MOAVI 파랑 (#1668E3)"),
])
# ==== MOAVI-BANNER-END ====

# ==== MOAVI-FIX-FROM-1.2 ====
# VM 배포 창: 마지막에 고친 IP·게이트웨이·DHCP 가 빠진 채 배포되던 것, 창을 다시 열면 앞 VM 의 계정·비밀번호·키·주소가 남던 것 (1.2.x 0d3aa78a2 에서)
patch(FE / "src/components/templates/DeployWizard.tsx", [
    (re.escape("    setTargetVdcId('')\n\n    if (image) {\n"), "    setTargetVdcId('')\n    // MOAVI: 앞 VM 의 초기 설정을 물려받지 않게 비움 (청사진 값은 아래에서 채움)\n    setCiuser('')\n    setCipassword('')\n    setSshKeys('')\n    setIpOverride('')\n    setManualIpCidr('')\n    setManualGateway('')\n    setUseDhcp(false)\n    setNameserver('')\n    setSearchdomain('')\n\n    if (image) {\n", "앞 VM 의 초기 설정을 물려받지 않게"),
    (re.escape('    ciuser, cipassword, sshKeys, ipOverride, nameserver, searchdomain,\n'), '    ciuser, cipassword, sshKeys, ipOverride, manualIpCidr, manualGateway, useDhcp, nameserver, searchdomain,\n', "ipOverride, manualIpCidr, manualGateway, useDhcp, nameserver"),
])
# SSH 호스트 키 안내: 숨긴 메뉴(Settings > SSH commands) 대신 연결 편집 > SSH 탭을 한국어로 (영어 "host key of … changed / is not confirmed" 는 화면이 알아보는 말이라 남김)
patch(FE / "src/lib/ssh/host-key-store.ts", [
    (re.escape('    return `SSH host key of ${r.endpoint} changed: it presented ${r.keyType} ${r.fingerprint}, which is not the trusted key. Refusing to connect. If the host was reinstalled, confirm the new key in Settings > SSH commands > Host keys, or from the SSH test of the connection.`'), lambda m: "    return `${r.endpoint} 의 SSH 호스트 키가 신뢰한 키와 달라 접속을 막았습니다 (${r.keyType} ${r.fingerprint}). 서버를 다시 설치했다면 지문을 서버에서 확인한 뒤 연결 편집 > SSH 탭 > 'SSH 연결 테스트' 에서 새 키를 신뢰하세요. / SSH host key of ${r.endpoint} changed: if the host was reinstalled, trust the new key in the SSH tab of the connection (Test SSH Connection).`", '신뢰한 키와 달라 접속을'),
    (re.escape('  return `SSH host key of ${r.endpoint} is not confirmed: it presented ${r.keyType} ${r.fingerprint}. Confirm this fingerprint from the SSH test of the connection, or in Settings > SSH commands > Host keys, and retry.`'), lambda m: "  return `${r.endpoint} 의 SSH 호스트 키를 아직 확인하지 않았습니다 (${r.keyType} ${r.fingerprint}). 연결 편집 > SSH 탭 > 'SSH 연결 테스트' 에서 지문을 확인하고 '이 키 신뢰' 를 누른 뒤 다시 하세요. / SSH host key of ${r.endpoint} is not confirmed: trust it in the SSH tab of the connection (Test SSH Connection), then retry.`", 'SSH 호스트 키를 아직'),
])
patch(FE / "src/lib/ssh/host-key-store.test.ts", [
    (re.escape("    expect(hostKeyRefusalMessage({ ...base, state: 'mismatch' })).toMatch(/changed.*Host keys/)"), lambda m: "    expect(hostKeyRefusalMessage({ ...base, state: 'mismatch' })).toMatch(/SSH 연결 테스트.*host key of pve1:22 changed/)", "expect(hostKeyRefusalMessage({ ...base, state: 'mi"),
    (re.escape("    expect(hostKeyRefusalMessage({ ...base, state: 'unconfirmed' })).toMatch(/not confirmed.*SSH test/)"), lambda m: "    expect(hostKeyRefusalMessage({ ...base, state: 'unconfirmed' })).toMatch(/SSH 연결 테스트.*host key of pve1:22 is not confirmed/)", "expect(hostKeyRefusalMessage({ ...base, state: 'un"),
])
# ==== MOAVI-FIX-FROM-1.2-END ====

# ==== MOAVI-XENSERVER ====
# 화면 이름은 'XenServer' 로 통일 (2026-12-20 — 국내에서는 XCP-ng 를 쓰지 않음). 모든 패치의 맨 끝에서 실행
#  화면 글자·오류 메시지·시험의 기대 문구만. 주석 줄과 내부 이름(xcpng, /api/v1/xcpng)은 그대로
#  서버가 직접 알려 준 제품 이름(product_brand)은 바꾸지 않음
def _xen(text, code=True, title=False):
    out = []
    for line in text.split("\n"):
        if not (code and line.lstrip().startswith(("//", "*", "/*", "{/*"))):
            line = re.sub(r"XCP-ng ?\\?/ ?XenServer|XenServer ?\\?/ ?XCP-ng", "XenServer", line)
            line = re.sub(r"\b([Aa])n XCP-ng", r"\1 XenServer", line)
            line = line.replace("XCP-ng", "XenServer").replace("'XCP-NG", "'XENSERVER")
            # 여러 종류를 나열할 때와 탭·묶음 이름은 'Citrix XenServer'
            line = re.sub(r"([·,] ?|\b(?:and|or) |\*\*)XenServer\b(?! VM Tools)", r"\1Citrix XenServer", line)
            if title:
                line = re.sub(r"""(['">])XenServer(['"<])""", r"\1Citrix XenServer\2", line)
        out.append(line)
    return "\n".join(out)


_XEN_TITLES = {"sharedTask.ts", "InventoryDetails.tsx", "InventoryDialogs.tsx", "InventoryTree.tsx", "bulkJobList.ts", "MigrationDashboard.tsx", "helpers.ts", "page.jsx",
               "bulkJobList.test.ts", "sharedTask.test.ts"}
for _p in sorted((FE / "src").rglob("*")):
    if _p.suffix not in (".ts", ".tsx", ".js", ".jsx", ".json") or not _p.is_file():
        continue
    _t = _p.read_text(encoding="utf-8")
    if "XCP-n" not in _t and "XCP-N" not in _t:
        continue
    _n = _xen(_t, _p.suffix != ".json", _p.name in _XEN_TITLES)
    if _n != _t:
        _p.write_text(_n, encoding="utf-8")
        changed.append(str(_p.relative_to(ROOT)))
# 로고: XCP-ng 상표 대신 중립적인 X 표시
_logo = FE / "public/images/xcpng-logo.svg"
_svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="4" y="4" width="56" height="56" rx="13" fill="#00838F"/><path d="M21 19l22 26M43 19L21 45" stroke="#fff" stroke-width="7" stroke-linecap="round" fill="none"/></svg>\n'
if _logo.exists() and _logo.read_text(encoding="utf-8") != _svg:
    _logo.write_text(_svg, encoding="utf-8")
    changed.append(str(_logo.relative_to(ROOT)))
# ==== MOAVI-XENSERVER-END ====

# SSO 로그인이 거절된 까닭을 로그인 화면에 사람이 읽을 말로 (원래는 next-auth 의 "AccessDenied" 가 그대로 나옴). 거절 규칙은 그대로
#   이메일이 없는 계정(예: Keycloak 의 admin)은 까닭을 따로 알려 주고, 감사 로그에도 남김 (login_failed, no_email)
patch(FE / "src/lib/auth/oidcLinking.ts", [
    (r'(  \| "no_mapped_group"\n)',
     r'\1  // MOAVI: the identity provider sent no e-mail address, MOAVI has nothing to name the account by.\n  | "no_email"\n',
     '| "no_email"'),
    (r'(export const OIDC_GROUP_REQUIRED = "OidcGroupRequired"\n)',
     r'\1\n/** MOAVI: error code put in /login?error= when the identity provider sent no e-mail address. */\nexport const OIDC_EMAIL_MISSING = "OidcEmailMissing"\n\n'
     r'/** MOAVI: refuse an identity without an e-mail address; the audit row names it by its login at the identity provider. */\n'
     r'export async function refuseOidcWithoutEmail(profile: Record<string, unknown>, connection: string): Promise<string> {\n'
     r'  await auditOidcLinkRefusal(String(profile.preferred_username || profile.sub || ""), "no_email", connection)\n\n'
     r'  return `/login?error=${OIDC_EMAIL_MISSING}`\n}\n',
     "export const OIDC_EMAIL_MISSING"),
])
patch(FE / "src/lib/auth/config.ts", [
    (r"OIDC_GROUP_REQUIRED, OIDC_LINK_REFUSED \} from \"\./oidcLinking\"",
     'OIDC_GROUP_REQUIRED, OIDC_LINK_REFUSED, refuseOidcWithoutEmail } from "./oidcLinking"',
     'refuseOidcWithoutEmail } from "./oidcLinking"'),
    (r"        if \(!email\) return false\n",
     "        if (!email) return refuseOidcWithoutEmail(profile as any, PROVIDER_CONNECTION_ID) // MOAVI: 거절 까닭을 로그인 화면에\n",
     "return refuseOidcWithoutEmail(profile as any"),
])
patch(FE / "src/lib/auth/tenantOidcSignIn.ts", [
    (r"OIDC_LINK_REFUSED, type OidcLinkRefusal \} from \"\./oidcLinking\"",
     'OIDC_LINK_REFUSED, refuseOidcWithoutEmail, type OidcLinkRefusal } from "./oidcLinking"',
     "refuseOidcWithoutEmail, type OidcLinkRefusal"),
    (r"  if \(!sub \|\| !email\) return false\n",
     "  if (!sub) return false\n  if (!email) return refuseOidcWithoutEmail(profile, tenantId) // MOAVI: 거절 까닭을 로그인 화면에\n",
     "return refuseOidcWithoutEmail(profile, tenantId)"),
])
# 로그인 화면이 코드를 문구로 바꾸는 곳은 아래 MOAVI-NATIONAL-7 (lib/moavi/auth/loginError.ts)
for _lang, _missing, _denied in (
    ("ko", "이 계정에는 이메일이 없어 로그인할 수 없습니다. 관리자에게 이메일 등록을 요청하거나 다른 계정으로 로그인하세요.",
     "로그인이 거부되었습니다. 계정이 꺼져 있거나 MOAVI 사용이 허용되지 않았습니다. 관리자에게 문의하세요."),
    ("en", "This account has no e-mail address, so it cannot sign in. Ask your administrator to add one, or use another account.",
     "Sign-in refused: the account is disabled or not allowed to use MOAVI. Contact your administrator."),
    ("de", "Dieses Konto hat keine E-Mail-Adresse und kann sich daher nicht anmelden. Bitten Sie Ihren Administrator, eine zu hinterlegen, oder verwenden Sie ein anderes Konto.",
     "Anmeldung abgelehnt: Das Konto ist deaktiviert oder darf MOAVI nicht verwenden. Wenden Sie sich an Ihren Administrator."),
    ("fr", "Ce compte n'a pas d'adresse e-mail et ne peut donc pas se connecter. Demandez à votre administrateur d'en ajouter une ou utilisez un autre compte.",
     "Connexion refusée : le compte est désactivé ou n'est pas autorisé à utiliser MOAVI. Contactez votre administrateur."),
    ("es", "Esta cuenta no tiene dirección de correo, por lo que no puede iniciar sesión. Pida a su administrador que añada una o use otra cuenta.",
     "Inicio de sesión rechazado: la cuenta está desactivada o no está autorizada a usar MOAVI. Contacte con su administrador."),
    ("zh-CN", "此账户没有电子邮件地址，无法登录。请联系管理员添加，或使用其他账户。",
     "登录被拒绝：账户已停用或未获准使用 MOAVI。请联系管理员。"),
):
    patch(FE / f"src/messages/{_lang}.json", [
        (r'(\n    "oidcGroupRequired": "[^"\n]*",\n)',
         r"\1" f'    "oidcEmailMissing": "{_missing}",\n    "accessDenied": "{_denied}",\n',
         '"oidcEmailMissing"'),
    ])

# ==== MOAVI-NATIONAL-7 ====
# 국가용 1차 조치 보완 (2026-12-21) — 기존 고객의 동작·기본값은 그대로 두고 고치는 것만
#   1.5.2 로그인 거절 이유를 알리지 않음 · 1.5.1 인증 코드 칸 가림 · 7.1.1 암호 연산·키 생성 실패 감사기록
#   (1.1.3 인증서 만료 경고는 overlay lib/moavi/peertls, components/moavi 에)
def n7(path, pairs):
    """pairs: (찾을 글자 그대로, 바꿀 글자, 이미 바뀌었는지 볼 글자)"""
    patch(FE / path, [(re.escape(a), b.replace("\\", "\\\\"), m) for a, b, m in pairs])


# 1) 로그인: 비밀번호가 맞은 뒤의 거절(테넌트 꺼짐·소속 없음)도 같은 문구. 이유는 감사 로그에 (LDAP·SSO 는 기록이 없던 것도 남김)
_NO_TENANT = ('            if (!isSuperAdmin) {\n'
              '              throw new Error("Account has no tenant, contact your administrator")\n')
n7("src/lib/auth/config.ts", [
    ('          await logFailure("Tenant disabled", "none")\n          throw new Error("Tenant disabled")\n',
     '          await logFailure("Tenant disabled", "none")\n          throw new Error("Invalid credentials") // MOAVI: 실패 이유(테넌트 꺼짐)를 알리지 않음\n',
     '// MOAVI: 실패 이유(테넌트 꺼짐)를 알리지 않음\n'),
    ('            await logFailure("No tenant membership", "none")\n            throw new Error("Account has no tenant, contact your administrator")\n',
     '            await logFailure("No tenant membership", "none")\n            throw new Error("Invalid credentials") // MOAVI: 실패 이유(소속 없음)를 알리지 않음\n',
     '// MOAVI: 실패 이유(소속 없음)를 알리지 않음\n'),
    # 아래 둘은 같은 글 — 앞이 LDAP, 뒤가 SSO
    (_NO_TENANT,
     '            if (!isSuperAdmin) {\n'
     '              await logLdapRefusal(credentials.username, "no_tenant") // MOAVI: 이유는 감사 기록에만\n'
     '              throw new Error("Invalid LDAP credentials")\n',
     'logLdapRefusal(credentials.username, "no_tenant")'),
    ('        if (await isSessionTenantDisabled(user.id)) {\n          throw new Error("Tenant disabled")\n',
     '        if (await isSessionTenantDisabled(user.id)) {\n'
     '          await logLdapRefusal(credentials.username, "tenant_disabled") // MOAVI: 이유는 감사 기록에만\n'
     '          throw new Error("Invalid LDAP credentials")\n',
     'logLdapRefusal(credentials.username, "tenant_disabled")'),
    (_NO_TENANT,
     '            if (!isSuperAdmin) {\n'
     '              await auditOidcLinkRefusal(email, "no_tenant", PROVIDER_CONNECTION_ID) // MOAVI: 이유는 감사 기록에만\n'
     '              return false\n',
     'auditOidcLinkRefusal(email, "no_tenant"'),
])
n7("src/lib/auth/oidcLinking.ts", [
    ('  | "no_email"\n', '  | "no_email"\n  // MOAVI: the account belongs to no tenant.\n  | "no_tenant"\n', '| "no_tenant"'),
])
# 화면: 정해 둔 코드만 번역하고 나머지는 같은 문구 (overlay lib/moavi/auth/loginError.ts)
patch(FE / "src/views/Login.tsx", [
    (r"    const decoded = decodeURIComponent\(errorParam\)\n\n    if \(decoded === 'OidcLinkRefused'\).*?    else setError\(decoded\)\n",
     "\n    setError(t(loginErrorKey(errorParam))) // MOAVI: 정해 둔 코드만, 나머지는 같은 문구 (국가용 1.5.2)\n",
     "setError(t(loginErrorKey(errorParam)))"),
    (r"  // A refused OIDC account link comes back as a code; any other error is shown as received\.\n",
     "  // A refused OIDC account link comes back as a code; any other error gets the same generic message.\n",
     "any other error gets the same generic message"),
    (r"        setError\(result\.error\)\n",
     "        setError(t(loginErrorKey(result.error))) // MOAVI: 실패한 까닭을 알리지 않음\n",
     "setError(t(loginErrorKey(result.error)))"),
    (r"(import [^\n]*from 'next-intl'\n)",
     r"\1import { loginErrorKey } from '@/lib/moavi/auth/loginError' // MOAVI: 국가용 1.5.2" "\n",
     "import { loginErrorKey }"),
], flags=re.S)
for _lang, _failed, _ip in (
    ("ko", "로그인하지 못했습니다. 입력한 정보를 확인하고, 계속되면 관리자에게 문의하세요.", "이 IP에서는 접속할 수 없습니다. 관리자에게 문의하세요."),
    ("en", "Could not sign in. Check what you entered; if it keeps happening, contact your administrator.", "Access from this IP address is not allowed. Contact your administrator."),
    ("de", "Anmeldung fehlgeschlagen. Prüfen Sie Ihre Eingaben und wenden Sie sich bei Bedarf an Ihren Administrator.", "Der Zugriff von dieser IP-Adresse ist nicht erlaubt. Wenden Sie sich an Ihren Administrator."),
    ("fr", "Connexion impossible. Vérifiez votre saisie ; si le problème persiste, contactez votre administrateur.", "L'accès depuis cette adresse IP n'est pas autorisé. Contactez votre administrateur."),
    ("es", "No se pudo iniciar sesión. Revise los datos introducidos; si continúa, contacte con su administrador.", "No se permite el acceso desde esta dirección IP. Contacte con su administrador."),
    ("zh-CN", "无法登录。请检查输入的信息；如仍无法登录，请联系管理员。", "不允许从此 IP 地址访问。请联系管理员。"),
):
    patch(FE / f"src/messages/{_lang}.json", [
        (r'(\n    "oidcEmailMissing": "[^"\n]*",\n)', r"\1" f'    "signInFailed": "{_failed}",\n    "ipNotAllowed": "{_ip}",\n', '"signInFailed"'),
    ])

# 2) 프로필·2단계 인증 등록의 인증 코드 칸도 가림 (로그인 창은 MOAVI-NATIONAL 1단계에서)
n7("src/components/profile/TwoFactorReauthDialog.tsx", [
    ("            label={t('twoFactor.reauthTotpLabel')}\n",
     "            type='password' // MOAVI: OTP·복구 코드 가림 (국가용 1.5.1)\n            label={t('twoFactor.reauthTotpLabel')}\n",
     "OTP·복구 코드 가림"),
])
n7("src/components/profile/TwoFactorEnrollWizard.tsx", [
    ("        label={t('twoFactor.wizardCodeLabel')}\n",
     "        type='password' // MOAVI: 인증 코드 가림 (국가용 1.5.1)\n        autoComplete='one-time-code'\n        label={t('twoFactor.wizardCodeLabel')}\n",
     "인증 코드 가림"),
])

# 3) 암호 연산·키 생성 실패 → 감사 기록 (overlay lib/moavi/keys/cryptoFailure.ts, 기록은 cryptoAudit.ts)
n7("src/lib/crypto/secret.ts", [
    ('import { activeDataKey, dataKeysForDecrypt } from "@/lib/moavi/keys/keyring"\n',
     'import { noteCryptoFailure } from "@/lib/moavi/keys/cryptoFailure"\nimport { activeDataKey, dataKeysForDecrypt } from "@/lib/moavi/keys/keyring"\n',
     "import { noteCryptoFailure }"),
    ('export function encryptSecret(plain: string) {\n',
     'export function encryptSecret(plain: string) {\n'
     '  try {\n'
     '    return sealWithDataKey(plain)\n'
     '  } catch (e) {\n'
     '    noteCryptoFailure("encrypt", e) // MOAVI: 감사 기록 (국가용 7.1.1)\n'
     '    throw e\n'
     '  }\n'
     '}\n\n'
     'function sealWithDataKey(plain: string) {\n',
     'noteCryptoFailure("encrypt", e)'),
    ('  throw lastErr\n',
     '  noteCryptoFailure("decrypt", lastErr) // MOAVI: 가진 키가 모두 맞지 않음 → 감사 기록 (국가용 7.1.1)\n  throw lastErr\n',
     'noteCryptoFailure("decrypt", lastErr)'),
])
n7("src/lib/tls/x509.ts", [
    ("import * as x509 from '@peculiar/x509'\n",
     "import * as x509 from '@peculiar/x509'\n\nimport { noteCryptoFailure } from '@/lib/moavi/keys/cryptoFailure' // MOAVI: 국가용 7.1.1\n",
     "import { noteCryptoFailure }"),
    ("export function generateRsaKeys(): Promise<CryptoKeyPair> {\n"
     "  return webcrypto.subtle.generateKey(RSA_ALGORITHM, true, ['sign', 'verify']) as Promise<CryptoKeyPair>\n",
     "export async function generateRsaKeys(): Promise<CryptoKeyPair> {\n"
     "  try {\n"
     "    return (await webcrypto.subtle.generateKey(RSA_ALGORITHM, true, ['sign', 'verify'])) as CryptoKeyPair\n"
     "  } catch (e) {\n"
     "    noteCryptoFailure('tls_private_key', e, 'key_generation_failure') // MOAVI: 감사 기록\n"
     "    throw e\n"
     "  }\n",
     "noteCryptoFailure('tls_private_key'"),
])
n7("src/lib/tls/acmeClient.ts", [
    ("import { oidcFetchDispatcher } from '@/lib/auth/oidcProxy'\n",
     "import { oidcFetchDispatcher } from '@/lib/auth/oidcProxy'\nimport { noteCryptoFailure } from '@/lib/moavi/keys/cryptoFailure' // MOAVI: 국가용 7.1.1\n",
     "import { noteCryptoFailure }"),
    ("  return generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()\n",
     "  try {\n"
     "    return generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()\n"
     "  } catch (e) {\n"
     "    noteCryptoFailure('acme_account_key', e, 'key_generation_failure') // MOAVI: 감사 기록\n"
     "    throw e\n"
     "  }\n",
     "noteCryptoFailure('acme_account_key'"),
])
n7("src/instrumentation-node.ts", [
    ("  try {\n    // MOAVI: 저장 공간 감시 (국가용 7.4.1·7.5.1)",
     "  try {\n"
     "    // MOAVI: 암호 연산·키 생성 실패를 감사 기록으로 (국가용 7.1.1)\n"
     "    const { startCryptoFailureAudit } = await import('@/lib/moavi/keys/cryptoAudit')\n"
     "    startCryptoFailureAudit()\n"
     "  } catch (err) {\n"
     "    console.error('[startup] crypto failure audit failed (non-fatal):', err)\n"
     "  }\n\n"
     "  try {\n    // MOAVI: 저장 공간 감시 (국가용 7.4.1·7.5.1)",
     "startCryptoFailureAudit()"),
])
n7("src/lib/audit/index.ts", [
    ("export type AuditAction =\n", "export type AuditAction =\n  | \"crypto_failure\" | \"key_generation_failure\" // MOAVI: 국가용 7.1.1\n", '"crypto_failure"'),
])
# 감사 로그 이름
MOAVI_AUDIT_ACTIONS_7 = [
    ("crypto_failure", "moaviCryptoFailure", "암호 연산 실패", "Cryptographic operation failed"),
    ("key_generation_failure", "moaviKeyGenerationFailure", "암호키 생성 실패", "Key generation failed"),
    ("forwarder_check", "moaviForwarderCheck", "방화벽 로그 전달기 무결성 점검", "Firewall log forwarder integrity check"),
]
patch(FE / "src/app/(dashboard)/security/audit/page.jsx", [
    (r"(  // MOAVI: 국가용 보안 사건\n)",
     r"\1" + "".join(f"  {a}: 'audit.actions.{k}',\n" for a, k, _, _ in MOAVI_AUDIT_ACTIONS_7),
     "audit.actions.moaviCryptoFailure"),
])
for lang, idx in (("ko.json", 2), ("en.json", 3)):
    patch(FE / "src/messages" / lang, [
        (r'(\n(\s*)"moaviTlsCaRemove": "[^"]*",\n)',
         r"\1" + "".join(f'\\2"{row[1]}": "{row[idx]}",\n' for row in MOAVI_AUDIT_ACTIONS_7),
         '"moaviCryptoFailure"'),
    ])

# 원래 시험: 거절 이유를 알리던 문구 → 같은 실패 문구 + 감사 기록
_N7_AUDITED = ('    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "login_failed", status: "failure", errorMessage: "%s" })) // MOAVI: 이유는 감사 기록에\n')
n7("src/lib/auth/config.messages.test.ts", [
    ('import { prisma } from "@/lib/db/prisma"\n', 'import { audit } from "@/lib/audit" // MOAVI\nimport { prisma } from "@/lib/db/prisma"\n', 'import { audit } from "@/lib/audit"'),
    ('      /^Account has no tenant, contact your administrator$/,\n    )\n',
     '      /^Invalid LDAP credentials$/, // MOAVI: 소속 없음을 알리지 않음\n    )\n' + _N7_AUDITED % "no_tenant",
     "MOAVI: 소속 없음을 알리지 않음"),
    ('    ).rejects.toThrow(/^Account has no tenant, contact your administrator$/)\n',
     '    ).resolves.toBe(false) // MOAVI: SSO 도 소속 없음을 알리지 않음\n' + _N7_AUDITED % "no_tenant",
     "MOAVI: SSO 도 소속 없음을 알리지 않음"),
])
n7("src/lib/auth/config.lockout.test.ts", [
    ('    ).rejects.toThrow(/^Tenant disabled$/)\n', '    ).rejects.toThrow(/^Invalid credentials$/) // MOAVI: 테넌트 꺼짐을 알리지 않음\n', "MOAVI: 테넌트 꺼짐을 알리지 않음"),
])
# ==== MOAVI-NATIONAL-7-END ====

# ==== MOAVI-HOST-MOVE ====
# VMware 호스트 이동(vMotion): 작업 센터의 이동 작업을 어느 화면에서나 따라가는 감시자를 화면 틀에 붙이고,
# 보고서 감시자(ReportJobsWatcher)는 이 작업을 건드리지 않게 (같은 statusUrl 방식이라 보고서 알림이 뜨지 않도록)
patch(FE / "src/app/(dashboard)/layout.jsx", [
    (r"(import ReportJobsWatcher from '@/components/compliance/ReportJobsWatcher'\n)",
     r"\1import MoaviHostMoveWatcher from '@/components/moavi/vmware/MoaviHostMoveWatcher' // MOAVI: VMware 호스트 이동\n",
     "MoaviHostMoveWatcher from"),
    (r"(\n(\s*)<ReportJobsWatcher />\n)", r"\1\2<MoaviHostMoveWatcher />\n", "<MoaviHostMoveWatcher />"),
])
patch(FE / "src/components/compliance/ReportJobsWatcher.tsx", [
    (r"const running = tasks\.filter\(task => task\.status === 'running' && !!task\.statusUrl\)",
     "const running = tasks.filter(task => task.status === 'running' && !!task.statusUrl && !task.id.startsWith('moavi-vmw-move-')) // MOAVI: 호스트 이동은 MoaviHostMoveWatcher 가",
     "moavi-vmw-move-"),
])
# ==== MOAVI-HOST-MOVE-END ====
# ==== MOAVI-IPMAC ====
# 네트워크 구성 (원래 '토폴로지') — 위쪽 글자 탭 구성도 | 네트워크 | IP·MAC 관리 (overlay components/moavi/ipmac)
#  도구 줄의 글자 없는 보기 단추(인프라·네트워크·지리)는 뺌 — 지도는 관제 화면에 있음
#  IP·MAC 관리: Proxmox + VMware · Hyper-V · Nutanix · Citrix XenServer 노드 아래 VM 의 MAC·IP (api/v1/moavi/ipmac)
_TOPO_PAGE = FE / "src/app/(dashboard)/infrastructure/topology/page.tsx"
patch(_TOPO_PAGE, [
    (r"(import TopologyGeoView from '\./components/TopologyGeoView'\n)",
     r"\1import { Suspense } from 'react' // MOAVI\n"
     r"import MoaviTopologyTabs, { type MoaviTopoView } from '@/components/moavi/ipmac/MoaviTopologyTabs' // MOAVI: 글자 탭\n"
     r"import MoaviIpMacTab from '@/components/moavi/ipmac/MoaviIpMacTab' // MOAVI: IP·MAC 관리\n",
     "MoaviTopologyTabs, {"),
    (r"(\n  const \[selectedNode, setSelectedNode\] = useState<SelectedNodeInfo \| null>\(null\)\n)",
     r"\1\n  // MOAVI: 위쪽 글자 탭 — 구성도·네트워크는 원래 보기(viewMode), IP·MAC 관리는 MOAVI 화면\n"
     r"  const [moaviView, setMoaviView] = useState<MoaviTopoView>('infra')\n"
     r"  const onMoaviView = useCallback((v: MoaviTopoView) => {\n"
     r"    setMoaviView(v)\n"
     r"    setSelectedNode(null) // 탭을 바꾸면 상세 창 닫기\n"
     r"    if (v !== 'ipam') setFilters(f => (f.viewMode === v ? f : { ...f, viewMode: v, groupByVlan: false, groupByTag: false }))\n"
     r"  }, [])\n",
     "const [moaviView, setMoaviView]"),
    (r"\n      <ReactFlowProvider>\n        <TopologyToolbar ",
     "\n      <Suspense fallback={null}><MoaviTopologyTabs view={moaviView} onChange={onMoaviView} /></Suspense>\n"
     "      {moaviView === 'ipam' ? <MoaviIpMacTab /> : (\n"
     "      <ReactFlowProvider>\n        <TopologyToolbar ",
     "<MoaviTopologyTabs view"),
    (r"\n      </ReactFlowProvider>\n    </Box>\n", "\n      </ReactFlowProvider>\n      )}\n    </Box>\n", "</ReactFlowProvider>\n      )}"),
])
patch(FE / "src/app/(dashboard)/infrastructure/topology/components/TopologyToolbar.tsx", [
    (r"        \{/\* View mode toggle \*/\}\n        <ToggleButtonGroup\n          value=\{filters\.viewMode \|\| 'infra'\}[\s\S]*?        </ToggleButtonGroup>\n",
     "        {/* MOAVI: 보기 전환은 화면 위 글자 탭 (MoaviTopologyTabs) — 지도는 관제 화면 */}\n",
     "MOAVI: 보기 전환은 화면 위 글자 탭"),
])
# 인벤토리 바로가기: 다른 하이퍼바이저 VM·호스트 (?selectType=extvm|exthost&selectId=<연결>:<id>) — IP·MAC 관리에서 엶
patch(FE / "src/app/(dashboard)/infrastructure/inventory/deepLink.ts", [
    (r"const SELECTABLE_KINDS = new Set\(\['node', 'cluster', 'pbs', 'ext', 'storage'\]\)",
     "const SELECTABLE_KINDS = new Set(['node', 'cluster', 'pbs', 'ext', 'storage', 'extvm', 'exthost']) // MOAVI: extvm · exthost",
     "'extvm', 'exthost']) // MOAVI"),
])
patch(FE / "src/app/(dashboard)/infrastructure/inventory/page.tsx", [
    (r"(\n(\s*)if \(selectType === 'ext' && selectId\) \{\n)",
     r"\n\2// MOAVI: 다른 하이퍼바이저 VM·호스트 (IP·MAC 관리에서 엶)\n"
     r"\2if ((selectType === 'extvm' || selectType === 'exthost') && selectId) {\n"
     r"\2  deepLinkHandled.current = true\n"
     r"\2  setSelection({ type: selectType, id: selectId } as any)\n"
     r"\2  setViewMode('tree')\n\n"
     r"\2  return\n"
     r"\2}\n\1",
     "selectType === 'extvm' || selectType === 'exthost'"),
])
for lang, name, title, nodata, bm_re, basemap, loc_re, loc in (
        ("ko.json", "네트워크 구성", "모든 하이퍼바이저의 연결 · 네트워크 · IP·MAC", "보여 줄 연결이 없습니다",
         r'"desc": "토폴로지 지도와 데이터센터 지도의 배경입니다\.[^"]*"', "관제 화면 지도와 데이터센터 지도의 배경입니다. MOAVI 지도는 인터넷 없이도 나옵니다.",
         r'"locationInfo": "토폴로지 맵을 위한 좌표를 설정합니다\."', "관제 화면 지도에 쓸 좌표를 설정합니다."),
        ("en.json", "Network Map", "Connections, networks and IP/MAC of every hypervisor", "Nothing to show",
         r'"desc": "Background of the topology map and the data center map\.[^"]*"', "Background of the operations map and the data center map. The MOAVI map works without internet.",
         r'"locationInfo": "Set coordinates for the topology map\."', "Set coordinates for the operations map.")):
    patch(FE / "src/messages" / lang, [
        (r'(\n\s*"topology": )"[^"]*",', rf'\1"{name}",', f'"topology": "{name}"'),
        (bm_re, f'"desc": "{basemap}"', basemap),
        (loc_re, f'"locationInfo": "{loc}"', loc),
        # 화면 부제·빈 화면 문구에 남은 예전 이름
        (r'"title": "(?:인프라 토폴로지|Infrastructure Topology)"', f'"title": "{title}"', f'"title": "{title}"'),
        (r'"noData": "(?:토폴로지 데이터 없음|No topology data)"', f'"noData": "{nodata}"', f'"noData": "{nodata}"'),
    ])
# 구성도·네트워크 탭에도 다른 하이퍼바이저 (2026-12-25) — 연결 → 호스트 → VM / 연결 → 네트워크, 상자마다 로고
#  자료는 IP·MAC 관리와 같은 /api/v1/moavi/ipmac. 그래프 계산 lib/moavi/ipmac/topoHv.ts, 상자 MoaviHvTopoNodes, 상세 창 MoaviHvTopoSidebar
_TOPO = "src/app/(dashboard)/infrastructure/topology/"
n7(_TOPO + "page.tsx", [
    ("import MoaviIpMacTab from '@/components/moavi/ipmac/MoaviIpMacTab' // MOAVI: IP·MAC 관리\n",
     "import MoaviIpMacTab from '@/components/moavi/ipmac/MoaviIpMacTab' // MOAVI: IP·MAC 관리\n"
     "import { useMemo } from 'react' // MOAVI\n"
     "import { useLocale } from 'next-intl' // MOAVI\n"
     "import { moaviCompactTopology } from '@/lib/moavi/ipmac/compactTopo' // MOAVI: 한 화면에 들어오게 배치\n"
     "import { MOAVI_TOPO_SELECT } from '@/components/moavi/ipmac/MoaviHvTopoNodes' // MOAVI\n"
     "import { HV_NODE_TYPES, withHvTopology } from '@/lib/moavi/ipmac/topoHv' // MOAVI: 다른 하이퍼바이저\n"
     "import { useMoaviHvTopo, useMoaviPbsLinks } from '@/components/moavi/ipmac/useMoaviHvTopo' // MOAVI\n"
     "import MoaviHvTopoSidebar from '@/components/moavi/ipmac/MoaviHvTopoSidebar' // MOAVI\n",
     "useMoaviPbsLinks } from"),
    ("  // Second pass: build graph with networkMap when available\n  const { nodes, edges } = useTopologyData(\n    filters,\n    needsNetworkData ? networkMap : undefined\n  )\n",
     "  // Second pass: build graph with networkMap when available\n  const { nodes: pveNodes, edges: pveEdges } = useTopologyData(\n    filters,\n    needsNetworkData ? networkMap : undefined\n  )\n\n"
     "  // MOAVI: 다른 하이퍼바이저(VMware · Hyper-V · Nutanix · Citrix XenServer)를 같은 그림에 더하고 전체를 다시 배치\n"
     "  const moaviEn = useLocale() === 'en'\n"
     "  const moaviHv = useMoaviHvTopo(moaviView !== 'ipam')\n"
     "  const moaviPbs = useMoaviPbsLinks(moaviView !== 'ipam') // PBS 는 그 PBS 를 쓰는 Proxmox 클러스터 아래로\n"
     "  const { nodes, edges } = useMemo(() => {\n"
     "    const r = withHvTopology({ nodes: pveNodes, edges: pveEdges }, moaviHv, filters, moaviEn ? 'No network info' : '네트워크 확인 안 됨')\n"
     "    const g = r.added ? r : { nodes: pveNodes, edges: pveEdges }\n"
     "    // MOAVI 를 가운데, 연결 덩어리를 사방에 (VM 은 호스트 상자 안 목록) → 한 화면 · PNG 한 장\n"
     "    return g.nodes.length ? moaviCompactTopology(g.nodes, g.edges, filters, moaviPbs, { pbs: moaviEn ? 'PBS not used by any Proxmox cluster' : 'Proxmox 클러스터가 쓰지 않는 PBS' }) : g\n"
     "  }, [pveNodes, pveEdges, moaviHv, moaviPbs, filters, moaviEn])\n\n"
     "  // MOAVI: 호스트 상자 안 VM 줄을 누르면 그 VM 의 상세 창\n"
     "  useEffect(() => {\n"
     "    const on = (e: Event) => setSelectedNode((e as CustomEvent).detail as SelectedNodeInfo)\n"
     "    window.addEventListener(MOAVI_TOPO_SELECT, on)\n"
     "    return () => window.removeEventListener(MOAVI_TOPO_SELECT, on)\n"
     "  }, [])\n",
     "const moaviHv = useMoaviHvTopo("),
    ("        <TopologyToolbar filters={filters} onChange={setFilters} connections={connections} />\n",
     "        <TopologyToolbar filters={filters} onChange={setFilters} connections={connections} moaviExtra={moaviHv ?? undefined} />\n",
     "moaviExtra={moaviHv"),
    ("            {selectedNode && (\n              <TopologyDetailsSidebar ",
     "            {selectedNode && (HV_NODE_TYPES as readonly string[]).includes(selectedNode.type) ? ( // MOAVI: 다른 하이퍼바이저 상자\n"
     "              <MoaviHvTopoSidebar type={selectedNode.type} data={selectedNode.data} onClose={() => setSelectedNode(null)} />\n"
     "            ) : selectedNode && (\n              <TopologyDetailsSidebar ",
     "<MoaviHvTopoSidebar type="),
])
n7(_TOPO + "components/TopologyCanvas.tsx", [
    ("import type { SelectedNodeInfo } from '../types'\n",
     "import type { SelectedNodeInfo } from '../types'\nimport { MOAVI_EDGE_TYPES, MOAVI_HV_NODE_TYPES } from '@/components/moavi/ipmac/MoaviHvTopoNodes' // MOAVI: 다른 하이퍼바이저 상자\n",
     "import { MOAVI_EDGE_TYPES, MOAVI_HV_NODE_TYPES }"),
    ("const nodeTypes = {\n", "const nodeTypes = {\n  ...MOAVI_HV_NODE_TYPES, // MOAVI\n", "...MOAVI_HV_NODE_TYPES, // MOAVI"),
    ("      nodeTypes={nodeTypes}\n", "      nodeTypes={nodeTypes}\n      edgeTypes={MOAVI_EDGE_TYPES}\n", "edgeTypes={MOAVI_EDGE_TYPES}"),
    ("      const nodeType = node.type as string\n",
     "      const nodeType = node.type as string\n\n"
     "      if (nodeType.startsWith('moavi')) { // MOAVI: MOAVI 상자 (호스트 상자는 원래 상자 정보로 상세 창)\n"
     "        const sel = (node.data as any)?.moaviSel\n"
     "        if (sel) onNodeSelect(sel)\n"
     "        else if (nodeType.startsWith('moaviHv')) onNodeSelect({ type: nodeType, data: node.data } as any)\n\n"
     "        return\n"
     "      }\n",
     "if (nodeType.startsWith('moavi')) { // MOAVI"),
])
n7(_TOPO + "components/TopologyToolbar.tsx", [
    ("  connections: InventoryCluster[]\n",
     "  connections: InventoryCluster[]\n  moaviExtra?: { id: string; name: string; type: string }[] // MOAVI: 다른 하이퍼바이저 연결\n",
     "moaviExtra?: { id: string"),
    ("export default function TopologyToolbar({ filters, onChange, connections }: TopologyToolbarProps) {",
     "export default function TopologyToolbar({ filters, onChange, connections, moaviExtra }: TopologyToolbarProps) {",
     "connections, moaviExtra }"),
    ("          {connections.map((conn) => (\n            <MenuItem key={conn.id} value={conn.id}>\n              {conn.name}\n            </MenuItem>\n          ))}\n",
     "          {connections.map((conn) => (\n            <MenuItem key={conn.id} value={conn.id}>\n              <MoaviKindLogo kind='pve' />{conn.name}\n            </MenuItem>\n          ))}\n"
     "          {(moaviExtra ?? []).map((conn) => ( // MOAVI: 다른 하이퍼바이저 연결\n"
     "            <MenuItem key={conn.id} value={conn.id}>\n              <MoaviKindLogo kind={conn.type} />{conn.name}\n            </MenuItem>\n          ))}\n",
     "<MoaviKindLogo kind={conn.type} />"),
])
patch(FE / (_TOPO + "components/TopologyToolbar.tsx"), [
    (r"(\nimport [^\n]*\n)(\ninterface |\ntype |\nexport )",
     r"\1import { MoaviKindLogo } from '@/components/moavi/ipmac/MoaviHvTopoNodes' // MOAVI: 하이퍼바이저 로고\n\2",
     "import { MoaviKindLogo }"),
])
# 선 색 범례 (2026-12-25): 구성도·네트워크 탭 왼쪽 아래 + PNG 내려받기 그림에도 그려 넣음
n7(_TOPO + "components/TopologyCanvas.tsx", [
    ("import { MOAVI_EDGE_TYPES, MOAVI_HV_NODE_TYPES } from '@/components/moavi/ipmac/MoaviHvTopoNodes' // MOAVI: 다른 하이퍼바이저 상자\n",
     "import { MOAVI_EDGE_TYPES, MOAVI_HV_NODE_TYPES } from '@/components/moavi/ipmac/MoaviHvTopoNodes' // MOAVI: 다른 하이퍼바이저 상자\n"
     "import MoaviTopoLegend from '@/components/moavi/ipmac/MoaviTopoLegend' // MOAVI: 선 색 범례\n",
     "import MoaviTopoLegend from"),
    ("      <Background gap={20} size={0} />\n    </ReactFlow>\n",
     "      <Background gap={20} size={0} />\n      <MoaviTopoLegend nodes={nodes} edges={edges} />\n    </ReactFlow>\n",
     "<MoaviTopoLegend nodes={nodes} edges={edges} />"),
])
# 영역 크기가 바뀌면 다시 맞춤 (2026-12-27): 처음 열 때 왼쪽 메뉴가 늦게 펼쳐지면 오른쪽이 잘리던 것
n7(_TOPO + "components/TopologyCanvas.tsx", [
    ("import MoaviTopoLegend from '@/components/moavi/ipmac/MoaviTopoLegend' // MOAVI: 선 색 범례\n",
     "import MoaviTopoLegend from '@/components/moavi/ipmac/MoaviTopoLegend' // MOAVI: 선 색 범례\n"
     "import { useMoaviRefitOnResize } from '@/components/moavi/ipmac/useMoaviRefitOnResize' // MOAVI: 영역 크기가 바뀌면 다시 맞춤\n",
     "import { useMoaviRefitOnResize }"),
    ("  const { fitView } = useReactFlow()\n",
     "  const { fitView } = useReactFlow()\n  const moaviMoveStart = useMoaviRefitOnResize() // MOAVI\n",
     "const moaviMoveStart = useMoaviRefitOnResize()"),
    ("      onPaneClick={onPaneClick}\n",
     "      onPaneClick={onPaneClick}\n      onMoveStart={moaviMoveStart} // MOAVI\n",
     "onMoveStart={moaviMoveStart}"),
])
n7(_TOPO + "components/TopologyCanvas.test.tsx", [
    ("  useReactFlow: () => ({ fitView }),\n",
     "  useReactFlow: () => ({ fitView }),\n  useStore: () => 0, // MOAVI: 영역 크기 (useMoaviRefitOnResize)\n",
     "useStore: () => 0, // MOAVI"),
])
n7(_TOPO + "components/TopologyToolbar.tsx", [
    ("  const { fitView, getNodes } = useReactFlow()\n",
     "  const { fitView, getNodes, getEdges } = useReactFlow()\n  const moaviEn = moaviUseLocale() === 'en' // MOAVI: PNG 범례 글자\n",
     "const moaviEn = moaviUseLocale() === 'en'"),
    ("      const dataUrl = await toPng(params.flowEl, captureOpts(params.flowEl, params.imageWidth, params.imageHeight, params.vp))\n",
     "      const dataUrl = await drawLegendOnPng( // MOAVI: PNG 에도 선 색 범례\n"
     "        await toPng(params.flowEl, captureOpts(params.flowEl, params.imageWidth, params.imageHeight, params.vp)),\n"
     "        topoLegend(getNodes(), getEdges(), moaviEn), moaviEn, 2)\n",
     "await drawLegendOnPng( // MOAVI"),
])
patch(FE / (_TOPO + "components/TopologyToolbar.tsx"), [
    (r"(import \{ MoaviKindLogo \} from '@/components/moavi/ipmac/MoaviHvTopoNodes' // MOAVI: 하이퍼바이저 로고\n)",
     r"\1import { useLocale as moaviUseLocale } from 'next-intl' // MOAVI\nimport { drawLegendOnPng, topoLegend } from '@/lib/moavi/ipmac/topoLegend' // MOAVI: PNG 범례\n",
     "import { drawLegendOnPng, topoLegend }"),
])
# PNG 내보내기 = 문서식 네트워크 구성도 (2026-12-25): 흰 바탕 · 영역 · 서버 아이콘 · 범례 · 표제란 — 파워포인트·보고서용
#  구성도 보기만. 네트워크 탭·VLAN·태그 묶음은 화면 그대로 + 아래 범례 칸
n7(_TOPO + "components/TopologyToolbar.tsx", [
    ("  const handleExport = async () => {\n",
     "  const handleExport = async () => {\n"
     "    if (!isNetworkView && !filters.groupByVlan && !filters.groupByTag) { // MOAVI: 문서식 네트워크 구성도\n"
     "      try { await exportNetDocPng(getNodes(), getEdges(), moaviEn) } catch (e) { console.error('[PNG export] Error:', e) }\n\n"
     "      return\n"
     "    }\n\n",
     "MOAVI: 문서식 네트워크 구성도"),
])
patch(FE / (_TOPO + "components/TopologyToolbar.tsx"), [
    (r"(import \{ drawLegendOnPng, topoLegend \} from '@/lib/moavi/ipmac/topoLegend' // MOAVI: PNG 범례\n)",
     r"\1import { exportNetDocPng } from '@/lib/moavi/ipmac/netDoc' // MOAVI: 문서식 구성도\n",
     "import { exportNetDocPng }"),
])
# Proxmox 클러스터·호스트 상자도 Proxmox 로고 — 다른 하이퍼바이저와 한눈에 구분
for _f, _icon, _sz in (("ClusterNode", "ri-stack-line", 18), ("HostNode", "ri-server-line", 15)):
    n7(_TOPO + f"components/nodes/{_f}.tsx", [
        ("import MoaviHwBadge from '@/components/moavi/MoaviHwBadge' // MOAVI: 하드웨어(BMC) 이상 표시\n",
         "import MoaviHwBadge from '@/components/moavi/MoaviHwBadge' // MOAVI: 하드웨어(BMC) 이상 표시\n"
         "import { MoaviKindLogo } from '@/components/moavi/ipmac/MoaviHvTopoNodes' // MOAVI: Proxmox 로고\n",
         "import { MoaviKindLogo }"),
        (f"        <i className='{_icon}' style={{{{ fontSize: {_sz}, lineHeight: 1, flexShrink: 0, color: 'var(--mui-palette-primary-main)' }}}} />\n",
         f"        <MoaviKindLogo kind='pve' size={{{_sz}}} />\n",
         f"<MoaviKindLogo kind='pve' size={{{_sz}}} />"),
    ])
# VM 안 컨테이너 카드(docker0 · veth · cni · flannel · calico …)의 IP·MAC 은 서비스 주소가 아님 (2026-12-25)
#  게스트 에이전트(LXC 는 /interfaces)가 알려 주는 카드 중 VM 설정의 MAC(실제 가상 NIC)과 같은 카드만 씀.
#  설정 MAC 을 모르면 이름으로 컨테이너·가상 브리지 카드를 뺌. IP·MAC 관리와 맨 위 검색이 함께 씀
n7("src/lib/inventory/guestNetIdentity.ts", [
    ("export function extractLiveAddresses(payload: unknown): LiveGuestAddresses {\n  const ips = new Set<string>()\n  const macs = new Set<string>()\n\n  for (const entry of interfaceList(payload)) {\n    if (entry && typeof entry === \"object\") collectInterface(entry as Record<string, unknown>, ips, macs)\n  }\n",
     "// MOAVI: VM 안 컨테이너·가상 브리지 카드 — 서비스 주소가 아님\n"
     "const MOAVI_INNER_IFACE = /^(lo$|docker|br-[0-9a-f]{6,}|veth|cni|flannel|cali|cilium|vxlan|tunl|kube-|virbr|lxcbr|lxdbr|podman|weave|nodelocaldns)/i\n\n"
     "function moaviInnerIface(iface: Record<string, unknown>, known: Set<string>): boolean {\n"
     "  if (known.size > 0) {\n"
     "    const mac = normalizeMac(iface[\"hardware-address\"] ?? iface.hwaddr)\n"
     "    return !mac || !known.has(mac)\n"
     "  }\n"
     "  return MOAVI_INNER_IFACE.test(String(iface.name ?? \"\"))\n"
     "}\n\n"
     "export function extractLiveAddresses(payload: unknown, configMacs?: string[]): LiveGuestAddresses {\n  const ips = new Set<string>()\n  const macs = new Set<string>()\n"
     "  const known = new Set((configMacs ?? []).map(normalizeMac).filter((m): m is string => !!m)) // MOAVI: 설정의 MAC\n\n"
     "  const list = interfaceList(payload).filter((e): e is Record<string, unknown> => !!e && typeof e === \"object\")\n"
     "  for (const entry of list) {\n"
     "    if (moaviInnerIface(entry, known)) continue // MOAVI: 컨테이너 카드는 뺌\n"
     "    collectInterface(entry, ips, macs)\n  }\n"
     "  // MOAVI: 설정에 MAC 이 없는 실제 카드(PCI 패스스루 등)뿐이면 이름으로만 거름\n"
     "  if (ips.size === 0 && known.size > 0) {\n"
     "    for (const entry of list) if (!moaviInnerIface(entry, new Set())) collectInterface(entry, ips, macs)\n"
     "  }\n",
     "function moaviInnerIface("),
])
n7("src/lib/inventory/guestIpIndex.ts", [
    ("    const live = extractLiveAddresses(answer)\n",
     "    const live = extractLiveAddresses(answer, g.macs) // MOAVI: 설정 MAC 과 같은 카드만 (컨테이너 카드 뺌)\n",
     "extractLiveAddresses(answer, g.macs)"),
])
# ==== MOAVI-IPMAC-END ====
# ==== MOAVI-NATIONAL-MODE ====
# 국가용 모드 (2026-12-21) — 기본 꺼짐. 켜면 평문·확인 안 한 인증서·약한 암호를 보내기 직전에 막음 (overlay lib/moavi/national/mode.ts)
n7("src/instrumentation-node.ts", [
    ("import { startMoaviLogRing }", "import { nationalConnector, startNationalMode } from '@/lib/moavi/national/mode' // MOAVI: 국가용 모드\nimport { startMoaviLogRing }", "import { nationalConnector"),
    ("  setGlobalDispatcher(new Agent({ allowH2: false }))\n",
     "  setGlobalDispatcher(new Agent({ allowH2: false, connect: nationalConnector() })) // MOAVI: 국가용 모드에서는 http 외부 주소로 연결하지 않음\n",
     "connect: nationalConnector()"),
    ("  if (process.env.DEMO_MODE === 'true') return\n",
     "  if (process.env.DEMO_MODE === 'true') return\n\n  await startNationalMode() // MOAVI: 다른 시작 작업이 밖으로 통신하기 전에 (DB 를 못 읽으면 막는 쪽)\n",
     "await startNationalMode()"),
])
# syslog: TLS 만
n7("src/lib/syslog/transport.ts", [
    ("    syslogNoteTransport(this.dest) // MOAVI",
     "    const refused = syslogRefusal(this.dest) // MOAVI: 국가용 모드 — 평문이면 보내지 않음\n    if (refused) return this.recordFailure(refused)\n    syslogNoteTransport(this.dest) // MOAVI",
     "const refused = syslogRefusal(this.dest)"),
    ("): Promise<SendOnceResult> {\n  return new Promise(resolve => {\n",
     "): Promise<SendOnceResult> {\n  const refused = syslogRefusal(dest) // MOAVI: 국가용 모드\n  if (refused) return Promise.resolve({ ok: false, error: errorText(refused) })\n  return new Promise(resolve => {\n",
     "const refused = syslogRefusal(dest)"),
])
n7("src/app/api/v1/settings/syslog/route.ts", [
    ("import { withAudit } from '@/lib/audit/withAudit'\n", "import { withAudit } from '@/lib/audit/withAudit'\nimport { nationalMode } from '@/lib/moavi/national/mode' // MOAVI\n", "import { nationalMode }"),
    ("  const seen = new Set<string>()\n",
     "  // MOAVI: 국가용 모드 — 켜 둔 대상은 TLS + 인증서 확인만 저장\n"
     "  if (await nationalMode()) {\n"
     "    const bad = parsed.data.destinations.find(d => d.enabled && (d.transport !== 'tls' || !d.tls.verify))\n"
     "    if (bad) return NextResponse.json({ error: `${bad.name}: 국가용 모드에서는 TLS 로 보내고 인증서를 확인해야 합니다 / national mode requires TLS with certificate verification` }, { status: 400 })\n"
     "  }\n\n"
     "  const seen = new Set<string>()\n",
     "if (await nationalMode()) {"),
])
n7("src/components/settings/SyslogDestinationsCard.tsx", [
    ("import { useState } from 'react'\n", "import { useEffect, useState } from 'react'\n", "import { useEffect, useState } from 'react'"),
    ("import AppDialogTitle from", "import { useNationalMode } from '@/components/moavi/useNationalMode' // MOAVI: 국가용 모드\nimport AppDialogTitle from", "import { useNationalMode }"),
    ("  const runTest = async () => {\n",
     "  // MOAVI: 국가용 모드 — 새 대상은 TLS 로, 약한 선택지는 숨김\n"
     "  const national = useNationalMode()\n\n"
     "  useEffect(() => {\n"
     "    if (national && !initial.id) setForm(f => (f.transport === 'tls' ? f : { ...f, transport: 'tls', port: defaultSyslogPort('tls') }))\n"
     "  }, [national, initial.id])\n\n"
     "  const runTest = async () => {\n",
     "const national = useNationalMode()"),
    ("                {SYSLOG_TRANSPORTS.map(tr => (\n", "                {SYSLOG_TRANSPORTS.filter(tr => !national || tr === 'tls' || tr === form.transport).map(tr => (\n", "SYSLOG_TRANSPORTS.filter("),
    ("                      checked={form.tls.verify}\n", "                      checked={form.tls.verify}\n                      disabled={national && form.tls.verify} // MOAVI\n", "disabled={national && form.tls.verify}"),
])
# LDAP: '인증서 확인 안 함' 없음 (평문은 엔진이 비밀번호를 보내기 전에 끊음)
n7("src/app/api/v1/auth/ldap/route.ts", [
    ('import { encryptSecret } from "@/lib/crypto/secret"\n', 'import { encryptSecret } from "@/lib/crypto/secret"\nimport { nationalMode } from "@/lib/moavi/national/mode" // MOAVI\n', "import { nationalMode }"),
    ("      tlsInsecure: !!tls_insecure,\n", "      tlsInsecure: !!tls_insecure && !(await nationalMode()), // MOAVI: 국가용 모드에서는 켤 수 없음\n", "!(await nationalMode())"),
])
n7("src/components/settings/LdapConfigTab.jsx", [
    ("export default function LdapConfigTab() {\n", "export default function LdapConfigTab() {\n  const national = useNationalMode() // MOAVI: 국가용 모드\n", "const national = useNationalMode()"),
    ("          <SwitchRow label={t('ldap.tlsInsecure')} checked={config.tls_insecure} onChange={set('tls_insecure')} disabled={off} />\n",
     "          {!national && <SwitchRow label={t('ldap.tlsInsecure')} checked={config.tls_insecure} onChange={set('tls_insecure')} disabled={off} />}\n",
     "{!national && <SwitchRow"),
    ("          {!config.tls_insecure && (\n", "          {(national || !config.tls_insecure) && (\n", "(national || !config.tls_insecure)"),
])
patch(FE / "src/components/settings/LdapConfigTab.jsx", [
    (r"(import \{ useEffect, useState \} from 'react'\n)", r"\1" "\nimport { useNationalMode } from '@/components/moavi/useNationalMode'\n", "import { useNationalMode }"),
])
# 연결 등록 창: 'TLS 오류 무시' 숨김 (저장 때는 lib/moavi/peertls/gate.ts 가 늘 확인받음)
n7("src/components/settings/ConnectionDialog.tsx", [
    ("import TlsTrustPrompt, {", "import { useNationalMode } from '@/components/moavi/useNationalMode' // MOAVI: 국가용 모드\nimport TlsTrustPrompt, {", "import { useNationalMode }"),
    ("  const [tlsPrompt, setTlsPrompt]", "  const national = useNationalMode() // MOAVI\n  const [tlsPrompt, setTlsPrompt]", "const national = useNationalMode()"),
])
patch(FE / "src/components/settings/ConnectionDialog.tsx", [
    (r"        (<FormControlLabel\n          sx=\{\{ mt: 2 \}\}\n          control=\{\n            <Switch\n              checked=\{form\.insecureTLS\}\n.*?label=\{t\('settings\.ignoreTlsErrors'\)\}\n        />)\n",
     r"        {!national && \1}\n", "{!national && <FormControlLabel"),
], flags=re.S)
# AI·SSO·DNS·Ceph·SPICE
n7("src/lib/ai/url-guard.ts", [
    ("import dns from 'node:dns/promises'\n", "import dns from 'node:dns/promises'\n\nimport { refusePlainUrl } from '@/lib/moavi/national/mode' // MOAVI\n", "import { refusePlainUrl }"),
    ("    void import('@/lib/moavi/peertls/trust').then(m => m.notePlaintext('ai'", "    await refusePlainUrl(input) // MOAVI: 국가용 모드\n    void import('@/lib/moavi/peertls/trust').then(m => m.notePlaintext('ai'", "await refusePlainUrl(input)"),
])
n7("src/lib/auth/oidcProxy.ts", [
    ('import { isPublicAddress, OidcUrlRefused, strictLookup } from "./oidcUrlGuard"\n',
     'import { isPlainExternalUrl, NationalModeError, nationalModeNow, PLAINTEXT_REFUSED } from "@/lib/moavi/national/mode" // MOAVI\n\nimport { isPublicAddress, OidcUrlRefused, strictLookup } from "./oidcUrlGuard"\n\n'
     '// MOAVI: 국가용 모드 — http 주소, 계정이 평문으로 나가는 http 프록시는 쓰지 않음\n'
     'function refusePlainRoute(target: string | URL, route: OidcProxyRoute | null): void {\n'
     '  if (!nationalModeNow()) return\n'
     '  if (isPlainExternalUrl(target)) throw new NationalModeError(`${new URL(target).host}: ${PLAINTEXT_REFUSED}`)\n'
     '  if (route && route.url.startsWith("http:") && new URL(route.url).username) throw new NationalModeError(`${route.display}: ${PLAINTEXT_REFUSED}`)\n'
     '}\n',
     "function refusePlainRoute("),
    ("  const route = proxyFor(settings, target, env)\n  if (opts.strict) {\n", "  const route = proxyFor(settings, target, env)\n  refusePlainRoute(target, route) // MOAVI\n  if (opts.strict) {\n", "refusePlainRoute(target, route)"),
    ("  if (opts.strict) {\n    // Checked per URL", "  refusePlainRoute(issuerUrl, proxyFor(settings, issuerUrl, env)) // MOAVI\n  if (opts.strict) {\n    // Checked per URL", "refusePlainRoute(issuerUrl,"),
])
n7("src/lib/tls/dns/providers/rfc2136.ts", [
    ("import { DnsProviderError, type", "import { nationalModeNow } from '@/lib/moavi/national/mode' // MOAVI\nimport { DnsProviderError, type", "import { nationalModeNow }"),
    ('  if (!/^[A-Za-z0-9+/]+=*$/.test(secretText))', "  if (algorithm === 'hmac-sha1' && nationalModeNow()) throw new DnsProviderError(`${LABEL}: hmac-sha1 is not allowed in national mode`) // MOAVI\n" '  if (!/^[A-Za-z0-9+/]+=*$/.test(secretText))', "algorithm === 'hmac-sha1' && nationalModeNow()"),
])
n7("src/app/api/v1/settings/tls/route.ts", [
    ("import { applyActiveCertificate }", "import { nationalMode } from '@/lib/moavi/national/mode' // MOAVI\nimport { applyActiveCertificate }", "import { nationalMode }"),
    ("    // Public URLs still on http:// while HTTPS goes on",
     "    // MOAVI: 국가용 모드에서는 hmac-sha1 을 저장하지 않음\n"
     "    if (parsed.data.acme.dns?.credentials?.keyAlgorithm === 'hmac-sha1' && await nationalMode()) {\n"
     "      return NextResponse.json({ error: '국가용 모드에서는 hmac-sha1 을 쓸 수 없습니다 / hmac-sha1 is not allowed in national mode' }, { status: 400 })\n"
     "    }\n\n"
     "    // Public URLs still on http:// while HTTPS goes on",
     "=== 'hmac-sha1' && await nationalMode()"),
])
n7("src/components/settings/tls/DnsChallengeForm.tsx", [
    ("import { hintSlotProps }", "import { useNationalMode } from '@/components/moavi/useNationalMode' // MOAVI: 국가용 모드\nimport { hintSlotProps }", "import { useNationalMode }"),
    ("  const t = useTranslations()\n  const provider = ", "  const t = useTranslations()\n  const national = useNationalMode() // MOAVI\n  const provider = ", "const national = useNationalMode()"),
    ("{(field.options ?? []).map(option =>", "{(field.options ?? []).filter(o => !national || o !== 'hmac-sha1' || dns.credentials[field.key] === o).map(option =>", "o !== 'hmac-sha1'"),
])
n7("src/lib/ceph/exporter.ts", [
    ('import { prisma } from "@/lib/db/prisma"\n', 'import { prisma } from "@/lib/db/prisma"\nimport { nationalMode } from "@/lib/moavi/national/mode" // MOAVI\n', "import { nationalMode }"),
    ('  const host = isIP(ip) === 6 ? `[${ip}]` : ip\n  let res: Response\n',
     '  if (await nationalMode()) throw new ExporterError("refused", "exporter is http only: not allowed in national mode") // MOAVI\n  const host = isIP(ip) === 6 ? `[${ip}]` : ip\n  let res: Response\n',
     "exporter is http only"),
])
n7("src/app/api/v1/connections/[id]/guests/[type]/[node]/[vmid]/spice/route.ts", [
    ('import { withAudit } from "@/lib/audit/withAudit"\n', 'import { withAudit } from "@/lib/audit/withAudit"\nimport { nationalMode } from "@/lib/moavi/national/mode" // MOAVI\n', "import { nationalMode }"),
    ('  const conn = await getConnectionById(id)\n',
     '  // MOAVI: 국가용 모드 — SPICE 프록시(3128)는 접속 표를 암호화하지 않고 보냄. noVNC 는 TLS\n'
     '  if (await nationalMode()) {\n'
     '    return NextResponse.json({ error: "국가용 모드에서는 SPICE 콘솔을 쓸 수 없습니다. noVNC 콘솔을 쓰세요 / SPICE is not available in national mode, use the noVNC console" }, { status: 403 })\n'
     '  }\n\n'
     '  const conn = await getConnectionById(id)\n',
     "if (await nationalMode()) {"),
])
# 경보 묶기 지문: 켜지면 SHA-256 (엔진 lib/alertFingerprint.ts 와 같게). 화면 쪽 파일에서도 불러 쓰므로 상태만 읽음
n7("src/lib/alerts/fingerprint.ts", [
    ("  return crypto.createHash('md5')",
     "  // MOAVI: 국가용 모드 (lib/moavi/national/mode.ts 의 상태)\n"
     "  const national = (globalThis as any).__moaviNational\n"
     "  if (national && national.known !== false) return crypto.createHash('sha256').update(data).digest('hex')\n\n"
     "  return crypto.createHash('md5')",
     "(globalThis as any).__moaviNational"),
])
# 감사 로그 이름
patch(FE / "src/app/(dashboard)/security/audit/page.jsx", [
    (r"(  // MOAVI: 국가용 보안 사건\n)", r"\1  national_mode_changed: 'audit.actions.moaviNationalModeChanged'," "\n", "audit.actions.moaviNationalModeChanged"),
])
for _f, _v in (("ko.json", "국가용 모드 변경"), ("en.json", "National mode changed")):
    patch(FE / "src/messages" / _f, [
        (r'(\n(\s*)"moaviTlsCaRemove": "[^"]*",\n)', r"\1" f'\\2"moaviNationalModeChanged": "{_v}",\n', '"moaviNationalModeChanged"'),
    ])
n7("src/lib/audit/index.ts", [
    ("export type AuditAction =\n", "export type AuditAction =\n  | \"national_mode_changed\" // MOAVI: 국가용 모드\n", '"national_mode_changed"'),
])
# 시험의 기본은 꺼짐
patch(FE / "vitest.config.ts", [
    (r"(          globalSetup: \['\./src/__tests__/setup/postgres\.ts'\],\n)", r"\1          setupFiles: ['./src/__tests__/setup/moavi-national.ts'], // MOAVI" "\n", "setupFiles: ['./src/__tests__/setup/moavi-national.ts'], // MOAVI"),
    (r"setupFiles: \['\./src/__tests__/setup/jsdom-setup\.ts'\]", "setupFiles: ['./src/__tests__/setup/jsdom-setup.ts', './src/__tests__/setup/moavi-national.ts']", "jsdom-setup.ts', './src/__tests__/setup/moavi-national.ts'"),
])
# 관리 작업 재인증(TTA-26-03298 3차 결함 6)은 시험의 기본에서 통과 — __tests__/setup/moavi-reauth.ts
patch(FE / "vitest.config.ts", [
    (r"setupFiles: \['\./src/__tests__/setup/moavi-national\.ts'\]", "setupFiles: ['./src/__tests__/setup/moavi-national.ts', './src/__tests__/setup/moavi-reauth.ts']", "setupFiles: ['./src/__tests__/setup/moavi-national.ts', './src/__tests__/setup/moavi-reauth.ts']"),
    (r"jsdom-setup\.ts', '\./src/__tests__/setup/moavi-national\.ts'\]", "jsdom-setup.ts', './src/__tests__/setup/moavi-national.ts', './src/__tests__/setup/moavi-reauth.ts']", "jsdom-setup.ts', './src/__tests__/setup/moavi-national.ts', './src/__tests__/setup/moavi-reauth.ts'"),
])
# ==== MOAVI-NATIONAL-MODE-END ====

# 로그인 화면 탭: '밝은 바탕' 전체 규칙(.MuiTabs-root 크림색 !important)이 어두운 로그인 화면의 탭 줄을 밝은 띠로 칠하던 것 (2026-12-28)
patch(FE / "src/components/login/LoginAuthTabs.tsx", [
    (r"(        variant='fullWidth'\n)(      >)",
     r"\1        // MOAVI: 로그인 화면은 어두운 바탕 — '밝은 바탕' 전체 규칙(.MuiTabs-root 크림색 !important)이 탭 줄만 밝은 띠로 칠하던 것을 막음\n"
     r"        sx={{ '&&': { backgroundColor: 'transparent !important' } }}\n\2",
     "'&&': { backgroundColor: 'transparent !important' }"),
])

# 화면 시각은 모두 서버 시간대 기준 (2026-12-30 사용자 지시). frontend 컨테이너에는 TZ 가 없어 next-intl 이
# UTC 로 표시하던 것 — 엔진과 같은 규칙(TZ, 없으면 Asia/Seoul)으로 맞춘다. MOAVI_TZ 로 따로 정할 수 있음.
patch(FE / "src/i18n/request.ts", [
    (r"  return \{\n    locale,\n", "  return {\n    locale,\n    // MOAVI: 화면 시각은 서버 시간대 기준 (엔진 TZ 와 같은 규칙)\n    timeZone: process.env.MOAVI_TZ || process.env.TZ || 'Asia/Seoul',\n", "timeZone: process.env.MOAVI_TZ"),
])

# 흐름 지도에서 누적 관찰과 시간당 횟수를 구분한다.
for _lang in ("ko", "en", "de", "es", "fr", "zh-CN"):
    _old, _rate, _total = ("관찰 횟수", "회/시간", "누적 {hits}회") if _lang == "ko" else ("observations", "observations/hour", "Total observations {hits}")
    n7(f"src/messages/{_lang}.json", [
        (f'"hits": "{_old}",\n    "under":', f'"hits": "{_rate}",\n    "total": "{_total}",\n    "under":', f'"total": "{_total}"'),
    ])

# 세로 메뉴의 본문 여백은 한 곳에서 지정한다. 관제 포털과 전체 화면 콘솔은 본문 밖에 있다.
n7("src/@layouts/styles/shared/StyledMain.tsx", [
    ('''  /* Docked vertical nav (wider than its 1200px breakpoint): the content sits against it so the
     selected menu item runs straight into the page block */
  @media (min-width: 1201px) {
    &.${verticalLayoutClasses.content}:not(.${verticalLayoutClasses.contentCompact}) {
      padding-inline-start: 0;
    }
  }''', '''  &.${verticalLayoutClasses.content} {
    padding-inline: 16px;

    @media (max-width: 600px) {
      padding-inline: 8px;
    }
  }''', "padding-inline: 16px;"),
])
# 위젯 사이의 간격은 유지하고 격자 바깥쪽의 가로 간격만 없앤다.
n7("src/components/dashboard/WidgetGrid.jsx", [
    ("            margin={MARGIN}", "            margin={MARGIN}\n            containerPadding={fullscreen ? MARGIN : [0, MARGIN[1]]}", "containerPadding={fullscreen ? MARGIN"),
])

# 현황의 막힌 통신은 보기 좋은 정수 눈금에 맞춰 그래프와 축을 함께 조정한다.
n7("src/app/(dashboard)/automation/network/components/TrafficTimeline.tsx", [
    ("import { useDashboardClock }", "import { countAxis } from '@/components/moavi/enterprise/network/OverviewTrend'\nimport { useDashboardClock }", "import { countAxis }"),
    ("  const { buckets, max } = timeline\n  const overview = useContext(OverviewTitle)",
     '''  const { buckets } = timeline
  const overview = useContext(OverviewTitle)
  const { max, steps } = overview && unit === 'events' && !below
    ? countAxis(timeline.max, GRID_STEPS) : { max: timeline.max, steps: GRID_STEPS }''', "countAxis(timeline.max, GRID_STEPS)"),
    ("...areaPaths(timeline, { ...box", "...areaPaths({ ...timeline, max }, { ...box", "areaPaths({ ...timeline, max }"),
    ("length: GRID_STEPS - 1", "length: steps - 1", "length: steps - 1"),
    ("(half * (GRID_STEPS - k)) / GRID_STEPS", "(half * (steps - k)) / steps", "(half * (steps - k)) / steps"),
    ("(max * k) / GRID_STEPS", "(max * k) / steps", "(max * k) / steps"),
])

# 네트워크 현황에서 통신 자료가 없는 경우와 이상이 없는 경우를 구분한다.
for _lang in ("ko", "en", "de", "es", "fr", "zh-CN"):
    _ko = _lang == "ko"
    _title = '    "suspect": "의심 흐름",' if _ko else '    "suspect": "Suspicious flows",'
    _hints = """    "noSamples": "분석할 sFlow 기록이 없습니다",
    "scanCriteria": "스캔 감지 기준",
    "scanThreshold": "한 출발지에서 목적지 {targets}개 이상 또는 포트 {ports}개 이상으로 통신",""" if _ko else """    "noSamples": "No sFlow records to analyze",
    "scanCriteria": "Scan detection threshold",
    "scanThreshold": "One source contacts at least {targets} destinations or {ports} ports","""
    n7(f"src/messages/{_lang}.json", [
        (_title, _title + "\n" + _hints, '"scanCriteria":'),
    ])
# ==== MOAVI topology 한눈에 ====
n7("src/app/(dashboard)/infrastructure/topology/components/TopologyToolbar.tsx", [
    ('  Button,\n  FormControl,\n  FormControlLabel,\n  InputLabel,\n  MenuItem,\n',
     '  Button,\n  MenuItem,\n',
     '  Button,\n  MenuItem,\n'),
    ('  Slider,\n  Switch,\n  ToggleButton,\n',
     '  Slider,\n  ToggleButton,\n',
     '  Slider,\n  ToggleButton,\n'),
    ("} from '@mui/material'\nimport Link from 'next/link'\nimport { useTranslations } from 'next-intl'\n",
     "} from '@mui/material'\nimport { useTranslations } from 'next-intl'\n",
     "} from '@mui/material'\nimport { useTranslations } from 'next-intl'\n"),
    ("\nimport type { TopologyFilters, InventoryCluster } from '../types'\nimport { MoaviKindLogo } from '@/components/moavi/ipmac/MoaviHvTopoNodes' // MOAVI: 하이퍼바이저 로고\nimport { useLocale as moaviUseLocale } from 'next-intl' // MOAVI\n",
     "\nimport type { TopologyFilters } from '../types'\nimport { useLocale as moaviUseLocale } from 'next-intl' // MOAVI\n",
     "import type { TopologyFilters } from '../types'"),
    ("  onChange: (filters: TopologyFilters) => void\n  connections: InventoryCluster[]\n  moaviExtra?: { id: string; name: string; type: string }[] // MOAVI: 다른 하이퍼바이저 연결\n}\n\nexport default function TopologyToolbar({ filters, onChange, connections, moaviExtra }: TopologyToolbarProps) {\n  const t = useTranslations('topology')\n  const tNav = useTranslations('navigation')\n  const { fitView, getNodes, getEdges } = useReactFlow()\n  const moaviEn = moaviUseLocale() === 'en' // MOAVI: PNG 범례 글자\n\n",
     "  onChange: (filters: TopologyFilters) => void\n}\n\nexport default function TopologyToolbar({ filters, onChange }: TopologyToolbarProps) {\n  const tr = useTranslations('topologyGlance')\n  const t = useTranslations('topology')\n  const { fitView, getNodes, getEdges } = useReactFlow()\n  const moaviEn = moaviUseLocale() !== 'ko' // MOAVI: PNG 범례 글자\n\n",
     'export default function TopologyToolbar({ filters, onChange }: TopologyToolbarProps) {'),
    ("    const vp = getViewportForBounds(bounds, imageWidth, imageHeight, 0.5, 2, padding)\n    const flowEl = document.querySelector('.react-flow__viewport') as HTMLElement\n    if (!flowEl) return null\n",
     "    const vp = getViewportForBounds(bounds, imageWidth, imageHeight, 0.5, 2, padding)\n    const flowEl = document.getElementById(isNetworkView ? 'network-flow' : 'infra-flow')?.querySelector('.react-flow__viewport') as HTMLElement\n    if (!flowEl) return null\n",
     "    const flowEl = document.getElementById(isNetworkView ? 'network-flow' : 'infra-flow')?.querySelector('.react-flow__viewport') as HTMLElement"),
    ("    >\n      {/* Connection filter — hidden in geo view */}\n      {!isGeoView && (\n      <FormControl size='small' sx={{ minWidth: 180 }}>\n        <InputLabel>{t('filterByConnection')}</InputLabel>\n        <Select\n          value={filters.connectionId || ''}\n          label={t('filterByConnection')}\n          onChange={(e) =>\n            onChange({ ...filters, connectionId: e.target.value || undefined })\n          }\n        >\n          <MenuItem value=''>{t('allConnections')}</MenuItem>\n          {connections.map((conn) => (\n            <MenuItem key={conn.id} value={conn.id}>\n              <MoaviKindLogo kind='pve' />{conn.name}\n            </MenuItem>\n          ))}\n          {(moaviExtra ?? []).map((conn) => ( // MOAVI: 다른 하이퍼바이저 연결\n            <MenuItem key={conn.id} value={conn.id}>\n              <MoaviKindLogo kind={conn.type} />{conn.name}\n            </MenuItem>\n          ))}\n        </Select>\n      </FormControl>\n      )}\n\n      {/* VM Status filter — hidden in geo view */}\n      {!isGeoView && (\n      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>\n",
     "    >\n      {!isGeoView && !isNetworkView && (\n      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>\n",
     '      {!isGeoView && !isNetworkView && ('),
    ("      {!isNetworkView && !isGeoView && (\n        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 200 }}>\n          <Typography variant='caption' color='text.secondary' sx={{ whiteSpace: 'nowrap' }}>\n",
     "      {!isNetworkView && !isGeoView && (\n        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 160 }}>\n          <Typography variant='caption' color='text.secondary' sx={{ whiteSpace: 'nowrap' }}>\n",
     "        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 160 }}>"),
    ('          <Slider\n            value={filters.vmThreshold}\n',
     "          <Slider\n            aria-label={t('vmThreshold')}\n            value={filters.vmThreshold}\n",
     "            aria-label={t('vmThreshold')}"),
    ("\n      {/* Group by VLAN toggle — hidden in network/geo view */}\n      {!isNetworkView && !isGeoView && (\n        <FormControlLabel\n          control={\n            <Switch\n              size='small'\n              checked={filters.groupByVlan || false}\n              onChange={(e) => onChange({ ...filters, groupByVlan: e.target.checked, groupByTag: false })}\n            />\n          }\n          label={\n            <Typography variant='caption' color='text.secondary' sx={{ whiteSpace: 'nowrap' }}>\n              {t('groupByVlan')}\n            </Typography>\n          }\n          sx={{ ml: 0 }}\n        />\n      )}\n\n      {/* Group by Tag toggle — hidden in network/geo view */}\n      {!isNetworkView && !isGeoView && (\n        <FormControlLabel\n          control={\n            <Switch\n              size='small'\n              checked={filters.groupByTag || false}\n              onChange={(e) => onChange({ ...filters, groupByTag: e.target.checked, groupByVlan: false })}\n            />\n          }\n          label={\n            <Typography variant='caption' color='text.secondary' sx={{ whiteSpace: 'nowrap' }}>\n              {t('groupByTag')}\n            </Typography>\n          }\n          sx={{ ml: 0 }}\n        />\n      )}\n\n      {/* Right side: action buttons + view mode toggle */}\n      <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 1 }}>\n        {/* Fit view + Export buttons — hidden in geo view */}\n        {!isGeoView && (\n          <Box sx={{ display: 'flex', gap: 0.5 }}>\n            <Tooltip title={t('exportPng')}>\n              <IconButton\n                size='small'\n                onClick={handleExport}\n                sx={{\n                  bgcolor: 'action.hover',\n                  '&:hover': { bgcolor: 'action.selected' },\n                }}\n              >\n                <i className='ri-download-2-line' style={{ fontSize: 18 }} />\n              </IconButton>\n            </Tooltip>\n            <Tooltip title={t('fitView')}>\n",
     "\n      {!isNetworkView && (\n        <Select size='small' value={filters.groupByVlan ? 'vlan' : filters.groupByTag ? 'tag' : 'host'}\n          inputProps={{ 'aria-label': tr('vmGroup') }}\n          onChange={e => onChange({ ...filters, groupByVlan: e.target.value === 'vlan', groupByTag: e.target.value === 'tag' })}>\n          <MenuItem value='host'>{tr('vmGroup')}</MenuItem>\n          <MenuItem value='vlan'>{t('groupByVlan')}</MenuItem>\n          <MenuItem value='tag'>{t('groupByTag')}</MenuItem>\n        </Select>\n      )}\n      <Button variant='outlined' size='small' startIcon={<i className='ri-download-2-line' />} onClick={handleExport}>\n        {t('exportPng')}\n      </Button>\n            <Tooltip title={t('fitView')}>\n",
     '      {!isNetworkView && ('),
    ("            </Tooltip>\n          </Box>\n        )}\n\n        {/* MOAVI: 보기 전환은 화면 위 글자 탭 (MoaviTopologyTabs) — 지도는 관제 화면 */}\n      </Box>\n      <Button component={Link} href='/infrastructure/noc?from=topology' size='small' variant='outlined' startIcon={<i className='ri-dashboard-3-line' />}>\n        {tNav('moaviNoc')}\n      </Button>\n    </Box>\n",
     '            </Tooltip>\n    </Box>\n',
     '            </Tooltip>\n    </Box>\n'),
])
n7("src/app/(dashboard)/infrastructure/topology/page.tsx", [
    ("\nimport { Box, Card } from '@mui/material'\nimport { useTranslations } from 'next-intl'\n",
     "\nimport { Box } from '@mui/material'\nimport { useTranslations } from 'next-intl'\n",
     "import { Box } from '@mui/material'"),
    ("import TopologyDetailsSidebar from './components/TopologyDetailsSidebar'\nimport TopologyGeoView from './components/TopologyGeoView'\nimport { Suspense } from 'react' // MOAVI\nimport MoaviTopologyTabs, { type MoaviTopoView } from '@/components/moavi/ipmac/MoaviTopologyTabs' // MOAVI: 글자 탭\nimport MoaviIpMacTab from '@/components/moavi/ipmac/MoaviIpMacTab' // MOAVI: IP·MAC 관리\n",
     "import TopologyDetailsSidebar from './components/TopologyDetailsSidebar'\nimport { Panel } from '@/components/moavi/glance/Glance'\nimport { Suspense } from 'react' // MOAVI\nimport type { IpMacHvConn } from '@/lib/moavi/ipmac/merge'\nimport MoaviIpMacTab from '@/components/moavi/ipmac/MoaviIpMacTab' // MOAVI: IP·MAC 관리\n",
     "import { Panel } from '@/components/moavi/glance/Glance'"),
    ("import { HV_NODE_TYPES, withHvTopology } from '@/lib/moavi/ipmac/topoHv' // MOAVI: 다른 하이퍼바이저\nimport { useMoaviHvTopo, useMoaviPbsLinks } from '@/components/moavi/ipmac/useMoaviHvTopo' // MOAVI\nimport MoaviHvTopoSidebar from '@/components/moavi/ipmac/MoaviHvTopoSidebar' // MOAVI\n",
     "import { HV_NODE_TYPES, withHvTopology } from '@/lib/moavi/ipmac/topoHv' // MOAVI: 다른 하이퍼바이저\nimport { useMoaviPbsLinks } from '@/components/moavi/ipmac/useMoaviHvTopo' // MOAVI\nimport MoaviHvTopoSidebar from '@/components/moavi/ipmac/MoaviHvTopoSidebar' // MOAVI\n",
     "import { useMoaviPbsLinks } from '@/components/moavi/ipmac/useMoaviHvTopo' // MOAVI"),
    ("\n  const [filters, setFilters] = useState<TopologyFilters>({\n    vmThreshold: 8,\n    vmStatus: 'all',\n  })\n\n  const [selectedNode, setSelectedNode] = useState<SelectedNodeInfo | null>(null)\n\n  // MOAVI: 위쪽 글자 탭 — 구성도·네트워크는 원래 보기(viewMode), IP·MAC 관리는 MOAVI 화면\n  const [moaviView, setMoaviView] = useState<MoaviTopoView>('infra')\n  const onMoaviView = useCallback((v: MoaviTopoView) => {\n    setMoaviView(v)\n    setSelectedNode(null) // 탭을 바꾸면 상세 창 닫기\n    if (v !== 'ipam') setFilters(f => (f.viewMode === v ? f : { ...f, viewMode: v, groupByVlan: false, groupByTag: false }))\n  }, [])\n\n",
     "\n  // Page title\n  useEffect(() => {\n    setPageInfo(t('navigation.topology'), t('topology.title'), 'ri-mind-map')\n\n    return () => setPageInfo('', '', '')\n  }, [setPageInfo, t])\n\n  // Hold the render until the tenant + RBAC contexts have loaded and the\n  // redirect above has had a chance to fire. Avoids a one-frame flash of the\n  // graph for users who landed via direct URL without infra rights.\n  if (tenantLoading || rbacLoading || !allowed) {\n    return null\n  }\n\n  return <Suspense fallback={null}><NetworkOverview /></Suspense>\n}\n\nfunction NetworkOverview() {\n  const t = useTranslations('topologyGlance')\n  const [filters, setFilters] = useState<TopologyFilters>({ vmThreshold: 8, vmStatus: 'all' })\n  const pbs = useMoaviPbsLinks()\n\n  return (\n    <MoaviIpMacTab>\n      {(connectionId, hv, open, toggle) => (\n        <>\n          <Diagram filters={filters} connectionId={connectionId} hv={hv} pbs={pbs} onChange={setFilters} />\n          <Panel id='network' title={t('network')} icon='ri-node-tree' open={open} toggle={toggle}\n            hint='VLAN · VNet · SDN'>\n            <Diagram network filters={filters} connectionId={connectionId} hv={hv} pbs={pbs} onChange={setFilters} />\n          </Panel>\n        </>\n      )}\n    </MoaviIpMacTab>\n  )\n}\n\nfunction Diagram({ network, filters: shared, connectionId, hv: moaviHv, pbs: moaviPbs, onChange }: {\n  network?: boolean\n  filters: TopologyFilters\n  connectionId: string\n  hv: IpMacHvConn[] | null\n  pbs: ReturnType<typeof useMoaviPbsLinks>\n  onChange: (filters: TopologyFilters) => void\n}) {\n  const t = useTranslations('topologyGlance')\n  const filters = useMemo<TopologyFilters>(() => ({\n    ...shared, connectionId: connectionId || undefined,\n    ...(network && { viewMode: 'network', groupByVlan: false, groupByTag: false })\n  }), [shared, network, connectionId])\n  const [selectedNode, setSelectedNode] = useState<null | SelectedNodeInfo>(null)\n  useEffect(() => { setSelectedNode(null) }, [connectionId])\n\n",
     '  return <Suspense fallback={null}><NetworkOverview /></Suspense>'),
    ("  // MOAVI: 다른 하이퍼바이저(VMware · Hyper-V · Nutanix · Citrix XenServer)를 같은 그림에 더하고 전체를 다시 배치\n  const moaviEn = useLocale() === 'en'\n  const moaviHv = useMoaviHvTopo(moaviView !== 'ipam')\n  const moaviPbs = useMoaviPbsLinks(moaviView !== 'ipam') // PBS 는 그 PBS 를 쓰는 Proxmox 클러스터 아래로\n  const { nodes, edges } = useMemo(() => {\n",
     "  // MOAVI: 다른 하이퍼바이저(VMware · Hyper-V · Nutanix · Citrix XenServer)를 같은 그림에 더하고 전체를 다시 배치\n  const moaviEn = useLocale() !== 'ko'\n  const { nodes, edges } = useMemo(() => {\n",
     "  const moaviEn = useLocale() !== 'ko'"),
    ('  useEffect(() => {\n    const on = (e: Event) => setSelectedNode((e as CustomEvent).detail as SelectedNodeInfo)\n',
     '  useEffect(() => {\n    if (network) return\n    const on = (e: Event) => setSelectedNode((e as CustomEvent).detail as SelectedNodeInfo)\n',
     '    if (network) return'),
    ("    return () => window.removeEventListener(MOAVI_TOPO_SELECT, on)\n  }, [])\n\n  // Page title\n  useEffect(() => {\n    setPageInfo(t('navigation.topology'), t('topology.title'), 'ri-mind-map')\n\n    return () => setPageInfo('', '', '')\n  }, [setPageInfo, t])\n\n",
     '    return () => window.removeEventListener(MOAVI_TOPO_SELECT, on)\n  }, [network])\n\n',
     '  }, [network])'),
    ("\n  // Hold the render until the tenant + RBAC contexts have loaded and the\n  // redirect above has had a chance to fire. Avoids a one-frame flash of the\n  // graph for users who landed via direct URL without infra rights.\n  if (tenantLoading || rbacLoading || !allowed) {\n    return null\n  }\n\n  return (\n    <Box sx={{ height: 'calc(100vh - 130px)', display: 'flex', flexDirection: 'column', gap: 2 }}>\n      <Suspense fallback={null}><MoaviTopologyTabs view={moaviView} onChange={onMoaviView} /></Suspense>\n      {moaviView === 'ipam' ? <MoaviIpMacTab /> : (\n      <ReactFlowProvider>\n        <TopologyToolbar filters={filters} onChange={setFilters} connections={connections} moaviExtra={moaviHv ?? undefined} />\n\n        {filters.viewMode === 'geo' ? (\n          <TopologyGeoView connections={connections} isLoading={isLoading} />\n        ) : (\n          <Card sx={{ flex: 1, position: 'relative', overflow: 'hidden' }}>\n            <TopologyCanvas\n",
     "\n  const drawing = (\n    <Box id={network ? 'network-flow' : 'infra-flow'} sx={{ height: 'clamp(440px, 65vh, 840px)', position: 'relative', overflow: 'hidden', borderRadius: '0 0 14px 14px' }}>\n            <TopologyCanvas\n",
     '  const drawing = ('),
    ('            )}\n          </Card>\n        )}\n      </ReactFlowProvider>\n      )}\n    </Box>\n  )\n}\n',
     "            )}\n    </Box>\n  )\n  return (\n    <ReactFlowProvider>\n      {network ? (\n        <>\n          <Box sx={{ display: 'flex', justifyContent: 'flex-end', p: 1 }}>\n            <TopologyToolbar filters={filters} onChange={onChange} />\n          </Box>\n          {drawing}\n        </>\n      ) : (\n        <Panel id='infra' icon='ri-organization-chart' title={t('map')}\n          actions={<TopologyToolbar filters={filters} onChange={onChange} />}>\n          {drawing}\n        </Panel>\n      )}\n    </ReactFlowProvider>\n  )\n}\n",
     '      {network ? ('),
])
_moaviGlance = {'tasks': ['지금 할 일', 'Next actions'], 'checked': ['마지막 확인 {time}', 'Last checked {time}'], 'refresh': ['새로 고침', 'Refresh'], 'noData': ['데이터 없음', 'No data'], 'reset': ['필터 초기화', 'Reset filters'], 'view': ['상세 보기', 'Details'], 'all': ['전체', 'All']}
for _lang in ("ko", "en", "de", "es", "fr", "zh-CN"):
    _words = {k: v[0 if _lang == "ko" else 1] for k, v in _moaviGlance.items()}
    _section = _json.dumps({"moaviGlance": _words}, ensure_ascii=False, indent=2)[1:-2]
    n7("src/messages/" + _lang + ".json", [("{\n", "{" + _section + ",\n", '"moaviGlance": {')])
_topologyGlance = {'map': ['구성도', 'Infrastructure'], 'network': ['네트워크별 VM', 'VMs by network'], 'ipam': ['IP·MAC 관리', 'IP & MAC'], 'overlap': ['주소 겹침', 'Address overlaps'], 'check': ['게스트 도구 확인 필요', 'Check guest tools'], 'compare': ['비교', 'Compare'], 'unknown': ['IP 미확인 VM {count}대', 'Unknown IP on {count} VM(s)'], 'list': ['목록 보기', 'View list'], 'unit': ['대', ''], 'count': ['개', ''], 'hosts': ['연결 {total}개 · 온라인 {online}대', '{total} connections · {online} online'], 'guests': ['가상 머신', 'Virtual machines'], 'status': ['상태', 'Status'], 'running': ['실행 중', 'Running'], 'stopped': ['중지', 'Stopped'], 'paused': ['일시 중지', 'Paused'], 'find': ['이름 · IP · MAC · 네트워크', 'Name, IP, MAC or network'], 'types': ['모든 종류', 'All types'], 'open': ['열기', 'Open'], 'vmGroup': ['노드별 VM', 'VMs by host']}
for _lang in ("ko", "en", "de", "es", "fr", "zh-CN"):
    _words = {k: v[0 if _lang == "ko" else 1] for k, v in _topologyGlance.items()}
    _section = _json.dumps({"topologyGlance": _words}, ensure_ascii=False, indent=2)[1:-2]
    n7("src/messages/" + _lang + ".json", [("{\n", "{" + _section + ",\n", '"topologyGlance": {')])

# ==== MOAVI gpu 한눈에 ====
n7("src/app/(dashboard)/infrastructure/gpu/components/GpuActionDialogs.tsx", [
    ("            {vms && vms.length > 0 && (\n              <Box role='radiogroup' aria-label={t('pickVm')} sx={{ border: 1, borderColor: 'divider', borderRadius: 2, maxHeight: 320, overflow: 'auto' }}>\n                {vms.map(v => (\n",
     "            {vms && vms.length > 0 && (\n              <Box role='radiogroup' aria-label={t('pickVm')} sx={{ border: 1, borderColor: 'divider', borderRadius: 2 }}>\n                {vms.map(v => (\n",
     "              <Box role='radiogroup' aria-label={t('pickVm')} sx={{ border: 1, borderColor: 'divider', borderRadius: 2 }}>"),
])
n7("src/app/(dashboard)/infrastructure/gpu/components/GpuDetailDialog.tsx", [
    ("            <Typography variant='caption' color='text.secondary' noWrap sx={{ flexShrink: 0 }}>\n              {t('load.lastReading', { time: lastAt.toLocaleTimeString(locale) })}\n            </Typography>\n",
     "            <Typography variant='caption' color='text.secondary' noWrap sx={{ flexShrink: 0 }}>\n              {t('load.lastReading', { time: lastAt.toLocaleTimeString(locale, locale==='ko-KR'?{hourCycle:'h23'}:undefined) })}\n            </Typography>\n",
     "              {t('load.lastReading', { time: lastAt.toLocaleTimeString(locale, locale==='ko-KR'?{hourCycle:'h23'}:undefined) })}"),
    ("              borderRadius: 2,\n              maxHeight: 216,\n              overflowY: 'auto',\n              '& > div + div': { borderTop: 1, borderColor: 'divider' }\n",
     "              borderRadius: 2,\n              '& > div + div': { borderTop: 1, borderColor: 'divider' }\n",
     "              borderRadius: 2,\n              '& > div + div': { borderTop: 1, borderColor: 'divider' }\n"),
])
n7("src/app/(dashboard)/infrastructure/gpu/components/GpuLineChart.tsx", [
    ('type Props = {\n  title: string\n',
     'type Props = {\n  embedded?: boolean\n  title: string\n',
     '  embedded?: boolean'),
    ("    ? d.toLocaleDateString(locale, { day: 'numeric', month: 'short' })\n    : d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })\n}\n",
     "    ? d.toLocaleDateString(locale, { day: 'numeric', month: 'short' })\n    : d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', ...(locale==='ko-KR' && {hourCycle:'h23'}) })\n}\n",
     "    : d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', ...(locale==='ko-KR' && {hourCycle:'h23'}) })"),
    (' */\nexport default function GpuLineChart({ title, unit, data, domain, threshold, withDate, height = 190, color }: Props) {\n  const theme = useTheme()\n',
     ' */\nexport default function GpuLineChart({ embedded, title, unit, data, domain, threshold, withDate, height = 190, color }: Props) {\n  const theme = useTheme()\n',
     'export default function GpuLineChart({ embedded, title, unit, data, domain, threshold, withDate, height = 190, color }: Props) {'),
    ('  const colorOf = (i: number | null) => color ?? (i === null ? OTHER_COLOR : colors[i])\n  const axisTick = { fontSize: 10, fill: theme.palette.text.secondary }\n  const labels = new Map(data.series.map(s => [s.key, s.label]))\n',
     '  const colorOf = (i: number | null) => color ?? (i === null ? OTHER_COLOR : colors[i])\n  const axisTick = { fontSize: 12, fill: theme.palette.text.secondary }\n  const labels = new Map(data.series.map(s => [s.key, s.label]))\n',
     '  const axisTick = { fontSize: 12, fill: theme.palette.text.secondary }'),
    ("  return (\n    <Box data-testid='gpu-line-chart' sx={{ border: 1, borderColor: 'divider', borderRadius: 2, p: 1.5, display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>\n      <Typography variant='subtitle2' sx={{ fontWeight: 700 }}>{title}</Typography>\n      <Box sx={{ mx: -1 }}>\n        <ChartContainer height={height}>\n          <AreaChart data={data.rows} margin={{ top: 6, right: 12, left: 4, bottom: 0 }}>\n            <defs>\n",
     "  return (\n    <Box data-testid='gpu-line-chart' sx={{ border: embedded ? 0 : 1, borderColor: 'divider', borderRadius: 2, p: 1.5, display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>\n      {!embedded && <Typography variant='subtitle2' sx={{ fontWeight: 700 }}>{title}</Typography>}\n      <Box sx={{ mx: -1 }}>\n        <ChartContainer height={height}>\n          <AreaChart data={data.rows} margin={{ top: 16, right: 36, left: 10, bottom: 4 }}>\n            <defs>\n",
     "    <Box data-testid='gpu-line-chart' sx={{ border: embedded ? 0 : 1, borderColor: 'divider', borderRadius: 2, p: 1.5, display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>"),
    ("                ifOverflow='extendDomain'\n                label={{ value: threshold.label, position: 'insideTopRight', fontSize: 10, fill: theme.palette.text.secondary }}\n              />\n",
     "                ifOverflow='extendDomain'\n                label={{ value: threshold.label, position: 'insideTopRight', fontSize: 12, fill: theme.palette.text.secondary }}\n              />\n",
     "                label={{ value: threshold.label, position: 'insideTopRight', fontSize: 12, fill: theme.palette.text.secondary }}"),
    ("              contentStyle={{ background: theme.palette.background.paper, border: `1px solid ${theme.palette.divider}`, borderRadius: 8, fontSize: 12 }}\n              labelFormatter={v => new Date(Number(v) * 1000).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}\n              formatter={(value, key) => [value === null || value === undefined ? '-' : `${value}${unit}`, labels.get(String(key)) ?? String(key)]}\n",
     "              contentStyle={{ background: theme.palette.background.paper, border: `1px solid ${theme.palette.divider}`, borderRadius: 8, fontSize: 12 }}\n              labelFormatter={v => new Date(Number(v) * 1000).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', ...(locale==='ko-KR' && {hourCycle:'h23'}) })}\n              formatter={(value, key) => [value === null || value === undefined ? '-' : `${value}${unit}`, labels.get(String(key)) ?? String(key)]}\n",
     "              labelFormatter={v => new Date(Number(v) * 1000).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', ...(locale==='ko-KR' && {hourCycle:'h23'}) })}"),
])
n7("src/app/(dashboard)/infrastructure/gpu/components/GpuTileMap.tsx", [
    ("\nimport { GuestGlyph, NodeGlyph, Section, deviceLabel, deviceStatus } from '@/components/gpu/GpuInventoryPanel'\nimport GpuGauge from '@/components/gpu/GpuGauge'\nimport GpuVendorLogo, { gpuVendor } from '@/components/gpu/GpuVendorLogo'\n",
     "\nimport { GuestGlyph, NodeGlyph, deviceLabel, deviceStatus } from '@/components/gpu/GpuInventoryPanel'\nimport GpuVendorLogo, { gpuVendor } from '@/components/gpu/GpuVendorLogo'\n",
     "import { GuestGlyph, NodeGlyph, deviceLabel, deviceStatus } from '@/components/gpu/GpuInventoryPanel'"),
    ('\nfunction groups(report: GpuReport, readings: VisibleGpuReading[]): Group[] {\n  const byDevice = readingPerDevice(readings)\n',
     '\nfunction groups(report: GpuReport, readings: VisibleGpuReading[], byModel: boolean): Group[] {\n  const byDevice = readingPerDevice(readings)\n',
     'function groups(report: GpuReport, readings: VisibleGpuReading[], byModel: boolean): Group[] {'),
    ("    if (d.kind !== 'gpu') continue\n    const key = `${d.connId}|${d.node}`\n    const g = out.get(key) ?? {\n",
     "    if (d.kind !== 'gpu') continue\n    const key = byModel ? shortModel(d) : `${d.connId}|${d.node}`\n    const g = out.get(key) ?? {\n",
     '    const key = byModel ? shortModel(d) : `${d.connId}|${d.node}`'),
    ("\n/**\n * The columns of a GPU line, shared by the header and every line so they align\n * across the servers: model, state, holder, load, VRAM, temperature, power, alerts.\n */\nconst LINE_COLUMNS =\n  'minmax(170px, 1.1fr) 104px minmax(170px, 1.3fr) repeat(3, minmax(150px, 1fr)) 96px minmax(120px, auto)'\nconst LINE_MIN_WIDTH = 1180\n\n/** Every GPU of the scope: one block per server, one line per GPU of that server. */\nexport default function GpuTileMap({\n  report,\n  readings,\n  thresholds,\n  onSelect\n}: {\n  report: GpuReport\n  readings: VisibleGpuReading[]\n  thresholds: GpuThresholds\n  onSelect?: (device: GpuReportDevice) => void\n}) {\n  const t = useTranslations('gpu')\n  const grouped = useMemo(() => groups(report, readings), [report, readings])\n  if (!grouped.length) return null\n\n  const head = (label: string, align: 'left' | 'right' = 'left') => (\n    <Typography variant='caption' color='text.secondary' sx={{ fontWeight: 600, textAlign: align }} noWrap>\n      {label}\n    </Typography>\n  )\n\n  return (\n    <Section title={t('tiles.title')} icon='ri-layout-grid-line'>\n      {/* A narrow screen scrolls the map sideways rather than squeezing the columns. */}\n      <Box sx={{ overflowX: 'auto' }}>\n        <Box\n          sx={{ px: 2, py: 1.5, display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: LINE_MIN_WIDTH }}\n          data-testid='gpu-card-map'\n        >\n          <Box sx={{ display: 'grid', gridTemplateColumns: LINE_COLUMNS, columnGap: 2, px: 1.5 }}>\n            {head(t('workloads.colGpu'))}\n            {head(t('workloads.colState'))}\n            {head(t('colVm'))}\n            {head(t('tiles.util'))}\n            {head(t('tiles.memory'))}\n            {head(t('tiles.temp'))}\n            {head(t('load.colPower'), 'right')}\n            <span />\n          </Box>\n          {grouped.map(g => (\n            <Box\n              key={g.key}\n              data-testid='gpu-server'\n              sx={{ border: 1, borderColor: 'divider', borderRadius: 2, overflow: 'hidden', bgcolor: 'background.paper' /* MOAVI: 카드 바탕 통일 */ }}\n            >\n              <GroupTitle cluster={g.cluster} node={g.node} online={g.online} />\n              {g.tiles.map(({ device, reading }) => (\n                <GpuCard\n                  key={device.key}\n                  device={device}\n                  reading={reading}\n                  thresholds={thresholds}\n                  onSelect={onSelect}\n                />\n              ))}\n            </Box>\n          ))}\n        </Box>\n      </Box>\n    </Section>\n  )\n",
     "\nexport default function GpuTileMap({ report, readings, thresholds, onSelect, byModel=false }: {\n  report: GpuReport\n  readings: VisibleGpuReading[]\n  thresholds?: GpuThresholds\n  byModel?: boolean\n  onSelect?: (device: GpuReportDevice) => void\n}) {\n  const grouped = useMemo(() => groups(report, readings, byModel), [report, readings, byModel])\n  return (\n    <Box data-testid='gpu-card-map' sx={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(320px,100%),1fr))',gap:'16px',p:'14px 18px'}}>\n      {grouped.map(g => (\n        <Box key={g.key} data-testid='gpu-server'\n          sx={{display:'flex',flexDirection:'column',gap:'9px',minWidth:0,bgcolor:'background.paper' /* MOAVI: 카드 바탕 통일 */}}>\n          {byModel ? <strong>{g.key}</strong> : <GroupTitle cluster={g.cluster} node={g.node} online={g.online} />}\n          {g.tiles.map(({ device, reading }) => (\n            <GpuCard key={device.key} device={device} reading={reading} byModel={byModel}\n              thresholds={thresholds ?? {util_pct:90, memory_pct:90, temp_c:85}} onSelect={onSelect} />\n          ))}\n        </Box>\n      ))}\n    </Box>\n  )\n",
     'export default function GpuTileMap({ report, readings, thresholds, onSelect, byModel=false }: {'),
    ("}) {\n  return (\n    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }} data-testid={testId}>\n      <Box sx={{ flex: 1, minWidth: 0 }}>\n        <GpuGauge pct={pct} label={label} />\n      </Box>\n      <Typography\n        variant='caption'\n        color={level === 'error' ? 'error.main' : level === 'warning' ? 'warning.main' : 'text.primary'}\n        sx={{\n          width: 76,\n          textAlign: 'right',\n          fontWeight: 600,\n          fontVariantNumeric: 'tabular-nums',\n          whiteSpace: 'nowrap',\n          flexShrink: 0\n        }}\n      >\n        {text}\n      </Typography>\n    </Box>\n",
     "}) {\n  const color = level === 'error' ? 'error.main' : level === 'warning' ? 'warning.main' :\n    testId.endsWith('temp') ? 'success.main' : testId.endsWith('memory') ? 'secondary.main' : 'primary.main'\n  return (\n    <Box data-testid={testId} sx={{minWidth:0}}>\n      <Box sx={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:1,flexWrap:'wrap',mb:1}}>\n        <Typography variant='caption' color='text.secondary'>{label}</Typography>\n        <Typography variant='body2' sx={{fontWeight:700,color}}>{text}</Typography>\n      </Box>\n      <Box sx={{height:6,borderRadius:3,bgcolor:'action.hover'}}>\n        <Box sx={{height:'100%',borderRadius:3,width:Math.min(100,Math.max(0,pct??0))+'%',bgcolor:color,backgroundImage:'linear-gradient(90deg,#ffffff55,transparent)'}}/>\n      </Box>\n    </Box>\n",
     "  const color = level === 'error' ? 'error.main' : level === 'warning' ? 'warning.main' :"),
    ('function GpuCard({\n  device,\n',
     'function GpuCard({\n  byModel,\n  device,\n',
     '  byModel,'),
    ('}: {\n  device: GpuReportDevice\n',
     '}: {\n  byModel:boolean\n  device: GpuReportDevice\n',
     '  byModel:boolean'),
    ('  const theme = useTheme()\n  const status = deviceStatus(device)\n',
     "  const theme = useTheme()\n  const tr = useTranslations('gpuGlance')\n  const status = deviceStatus(device)\n",
     "  const tr = useTranslations('gpuGlance')"),
    ("        cursor: onSelect ? 'pointer' : 'default',\n        position: 'relative',\n        display: 'grid',\n        gridTemplateColumns: LINE_COLUMNS,\n        columnGap: 2,\n        alignItems: 'center',\n        minHeight: 38,\n        px: 1.5,\n        borderTop: 1,\n        borderColor: 'divider',\n        transition: 'background-color .15s',\n        '&:hover, &:focus-visible': onSelect ? { bgcolor: 'action.hover', outline: 'none' } : {}\n      }}\n    >\n      {/* The worst state of the card, on its left edge. */}\n      <Box\n        sx={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, bgcolor: level ? accent : 'transparent' }}\n      />\n      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>\n        <GpuVendorLogo vendor={gpuVendor(device)} size={18} />\n        <Tooltip title={`${deviceLabel(device)} · ${device.id}`} arrow placement='top' disableInteractive>\n          <Typography variant='body2' noWrap sx={{ fontWeight: 700, minWidth: 0 }}>\n            {shortModel(device)}\n          </Typography>\n        </Tooltip>\n      </Box>\n      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>\n        <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: dot, flexShrink: 0 }} />\n        <Typography variant='caption' color='text.secondary' noWrap>\n          {t(`status.${status}`)}\n        </Typography>\n      </Box>\n      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>\n        {/* A VM with its state dot, as everywhere; a card in vGPU mode is held by several. */}\n        {holderVm(device) ? (\n          <GuestGlyph status={holderVm(device)!.vmStatus} dotBorder={theme.palette.background.paper} />\n        ) : (\n          <Box sx={{ width: 16, display: 'flex', justifyContent: 'center', flexShrink: 0 }}>\n            {device.vgpu && <i className='ri-stack-line' style={{ fontSize: '0.9286rem', opacity: 0.8 }} aria-hidden />}\n          </Box>\n        )}\n        <Typography variant='body2' noWrap color={holder ? 'text.primary' : 'text.secondary'} sx={{ minWidth: 0 }}>\n          {holder ?? t('tiles.noVm')}\n        </Typography>\n      </Box>\n      <Bar\n",
     "        cursor: onSelect ? 'pointer' : 'default',\n        display: 'grid', gap: '9px', minWidth: 0, border:1, borderColor:level==='error'?accent:'divider',\n        bgcolor:alpha(accent,.025), p:'11px 13px',borderRadius:'10px',\n        '&:hover, &:focus-visible': { bgcolor: 'action.hover', outline: '2px solid', outlineColor: accent }\n      }}\n    >\n      <Box sx={{display:'flex',alignItems:'center',gap:1,flexWrap:'wrap'}}>\n        <GpuVendorLogo vendor={gpuVendor(device)} size={18} />\n        <Tooltip title={deviceLabel(device)+' · '+device.id}><strong>{byModel ? device.node : shortModel(device)}</strong></Tooltip>\n        <Typography variant='caption' color='text.secondary'>{byModel ? device.connectionName : reading?.mem_total ? Math.round(reading.mem_total/1024)+' GiB' : ''} · {device.slot.replace(/^0000:/,'')}</Typography>\n        <Box sx={{ml:'auto',fontSize:12,fontWeight:650,color:dot,bgcolor:alpha(dot,.1),px:2,py:0.5,borderRadius:1}}>\n          {device.vgpu?.mode==='sriov'?'vGPU':status==='inUse'?tr('pass'):status==='allocated'&&device.vms.every(v=>v.vmStatus==='stopped')?tr('allocated'):t('status.'+status)}\n        </Box>\n      </Box>\n      <Box sx={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:3}}>\n      <Bar\n",
     "        display: 'grid', gap: '9px', minWidth: 0, border:1, borderColor:level==='error'?accent:'divider',"),
    ("        testId='gpu-card-memory'\n        label={t('tiles.memory')}\n        pct={mem}\n        text={\n          reading\n            ? `${(reading.mem_used / 1024).toFixed(1)}/${Math.round(reading.mem_total / 1024)} ${t('tiles.gib')}`\n            : '-'\n        }\n        level={mem !== null ? barLevel(mem, thresholds.memory_pct) : 'normal'}\n",
     "        testId='gpu-card-memory'\n        label='VRAM'\n        pct={mem}\n        text={mem===null || !reading?.mem_total ? '—' : Math.round(mem)+' %'}\n        level={mem !== null ? barLevel(mem, thresholds.memory_pct) : 'normal'}\n",
     "        label='VRAM'"),
    ("      />\n      <Typography\n        variant='caption'\n        color='text.secondary'\n        noWrap\n        sx={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}\n      >\n        {reading ? `${Math.round(reading.power)} / ${Math.round(reading.power_limit)} W` : t('tiles.notMeasured')}\n      </Typography>\n      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>\n        {flags.map(f => {\n",
     "      />\n      </Box>\n      <Box sx={{display:'flex',alignItems:'center',gap:1,flexWrap:'wrap'}}>\n        {holderVm(device) && <GuestGlyph status={holderVm(device)!.vmStatus} dotBorder={theme.palette.background.paper} />}\n        <Typography variant='caption' color='text.secondary'>{holder ?? (device.vms.length ? t('status.'+status) : t('tiles.noVm'))}</Typography>\n        <Typography variant='caption' color='text.secondary' sx={{ml:'auto'}}>\n          {reading?.power ? Math.round(reading.power)+' W' : t('tiles.notMeasured')}\n        </Typography>\n      </Box>\n      <Box sx={{ display: flags.length?'flex':'none', flexWrap:'wrap', gap: 0.75, minWidth: 0 }}>\n        {flags.map(f => {\n",
     '        {holderVm(device) && <GuestGlyph status={holderVm(device)!.vmStatus} dotBorder={theme.palette.background.paper} />}'),
])
n7("src/app/(dashboard)/infrastructure/gpu/components/LoadDashboard.tsx", [
    ("\nimport { useMemo, useState } from 'react'\n\n",
     "\nimport { useMemo, useState, type ReactNode } from 'react'\n\n",
     "import { useMemo, useState, type ReactNode } from 'react'"),
    ("\nimport { useGpuLatest, useGpuSeries } from '@/components/gpu/useGpuMetrics'\nimport type { FleetScope } from '@/lib/gpu/fleet'\n",
     "\nimport { useGpuLatest, GpuReadings } from '@/components/gpu/useGpuMetrics'\nimport type { FleetScope } from '@/lib/gpu/fleet'\n",
     "import { useGpuLatest, GpuReadings } from '@/components/gpu/useGpuMetrics'"),
    ("import { readingPerDevice } from '@/lib/gpu/metricsShared'\nimport { fleetLoad, fleetTrend } from '@/lib/gpu/pressure'\nimport type { GpuReport, GpuReportDevice } from '@/lib/gpu/report'\n",
     "import { readingPerDevice } from '@/lib/gpu/metricsShared'\nimport type { GpuReport, GpuReportDevice } from '@/lib/gpu/report'\n",
     "import { readingPerDevice } from '@/lib/gpu/metricsShared'\nimport type { GpuReport, GpuReportDevice } from '@/lib/gpu/report'\n"),
    ("import GpuDetailDialog from './GpuDetailDialog'\nimport GpuTileMap from './GpuTileMap'\nimport LoadKpis from './LoadKpis'\n\n",
     "import GpuDetailDialog from './GpuDetailDialog'\nimport { GpuFleet } from './GpuFleet'\n\n",
     "import { GpuFleet } from './GpuFleet'"),
    ('  scope = {},\n  onConfigure\n}: {\n  report: GpuReport\n',
     '  scope = {},\n  onConfigure, ...props\n}: {\n  target?:string | null; review?:(id:string)=>void\n  attention?:ReactNode; details?:ReactNode; children?:ReactNode; search?:string; onSearch?:(value:string)=>void\n  report: GpuReport\n',
     '  onConfigure, ...props'),
    ("  const t = useTranslations('gpu.load')\n  const tTiles = useTranslations('gpu.tiles')\n  const locale = getDateLocale(useLocale())\n",
     "  const t = useTranslations('gpu.load')\n  const locale = getDateLocale(useLocale())\n",
     "  const t = useTranslations('gpu.load')\n  const locale = getDateLocale(useLocale())\n"),
    ("  const gpus = useMemo(() => (l?.gpus ?? []).filter(g => inScope(scope, g.connection_id, g.node)), [l, scope])\n  // The last six hours behind the figures: one read of the orchestrator's\n  // history per minute, nothing asked of Proxmox.\n  const history = useGpuSeries('6h', !!l?.configured && !!l?.enabled)\n  const trend = useMemo(() => {\n    const h = history.data\n    if (!h) return []\n    return fleetTrend(h.series.filter(s => inScope(scope, s.connectionId, s.node)), h.from, h.to, h.stepSeconds)\n  }, [history.data, scope])\n\n  if (latest.error === 'orchestrator_unavailable') {\n    return <Alert severity='warning'>{t('orchestratorUnavailable')}</Alert>\n  }\n  if (!l)\n    return latest.loading ? <LinearProgress /> : latest.error ? <Alert severity='error'>{t('loadError')}</Alert> : null\n\n  if (!l.configured || !l.enabled) {\n    return (\n      <Alert\n        severity='info'\n        icon={<i className='ri-pulse-line' />}\n        action={\n          onConfigure && (\n            <Button size='small' onClick={onConfigure}>\n              {t('configure')}\n            </Button>\n          )\n        }\n        data-testid='gpu-load-unconfigured'\n      >\n        {!l.enabled ? t('disabled') : t('notConfigured')}\n      </Alert>\n    )\n  }\n\n  // One reading per card: the host's for a card shared out as vGPUs.\n  const fleet = fleetLoad([...readingPerDevice(gpus).values(), ...gpus.filter(g => !g.deviceKey)], l.thresholds)\n  const failing = l.probes.filter(\n    p => p.status !== 'ok' && p.status !== 'not_running' && inScope(scope, p.connection_id, p.node ?? '')\n  ).length\n  const lastAt = l.at && !l.at.startsWith('0001') ? new Date(l.at) : null\n\n  return (\n    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }} data-testid='gpu-load'>\n      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>\n        <Typography variant='subtitle1' sx={{ fontWeight: 700, flex: 1 }}>\n          {t('title')}\n        </Typography>\n        {failing > 0 && (\n          <Chip\n            size='small'\n            color='warning'\n            variant='outlined'\n            icon={<i className='ri-alert-line' />}\n            label={t('probesFailing', { count: failing })}\n            onClick={onConfigure}\n          />\n        )}\n        {lastAt && (\n          <Typography variant='caption' color='text.secondary'>\n            {t('lastReading', { time: lastAt.toLocaleTimeString(locale) })}\n          </Typography>\n        )}\n      </Box>\n\n      <LoadKpis fleet={fleet} thresholds={l.thresholds} trend={trend} unit={tTiles('gib')} />\n\n      <GpuTileMap report={report} readings={gpus} thresholds={l.thresholds} onSelect={setSelected} />\n      <GpuDetailDialog\n        device={selected}\n        reading={selected ? (gpus.find(g => g.deviceKey === selected.key) ?? null) : null}\n        thresholds={l.thresholds}\n        catalog={l.vgpuTypes}\n        onClose={() => setSelected(null)}\n      />\n    </Box>\n  )\n",
     "  const gpus = useMemo(() => (l?.gpus ?? []).filter(g => inScope(scope, g.connection_id, g.node)), [l, scope])\n  const lastAt = l?.at && !l.at.startsWith('0001') ? new Date(l.at) : null\n  const failing = l?.probes.filter(p => p.status !== 'ok' && p.status !== 'not_running' && inScope(scope, p.connection_id, p.node ?? '')).length\n  const notice = latest.error ? <Alert severity='warning'>{t(latest.error === 'orchestrator_unavailable' ? 'orchestratorUnavailable' : 'loadError')}</Alert>\n    : !l ? <LinearProgress />\n    : !l.configured || !l.enabled ? (\n      <Alert severity='info' data-testid='gpu-load-unconfigured'\n        action={onConfigure && <Button size='small' onClick={onConfigure}>{t('configure')}</Button>}>\n        {!l.enabled ? t('disabled') : t('notConfigured')}\n      </Alert>\n    ) : (lastAt || failing) ? (\n      <Box sx={{display:'flex',gap:2,alignItems:'center'}}>\n        {!!failing && <Chip size='small' color='warning' variant='outlined' label={t('probesFailing',{count:failing})} onClick={onConfigure}/>}\n        {lastAt && <Typography variant='caption' color='text.secondary'>{t('lastReading',{time:lastAt.toLocaleTimeString(locale,locale==='ko-KR'?{hourCycle:'h23'}:undefined)})}</Typography>}\n      </Box>\n    ) : null\n  if (!l && latest.loading) return <LinearProgress />\n  return (\n    <GpuReadings.Provider value={latest}>\n      <GpuFleet report={report} readings={gpus} latest={l} scope={scope} notice={notice} onSelect={setSelected} {...props}/>\n      <GpuDetailDialog device={selected} reading={selected && l?.enabled && l.configured ? readingPerDevice(gpus).get(selected.key) ?? null : null}\n        thresholds={l?.thresholds ?? {util_pct:90,memory_pct:90,temp_c:85}} catalog={l?.vgpuTypes} onClose={()=>setSelected(null)} />\n    </GpuReadings.Provider>\n  )\n",
     "  const lastAt = l?.at && !l.at.startsWith('0001') ? new Date(l.at) : null"),
])
n7("src/app/(dashboard)/infrastructure/gpu/components/LoadKpis.tsx", [
    ("/** The last hours of one fleet measure, as a thin area in the tile's colour. */\nfunction Spark({ data, field, color, max }: { data: FleetTrendPoint[]; field: 'util' | 'memory' | 'power'; color: string; max?: number }) {\n  const gradient = useId().replace(/:/g, '')\n",
     "/** The last hours of one fleet measure, as a thin area in the tile's colour. */\nexport function Spark({ data, field, color, max }: { data: FleetTrendPoint[]; field: 'util' | 'memory' | 'power'; color: string; max?: number }) {\n  const gradient = useId().replace(/:/g, '')\n",
     "export function Spark({ data, field, color, max }: { data: FleetTrendPoint[]; field: 'util' | 'memory' | 'power'; color: string; max?: number }) {"),
])
n7("src/app/(dashboard)/infrastructure/gpu/components/OverviewTab.tsx", [
    ("\nimport { useMemo, useState } from 'react'\n\nimport { useTranslations } from 'next-intl'\nimport { Box, Chip, Collapse, MenuItem, TextField, Typography } from '@mui/material'\n\nimport { SMALL_SELECT_SX } from '@/components/backup/restoreDrills/DrillTargetPicker'\nimport { deviceLabel } from '@/components/gpu/GpuInventoryPanel'\nimport { attentionByKind, attentionItems, scopeReport, type GpuAttention } from '@/lib/gpu/fleet'\nimport type { GpuReport } from '@/lib/gpu/report'\n\n",
     "\nimport { useMemo, useState, type ComponentProps } from 'react'\n\nimport { useTranslations } from 'next-intl'\nimport { Box, Chip, Collapse, Typography } from '@mui/material'\n\nimport { deviceLabel } from '@/components/gpu/GpuInventoryPanel'\nimport { attentionByKind, attentionItems, type GpuAttention } from '@/lib/gpu/fleet'\n\n",
     "import { useMemo, useState, type ComponentProps } from 'react'"),
    ("\nexport default function OverviewTab({ report, onConfigure }: { report: GpuReport; onConfigure?: () => void }) {\n  const t = useTranslations('gpu')\n  const [connId, setConnId] = useState('')\n  const [node, setNode] = useState('')\n\n  const clusters = useMemo(\n    () =>\n      [...new Map(report.devices.filter(d => d.kind === 'gpu').map(d => [d.connId, d.connectionName])).entries()].sort(\n        (a, b) => a[1].localeCompare(b[1])\n      ),\n    [report]\n  )\n  const nodes = useMemo(\n    () =>\n      [\n        ...new Set(report.devices.filter(d => d.kind === 'gpu' && (!connId || d.connId === connId)).map(d => d.node))\n      ].sort((a, b) => a.localeCompare(b)),\n    [report, connId]\n  )\n  const scope = useMemo(() => ({ connId: connId || null, node: node || null }), [connId, node])\n  const scoped = useMemo(() => scopeReport(report, scope), [report, scope])\n  const attention = useMemo(() => attentionByKind(attentionItems(scoped)), [scoped])\n  const [openKind, setOpenKind] = useState<GpuAttention['kind'] | null>(null)\n  const openGroup = attention.find(g => g.kind === openKind)\n  const hasGpu = report.devices.some(d => d.kind === 'gpu')\n\n  return (\n    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }} data-testid='gpu-overview'>\n      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }} data-testid='gpu-overview-bar'>\n        <AttentionChips groups={attention} open={openKind} onToggle={k => setOpenKind(o => (o === k ? null : k))} />\n        <Box sx={{ flex: 1 }} />\n        {clusters.length > 1 && (\n          <TextField\n            select\n            size='small'\n            label={t('page.filterCluster')}\n            value={connId}\n            onChange={e => {\n              setConnId(e.target.value)\n              setNode('')\n            }}\n            sx={{ minWidth: 170, ...SMALL_SELECT_SX }}\n            slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}\n          >\n            <MenuItem value=''>{t('page.allClusters')}</MenuItem>\n            {clusters.map(([id, name]) => (\n              <MenuItem key={id} value={id}>\n                {name}\n              </MenuItem>\n            ))}\n          </TextField>\n        )}\n        {nodes.length > 1 && (\n          <TextField\n            select\n            size='small'\n            label={t('colNode')}\n            value={node}\n            onChange={e => setNode(e.target.value)}\n            sx={{ minWidth: 150, ...SMALL_SELECT_SX }}\n            slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}\n          >\n            <MenuItem value=''>{t('page.allNodes')}</MenuItem>\n            {nodes.map(n => (\n              <MenuItem key={n} value={n}>\n                {n}\n              </MenuItem>\n            ))}\n          </TextField>\n        )}\n      </Box>\n      <Collapse in={!!openGroup} unmountOnExit>\n        <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 2 }}>\n          {openGroup?.items.map(item => (\n            <AttentionRow key={item.key} item={item} />\n          ))}\n        </Box>\n      </Collapse>\n      {/* No GPU at all: say so and how they are found, rather than ask to configure a load to read. */}\n      {hasGpu ? (\n        <LoadDashboard report={scoped} scope={scope} onConfigure={onConfigure} />\n      ) : (\n        <NoGpu consoles={report.devices.filter(d => d.kind === 'console').length} />\n      )}\n    </Box>\n",
     "\nexport default function OverviewTab({ report, ...props }: ComponentProps<typeof LoadDashboard>) {\n  const attention = useMemo(() => attentionByKind(attentionItems(report)), [report])\n  const [openKind, setOpenKind] = useState<GpuAttention['kind'] | null>(null)\n  const openGroup = attention.find(g => g.kind === openKind)\n  const chips = <AttentionChips groups={attention} open={openKind} onToggle={k => setOpenKind(o => (o === k ? null : k))} />\n  const details = (\n    <Collapse in={!!openGroup} unmountOnExit>\n      {openGroup?.items.map(item => <AttentionRow key={item.key} item={item} />)}\n    </Collapse>\n  )\n  return (\n    <Box data-testid='gpu-overview'>\n      {report.devices.some(d => d.kind === 'gpu') ? (\n        <LoadDashboard report={report} {...props} attention={chips} details={details} />\n      ) : <>\n        {chips}{details}\n        <NoGpu consoles={report.devices.filter(d => d.kind === 'console').length} />\n      </>}\n    </Box>\n",
     'export default function OverviewTab({ report, ...props }: ComponentProps<typeof LoadDashboard>) {'),
])
n7("src/app/(dashboard)/infrastructure/gpu/components/WorkloadsTab.tsx", [
    ("\nimport { useMemo, useState } from 'react'\n\n",
     "\nimport { useMemo, useState, type ReactNode } from 'react'\n\n",
     "import { useMemo, useState, type ReactNode } from 'react'"),
    ("\nimport { GuestGlyph, NodeGlyph, Pager, Section, deviceLabel, usePaged } from '@/components/gpu/GpuInventoryPanel'\nimport GpuGauge, { gaugeTone } from '@/components/gpu/GpuGauge'\n",
     "\nimport { GuestGlyph, NodeGlyph, Pager, deviceLabel, usePaged } from '@/components/gpu/GpuInventoryPanel'\nimport GpuGauge, { gaugeTone } from '@/components/gpu/GpuGauge'\n",
     "import { GuestGlyph, NodeGlyph, Pager, deviceLabel, usePaged } from '@/components/gpu/GpuInventoryPanel'"),
    ("import GpuFilters, { NO_FILTER, matchesSearch, type GpuFilterState } from './GpuFilters'\nimport { KpiFrame, KpiHead } from './LoadKpis'\nimport { shortModel } from './GpuTileMap'\n",
     "import GpuFilters, { NO_FILTER, matchesSearch, type GpuFilterState } from './GpuFilters'\nimport { Panel } from '@/components/moavi/glance/Glance'\nimport { shortModel } from './GpuTileMap'\n",
     "import { Panel } from '@/components/moavi/glance/Glance'"),
    ("// VM (rest), GPU, state, place, uptime, load, GPU memory, actions.\nconst COLUMNS = 'minmax(0, 1.3fr) minmax(0, 1fr) 170px minmax(0, 1fr) 90px 130px 150px 76px'\nconst DEFAULT_THRESHOLDS = { util_pct: 90, memory_pct: 90, temp_c: 85 }\n",
     "// VM (rest), GPU, state, place, uptime, load, GPU memory, actions.\nconst COLUMNS = '1.2fr 1.3fr 1.25fr 1.2fr .8fr 1fr 1fr 76px'\nconst DEFAULT_THRESHOLDS = { util_pct: 90, memory_pct: 90, temp_c: 85 }\n",
     "const COLUMNS = '1.2fr 1.3fr 1.25fr 1.2fr .8fr 1fr 1fr 76px'"),
    ("        display: 'grid',\n        gridTemplateColumns: { xs: '1fr', md: COLUMNS },\n        gap: 1.5,\n",
     "        display: 'grid',\n        gridTemplateColumns: { xs: '1fr', lg: COLUMNS },\n        '& > *': {minWidth:0,flexWrap:'wrap'}, '& .MuiTypography-root': {whiteSpace:'normal'},\n        gap: 1.5,\n",
     "        gridTemplateColumns: { xs: '1fr', lg: COLUMNS },"),
    ("        <NodeGlyph online dark={dark} dotBorder={dotBorder} />\n        <Typography variant='body2' noWrap sx={{ minWidth: 0, flexShrink: w.pool ? 0 : 1 }}>{showCluster ? `${w.connectionName} · ${w.node}` : w.node}</Typography>\n        {w.pool && (\n",
     "        <NodeGlyph online dark={dark} dotBorder={dotBorder} />\n        <Typography variant='body2' noWrap sx={{ minWidth: 0, flexShrink: 1 }}>{showCluster ? `${w.connectionName} · ${w.node}` : w.node}</Typography>\n        {w.pool && (\n",
     "        <Typography variant='body2' noWrap sx={{ minWidth: 0, flexShrink: 1 }}>{showCluster ? `${w.connectionName} · ${w.node}` : w.node}</Typography>"),
    (' */\nexport function WorkloadFilters({ report, value, onChange }: { report: GpuReport; value: GpuFilterState; onChange: (next: GpuFilterState) => void }) {\n  const t = useTranslations()\n',
     ' */\nexport function WorkloadFilters({ report, value, onChange, hideCluster }: { hideCluster?: boolean; report: GpuReport; value: GpuFilterState; onChange: (next: GpuFilterState) => void }) {\n  const t = useTranslations()\n',
     'export function WorkloadFilters({ report, value, onChange, hideCluster }: { hideCluster?: boolean; report: GpuReport; value: GpuFilterState; onChange: (next: GpuFilterState) => void }) {'),
    ('      onChange={onChange}\n      clusters={clusters}\n      statuses={STATUSES.map(s => ({ value: s, label: t(`gpu.page.vmStatus.${s}`) }))}\n',
     '      onChange={onChange}\n      clusters={hideCluster ? [] : clusters}\n      statuses={STATUSES.map(s => ({ value: s, label: t(`gpu.page.vmStatus.${s}`) }))}\n',
     '      clusters={hideCluster ? [] : clusters}'),
    (' */\nexport default function WorkloadsTab({ report, filter = NO_FILTER }: { report: GpuReport; filter?: GpuFilterState }) {\n  const t = useTranslations()\n',
     ' */\nexport default function WorkloadsTab({ report, filter = NO_FILTER, controls }: { controls?: ReactNode; report: GpuReport; filter?: GpuFilterState }) {\n  const t = useTranslations()\n',
     'export default function WorkloadsTab({ report, filter = NO_FILTER, controls }: { controls?: ReactNode; report: GpuReport; filter?: GpuFilterState }) {'),
    ("    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }} data-testid='gpu-workloads'>\n      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 1.5 }}>\n        {kpis.map(k => (\n          <KpiFrame key={k.testId} testId={k.testId} color={k.color}>\n            <KpiHead icon={k.icon} color={k.color} label={k.label} />\n            <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.75 }}>\n              <Typography variant='h5' sx={{ fontWeight: 700 }}>{k.value}</Typography>\n              <Typography variant='caption' color='text.secondary'>{k.sub}</Typography>\n            </Box>\n          </KpiFrame>\n        ))}\n      </Box>\n      <Section title={t('gpu.page.tabs.workloads')} icon='ri-computer-line' right={<Typography variant='caption' color='text.secondary'>{rows.length}</Typography>}>\n        {rows.length ? (\n          <Box>\n            <Box sx={{ display: { xs: 'none', md: 'grid' }, gridTemplateColumns: COLUMNS, gap: 1.5, px: 1.5, py: 0.75, borderBottom: 1, borderColor: 'divider' }}>\n              <Typography {...head}>{t('gpu.colVm')}</Typography>\n",
     "    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }} data-testid='gpu-workloads'>\n      <Panel id='workloads' title={t('gpu.page.tabs.workloads')} icon='ri-computer-line' count={rows.length} actions={controls}>\n        <Box sx={{ display:'flex', flexWrap:'wrap', gap:3, px:4, py:2, fontSize:12, color:'text.secondary' }}>\n          {kpis.map(k => <span key={k.testId} data-testid={k.testId} title={k.sub}>{k.label} <b>{k.value}</b>{k.testId==='gpu-workloads-vms' && ' · '+k.sub}</span>)}\n          <span>{t('gpuGlance.shared',{count:report.devices.filter(d=>d.vgpu?.mode==='sriov').length})}</span>\n        </Box>\n        {rows.length ? (\n          <Box>\n            <Box sx={{ display: { xs: 'none', lg: 'grid' }, bgcolor:'action.hover', gridTemplateColumns: COLUMNS, gap: 1.5, px: 1.5, py: 0.75, borderBottom: 1, borderColor: 'divider' }}>\n              <Typography {...head}>{t('gpu.colVm')}</Typography>\n",
     "      <Panel id='workloads' title={t('gpu.page.tabs.workloads')} icon='ri-computer-line' count={rows.length} actions={controls}>"),
    ('        )}\n      </Section>\n      <VgpuDetailDialog\n',
     '        )}\n      </Panel>\n      <VgpuDetailDialog\n',
     '      </Panel>'),
])
n7("src/app/(dashboard)/infrastructure/gpu/gpuPage.test.tsx", [
    ("    expect(screen.getByText('1 target not read')).toBeTruthy()\n    expect(screen.queryByTestId('gpu-line-chart')).toBeNull()\n    const card = screen.getByTestId('gpu-card')\n",
     "    expect(screen.getByText('1 target not read')).toBeTruthy()\n    expect(await screen.findAllByTestId('gpu-line-chart')).toHaveLength(2)\n    fireEvent.click(screen.getByRole('button', { name: 'Temperature and power trends' }))\n    expect(screen.getAllByTestId('gpu-line-chart')).toHaveLength(4)\n    const card = screen.getByTestId('gpu-card')\n",
     "    expect(await screen.findAllByTestId('gpu-line-chart')).toHaveLength(2)"),
    ("    await screen.findByTestId('gpu-load')\n    expect(screen.getByTestId('gpu-load-util').textContent).toContain('0 %')\n  })\n",
     "    await screen.findByTestId('gpu-load')\n    expect(screen.getByTestId('gpu-load-util').textContent).toContain('No data')\n  })\n",
     "    expect(screen.getByTestId('gpu-load-util').textContent).toContain('No data')"),
    ("    expect(JSON.parse(post![1].body)).toEqual({ action: 'attach', deviceKey: 'c1:n1:0000:03:00', vmid: '9020', profile: 'nvidia-665' })\n  })\n})\n\n",
     "    expect(JSON.parse(post![1].body)).toEqual({ action: 'attach', deviceKey: 'c1:n1:0000:03:00', vmid: '9020', profile: 'nvidia-665' })\n  })\n})\n\n\ndescribe('GPU overview cards', () => {\n  it('shares search, keeps detail actions and scrolls to the requested card after the readings arrive', async () => {\n    renderWithProviders(\n      <OverviewTab report={REPORT} target='workloads'>\n        <WorkloadsTab report={REPORT}/>\n      </OverviewTab>\n    )\n    await screen.findByTestId('gpu-workloads')\n    await waitFor(()=>expect(document.activeElement?.id).toBe('workloads'))\n    expect(fetchMock.mock.calls.filter(([url])=>url.includes('/metrics/latest'))).toHaveLength(1)\n    const input=screen.getByRole('searchbox')\n    fireEvent.change(input,{target:{value:'unmatched'}})\n    expect(screen.queryByTestId('gpu-card')).toBeNull()\n    fireEvent.click(screen.getByText('Reset filters'))\n    expect(screen.getByTestId('gpu-card')).toBeTruthy()\n  })\n})\n",
     "describe('GPU overview cards', () => {"),
])
n7("src/app/(dashboard)/infrastructure/gpu/page.tsx", [
    ("\nimport { useRouter, useSearchParams } from 'next/navigation'\n\nimport { useTranslations } from 'next-intl'\nimport { Alert, Box, Button, CircularProgress, IconButton, Tab, Tabs, Tooltip } from '@mui/material'\n\nimport EnterpriseGuard from '@/components/guards/EnterpriseGuard'\n",
     "\nimport { useSearchParams } from 'next/navigation'\n\nimport { useTranslations } from 'next-intl'\nimport { Alert, Box, Button, CircularProgress, Select, MenuItem } from '@mui/material'\n\nimport { PageBar, Panel, stack } from '@/components/moavi/glance/Glance'\nimport { scopeReport } from '@/lib/gpu/fleet'\nimport EnterpriseGuard from '@/components/guards/EnterpriseGuard'\n",
     "import { useSearchParams } from 'next/navigation'"),
    ("import { NO_FILTER, type GpuFilterState } from './components/GpuFilters'\n\ntype TabId = 'overview' | 'vgpu' | 'profiles' | 'workloads'\n\nconst TABS: TabId[] = ['overview', 'workloads']\n\n/**\n",
     "import { NO_FILTER, type GpuFilterState } from './components/GpuFilters'\n\n/**\n",
     "import { NO_FILTER, type GpuFilterState } from './components/GpuFilters'\n\n/**\n"),
    ("  const tg = useTranslations('gpu')\n  const router = useRouter()\n  const searchParams = useSearchParams()\n",
     "  const tg = useTranslations('gpu')\n  const tr = useTranslations('gpuGlance')\n  const searchParams = useSearchParams()\n",
     "  const tr = useTranslations('gpuGlance')"),
    ("\n  // The vGPU tab shows once a card of the provider's clusters is in vGPU mode.\n  const cardsInVgpu = useMemo(() => (report ? vgpuCards(report) : []), [report])\n  const hasVgpu = cardsInVgpu.length > 0\n  // Without any GPU, the workloads tab would only list zeros: the overview says why.\n  const hasGpu = !!report?.devices.some(d => d.kind === 'gpu')\n  const providerTabs: TabId[] = hasVgpu ? ['overview', 'vgpu', 'profiles', 'workloads'] : hasGpu ? TABS : ['overview']\n  const tabs: TabId[] = providerTabs\n  const requested = searchParams.get('tab') as TabId | null\n  const tab: TabId = requested && tabs.includes(requested) ? requested : tabs[0]\n\n",
     "\n  const [connId, setConnId] = useState('')\n  const [node, setNode] = useState('')\n  const scope = useMemo(() => ({connId, node}), [connId, node])\n  const scoped = useMemo(() => report && scopeReport(report, scope), [report, scope])\n  const physical = report?.devices.filter(d => d.kind === 'gpu') ?? []\n  const clusters = new Map(physical.map(d => [d.connId,d.connectionName]))\n  const nodes = [...new Set(physical.filter(d=>!connId||d.connId===connId).map(d=>d.node))].sort()\n  const cards = scoped ? vgpuCards(scoped) : []\n  const requested = searchParams.get('tab')\n  const [vgpu, setVgpu] = useState(requested==='vgpu')\n  const [profiles, setProfiles] = useState(requested==='profiles')\n  useEffect(() => {\n    if (requested === 'vgpu') setVgpu(true)\n    if (requested === 'profiles') setProfiles(true)\n  }, [requested])\n  const reload = () => { refresh(); setSettingsVersion(v=>v+1) }\n\n",
     "  const [connId, setConnId] = useState('')"),
    ("      <GpuActionsContext.Provider value={actions}>\n      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, px: 1.5 /* MOAVI: 좌우 여백 */ }} data-testid='gpu-page'>\n        {/* Title and subtitle live in the top bar (setPageInfo), like the other Infrastructure pages. */}\n        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, borderBottom: 1, borderColor: 'divider' }}>\n          <Tabs value={report ? tab : false} onChange={(_, next: TabId) => router.replace(`?tab=${next}`)} sx={{ flex: 1, minWidth: 0 }}>\n            {tabs.map(id => <Tab key={id} value={id} label={t(`tabs.${id}`)} disabled={!report} />)}\n          </Tabs>\n          {canConfigure && (\n",
     "      <GpuActionsContext.Provider value={actions}>\n      <Box id='overview' sx={{...stack, px: 1.5 /* MOAVI: 좌우 여백 */}} data-testid='gpu-page'>\n        <PageBar title='GPU' at={report ? new Date(report.generatedAt) : null} busy={loading} refresh={reload}>\n          <Select size='small' sx={{ maxWidth: 185 }} displayEmpty value={connId} inputProps={{'aria-label':t('filterCluster')}}\n            onChange={e=>{setConnId(e.target.value);setNode('')}}>\n            <MenuItem value=''>{t('allClusters')}</MenuItem>\n            {[...clusters].map(([id,name])=><MenuItem key={id} value={id}>{name}</MenuItem>)}\n          </Select>\n          <Select size='small' sx={{ maxWidth: 165 }} displayEmpty value={node} inputProps={{'aria-label':tg('colNode')}} onChange={e=>setNode(e.target.value)}>\n            <MenuItem value=''>{t('allNodes')}</MenuItem>\n            {nodes.map(n=><MenuItem key={n} value={n}>{n}</MenuItem>)}\n          </Select>\n          {canConfigure && (\n",
     "      <Box id='overview' sx={{...stack, px: 1.5 /* MOAVI: 좌우 여백 */}} data-testid='gpu-page'>"),
    ("          )}\n          {currentTenant?.id === 'default' && <MoaviGpuHostButton />}{/* MOAVI: vGPU 호스트 준비 */}\n          {tab === 'profiles' && <ProfilesToggle value={allProfiles} onChange={setAllProfiles} />}\n          {tab === 'vgpu' && canAct && hasVgpu && <VgpuAttachButton cards={cardsInVgpu} onPick={setAttachDevice} />}\n          <Button\n            size='small'\n            variant='outlined'\n            onClick={refresh}\n            disabled={loading}\n            startIcon={loading ? <CircularProgress size={14} /> : <i className='ri-refresh-line' />}\n          >\n            {tg('refresh')}\n          </Button>\n        </Box>\n\n        {error && <Alert severity='error'>{tg('loadError')}: {error}</Alert>}\n        {tab === 'workloads' && report && ( /* MOAVI: 필터는 탭 아래 줄 */\n          <Box sx={{ '& > div': { flexWrap: { xs: 'wrap', md: 'nowrap' } } }}>\n            <WorkloadFilters report={report} value={workloadFilter} onChange={setWorkloadFilter} />\n          </Box>\n        )}\n\n        {report ? (\n          <>\n            {tab === 'overview' && (\n              <OverviewTab key={settingsVersion} report={report} onConfigure={canConfigure ? () => setSettingsOpen(true) : undefined} />\n            )}\n            {tab === 'vgpu' && <VgpuTab report={report} />}\n            {tab === 'profiles' && <ProfilesTab report={report} showAll={allProfiles} />}\n            {tab === 'workloads' && <WorkloadsTab report={report} filter={workloadFilter} />}\n          </>\n        ) : (\n          !error && (\n            <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>\n              <CircularProgress size={28} />\n            </Box>\n          )\n        )}\n      </Box>\n",
     "          )}\n          {currentTenant?.id === 'default' && <MoaviGpuHostButton />}\n          {canAct && <VgpuAttachButton cards={cards} onPick={setAttachDevice} />}\n        </PageBar>\n        {error && <Alert severity='error'>{tg('loadError')}: {error}</Alert>}\n        {scoped ? (\n          <OverviewTab key={settingsVersion} report={scoped} scope={scope} onConfigure={canConfigure ? () => setSettingsOpen(true) : undefined}\n            target={requested && ['overview','vgpu','profiles','workloads'].includes(requested) ? requested : null}\n            review={search=>setWorkloadFilter({...NO_FILTER,search,status:'stopped'})}\n            search={workloadFilter.search} onSearch={search=>setWorkloadFilter(prev=>({...prev,search}))}>\n            {/* MOAVI: 필터는 탭 아래 줄 대신 워크로드 제목에 배치 */}\n            <WorkloadsTab report={scoped} filter={workloadFilter}\n              controls={<WorkloadFilters report={scoped} value={workloadFilter} onChange={setWorkloadFilter} hideCluster />} />\n            {!!cards.length && <>\n              <Panel id='vgpu' title={tr('vgpu')} icon='ri-share-line' count={scoped.allocations.filter(a=>a.kind==='gpu' && a.mdev).length}\n                hint={tr('shared',{count:cards.length})} open={vgpu} toggle={()=>setVgpu(v=>!v)}>\n                <Box sx={{p:3}}><VgpuTab report={scoped} /></Box>\n              </Panel>\n              <Panel id='profiles' title={tr('profiles')} icon='ri-stack-line' open={profiles} toggle={()=>setProfiles(v=>!v)}\n                actions={profiles && <ProfilesToggle value={allProfiles} onChange={setAllProfiles} />}>\n                <Box sx={{p:3}}><ProfilesTab report={scoped} showAll={allProfiles} /></Box>\n              </Panel>\n            </>}\n          </OverviewTab>\n        ) : !error && <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress size={28} /></Box>}\n      </Box>\n",
     '          {canAct && <VgpuAttachButton cards={cards} onPick={setAttachDevice} />}'),
])
n7("src/components/gpu/useGpuMetrics.ts", [
    ("\nimport { useCallback, useEffect, useRef, useState } from 'react'\n\n",
     "\nimport { createContext, useContext, useCallback, useEffect, useRef, useState } from 'react'\n\n",
     "import { createContext, useContext, useCallback, useEffect, useRef, useState } from 'react'"),
    ("/** The latest GPU readings, re-read every 30 s (the collector reads every minute by default). */\nexport function useGpuLatest(enabled = true) {\n  return usePolled<GpuLatest>(enabled ? '/api/v1/gpu/metrics/latest' : null, 30_000)\n}\n",
     "/** The latest GPU readings, re-read every 30 s (the collector reads every minute by default). */\nexport const GpuReadings = createContext<(State<GpuLatest> & { refresh: () => void }) | null>(null)\n\nexport function useGpuLatest(enabled = true) {\n  const shared = useContext(GpuReadings)\n  const local = usePolled<GpuLatest>(enabled && !shared ? '/api/v1/gpu/metrics/latest' : null, 30_000)\n  return enabled && shared ? shared : local\n}\n",
     'export const GpuReadings = createContext<(State<GpuLatest> & { refresh: () => void }) | null>(null)'),
])
_gpuGlance = {'review': ['해제 검토', 'Review release'], 'physical': ['물리 GPU', 'Physical GPUs'], 'unit': ['개', ''], 'held': ['사용 중 {used} · 점유 {held} · 여유 {free}', 'Active {used} · Held {held} · Free {free}'], 'avg': ['평균 부하', 'Average load'], 'vram': ['메모리 사용', 'Memory used'], 'capacity': ['측정 용량 {size} GiB', 'Measured capacity {size} GiB'], 'power': ['소비 전력', 'Power'], 'sum': ['측정한 GPU 합계', 'Total measured power'], 'temp': ['최고 온도', 'Peak temperature'], 'hot': ['과열 {count}개 · 기준 {limit}°C', 'Hot {count} · Limit {limit}°C'], 'memoryAlert': ['메모리 {value}% 사용', 'Memory {value}% used'], 'idle': ['중지된 VM이 GPU 점유', 'Stopped VM holding a GPU'], 'busy': ['GPU 부하 {value}%', 'GPU load {value}%'], 'map': ['GPU 맵', 'GPU map'], 'saturated': ['고부하', 'High load'], 'memory-pressure': ['메모리 부족', 'Low memory'], 'throttled': ['과열 및 성능 제한', 'Heat or thermal slowdown'], 'nodes': ['노드별 묶기', 'Group by node'], 'models': ['모델별 묶기', 'Group by model'], 'find': ['GPU · VM · 노드 검색', 'Search GPU, VM or node'], 'util': ['평균 GPU 부하 (%)', 'Average GPU load (%)'], 'memory': ['사용 중인 GPU 메모리 (%)', 'GPU memory used (%)'], 'more': ['온도와 전력 추이', 'Temperature and power trends'], 'vgpu': ['vGPU 할당', 'vGPU allocations'], 'profiles': ['vGPU 프로필', 'vGPU profiles'], 'shared': ['공유 카드 {count}개', 'Shared cards {count}'], 'allocated': ['중지 · 점유', 'Stopped · Held'], 'pass': ['패스스루', 'Passthrough']}
for _lang in ("ko", "en", "de", "es", "fr", "zh-CN"):
    _words = {k: v[0 if _lang == "ko" else 1] for k, v in _gpuGlance.items()}
    _section = _json.dumps({"gpuGlance": _words}, ensure_ascii=False, indent=2)[1:-2]
    n7("src/messages/" + _lang + ".json", [("{\n", "{" + _section + ",\n", '"gpuGlance": {')])

# ==== MOAVI templates 한눈에 ====
n7("src/app/(dashboard)/automation/templates/page.tsx", [
    ("import { useSearchParams, useRouter } from 'next/navigation'\nimport { Box, Card, Tab, Tabs } from '@mui/material'\n\n",
     "import { useSearchParams, useRouter } from 'next/navigation'\nimport { Box } from '@mui/material'\n\n",
     "import { Box } from '@mui/material'"),
    ("import type { CloudImage } from '@/lib/templates/cloudImages'\nimport { ImageCatalogTab, BlueprintsTab, DeploymentsTab, DeployWizard } from '@/components/templates'\nimport { TableSkeleton } from '@/components/skeletons'\n",
     "import type { CloudImage } from '@/lib/templates/cloudImages'\nimport TemplateOverview from '@/components/templates/TemplateOverview'\nimport { DeployWizard } from '@/components/templates'\nimport { TableSkeleton } from '@/components/skeletons'\n",
     "import TemplateOverview from '@/components/templates/TemplateOverview'"),
    ('  const [mounted, setMounted] = useState(false)\n  const [tab, setTab] = useState(0)\n\n',
     '  const [mounted, setMounted] = useState(false)\n  const [revision, setRevision] = useState(0)\n  const reload = useCallback(() => setRevision(n => n+1), [])\n\n',
     '  const [revision, setRevision] = useState(0)'),
    ("\n  useEffect(() => {\n    const depId = searchParams?.get('deployment')\n",
     "\n  const resume = useCallback((id: string) => {\n    setResumeDeploymentId(id)\n    setSelectedImage(null)\n    setSelectedBlueprint(null)\n    setWizardOpen(true)\n  }, [])\n\n  useEffect(() => {\n    const depId = searchParams?.get('deployment')\n",
     '  const resume = useCallback((id: string) => {'),
    ("    if (!depId) return\n    setResumeDeploymentId(depId)\n    setSelectedImage(null)\n    setSelectedBlueprint(null)\n    setWizardOpen(true)\n    // Strip the query param so a second mount (back-button) doesn't\n",
     "    if (!depId) return\n    resume(depId)\n    // Strip the query param so a second mount (back-button) doesn't\n",
     '    resume(depId)'),
    ("    router.replace(url.pathname + (url.search || ''), { scroll: false })\n  }, [searchParams, router])\n\n",
     "    router.replace(url.pathname + (url.search || ''), { scroll: false })\n  }, [searchParams, router, resume])\n\n",
     '  }, [searchParams, router, resume])'),
    ('    setResumeDeploymentId(null)\n  }, [])\n\n',
     '    setResumeDeploymentId(null)\n    reload()\n  }, [reload])\n\n',
     '    reload()'),
    ('  return (\n    <Box sx={{ display: \'flex\', flexDirection: \'column\', gap: 2, height: \'100%\' }}>\n      <Card variant="outlined" sx={{ flex: 1, display: \'flex\', flexDirection: \'column\', minHeight: 0 }}>\n        <Box sx={{ borderBottom: 1, borderColor: \'divider\' }}>\n          <Tabs value={tab} onChange={(_, v) => setTab(v)}>\n            <Tab\n              label={t(\'templates.tabs.catalog\')}\n              icon={<i className="ri-cloud-line" style={{ fontSize: 18 }} />}\n              iconPosition="start"\n              sx={{ minHeight: 48 }}\n            />\n            <Tab\n              label={t(\'templates.tabs.blueprints\')}\n              icon={<i className="ri-draft-line" style={{ fontSize: 18 }} />}\n              iconPosition="start"\n              sx={{ minHeight: 48 }}\n            />\n            <Tab\n              label={t(\'templates.tabs.deployments\')}\n              icon={<i className="ri-rocket-2-line" style={{ fontSize: 18 }} />}\n              iconPosition="start"\n              sx={{ minHeight: 48 }}\n            />\n          </Tabs>\n        </Box>\n\n        <Box sx={{ flex: 1, display: \'flex\', flexDirection: \'column\', minHeight: 0, overflow: \'auto\' }}>\n          {tab === 0 && <ImageCatalogTab onDeploy={canCreate ? handleDeployImage : undefined} />}\n          {tab === 1 && <BlueprintsTab onDeploy={canCreate ? handleDeployBlueprint : undefined} />}\n          {tab === 2 && <DeploymentsTab onRetry={canCreate ? handleRetryDeployment : undefined} />}\n        </Box>\n      </Card>\n\n      <DeployWizard\n',
     "  return (\n    <Box>\n      <TemplateOverview tab={searchParams?.get('tab')} revision={revision} reload={reload} resume={resume}\n        onImage={canCreate ? handleDeployImage : undefined}\n        onBlueprint={canCreate ? handleDeployBlueprint : undefined}\n        onRetry={canCreate ? handleRetryDeployment : undefined}\n      />\n      <DeployWizard\n",
     '    <Box>'),
])
n7("src/components/templates/BlueprintsTab.tsx", [
    ("import { useCallback, useEffect, useMemo, useState } from 'react'\nimport { useTranslations } from 'next-intl'\nimport {\n  Box,\n  Button,\n",
     "import { useCallback, useEffect, useMemo, useState } from 'react'\nimport { useLocale, useTranslations } from 'next-intl'\nimport {\n  Box, Alert,\n  Button,\n",
     "import { useLocale, useTranslations } from 'next-intl'"),
    ("} from '@mui/material'\nimport { DataGrid, GridColDef } from '@mui/x-data-grid'\n\n",
     "} from '@mui/material'\nimport type { GridColDef } from '@mui/x-data-grid'\nimport TemplateGrid from './TemplateGrid'\n\n",
     "import type { GridColDef } from '@mui/x-data-grid'"),
    ('interface BlueprintsTabProps {\n  onDeploy?: (blueprint: Blueprint) => void\n',
     'interface BlueprintsTabProps {\n  revision?:number\n  onCount?:(count:number)=>void\n  createRequest?:number\n  onDeploy?: (blueprint: Blueprint) => void\n',
     '  revision?:number'),
    ('\nexport default function BlueprintsTab({ onDeploy }: BlueprintsTabProps) {\n  const t = useTranslations()\n  const { showToast } = useToast()\n',
     '\nexport default function BlueprintsTab({ onDeploy, revision, onCount, createRequest }: BlueprintsTabProps) {\n  const t = useTranslations()\n  const locale = useLocale()\n  const [failed,setFailed] = useState(false)\n  const { showToast } = useToast()\n',
     'export default function BlueprintsTab({ onDeploy, revision, onCount, createRequest }: BlueprintsTabProps) {'),
    ('      .then(res => {\n        setBlueprints(res.data || [])\n        setLoading(false)\n      })\n      .catch(() => setLoading(false))\n  }, [])\n\n  useEffect(() => { fetchBlueprints() }, [fetchBlueprints])\n\n',
     '      .then(res => {\n        if(!Array.isArray(res.data)) throw new Error()\n        setFailed(false)\n        setBlueprints(res.data)\n        onCount?.(res.data.length)\n        setLoading(false)\n      })\n      .catch(() => {setLoading(false);setFailed(true)})\n  }, [onCount])\n\n  useEffect(() => { fetchBlueprints() }, [fetchBlueprints,revision])\n\n',
     '        if(!Array.isArray(res.data)) throw new Error()'),
    ('\n  const handleDialogClose = useCallback((saved?: boolean) => {\n',
     '\n  useEffect(() => {\n    if(createRequest && canManage) handleCreate()\n  }, [createRequest, canManage, handleCreate])\n\n  const handleDialogClose = useCallback((saved?: boolean) => {\n',
     '    if(createRequest && canManage) handleCreate()'),
    ('      flex: 1,\n      minWidth: 180,\n      renderCell: (p) => (\n',
     '      flex: 1,\n      minWidth: 100,\n      renderCell: (p) => (\n',
     '      minWidth: 100,'),
    ("      headerName: t('templates.blueprints.image'),\n      width: 160,\n      renderCell: (p) => (\n",
     "      headerName: t('templates.blueprints.image'),\n      flex: 1, minWidth: 88,\n      renderCell: (p) => (\n",
     "      headerName: t('templates.blueprints.image'),\n      flex: 1, minWidth: 88,\n      renderCell: (p) => (\n"),
    ("      headerName: t('templates.deploy.hardware.title'),\n      width: 200,\n      renderCell: (p) => {\n",
     "      headerName: t('templates.deploy.hardware.title'),\n      flex: 1, minWidth: 88,\n      renderCell: (p) => {\n",
     "      headerName: t('templates.deploy.hardware.title'),\n      flex: 1, minWidth: 88,\n      renderCell: (p) => {\n"),
    ("      headerName: t('common.tags'),\n      width: 160,\n      renderCell: (p) => {\n",
     "      headerName: t('common.tags'),\n      flex: 1, minWidth: 88,\n      renderCell: (p) => {\n",
     "      headerName: t('common.tags'),\n      flex: 1, minWidth: 88,\n      renderCell: (p) => {\n"),
    ("      headerName: t('templates.catalog.visibilityLabel'),\n      width: 170,\n      sortable: false,\n",
     "      headerName: t('templates.catalog.visibilityLabel'),\n      flex: 1, minWidth: 88,\n      sortable: false,\n",
     "      headerName: t('templates.catalog.visibilityLabel'),\n      flex: 1, minWidth: 88,\n      sortable: false,\n"),
    ('      headerName: t(\'common.created\'),\n      width: 140,\n      renderCell: (p) => (\n        <Typography variant="caption" sx={{ color: \'text.secondary\' }}>\n          {new Date(p.value).toLocaleDateString()}\n        </Typography>\n',
     '      headerName: t(\'common.created\'),\n      flex: 1, minWidth: 88,\n      renderCell: (p) => (\n        <Typography variant="caption" sx={{ color: \'text.secondary\' }}>\n          {new Date(p.value).toLocaleDateString(locale)}\n        </Typography>\n',
     '          {new Date(p.value).toLocaleDateString(locale)}'),
    ("      headerName: t('common.actions'),\n      width: 140,\n      sortable: false,\n",
     "      headerName: t('common.actions'),\n      width: 158,\n      sortable: false,\n",
     '      width: 158,'),
    ('    },\n  ], [t, onDeploy, handleEdit, handleDelete, canManage, isProvider])\n\n  if (!loading && blueprints.length === 0) {\n',
     "    },\n  ], [t, onDeploy, handleEdit, handleDelete, canManage, isProvider, locale])\n\n  const error = failed && <Alert severity='error' action={<Button onClick={fetchBlueprints}>{t('common.retry')}</Button>}>{t('templateGlance.failedRead')}</Alert>\n  if (!loading && blueprints.length === 0) {\n",
     '  ], [t, onDeploy, handleEdit, handleDelete, canManage, isProvider, locale])'),
    ('      <Box sx={{ p: 2 }}>\n        <EmptyState\n          icon="ri-draft-line"\n',
     '      <Box sx={{ p: 2 }}>\n        {error || <EmptyState\n          icon="ri-draft-line"\n',
     '        {error || <EmptyState'),
    ('          size="medium"\n        />\n        <CreateBlueprintDialog\n',
     '          size="medium"\n        />}\n        <CreateBlueprintDialog\n',
     '        />}'),
    ("  return (\n    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, p: 2, height: '100%' }}>\n      {canManage && (\n        <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>\n",
     "  return (\n    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, p: 1 }}>\n      {error}\n      {canManage && createRequest===undefined && (\n        <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>\n",
     "    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, p: 1 }}>"),
    ('      <Box sx={{ flex: 1, minHeight: 0 }}>\n        <DataGrid\n          rows={blueprints}\n',
     '      <Box sx={{ flex: 1, minHeight: 0 }}>\n        <TemplateGrid autoHeight\n          rows={blueprints}\n',
     '        <TemplateGrid autoHeight'),
    ("            border: 'none',\n            '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', py: 0.5 },\n",
     "            border: 'none',\n          '& .MuiDataGrid-cell .MuiTypography-root':{whiteSpace:'normal',overflowWrap:'anywhere'},\n          '& .MuiChip-root':{maxWidth:'100%'},\n          '& .MuiDataGrid-row':{minHeight:'50px !important'},\n            '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', py: 0.5 },\n",
     "          '& .MuiDataGrid-cell .MuiTypography-root':{whiteSpace:'normal',overflowWrap:'anywhere'},"),
])
n7("src/components/templates/DeployWizard.tsx", [
    ('            <Tooltip title={t(\'templates.deploy.progress.minimize\')}>\n              <IconButton size="small" onClick={onClose} aria-label="minimize">\n                <i className="ri-subtract-line" style={{ fontSize: 20 }} />\n',
     '            <Tooltip title={t(\'templates.deploy.progress.minimize\')}>\n              <IconButton size="small" onClick={onClose} aria-label={t(\'templates.deploy.progress.minimize\')}>\n                <i className="ri-subtract-line" style={{ fontSize: 20 }} />\n',
     '              <IconButton size="small" onClick={onClose} aria-label={t(\'templates.deploy.progress.minimize\')}>'),
])
n7("src/components/templates/DeploymentDetailDialog.test.tsx", [
    ("\nvi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))\nvi.mock('@/hooks/useTaskDetail', () => ({ useTaskDetail: () => ({ data: null }) }))\n",
     "\nvi.mock('next-intl', () => ({ useLocale: () => 'ko', useTranslations: () => (key: string) => key }))\nvi.mock('@/hooks/useTaskDetail', () => ({ useTaskDetail: () => ({ data: null }) }))\n",
     "vi.mock('next-intl', () => ({ useLocale: () => 'ko', useTranslations: () => (key: string) => key }))"),
])
n7("src/components/templates/DeploymentDetailDialog.tsx", [
    ("import { useEffect, useRef, useState } from 'react'\nimport { useTranslations } from 'next-intl'\nimport {\n",
     "import { useEffect, useRef, useState } from 'react'\nimport { useLocale, useTranslations } from 'next-intl'\nimport {\n",
     "import { useLocale, useTranslations } from 'next-intl'"),
    ("  const t = useTranslations()\n  const [logFilter, setLogFilter] = useState('all')\n",
     "  const t = useTranslations()\n  const locale = useLocale()\n  const [logFilter, setLogFilter] = useState('all')\n",
     '  const locale = useLocale()'),
    ('  const currentStepIndex = STEPS.indexOf(stepAnchor as any)\n  const progress = taskData?.progress ?? 0\n  const logs = taskData?.logs || []\n',
     '  const currentStepIndex = STEPS.indexOf(stepAnchor as any)\n  const progress = taskData?.progress\n  const logs = taskData?.logs || []\n',
     '  const currentStepIndex = STEPS.indexOf(stepAnchor as any)\n  const progress = taskData?.progress\n  const logs = taskData?.logs || []\n'),
    ('\n        <DialogContent sx={{ p: 0 }}>\n          {/* Info bar */}\n',
     '\n        <DialogContent ref={logsContainerRef} onScroll={handleScroll} sx={{ p: 0 }}>\n          {/* Info bar */}\n',
     '        <DialogContent ref={logsContainerRef} onScroll={handleScroll} sx={{ p: 0 }}>'),
    ('              <Typography variant="body2" sx={{ fontWeight: 500 }}>\n                {deployment.startedAt ? new Date(deployment.startedAt).toLocaleString() : \'—\'}\n              </Typography>\n',
     '              <Typography variant="body2" sx={{ fontWeight: 500 }}>\n                {deployment.startedAt ? new Date(deployment.startedAt).toLocaleString(locale,locale===\'ko\'?{hourCycle:\'h23\'}:undefined) : \'—\'}\n              </Typography>\n',
     "                {deployment.startedAt ? new Date(deployment.startedAt).toLocaleString(locale,locale==='ko'?{hourCycle:'h23'}:undefined) : '—'}"),
    ("          {/* PVE task progress */}\n          {hasTask && (isRunning || progress > 0) && (\n            <Box sx={{ px: 3, py: 2, borderBottom: '1px solid', borderColor: 'divider' }}>\n",
     "          {/* PVE task progress */}\n          {hasTask && (isRunning || (progress ?? 0) > 0) && (\n            <Box sx={{ px: 3, py: 2, borderBottom: '1px solid', borderColor: 'divider' }}>\n",
     '          {hasTask && (isRunning || (progress ?? 0) > 0) && ('),
    ('                  <Typography variant="body2" sx={{ fontWeight: 600, minWidth: 45, textAlign: \'right\' }}>\n                    {Math.round(progress)}%\n                  </Typography>\n',
     '                  <Typography variant="body2" sx={{ fontWeight: 600, minWidth: 45, textAlign: \'right\' }}>\n                    {progress==null?\'—\':Math.round(progress)+\'%\'}\n                  </Typography>\n',
     "                    {progress==null?'—':Math.round(progress)+'%'}"),
    ("              <LinearProgress\n                variant={isRunning && progress === 0 ? 'indeterminate' : 'determinate'}\n                value={progress}\n                sx={{\n",
     "              <LinearProgress\n                variant={isRunning && !progress ? 'indeterminate' : 'determinate'}\n                value={progress ?? undefined}\n                sx={{\n",
     "                variant={isRunning && !progress ? 'indeterminate' : 'determinate'}"),
    ("              <Box\n                ref={logsContainerRef}\n                onScroll={handleScroll}\n                sx={{\n                  height: 260,\n                  overflow: 'auto',\n                  bgcolor: '#0d1117',\n",
     "              <Box\n                sx={{\n                  overflowWrap: 'anywhere',\n                  bgcolor: '#0d1117',\n",
     "                  overflowWrap: 'anywhere',"),
])
n7("src/components/templates/DeploymentProgress.tsx", [
    ("  useEffect(() => {\n    if (autoScroll && logsEndRef.current) {\n      logsEndRef.current.scrollIntoView({ behavior: 'smooth' })\n    }\n  }, [taskData?.logs?.length, autoScroll])\n\n  const handleScroll = () => {\n    if (!logsContainerRef.current) return\n    const { scrollTop, scrollHeight, clientHeight } = logsContainerRef.current\n    setAutoScroll(scrollHeight - scrollTop - clientHeight < 100)\n  }\n\n",
     "  useEffect(() => {\n    if (showLogs && autoScroll && logsEndRef.current) {\n      logsEndRef.current.scrollIntoView({ behavior: 'smooth' })\n    }\n  }, [taskData?.logs?.length, autoScroll, showLogs])\n\n  useEffect(() => {\n    const body = logsContainerRef.current?.closest('.MuiDialogContent-root')\n    if (!body || !showLogs) return\n    const onScroll = () => setAutoScroll(body.scrollHeight - body.scrollTop - body.clientHeight < 100)\n    body.addEventListener('scroll', onScroll)\n    return () => body.removeEventListener('scroll', onScroll)\n  }, [showLogs])\n\n",
     '    if (showLogs && autoScroll && logsEndRef.current) {'),
    ("                          ref={logsContainerRef}\n                          onScroll={handleScroll}\n                          sx={{\n                            maxHeight: 200,\n                            overflow: 'auto',\n                            bgcolor: '#0d1117',\n",
     "                          ref={logsContainerRef}\n                          sx={{\n                            overflowWrap: 'anywhere',\n                            bgcolor: '#0d1117',\n",
     "                            overflowWrap: 'anywhere',"),
])
n7("src/components/templates/DeploymentsTab.tsx", [
    ("import { useCallback, useEffect, useMemo, useState } from 'react'\nimport { useTranslations } from 'next-intl'\nimport { Alert, Box, Chip, IconButton, Tooltip, Typography } from '@mui/material'\nimport { DataGrid, GridColDef } from '@mui/x-data-grid'\n\nimport { useToast } from '@/contexts/ToastContext'\n",
     "import { useCallback, useEffect, useMemo, useState } from 'react'\nimport { useLocale, useTranslations } from 'next-intl'\nimport { Alert, LinearProgress, Box, Button, MenuItem, Select, Chip, IconButton, Tooltip, Typography } from '@mui/material'\nimport type { GridColDef } from '@mui/x-data-grid'\nimport TemplateGrid from './TemplateGrid'\n\nimport { Panel } from '@/components/moavi/glance/Glance'\nimport { useToast } from '@/contexts/ToastContext'\n",
     "import { useLocale, useTranslations } from 'next-intl'"),
    ('\ninterface Deployment {\n  id: string\n',
     '\nexport interface Deployment {\n  id: string\n',
     'export interface Deployment {'),
    ('\ninterface DeploymentsTabProps {\n  onRetry?: (deployment: Deployment) => void\n',
     "\nexport const deploymentGroup = (status:string) =>\n  ['pending','downloading','creating','configuring','starting'].includes(status) ? 'active' : status\n\ninterface DeploymentsTabProps {\n  measurement?:{id:string;progress:number}\n  revision?:number\n  onRows?:(rows:Deployment[])=>void\n  status?:string\n  onStatus?:(status:string)=>void\n  onResume?:(id:string)=>void\n  onRetry?: (deployment: Deployment) => void\n",
     'export const deploymentGroup = (status:string) =>'),
    ('\nexport default function DeploymentsTab({ onRetry }: DeploymentsTabProps) {\n  const t = useTranslations()\n  const { showToast } = useToast()\n',
     "\nexport default function DeploymentsTab({ measurement, onRetry, revision, onRows, status, onStatus, onResume }: DeploymentsTabProps) {\n  const t = useTranslations()\n  const locale=useLocale()\n  const tr=useTranslations('templateGlance')\n  const [filter,setFilter]=useState('all')\n  const [oldest,setOldest]=useState(false)\n  const activeFilter=status??filter\n  const { showToast } = useToast()\n",
     'export default function DeploymentsTab({ measurement, onRetry, revision, onRows, status, onStatus, onResume }: DeploymentsTabProps) {'),
    ('          setDeployments(result.data || [])\n          setLoadError(null)\n',
     '          setDeployments(result.data || [])\n          onRows?.(result.data || [])\n          setLoadError(null)\n',
     '          onRows?.(result.data || [])'),
    ('      .finally(() => setLoading(false))\n  }, [])\n\n  useEffect(() => { fetchDeployments() }, [fetchDeployments])\n\n',
     '      .finally(() => setLoading(false))\n  }, [onRows])\n\n  useEffect(() => { fetchDeployments() }, [fetchDeployments,revision])\n\n',
     '  }, [onRows])'),
    ('      flex: 1,\n      minWidth: 150,\n      renderCell: (p) => (\n        <Box sx={{ display: \'flex\', flexDirection: \'column\', justifyContent: \'center\', py: 0.5 }}>\n          <Typography variant="body2" sx={{ fontWeight: 500 }}>\n            {p.value || `VM ${p.row.vmid}`}\n',
     '      flex: 1,\n      minWidth:100,\n      renderCell: (p) => (\n        <Box sx={{ display: \'flex\', flexDirection: \'column\', justifyContent: \'center\', py: 0.5 }}>\n          <Typography component="button" onClick={()=>handleViewDetail(p.row)} variant="body2" sx={{border:0,p:0,cursor:\'pointer\',textAlign:\'start\',background:\'none\',color:\'primary.main\',fontWeight:600}}>\n            {p.value || `VM ${p.row.vmid}`}\n',
     '          <Typography component="button" onClick={()=>handleViewDetail(p.row)} variant="body2" sx={{border:0,p:0,cursor:\'pointer\',textAlign:\'start\',background:\'none\',color:\'primary.main\',fontWeight:600}}>'),
    ("      headerName: t('templates.deployments.image'),\n      width: 140,\n      renderCell: (p) =>\n",
     "      headerName: t('templates.deployments.image'),\n      flex: 1, minWidth: 88,\n      renderCell: (p) =>\n",
     "      headerName: t('templates.deployments.image'),\n      flex: 1, minWidth: 88,\n      renderCell: (p) =>\n"),
    ("      headerName: t('templates.deploy.target.node'),\n      width: 120,\n    },\n",
     "      headerName: t('templates.deploy.target.node'),\n      flex: 1, minWidth: 88,\n    },\n",
     "      headerName: t('templates.deploy.target.node'),\n      flex: 1, minWidth: 88,\n    },\n"),
    ("      headerName: t('common.status'),\n      width: 130,\n      renderCell: (p) => (\n",
     "      headerName: t('common.status'),\n      flex: 1, minWidth: 88,\n      renderCell: (p) => (\n",
     "      headerName: t('common.status'),\n      flex: 1, minWidth: 88,\n      renderCell: (p) => (\n"),
    ("      field: 'error',\n      headerName: t('templates.deployments.error'),\n      flex: 1,\n      minWidth: 200,\n      renderCell: (p) =>\n",
     "      field: 'error',\n      headerName: tr('result'),\n      flex: 1,\n      minWidth:100,\n      renderCell: (p) =>\n",
     "      headerName: tr('result'),"),
    ('          </Typography>\n        ) : null,\n    },\n',
     "          </Typography>\n        ) : measurement && measurement.id===p.row.id && deploymentGroup(p.row.status)==='active' ? (\n          <Box sx={{display:'flex',gap:1,alignItems:'center',width:'100%'}}>\n            <LinearProgress sx={{flex:1,borderRadius:2,height:7}} variant='determinate' value={measurement.progress} />\n            {measurement.progress}%\n          </Box>\n        ) : <Typography variant='caption'>{t('templates.deployments.status.' + p.row.status)}</Typography>,\n    },\n",
     "        ) : measurement && measurement.id===p.row.id && deploymentGroup(p.row.status)==='active' ? ("),
    ('      headerName: t(\'templates.deployments.started\'),\n      width: 160,\n      renderCell: (p) => (\n        <Typography variant="caption" sx={{ color: \'text.secondary\' }}>\n          {p.value ? new Date(p.value).toLocaleString() : \'—\'}\n        </Typography>\n',
     '      headerName: t(\'templates.deployments.started\'),\n      flex: 1, minWidth: 88,\n      renderCell: (p) => (\n        <Typography variant="caption" sx={{ color: \'text.secondary\' }}>\n          {p.value ? new Date(p.value).toLocaleString(locale,{dateStyle:\'short\',timeStyle:\'short\',...(locale===\'ko\'&&{hourCycle:\'h23\'})}) : \'—\'}\n        </Typography>\n',
     "          {p.value ? new Date(p.value).toLocaleString(locale,{dateStyle:'short',timeStyle:'short',...(locale==='ko'&&{hourCycle:'h23'})}) : '—'}"),
    ("      headerName: t('common.actions'),\n      width: 130,\n      sortable: false,\n",
     "      headerName: t('common.actions'),\n      width: 158,\n      sortable: false,\n",
     '      width: 158,'),
    ('          </Tooltip>\n          {p.row.status === \'failed\' && onRetry && (\n            <Tooltip title={t(\'templates.deployments.retry\')}>\n              <IconButton size="small" color="primary" onClick={() => onRetry(p.row)}>\n                <i className="ri-restart-line" style={{ fontSize: 18 }} />\n              </IconButton>\n            </Tooltip>\n',
     "          </Tooltip>\n          {deploymentGroup(p.row.status)==='active' && onResume && (\n            <Button size='small' variant='outlined' onClick={()=>onResume(p.row.id)}>{tr('resume')}</Button>\n          )}\n          {p.row.status === 'failed' && onRetry && (\n            <Tooltip title={t('templates.deployments.retry')}>\n              <Button size='small' variant='outlined' onClick={()=>onRetry(p.row)}>{tr('retry')}</Button>\n            </Tooltip>\n",
     "          {deploymentGroup(p.row.status)==='active' && onResume && ("),
    ('    },\n  ], [t, onRetry, handleDelete, handleViewDetail])\n\n',
     '    },\n  ], [t, tr, locale, measurement?.id, measurement?.progress, onResume, onRetry, handleDelete, handleViewDetail])\n\n',
     '  ], [t, tr, locale, measurement?.id, measurement?.progress, onResume, onRetry, handleDelete, handleViewDetail])'),
    ('\n  if (!loading && deployments.length === 0 && loadError) {\n    return <Box sx={{ p: 2 }}>{loadErrorBanner}</Box>\n  }\n\n  if (!loading && deployments.length === 0) {\n    return (\n      <Box sx={{ p: 2 }}>\n        <EmptyState\n          icon="ri-rocket-2-line"\n          title={t(\'templates.deployments.noDeployments\')}\n          description={t(\'templates.deployments.noDeploymentsDesc\')}\n          size="medium"\n        />\n      </Box>\n    )\n  }\n\n  return (\n    <Box sx={{ flex: 1, minHeight: 0, p: 2 }}>\n      {loadErrorBanner}\n',
     "\n  const rows = useMemo(()=>{\n    const list=activeFilter==='all'?deployments:deployments.filter(d=>deploymentGroup(d.status)===activeFilter)\n    return oldest ? [...list].reverse() : list\n  },[activeFilter,deployments,oldest])\n\n  return (\n    <Panel id='deployments' title={tr('history')} count={rows.length} icon='ri-history-line' actions={<>\n      <Select size='small' value={oldest?'oldest':'latest'} inputProps={{'aria-label':tr('sort')}} onChange={e=>setOldest(e.target.value==='oldest')}>\n        {['latest','oldest'].map(v=><MenuItem key={v} value={v}>{tr(v)}</MenuItem>)}\n      </Select>\n      <Select size='small' value={activeFilter} inputProps={{'aria-label':tr('states')}} onChange={e=>(onStatus??setFilter)(e.target.value)}>\n        <MenuItem value='all'>{tr('states')}</MenuItem>\n        {['active','completed','failed'].map(v=><MenuItem key={v} value={v}>{tr(v)}</MenuItem>)}\n      </Select>\n      <IconButton aria-label={t('moaviGlance.refresh')} size='small' onClick={fetchDeployments}><i className='ri-refresh-line'/></IconButton>\n    </>}>\n      {loadErrorBanner}\n",
     '  const rows = useMemo(()=>{'),
    ('      )}\n      <DataGrid\n        rows={deployments}\n        columns={columns}\n',
     '      )}\n      {!loading && !deployments.length ? (!loadError &&\n        <EmptyState icon="ri-rocket-2-line" title={t(\'templates.deployments.noDeployments\')}\n          description={t(\'templates.deployments.noDeploymentsDesc\')} size="medium" />\n      ) : <TemplateGrid autoHeight\n        key={activeFilter+String(oldest)}\n        rows={rows}\n        columns={columns}\n',
     '      {!loading && !deployments.length ? (!loadError &&'),
    ("          border: 'none',\n          '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', py: 0.5 },\n",
     "          border: 'none',\n          '& .MuiDataGrid-cell .MuiTypography-root':{whiteSpace:'normal',overflowWrap:'anywhere'},\n          '& .MuiChip-root':{maxWidth:'100%'},\n          '& .MuiDataGrid-row':{minHeight:'50px !important'},\n          '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', py: 0.5 },\n",
     "          '& .MuiDataGrid-cell .MuiTypography-root':{whiteSpace:'normal',overflowWrap:'anywhere'},"),
    ("        localeText={moaviGridText({ noRowsLabel: t('common.noData') })}\n      />\n\n",
     "        localeText={moaviGridText({ noRowsLabel: t('common.noData') })}\n      />}\n\n",
     '      />}'),
    ('      />\n    </Box>\n  )\n',
     '      />\n    </Panel>\n  )\n',
     '    </Panel>'),
])
n7("src/components/templates/ImageCard.tsx", [
    ("import { useState } from 'react'\nimport { Box, Card, CardContent, Chip, Typography, Button, Tooltip, IconButton, Menu, MenuItem } from '@mui/material'\nimport { useLocale, useTranslations } from 'next-intl'\n",
     "import { useState } from 'react'\nimport { Dialog, DialogTitle, DialogContent, DialogActions, Box, Card, CardContent, Chip, Typography, Button, Tooltip, IconButton, Menu, MenuItem } from '@mui/material'\nimport { useLocale, useTranslations } from 'next-intl'\n",
     "import { Dialog, DialogTitle, DialogContent, DialogActions, Box, Card, CardContent, Chip, Typography, Button, Tooltip, IconButton, Menu, MenuItem } from '@mui/material'"),
    ('  const locale = useLocale()\n  const [picked, setPicked] = useState<string | null>(null)\n',
     '  const locale = useLocale()\n  const [details, setDetails] = useState(false)\n  const [picked, setPicked] = useState<string | null>(null)\n',
     '  const [details, setDetails] = useState(false)'),
    ('  // others instead of hiding its version in the title.\n  const showVersion = !isCustom\n\n',
     '  // others instead of hiding its version in the title.\n  const showVersion = !isCustom || !!image.version\n\n',
     '  const showVersion = !isCustom || !!image.version'),
    ('\n    return Number.isNaN(d.getTime()) ? image.buildDate : d.toLocaleDateString(locale)\n  })()\n',
     "\n    return Number.isNaN(d.getTime()) ? image.buildDate : d.toLocaleDateString(locale, {timeZone:'UTC'})\n  })()\n",
     "    return Number.isNaN(d.getTime()) ? image.buildDate : d.toLocaleDateString(locale, {timeZone:'UTC'})"),
    ("      sx={{\n        height: '100%',\n        display: 'flex',\n",
     "      sx={{\n        height: '100%', borderRadius:'11px',\n        backgroundImage:'linear-gradient(125deg, rgba(58,130,225,.045),transparent 50%)',\n        display: 'flex',\n",
     "        height: '100%', borderRadius:'11px',"),
    ("    >\n      <CardContent sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1.5, p: 2 }}>\n        {/* Header: icon + name + custom actions */}\n",
     "    >\n      <CardContent sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '11px', p: '14px', '&:last-child':{pb:'14px'} }}>\n        {/* Header: icon + name + custom actions */}\n",
     "      <CardContent sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '11px', p: '14px', '&:last-child':{pb:'14px'} }}>"),
    ('          >\n            <VendorLogo vendor={image.vendor} size={36} />\n          </Box>\n          <Box sx={{ flex: 1, minWidth: 0 }}>\n            <Typography variant="subtitle2" sx={{ fontWeight: 600, lineHeight: 1.3 }} noWrap>\n              {showVersion ? (title ?? image.name) : image.name}\n',
     '          >\n            <VendorLogo vendor={image.vendor} size={31} />\n          </Box>\n          <Box sx={{ flex: 1, minWidth: 0 }}>\n            <Typography variant="subtitle2" sx={{ fontWeight: 700, fontSize:16, lineHeight: 1.3 }}>\n              {showVersion ? (title ?? image.name) : image.name}\n',
     '            <VendorLogo vendor={image.vendor} size={31} />'),
    ("                    color={(image as any).sourceType === 'volume' ? 'info' : 'secondary'}\n                    sx={{ height: 16, fontSize: '0.6rem', ml: 0.5 }}\n                  />\n",
     "                    color={(image as any).sourceType === 'volume' ? 'info' : 'secondary'}\n                    sx={{ height: 16, fontSize: '0.75rem', ml: 0.5 }}\n                  />\n",
     "                    sx={{ height: 16, fontSize: '0.75rem', ml: 0.5 }}"),
    ('          ))}\n          {isCustom && (\n            <Box sx={{ display: \'flex\', flexShrink: 0 }}>\n              {onEdit && (\n                <IconButton size="small" onClick={() => onEdit(image)} sx={{ opacity: 0.5, \'&:hover\': { opacity: 1 } }}>\n                  <i className="ri-edit-line" style={{ fontSize: 14 }} />\n                </IconButton>\n              )}\n              {onDelete && (\n                <IconButton size="small" onClick={() => onDelete(image)} sx={{ opacity: 0.5, \'&:hover\': { opacity: 1, color: \'error.main\' } }}>\n                  <i className="ri-delete-bin-line" style={{ fontSize: 14 }} />\n                </IconButton>\n              )}\n            </Box>\n          )}\n        </Box>\n\n        {/* Tags + format chip. The format chip is the primary signal —\n',
     '          ))}\n          <IconButton size=\'small\' aria-label={t(\'moaviGlance.view\')} onClick={()=>setDetails(true)}>\n            <i className=\'ri-information-line\' style={{fontSize:17}}/>\n          </IconButton>\n        </Box>\n\n        {/* Specs */}\n        <Box sx={{ display: \'flex\', justifyContent:\'space-between\', flexWrap:\'wrap\', gap: 1, mt: \'auto\' }}>\n          <Typography variant="caption" sx={{ color: \'text.secondary\' }}>\n            <i className="ri-cpu-line" style={{ fontSize: 12, marginRight: 4 }} />\n            {image.recommendedCores} {t(\'templates.catalog.cores\')}\n          </Typography>\n          <Typography variant="caption" sx={{ color: \'text.secondary\' }}>\n            <i className="ri-ram-line" style={{ fontSize: 12, marginRight: 4 }} />\n            {image.recommendedMemory >= 1024\n              ? `${image.recommendedMemory / 1024} GiB`\n              : `${image.recommendedMemory} MiB`}\n          </Typography>\n          <Typography variant="caption" sx={{ color: \'text.secondary\' }}>\n            <i className="ri-hard-drive-3-line" style={{ fontSize: 12, marginRight: 4 }} />\n            {image.defaultDiskSize}\n          </Typography>\n        </Box>\n        {/* Tags + format chip. The format chip is the primary signal —\n',
     "          <IconButton size='small' aria-label={t('moaviGlance.view')} onClick={()=>setDetails(true)}>"),
    ("            first so it's the eye's first stop in the chip row. */}\n        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>\n          <Chip\n",
     "            first so it's the eye's first stop in the chip row. */}\n        <Box sx={{ display: 'flex', alignItems:'center', flexWrap: 'wrap', gap: 1 }}>\n          <Chip\n",
     "        <Box sx={{ display: 'flex', alignItems:'center', flexWrap: 'wrap', gap: 1 }}>"),
    ('            variant="outlined"\n            sx={{ height: 20, fontSize: \'0.65rem\', \'& .MuiChip-icon\': { color: \'inherit\' } }}\n          />\n',
     '            variant="outlined"\n            sx={{ height: 20, fontSize: \'0.72rem\', \'& .MuiChip-icon\': { color: \'inherit\' } }}\n          />\n',
     '            variant="outlined"\n            sx={{ height: 20, fontSize: \'0.72rem\', \'& .MuiChip-icon\': { color: \'inherit\' } }}\n          />\n'),
    ('              data-testid="catalog-visibility-badge"\n              sx={{ height: 20, fontSize: \'0.65rem\', \'& .MuiChip-icon\': { color: \'inherit\' } }}\n            />\n          )}\n          {image.tags.map(tag => (\n',
     '              data-testid="catalog-visibility-badge"\n              sx={{ height: 20, fontSize: \'0.72rem\', \'& .MuiChip-icon\': { color: \'inherit\' } }}\n            />\n          )}\n          {!isCustom && <Typography variant=\'caption\' color=\'text.secondary\'>{t(\'templateGlance.builtin\')}</Typography>}\n          <Box sx={{ml:\'auto\',display:\'flex\',alignItems:\'center\'}}>\n          {isCustom && (\n            <Box sx={{ display: \'flex\', flexShrink: 0 }}>\n              {onEdit && (\n                <IconButton size="small" aria-label={t(\'common.edit\')} onClick={() => onEdit(image)} sx={{ opacity: 0.8, \'&:hover\': { opacity: 1 } }}>\n                  <i className="ri-edit-line" style={{ fontSize: 14 }} />\n                </IconButton>\n              )}\n              {onDelete && (\n                <IconButton size="small" aria-label={t(\'common.delete\')} onClick={() => onDelete(image)} sx={{ opacity: 0.8, \'&:hover\': { opacity: 1, color: \'error.main\' } }}>\n                  <i className="ri-delete-bin-line" style={{ fontSize: 14 }} />\n                </IconButton>\n              )}\n            </Box>\n          )}\n        {/* Deploy button */}\n        {onDeploy && <Tooltip title={t(\'templates.catalog.deployTooltip\')}>\n          <Button\n            variant="contained"\n            size="small"\n            onClick={() => onDeploy(image)}\n            startIcon={<i className="ri-rocket-2-line" style={{ fontSize: 16 }} />}\n            sx={{ ml: 1, fontWeight:650 }}\n          >\n            {t(\'templates.catalog.deploy\')}\n          </Button>\n        </Tooltip>}\n          </Box>\n        </Box>\n        <Dialog open={details} onClose={()=>setDetails(false)} maxWidth=\'xs\' fullWidth>\n          <DialogTitle>{image.name}</DialogTitle>\n          <DialogContent sx={{fontSize:14,color:\'text.secondary\'}}>\n          <Box sx={{display:\'flex\',gap:1,flexWrap:\'wrap\',py:1}}>\n            <span>{image.ostype} · {t(\'templateGlance.minimum\')} {image.minCores} {t(\'templates.catalog.cores\')} · {image.minMemory} MiB</span>\n          {image.tags.map(tag => (\n',
     "              sx={{ height: 20, fontSize: '0.72rem', '& .MuiChip-icon': { color: 'inherit' } }}"),
    ('              size="small"\n              sx={{ height: 20, fontSize: \'0.65rem\' }}\n            />\n          ))}\n        </Box>\n\n        {/* Specs */}\n        <Box sx={{ display: \'grid\', gridTemplateColumns: \'1fr 1fr\', gap: 0.5, mt: \'auto\' }}>\n          <Typography variant="caption" sx={{ color: \'text.secondary\' }}>\n            <i className="ri-cpu-line" style={{ fontSize: 12, marginRight: 4 }} />\n            {image.recommendedCores} {t(\'templates.catalog.cores\')}\n          </Typography>\n          <Typography variant="caption" sx={{ color: \'text.secondary\' }}>\n            <i className="ri-ram-line" style={{ fontSize: 12, marginRight: 4 }} />\n            {image.recommendedMemory >= 1024\n              ? `${image.recommendedMemory / 1024} GB`\n              : `${image.recommendedMemory} MB`}\n          </Typography>\n          <Typography variant="caption" sx={{ color: \'text.secondary\' }}>\n            <i className="ri-hard-drive-3-line" style={{ fontSize: 12, marginRight: 4 }} />\n            {image.defaultDiskSize}\n          </Typography>\n          <Typography variant="caption" sx={{ color: \'text.secondary\' }}>\n            <i className="ri-terminal-box-line" style={{ fontSize: 12, marginRight: 4 }} />\n            {image.ostype}\n          </Typography>\n        </Box>\n',
     '              size="small"\n              sx={{ height: 20, fontSize: \'0.72rem\' }}\n            />\n          ))}\n        </Box>\n',
     "              sx={{ height: 20, fontSize: '0.72rem' }}"),
    ("              sx={{\n                fontSize: '0.6rem',\n                display: 'flex',\n",
     "              sx={{\n                fontSize: '0.75rem',\n                display: 'flex',\n",
     "              sx={{\n                fontSize: '0.75rem',\n                display: 'flex',\n"),
    ("                sx={{\n                  fontSize: '0.6rem',\n                  display: 'flex',\n",
     "                sx={{\n                  fontSize: '0.75rem',\n                  display: 'flex',\n",
     "                  fontSize: '0.75rem',"),
    ('\n        {/* Deploy button */}\n        {onDeploy && <Tooltip title={t(\'templates.catalog.deployTooltip\')}>\n          <Button\n            variant="contained"\n            size="small"\n            fullWidth\n            onClick={() => onDeploy(image)}\n            startIcon={<i className="ri-rocket-2-line" style={{ fontSize: 16 }} />}\n            sx={{ mt: 1 }}\n          >\n            {t(\'templates.catalog.deploy\')}\n          </Button>\n        </Tooltip>}\n      </CardContent>\n',
     "\n          </DialogContent>\n          <DialogActions><Button onClick={()=>setDetails(false)}>{t('common.close')}</Button></DialogActions>\n        </Dialog>\n      </CardContent>\n",
     '          </DialogContent>'),
])
n7("src/components/templates/ImageCatalogTab.test.tsx", [
    ("    await userEvent.hover(screen.getByRole('button', { name: /check for updates/i }))\n    expect(await screen.findByText(/Catalog from 2026-10-01, checked /)).toBeTruthy()\n    expect(screen.queryByTitle(/remote catalog could not be fetched/i)).toBeNull()\n",
     "    await userEvent.hover(screen.getByRole('button', { name: /check for updates/i }))\n    expect(await screen.findByText(/Catalog from 10\\/1\\/2026, checked /)).toBeTruthy()\n    expect(screen.queryByTitle(/remote catalog could not be fetched/i)).toBeNull()\n",
     '    expect(await screen.findByText(/Catalog from 10\\/1\\/2026, checked /)).toBeTruthy()'),
    ("    expect(screen.queryByRole('button', { name: /check for updates/i })).toBeNull()\n    expect(screen.getByText(/Catalog from 2026-10-01, checked /)).toBeTruthy()\n  })\n",
     "    expect(screen.queryByRole('button', { name: /check for updates/i })).toBeNull()\n    expect(screen.getByText(/Catalog from 10\\/1\\/2026, checked /)).toBeTruthy()\n  })\n",
     '    expect(screen.getByText(/Catalog from 10\\/1\\/2026, checked /)).toBeTruthy()'),
    ('    // says what it is lives in its tooltip.\n    await userEvent.hover(screen.getByText(/2026/))\n',
     "    // says what it is lives in its tooltip.\n    await userEvent.click(screen.getByRole('button', {name:'Details'}))\n    await userEvent.hover(screen.getByText(/2026/))\n",
     "    await userEvent.click(screen.getByRole('button', {name:'Details'}))"),
])
n7("src/components/templates/ImageCatalogTab.tsx", [
    ("\nimport { useEffect, useMemo, useState } from 'react'\n",
     "\nimport { createPortal } from 'react-dom'\nimport { Panel } from '@/components/moavi/glance/Glance'\nimport { useEffect, useMemo, useState } from 'react'\n",
     "import { createPortal } from 'react-dom'"),
    ('import {\n  Box,\n  Button,\n',
     'import {\n  Box, Alert, MenuItem, Select,\n  Button,\n',
     '  Box, Alert, MenuItem, Select,'),
    ('interface ImageCatalogTabProps {\n  onDeploy?: (image: CloudImage) => void\n',
     'interface ImageCatalogTabProps {\n  toolbar?:HTMLElement|null\n  revision?:number\n  onImages?:(images:(CloudImage & {isCustom?:boolean})[])=>void\n  onDeploy?: (image: CloudImage) => void\n',
     '  toolbar?:HTMLElement|null'),
    ('\nexport default function ImageCatalogTab({ onDeploy }: ImageCatalogTabProps) {\n  const t = useTranslations()\n  const locale = useLocale()\n',
     "\nexport default function ImageCatalogTab({ onDeploy, toolbar, revision, onImages }: ImageCatalogTabProps) {\n  const t = useTranslations()\n  const tr = useTranslations('templateGlance')\n  const [failed, setFailed] = useState(false)\n  const [source, setSource] = useState('all')\n  const locale = useLocale()\n",
     'export default function ImageCatalogTab({ onDeploy, toolbar, revision, onImages }: ImageCatalogTabProps) {'),
    ('      .then(res => {\n        setImages(res.data?.images || [])\n        if (res.data?.vendors) setVendors(res.data.vendors)\n',
     '      .then(res => {\n        if (!Array.isArray(res.data?.images)) throw new Error()\n        setFailed(false)\n        setImages(res.data.images)\n        onImages?.(res.data.images)\n        if (res.data?.vendors) setVendors(res.data.vendors)\n',
     '        if (!Array.isArray(res.data?.images)) throw new Error()'),
    ("      })\n      .catch(() => setLoading(false))\n  }\n\n  useEffect(() => { fetchCatalog() }, [])\n\n  const filtered = useMemo(() => {\n    let result = images\n    if (vendorFilter !== 'all') {\n",
     "      })\n      .catch(() => {setFailed(true);setLoading(false)})\n  }\n\n  useEffect(() => { fetchCatalog() }, [revision])\n\n  const filtered = useMemo(() => {\n    let result = source==='all'?images:images.filter(img=>!!img.isCustom===(source==='custom'))\n    if (vendorFilter !== 'all') {\n",
     '      .catch(() => {setFailed(true);setLoading(false)})'),
    ('      result = result.filter(img =>\n        img.name.toLowerCase().includes(q) ||\n',
     '      result = result.filter(img =>\n        String(img.version).toLowerCase().includes(q) ||\n        img.name.toLowerCase().includes(q) ||\n',
     '        String(img.version).toLowerCase().includes(q) ||'),
    ('    return result\n  }, [images, vendorFilter, formatFilter, search])\n\n',
     '    return result\n  }, [images, vendorFilter, formatFilter, search, source])\n\n',
     '  }, [images, vendorFilter, formatFilter, search, source])'),
    ('    const d = new Date(iso)\n    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(locale)\n  }\n',
     "    const d = new Date(iso)\n    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(locale, locale==='ko'?{hourCycle:'h23'}:undefined)\n  }\n",
     "    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(locale, locale==='ko'?{hourCycle:'h23'}:undefined)"),
    ("  const statusText = meta\n    ? `${t('templates.catalog.catalogFrom', { date: meta.catalogUpdatedAt })}, ${meta.lastCheckedAt\n      ? t('templates.catalog.lastChecked', { date: formatCheckedAt(meta.lastCheckedAt) })\n",
     "  const statusText = meta\n    ? `${t('templates.catalog.catalogFrom', { date: new Date(meta.catalogUpdatedAt).toLocaleDateString(locale,{timeZone:'UTC'}) })}, ${meta.lastCheckedAt\n      ? t('templates.catalog.lastChecked', { date: formatCheckedAt(meta.lastCheckedAt) })\n",
     "    ? `${t('templates.catalog.catalogFrom', { date: new Date(meta.catalogUpdatedAt).toLocaleDateString(locale,{timeZone:'UTC'}) })}, ${meta.lastCheckedAt"),
    ('\n  return (\n    <Box sx={{ display: \'flex\', flexDirection: \'column\', gap: 2, p: 2 }}>\n      {/* Filters */}\n      <Box sx={{ display: \'flex\', alignItems: \'center\', gap: 2, flexWrap: \'wrap\' }}>\n        <TextField\n          size="small"\n          placeholder={t(\'templates.catalog.search\')}\n          value={search}\n          onChange={e => setSearch(e.target.value)}\n          slotProps={{\n            input: {\n              startAdornment: (\n                <InputAdornment position="start">\n                  <i className="ri-search-line" style={{ fontSize: 18, opacity: 0.5 }} />\n                </InputAdornment>\n              ),\n            },\n          }}\n          sx={{ minWidth: 240 }}\n        />\n        <ToggleButtonGroup\n          size="small"\n          value={vendorFilter}\n          exclusive\n          onChange={(_, v) => v && setVendorFilter(v)}\n        >\n          <ToggleButton value="all">\n            <Typography variant="caption">{t(\'common.all\')}</Typography>\n          </ToggleButton>\n          {vendors.map(v => (\n            <ToggleButton key={v.id} value={v.id} sx={{ gap: 0.5 }}>\n              <VendorLogo vendor={v.id} size={18} />\n              <Typography variant="caption">{v.name}</Typography>\n            </ToggleButton>\n          ))}\n        </ToggleButtonGroup>\n\n        <ToggleButtonGroup\n          size="small"\n          value={formatFilter}\n          exclusive\n          onChange={(_, v) => v && setFormatFilter(v)}\n        >\n          <ToggleButton value="all">\n            <Typography variant="caption">{t(\'common.all\')}</Typography>\n          </ToggleButton>\n          <ToggleButton value="cloud" sx={{ gap: 0.5 }}>\n            <Box component="i" className="ri-cloud-line" sx={{ fontSize: 14 }} />\n            <Typography variant="caption">{t(\'templates.catalog.formatCloudChip\')}</Typography>\n          </ToggleButton>\n          <ToggleButton value="iso" sx={{ gap: 0.5 }}>\n            <Box component="i" className="ri-disc-line" sx={{ fontSize: 14 }} />\n            <Typography variant="caption">{t(\'templates.catalog.formatIsoChip\')}</Typography>\n          </ToggleButton>\n        </ToggleButtonGroup>\n        <Box sx={{ ml: \'auto\', display: \'flex\', alignItems: \'center\', gap: 1.5, flexWrap: \'wrap\' }}>\n          {meta && meta.lastResult === \'error\' && (() => {\n',
     "\n  const buttons = (\n    <>\n        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>\n          {meta && meta.lastResult === 'error' && (() => {\n",
     '  const buttons = ('),
    ('          })()}\n          {meta && !canRefresh && (\n            // Without the refresh button there is no tooltip to carry the\n            // status, so it stays inline for read-only users.\n            <Typography variant="caption" color="text.secondary" component="span">\n              {statusText}\n            </Typography>\n          )}\n          {canRefresh && (\n',
     '          })()}\n          {canRefresh && (\n',
     '          })()}\n          {canRefresh && (\n'),
    ('        </Box>\n      </Box>\n\n      {/* Image grid */}\n      {filtered.length === 0 ? (\n        <EmptyState\n          icon="ri-cloud-line"\n          title={t(\'templates.catalog.noImages\')}\n',
     '        </Box>\n    </>\n  )\n  return (\n    <>\n      {toolbar ? createPortal(buttons, toolbar) : buttons}\n      <Panel id=\'catalog\' title={t(\'templates.tabs.catalog\')} icon=\'ri-cloud-line\' count={groups.length} hint={tr(\'versions\',{count:filtered.length})} actions={<>\n        <TextField\n          size="small"\n          type="search"\n          placeholder={t(\'templates.catalog.search\')}\n          value={search}\n          onChange={e => setSearch(e.target.value)}\n          slotProps={{\n            input: {\n              startAdornment: (\n                <InputAdornment position="start">\n                  <i className="ri-search-line" style={{ fontSize: 18, opacity: 0.5 }} />\n                </InputAdornment>\n              ),\n            },\n          }}\n          sx={{ width: 205, maxWidth: "100%" }}\n        />\n        <Select size=\'small\' inputProps={{\'aria-label\':tr(\'vendor\')}} value={vendorFilter} onChange={e=>setVendorFilter(e.target.value)} sx={{maxWidth:155}}>\n          <MenuItem value=\'all\'>{tr(\'vendor\')}</MenuItem>\n          {vendors.map(v=><MenuItem key={v.id} value={v.id}><VendorLogo vendor={v.id} size={18}/>{v.name}</MenuItem>)}\n        </Select>\n        <Select size=\'small\' inputProps={{\'aria-label\':tr(\'source\')}} value={source} onChange={e=>setSource(e.target.value)}>\n          <MenuItem value=\'all\'>{tr(\'source\')}</MenuItem>\n          <MenuItem value=\'builtin\'>{tr(\'builtin\')}</MenuItem>\n          <MenuItem value=\'custom\'>{tr(\'custom\')}</MenuItem>\n        </Select>\n        <ToggleButtonGroup\n          size="small"\n          sx={{\'& button\':{py:\'5px\',px:\'9px\',textTransform:\'none\'}}}\n          value={formatFilter}\n          exclusive\n          onChange={(_, v) => v && setFormatFilter(v)}\n        >\n          <ToggleButton value="all">\n            <Typography variant="caption">{t(\'common.all\')}</Typography>\n          </ToggleButton>\n          <ToggleButton value="cloud" sx={{ gap: 0.5 }}>\n            <Box component="i" className="ri-cloud-line" sx={{ fontSize: 14 }} />\n            <Typography variant="caption">{t(\'templates.catalog.formatCloudChip\')}</Typography>\n          </ToggleButton>\n          <ToggleButton value="iso" sx={{ gap: 0.5 }}>\n            <Box component="i" className="ri-disc-line" sx={{ fontSize: 14 }} />\n            <Typography variant="caption">{t(\'templates.catalog.formatIsoChip\')}</Typography>\n          </ToggleButton>\n        </ToggleButtonGroup>\n      </>}>\n      <Box sx={{p:\'16px 18px\'}}>\n      {failed && <Alert severity=\'error\' action={<Button onClick={fetchCatalog}>{t(\'common.retry\')}</Button>}>{tr(\'failedRead\')}</Alert>}\n      {/* Image grid */}\n      {failed && !images.length ? null : filtered.length === 0 ? (\n        <EmptyState\n          icon="ri-cloud-line"\n          action={{label:t(\'moaviGlance.reset\'),onClick:()=>{setSearch(\'\');setVendorFilter(\'all\');setFormatFilter(\'all\');setSource(\'all\')},icon:\'ri-refresh-line\'}}\n          title={t(\'templates.catalog.noImages\')}\n',
     '      {toolbar ? createPortal(buttons, toolbar) : buttons}'),
    ("            display: 'grid',\n            gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',\n            gap: 2,\n          }}\n",
     "            display: 'grid',\n            gridTemplateColumns: 'repeat(auto-fill, minmax(min(330px,100%), 1fr))',\n            gap: '13px',\n          }}\n",
     "            gridTemplateColumns: 'repeat(auto-fill, minmax(min(330px,100%), 1fr))',"),
    ('\n      <CustomImageDialog\n',
     "\n      </Box>\n      </Panel>\n      {(toolbar || !canRefresh) && meta && <Typography variant='caption' color='text.secondary'>{statusText} · {tr('specs')}</Typography>}\n      <CustomImageDialog\n",
     '      </Panel>'),
    ('      />\n    </Box>\n  )\n',
     '      />\n    </>\n  )\n',
     '      />\n    </>\n  )\n'),
])
n7("src/components/templates/VolumeSourcePicker.tsx", [
    ("      ) : volumes.length > 0 ? (\n        <Box sx={{ maxHeight: 200, overflow: 'auto', border: 1, borderColor: 'divider', borderRadius: 1 }}>\n          {volumes.map((v: any) => (\n",
     "      ) : volumes.length > 0 ? (\n        <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>\n          {volumes.map((v: any) => (\n",
     "        <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>"),
])
_templateGlance = {'unit': ['개', ''], 'count': ['건', ''], 'images': ['이미지', 'Images'], 'blueprint': ['블루프린트', 'Blueprints'], 'sources': ['기본 제공 {builtin} · 사용자 지정 {custom}', 'Built-in {builtin} · Custom {custom}'], 'saved': ['배포에 쓸 수 있는 구성', 'Saved VM configurations'], 'active': ['배포 중', 'In progress'], 'completed': ['배포 완료', 'Completed'], 'failed': ['배포 실패', 'Failed'], 'progress': ['진행 상황 확인', 'View progress'], 'recent': ['최근 기록 {count}건 기준', 'Latest {count} records'], 'check': ['오류 확인 필요', 'Check errors'], 'failure': ['{vm} 배포 실패', 'Deployment failed for {vm}'], 'deploying': ['{vm} 배포 중', 'Deploying {vm}'], 'retry': ['재시도', 'Retry'], 'list': ['목록 보기', 'View list'], 'resume': ['진행 보기', 'View progress'], 'manual': ['수동 설치 안내', 'Manual installation'], 'guide': ['설치 안내', 'Instructions'], 'install': ['ISO로 배포한 VM은 중지 상태로 만들어집니다. 설치가 필요하면 인벤토리에서 VM을 시작하고 콘솔을 열어 운영체제를 설치하세요. 예약한 IP와 MAC이 있다면 설치 과정에서 확인하세요.', 'VMs deployed from an ISO start in the stopped state. If installation is needed, start the VM in inventory and open its console to install the OS. Check any reserved IP and MAC during installation.'], 'useSaved': ['저장한 VM 구성으로 바로 배포', 'Deploy a saved VM configuration'], 'versions': ['{count}개 버전', '{count} versions'], 'vendor': ['모든 배포판', 'All distributions'], 'source': ['모든 출처', 'All sources'], 'builtin': ['기본 제공', 'Built-in'], 'custom': ['사용자 지정', 'Custom'], 'history': ['배포 기록', 'Deployment history'], 'states': ['모든 상태', 'All statuses'], 'sort': ['시간순 정렬', 'Sort by time'], 'latest': ['최신순', 'Newest first'], 'oldest': ['오래된순', 'Oldest first'], 'result': ['진행 상황 · 오류', 'Progress and errors'], 'failedRead': ['목록을 불러오지 못했습니다. 다시 시도하세요.', 'Unable to load this list. Try again.'], 'specs': ['카드에는 권장 CPU와 메모리, 기본 디스크 크기를 표시합니다.', 'Cards show recommended CPU and memory and default disk size.'], 'byColumn': ['열 정렬', 'Sort by column'], 'minimum': ['최소 사양', 'Minimum requirements']}
for _lang in ("ko", "en", "de", "es", "fr", "zh-CN"):
    _words = {k: v[0 if _lang == "ko" else 1] for k, v in _templateGlance.items()}
    _section = _json.dumps({"templateGlance": _words}, ensure_ascii=False, indent=2)[1:-2]
    n7("src/messages/" + _lang + ".json", [("{\n", "{" + _section + ",\n", '"templateGlance": {')])

# ==== MOAVI topology-cards 한눈에 ====
n7("src/app/(dashboard)/infrastructure/topology/page.tsx", [
    ("import TopologyDetailsSidebar from './components/TopologyDetailsSidebar'\nimport { Panel } from '@/components/moavi/glance/Glance'\n",
     "import TopologyDetailsSidebar from './components/TopologyDetailsSidebar'\nimport NetworkCards from '@/components/moavi/ipmac/NetworkCards'\nimport { Panel } from '@/components/moavi/glance/Glance'\n",
     "import NetworkCards from '@/components/moavi/ipmac/NetworkCards'"),
    ('  const pbs = useMoaviPbsLinks()\n\n',
     '  const pbs = useMoaviPbsLinks()\n  const [actions, setActions] = useState<HTMLDivElement | null>(null)\n\n',
     '  const [actions, setActions] = useState<HTMLDivElement | null>(null)'),
    ("          <Panel id='network' title={t('network')} icon='ri-node-tree' open={open} toggle={toggle}\n            hint='VLAN · VNet · SDN'>\n            <Diagram network filters={filters} connectionId={connectionId} hv={hv} pbs={pbs} onChange={setFilters} />\n          </Panel>\n",
     "          <Panel id='network' title={t('network')} icon='ri-node-tree' open={open} toggle={toggle}\n            hint='VLAN · VNet · SDN' actions={open && <Box ref={setActions} />}>\n            <Diagram network actions={actions} filters={filters} connectionId={connectionId} hv={hv} pbs={pbs} onChange={setFilters} />\n          </Panel>\n",
     "            hint='VLAN · VNet · SDN' actions={open && <Box ref={setActions} />}>"),
    ('\nfunction Diagram({ network, filters: shared, connectionId, hv: moaviHv, pbs: moaviPbs, onChange }: {\n  network?: boolean\n  filters: TopologyFilters\n',
     '\nfunction Diagram({ network, actions, filters: shared, connectionId, hv: moaviHv, pbs: moaviPbs, onChange }: {\n  network?: boolean\n  actions?: HTMLElement | null\n  filters: TopologyFilters\n',
     'function Diagram({ network, actions, filters: shared, connectionId, hv: moaviHv, pbs: moaviPbs, onChange }: {'),
    ("  const needsNetworkData = !!filters.groupByVlan || filters.viewMode === 'network'\n  const { networkMap } = useTopologyNetworks(connections, needsNetworkData)\n\n",
     "  const needsNetworkData = !!filters.groupByVlan || filters.viewMode === 'network'\n  const { networkMap, loading: networkLoading } = useTopologyNetworks(connections, needsNetworkData)\n\n",
     '  const { networkMap, loading: networkLoading } = useTopologyNetworks(connections, needsNetworkData)'),
    ("      {network ? (\n        <>\n          <Box sx={{ display: 'flex', justifyContent: 'flex-end', p: 1 }}>\n            <TopologyToolbar filters={filters} onChange={onChange} />\n          </Box>\n          {drawing}\n        </>\n      ) : (\n",
     '      {network ? (\n        <NetworkCards actions={actions} connections={connections} filters={filters} hv={moaviHv} networkMap={networkMap}\n          busy={isLoading || networkLoading || !moaviHv}\n          toolbar={<TopologyToolbar filters={filters} onChange={onChange} />}>\n          {drawing}\n        </NetworkCards>\n      ) : (\n',
     '        <NetworkCards actions={actions} connections={connections} filters={filters} hv={moaviHv} networkMap={networkMap}'),
])
_networkCards = {'unknown': ['네트워크 미확인', 'Unknown network'], 'untagged': ['VLAN 없음', 'No VLAN'], 'count': ['VM {count}대', 'VMs {count}'], 'state': ['상태 미확인', 'Unknown status'], 'ip': ['IP 미확인', 'Unknown IP'], 'graph': ['그림 보기', 'Show diagram'], 'cards': ['카드 보기', 'Show cards'], 'empty': ['일치하는 VM이 없습니다.', 'No matching VMs.'], 'failed': ['PNG 저장에 실패했습니다.', 'Could not save PNG.']}
for _lang in ("ko", "en", "de", "es", "fr", "zh-CN"):
    _words = {k: v[0 if _lang == "ko" else 1] for k, v in _networkCards.items()}
    _section = _json.dumps({"networkCards": _words}, ensure_ascii=False, indent=2)[1:-2]
    n7("src/messages/" + _lang + ".json", [("{\n", "{" + _section + ",\n", '"networkCards": {')])
# MOAVI operations/events · changes · task-center 공통 문구 — 한눈에
import json as _ops_json
for _ops_locale in ("ko", "en", "de", "es", "fr", "zh-CN"):
    _ops_strings = {
        'confirmCount': ('저장된 변경 기록 {count, number}건을 영구 삭제합니다. 이 작업은 되돌릴 수 없습니다.', 'All {count, number} saved changes will be permanently deleted. This cannot be undone.'),
        'dayCount': ('{days}일', '{days}d'),
        'groupRows': ('{count, number}행', '{count, number} rows'),
        'shortTime': ('시각', 'Time'),
        'levelLabel': ('수준', 'Level'),
        'levels': ('모든 수준', 'All levels'),
        'activity': ('변경 활동', 'Change activity'),
        'author': ('작업자', 'Author'),
        'action': ('동작', 'Action'),
        'detail': ('변경 내용', 'Changes'),
        'actionAll': ('모든 동작', 'All actions'),
        'resourceAll': ('모든 리소스', 'All resources'),
        'authorAll': ('모든 작업자', 'All authors'),
        'journalSearch': ('리소스, 노드, 작업자 검색', 'Search resource, node or author'),
        'ct': ('컨테이너', 'Container'),
        'pool': ('풀', 'Pool'),
        'shorten': ('보존 기간을 줄이면 새 기간보다 오래된 기록이 삭제됩니다.', 'Shortening the retention period deletes older records.'),
        'invalidRange': ('종료 시각을 시작 시각보다 늦게 지정하세요.', 'The end must be later than the start.'),
        'missing': ('데이터 없음', 'No data'),
        'unit': ('건', ''),
        'objects': ('개', ''),
        'poll': ('{seconds}초마다 갱신', 'Refresh every {seconds}s'),
        'count': ('{count, number}건', '{count, number} records'),
        'review': ('지금 할 일', 'Needs attention'),
        'recentOnly': ('최근 기록 기준', 'Recent records'),
        'clear': ('확인할 항목이 없습니다.', 'No items to review.'),
        'columns': ('열 설정', 'Columns'),
        'group': ('묶기', 'Group by'),
        'none': ('묶기 없음', 'No grouping'),
        'details': ('상세 보기', 'View details'),
        'empty': ('조건에 맞는 항목이 없습니다.', 'No matching records.'),
        'recent': ('최근 이벤트', 'Recent events'),
        'archive': ('작업 보관함', 'Task archive'),
        'eventHint': ('최근 최대 500건 · 작업 행에서 상세 보기', 'Latest 500 at most · Select a task for details'),
        'eventSearch': ('메시지, 대상, 사용자 검색', 'Search message, target or user'),
        'mix': ('작업 {tasks}건 · 로그 {logs}건', '{tasks} tasks · {logs} logs'),
        'errors': ('오류 {count}건', '{count} errors'),
        'only': ('{level}만 보기', 'Show {level} only'),
        'progress': ('진행 확인', 'View progress'),
        'trend': ('이벤트 발생 추이', 'Event trend'),
        'minutes': ('{step}분 단위 · {count}건', '{step} min · {count} events'),
        'hours': ('{hours}시간', '{hours} h'),
        'withErrors': ('오류 포함', 'Includes errors'),
        'withWarnings': ('경고 포함', 'Includes warnings'),
        'level': ('수준별', 'By level'),
        'connection': ('연결별', 'By connection'),
        'node': ('노드별', 'By node'),
        'type': ('유형별', 'By type'),
        'status': ('상태별', 'By status'),
        'target': ('대상별', 'By target'),
        'resource': ('리소스별', 'By resource'),
        'burst': ('연속 변경 묶기', 'Group consecutive changes'),
        'journal': ('변경 내역', 'Change history'),
        'records': ('변경 기록', 'Changes'),
        'resources': ('변경된 리소스', 'Resources changed'),
        'verified': ('작업자 확인', 'Verified author'),
        'inferred': ('작업자 추정', 'Inferred author'),
        'unknown': ('작업자 미확인', 'Unknown author'),
        'rows': ('목록 {count}행 · 원본 기준', '{count} rows · Raw records'),
        'journalHint': ('원본 건수 기준 · 행을 펼쳐 변경 전후 비교', 'Raw count · Expand a row to compare'),
        'compare': ('변경 비교', 'Compare'),
        'login': ('접속 기록', 'Login details'),
        'retention': ('보존 설정', 'Retention'),
        'purge': ('기록 정리', 'Clear history'),
        'scope': ('현재 기간과 필터에 관계없이 모든 테넌트의 변경 기록을 삭제합니다.', 'This deletes the change history of all tenants, regardless of the selected period or filters.'),
        'csv': ('CSV 내보내기', 'Export CSV'),
        'jobs': ('작업 목록', 'Job list'),
        'allJobs': ('전체 작업', 'All jobs'),
        'jobSearch': ('작업명, 대상, 상세 검색', 'Search name, target or details'),
        'jobHint': ('최근 최대 50건 · 행을 누르면 상세 보기', 'Latest 50 at most · Select a row for details'),
        'running': ('실행 중 보기', 'View running'),
        'failed': ('실패·취소', 'Failed or cancelled'),
        'failures': ('실패·취소 {count}건', '{count} failed or cancelled'),
        'split': ('실패 {failed} · 취소 {cancelled}', '{failed} failed · {cancelled} cancelled'),
        'approval': ('승인 대기 {count}건', '{count} awaiting approval'),
        'approve': ('승인 검토', 'Review approval'),
        'result': ('결과 확인', 'View result'),
        'types': ('유형별 작업', 'Jobs by type'),
        'typesHint': ('목록 {count}건 · 유형을 누르면 필터 적용', '{count} listed · Select type to filter'),
        'protection': ('복제 보호 상태 포함', 'Includes protected replicas'),
        'waiting': ('시작 전 작업', 'Waiting to start'),
        'done': ('완료된 작업', 'Completed jobs'),
        'typeCount': ('{count}개 유형', '{count} types'),
        'replica': ('Proxmox 복제', 'Proxmox replica'),
    }
    _ops_text = _ops_json.dumps({"opsOverview": {k: v[0 if _ops_locale == "ko" else 1] for k,v in _ops_strings.items()}}, ensure_ascii=False, indent=2)[2:-2]
    patch(FE / "src/messages" / (_ops_locale + ".json"), [(r"^\{\n", "{\n" + _ops_text + ",\n", '"opsOverview":')])

# MOAVI 한눈에 — 같은 화면의 패치는 앞의 변경에 이어 적용한다.
# upstream 쪽에서 파일을 옮기거나 지운 경우도 기존 patch()의 경고를 남긴다.
def _ops_screen(rel, edits):
    target = fe_path(FE / "src" / rel)
    if not target.is_file():
        patch(target, [])
        return
    for marker, pairs in edits:
        if marker not in target.read_text(encoding="utf-8"):
            patch(target, pairs)


# MOAVI app/(dashboard)/operations/events/page.jsx — 한눈에
_ops_screen("app/(dashboard)/operations/events/page.jsx", [
    ('EventTrend', [
        (re.escape('import { useTranslations }'), 'import { useLocale, useTranslations }', None),
        (re.escape('  Card,\n  CardContent,\n  Chip,\n  FormControl,\n  InputAdornment,\n  MenuItem,\n  Select,\n  Stack,\n  TextField,\n  ToggleButton,\n  ToggleButtonGroup,\n  Tooltip,\n  Typography,\n  alpha,\n  useTheme\n'), """  Chip,
  Tooltip,
  Typography
""", None),
        (re.escape("import { DataGrid } from '@mui/x-data-grid'"), """import { Choice, Header, Highlights, Overview, Panel, Summary, clockOptions, reveal } from '@/components/moavi/operations/Overview'
import EventTrend from '@/components/moavi/operations/EventTrend'
import OperationsGrid from '@/components/moavi/operations/OperationsGrid'""", None),
        (re.escape("import EmptyState from '@/components/EmptyState'\nimport { CardsSkeleton, TableSkeleton } from '@/components/skeletons'\nimport { DonutStatCard, DonutTotalCard } from '@/components/charts/DonutStatCards'\n"), """import { CardsSkeleton } from '@/components/skeletons'
""", None),
        (re.escape('  const theme = useTheme()'), """  const locale = useLocale()
  const [hours, setHours] = useState(6)
  const [slot, setSlot] = useState(null)
  const [running, setRunning] = useState(false)
  const [now, setNow] = useState(Date.now)
  const tr = useTranslations('opsOverview')""", None),
        (re.escape("isLoading, mutate } = useSWRFetch(view === 'recent' ? '/api/v1/events?limit=500' : null"), "isLoading, isValidating, mutate } = useSWRFetch('/api/v1/events?limit=500'", None),
        (re.escape('  const loading = isLoading'), """  useEffect(() => {
    if (view === 'archive' && !isLoading) reveal('task-archive')
  }, [view, isLoading])
  useEffect(() => {
    if (!isValidating && !error && !slot) setNow(Date.now())
  }, [isValidating, error, slot])""", None),
        (re.escape('  const filtered = useMemo'), '  const base = useMemo', None),
        (re.escape('const matchLevel = levelFilter'), "const matchLevel = running ? e.status === 'running' : levelFilter", None),
        (re.escape('}, [events, q, levelFilter, categoryFilter, connectionFilter])'), """}, [events, q, levelFilter, categoryFilter, connectionFilter, running])

  const filtered = slot ? base.filter(e => Date.parse(e.ts) >= slot.from && Date.parse(e.ts) < slot.to) : base""", None),
        (re.escape("  // Stats\n  const stats = useMemo(() => {\n    const total = filtered.length\n    const errors = filtered.filter(e => e.level === 'error').length\n    const warnings = filtered.filter(e => e.level === 'warning').length\n    const running = filtered.filter(e => e.status === 'running').length\n\n\nreturn { total, errors, warnings, running }\n  }, [filtered])\n\n"), '', None),
        (re.escape('if (!status) return null'), "if (!status) return '—'", None),
        (re.escape('sx={{ minWidth: 70 }}'), 'variant="outlined"', None),
        (re.escape('new Date(params.row.ts).toLocaleString()'), 'new Date(params.row.ts).toLocaleString(locale, clockOptions(locale))', None),
        (re.escape("field: 'ts',\n        headerName: t('eventsPage.columnDate'),\n        width: 120,\n        "), """field: 'ts',
        headerName: t('eventsPage.columnDate'),
        flex: 0.88, minWidth: 73,
        """, None),
        (re.escape("field: 'level',\n        headerName: t('eventsPage.columnLevel'),\n        width: 100,\n        "), """field: 'level',
        headerName: t('eventsPage.columnLevel'),
        flex: 0.74, minWidth: 61,
        """, None),
        (re.escape("field: 'category',\n        headerName: t('eventsPage.columnType'),\n        width: 100,\n        "), """field: 'category',
        headerName: t('eventsPage.columnType'),
        flex: 0.78, minWidth: 65,
        """, None),
        (re.escape("field: 'typeLabel',\n        headerName: t('eventsPage.columnAction'),\n        width: 160,\n        "), """field: 'typeLabel',
        headerName: t('eventsPage.columnAction'),
        flex: 1.02, minWidth: 85,
        """, None),
        (re.escape("field: 'entity',\n        headerName: t('eventsPage.columnEntity'),\n        width: 120,\n        "), """field: 'entity',
        headerName: t('eventsPage.columnEntity'),
        flex: 1.15, minWidth: 95,
        """, None),
        (re.escape("field: 'node',\n        headerName: t('eventsPage.columnNode'),\n        width: 150,\n        "), """field: 'node',
        headerName: t('eventsPage.columnNode'),
        flex: 1.0, minWidth: 83,
        """, None),
        (re.escape("field: 'status',\n        headerName: t('eventsPage.columnStatus'),\n        width: 110,\n        "), """field: 'status',
        headerName: t('eventsPage.columnStatus'),
        flex: 0.9, minWidth: 75,
        """, None),
        (re.escape("field: 'duration',\n        headerName: t('eventsPage.columnDuration'),\n        width: 80,\n        "), """field: 'duration',
        headerName: t('eventsPage.columnDuration'),
        flex: 0.88, minWidth: 73,
        """, None),
        (re.escape("field: 'user',\n        headerName: t('eventsPage.columnUser'),\n        width: 200,\n        "), """field: 'user',
        headerName: t('eventsPage.columnUser'),
        flex: 1.32, minWidth: 110,
        """, None),
        (re.escape('minWidth: 250'), 'minWidth: 145', None),
        (re.escape("          <Typography variant='body2' sx={{ color: 'text.secondary' }}>\n            {params.row.node}\n          </Typography>"), """          <Box sx={{ minWidth: 0 }}>
              <Typography variant='body2'>{params.row.node || '—'}</Typography>
              <Typography variant='caption' display='block' title={params.row.connectionName}>{params.row.connectionName}</Typography>
            </Box>""", None),
        (re.escape('    [t]\n  )\n\n  // Header Actions, shared by both views\n  const header = (') + r"[\s\S]*?" + re.escape(": 'divider'\n                  }\n                }}\n              />\n            </Box>\n          )}\n        </Box>\n      </Card>\n\n") + r"(?=" + re.escape('      {/* Task Detail Dialog */}\n      <TaskDetailDialog\n        open={dialogOpen}\n        task={selectedTask}') + ")", """    [t, locale]
  )

  const levels = { all: t('eventsPage.allLevels'), error: t('eventsPage.levelError'), warning: t('eventsPage.levelWarning'), info: t('eventsPage.levelInfo') }
  const categories = { all: t('eventsPage.allTypes'), task: t('eventsPage.tasks'), log: t('eventsPage.logs') }
  const chooseLevel = value => {
    setRunning(value === 'running')
    setLevelFilter(value === 'running' ? 'all' : value)
  }
  const show = value => {
    chooseLevel(value)
    reveal('recent-events')
  }
  const total = filtered.length
  const tasks = filtered.filter(row => row.category === 'task').length
  const distribution = ['error', 'warning', 'info'].map((key, i) => {
    const value = filtered.filter(row => row.level === key).length
    const percentage = total ? (value / total).toLocaleString(locale, { style: 'percent', maximumFractionDigits: 1 }) + ' · ' : ''

    return {
      label: levels[key], value, tone: ['red', 'amber', 'teal'][i],
      icon: ['ri-error-warning-line', 'ri-alert-line', 'ri-information-line'][i],
      hint: percentage + tr('only', { level: levels[key] }), active: levelFilter === key, onClick: () => show(key)
    }
  })
  const items = [
    { label: tr('recent'), value: total, icon: 'ri-pulse-line', tone: 'blue', hint: tr('mix', { tasks, logs: total - tasks }), onClick: () => show('all') },
    { label: t('eventsPage.statusRunning'), value: filtered.filter(row => row.status === 'running').length, icon: 'ri-loader-4-line', tone: 'blue', hint: tr('progress'), active: running, onClick: () => show('running') },
    ...distribution
  ]
  const actions = [
    filtered.find(row => row.level === 'error'), filtered.find(row => row.level === 'warning'),
    filtered.find(row => row.status === 'running')
  ].filter((row, i, all) => row && all.indexOf(row) === i).map(row => ({
    title: row.category === 'task' ? [row.entity, formatTaskType(row.type, t) || row.typeLabel, row.status === 'running' ? t('eventsPage.statusRunning') : levels[row.level]].filter(Boolean).join(' · ') : row.message,
    detail: [row.connectionName, row.node, row.category === 'task' && row.message].filter(Boolean).join(' · '),
    tone: row.level === 'error' ? 'red' : row.level === 'warning' ? 'amber' : 'blue',
    icon: row.status === 'running' ? 'ri-swap-line' : 'ri-error-warning-line',
    label: row.category === 'task' ? (row.status === 'running' ? tr('progress') : t('tasks.viewLog')) : tr('only', { level: levels[row.level] }),
    onClick: () => row.category === 'task' ? handleRowDoubleClick({ row }) : show(row.level)
  }))
  const ready = Array.isArray(eventsResponse?.data) && !error
  const archive = view === 'archive'
  const openArchive = () => archive ? reveal('task-archive') : setView('archive')

  return (
    <Overview>
      <Header title={t('events.title')} interval={eventsRefreshInterval} refresh={() => mutate()} busy={isValidating}
        danger badge={ready && distribution[0].value > 0 && tr('errors', { count: distribution[0].value })}>
        <Button variant='contained' startIcon={<i className='ri-history-line' />} onClick={openArchive}>{tr('archive')}</Button>
      </Header>
      {isLoading && !eventsResponse ? <CardsSkeleton count={3} /> : !ready ?
        <Alert severity='error' action={<Button onClick={() => mutate()}>{t('common.retry')}</Button>}>{error?.message || tr('missing')}</Alert> :
        <>
          <Summary items={items} segments={distribution} />
          <Highlights actions={actions}>
            <EventTrend rows={base} hours={hours} now={now} setHours={setHours} slot={slot} setSlot={setSlot} />
          </Highlights>
          <Panel id='recent-events' title={tr('recent')} icon='ri-calendar-event-line' count={total} extra={<>
            {slot && <Chip size='small' label={[slot.from,slot.to].map(ms => new Date(ms).toLocaleTimeString(locale, { ...clockOptions(locale), hour: '2-digit', minute: '2-digit' })).join(' – ')} onDelete={() => setSlot(null)} />}
            <small>{tr('eventHint')}</small>
          </>}>
            <OperationsGrid rows={filtered} columns={columns} openRow={handleRowDoubleClick} isDetail={row => row.category === 'task'}
              sizes={[25, 50, 100]} search={{ value: q, set: setQ, label: tr('eventSearch') }}
              filtersKey={JSON.stringify([q, levelFilter, running, categoryFilter, connectionFilter, slot])}
              groupOptions={{ level: tr('level'), connectionName: tr('connection'), node: tr('node'), category: tr('type') }}
              groupLabel={(row, key) => key === 'level' ? levels[row.level] : key === 'category' ? categories[row.category] : row[key]}
              reset={() => { setQ(''); chooseLevel('all'); setCategoryFilter('all'); setConnectionFilter('all'); setSlot(null) }}
              rowClass={({ row }) => 'row-' + row.level}>
              <Choice label={t('eventsPage.columnLevel')} value={running ? 'running' : levelFilter} set={chooseLevel} options={{ ...levels, running: t('eventsPage.statusRunning') }} />
              <Choice label={t('eventsPage.columnType')} value={categoryFilter} set={setCategoryFilter} options={categories} />
              <Choice label={t('eventsPage.allConnections')} value={connectionFilter} set={setConnectionFilter}
                options={Object.fromEntries(connections.map(c => [c, c === 'all' ? t('eventsPage.allConnections') : c]))} />
            </OperationsGrid>
          </Panel>
        </>
      }
      <Panel id='task-archive' title={tr('archive')} icon='ri-history-line' extra={<>
        {archive && <button type='button' onClick={() => setArchiveRefreshedAt(Date.now())}><i className='ri-refresh-line'/> {t('common.refresh')}</button>}
        <button type='button' aria-expanded={archive} onClick={() => setView(archive ? 'recent' : 'archive')}>
          {t(archive ? 'changes.collapse' : 'changes.expand')} <i className={archive ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'}/>
        </button>
      </>}>
        {archive && <TaskArchive refreshedAt={archiveRefreshedAt} />}
      </Panel>

""", None),
        (re.escape('    </Box>\n  )\n}'), """    </Overview>
  )
}""", None),
    ]),
    ("tr('shortTime')", [
        (re.escape("headerName: t('eventsPage.columnDate')"), "headerName: tr('shortTime')", None),
        (re.escape("headerName: t('eventsPage.columnLevel')"), "headerName: tr('levelLabel')", None),
        (re.escape("const levels = { all: t('eventsPage.allLevels')"), "const levels = { all: tr('levels')", None),
        (re.escape('    [t, locale]'), '    [t, locale, tr]', None),
        (re.escape("          ) : null\n      },\n      {\n        field: 'user',"), """          ) : '—'
      },
      {
        field: 'user',""", None),
    ]),
    ('row-log', [
        (re.escape("rowClass={({ row }) => 'row-' + row.level}"), """rowClass={({ row }) => {
                const failed = row.status && row.status !== 'running' && row.status !== 'OK' && !row.status.includes('WARNINGS')
                const tone = failed ? 'error' : row.status?.includes('WARNINGS') ? 'warning' : row.level
                return 'row-' + tone + (row.category === 'task' ? '' : ' row-log')
              }}""", None),
        (re.escape('const handleRowDoubleClick ='), 'const openTask =', None),
        (re.escape('handleRowDoubleClick({ row })'), 'openTask({ row })', None),
        (re.escape('openRow={handleRowDoubleClick}'), 'openRow={openTask}', None),
        (re.escape('  // Handle double-click on row'), '  // Shared by the row, detail button and review shortcuts.', None),
    ]),
])

# MOAVI components/events/TaskArchive.tsx — 한눈에
_ops_screen("components/events/TaskArchive.tsx", [
    ('clockOptions', [
        (re.escape("import { DonutStatCard, DonutTotalCard } from '@/components/charts/DonutStatCards'"), "import { clockOptions } from '@/components/moavi/operations/Overview'", None),
        (re.escape('const summary = meta?.summary ?? { total: 0, ok: 0, warning: 0, error: 0, running: 0 }'), 'const summary = meta?.summary', None),
        (re.escape("      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', lg: 'repeat(4, 1fr)' ") + r"[\s\S]*?" + re.escape("('eventsPage.archive.statusError')} value={summary.error} total={summary.total} color={theme.palette.error.main} />\n      </Box>\n\n") + r"(?=" + re.escape("      <Card variant='outlined' sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow") + ")", """      <Stack direction='row' spacing={2} sx={{ alignItems: 'center', flexWrap: 'wrap', px: 2, pt: 1.5 }}>
        {summary ? <>
          <strong>{t('eventsPage.archive.total')} {summary.total}</strong>
          <span style={{color: 'var(--green)'}}>{t('eventsPage.archive.statusOk')} {summary.ok}</span>
          <span style={{color: 'var(--red)'}}>{t('eventsPage.archive.statusError')} {summary.error}</span>
          <span style={{color: 'var(--amber)'}}>{t('eventsPage.archive.statusWarning')} {summary.warning}</span>
          <span style={{color: 'var(--blue)'}}>{t('eventsPage.statusRunning')} {summary.running}</span>
        </> : <span>{t('opsOverview.missing')}</span>}
        <TaskHistoryRetention />
      </Stack>

""", None),
        (re.escape('            <TaskHistoryRetention />\n'), '', None),
        (re.escape("<Card variant='outlined' sx={{ flex: 1,"), "<Card variant='outlined' sx={{ border: 0, boxShadow: 'none',", None),
        (re.escape("          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center' }}>"), """          <Box sx={{
            display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center',
            '& > .MuiTextField-root': { flex: '1 1 115px', minWidth: 0 },
            '& .MuiInputBase-root': { height: 36, fontSize: 13 },
            '& > .MuiTextField-root:has(input[type=datetime-local])': { order: 2, flexBasis: '45%', mt: 1 }
          }}>""", None),
        (re.escape("        {/* Absolute scroller: the rows never size the page, only this card. */}\n        <Box sx={{ flex: 1, minHeight: 0, position: 'relative' }}>\n          <Box sx={{ position: 'absolute', inset: 0, overflowY: 'auto', px: 2, pb: 1 }}>\n"), """        <Box>
          <Box sx={{ px: 2, pb: 1 }}>
""", None),
        (re.escape('gridTemplateColumns: ROW_COLUMNS,'), "gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', lg: ROW_COLUMNS },", None),
        (re.escape("minmax(110px, 1.3fr) 72px 24px'"), "minmax(110px, 1.3fr) 72px 24px 18px'", None),
        (re.escape('{statusGlyph(row)}'), """{statusGlyph(row)}
                            <i className='ri-arrow-right-s-line' />""", None),
        (re.escape("{ hour: '2-digit', minute: '2-digit' }"), "{ ...clockOptions(locale), hour: '2-digit', minute: '2-digit' }", None),
    ]),
    ('familyOpen', [
        (re.escape("import ListItemText from '@mui/material/ListItemText'"), "import { Button, Dialog, DialogTitle, DialogContent, DialogActions, FormControlLabel } from '@mui/material'", None),
        (re.escape('  const [families, setFamilies]'), """  const [familyOpen, setFamilyOpen] = useState(false)
  const [families, setFamilies]""", None),
        (re.escape("            <TextField\n              select\n              size='small'\n              label={t('eventsPage.archive.families')}") + r"[\s\S]*?" + re.escape('{t(`eventsPage.archive.${FAMILY_LABEL_KEYS[family]}`)} />\n                </MenuItem>\n              ))}\n            </TextField>\n\n') + r"(?=" + re.escape("            <TextField\n              size='small'\n              label={t('eventsPage.archive.vmid')}\n         ") + ")", """            <Button variant='outlined' size='small' aria-haspopup='dialog' aria-label={t('eventsPage.archive.families')}
              sx={{ height: 36, maxWidth: 210, gap: 1 }} onClick={() => setFamilyOpen(true)}>
              {t('eventsPage.archive.families')} · {renderFamilies()}
            </Button>
            <Dialog open={familyOpen} onClose={() => setFamilyOpen(false)} fullWidth maxWidth='xs'>
              <DialogTitle>{t('eventsPage.archive.families')}</DialogTitle>
              <DialogContent sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
                <FormControlLabel label={t('eventsPage.archive.familyAll')} sx={{ gridColumn: '1 / -1' }}
                  control={<Checkbox checked={allFamilies} indeterminate={!allFamilies && families.length > 0}
                    onChange={() => setFamilies(allFamilies ? [] : [...TASK_FAMILIES])} />} />
                {TASK_FAMILIES.map(family => (
                  <FormControlLabel key={family} label={t('eventsPage.archive.' + FAMILY_LABEL_KEYS[family])}
                    control={<Checkbox checked={families.includes(family)} onChange={(_, checked) =>
                      setFamilies(TASK_FAMILIES.filter(f => f === family ? checked : families.includes(f)))} />} />
                ))}
              </DialogContent>
              <DialogActions><Button variant='contained' onClick={() => setFamilyOpen(false)}>{t('common.close')}</Button></DialogActions>
            </Dialog>

""", None),
        (re.escape('          {(unavailable.length'), """          {!rangeValid && <Typography color='error' variant='body2'>{t('opsOverview.invalidRange')}</Typography>}
          {(unavailable.length""", None),
        (re.escape('        {families.map(f => ('), '        {families.slice(0, 2).map(f => (', None),
        (re.escape("    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minHeight: 0 }}>"), "    <Box sx={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>", None),
    ]),
])

# MOAVI components/events/TaskArchive.test.tsx — 한눈에
_ops_screen("components/events/TaskArchive.test.tsx", [
    ('eventsPage.archive.total 45', [
        (re.escape("vi.mock('@/components/charts/DonutStatCards', () => ({\n  DonutTotalCard: ({ title, value }: any) => <div data-testid='donut-total'>{`${title}:${value}`}</div>,\n  DonutStatCard: ({ title, value }: any) => <div data-testid='donut'>{`${title}:${value}`}</div>,\n}))\n"), '', None),
        (re.escape("expect(screen.getByTestId('donut-total')).toHaveTextContent('eventsPage.archive.total:45')"), """expect(screen.getByText('eventsPage.archive.total 45')).toBeInTheDocument()
    expect(screen.getByText('eventsPage.statusRunning 1')).toBeInTheDocument()""", None),
    ]),
    ('familyDialog', [
        (re.escape("    fireEvent.click(within(openSelect('eventsPage.archive.families')).getByText('eventsPage.archive.familyAll'))"), """    fireEvent.click(screen.getByRole('button', { name: 'eventsPage.archive.families' }))
    const familyDialog = within(screen.getByRole('dialog'))
    fireEvent.click(familyDialog.getByText('eventsPage.archive.familyAll'))""", None),
        (re.escape("within(screen.getByRole('listbox')).getByText('eventsPage.archive.familyMigration')"), "familyDialog.getByText('eventsPage.archive.familyMigration')", None),
        (re.escape("within(screen.getByRole('listbox')).getByText('eventsPage.archive.familyHa')"), "familyDialog.getByText('eventsPage.archive.familyHa')", None),
        (re.escape("within(screen.getByRole('listbox')).getByText('eventsPage.archive.familyAll')"), "familyDialog.getByText('eventsPage.archive.familyAll')", None),
    ]),
])

# MOAVI app/(dashboard)/operations/changes/page.tsx — 한눈에
_ops_screen("app/(dashboard)/operations/changes/page.tsx", [
    ("tr('purge')", [
        (re.escape('  IconButton,'), '', None),
        (re.escape('import ChangeJournal'), """import { Header, Overview } from '@/components/moavi/operations/Overview'
import { useRefreshInterval } from '@/hooks/useRefreshInterval'
import ChangeJournal""", None),
        (re.escape('  const toast = useToast()'), """  const toast = useToast()
  const tr = useTranslations('opsOverview')
  const interval = useRefreshInterval(30000)""", None),
        (re.escape('data: response, isLoading, error'), 'data: response, isLoading, isValidating, error', None),
        (re.escape('  // Icon-only actions, pinned right. Each carries its own aria-label: with no') + r"[\s\S]*?" + re.escape("     )}\n    </>\n  )\n\n  return (\n    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, height: '100%', minHeight: 0 }}>\n") + r"(?=" + re.escape("      {error && <Alert severity='error'>{t('common.error')}</Alert>}\n      {response?.truncated && (\n        <") + ")", """  const toolbar = (filtered: JournalChange[], period = '30d') => (
    <Header title={t('changes.title')} badge={t('changes.period.' + period)} interval={interval} refresh={() => mutate()} busy={isValidating}>
      {canManage && <>
        <Tooltip describeChild title={t('changes.retentionInfo', { days: currentRetention })}>
          <Button size='small' variant='outlined' startIcon={<i className='ri-settings-3-line' />} onClick={handleOpenSettings}>
            {tr('retention')}
          </Button>
        </Tooltip>
        <Button size='small' color='error' variant='outlined' startIcon={<i className='ri-delete-bin-line' />}
          disabled={!totalRecords || !!error} onClick={() => setPurgeOpen(true)}>
          {tr('purge')}
        </Button>
      </>}
      <Button size='small' variant='contained' startIcon={<i className='ri-download-line' />}
        onClick={() => exportCsv(filtered)} disabled={!filtered.length}>
        {tr('csv')}
      </Button>
    </Header>
  )

  return (
    <Overview>
""", None),
        (re.escape('      {changes.length === 0 ? ('), """      {changes.length === 0 && toolbar([])}
      {changes.length === 0 ? (""", None),
        (re.escape('toolbar={toolbar} fill timeline'), 'toolbar={toolbar} timeline', None),
        (re.escape('<Dialog open={purgeOpen} onClose={() => setPurgeOpen(false)}'), '<Dialog open={purgeOpen && canManage} onClose={() => !purging && setPurgeOpen(false)}', None),
        (re.escape("            {t('changes.purgeDescription', { count: totalRecords })}"), """            {tr('scope')}
          </Typography>
          <Typography sx={{ mt: 2, fontWeight: 600 }} color='error'>
            {t('changes.purgeDescription', { count: totalRecords })}""", None),
        (re.escape('onClick={handlePurge} disabled={purging}'), 'onClick={handlePurge} disabled={purging || !totalRecords || !!error}', None),
        (re.escape('<Button onClick={() => setPurgeOpen(false)}>'), '<Button disabled={purging} onClick={() => setPurgeOpen(false)}>', None),
        (re.escape('    </Box>\n  )'), """    </Overview>
  )""", None),
        (re.escape('  Box,\n'), '', None),
    ]),
    ("tr('confirmCount'", [
        (re.escape("{t('changes.purgeDescription', { count: totalRecords })}"), "{tr('confirmCount', { count: totalRecords })}", None),
        (re.escape("{error && <Alert severity='error'>{t('common.error')}</Alert>}"), """{error && <Alert severity='error' action={<Button onClick={() => mutate()}>{t('common.retry')}</Button>}>
        {t('common.error')}
      </Alert>}""", None),
        (re.escape('{changes.length === 0 ? (\n        <EmptyState'), """{changes.length === 0 ? !error && (
        <EmptyState""", None),
        (re.escape('          <Slider\n            value={retentionDays}'), """          <Slider
            aria-label={t('changes.retentionDays')}
            value={retentionDays}""", None),
        (re.escape("            marks={[\n              { value: 7, label: '7d' },\n              { value: 30, label: '30d' },\n              { value: 90, label: '90d' },\n              { value: 180, label: '180d' },\n              { value: 365, label: '365d' }\n            ]}\n            valueLabelDisplay='auto'\n            valueLabelFormat={v => `${v}d`}\n"), """            marks={[7, 30, 90, 180, 365].map(value => ({ value, label: tr('dayCount', { days: value }) }))}
            valueLabelDisplay='auto'
            valueLabelFormat={v => tr('dayCount', { days: v })}
""", None),
    ]),
])

# MOAVI app/(dashboard)/operations/changes/page.test.tsx — 한눈에
_ops_screen("app/(dashboard)/operations/changes/page.test.tsx", [
    ('Clear history', [
        (re.escape("vi.mock('@/hooks/useChanges'"), """vi.mock('@/hooks/useRefreshInterval', () => ({ useRefreshInterval: () => 30000 }))
vi.mock('@/hooks/useChanges'""", None),
        (re.escape("  await userEvent.click(screen.getByRole('button', { name: 'Purge all changes' }))"), "  await userEvent.click(screen.getByRole('button', { name: 'Clear history' }))", None),
        (re.escape("acme'\n    renderWithProviders(<ChangesPage />)\n\n    expect(screen.queryByRole('button', { name: 'Settings' })).not.toBeInTheDocument()\n    expect(screen.queryByRole('button', { name: 'Purge all changes' })).not.toBeInTheDocument()"), """acme'
    renderWithProviders(<ChangesPage />)

    expect(screen.queryByRole('button', { name: 'Settings' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clear history' })).not.toBeInTheDocument()""", None),
        (re.escape("    expect(screen.queryByRole('button', { name: 'Purge all changes' })).not.toBeInTheDocument()"), "    expect(screen.queryByRole('button', { name: 'Clear history' })).not.toBeInTheDocument()", None),
        (re.escape("  await userEvent.click(screen.getByRole('button', { name: 'Settings' }))"), "  await userEvent.click(screen.getByRole('button', { name: 'Retention' }))", None),
        (re.escape("it('hides settings and purge outside the provider tenant', () => {\n    state.tenant = 'acme'\n    renderWithProviders(<ChangesPage />)\n\n    expect(screen.queryByRole('button', { name: 'Settings' })).not.toBeInTheDocument()"), """it('hides settings and purge outside the provider tenant', () => {
    state.tenant = 'acme'
    renderWithProviders(<ChangesPage />)

    expect(screen.queryByRole('button', { name: 'Retention' })).not.toBeInTheDocument()""", None),
        (re.escape("    expect(screen.queryByRole('button', { name: 'Settings' })).not.toBeInTheDocument()"), "    expect(screen.queryByRole('button', { name: 'Retention' })).not.toBeInTheDocument()", None),
        (re.escape('    expect(dialog.getByText(/7,?321/))'), """    expect(dialog.getByText(/all tenants/)).toBeVisible()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(dialog.getByText(/7,?321/))""", None),
    ]),
])

# MOAVI components/changes/ActivityTimeline.tsx — 한눈에
_ops_screen("components/changes/ActivityTimeline.tsx", [
    ('ops-segments', [
        (re.escape('import { useLocale'), """import { useId } from 'react'
import { CardHeading, clockOptions } from '@/components/moavi/operations/Overview'
import { useLocale""", None),
        (re.escape('import { Box, Chip, ToggleButton, ToggleButtonGroup, Typography }'), 'import { Box, Chip, Typography }', None),
        (re.escape('  const theme = useTheme()'), """  const theme = useTheme()
  const gradient = useId()""", None),
        (re.escape('new Date(ms).toLocaleTimeString(locale, { hour:'), 'new Date(ms).toLocaleTimeString(locale, { ...clockOptions(locale), hour:', None),
        (re.escape('d.toLocaleTimeString(locale, { hour:'), 'd.toLocaleTimeString(locale, { ...clockOptions(locale), hour:', None),
        (re.escape('  const selectedBucket = selected === null ? undefined : buckets.find(b => b.from === selected)') + r"[\s\S]*?" + re.escape('S.map(p => <ToggleButton key={p} value={p}>{t(`changes.period.${p}`)}</ToggleButton>)}\n        </ToggleButtonGroup>\n      </Box>\n\n') + r"(?=" + re.escape('      {/* The chart keeps its keyboard layer: the focus ring shows for the\n          keyboard only, not after ') + ")", """  const present = FAMILIES.filter(f => family === f || buckets.some(b => b.counts[f] > 0))

  return (
    <Box className='ops-card'>
      <CardHeading title={t('changes.activity')} icon='ri-bar-chart-2-line' extra={<>
        <small style={{ marginLeft: 0 }}>{t('changes.activitySummary', summary)}</small>
        <div className='ops-segments'>
          {PERIODS.map(p => <button type='button' key={p} aria-pressed={period === p} onClick={() => onPeriod(p)}>{t('changes.period.' + p)}</button>)}
        </div>
      </>} />

""", None),
        (re.escape('height={110} sx={{'), 'height={146} sx={{ mt: 1.5,', None),
        (re.escape('top: 4, right: 4, left: 0, bottom: 0'), 'top: 16, right: 26, left: 12, bottom: 6', None),
        (re.escape('if (b) onSelect(b.total === 0 || b.from === selected ? null : b)'), 'if (b?.total) onSelect(b.from === selected ? null : b)', None),
        (re.escape('          <CartesianGrid'), """          <defs>
            {FAMILIES.map(f => (
              <linearGradient id={gradient + f} key={f} x2='0' y2='1'>
                <stop stopColor={colors[f]} stopOpacity={0.65} />
                <stop offset='1' stopColor={colors[f]} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid""", None),
        (re.escape('<YAxis width={28}'), '<YAxis width={40}', None),
        (re.escape('              fill={colors[f]}'), "              fill={'url(#' + gradient + f + ')'}", None),
        (re.escape('gap: 0.5, mt: 0.5'), "gap: 0.25, mt: 0.5, justifyContent: 'center', pb: 1", None),
        (re.escape("sx={{ height: 22, fontSize: '0.75rem', borderColor: 'divider' }}"), "sx={{ height: 22, fontSize: 12, border: 0, '& .MuiChip-label': { px: 0.5 } }}", None),
    ]),
    ('opsOverview.activity', [
        (re.escape("title={t('changes.activity')}"), "title={t('opsOverview.activity')}", None),
    ]),
])

# MOAVI components/changes/AuthorCell.tsx — 한눈에
_ops_screen("components/changes/AuthorCell.tsx", [
    ('stacked?: boolean', [
        (re.escape('import TaskLogButton'), """import { clockOptions } from '@/components/moavi/operations/Overview'
import TaskLogButton""", None),
        (re.escape('function AuthorCell({ changes }: Readonly<{ changes: readonly JournalChange[] }>)'), 'function AuthorCell({ changes, stacked }: Readonly<{ changes: readonly JournalChange[]; stacked?: boolean }>)', None),
        (re.escape("      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>\n        <AttributionIcon level={level} />"), """      <Box sx={{ display: 'flex', flexDirection: stacked ? 'column' : 'row', alignItems: stacked ? 'start' : 'center', gap: 0.5, minWidth: 0 }}>
        {!stacked && <AttributionIcon level={level} />}""", None),
        (re.escape('fontStyle: unnamed'), "maxWidth: '100%', fontWeight: stacked ? 600 : 400, fontStyle: unnamed", None),
        (re.escape('          {text}\n        </Typography>'), """          {text}
        </Typography>
        {stacked && <Box component='small' sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <AttributionIcon level={level} />{t(meta.label)}
        </Box>}""", None),
        (re.escape('toLocaleTimeString(locale, { hour:'), 'toLocaleTimeString(locale, { ...clockOptions(locale), hour:', None),
    ]),
])

# MOAVI components/changes/ChangeJournal.tsx — 한눈에
_ops_screen("components/changes/ChangeJournal.tsx", [
    ('journal-list', [
        (re.escape('import ActivityTimeline from'), """import { CardHeading, Choice, Filters, Highlights, Search, Summary, clockOptions, reveal } from '@/components/moavi/operations/Overview'
import ActivityTimeline, { bucketLabel } from""", None),
        (re.escape('toolbar?: (filtered: JournalChange[])'), 'toolbar?: (filtered: JournalChange[], period?: Period)', None),
        (re.escape('const DAY ='), """const resourceKey = (c: JournalChange) => JSON.stringify([c.connectionId || c.connectionName, c.resourceType, c.resourceId])
const resourceCount = (rows: JournalChange[]) => new Set(rows.map(resourceKey)).size

const DAY =""", None),
        (re.escape('new Date(ts).toLocaleTimeString(locale, { hour:'), 'new Date(ts).toLocaleTimeString(locale, { ...clockOptions(locale), hour:', None),
        (re.escape('b.start.toLocaleTimeString(locale, { hour:'), 'b.start.toLocaleTimeString(locale, { ...clockOptions(locale), hour:', None),
        (re.escape('b.end.toLocaleTimeString(locale, { hour:'), 'b.end.toLocaleTimeString(locale, { ...clockOptions(locale), hour:', None),
        (re.escape('d.toLocaleString(locale, { dateStyle:'), 'd.toLocaleString(locale, { ...clockOptions(locale), dateStyle:', None),
        (re.escape('new Date(iso).toLocaleString(locale, { dateStyle:'), 'new Date(iso).toLocaleString(locale, { ...clockOptions(locale), dateStyle:', None),
        (re.escape('  const [search, setSearch]'), """  const tr = useTranslations('opsOverview')
  const [confidence, setConfidence] = useState('')
  const [group, setGroup] = useState('burst')
  const [search, setSearch]""", None),
        (re.escape('() => filterJournal(changes, { search, family, resourceType, user, from: periodStart(period, now) }),\n    [changes, search, family, resourceType, user, period, now]'), """() => filterJournal(changes, { search, family, resourceType, user, from: periodStart(period, now) })
      .filter(c => !confidence || confidence === c.attribution),
    [changes, search, family, resourceType, user, period, now, confidence]""", None),
        (re.escape('  const entries = useMemo(() => groupBursts(filtered), [filtered])'), """  const entries = useMemo(() => {
    const list = groupBursts(filtered, group === 'none' ? -1 : undefined)
    if (group !== 'resource') return list

    const grouped = new Map<string, JournalEntry[]>()
    for (const entry of list) {
      const key = resourceKey(entry.latest)
      if (!grouped.has(key)) grouped.set(key, [])
      grouped.get(key)!.push(entry)
    }
    return Array.from(grouped.values()).flat()
  }, [filtered, group])""", None),
        (re.escape('  const columns = showResource'), """  const columns = timeline
    ? '1.25fr 1.2fr 1.8fr 1fr 0.85fr 108px 24px'
    : showResource""", None),
        (re.escape("    if (INFRA_TYPES.has(c.resourceType || '')) {\n      const name"), """    if (timeline) {
      const type = c.resourceType || ''
      const name = c.resourceName || String(c.resourceId ?? '—')
      return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
          {INFRA_TYPES.has(type) ? <i className={INFRA_ICONS[type]} /> : type === 'node'
            ? <NodeGlyph dark={dark} dotBorder={dotBorder} />
            : <GuestGlyph type={type === 'ct' ? 'lxc' : 'qemu'} status={guestStatus[String(c.connectionId) + ':' + c.resourceId]} dotBorder={dotBorder} />}
          <Box sx={{ minWidth: 0 }}>
            <Typography noWrap title={name} sx={{ fontWeight: 600, fontSize: 13 }}>{name}</Typography>
            <small>{RESOURCE_LABELS[type] || type} {['vm', 'ct'].includes(type) && c.resourceId}</small>
          </Box>
        </Box>
      )
    }
    if (INFRA_TYPES.has(c.resourceType || '')) {
      const name""", None),
        (re.escape('  const locationCell = (c: JournalChange) => ('), """  const locationCell = (c: JournalChange) => timeline ? (
    <Box sx={{ minWidth: 0 }}>
      <Typography noWrap sx={{ fontSize: 13, fontWeight: 600 }}>{c.connectionName || c.connectionId}</Typography>
      <Typography variant='caption' display='block' noWrap>{c.node}</Typography>
    </Box>
  ) : (""", None),
        (re.escape('    gridTemplateColumns: columns,\n    columnGap'), """    gridTemplateColumns: timeline ? { xs: 'repeat(2, minmax(0,1fr))', lg: columns } : columns,
    minHeight: timeline ? 52 : undefined,
    columnGap""", None),
        (re.escape("    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>\n      <Box>\n        {sectionTitle"), """    <Box sx={timeline ? { display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0,1fr) minmax(0,1fr)' }, gap: 2 }
      : { display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box>
        {sectionTitle""", None),
        (re.escape("gridTemplateColumns: '48px 20px minmax(110px, 160px) minmax(0, 1fr) minmax(80px, 140px) 18px',"), "gridTemplateColumns: timeline ? { xs: '1fr 1fr', lg: '64px 20px 1fr 1.2fr 1fr 18px' } : '48px 20px minmax(110px, 160px) minmax(0, 1fr) minmax(80px, 140px) 18px',", None),
        (re.escape("<Box key={e.key} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>"), """<Box key={e.key} id={timeline ? 'change-' + c.id : undefined}
        sx={timeline ? { borderBottom: '1px solid', borderColor: 'divider', scrollMarginTop: 80 } : { border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>""", None),
        (re.escape('<AuthorCell changes={e.changes} />'), '<AuthorCell changes={e.changes} stacked={timeline} />', None),
        (re.escape('            {burst ? `${clock(e.earliest.timestamp, locale)}'), """            {group === 'resource' && <small style={{ display: 'block' }}>{dayLabel(startOfDay(Date.parse(c.timestamp)))}</small>}
            {burst ? `${clock(e.earliest.timestamp, locale)}""", None),
        (re.escape("  return (\n    <Card variant='outlined' sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: fill ? 1 : undefined }}>"), """  const selectConfidence = (value: string) => {
    onFilter(setConfidence)(value === confidence ? '' : value)
    reveal('journal-list')
  }

  const distribution = ['verified', 'inferred', 'unknown'].map((key, i) => ({
    label: tr(key), value: filtered.filter(c => c.attribution === key).length,
    icon: ['ri-shield-check-line', 'ri-search-eye-line', 'ri-question-line'][i],
    tone: ['green', 'purple', 'amber'][i], active: confidence === key,
    hint: tr('only', { level: tr(key) }), onClick: () => selectConfidence(key)
  }))

  const review = [
    filtered.find(c => c.action === 'login_failed' && hasDetails(c)),
    filtered.find(c => c.resourceType === 'firewall' && hasDetails(c)),
    filtered.find(c => c.action === 'backup' && backupSummary(c).state === 'failed')
  ].flatMap((c, i) => {
    if (!c) return []
    const index = entries.findIndex(entry => entry.changes.includes(c))
    if (index === -1) return []
    const id = entries[index].latest.id

    return [{
      title: [c.resourceName || c.resourceId, t(actionMeta(c.action).label), i === 2 && t('changes.backupState.failed')].filter(Boolean).join(' · '),
      detail: [c.connectionName, c.node, i === 0 && infraSummary(c.action, c.fields, infraWords)].filter(Boolean).join(' · '),
      icon: actionMeta(c.action).icon, tone: i === 1 ? 'amber' : 'red',
      label: tr(['login', 'compare', 'result'][i]),
      onClick: () => {
        setPage(Math.floor(index / perPage))
        setExpanded(prev => ({ ...prev, [id]: true }))
        reveal('change-' + id)
      }
    }]
  })

  const reset = () => {
    setSearch('')
    setFamily('')
    setUser('')
    setResourceType('')
    setConfidence('')
    setSlot(null)
    setPage(0)
    setGroup('burst')
  }

  return (
    <>
      {timeline && <>
        {toolbar?.(filtered, period)}
        <Summary segments={distribution} items={[
          { label: tr('records'), value: filtered.length, tone: 'blue', icon: 'ri-git-commit-line',
            hint: tr('rows', { count: entries.length }), onClick: () => selectConfidence('') },
          { label: tr('resources'), value: resourceCount(filtered), tone: 'teal', icon: 'ri-stack-line', unit: tr('objects'),
            hint: tr('resource'), onClick: () => { onFilter(setGroup)('resource'); reveal('journal-list') } },
          ...distribution
        ]} />
        <Highlights actions={review}>
          <ActivityTimeline buckets={buckets} period={period} onPeriod={filterPeriod} selected={slot?.from ?? null}
            onSelect={filterSlot} family={family} onFamily={f => filterFamily(family === f ? '' : f)}
            summary={{ changes: base.length, resources: resourceCount(base) }} />
        </Highlights>
      </>}
      <Card variant='outlined' id={timeline ? 'journal-list' : undefined} className={timeline ? 'ops-card' : undefined}
        sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: fill ? 1 : undefined }}>
      {timeline ? <>
        <CardHeading title={tr('journal')} icon='ri-git-commit-line' count={filtered.length} extra={<>
          {slot && <Chip size='small' label={bucketLabel(slot, locale)} onDelete={() => filterSlot(null)} />}
          {confidence && <Chip size='small' label={tr(confidence)} onDelete={() => selectConfidence('')} />}
          <small>{tr('journalHint')}</small>
        </>} />
        <Filters reset={reset}>
          <Search value={search} set={filterSearch} label={t('changes.search')} />
          <Choice value={group} label={tr('group')} set={onFilter(setGroup)}
            options={{ burst: tr('burst'), none: tr('none'), resource: tr('resource') }} />
          <Choice value={family} label={t('changes.colAction')} set={f => filterFamily(f as Family | '')}
            options={{ '': t('changes.familyAll'), ...Object.fromEntries(FAMILIES.map(f => [f, t(FAMILY_LABELS[f])])) }} />
          <Choice value={resourceType} label={t('changes.colResource')} set={filterResourceType}
            options={{ '': t('changes.allTypes'), ...Object.fromEntries(resourceTypes.map(rt => [rt, RESOURCE_LABELS[rt] || rt])) }} />
          <Choice value={user} label={t('changes.colAuthor')} set={filterUser}
            options={{ '': t('changes.authorAll'), ...Object.fromEntries(users.map(u => [u, u])) }} />
        </Filters>
      </> : <>
""", None),
        (re.escape('      {timeline && (') + r"[\s\S]*?" + re.escape(".resourceId}`)).size }}\n          />\n        </Box>\n      )}\n\n      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', px: 2 }}>\n") + r"(?=" + re.escape("        <Box\n          sx={{\n            display: 'grid',\n            gridTemplateColumns: columns,\n          ") + ")", """      </>}

      <Box sx={timeline ? {} : { flex: 1, minHeight: 0, overflow: 'auto', px: 2 }}>
""", None),
        (re.escape('            gridTemplateColumns: columns,'), """            gridTemplateColumns: columns,
            ...(timeline && { display: { xs: 'none', lg: 'grid' }, alignItems: 'center', bgcolor: 'var(--wash)', pt: 1, minHeight: 36 }),""", None),
        (re.escape('gap: 0.75, py: 1 }}>'), 'gap: timeline ? 0 : 0.75, py: timeline ? 0 : 1 }}>', None),
        (re.escape('                  {day !== prev && ('), """                  {group === 'resource' ? (
                    (!i || resourceKey(rows[i - 1].latest) !== resourceKey(e.latest)) &&
                    <Box sx={{ bgcolor: 'var(--wash)', px: 2, py: 1, fontWeight: 600 }}>
                      {e.latest.connectionName || e.latest.connectionId} · {e.latest.resourceName || e.latest.resourceId}
                    </Box>
                  ) : day !== prev && (""", None),
        (re.escape('pt: i > 0 ? 1.25 : 0.25, pb: 0.25, px: 0.5'), "pt: timeline ? 0.75 : i > 0 ? 1.25 : 0.25, pb: timeline ? 0.75 : 0.25, px: timeline ? 2 : 0.5, bgcolor: timeline ? 'var(--wash)' : undefined", None),
        (re.escape('sx={STICKY_PAGER_SX}'), 'sx={timeline ? undefined : STICKY_PAGER_SX}', None),
        (re.escape('    </Card>\n  )'), """    </Card>
    </>
  )""", None),
    ]),
    ("tr('journalSearch')", [
        (re.escape('  const headers = ['), """  const resourceLabel = (type: string) => {
    const labels: Record<string, string> = {
      ct: tr('ct'), node: t('common.node'), pool: tr('pool'), firewall: t('changes.familyFirewall'),
      access: t('changes.familyAccess'), network: t('changes.familyNetwork'), storage: t('navigation.storage')
    }

    return labels[type] || RESOURCE_LABELS[type] || type
  }

  const headers = timeline ? [
    tr('action'), t('changes.colResource'), tr('detail'), tr('author'), t('changes.colLocation'), tr('shortTime'), ''
  ] : [""", None),
        (re.escape("RESOURCE_LABELS[type] || type} {['vm'"), "resourceLabel(type)} {['vm'", None),
        (re.escape("<Search value={search} set={filterSearch} label={t('changes.search')}"), "<Search value={search} set={filterSearch} label={tr('journalSearch')}", None),
        (re.escape("options={{ '': t('changes.familyAll')"), "options={{ '': tr('actionAll')", None),
        (re.escape("options={{ '': t('changes.allTypes')"), "options={{ '': tr('resourceAll')", None),
        (re.escape("options={{ '': t('changes.authorAll')"), "options={{ '': tr('authorAll')", None),
        (re.escape('rt => [rt, RESOURCE_LABELS[rt] || rt]'), 'rt => [rt, resourceLabel(rt)]', None),
    ]),
    ("tr('groupRows'", [
        (re.escape('{perDay.get(day)}</Typography>'), "{timeline ? tr('groupRows', { count: perDay.get(day) || 0 }) : perDay.get(day)}</Typography>", None),
        (re.escape('  const review = ['), '  const review = !timeline ? [] : [', None),
    ]),
])

# MOAVI components/changes/ChangeJournal.test.tsx — 한눈에
_ops_screen("components/changes/ChangeJournal.test.tsx", [
    ('keeps CSV on raw records', [
        (re.escape("  it('reads each row"), """  it('keeps CSV on raw records and opens a review item on its page', () => {
    const many = Array.from({ length: 21 }, (_, i) => ({
      ...base, id: 900 + i, timestamp: ago((i + 1) * MIN), resourceId: '600',
      action: 'config_changed', fields: [f('cores', '1', '2')], attribution: 'verified'
    }))
    const login = { ...base, id: 950, timestamp: ago(28 * MIN), resourceType: 'access', resourceId: 'login:user',
      action: 'login_failed', fields: [f('rhost', '', '10.0.0.1')], attribution: 'unknown' }

    renderWithProviders(<ChangeJournal changes={[...many, login]} timeline toolbar={rows => <span>{rows.length} raw</span>} />)
    expect(screen.getByText('×21')).toBeVisible()
    fireEvent.change(screen.getByRole('combobox', { name: 'Group by' }), { target: { value: 'none' } })
    expect(screen.getByText('1-20 of 22')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: /Login details/ }))
    expect(screen.getByText('Source address')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Verified author/ }))
    expect(screen.getByText('21 raw')).toBeVisible()
    expect(screen.getByText('1-20 of 21')).toBeVisible()
  })

  it('reads each row""", None),
    ]),
])

# MOAVI app/(dashboard)/operations/task-center/page.jsx — 한눈에
_ops_screen("app/(dashboard)/operations/task-center/page.jsx", [
    ('ops-bars', [
        (re.escape('  Box,\n  Button,\n  Card,\n  CardContent,\n  Chip,\n  CircularProgress,\n  FormControl,\n  IconButton,\n  InputAdornment,\n  LinearProgress,\n  MenuItem,\n  Select,\n  Snackbar,\n  TextField,\n'), """  Alert,
  Box,
  Button,
  Chip,
  LinearProgress,
  Snackbar,
""", None),
        (re.escape("import { DataGrid } from '@mui/x-data-grid'\nimport { PieChart, Pie, Cell } from 'recharts'\nimport ChartContainer from '@/components/ChartContainer'\n"), """import { Choice, Header, Highlights, Overview, Panel, Summary, clockOptions, reveal } from '@/components/moavi/operations/Overview'
import OperationsGrid from '@/components/moavi/operations/OperationsGrid'
import { jobTypeIcon, JOB_TYPE_LABEL_KEYS } from '@/lib/tasks/jobTypes'
import { parseUpid } from '@/lib/proxmox/upid'
import TaskDetailDialog from '@/components/TaskDetailDialog'
""", None),
        (re.escape("import EmptyState from '@/components/EmptyState'\nimport { CardsSkeleton, TableSkeleton }"), 'import { CardsSkeleton }', None),
        (re.escape("// Every control in the filter toolbar is normalised to this height: MUI gives\n// a size='small' TextField/Select 40px but a size='small' Button ~31px, so the\n// row looked ragged.\nconst CONTROL_HEIGHT = 40\n\n// Icon-only toolbar buttons keep the outlined look and the exact height of the\n// text field and the selectors next to them.\nconst CONTROL_ICON_BUTTON_SX = {\n  width: CONTROL_HEIGHT,\n  height: CONTROL_HEIGHT,\n  border: '1px solid',\n  borderColor: 'divider',\n  borderRadius: 1\n}\n\n/* --------------------------------\n   Components\n-------------------------------- */\n\n\n"), """const jobTypes = ['rolling_update', 'replication', 'drs', 'migration', 'replica', 'site_recovery', 'host_drain']
const typeTones = ['blue', 'purple', 'teal', 'indigo', 'amber', 'green', 'red']
const displayType = job => isReplicaRow(job) ? 'replica' : job.type
const awaitingApproval = job => job.type === 'rolling_update' && job.status === 'paused' && job.metadata?.pendingApproval

""", None),
        (re.escape("  const moaviKo = useLocale() !== 'en'"), """  const tr = useTranslations('opsOverview')
  const locale = useLocale()
  const moaviKo = locale === 'ko'""", None),
        (re.escape('  const [paginationModel, setPaginationModel] = useState({ page: 0, pageSize: 20 })'), '  const [taskLog, setTaskLog] = useState(null)', None),
        (re.escape('  const stats = jobsResponse?.stats || { total: 0, running: 0, pending: 0, failed: 0 }\n  const loading = isLoading'), """  const stats = jobsResponse?.stats || {}
  const ready = Array.isArray(jobsResponse?.data) && !error""", None),
        (re.escape("status === 'failed' || status === 'cancelled'"), "status === 'failed' || status === 'cancelled' || !Number.isFinite(value)", None),
        (re.escape('  // Time ago helper'), """  const typeNames = Object.fromEntries(jobTypes.map(key => [key, key === 'replica' ? tr('replica') : t(JOB_TYPE_LABEL_KEYS[key])]))
  const statusNames = {
    running: t('jobsPage.statusRunning'), queued: t('jobsPage.statusQueued'), paused: t('jobsPage.statusPaused'),
    failed: tr('failed'), success: t('jobsPage.statusSuccess')
  }
  const counts = jobTypes.map(key => jobs.filter(job => displayType(job) === key).length)
  const max = Math.max(1, ...counts)
  const chooseStatus = status => {
    setStatusFilter(status)
    reveal('job-list')
  }
  const complete = stats.total === jobs.length
  const failed = jobs.filter(job => job.status === 'failed')
  const approvals = jobs.filter(awaitingApproval)
  const hints = [
    tr('protection'), tr('waiting'),
    complete ? tr('approval', { count: approvals.length }) : tr('missing'),
    complete ? tr('split', { failed: failed.length, cancelled: jobs.filter(job => job.status === 'cancelled').length }) : tr('missing'),
    tr('done')
  ]
  const distribution = Object.keys(statusNames).map((key, i) => ({
    label: statusNames[key], value: stats[key === 'queued' ? 'pending' : key],
    icon: ['ri-loader-4-line', 'ri-hourglass-line', 'ri-pause-circle-line', 'ri-close-circle-line', 'ri-checkbox-circle-line'][i],
    tone: ['blue', 'amber', 'purple', 'red', 'green'][i], hint: hints[i],
    onClick: () => chooseStatus(key), active: statusFilter === key
  }))
  const items = [{
    label: tr('allJobs'), value: stats.total, tone: 'blue', icon: 'ri-stack-line',
    hint: complete ? tr('typeCount', { count: counts.filter(Boolean).length }) : tr('jobHint'),
    onClick: () => { setQ(''); setTypeFilter('all'); chooseStatus('all') }
  }, ...distribution]

  // Include both actionable approvals and failures, even in a long sequence of retries.
  const review = [...new Set([failed[0], approvals[0], failed.find(job => job.type === 'site_recovery'), ...failed, ...approvals])]
    .filter(Boolean).slice(0, 3).map(job => {
      const approval = awaitingApproval(job)
      const { taskId, connectionId } = job.metadata || {}
      const task = !approval && connectionId && parseUpid(taskId)
      return {
        title: [job.name, approval || job.target].filter(Boolean).join(' · '),
        detail: [typeNames[displayType(job)], job.metadata?.error || job.detail].filter(Boolean).join(' · '),
        icon: approval ? 'ri-pause-circle-line' : 'ri-error-warning-line', tone: approval ? 'amber' : 'red',
        label: approval ? tr('approve') : task ? t('tasks.viewLog') : tr('result'),
        onClick: () => task ? setTaskLog({ id: taskId, node: task.node, connectionId, type: taskId.split(':')[5] || '', status: 'stopped' }) : handleRowClick({ row: job })
      }
    })

  // Time ago helper""", None),
        (re.escape("field: 'name',\n        headerName: t('jobsPage.columnJob'),\n        flex: 1.2,\n        minWidth: 220,\n        "), """field: 'name',
        headerName: t('jobsPage.columnJob'),
        flex: 1.57, minWidth: 126,
        """, None),
        (re.escape("field: 'type',\n        headerName: t('common.type'),\n        width: 150,\n        "), """field: 'type',
        headerName: t('common.type'),
        flex: 1.66, minWidth: 133,
        """, None),
        (re.escape("field: 'status',\n        headerName: t('jobsPage.columnStatus'),\n        width: 110,\n        "), """field: 'status',
        headerName: t('jobsPage.columnStatus'),
        flex: 1.15, minWidth: 92,
        """, None),
        (re.escape("field: 'progress',\n        headerName: t('jobsPage.columnProgress'),\n        width: 150,\n        "), """field: 'progress',
        headerName: t('jobsPage.columnProgress'),
        flex: 1.49, minWidth: 119,
        """, None),
        (re.escape("field: 'startedAt',\n        headerName: t('jobsPage.columnStarted'),\n        width: 140,\n        "), """field: 'startedAt',
        headerName: t('jobsPage.columnStarted'),
        flex: 1.03, minWidth: 82,
        """, None),
        (re.escape("field: 'target',\n        headerName: t('jobsPage.columnTarget'),\n        width: 180,\n        "), """field: 'target',
        headerName: t('jobsPage.columnTarget'),
        flex: 1.36, minWidth: 109,
        """, None),
        (re.escape("field: 'detail',\n        headerName: t('jobsPage.columnDetail'),\n        flex: 1,\n        minWidth: 200,\n        "), """field: 'detail',
        headerName: t('jobsPage.columnDetail'),
        flex: 2.38, minWidth: 190,
        """, None),
        (re.escape("            {params.row.startedAt ? timeAgo(params.row.startedAt) : '—'}"), """            <span title={params.row.startedAt ? new Date(params.row.startedAt).toLocaleString(locale, clockOptions(locale)) : ''}>
              {params.row.startedAt ? timeAgo(params.row.startedAt) : '—'}
            </span>""", None),
        (re.escape("display: 'flex', alignItems: 'center', gap: 1, minWidth: 0, height: '100%'"), "minWidth: 0, width: '100%'", None),
        (re.escape("whiteSpace: 'nowrap', flexShrink: 0, maxWidth: '50%'"), "whiteSpace: 'nowrap'", None),
        (re.escape('[timeAgo, t, askStop, isStopping, stopTargetForJob, moaviKo]'), '[timeAgo, t, askStop, isStopping, stopTargetForJob, moaviKo, locale]', None),
        (re.escape("      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minHeight: 0 }}>") + r"[\s\S]*?" + re.escape(" 'divider'\n                  },\n                }}\n              />\n            )}\n          </Box>\n        </Box>\n      </Card>\n\n") + r"(?=" + re.escape('      <StopTaskConfirmDialog\n        open={!!stop.target}\n        busy={stop.busy}\n        title={stop.target?') + ")", """      <Overview>
        <Header title={t('jobs.title')} danger badge={ready && stats.failed > 0 && tr('failures', { count: stats.failed })}
          interval={stats.running > 0 && isEnterprise ? 5000 : 0} busy={isValidating} refresh={() => mutate()}>
          <Button variant='contained' startIcon={<i className='ri-play-circle-line' />} onClick={() => chooseStatus('running')}>
            {tr('running')}
          </Button>
        </Header>
        {isLoading && !jobsResponse ? <CardsSkeleton count={3} /> : !ready ?
          <Alert severity='error' action={<Button onClick={() => mutate()}>{t('common.retry')}</Button>}>{error?.message || tr('missing')}</Alert> :
          <>
            <Summary items={items} segments={distribution} />
            <Highlights actions={review}>
              <Panel title={tr('types')} icon='ri-bar-chart-horizontal-line' extra={<small>{tr('typesHint', { count: jobs.length })}</small>}>
                <div className='ops-bars'>
                  {jobTypes.map((key, i) => (
                    <button key={key} type='button' data-tone={typeTones[i]} aria-pressed={typeFilter === key}
                      onClick={() => setTypeFilter(typeFilter === key ? 'all' : key)}>
                      <i className={key === 'replica' ? 'ri-shield-check-line' : jobTypeIcon(key)} />
                      {typeNames[key]}
                      <span><em style={{ width: (counts[i] * 100 / max) + '%' }} /></span>
                      <b>{counts[i]}</b>
                    </button>
                  ))}
                </div>
              </Panel>
            </Highlights>
            <Panel title={tr('jobs')} id='job-list' count={filtered.length} icon='ri-play-list-2-line' extra={<small>{tr('jobHint')}</small>}>
              <OperationsGrid rows={filtered} columns={columns} openRow={handleRowClick} sizes={[20, 50, 100]}
                filtersKey={JSON.stringify([q, typeFilter, statusFilter])}
                search={{ value: q, set: setQ, label: tr('jobSearch') }}
                groupOptions={{ type: tr('type'), status: tr('status'), target: tr('target') }}
                groupLabel={(row, key) => key === 'type' ? typeNames[displayType(row)] : key === 'status'
                  ? (row.status === 'cancelled' ? t('jobsPage.statusCancelled') : row.status === 'failed' ? t('jobsPage.statusFailed')
                    : statusNames[{ completed: 'success', pending: 'queued' }[row.status] || row.status] || row.status)
                  : row.target}
                reset={() => { setQ(''); setTypeFilter('all'); setStatusFilter('all') }}>
                <Choice label={t('common.type')} value={typeFilter} set={setTypeFilter} options={{ all: t('jobsPage.allTypes'), ...typeNames }} />
                <Choice label={t('jobsPage.columnStatus')} value={statusFilter} set={setStatusFilter} options={{ all: t('jobsPage.allStatuses'), ...statusNames }} />
              </OperationsGrid>
            </Panel>
          </>
        }
        {taskLog && <TaskDetailDialog open task={taskLog} onClose={() => setTaskLog(null)} />}
""", None),
        (re.escape('      </Box>\n    </EnterpriseGuard>'), """      </Overview>
    </EnterpriseGuard>""", None),
    ]),
    ('aria-label={typeNames[key]', [
        (re.escape("<button key={key} type='button' data-tone={typeTones[i]}"), "<button key={key} type='button' aria-label={typeNames[key] + ' ' + tr('count', { count: counts[i] })} data-tone={typeTones[i]}", None),
    ]),
])

# MOAVI components/tasks/JobDetailDialog.jsx — 한눈에
_ops_screen("components/tasks/JobDetailDialog.jsx", [
    ('clockOptions', [
        (re.escape('import { paletteColor }'), """import { useLocale } from 'next-intl'
import { clockOptions } from '@/components/moavi/operations/Overview'
import { paletteColor }""", None),
        (re.escape('function logsAsText(entries)'), 'function logsAsText(entries, locale)', None),
        (re.escape('const ts = log.timestamp ? `[${new Date(log.timestamp).toLocaleTimeString()}]'), "const ts = log.timestamp ? `[${new Date(log.timestamp).toLocaleTimeString(locale, clockOptions(locale || ''))}]", None),
        (re.escape('  const theme = useTheme()'), """  const theme = useTheme()
  const locale = useLocale()""", None),
        (re.escape('new Date(job.startedAt).toLocaleString()'), 'new Date(job.startedAt).toLocaleString(locale, clockOptions(locale))', None),
        (re.escape('new Date(job.endedAt).toLocaleString()'), 'new Date(job.endedAt).toLocaleString(locale, clockOptions(locale))', None),
        (re.escape('logsAsText(logs)'), 'logsAsText(logs, locale)', None),
        (re.escape('new Date(log.timestamp).toLocaleTimeString()'), 'new Date(log.timestamp).toLocaleTimeString(locale, clockOptions(locale))', None),
    ]),
    ("timeStyle: 'medium'", [
        (re.escape("toLocaleTimeString(locale, clockOptions(locale || ''))"), "toLocaleTimeString(locale, { timeStyle: 'medium', ...clockOptions(locale || '') })", None),
        (re.escape('toLocaleTimeString(locale, clockOptions(locale))'), "toLocaleTimeString(locale, { timeStyle: 'medium', ...clockOptions(locale) })", None),
    ]),
    ('entries, locale = undefined', [
        (re.escape('function logsAsText(entries, locale)'), 'function logsAsText(entries, locale = undefined)', None),
    ]),
])

# MOAVI components/tasks/JobDetailDialog.test.tsx — 한눈에
_ops_screen("components/tasks/JobDetailDialog.test.tsx", [
    ('Korean log copies', [
        (re.escape('useTranslations: () => (key: string) => key'), 'useLocale: () => "en", useTranslations: () => (key: string) => key', None),
        (re.escape('  it("carries the node'), """  it("uses a 24-hour clock for Korean log copies", () => {
    expect(logsAsText([{ ts: new Date(2026, 7, 24, 16, 58, 41).toISOString(), msg: "OK" }], "ko")).toBe("[16:58:41] OK")
  })

  it("carries the node""", None),
    ]),
])

# MOAVI components/events/TaskHistoryRetention.tsx — 한눈에
_ops_screen("components/events/TaskHistoryRetention.tsx", [
    ('opsOverview.shorten', [
        (re.escape("import IconButton from '@mui/material/IconButton'\n"), '', None),
        (re.escape('        <IconButton\n'), """        <Button variant='outlined' startIcon={<i className='ri-settings-3-line' />}
""", None),
        (re.escape("          <i className='ri-settings-3-line' style={{ fontSize: 18 }} />\n        </IconButton>"), """          {t('opsOverview.retention')}
        </Button>""", None),
        (re.escape('          {error && ('), """          {days < current && <Alert severity='warning'>{t('opsOverview.shorten')}</Alert>}
          {error && (""", None),
    ]),
    ('opsOverview.dayCount', [
        (re.escape('marks={MARKS.filter(m => m.value <= max)}'), "marks={MARKS.filter(m => m.value <= max).map(({ value }) => ({ value, label: t('opsOverview.dayCount', { days: value }) }))}", None),
        (re.escape('valueLabelFormat={v => `${v}d`}'), "valueLabelFormat={v => t('opsOverview.dayCount', { days: v })}", None),
    ]),
])
# 보안 및 액세스 한눈에 — 사용자·권한·감사 기록·규정 준수
# 이전 화면용 치환이 끝난 뒤 대체한 페이지와 공통 컴포넌트를 원본 그대로 유지한다.
for _dir in ("app/(dashboard)/security", "components/moavi/security"):
    for _source in (KIT / "overlay/src" / _dir).rglob("*"):
        if _source.is_file():
            copy(_source, FE / _source.relative_to(KIT / "overlay"))

_security_labels = _json.loads((KIT / "i18n/security-glance.json").read_text(encoding="utf-8"))
for _lang in ("ko", "en", "de", "es", "fr", "zh-CN"):
    _file = FE / f"src/messages/{_lang}.json"
    _labels = {k: pair[0 if _lang == "ko" else 1] for k, pair in _security_labels.items()}
    _block = _json.dumps(_labels, ensure_ascii=False, indent=2).replace("\n", "\n  ")
    _before = _file.read_text(encoding="utf-8")
    # 다른 화면이 파일 첫 줄에 둔 블록을 밀지 않도록 navigation 앞에만 넣는다.
    _after = re.sub(r'^  "securityGlance": \{\n.*?^  \},\n', '', _before, flags=re.M | re.S)
    _after = _after.replace('  "navigation": {\n', '  "securityGlance": ' + _block + ',\n  "navigation": {\n', 1)
    if _lang not in ("ko", "en"):
        # 검색에서도 사용하는 기존 감사 작업 이름과 관리 창에 빠진 문구만 영문으로 채운다.
        _en_security = _json.loads((FE / "src/messages/en.json").read_text(encoding="utf-8"))
        _translated = _json.loads(_after)
        for _section, _keys in (
            ("sessions", ["adminRevokeChoose"]),
            ("rbacPage", ["alreadyAssigned", "duplicateGlobalAssignment"]),
            ("common", ["color", "deleteConfirmation", "saving", "view"]),
            ("vdc", ["tenant"]),
            ("usersPage", [k for k in _en_security["usersPage"] if k.startswith("tenants")]),
            ("audit", ["actions"]),
        ):
            _source = _en_security[_section]
            _dest = _translated[_section]
            _anchor = f'\n  "{_section}": {{\n'
            _indent = '    '
            if _section == "audit":
                _source, _dest = _source["actions"], _dest["actions"]
                _keys = list(_source)
                _anchor = '\n    "actions": {\n'
                _indent = '      '
            _pos = _after.index(_anchor, _after.index(f'\n  "{_section}": {{\n')) + len(_anchor)
            _extra = ''.join(f'{_indent}"{k}": {_json.dumps(_source[k], ensure_ascii=False)},\n'
                             for k in _keys if k not in _dest)
            _after = _after[:_pos] + _extra + _after[_pos:]
    if _json.loads(_after)["securityGlance"] != _labels:
        sys.exit(f"{_file} 보안 화면 문구 위치를 확인하세요.")
    if _after != _before:
        _file.write_text(_after, encoding="utf-8")
        changed.append(str(_file.relative_to(ROOT)))

# 규정 준수 — 해외 프레임워크 대신 기존 조회 권한과 판을 확인하는 증빙 검토 화면
patch(FE / "src/@menu/menuData.ts", [
    (r"label: t\('navigation.rbacRoles'\),", "label: t('securityGlance.rbac'),", "label: t('securityGlance.rbac')"),
    (r"label: t\('navigation.auditLogs'\),", "label: t('securityGlance.audit'),", "label: t('securityGlance.audit')"),
    (r"\} // MOAVI: 컴플라이언스 메뉴 제외", """},
      {
        // MOAVI: 컴플라이언스 메뉴 제외 대상은 해외 프레임워크 점검이다. 이 항목은 증빙 조회 전용이다.
        label: t('securityGlance.compliance'),
        icon: 'ri-shield-check-line',
        href: '/security/compliance',
        permissions: ['admin.compliance'],
        requiredFeature: 'compliance'
      }""", "label: t('securityGlance.compliance')"),
])
patch(FE / "src/@menu/menuData.test.ts", [
    (r"  // MOAVI removed the compliance entry.*?\n  \}\)", """  it('keeps the four security pages separate and gates compliance', () => {
    const items = menuData()
    for (const page of ['users', 'rbac', 'audit', 'compliance']) {
      expect(findByHref(items, '/security/' + page)?.permissions).toContain('admin.' + page)
    }
    expect(findByHref(items, '/security/compliance')).toMatchObject({ requiredFeature: 'compliance' })
  })""", "keeps the four security pages separate"),
], flags=re.S)

# Ceph 한 페이지 화면: 펼침·필터·탭이 주소를 바꿀 때 Next.js 가 맨 위로 스크롤하던 것 (2026-12-30 사용자 지적)
n7("src/components/ceph/cockpit/hooks/useCockpitUrlState.ts", [
    ("    if ('tab' in patch || 'conn' in patch) router.push(url)\n    else router.replace(url)\n",
     "    // MOAVI: 한 페이지 화면 — 주소만 바꾸고 스크롤은 그대로 (펼침·필터를 누르면 맨 위로 튀던 것)\n    if ('tab' in patch || 'conn' in patch) router.push(url, { scroll: false })\n    else router.replace(url, { scroll: false })\n",
     "router.replace(url, { scroll: false })"),
])
# 같은 변경의 시험: 주소 기대값마다 { scroll: false } 를 함께 기대
for _t in ("src/components/ceph/cockpit/hooks/useCockpitUrlState.test.tsx", "src/components/ceph/cockpit/hooks/licenseDowngrade.test.tsx", "src/components/ceph/cockpit/CephCockpit.test.tsx"):
    _p = fe_path(FE / _t)
    if _p.exists():
        _s = _p.read_text(encoding="utf-8")
        _n = re.sub(r"(Called(?:Nth)?With\((?:\d+, )?'/storage/ceph[^']*')\)", r"\1, { scroll: false })", _s)
        if _n != _s:
            _p.write_text(_n, encoding="utf-8")

# 네트워크 구성: 휠은 페이지 스크롤 — 구성도가 휠에 줄고 움직이던 것 (2026-12-30 사용자 지적). 확대는 Ctrl/⌘ + 휠·두 손가락, 이동은 끌기
n7(_TOPO + "components/TopologyCanvas.tsx", [
    ("      maxZoom={2}\n      proOptions={{ hideAttribution: true }}\n",
     "      maxZoom={2}\n      zoomOnScroll={false} // MOAVI: 휠은 페이지 스크롤, 확대는 Ctrl/⌘ + 휠\n      preventScrolling={false}\n      proOptions={{ hideAttribution: true }}\n",
     "zoomOnScroll={false} // MOAVI"),
])

# DRS 설정 창: 탭(일반·트리거·어피니티·고급)마다 창 높이가 바뀌어 줄고 움직이던 것 — 높이 고정, 내용은 안에서 스크롤 (2026-12-30 사용자 지적)
n7("src/components/automation/drs/DRSSettingsPanel.tsx", [
    ("<Box sx={{ flex: 1, minHeight: 300, minWidth: 0 }}>", "<Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', height: 'min(520px, calc(100vh - 260px))', minHeight: 300 }}>{/* MOAVI: 탭마다 창 높이가 바뀌어 줄고 움직이던 것 — 높이 고정, 내용은 안에서 스크롤 */}", "탭마다 창 높이가 바뀌어"),
])
_dp = fe_path(FE / "src/components/automation/drs/DRSSettingsPanel.tsx")
if _dp.exists():
    _ds = _dp.read_text(encoding="utf-8")
    _k = _ds.find("탭마다 창 높이가 바뀌어")
    if _k >= 0 and "<Box sx={{ p: 3, flex: 1, overflowY: 'auto' }}>" not in _ds:
        _j = _ds.find("<Box sx={{ p: 3 }}>", _k)
        if _j >= 0:
            _dp.write_text(_ds[:_j] + "<Box sx={{ p: 3, flex: 1, overflowY: 'auto' }}>" + _ds[_j + len("<Box sx={{ p: 3 }}>"):], encoding="utf-8")

# 네트워크 구성: 구성도와 네트워크별 VM 을 한 카드에서 스위치로 전환 (2026-12-30 사용자 지시)
n7("src/app/(dashboard)/infrastructure/topology/page.tsx", [
    ("import { Box } from '@mui/material'\n",
     "import { Box, ToggleButton, ToggleButtonGroup } from '@mui/material'\n",
     "import { Box, ToggleButton, ToggleButtonGroup } from '@mui/material'"),
    ('  const pbs = useMoaviPbsLinks()\n  const [actions, setActions] = useState<HTMLDivElement | null>(null)\n\n',
     '  const pbs = useMoaviPbsLinks()\n\n',
     '구성도와 네트워크별 VM 을 한 카드에서 스위치로'),
    ("          <Diagram filters={filters} connectionId={connectionId} hv={hv} pbs={pbs} onChange={setFilters} />\n          <Panel id='network' title={t('network')} icon='ri-node-tree' open={open} toggle={toggle}\n            hint='VLAN · VNet · SDN' actions={open && <Box ref={setActions} />}>\n            <Diagram network actions={actions} filters={filters} connectionId={connectionId} hv={hv} pbs={pbs} onChange={setFilters} />\n          </Panel>\n",
     "          {/* MOAVI: 구성도와 네트워크별 VM 을 한 카드에서 스위치로 전환 (2026-12-30 사용자 지시) */}\n          <Diagram key={open ? 'network' : 'map'} network={open} filters={filters} connectionId={connectionId} hv={hv} pbs={pbs} onChange={setFilters}\n            switcher={\n              <ToggleButtonGroup size='small' exclusive value={open ? 'network' : 'map'} aria-label={t('map')}\n                onChange={(_, v) => v && (v === 'network') !== open && toggle()}\n                sx={{ '& .MuiToggleButton-root': { px: 1.5, py: 0.25, fontSize: 13, fontWeight: 650, whiteSpace: 'nowrap' } }}>\n                <ToggleButton value='map'><i className='ri-organization-chart' style={{ marginRight: 6 }} />{t('whole')}</ToggleButton>\n                <ToggleButton value='network'><i className='ri-node-tree' style={{ marginRight: 6 }} />{t('network')}</ToggleButton>\n              </ToggleButtonGroup>\n            } />\n",
     '구성도와 네트워크별 VM 을 한 카드에서 스위치로'),
    ('function Diagram({ network, actions, filters: shared, connectionId, hv: moaviHv, pbs: moaviPbs, onChange }: {\n  network?: boolean\n  actions?: HTMLElement | null\n',
     'function Diagram({ network, switcher, filters: shared, connectionId, hv: moaviHv, pbs: moaviPbs, onChange }: {\n  network?: boolean\n  switcher?: ReactNode\n',
     'function Diagram({ network, switcher,'),
    ("  const t = useTranslations('topologyGlance')\n  const filters = useMemo<TopologyFilters>(",
     "  const t = useTranslations('topologyGlance')\n  const [actions, setActions] = useState<HTMLDivElement | null>(null)\n  const filters = useMemo<TopologyFilters>(",
     '  const [actions, setActions] = useState<HTMLDivElement | null>(null)\n  const filters'),
    ("      {network ? (\n        <NetworkCards actions={actions} connections={connections} filters={filters} hv={moaviHv} networkMap={networkMap}\n          busy={isLoading || networkLoading || !moaviHv}\n          toolbar={<TopologyToolbar filters={filters} onChange={onChange} />}>\n          {drawing}\n        </NetworkCards>\n      ) : (\n        <Panel id='infra' icon='ri-organization-chart' title={t('map')}\n          actions={<TopologyToolbar filters={filters} onChange={onChange} />}>\n          {drawing}\n        </Panel>\n      )}\n",
     "      {network ? (\n        <Panel id='network' icon='ri-organization-chart' title={t('map')} hint='VLAN · VNet · SDN'\n          actions={<>{switcher}<Box ref={setActions} sx={{ display: 'contents' }} /></>}>\n          <NetworkCards actions={actions} connections={connections} filters={filters} hv={moaviHv} networkMap={networkMap}\n            busy={isLoading || networkLoading || !moaviHv}\n            toolbar={<TopologyToolbar filters={filters} onChange={onChange} />}>\n            {drawing}\n          </NetworkCards>\n        </Panel>\n      ) : (\n        <Panel id='infra' icon='ri-organization-chart' title={t('map')}\n          actions={<>{switcher}<TopologyToolbar filters={filters} onChange={onChange} /></>}>\n          {drawing}\n        </Panel>\n      )}\n",
     'actions={<>{switcher}<TopologyToolbar'),
    ("import { Suspense } from 'react' // MOAVI\n",
     "import { Suspense, type ReactNode } from 'react' // MOAVI\n",
     'import { Suspense, type ReactNode }'),
])
# 스위치 글자(전체 구성)와 네트워크 카드의 '더 보기' 글자
n7("src/messages/ko.json", [
    ('"topologyGlance": {\n    "map": "구성도",\n', '"topologyGlance": {\n    "map": "구성도",\n    "whole": "전체 구성",\n', '"whole": "전체 구성"'),
    ('"networkCards": {\n', '"networkCards": {\n    "more": "{count}대 더 보기",\n', '"more": "{count}대 더 보기"'),
])
n7("src/messages/en.json", [
    ('"topologyGlance": {\n    "map": "Infrastructure",\n', '"topologyGlance": {\n    "map": "Infrastructure",\n    "whole": "Whole infrastructure",\n', '"whole": "Whole infrastructure"'),
    ('"networkCards": {\n', '"networkCards": {\n    "more": "{count} more",\n', '"more": "{count} more"'),
])
n7("src/messages/de.json", [
    ('"topologyGlance": {\n    "map": "Infrastructure",\n', '"topologyGlance": {\n    "map": "Infrastructure",\n    "whole": "Whole infrastructure",\n', '"whole": "Whole infrastructure"'),
    ('"networkCards": {\n', '"networkCards": {\n    "more": "{count} more",\n', '"more": "{count} more"'),
])
n7("src/messages/es.json", [
    ('"topologyGlance": {\n    "map": "Infrastructure",\n', '"topologyGlance": {\n    "map": "Infrastructure",\n    "whole": "Whole infrastructure",\n', '"whole": "Whole infrastructure"'),
    ('"networkCards": {\n', '"networkCards": {\n    "more": "{count} more",\n', '"more": "{count} more"'),
])
n7("src/messages/fr.json", [
    ('"topologyGlance": {\n    "map": "Infrastructure",\n', '"topologyGlance": {\n    "map": "Infrastructure",\n    "whole": "Whole infrastructure",\n', '"whole": "Whole infrastructure"'),
    ('"networkCards": {\n', '"networkCards": {\n    "more": "{count} more",\n', '"more": "{count} more"'),
])
n7("src/messages/zh-CN.json", [
    ('"topologyGlance": {\n    "map": "Infrastructure",\n', '"topologyGlance": {\n    "map": "Infrastructure",\n    "whole": "Whole infrastructure",\n', '"whole": "Whole infrastructure"'),
    ('"networkCards": {\n', '"networkCards": {\n    "more": "{count} more",\n', '"more": "{count} more"'),
])

# 변경 추적 변경 활동: 범례 색 네모가 글자를 덮던 것, 세로축 눈금을 1·2·5 단위로 (2026-12-30 사용자 지적)
n7("src/components/changes/ActivityTimeline.tsx", [
    ('          <YAxis width={40} allowDecimals={false} tick={{ fontSize: 11, fill: ink }} axisLine={false} tickLine={false} />\n',
     '          <YAxis width={40} allowDecimals={false} tick={{ fontSize: 11, fill: ink }} axisLine={false} tickLine={false}\n            {...moaviTicks(Math.max(0, ...buckets.map(b => b.total)))} />\n',
     '{...moaviTicks('),
    ("              avatar={<Box component='span' sx={{ width: '8px !important', height: '8px !important', borderRadius: '2px', bgcolor: colors[f], ml: '8px !important' }} />}\n              sx={{ height: 22, fontSize: 12, border: 0, '& .MuiChip-label': { px: 0.5 } }}\n",
     "              avatar={<Box component='span' sx={{ width: '8px !important', height: '8px !important', borderRadius: '2px', bgcolor: colors[f], ml: '8px !important', mr: '5px !important' }} />}\n              sx={{ height: 22, fontSize: 12, border: 0, '& .MuiChip-label': { pl: 0, pr: 1 } }} // MOAVI: 색 네모가 글자 첫 자를 덮던 것\n",
     '색 네모가 글자 첫 자를 덮던 것'),
    ("/** A slot's count per family, and what a click on it does */\n",
     "/** MOAVI: 세로축은 1·2·5 단위의 보기 좋은 눈금 (850·1700 같은 어중간한 값 대신) */\nfunction moaviTicks(max: number) {\n  if (max <= 0) return {}\n  const raw = max / 4\n  const mag = 10 ** Math.floor(Math.log10(raw))\n  const step = [1, 2, 5, 10].map(m => m * mag).find(v => v >= raw) ?? 10 * mag\n  const top = Math.ceil(max / step) * step\n  return { domain: [0, top] as [number, number], ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) }\n}\n\n/** A slot's count per family, and what a click on it does */\n",
     'function moaviTicks(max: number)'),
])

print("변경된 파일:" if changed else "변경 사항 없음 (이미 적용됨)")
for c in changed:
    print("  -", c)

