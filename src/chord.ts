// Holding the dive button plays a note, a different one on each phone, so that a
// crew all holding on makes a chord.
import {inTurn} from './turns.ts'

const MIDDLE_C = 261.63

/** Each player's is a major third above the last's. Three of those make an octave. */
export const pitchFor = (self: string, crew: string[]) => MIDDLE_C * 2 ** (inTurn(crew).indexOf(self) / 3)
