'use client'

import { MT } from '@/components/moavi/MT' // MOAVI: 영어로 박힌 문구의 한국어 표시
import { useState } from 'react'
import { paletteColor } from '@/utils/paletteColor'
import { useLocale, useTranslations } from 'next-intl'
import { MoaviDialogHead, MoaviSection } from '@/components/moavi/enterprise/MoaviDialogParts'
import { drsFailMessage } from './drsError'

import {
  Box,
  Card,
  CardContent,
  Typography,
  Button,
  Chip,
  Stack,
  Dialog,
  DialogContent,
  DialogActions,
  TextField,
  IconButton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Switch,
  FormControlLabel,
  Tooltip,
  Alert,
  Autocomplete,
  CircularProgress,
  alpha,
} from '@mui/material'
// RemixIcon replacements for @mui/icons-material
const AddIcon = (props: any) => <i className="ri-add-line" style={{ fontSize: props?.fontSize === 'small' ? 18 : 20, color: paletteColor(props?.sx?.color), ...props?.style }} />
const EditIcon = (props: any) => <i className="ri-pencil-line" style={{ fontSize: props?.fontSize === 'small' ? 18 : 20, color: paletteColor(props?.sx?.color), ...props?.style }} />
const DeleteIcon = (props: any) => <i className="ri-delete-bin-line" style={{ fontSize: props?.fontSize === 'small' ? 18 : 20, color: paletteColor(props?.sx?.color), ...props?.style }} />
const LocalOfferIcon = (props: any) => <i className="ri-price-tag-3-line" style={{ fontSize: props?.fontSize === 'small' ? 18 : 20, color: paletteColor(props?.sx?.color), ...props?.style }} />
const InfoIcon = (props: any) => <i className="ri-information-line" style={{ fontSize: props?.fontSize === 'small' ? 18 : 20, color: paletteColor(props?.sx?.color), ...props?.style }} />
const ShieldCheckIcon = (props: any) => <i className="ri-shield-check-line" style={{ fontSize: props?.fontSize === 'small' ? 18 : 20, color: paletteColor(props?.sx?.color), ...props?.style }} />
const CheckDoubleIcon = (props: any) => <i className="ri-check-double-line" style={{ fontSize: props?.fontSize === 'small' ? 18 : 20, color: paletteColor(props?.sx?.color), ...props?.style }} />
const ArrowRightIcon = (props: any) => <i className="ri-arrow-right-line" style={{ fontSize: props?.fontSize === 'small' ? 18 : 20, color: paletteColor(props?.sx?.color), ...props?.style }} />

// ============================================
// Types
// ============================================

export interface AffinityRule {
  id: string
  name: string
  type: 'affinity' | 'anti-affinity' | 'node-affinity'
  connectionId: string
  enabled: boolean
  required: boolean
  vmids: number[]
  nodes: string[]
  fromTag?: boolean
  fromPool?: boolean
}

export interface VMInfo {
  vmid: number
  name: string
  node: string
  type: 'qemu' | 'lxc'
  connectionId: string
}

interface RuleAnalysis {
  satisfied: boolean
  currentPlacement: { vmid: number; name: string; node: string }[]
  violations: string[]
  requiredMigrations: { vmid: number; name: string; fromNode: string; toNode: string }[]
}

function analyzeRule(rule: AffinityRule, vms: VMInfo[], allNodes: string[]): RuleAnalysis {
  const ruleVMs = rule.vmids
    .map(vmid => vms.find(v => v.vmid === vmid))
    .filter((v): v is VMInfo => !!v)

  const currentPlacement = ruleVMs.map(vm => ({
    vmid: vm.vmid,
    name: vm.name,
    node: vm.node,
  }))

  const violations: string[] = []
  const requiredMigrations: RuleAnalysis['requiredMigrations'] = []

  if (rule.type === 'affinity') {
    // All VMs must be on the same node
    const nodeCount: Record<string, number> = {}
    for (const vm of ruleVMs) {
      nodeCount[vm.node] = (nodeCount[vm.node] || 0) + 1
    }
    const targetNode = Object.entries(nodeCount).sort((a, b) => b[1] - a[1])[0]?.[0]
    if (targetNode) {
      for (const vm of ruleVMs) {
        if (vm.node !== targetNode) {
          violations.push(`${vm.name} (${vm.vmid}) is on ${vm.node}, should be on ${targetNode}`)
          requiredMigrations.push({ vmid: vm.vmid, name: vm.name, fromNode: vm.node, toNode: targetNode })
        }
      }
    }
  } else if (rule.type === 'anti-affinity') {
    // No two VMs should share a node
    const nodeGroups: Record<string, VMInfo[]> = {}
    for (const vm of ruleVMs) {
      if (!nodeGroups[vm.node]) nodeGroups[vm.node] = []
      nodeGroups[vm.node].push(vm)
    }
    const usedNodes = new Set(ruleVMs.map(v => v.node))
    const availableNodes = allNodes.filter(n => !usedNodes.has(n))
    let availIdx = 0
    for (const [node, group] of Object.entries(nodeGroups)) {
      if (group.length > 1) {
        // Keep the first VM on this node, migrate the rest
        for (let i = 1; i < group.length; i++) {
          const vm = group[i]
          const targetNode = availableNodes[availIdx] || allNodes.find(n => n !== node) || node
          if (availableNodes[availIdx]) availIdx++
          violations.push(`${vm.name} (${vm.vmid}) shares node ${node} with ${group[0].name}`)
          requiredMigrations.push({ vmid: vm.vmid, name: vm.name, fromNode: node, toNode: targetNode })
        }
      }
    }
  } else if (rule.type === 'node-affinity') {
    // All VMs must be on one of rule.nodes
    const allowedNodes = rule.nodes || []
    const targetNode = allowedNodes[0] || ''
    for (const vm of ruleVMs) {
      if (!allowedNodes.includes(vm.node)) {
        violations.push(`${vm.name} (${vm.vmid}) is on ${vm.node}, should be on ${allowedNodes.join(' or ')}`)
        requiredMigrations.push({ vmid: vm.vmid, name: vm.name, fromNode: vm.node, toNode: targetNode })
      }
    }
  }

  return { satisfied: violations.length === 0, currentPlacement, violations, requiredMigrations }
}

interface AffinityRulesManagerProps {
  scope?: React.ReactNode
  rules: AffinityRule[]
  vms: VMInfo[]
  nodes: string[]
  connectionId: string
  onCreateRule: (rule: Omit<AffinityRule, 'id'>) => Promise<void>
  onUpdateRule: (id: string, rule: Partial<AffinityRule>) => Promise<void>
  onDeleteRule: (id: string) => Promise<void>
  onEnforceRule?: (ruleId: string) => Promise<any>
  loading?: boolean
}

// ============================================
// Component
// ============================================

// MOAVI: 규칙 종류별 색·아이콘 · 안내 글 (화면 언어)
const RULE_TONE: Record<AffinityRule['type'], { color: string; icon: string }> = {
  affinity: { color: '#1D9E75', icon: 'ri-group-line' },
  'anti-affinity': { color: '#E24B4A', icon: 'ri-git-branch-line' },
  'node-affinity': { color: '#1668E3', icon: 'ri-pushpin-line' },
}
const RULE_TEXT = {
  ko: {
    sub: 'VM 들을 어느 노드에 둘지 DRS 가 지킬 규칙입니다',
    total: '전체 규칙', active: (n: number) => `켜짐 ${n}`, required: (n: number) => `필수 ${n}`,
    createSub: '규칙은 DRS 가 VM 을 옮길 때와 규칙 점검 때 지켜집니다',
    s1: '규칙 종류', s2: '이름과 대상 VM', s2h: 'VM 2대 이상', s3: '동작',
    picture: { affinity: '같은 노드에 함께', 'anti-affinity': '서로 다른 노드로', 'node-affinity': '고른 노드에서만' } as Record<AffinityRule['type'], string>,
    deleteSub: '지운 규칙은 되돌릴 수 없습니다', analyzeSub: '지금 VM 이 놓인 자리와 규칙을 비교했습니다', byNode: '노드별 VM',
  },
  en: {
    sub: 'Placement rules DRS keeps when it places VMs',
    total: 'Rules', active: (n: number) => `${n} on`, required: (n: number) => `${n} required`,
    createSub: 'DRS keeps the rule when it moves VMs and when the rule is checked',
    s1: 'Rule type', s2: 'Name and VMs', s2h: 'at least 2 VMs', s3: 'Behaviour',
    picture: { affinity: 'together on one node', 'anti-affinity': 'on different nodes', 'node-affinity': 'only on chosen nodes' } as Record<AffinityRule['type'], string>,
    deleteSub: 'A deleted rule cannot be restored', analyzeSub: 'Where the VMs run now, checked against the rule', byNode: 'VMs by node',
  },
}

/** 규칙 종류 그림 — 노드 두 칸과 VM 점 */
function RulePicture({ type }: { type: AffinityRule['type'] }) {
  const c = RULE_TONE[type].color
  const dot = (k: number) => <Box key={k} sx={{ width: 10, height: 10, borderRadius: 0.5, bgcolor: c }} />
  const node = (dots: number, dim = false) => (
    <Box sx={{ width: 34, height: 26, border: '1px solid', borderColor: dim ? 'divider' : alpha(c, 0.6), borderRadius: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.4, opacity: dim ? 0.5 : 1 }}>
      {Array.from({ length: dots }, (_, k) => dot(k))}
    </Box>
  )
  return (
    <Box sx={{ display: 'flex', gap: 0.75, justifyContent: 'center' }} aria-hidden>
      {type === 'affinity' && <>{node(2)}{node(0, true)}</>}
      {type === 'anti-affinity' && <>{node(1)}{node(1)}</>}
      {type === 'node-affinity' && <>{node(2)}<Box sx={{ width: 34, height: 26, border: '1px dashed', borderColor: 'divider', borderRadius: 1, display: 'grid', placeItems: 'center', fontSize: 12, color: 'text.disabled' }}>✕</Box></>}
    </Box>
  )
}

export default function AffinityRulesManager({
  scope,
  rules,
  vms,
  nodes,
  connectionId,
  onCreateRule,
  onUpdateRule,
  onDeleteRule,
  onEnforceRule,
  loading = false,
}: AffinityRulesManagerProps) {
  const t = useTranslations()
  const RT = RULE_TEXT[useLocale() === 'ko' ? 'ko' : 'en']
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingRule, setEditingRule] = useState<AffinityRule | null>(null)
  const [saving, setSaving] = useState(false)
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null)
  // Why the last save / delete / on-off switch failed: shown in the dialog it
  // came from (save, delete) or above the table (switch), never swallowed.
  const [saveError, setSaveError] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [toggleError, setToggleError] = useState<string | null>(null)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const forbidden = t('drsPage.actionForbidden')
  const [analyzeDialogOpen, setAnalyzeDialogOpen] = useState(false)
  const [analyzingRule, setAnalyzingRule] = useState<AffinityRule | null>(null)
  const [analysis, setAnalysis] = useState<RuleAnalysis | null>(null)
  const [enforcing, setEnforcing] = useState(false)

  // Form state
  const [formData, setFormData] = useState({
    name: '',
    type: 'affinity' as AffinityRule['type'],
    enabled: true,
    required: false,
    vmids: [] as number[],
    nodes: [] as string[],
  })

  const resetForm = () => {
    setFormData({
      name: '',
      type: 'affinity',
      enabled: true,
      required: false,
      vmids: [],
      nodes: [],
    })
    setEditingRule(null)
    setSaveError(null)
  }

  const openCreateDialog = () => {
    resetForm()
    setDialogOpen(true)
  }

  const openEditDialog = (rule: AffinityRule) => {
    setEditingRule(rule)
    setFormData({
      name: rule.name,
      type: rule.type,
      enabled: rule.enabled,
      required: rule.required,
      vmids: rule.vmids || [],
      nodes: rule.nodes || [],
    })
    setSaveError(null)
    setDialogOpen(true)
  }

  const handleSave = async () => {
    setSaving(true)
    setSaveError(null)

    try {
      if (editingRule) {
        await onUpdateRule(editingRule.id, {
          ...formData,
          connectionId,
        })
      } else {
        await onCreateRule({
          ...formData,
          connectionId,
        })
      }

      setDialogOpen(false)
      resetForm()
    } catch (e) {
      setSaveError(drsFailMessage(t('drsPage.ruleSaveFailed', { name: formData.name }), e, forbidden))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    setSaving(true)
    setDeleteError(null)

    try {
      await onDeleteRule(id)
      setDeleteConfirmId(null)
    } catch (e) {
      setDeleteError(drsFailMessage(t('drsPage.ruleDeleteFailed', { name: rules.find(r => r.id === id)?.name ?? id }), e, forbidden))
    } finally {
      setSaving(false)
    }
  }

  const handleToggleEnabled = async (rule: AffinityRule) => {
    if (togglingId) return
    setTogglingId(rule.id)
    setToggleError(null)
    try {
      await onUpdateRule(rule.id, { ...rule, enabled: !rule.enabled })
    } catch (e) {
      setToggleError(drsFailMessage(t(rule.enabled ? 'drsPage.ruleDisableFailed' : 'drsPage.ruleEnableFailed', { name: rule.name }), e, forbidden))
    } finally {
      setTogglingId(null)
    }
  }

  const openAnalyzeDialog = (rule: AffinityRule) => {
    const result = analyzeRule(rule, vms, nodes)
    setAnalyzingRule(rule)
    setAnalysis(result)
    setAnalyzeDialogOpen(true)
  }

  const handleEnforce = async () => {
    if (!analyzingRule || !onEnforceRule) return
    setEnforcing(true)
    try {
      await onEnforceRule(analyzingRule.id)
      setAnalyzeDialogOpen(false)
      setAnalyzingRule(null)
      setAnalysis(null)
    } finally {
      setEnforcing(false)
    }
  }

  const getTypeLabel = (type: AffinityRule['type']) => {
    switch (type) {
      case 'affinity':
        return t('drsPage.typeAffinity')
      case 'anti-affinity':
        return t('drsPage.typeAntiAffinity')
      case 'node-affinity':
        return t('drsPage.typeNodeAffinity')
    }
  }

  // Separate rules by source
  const manualRules = rules.filter(r => !r.fromTag && !r.fromPool)
  const tagRules = rules.filter(r => r.fromTag)
  const poolRules = rules.filter(r => r.fromPool)

  if (loading) {
    return (
      <Card variant="outlined" sx={{ borderRadius: 2 }}>
        <CardContent sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
          <CircularProgress />
        </CardContent>
      </Card>
    )
  }

  return (
    <>
      <Card variant="outlined" sx={{ borderRadius: 3 }}>
        <CardContent>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2, gap: 2, flexWrap: 'wrap' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
              <Box sx={{ width: 36, height: 36, borderRadius: 2, display: 'grid', placeItems: 'center', bgcolor: alpha('#1668E3', 0.12), color: 'var(--mui-palette-primary-main)' }}>
                <LocalOfferIcon />
              </Box>
              <Box>
                <Typography variant="h6" sx={{ fontWeight: 600, lineHeight: 1.3 }}>
                  {t('drs.affinityRules')}
                </Typography>
                <Typography variant="caption" color="text.secondary">{RT.sub}</Typography>
              </Box>
            </Box>
            {scope}
            <Button
              variant="contained"
              disableElevation
              startIcon={<AddIcon />}
              onClick={openCreateDialog}
              size="small"
              sx={{ bgcolor: '#1668E3', textTransform: 'none' }}
            >
              {t('drs.addRule')}
            </Button>
          </Box>

          {/* MOAVI: 종류별 규칙 수 */}
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: 'repeat(4, 1fr)' }, border: 1, borderColor: 'divider', borderRadius: 2.5, overflow: 'hidden', mb: 2 }}>
            {[
              { key: 'all', icon: 'ri-list-check-2', color: '#888780', label: RT.total, value: rules.length, hint: `${RT.active(rules.filter(r => r.enabled).length)} · ${RT.required(rules.filter(r => r.required).length)}` },
              ...(['affinity', 'anti-affinity', 'node-affinity'] as AffinityRule['type'][]).map(type => ({
                key: type, icon: RULE_TONE[type].icon, color: RULE_TONE[type].color, label: getTypeLabel(type) || type,
                value: rules.filter(r => r.type === type).length, hint: RT.picture[type],
              })),
            ].map((k, i) => (
              <Box key={k.key} sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 2, py: 1.25, borderLeft: { md: i ? '1px solid var(--mui-palette-divider)' : 0 }, borderTop: { xs: i > 1 ? '1px solid var(--mui-palette-divider)' : 0, md: 0 }, borderColor: 'divider' }}>
                <Box sx={{ width: 32, height: 32, borderRadius: 1.5, display: 'grid', placeItems: 'center', bgcolor: alpha(k.color, 0.12), color: k.color, flexShrink: 0 }}>
                  <i className={k.icon} style={{ fontSize: 17 }} aria-hidden="true" />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }} noWrap>{k.label}</Typography>
                  <Typography sx={{ fontSize: '1.15rem', fontWeight: 700, lineHeight: 1.2 }}>{k.value}</Typography>
                  <Typography sx={{ fontSize: '0.66rem', color: 'text.disabled' }} noWrap>{k.hint}</Typography>
                </Box>
              </Box>
            ))}
          </Box>

          {/* Tag-based rules info */}
          {tagRules.length > 0 && (
            <Alert severity="info" sx={{ mb: 2 }} icon={<InfoIcon />}>
              <Typography variant="body2">
                {t.rich('drsPage.rulesFromTags', { count: tagRules.length, strong: chunks => <strong>{chunks}</strong> })}
              </Typography>
            </Alert>
          )}

          {/* Pool-based rules info */}
          {poolRules.length > 0 && (
            <Alert severity="info" sx={{ mb: 2 }} icon={<InfoIcon />}>
              <Typography variant="body2">
                {t.rich('drsPage.rulesFromPools', { count: poolRules.length, strong: chunks => <strong>{chunks}</strong> })}
              </Typography>
            </Alert>
          )}

          {toggleError && (
            <Alert severity="error" sx={{ mb: 2 }} onClose={() => setToggleError(null)} data-testid="drs-rule-toggle-error">
              {toggleError}
            </Alert>
          )}

          {/* Rules table */}
          <TableContainer component={Paper} variant="outlined" sx={{ borderRadius: 2 }}>
            <Table size="small">
              <TableHead>
                <TableRow sx={{ '& .MuiTableCell-head': { bgcolor: 'action.hover', fontSize: '0.72rem', fontWeight: 600, color: 'text.secondary' } }}>
                  <TableCell width={60}>{t('common.active')}</TableCell>
                  <TableCell>{t('common.name')}</TableCell>
                  <TableCell width={130}>{t('common.type')}</TableCell>
                  <TableCell>{t('inventory.guests')}</TableCell>
                  <TableCell>{t('inventory.nodes')}</TableCell>
                  <TableCell width={80}>{t('common.source')}</TableCell>
                  <TableCell width={130} align="right">{t('common.actions')}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rules.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} align="center" sx={{ py: 4 }}>
                      <Typography color="text.secondary">
                        {t('drsPage.noAffinityRules')}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {t('drsPage.noAffinityRulesDesc')}
                      </Typography>
                    </TableCell>
                  </TableRow>
                ) : (
                  rules.map((rule) => (
                    <TableRow key={rule.id} hover sx={{ '& > td:first-of-type': { boxShadow: `inset 3px 0 0 ${RULE_TONE[rule.type].color}` }, opacity: rule.enabled ? 1 : 0.6 }}>
                      <TableCell>
                        <Switch
                          size="small"
                          checked={rule.enabled}
                          onChange={() => handleToggleEnabled(rule)}
                          disabled={rule.fromTag || rule.fromPool || togglingId === rule.id}
                          slotProps={{ input: { role: 'switch', 'aria-label': rule.name } }}
                        />
                      </TableCell>
                      <TableCell>
                        <Box>
                          <Typography variant="body2" sx={{ fontWeight: 500 }}>
                            {rule.name}
                          </Typography>
                          {rule.required && (
                            <Chip label={t('drsPage.required')} size="small" color="error" sx={{ mt: 0.5, height: 18, fontSize: '0.65rem' }} />
                          )}
                        </Box>
                      </TableCell>
                      <TableCell>
                        <Chip
                          icon={<i className={RULE_TONE[rule.type].icon} style={{ fontSize: 13, color: 'inherit' }} />}
                          label={getTypeLabel(rule.type)}
                          size="small"
                          sx={{ fontWeight: 600, color: RULE_TONE[rule.type].color, bgcolor: alpha(RULE_TONE[rule.type].color, 0.12), '& .MuiChip-icon': { ml: 0.75 } }}
                        />
                      </TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                          {rule.vmids?.slice(0, 3).map(vmid => {
                            const vm = vms.find(v => v.vmid === vmid)
                            const icon = vm?.type === 'lxc' ? 'ri-instance-line' : 'ri-computer-line'

                            return (
                              <Chip
                                key={vmid}
                                icon={<i className={icon} style={{ fontSize: 14 }} />}
                                label={vm?.name || `ID ${vmid}`}
                                size="small"
                                variant="outlined"
                                sx={{ height: 22, fontSize: '0.7rem' }}
                              />
                            )
                          })}
                          {(rule.vmids?.length || 0) > 3 && (
                            <Chip 
                              label={`+${rule.vmids.length - 3}`} 
                              size="small" 
                              sx={{ height: 22, fontSize: '0.7rem' }}
                            />
                          )}
                        </Stack>
                      </TableCell>
                      <TableCell>
                        {rule.nodes?.length > 0 ? (
                          <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                            {rule.nodes.slice(0, 3).map(node => (
                              <Chip
                                key={node}
                                label={node}
                                size="small"
                                variant="outlined"
                                sx={{ height: 22, fontSize: '0.7rem' }}
                              />
                            ))}
                            {rule.nodes.length > 3 && (
                              <Tooltip title={rule.nodes.join(', ')} arrow>
                                <Chip
                                  label={`+${rule.nodes.length - 3}`}
                                  size="small"
                                  sx={{ height: 22, fontSize: '0.7rem' }}
                                />
                              </Tooltip>
                            )}
                          </Stack>
                        ) : (
                          <Typography variant="caption" color="text.secondary">—</Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        <Chip
                          label={rule.fromTag ? 'Tag' : rule.fromPool ? 'Pool' : t('drsPage.manual')}
                          size="small"
                          color={rule.fromTag ? 'secondary' : rule.fromPool ? 'info' : 'default'}
                          variant="outlined"
                          sx={{ height: 22, fontSize: '0.7rem' }}
                        />
                      </TableCell>
                      <TableCell align="right">
                        <Stack direction="row" spacing={0.5} justifyContent="flex-end">
                          <Tooltip title={t('drsPage.enforceThisRule')}>
                            <span>
                              <IconButton
                                size="small"
                                color="warning"
                                onClick={() => openAnalyzeDialog(rule)}
                                disabled={!rule.enabled}
                              >
                                <ShieldCheckIcon fontSize="small" />
                              </IconButton>
                            </span>
                          </Tooltip>
                          {!rule.fromTag && !rule.fromPool && (
                            <>
                              <Tooltip title={t('common.edit')}>
                                <IconButton size="small" onClick={() => openEditDialog(rule)}>
                                  <EditIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                              <Tooltip title={t('common.delete')}>
                                <IconButton
                                  size="small"
                                  color="error"
                                  onClick={() => setDeleteConfirmId(rule.id)}
                                >
                                  <DeleteIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            </>
                          )}
                        </Stack>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>

      {/* Create/Edit Dialog */}
      <Dialog scroll="body" open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="sm" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
        <MoaviDialogHead
          icon={editingRule ? 'ri-edit-2-line' : RULE_TONE[formData.type].icon}
          accent={RULE_TONE[formData.type].color}
          title={editingRule ? t('drs.editRule') : t('drs.addRule')}
          subtitle={RT.createSub}
        />
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 2 }}>
            <MoaviSection n={1} title={RT.s1} accent={RULE_TONE[formData.type].color} />
            {/* MOAVI: 종류를 그림 카드로 고름 */}
            <Box role="radiogroup" aria-label={t('drsPage.ruleType')} sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1 }}>
              {(['affinity', 'anti-affinity', 'node-affinity'] as AffinityRule['type'][]).map(type => {
                const on = formData.type === type
                const c = RULE_TONE[type].color
                return (
                  <Box
                    key={type} component="button" type="button" role="radio" aria-checked={on}
                    onClick={() => setFormData({ ...formData, type })}
                    sx={{
                      font: 'inherit', cursor: 'pointer', textAlign: 'center', p: 1.25, borderRadius: 2,
                      border: on ? `2px solid ${c}` : '1px solid', borderColor: on ? c : 'divider',
                      bgcolor: on ? alpha(c, 0.06) : 'transparent', color: 'text.primary',
                      '&:hover': { borderColor: c },
                    }}
                  >
                    <RulePicture type={type} />
                    <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, mt: 0.75, color: on ? c : 'text.primary' }}>{getTypeLabel(type)}</Typography>
                    <Typography sx={{ fontSize: '0.68rem', color: 'text.secondary' }}>{RT.picture[type]}</Typography>
                  </Box>
                )
              })}
            </Box>
            <MoaviSection n={2} title={RT.s2} hint={RT.s2h} accent={RULE_TONE[formData.type].color} />
            <TextField
              fullWidth
              label={t('drsPage.ruleName')}
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              size="small"
              placeholder={t('drsOverview.ruleExample')}
            />


            <Autocomplete
              multiple
              disableCloseOnSelect
              options={vms.filter(v => v.connectionId === connectionId)}
              getOptionLabel={(vm) => `${vm.name} (${vm.vmid})`}
              value={vms.filter(vm => formData.vmids.includes(vm.vmid))}
              onChange={(_, newValue) => setFormData({ ...formData, vmids: newValue.map(v => v.vmid) })}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label={t('drsPage.affectedGuests')}
                  size="small"
                  placeholder={t('drsPage.selectAtLeastTwoGuests')}
                />
              )}
              renderOption={(props, vm) => (
                <li {...props} key={vm.vmid}>
                  <i className={vm.type === 'lxc' ? 'ri-instance-line' : 'ri-computer-line'} style={{ fontSize: 16, marginRight: 8, opacity: 0.7 }} />
                  {vm.name} ({vm.vmid})
                </li>
              )}
              renderTags={(value, getTagProps) =>
                value.map((vm, index) => (
                  <Chip
                    {...getTagProps({ index })}
                    key={vm.vmid}
                    icon={<i className={vm.type === 'lxc' ? 'ri-instance-line' : 'ri-computer-line'} style={{ fontSize: 14 }} />}
                    label={`${vm.name} (${vm.vmid})`}
                    size="small"
                  />
                ))
              }
            />

            {formData.type === 'node-affinity' && (
              <Autocomplete
                multiple
                disableCloseOnSelect
                options={nodes}
                value={formData.nodes}
                onChange={(_, newValue) => setFormData({ ...formData, nodes: newValue })}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label={t('drs.allowedNodes')}
                    size="small"
                    placeholder={t('common.select')}
                  />
                )}
                renderTags={(value, getTagProps) =>
                  value.map((node, index) => (
                    <Chip
                      {...getTagProps({ index })}
                      key={node}
                      label={node}
                      size="small"
                    />
                  ))
                }
              />
            )}

            <MoaviSection n={3} title={RT.s3} accent={RULE_TONE[formData.type].color} />
            <Box>
              <FormControlLabel
                control={
                  <Switch
                    checked={formData.enabled}
                    onChange={(e) => setFormData({ ...formData, enabled: e.target.checked })}
                  />
                }
                label={t('drsPage.ruleEnabled')}
              />
              <FormControlLabel
                control={
                  <Switch
                    checked={formData.required}
                    onChange={(e) => setFormData({ ...formData, required: e.target.checked })}
                  />
                }
                label={
                  <Box>
                    <Typography variant="body2">{t('drsPage.ruleRequired')}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {t('drsPage.ruleRequiredDesc')}
                    </Typography>
                  </Box>
                }
              />
            </Box>
            {saveError && <Alert severity="error" data-testid="drs-rule-save-error">{saveError}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 1.5, borderTop: 1, borderColor: 'divider' }}>
          <Button onClick={() => setDialogOpen(false)}>{t('common.cancel')}</Button>
          <Button
            variant="contained"
            disableElevation
            startIcon={<i className="ri-save-3-line" />}
            sx={{ bgcolor: RULE_TONE[formData.type].color }}
            onClick={handleSave}
            disabled={saving || !formData.name || formData.vmids.length < 2}
          >
            {saving ? t('common.saving') : t('common.save')}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog scroll="body" open={!!deleteConfirmId} onClose={() => { setDeleteConfirmId(null); setDeleteError(null) }} PaperProps={{ sx: { borderRadius: 3 } }}>
        <MoaviDialogHead icon="ri-delete-bin-line" accent="#E24B4A" title={t('drs.deleteAffinityRule')} subtitle={RT.deleteSub} />
        <DialogContent>
          <Typography sx={{ mt: 2 }}>
            {t('drsPage.ruleDeleteConfirm', { name: rules.find(r => r.id === deleteConfirmId)?.name ?? '' })}
          </Typography>
          {deleteError && <Alert severity="error" sx={{ mt: 2 }} data-testid="drs-rule-delete-error">{deleteError}</Alert>}
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 1.5, borderTop: 1, borderColor: 'divider' }}>
          <Button onClick={() => { setDeleteConfirmId(null); setDeleteError(null) }}>{t('common.cancel')}</Button>
          <Button
            variant="contained"
            color="error"
            onClick={() => deleteConfirmId && handleDelete(deleteConfirmId)}
            disabled={saving}
          >
            {saving ? t('common.deleting') : t('common.delete')}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Rule Analysis Dialog */}
      <Dialog scroll="body"
        open={analyzeDialogOpen}
        onClose={() => { setAnalyzeDialogOpen(false); setAnalyzingRule(null); setAnalysis(null) }}
        maxWidth="sm"
        fullWidth
        PaperProps={{ sx: { borderRadius: 3 } }}
      >
        {analyzingRule && analysis && (
          <>
            <MoaviDialogHead
              icon={RULE_TONE[analyzingRule.type].icon}
              accent={RULE_TONE[analyzingRule.type].color}
              title={analyzingRule.name}
              subtitle={RT.analyzeSub}
              right={
                <Chip
                  label={getTypeLabel(analyzingRule.type)}
                  size="small"
                  sx={{ fontWeight: 600, color: RULE_TONE[analyzingRule.type].color, bgcolor: alpha(RULE_TONE[analyzingRule.type].color, 0.12) }}
                />
              }
            />
            <DialogContent>
              <Stack spacing={2.5} sx={{ mt: 2 }}>
                {/* MOAVI: 노드별로 묶어 보기 */}
                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>{RT.byNode}</Typography>
                  <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 1 }}>
                    {Array.from(new Set(analysis.currentPlacement.map(v => v.node))).map(node => (
                      <Box key={node} sx={{ border: 1, borderColor: 'divider', borderRadius: 2, overflow: 'hidden' }}>
                        <Box sx={{ px: 1.25, py: 0.5, bgcolor: 'action.hover', display: 'flex', alignItems: 'center', gap: 0.75 }}>
                          <i className="ri-server-line" style={{ fontSize: 13, color: 'var(--mui-palette-primary-main)' }} />
                          <Typography sx={{ fontSize: '0.76rem', fontWeight: 600 }} noWrap>{node}</Typography>
                        </Box>
                        <Box sx={{ p: 0.75, display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                          {analysis.currentPlacement.filter(v => v.node === node).map(v => {
                            const moving = analysis.requiredMigrations.some(m => m.vmid === v.vmid)
                            return (
                              <Box key={v.vmid} sx={{ fontSize: '0.7rem', px: 0.75, py: 0.2, borderRadius: 1, color: '#fff', bgcolor: RULE_TONE[analyzingRule.type].color, outline: moving ? '2px dashed #E24B4A' : 'none', outlineOffset: 1 }}>
                                {v.name}
                              </Box>
                            )
                          })}
                        </Box>
                      </Box>
                    ))}
                  </Box>
                </Box>
                {/* Current Placement */}
                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
                    {t('drsPage.currentPlacement')}
                  </Typography>
                  <TableContainer component={Paper} variant="outlined">
                    <Table size="small">
                      <TableHead>
                        <TableRow>
                          <TableCell><MT>Guest</MT></TableCell>
                          <TableCell>{t('inventory.nodes')}</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {analysis.currentPlacement.map(vm => (
                          <TableRow key={vm.vmid}>
                            <TableCell>
                              <Typography variant="body2">{vm.name} ({vm.vmid})</Typography>
                            </TableCell>
                            <TableCell>
                              <Chip label={vm.node} size="small" variant="outlined" sx={{ height: 22, fontSize: '0.7rem' }} />
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </Box>

                {/* Status */}
                {analysis.satisfied ? (
                  <Alert severity="success" icon={<CheckDoubleIcon />}>
                    {t('drsPage.ruleSatisfied')}
                  </Alert>
                ) : (
                  <>
                    <Alert severity="warning">
                      {t('drsPage.ruleViolated')}
                    </Alert>

                    {/* Required Migrations */}
                    <Box>
                      <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
                        {t('drsPage.requiredMigrations')}
                      </Typography>
                      <TableContainer component={Paper} variant="outlined">
                        <Table size="small">
                          <TableHead>
                            <TableRow>
                              <TableCell><MT>Guest</MT></TableCell>
                              <TableCell>{t('drsPage.fromNode')}</TableCell>
                              <TableCell width={30}></TableCell>
                              <TableCell>{t('drsPage.toNode')}</TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {analysis.requiredMigrations.map(m => (
                              <TableRow key={m.vmid}>
                                <TableCell>
                                  <Typography variant="body2">{m.name} ({m.vmid})</Typography>
                                </TableCell>
                                <TableCell>
                                  <Chip label={m.fromNode} size="small" variant="outlined" color="error" sx={{ height: 22, fontSize: '0.7rem' }} />
                                </TableCell>
                                <TableCell>
                                  <ArrowRightIcon fontSize="small" />
                                </TableCell>
                                <TableCell>
                                  <Chip label={m.toNode} size="small" variant="outlined" color="success" sx={{ height: 22, fontSize: '0.7rem' }} />
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </TableContainer>
                    </Box>
                  </>
                )}
              </Stack>
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5, borderTop: 1, borderColor: 'divider' }}>
              <Button onClick={() => { setAnalyzeDialogOpen(false); setAnalyzingRule(null); setAnalysis(null) }}>
                {analysis.satisfied ? t('common.close') : t('common.cancel')}
              </Button>
              {!analysis.satisfied && onEnforceRule && (
                <Button
                  variant="contained"
                  color="warning"
                  onClick={handleEnforce}
                  disabled={enforcing}
                  startIcon={enforcing ? <CircularProgress size={16} /> : <ShieldCheckIcon fontSize="small" />}
                >
                  {t('drsPage.enforceThisRule')}
                </Button>
              )}
            </DialogActions>
          </>
        )}
      </Dialog>
    </>
  )
}
