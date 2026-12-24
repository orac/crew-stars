// The submarine's final resting place, for the end of the game.
const SCENE = `
<svg viewBox="0 0 320 150" aria-hidden="true">
  <defs>
    <linearGradient id="abyss" x2="0" y2="1">
      <stop stop-color="#0c3a46" /><stop offset="1" stop-color="#020b10" />
    </linearGradient>
    <linearGradient id="rust" x2="0" y2="1">
      <stop stop-color="#8a5a3a" /><stop offset=".5" stop-color="#5a3626" /><stop offset="1" stop-color="#26150f" />
    </linearGradient>
  </defs>
  <rect width="320" height="150" fill="url(#abyss)" />
  <path d="M60 0L20 150H130L100 0Z" fill="#8fe6ff" opacity=".07" />
  <path d="M210 0L230 150H300L240 0Z" fill="#8fe6ff" opacity=".05" />
  <path d="M0 128Q60 108 130 124T320 116V150H0Z" fill="#0d2a2b" />
  <g transform="rotate(-13 160 100)">
    <path d="M70 104Q72 78 112 78H214Q252 80 262 104Q250 128 212 128H112Q74 128 70 104Z" fill="url(#rust)" stroke="#120a07" stroke-width="2" />
    <path d="M136 78V56Q138 50 146 50H172Q180 50 182 57V78Z" fill="url(#rust)" stroke="#120a07" stroke-width="2" />
    <path d="M150 50V32H163V37" fill="none" stroke="#5a3626" stroke-width="5" />
    <path d="M262 104L282 88V120Z" fill="#4a2c20" stroke="#120a07" stroke-width="2" />
    <path d="M188 78L196 92L186 99L199 112L192 128H222L214 114L224 101L212 93L219 79Z" fill="#050b0d" />
    <g fill="#0a1c22" stroke="#a5754f" stroke-width="3">
      <circle cx="98" cy="101" r="8" /><circle cx="126" cy="101" r="8" /><circle cx="154" cy="101" r="8" />
    </g>
    <path d="M148 96l12 10M160 96l-12 10" stroke="#ff4630" stroke-width="2" />
  </g>
  <path d="M0 138Q80 118 170 134T320 128V150H0Z" fill="#061516" />
  <g fill="none" stroke="#1f6b52" stroke-width="4" stroke-linecap="round">
    <path d="M40 142q-8 -14 0 -26t0 -26" /><path d="M54 144q8 -12 0 -22t2 -18" />
    <path d="M286 138q-8 -14 0 -26t-2 -22" />
  </g>
  <g class="fish" fill="#ffb53a"><path d="M0 0q9 -8 19 0l7 -6v12l-7 -6q-10 8 -19 0Z" /><circle cx="6" cy="-1" r="1.3" fill="#000" /></g>
  <g class="bubbles" fill="none" stroke="#bdefff" stroke-width="1.2">
    <circle cx="203" cy="80" r="3" /><circle cx="210" cy="92" r="2" /><circle cx="198" cy="98" r="4" /><circle cx="206" cy="104" r="2.5" />
  </g>
</svg>`

export const mountWreck = (root: HTMLElement) => {
  root.innerHTML = SCENE
}
