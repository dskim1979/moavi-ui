'use client'

// MOAVI 이상 트래픽 — 탐지마다 '막을지' 권고(anomalyAdvice) 목록 · 탐지 기준과 알림 설정 창
//  이상 탐지 탭(MoaviAnomalyTab)이 씀. 기준·알림은 /api/v1/moavi/net-anomaly (서버가 5분마다 같은 기준으로 판정해 알림·메일)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/traffic/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useState } from 'react'

import { useLocale } from 'next-intl'
import { Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Switch, TextField, Typography, alpha } from '@mui/material'

import { adviceOf, type Verdict } from './anomalyAdvice'
import { DEFAULT_THRESHOLDS, RISKY_PORTS, type Anomaly, type Thresholds } from './anomalyModel'

export type NetSettings = {
  thresholds: Thresholds
  alerts: { enabled: boolean; windowS: number; minLevel: 'danger' | 'warn' | 'info'; mail: boolean }
  updatedAt?: string; updatedBy?: string
}

const VERDICT_COLOR: Record<Verdict, string> = { block: '#E24B4A', restrict: '#EF9F27', review: '#1668E3', watch: '#1D9E75' }
const VERDICT_ICON: Record<Verdict, string> = { block: 'ri-forbid-2-line', restrict: 'ri-lock-2-line', review: 'ri-search-eye-line', watch: 'ri-eye-line' }

const T = {
  ko: {
    title: '탐지 결과와 권고', sub: '탐지마다 막아야 하는지, 확인 후 판단할지를 알려 줍니다', none: '지금 기간에 찾은 이상이 없습니다',
    block: '막기', isolate: '격리 (마이크로세그멘테이션)', restrict: '허용할 주소만 남기기 (방화벽)', ack: '정상으로 표시', show: 'VM 보기',
    criteria: '탐지 기준 · 알림', alertsOnShort: '알림 켜짐', alertsOffShort: '알림 꺼짐', critTitle: '이상 탐지 기준과 알림', critLead: '평소 = 지난 7일 동안 같은 길이 기간의 평균. 양이 작으면 배수가 커도 알리지 않습니다. 이 기준은 화면과 알림(서버가 5분마다 판정)에 같이 쓰입니다.',
    exfil: '유출 의심 — 바깥 주소로 (MB 이상)', exfilRatio: '… 그리고 새 주소이거나 평소의 (배 이상)',
    spikeD: '급증 위험 — (MB 이상)', spikeDR: '… 평소의 (배 이상)', spikeW: '급증 주의 — (MB 이상)', spikeWR: '… 평소의 (배 이상)',
    dropB: '급감 — 평소 (MB 이상) 오가던 VM 이', dropR: '… 평소의 (비율 이하, 0.2 = 20%)',
    scanT: '스캔 의심 — 대상 (곳 이상)', scanP: '… 또는 포트 (개 이상)',
    risky: '주의 포트 (바깥에서 들어오면 알림)', newLinks: '새 연결 — 7일 동안 없던 연결 (참고)',
    alerts: '알림', alertsOn: '이상을 찾으면 알림 화면·메일로 알리기', window: '판정 기간', w1: '최근 1시간', w6: '6시간', w24: '24시간',
    minLevel: '알릴 단계', lvDanger: '위험만', lvWarn: '위험 · 주의', lvInfo: '참고까지 (급감 · 새 연결 포함)', mail: '메일도 보내기 (하드웨어 감시와 같은 메일 설정)',
    reset: '기본값', save: '저장', close: '닫기', checkNow: '지금 판정', saved: '저장했습니다', checked: (n: number) => `판정했습니다 — 새 알림 ${n}건`, readOnly: '바꾸려면 자동화 관리 권한이 필요합니다',
    updated: (by: string, at: string) => `마지막 변경 ${by} · ${at}`,
  },
  en: {
    title: 'Findings and advice', sub: 'For each finding: whether to block it, or check first', none: 'No anomaly in this window',
    block: 'Block', isolate: 'Isolate (micro-segmentation)', restrict: 'Allow listed sources only (firewall)', ack: 'Mark as normal', show: 'Show VM',
    criteria: 'Criteria · alerts', alertsOnShort: 'alerts on', alertsOffShort: 'alerts off', critTitle: 'Anomaly criteria and alerts', critLead: 'Usual = average of same-length windows over the last 7 days. Small volumes never alert, whatever the ratio. The same criteria drive this screen and the alerts (checked by the server every 5 minutes).',
    exfil: 'Exfiltration — to an outside address (MB or more)', exfilRatio: '… and a new address or (× the usual or more)',
    spikeD: 'Spike, danger — (MB or more)', spikeDR: '… (× the usual or more)', spikeW: 'Spike, warning — (MB or more)', spikeWR: '… (× the usual or more)',
    dropB: 'Drop — a VM usually moving (MB or more)', dropR: '… falls to (ratio or less, 0.2 = 20%)',
    scanT: 'Scan — (targets or more)', scanP: '… or (ports or more)',
    risky: 'Risky ports (alert when reached from outside)', newLinks: 'New links — unseen for 7 days (info)',
    alerts: 'Alerts', alertsOn: 'Alert in the alerts screen and by mail when something is found', window: 'Window', w1: 'Last hour', w6: '6 hours', w24: '24 hours',
    minLevel: 'Alert on', lvDanger: 'danger only', lvWarn: 'danger and warning', lvInfo: 'also info (drops, new links)', mail: 'Also send mail (same mail settings as hardware monitoring)',
    reset: 'Defaults', save: 'Save', close: 'Close', checkNow: 'Check now', saved: 'Saved', checked: (n: number) => `Checked — ${n} new alerts`, readOnly: 'Changing them needs the automation manage permission',
    updated: (by: string, at: string) => `last changed by ${by} · ${at}`,
  },
}

export function useAnomalyText() {
  return T[useLocale() === 'en' ? 'en' : 'ko']
}

/** 탐지 결과마다 권고 · 바로 할 일 */
export function AnomalyAdviceList({ anomalies, kindLabel, describe, onBlock, canBlock, onAck, onPick, onIsolate, onFirewall }: {
  anomalies: Anomaly[]
  kindLabel: (a: Anomaly) => string
  describe: (a: Anomaly) => string
  onBlock: (a: Anomaly) => void
  canBlock: (a: Anomaly) => boolean
  onAck: (a: Anomaly) => void
  onPick: (vmid: number) => void
  onIsolate?: () => void
  onFirewall?: () => void
}) {
  const ko = useLocale() !== 'en'
  const L = T[ko ? 'ko' : 'en']
  return (
    <Box data-testid='anomaly-advice' sx={{ border: 1, borderColor: 'divider', borderRadius: 4, bgcolor: 'background.paper', overflow: 'hidden' }}>
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, flexWrap: 'wrap', px: 2, py: 1.25, borderBottom: 1, borderColor: 'divider' }}>
        <Typography sx={{ fontWeight: 700, fontSize: '0.875rem' }}>{L.title}</Typography>
        <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{L.sub}</Typography>
      </Box>
      {!anomalies.length ? (
        <Typography sx={{ p: 2, fontSize: '0.8rem', color: 'text.secondary' }}>{L.none}</Typography>
      ) : anomalies.map(a => {
        const adv = adviceOf(a, ko)
        const c = VERDICT_COLOR[adv.verdict]
        return (
          <Box key={a.id} data-testid={`advice-${a.id}`} data-verdict={adv.verdict} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '200px minmax(0,1fr)' }, gap: 1.5, px: 2, py: 1.5, borderTop: 1, borderColor: 'divider', '&:first-of-type': { borderTop: 0 }, boxShadow: `inset 3px 0 0 ${c}` }}>
            <Box>
              <Chip size='small' icon={<i className={VERDICT_ICON[adv.verdict]} style={{ color: '#fff' }} />} label={adv.title} sx={{ bgcolor: c, color: '#fff', fontWeight: 700 }} />
              <Typography sx={{ mt: 0.75, fontSize: '0.78rem', fontWeight: 700, color: a.level === 'danger' ? '#E24B4A' : 'text.primary' }}>{kindLabel(a)}</Typography>
              <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary', wordBreak: 'break-all' }}>{describe(a)}</Typography>
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Box component='ul' sx={{ m: 0, pl: 2.25, '& li': { fontSize: '0.78rem', mb: 0.25 } }}>
                {adv.reasons.map((r, i) => <li key={i}>{r}</li>)}
              </Box>
              <Box sx={{ display: 'flex', gap: 0.75, mt: 1, flexWrap: 'wrap' }}>
                {adv.action === 'block' && canBlock(a) && <Button size='small' variant={adv.verdict === 'block' ? 'contained' : 'outlined'} color='error' disableElevation onClick={() => onBlock(a)} sx={{ textTransform: 'none', borderRadius: 5, py: 0.25 }}>{L.block}</Button>}
                {adv.action === 'restrict' && (canBlock(a)
                  ? <Button size='small' variant='outlined' color='warning' onClick={() => onBlock(a)} sx={{ textTransform: 'none', borderRadius: 5, py: 0.25 }}>{L.block}</Button>
                  : onFirewall && <Button size='small' variant='outlined' color='warning' onClick={onFirewall} sx={{ textTransform: 'none', borderRadius: 5, py: 0.25 }}>{L.restrict}</Button>)}
                {adv.action === 'restrict' && onFirewall && canBlock(a) && <Button size='small' variant='text' onClick={onFirewall} sx={{ textTransform: 'none', borderRadius: 5, py: 0.25 }}>{L.restrict}</Button>}
                {adv.action === 'isolate' && onIsolate && <Button size='small' variant='outlined' color='error' onClick={onIsolate} sx={{ textTransform: 'none', borderRadius: 5, py: 0.25 }}>{L.isolate}</Button>}
                {adv.action === 'block' && a.kind === 'scan' && onFirewall && <Button size='small' variant='outlined' color='error' onClick={onFirewall} sx={{ textTransform: 'none', borderRadius: 5, py: 0.25 }}>{L.block}</Button>}
                <Button size='small' onClick={() => onAck(a)} sx={{ textTransform: 'none', borderRadius: 5, py: 0.25, bgcolor: 'action.hover', color: 'text.secondary' }}>{L.ack}</Button>
                {a.vmid && <Button size='small' onClick={() => onPick(a.vmid!)} sx={{ textTransform: 'none', borderRadius: 5, py: 0.25 }}>{L.show}</Button>}
              </Box>
            </Box>
          </Box>
        )
      })}
    </Box>
  )
}

/** 탐지 기준 · 알림 설정 창 */
export function AnomalyCriteriaDialog({ open, onClose, settings, canEdit, onSaved }: {
  open: boolean; onClose: () => void; settings: NetSettings | null; canEdit: boolean; onSaved: (s: NetSettings) => void
}) {
  const ko = useLocale() !== 'en'
  const L = T[ko ? 'ko' : 'en']
  const [th, setTh] = useState<Thresholds>(DEFAULT_THRESHOLDS)
  const [al, setAl] = useState<NetSettings['alerts']>({ enabled: true, windowS: 3600, minLevel: 'warn', mail: true })
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open || !settings) return
    setTh(settings.thresholds); setAl(settings.alerts); setMsg(null)
  }, [open, settings])
  if (!open) return null
  const num = (k: keyof Thresholds, label: string, step = 1) => (
    <TextField size='small' type='number' label={label} value={th[k]} disabled={!canEdit} inputProps={{ step, min: 0, 'data-testid': `th-${k}` }}
      onChange={e => setTh(v => ({ ...v, [k]: Number(e.target.value) }))} sx={{ flex: '1 1 220px' }} />
  )
  const save = async () => {
    setBusy(true)
    try {
      const r = await fetch('/api/v1/moavi/net-anomaly', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ thresholds: th, alerts: al }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j?.error || String(r.status))
      onSaved(j.data); setMsg({ ok: true, text: L.saved })
    } catch (e: any) {
      setMsg({ ok: false, text: String(e?.message || e) })
    } finally {
      setBusy(false)
    }
  }
  const checkNow = async () => {
    setBusy(true)
    try {
      const r = await fetch('/api/v1/moavi/net-anomaly', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'check' }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j?.error || String(r.status))
      setMsg({ ok: true, text: L.checked(j.data?.created ?? 0) })
    } catch (e: any) {
      setMsg({ ok: false, text: String(e?.message || e) })
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onClose={onClose} maxWidth='md' fullWidth>
      <DialogTitle>{L.critTitle}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.75, pt: '8px !important' }}>
        <Typography variant='body2' color='text.secondary'>{L.critLead}</Typography>
        {!canEdit && <Alert severity='info' sx={{ py: 0 }}>{L.readOnly}</Alert>}
        <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>{num('exfilMB', L.exfil)}{num('exfilRatio', L.exfilRatio, 0.5)}</Box>
        <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>{num('spikeDangerMB', L.spikeD)}{num('spikeDangerRatio', L.spikeDR, 0.5)}</Box>
        <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>{num('spikeWarnMB', L.spikeW)}{num('spikeWarnRatio', L.spikeWR, 0.5)}</Box>
        <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>{num('dropBaseMB', L.dropB)}{num('dropRatio', L.dropR, 0.05)}</Box>
        <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>{num('scanTargets', L.scanT)}{num('scanPorts', L.scanP)}</Box>
        <Box>
          <Typography sx={{ fontSize: '0.78rem', fontWeight: 600, mb: 0.5 }}>{L.risky}</Typography>
          <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
            {Object.entries(RISKY_PORTS).map(([p, n]) => <Chip key={p} size='small' label={`${n} ${p}`} sx={{ bgcolor: alpha('#EF9F27', 0.12) }} />)}
          </Box>
          <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary', mt: 0.75 }}>{L.newLinks}</Typography>
        </Box>
        <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 1.5, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
          <Typography sx={{ fontWeight: 700, fontSize: '0.85rem' }}>{L.alerts}</Typography>
          <FormControlLabel control={<Switch checked={al.enabled} disabled={!canEdit} onChange={e => setAl(v => ({ ...v, enabled: e.target.checked }))} inputProps={{ 'data-testid': 'al-enabled' } as any} />} label={L.alertsOn} />
          <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>
            <TextField select size='small' label={L.window} value={al.windowS} disabled={!canEdit || !al.enabled} onChange={e => setAl(v => ({ ...v, windowS: Number(e.target.value) }))} sx={{ minWidth: 160 }}>
              <MenuItem value={3600}>{L.w1}</MenuItem><MenuItem value={21600}>{L.w6}</MenuItem><MenuItem value={86400}>{L.w24}</MenuItem>
            </TextField>
            <TextField select size='small' label={L.minLevel} value={al.minLevel} disabled={!canEdit || !al.enabled} onChange={e => setAl(v => ({ ...v, minLevel: e.target.value as any }))} sx={{ minWidth: 260 }}>
              <MenuItem value='danger'>{L.lvDanger}</MenuItem><MenuItem value='warn'>{L.lvWarn}</MenuItem><MenuItem value='info'>{L.lvInfo}</MenuItem>
            </TextField>
          </Box>
          <FormControlLabel control={<Switch checked={al.mail} disabled={!canEdit || !al.enabled} onChange={e => setAl(v => ({ ...v, mail: e.target.checked }))} />} label={L.mail} />
          {settings?.updatedAt && <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{L.updated(settings.updatedBy || '', new Date(settings.updatedAt).toLocaleString(ko ? 'ko-KR' : 'en-GB'))}</Typography>}
        </Box>
        {msg && <Alert severity={msg.ok ? 'success' : 'error'} onClose={() => setMsg(null)} sx={{ py: 0 }}>{msg.text}</Alert>}
      </DialogContent>
      <DialogActions>
        {canEdit && <Button onClick={() => setTh(DEFAULT_THRESHOLDS)} disabled={busy}>{L.reset}</Button>}
        {canEdit && <Button onClick={() => void checkNow()} disabled={busy}>{L.checkNow}</Button>}
        <Box sx={{ flex: 1 }} />
        <Button onClick={onClose}>{L.close}</Button>
        {canEdit && <Button variant='contained' onClick={() => void save()} disabled={busy} data-testid='criteria-save'>{L.save}</Button>}
      </DialogActions>
    </Dialog>
  )
}
