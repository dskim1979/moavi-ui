// MOAVI: 외부 MCP 의 삭제 계열 도구는 AI 에 주지 않음
import { describe, expect, it } from "vitest"

import { isBlockedTool } from "./mcpClient"

describe("isBlockedTool", () => {
  it("blocks tools the server marks as destructive", () => {
    expect(isBlockedTool({ name: "modify_volume", annotations: { destructiveHint: true } })).toBe(true)
  })

  it("blocks delete and remove style names even without hints", () => {
    for (const name of ["delete_volume", "remove_igroup_initiator", "volume_delete", "destroy-pool", "unmap.lun", "drop"]) {
      expect(isBlockedTool({ name }), name).toBe(true)
    }
  })

  it("keeps read and create tools", () => {
    for (const name of ["ontap_get", "list_registered_clusters", "create_snapshot", "get_deleted_items", "removeable_media_report", "describe_ontap_endpoint"]) {
      expect(isBlockedTool({ name, annotations: { readOnlyHint: true } }), name).toBe(false)
    }
  })

  it("does not treat a missing hint as destructive", () => {
    expect(isBlockedTool({ name: "list_qos_policies" })).toBe(false)
    expect(isBlockedTool({ name: "create_volume", annotations: { destructiveHint: false } })).toBe(false)
  })
})
