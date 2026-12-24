/** Counts things by their descriptions. */
export function countByName(names: Iterable<string>): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const name of names) counts[name] = (counts[name] ?? 0) + 1
  return counts
}

/** Describes what there is more of than before. */
export function findGrowth(before: Record<string, number>, after: Record<string, number>): string[] {
  return Object.entries(after).filter(([name, count]) => count > (before[name] ?? 0))
    .map(([name, count]) => `${name} from ${before[name] ?? 0} to ${count}`)
}
