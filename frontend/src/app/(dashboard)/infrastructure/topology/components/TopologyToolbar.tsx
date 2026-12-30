'use client'

import {
  Box,
  Button,
  MenuItem,
  Select,
  Slider,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  IconButton,
  Typography,
} from '@mui/material'
import { useTranslations } from 'next-intl'
import { useReactFlow, getNodesBounds, getViewportForBounds } from '@xyflow/react'

import type { TopologyFilters } from '../types'
import { useLocale as moaviUseLocale } from 'next-intl' // MOAVI
import { drawLegendOnPng, topoLegend } from '@/lib/moavi/ipmac/topoLegend' // MOAVI: PNG 범례
import { exportNetDocPng } from '@/lib/moavi/ipmac/netDoc' // MOAVI: 문서식 구성도

interface TopologyToolbarProps {
  filters: TopologyFilters
  onChange: (filters: TopologyFilters) => void
}

export default function TopologyToolbar({ filters, onChange }: TopologyToolbarProps) {
  const tr = useTranslations('topologyGlance')
  const t = useTranslations('topology')
  const { fitView, getNodes, getEdges } = useReactFlow()
  const moaviEn = moaviUseLocale() !== 'ko' // MOAVI: PNG 범례 글자

  const isNetworkView = filters.viewMode === 'network'
  const isGeoView = filters.viewMode === 'geo'

  // Patch CSSStyleDeclaration.font to prevent html-to-image crash on SVG elements
  const patchFontProperty = () => {
    const desc = Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, 'font')
    if (!desc || !desc.get) return null
    const originalGet = desc.get
    Object.defineProperty(CSSStyleDeclaration.prototype, 'font', {
      get() {
        try {
          const val = originalGet.call(this)
          return val || ''
        } catch {
          return ''
        }
      },
      set: desc.set,
      enumerable: desc.enumerable,
      configurable: true,
    })
    return originalGet
  }

  const restoreFontProperty = (originalGet: (() => string) | null) => {
    if (!originalGet) return
    const desc = Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, 'font')
    Object.defineProperty(CSSStyleDeclaration.prototype, 'font', {
      get: originalGet,
      set: desc?.set,
      enumerable: desc?.enumerable,
      configurable: true,
    })
  }

  const getExportParams = () => {
    const nodes = getNodes()
    if (nodes.length === 0) return null
    const bounds = getNodesBounds(nodes)
    const padding = 80
    const imageWidth = bounds.width + padding * 2
    const imageHeight = bounds.height + padding * 2
    const vp = getViewportForBounds(bounds, imageWidth, imageHeight, 0.5, 2, padding)
    const flowEl = document.getElementById(isNetworkView ? 'network-flow' : 'infra-flow')?.querySelector('.react-flow__viewport') as HTMLElement
    if (!flowEl) return null
    return { flowEl, imageWidth, imageHeight, vp }
  }

  const captureOpts = (flowEl: HTMLElement, w: number, h: number, vp: { x: number; y: number; zoom: number }) => ({
    backgroundColor: '#1e1e2d',
    width: w,
    height: h,
    pixelRatio: 2,
    style: {
      width: `${w}px`,
      height: `${h}px`,
      transform: `translate(${vp.x}px, ${vp.y}px) scale(${vp.zoom})`,
    },
    filter: (node: any) => {
      if (node instanceof HTMLElement) {
        const cls = node.className || ''
        if (typeof cls === 'string' && (cls.includes('react-flow__minimap') || cls.includes('react-flow__controls') || cls.includes('react-flow__panel'))) {
          return false
        }
      }
      return true
    },
  })

  const handleExport = async () => {
    if (!isNetworkView && !filters.groupByVlan && !filters.groupByTag) { // MOAVI: 문서식 네트워크 구성도
      try { await exportNetDocPng(getNodes(), getEdges(), moaviEn) } catch (e) { console.error('[PNG export] Error:', e) }

      return
    }

    const params = getExportParams()
    if (!params) return

    const originalFont = patchFontProperty()
    try {
      const { toPng } = await import('html-to-image')
      const dataUrl = await drawLegendOnPng( // MOAVI: PNG 에도 선 색 범례
        await toPng(params.flowEl, captureOpts(params.flowEl, params.imageWidth, params.imageHeight, params.vp)),
        topoLegend(getNodes(), getEdges(), moaviEn), moaviEn, 2)
      const link = document.createElement('a')
      link.download = 'topology-export.png'
      link.href = dataUrl
      link.click()
    } catch (e) {
      console.error('[PNG export] Error:', e)
    } finally {
      restoreFontProperty(originalFont)
    }
  }


  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 2,
        flexWrap: 'wrap',
        px: 1,
      }}
    >
      {!isGeoView && !isNetworkView && (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Typography variant='caption' color='text.secondary' sx={{ whiteSpace: 'nowrap' }}>
          {t('vmStatus')}:
        </Typography>
        <ToggleButtonGroup
          value={filters.vmStatus || 'all'}
          exclusive
          size='small'
          onChange={(_e, value) => {
            if (value !== null) {
              onChange({ ...filters, vmStatus: value })
            }
          }}
          sx={{
            '& .MuiToggleButton-root': {
              px: 1.5,
              py: 0.25,
              fontSize: '0.75rem',
              textTransform: 'none',
            },
          }}
        >
          <ToggleButton value='all'>{t('all')}</ToggleButton>
          <ToggleButton value='running'>{t('running')}</ToggleButton>
          <ToggleButton value='stopped'>{t('stopped')}</ToggleButton>
        </ToggleButtonGroup>
      </Box>
      )}

      {/* VM Threshold slider — hidden in network/geo view */}
      {!isNetworkView && !isGeoView && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 160 }}>
          <Typography variant='caption' color='text.secondary' sx={{ whiteSpace: 'nowrap' }}>
            {t('vmThreshold')}:
          </Typography>
          <Slider
            aria-label={t('vmThreshold')}
            value={filters.vmThreshold}
            min={1}
            max={20}
            step={1}
            size='small'
            valueLabelDisplay='auto'
            onChange={(_e, value) => onChange({ ...filters, vmThreshold: value as number })}
            sx={{ flex: 1 }}
          />
          <Typography variant='caption' color='text.secondary' sx={{ minWidth: 20, textAlign: 'center' }}>
            {filters.vmThreshold}
          </Typography>
        </Box>
      )}

      {!isNetworkView && (
        <Select size='small' value={filters.groupByVlan ? 'vlan' : filters.groupByTag ? 'tag' : 'host'}
          inputProps={{ 'aria-label': tr('vmGroup') }}
          onChange={e => onChange({ ...filters, groupByVlan: e.target.value === 'vlan', groupByTag: e.target.value === 'tag' })}>
          <MenuItem value='host'>{tr('vmGroup')}</MenuItem>
          <MenuItem value='vlan'>{t('groupByVlan')}</MenuItem>
          <MenuItem value='tag'>{t('groupByTag')}</MenuItem>
        </Select>
      )}
      <Button variant='outlined' size='small' startIcon={<i className='ri-download-2-line' />} onClick={handleExport}>
        {t('exportPng')}
      </Button>
            <Tooltip title={t('fitView')}>
              <IconButton
                size='small'
                onClick={() => fitView({ padding: 0.2, duration: 300 })}
                sx={{
                  bgcolor: 'action.hover',
                  '&:hover': { bgcolor: 'action.selected' },
                }}
              >
                <i className='ri-fullscreen-line' style={{ fontSize: 18 }} />
              </IconButton>
            </Tooltip>
    </Box>
  )
}
