'use client'

// MOAVI 관리 서버 이중화 — 화면 구성 작업의 진행 (서버 도구 moavi-ha-agent 가 moavi_ha_jobs 에 남긴 단계·기록)
//  등록 코드는 '코드 보기'를 누를 때 한 번만 받아 보여 주고 서버에서는 지움 (새로 고치면 다시 볼 수 없음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ha/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import { Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Collapse, Typography } from '@mui/material'
import { useLocale } from 'next-intl'

import { useToast } from '@/contexts/ToastContext'

import { postHa } from './MoaviHaSetup'

export type HaJob = { id: number; at: string; kind: string; by: string; state: string; stage: string | null; log: string | null; hasCode: boolean; doneAt: string | null; result: string | null; vm: any }
export type HaEnroll = { id: number; peer: string; expiresAt: string; usedAt: string | null; progress: string | null; progressAt: string | null; done: boolean; live: boolean }

const TXT = {
  ko: {
    kind: { setup: '주 서버 구성', reissue: '새 등록 코드', join: '대기 서버 연결', uninstall: '이중화 해제', provision: '대기 서버 VM 만들기' } as Record<string, string>,
    state: { pending: '대기', vm: 'VM 만드는 중', running: '진행 중', done: '완료', failed: '실패' } as Record<string, string>,
    showCode: '등록 코드 보기 (한 번만)', copy: '복사', copied: '복사했습니다',
    codeNote: (t: string) => `${t} 까지 한 번만 쓸 수 있습니다. 이 창을 닫거나 새로 고치면 다시 볼 수 없습니다 — 대기 서버 화면(이 서버를 대기 서버로)이나 대기 서버에서 'sudo moavi-ha join' 에 넣으세요.`,
    log: '기록', hide: '접기', enroll: '대기 서버 연결', waiting: (p: string, t: string) => `대기 서버(${p})가 코드를 쓰기를 기다리는 중 — ${t} 까지`,
    expired: '등록 코드가 쓰이지 않고 만료되었습니다 — 새 코드를 만드세요', by: '요청',
    joinGone: '이 서버의 화면은 곧 꺼집니다. 진행은 주 서버 화면에서 확인하세요.',
  },
  en: {
    kind: { setup: 'Primary setup', reissue: 'New enrollment code', join: 'Join as standby', uninstall: 'Remove HA', provision: 'Create standby VM' } as Record<string, string>,
    state: { pending: 'queued', vm: 'creating VM', running: 'running', done: 'done', failed: 'failed' } as Record<string, string>,
    showCode: 'Show enrollment code (once)', copy: 'Copy', copied: 'Copied',
    codeNote: (t: string) => `Usable once until ${t}. It cannot be shown again after closing or reloading — enter it on the standby (Make this server the standby) or with 'sudo moavi-ha join' there.`,
    log: 'Log', hide: 'Hide', enroll: 'Standby enrollment', waiting: (p: string, t: string) => `Waiting for the standby (${p}) to use the code — until ${t}`,
    expired: 'The enrollment code expired unused — make a new one', by: 'by',
    joinGone: 'This server\'s UI stops shortly. Follow the progress on the primary.',
  },
}

export function MoaviHaEnrollLine({ enroll }: { enroll: HaEnroll | null | undefined }) {
  const ko = useLocale() !== 'en'
  const L = TXT[ko ? 'ko' : 'en']
  if (!enroll) return null
  const t = (s: string) => new Date(s).toLocaleTimeString(ko ? 'ko-KR' : 'en-US', { hour: '2-digit', minute: '2-digit' })
  const expired = !enroll.usedAt && Date.parse(enroll.expiresAt) < Date.now()
  if (enroll.done && enroll.progressAt && Date.now() - Date.parse(enroll.progressAt) > 3_600_000) return null
  const text = enroll.usedAt ? enroll.progress || '' : expired ? L.expired : L.waiting(enroll.peer, t(enroll.expiresAt))
  return (
    <Alert severity={enroll.done ? 'success' : expired ? 'warning' : 'info'} sx={{ py: 0 }} data-testid='moavi-ha-enroll'>
      <b>{L.enroll}</b> · {text}
    </Alert>
  )
}

// codeUsed: 대기 서버가 코드를 쓴 뒤에는 화면에 남겨 두지 않음 (한 번 쓰는 비밀값)
export default function MoaviHaJob({ job, codeUsed, onChanged }: { job: HaJob; codeUsed?: boolean; onChanged: () => void }) {
  const ko = useLocale() !== 'en'
  const L = TXT[ko ? 'ko' : 'en']
  const toast = useToast()
  const [code, setCode] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const active = ['pending', 'running', 'vm'].includes(job.state)
  const color = job.state === 'done' ? 'success' : job.state === 'failed' ? 'error' : 'info'
  const expiresAt = new Date(Date.parse(job.doneAt || job.at) + 30 * 60_000).toLocaleTimeString(ko ? 'ko-KR' : 'en-US', { hour: '2-digit', minute: '2-digit' })

  const take = async () => {
    setBusy(true)
    try {
      const j = await postHa({ action: 'take-code', jobId: job.id })
      setCode(j?.data?.code || null)
      onChanged()
    } catch (e: any) {
      toast.error(String(e?.message || e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card variant='outlined' data-testid='moavi-ha-job'>
      <CardContent sx={{ py: 1.25, '&:last-child': { pb: 1.25 }, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          {active && <CircularProgress size={14} />}
          <Typography fontWeight={700}>{L.kind[job.kind] || job.kind} #{job.id}</Typography>
          <Chip size='small' color={color as any} label={L.state[job.state] || job.state} data-testid='moavi-ha-job-state' />
          <Typography variant='caption' color='text.disabled'>{L.by}: {job.by}</Typography>
          <Box sx={{ flex: 1 }} />
          {job.log && <Button size='small' onClick={() => setOpen(v => !v)}>{open ? L.hide : L.log}</Button>}
        </Box>
        <Typography variant='body2' data-testid='moavi-ha-job-stage'>{job.state === 'failed' || job.state === 'done' ? job.result || job.stage : job.stage || '…'}</Typography>
        {job.kind === 'join' && active && <Alert severity='info' sx={{ py: 0 }}>{L.joinGone}</Alert>}
        {job.hasCode && !code && !codeUsed && <Box><Button size='small' variant='contained' disabled={busy} onClick={take} data-testid='moavi-ha-take-code'>{L.showCode}</Button></Box>}
        {code && !codeUsed && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            <Box component='pre' data-testid='moavi-ha-code' sx={{ m: 0, p: 1, borderRadius: 1, bgcolor: 'action.hover', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{code}</Box>
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
              <Button size='small' variant='outlined' onClick={() => navigator.clipboard?.writeText(code).then(() => toast.success(L.copied))}>{L.copy}</Button>
              <Typography variant='caption' color='text.secondary'>{L.codeNote(expiresAt)}</Typography>
            </Box>
          </Box>
        )}
        <Collapse in={open}>
          <Box component='pre' sx={{ m: 0, p: 1, borderRadius: 1, bgcolor: 'action.hover', fontSize: 11, maxHeight: 260, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{job.log}</Box>
        </Collapse>
      </CardContent>
    </Card>
  )
}
