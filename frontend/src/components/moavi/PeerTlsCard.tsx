'use client'

// MOAVI: 설정 > 접속 · 인증서 > 서버 인증서 — 국가용 1.1.3·3.1.3 외부 서버(하이퍼바이저·PBS·BMC 등) 상대 인증
//  자체 서명 인증서는 지문을 고정해 연결하고, 지문이 바뀌면 연결을 거부한 뒤 여기서 승인을 기다림
//  · 만료: 고정한 인증서의 유효기간이 지남 — 연결은 유지하고 다시 확인받음
//  · 확인됨: 관리자가 지문을 확인함 · 확인 필요: 업그레이드 때 자동 고정(예전 검증 끄기 연결) · 승인 대기: 지문이 달라 연결을 거부함
//  · 기관 CA 인증서를 등록하면 그 CA 가 발급한 서버는 지문 없이 연결
//  API: /api/v1/moavi/peer-tls (lib/moavi/peertls/trust.ts)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useState } from 'react'

import { useFormatter, useTranslations } from 'next-intl'
import { ProductLogo } from './ConnectionProduct'
import { useConfirm } from '@/components/common/useConfirm' // MOAVI: 브라우저 확인 창 대신 화면 확인 창 (TTA-26-03298)

import {
  Alert, Box, Button, Card, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  IconButton, Table, TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material'

type Pin = {
  host: string; port: number; label: string | null; connectionId: string | null
  fingerprint: string | null; subject: string | null; issuer: string | null; notAfter: string | null
  source: string | null; confirmedAt: string | null; confirmedBy: string | null
  pendingFingerprint: string | null; pendingSeenAt: string | null
  pending: { subject: string; issuer: string; notAfter: string; selfSigned: boolean } | null
  expired?: boolean
  state: 'pending' | 'expired' | 'auto' | 'confirmed' | 'none'
}
type Ca = { id: string; name: string; fingerprint: string; subject: string | null; notAfter: string | null; createdBy: string | null }

const API = '/api/v1/moavi/peer-tls'

const heading = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.5, minHeight: 62, px: '18px',
  borderBottom: 1, borderColor: 'divider', '& > i': { color: 'primary.main' } }

function Fp({ fp }: { fp: string | null }) {
  if (!fp) return <>-</>
  return (
    <Tooltip title={fp}>
      <Typography component='span' tabIndex={0} variant='caption' sx={{ fontFamily: 'monospace', color: 'primary.main' }}>{fp.slice(0, 23)}…</Typography>
    </Tooltip>
  )
}

export default function PeerTlsCard({ connectionNames }: { connectionNames?: { id: string; type: string }[] | null }) {
  const d = useTranslations('settingsDetail')
  const t = useTranslations()
  const format = useFormatter()
  const date = (value?: string | null) => value && Number.isFinite(Date.parse(value))
    ? format.dateTime(new Date(value), { year: 'numeric', month: '2-digit', day: '2-digit' }) : '—'
  const [pins, setPins] = useState<Pin[] | null>(null)
  const [cas, setCas] = useState<Ca[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [review, setReview] = useState<Pin | null>(null)
  const [caOpen, setCaOpen] = useState(false)
  const [caName, setCaName] = useState('')
  const [caPem, setCaPem] = useState('')
  const { confirm, confirmDialog } = useConfirm()

  const removePin = async (p: Pin) => {
    const name = p.label ? `"${p.label}" (${p.host}:${p.port})` : `"${p.host}:${p.port}"`
    const ok = await confirm({
      title: d('removeTitle'),
      message: d('removeNote', { name: name + (p.fingerprint ? ' (' + p.fingerprint.slice(0, 23) + '…)' : '') }),
      confirmLabel: d('remove'),
    })
    if (ok) await post({ action: 'remove', host: p.host, port: p.port })
  }

  const removeCa = async (c: Ca) => {
    const ok = await confirm({
      title: d('removeCa'),
      message: d('caWarning', { name: '"' + c.name + '"' + (c.subject ? ' (' + c.subject + ')' : '') }),
      confirmLabel: d('remove'),
    })
    if (ok) await post({ action: 'remove_ca', id: c.id })
  }

  const load = useCallback(async () => {
    try {
      const r = await fetch(API)
      const j = await r.json()
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`)
      setPins(j.data.pins)
      setCas(j.data.cas)
    } catch (e: any) {
      setError(String(e?.message ?? e))
    }
  }, [])

  useEffect(() => { load() }, [load])

  const post = async (body: any) => {
    setBusy(true)
    setError(null)
    try {
      const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`)
      await load()
      return true
    } catch (e: any) {
      setError(String(e?.message ?? e))
      return false
    } finally {
      setBusy(false)
    }
  }

  const stateChip = (p: Pin) =>
    p.state === 'pending' ? <Chip size='small' color='error' label={d('pending')} />
      : p.state === 'expired' ? <Chip size='small' color='warning' label={d('renew')} />
      : p.state === 'auto' ? <Chip size='small' color='warning' label={d('auto')} />
        : p.state === 'confirmed' ? <Chip size='small' color='success' variant='outlined' label={p.source === 'cluster' ? (d('cluster')) : (d('confirmed'))} />
          : <Chip size='small' label='-' />

  const toReview = (p: Pin) => p.state === 'pending' || p.state === 'expired' || p.state === 'auto'
  const needAction = (pins ?? []).filter(toReview).length

  return (
    <>
      {confirmDialog}
      <Card variant='outlined' sx={{ overflowX: 'auto', borderRadius: '12px' }}>
        <Box sx={heading}>
          <i className='ri-shield-check-line' />
          <Typography variant='h6' flex={1}>{t('settingsHub.certs')}</Typography>
          {needAction > 0 && <Chip size='small' color='warning' label={t('settingsHub.review', { count: needAction })} />}
          <IconButton aria-label={t('common.refresh')} size='small' onClick={load} disabled={busy}><i className='ri-refresh-line' /></IconButton>
        </Box>
        <Typography variant='body2' color='text.secondary' sx={{ p: '18px' }}>{d('desc')}</Typography>
        {error && <Alert severity='error' sx={{ mb: 1 }} onClose={() => setError(null)}>{error}</Alert>}
        {!pins ? !error && <CircularProgress sx={{ m: 3 }} size={20} /> : pins.length === 0 ? (
          <Typography variant='body2' color='text.secondary' sx={{ p: 3 }}>{d('noPins')}</Typography>
        ) : (
          <Table size='small' sx={{ '& th': { bgcolor: 'action.hover', height: 44 }, '& td': { height: 72 } }}>
            <TableHead>
              <TableRow>
                <TableCell>{d('server')}</TableCell>
                <TableCell>{t('common.status')}</TableCell>
                <TableCell>{d('fingerprint')} (SHA-256)</TableCell>
                <TableCell>{d('expires')}</TableCell>
                <TableCell align='right' />
              </TableRow>
            </TableHead>
            <TableBody>
              {pins.map((p) => (
                <TableRow key={`${p.host}:${p.port}`}>
                  <TableCell>
                    <Typography variant='body2' fontWeight={500}>
                      {p.connectionId && <ProductLogo type={connectionNames?.find(c => c.id === p.connectionId)?.type} />} {p.label || p.host}</Typography>
                    <Typography variant='caption' color='text.secondary'>{p.host}:{p.port}</Typography>
                  </TableCell>
                  <TableCell>{stateChip(p)}</TableCell>
                  <TableCell>
                    <Fp fp={p.fingerprint} />
                    {p.pendingFingerprint && (
                      <Box><Typography variant='caption' color='error.main'>{d('newFp')} </Typography><Fp fp={p.pendingFingerprint} /></Box>
                    )}
                  </TableCell>
                  <TableCell>
                    <Typography component='span' variant='body2' color={p.expired ? 'error.main' : undefined}>{date(p.notAfter)}{p.expired ? ' · ' + d('expired') : ''}</Typography>
                  </TableCell>
                  <TableCell align='right' sx={{ whiteSpace: 'nowrap' }}>
                    {toReview(p) && (
                      <Button size='small' variant='contained' color={p.state === 'pending' ? 'error' : 'warning'} onClick={() => setReview(p)} disabled={busy}>
                        {p.state === 'pending' ? (d('review')) : (d('confirm'))}
                      </Button>
                    )}
                    <Tooltip describeChild title={d('removeHint')}>
                      <span><IconButton size='small' disabled={busy} onClick={() => void removePin(p)} aria-label={d('removePin')}><i className='ri-delete-bin-line' /></IconButton></span>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

      </Card>
      <Card variant='outlined' sx={{ mt: '16px', borderRadius: '12px' }}>
        <Box sx={heading}>
          <i className='ri-file-shield-2-line' />
          <Typography variant='h6' flex={1}>{d('ca')}</Typography>
          <Button size='small' variant='outlined' onClick={() => setCaOpen(true)} startIcon={<i className='ri-add-line' />}>{d('addCa')}</Button>
        </Box>
        <Box sx={{ p: '18px' }}>
          {pins && !cas.length && <Typography variant='body2' color='text.secondary'>{d('noCa')} {d('caInfo')}</Typography>}
            {cas.map((c) => (
              <Box key={c.id} sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <Typography variant='body2'>{c.name}</Typography>
                <Typography variant='caption' color='text.secondary'>{c.subject} · {d('expires')} {date(c.notAfter)}</Typography>
                <Fp fp={c.fingerprint} />
                <IconButton size='small' disabled={busy} onClick={() => void removeCa(c)} aria-label={d('caLabel', { name: c.name })}><i className='ri-delete-bin-line' /></IconButton>
              </Box>
            ))}
        </Box>
      </Card>

      <Dialog open={!!review} onClose={() => setReview(null)} maxWidth='sm' fullWidth>
        {review && (
          <>
            <DialogTitle>{review.state === 'pending' ? (d('approve')) : (d('verify'))}</DialogTitle>
            <DialogContent>
              <Alert severity={review.state === 'pending' ? 'error' : 'warning'} sx={{ mb: 2 }}>
                {d(review.state === 'pending' ? 'changed' : review.state === 'expired' ? 'outdated' : 'pinned')}
              </Alert>
              <Typography variant='body2'><b>{d('server')}</b>: {review.label ? `${review.label} — ` : ''}{review.host}:{review.port}</Typography>
              <Typography variant='body2'><b>{d('subject')}</b>: {review.state === 'pending' ? review.pending?.subject : review.subject}</Typography>
              <Typography variant='body2'><b>{d('issuer')}</b>: {review.state === 'pending' ? review.pending?.issuer : review.issuer}</Typography>
              <Typography variant='body2'><b>{d('expires')}</b>: {date(review.state === 'pending' ? review.pending?.notAfter : review.notAfter)}</Typography>
              {review.state === 'pending' && review.fingerprint && (
                <Typography variant='body2' sx={{ mt: 1 }}><b>{d('oldFp')}</b>: <code style={{ wordBreak: 'break-all' }}>{review.fingerprint}</code></Typography>
              )}
              <Typography variant='body2' sx={{ mt: 1 }}><b>{review.state === 'pending' ? (d('newFp')) : (d('fingerprint'))} (SHA-256)</b>:</Typography>
              <Box component='code' sx={{ display: 'block', wordBreak: 'break-all', p: 1, bgcolor: 'action.hover', borderRadius: 1 }}>
                {review.state === 'pending' ? review.pendingFingerprint : review.fingerprint}
              </Box>
              <Typography variant='caption' color='text.secondary' sx={{ display: 'block', mt: 1 }}>
                {d('path')} · <code>{'openssl x509 -in <cert> -noout -fingerprint -sha256'}</code>
              </Typography>
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setReview(null)}>{t('common.cancel')}</Button>
              <Button variant='contained' color={review.state === 'pending' ? 'error' : 'primary'} disabled={busy} onClick={async () => {
                const ok = await post({
                  action: 'confirm', host: review.host, port: review.port,
                  fingerprint: review.state === 'pending' ? review.pendingFingerprint : review.fingerprint,
                  pending: review.state === 'pending',
                })
                if (ok) setReview(null)
              }}>
                {review.state === 'pending' ? (d('approveAction')) : (d('matches'))}
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>

      <Dialog open={caOpen} onClose={() => setCaOpen(false)} maxWidth='sm' fullWidth>
        <DialogTitle>{d('addCa')}</DialogTitle>
        <DialogContent>
          <Typography variant='body2' color='text.secondary' sx={{ mb: 2 }}>
            {d('caInfo')}
          </Typography>
          <TextField fullWidth size='small' label={t('common.name')} value={caName} onChange={(e) => setCaName(e.target.value)} sx={{ mb: 2 }} />
          <TextField fullWidth multiline minRows={6} label='PEM' placeholder='-----BEGIN CERTIFICATE-----' value={caPem} onChange={(e) => setCaPem(e.target.value)} inputProps={{ style: { fontFamily: 'monospace', fontSize: 12 } }} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCaOpen(false)}>{t('common.cancel')}</Button>
          <Button variant='contained' disabled={busy || !caName.trim() || !caPem.trim()} onClick={async () => {
            if (await post({ action: 'add_ca', name: caName, pem: caPem })) { setCaOpen(false); setCaName(''); setCaPem('') }
          }}>{d('register')}</Button>
        </DialogActions>
      </Dialog>
    </>
  )
}
