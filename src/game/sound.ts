let context: AudioContext | null = null
let muted = false
/**
 * For demonstrations, as a roomful of them would be a racket. Sounds already
 * playing carry on, as they're real.
 */
export const setMuted = (value: boolean) => void (muted = value)
export const isMuted = () => muted

/** Half a second of nothing, as a WAV file. */
const silentFile = () => {
  const [RATE, LENGTH, HEADER] = [8000, 4000, 44]
  const bytes = new Uint8Array(HEADER + LENGTH).fill(128)
  const view = new DataView(bytes.buffer)
  const write = (at: number, text: string) => [...text].forEach((char, i) => view.setUint8(at + i, char.charCodeAt(0)))
  write(0, 'RIFF')
  view.setUint32(4, HEADER - 8 + LENGTH, true)
  write(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  // Uncompressed, in mono, with one byte to a sample.
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, RATE, true)
  view.setUint32(28, RATE, true)
  view.setUint16(32, 1, true)
  view.setUint16(34, 8, true)
  write(36, 'data')
  view.setUint32(40, LENGTH, true)
  return `data:audio/wav;base64,${btoa(String.fromCharCode(...bytes))}`
}

/**
 * iPhones drop a page's sounds when they're set to silent, but not its videos'. While
 * something like a video is playing, the rest is treated the same, so play silence.
 */
let silence: HTMLAudioElement | null = null
const keepAudible = () => {
  if (!navigator.vendor?.startsWith('Apple') || !navigator.maxTouchPoints) return
  // Newer ones can simply be told, but it's not always enough.
  const {audioSession} = navigator as {audioSession?: {type: string}}
  if (audioSession) audioSession.type = 'playback'
  if (!silence) {
    silence = new Audio(silentFile())
    silence.loop = true
    // It's nothing to offer to play on the television.
    silence.setAttribute('x-webkit-airplay', 'deny')
    silence.disableRemotePlayback = true
    // Nor to go on with once they've gone elsewhere.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) silence?.pause()
    })
  }
  if (silence.paused) silence.play().catch(() => {})
}

/** How long to give a context to wake up before giving up on it. */
const WAKE_MS = 1000
let askedAt = 0
/** Only for when the browser would allow it, as asking at any other time can leave a context stuck. */
const wake = () => {
  if (typeof AudioContext === 'undefined') return
  keepAudible()
  if (context?.state === 'running') return
  const now = performance.now()
  if (context && now - askedAt > WAKE_MS) {
    // It's been asked already and never woke, or has been stopped by a phone call or the like.
    context.close().catch(() => {})
    context = null
  }
  if (!context) {
    context = new AudioContext()
    askedAt = now
  }
  context.resume().catch(() => {})
}

// Browsers only allow sound after a touch, so wake up on every one until it takes.
// The start of a touch isn't enough for Safari, but the start of a click is. Capturing comes
// first, so that a sound which the touch itself sets off has a context to be made in.
// Widgets import this, and the tests load them in Node, where there's nothing to touch.
for (const type of ['mousedown', 'pointerup', 'touchend', 'click', 'keydown']) {
  globalThis.addEventListener?.(type, wake, {capture: true})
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
  // It may have been replaced by the time this stops.
  const mine = context
  const {currentTime: start} = mine
  // The swell and the fade have an amplifier each, as nothing can cut a curve short.
  const level = amplifier(0.16, start)
  const swell = amplifier(0, start, level)
  swell.gain.setValueCurveAtTime(ATTACK, start, ATTACK_SECONDS)
  // An octave above as well, as phones' speakers make little of low notes.
  const oscillators = [1, 2].map(multiple => {
    const oscillator = mine.createOscillator()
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
        oscillator.frequency.setTargetAtTime(to * multiple, mine.currentTime, 0.04)
      }
    },
    stop() {
      const now = mine.currentTime
      level.gain.setTargetAtTime(0, now, 0.05)
      for (const {oscillator} of oscillators) oscillator.stop(now + 0.4)
    }
  }
}

export const tick = () => tone(880, 0.04, 'square')
export const success = () => [523, 659, 784].forEach((f, i) => tone(f, 0.12, 'triangle', i * 0.07))
export const failure = () => [220, 155].forEach((f, i) => tone(f, 0.25, 'sawtooth', i * 0.15))

/** A small brass bell, whose overtones aren't in tune with it. */
export const ding = () => [[1, 0.7], [2.76, 0.35], [5.4, 0.15]].forEach(([ratio, seconds]) => tone(1050 * ratio, seconds, 'sine'))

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
