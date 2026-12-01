'use client'

// MOAVI: 설정 > 지원 번들 — 문제가 생겼을 때 매커스 기술 지원이 분석할 정보를 ZIP 한 파일로 (한국어·영문)
//  ① 화면에서: 연결 진단·백엔드·하드웨어·연동·설정·경보·웹 서버 로그 (비밀값 가림) — api/v1/moavi/support-bundle
//  ② 서버에서: 컨테이너 전체 로그·서버 상태 — 'sudo moavi-support' (설치 스크립트가 설치)
//  수집 기간: 최근 1시간~7일 또는 시작·끝 일시 직접 지정 (최대 7일). 서버 명령도 같은 기간으로 보여 줌
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import { useLocale } from 'next-intl'
import {
  Alert, Box, Button, Card, CardContent, Checkbox, CircularProgress, Divider, FormControlLabel, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material'

const HOUR = 3_600_000
const MAX_RANGE = 7 * 24 * HOUR
const PRESETS = [
  { key: '1h', ms: HOUR, ko: '최근 1시간', en: 'Last hour' },
  { key: '6h', ms: 6 * HOUR, ko: '6시간', en: '6 hours' },
  { key: '24h', ms: 24 * HOUR, ko: '24시간', en: '24 hours' },
  { key: '3d', ms: 72 * HOUR, ko: '3일', en: '3 days' },
  { key: '7d', ms: MAX_RANGE, ko: '7일', en: '7 days' },
  { key: 'custom', ms: 0, ko: '직접 지정', en: 'Custom' },
] as const

const TEXT = {
  ko: {
    title: '지원 번들',
    intro: '매커스 기술 지원의 원인 분석용으로 MOAVI 상태 정보를 ZIP 하나로 수집. 비밀번호·토큰·키는 모두 가림, 보내기 전 압축을 풀어 확인 가능.',
    rangeTitle: '수집 기간',
    rangeHelp: '로그·작업·경보·감사 기록 수집 기간 (최대 7일). 문제 발생 시각 포함.',
    from: '시작', to: '끝',
    rangeErr: { order: '시작이 끝보다 앞서야 합니다', max: '기간은 최대 7일입니다', future: '끝 시각은 현재 이후 불가', empty: '시작과 끝을 입력하세요' },
    rangeNow: (a: string, b: string, h: string) => `${a} ~ ${b} (${h})`,
    appTitle: '① 화면에서 만들기',
    contains: '포함: 버전·서버 정보, 연결 목록(토큰 제외)·연결별 진단, Proxmox VE·PBS 상태·로그·작업, VM 이전·작업 센터·알림 기록, 백엔드 상태, 하드웨어(BMC) 감시, MCP·AI·Pure Storage 연동, 설정(비밀값 가림), 경보, 웹 서버 로그',
    diag: '연결 진단 포함', diagHelp: '연결별 네트워크·인증·버전·스토리지·SSH 점검 (1~2분)',
    pve: 'Proxmox VE·PBS 정보 포함', pveHelp: '클러스터·HA·Ceph 상태, 클러스터 로그·작업(기간), 노드별 버전·패키지·스토리지·네트워크·디스크·구독, PBS 데이터스토어·작업·테이프 (API 읽기 전용)',
    syslog: '노드 시스템 로그 포함 (기간 전체, 노드당 최대 15만 줄)', syslogHelp: 'Proxmox 노드·PBS 시스템 저널 — 원인 분석에 가장 유용. 7일이면 노드당 1~3분',
    report: 'Proxmox·PBS 공식 진단 보고서 포함 (pvereport)', reportHelp: 'Proxmox 지원용 보고서 — 하드웨어·디스크·네트워크·클러스터·패키지. 노드당 수십 초',
    audit: '감사 로그 포함 (수집 기간)', auditHelp: '사용자 이름·접속 IP 포함. 지원 요청 시에만',
    webNote: '웹 서버 로그는 메모리 보관분(재시작 이후)만. 이전 로그는 아래 서버 명령으로.',
    make: '지원 번들 만들기', making: '만드는 중… (길면 5~10분)',
    done: (n: string, kb: number) => `내려받았습니다: ${n} (${kb} KB)`,
    serverTitle: '② 서버에서 만들기 (컨테이너 로그)',
    serverIntro: '웹 화면이 안 열리거나 컨테이너가 계속 재시작될 때, 또는 지원 요청 시 MOAVI 서버에서 실행. 컨테이너 로그·상태, 서버 자원·디스크, 설치 구성(비밀값 가림)을 /var/tmp 에 저장. 기간은 위 선택과 동일.',
    send: '보낼 곳: support@makussystems.co.kr — 발생 시각·증상 함께 기재',
    err: '오류',
  },
  en: {
    title: 'Support bundle',
    intro: 'Collects MOAVI status into one ZIP for MAKUS technical support. Passwords, tokens and keys are masked; unzip to review before sending.',
    rangeTitle: 'Time range',
    rangeHelp: 'Range for logs, tasks, alerts and audit records (up to 7 days). Include when the problem happened.',
    from: 'From', to: 'To',
    rangeErr: { order: 'Start must be before end', max: 'The range can be at most 7 days', future: 'End cannot be in the future', empty: 'Enter both start and end' },
    rangeNow: (a: string, b: string, h: string) => `${a} – ${b} (${h})`,
    appTitle: '① Create in the web UI',
    contains: 'Includes: version and server info, connections (without tokens), per-connection diagnostics, Proxmox VE and PBS status, logs and tasks, migration/task center/notification records, backend status, hardware (BMC) monitoring records, MCP/AI/Pure Storage integrations, settings (secrets masked), alerts, web server logs',
    diag: 'Include connection diagnostics', diagHelp: 'Checks network, auth, version, storage and SSH per connection (1–2 minutes)',
    pve: 'Include Proxmox VE and PBS information', pveHelp: 'Cluster, HA and Ceph status, cluster log and tasks (range), per-node versions, packages, storage, network, disks and subscription, PBS datastores, jobs and tape (read-only over the API)',
    syslog: 'Include node system logs (whole range, up to 150,000 lines per node)', syslogHelp: 'Proxmox node and PBS system journal — most useful for causes. 7 days: 1–3 minutes per node',
    report: 'Include Proxmox/PBS system reports (pvereport)', reportHelp: 'The report Proxmox support uses — hardware, disks, network, cluster and packages. Takes tens of seconds per node',
    audit: 'Include audit log (range)', auditHelp: 'Contains user names and client IPs. Include only when support asks for it',
    webNote: 'Web server logs: in-memory only (since restart). Older logs via the server command below.',
    make: 'Create support bundle', making: 'Creating… (5–10 minutes for long ranges or many nodes)',
    done: (n: string, kb: number) => `Downloaded: ${n} (${kb} KB)`,
    serverTitle: '② Create on the server (container logs)',
    serverIntro: 'Run on the MOAVI server when the web UI does not open, a container keeps restarting, or support asks. Saves container logs and status, server resources and disks, and configuration (secrets masked) to /var/tmp. Uses the range above.',
    send: 'Send to: support@makussystems.co.kr — include when it happened and symptoms.',
    err: 'Error',
  },
}

const pad = (n: number) => String(n).padStart(2, '0')
/** datetime-local 입력값 (브라우저 시간대) */
const toLocalInput = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}` }
/** 서버 명령용 — 시간대를 붙인 ISO (서버 시간대와 달라도 같은 시각) */
const toIsoOffset = (ms: number) => {
  const d = new Date(ms), off = -d.getTimezoneOffset(), sign = off >= 0 ? '+' : '-'
  return `${toLocalInput(ms)}:00${sign}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`
}
const human = (ms: number, en: boolean) => {
  const h = Math.round(ms / HOUR)
  return h >= 24 && h % 24 === 0 ? (en ? `${h / 24} day(s)` : `${h / 24}일`) : (en ? `${h} h` : `${h}시간`)
}

export default function SupportBundleTab() {
  const en = useLocale() === 'en'
  const L = TEXT[en ? 'en' : 'ko']
  const [diag, setDiag] = useState(true)
  const [withAudit, setWithAudit] = useState(false)
  const [pve, setPve] = useState(true)
  const [syslog, setSyslog] = useState(true)
  const [report, setReport] = useState(true)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [preset, setPreset] = useState<string>('24h')
  const [fromIn, setFromIn] = useState(() => toLocalInput(Date.now() - 24 * HOUR))
  const [toIn, setToIn] = useState(() => toLocalInput(Date.now()))

  // 고른 기간 (프리셋은 '지금' 기준으로 계산 — 만들기 누를 때 다시 계산)
  const calc = (now = Date.now()) => {
    if (preset !== 'custom') {
      const p = PRESETS.find(x => x.key === preset)!
      return { from: now - p.ms, to: now, error: '' }
    }
    const from = new Date(fromIn).getTime(), to = new Date(toIn).getTime()
    if (!Number.isFinite(from) || !Number.isFinite(to)) return { from, to, error: L.rangeErr.empty }
    if (from >= to) return { from, to, error: L.rangeErr.order }
    if (to - from > MAX_RANGE) return { from, to, error: L.rangeErr.max }
    if (to > now + 5 * 60_000) return { from, to, error: L.rangeErr.future }
    return { from, to, error: '' }
  }
  const shown = calc()
  const fmt = (ms: number) => new Date(ms).toLocaleString(en ? 'en-US' : 'ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
  const serverCmd = shown.error
    ? 'sudo moavi-support'
    : preset === 'custom'
      ? `sudo moavi-support --since "${toIsoOffset(shown.from)}" --until "${toIsoOffset(shown.to)}"`
      : `sudo moavi-support --since "${toIsoOffset(shown.from)}"`

  const pickPreset = (v: string | null) => {
    if (!v) return
    if (v === 'custom' && preset !== 'custom') { // 직접 지정으로 바꿀 때 지금 고른 기간을 채워 둠
      const r = calc()
      setFromIn(toLocalInput(r.from))
      setToIn(toLocalInput(Math.min(r.to, Date.now())))
    }
    setPreset(v)
  }

  const make = async () => {
    const r = calc()
    if (r.error) { setMsg({ ok: false, text: r.error }); return }
    setBusy(true)
    setMsg(null)
    try {
      const res = await fetch('/api/v1/moavi/support-bundle', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ diagnostics: diag, audit: withAudit, proxmox: pve, syslog: pve && syslog, report: pve && report, from: new Date(r.from).toISOString(), to: new Date(r.to).toISOString() }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error || `${L.err} (${res.status})`)
      }
      const blob = await res.blob()
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'moavi-support.zip'
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = name
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      setMsg({ ok: true, text: L.done(name, Math.round(blob.size / 1024)) })
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || String(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Box sx={{ p: 3, overflow: 'auto', height: '100%', display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box>
        <Typography variant='h6' sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><i className='ri-customer-service-2-line' /> {L.title}</Typography>
        <Typography variant='body2' color='text.secondary'>{L.intro}</Typography>
      </Box>

      <Card variant='outlined'>
        <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <Typography variant='subtitle1' fontWeight={700} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><i className='ri-calendar-schedule-line' /> {L.rangeTitle}</Typography>
          <Typography variant='body2' color='text.secondary'>{L.rangeHelp}</Typography>
          <ToggleButtonGroup size='small' exclusive value={preset} onChange={(_, v) => pickPreset(v)} sx={{ flexWrap: 'wrap' }}>
            {PRESETS.map(p => <ToggleButton key={p.key} value={p.key} sx={{ px: 1.5 }}>{en ? p.en : p.ko}</ToggleButton>)}
          </ToggleButtonGroup>
          {preset === 'custom' && (
            <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
              <TextField size='small' type='datetime-local' label={L.from} value={fromIn} onChange={e => setFromIn(e.target.value)} slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: toIn } }} />
              <TextField size='small' type='datetime-local' label={L.to} value={toIn} onChange={e => setToIn(e.target.value)} slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: fromIn, max: toLocalInput(Date.now()) } }} />
            </Box>
          )}
          {shown.error
            ? <Alert severity='warning' sx={{ py: 0 }}>{shown.error}</Alert>
            : <Typography variant='body2' fontWeight={600}>{L.rangeNow(fmt(shown.from), fmt(shown.to), human(shown.to - shown.from, en))}</Typography>}
        </CardContent>
      </Card>

      <Card variant='outlined'>
        <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <Typography variant='subtitle1' fontWeight={700}>{L.appTitle}</Typography>
          <Typography variant='body2' color='text.secondary'>{L.contains}</Typography>
          <FormControlLabel control={<Checkbox checked={diag} onChange={e => setDiag(e.target.checked)} />}
            label={<Box><Typography variant='body2'>{L.diag}</Typography><Typography variant='caption' color='text.secondary'>{L.diagHelp}</Typography></Box>} />
          <FormControlLabel control={<Checkbox checked={pve} onChange={e => setPve(e.target.checked)} />}
            label={<Box><Typography variant='body2'>{L.pve}</Typography><Typography variant='caption' color='text.secondary'>{L.pveHelp}</Typography></Box>} />
          <FormControlLabel sx={{ ml: 3 }} control={<Checkbox checked={pve && syslog} disabled={!pve} onChange={e => setSyslog(e.target.checked)} />}
            label={<Box><Typography variant='body2'>{L.syslog}</Typography><Typography variant='caption' color='text.secondary'>{L.syslogHelp}</Typography></Box>} />
          <FormControlLabel sx={{ ml: 3 }} control={<Checkbox checked={pve && report} disabled={!pve} onChange={e => setReport(e.target.checked)} />}
            label={<Box><Typography variant='body2'>{L.report}</Typography><Typography variant='caption' color='text.secondary'>{L.reportHelp}</Typography></Box>} />
          <FormControlLabel control={<Checkbox checked={withAudit} onChange={e => setWithAudit(e.target.checked)} />}
            label={<Box><Typography variant='body2'>{L.audit}</Typography><Typography variant='caption' color='text.secondary'>{L.auditHelp}</Typography></Box>} />
          <Typography variant='caption' color='text.secondary'>{L.webNote}</Typography>
          <Box>
            <Button variant='contained' onClick={make} disabled={busy || !!shown.error}
              startIcon={busy ? <CircularProgress size={16} color='inherit' /> : <i className='ri-download-2-line' />}>
              {busy ? L.making : L.make}
            </Button>
          </Box>
          {msg && <Alert severity={msg.ok ? 'success' : 'error'} onClose={() => setMsg(null)}>{msg.text}</Alert>}
        </CardContent>
      </Card>

      <Card variant='outlined'>
        <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <Typography variant='subtitle1' fontWeight={700}>{L.serverTitle}</Typography>
          <Typography variant='body2' color='text.secondary'>{L.serverIntro}</Typography>
          <Box component='pre' sx={{ m: 0, p: 1.5, borderRadius: 1, bgcolor: 'action.hover', fontFamily: 'monospace', fontSize: 13, overflowX: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
            {serverCmd}
          </Box>
        </CardContent>
      </Card>

      <Divider />
      <Typography variant='body2'>{L.send}</Typography>
    </Box>
  )
}
