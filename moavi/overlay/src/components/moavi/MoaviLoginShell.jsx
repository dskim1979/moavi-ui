'use client'

// MOAVI 로그인 화면 — 공통 틀(MoaviAuthShell) 안에 기존 로그인 폼(LoginFormPanel)을 그대로 넣음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import LoginShell from '@components/login/LoginShell'
import LoginFormPanel from '@components/login/LoginFormPanel'

import MoaviAuthShell from './MoaviAuthShell'

export default function MoaviLoginShell({ branding, brandingLoading, ...formProps }) {
  // 고객이 화이트라벨 로고 이미지를 올렸으면 MOAVI 소개 문구 없는 기존 로그인 화면 (로고는 올린 이미지)
  //  앱 이름(글자)만 바꾼 경우에는 화면을 바꾸지 않음 — 브랜드는 이미지로 바꾸는 방식
  const customBrand = branding?.enabled && !!(branding.loginLogoUrl || branding.logoUrl)
  if (customBrand) {
    return <LoginShell branding={branding} brandingLoading={brandingLoading} {...formProps} />
  }

  return (
    <MoaviAuthShell loading={brandingLoading}>
      <LoginFormPanel branding={branding} {...formProps} />
    </MoaviAuthShell>
  )
}
