# crew-stars

A cooperative shouting game for phones in the same room, inspired by Spaceteam but set
in a submarine.
It's a static web app: phones talk directly to each other over WebRTC, with no
game server.

## How to play

Make a room and get everyone in with its four-letter code (or QR code). When
everybody holds the dive button together for three seconds, you're off. Your
screen shows an order and a panel of controls, but the control you need is
usually on someone else's phone, so shout.

Each level is a new depth, in fathoms, and brings each player one new thing,
which needn't be the same as anyone else's. It could be a kind of control, or
from level 5 a gauge that one player watches and another adjusts (a heading and
the helm, a velocity and the throttle, a pressure and its valve), or from level 9
a dive key that two players must turn together. Players try out what's new to
them before the dive carries on, on the same screen that cites crew members who
stood out, for better or worse.

You can also practise alone, or open several tabs on one computer.

## Running it

```sh
npm install
npm run dev      # local development
npm run build    # static site in dist/
npm test         # game rules and networking
```

Phones need the site over HTTPS; browsers withhold the required crypto APIs from
plain `http://` LAN addresses. `localhost` is exempt, and each tab counts as a
separate person, so several tabs on one computer make a crew.

## How phones connect

[Trystero](https://github.com/dmotz/trystero) introduces phones to each other
through public Nostr relays. Once connected, room traffic goes straight between
them. There is no TURN fallback, so networks that block phone-to-phone traffic
won't work; a phone hotspot is a good alternative.

If only some pairs of phones can reach each other, the ones in between pass
messages on (`src/mesh.ts`), so everyone sees the same crew. Anyone who can't be
reached at all is listed with a retry button, which reconnects without leaving
the room. The dive can't start until everybody can reach everybody.

To use other relays, set `VITE_RELAY_URLS` (comma-separated) when running or
building.

## How the game works

One phone hosts: it runs the rules in `src/game/host.ts` and the others just send
it what they do. It also sends them all a copy of the game every second, so if it
goes quiet for five seconds, or leaves, another phone carries on from there.

Anyone who drops out can come back by joining the same room again, even after
reloading the page, and gets their own panel back. New arrivals come in at the
next level.

To try out later mechanics, start at any level by adding `?level=5` to the
address before making or joining a room.

- **Difficulty:** `TUNING` in `src/game/host.ts`.
- **Kinds of control:** rules in `src/game/kinds.ts`, looks and gestures in
  `src/game/widgets.ts`, and the finger that demonstrates it in
  `src/game/demos.ts`. Adding one means an entry in each. Its `level` is
  the earliest that anyone can be given it.
- **Depths:** `src/game/depths.ts`.
- **Silly names:** `src/game/words.ts`, and citations in `src/game/awards.ts`.
- **Materials** (chrome, brass, bakelite…): gradients in `index.html`.

## Deployment

Pushing to `main` builds and publishes the site to GitHub Pages. This needs
Settings → Pages → Source set to "GitHub Actions".
