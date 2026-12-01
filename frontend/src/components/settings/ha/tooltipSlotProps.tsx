// Theme-aware tooltip overrides shared by the HA components (mirrors the
// tooltipSlotProps pattern of InventoryTree.tsx / FrameworksTab.tsx).
export const tooltipSlotProps = {
  tooltip: {
    sx: {
      bgcolor: 'background.paper', '--mui-palette-text-primary': 'var(--moavi-ink)', '--mui-palette-text-secondary': 'var(--moavi-ink-2)', '--mui-palette-text-disabled': 'var(--moavi-ink-3)',
      color: 'text.primary',
      border: '1px solid',
      borderColor: 'divider',
      borderRadius: 1.5,
      boxShadow: 3,
      maxWidth: 320,
    },
  },
  arrow: {
    sx: { color: 'background.paper' },
  },
} as const
