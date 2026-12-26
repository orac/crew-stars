// The arrow that tells a drill's safe or telephone which way to turn.
import {pointAt} from '../geometry.ts'
import {draw} from './parts.ts'

/** An arrow round a dial, clockwise from the top or the other way. Hidden unless it has the class `now`. */
export const turnArrow = (svg: SVGSVGElement, cx: number, cy: number, radius: number, way: 1 | -1, end = 66) => {
  const at = (degrees: number, reach: number) => {
    const {x, y} = pointAt({x: cx, y: cy}, reach, way * degrees)
    return `${x} ${y}`
  }
  const group = draw(svg, 'g', {class: 'turn'})
  const back = (11 * 57) / radius
  const d = `M${at(17, radius)}A${radius} ${radius} 0 0 ${way === 1 ? 1 : 0} ${at(end, radius)}`
    + `M${at(end - back, radius - 8)}L${at(end + 2, radius)}L${at(end - back - 2, radius + 8)}`
  draw(group, 'path', {d, class: 'casing'})
  draw(group, 'path', {d, class: 'face'})
  return group
}
