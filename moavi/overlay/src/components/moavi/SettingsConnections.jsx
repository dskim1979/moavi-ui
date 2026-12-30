'use client'

import { useEffect, useRef, useState } from 'react'

import { useTranslations } from 'next-intl'
import { Alert, Box, Button, ButtonBase, Chip, Dialog, DialogTitle, DialogContent, DialogActions, Tab, Tabs, Typography } from '@mui/material'
import { DataGrid } from '@mui/x-data-grid'

import { ProductLogo, products } from './ConnectionProduct'

const card = { border: 1, borderColor: 'divider', borderRadius: '12px', bgcolor: 'background.paper', minWidth: 0, overflow: 'hidden' }
const heading = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2, px: '18px', minHeight: 62,
  borderBottom: 1, borderColor: 'divider', fontSize: 17, fontWeight: 700, py: 1 }
const link = { justifyContent: 'flex-start', textAlign: 'start', gap: 2, px: '18px', minHeight: 42,
  width: '100%', '&:hover, &:focus-visible': { bgcolor: 'action.hover', color: 'primary.main' } }

export function connectionSections(row, migration, sources, logs) {
  const pve = row.type === 'pve'
  const vmware = row.type === 'vmware'
  const local = pve || row.type === 'pbs'
  return [
    ['auth', 'settings.connectionTabAuth'],
    ...(local || (vmware && row.subType !== 'vcenter') ? [['ssh', 'settings.connectionTabSsh']] : []),
    ...(pve ? [['siteRecovery', 'settings.siteRecovery']] : []),
    ...(migration && ((pve && sources) || vmware || (row.type === 'xcpng' && row.subType === 'xapi'))
      ? [['migrations', 'settings.connectionTabMigrations']] : []),
    ...(local ? [['location', 'settings.location']] : []),
    ...(pve && logs ? [['logs', 'settingsHub.collect']] : [])
  ]
}

function Details({ row, columns, sections, edit }) {
  const t = useTranslations()
  const fields = ['clusterType', 'subType', 'locationLabel', 'sshEnabled', 'tenantVdc', 'hasCeph', 'bridgeType', 'sshUseSudo']

  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2,minmax(0,1fr))' }, gap: '16px', mt: '16px', alignItems: 'start' }}>
      <Box sx={card}>
        <Box sx={heading}>
          <ProductLogo type={row.type} size={20} />
          <Typography component='h2' fontSize='inherit' fontWeight='inherit' noWrap sx={{ flex: 1 }}>{row.name}</Typography>
          <Button size='small' variant='outlined' onClick={() => edit(row)} startIcon={<i className='ri-pencil-line' />}>{t('common.edit')}</Button>
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: '12px', p: '16px 20px' }}>
          {fields.map(field => {
            const column = columns.find(col => col.field === field)
            if (!column) return null
            const value = column.valueGetter ? column.valueGetter(row[field], row) : row[field]
            return <Box key={field} sx={{ minWidth: 0 }}>
              <Typography variant='caption' color='text.secondary'>{column.headerName}</Typography>
              <Box sx={{ minHeight: 26 }}>{column.renderCell({ row, value })}</Box>
            </Box>
          })}
        </Box>
      </Box>
      <Box sx={card}>
        <Box sx={heading}><i className='ri-settings-3-line' />{t('settingsConnections.detail')}</Box>
        {sections.map(([key, label]) => (
          <ButtonBase key={key} sx={{ ...link, '& + &': { borderTop: 1, borderColor: 'divider' } }} onClick={() => edit(row, key)}>
            <Box sx={{ flex: 1 }}>{t(label)}</Box><i className='ri-arrow-right-s-line' />
          </ButtonBase>
        ))}
      </Box>
    </Box>
  )
}

export default function SettingsConnections({ data, migration, sources, logs, edit, add, check, diagnose, jump, linkedId }) {
  const t = useTranslations()
  const [type, setType] = useState('all')
  const [selected, setSelected] = useState(linkedId)
  const [picker, setPicker] = useState(null)
  const handled = useRef(null)
  const sections = row => connectionSections(row, migration, sources, logs)
  const types = Object.keys(products)
  const allowed = key => migration || key === 'pve' || key === 'pbs'
  const visible = types.filter(allowed)
  const entries = (type === 'all' ? visible : [type]).map(key => data[key])
  const allRows = visible.flatMap(key => data[key].rows)
  const rows = entries.flatMap(entry => entry.rows)
  const current = rows.find(row => row.id === selected) || rows[0]
  const loading = entries.some(entry => entry.loading)
  const errors = entries.filter(entry => entry.error)
  const choose = row => { setSelected(row.id); setType('all') }
  const start = () => type === 'all' ? setPicker('add') : add(type)

  useEffect(() => {
    if (!jump?.target || handled.current === jump) return
    if (jump.target === 'select') {
      setType('all')
      setSelected(jump.id)
    } else if (jump.target === 'filter') {
      setType(allowed(jump.id) ? jump.id : 'all')
      setSelected(null)
    } else setPicker(jump.target)
    handled.current = jump
  }, [jump])
  useEffect(() => {
    if (linkedId) { setType('all'); setSelected(linkedId) }
  }, [linkedId])

  // Reuse each type's cell renderers, including its checks and delete confirmation.
  const field = (row, key) => data[row.type].columns.find(column => column.field === key)
  const shared = (key, width, flex) => ({
    ...data.pve.columns.find(column => column.field === key),
    width, minWidth: width, flex,
    renderCell: params => field(params.row, key)?.renderCell(params) ?? '—'
  })
  const nameColumn = {
    field: 'name', headerName: t('common.name'), minWidth: 160, flex: 1,
    renderCell: ({ row }) => (
      <ButtonBase title={row.name} onClick={() => setSelected(row.id)} sx={{ height: '100%', maxWidth: '100%', gap: 1.5 }}>
        <ProductLogo type={row.type} size={20} /><Typography variant='body2' noWrap fontWeight={600}>{row.name}</Typography>
      </ButtonBase>
    )
  }
  const columns = type === 'all' ? [
    nameColumn,
    { field: 'type', headerName: t('settingsConnections.product'), width: 146, valueFormatter: value => products[value] },
    shared('status', 146), shared('baseUrl', 195, 1.3), shared('version', 95), shared('hosts', 145),
    { field: 'actions', headerName: t('settingsConnections.tasks'), width: 170, sortable: false,
      renderCell: params => (
        <Box sx={{ display: 'flex', alignItems: 'center', height: '100%' }}>
          {['check', 'diagnostic', 'actions'].map(key => <Box key={key}>{field(params.row, key)?.renderCell(params)}</Box>)}
        </Box>
      ) }
  ] : data[type].columns.map(column => column.field === 'name' ? nameColumn : column)
  const options = allRows.filter(row => {
    if (picker === 'general' || picker === 'diagnostic') return true
    if (picker === 'check') return row.type === 'pve'
    if (picker === 'token') return row.type === 'pve' || row.type === 'pbs'
    return sections(row).some(([key]) => key === picker)
  })
  const openRow = row => {
    choose(row)
    setPicker(null)
    if (picker === 'check') check({ id: row.id, name: row.name })
    else if (picker === 'diagnostic') diagnose(row.id, row.name, row.type)
    else edit(row, picker === 'token' ? 'auth' : picker)
  }
  const adding = picker === 'add'

  return (
    <>
      <Box sx={card}>
        <Box sx={heading}>
          <i className='ri-server-line' /><Box sx={{ flex: '1 1 auto' }}>{t('settingsHub.registered')}</Box>
          <Button variant='outlined' size='small' onClick={() => entries.forEach(entry => entry.refresh())}
            disabled={loading} startIcon={<i className='ri-refresh-line' />}>{t('common.refresh')}</Button>
          <Button variant='contained' size='small' onClick={start} startIcon={<i className='ri-add-line' />}>{t('settingsHub.add')}</Button>
        </Box>
        <Tabs value={type} variant='scrollable' scrollButtons='auto' allowScrollButtonsMobile
          onChange={(_, key) => { setSelected(null); setType(key) }}
          sx={{ borderBottom: 1, borderColor: 'divider', '& .MuiTab-root': { minWidth: 0, textTransform: 'none', px: '13px' } }}>
          {['all', ...types].map(key => {
            const all = key === 'all'
            const locked = !all && !allowed(key)
            return <Tab key={key} value={key} disabled={locked} label={
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                {!all && <ProductLogo type={key} />}{all ? t('settingsConnections.all') : products[key]}
                {locked ? <><i className='ri-lock-line' />Standard</> :
                  <Chip size='small' label={all ? allRows.length : data[key].rows.length} sx={{ height: 20 }} />}
              </Box>
            } />
          })}
        </Tabs>
        {errors.map(entry => <Alert key={entry.type} severity='error'>{products[entry.type]} · {entry.error}</Alert>)}
        {!rows.length && !loading ? !errors.length && (
          <Box sx={{ textAlign: 'center', p: 5 }}>
            <Typography>{t('emptyState.noConnections')}</Typography>
            <Typography variant='body2'>{t('emptyState.noConnectionsDesc')}</Typography>
            <Button onClick={start}>{t('settingsHub.add')}</Button>
          </Box>
        ) : (
          <DataGrid key={type + (jump?.id || '')} autoHeight loading={!rows.length && loading} rows={rows} columns={columns}
            rowHeight={44} columnHeaderHeight={44} getRowHeight={type === 'all' ? undefined : () => 'auto'}
            initialState={{ pagination: { paginationModel: { pageSize: 10, page: Math.max(0, Math.floor(rows.findIndex(r => r.id === selected) / 10)) } } }}
            pageSizeOptions={[10, 25, 50]} hideFooter={rows.length <= 10} disableRowSelectionOnClick
            onRowClick={({ row }) => setSelected(row.id)} getRowClassName={({ id }) => current?.id === id ? 'selected-connection' : ''}
            sx={{ border: 0, '& .MuiDataGrid-cell': { py: type === 'all' ? 0 : 1 }, '& .selected-connection': {
              bgcolor: theme => theme.palette.mode === 'dark' ? 'rgba(92,154,255,.16)' : 'rgba(43,118,242,.10)', boxShadow: 'inset 3px 0 var(--mui-palette-primary-main)' } }} />
        )}
      </Box>
      {current && <Details key={current.id} row={current} columns={data[current.type].columns} sections={sections(current)} edit={edit} />}
      <Dialog open={!!picker} onClose={() => setPicker(null)} fullWidth maxWidth='xs'>
        <DialogTitle>{t(adding ? 'settingsHub.add' : 'settingsHub.choose')}</DialogTitle>
        <DialogContent>
          {adding ? visible.map(key => (
            <ButtonBase key={key} sx={link} onClick={() => { setPicker(null); add(key) }}>
              <ProductLogo type={key} />{key === 'pbs' ? 'Proxmox Backup Server' : products[key]}
            </ButtonBase>
          )) : options.map(row => (
            <ButtonBase key={row.id} sx={link} onClick={() => openRow(row)}>
              <ProductLogo type={row.type} />{row.name}
            </ButtonBase>
          ))}
          {!adding && !options.length && <Typography>{t(loading ? 'settingsHub.checking' : 'settingsConnections.none')}</Typography>}
        </DialogContent>
        <DialogActions><Button onClick={() => setPicker(null)}>{t('common.cancel')}</Button></DialogActions>
      </Dialog>
    </>
  )
}
