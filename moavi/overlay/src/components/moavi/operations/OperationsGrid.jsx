'use client'

import { useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import {
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton
} from '@mui/material'
import {
  DataGrid,
  GridRow,
  gridStringOrNumberComparator,
  gridFilteredSortedRowEntriesSelector,
  gridPaginatedVisibleSortedGridRowEntriesSelector,
  useGridApiContext,
  useGridApiRef,
  useGridSelector
} from '@mui/x-data-grid'
import { koKR } from '@mui/x-data-grid/locales'

import { Choice, Filters, Search } from './Overview'

// Keep grid pagination and filtering on real records. Group captions are
// presentation only, including when a page starts halfway through a group.
function GroupRow({ groupLabel, ...props }) {
  const api = useGridApiContext()
  const rows = useGridSelector(api, gridPaginatedVisibleSortedGridRowEntriesSelector)
  const all = useGridSelector(api, gridFilteredSortedRowEntriesSelector)
  const t = useTranslations('opsOverview')
  const at = rows.findIndex(item => item.id === props.rowId)
  const label = groupLabel(props.row)
  const first = at === 0 || (at > 0 && groupLabel(rows[at - 1].model) !== label)
  const count = first ? all.filter(entry => groupLabel(entry.model) === label).length : 0
  return (
    <GridRow
      {...props}
      data-group={first ? label : undefined}
      data-count={first ? t('groupRows', { count }) : undefined}
    />
  )
}

const groupedSlots = { row: GroupRow }
const gridId = row => row.id ?? [row.type, row.name, row.startedAt].join('-')

export default function OperationsGrid({
  rows,
  columns,
  openRow,
  isDetail = () => true,
  sizes,
  search,
  groupOptions,
  groupLabel,
  children,
  reset,
  rowClass,
  filtersKey
}) {
  const t = useTranslations()
  const locale = useLocale()
  const apiRef = useGridApiRef()
  const [group, setGroup] = useState('')
  const [chooser, setChooser] = useState(false)
  const [visibility, setVisibility] = useState({})
  const [columnFilter, setColumnFilter] = useState({ items: [] })
  const [page, setPage] = useState({ page: 0, pageSize: sizes[0] })
  const [previous, setPrevious] = useState(filtersKey)
  if (previous !== filtersKey) {
    setPrevious(filtersKey)
    setPage({ ...page, page: 0 })
  }
  const changeGroup = value => {
    setGroup(value)
    setPage({ ...page, page: 0 })
  }
  const label = row => groupLabel(row, group) || '—'
  const ordered = useMemo(() => {
    if (!group) return rows
    return [...rows].sort((a, b) => label(a).localeCompare(label(b), locale))
  }, [rows, group, groupLabel, locale])
  const fields = useMemo(() => {
    const details = {
      field: 'details',
      headerName: '',
      width: 42,
      minWidth: 42,
      sortable: false,
      filterable: false,
      hideable: false,
      disableColumnMenu: true,
      renderCell: ({ row }) =>
        isDetail(row) && (
          <IconButton
            size='small'
            aria-label={t('opsOverview.details')}
            onClick={e => {
              e.stopPropagation()
              openRow({ row })
            }}
          >
            <i className='ri-arrow-right-s-line' />
          </IconButton>
        )
    }
    return [
      ...columns.map(col =>
        !group
          ? col
          : {
              ...col,
              sortComparator: (a, b, x, y) => {
                const left = x.api.getRow(x.id)
                const right = y.api.getRow(y.id)
                return label(left).localeCompare(label(right), locale) || gridStringOrNumberComparator(a, b, x, y)
              }
            }
      ),
      details
    ]
  }, [columns, group, groupLabel, isDetail, locale, openRow, t])
  return (
    <>
      <Filters
        reset={() => {
          reset()
          changeGroup('')
          setColumnFilter({ items: [] })
        }}
        columns={() => setChooser(true)}
      >
        <Search {...search} />
        <Choice
          label={t('opsOverview.group')}
          value={group}
          set={changeGroup}
          options={{ '': t('opsOverview.none'), ...groupOptions }}
        />
        {children}
      </Filters>
      <DataGrid
        autoHeight
        apiRef={apiRef}
        getRowSpacing={
          group
            ? ({ model, indexRelativeToCurrentPage: index }) => {
                const previousRow = gridPaginatedVisibleSortedGridRowEntriesSelector(apiRef)[index - 1]?.model
                return { top: !previousRow || label(previousRow) !== label(model) ? 31 : 0 }
              }
            : undefined
        }
        disableVirtualization
        disableRowSelectionOnClick
        rows={ordered}
        getRowId={gridId}
        columns={fields}
        rowHeight={52}
        columnHeaderHeight={36}
        paginationModel={page}
        onPaginationModelChange={setPage}
        pageSizeOptions={sizes}
        columnVisibilityModel={visibility}
        onColumnVisibilityModelChange={setVisibility}
        filterModel={columnFilter}
        onFilterModelChange={setColumnFilter}
        onRowClick={openRow}
        onRowDoubleClick={openRow}
        getRowClassName={rowClass}
        slots={group ? groupedSlots : undefined}
        slotProps={group ? { row: { groupLabel: label } } : undefined}
        localeText={{
          ...(locale === 'ko' ? koKR.components.MuiDataGrid.defaultProps.localeText : {}),
          paginationDisplayedRows: ({ from, to, count }) => t('changes.displayedRows', { from, to, count }),
          noResultsOverlayLabel: t('opsOverview.empty'),
          noRowsLabel: t('opsOverview.empty')
        }}
        sx={{
          border: 0,
          fontSize: 13,
          ...Object.fromEntries(
            columns
              .filter(col => col.headerName)
              .map(col => [
                '& .MuiDataGrid-cell[data-field="' + col.field + '"]',
                { '--field-title': JSON.stringify(col.headerName) }
              ])
          ),
          '& .MuiDataGrid-columnHeader': { bgcolor: 'var(--wash)', color: 'var(--muted)', fontSize: 12 },
          '& .MuiDataGrid-row': { cursor: 'pointer' },
          '& .row-log': { cursor: 'default' },
          '& .MuiDataGrid-row[data-group]': { position: 'relative' },
          '& .MuiDataGrid-row[data-group]::before': {
            content: 'attr(data-group) " · " attr(data-count)',
            position: 'absolute',
            top: -31,
            background: 'var(--wash)',
            color: 'var(--muted)',
            width: '100%',
            padding: '6px 18px',
            fontWeight: 600,
            height: 31
          },
          '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', px: '8px', lineHeight: 1.35 },
          '& .MuiDataGrid-cell .MuiTypography-root': {
            overflow: 'hidden',
            whiteSpace: 'nowrap',
            textOverflow: 'ellipsis',
            fontSize: 13
          },
          '& .MuiDataGrid-cell .MuiTypography-caption': { fontSize: 12 },
          '& .MuiChip-root': { minWidth: 0, fontSize: 12, height: 23, borderRadius: '6px' },
          '& .MuiChip-label': { px: 1 },
          '& .row-error': {
            background: 'color-mix(in srgb,var(--red) 4%,transparent)',
            boxShadow: 'inset 3px 0 var(--red)'
          },
          '& .row-warning': { background: 'color-mix(in srgb,var(--amber) 4%,transparent)' },
          '& .MuiDataGrid-overlayWrapper': { minHeight: rows.length ? 0 : 90 }
        }}
      />
      <Dialog open={chooser} onClose={() => setChooser(false)} maxWidth='xs' fullWidth>
        <DialogTitle>{t('opsOverview.columns')}</DialogTitle>
        <DialogContent sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
          {columns
            .filter(col => col.headerName)
            .map(col => (
              <FormControlLabel
                key={col.field}
                label={col.headerName}
                control={
                  <Checkbox
                    checked={visibility[col.field] !== false}
                    onChange={(_, checked) => setVisibility({ ...visibility, [col.field]: checked })}
                  />
                }
              />
            ))}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setVisibility({})}>{t('common.reset')}</Button>
          <Button variant='contained' onClick={() => setChooser(false)}>
            {t('common.close')}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  )
}
