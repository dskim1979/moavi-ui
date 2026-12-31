'use client'

// MOAVI 이상 트래픽 — 탐지마다 '막을지' 권고(anomalyAdvice) 목록 · 탐지 기준과 알림 설정 창
//  이상 탐지 탭(MoaviAnomalyTab)이 씀. 기준·알림은 /api/v1/moavi/net-anomaly (서버가 5분마다 같은 기준으로 판정해 알림·메일)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/traffic/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useState } from 'react'

import { useLocale, useTimeZone, useTranslations } from 'next-intl'
import { Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Switch, TextField, Typography, alpha } from '@mui/material'

import { adviceOf, type Verdict } from './anomalyAdvice'
import { ANOMALY_KINDS, DEFAULT_RULES, DEFAULT_THRESHOLDS, validExclude, type Anomaly, type AnomalyKind, type Rules, type Thresholds } from './anomalyModel'

export type NetSettings = {
  thresholds: Thresholds
  rules?: Rules
  alerts: { enabled: boolean; windowS: number; minLevel: 'danger' | 'warn' | 'info'; mail: boolean }
  updatedAt?: string; updatedBy?: string
}

const VERDICT_COLOR: Record<Verdict, string> = { block: '#bd3140', restrict: '#975400', review: '#1259b9', watch: '#127453' }
const VERDICT_ICON: Record<Verdict, string> = { block: 'ri-forbid-2-line', restrict: 'ri-lock-2-line', review: 'ri-search-eye-line', watch: 'ri-eye-line' }

const T = {
  ko: {
    title: '탐지 결과와 권고', sub: '탐지마다 막아야 하는지, 확인 후 판단할지를 알려 줍니다', none: '지금 기간에 찾은 이상이 없습니다',
    block: '막기', isolate: '격리 (마이크로세그멘테이션)', restrict: '허용할 주소만 남기기 (방화벽)', ack: '정상으로 표시', show: 'VM 보기',
    criteria: '탐지 정책 · 알림', alertsOnShort: '알림 켜짐', alertsOffShort: '알림 꺼짐', critTitle: '이상 탐지 정책과 알림', critLead: '평소 = 지난 7일 동안 같은 길이 기간의 평균. 양이 작으면 배수가 커도 알리지 않습니다. 이 기준은 화면과 알림(서버가 5분마다 판정)에 같이 쓰입니다.',
    exfilRatio: '… 그리고 새 주소이거나 평소의 (배 이상)',
    spikeDR: '… 평소의 (배 이상)', spikeWR: '… 평소의 (배 이상)',
    dropR: '… 평소의 (비율 이하, 0.2 = 20%)',
    scanT: '스캔 의심 — 대상 (곳 이상)', scanP: '… 또는 포트 (개 이상)',
    risky: '주의 포트 (바깥에서 들어오면 알림)', newLinks: '새 연결 — 7일 동안 없던 연결 (참고)',
    kindsTitle: '탐지할 이상', kindsLead: '끈 종류는 화면에도, 알림에도 나오지 않습니다',
    kindName: { exfil: '유출 의심', scan: '스캔 의심', risky: '주의 포트 접속', spike: '급증', drop: '급감', new: '새 연결' } as Record<AnomalyKind, string>,
    thTitle: '판정 기준', port: '포트', portName: '이름', add: '추가', portBad: '1~65535 사이 포트를 넣으세요', portDup: '이미 있는 포트입니다', portsDefault: '기본 포트로',
    exTitle: '예외 — 탐지에서 뺄 주소 · VM', exLead: '감시·백업·취약점 점검 서버처럼 원래 많이 오가는 곳. 이 주소·VM 이 낀 흐름은 판정하지 않습니다',
    exField: 'IP · 대역 · vm:VMID', exHint: '예: 10.0.0.5 · 10.0.0.0/24 · vm:101', exBad: 'IP(10.0.0.5), 대역(10.0.0.0/24) 또는 vm:101 형식으로 넣으세요', exNone: '예외 없음',
    alerts: '알림', alertsOn: '이상을 찾으면 알림 화면·메일로 알리기', window: '판정 기간', w1: '최근 1시간', w6: '6시간', w24: '24시간',
    minLevel: '알릴 단계', lvDanger: '위험만', lvWarn: '위험 · 주의', lvInfo: '참고까지 (급감 · 새 연결 포함)', mail: '메일도 보내기 (하드웨어 감시와 같은 메일 설정)',
    reset: '기본값', save: '저장', close: '닫기', checkNow: '지금 판정', saved: '저장했습니다', checked: (n: number) => `판정했습니다 — 새 알림 ${n}건`, notJudged: '알림이 꺼져 있거나 라이선스가 없어 판정하지 않았습니다', noneRead: '엔진에서 sFlow 기록을 읽지 못해 판정한 클러스터가 없습니다', checkFail: (why: string) => `판정하지 못했습니다${why ? ` (${why})` : ''}`, readOnly: '바꾸려면 자동화 관리 권한이 필요합니다',
    updated: (by: string, at: string) => `마지막 변경 ${by} · ${at}`,
  },
  en: {
    title: 'Findings and advice', sub: 'For each finding: whether to block it, or check first', none: 'No anomaly in this window',
    block: 'Block', isolate: 'Isolate (micro-segmentation)', restrict: 'Allow listed sources only (firewall)', ack: 'Mark as normal', show: 'Show VM',
    criteria: 'Policy · alerts', alertsOnShort: 'alerts on', alertsOffShort: 'alerts off', critTitle: 'Anomaly policy and alerts', critLead: 'Usual = average of same-length windows over the last 7 days. Small volumes never alert, whatever the ratio. The same criteria drive this screen and the alerts (checked by the server every 5 minutes).',
    exfilRatio: '… and a new address or (× the usual or more)',
    spikeDR: '… (× the usual or more)', spikeWR: '… (× the usual or more)',
    dropR: '… falls to (ratio or less, 0.2 = 20%)',
    scanT: 'Scan — (targets or more)', scanP: '… or (ports or more)',
    risky: 'Risky ports (alert when reached from outside)', newLinks: 'New links — unseen for 7 days (info)',
    kindsTitle: 'Detect', kindsLead: 'Kinds turned off appear neither on screen nor in alerts',
    kindName: { exfil: 'Exfiltration', scan: 'Scan', risky: 'Risky port access', spike: 'Spike', drop: 'Drop', new: 'New links' } as Record<AnomalyKind, string>,
    thTitle: 'Thresholds', port: 'Port', portName: 'Name', add: 'Add', portBad: 'Enter a port from 1 to 65535', portDup: 'That port is already listed', portsDefault: 'Default ports',
    exTitle: 'Exceptions — addresses and VMs to skip', exLead: 'Monitoring, backup or scanner servers that normally move a lot. Flows involving them are not judged',
    exField: 'IP · CIDR · vm:VMID', exHint: 'e.g. 10.0.0.5 · 10.0.0.0/24 · vm:101', exBad: 'Use an IP (10.0.0.5), a CIDR (10.0.0.0/24) or vm:101', exNone: 'No exceptions',
    alerts: 'Alerts', alertsOn: 'Alert in the alerts screen and by mail when something is found', window: 'Window', w1: 'Last hour', w6: '6 hours', w24: '24 hours',
    minLevel: 'Alert on', lvDanger: 'danger only', lvWarn: 'danger and warning', lvInfo: 'also info (drops, new links)', mail: 'Also send mail (same mail settings as hardware monitoring)',
    reset: 'Defaults', save: 'Save', close: 'Close', checkNow: 'Check now', saved: 'Saved', checked: (n: number) => `Checked — ${n} new alerts`, notJudged: 'Not checked: alerts are off or there is no license', noneRead: 'No cluster was checked: the sFlow history could not be read from the engine', checkFail: (why: string) => `Could not check${why ? ` (${why})` : ''}`, readOnly: 'Changing them needs the automation manage permission',
    updated: (by: string, at: string) => `last changed by ${by} · ${at}`,
  },
}

export function useAnomalyText() {
  return T[useLocale() === 'en' ? 'en' : 'ko']
}

/** 탐지 결과마다 권고 · 바로 할 일 */
function bytesText(b: number) {
  const u = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  let v = Math.max(0, b), i = 0
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++ }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`
}

export function AnomalyAdviceList({ targetId, targetRef, anomalies, kindLabel, describe, onBlock, canBlock, onAck, ackBusy, onPick, onIsolate, onFirewall, rowsOf }: {
  targetId?: string
  targetRef?: React.Ref<HTMLDivElement>
  anomalies: Anomaly[]
  kindLabel: (a: Anomaly) => string
  describe: (a: Anomaly) => string
  onBlock: (a: Anomaly) => void
  canBlock: (a: Anomaly) => boolean
  onAck: (a: Anomaly) => void
  ackBusy?: boolean
  /** 이 탐지에 걸린 통신 (출발 → 목적지 · 서비스 · 양) */
  rowsOf?: (a: Anomaly) => Array<{ key: string; from: string; to: string; service: string; bytes: number }>
  onPick: (vmid: number) => void
  onIsolate?: () => void
  onFirewall?: () => void
}) {
  const ko = useLocale() !== 'en'
  const L = T[ko ? 'ko' : 'en']
  return (
    <Box data-testid='anomaly-advice' sx={{ border: 1, borderColor: 'divider', borderRadius: 4, bgcolor: 'background.paper', overflow: 'hidden' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', minHeight: 42, gap: 1, flexWrap: 'wrap', px: 2, py: 1.25, borderBottom: 1, borderColor: 'divider' }}>
        <Typography sx={{ fontWeight: 700, fontSize: '0.875rem' }}>{L.title}</Typography>
        <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{L.sub}</Typography>
      </Box>
      {!anomalies.length ? (
        <Typography sx={{ p: 2, fontSize: '0.8rem', color: 'text.secondary' }}>{L.none}</Typography>
      ) : anomalies.map(a => {
        const adv = adviceOf(a, ko)
        const c = VERDICT_COLOR[adv.verdict]
        return (
          <Box key={a.id} ref={a.id === targetId ? targetRef : undefined} tabIndex={-1} data-testid={`advice-${a.id}`} data-verdict={adv.verdict} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '200px minmax(0,1fr)' }, gap: 1.5, px: 2, py: 1.5, borderTop: 1, borderColor: 'divider', '&:first-of-type': { borderTop: 0 }, boxShadow: `inset 3px 0 0 ${c}` }}>
            <Box>
              <Chip size='small' icon={<i className={VERDICT_ICON[adv.verdict]} style={{ color: '#fff' }} />} label={adv.title} sx={{ bgcolor: c, color: '#fff', fontWeight: 700 }} />
              <Typography sx={{ mt: 0.75, fontSize: '0.78rem', fontWeight: 700, color: theme => a.level === 'danger' ? (theme.palette.mode === 'dark' ? '#ff9ca6' : '#ae2334') : 'text.primary' }}>{kindLabel(a)}</Typography>
              <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary', wordBreak: 'break-all' }}>{describe(a)}</Typography>
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Box component='ul' sx={{ m: 0, pl: 2.25, '& li': { fontSize: '0.78rem', mb: 0.25 } }}>
                {adv.reasons.map((r, i) => <li key={i}>{r}</li>)}
              </Box>
              {(() => {
                const rows = rowsOf?.(a) ?? []
                if (!rows.length) return null
                return (
                  <Box data-testid={`advice-rows-${a.id}`} sx={{ mt: 0.75, px: 1.25, py: 0.5, borderRadius: 2, bgcolor: 'action.hover' }}>
                    {rows.slice(0, 4).map(r => (
                      <Box key={r.key} sx={{ display: 'flex', justifyContent: 'space-between', gap: 1.5, py: 0.25 }}>
                        <Typography sx={{ fontSize: 13, minWidth: 0, wordBreak: 'break-word' }}>{r.from} → {r.to} <Box component='span' sx={{ color: 'text.secondary' }}>· {r.service}</Box></Typography>
                        <Typography sx={{ fontSize: 13, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{bytesText(r.bytes)}</Typography>
                      </Box>
                    ))}
                    {rows.length > 4 && <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{ko ? `그 외 ${rows.length - 4}개` : `${rows.length - 4} more`}</Typography>}
                  </Box>
                )
              })()}
              <Box sx={{ display: 'flex', gap: 0.75, mt: 1, flexWrap: 'wrap' }}>
                {adv.action === 'block' && canBlock(a) && <Button size='small' variant={adv.verdict === 'block' ? 'contained' : 'outlined'} color='error' disableElevation onClick={() => onBlock(a)} sx={{ textTransform: 'none', borderRadius: 5, py: 0.5, px: 1.5, fontSize: 13, fontWeight: 600 }}>{L.block}</Button>}
                {adv.action === 'restrict' && (canBlock(a)
                  ? <Button size='small' variant='outlined' color='warning' onClick={() => onBlock(a)} sx={{ textTransform: 'none', borderRadius: 5, py: 0.5, px: 1.5, fontSize: 13, fontWeight: 600 }}>{L.block}</Button>
                  : onFirewall && <Button size='small' variant='outlined' color='warning' onClick={onFirewall} sx={{ textTransform: 'none', borderRadius: 5, py: 0.5, px: 1.5, fontSize: 13, fontWeight: 600 }}>{L.restrict}</Button>)}
                {adv.action === 'restrict' && onFirewall && canBlock(a) && <Button size='small' variant='text' onClick={onFirewall} sx={{ textTransform: 'none', borderRadius: 5, py: 0.5, px: 1.5, fontSize: 13, fontWeight: 600 }}>{L.restrict}</Button>}
                {adv.action === 'isolate' && onIsolate && <Button size='small' variant='outlined' color='error' onClick={onIsolate} sx={{ textTransform: 'none', borderRadius: 5, py: 0.5, px: 1.5, fontSize: 13, fontWeight: 600 }}>{L.isolate}</Button>}
                {adv.action === 'block' && a.kind === 'scan' && onFirewall && <Button size='small' variant='outlined' color='error' onClick={onFirewall} sx={{ textTransform: 'none', borderRadius: 5, py: 0.5, px: 1.5, fontSize: 13, fontWeight: 600 }}>{L.block}</Button>}
                <Button size='small' disabled={ackBusy} onClick={() => onAck(a)} variant='outlined' color='success' startIcon={<i className='ri-checkbox-circle-line' />} sx={{ textTransform: 'none', borderRadius: 5, py: 0.5, px: 1.5, fontSize: 13, fontWeight: 600 }}>{L.ack}</Button>
                {a.vmid && <Button size='small' onClick={() => onPick(a.vmid!)} sx={{ textTransform: 'none', borderRadius: 5, py: 0.5, px: 1.5, fontSize: 13, fontWeight: 600 }}>{L.show}</Button>}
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
  const locale = useLocale()
  const L = T[locale === 'en' ? 'en' : 'ko']
  const hints = useTranslations('networkHints')
  const timeZone = useTimeZone()
  const [th, setTh] = useState<Thresholds>(DEFAULT_THRESHOLDS)
  const [rules, setRules] = useState<Rules>(DEFAULT_RULES)
  const [portIn, setPortIn] = useState({ port: '', name: '' })
  const [exIn, setExIn] = useState('')
  const [inErr, setInErr] = useState<{ port?: string; ex?: string }>({})
  const [al, setAl] = useState<NetSettings['alerts']>({ enabled: true, windowS: 3600, minLevel: 'warn', mail: true })
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open || !settings) return
    setTh(settings.thresholds); setRules(settings.rules ?? DEFAULT_RULES); setAl(settings.alerts); setMsg(null)
    setPortIn({ port: '', name: '' }); setExIn(''); setInErr({})
  }, [open, settings])
  if (!open) return null
  const num = (k: keyof Thresholds, label: string, step = 1, kind?: AnomalyKind) => (
    <TextField size='small' type='number' label={label} value={th[k]} disabled={!canEdit || (kind && !rules.kinds[kind])} inputProps={{ step, min: 0, 'data-testid': `th-${k}` }}
      onChange={e => setTh(v => ({ ...v, [k]: Number(e.target.value) }))} sx={{ flex: '1 1 220px' }} />
  )
  const save = async () => {
    setBusy(true)
    try {
      const r = await fetch('/api/v1/moavi/net-anomaly', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ thresholds: th, rules, alerts: al }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j?.error || String(r.status))
      onSaved(j.data); setMsg({ ok: true, text: L.saved })
    } catch (e: any) {
      setMsg({ ok: false, text: String(e?.message || e) })
    } finally {
      setBusy(false)
    }
  }
  const addPort = () => {
    const port = Number(portIn.port)
    if (!Number.isInteger(port) || port < 1 || port > 65535) return setInErr({ port: L.portBad })
    if (rules.riskyPorts.some(r => r.port === port)) return setInErr({ port: L.portDup })
    setRules(r => ({ ...r, riskyPorts: [...r.riskyPorts, { port, name: portIn.name.trim().slice(0, 40) || String(port) }].sort((a, b) => a.port - b.port) }))
    setPortIn({ port: '', name: '' }); setInErr({})
  }
  const addEx = () => {
    const v = exIn.trim()
    if (!validExclude(v)) return setInErr({ ex: L.exBad })
    if (!rules.exclude.includes(v)) setRules(r => ({ ...r, exclude: [...r.exclude, v] }))
    setExIn(''); setInErr({})
  }
  const checkNow = async () => {
    setBusy(true)
    try {
      const r = await fetch('/api/v1/moavi/net-anomaly', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'check' }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j?.error || String(r.status))
      // null = 판정하지 않음 (알림 꺼짐 · 라이선스 없음): "새 알림 0건"으로 보이면 안 됨
      if (!j.data) setMsg({ ok: false, text: L.notJudged })
      else if (j.data.checked === 0) setMsg({ ok: false, text: L.noneRead })
      else setMsg({ ok: true, text: L.checked(j.data.created ?? 0) })
    } catch (e: any) {
      setMsg({ ok: false, text: L.checkFail(String(e?.message || e)) })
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
        <Box>
          <Typography sx={{ fontWeight: 700, fontSize: '0.85rem' }}>{L.kindsTitle}</Typography>
          <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary', mb: 0.5 }}>{L.kindsLead}</Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2 }}>
            {ANOMALY_KINDS.map(k => (
              <FormControlLabel key={k} label={L.kindName[k]} sx={{ minWidth: 150 }} data-testid={`kind-${k}`}
                control={<Switch size='small' checked={rules.kinds[k]} disabled={!canEdit} onChange={e => setRules(r => ({ ...r, kinds: { ...r.kinds, [k]: e.target.checked } }))} />} />
            ))}
          </Box>
        </Box>
        <Typography sx={{ fontWeight: 700, fontSize: '0.85rem', borderTop: 1, borderColor: 'divider', pt: 1.5 }}>{L.thTitle}</Typography>
        <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>{num('exfilMB', hints('exfil'), 1, 'exfil')}{num('exfilRatio', L.exfilRatio, 0.5, 'exfil')}</Box>
        <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>{num('spikeDangerMB', hints('spikeD'), 1, 'spike')}{num('spikeDangerRatio', L.spikeDR, 0.5, 'spike')}</Box>
        <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>{num('spikeWarnMB', hints('spikeW'), 1, 'spike')}{num('spikeWarnRatio', L.spikeWR, 0.5, 'spike')}</Box>
        <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>{num('dropBaseMB', hints('dropB'), 1, 'drop')}{num('dropRatio', L.dropR, 0.05, 'drop')}</Box>
        <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>{num('scanTargets', L.scanT, 1, 'scan')}{num('scanPorts', L.scanP, 1, 'scan')}</Box>
        <Box sx={{ opacity: rules.kinds.risky ? 1 : 0.55 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
            <Typography sx={{ fontSize: '0.78rem', fontWeight: 600 }}>{L.risky}</Typography>
            <Box sx={{ flex: 1 }} />
            {canEdit && <Button size='small' onClick={() => setRules(r => ({ ...r, riskyPorts: DEFAULT_RULES.riskyPorts }))} sx={{ textTransform: 'none' }}>{L.portsDefault}</Button>}
          </Box>
          <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }} data-testid='risky-ports'>
            {rules.riskyPorts.map(r => (
              <Chip key={r.port} size='small' label={`${r.name} ${r.port}`} sx={{ bgcolor: alpha('#EF9F27', 0.12) }}
                onDelete={canEdit ? () => setRules(x => ({ ...x, riskyPorts: x.riskyPorts.filter(p => p.port !== r.port) })) : undefined} />
            ))}
          </Box>
          {canEdit && (
            <Box sx={{ display: 'flex', gap: 1, mt: 1, alignItems: 'flex-start', flexWrap: 'wrap' }}>
              <TextField size='small' label={L.port} value={portIn.port} onChange={e => setPortIn(v => ({ ...v, port: e.target.value.replace(/\D/g, '') }))} error={!!inErr.port} helperText={inErr.port}
                onKeyDown={e => { if (e.key === 'Enter') addPort() }} inputProps={{ inputMode: 'numeric', 'data-testid': 'port-in' }} sx={{ width: 120 }} />
              <TextField size='small' label={L.portName} value={portIn.name} onChange={e => setPortIn(v => ({ ...v, name: e.target.value }))}
                onKeyDown={e => { if (e.key === 'Enter') addPort() }} sx={{ width: 180 }} />
              <Button variant='outlined' onClick={addPort} data-testid='port-add' sx={{ mt: 0.25 }}>{L.add}</Button>
            </Box>
          )}
          <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary', mt: 0.75 }}>{L.newLinks}</Typography>
        </Box>
        <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 1.5 }}>
          <Typography sx={{ fontWeight: 700, fontSize: '0.85rem' }}>{L.exTitle}</Typography>
          <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary', mb: 0.75 }}>{L.exLead}</Typography>
          <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }} data-testid='exclude-list'>
            {rules.exclude.length === 0 && <Typography sx={{ fontSize: '0.76rem', color: 'text.disabled' }}>{L.exNone}</Typography>}
            {rules.exclude.map(e => (
              <Chip key={e} size='small' variant='outlined' label={e} onDelete={canEdit ? () => setRules(x => ({ ...x, exclude: x.exclude.filter(v => v !== e) })) : undefined} />
            ))}
          </Box>
          {canEdit && (
            <Box sx={{ display: 'flex', gap: 1, mt: 1, alignItems: 'flex-start', flexWrap: 'wrap' }}>
              <TextField size='small' label={L.exField} placeholder={L.exHint} value={exIn} onChange={e => setExIn(e.target.value)} error={!!inErr.ex} helperText={inErr.ex || L.exHint}
                onKeyDown={e => { if (e.key === 'Enter') addEx() }} inputProps={{ 'data-testid': 'ex-in' }} sx={{ width: 280 }} />
              <Button variant='outlined' onClick={addEx} data-testid='ex-add' sx={{ mt: 0.25 }}>{L.add}</Button>
            </Box>
          )}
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
          {settings?.updatedAt && <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{L.updated(settings.updatedBy || '', new Date(settings.updatedAt).toLocaleString(locale, { timeZone, hourCycle: 'h23' }))}</Typography>}
        </Box>
        {msg && <Alert severity={msg.ok ? 'success' : 'error'} onClose={() => setMsg(null)} sx={{ py: 0 }}>{msg.text}</Alert>}
      </DialogContent>
      <DialogActions>
        {canEdit && <Button onClick={() => { setTh(DEFAULT_THRESHOLDS); setRules(r => ({ ...DEFAULT_RULES, exclude: r.exclude })) }} disabled={busy}>{L.reset}</Button>}
        {canEdit && <Button onClick={() => void checkNow()} disabled={busy}>{L.checkNow}</Button>}
        <Box sx={{ flex: 1 }} />
        <Button onClick={onClose}>{L.close}</Button>
        {canEdit && <Button variant='contained' onClick={() => void save()} disabled={busy} data-testid='criteria-save'>{L.save}</Button>}
      </DialogActions>
    </Dialog>
  )
}
