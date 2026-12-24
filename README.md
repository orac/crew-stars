# crew-stars

A cooperative shouting game for phones in the same room, inspired by Spaceteam.
It's a static web app: phones talk directly to each other over WebRTC, with no
game server.

## How to play

Make a room and get everyone in with its four-letter code (or QR code). When
everybody holds the launch button together for three seconds, you're off. Your
screen shows an order and a panel of controls, but the control you need is
usually on someone else's phone, so shout.

New things turn up as you go: more kinds of control, then gauges that one player
watches and another adjusts (from sector 5), and launch keys that two players
must turn together (from sector 7). Between sectors, crew members who stood out
are cited for it, for better or worse.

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

One phone hosts: it runs the rules in `src/game/host.ts` and the others just send
it what they do. If that phone leaves, the game ends. Anyone joining part-way
through comes in at the next sector.

To try out later mechanics, start at any sector by adding `?sector=5` to the
address before making or joining a room.

- **Difficulty:** `TUNING` in `src/game/host.ts`.
- **Kinds of control:** rules in `src/game/kinds.ts`, looks and gestures in
  `src/game/widgets.ts`. Adding one means an entry in each.
- **Silly names:** `src/game/words.ts`, and citations in `src/game/awards.ts`.
- **Materials** (chrome, brass, bakelite…): gradients in `index.html`.

## Deployment

Pushing to `main` (or, for now, `claude/upbeat-maxwell-2ad1gd`) builds and publishes the site to GitHub Pages. This needs
Settings → Pages → Source set to "GitHub Actions".
