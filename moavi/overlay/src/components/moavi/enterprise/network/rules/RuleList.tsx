'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { Box, Button, Checkbox, Chip, IconButton, Table, TableBody, TableCell, TableHead, TableRow, TextField, ToggleButton, ToggleButtonGroup } from '@mui/material'
import { useTranslations } from 'next-intl'
import type { PolicyDiff } from '@/lib/microseg/pendingChanges'
import type { MicrosegFlow } from '@/lib/microseg/types'
import { useDialogAction } from '@/app/(dashboard)/automation/network/components/microseg/dialogParts'
import { FlowStateChip } from '@/app/(dashboard)/automation/network/components/microseg/FlowTable'
import { useMicrosegWrite } from '@/app/(dashboard)/automation/network/components/microseg/microsegAccess'
import MicrosegConfirmDialog from '@/app/(dashboard)/automation/network/components/microseg/MicrosegConfirmDialog'
import { flowGroups } from '@/app/(dashboard)/automation/network/components/microseg/policyTableModel'
import { PagedList } from '@/app/(dashboard)/automation/network/components/microseg/PolicyPager'
import { FlowRowActions, type useFlowEditor } from '@/app/(dashboard)/automation/network/components/microseg/ZonePanelActions'
import type { ZoneEdits } from '@/app/(dashboard)/automation/network/components/microseg/useZoneEdits'
import { NetPanel, netRow } from '../NetPanels'
import { ruleChecks } from './flowAssist'

export default function RuleList({edits,editor,diff,grouped}:{
  edits: ZoneEdits
  editor: ReturnType<typeof useFlowEditor>
  diff: PolicyDiff|null
  grouped: ReactNode
}) {
  const a=useTranslations('networkAdmin')
  const t=useTranslations('microsegPilot.policy')
  const n=useTranslations('networkLayout')
  const {canWrite}=useMicrosegWrite()
  const {flows,zones}=edits
  const [query,setQuery]=useState('')
  const [filter,setFilter]=useState('all')
  const [group,setGroup]=useState(false)
  const [selection,setSelection]=useState<string[]>([])
  const [confirm,setConfirm]=useState<MicrosegFlow[]|null>(null)
  const removal=useDialogAction()
  const checks=useMemo(()=>ruleChecks(flows),[flows])
  const rows=useMemo(()=>flowGroups({zones,flows,diff,filter:query}).flatMap(g=>g.rows)
    .filter(r=>filter==='all'||checks.get(r.flow.id)?.has(filter)),[zones,flows,diff,filter,query,checks])
  const names=new Map([...(diff?.removedZones??[]),...zones].map(z=>[z.id,z.name]))
  const selected=flows.filter(f=>selection.includes(f.id))
  const ids=rows.filter(r=>!r.removed).map(r=>r.flow.id)
  const description=(f:MicrosegFlow)=>[names.get(f.src_zone_id)||f.src_cidr,'→',names.get(f.dst_zone_id)||f.dst_cidr,f.proto.toUpperCase(),f.dport].join(' ')
  return <NetPanel title={a('rules')} icon='route-line' action={<Button size='small' aria-pressed={group} onClick={()=>setGroup(!group)}>{group?n('showList'):a('grouped')}</Button>}>
    <Box sx={{p:2}}>
      {group ? grouped : <>
        <Box sx={{...netRow,mb:2}}>
          <TextField size='small' value={query} label={t('table.filter')} onChange={e=>{setQuery(e.target.value);setSelection([])}}/>
          <ToggleButtonGroup size='small' value={filter} exclusive onChange={(_,v)=>{if(v){setFilter(v);setSelection([])}}}>
            <ToggleButton value='all'>{n('all')}</ToggleButton>
            <ToggleButton value='duplicate'>{a('duplicate')}</ToggleButton>
            <ToggleButton value='overlap'>{a('overlap')}</ToggleButton>
          </ToggleButtonGroup>
          {selected.length>0 && <Button color='error' disabled={!canWrite} onClick={()=>{removal.reset();setConfirm(selected)}}>{t('delete.confirm')} ({selected.length})</Button>}
        </Box>
        <PagedList key={filter+query} items={rows} size={12} render={page=>
          <Table size='small' aria-label={a('rules')} sx={{minWidth:670}}>
            <TableHead><TableRow>
              <TableCell><Checkbox size='small' disabled={!canWrite||!ids.length} checked={!!ids.length && ids.every(id=>selection.includes(id))}
                indeterminate={!!selected.length && selected.length<ids.length} onChange={(_,v)=>setSelection(v?ids:[])} inputProps={{'aria-label':n('all')}}/></TableCell>
              {['source','destination','service','stateColumn','actions'].map(k=><TableCell key={k}>{t('table.'+k)}</TableCell>)}
            </TableRow></TableHead>
            <TableBody>
              {!page.length && <TableRow><TableCell colSpan={6}>{t('table.noMatch')}</TableCell></TableRow>}
              {page.map(({flow:f,removed,state})=><TableRow key={f.id} hover sx={{textDecoration:removed?'line-through':undefined}}>
                <TableCell><Checkbox size='small' disabled={!canWrite||removed} checked={selection.includes(f.id)} inputProps={{'aria-label':description(f)}}
                  onChange={(_,v)=>setSelection(v?[...selection,f.id]:selection.filter(id=>id!==f.id))}/></TableCell>
                <TableCell><strong>{names.get(f.src_zone_id)||f.src_cidr}</strong></TableCell>
                <TableCell>{names.get(f.dst_zone_id)||f.dst_cidr}</TableCell>
                <TableCell>{f.proto.toUpperCase()} {f.dport}<Box color='text.secondary' fontSize={12}>{f.comment}</Box></TableCell>
                <TableCell><FlowStateChip state={state}/>{[...checks.get(f.id)??[]].map(k=><Chip key={k} label={a(k)} size='small' color='warning' variant='outlined'/>)}</TableCell>
                <TableCell>{!removed && <Box sx={{display:'flex'}}>
                  <IconButton size='small' title={a('clone')} aria-label={a('clone')} disabled={!canWrite} onClick={()=>editor.create(f)}><i className='ri-file-copy-line'/></IconButton>
                  <FlowRowActions flow={f} onEdit={editor.edit} onDelete={editor.remove}/>
                </Box>}</TableCell>
              </TableRow>)}
            </TableBody>
          </Table>
        }/>
      </>}
    </Box>
    {confirm && <MicrosegConfirmDialog open title={t('delete.flowTitle')} body={a('removeMany',{count:confirm.length})}
      infoLines={confirm.map(f=>({icon:'ri-subtract-line',text:description(f)}))} color='error' confirmLabel={t('delete.confirm')}
      busy={removal.busy} error={removal.error} confirmDisabled={!canWrite||!!removal.error||confirm.some(f=>!flows.includes(f))}
      onCancel={()=>setConfirm(null)} onConfirm={async()=>{if(await removal.run(()=>edits.deleteFlows(confirm))){setSelection([]);setConfirm(null)}}}/>}
  </NetPanel>
}
