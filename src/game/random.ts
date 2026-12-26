export type Random = () => number

export const pick = <T>(options: readonly T[], random: Random): T =>
  options[Math.floor(random() * options.length)]

export const shuffle = <T>(items: readonly T[], random: Random): T[] => {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}
