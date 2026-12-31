/** At phone widths, keep each value beside its column name instead of scrolling the table. */
export function tableLayout(labels: string[], breakpoint = 900) {
  const captions = Object.fromEntries(labels.map((label, index) => [
    `& td:nth-of-type(${index + 1}):not([colspan])::before`,
    { content: JSON.stringify(label), color: 'text.secondary', fontSize: 12, fontWeight: 500 },
  ]))

  return {
    '& .MuiTypography-noWrap': { whiteSpace: 'normal' },
    [`@container (max-width: ${breakpoint}px)`]: {
      '&, & tbody': { display: 'block' },
      '& thead': { position: 'absolute', clipPath: 'inset(50%)', width: '1px', height: '1px', overflow: 'hidden' },
      '& tbody tr': { display: 'grid', borderBottom: 1, borderColor: 'divider', py: '6px' },
      '&& tbody td': { display: 'grid', gridTemplateColumns: 'minmax(0, 38%) minmax(0, 1fr)', alignItems: 'center',
        textAlign: 'left', gap: '6px', height: 'auto', minHeight: 30, borderBottom: 0, py: '3px', whiteSpace: 'normal' },
      '&& tbody td[colspan]': { gridTemplateColumns: '1fr' },
      ...captions,
    },
  }
}
