'use client'

import PermissionGuard from '@/components/guards/PermissionGuard'
import StorageOverview from '@/components/moavi/MoaviStorageTabs'

export default function StorageOverviewPageGuarded() {
  return (
    <PermissionGuard permission='storage.admin'>
      <StorageOverview />
    </PermissionGuard>
  )
}
