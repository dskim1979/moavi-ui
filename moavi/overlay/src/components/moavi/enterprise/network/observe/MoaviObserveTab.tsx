'use client'

// MOAVI 통신 기록 › 관찰 — "막기 전에 며칠 지켜보고, 관리자가 판단해서 막는다"를 한 화면에서
//  ① 단계 막대(영역 구성 → 관찰 → 검토 → 적용 → 운영·이상 대응)와 다음 할 일 하나
//  ② 관찰 중인 영역(들어오기·나가기 며칠째) — 적용으로 전환 / 관찰 끝내기
//  ③ 관찰 중인 규칙(엔진이 지원할 때) — 며칠째·목표·적용하면 막힐 횟수, 정지↔재개 · 끝내기 · 적용 전환 · 관찰로 되돌리기
//  ④ 관찰 기록(적용하면 막힐 통신만) — 허용 흐름 만들기·무시는 기존 표 그대로
//  어떤 변경도 바로 반영하지 않는다: 초안에 담고 적용 창에서 미리 보고 확인해야 반영된다. 기간이 지나도 자동으로 막지 않는다.
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/observe/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, useState } from 'react'

import { useTranslations } from 'next-intl'
import useSWR from 'swr'

import {
  Alert, Box, Button, ButtonBase, Chip, CircularProgress, Collapse, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, Radio, RadioGroup, Skeleton, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography,
} from '@mui/material'

import { microsegApi, microsegBaseUrl } from '@/lib/microseg/api'
import type { MicrosegSuggestion, MicrosegZone, RuleObservation, RuleObservationOp } from '@/lib/microseg/types'
import ObservationPanel from '@/app/(dashboard)/automation/network/components/microseg/ObservationPanel'
import MicrosegErrorAlert from '@/app/(dashboard)/automation/network/components/microseg/MicrosegErrorAlert'
import { MicrosegActionsSlot, WriteTip, useMicrosegWrite } from '@/app/(dashboard)/automation/network/components/microseg/microsegAccess'
import type { MicrosegSubTabProps } from '@/app/(dashboard)/automation/network/components/microseg/microsegTabTypes'
import { ZoneStateConfirm, useEgressChange } from '@/app/(dashboard)/automation/network/components/microseg/ZonePanelActions'
import { useZoneEdits } from '@/app/(dashboard)/automation/network/components/microseg/useZoneEdits'

import { activeRules, observedZones, rulePath, rulesActions, stageOf, type Stage } from './ruleObserve'
import { useRuleObservations } from './useRuleObservations'

const STAGES: Stage[] = ['zones', 'observe', 'review', 'enforce', 'operate']
const fmtDay = (iso: string | null | undefined) => {
  const t = iso ? new Date(iso) : null
  return t && Number.isFinite(t.getTime()) ? `${t.getFullYear()}.${String(t.getMonth() + 1).padStart(2, '0')}.${String(t.getDate()).padStart(2, '0')}` : '—'
}

export default function MoaviObserveTab(props: MicrosegSubTabProps) {
  const { connectionId, policy, reloadPolicy, onOpenPlan, goToSubTab } = props
  const t = useTranslations('networkObserve')
  const { canWrite } = useMicrosegWrite()
  const edits = useZoneEdits(props)
  const egress = useEgressChange(edits)
  const summary = useRuleObservations(connectionId, policy.version)
  const supported = summary.rules !== null && !summary.error
  const rules = summary.rules?.rules ?? []
  const zones = observedZones(policy)
  const stage = stageOf(policy, summary.rules ? rules : null)
  const active = activeRules(rules)
  const zoneById = useMemo(() => new Map(policy.zones.map(z => [z.id, z])), [policy.zones])
  const zoneName = (id: string) => zoneById.get(id)?.name
  const [zoneAsk, setZoneAsk] = useState<{ zone: MicrosegZone; state: 'enforce' | 'disabled' } | null>(null)
  const [ruleAsk, setRuleAsk] = useState<{ rule: RuleObservation; op: RuleObservationOp } | null>(null)
  const [records, setRecords] = useState<RuleObservation | null>(null)
  const [help, setHelp] = useState(false)

  const go = (s: Stage) => {
    if (s === 'zones' || s === 'enforce') goToSubTab('policy')
    else if (s === 'operate') goToSubTab('drifts')
    else document.getElementById(s === 'review' ? 'moavi-observe-rules' : 'moavi-observe-zones')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const next = stage.next
  const nextText = next.kind === 'reviewRules' ? t('next.reviewRules', { n: next.n }) : t(`next.${next.kind}`)
  const nextGo = () => {
    if (next.kind === 'createZone' || next.kind === 'startObserve') goToSubTab('policy')
    else if (next.kind === 'applyPending') onOpenPlan()
    else if (next.kind === 'operate') goToSubTab('drifts')
    else go(next.kind === 'reviewRules' ? 'review' : 'observe')
  }

  return (
    <Box data-testid='moavi-observe-tab' sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
      {/* ① 단계 막대 */}
      <Box component='nav' aria-label={t('stage.label')} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap', p: 1, border: 1, borderColor: 'divider', borderRadius: 2, bgcolor: 'background.paper' }}>
        {STAGES.map((s, i) => (
          <Box key={s} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            {i > 0 && <i className='ri-arrow-right-s-line' aria-hidden style={{ opacity: 0.45 }} />}
            <ButtonBase
              onClick={() => go(s)}
              aria-current={stage.current === s ? 'step' : undefined}
              data-testid={`moavi-stage-${s}`}
              sx={{ px: 1.25, py: 0.6, borderRadius: 1.5, gap: 0.75, fontSize: 13, fontWeight: stage.current === s ? 700 : 500, color: stage.current === s ? 'primary.main' : 'text.secondary', bgcolor: stage.current === s ? 'action.selected' : 'transparent' }}
            >
              <Box component='span' sx={{ width: 20, height: 20, borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: 11, border: 1, borderColor: 'currentColor' }}>{i + 1}</Box>
              {t(`stage.${s}`)}
              {s !== 'zones' && s !== 'operate' && <b>{stage.counts[s]}</b>}
            </ButtonBase>
          </Box>
        ))}
        <Box sx={{ flex: 1 }} />
        <Typography variant='body2' color='text.secondary' sx={{ mr: 0.5 }}>{t('next.label')}</Typography>
        <Button size='small' endIcon={<i className='ri-arrow-right-line' />} onClick={nextGo} data-testid='moavi-next-action'>{nextText}</Button>
      </Box>

      {/* 관찰은 어떻게 동작하나요 */}
      <Box>
        <Button size='small' color='inherit' startIcon={<i className='ri-question-line' />} onClick={() => setHelp(h => !h)} aria-expanded={help}>{t('help.title')}</Button>
        <Collapse in={help}>
          <Alert severity='info' icon={false} sx={{ mt: 0.5 }}>
            {(['1', '2', '3', '4'] as const).map(k => <Typography key={k} variant='body2'>{t(`help.${k}`)}</Typography>)}
          </Alert>
        </Collapse>
      </Box>

      {/* ② 관찰 중인 영역 */}
      <Section id='moavi-observe-zones' title={t('zones.title')} count={zones.length} note={t('zones.note')}>
        {zones.length === 0 ? (
          <Empty text={t('zones.empty')} action={<Button size='small' onClick={() => goToSubTab('policy')}>{t('zones.goPolicy')}</Button>} />
        ) : (
          <Table size='small' aria-label={t('zones.title')}>
            <TableHead><TableRow>
              <TableCell>{t('col.zone')}</TableCell><TableCell>{t('col.in')}</TableCell><TableCell>{t('col.out')}</TableCell><TableCell align='right'>{t('col.actions')}</TableCell>
            </TableRow></TableHead>
            <TableBody>
              {zones.map(z => {
                const zone = zoneById.get(z.id)!
                return (
                  <TableRow key={z.id} data-testid={`moavi-observe-zone-${z.id}`}>
                    <TableCell sx={{ fontWeight: 700 }}>{z.name}</TableCell>
                    <TableCell>{z.inSince ? <DayCell day={z.inDay} since={z.inSince} t={t} /> : <Typography variant='body2' color='text.secondary'>{t(`zoneState.${zone.state}`)}</Typography>}</TableCell>
                    <TableCell>{z.outSince ? <DayCell day={z.outDay} since={z.outSince} t={t} /> : <Typography variant='body2' color='text.secondary'>{t(`egressState.${zone.egress_state ?? 'off'}`)}</Typography>}</TableCell>
                    <TableCell align='right' sx={{ whiteSpace: 'nowrap' }}>
                      <Button size='small' onClick={() => document.getElementById('moavi-observe-records')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{t('zones.records')}</Button>
                      {zone.state === 'observe' && <WriteTip><Button size='small' variant='outlined' disabled={!canWrite} onClick={() => setZoneAsk({ zone, state: 'enforce' })}>{t('zones.enforceIn')}</Button></WriteTip>}
                      {z.outSince && <WriteTip><Button size='small' variant='outlined' disabled={!canWrite} sx={{ ml: 0.5 }} onClick={() => egress.ask(zone, 'block')}>{t('zones.enforceOut')}</Button></WriteTip>}
                      {zone.state === 'observe' && <WriteTip><Button size='small' color='inherit' disabled={!canWrite} sx={{ ml: 0.5 }} onClick={() => setZoneAsk({ zone, state: 'disabled' })}>{t('zones.end')}</Button></WriteTip>}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </Section>

      {/* ③ 관찰 중인 규칙 — 엔진이 지원할 때만 */}
      {summary.error ? <MicrosegErrorAlert error={summary.error} onRetry={() => void summary.reload()} /> : supported && (
        <Section id='moavi-observe-rules' title={t('rules.title')} count={active.length} note={t('rules.note')}>
          {summary.loading && summary.rules === undefined ? <Skeleton height={64} /> : rules.length === 0 ? (
            <Empty text={t('rules.empty')} />
          ) : (
            <Table size='small' aria-label={t('rules.title')}>
              <TableHead><TableRow>
                <TableCell>{t('col.path')}</TableCell><TableCell>{t('col.kind')}</TableCell><TableCell>{t('col.state')}</TableCell><TableCell>{t('col.goal')}</TableCell>
                <TableCell align='right'>{t('col.wouldBlock')}</TableCell><TableCell align='right'>{t('col.actions')}</TableCell>
              </TableRow></TableHead>
              <TableBody>
                {rules.map(r => {
                  const p = rulePath(r, zoneName, t('any'))
                  return (
                    <TableRow key={r.rule_id} data-testid={`moavi-observe-rule-${r.rule_id}`}>
                      <TableCell sx={{ fontWeight: 600 }}>{p.from} → {p.to} <Typography component='span' variant='body2' color='text.secondary'>{p.service}</Typography></TableCell>
                      <TableCell><Chip size='small' variant='outlined' label={t(`action.${r.observe_action ?? 'allow'}`)} color={r.observe_action === 'block' ? 'error' : 'success'} /></TableCell>
                      <TableCell>
                        <Typography variant='body2' sx={{ fontWeight: 600 }}>{t(`ruleState.${r.state}`)}{r.day != null && (r.state === 'observe' || r.state === 'paused') ? ` · ${t('dayN', { n: r.day })}` : ''}</Typography>
                        <Typography variant='caption' color='text.secondary'>{t('since', { d: fmtDay(r.observe_since) })}</Typography>
                      </TableCell>
                      <TableCell>
                        {r.target_passed
                          ? <Chip size='small' color='warning' icon={<i className='ri-time-line' />} label={t('goal.passed', { n: r.observe_target_days ?? 0 })} />
                          : <Typography variant='body2'>{r.observe_target_days ? t('goal.days', { n: r.observe_target_days }) : t('goal.none')}</Typography>}
                        <Typography variant='caption' color='text.secondary' sx={{ display: 'block' }}>{t('goal.noAuto')}</Typography>
                      </TableCell>
                      <TableCell align='right'>
                        <Button size='small' onClick={() => setRecords(r)} sx={{ fontWeight: 700 }}>{r.would_block.toLocaleString()}</Button>
                      </TableCell>
                      <TableCell align='right' sx={{ whiteSpace: 'nowrap' }}>
                        {rulesActions(r).map(op => (
                          <WriteTip key={op}>
                            <Button size='small' sx={{ ml: 0.5 }} variant={op === 'enforce' ? 'outlined' : 'text'} color={op === 'enforce' ? 'primary' : 'inherit'} disabled={!canWrite} onClick={() => setRuleAsk({ rule: r, op })}>
                              {t(`op.${op}`)}
                            </Button>
                          </WriteTip>
                        ))}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </Section>
      )}

      {/* ④ 관찰 기록 — 적용하면 막힐 통신만(실제로 막힌 통신은 '막힌 통신' 탭) */}
      <Section id='moavi-observe-records' title={t('records.title')} note={t('records.note')}>
        {/* 거르기는 위 탭 줄이 아니라 이 기록 칸 안에 */}
        <MicrosegActionsSlot.Provider value={null}>
          <ObservationPanel {...props} moaviView={false} lockKind='would_block' />
        </MicrosegActionsSlot.Provider>
      </Section>

      {zoneAsk && <ZoneStateConfirm zone={zoneAsk.zone} state={zoneAsk.state} edits={edits} onClose={() => setZoneAsk(null)} />}
      {egress.dialog}
      {ruleAsk && (
        <RuleActionDialog
          connectionId={connectionId}
          version={policy.version}
          rule={ruleAsk.rule}
          op={ruleAsk.op}
          path={rulePath(ruleAsk.rule, zoneName, t('any'))}
          onClose={() => setRuleAsk(null)}
          onStaged={async () => {
            setRuleAsk(null)
            await reloadPolicy()
            await summary.reload()
            onOpenPlan()
          }}
        />
      )}
      {records && <RuleRecordsDialog connectionId={connectionId} rule={records} path={rulePath(records, zoneName, t('any'))} onClose={() => setRecords(null)} />}
    </Box>
  )
}

function Section({ id, title, count, note, children }: { id: string; title: string; count?: number; note?: string; children: React.ReactNode }) {
  return (
    <Box id={id} component='section' aria-label={title} sx={{ border: 1, borderColor: 'divider', borderRadius: 2, bgcolor: 'background.paper', p: 1.5, scrollMarginTop: 80 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1, flexWrap: 'wrap' }}>
        <Typography component='h3' sx={{ fontSize: 15, fontWeight: 700, color: 'text.primary' }}>{title}</Typography>
        {count != null && <Chip size='small' label={count} />}
        {note && <Typography variant='body2' color='text.secondary'>{note}</Typography>}
      </Box>
      {children}
    </Box>
  )
}

function Empty({ text, action }: { text: string; action?: React.ReactNode }) {
  return (
    <Box sx={{ py: 2, display: 'flex', alignItems: 'center', gap: 1, color: 'text.secondary' }}>
      <i className='ri-eye-off-line' aria-hidden />
      <Typography variant='body2'>{text}</Typography>
      {action}
    </Box>
  )
}

function DayCell({ day, since, t }: { day: number | null; since: string; t: ReturnType<typeof useTranslations> }) {
  return (
    <Box>
      <Typography variant='body2' sx={{ fontWeight: 600 }}>{day != null ? t('dayN', { n: day }) : t('observing')}</Typography>
      <Typography variant='caption' color='text.secondary'>{t('since', { d: fmtDay(since) })}</Typography>
    </Box>
  )
}

/** 규칙 하나의 관찰 동작 — 무엇이 바뀌는지 말하고, 시작·되돌리기는 목표 기간(선택)을 받는다. 초안만 바꾸고 적용 창을 연다. */
function RuleActionDialog({ connectionId, version, rule, op, path, onClose, onStaged }: {
  connectionId: string; version: number; rule: RuleObservation; op: RuleObservationOp
  path: { from: string; to: string; service: string }; onClose: () => void; onStaged: () => void | Promise<void>
}) {
  const t = useTranslations('networkObserve')
  const [days, setDays] = useState<string>(rule.observe_target_days ? String(rule.observe_target_days) : '')
  const [withGoal, setWithGoal] = useState(!!rule.observe_target_days)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const goal = op === 'start' || op === 'revert'
  const n = Number(days)
  const daysOk = !withGoal || (Number.isSafeInteger(n) && n > 0 && n <= 365)
  const kind = rule.observe_action ?? 'allow'
  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await microsegApi(connectionId).changeRuleObservation(rule.rule_id, {
        version, observation: op, ...(goal ? { observe_target_days: withGoal ? n : null } : {}),
      })
      await onStaged()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onClose={onClose} maxWidth='sm' fullWidth aria-labelledby='moavi-rule-op-title'>
      <DialogTitle id='moavi-rule-op-title'>{t(`op.${op}`)} · {path.from} → {path.to} {path.service}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {!!error && <MicrosegErrorAlert error={error} />}
        <Alert severity={op === 'enforce' && kind === 'block' ? 'warning' : 'info'}>
          <Typography variant='body2'>{t(`opHint.${op}.${kind}` as 'opHint.start.allow')}</Typography>
        </Alert>
        {goal && (
          <RadioGroup value={withGoal ? 'goal' : 'none'} onChange={e => setWithGoal(e.target.value === 'goal')}>
            <FormControlLabel value='none' control={<Radio size='small' />} label={t('goal.pickNone')} />
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <FormControlLabel value='goal' control={<Radio size='small' />} label={t('goal.pick')} sx={{ mr: 0 }} />
              <TextField size='small' type='number' value={days} disabled={!withGoal} onChange={e => setDays(e.target.value)} inputProps={{ min: 1, max: 365, 'aria-label': t('goal.pick') }} sx={{ width: 90 }} error={withGoal && !daysOk} />
              <Typography variant='body2'>{t('goal.unit')}</Typography>
            </Box>
            <Typography variant='caption' color='text.secondary'>{t('goal.noAuto')}</Typography>
          </RadioGroup>
        )}
        <Typography variant='body2' color='text.secondary'>{t('opHint.draft')}</Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('cancel')}</Button>
        <Button variant='contained' color={op === 'enforce' && kind === 'block' ? 'warning' : 'primary'} disabled={busy || !daysOk} onClick={submit} startIcon={busy ? <CircularProgress size={14} /> : undefined}>
          {t('toPlan')}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

/** 규칙 하나에 귀속된 '적용하면 막힐' 기록 — 영역 기록과 겹치지 않는 규칙 몫 */
function RuleRecordsDialog({ connectionId, rule, path, onClose }: { connectionId: string; rule: RuleObservation; path: { from: string; to: string; service: string }; onClose: () => void }) {
  const t = useTranslations('networkObserve')
  const api = useMemo(() => microsegApi(connectionId), [connectionId])
  const { data, error, isLoading } = useSWR([`${microsegBaseUrl(connectionId)}/suggestions`, 'rule', rule.rule_id], () => api.listSuggestions({ rule_id: rule.rule_id, kind: 'would_block', limit: 50 }))
  const rows: MicrosegSuggestion[] = data?.suggestions ?? []
  return (
    <Dialog open onClose={onClose} maxWidth='md' fullWidth aria-labelledby='moavi-rule-records-title'>
      <DialogTitle id='moavi-rule-records-title'>{t('records.ruleTitle')} · {path.from} → {path.to} {path.service}</DialogTitle>
      <DialogContent>
        {error ? <MicrosegErrorAlert error={error} /> : isLoading ? <Skeleton height={80} /> : rows.length === 0 ? <Empty text={t('records.ruleEmpty')} /> : (
          <>
            <Typography variant='body2' color='text.secondary' sx={{ mb: 1 }}>
              {data?.total != null && data.total > rows.length ? t('records.shown', { n: rows.length, total: data.total }) : t('records.count', { n: rows.length })}
            </Typography>
            <Table size='small'>
              <TableHead><TableRow>
                <TableCell>{t('col.from')}</TableCell><TableCell>{t('col.to')}</TableCell><TableCell>{t('col.service')}</TableCell><TableCell align='right'>{t('col.hits')}</TableCell><TableCell>{t('col.last')}</TableCell>
              </TableRow></TableHead>
              <TableBody>
                {rows.map(s => (
                  <TableRow key={s.id}>
                    <TableCell>{s.src_ip}</TableCell><TableCell>{s.dst_ip}</TableCell>
                    <TableCell>{s.proto.toUpperCase()} {s.dport}</TableCell>
                    <TableCell align='right'>{s.hits.toLocaleString()}</TableCell>
                    <TableCell>{new Date(s.last_seen).toLocaleString()}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}
      </DialogContent>
      <DialogActions><Button onClick={onClose}>{t('close')}</Button></DialogActions>
    </Dialog>
  )
}
