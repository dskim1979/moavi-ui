'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import {
  Box, Card, CardContent, Typography, TextField, Button, Switch,
  FormControlLabel, Alert, CircularProgress, Divider, IconButton,
  Tooltip, alpha, useTheme
} from '@mui/material'
import { useTranslations } from 'next-intl'
import { useBranding } from '@/contexts/BrandingContext'
import { useTenant } from '@/contexts/TenantContext'
import ColorPicker from '@/components/common/ColorPicker'
import DeleteConfirmDialog from '@/app/(dashboard)/operations/availability/components/DeleteConfirmDialog'
import { isHexColor, normalizeHexColor } from '@/lib/theme/hexColor'

const MAX_FILE_SIZE = 5 * 1024 * 1024 // 5MB

// MOAVI: 화면 언어에 따라 영어/한국어 (화이트라벨 탭은 upstream 이 문구를 코드에 직접 씀)
const moaviT = (en, ko) => (typeof document !== 'undefined' && (document.documentElement.lang || '').startsWith('ko') ? ko : en)

export default function WhiteLabelTab() {
  const t = useTranslations()
  const theme = useTheme()
  const { branding, refresh } = useBranding()

  // The branding row is keyed by the tenant the session is on, so the same
  // form edits a different tenant depending on the tenant switcher. Name the
  // target rather than let a super admin rebrand the provider by accident.
  const { currentTenant } = useTenant()

  const [config, setConfig] = useState({
    enabled: false,
    appName: '',
    logoUrl: '',
    faviconUrl: '',
    loginLogoUrl: '',
    primaryColor: '',
    footerText: '',
    browserTitle: '',
    poweredByVisible: true,
    showGithubStars: true,
    showDocs: true,
    showWhatsNew: true,
    showSubscription: true,
    loginTagline: '',
    loginHighlights: [
      { icon: '', text: '' },
      { icon: '', text: '' },
      { icon: '', text: '' },
    ],
    docsUrl: '',
    supportUrl: '',
    changelogUrl: '',
    hideVersion: false,
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState('')
  const [success, setSuccess] = useState('')
  const [error, setError] = useState('')

  const logoInputRef = useRef(null)
  const faviconInputRef = useRef(null)
  const loginLogoInputRef = useRef(null)

  // #754: the primary colour ends up in MUI's lighten()/darken() for the whole
  // application, login page included, so a value that cannot be parsed used to
  // take the tenant down with a 500 and no UI left to revert it. An empty field
  // means "no override" and stays valid; anything else has to be a hex colour.
  const primaryColorInvalid = config.primaryColor !== '' && !isHexColor(config.primaryColor)

  // Load settings
  useEffect(() => {
    fetch('/api/v1/settings/branding')
      .then(r => r.json())
      .then(data => {
        if (!data.error) setConfig(prev => ({ ...prev, ...data }))
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  const handleSave = useCallback(async () => {
    setSaving(true)
    setError('')
    setSuccess('')
    try {
      const cleanedHighlights = (config.loginHighlights || [])
        .filter(h => h && h.icon && h.text && h.icon.trim() !== '' && h.text.trim() !== '')
        .slice(0, 3)
      // A missing '#' is what an administrator meant, not what they typed, so
      // it is added here rather than refused (#754).
      const payload = {
        ...config,
        primaryColor: config.primaryColor ? (normalizeHexColor(config.primaryColor) ?? '') : '',
        loginHighlights: cleanedHighlights,
      }

      if (config.primaryColor && !payload.primaryColor) {
        throw new Error(moaviT('Invalid primary colour: use a hex value such as #00ECB2', '기본 색상이 올바르지 않습니다. #00ECB2 같은 Hex 값을 입력하세요'))
      }

      const res = await fetch('/api/v1/settings/branding', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setSuccess(moaviT('Branding settings saved successfully', '브랜딩 설정을 저장했습니다'))
      await refresh()
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }, [config, refresh])

  const handleUpload = useCallback(async (file, type) => {
    if (!file) return
    if (file.size > MAX_FILE_SIZE) {
      setError(moaviT('File too large (max 5MB)', '파일이 너무 큽니다 (최대 5MB)'))
      return
    }

    setUploading(type)
    setError('')
    try {
      const formData = new FormData()
      formData.append('file', file)
      formData.append('type', type)

      const res = await fetch('/api/v1/settings/branding/logo', {
        method: 'POST',
        body: formData,
      })
      const data = await res.json()
      if (data.error) throw new Error(data.error)

      const urlField = type === 'favicon' ? 'faviconUrl' : type === 'loginLogo' ? 'loginLogoUrl' : 'logoUrl'
      setConfig(prev => ({ ...prev, [urlField]: data.imageUrl }))
    } catch (e) {
      setError(e.message)
    } finally {
      setUploading('')
    }
  }, [])

  // TTA-26-03298: removing a logo asks first, naming which one
  const [removeTarget, setRemoveTarget] = useState(null)
  const [removing, setRemoving] = useState(false)
  const [removeError, setRemoveError] = useState(null)
  const imageLabel = (type) => type === 'favicon' ? moaviT('Favicon', '파비콘') : type === 'loginLogo' ? moaviT('Login Page Logo', '로그인 화면 로고') : moaviT('Sidebar Logo', '사이드바 로고')

  const handleRemoveImage = useCallback((type) => {
    setRemoveError(null)
    setRemoveTarget(type)
  }, [])

  const confirmRemoveImage = useCallback(async () => {
    const type = removeTarget
    if (!type) return
    setError('')
    setRemoving(true)
    try {
      const res = await fetch('/api/v1/settings/branding/logo', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`)
      const urlField = type === 'favicon' ? 'faviconUrl' : type === 'loginLogo' ? 'loginLogoUrl' : 'logoUrl'
      setConfig(prev => ({ ...prev, [urlField]: '' }))
      setRemoveTarget(null)
    } catch (e) {
      setRemoveError(e.message)
    } finally {
      setRemoving(false)
    }
  }, [removeTarget])

  const handleReset = useCallback(() => {
    setConfig({
      enabled: false,
      appName: 'MOAVI',
      logoUrl: '',
      faviconUrl: '',
      loginLogoUrl: '',
      primaryColor: '',
      footerText: '',
      browserTitle: '',
      poweredByVisible: true,
      loginTagline: '',
      loginHighlights: [
        { icon: '', text: '' },
        { icon: '', text: '' },
        { icon: '', text: '' },
      ],
      docsUrl: '',
      supportUrl: '',
      changelogUrl: '',
      hideVersion: false,
    })
  }, [])

  if (loading) {
    return <Box sx={{ p: 4, textAlign: 'center' }}><CircularProgress size={32} /></Box>
  }

  return (
    <Box sx={{ p: 3, maxWidth: 1600 }}>
      <Typography variant="h6" sx={{ mb: 0.5, fontWeight: 700 }}>
        <i className="ri-pantone-line" style={{ marginRight: 8, opacity: 0.7 }} />{' '}
        {moaviT("White Label / Branding", "화이트라벨 / 브랜딩")}
      </Typography>
      <Typography variant="body2" sx={{ mb: 3, color: 'text.secondary' }}>
        {currentTenant
          ? moaviT(`Customize the branding of the ${currentTenant.name} tenant. Replace the logo, name, colors and footer to match its brand.`, `${currentTenant.name} 테넌트의 브랜딩을 설정합니다. 로고, 이름, 색상, 푸터를 해당 브랜드에 맞게 바꿀 수 있습니다.`)
          : moaviT('Customize the application branding for your organization. Replace the logo, name, colors and footer to match your brand.', '조직에 맞게 애플리케이션 브랜딩을 설정합니다. 로고, 이름, 색상, 푸터를 브랜드에 맞게 바꿀 수 있습니다.')}
      </Typography>

      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}
      {success && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSuccess('')}>{success}</Alert>}

      {/* Master Switch */}
      <Card variant="outlined" sx={{ mb: 2 }}>
        <CardContent sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', py: 2, '&:last-child': { pb: 2 } }}>
          <Box>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>{/* MOAVI: 사용 스위치 강조 */}
              <i className="ri-toggle-line" style={{ marginRight: 8, opacity: 0.7 }} />{' '}
              {moaviT('Enable White Label', '화이트라벨 사용')}
            </Typography>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {moaviT("When enabled, your custom branding replaces the default MOAVI branding across the entire application.", "사용하면 애플리케이션 전체에서 기본 MOAVI 브랜딩 대신 설정한 브랜딩이 표시됩니다.")}
            </Typography>
            {!config.enabled && (
              <Typography variant='caption' sx={{ display: 'block', mt: 0.5, color: 'warning.main' }}>
                {moaviT('Off now: you can set everything below in advance. Turn it on and save to apply.', '지금은 꺼져 있음 — 아래 항목을 미리 설정해 두고, 켜고 저장하면 적용됩니다.')}
              </Typography>
            )}{/* MOAVI: 꺼져 있을 때 안내 */}
          </Box>
          <Switch
            checked={config.enabled}
            onChange={e => setConfig(prev => ({ ...prev, enabled: e.target.checked }))}
          />
        </CardContent>
      </Card>

      <Box className='moavi-wl-grid' sx={{ opacity: 1, pointerEvents: 'auto', /* MOAVI: 꺼져 있어도 미리 설정 (켜고 저장하면 적용) */ transition: 'opacity 0.3s' }}>
      {/* Application Name */}
      <Card variant="outlined" sx={{ mb: 2 }}>
        <CardContent>
          <Typography variant="subtitle2" sx={{ mb: 2, fontWeight: 600 }}>
            <i className="ri-text" style={{ marginRight: 8, opacity: 0.7 }} />{' '}
            {moaviT('Application Name', '애플리케이션 이름')}
          </Typography>
          <TextField
            fullWidth
            size="small"
            label={moaviT("App Name", "앱 이름")}
            placeholder="MOAVI"
            value={config.appName}
            onChange={e => setConfig(prev => ({ ...prev, appName: e.target.value }))}
            helperText={moaviT("Used in texts such as the footer and browser title. The sidebar and login logos change only with the logo images below.", "푸터·브라우저 제목 등 문구에 쓰입니다. 사이드바·로그인 화면의 로고는 아래 로고 이미지로 바꿉니다.")}
          />
          <TextField
            fullWidth
            size="small"
            label={moaviT("Browser Tab Title", "브라우저 탭 제목")}
            placeholder="MOAVI"
            value={config.browserTitle}
            onChange={e => setConfig(prev => ({ ...prev, browserTitle: e.target.value }))}
            sx={{ mt: 2 }}
            helperText={moaviT("Text shown in the browser tab. Leave empty to use the app name.", "브라우저 탭에 표시되는 문구입니다. 비워 두면 앱 이름을 사용합니다.")}
          />
        </CardContent>
      </Card>

      {/* Logos */}
      <Card variant="outlined" sx={{ mb: 2 }}>
        <CardContent>
          <Typography variant="subtitle2" sx={{ mb: 2, fontWeight: 600 }}>
            <i className="ri-image-line" style={{ marginRight: 8, opacity: 0.7 }} />{' '}
            {moaviT('Logos', '로고')}
          </Typography>

          {/* Sidebar Logo */}
          <Box sx={{ mb: 3 }}>
            <Typography variant="body2" sx={{ mb: 1, fontWeight: 500 }}>{moaviT('Sidebar Logo', '사이드바 로고')}</Typography>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <Box sx={{
                width: 120, height: 48, border: '1px dashed', borderColor: 'divider',
                borderRadius: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
                bgcolor: alpha(theme.palette.background.paper, 0.5), overflow: 'hidden',
              }}>
                {config.logoUrl ? (
                  <img src={config.logoUrl} alt="Logo" style={{ maxHeight: 40, maxWidth: 110, objectFit: 'contain' }} />
                ) : (
                  <Typography variant="caption" sx={{ color: 'text.disabled' }}>{moaviT('Default', '기본값')}</Typography>
                )}
              </Box>
              <Button size="small" variant="outlined" onClick={() => logoInputRef.current?.click()}
                disabled={uploading === 'logo'} startIcon={uploading === 'logo' ? <CircularProgress size={14} /> : <i className="ri-upload-line" />}>
                {moaviT('Upload', '업로드')}
              </Button>
              {config.logoUrl && (
                <Tooltip title={moaviT("Remove", "삭제")}>
                  <IconButton size="small" color="error" onClick={() => handleRemoveImage('logo')}>
                    <i className="ri-delete-bin-line" />
                  </IconButton>
                </Tooltip>
              )}
              <input ref={logoInputRef} type="file" hidden accept="image/png,image/jpeg,image/svg+xml,image/webp"
                onChange={e => handleUpload(e.target.files?.[0], 'logo')} />
            </Box>
            <Typography variant="caption" sx={{ color: 'text.secondary', mt: 0.5, display: 'block' }}>
              {moaviT("Recommended: 200x50px, PNG or SVG with transparent background", "권장: 200x50px, 투명 배경의 PNG 또는 SVG")}
            </Typography>
          </Box>

          <Divider sx={{ my: 2 }} />

          {/* Login Logo */}
          <Box sx={{ mb: 3 }}>
            <Typography variant="body2" sx={{ mb: 1, fontWeight: 500 }}>{moaviT('Login Page Logo', '로그인 화면 로고')}</Typography>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <Box sx={{
                width: 120, height: 48, border: '1px dashed', borderColor: 'divider',
                borderRadius: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
                bgcolor: alpha(theme.palette.background.paper, 0.5), overflow: 'hidden',
              }}>
                {config.loginLogoUrl ? (
                  <img src={config.loginLogoUrl} alt="Login Logo" style={{ maxHeight: 40, maxWidth: 110, objectFit: 'contain' }} />
                ) : (
                  <Typography variant="caption" sx={{ color: 'text.disabled' }}>{moaviT('Same as sidebar', '사이드바와 동일')}</Typography>
                )}
              </Box>
              <Button size="small" variant="outlined" onClick={() => loginLogoInputRef.current?.click()}
                disabled={uploading === 'loginLogo'} startIcon={uploading === 'loginLogo' ? <CircularProgress size={14} /> : <i className="ri-upload-line" />}>
                {moaviT('Upload', '업로드')}
              </Button>
              {config.loginLogoUrl && (
                <Tooltip title={moaviT("Remove", "삭제")}>
                  <IconButton size="small" color="error" onClick={() => handleRemoveImage('loginLogo')}>
                    <i className="ri-delete-bin-line" />
                  </IconButton>
                </Tooltip>
              )}
              <input ref={loginLogoInputRef} type="file" hidden accept="image/png,image/jpeg,image/svg+xml,image/webp"
                onChange={e => handleUpload(e.target.files?.[0], 'loginLogo')} />
            </Box>
            <Typography variant="caption" sx={{ color: 'text.secondary', mt: 0.5, display: 'block' }}>
              {moaviT("Optional. If not set, the sidebar logo is used on the login page.", "선택 사항입니다. 설정하지 않으면 로그인 화면에도 사이드바 로고가 쓰입니다.")}
            </Typography>
          </Box>

          <Divider sx={{ my: 2 }} />

          {/* Favicon */}
          <Box>
            <Typography variant="body2" sx={{ mb: 1, fontWeight: 500 }}>{moaviT('Favicon', '파비콘')}</Typography>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <Box sx={{
                width: 40, height: 40, border: '1px dashed', borderColor: 'divider',
                borderRadius: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
                bgcolor: alpha(theme.palette.background.paper, 0.5), overflow: 'hidden',
              }}>
                {config.faviconUrl ? (
                  <img src={config.faviconUrl} alt="Favicon" style={{ width: 32, height: 32, objectFit: 'contain' }} />
                ) : (
                  <Typography variant="caption" sx={{ color: 'text.disabled', fontSize: 10 }}>{moaviT('Default', '기본값')}</Typography>
                )}
              </Box>
              <Button size="small" variant="outlined" onClick={() => faviconInputRef.current?.click()}
                disabled={uploading === 'favicon'} startIcon={uploading === 'favicon' ? <CircularProgress size={14} /> : <i className="ri-upload-line" />}>
                {moaviT('Upload', '업로드')}
              </Button>
              {config.faviconUrl && (
                <Tooltip title={moaviT("Remove", "삭제")}>
                  <IconButton size="small" color="error" onClick={() => handleRemoveImage('favicon')}>
                    <i className="ri-delete-bin-line" />
                  </IconButton>
                </Tooltip>
              )}
              <input ref={faviconInputRef} type="file" hidden accept="image/png,image/svg+xml,image/x-icon,image/vnd.microsoft.icon"
                onChange={e => handleUpload(e.target.files?.[0], 'favicon')} />
            </Box>
            <Typography variant="caption" sx={{ color: 'text.secondary', mt: 0.5, display: 'block' }}>
              {moaviT("Recommended: 32x32px or 48x48px, PNG or ICO", "권장: 32x32px 또는 48x48px, PNG 또는 ICO")}
            </Typography>
          </Box>
        </CardContent>
      </Card>

      {/* Primary Color */}
      <Card variant="outlined" sx={{ mb: 2 }}>
        <CardContent>
          <Typography variant="subtitle2" sx={{ mb: 2, fontWeight: 600 }}>
            <i className="ri-palette-line" style={{ marginRight: 8, opacity: 0.7 }} />{' '}
            {moaviT('Primary Color', '기본 색상')}
          </Typography>
          <ColorPicker
            value={config.primaryColor}
            onChange={hex => setConfig(prev => ({ ...prev, primaryColor: hex }))}
            label={moaviT("Hex Color", "색상 코드 (Hex)")}
            placeholder="#7C4DFF"
            fallback={theme.palette.primary.main}
            onReset={() => setConfig(prev => ({ ...prev, primaryColor: '' }))}
            error={primaryColorInvalid}
          />
          {primaryColorInvalid ? (
            <Typography variant="caption" color="error" sx={{ mt: 1, display: 'block' }}>
              {moaviT("Enter a hex colour such as #00ECB2. The leading # is added for you if you leave it out.", "#00ECB2 같은 Hex 색상 코드를 입력하세요. 앞의 #은 생략해도 자동으로 붙습니다.")}
            </Typography>
          ) : (
            <Typography variant="caption" sx={{ color: 'text.secondary', mt: 1, display: 'block' }}>
              {moaviT("Overrides the primary color across the entire application (buttons, links, active states, etc.)", "애플리케이션 전체의 기본 색상(버튼, 링크, 선택 상태 등)을 바꿉니다.")}
            </Typography>
          )}
        </CardContent>
      </Card>

      {/* Footer */}
      <Card variant="outlined" sx={{ mb: 2 }}>
        <CardContent>
          <Typography variant="subtitle2" sx={{ mb: 2, fontWeight: 600 }}>
            <i className="ri-layout-bottom-line" style={{ marginRight: 8, opacity: 0.7 }} />{' '}
            {moaviT('Footer', '푸터')}
          </Typography>
          <TextField
            fullWidth
            size="small"
            label={moaviT("Footer Text", "푸터 문구")}
            placeholder={`© ${new Date().getFullYear()} ${config.appName || 'MOAVI'}`}
            value={config.footerText}
            onChange={e => setConfig(prev => ({ ...prev, footerText: e.target.value }))}
            helperText={moaviT("Custom footer text. Leave empty for default.", "푸터에 표시할 문구입니다. 비워 두면 기본 문구를 씁니다.")}
          />
          <FormControlLabel
            control={
              <Switch
                checked={config.poweredByVisible}
                onChange={e => setConfig(prev => ({ ...prev, poweredByVisible: e.target.checked }))}
              />
            }
            label={
              <Typography variant="body2">
                {moaviT("Show \"Powered by MOAVI\" in footer", "푸터에 \"Powered by MOAVI\" 표시")}
              </Typography>
            }
            sx={{ mt: 1.5 }}
          />
        </CardContent>
      </Card>

      {/* UI Elements Visibility */}
      <Card variant="outlined" sx={{ mb: 2 }}>
        <CardContent>
          <Typography variant="subtitle2" sx={{ mb: 2, fontWeight: 600 }}>
            <i className="ri-eye-off-line" style={{ marginRight: 8, opacity: 0.7 }} />
            {t('settings.whiteLabel.uiVisibility')}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {t('settings.whiteLabel.uiVisibilityDesc')}
          </Typography>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            {/* MOAVI: GitHub Stars 스위치 제거 (기능 자체를 숨김) */}
            <FormControlLabel
              control={<Switch checked={config.showDocs} onChange={e => setConfig(c => ({ ...c, showDocs: e.target.checked }))} />}
              label={<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><i className="ri-book-open-line" style={{ fontSize: 16, opacity: 0.6 }} /><Typography variant="body2">{t('settings.whiteLabel.showDocs')}</Typography></Box>}
            />
            {/* MOAVI: 새로운 기능 스위치 제거 (기능 자체를 숨김) */}
            <FormControlLabel
              control={<Switch checked={config.showSubscription} onChange={e => setConfig(c => ({ ...c, showSubscription: e.target.checked }))} />}
              label={<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><i className="ri-vip-crown-line" style={{ fontSize: 16, opacity: 0.6 }} /><Typography variant="body2">{t('settings.whiteLabel.showSubscription')}</Typography></Box>}
            />
          </Box>
        </CardContent>
      </Card>

      {/* Preview */}
      <Card variant="outlined" sx={{ mb: 2, bgcolor: alpha(theme.palette.primary.main, 0.03) }}>
        <CardContent>
          <Typography variant="subtitle2" sx={{ mb: 2, fontWeight: 600 }}>
            <i className="ri-eye-line" style={{ marginRight: 8, opacity: 0.7 }} />{' '}
            {moaviT('Preview', '미리보기')}
          </Typography>
          <Box sx={{
            p: 2, borderRadius: 1, bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider',
          }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2 }}>
              {config.logoUrl ? (
                <img src={config.logoUrl} alt="" style={{ height: 28, objectFit: 'contain' }} />
              ) : (
                <Box sx={{ width: 28, height: 22, bgcolor: 'primary.main', borderRadius: 0.5, opacity: 0.7 }} />
              )}
              <Typography variant="subtitle1" sx={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                {config.appName || 'MOAVI'}
              </Typography>
            </Box>
            <Divider sx={{ my: 1.5 }} />
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {config.footerText || `© ${new Date().getFullYear()} ${config.appName || 'MOAVI'}`}
              {config.poweredByVisible && config.appName && config.appName !== 'MOAVI' && (
                <span style={{ marginLeft: 8, color: 'var(--mui-palette-text-secondary)' }}>Powered by MOAVI</span>
              )}
            </Typography>
          </Box>
        </CardContent>
      </Card>

      {/* Login page customization */}
      <Card variant='outlined' sx={{ mb: 2 }}>
        <CardContent>
          <Typography variant='subtitle2' sx={{ mb: 2, fontWeight: 600 }}>
            <i className='ri-login-circle-line' style={{ marginRight: 8, opacity: 0.7 }} />{' '}
            {moaviT('Login page', '로그인 화면')}
          </Typography>
          <Typography variant='caption' sx={{ display: 'block', mb: 2, color: 'text.secondary' }}>
            {moaviT("Customize the brand panel of the login page. Leave fields empty to fall back to defaults.", "로그인 화면의 브랜드 영역을 설정합니다. 비워 둔 항목은 기본값을 씁니다.")}
          </Typography>

          <TextField
            fullWidth
            size='small'
            label={moaviT('Tagline', '소개 문구')}
            value={config.loginTagline}
            onChange={e => setConfig(prev => ({ ...prev, loginTagline: e.target.value }))}
            helperText={moaviT('One short sentence shown next to the logo on the login page.', '로그인 화면 로고 아래에 표시되는 짧은 문장입니다.')}
            sx={{ mb: 2 }}
          />

          <Divider sx={{ my: 2 }} />

          <TextField
            fullWidth size='small' label={moaviT('Docs URL', '문서 URL')}
            placeholder='https://docs.example.com'
            value={config.docsUrl}
            onChange={e => setConfig(prev => ({ ...prev, docsUrl: e.target.value }))}
            sx={{ mb: 2 }}
            helperText={moaviT('Shown in the login footer. Hidden if empty.', '로그인 화면 하단에 표시됩니다. 비워 두면 숨겨집니다.')}
          />
          <TextField
            fullWidth size='small' label={moaviT('Support URL', '지원 URL')}
            placeholder='https://support.example.com or mailto:support@example.com'
            value={config.supportUrl}
            onChange={e => setConfig(prev => ({ ...prev, supportUrl: e.target.value }))}
            sx={{ mb: 2 }}
            helperText={moaviT('Shown in the login footer. Hidden if empty.', '로그인 화면 하단에 표시됩니다. 비워 두면 숨겨집니다.')}
          />
          <TextField
            fullWidth size='small' label={moaviT('Changelog URL', '변경 이력 URL')}
            placeholder='https://example.com/changelog'
            value={config.changelogUrl}
            onChange={e => setConfig(prev => ({ ...prev, changelogUrl: e.target.value }))}
            sx={{ mb: 2 }}
            helperText={moaviT('Makes the version label clickable in the footer. Hidden if empty.', '하단의 버전 표시를 누르면 이 주소로 이동합니다. 비워 두면 링크가 없습니다.')}
          />

          <FormControlLabel
            control={
              <Switch
                checked={config.hideVersion}
                onChange={e => setConfig(prev => ({ ...prev, hideVersion: e.target.checked }))}
              />
            }
            label={moaviT('Hide version label in the login footer', '로그인 화면 하단의 버전 표시 숨기기')}
          />
        </CardContent>
      </Card>

      </Box>

      {/* Actions */}
      <Box sx={{ display: 'flex', gap: 2, justifyContent: 'flex-end', position: 'sticky', bottom: 0, zIndex: 2, py: 1.5, mt: 1, bgcolor: 'background.paper', borderTop: 1, borderColor: 'divider' }}>{/* MOAVI: 저장 버튼 항상 보이게 */}
        <Button variant="outlined" color="secondary" onClick={handleReset} startIcon={<i className="ri-refresh-line" />}>
          {moaviT('Reset to Default', '기본값으로 초기화')}
        </Button>
        <Button variant="contained" onClick={handleSave} disabled={saving || primaryColorInvalid}
          startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <i className="ri-save-line" />}>
          {moaviT('Save Changes', '변경 사항 저장')}
        </Button>
      </Box>
      <DeleteConfirmDialog
        open={removeTarget !== null}
        title={moaviT('Remove image', '이미지 삭제')}
        message={removeTarget ? moaviT(`Remove the ${imageLabel(removeTarget)}? The default image is used instead.`, `'${imageLabel(removeTarget)}' 이미지를 삭제할까요? 삭제하면 기본 이미지가 쓰입니다.`) : ''}
        busy={removing}
        error={removeError}
        onConfirm={confirmRemoveImage}
        onClose={() => setRemoveTarget(null)}
      />
    </Box>
  )
}
