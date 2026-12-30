'use client'

import { useMemo, useState } from 'react'
import { Box, MenuItem, Select, useMediaQuery } from '@mui/material'
import { DataGrid, type DataGridProps, type GridColDef, type GridSortModel } from '@mui/x-data-grid'
import { useTranslations } from 'next-intl'

// Keep the grid's column sort and pager on phones, with labeled values stacked per row.
export default function TemplateGrid({ columns, ...props }: DataGridProps) {
  const compact = useMediaQuery('(max-width: 1020px)')
  const [sort, setSort] = useState<GridSortModel>([])
  const t = useTranslations('templateGlance')
  const stacked = useMemo<GridColDef[]>(
    () => [
      {
        field: 'summary',
        flex: 1,
        minWidth: 0,
        sortable: false,
        headerName: columns[0].headerName,
        renderCell: params => (
          <Box sx={{ width: '100%', display: 'grid', gap: 1, py: 2 }}>
            {columns.map(col => (
              <Box
                key={col.field}
                sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap', whiteSpace: 'normal' }}
              >
                <Box sx={{ fontSize: 12, color: 'text.secondary' }}>{col.headerName}</Box>
                {col.renderCell
                  ? col.renderCell({ ...params, field: col.field, value: params.row[col.field] })
                  : params.row[col.field]}
              </Box>
            ))}
          </Box>
        )
      },
      ...columns
    ],
    [columns]
  )
  const visibility = useMemo(() => Object.fromEntries(columns.map(col => [col.field, false])), [columns])
  return (
    <>
      {compact && (
        <Select
          size='small'
          inputProps={{ 'aria-label': t('byColumn') }}
          displayEmpty
          sx={{ m: 2 }}
          value={sort[0] ? sort[0].field + '-' + sort[0].sort : ''}
          onChange={e => {
            const [field, direction] = e.target.value.split('-')
            setSort(field ? [{ field, sort: direction === 'asc' ? 'asc' : 'desc' }] : [])
          }}
        >
          <MenuItem value=''>{t('byColumn')}</MenuItem>
          {columns
            .filter(c => c.sortable !== false)
            .flatMap(c =>
              ['asc', 'desc'].map(direction => (
                <MenuItem key={c.field + direction} value={c.field + '-' + direction}>
                  {c.headerName} {direction === 'asc' ? '↑' : '↓'}
                </MenuItem>
              ))
            )}
        </Select>
      )}
      <DataGrid
        {...props}
        columns={compact ? stacked : columns}
        columnVisibilityModel={compact ? visibility : {}}
        sortModel={sort}
        onSortModelChange={setSort}
      />
    </>
  )
}
