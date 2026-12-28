import { NextResponse } from "next/server"

import { pveFetch } from "@/lib/proxmox/client"
import { getConnectionById } from "@/lib/connections/getConnection"
import { buildStorageResourceId, checkPermission, PERMISSIONS } from "@/lib/rbac"
import { guardTenantStorageWrite } from "@/lib/vdc/scope"
import { tenantVolumeRefusal } from "@/lib/vdc/volumeGuard"
import { getTenantInfrastructureScope } from "@/lib/tenant/infraScope"
import { getCurrentTenantId } from "@/lib/tenant"
import { withPublicApiGuard } from "@/lib/api-tokens/routeGuard"
import { withAudit } from "@/lib/audit/withAudit"

export const runtime = "nodejs"

// DELETE /api/v1/connections/{id}/nodes/{node}/storage/{storage}/content/{volid}
// Delete a volume from Proxmox storage
async function deleteHandler(
  _req: Request,
  ctx: { params: Promise<{ id: string; node: string; storage: string; volid: string }> }
) {
  try {
    const { id, node, storage, volid } = await ctx.params

    // Judged on the storage itself (issue #921).
    const denied = await checkPermission(PERMISSIONS.STORAGE_DELETE, "storage", buildStorageResourceId(id, storage))
    if (denied) return denied

    // Next already decoded the segment once (%2F included): this is the full
    // volid (storage:path) as Proxmox names it. Decoding it again would turn
    // a file named "a%20b.iso" into "a b.iso", and fail on a bare "%".
    const decodedVolid = volid
    // Volid format is "<storage>:<contentType>/<filename>".
    const filename = /^[^:]+:[^/]+\/(.+)$/.exec(decodedVolid)?.[1] || ''

    // The guard needs the target filename: on an ISO library that allows
    // uploads a tenant may only delete its own `custom-<slug>-*` files (#894).
    const storageBlock = await guardTenantStorageWrite(id, storage, { filename })
    if (storageBlock) return storageBlock

    const conn = await getConnectionById(id)

    // provider + msp own the full cluster; a vDC tenant deletes its own
    // volumes only (disks and backups of its guests included). Judged on all
    // of its vDCs, whatever the view context.
    const tenantId = await getCurrentTenantId()
    const infra = await getTenantInfrastructureScope(tenantId, { ignoreVdcContext: true })
    const notOwned = await tenantVolumeRefusal({ tenantId, connectionId: id, conn, infra, node, storage, volid: decodedVolid })
    if (notOwned) return notOwned

    await pveFetch<any>(
      conn,
      `/nodes/${encodeURIComponent(node)}/storage/${encodeURIComponent(storage)}/content/${encodeURIComponent(decodedVolid)}`,
      { method: "DELETE" }
    )

    const { audit } = await import("@/lib/audit")
    await audit({
      action: "delete" as any,
      category: "storage",
      resourceType: "storage",
      resourceId: storage,
      details: { node, connectionId: id, volid: decodedVolid },
    })

    return NextResponse.json({ success: true })
  } catch (e: any) {
    console.error("Error deleting storage content:", e)
    return NextResponse.json({ error: e?.message || String(e) }, { status: 500 })
  }
}

export const DELETE = withAudit({ category: "storage", resourceType: "content", resourceParam: "volid" }, withPublicApiGuard("storage-content-delete", deleteHandler))
