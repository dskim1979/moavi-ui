// js-yaml 에 타입 선언이 없음 — MOAVI 가 쓰는 것만
declare module "js-yaml" {
  const yaml: {
    JSON_SCHEMA: unknown
    load(text: string, options?: { schema?: unknown }): unknown
    loadAll(text: string, iterator?: null, options?: { schema?: unknown }): unknown[]
    dump(value: unknown, options?: { lineWidth?: number; noRefs?: boolean; sortKeys?: boolean }): string
  }
  export default yaml
}
