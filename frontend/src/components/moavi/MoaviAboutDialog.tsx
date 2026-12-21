'use client'

// MOAVI 정보 창 — 버전·저작권·기술 크레딧·오픈소스 고지·기술 지원·릴리스 이력
//  기반 v1.4.13 에서 원래 정보 창(AboutDialog)이 없어지고 '새로운 기능'(원제작자 변경 기록) 창으로 바뀜
//  → MOAVI 표기(공급사·기술 크레딧·고지)를 계속 보이도록 MOAVI 가 자체 창을 둠. 프로필 메뉴 '정보'·업데이트 알림에서 엶
//  릴리스 이력은 서버가 받은 MOAVI 공개 설치 저장소 릴리스 (api/v1/moavi/releases — 격리망이면 빈 목록)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useState } from 'react'

import { useLocale } from 'next-intl'
import { Box, Chip, Dialog, DialogContent, DialogTitle, Divider, IconButton, Link, Typography } from '@mui/material'

import { moaviLegalNotice } from '@/lib/moavi/attribution'
import { MOAVI_BUILD_ID, MOAVI_VERSION, MOAVI_VERSION_LABEL } from '@/lib/moavi/version'
import MoaviWordmark from '@components/moavi/MoaviWordmark'

type Release = { tag_name: string; published_at: string; html_url: string; body: string }

const SUPPORT = 'support@makussystems.co.kr'
const shown = (v: string) => v.replace(/^moavi-v/, '').replace(/^v/, '')

export default function MoaviAboutDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const en = useLocale() === 'en'
  const [releases, setReleases] = useState<Release[] | null>(null)
  const version = MOAVI_VERSION

  useEffect(() => {
    if (!open || releases) return
    fetch('/api/v1/moavi/releases')
      .then(r => (r.ok ? r.json() : []))
      .then(d => setReleases(Array.isArray(d) ? d : []))
      .catch(() => setReleases([]))
  }, [open, releases])

  return (
    <Dialog open={open} onClose={onClose} maxWidth='sm' fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 2, pb: 1 }}>
        <MoaviWordmark height={36} />
        <Box sx={{ flex: 1 }} />
        <IconButton size='small' onClick={onClose} aria-label={en ? 'Close' : '닫기'}>
          <i className='ri-close-line' />
        </IconButton>
      </DialogTitle>
      <DialogContent>
        <Typography variant='body2' color='text.secondary'>
          {en
            ? 'Server virtualization management platform based on Proxmox VE'
            : 'Proxmox VE 기반 서버 가상화 통합 운영·관리 플랫폼'}
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 2 }}>
          <Typography variant='body2' sx={{ fontWeight: 600 }}>{en ? 'Version' : '버전'}</Typography>
          {/* 국가용 5.1.2: 버전(정식이 아니면 '-dev' 등) + 빌드 번호(빌드 일시·커밋) */}
          <Chip size='small' label={`v${MOAVI_VERSION_LABEL}`} data-testid='moavi-about-version' />
          <Typography variant='body2' sx={{ fontWeight: 600, ml: 1 }}>{en ? 'Build' : '빌드'}</Typography>
          <Chip size='small' variant='outlined' label={MOAVI_BUILD_ID} data-testid='moavi-about-build' sx={{ fontFamily: 'monospace' }} />
        </Box>

        <Divider sx={{ my: 2 }} />
        <Typography variant='subtitle2' sx={{ fontWeight: 700, mb: 1 }}>{en ? 'Release history' : '릴리스 이력'}</Typography>
        {releases === null ? (
          <Typography variant='caption' color='text.secondary'>{en ? 'Loading…' : '불러오는 중…'}</Typography>
        ) : releases.length === 0 ? (
          <Typography variant='caption' color='text.secondary'>
            {en ? 'Not available (offline or no connection).' : '표시할 수 없습니다 (격리망이거나 연결 안 됨).'}
          </Typography>
        ) : (
          <Box sx={{ maxHeight: 220, overflow: 'auto' }}>
            {releases.map(r => (
              <Box key={r.tag_name} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.5 }}>
                <Link href={r.html_url} target='_blank' rel='noopener noreferrer' underline='hover' variant='body2' sx={{ fontWeight: 600 }}>
                  v{shown(r.tag_name)}
                </Link>
                {version && shown(r.tag_name) === shown(version) && <Chip size='small' color='primary' label={en ? 'installed' : '설치됨'} sx={{ height: 18 }} />}
                <Typography variant='caption' color='text.secondary'>{(r.published_at || '').slice(0, 10)}</Typography>
              </Box>
            ))}
          </Box>
        )}

        <Divider sx={{ my: 2 }} />
        <Typography variant='caption' color='text.secondary' component='div' sx={{ lineHeight: 1.8 }}>
          {/* AGPL-3.0 고지(제5조 d)와 화면 소스 위치(제13조) — MOAVI 화면은 ProxCenter 포크 */}
          {moaviLegalNotice(en)}
          {' · '}
          <Link href='/licenses/LICENSE.txt' target='_blank' rel='noopener noreferrer' color='inherit'>{en ? 'License (AGPL-3.0)' : '라이선스 원문 (AGPL-3.0)'}</Link>
          {' · '}
          <Link href='/licenses/NOTICE.txt' target='_blank' rel='noopener noreferrer' color='inherit'>{en ? 'Notice' : '출처 고지'}</Link>
          {' · '}
          <Link href='/THIRD_PARTY_LICENSES.txt' target='_blank' rel='noopener noreferrer' color='inherit'>{en ? 'Open source notices' : '오픈소스 고지'}</Link>
          {' · '}
          <Link href='https://github.com/dskim1979/moavi-ui' target='_blank' rel='noopener noreferrer' color='inherit'>{en ? 'Source code' : '화면 소스'}</Link>
          <br />© {new Date().getFullYear()} (주)매커스시스템즈 MAKUS SYSTEMS
          <br />
          {en ? 'Support: ' : '기술 지원: '}
          <Link href={`mailto:${SUPPORT}`} color='inherit'>{SUPPORT}</Link>
          <br />
          {en
            ? 'Proxmox is a trademark of Proxmox Server Solutions GmbH. VMware, Nutanix, Microsoft Hyper-V, Citrix XenServer, Pure Storage and other names are trademarks of their respective owners. MOAVI is not made or endorsed by these companies.'
            : 'Proxmox 는 Proxmox Server Solutions GmbH 의 상표입니다. VMware, Nutanix, Microsoft Hyper-V, Citrix XenServer, Pure Storage 등 다른 이름도 각 소유자의 상표입니다. MOAVI 는 이 회사들이 만들거나 보증한 제품이 아닙니다.'}
        </Typography>
      </DialogContent>
    </Dialog>
  )
}
