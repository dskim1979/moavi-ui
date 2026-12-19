// MOAVI: 사이드바 메뉴를 운영자 업무 순서로 다시 묶음 (한국어·영문)
//  대시보드 → 자원 관리 → 보호·복구 → 모니터링·보고(하드웨어 상태 포함) → 자동화·최적화 → 보안·계정 → 설정
//  원래 menuData 의 항목을 주소(href)로 찾아 옮기기만 함 — 항목별 권한·라이선스(requiredFeature)·테넌트 조건은 그대로
//  어디에도 넣지 않은 항목(업스트림이 새로 만든 메뉴 등)은 원래 섹션 이름으로 맨 아래에 남김 → 업스트림 업데이트에도 메뉴가 사라지지 않음
//  menuData.js 가 rebrand-moavi.py 패치로 이 함수를 거쳐 내보냄. 메뉴 숨김(관리 키)은 주소 기준이라 그대로 동작
// moavi/scripts/rebrand-moavi.py 가 frontend/src/@menu/ 로 복사합니다. 수정은 moavi/overlay 에서.

// 섹션: [번역 키, 아이콘, 넣을 주소들(순서대로)]
const SECTIONS = [
  ['navigation.moaviResources', 'ri-server-line', ['/infrastructure/inventory', '/infrastructure/topology', '/infrastructure/kubernetes', '/infrastructure/gpu', '/storage/overview', '/storage/ceph', '/automation/templates']],
  ['navigation.moaviProtection', 'ri-shield-check-line', ['/operations/backups', '/automation/site-recovery']],
  ['navigation.moaviMonitoring', 'ri-pulse-line', ['/infrastructure/noc', '/infrastructure/hardware', '/operations/alerts', '/operations/events', '/operations/changes', '/operations/task-center', '/operations/reports']],
  ['navigation.moaviAutomation', 'ri-robot-line', ['/automation/drs', '/automation/network', '/operations/network-flows', '/infrastructure/resources']],
]

// 메뉴에서 뺄 원래 항목 — MOAVI 엔진에 없는 기능 (주소로 직접 열어도 '사용할 수 없음' 화면)
//  가용성·SLA(/operations/availability): 원제작자 orchestrator 기능 — MOAVI 엔진은 지원하지 않음
const REMOVED = new Set(['/operations/availability'])

// Enterprise 전용 MOAVI 항목 — 커뮤니티판·라이선스 없음·만료면 메뉴에서 숨김 (화면·API 도 막음)
//  값은 lib/moavi/edition.ts 의 MOAVI_ENTERPRISE_FEATURE 와 같게 (모든 Enterprise 판에 있는 라이선스 항목)
const ENTERPRISE_ONLY = { '/infrastructure/gpu': 'gpu_management' }

// 원래 메뉴에 없는 MOAVI 항목 — 하드웨어 상태(BMC) 화면 (overlay app/(dashboard)/infrastructure/hardware, 보기 전용 · 노드 조회 권한)
//  VM 배포 (overlay app/(dashboard)/automation/deploy — 요청·승인·자동 생성, VM 생성 권한)
//   → 메뉴에는 넣지 않음 (SECTIONS 에서 뺌). 일반 배포는 템플릿 메뉴, 이 화면은 AI 도우미가 주는 승인 링크로만 엶
//  관제 화면 (overlay app/(dashboard)/infrastructure/noc) — 전체 화면. 토폴로지와 같은 조건 (서버 이름이 보이므로 테넌트·VM 범위 역할에는 숨김)
const extraItems = t => ({
  '/infrastructure/noc': {
    label: t('navigation.moaviNoc'),
    icon: 'ri-dashboard-3-line',
    href: '/infrastructure/noc',
    permissions: ['vm.view', 'node.view'],
    requires: { isProviderTenant: true, infraScope: true },
  },
  '/automation/deploy': {
    label: t('navigation.moaviDeploy'),
    icon: 'ri-rocket-2-line',
    href: '/automation/deploy',
    permissions: ['vm.create'],
    requires: { isProviderTenant: true, infraScope: true },
  },
  '/infrastructure/kubernetes': {
    label: t('navigation.moaviKubernetes'),
    icon: 'ri-ship-2-line',
    href: '/infrastructure/kubernetes',
    permissions: ['k8s.view'],
    requiredFeature: 'kubernetes', // 별도 라이선스 (lib/moavi/edition.ts 의 MOAVI_KUBERNETES_FEATURE)
    requires: { isProviderTenant: true, infraScope: true },
  },
  '/infrastructure/hardware': {
    label: t('navigation.moaviHardware'),
    icon: 'ri-heart-pulse-line',
    href: '/infrastructure/hardware',
    permissions: ['node.view'],
    requires: { isProviderTenant: true, infraScope: true },
  },
})

export function moaviMenu(items, t) {
  const byHref = new Map()
  const owner = new Map() // href → 원래 섹션 (남은 항목을 원래 이름으로 돌려놓을 때)
  const top = []
  const tailSections = []

  for (const item of items) {
    if (item.isSection) {
      tailSections.push({ ...item, children: [] })
      for (const c of item.children || []) {
        if (c.href && REMOVED.has(c.href)) continue
        if (c.href) {
          byHref.set(c.href, c)
          owner.set(c.href, tailSections[tailSections.length - 1])
        } else {
          tailSections[tailSections.length - 1].children.push(c)
        }
      }
    } else {
      top.push(item)
    }
  }

  const extras = extraItems(t)
  const used = new Set()
  const sections = SECTIONS.map(([key, icon, hrefs]) => ({
    isSection: true,
    label: t(key),
    icon,
    children: hrefs
      .map(h => {
        const it = byHref.get(h) || extras[h]
        if (it) used.add(h)
        return it && ENTERPRISE_ONLY[h] && !it.requiredFeature ? { ...it, requiredFeature: ENTERPRISE_ONLY[h] } : it
      })
      .filter(Boolean),
  })).filter(s => s.children.length)

  // 옮기지 않은 항목은 원래 섹션에 (보안·계정, 설정, 업스트림 새 메뉴)
  for (const [href, it] of byHref) if (!used.has(href)) owner.get(href).children.push(it)

  return [...top, ...sections, ...tailSections.filter(s => s.children.length)]
}
