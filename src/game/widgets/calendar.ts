import {wrap} from '../geometry.ts'
import {tick} from '../sound.ts'
import {button, pressing} from './parts.ts'
import {control, fixed} from './widget.ts'

const MONTHS = [
  'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
  'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'
] as const

const YEAR = 2027

const daysIn = (month: number) => new Date(Date.UTC(YEAR, month + 1, 0)).getUTCDate()

/** Every day of the year. */
export const DATES = MONTHS.flatMap((name, month) =>
  Array.from({length: daysIn(month)}, (_, i) => `${i + 1} ${name}`))

export const calendar = control({
  label: 'Calendar', level: 3, size: 'block', minRows: 3, seconds: 20, stateful: true,
  options: fixed(...DATES),
  // Kept on one line.
  order: (name, value) => `Set the ${name} to ${value.replace(' ', '\u00a0')}`,

  mount(root, {state}, emit) {
    root.classList.add('calendar')
    let chosen = state
    let month = MONTHS.findIndex(name => state.endsWith(` ${name}`))

    const header = document.createElement('header')
    const page = document.createElement('div')
    page.className = 'dates'
    root.append(header, page)

    const show = () => {
      title.textContent = MONTHS[month]
      page.replaceChildren()
      for (let day = 1; day <= daysIn(month); day++) {
        const date = `${day} ${MONTHS[month]}`
        const element = button(page, `${day}`, () => {
          chosen = date
          page.querySelector('.chosen')?.classList.remove('chosen')
          element.classList.add('chosen')
          tick()
          emit(date)
        })
        element.classList.toggle('chosen', date === chosen)
      }
      // Weeks start on Monday, as they should.
      const first = (new Date(Date.UTC(YEAR, month, 1)).getUTCDay() + 6) % 7
      ;(page.firstElementChild as HTMLElement).style.gridColumnStart = `${first + 1}`
    }
    const turn = (by: number) => () => {
      month = wrap(month + by, MONTHS.length)
      tick()
      show()
    }
    const earlier = button(header, '', turn(-1))
    earlier.className = 'earlier'
    earlier.setAttribute('aria-label', 'Earlier')
    const title = document.createElement('p')
    header.append(title)
    const later = button(header, '', turn(1))
    later.className = 'later'
    later.setAttribute('aria-label', 'Later')
    show()
    return {
      *demo(goal) {
        const [day, name] = goal.split(' ')
        const to = MONTHS.findIndex(month => month === name)
        // Whichever way round the year is shorter.
        const arrow = wrap(to - month, MONTHS.length) > MONTHS.length / 2 ? earlier : later
        while (month !== to) yield {press: arrow}
        yield* pressing(page, [day])
      }
    }
  }
})
