// MOAVI: 비밀번호 재설정 링크 (TTA-26-03298 3차 결함 11) — 로그인 없이 염 (proxy 공개 경로 /reset-password)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/(blank-layout-pages)/reset-password/[token]/ 로 복사합니다. 수정은 moavi/overlay 에서.
import EmailLinkPasswordPage from '@components/moavi/security/EmailLinkPasswordPage'

export const metadata = { title: 'MOAVI', referrer: 'no-referrer' as const }

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params

  return <EmailLinkPasswordPage token={token} expect='reset' />
}
