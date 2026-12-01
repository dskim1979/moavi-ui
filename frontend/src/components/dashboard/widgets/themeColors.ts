/**
 * Per-node series palette, shared by the chart widgets so a node keeps the same
 * colour from one chart to the next.
 */
export const NODE_COLORS: string[] = [ // MOAVI: 브랜드 블루·청록부터
  '#1668E3', '#14B8A6', '#38BDF8', '#F59E0B',
  '#22C55E', '#0A5BD8', '#0D9488', '#0EA5E9',
  '#EAB308', '#84CC16', '#2563EB', '#06B6D4',
  '#64748B', '#F97316', '#EC4899', '#8B5CF6',
]

/**
 * Theme-aware color helpers for dashboard widgets.
 * Usage: const c = widgetColors(isDark)
 */
export function widgetColors(isDark: boolean) {
  return {
    // Text
    // MOAVI: 불투명 글자색 (반투명이라 흐릿하던 문제)
    textPrimary: isDark ? '#E6EAF2' : '#0F172A',
    textSecondary: isDark ? '#A9B4C8' : '#3E4C63',
    textMuted: isDark ? '#8C98AE' : '#5B6780',
    textFaint: isDark ? '#5F6C84' : '#94A3B8',

    // Surfaces
    surfaceHover: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)',
    surfaceActive: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)',
    surfaceSubtle: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)',
    surfaceHighlight: isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.1)',

    // Borders
    border: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)',
    borderLight: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)',
    borderHover: isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.12)',

    // Tooltips
    tooltipBg: isDark ? '#0E1E42' : '#fff',
    tooltipBorder: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.12)',
    tooltipText: isDark ? '#fff' : 'rgba(0,0,0,0.7)',

    // Status dot cutout
    dotBorder: isDark ? '#0E1E42' : '#fff',
  }
}
