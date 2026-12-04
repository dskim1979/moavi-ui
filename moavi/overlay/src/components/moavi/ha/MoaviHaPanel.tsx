'use client'

// MOAVI 관리 서버 이중화 (2대 액티브-스탠바이) — 설정 > 플랫폼 > '관리 서버 이중화' 탭
//  구성 전: 무엇이 필요한지와 서버에서 칠 명령 (install/ha/moavi-ha)
//  구성 뒤: 보호 상태 · 가상 IP · DB 복제 지연 · 증인 · 두 서버 · 수동 전환 · 대기 서버 다시 맞추기 · 기록
//  자료: GET/POST /api/v1/moavi/ha (서버 도구가 DB 에 남긴 상태·기록, pg_stat_replication)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ha/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import useSWR from 'swr'
import { Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material'
import { useLocale } from 'next-intl'

import { useToast } from '@/contexts/ToastContext'

type Ha = {
  configured: boolean
  licensed: boolean
  primary?: { node: string; vip: string; vipHeld: boolean; keepalived: string; witness: string; witnessOk: boolean; peer: string; peerOk: boolean; localIp: string; version: string; updatedAt: string } | null
  standby?: Array<{ client: string; state: string; syncState: string; replayLagSec: number | null; lagBytes: number | null; since: string }>
  events?: Array<{ id: number; at: string; node: string; kind: string; message: string }>
  requests?: Array<{ id: number; at: string; action: string; by: string; state: string; doneAt: string | null; result: string | null }>
}

const URL_ = '/api/v1/moavi/ha'
const BASE = 'https://raw.githubusercontent.com/dskim1979/moavi-ui/main/install/ha/moavi-ha'

const TXT = {
  ko: {
    title: '관리 서버 이중화', sub: '2대 액티브-스탠바이 — 주 서버가 멈추면 대기 서버가 DB 를 승격하고 MOAVI 를 켠 뒤 가상 IP 를 가져갑니다 (약 1분)',
    protected: '보호 중', degraded: '대기 서버 없음', stale: '상태 갱신 안 됨', notConfigured: '구성되지 않음',
    vip: '가상 IP', holds: (n: string) => `${n} 이(가) 보유`, notHeld: '보유 안 함', lag: 'DB 복제 지연', lagOk: '동기화됨', witness: '증인', witnessOk: '응답', witnessNo: '응답 없음', none: '없음',
    lastSwitch: '마지막 전환', primary: '주 서버', standby: '대기 서버', active: '활성', waiting: '대기', apps: '화면·엔진·PDF', appsOn: '실행', appsOff: '꺼짐',
    dbPrimary: 'PostgreSQL 주(쓰기)', dbReplica: 'PostgreSQL 복제본(읽기)', noStandby: '복제받는 대기 서버가 없습니다 — 대기 서버를 확인하거나 다시 맞추세요',
    switchover: '대기 서버로 전환', resync: '대기 서버 다시 맞추기', history: '기록', noHistory: '기록이 없습니다',
    swTitle: '대기 서버로 전환', swText: '이 서버(주)의 MOAVI 를 내리고 대기 서버가 주 서버가 됩니다. 1분 남짓 화면에 접속할 수 없고, 진행 중인 이관은 끊깁니다. 이 서버는 새 주 서버에서 DB 를 다시 받아 대기 서버가 됩니다.',
    rsTitle: '대기 서버 다시 맞추기', rsText: '대기 서버가 지금 DB 를 버리고 주 서버에서 처음부터 다시 받습니다 (주 서버는 계속 동작). 복제가 끊겼거나 많이 밀렸을 때 씁니다.',
    cancel: '취소', run: '실행', requested: '요청했습니다 — 서버 도구가 10초 안에 처리합니다', needLicense: '전환·다시 맞추기는 Enterprise 추가 옵션(MOAVI HA) 라이선스가 필요합니다. 상태는 라이선스와 관계없이 보입니다.',
    setupTitle: '이중화 구성하기', need: '필요한 것: 대기 서버 1대(같은 MOAVI 버전 설치), 같은 네트워크의 비어 있는 IP 1개(가상 IP), 두 서버 사이 5432(PostgreSQL)·VRRP 허용',
    step1: '1. 두 서버에 도구 설치', step2: '2. 주 서버(지금 이 서버)에서', step3: '3. 만들어진 /root/moavi-ha-join.tar 를 대기 서버로 옮긴 뒤 대기 서버에서',
    after: '그 뒤 사용자·Proxmox·sFlow 는 가상 IP 로 접속하도록 바꾸세요. 증인은 기본 게이트웨이가 자동으로 쓰입니다 (--witness 로 바꿀 수 있음).',
    load: '부하: DB 복제는 평소 초당 수십 KB, 처음 연결 때 DB 전체를 한 번 복사. 대기 서버는 평소 CPU 몇 %·메모리 1 GB 안쪽 (전환 대비 주 서버와 같은 사양 권장).',
    req: { pending: '대기', running: '처리 중', done: '완료', failed: '실패' } as Record<string, string>,
    act: { switchover: '수동 전환', resync: '다시 맞추기' } as Record<string, string>,
  },
  en: {
    title: 'Management server high availability', sub: 'Two servers, active-standby — if the primary stops, the standby promotes the database, starts MOAVI and takes the virtual IP (about a minute)',
    protected: 'Protected', degraded: 'No standby', stale: 'Status not updating', notConfigured: 'Not configured',
    vip: 'Virtual IP', holds: (n: string) => `held by ${n}`, notHeld: 'not held', lag: 'DB replication lag', lagOk: 'in sync', witness: 'Witness', witnessOk: 'reachable', witnessNo: 'unreachable', none: 'none',
    lastSwitch: 'Last switch', primary: 'Primary', standby: 'Standby', active: 'active', waiting: 'standby', apps: 'UI · engine · PDF', appsOn: 'running', appsOff: 'off',
    dbPrimary: 'PostgreSQL primary (writes)', dbReplica: 'PostgreSQL replica (reads)', noStandby: 'No standby is replicating — check the standby or resync it',
    switchover: 'Switch to standby', resync: 'Resync standby', history: 'History', noHistory: 'Nothing yet',
    swTitle: 'Switch to the standby', swText: 'MOAVI on this (primary) server stops and the standby becomes the primary. The UI is unreachable for about a minute and running migrations are interrupted. This server then takes a fresh copy from the new primary and becomes the standby.',
    rsTitle: 'Resync the standby', rsText: 'The standby discards its database and copies it again from the primary (the primary keeps running). Use it when replication broke or fell far behind.',
    cancel: 'Cancel', run: 'Run', requested: 'Requested — the server tool handles it within 10 seconds', needLicense: 'Switching and resyncing need the MOAVI HA option (Enterprise). The status shows regardless of the license.',
    setupTitle: 'Set up high availability', need: 'You need: one standby server with the same MOAVI version installed, one free IP on the same network (virtual IP), and port 5432 (PostgreSQL) plus VRRP allowed between the two servers',
    step1: '1. Install the tool on both servers', step2: '2. On the primary (this server)', step3: '3. Copy /root/moavi-ha-join.tar to the standby, then on the standby',
    after: 'Then point users, Proxmox and sFlow at the virtual IP. The default gateway is used as the witness (change it with --witness).',
    load: 'Load: replication is usually tens of KB/s, plus one full copy of the database when the standby joins. The standby uses a few % CPU and under 1 GB RAM (same size as the primary recommended for failover).',
    req: { pending: 'pending', running: 'running', done: 'done', failed: 'failed' } as Record<string, string>,
    act: { switchover: 'Switchover', resync: 'Resync' } as Record<string, string>,
  },
}

const fetcher = async (u: string) => {
  const r = await fetch(u)
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j?.error || String(r.status))
  return j
}

function Kpi({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <Box sx={{ flex: 1, minWidth: 150, bgcolor: 'action.hover', borderRadius: 1.5, px: 1.5, py: 1 }}>
      <Typography variant='caption' color='text.secondary'>{label}</Typography>
      <Typography sx={{ fontWeight: 700, color }}>{value}</Typography>
      {sub && <Typography variant='caption' color='text.disabled'>{sub}</Typography>}
    </Box>
  )
}

function Code({ children }: { children: string }) {
  return <Box component='pre' sx={{ m: 0, p: 1, borderRadius: 1, bgcolor: 'action.hover', fontSize: 12, overflowX: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{children}</Box>
}

export default function MoaviHaPanel() {
  const ko = useLocale() !== 'en'
  const L = TXT[ko ? 'ko' : 'en']
  const toast = useToast()
  const { data, error, isLoading, mutate } = useSWR<{ data: Ha }>(URL_, fetcher, { refreshInterval: 10_000 })
  const [ask, setAsk] = useState<null | 'switchover' | 'resync'>(null)
  const [busy, setBusy] = useState(false)
  const fmt = (s?: string | null) => (s ? new Date(s).toLocaleString(ko ? 'ko-KR' : 'en-US', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '-')

  if (isLoading) return <Box sx={{ p: 3, textAlign: 'center' }}><CircularProgress size={22} /></Box>
  if (error) return <Alert severity='warning'>{String(error.message || error)}</Alert>
  const ha = data?.data

  if (!ha?.configured) {
    return (
      <Card variant='outlined' data-testid='moavi-ha-setup'>
        <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant='subtitle1' fontWeight={700}>{L.setupTitle}</Typography>
            <Chip size='small' label={L.notConfigured} />
          </Box>
          <Typography variant='body2' color='text.secondary'>{L.sub}</Typography>
          <Typography variant='body2'>{L.need}</Typography>
          {!ha?.licensed && <Alert severity='info' sx={{ py: 0 }}>{L.needLicense}</Alert>}
          <Typography variant='body2' fontWeight={600}>{L.step1}</Typography>
          <Code>{`sudo curl -fsSL ${BASE} -o /usr/local/sbin/moavi-ha && sudo chmod 755 /usr/local/sbin/moavi-ha`}</Code>
          <Typography variant='body2' fontWeight={600}>{L.step2}</Typography>
          <Code>{'sudo moavi-ha setup-primary --vip <가상 IP>/24 --peer <대기 서버 IP>'}</Code>
          <Typography variant='body2' fontWeight={600}>{L.step3}</Typography>
          <Code>{'sudo moavi-ha setup-standby --bundle /root/moavi-ha-join.tar'}</Code>
          <Typography variant='caption' color='text.secondary'>{L.after}</Typography>
          <Typography variant='caption' color='text.secondary'>{L.load}</Typography>
        </CardContent>
      </Card>
    )
  }

  const p = ha.primary
  const sb = ha.standby?.[0]
  const stale = p ? Date.now() - Date.parse(p.updatedAt) > 60_000 : true
  const lagSec = sb?.replayLagSec
  const state = stale ? { label: L.stale, color: 'warning' as const } : !sb ? { label: L.degraded, color: 'warning' as const } : { label: L.protected, color: 'success' as const }
  const lastSwitch = ha.events?.find(e => e.kind === 'failover' || e.kind === 'switchover')

  const send = async (action: 'switchover' | 'resync') => {
    setBusy(true)
    try {
      const r = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j?.error || String(r.status))
      toast.success(L.requested)
      setAsk(null)
      void mutate()
    } catch (e: any) {
      toast.error(String(e?.message || e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }} data-testid='moavi-ha-panel'>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Typography variant='subtitle1' fontWeight={700}>{L.title}</Typography>
        <Chip size='small' color={state.color} label={state.label} data-testid='moavi-ha-state' />
        <Box sx={{ flex: 1 }} />
        <Button size='small' variant='outlined' disabled={!ha.licensed || !sb} onClick={() => setAsk('switchover')} data-testid='moavi-ha-switchover'>{L.switchover}</Button>
        <Button size='small' variant='outlined' disabled={!ha.licensed} onClick={() => setAsk('resync')} data-testid='moavi-ha-resync'>{L.resync}</Button>
      </Box>
      {!ha.licensed && <Alert severity='info' sx={{ py: 0 }}>{L.needLicense}</Alert>}
      {!sb && <Alert severity='warning' sx={{ py: 0 }}>{L.noStandby}</Alert>}

      <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>
        <Kpi label={L.vip} value={p?.vip || '-'} sub={p?.vipHeld ? L.holds(p.node) : L.notHeld} />
        <Kpi label={L.lag} value={!sb ? '-' : lagSec === null || lagSec === undefined || lagSec < 1 ? L.lagOk : `${lagSec.toFixed(1)}s`}
          sub={sb ? `${sb.state}${sb.lagBytes ? ` · ${Math.round(sb.lagBytes / 1024)} KB` : ''}` : undefined} color={sb ? (lagSec && lagSec > 30 ? '#EF9F27' : '#0F6E56') : undefined} />
        <Kpi label={L.witness} value={p?.witness ? (p.witnessOk ? L.witnessOk : L.witnessNo) : L.none} sub={p?.witness || undefined} color={p?.witness ? (p.witnessOk ? '#0F6E56' : '#E24B4A') : undefined} />
        <Kpi label={L.lastSwitch} value={lastSwitch ? fmt(lastSwitch.at) : L.none} sub={lastSwitch?.node} />
      </Box>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.5 }}>
        <Card variant='outlined' sx={{ borderColor: 'primary.main', borderWidth: 2 }}>
          <CardContent sx={{ py: 1.25, '&:last-child': { pb: 1.25 } }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography fontWeight={700}>{L.primary}</Typography>
              <Chip size='small' color='success' label={L.active} />
            </Box>
            <Typography variant='caption' color='text.secondary'>{p?.node} · {p?.localIp}</Typography>
            <Typography variant='body2' sx={{ mt: 0.75 }}>{L.apps}: <b>{L.appsOn}</b></Typography>
            <Typography variant='body2'>{L.dbPrimary}</Typography>
          </CardContent>
        </Card>
        <Card variant='outlined'>
          <CardContent sx={{ py: 1.25, '&:last-child': { pb: 1.25 } }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography fontWeight={700}>{L.standby}</Typography>
              <Chip size='small' label={sb ? L.waiting : L.none} color={sb ? 'default' : 'warning'} />
            </Box>
            <Typography variant='caption' color='text.secondary'>{sb?.client || p?.peer || '-'}</Typography>
            <Typography variant='body2' sx={{ mt: 0.75 }}>{L.apps}: {L.appsOff}</Typography>
            <Typography variant='body2'>{sb ? L.dbReplica : '-'}</Typography>
          </CardContent>
        </Card>
      </Box>

      <Box>
        <Typography variant='subtitle2' fontWeight={700} sx={{ mb: 0.5 }}>{L.history}</Typography>
        {(ha.requests || []).filter(r => r.state !== 'done').map(r => (
          <Typography key={`r${r.id}`} variant='body2' sx={{ py: 0.5, borderTop: 1, borderColor: 'divider' }}>
            {fmt(r.at)} · {L.act[r.action] || r.action} · {L.req[r.state] || r.state}{r.result ? ` — ${r.result}` : ''} <Typography component='span' variant='caption' color='text.disabled'>({r.by})</Typography>
          </Typography>
        ))}
        {(ha.events || []).length === 0 && <Typography variant='body2' color='text.secondary'>{L.noHistory}</Typography>}
        {(ha.events || []).map(e => (
          <Typography key={e.id} variant='body2' sx={{ py: 0.5, borderTop: 1, borderColor: 'divider' }}>
            {fmt(e.at)} · {e.message}
          </Typography>
        ))}
      </Box>

      <Dialog open={!!ask} onClose={() => !busy && setAsk(null)} maxWidth='sm' fullWidth>
        <DialogTitle>{ask === 'switchover' ? L.swTitle : L.rsTitle}</DialogTitle>
        <DialogContent><Typography variant='body2'>{ask === 'switchover' ? L.swText : L.rsText}</Typography></DialogContent>
        <DialogActions>
          <Button onClick={() => setAsk(null)} disabled={busy}>{L.cancel}</Button>
          <Button variant='contained' color={ask === 'switchover' ? 'warning' : 'primary'} onClick={() => ask && send(ask)} disabled={busy} data-testid='moavi-ha-confirm'>{L.run}</Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
