'use client'

// MOAVI: 설정 > MCP 연동 > 'MOAVI MCP 서버' 카드 — 외부 AI(Claude·Gemini·사내 LLM 챗봇 등)가 MOAVI 를 조회하도록 토큰 발급 (한국어·영문)
//  주소 표시·복사, 토큰 목록(범위·발급자·만료·마지막 사용)·폐기, 발급 대화상자(이름·범위·만료) → 원문 토큰과 클라이언트별 설정 예시를 한 번만 보여 줌
//  보안: MCP 서버 사용·바꾸는 작업 허용·접속 대역(기본 내부망만)·2단계 인증 요구(옵션)·알림 메일 (lib/moavi/mcp/policy.ts)
//  API: /api/v1/moavi/ai/mcp-tokens (lib/moavi/mcp/tokens.ts), 서버: /api/v1/moavi/mcp
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useConfirm } from '@/components/common/useConfirm' // MOAVI: 브라우저 확인 창 대신 화면 확인 창 (TTA-26-03298)
import { useCallback, useEffect, useState } from 'react'

import { useLocale } from 'next-intl'

import { useToast } from '@/contexts/ToastContext'
import {
  Alert, Box, Button, Card, CardContent, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, IconButton, MenuItem, Switch, Tab, Table, TableBody, TableCell, TableHead, TableRow, Tabs, TextField, Tooltip, Typography,
} from '@mui/material'

type Token = {
  id: string; name: string; prefix: string; scopes: string[]; createdAt: string; createdByEmail?: string
  expiresAt?: string | null; lastUsedAt?: string | null; lastUsedIp?: string | null; allowedIps?: string[]
}
type Policy = { enabled: boolean; allowOps: boolean; allowedCidrs: string[]; require2fa: boolean; notify: boolean }

const API = '/api/v1/moavi/ai/mcp-tokens'
const ALL_SCOPES = ['nodes:read', 'vms:read', 'storage:read', 'backups:read', 'alerts:read', 'deploy:request', 'deploy:run', 'vm:operate']
const OP_SCOPES = ['deploy:run', 'vm:operate']   // 바꾸는 작업 — 경고 표시

const TEXT = {
  ko: {
    title: 'MOAVI MCP 서버 — 외부 AI 연결',
    intro: '익숙한 AI 도구(Claude·Codex·Gemini CLI·VS Code Copilot·Cursor·사내 LLM)로 MOAVI 조회·운영. 변경은 대상·영향 확인 후에만 실행, 삭제는 불가. 발급 관리자 권한으로 동작, 모든 호출은 감사 로그에 기록.',
    address: '서버 주소', copy: '복사', copied: '복사됨', issue: '토큰 발급',
    empty: '발급한 토큰이 없습니다',
    colName: '이름', colScopes: '조회 범위', colBy: '발급자', colCreated: '발급', colExpires: '만료', colUsed: '마지막 사용',
    never: '없음', unused: '사용 전', expired: '만료됨', revokeTip: '폐기', confirmRevoke: (n: string) => `'${n}' 토큰을 폐기할까요? 이 토큰의 AI 연결이 즉시 끊깁니다.`,
    cloudWarn: '클라우드 AI(Claude·Gemini 등)는 조회 결과(서버·VM 이름·사용률·설정 일부)가 해당 회사로 전송됨. 고보안 망은 사내 LLM 만 연결.',
    dlgTitle: 'MOAVI MCP 토큰 발급', name: '이름', namePh: '예: claude-운영팀', scopes: '조회 범위',
    scope: {
      'nodes:read': '노드·인프라 요약·GPU·하드웨어(BMC)', 'vms:read': '가상서버 검색·상세', 'storage:read': '스토리지 사용량',
      'backups:read': '백업 결과 (노드 범위도 필요)', 'alerts:read': '활성 경보',
      'deploy:request': 'VM 생성 요청·진행 확인 (승인 대기로 저장)',
      'deploy:run': '⚠ 배포 요청을 대화에서 승인·실행 (계획 확인 후)',
      'vm:operate': '⚠ VM 시작·종료·강제 끄기·재시작·스냅숏·노드 이동 (확인 후, 삭제 없음)',
    } as Record<string, string>,
    expires: '만료', days: (d: number) => (d ? `${d}일` : '만료 없음'),
    allowedIps: '허용 IP (선택)', allowedIpsHelp: '사용할 PC 의 IP·대역 (쉼표·줄바꿈 구분). 비우면 허용 대역 전체 — 변경 작업 토큰은 지정 권장', addMyIp: '내 IP 넣기',
    opExpiry: (d: number) => `변경 작업 범위는 만료 ${d}일 이내`, need2fa: '변경 작업 토큰은 2단계 인증(OTP) 사용 관리자만 발급 — 내 계정에서 먼저 켜기',
    sec: '보안', secEnabled: 'MCP 서버 사용 (끄면 모든 토큰이 즉시 막힘)', secOps: 'AI 변경 작업 허용 (vm:operate·deploy:run, 화면 AI 도우미 포함)', secCidrs: '접속 허용 대역', secCidrsHelp: '비워 두면 내부망(사설 IP)만: ',
    sec2fa: '변경 작업 토큰 발급 시 2단계 인증 요구 (운영 시 권장)', secNotify: '관리자 알림 메일 (토큰 발급·폐기·새 IP·대역 밖 접속 — 설정 > 알림 메일)',
    secSave: '보안 설정 저장', saved: '저장했습니다', myIp: (ip: string) => `지금 내 접속 IP: ${ip}`, myIpOk: '허용 대역 안', myIpNo: '허용 대역 밖 — 이 PC 에서 MCP 사용 불가',
    ipAny: '제한 없음', ipColumn: '허용 IP', offWarn: 'MCP 서버 꺼짐 — 모든 AI 도구 연결 차단',
    cancel: '취소', create: '발급', close: '닫기', err: '오류',
    revoked: (n: string) => `"${n}" 토큰을 폐기했습니다`, revokeFail: (n: string) => `"${n}" 토큰을 폐기하지 못했습니다`,
    doneTitle: '토큰이 발급되었습니다',
    doneWarn: '토큰은 지금 한 번만 표시. 복사해 AI 클라이언트에 설정. 분실 시 폐기 후 재발급.',
    howto: '사용하는 AI 도구를 고르고 설정을 복사하세요', guide: 'AI 도구별 연결 방법 (Claude Desktop·Claude Code·Codex·Gemini CLI·VS Code·Cursor·LM Studio·Open WebUI)', tokenPh: '<토큰>',
    certNote: '자체 서명 인증서면 대부분의 도구(Node.js·Electron 기반)가 접속 거부 — 기관 인증서 사용 또는 PC 환경 변수 NODE_EXTRA_CA_CERTS=<MOAVI 인증서 파일> 설정 후 도구 재시작.',
  },
  en: {
    title: 'MOAVI MCP server — connect external AI',
    intro: 'Use MOAVI from your AI tool (Claude, Codex, Gemini CLI, VS Code Copilot, Cursor, on-premises LLMs). Changes run only after you confirm target and impact; nothing is deleted. Runs with the issuing admin rights; every call is audit-logged.',
    address: 'Server URL', copy: 'Copy', copied: 'Copied', issue: 'Issue token',
    empty: 'No tokens issued',
    colName: 'Name', colScopes: 'Scopes', colBy: 'Issued by', colCreated: 'Issued', colExpires: 'Expires', colUsed: 'Last used',
    never: 'Never', unused: 'Not used yet', expired: 'Expired', revokeTip: 'Revoke', confirmRevoke: (n: string) => `Revoke the token '${n}'? AI connections using it stop at once.`,
    cloudWarn: 'Cloud AI (Claude, Gemini, …) receives query results (server/VM names, usage, some settings). High-security networks: on-premises LLMs only.',
    dlgTitle: 'Issue a MOAVI MCP token', name: 'Name', namePh: 'e.g. claude-ops', scopes: 'Scopes',
    scope: {
      'nodes:read': 'Nodes, infrastructure summary, GPUs, hardware (BMC)', 'vms:read': 'VM search and details', 'storage:read': 'Storage usage',
      'backups:read': 'Backup results (needs the nodes scope too)', 'alerts:read': 'Active alerts',
      'deploy:request': 'VM creation requests and their progress (saved as waiting for approval)',
      'deploy:run': '⚠ Approve and run deployment requests in the conversation (after the AI shows the plan and you confirm)',
      'vm:operate': '⚠ Start, shut down, stop, reboot, snapshot and migrate VMs (after you confirm, no delete)',
    } as Record<string, string>,
    expires: 'Expires', days: (d: number) => (d ? `${d} days` : 'Never'),
    allowedIps: 'Allowed IPs (optional)', allowedIpsHelp: 'IP or range of the PC using this token (comma or newline). Empty = any allowed network — set it for changing scopes', addMyIp: 'Add my IP',
    opExpiry: (d: number) => `With changing scopes the token must expire within ${d} days`, need2fa: 'Only admins with 2FA (OTP) can issue changing-scope tokens — enable 2FA on your account first',
    sec: 'Security', secEnabled: 'MCP server enabled (turning it off blocks every token at once)', secOps: 'Allow changing actions by AI (vm:operate, deploy:run — also the in-app AI assistant)', secCidrs: 'Allowed networks', secCidrsHelp: 'Empty = internal networks (private IPs) only: ',
    sec2fa: 'Require 2FA to issue changing-scope tokens (recommended for production)', secNotify: 'Admin notification mail (token issued or revoked, new IP, attempts from outside — uses Settings → Notifications mail)',
    secSave: 'Save security settings', saved: 'Saved', myIp: (ip: string) => `Your IP now: ${ip}`, myIpOk: 'inside the allowed networks', myIpNo: 'outside the allowed networks — MCP cannot be used from this PC',
    ipAny: 'Any', ipColumn: 'Allowed IPs', offWarn: 'The MCP server is turned off — every AI tool connection is blocked',
    cancel: 'Cancel', create: 'Issue', close: 'Close', err: 'Error',
    revoked: (n: string) => `Token "${n}" revoked`, revokeFail: (n: string) => `Could not revoke the token "${n}"`,
    doneTitle: 'Token issued',
    doneWarn: 'Shown only once. Copy it into your AI client. If lost, revoke and reissue.',
    howto: 'Pick your AI tool and copy the settings', guide: 'How to connect each AI tool (Claude Desktop, Claude Code, Codex, Gemini CLI, VS Code, Cursor, LM Studio, Open WebUI)', tokenPh: '<token>',
    certNote: 'With a self-signed MOAVI certificate most tools (Node.js / Electron based) refuse to connect — use an organization certificate, or set NODE_EXTRA_CA_CERTS=<MOAVI certificate file> on the PC and restart the tool.',
  },
}

const fmt = (iso?: string | null) => (iso ? new Date(iso).toLocaleString() : '')

/** 클립보드 복사 — 대화상자 안에서도 되도록 대체 방식은 대화상자 안에 임시 입력란을 둠 */
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch {}
  const host = (document.activeElement?.closest('[role="dialog"]') as HTMLElement) || document.body
  const ta = document.createElement('textarea')
  ta.value = text
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  host.appendChild(ta)
  ta.select()
  document.execCommand('copy')
  host.removeChild(ta)
}

function CopyButton({ text, L }: { text: string; L: typeof TEXT.ko }) {
  const [done, setDone] = useState(false)
  return (
    <Tooltip title={done ? L.copied : L.copy}>
      <IconButton size='small' onClick={async () => { await copyText(text); setDone(true); setTimeout(() => setDone(false), 1500) }}>
        <i className={done ? 'ri-check-line' : 'ri-file-copy-line'} />
      </IconButton>
    </Tooltip>
  )
}

function Snippet({ text, L }: { text: string; L: typeof TEXT.ko }) {
  return (
    <Box sx={{ position: 'relative', border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'action.hover' }}>
      <Box component='pre' sx={{ m: 0, p: 1.5, pr: 5, fontFamily: 'monospace', fontSize: '0.75rem', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{text}</Box>
      <Box sx={{ position: 'absolute', top: 4, right: 4 }}><CopyButton text={text} L={L} /></Box>
    </Box>
  )
}

type Bi = { ko: string; en: string }
type Client = { key: string; label: string; where: Bi; code: string; then?: Bi }

/** 툴별 연결 설정 — token 자리에 실제 토큰(발급 직후) 또는 <토큰> */
function clients(url: string, token: string): Client[] {
  const bearer = `Bearer ${token}`
  const cursorLike = JSON.stringify({ mcpServers: { moavi: { url, headers: { Authorization: bearer } } } }, null, 2)
  return [
    {
      key: 'claude-desktop', label: 'Claude Desktop',
      where: { ko: '설정 → 개발자 → 구성 편집 → claude_desktop_config.json 에 붙여 넣기 (Node.js 필요)', en: 'Settings → Developer → Edit Config → paste into claude_desktop_config.json (needs Node.js on the PC)' },
      code: JSON.stringify({ mcpServers: { moavi: { command: 'npx', args: ['-y', 'mcp-remote', url, '--header', 'Authorization:${MOAVI_AUTH}'], env: { MOAVI_AUTH: bearer } } } }, null, 2),
      then: { ko: 'Claude Desktop 재시작 후 도구 목록에 moavi 표시', en: 'Quit and reopen Claude Desktop; moavi appears in the tools list' },
    },
    {
      key: 'claude-code', label: 'Claude Code',
      where: { ko: '터미널에서 한 줄 실행', en: 'Run in a terminal' },
      code: `claude mcp add --transport http moavi ${url} --header "Authorization: ${bearer}"`,
      then: { ko: 'claude 실행 후 /mcp 로 연결 확인', en: 'Start claude and check with /mcp' },
    },
    {
      key: 'codex', label: 'Codex (OpenAI)',
      where: { ko: '~/.codex/config.toml 에 추가, 토큰은 환경 변수 MOAVI_MCP_TOKEN (파일 저장 안 함)', en: 'Add to ~/.codex/config.toml; the token goes in the MOAVI_MCP_TOKEN environment variable (not in the file)' },
      code: `[mcp_servers.moavi]\nurl = "${url}"\nbearer_token_env_var = "MOAVI_MCP_TOKEN"\n\n# Windows:  setx MOAVI_MCP_TOKEN "${token}"\n# macOS·Linux (~/.zshrc 또는 ~/.bashrc):  export MOAVI_MCP_TOKEN="${token}"`,
      then: { ko: '새 터미널에서 codex 실행 → /mcp 로 확인 (원격 MCP 지원 버전 필요)', en: 'Open a new terminal, run codex and check with /mcp (check that your Codex version supports remote MCP)' },
    },
    {
      key: 'gemini-cli', label: 'Gemini CLI',
      where: { ko: '~/.gemini/settings.json 에 추가 (기존 내용 있으면 mcpServers 에 moavi 만)', en: 'Add to ~/.gemini/settings.json (if it has content, add moavi inside mcpServers)' },
      code: JSON.stringify({ mcpServers: { moavi: { httpUrl: url, headers: { Authorization: bearer } } } }, null, 2),
      then: { ko: 'gemini 실행 후 /mcp 로 확인', en: 'Start gemini and check with /mcp' },
    },
    {
      key: 'vscode', label: 'VS Code Copilot',
      where: { ko: '명령 팔레트 → "MCP: Open User Configuration" → mcp.json 에 붙여 넣기. 토큰은 첫 사용 시 입력, 안전 보관', en: 'Command Palette → "MCP: Open User Configuration" → paste into mcp.json. VS Code asks for the token the first time and stores it securely' },
      code: JSON.stringify({
        inputs: [{ type: 'promptString', id: 'moavi-token', description: 'MOAVI MCP token', password: true }],
        servers: { moavi: { type: 'http', url, headers: { Authorization: 'Bearer ${input:moavi-token}' } } },
      }, null, 2),
      then: { ko: 'Copilot 채팅 에이전트 모드에서 moavi 확인 — GPT·Gemini·Claude 모델 모두 가능', en: 'Switch Copilot chat to Agent mode and check moavi in the tools list — works with GPT, Gemini and Claude models' },
    },
    {
      key: 'cursor', label: 'Cursor',
      where: { ko: '~/.cursor/mcp.json (모든 프로젝트) 또는 프로젝트의 .cursor/mcp.json', en: '~/.cursor/mcp.json (all projects) or .cursor/mcp.json in a project' },
      code: cursorLike,
      then: { ko: '설정 → MCP 에서 moavi 가 켜져 있는지 확인', en: 'Check that moavi is enabled under Settings → MCP' },
    },
    {
      key: 'lmstudio', label: 'LM Studio',
      where: { ko: '오른쪽 Program 탭 → Install → Edit mcp.json 에 붙여 넣기 (도구 호출 지원 모델 필요)', en: 'Program tab on the right → Install → Edit mcp.json (needs a model that supports tool calling)' },
      code: cursorLike,
      then: { ko: '채팅에서 도구 사용 허용 시 MOAVI 도구 호출', en: 'Allow tool use in the chat and the MOAVI tools are called' },
    },
    {
      key: 'openwebui', label: 'Open WebUI',
      where: { ko: '관리자 설정 → 외부 도구(External Tools) → + → 종류 "MCP (Streamable HTTP)" (지원 버전 필요)', en: 'Admin Settings → External Tools → + → type "MCP (Streamable HTTP)" (needs a version that supports it)' },
      code: `URL:    ${url}\nAuth:   Bearer\nKey:    ${token}`,
      then: { ko: '채팅 도구(+) 에서 moavi 켜기 — 사내 LLM(Ollama 등)으로 폐쇄망 완결', en: 'Enable moavi from the tools (+) button in the chat — works fully on-premises with Ollama and similar' },
    },
    {
      key: 'curl', label: 'curl',
      where: { ko: '연결 시험 (도구 목록이 나오면 정상)', en: 'Connection test (a tool list means it works)' },
      code: `curl -sk ${url} -H "Authorization: ${bearer}" -H "Content-Type: application/json" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`,
    },
  ]
}

/** 툴 고르기 + 설정 복사 */
function ConnectGuide({ url, token, L, en }: { url: string; token: string; L: typeof TEXT.ko; en: boolean }) {
  const list = clients(url, token)
  const [key, setKey] = useState(list[0].key)
  const c = list.find(x => x.key === key) || list[0]
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <Tabs value={c.key} onChange={(_e, v) => setKey(v)} variant='scrollable' scrollButtons='auto' sx={{ minHeight: 36, '& .MuiTab-root': { minHeight: 36, py: 0.5, textTransform: 'none' } }}>
        {list.map(x => <Tab key={x.key} value={x.key} label={x.label} />)}
      </Tabs>
      <Typography variant='body2'>{en ? c.where.en : c.where.ko}</Typography>
      <Snippet text={c.code} L={L} />
      {c.then && <Typography variant='caption' color='text.secondary'>{en ? c.then.en : c.then.ko}</Typography>}
      <Typography variant='caption' color='text.secondary'>{L.certNote}</Typography>
    </Box>
  )
}

export default function McpServerCard() {
  const { confirm, confirmDialog } = useConfirm()
  const toast = useToast()
  const [revoking, setRevoking] = useState('')
  const en = useLocale() === 'en'
  const L = TEXT[en ? 'en' : 'ko']
  const [tokens, setTokens] = useState<Token[]>([])
  const [path, setPath] = useState('/api/v1/moavi/mcp')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [form, setForm] = useState<{ name: string; scopes: string[]; expiresDays: number; allowedIps: string } | null>(null)
  const [policy, setPolicy] = useState<Policy | null>(null)
  const [cidrText, setCidrText] = useState('')
  const [meta, setMeta] = useState<{ privateCidrs: string[]; myIp: string | null; myIpAllowed: boolean; myTotp: boolean; opMaxDays: number }>({ privateCidrs: [], myIp: null, myIpAllowed: true, myTotp: false, opMaxDays: 90 })
  const [secMsg, setSecMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [secOpen, setSecOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [formErr, setFormErr] = useState('')
  const [issued, setIssued] = useState<{ token: string; name: string } | null>(null)
  const [guide, setGuide] = useState(false)

  const url = typeof window === 'undefined' ? path : `${window.location.origin}${path}`

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(API)
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || `${L.err} (${res.status})`)
      setTokens(j.tokens || [])
      if (j.path) setPath(j.path)
      if (j.policy) { setPolicy(j.policy); setCidrText((j.policy.allowedCidrs || []).join('\n')) }
      setMeta({ privateCidrs: j.privateCidrs || [], myIp: j.myIp || null, myIpAllowed: j.myIpAllowed !== false, myTotp: !!j.myTotp, opMaxDays: j.opMaxDays || 90 })
      setError('')
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setLoading(false)
    }
  }, [L])

  useEffect(() => { load() }, [load])

  const create = async () => {
    setBusy(true)
    setFormErr('')
    try {
      const res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || `${L.err} (${res.status})`)
      setIssued({ token: j.token, name: j.record?.name || form!.name })
      setForm(null)
      load()
    } catch (e: any) {
      setFormErr(e?.message || String(e))
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (t: Token) => {
    if (!(await confirm({ title: L.revokeTip, message: L.confirmRevoke(t.name), confirmLabel: L.revokeTip }))) return
    setRevoking(t.id)
    try {
      const res = await fetch(`${API}?id=${encodeURIComponent(t.id)}`, { method: 'DELETE' })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j?.error || `${L.err} (${res.status})`)
      toast.success(L.revoked(t.name))
    } catch (e: any) {
      toast.error(`${L.revokeFail(t.name)}: ${e?.message || String(e)}`)
    } finally {
      setRevoking('')
      load()
    }
  }

  // 바꾸는 작업 범위를 고르면 만료를 opMaxDays 이내로 맞춤
  const toggle = (s: string) => setForm(f => {
    if (!f) return f
    const scopes = f.scopes.includes(s) ? f.scopes.filter(x => x !== s) : [...f.scopes, s]
    const op = scopes.some(x => OP_SCOPES.includes(x))
    return { ...f, scopes, expiresDays: op && (!f.expiresDays || f.expiresDays > meta.opMaxDays) ? meta.opMaxDays : f.expiresDays }
  })
  const formOp = !!form?.scopes.some(x => OP_SCOPES.includes(x))

  const saveSec = async () => {
    if (!policy) return
    setSecMsg(null)
    try {
      const res = await fetch(`${API}?policy=1`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...policy, allowedCidrs: cidrText.split(/[\s,]+/).filter(Boolean) }) })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || `${L.err} (${res.status})`)
      setSecMsg({ ok: true, text: L.saved })
      load()
    } catch (e: any) {
      setSecMsg({ ok: false, text: e?.message || String(e) })
    }
  }
  const isExpired = (t: Token) => !!t.expiresAt && Date.parse(t.expiresAt) <= Date.now()

  return (
    <Card variant='outlined'>
      {confirmDialog}
      <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 2 }}>
          <Box sx={{ flex: 1 }}>
            <Typography fontWeight={700}><i className='ri-robot-2-line' style={{ marginRight: 6 }} />{L.title}</Typography>
            <Typography variant='body2' color='text.secondary'>{L.intro}</Typography>
          </Box>
          <Button size='small' variant='outlined' startIcon={<i className='ri-key-2-line' />}
            onClick={() => { setForm({ name: '', scopes: ['nodes:read', 'vms:read', 'storage:read', 'backups:read', 'alerts:read'], expiresDays: 90, allowedIps: '' }); setFormErr('') }}>{L.issue}</Button>
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography variant='body2' sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{L.address}</Typography>
          <Box sx={{ fontFamily: 'monospace', fontSize: '0.8rem', px: 1, py: 0.5, border: 1, borderColor: 'divider', borderRadius: 1, overflowX: 'auto', whiteSpace: 'nowrap' }}>{url}</Box>
          <CopyButton text={url} L={L} />
        </Box>

        {policy && !policy.enabled && <Alert severity='error'>{L.offWarn}</Alert>}
        {meta.myIp && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Typography variant='body2'>{L.myIp(meta.myIp)}</Typography>
            <Chip size='small' color={meta.myIpAllowed ? 'success' : 'error'} label={meta.myIpAllowed ? L.myIpOk : L.myIpNo} />
          </Box>
        )}
        {policy && (
          <Box>
            <Button size='small' onClick={() => setSecOpen(o => !o)} startIcon={<i className='ri-shield-keyhole-line' />} endIcon={<i className={secOpen ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'} />}>{L.sec}</Button>
            {secOpen && (
              <Box sx={{ mt: 1, p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
                <FormControlLabel control={<Switch checked={policy.enabled} onChange={e => setPolicy({ ...policy, enabled: e.target.checked })} />} label={L.secEnabled} />
                <FormControlLabel control={<Switch checked={policy.allowOps} onChange={e => setPolicy({ ...policy, allowOps: e.target.checked })} />} label={L.secOps} />
                <FormControlLabel control={<Switch checked={policy.require2fa} onChange={e => setPolicy({ ...policy, require2fa: e.target.checked })} />} label={L.sec2fa} />
                <FormControlLabel control={<Switch checked={policy.notify} onChange={e => setPolicy({ ...policy, notify: e.target.checked })} />} label={L.secNotify} />
                <TextField size='small' fullWidth multiline minRows={2} label={L.secCidrs} value={cidrText} onChange={e => setCidrText(e.target.value)}
                  placeholder='10.10.0.0/16' helperText={`${L.secCidrsHelp}${meta.privateCidrs.join(', ')}`} />
                <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                  <Button size='small' variant='contained' onClick={saveSec}>{L.secSave}</Button>
                  {secMsg && <Typography variant='body2' color={secMsg.ok ? 'success.main' : 'error'}>{secMsg.text}</Typography>}
                </Box>
              </Box>
            )}
          </Box>
        )}

        <Box>
          <Button size='small' onClick={() => setGuide(g => !g)} startIcon={<i className={guide ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'} />}>{L.guide}</Button>
          {guide && <Box sx={{ mt: 1 }}><ConnectGuide url={url} token={L.tokenPh} L={L} en={en} /></Box>}
        </Box>

        <Alert severity='info' icon={<i className='ri-cloud-line' />}>{L.cloudWarn}</Alert>

        {error && <Alert severity='error'>{error}</Alert>}

        {loading ? <CircularProgress size={20} /> : tokens.length === 0 ? (
          <Typography variant='body2' color='text.secondary' sx={{ py: 1 }}>{L.empty}</Typography>
        ) : (
          <Box sx={{ overflowX: 'auto' }}>
            <Table size='small'>
              <TableHead>
                <TableRow>
                  <TableCell>{L.colName}</TableCell><TableCell>{L.colScopes}</TableCell><TableCell>{L.colBy}</TableCell>
                  <TableCell>{L.ipColumn}</TableCell><TableCell>{L.colCreated}</TableCell><TableCell>{L.colExpires}</TableCell><TableCell>{L.colUsed}</TableCell><TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {tokens.map(t => (
                  <TableRow key={t.id} hover>
                    <TableCell sx={{ fontWeight: 600 }}>
                      {t.name}
                      <Typography variant='caption' display='block' color='text.secondary' sx={{ fontFamily: 'monospace' }}>mvt_{t.prefix}_…</Typography>
                    </TableCell>
                    <TableCell sx={{ maxWidth: 260 }}>
                      <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                        {t.scopes.map(s => <Chip key={s} size='small' variant='outlined' color={OP_SCOPES.includes(s) ? 'warning' : 'default'} label={s} sx={{ height: 20, fontSize: '0.7rem' }} />)}
                      </Box>
                    </TableCell>
                    <TableCell sx={{ fontSize: '0.8rem' }}>{t.createdByEmail || '—'}</TableCell>
                    <TableCell sx={{ fontSize: '0.75rem', fontFamily: 'monospace', maxWidth: 160 }}>{t.allowedIps?.length ? t.allowedIps.join(', ') : <Typography variant='caption' color={t.scopes.some(x => OP_SCOPES.includes(x)) ? 'warning.main' : 'text.secondary'}>{L.ipAny}</Typography>}</TableCell>
                    <TableCell sx={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>{fmt(t.createdAt)}</TableCell>
                    <TableCell sx={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
                      {isExpired(t) ? <Chip size='small' color='error' label={L.expired} /> : t.expiresAt ? fmt(t.expiresAt) : L.never}
                    </TableCell>
                    <TableCell sx={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
                      {t.lastUsedAt ? <>{fmt(t.lastUsedAt)}{t.lastUsedIp && <Typography variant='caption' display='block' color='text.secondary'>{t.lastUsedIp}</Typography>}</> : L.unused}
                    </TableCell>
                    <TableCell align='right'>
                      <Tooltip title={L.revokeTip}><span><IconButton size='small' color='error' disabled={revoking === t.id} onClick={() => revoke(t)} aria-label={L.revokeTip}><i className='ri-delete-bin-line' /></IconButton></span></Tooltip>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Box>
        )}
      </CardContent>

      {/* 발급 */}
      <Dialog open={!!form} onClose={() => setForm(null)} maxWidth='sm' fullWidth>
        <DialogTitle>{L.dlgTitle}</DialogTitle>
        {form && (
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
            <TextField size='small' fullWidth autoFocus label={L.name} placeholder={L.namePh} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
            <Box>
              <Typography variant='subtitle2' sx={{ fontWeight: 700, mb: 0.5 }}>{L.scopes}</Typography>
              {ALL_SCOPES.map(s => (
                <FormControlLabel key={s} sx={{ display: 'flex', alignItems: 'flex-start', m: 0 }}
                  control={<Checkbox size='small' checked={form.scopes.includes(s)} onChange={() => toggle(s)} sx={{ p: 0.5 }} />}
                  label={<Box sx={{ pt: 0.4 }}><Typography component='span' sx={{ fontFamily: 'monospace', fontSize: '0.8rem', fontWeight: 600, mr: 1 }}>{s}</Typography><Typography component='span' variant='body2' color='text.secondary'>{L.scope[s]}</Typography></Box>} />
              ))}
            </Box>
            <TextField select size='small' label={L.expires} value={form.expiresDays} onChange={e => setForm({ ...form, expiresDays: Number(e.target.value) })} sx={{ maxWidth: 200 }}>
              {[30, 90, 365, 0].filter(d => !formOp || (d > 0 && d <= meta.opMaxDays)).map(d => <MenuItem key={d} value={d}>{L.days(d)}</MenuItem>)}
            </TextField>
            {formOp && <Typography variant='caption' color='warning.main' sx={{ mt: -1.5 }}>{L.opExpiry(meta.opMaxDays)}</Typography>}
            <TextField size='small' fullWidth multiline minRows={1} label={L.allowedIps} value={form.allowedIps} onChange={e => setForm({ ...form, allowedIps: e.target.value })}
              helperText={L.allowedIpsHelp} placeholder='10.10.1.25' />
            {meta.myIp && <Button size='small' sx={{ alignSelf: 'flex-start', mt: -1 }} onClick={() => setForm({ ...form, allowedIps: [form.allowedIps.trim(), meta.myIp].filter(Boolean).join('\n') })}>{L.addMyIp} ({meta.myIp})</Button>}
            {formOp && policy?.require2fa && !meta.myTotp && <Alert severity='warning'>{L.need2fa}</Alert>}
            {formErr && <Alert severity='error'>{formErr}</Alert>}
          </DialogContent>
        )}
        <DialogActions>
          <Button onClick={() => setForm(null)}>{L.cancel}</Button>
          <Button variant='contained' onClick={create} disabled={busy || !form?.name.trim() || !form?.scopes.length}
            startIcon={busy ? <CircularProgress size={16} color='inherit' /> : <i className='ri-key-2-line' />}>{L.create}</Button>
        </DialogActions>
      </Dialog>

      {/* 발급 결과 — 원문 토큰은 이 대화상자에서만 */}
      <Dialog open={!!issued} onClose={() => setIssued(null)} maxWidth='md' fullWidth>
        <DialogTitle>{L.doneTitle}{issued ? ` — ${issued.name}` : ''}</DialogTitle>
        {issued && (
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, pt: '8px !important' }}>
            <Alert severity='warning'>{L.doneWarn}</Alert>
            <Snippet text={issued.token} L={L} />
            <Typography variant='subtitle2' sx={{ fontWeight: 700, mt: 1 }}>{L.howto}</Typography>
            <ConnectGuide url={url} token={issued.token} L={L} en={en} />
          </DialogContent>
        )}
        <DialogActions>
          <Button variant='contained' onClick={() => setIssued(null)}>{L.close}</Button>
        </DialogActions>
      </Dialog>
    </Card>
  )
}
