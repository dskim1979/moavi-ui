import { describe, it, expect, vi, beforeEach } from "vitest"

const { requestMock } = vi.hoisted(() => ({ requestMock: vi.fn() }))

vi.mock("undici", async (importOriginal) => {
  const actual = await importOriginal<typeof import("undici")>()
  return { ...actual, request: requestMock }
})
vi.mock("../connections/getConnection", () => ({ invalidateConnectionCache: vi.fn() }))
vi.mock("../license/exclusions", async importOriginal => ({ ...(await importOriginal<typeof import("../license/exclusions")>()), isConnectionLicenseExcluded: async () => false }))

const { pveFetch, isClosedSocketError, PveApplicationError } = await import("./client")

const ok = (data: unknown) => ({ statusCode: 200, body: { text: async () => JSON.stringify({ data }) } })
const closed = () => Object.assign(new Error("other side closed"), { code: "UND_ERR_SOCKET" })
const conn = { baseUrl: "https://pve.example.com:8006", apiToken: "u@pam!t=s" }

beforeEach(() => { requestMock.mockReset() })

// MOAVI: pveproxy 가 쉬던 연결을 먼저 닫아 Ceph 화면에 "클러스터에 연결할 수 없음"이 잠깐씩 나오던 것
describe("pveFetch on a socket the node just closed", () => {
  it("sends a read once more", async () => {
    requestMock.mockRejectedValueOnce(closed()).mockResolvedValueOnce(ok("up"))
    await expect(pveFetch<any>(conn, "/cluster/ceph/status")).resolves.toBe("up")
    expect(requestMock).toHaveBeenCalledTimes(2)
  })

  it("gives up after that single retry", async () => {
    requestMock.mockRejectedValue(closed())
    await expect(pveFetch<any>(conn, "/cluster/ceph/status")).rejects.toThrow("other side closed")
    expect(requestMock).toHaveBeenCalledTimes(2)
  })

  it("never repeats a write", async () => {
    requestMock.mockRejectedValue(closed())
    await expect(pveFetch<any>(conn, "/nodes/n1/qemu/100/status/start", { method: "POST" })).rejects.toThrow("other side closed")
    expect(requestMock).toHaveBeenCalledTimes(1)
  })

  it("reads the code, not a message that quotes it", () => {
    expect(isClosedSocketError(Object.assign(new Error("fetch failed"), { cause: closed() }))).toBe(true)
    expect(isClosedSocketError(new Error("other side closed"))).toBe(false)
    expect(isClosedSocketError(new PveApplicationError("PVE 500: UND_ERR_SOCKET", 500))).toBe(false)
  })
})
