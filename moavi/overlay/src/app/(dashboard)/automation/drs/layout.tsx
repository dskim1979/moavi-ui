import type { ReactNode } from 'react'
import { NextIntlClientProvider } from 'next-intl'
import { getLocale } from 'next-intl/server'

import '@/components/moavi/enterprise/drs/drs.css'

// 기존 규칙·기록·설정 창과 공통 단추도 DRS 본문과 같은 언어로 표시한다.
export default async function DrsLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale()
  if (locale === 'ko' || locale === 'en') return children

  const messages = (await import('@/messages/en.json')).default
  return <NextIntlClientProvider locale="en" messages={messages}>{children}</NextIntlClientProvider>
}
