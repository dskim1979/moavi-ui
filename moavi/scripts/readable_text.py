#!/usr/bin/env python3
"""
글자에 고정해 둔 색을 테마 색으로 (라이트·다크 어느 쪽에서도 또렷하게) — rebrand-moavi.py 가 부름

2026-12-27 전체 화면 점검: 화면 코드가 글자색을 '#4caf50' 처럼 고정해 두어 테마(라이트·다크·색상 프리셋)를
따라가지 않고, 흰 바탕이나 남색 바탕 중 한쪽에서 대비 4.5:1 미만이던 곳(약 180개 파일 850곳)을 고침.

- sx={{ }} · style={{ }} 안의 color 값, <Typography color="#..."> 만 바꿈 (설정 객체의 color 는 다른 곳에서
  alpha()·`${color}22` 로 쓰므로 건드리지 않음)
- 뜻이 있는 색 → 테마 색 변수: 초록=성공, 주황·노랑=경고, 빨강=오류, 파랑=주색, 하늘·청록=정보,
  회색=흐린·보조 글자. 테마 색은 components/theme/index.jsx 가 모드마다 바탕과 4.5:1 이상으로 맞춤
- 뜻이 없는 구분색(보라·분홍·갈색 등) → 색조는 두고 그 모드의 본문 글자색과 섞어 4.5:1 이상
  (라이트에서는 진하게, 다크에서는 밝게)
- 흰색·옅은 색(어두운 바탕 위 글자)과 늘 어두운 바탕을 쓰는 화면(로그인·관제·콘솔·로그 창 등)은 그대로

  python3 readable_text.py <파일…>   # 직접 실행: overlay 원본에 같은 규칙을 넣을 때
"""
import re
import sys
from pathlib import Path

V = lambda name: f"var(--mui-palette-{name})"

SEMANTIC = {
    "success-main": "4caf50 10b981 22c55e 16a34a 1d9e75 2e7d32 0f6e56 26a269 66bb6a 24b47e 085041 5dcaa5 638c1c 76b900 217346",
    "warning-main": "ff9800 f59e0b ffc107 d97706 ed6c02 ef9f27 854f0b f97316 ba7517 ff5722 e65100 b35500 ffca28 633806 e57000",
    "error-main": "f44336 ef4444 e24b4a dc2626 c62828 a32d2d 791f1f ef5350 d32f2f e53935 f00 ff0000 ed1c24",
    "primary-main": "1668e3 2196f3 3b82f6 42a5f5 1565c0 378add 1e88e5 1976d2 185fa5 0c447c 0078d4 0071c5 2b579a 00f",
    "info-main": "06b6d4 14b8a6 38bdf8 0ea5e9 4fc3f7 0288d1 4dd0e1 00bcf2 00adb5",
    "text-disabled": "9e9e9e 9ca3af 888780 888 888888 90a4ae 94a3b8 b0bec5 adadad 999 999999 a1a1aa 8a94a6 8fa3c0 aaa",
    "text-secondary": "757575 6b7280 64748b 666 666666 5a6477 6d82b5",
    "text-primary": "333 333333 1d2433",
}
SEM = {h: n for n, hs in SEMANTIC.items() for h in hs.split()}

# 늘 어두운 바탕(라이트 모드에서도)인 화면 — 글자색을 바꾸면 오히려 안 보임
SKIP_PARTS = ("/login/", "/@layouts/", "/@menu/", "/components/layout/", "/xterm/", "/noc/", "(fullscreen)/console",
              "MoaviAuthShell", "global-error", "pbs/PbsCertificatesTab", "pbs/PbsSyslogTab", "pbs/PbsTasksTab",
              "pbs/PbsUpdatesTab", "NodesTable.tsx", "VmsTable.tsx", "ExecutionTrace", "MoaviVmwareConsolePreview",
              "DeploymentDetailDialog", "DeploymentProgress", "LoginShell")

LIGHT_TEXT, LIGHT_BGS = (15, 23, 42), ["FFFFFF", "F4F5F7", "E9EDF3"]
DARK_TEXT, DARK_BGS = (230, 234, 242), ["0E1E42", "081530"]


def rgb(h):
    h = h.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def lum(c):
    f = lambda v: v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    return 0.2126 * f(c[0] / 255) + 0.7152 * f(c[1] / 255) + 0.0722 * f(c[2] / 255)


def cr(a, b):
    la, lb = lum(a), lum(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)


def mix(c, t, p):
    return tuple(c[i] * p + t[i] * (1 - p) for i in range(3))


def mix_pct(h):
    """두 모드 모두 4.5:1 이 되는 가장 큰 원래 색 비율(%) — 이미 둘 다 되면 None"""
    c = rgb(h)
    for p in [x / 100 for x in range(100, 25, -5)]:
        ok_l = all(cr(mix(c, LIGHT_TEXT, p), rgb(b)) >= 4.5 for b in LIGHT_BGS)
        ok_d = all(cr(mix(c, DARK_TEXT, p), rgb(b)) >= 4.5 for b in DARK_BGS)
        if ok_l and ok_d:
            return None if p == 1 else int(p * 100)
    return 25


def readable(hexlit):
    h = hexlit.lstrip("#").lower()
    if h in SEM:
        return V(SEM[h])
    c = rgb(h)
    if lum(c) > 0.45 or lum(c) < 0.01:  # 흰색·옅은 색(어두운 바탕 위 글자)·검정은 그대로
        return None
    pct = mix_pct(h)
    if pct is None:
        return None
    return f"color-mix(in srgb, #{h} {pct}%, {V('text-primary')})"


HEX = re.compile(r"(['\"])#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\1")
COLOR_KEY = re.compile(r"(?<![A-Za-z0-9_$-])color:\s*")
SPAN_START = re.compile(r"\b(?:sx|style)=\{\{")
TYPO_PROP = re.compile(r"(<Typography\b[^>]*?\scolor=)(['\"])#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\2")


def _sub_hex(value):
    def rep(m):
        r = readable(m.group(2))
        return m.group(0) if r is None else f"{m.group(1)}{r}{m.group(1)}"
    return HEX.sub(rep, value)


def _value_end(s, i):
    """color: 값의 끝 (같은 깊이의 , 나 } 또는 줄 끝)"""
    depth = 0
    q = None
    while i < len(s):
        ch = s[i]
        if q:
            if ch == q and s[i - 1] != "\\":
                q = None
        elif ch in "'\"`":
            q = ch
        elif ch in "([{":
            depth += 1
        elif ch in ")]}":
            if depth == 0:
                return i
            depth -= 1
        elif ch in ",\n" and depth == 0:
            return i
        i += 1
    return i


def _span_end(s, i):
    """sx={{ 다음 위치 i 에서 짝이 맞는 }} 끝"""
    depth = 2
    q = None
    while i < len(s):
        ch = s[i]
        if q:
            if ch == q and s[i - 1] != "\\":
                q = None
        elif ch in "'\"`":
            q = ch
        elif ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return i
        i += 1
    return i


TEXT_TAG = re.compile(r"<(span|small|b|strong|em|p|Typography|Box\s[^<>]*?component=['\"]span['\"])\b[^<>]*$", re.S)
TOP_OPACITY = re.compile(r"(?<![A-Za-z0-9_$-])opacity:\s*(0?\.\d+)(\s*,\s*)?")


def _top_level(span, i):
    """span 안 i 위치가 가장 바깥 객체(중첩 선택자·삼항 밖)인지"""
    depth = 0
    q = None
    for j, ch in enumerate(span[:i]):
        if q:
            if ch == q and span[j - 1] != "\\":
                q = None
        elif ch in "'\"`":
            q = ch
        elif ch in "([{":
            depth += 1
        elif ch in ")]}":
            depth -= 1
    return depth == 0


COND_OPACITY = re.compile(r"(?<![A-Za-z0-9_$-])opacity:\s*([^,{}?:]+?)\s*\?\s*1\s*:\s*(0?\.\d+)")


def _solid_cond(span):
    """opacity: 조건 ? 1 : 0.5 → color: 조건 ? undefined : 흐린 글자색 (색을 정하지 않은 글자만)"""
    m = next((m for m in COND_OPACITY.finditer(span) if _top_level(span, m.start())), None)
    if not m or any(_top_level(span, k.start()) for k in COLOR_KEY.finditer(span)):
        return span
    tone = "text-disabled" if float(m.group(2)) < 0.5 else "text-secondary"
    return span[:m.start()] + f"color: {m.group(1).strip()} ? undefined : '{V(tone)}'" + span[m.end():]


def _solid(span):
    """반투명 글자 → 테마 글자색 (색을 이미 정한 글자는 opacity 만 뺌)"""
    m = next((m for m in TOP_OPACITY.finditer(span) if _top_level(span, m.start())), None)
    if not m:
        return span
    has_color = any(_top_level(span, k.start()) for k in COLOR_KEY.finditer(span))
    if has_color:
        rep = ""
    else:
        tone = "text-disabled" if float(m.group(1)) < 0.5 else "text-secondary"
        rep = f"color: '{V(tone)}'" + (m.group(2) or "")
    head = span[:m.start()]
    if not m.group(2) and not rep:  # 맨 끝 항목을 뺄 때는 앞의 쉼표도
        head = re.sub(r",\s*$", "", head)
    return head + rep + span[m.end():]


def transform(text):
    out = []
    pos = 0
    for m in SPAN_START.finditer(text):
        if m.start() < pos:
            continue
        end = _span_end(text, m.end())
        span = text[m.end():end]
        if TEXT_TAG.search(text[max(0, m.start() - 800):m.start()]):
            span = _solid_cond(_solid(span))
        new = []
        p = 0
        for k in COLOR_KEY.finditer(span):
            if k.start() < p:
                continue
            ve = _value_end(span, k.end())
            new.append(span[p:k.end()])
            new.append(_sub_hex(span[k.end():ve]))
            p = ve
        new.append(span[p:])
        out.append(text[pos:m.end()])
        out.append("".join(new))
        pos = end
    out.append(text[pos:])
    text = "".join(out)

    def typo(m):
        r = readable(m.group(3))
        return m.group(0) if r is None else f"{m.group(1)}{m.group(2)}{r}{m.group(2)}"
    return TYPO_PROP.sub(typo, text)


# ── 변수로 정한 상태 글자색 ─────────────────────────────────────────────────────────────
#   상태 hex('#16A34A' 등)를 상수·함수로 두고 sx/style 의 color: 에 변수로 넣는 화면(대시보드 위젯 등)은
#   그 color: 값을 moaviText(…) 로 감쌈 — hex 일 때만 모드 본문 글자색과 섞고 다른 값은 그대로
STATUS_HEX = re.compile(r"['\"]#(16a34a|d97706|dc2626|4caf50|f44336|ff9800|22c55e|ef4444|f59e0b|10b981|2196f3|3b82f6|14b8a6|0284c7)['\"]", re.I)
_NOT_WRAP = re.compile(r"^(['\"`]|-?\d|undefined\b|null\b|theme\b|c\.text|paletteColor\b|moaviText\b|isDark\b|['\"]inherit)")
_NON_TEXT_TAG = re.compile(r"<(CircularProgress|LinearProgress|Chip|Avatar|Badge|Switch|Checkbox|Radio|Slider|Rating|svg|circle|path|rect|line|polyline)\b[^<>]*$", re.S)
IMPORT_LINE = "import { moaviText } from '@/lib/moavi/theme/readableColor'"


def wrap_var_colors(text):
    if not STATUS_HEX.search(text):
        return text
    out, pos = [], 0
    n = 0
    for m in SPAN_START.finditer(text):
        if m.start() < pos:
            continue
        end = _span_end(text, m.end())
        span = text[m.end():end]
        if _NON_TEXT_TAG.search(text[max(0, m.start() - 800):m.start()]):
            continue
        new, p = [], 0
        for k in COLOR_KEY.finditer(span):
            if k.start() < p or not _top_level(span, k.start()):
                continue
            ve = _value_end(span, k.end())
            val = span[k.end():ve]
            body = val.rstrip()
            if not body or _NOT_WRAP.search(body) or re.match(r"\s*(\?|:|&&|\|\||\?\?)", span[ve:]) or re.search(r"(\?|:|&&|\|\||\?\?|\+|\()$", body):
                continue  # 다음 줄로 이어지는 삼항·논리식은 건드리지 않음
            new.append(span[p:k.end()])
            new.append(f"moaviText({body})" + val[len(body):])
            p = ve
            n += 1
        new.append(span[p:])
        joined = "".join(new)
        # 줄임 표기 { color } / { …, color, … } → color: moaviText(color)  (가장 바깥 객체만)
        def _short(mm, src=joined):
            nonlocal n
            if not _top_level(src, mm.start(2)):
                return mm.group(0)
            n += 1
            return mm.group(1) + "color: moaviText(color)"
        joined = re.sub(r"(^\s*|,\s*)(color)(?=\s*(?:,|\}|$))", _short, joined)
        out.append(text[pos:m.end()])
        out.append(joined)
        pos = end
    out.append(text[pos:])
    text = "".join(out)
    if n and IMPORT_LINE not in text:
        imps = list(re.finditer(r"^import [^\n]*?from ['\"][^'\"]+['\"];?\n", text, re.M))
        if imps:
            i = imps[-1].end()
            text = text[:i] + IMPORT_LINE + "\n" + text[i:]
        else:
            text = IMPORT_LINE + "\n" + text
    return text


def skip(path):
    s = Path(path).as_posix()
    return ".test." in s or any(x in s for x in SKIP_PARTS)


def apply(path):
    p = Path(path)
    if skip(p):
        return False
    t = p.read_text(encoding="utf-8")
    n = wrap_var_colors(transform(t))
    if n != t:
        p.write_text(n, encoding="utf-8")
        return True
    return False


if __name__ == "__main__":
    changed = [f for f in sys.argv[1:] if apply(f)]
    print(f"{len(changed)} 개 파일 바꿈")
    for f in changed:
        print(" ", f)


# ── 전역 테마(Glassmorphism·Nord·Dracula 등) ───────────────────────────────────────────────
#   configs/globalThemesConfig 의 cssOverrides.{dark,light} 에서 글자·강조색 변수(text·secondary·muted·accent·comment)가
#   그 테마 바탕(body·card·surface·paper·dialog)과 4.5:1 미만이면 그 모드 쪽으로(라이트는 검정, 다크는 흰색) 조금씩 섞음
_THEME_TEXT_KEY = re.compile(r"(text|secondary|muted|accent|primary|comment|fg|foreground)")
_THEME_NOT_TEXT = re.compile(r"(bg|border|shadow|hover|glow)")
_THEME_BG_KEY = re.compile(r"-(card|surface|paper|dialog|bg)$")


def _css_color(v, base):
    v = v.strip()
    m = re.match(r"rgba?\(([^)]*)\)", v)
    if m:
        p = [float(x) for x in m.group(1).split(",")]
        a = p[3] if len(p) > 3 else 1
        return tuple(p[i] * a + base[i] * (1 - a) for i in range(3))
    if re.match(r"#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$", v):
        return rgb(v)
    return None


def _fix_vars(block, mode):
    pairs = re.findall(r"'(--[\w-]+)': '([^']*)'", block)
    vars_ = dict(pairs)
    default = (255, 255, 255) if mode == "light" else (14, 30, 66)
    body_k = next((k for k in vars_ if re.search(r"-(body|background)$", k)), None)
    body = (_css_color(vars_[body_k], default) if body_k else None) or default
    bgs = [body] + [c for k, v in vars_.items()
                    if _THEME_BG_KEY.search(k) and not re.search(r"(header|sidebar|nav|tab)", k) and (c := _css_color(v, body))]
    target = (0, 0, 0) if mode == "light" else (255, 255, 255)
    for k, v in pairs:
        if not _THEME_TEXT_KEY.search(k) or _THEME_NOT_TEXT.search(k) or not re.match(r"#[0-9a-fA-F]{3,6}$", v):
            continue
        c = rgb(v)
        if min(cr(c, b) for b in bgs) >= 4.5:
            continue
        for p in [x / 100 for x in range(95, 0, -5)]:
            n = mix(c, target, p)
            if min(cr(n, b) for b in bgs) >= 4.5:
                break
        new = "#" + "".join(f"{round(x):02X}" for x in n)
        block = block.replace(f"'{k}': '{v}'", f"'{k}': '{new}' /* MOAVI: 대비 4.5:1 (원래 {v}) */", 1)
    return block


def fix_global_themes(path):
    p = Path(path)
    t = p.read_text(encoding="utf-8")
    if "MOAVI: 대비 4.5:1" in t:
        return False

    def one(m):
        return m.group(1) + _fix_vars(m.group(2), m.group(1).strip().split(":")[0]) + m.group(3)
    n = re.sub(r"(\n      (?:dark|light): \{)(.*?)(\n      \})", one, t, flags=re.S)
    if n != t:
        p.write_text(n, encoding="utf-8")
        return True
    return False
