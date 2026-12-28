// MOAVI: 초대 수락 (TTA-26-03298 3차 결함 2) — 로그인 없이 염 (proxy 공개 경로 /invite)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/(blank-layout-pages)/invite/[token]/ 로 복사합니다. 수정은 moavi/overlay 에서.
import EmailLinkPasswordPage from '@components/moavi/security/EmailLinkPasswordPage'

export const metadata = { title: 'MOAVI', referrer: 'no-referrer' as const }

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params

  return <EmailLinkPasswordPage token={token} expect='invite' />
}
