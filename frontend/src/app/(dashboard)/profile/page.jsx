'use client'

import { MT, mt } from '@/components/moavi/MT' // MOAVI: 영어로 박힌 문구의 한국어 표시
import { isKoreanName, moaviNameAvatarSx } from '@components/moavi/avatarName' // MOAVI
import { useState, useEffect } from 'react'

import { useTranslations } from 'next-intl'
import { useSession } from 'next-auth/react'

import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Divider,
  IconButton,
  InputAdornment,
  TextField,
  Typography,
} from '@mui/material'

import { usePageTitle } from '@/contexts/PageTitleContext'
import { useRBAC } from '@/contexts/RBACContext'
import TwoFactorCard from '@/components/profile/TwoFactorCard'
import SessionsCard from '@/components/profile/SessionsCard'
import { redirectToLoginOnce } from '@/hooks/useSWRFetch'


// Fonction pour obtenir les initiales
const getInitials = (name, email) => {
  // MOAVI: 한글 이름은 이름 전체를 표시 (예: 김대성) — 모양은 moaviNameAvatarSx
  if (isKoreanName(name)) return name.trim()
  if (name) {
    const parts = name.split(' ')

    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase()
    }


return name.substring(0, 2).toUpperCase()
  }

  if (email) {
    return email.substring(0, 2).toUpperCase()
  }


return 'U'
}

export default function ProfilePage() {
  const t = useTranslations()
  const { roles: rbacRoles } = useRBAC()
  const { data: session, update: updateSession } = useSession()

  const { setPageInfo } = usePageTitle()

  useEffect(() => {
    setPageInfo(t('profile.title'), t('settings.subtitle'), 'ri-user-line')

return () => setPageInfo('', '', '')
  }, [setPageInfo, t])
  const user = session?.user

  const [name, setName] = useState('')
  const [currentPassword, setCurrentPassword] = useState('') // MOAVI: 현재 비밀번호 확인
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showNewPassword, setShowNewPassword] = useState(false)

  const [savingProfile, setSavingProfile] = useState(false)
  const [savingPassword, setSavingPassword] = useState(false)
  const [profileSuccess, setProfileSuccess] = useState('')
  const [profileError, setProfileError] = useState('')
  const [passwordSuccess, setPasswordSuccess] = useState('')
  const [passwordError, setPasswordError] = useState('')

  // A user can hold several roles at once (SSO "combine every matching role",
  // issue #1074): list each distinct one instead of the first and a counter.
  const distinctRoles = rbacRoles.filter((role, i) => rbacRoles.findIndex(r => r.id === role.id) === i)

  useEffect(() => {
    if (user?.name) {
      setName(user.name)
    }
  }, [user?.name])

  const handleSaveProfile = async () => {
    setSavingProfile(true)
    setProfileError('')
    setProfileSuccess('')

    try {
      const res = await fetch(`/api/v1/users/${user?.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      })

      const data = await res.json()

      if (!res.ok) {
        setProfileError(data.error || t('settings.saveError'))

return
      }

      setProfileSuccess(t('profile.updated'))
      await updateSession({ name })
    } catch (e) {
      setProfileError(t('settings.connectionError'))
    } finally {
      setSavingProfile(false)
    }
  }

  const handleChangePassword = async () => {
    setPasswordError('')
    setPasswordSuccess('')

    if (newPassword !== confirmPassword) {
      setPasswordError(t('profilePage.passwordsDoNotMatch'))

return
    }

    if (newPassword.length < 9) { // MOAVI: 국가용 9자
      setPasswordError(t('profilePage.passwordMinLength'))

return
    }

    setSavingPassword(true)

    try {
      const res = await fetch(`/api/v1/users/${user?.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: newPassword, currentPassword }),
      })

      const data = await res.json()

      if (!res.ok) {
        setPasswordError(data.error || t('common.error'))

return
      }

      // Changing your own password revokes every session of the account,
      // including the one this tab is on (users/[id] PATCH →
      // revokeAllSessions with no exception, by design). A success message
      // here would be one the dead session cannot back — every next call
      // 401s. Go to /login now; the user signs back in with the new password.
      redirectToLoginOnce()
    } catch (e) {
      setPasswordError(t('settings.connectionError'))
    } finally {
      setSavingPassword(false)
    }
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      {/* Carte principale avec avatar et infos */}
      <Card variant='outlined'>
        <CardContent sx={{ p: 4 }}>
          <Box sx={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
            {/* Avatar et infos de base */}
            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 220 }}>
              <Avatar
                src={user?.avatar || undefined}
                sx={{
                  width: 120,
                  height: 120,
                  fontSize: '2.5rem',
                  fontWeight: 700,
                  bgcolor: 'primary.main',
                  color: 'primary.contrastText',
                  mb: 2,
                  ...moaviNameAvatarSx(user?.name, 120),
                }}
              >
                {!user?.avatar && getInitials(user?.name, user?.email)}
              </Avatar>
              {distinctRoles.length > 0 && (
                <Box sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 0.75, mb: 1, maxWidth: 220 }}>
                  {distinctRoles.map(role => (
                    <Chip
                      key={role.id}
                      label={role.name}
                      sx={{ bgcolor: role.color || undefined, color: '#fff' }}
                    />
                  ))}
                </Box>
              )}
            </Box>

            {/* Détails du compte */}
            <Box sx={{ flex: 1, minWidth: 400 }}>
              <Typography variant='h6' sx={{ fontWeight: 600, mb: 2 }}>
                {t('profile.personalInfo')}
              </Typography>

              <Box sx={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: 1.5, mb: 3 }}>
                <Typography variant='body2' sx={{ color: 'text.secondary' }}><MT>Email</MT></Typography>
                <Typography variant='body2' sx={{ fontWeight: 500 }}>{user?.email}</Typography>

                <Typography variant='body2' sx={{ color: 'text.secondary' }}>{t('common.name')}</Typography>
                <Typography variant='body2' sx={{ fontWeight: 500 }}>{user?.name || '—'}</Typography>

                <Typography variant='body2' sx={{ color: 'text.secondary' }}>{t('auth.loginMethod')}</Typography>
                <Typography variant='body2' sx={{ fontWeight: 500 }}>
                  {user?.authProvider === 'ldap' ? t('auth.ldapAd') : user?.authProvider === 'oidc' ? t('auth.oidcSso') : t('auth.localAccount')}
                </Typography>

                <Typography variant='body2' sx={{ color: 'text.secondary' }}>ID</Typography>
                <Typography variant='body2' sx={{ color: 'text.secondary', fontSize: 12 }}>
                  {user?.id}
                </Typography>
              </Box>
            </Box>
          </Box>
        </CardContent>
      </Card>

      {/* Section: Account */}
      <Typography variant='overline' color='text.secondary' sx={{ mt: 1, display: 'block' }}>
        {t('profile.sectionAccount')}
      </Typography>

      {/* Formulaires côte à côte */}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 3 }}>
        {/* Informations personnelles */}
        <Card variant='outlined'>
          <CardContent sx={{ p: 3 }}>
            <Typography variant='h6' sx={{ fontWeight: 600, mb: 3 }}>
              {t('common.edit')} {t('profile.title').toLowerCase()}
            </Typography>

            {profileError && <Alert severity='error' sx={{ mb: 2 }}>{profileError}</Alert>}
            {profileSuccess && <Alert severity='success' sx={{ mb: 2 }}>{profileSuccess}</Alert>}

            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <TextField
                fullWidth
                label={mt('Email')}
                value={user?.email || ''}
                disabled
                size='small'
              />
              <TextField
                fullWidth
                label={t('profilePage.fullName')}
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder={t('profilePage.fullNamePlaceholder')}
                size='small'
              />
              <Button
                variant='contained'
                onClick={handleSaveProfile}
                disabled={savingProfile}
                fullWidth
              >
                {savingProfile ? t('common.saving') : t('settings.saveChanges')}
              </Button>
            </Box>
          </CardContent>
        </Card>

        {/* Changement de mot de passe */}
        {user?.authProvider !== 'ldap' && user?.authProvider !== 'oidc' ? (
          <Card variant='outlined'>
            <CardContent sx={{ p: 3 }}>
              <Typography variant='h6' sx={{ fontWeight: 600, mb: 3 }}>
                {t('profile.changePassword')}
              </Typography>

              {passwordError && <Alert severity='error' sx={{ mb: 2 }}>{passwordError}</Alert>}
              {passwordSuccess && <Alert severity='success' sx={{ mb: 2 }}>{passwordSuccess}</Alert>}

              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <TextField
                  fullWidth
                  label={t('profilePage.currentPassword')}
                  type='password'
                  autoComplete='current-password'
                  value={currentPassword}
                  onChange={e => setCurrentPassword(e.target.value)}
                  size='small'
                />
                <TextField
                  fullWidth
                  label={t('profilePage.newPassword')}
                  type={showNewPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                  size='small'
                  InputProps={{
                    endAdornment: (
                      <InputAdornment position='end'>
                        <IconButton size='small' onClick={() => setShowNewPassword(!showNewPassword)}>
                          <i className={showNewPassword ? 'ri-eye-off-line' : 'ri-eye-line'} />
                        </IconButton>
                      </InputAdornment>
                    ),
                  }}
                />
                <TextField
                  fullWidth
                  label={t('profilePage.confirmPassword')}
                  type='password'
                  value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)}
                  error={!!(confirmPassword && newPassword !== confirmPassword)}
                  helperText={confirmPassword && newPassword !== confirmPassword ? t('profilePage.passwordsDoNotMatch') : t('profilePage.minChars')}
                  size='small'
                />
                <Button
                  variant='contained'
                  color='warning'
                  onClick={handleChangePassword}
                  disabled={savingPassword || !currentPassword || !newPassword || !confirmPassword}
                  fullWidth
                >
                  {savingPassword ? t('common.saving') : t('profile.changePassword')}
                </Button>
              </Box>
            </CardContent>
          </Card>
        ) : (
          <Card variant='outlined'>
            <CardContent sx={{ p: 3, display: 'flex', flexDirection: 'column', justifyContent: 'center', height: '100%' }}>
              <Alert severity='info'>
                <Typography variant='body2'>
                  {t.rich(user?.authProvider === 'oidc' ? 'profilePage.oidcAccountNotice' : 'profilePage.ldapAccountNotice', { strong: chunks => <strong>{chunks}</strong> })}
                </Typography>
                <Typography variant='body2' sx={{ mt: 1 }}>
                  {t(user?.authProvider === 'oidc' ? 'profilePage.oidcPasswordChangeNotice' : 'profilePage.ldapPasswordChangeNotice')}
                </Typography>
              </Alert>
            </CardContent>
          </Card>
        )}
      </Box>

      {/* Section: Security */}
      <Typography variant='overline' color='text.secondary' sx={{ mt: 1, display: 'block' }}>
        {t('profile.sectionSecurity')}
      </Typography>

      {/* Two-factor authentication */}
      <TwoFactorCard />

      {/* Active sessions */}
      <SessionsCard />
    </Box>
  )
}
