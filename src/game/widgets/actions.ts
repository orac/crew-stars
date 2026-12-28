import {tap} from '../haptics.ts'
import {list} from '../list.ts'
import {sample} from '../random.ts'
import {clunk} from '../sound.ts'
import verbs from '../words/verbs.txt?raw'
import {cap, pressing} from './parts.ts'
import {control} from './widget.ts'

const VERBS = list(verbs)

/** Two to begin with, as four are a lot to read. */
const verbsPerPanel = (practice: number) => practice < 5 ? 2 : 4

export const actions = control({
  label: 'Buttons', level: 1, size: 'half', seconds: 13,
  options: (random, practice) => sample(VERBS, verbsPerPanel(practice), random),
  order: (name, value) => `${value} the ${name}`,

  mount(root, {options}, emit) {
    root.classList.add('actions')
    root.classList.toggle('pair', options.length === 2)
    root.style.setProperty('--longest', `${Math.max(...options.map(({length}) => length))}`)
    options.forEach((verb, i) =>
      cap(root, verb, ['bone', 'amber', 'red', 'bone'][i % 4], () => {
        clunk()
        tap()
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
