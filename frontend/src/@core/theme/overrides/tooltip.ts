import type { ThemeComponents } from '../types'

const tooltip: ThemeComponents = {
  MuiTooltip: {
    styleOverrides: {
      popper: {
        '&[data-popper-placement*="bottom"] .MuiTooltip-tooltip': {
          marginTop: '6px !important'
        },
        '&[data-popper-placement*="top"] .MuiTooltip-tooltip': {
          marginBottom: '6px !important'
        },
        '&[data-popper-placement*="left"] .MuiTooltip-tooltip': {
          marginRight: '6px !important'
        },
        '&[data-popper-placement*="right"] .MuiTooltip-tooltip': {
          marginLeft: '6px !important'
        }
      },
      tooltip: ({ theme }) => ({
        borderRadius: 'var(--mui-shape-customBorderRadius-sm)',
        fontSize: theme.typography.subtitle2.fontSize,
        lineHeight: 1.539,
        color: 'var(--mui-palette-customColors-tooltipText)',
        // MOAVI: 툴팁(어두운 바탕) 안 글자색 — 보조·흐린 글자도 밝게
        '--mui-palette-text-primary': 'var(--mui-palette-customColors-tooltipText)',
        '--mui-palette-text-secondary': '#CBD5E1',
        '--mui-palette-text-disabled': '#94A3B8',
        paddingInline: theme.spacing(3)
      })
    }
  }
}

export default tooltip
