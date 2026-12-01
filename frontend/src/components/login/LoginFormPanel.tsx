'use client'

import {
  Alert, Box, Divider, Fade, Link, Typography, useTheme,
} from '@mui/material'
import { useTranslations } from 'next-intl'
import MoaviWordmark from '@components/moavi/MoaviWordmark'
import LoginAuthTabs from './LoginAuthTabs'
import LoginCredentialsForm from './LoginCredentialsForm'
import LoginSsoButton from './LoginSsoButton'
import LoginFooter from './LoginFooter'
import packageJson from '../../../package.json'

import type { LoginFormPanelProps } from './types'

// MOAVI: 제품 버전 — 정식 릴리스 번호(NEXT_PUBLIC_APP_VERSION), main·시험 빌드는 마지막 정식 번호 (overlay lib/moavi/version.ts)
import { MOAVI_VERSION as APP_VERSION } from '@/lib/moavi/version'

export default function LoginFormPanel({
  branding,
  ldapEnabled,
  oidcEnabled,
  oidcProviderName,
  showLocalForm = true,
  authMethod,
  setAuthMethod,
  email, setEmail,
  username, setUsername,
  password, setPassword,
  isPasswordShown, setIsPasswordShown,
  rememberMe, setRememberMe,
  capsLock, onPasswordKey,
  loading,
  error,
  onSubmit,
  onSso,
  mounted,
}: LoginFormPanelProps) {
  const t = useTranslations()
  const theme = useTheme()

  const appName = branding.appName || 'MOAVI'
  const isCustomBrand = branding.enabled && branding.appName && branding.appName !== 'MOAVI'
  const tagline = branding.loginTagline
    ? branding.loginTagline
    : isCustomBrand
      ? ''
      : t('auth.defaultTagline')

  return (
    <Box sx={{ width: '100%', maxWidth: 420, position: 'relative' }}>
      <Fade in={mounted} timeout={600}>
        <Box sx={{ display: 'flex', flexDirection: 'column' }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', mb: 5 }}>
            {(branding.loginLogoUrl || branding.logoUrl) ? (
              <img
                src={branding.loginLogoUrl || branding.logoUrl}
                alt={appName}
                style={{ height: 48, objectFit: 'contain', marginBottom: 14 }}
              />
            ) : (
              <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1, mb: 1.5 }}>
                <MoaviWordmark height={64} />
                {!branding.hideVersion && APP_VERSION && (
                  branding.changelogUrl ? (
                    <Link
                      href={branding.changelogUrl}
                      target='_blank'
                      rel='noopener noreferrer'
                      underline='hover'
                      sx={{ fontSize: '0.7rem', color: '#e7eaf3', opacity: 0.45, fontWeight: 500, '&:hover': { opacity: 0.75 } }}
                    >
                      v{APP_VERSION}
                    </Link>
                  ) : (
                    <Typography component='span' sx={{ fontSize: '0.7rem', color: '#e7eaf3', opacity: 0.45, fontWeight: 500 }}>
                      v{APP_VERSION}
                    </Typography>
                  )
                )}
              </Box>
            )}
            {tagline && (
              <Typography
                variant='body1'
                sx={{ color: '#e7eaf3', opacity: 0.7, textAlign: 'center', maxWidth: 360, mt: 0.5, lineHeight: 1.4 }}
              >
                {tagline}
              </Typography>
            )}
          </Box>

          {error && <Alert severity='error' sx={{ mb: 3 }}>{error}</Alert>}

          {oidcEnabled && (
            <Box sx={{ mb: 3 }}>
              <LoginSsoButton providerName={oidcProviderName} onClick={onSso} disabled={loading} />
            </Box>
          )}

          {oidcEnabled && showLocalForm && (
            <Divider sx={{ mb: 3 }}>
              <Typography variant='caption' sx={{ color: 'text.secondary' }}>{t('auth.or')}</Typography>
            </Divider>
          )}

          {ldapEnabled && showLocalForm && (
            <LoginAuthTabs value={authMethod} onChange={setAuthMethod} disabled={loading} />
          )}

          {showLocalForm && (
            <LoginCredentialsForm
              authMethod={authMethod}
              email={email} setEmail={setEmail}
              username={username} setUsername={setUsername}
              password={password} setPassword={setPassword}
              isPasswordShown={isPasswordShown} setIsPasswordShown={setIsPasswordShown}
              rememberMe={rememberMe} setRememberMe={setRememberMe}
              capsLock={capsLock} onPasswordKey={onPasswordKey}
              loading={loading}
              onSubmit={onSubmit}
            />
          )}

          <Box sx={{ mt: 6 }}>
            <LoginFooter branding={branding} />
          </Box>
        </Box>
      </Fade>
    </Box>
  )
}
