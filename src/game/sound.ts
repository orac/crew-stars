let context: AudioContext | null = null
let muted = false
const createContext = () => {
  // iPhones treat a page's sounds as background noise, and drop them when the phone's
  // set to silent, unless they're said to matter. Only Safari has this.
  const {audioSession} = navigator as {audioSession?: {type: string}}
  if (audioSession) audioSession.type = 'playback'
  return new AudioContext()
}

/**
 * For demonstrations, as a roomful of them would be a racket. Sounds already
 * playing carry on, as they're real.
 */
export const setMuted = (value: boolean) => void (muted = value)

// Browsers only allow sound after a touch, so wake up on every one until it takes.
// Safari on phones counts only the end of it, and not always as a pointer event, so
// listen for everything that any of them might mean. Capturing comes first, so that a sound which the
// touch itself sets off has a context to be made in.
// Widgets import this, and the tests load them in Node, where there's nothing to touch.
for (const type of ['pointerdown', 'mousedown', 'pointerup', 'touchend', 'click', 'keydown']) {
  globalThis.addEventListener?.(type, () => {
    context ??= createContext()
    if (context.state !== 'running') context.resume().catch(() => {})
  }, {capture: true})
}

/** Builds a sound to start `delay` seconds from now, if there's anyone to hear it. */
const play = (delay: number, build: (start: number) => void) => {
  if (!muted && context?.state === 'running') build(context.currentTime + delay)
}

// What sounds are made of. Only for use inside `play`.

/** Seconds after the start, the value to be at then, and how to get there: by default, in a jump. */
type Point = [at: number, value: number, curve?: 'linear' | 'exponential']
/** A value that holds, or an envelope through a series of points. */
type Value = number | Point[]

const RAMPS = {linear: 'linearRampToValueAtTime', exponential: 'exponentialRampToValueAtTime'} as const

const set = (param: AudioParam, value: Value, start: number) => {
  if (typeof value === 'number') param.value = value
  else {
    for (const [at, to, curve] of value) param[curve ? RAMPS[curve] : 'setValueAtTime'](to, start + at)
  }
}

const amplifier = (level: Value, start: number, into: AudioNode = context!.destination) => {
  const gain = context!.createGain()
  set(gain.gain, level, start)
  gain.connect(into)
  return gain
}

const filter = (type: BiquadFilterType, frequency: Value, start: number, into: AudioNode) => {
  const node = context!.createBiquadFilter()
  node.type = type
  set(node.frequency, frequency, start)
  node.connect(into)
  return node
}

const voice = (type: OscillatorType, frequency: Value, start: number, seconds: number, into: AudioNode) => {
  const oscillator = context!.createOscillator()
  oscillator.type = type
  set(oscillator.frequency, frequency, start)
  oscillator.connect(into)
  oscillator.start(start)
  oscillator.stop(start + seconds)
}

/** White noise that dies away, the faster the higher `decay`. */
const noise = (seconds: number, decay: number, start: number, into: AudioNode) => {
  const length = Math.floor(context!.sampleRate * seconds)
  const buffer = context!.createBuffer(1, length, context!.sampleRate)
  const samples = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) samples[i] = (Math.random() * 2 - 1) * (1 - i / length) ** decay
  const source = context!.createBufferSource()
  source.buffer = buffer
  source.connect(into)
  source.start(start)
}

// The sounds themselves.

export const tone = (
  frequency: number,
  seconds = 0.15,
  type: OscillatorType = 'triangle',
  delay = 0
) =>
  play(delay, start => {
    const envelope = amplifier([[0, 0.0001], [0.01, 0.2, 'exponential'], [seconds, 0.0001, 'exponential']], start)
    voice(type, frequency, start, seconds, envelope)
  })

/** Rises quickly and then ever more slowly, from 0 to 1, as a logarithm does. */
const ATTACK = Float32Array.from({length: 128}, (_, i) => Math.log10(1 + (9 * i) / 127))
const ATTACK_SECONDS = 0.7

/** A note that swells and goes on until it's stopped. */
export const drone = (frequency: number) => {
  // Even if it has yet to wake up, in which case this is heard once it does.
  if (!context) return null
  const {currentTime: start} = context
  // The swell and the fade have an amplifier each, as nothing can cut a curve short.
  const level = amplifier(0.16, start)
  const swell = amplifier(0, start, level)
  swell.gain.setValueCurveAtTime(ATTACK, start, ATTACK_SECONDS)
  // An octave above as well, as phones' speakers make little of low notes.
  const oscillators = [1, 2].map(multiple => {
    const oscillator = context!.createOscillator()
    oscillator.type = multiple === 1 ? 'triangle' : 'sine'
    oscillator.frequency.value = frequency * multiple
    oscillator.connect(multiple === 1 ? swell : amplifier(0.3, start, swell))
    oscillator.start()
    return {oscillator, multiple}
  })
  return {
    /** Glides to another note, unless it's there already. */
    tune(to: number) {
      if (to === frequency) return
      frequency = to
      for (const {oscillator, multiple} of oscillators) {
        oscillator.frequency.setTargetAtTime(to * multiple, context!.currentTime, 0.04)
      }
    },
    stop() {
      const now = context!.currentTime
      level.gain.setTargetAtTime(0, now, 0.05)
      for (const {oscillator} of oscillators) oscillator.stop(now + 0.4)
    }
  }
}

export const tick = () => tone(880, 0.04, 'square')
export const success = () => [523, 659, 784].forEach((f, i) => tone(f, 0.12, 'triangle', i * 0.07))
export const failure = () => [220, 155].forEach((f, i) => tone(f, 0.25, 'sawtooth', i * 0.15))

/** A mechanical thunk: a snap of filtered noise over a low knock. */
export const clunk = () =>
  play(0, start => {
    noise(0.04, 3, start, filter('bandpass', 1800, start, amplifier(0.7, start)))
    tone(110, 0.06, 'sine')
  })

/** One whoop of the klaxon. It gets higher as `urgency` goes from 0 to 1. */
export const klaxon = (urgency: number) =>
  play(0, start => {
    const envelope = amplifier(
      [[0, 0.0001], [0.02, 0.28, 'exponential'], [0.2, 0.28], [0.28, 0.0001, 'exponential']],
      start
    )
    const whoop: Point[] = [[0, 330 + 160 * urgency], [0.24, 620 + 380 * urgency, 'linear']]
    voice('sawtooth', whoop, start, 0.28, envelope)
  })

/** A deep underwater boom, from a small pop at 0 to the big one at 1. */
export const explosion = (size: number, delay = 0) =>
  play(delay, start => {
    const seconds = 0.6 + 1.6 * size
    const muffled = filter(
      'lowpass',
      [[0, 2600], [seconds, 90, 'exponential']],
      start,
      amplifier(0.45 + 0.4 * size, start)
    )
    noise(seconds, 2.5, start, muffled)
    // The thump you feel: a sine that drops like a kick drum's.
    const length = 0.3 + 0.5 * size
    const weight = amplifier([[0, 0.6], [length, 0.0001, 'exponential']], start)
    voice('sine', [[0, 150], [0.35, 32, 'exponential']], start, length, weight)
  })

/** Tortured metal: two detuned saws sliding down through a resonance. */
export const groan = (delay = 0) =>
  play(delay, start => {
    const envelope = amplifier([[0, 0.0001], [0.3, 0.5, 'exponential'], [1.6, 0.0001, 'exponential']], start)
    const resonance = filter('bandpass', [[0, 700], [1.6, 260, 'linear']], start, envelope)
    resonance.Q.value = 7
    for (const frequency of [96, 101]) {
      voice('sawtooth', [[0, frequency], [1.6, frequency * 0.55, 'linear']], start, 1.6, resonance)
    }
  })
