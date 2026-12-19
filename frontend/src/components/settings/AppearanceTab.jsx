'use client'

import { useState, useMemo } from 'react'
import { useLocale, useTranslations } from 'next-intl'

import {
  Box,
  Button,
  Chip,
  Collapse,
  MenuItem,
  Slider,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  alpha
} from '@mui/material'

import { useSettings } from '@core/hooks/useSettings'
import { SettingActionBar, SettingColumns, SettingRow, SettingSection, SmallSelect, SwitchRow } from '@/components/moavi/SettingLayout' // MOAVI: 두 칸 배치
import globalThemesConfig, {
  themeCategories,
  densityConfig,
  borderRadiusPresets,
  getGlobalTheme
} from '@configs/globalThemesConfig'
import lightBackgroundConfig from '@configs/lightBackgroundConfig'
import { INVENTORY_TAG_STYLE_OPTIONS, DEFAULT_INVENTORY_TAG_STYLE } from '@configs/inventoryTagStyleConfig'
import BasemapCard from '@components/settings/BasemapCard'
import { tagColorFallback } from '@/contexts/TagColorContext'

/* ==================== Theme Button ==================== */

// MOAVI: 큰 미리보기 카드 대신 작은 단추 — 누르면 화면 전체가 바로 바뀌므로 그것이 미리보기
function ThemeButton({ themeConfig, selected, onSelect, title }) {
  return (
    <Button
      size='small'
      variant='outlined'
      color={selected ? 'primary' : 'secondary'}
      aria-pressed={selected}
      title={title}
      onClick={() => onSelect(themeConfig.id)}
      startIcon={<Box component='span' sx={{ width: 12, height: 12, borderRadius: '50%', border: 1, borderColor: 'divider', bgcolor: themeConfig.preview.accent }} />}
      endIcon={selected ? <i className='ri-check-line' /> : undefined}
      sx={{ textTransform: 'none', color: 'text.primary', ...(selected && { bgcolor: t => alpha(t.palette.primary.main, 0.08) }) }}
    >
      {themeConfig.name}
    </Button>
  )
}

/* ==================== Inventory Tag Style Preview ==================== */

// Two sample tags drawn the way the inventory draws them, so the shape is read
// off the button itself rather than off its label. Sizes are copied from the
// tree rows in inventory/components/VmItem.tsx.
const SAMPLE_TAGS = ['prod', 'web']

function TagStylePreview({ shape }) {
  const iconFor = shape === 'auto' ? 'ri-server-line' : shape === 'none' ? 'ri-eye-off-line' : null

  return (
    <Box sx={{ height: 18, display: 'flex', alignItems: 'center', gap: 0.5, pointerEvents: 'none' }}>
      {iconFor ? (
        <i className={iconFor} style={{ fontSize: 15, opacity: 0.7 }} />
      ) : (
        SAMPLE_TAGS.map(tag => {
          const bg = tagColorFallback(tag)

          if (shape === 'circle') return <Box key={tag} sx={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: bg }} />

          if (shape === 'dense') return <Box key={tag} sx={{ width: 12, height: 8, backgroundColor: bg }} />

          return (
            <Chip
              key={tag}
              label={tag}
              size='small'
              sx={{ height: 16, fontSize: 9, borderRadius: 0.5, backgroundColor: bg, color: '#fff', fontWeight: 600, '& .MuiChip-label': { px: 0.5 } }}
            />
          )
        })
      )}
    </Box>
  )
}

/* ==================== Main AppearanceTab Component ==================== */

export default function AppearanceTab() {
  const t = useTranslations()
  const en = useLocale() === 'en'
  const { settings, updateSettings, resetSettings } = useSettings()
  const [message, setMessage] = useState(null)
  const [selectedCategory, setSelectedCategory] = useState('all')
  const [showAdvanced, setShowAdvanced] = useState(false)

  // Filter themes by category
  const filteredThemes = useMemo(() => {
    if (selectedCategory === 'all') return globalThemesConfig
    
return globalThemesConfig.filter(t => t.category === selectedCategory)
  }, [selectedCategory])

  // Get current theme config
  const currentThemeConfig = useMemo(() => {
    return getGlobalTheme(settings.globalTheme || 'default')
  }, [settings.globalTheme])

  const showMessage = (type, text) => { setMessage({ type, text }); setTimeout(() => setMessage(null), 3000) }

  // Handlers - all changes are automatically persisted via updateSettings
  const handleModeChange = (e, newMode) => {
    if (newMode !== null) {
      updateSettings({ mode: newMode })
      showMessage('success', t('settings.savedSuccess'))
    }
  }

  const handleGlobalThemeChange = (themeId) => {
    updateSettings({ globalTheme: themeId })
    showMessage('success', t('settings.savedSuccess'))
  }

  const handleLayoutChange = (e, newLayout) => {
    if (newLayout !== null) updateSettings({ layout: newLayout })
  }

  const handleLightBackgroundChange = (bgId) => {
    updateSettings({ lightBackground: bgId })
    showMessage('success', t('settings.savedSuccess'))
  }

  const handleDensityChange = (e, newDensity) => {
    if (newDensity !== null) {
      updateSettings({ density: newDensity })
      showMessage('success', t('settings.savedSuccess'))
    }
  }

  const handleCustomBorderRadiusChange = (e, newValue) => {
    updateSettings({ customBorderRadius: newValue })
  }

  const handleBlurIntensityChange = (e, newValue) => {
    updateSettings({ blurIntensity: newValue })
  }

  const handleInventoryTagStyleChange = (e, newStyle) => {
    if (newStyle !== null) {
      updateSettings({ inventoryTagStyle: newStyle })
      showMessage('success', t('settings.savedSuccess'))
    }
  }

  const handleReset = () => {
    resetSettings()
    showMessage('info', t('common.reset'))
  }

  const saved = () => showMessage('success', t('settings.savedSuccess'))
  const groupSx = { '& .MuiToggleButton-root': { py: 0.75, px: 2.5, gap: 1, textTransform: 'none', whiteSpace: 'nowrap' } }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }} data-testid='appearance-settings'>
      <SettingColumns>
        {/* 화면 */}
        <SettingSection icon='ri-contrast-2-line' title={en ? 'Screen' : '화면'}>
          <SettingRow label={t('settings.displayMode')} help={t('settings.systemModeDesc')}>
            <ToggleButtonGroup value={settings.mode} exclusive onChange={handleModeChange} size='small' sx={groupSx}>
              <ToggleButton value='light'><i className='ri-sun-line' />{t('settings.light')}</ToggleButton>
              <ToggleButton value='dark'><i className='ri-moon-line' />{t('settings.dark')}</ToggleButton>
              <ToggleButton value='system'><i className='ri-computer-line' />{t('settings.system')}</ToggleButton>
            </ToggleButtonGroup>
          </SettingRow>

          <SettingRow label={t('settings.backgroundTint')} hint={t('settings.lightModeOnly')} help={t('settings.backgroundTintDesc')}>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              {lightBackgroundConfig.map(bg => {
                const isSelected = (settings.lightBackground || 'neutral') === bg.id

                return (
                  <Box
                    key={bg.id} component='button' type='button' title={t(bg.nameKey)} aria-label={t(bg.nameKey)} aria-pressed={isSelected}
                    onClick={() => handleLightBackgroundChange(bg.id)}
                    sx={{
                      width: 30, height: 30, p: 0, cursor: 'pointer', position: 'relative', borderRadius: 1, border: '2px solid',
                      borderColor: isSelected ? 'primary.main' : 'divider', backgroundColor: bg.preview.bg, '&:hover': { borderColor: 'primary.main' }
                    }}
                  >
                    <Box component='span' sx={{ position: 'absolute', inset: '7px 5px 5px', backgroundColor: bg.preview.card, borderRadius: 0.5, boxShadow: '0 1px 3px rgba(0,0,0,0.2)' }} />
                  </Box>
                )
              })}
            </Box>
          </SettingRow>

          <SettingRow label={t('settings.sidebarMenu')}>
            <ToggleButtonGroup value={settings.layout} exclusive onChange={handleLayoutChange} size='small' sx={groupSx}>
              <ToggleButton value='vertical'><i className='ri-layout-left-line' />{t('settings.expanded')}</ToggleButton>
              <ToggleButton value='collapsed'><i className='ri-layout-left-2-line' />{t('settings.collapsed')}</ToggleButton>
              {/* MOAVI: 가로 레이아웃 제외 */}
            </ToggleButtonGroup>
          </SettingRow>

          <SwitchRow label={t('settings.semiDarkMenu')} help={t('settings.semiDarkMenuDesc')}
            checked={settings.semiDark || false} onChange={v => updateSettings({ semiDark: v })} />
        </SettingSection>

        {/* 데이터 표시 */}
        <SettingSection icon='ri-refresh-line' title={en ? 'Data display' : '데이터 표시'}>
          <SettingRow label={t('settings.dataRefresh')} help={t('settings.dataRefreshDescription')}>
            <SmallSelect label={t('settings.dataRefresh')} width={180} value={settings.refreshInterval ?? 30}
              onChange={v => { updateSettings({ refreshInterval: v }); saved() }}>
              <MenuItem value={5}>5s</MenuItem>
              <MenuItem value={10}>10s</MenuItem>
              <MenuItem value={30}>30s {t('settings.refreshDefault')}</MenuItem>
              <MenuItem value={60}>1 min</MenuItem>
              <MenuItem value={300}>5 min</MenuItem>
              <MenuItem value={0}>{t('settings.refreshOff')}</MenuItem>
            </SmallSelect>
          </SettingRow>

          <SettingRow label={t('settings.inventoryTagStyle.title')} help={`${t('settings.inventoryTagStyle.desc')} ${t('settings.inventoryTagStyle.autoHint')}`}>
            <ToggleButtonGroup
              value={settings.inventoryTagStyle || DEFAULT_INVENTORY_TAG_STYLE}
              exclusive
              onChange={handleInventoryTagStyleChange}
              size='small'
              sx={{ ...groupSx, '& .MuiToggleButton-root': { ...groupSx['& .MuiToggleButton-root'], px: 1.5, flexDirection: 'column', gap: 0 } }}
            >
              {INVENTORY_TAG_STYLE_OPTIONS.map(option => (
                <ToggleButton key={option.id} value={option.id}>
                  <TagStylePreview shape={option.id} />
                  <span>{t(option.labelKey)}</span>
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </SettingRow>

          {/* Fond de carte (issue #960), enregistré à part */}
          <BasemapCard />

          <SettingRow label={t('settings.advancedCustomization')}>
            <Button
              size='small' color='secondary' aria-expanded={showAdvanced} onClick={() => setShowAdvanced(!showAdvanced)}
              endIcon={<i className={showAdvanced ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'} />}
            >
              {showAdvanced ? (en ? 'Collapse' : '접기') : (en ? 'Expand' : '펼치기')}
            </Button>
          </SettingRow>
          <Collapse in={showAdvanced} unmountOnExit>
              <SettingRow label={t('settings.fontSize')} labelWidth={150}>
                <Box sx={{ flex: 1, px: 2 }}>
                  <Slider
                    size='small' aria-label={t('settings.fontSize')} value={settings.fontSize ?? 14} onChange={(e, v) => updateSettings({ fontSize: v })}
                    min={12} max={18} step={1} marks={[{ value: 12 }, { value: 14 }, { value: 16 }, { value: 18 }]}
                    valueLabelDisplay='auto' valueLabelFormat={v => `${v}px`} sx={{ display: 'block', my: 1 }}
                  />
                </Box>
                <Typography variant='caption' color='text.secondary' sx={{ width: 40, textAlign: 'right' }}>{settings.fontSize ?? 14}px</Typography>
              </SettingRow>
              <SettingRow label={t('settings.uiScale')} help={t('settings.uiScaleDesc')} labelWidth={150}>
                <Box sx={{ flex: 1, px: 2 }}>
                  <Slider
                    size='small' aria-label={t('settings.uiScale')} value={settings.uiScale ?? 100} onChange={(e, v) => updateSettings({ uiScale: v })}
                    min={80} max={120} step={5} marks={[{ value: 80 }, { value: 100 }, { value: 120 }]}
                    valueLabelDisplay='auto' valueLabelFormat={v => `${v}%`} sx={{ display: 'block', my: 1 }}
                  />
                </Box>
                <Typography variant='caption' color='text.secondary' sx={{ width: 40, textAlign: 'right' }}>{settings.uiScale ?? 100}%</Typography>
              </SettingRow>
              <SettingRow label={t('settings.interfaceDensity')} help={t(densityConfig[settings.density || 'comfortable']?.descriptionKey)}>
                <ToggleButtonGroup value={settings.density || 'comfortable'} exclusive onChange={handleDensityChange} size='small' sx={groupSx}>
                  {Object.entries(densityConfig).map(([key, config]) => <ToggleButton key={key} value={key}>{t(config.labelKey)}</ToggleButton>)}
                </ToggleButtonGroup>
              </SettingRow>
              <SettingRow label={t('settings.borderRadiusGlobal')} labelWidth={150}>
                <Box sx={{ flex: 1, px: 2 }}>
                  <Slider
                    size='small' aria-label={t('settings.borderRadiusGlobal')} value={settings.customBorderRadius ?? currentThemeConfig.styles.card.borderRadius} onChange={handleCustomBorderRadiusChange}
                    min={0} max={24} step={1} marks={borderRadiusPresets.map(p => ({ value: p.value }))}
                    valueLabelDisplay='auto' valueLabelFormat={v => `${v}px`} sx={{ display: 'block', my: 1 }}
                  />
                </Box>
                <Typography variant='caption' color='text.secondary' sx={{ width: 40, textAlign: 'right' }}>{settings.customBorderRadius ?? currentThemeConfig.styles.card.borderRadius}px</Typography>
              </SettingRow>
              {/* Blur intensity (for Glassmorphism) */}
              {settings.globalTheme === 'glassmorphism' && (
              <SettingRow label={t('settings.blurIntensity')} help={t('settings.blurIntensityDesc')} labelWidth={150}>
                <Box sx={{ flex: 1, px: 2 }}>
                  <Slider
                    size='small' aria-label={t('settings.blurIntensity')} value={settings.blurIntensity ?? 12} onChange={handleBlurIntensityChange}
                    min={0} max={24} step={1} marks={[{ value: 0 }, { value: 12 }, { value: 24 }]}
                    valueLabelDisplay='auto' valueLabelFormat={v => `${v}px`} sx={{ display: 'block', my: 1 }}
                  />
                </Box>
                <Typography variant='caption' color='text.secondary' sx={{ width: 40, textAlign: 'right' }}>{settings.blurIntensity ?? 12}px</Typography>
              </SettingRow>
              )}
          </Collapse>
        </SettingSection>
      </SettingColumns>

      {/* 비주얼 스타일 */}
      <SettingSection
        icon='ri-palette-line' title={t('settings.visualStyle')} desc={t('settings.visualStyleDesc')}
        action={
          <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
            {themeCategories.map(cat => (
              <Chip key={cat.id} label={t(cat.nameKey)} size='small' variant={selectedCategory === cat.id ? 'filled' : 'outlined'} color={selectedCategory === cat.id ? 'primary' : 'default'} onClick={() => setSelectedCategory(cat.id)} />
            ))}
          </Box>
        }
      >
        <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', px: 3, py: 1.5 }}>
          {filteredThemes.map(conf => (
            <ThemeButton key={conf.id} themeConfig={conf} title={t(conf.descriptionKey)} selected={(settings.globalTheme || 'default') === conf.id} onSelect={handleGlobalThemeChange} />
          ))}
        </Box>
      </SettingSection>

      <SettingActionBar note={
        <span role='status'>
          {message ? message.text : en ? 'Changes save automatically. Only the map background has its own Save.' : '바꾸면 자동으로 저장됩니다. 지도 배경만 저장을 눌러야 합니다.'}
        </span>
      }>
        <Button variant='outlined' color='error' startIcon={<i className='ri-refresh-line' />} onClick={handleReset}>
          {en ? 'Reset to defaults' : '기본값으로 초기화'}
        </Button>
      </SettingActionBar>
    </Box>
  )
}
