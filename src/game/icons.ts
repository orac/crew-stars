// Pictures for widgets to be labelled with, where a word would make it too easy.
import {pick, sample, type Random} from './random.ts'

// Each is a single character that's drawn as a picture without being asked, and
// all of them are old enough for any phone. None looks much like another, or like
// anything on another widget: no keys, clocks, telephones or tortoises.
export const ICONS = [
  ...'🐙🦀🐳🐧🦆🦉🦇🦋🐌🐝🐞🐍🦖🐘🦒🐪🦔🐓🐈🐑🐖🦄🐸🐒🦐',
  ...'🌵🌻🍄🍁🌈🌍🌙🔥⛄⚡',
  ...'🍌🍉🍒🍍🥑🥕🌽🧀🥚🥐🥨🍕🍔🌭🌮🍩🎂🍦🍭🍿🍷🍺☕',
  ...'🎈🎁🎩👑👓👠👢🧦👖🧤💄💍🌂🎒',
  ...'🎸🎺🎻🥁🔔🎤🎧',
  ...'🚀🚁🚲🚂⛵🚜🛸⛺🎡🗿',
  ...'🔨🧲🔭💡📎💣🎲🎯🧩🧸🏆🏀🎱💎🚽🛁📷',
  ...'👻👽🤖💀💋👂👣🧠🦷💩'
]

/** One level's icons. As with names, none is used twice unless they've all been used. */
export const createIcons = (random: Random) => {
  const used = new Set<string>()
  const use = (icons: string[]) => {
    for (const icon of icons) used.add(icon)
    return icons
  }
  return {
    /** Takes this many, all different. */
    take(count: number) {
      const fresh = sample(ICONS.filter(icon => !used.has(icon)), count, random)
      const repeats = sample(ICONS.filter(icon => !fresh.includes(icon)), count - fresh.length, random)
      return use([...fresh, ...repeats])
    },
    /** Takes one of these sets, whose icons needn't be among those above. */
    takeSet(sets: string[][]) {
      const fresh = sets.filter(set => !set.some(icon => used.has(icon)))
      return use(pick(fresh.length ? fresh : sets, random))
    }
  }
}

export type Icons = ReturnType<typeof createIcons>
