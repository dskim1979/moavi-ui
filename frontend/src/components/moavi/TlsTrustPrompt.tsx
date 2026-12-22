'use client'

// MOAVI: 연결 등록 창의 서버 인증서 확인 — 국가용 1.1.3 (등록할 때 인증서 수집 → 관리자 확인 → 고정)
//  등록 API 가 409 { code: "TLS_UNTRUSTED", tls } 로 답하면 이 상자가 지문·주체·유효기간을 보여 주고,
//  관리자가 "이 인증서를 신뢰하고 저장"을 누르면 같은 요청을 tlsFingerprint 와 함께 다시 보냄 (lib/moavi/peertls/gate.ts)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { Alert, Box, Button, Typography } from '@mui/material'
import { useLocale } from 'next-intl'

export type TlsPrompt = {
  host: string; port: number; fingerprint: string; subject: string; issuer: string
  notBefore: string; notAfter: string; selfSigned: boolean; pinned: string | null
}

export default function TlsTrustPrompt({ tls, busy, onTrust, onCancel }: { tls: TlsPrompt; busy?: boolean; onTrust: () => void; onCancel: () => void }) {
  const en = useLocale() === 'en'
  const changed = !!tls.pinned
  const expired = new Date(tls.notAfter).getTime() < Date.now()
  const d = (s: string) => new Date(s).toLocaleDateString(en ? 'en-US' : 'ko-KR', { timeZone: 'Asia/Seoul' })
  return (
    <Alert severity={changed || expired ? 'error' : 'warning'} sx={{ mb: 2, mt: 1 }} icon={<i className='ri-shield-keyhole-line' />}>
      <Typography variant='body2' fontWeight={600}>
        {changed
          ? (en ? `The certificate of ${tls.host}:${tls.port} has changed` : `${tls.host}:${tls.port} 의 인증서가 바뀌었습니다`)
          : (en ? `Check the certificate of ${tls.host}:${tls.port}` : `${tls.host}:${tls.port} 의 인증서를 확인하세요`)}
      </Typography>
      <Typography variant='body2' sx={{ mt: 0.5 }}>
        {en
          ? (tls.selfSigned ? 'Self-signed certificate. ' : 'Not issued by a trusted CA. ') + 'Compare the fingerprint with the one shown on the server (Proxmox: Node > System > Certificates), then trust it to pin it.'
          : (tls.selfSigned ? '자체 서명 인증서입니다. ' : '신뢰하는 CA 가 발급한 인증서가 아닙니다. ') + '서버에서 보이는 지문(Proxmox: 노드 > 시스템 > 인증서)과 같은지 비교한 뒤 신뢰하면 이 지문으로 고정해 연결합니다.'}
      </Typography>
      <Typography variant='caption' component='div' sx={{ mt: 1 }}>{en ? 'Subject' : '주체'}: {tls.subject}</Typography>
      <Typography variant='caption' component='div'>{en ? 'Issuer' : '발급자'}: {tls.issuer}</Typography>
      <Typography variant='caption' component='div'>{en ? 'Valid' : '유효기간'}: {d(tls.notBefore)} ~ {d(tls.notAfter)}</Typography>
      {expired && (
        <Typography variant='body2' color='error.main' fontWeight={600} data-testid='tls-expired'>
          {en ? 'This certificate has expired. Replace it on the server if you can.' : '만료된 인증서입니다. 가능하면 서버의 인증서를 먼저 새로 바꾸세요.'}
        </Typography>
      )}
      {changed && <Typography variant='caption' component='div'>{en ? 'Pinned' : '고정된 지문'}: <code style={{ wordBreak: 'break-all' }}>{tls.pinned}</code></Typography>}
      <Typography variant='caption' component='div' sx={{ mt: 0.5 }}>SHA-256:</Typography>
      <Box component='code' sx={{ display: 'block', wordBreak: 'break-all', fontSize: 12, p: 0.75, bgcolor: 'action.hover', borderRadius: 1 }}>{tls.fingerprint}</Box>
      <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
        <Button size='small' variant='contained' color={changed ? 'error' : 'warning'} disabled={busy} onClick={onTrust}>
          {en ? 'Trust this certificate and save' : '이 인증서를 신뢰하고 저장'}
        </Button>
        <Button size='small' onClick={onCancel} disabled={busy}>{en ? 'Cancel' : '취소'}</Button>
      </Box>
    </Alert>
  )
}
