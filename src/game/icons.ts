// Pictures for widgets to be labelled with, where a word would make it too easy.
import {shuffle, type Random} from './random.ts'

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

/** Takes this many icons, all different. */
export type TakeIcons = (count: number) => string[]

/** One level's icons. As with names, none is used twice unless they've all been used. */
export const createIcons = (random: Random): TakeIcons => {
  let stock: string[] = []
  return count => {
    const taken: string[] = []
    while (taken.length < count) {
      if (!stock.length) stock = shuffle(ICONS.filter(icon => !taken.includes(icon)), random)
      taken.push(stock.pop()!)
    }
    return taken
  }
}
