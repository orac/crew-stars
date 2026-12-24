let context: AudioContext | null = null

// Browsers only allow sound after a touch, so wake up on every one until it takes.
addEventListener('pointerdown', () => {
  context ??= new AudioContext()
  if (context.state !== 'running') void context.resume()
})

export const tone = (
  frequency: number,
  seconds = 0.15,
  type: OscillatorType = 'triangle',
  delay = 0
) => {
  if (context?.state !== 'running') return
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
export const alarm = () => tone(330, 0.2, 'square')
