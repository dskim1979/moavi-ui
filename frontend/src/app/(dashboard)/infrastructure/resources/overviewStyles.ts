const pair = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  gap: '16px',
} as const

export const overviewStyles = {
  ...pair,
  containerType: 'inline-size',
  paddingBlock: 'clamp(12px, 1.7vw, 24px)',
  fontVariantNumeric: 'tabular-nums',
  overflowWrap: 'anywhere',
  '& [id^="cockpit-"]': { scrollMarginTop: 88, outline: '2px solid transparent', outlineOffset: 2 },
  '& .MuiCard-root': { minWidth: 0, borderRadius: '13px', boxShadow: '0 2px 6px rgb(15 35 90 / 3%)' },
  '& #cockpit-green': {
    borderColor: 'rgb(16 185 129 / 33%)',
    backgroundImage: 'linear-gradient(110deg, rgb(16 185 129 / 6%), transparent 45%, rgb(16 185 129 / 4%))',
  },
  '& .MuiButton-root': { textTransform: 'none' },
  '& .MuiToggleButtonGroup-root': {
    bgcolor: 'action.hover', borderRadius: '7px', border: 0, padding: '3px', height: 'auto', flexWrap: 'wrap',
    '& .MuiToggleButton-root': {
      border: 0, fontSize: 12, fontWeight: 600, lineHeight: '24px', padding: '0 10px', textTransform: 'none', borderRadius: '5px',
    },
    '& .Mui-selected': { color: 'primary.main', bgcolor: 'background.paper', boxShadow: '0 1px 4px rgb(15 35 90 / 12%)' },
  },
  '& .MuiTableCell-root': {
    fontSize: 13, padding: '6px 10px', height: 42, whiteSpace: 'normal', textTransform: 'none',
    '&.MuiTableCell-head': { fontSize: 12, fontWeight: 600, height: 35, bgcolor: 'action.hover' },
  },
  '& .MuiTablePagination-toolbar': { flexWrap: 'wrap' },
  '& .MuiTablePagination-root': { position: 'static', overflow: 'visible' },
} as const

export const toolbar = {
  '& .MuiButton-root': { minHeight: 37, fontSize: 13, fontWeight: 700, borderRadius: '8px' },
} as const

export const first = {
  ...pair,
  '@container (min-width: 960px)': { gridTemplateColumns: 'minmax(0, 46fr) minmax(0, 54fr)', alignItems: 'start' },
} as const

export const expanded = {
  ...pair,
  '& > :first-child': { gridColumn: '1 / -1' },
  '@container (min-width: 960px)': { gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 2fr)' },
} as const

export const efficiency = {
  ...pair,
  '@container (min-width: 960px)': { gridTemplateColumns: 'minmax(0, 54fr) minmax(0, 46fr)' },
} as const

export const sizing = {
  ...pair,
  '@container (min-width: 1060px)': { gridTemplateColumns: 'minmax(0, 68fr) minmax(0, 32fr)' },
} as const
