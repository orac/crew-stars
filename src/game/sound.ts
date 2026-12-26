let context: AudioContext | null = null
let muted = false
/** For demonstrations, as a roomful of them would be a racket. */
export const setMuted = (value: boolean) => void (muted = value)

// Browsers only allow sound after a touch, so wake up on every one until it takes.
// Widgets import this, and the tests load them in Node, where there's nothing to touch.
globalThis.addEventListener?.('pointerdown', () => {
  context ??= new AudioContext()
  if (context.state !== 'running') void context.resume()
})

export const tone = (
  frequency: number,
  seconds = 0.15,
  type: OscillatorType = 'triangle',
  delay = 0
) => {
  if (muted || context?.state !== 'running') return
  const start = context.currentTime + delay
  const oscillator = context.createOscillator()
  const gain = context.createGain()
  oscillator.type = type
  oscillator.frequency.value = frequency
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(0.2, start + 0.01)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds)
  oscillator.connect(gain).connect(context.destination)
  oscillator.start(start)
  oscillator.stop(start + seconds)
}

export const tick = () => tone(880, 0.04, 'square')
export const success = () => [523, 659, 784].forEach((f, i) => tone(f, 0.12, 'triangle', i * 0.07))
export const failure = () => [220, 155].forEach((f, i) => tone(f, 0.25, 'sawtooth', i * 0.15))

/** A mechanical thunk: a snap of filtered noise over a low knock. */
export const clunk = () => {
  if (muted || context?.state !== 'running') return
  const start = context.currentTime
  const length = Math.floor(context.sampleRate * 0.04)
  const buffer = context.createBuffer(1, length, context.sampleRate)
  const samples = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) samples[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3
  const noise = context.createBufferSource()
  noise.buffer = buffer
  const filter = context.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = 1800
  const gain = context.createGain()
  gain.gain.value = 0.7
  noise.connect(filter).connect(gain).connect(context.destination)
  noise.start(start)
  tone(110, 0.06, 'sine')
}

/** One whoop of the klaxon. It gets higher as `urgency` goes from 0 to 1. */
export const klaxon = (urgency: number) => {
  if (muted || context?.state !== 'running') return
  const start = context.currentTime
  const oscillator = context.createOscillator()
  const gain = context.createGain()
  oscillator.type = 'sawtooth'
  oscillator.frequency.setValueAtTime(330 + 160 * urgency, start)
  oscillator.frequency.linearRampToValueAtTime(620 + 380 * urgency, start + 0.24)
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(0.28, start + 0.02)
  gain.gain.setValueAtTime(0.28, start + 0.2)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28)
  oscillator.connect(gain).connect(context.destination)
  oscillator.start(start)
  oscillator.stop(start + 0.28)
}

/** A deep underwater boom, from a small pop at 0 to the big one at 1. */
export const explosion = (size: number, delay = 0) => {
  if (muted || context?.state !== 'running') return
  const start = context.currentTime + delay
  const seconds = 0.6 + 1.6 * size
  const length = Math.floor(context.sampleRate * seconds)
  const buffer = context.createBuffer(1, length, context.sampleRate)
  const samples = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) samples[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2.5
  const noise = context.createBufferSource()
  noise.buffer = buffer
  const filter = context.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(2600, start)
  filter.frequency.exponentialRampToValueAtTime(90, start + seconds)
  const gain = context.createGain()
  gain.gain.value = 0.45 + 0.4 * size
  noise.connect(filter).connect(gain).connect(context.destination)
  noise.start(start)
  // The thump you feel: a sine that drops like a kick drum's.
  const thump = context.createOscillator()
  const weight = context.createGain()
  thump.frequency.setValueAtTime(150, start)
  thump.frequency.exponentialRampToValueAtTime(32, start + 0.35)
  weight.gain.setValueAtTime(0.6, start)
  weight.gain.exponentialRampToValueAtTime(0.0001, start + 0.3 + 0.5 * size)
  thump.connect(weight).connect(context.destination)
  thump.start(start)
  thump.stop(start + 0.3 + 0.5 * size)
}

/** Tortured metal: two detuned saws sliding down through a resonance. */
export const groan = (delay = 0) => {
  if (muted || context?.state !== 'running') return
  const start = context.currentTime + delay
  const filter = context.createBiquadFilter()
  filter.type = 'bandpass'
  filter.Q.value = 7
  filter.frequency.setValueAtTime(700, start)
  filter.frequency.linearRampToValueAtTime(260, start + 1.6)
  const gain = context.createGain()
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(0.5, start + 0.3)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.6)
  filter.connect(gain).connect(context.destination)
  for (const frequency of [96, 101]) {
    const oscillator = context.createOscillator()
    oscillator.type = 'sawtooth'
    oscillator.frequency.setValueAtTime(frequency, start)
    oscillator.frequency.linearRampToValueAtTime(frequency * 0.55, start + 1.6)
    oscillator.connect(filter)
    oscillator.start(start)
    oscillator.stop(start + 1.6)
  }
}
