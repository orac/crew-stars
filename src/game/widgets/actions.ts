import {shuffle} from '../random.ts'
import {clunk} from '../sound.ts'
import {cap, pressing} from './parts.ts'
import {control} from './widget.ts'

const VERBS = [
  'PRIME', 'REBOOT', 'VENT', 'FLUSH', 'WAX', 'TICKLE', 'EJECT', 'DEFROST', 'POLISH', 'SOOTHE',
  'BRIBE', 'INVERT', 'SUBMERGE', 'RATTLE', 'SALUTE', 'UNPLUG', 'GREASE', 'SCOLD', 'SPIN', 'DRAIN',
  'ALIGN', 'CUDDLE', 'PURGE', 'DETUNE', 'HUMBLE', 'SERENADE', 'BLESS', 'MARINATE', 'DEGLAZE',
  'QUANTISE', 'COMPRESS', 'REVERSE', 'JIGGLE', 'CALIBRATE', 'ENGAGE', 'DETACH', 'REMIX', 'FLUFF',
  'BEDAZZLE', 'FLATTER'
] as const

/** Two to begin with, as four are a lot to read. */
const verbsPerPanel = (practice: number) => practice < 5 ? 2 : 4

export const actions = control({
  label: 'Buttons', level: 1, size: 'half', seconds: 13,
  options: (random, practice) => shuffle(VERBS, random).slice(0, verbsPerPanel(practice)),
  order: (name, value) => `${value} the ${name}`,

  mount(root, {options}, emit) {
    root.classList.add('actions')
    root.classList.toggle('pair', options.length === 2)
    root.style.setProperty('--longest', `${Math.max(...options.map(({length}) => length))}`)
    options.forEach((verb, i) =>
      cap(root, verb, ['bone', 'amber', 'red', 'bone'][i % 4], () => {
        clunk()
        emit(verb)
      })
    )
    return {
      *demo(goal) {
        yield* pressing(root, [goal])
      }
    }
  }
})
