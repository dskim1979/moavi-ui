'use client'

// MOAVI 이상 트래픽 '정상으로 표시' 확인 창
//  누르기 전에 무엇을 정상으로 두는지(통신 목록·기간)와, 방화벽 규칙은 바뀌지 않고 알림만 멈춘다는 것을 보여 줌
//  이상 트래픽 탭 · 현황의 이상 탐지 카드가 함께 씀
// moavi/scripts/rebrand-moavi.py 가 frontend/src/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import { useLocale } from 'next-intl'

import { Alert, Box, Button, Dialog, DialogActions, DialogContent, Typography } from '@mui/material'

import { MoaviDialogHead } from '../../MoaviDialogParts'
import { pairKey, serviceNameOf, type Anomaly, type Pair } from './anomalyModel'

export const ACK_DAYS = 7

export type AckRow = { key: string; from: string; to: string; service: string; bytes: number }

function size(b: number) {
  const u = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  let v = Math.max(0, b), i = 0
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++ }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`
}

/** 엔진에 함께 남길 메모 — 정상으로 표시한 목록에서 '무엇을' 보여 줌 (엔진 한도 300자) */
export function ackNote(title: string, text: string, rows: AckRow[], whole?: string): string {
  const head = `${title} — ${text}`
  const body = whole ?? rows.slice(0, 3).map(r => `${r.from} → ${r.to} ${r.service}`).join(', ') + (rows.length > 3 ? ` +${rows.length - 3}` : '')
  return (body ? `${head} · ${body}` : head).slice(0, 300)
}

/** 이 이상에 걸린 통신 — 이름을 알면 VM 이름, 모르면 주소. 양이 큰 것부터 */
export function ackRowsOf(a: Anomaly, pairs: readonly Pair[], names: ReadonlyMap<number, string>): AckRow[] {
  const keys = new Set(a.pairKeys)
  const label = (vmid: number | undefined, ip: string) => (vmid && names.get(vmid) ? `${names.get(vmid)} (${ip})` : ip)
  const seen = new Map<string, AckRow>()
  for (const p of pairs) {
    const k = pairKey(p)
    if (!keys.has(k)) continue
    const row = seen.get(k) ?? { key: k, from: label(p.src_vmid, p.src_ip), to: label(p.dst_vmid, p.dst_ip), service: serviceNameOf(p.dst_port, p.protocol), bytes: 0 }
    row.bytes += p.bytes || 0
    seen.set(k, row)
  }
  return [...seen.values()].sort((x, y) => y.bytes - x.bytes)
}

const T = {
  ko: {
    title: '정상으로 표시',
    sub: (d: number) => `${d}일 동안 이 이상을 다시 알리지 않습니다`,
    what: '정상으로 둘 통신',
    whole: (who: string) => `${who} 의 전체 트래픽 양 (연결 하나가 아니라 VM 단위 판단)`,
    none: '지금 표본에서 이 이상의 통신을 찾지 못했습니다. 아래 설명만으로 판단하세요.',
    cols: ['출발', '목적지', '서비스', '양'],
    more: (n: number) => `그 외 ${n}개`,
    until: (s: string) => `${s} 까지 알리지 않음 · 기간이 지나면 다시 판정`,
    rule: '방화벽·마이크로세그멘테이션 규칙은 바뀌지 않습니다. 통신을 새로 허용하거나 막지 않고, 이 이상 알림만 멈춥니다.',
    newer: '이 목록에 없는 새 통신이 생기면 다시 알립니다. 표시는 감사 기록에 남고 언제든 되돌릴 수 있습니다.',
    cancel: '취소', ok: (d: number) => `정상으로 표시 (${d}일)`, fail: (w: string) => `정상으로 표시하지 못했습니다${w ? ` (${w})` : ''}`,
  },
  en: {
    title: 'Mark as normal',
    sub: (d: number) => `Do not alert on this anomaly for ${d} days`,
    what: 'Traffic to treat as normal',
    whole: (who: string) => `Total traffic of ${who} (judged per VM, not per connection)`,
    none: 'None of its traffic is in the current sample. Decide from the description below.',
    cols: ['From', 'To', 'Service', 'Volume'],
    more: (n: number) => `${n} more`,
    until: (s: string) => `No alerts until ${s} · judged again after that`,
    rule: 'Firewall and micro-segmentation rules do not change. Nothing is newly allowed or blocked; only this alert stops.',
    newer: 'New traffic not in this list is alerted again. The mark is audited and can be undone at any time.',
    cancel: 'Cancel', ok: (d: number) => `Mark as normal (${d} days)`, fail: (w: string) => `Could not mark as normal${w ? ` (${w})` : ''}`,
  },
}

export function AnomalyAckDialog({ anomaly, title, text, rows, connectionId, onClose, onDone }: {
  anomaly: Anomaly | null
  /** 종류 이름 (예: 새 연결) */
  title: string
  /** 한 줄 설명 */
  text: string
  rows: AckRow[]
  connectionId: string
  onClose: () => void
  onDone: () => void | Promise<void>
}) {
  const locale = useLocale()
  const L = T[locale === 'en' ? 'en' : 'ko']
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!anomaly) return null
  const until = new Date(Date.now() + ACK_DAYS * 86_400_000).toLocaleDateString(locale, { month: 'long', day: 'numeric', weekday: 'short' })
  const shown = rows.slice(0, 8)
  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      const r = await fetch('/api/v1/moavi/sflow-acks', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: anomaly.id, connection_id: connectionId || '', days: ACK_DAYS, note: ackNote(title, text, rows, anomaly.pairKeys.length ? undefined : L.whole(anomaly.who)) }) })
      if (!r.ok) {
        const j = await r.json().catch(() => null)
        setError(L.fail(String(j?.error || j?.message || r.status)))
        return
      }
      await onDone()
      onClose()
    } catch {
      setError(L.fail(''))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth='sm' fullWidth>
      <MoaviDialogHead icon='ri-checkbox-circle-line' title={L.title} subtitle={L.sub(ACK_DAYS)} />
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box>
          <Typography sx={{ fontWeight: 700, fontSize: 15 }}>{title}</Typography>
          <Typography sx={{ fontSize: 14 }}>{text}</Typography>
        </Box>
        <Box>
          <Typography sx={{ fontWeight: 700, fontSize: 14, mb: 0.5 }}>{L.what}</Typography>
          {anomaly.pairKeys.length === 0 ? (
            <Typography sx={{ fontSize: 14 }}>{L.whole(anomaly.who)}</Typography>
          ) : shown.length === 0 ? (
            <Typography sx={{ fontSize: 14, color: 'text.secondary' }}>{L.none}</Typography>
          ) : (
            <Box component='table' data-testid='ack-rows' sx={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, '& th, & td': { textAlign: 'left', py: 0.6, px: 0.75, borderBottom: 1, borderColor: 'divider' }, '& th': { color: 'text.secondary', fontWeight: 600 }, '& td:last-of-type, & th:last-of-type': { textAlign: 'right', whiteSpace: 'nowrap' } }}>
              <thead><tr>{L.cols.map(c => <th key={c}>{c}</th>)}</tr></thead>
              <tbody>
                {shown.map(r => (
                  <tr key={r.key}><td>{r.from}</td><td>{r.to}</td><td>{r.service}</td><td>{size(r.bytes)}</td></tr>
                ))}
              </tbody>
            </Box>
          )}
          {rows.length > shown.length && <Typography sx={{ fontSize: 13, color: 'text.secondary', mt: 0.5 }}>{L.more(rows.length - shown.length)}</Typography>}
        </Box>
        <Alert severity='info' icon={<i className='ri-shield-check-line' />} sx={{ fontSize: 13 }}>
          <b>{L.rule}</b>
          <Box component='span' sx={{ display: 'block', mt: 0.5 }}>{L.until(until)}. {L.newer}</Box>
        </Alert>
        {error && <Alert severity='error'>{error}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{L.cancel}</Button>
        <Button variant='contained' color='success' disabled={busy} onClick={() => void submit()} data-testid='ack-confirm'>{L.ok(ACK_DAYS)}</Button>
      </DialogActions>
    </Dialog>
  )
}

const LT = {
  ko: {
    title: '정상으로 표시한 이상', note: '기간이 지나면 다시 판정합니다. 방화벽 규칙은 바뀌지 않았습니다.',
    cols: ['종류', '정상으로 둔 내용', '표시한 사람', '알리지 않는 기한', ''], undo: '되돌리기', unknown: '(내용 기록 없음 — 이전 판에서 표시)',
  },
  en: {
    title: 'Anomalies marked as normal', note: 'Judged again after the period. No firewall rule was changed.',
    cols: ['Kind', 'What was marked normal', 'By', 'Silenced until', ''], undo: 'Undo', unknown: '(no detail — marked by an older version)',
  },
}

/** 정상으로 표시한 목록 — 무엇을(메모) · 누가 · 언제까지 · 되돌리기 */
export function AckedList({ rows, kindName, onUndo, busy }: {
  rows: Array<{ id: string; note?: string; acked_by: string; acked_at: string; expires_at: string }>
  kindName: (id: string) => string
  onUndo: (id: string) => void
  busy?: boolean
}) {
  const locale = useLocale()
  const L = LT[locale === 'en' ? 'en' : 'ko']
  if (!rows.length) return null
  const day = (s: string) => new Date(s).toLocaleDateString(locale, { month: 'short', day: 'numeric' })
  return (
    <Box data-testid='acked-list' sx={{ border: 1, borderColor: 'divider', borderRadius: 4, bgcolor: 'background.paper', overflow: 'hidden' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', px: 2, py: 1.25, borderBottom: 1, borderColor: 'divider' }}>
        <Typography sx={{ fontWeight: 700, fontSize: '0.875rem' }}>{L.title} {rows.length}</Typography>
        <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>{L.note}</Typography>
      </Box>
      <Box component='table' sx={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, '& th, & td': { textAlign: 'left', py: 0.75, px: 2, borderBottom: 1, borderColor: 'divider', verticalAlign: 'top' }, '& th': { color: 'text.secondary', fontWeight: 600 }, '& tr:last-of-type td': { borderBottom: 0 } }}>
        <thead><tr>{L.cols.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.id}>
              <td style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>{kindName(r.id)}</td>
              <td style={{ wordBreak: 'break-word' }}>{r.note || <Box component='span' sx={{ color: 'text.secondary' }}>{L.unknown} {r.id}</Box>}</td>
              <td style={{ whiteSpace: 'nowrap' }}>{r.acked_by || '—'}<Box component='span' sx={{ display: 'block', color: 'text.secondary' }}>{day(r.acked_at)}</Box></td>
              <td style={{ whiteSpace: 'nowrap' }}>{day(r.expires_at)}</td>
              <td style={{ textAlign: 'right' }}><Button size='small' variant='outlined' disabled={busy} onClick={() => onUndo(r.id)} sx={{ textTransform: 'none' }}>{L.undo}</Button></td>
            </tr>
          ))}
        </tbody>
      </Box>
    </Box>
  )
}

const ST = {
  ko: { what: '어느 통신', why: '판단 이유', whole: (who: string) => `${who} 의 전체 트래픽 양 (VM 단위)`, none: '지금 표본에 이 통신이 없습니다', more: (n: number) => `그 외 ${n}개`, ack: '정상으로 표시', detail: '상세 보기' },
  en: { what: 'Which traffic', why: 'Why', whole: (who: string) => `Total traffic of ${who} (per VM)`, none: 'Not in the current sample', more: (n: number) => `${n} more`, ack: 'Mark as normal', detail: 'Details' },
}

/** 이상 하나의 요약 — 현황 카드를 누르면 펼쳐짐 */
export function AnomalySummary({ anomaly, rows, reasons, canWrite, onAck, onDetail }: {
  anomaly: Anomaly
  rows: AckRow[]
  reasons: string[]
  canWrite: boolean
  onAck: () => void
  onDetail: () => void
}) {
  const locale = useLocale()
  const L = ST[locale === 'en' ? 'en' : 'ko']
  const shown = rows.slice(0, 4)
  return (
    <Box data-testid={'anomaly-summary-' + anomaly.id} sx={{ mt: 1, pt: 1, borderTop: 1, borderColor: 'divider', display: 'flex', flexDirection: 'column', gap: 1, fontSize: 13 }}>
      <Box>
        <Typography sx={{ fontSize: 12, fontWeight: 700, color: 'text.secondary', mb: 0.25 }}>{L.what}</Typography>
        {anomaly.pairKeys.length === 0 ? <Typography sx={{ fontSize: 13 }}>{L.whole(anomaly.who)}</Typography>
          : shown.length === 0 ? <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>{L.none}</Typography>
          : shown.map(r => (
            <Box key={r.key} sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, py: 0.25 }}>
              <Typography sx={{ fontSize: 13, minWidth: 0, wordBreak: 'break-word' }}>{r.from} → {r.to} <Box component='span' sx={{ color: 'text.secondary' }}>· {r.service}</Box></Typography>
              <Typography sx={{ fontSize: 13, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{size(r.bytes)}</Typography>
            </Box>
          ))}
        {rows.length > shown.length && <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{L.more(rows.length - shown.length)}</Typography>}
      </Box>
      {reasons.length > 0 && (
        <Box>
          <Typography sx={{ fontSize: 12, fontWeight: 700, color: 'text.secondary', mb: 0.25 }}>{L.why}</Typography>
          <Box component='ul' sx={{ m: 0, pl: 2.25, '& li': { fontSize: 13, mb: 0.25 } }}>{reasons.map((r, i) => <li key={i}>{r}</li>)}</Box>
        </Box>
      )}
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        <Button size='small' variant='outlined' color='success' disabled={!canWrite} startIcon={<i className='ri-checkbox-circle-line' />} onClick={onAck} sx={{ textTransform: 'none', borderRadius: 5, py: 0.5, px: 1.5, fontSize: 13, fontWeight: 600 }}>{L.ack}</Button>
        <Button size='small' onClick={onDetail} sx={{ textTransform: 'none', fontSize: 13 }}>{L.detail}</Button>
      </Box>
    </Box>
  )
}
