// The labels round the nudgers.
import {el} from './parts.ts'

/** Which way is which. */
export const sign = (symbol: string, ...words: string[]) => el('span', 'sign', el('b', '', symbol), ...words)
