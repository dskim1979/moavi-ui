'use client'

// MOAVI: 설정 > 접속 · 인증서 > 서버 인증서 — 국가용 1.1.3·3.1.3 외부 서버(하이퍼바이저·PBS·BMC 등) 상대 인증
//  자체 서명 인증서는 지문을 고정해 연결하고, 지문이 바뀌면 연결을 거부한 뒤 여기서 승인을 기다림
//  · 만료: 고정한 인증서의 유효기간이 지남 — 연결은 유지하고 다시 확인받음
//  · 확인됨: 관리자가 지문을 확인함 · 확인 필요: 업그레이드 때 자동 고정(예전 검증 끄기 연결) · 승인 대기: 지문이 달라 연결을 거부함
//  · 기관 CA 인증서를 등록하면 그 CA 가 발급한 서버는 지문 없이 연결
//  API: /api/v1/moavi/peer-tls (lib/moavi/peertls/trust.ts)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useState } from 'react'

import { useConfirm } from '@/components/common/useConfirm' // MOAVI: 브라우저 확인 창 대신 화면 확인 창 (TTA-26-03298)

import {
  Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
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

function date(s: string | null | undefined, en: boolean) {
  return s ? new Date(s).toLocaleDateString(en ? 'en-US' : 'ko-KR', { timeZone: 'Asia/Seoul' }) : '-'
}

function Fp({ fp }: { fp: string | null }) {
  if (!fp) return <>-</>
  return (
    <Tooltip title={fp}>
      <Typography component='span' variant='caption' sx={{ fontFamily: 'monospace' }}>{fp.slice(0, 23)}…</Typography>
    </Tooltip>
  )
}

export default function PeerTlsCard({ en }: { en: boolean }) {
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
      title: en ? 'Remove the pinned certificate' : '고정 인증서 지우기',
      message: en
        ? `Remove the pinned certificate of ${name}${p.fingerprint ? ` (fingerprint ${p.fingerprint.slice(0, 23)}…)` : ''}? Connections are refused until it is confirmed again.`
        : `${name} 의 고정 인증서${p.fingerprint ? `(지문 ${p.fingerprint.slice(0, 23)}…)` : ''}를 지울까요? 다시 확인할 때까지 연결이 거부됩니다.`,
      confirmLabel: en ? 'Remove' : '지우기',
    })
    if (ok) await post({ action: 'remove', host: p.host, port: p.port })
  }

  const removeCa = async (c: Ca) => {
    const ok = await confirm({
      title: en ? 'Remove the CA certificate' : 'CA 인증서 지우기',
      message: en
        ? `Remove the CA certificate "${c.name}"${c.subject ? ` (${c.subject})` : ''}? Servers verified only by this CA are refused.`
        : `CA 인증서 "${c.name}"${c.subject ? `(${c.subject})` : ''}을(를) 지울까요? 이 CA 로만 확인되던 서버는 연결이 거부됩니다.`,
      confirmLabel: en ? 'Remove' : '지우기',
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
    p.state === 'pending' ? <Chip size='small' color='error' label={en ? 'Awaiting approval' : '승인 대기'} />
      : p.state === 'expired' ? <Chip size='small' color='warning' label={en ? 'Expired — check again' : '만료 — 다시 확인'} />
      : p.state === 'auto' ? <Chip size='small' color='warning' label={en ? 'Check needed' : '확인 필요'} />
        : p.state === 'confirmed' ? <Chip size='small' color='success' variant='outlined' label={p.source === 'cluster' ? (en ? 'Confirmed (cluster)' : '확인됨 (클러스터)') : (en ? 'Confirmed' : '확인됨')} />
          : <Chip size='small' label='-' />

  const toReview = (p: Pin) => p.state === 'pending' || p.state === 'expired' || p.state === 'auto'
  const needAction = (pins ?? []).filter(toReview).length

  return (
    <Card>
      {confirmDialog}
      <CardContent>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
          <i className='ri-shield-keyhole-line' />
          <Typography variant='subtitle1' fontWeight={600}>{en ? 'Server certificates' : '서버 인증서'}</Typography>
          {needAction > 0 && <Chip size='small' color='warning' label={en ? `${needAction} to review` : `확인할 것 ${needAction}`} />}
          <Box sx={{ flex: 1 }} />
          <Button size='small' onClick={() => setCaOpen(true)} startIcon={<i className='ri-add-line' />}>{en ? 'Register CA' : 'CA 인증서 등록'}</Button>
          <IconButton size='small' onClick={load} disabled={busy}><i className='ri-refresh-line' /></IconButton>
        </Box>
        <Typography variant='body2' color='text.secondary' sx={{ mb: 1.5 }}>
          {en
            ? 'MOAVI only connects to hypervisors, PBS and BMCs whose certificate is issued by a trusted CA or matches the pinned fingerprint. Self-signed certificates work by pinning; a changed certificate is refused until you approve it here.'
            : '하이퍼바이저·PBS·BMC 등은 신뢰하는 CA 가 발급했거나 고정한 지문과 같은 인증서일 때만 연결합니다. 자체 서명 인증서는 지문을 고정해 그대로 쓰고, 인증서가 바뀌면 여기서 승인할 때까지 연결을 거부합니다.'}
        </Typography>
        {error && <Alert severity='error' sx={{ mb: 1 }} onClose={() => setError(null)}>{error}</Alert>}
        {!pins ? <CircularProgress size={20} /> : pins.length === 0 ? (
          <Typography variant='body2' color='text.secondary'>{en ? 'No pinned server certificates yet.' : '고정한 서버 인증서가 아직 없습니다.'}</Typography>
        ) : (
          <Table size='small'>
            <TableHead>
              <TableRow>
                <TableCell>{en ? 'Server' : '서버'}</TableCell>
                <TableCell>{en ? 'State' : '상태'}</TableCell>
                <TableCell>{en ? 'Fingerprint (SHA-256)' : '지문 (SHA-256)'}</TableCell>
                <TableCell>{en ? 'Expires' : '만료'}</TableCell>
                <TableCell align='right' />
              </TableRow>
            </TableHead>
            <TableBody>
              {pins.map((p) => (
                <TableRow key={`${p.host}:${p.port}`}>
                  <TableCell>
                    <Typography variant='body2' fontWeight={500}>{p.label || p.host}</Typography>
                    <Typography variant='caption' color='text.secondary'>{p.host}:{p.port}</Typography>
                  </TableCell>
                  <TableCell>{stateChip(p)}</TableCell>
                  <TableCell>
                    <Fp fp={p.fingerprint} />
                    {p.pendingFingerprint && (
                      <Box><Typography variant='caption' color='error.main'>{en ? 'new: ' : '새 인증서: '}</Typography><Fp fp={p.pendingFingerprint} /></Box>
                    )}
                  </TableCell>
                  <TableCell>
                    <Typography component='span' variant='body2' color={p.expired ? 'error.main' : undefined}>{date(p.notAfter, en)}{p.expired ? (en ? ' (expired)' : ' (만료됨)') : ''}</Typography>
                  </TableCell>
                  <TableCell align='right' sx={{ whiteSpace: 'nowrap' }}>
                    {toReview(p) && (
                      <Button size='small' variant='contained' color={p.state === 'pending' ? 'error' : 'warning'} onClick={() => setReview(p)} disabled={busy}>
                        {p.state === 'pending' ? (en ? 'Review' : '확인·승인') : (en ? 'Confirm' : '확인')}
                      </Button>
                    )}
                    <Tooltip title={en ? 'Remove pin (must be confirmed again)' : '고정 지우기 (다시 확인해야 연결)'}>
                      <span><IconButton size='small' disabled={busy} onClick={() => void removePin(p)} aria-label={en ? 'Remove pin' : '고정 지우기'}><i className='ri-delete-bin-line' /></IconButton></span>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        {cas.length > 0 && (
          <Box sx={{ mt: 2 }}>
            <Typography variant='body2' fontWeight={600} sx={{ mb: 0.5 }}>{en ? 'Registered CA certificates' : '등록한 CA 인증서'}</Typography>
            {cas.map((c) => (
              <Box key={c.id} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Typography variant='body2'>{c.name}</Typography>
                <Typography variant='caption' color='text.secondary'>{c.subject} · {en ? 'expires' : '만료'} {date(c.notAfter, en)}</Typography>
                <Fp fp={c.fingerprint} />
                <IconButton size='small' disabled={busy} onClick={() => void removeCa(c)} aria-label={en ? `Remove CA ${c.name}` : `CA ${c.name} 지우기`}><i className='ri-delete-bin-line' /></IconButton>
              </Box>
            ))}
          </Box>
        )}
      </CardContent>

      <Dialog open={!!review} onClose={() => setReview(null)} maxWidth='sm' fullWidth>
        {review && (
          <>
            <DialogTitle>{review.state === 'pending' ? (en ? 'Approve the new certificate' : '새 인증서 승인') : (en ? 'Confirm the pinned certificate' : '고정한 인증서 확인')}</DialogTitle>
            <DialogContent>
              <Alert severity={review.state === 'pending' ? 'error' : 'warning'} sx={{ mb: 2 }}>
                {review.state === 'pending'
                  ? (en ? 'The server presented a different certificate and the connection was refused. Approve only if you replaced the certificate yourself; compare the fingerprint with the one shown on the server.'
                    : '서버가 다른 인증서를 보내 연결을 거부했습니다. 직접 인증서를 바꾼 경우에만 승인하세요. 서버에서 보이는 지문과 아래 지문이 같은지 비교하세요.')
                  : review.state === 'expired'
                  ? (en ? 'The pinned certificate has expired. The connection is still open. Replace the certificate on the server if you can; to keep using it, compare the fingerprint with the one shown on the server and confirm it again.'
                    : '고정한 인증서의 유효기간이 지났습니다. 연결은 유지하고 있습니다. 가능하면 서버의 인증서를 새로 바꾸세요. 그대로 쓰려면 서버에서 보이는 지문과 같은지 비교한 뒤 다시 확인하세요.')
                  : (en ? 'This certificate was pinned automatically on first use (upgrade, or "skip certificate check" turned on). Compare the fingerprint with the one shown on the server.'
                    : '처음 연결할 때 그 서버가 쓰던 인증서를 자동으로 고정했습니다 (업그레이드 또는 \'인증서 오류 무시\' 켜짐). 서버에서 보이는 지문과 같은지 비교한 뒤 확인하세요.')}
              </Alert>
              <Typography variant='body2'><b>{en ? 'Server' : '서버'}</b>: {review.label ? `${review.label} — ` : ''}{review.host}:{review.port}</Typography>
              <Typography variant='body2'><b>{en ? 'Subject' : '주체'}</b>: {review.state === 'pending' ? review.pending?.subject : review.subject}</Typography>
              <Typography variant='body2'><b>{en ? 'Issuer' : '발급자'}</b>: {review.state === 'pending' ? review.pending?.issuer : review.issuer}</Typography>
              <Typography variant='body2'><b>{en ? 'Expires' : '만료'}</b>: {date(review.state === 'pending' ? review.pending?.notAfter : review.notAfter, en)}</Typography>
              {review.state === 'pending' && review.fingerprint && (
                <Typography variant='body2' sx={{ mt: 1 }}><b>{en ? 'Previous fingerprint' : '이전 지문'}</b>: <code style={{ wordBreak: 'break-all' }}>{review.fingerprint}</code></Typography>
              )}
              <Typography variant='body2' sx={{ mt: 1 }}><b>{review.state === 'pending' ? (en ? 'New fingerprint' : '새 지문') : (en ? 'Fingerprint' : '지문')} (SHA-256)</b>:</Typography>
              <Box component='code' sx={{ display: 'block', wordBreak: 'break-all', p: 1, bgcolor: 'action.hover', borderRadius: 1 }}>
                {review.state === 'pending' ? review.pendingFingerprint : review.fingerprint}
              </Box>
              <Typography variant='caption' color='text.secondary' sx={{ display: 'block', mt: 1 }}>
                {en ? 'Proxmox: Node > System > Certificates (Fingerprint). Command line: openssl x509 -in <cert> -noout -fingerprint -sha256'
                  : 'Proxmox: 노드 > 시스템 > 인증서의 지문. 명령: openssl x509 -in <인증서> -noout -fingerprint -sha256'}
              </Typography>
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setReview(null)}>{en ? 'Cancel' : '취소'}</Button>
              <Button variant='contained' color={review.state === 'pending' ? 'error' : 'primary'} disabled={busy} onClick={async () => {
                const ok = await post({
                  action: 'confirm', host: review.host, port: review.port,
                  fingerprint: review.state === 'pending' ? review.pendingFingerprint : review.fingerprint,
                  pending: review.state === 'pending',
                })
                if (ok) setReview(null)
              }}>
                {review.state === 'pending' ? (en ? 'Approve this certificate' : '이 인증서 승인') : (en ? 'Fingerprint matches' : '지문이 같음 — 확인')}
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>

      <Dialog open={caOpen} onClose={() => setCaOpen(false)} maxWidth='sm' fullWidth>
        <DialogTitle>{en ? 'Register a CA certificate' : 'CA 인증서 등록'}</DialogTitle>
        <DialogContent>
          <Typography variant='body2' color='text.secondary' sx={{ mb: 2 }}>
            {en ? 'Servers whose certificate is issued by this CA (and matches the address) are trusted without pinning.'
              : '이 CA 가 발급한(주소도 맞는) 인증서를 쓰는 서버는 지문 고정 없이 연결합니다. 기관 사설 CA 의 루트 인증서를 넣으세요.'}
          </Typography>
          <TextField fullWidth size='small' label={en ? 'Name' : '이름'} value={caName} onChange={(e) => setCaName(e.target.value)} sx={{ mb: 2 }} />
          <TextField fullWidth multiline minRows={6} label='PEM' placeholder='-----BEGIN CERTIFICATE-----' value={caPem} onChange={(e) => setCaPem(e.target.value)} inputProps={{ style: { fontFamily: 'monospace', fontSize: 12 } }} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCaOpen(false)}>{en ? 'Cancel' : '취소'}</Button>
          <Button variant='contained' disabled={busy || !caName.trim() || !caPem.trim()} onClick={async () => {
            if (await post({ action: 'add_ca', name: caName, pem: caPem })) { setCaOpen(false); setCaName(''); setCaPem('') }
          }}>{en ? 'Register' : '등록'}</Button>
        </DialogActions>
      </Dialog>
    </Card>
  )
}
