/**
 * Some NFS servers report "no limit" as about 2^56 bytes (64 PiB). That is not capacity: one such
 * share turns the whole fleet into 65,000 TB at 0 % used, so it stays out of every total, average and
 * trend, and tables show "no limit" instead of a size. Same limit as the engine's reports (32 PiB).
 */
export const UNLIMITED_BYTES = 2 ** 55

export const isUnlimited = (total: unknown): boolean => Number(total) >= UNLIMITED_BYTES

/** The storages whose size is real: the ones a total may count. */
export const sized = <T extends { total?: number | null }>(list: T[]): T[] => list.filter(s => !isUnlimited(s.total))
