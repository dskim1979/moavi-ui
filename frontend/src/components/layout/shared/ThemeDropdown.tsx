'use client'

// React Imports
import { MT } from '@/components/moavi/MT' // MOAVI: 영어로 박힌 문구의 한국어 표시
import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'

// MUI Imports
import Tooltip from '@mui/material/Tooltip'
import IconButton from '@mui/material/IconButton'
import Popper from '@mui/material/Popper'
import Fade from '@mui/material/Fade'
import Paper from '@mui/material/Paper'
import ClickAwayListener from '@mui/material/ClickAwayListener'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import Divider from '@mui/material/Divider'

// Config Imports
import primaryColorConfig from '@configs/primaryColorConfig'

// Hook Imports
import { useSettings } from '@core/hooks/useSettings'
import { useBranding } from '@/contexts/BrandingContext'

// Type Imports
import type { ThemeMode } from '@configs/themeConfig'

// Noms des thèmes pour l'affichage (réutilisé par le widget Logo du thème)
export const themeNames: Record<string, { name: string; icon: string }> = {
  'primary-1': { name: 'MOAVI', icon: 'proxmox-logo' },
  'primary-2': { name: 'Ocean', icon: 'ri-water-flash-fill' },
  'primary-3': { name: 'Cherry', icon: 'ri-heart-fill' },
  'primary-4': { name: 'Sunrise', icon: 'ri-sun-fill' },
  'primary-5': { name: 'Azure', icon: 'ri-cloud-fill' },
  'primary-6': { name: 'Lavender', icon: 'ri-flower-fill' },
  'primary-7': { name: 'Emerald', icon: 'ri-leaf-fill' },
  'primary-8': { name: 'Ruby', icon: 'ri-vip-diamond-fill' },
  'primary-9': { name: 'Cyan', icon: 'ri-drop-fill' },
  'primary-10': { name: 'Amber', icon: 'ri-flashlight-fill' },
  'primary-11': { name: 'Violet', icon: 'ri-magic-fill' },
  'primary-12': { name: 'Mint', icon: 'ri-seedling-fill' },
}

// Composant logo Proxcenter SVG (même style que la sidebar)
interface ThemeIconProps {
  icon: string
  size?: number
  color?: string
  chevronColor?: string
}

const ProxcenterLogo = ({ size = 14, color = '#1668E3', chevronColor }: Omit<ThemeIconProps, 'icon'>) => {
  const height = (size * 170) / 220


return (
    <svg
      width={size}
      height={height}
      viewBox="0 0 220 170"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ display: 'block' }}
    >
      <path
        d='M 20 160 L 20 12 L 48 12 L 110 92 L 172 12 L 200 12 L 200 160 L 172 160 L 172 58 L 110 138 L 48 58 L 48 160 Z'
        fill={color}
      />
      <path
        d='M 0 0'
        fill={chevronColor || 'currentColor'}
      />
    </svg>
  )
}

// Fonction pour rendre l'icône (soit Proxcenter logo, soit Remix Icon)
const ThemeIcon = ({ icon, size = 14, color, chevronColor }: ThemeIconProps) => {
  if (icon === 'proxmox-logo') {
    return <ProxcenterLogo size={size} color={color} chevronColor={chevronColor} />
  }


return <i className={icon} style={{ fontSize: size, color }} />
}

const ThemeDropdown = () => {
  // States
  const [open, setOpen] = useState(false)
  const [tooltipOpen, setTooltipOpen] = useState(false)

  // Refs
  const anchorRef = useRef<HTMLButtonElement>(null)

  // Hooks
  const { settings, updateSettings } = useSettings()
  const { branding } = useBranding()
  const t = useTranslations('navbar')
  const brandingHasPrimaryColor = !!branding.primaryColor

  const handleClose = () => {
    setOpen(false)
    setTooltipOpen(false)
  }

  const handleToggle = () => {
    setOpen(prevOpen => !prevOpen)
  }

  const handleModeSwitch = (mode: ThemeMode) => {
    if (settings.mode !== mode) {
      updateSettings({ mode: mode })
    }
  }

  const handleColorSwitch = (color: string) => {
    if (settings.primaryColor !== color) {
      updateSettings({ primaryColor: color })
    }
  }

  const getModeIcon = () => {
    if (settings.mode === 'system') {
      return 'ri-computer-line'
    } else if (settings.mode === 'dark') {
      return 'ri-moon-clear-line'
    } else {
      return 'ri-sun-line'
    }
  }

  // Trouver le thème actuel
  const currentTheme = primaryColorConfig.find(c => c.main === settings.primaryColor) || primaryColorConfig[0]

  return (
    <>
      <Tooltip
        title={t('theme')}
        onOpen={() => setTooltipOpen(true)}
        onClose={() => setTooltipOpen(false)}
        open={open ? false : tooltipOpen ? true : false}
      >
        <IconButton ref={anchorRef} onClick={handleToggle} sx={{ color: 'text.primary' }}>
          <i className={getModeIcon()} />
        </IconButton>
      </Tooltip>
      <Popper
        open={open}
        transition
        placement='bottom-end'
        anchorEl={anchorRef.current}
        className='min-is-[240px] !mbs-4'
        sx={{ zIndex: 1400 }}
      >
        {({ TransitionProps, placement }) => (
          <Fade
            {...TransitionProps}
            style={{ transformOrigin: placement === 'bottom-end' ? 'right top' : 'left top' }}
          >
            <Paper
              className={settings.skin === 'bordered' ? 'border shadow-none' : 'shadow-lg'}
              elevation={8}
              sx={{ p: 2, bgcolor: 'background.paper' }}
            >
              <ClickAwayListener onClickAway={handleClose}>
                <Box>
                  {/* Section Mode */}
                  <Typography variant="caption" sx={{ fontWeight: 700, color: 'text.secondary', textTransform: 'uppercase', letterSpacing: 1 }}>
                    <MT>Mode</MT>
                  </Typography>
                  <Box sx={{ display: 'flex', gap: 1, mt: 1, mb: 2 }}>
                    <IconButton
                      size="small"
                      onClick={() => handleModeSwitch('light')}
                      sx={{
                        border: '2px solid',
                        borderColor: settings.mode === 'light' ? 'primary.main' : 'divider',
                        bgcolor: settings.mode === 'light' ? 'primary.lightOpacity' : 'transparent',
                        color: settings.mode === 'light' ? 'primary.main' : 'text.primary',
                        '&:hover': { bgcolor: 'action.hover' }
                      }}
                    >
                      <i className='ri-sun-line' />
                    </IconButton>
                    <IconButton
                      size="small"
                      onClick={() => handleModeSwitch('dark')}
                      sx={{
                        border: '2px solid',
                        borderColor: settings.mode === 'dark' ? 'primary.main' : 'divider',
                        bgcolor: settings.mode === 'dark' ? 'primary.lightOpacity' : 'transparent',
                        color: settings.mode === 'dark' ? 'primary.main' : 'text.primary',
                        '&:hover': { bgcolor: 'action.hover' }
                      }}
                    >
                      <i className='ri-moon-clear-line' />
                    </IconButton>
                    <IconButton
                      size="small"
                      onClick={() => handleModeSwitch('system')}
                      sx={{
                        border: '2px solid',
                        borderColor: settings.mode === 'system' ? 'primary.main' : 'divider',
                        bgcolor: settings.mode === 'system' ? 'primary.lightOpacity' : 'transparent',
                        color: settings.mode === 'system' ? 'primary.main' : 'text.primary',
                        '&:hover': { bgcolor: 'action.hover' }
                      }}
                    >
                      <i className='ri-computer-line' />
                    </IconButton>
                  </Box>

                  {!brandingHasPrimaryColor && (
                    <>
                      <Divider sx={{ my: 1.5 }} />

                      {/* Section Couleurs */}
                      <Typography variant="caption" sx={{ fontWeight: 700, color: 'text.secondary', textTransform: 'uppercase', letterSpacing: 1 }}>
                        <MT>Couleur</MT>
                      </Typography>
                      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, mt: 1 }}>
                        {primaryColorConfig.map((color) => {
                          const isSelected = settings.primaryColor === color.main
                          const themeInfo = themeNames[color.name] || { name: color.name, icon: 'ri-palette-fill' }
                          const isProxmox = themeInfo.icon === 'proxmox-logo'

                          return (
                            <Box
                              key={color.name}
                              onClick={() => handleColorSwitch(color.main)}
                              sx={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 1.5,
                                p: 1,
                                borderRadius: 1,
                                cursor: 'pointer',
                                border: '2px solid',
                                borderColor: isSelected ? color.main : 'transparent',
                                bgcolor: isSelected ? `${color.main}18` : 'transparent',
                                '&:hover': {
                                  bgcolor: `${color.main}12`,
                                },
                                transition: 'all 0.2s ease'
                              }}
                            >
                              {isProxmox ? (

                                // Logo Proxmox sans fond rond
                                <Box
                                  sx={{
                                    width: 28,
                                    height: 28,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                  }}
                                >
                                  <ThemeIcon icon={themeInfo.icon} size={24} color={color.main} chevronColor={settings.mode === 'dark' || (settings.mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches) ? '#e0e0e0' : '#333'} />
                                </Box>
                              ) : (

                                // Autres thèmes avec fond rond
                                <Box
                                  sx={{
                                    width: 28,
                                    height: 28,
                                    borderRadius: '50%',
                                    bgcolor: color.main,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    color: '#fff',
                                    fontSize: 14,
                                    boxShadow: isSelected ? `0 0 0 3px ${color.main}40` : 'none',
                                    transition: 'all 0.2s ease'
                                  }}
                                >
                                  <ThemeIcon icon={themeInfo.icon} size={14} color="#fff" />
                                </Box>
                              )}
                              <Typography
                                variant="body2"
                                sx={{
                                  fontWeight: isSelected ? 700 : 500,
                                  color: isSelected ? color.main : 'text.primary'
                                }}
                              >
                                {themeInfo.name}
                              </Typography>
                              {isSelected && (
                                <i className='ri-check-line' style={{ marginLeft: 'auto', color: color.main }} />
                              )}
                            </Box>
                          )
                        })}
                      </Box>
                    </>
                  )}
                </Box>
              </ClickAwayListener>
            </Paper>
          </Fade>
        )}
      </Popper>
    </>
  )
}

export default ThemeDropdown