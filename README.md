# crew-stars

A cooperative shouting game for phones in the same room, inspired by Spaceteam.
It's a static web app: phones talk directly to each other over WebRTC, with no
game server.

## How to play

Make a room and get everyone in with its four-letter code (or QR code), then
someone presses Start. Your screen shows an order and a panel of controls, but
the control you need is usually on someone else's phone, so shout. From the
second sector there are gauges too: one player sees the needle, another has the
buttons that nudge it. Between sectors you see which actions the crew is
consistently quick at or keeps missing.

You can also practise alone, or open several tabs on one computer.

## Running it

```sh
npm install
npm run dev      # local development
npm run build    # static site in dist/
npm test         # game rules
```

Phones need the site over HTTPS; browsers withhold the required crypto APIs from
plain `http://` LAN addresses. `localhost` is exempt, and each tab counts as a
separate person, so several tabs on one computer make a crew.

## How phones connect

[Trystero](https://github.com/dmotz/trystero) introduces phones to each other
through public Nostr relays. Once connected, room traffic goes straight between
them. There is no TURN fallback, so networks that block phone-to-phone traffic
won't work; a phone hotspot is a good alternative.

To use other relays, set `VITE_RELAY_URLS` (comma-separated) when running or
building.

## How the game works

Whoever presses Start hosts: their phone runs the rules in `src/game/host.ts` and
the others just send it what they do. If that phone leaves, the game ends.
Anyone joining part-way through comes in at the next sector.

- **Difficulty:** `TUNING` in `src/game/host.ts`.
- **Kinds of control:** rules in `src/game/kinds.ts`, looks and gestures in
  `src/game/widgets.ts`. Adding one means an entry in each.
- **Silly names:** `src/game/words.ts`.

## Deployment

Pushing to `main` (or, for now, `claude/upbeat-maxwell-2ad1gd`) builds and publishes the site to GitHub Pages. This needs
Settings → Pages → Source set to "GitHub Actions".
