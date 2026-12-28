export type Random = () => number

export const pick = <T>(options: readonly T[], random: Random): T =>
  options[Math.floor(random() * options.length)]

/**
 * Some of the items, in a random order. It takes one random number for each, however
 * many there are to choose from, so a seed plays the same game with longer word lists.
 */
export const sample = <T>(items: readonly T[], count: number, random: Random): T[] => {
  const left = [...items]
  return Array.from({length: Math.min(count, left.length)}, () =>
    left.splice(Math.floor(random() * left.length), 1)[0])
}

export const shuffle =<T>(items: readonly T[], random: Random): T[] => {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}
