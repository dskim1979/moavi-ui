// Types pour le système de widgets du dashboard

export type WidgetSize = 'small' | 'medium' | 'large'

export type WidgetConfig = {
  id: string           // ID unique de l'instance du widget
  type: string         // Type du widget (ex: 'kpi-summary')
  x: number            // Position X dans la grille
  y: number            // Position Y dans la grille
  w: number            // Largeur en colonnes
  h: number            // Hauteur en lignes
  minW?: number        // Largeur minimum
  minH?: number        // Hauteur minimum
  maxW?: number        // Largeur maximum
  maxH?: number        // Hauteur maximum
  static?: boolean     // Widget non déplaçable
  settings?: Record<string, any>  // Paramètres spécifiques au widget
}

export type WidgetDefinition = {
  type: string
  name: string
  description: string
  icon: string
  category: 'infrastructure' | 'resources' | 'backup' | 'storage' | 'monitoring'
  defaultSize: { w: number; h: number }
  minSize: { w: number; h: number }
  maxSize?: { w: number; h: number }
  component: React.ComponentType<WidgetProps>
}

export type WidgetProps = {
  config: WidgetConfig
  data: any
  loading: boolean
  onRemove?: () => void
  onSettings?: () => void
}

export type DashboardLayout = {
  id: string
  name: string
  widgets: WidgetConfig[]
  columns?: number
  rowHeight?: number
}

// Layout par défaut (ROW_HEIGHT=40)
export const DEFAULT_LAYOUT: WidgetConfig[] = [
  // MOAVI 기본 배치 (관제 순서) — 섹션 제목 'moavi:*' 는 SectionHeaderWidget 이 화면 언어로 표시
  { id: 'sec-1', type: 'section-header', x: 0, y: 0, w: 12, h: 1, settings: { title: 'moavi:overview' } },
  { id: 'kpi-1', type: 'kpi-clusters', x: 0, y: 1, w: 3, h: 3 },
  { id: 'kpi-2', type: 'kpi-vms', x: 3, y: 1, w: 3, h: 3 },
  { id: 'kpi-3', type: 'kpi-alerts', x: 6, y: 1, w: 3, h: 3 },
  { id: 'kpi-4', type: 'kpi-backups', x: 9, y: 1, w: 3, h: 3 },
  { id: 'vmh-1', type: 'moavi-vm-health', x: 0, y: 4, w: 5, h: 9 },
  { id: 'hw-1', type: 'moavi-hardware', x: 5, y: 4, w: 4, h: 9 },
  { id: 'alerts-1', type: 'alerts-list', x: 9, y: 4, w: 3, h: 9 },
  { id: 'sec-2', type: 'section-header', x: 0, y: 13, w: 12, h: 1, settings: { title: 'moavi:clusterStorage' } },
  { id: 'clusters-g', type: 'clusters-gauges', x: 0, y: 14, w: 6, h: 7 },
  { id: 'ceph-1', type: 'ceph-status', x: 6, y: 14, w: 3, h: 7 },
  { id: 'pbs-1', type: 'pbs-overview', x: 9, y: 14, w: 3, h: 7 },
  { id: 'sec-3', type: 'section-header', x: 0, y: 21, w: 12, h: 1, settings: { title: 'moavi:performance' } },
  { id: 'infra-1', type: 'infra-global-chart', x: 0, y: 22, w: 5, h: 9 },
  { id: 'resources-1', type: 'resources-gauges', x: 5, y: 22, w: 3, h: 9 },
  { id: 'gpu-1', type: 'moavi-gpu', x: 8, y: 22, w: 4, h: 9 },
]

// Layouts prédéfinis (ROW_HEIGHT=40)
export const PRESET_LAYOUTS: Record<string, DashboardLayout> = {
  // MOAVI: 지도 중심 — 데이터센터 지도를 가운데 크게, 양옆 알림·클러스터 자원·Ceph·백업, 아래 VM·하드웨어 상태
  'moavi-map-center': {
    id: 'moavi-map-center',
    name: 'Map Center',
    widgets: [
      { id: 'kpi-1', type: 'kpi-clusters', x: 0, y: 0, w: 3, h: 3 },
      { id: 'kpi-2', type: 'kpi-vms', x: 3, y: 0, w: 3, h: 3 },
      { id: 'kpi-3', type: 'kpi-alerts', x: 6, y: 0, w: 3, h: 3 },
      { id: 'kpi-4', type: 'kpi-backups', x: 9, y: 0, w: 3, h: 3 },
      { id: 'alerts-1', type: 'alerts-list', x: 0, y: 3, w: 3, h: 8 },
      { id: 'clusters-g', type: 'clusters-gauges', x: 0, y: 11, w: 3, h: 7 },
      { id: 'map-1', type: 'moavi-map', x: 3, y: 3, w: 6, h: 15 },
      { id: 'ceph-1', type: 'ceph-status', x: 9, y: 3, w: 3, h: 8 },
      { id: 'pbs-1', type: 'pbs-overview', x: 9, y: 11, w: 3, h: 7 },
      { id: 'vmh-1', type: 'moavi-vm-health', x: 0, y: 18, w: 7, h: 9 },
      { id: 'hw-1', type: 'moavi-hardware', x: 7, y: 18, w: 5, h: 9 },
    ],
  },
  // MOAVI: VM 관제 — VM 상태 현황(관제판)을 가운데 크게, 오른쪽 알림·하드웨어·백업, 아래 클러스터 자원·Ceph (상황실 모니터)
  'moavi-vm-watch': {
    id: 'moavi-vm-watch',
    name: 'VM Watch',
    widgets: [
      { id: 'kpi-1', type: 'kpi-clusters', x: 0, y: 0, w: 3, h: 3 },
      { id: 'kpi-2', type: 'kpi-vms', x: 3, y: 0, w: 3, h: 3 },
      { id: 'kpi-3', type: 'kpi-alerts', x: 6, y: 0, w: 3, h: 3 },
      { id: 'kpi-4', type: 'kpi-backups', x: 9, y: 0, w: 3, h: 3 },
      { id: 'vmh-1', type: 'moavi-vm-health', x: 0, y: 3, w: 8, h: 20, settings: { view: 'board' } },
      { id: 'alerts-1', type: 'alerts-list', x: 8, y: 3, w: 4, h: 8 },
      { id: 'hw-1', type: 'moavi-hardware', x: 8, y: 11, w: 4, h: 7 },
      { id: 'pbs-1', type: 'pbs-overview', x: 8, y: 18, w: 4, h: 5 },
      { id: 'clusters-g', type: 'clusters-gauges', x: 0, y: 23, w: 8, h: 7 },
      { id: 'ceph-1', type: 'ceph-status', x: 8, y: 23, w: 4, h: 7 },
    ],
  },
  default: {
    id: 'default',
    name: 'Default',
    widgets: DEFAULT_LAYOUT,
  },
  compact: {
    id: 'compact',
    name: 'Compact',
    widgets: [
      { id: 'kpi-1', type: 'kpi-clusters', x: 0, y: 0, w: 3, h: 3 },
      { id: 'kpi-2', type: 'kpi-vms', x: 3, y: 0, w: 3, h: 3 },
      { id: 'kpi-3', type: 'kpi-alerts', x: 6, y: 0, w: 3, h: 3 },
      { id: 'kpi-4', type: 'kpi-backups', x: 9, y: 0, w: 3, h: 3 },
      { id: 'resources-1', type: 'resources-gauges', x: 0, y: 3, w: 6, h: 6 },
      { id: 'nodes-1', type: 'nodes-table', x: 6, y: 3, w: 6, h: 6 },
    ],
  },
  storage: {
    id: 'storage',
    name: 'Storage',
    widgets: [
      { id: 'sec-1', type: 'section-header', x: 0, y: 0, w: 12, h: 1, settings: { title: 'Overview' } },
      { id: 'kpi-1', type: 'kpi-clusters', x: 0, y: 1, w: 3, h: 3 },
      { id: 'kpi-3', type: 'kpi-backups', x: 3, y: 1, w: 3, h: 3 },
      { id: 'resources-1', type: 'resources-gauges', x: 6, y: 1, w: 6, h: 6 },
      { id: 'sec-2', type: 'section-header', x: 0, y: 7, w: 12, h: 1, settings: { title: 'Backup & Storage' } },
      { id: 'pbs-1', type: 'pbs-overview', x: 0, y: 8, w: 6, h: 8 },
      { id: 'ceph-1', type: 'ceph-status', x: 6, y: 8, w: 6, h: 8 },
      { id: 'storage-1', type: 'storage-pools', x: 0, y: 16, w: 6, h: 6 },
      { id: 'calendar-1', type: 'backup-calendar', x: 6, y: 16, w: 6, h: 6 },
      { id: 'latency-1', type: 'storage-latency', x: 0, y: 22, w: 6, h: 6 },
    ],
  },
  monitoring: {
    id: 'monitoring',
    name: 'Monitoring',
    widgets: [
      { id: 'sec-1', type: 'section-header', x: 0, y: 0, w: 12, h: 1, settings: { title: 'Alerts & Activity' } },
      { id: 'kpi-4', type: 'kpi-alerts', x: 0, y: 1, w: 3, h: 3 },
      { id: 'kpi-2', type: 'kpi-vms', x: 3, y: 1, w: 3, h: 3 },
      { id: 'kpi-3', type: 'kpi-backups', x: 6, y: 1, w: 3, h: 3 },
      { id: 'kpi-1', type: 'kpi-clusters', x: 9, y: 1, w: 3, h: 3 },
      { id: 'alerts-1', type: 'alerts-list', x: 0, y: 4, w: 6, h: 8 },
      { id: 'activity-1', type: 'activity-feed', x: 6, y: 4, w: 6, h: 8 },
      { id: 'sec-2', type: 'section-header', x: 0, y: 12, w: 12, h: 1, settings: { title: 'Performance' } },
      { id: 'infra-1', type: 'infra-global-chart', x: 0, y: 13, w: 8, h: 8 },
      { id: 'top-1', type: 'top-consumers', x: 8, y: 13, w: 4, h: 8 },
      { id: 'heatmap-1', type: 'vm-heatmap', x: 0, y: 21, w: 12, h: 6 },
    ],
  },
}
