# We Dive Together

A cooperative shouting game for phones in the same room, inspired by Spaceteam but set
in a submarine.
It's a static web app: phones talk directly to each other over WebRTC, with no
game server.

## How to play

Make a room and get everyone in with its four-letter code (or QR code). When
everybody holds the dive button together for three seconds, you're off. Your
screen shows an order and a panel of controls, but the control you need is
usually on someone else's phone, so shout.

Each level is a new depth, in fathoms, and brings each player one new thing
(or two on their first), which needn't be the same as anyone else's. It could be a kind of control, or
from level 5 a gauge that one player watches and another adjusts (a heading and
the helm, a velocity and the throttle, a pressure and its valve), or from level 7
a pair of dive keys, on two players' panels, that must be turned together. Players
try out what's new to them (with each other, for the dive keys) before the dive carries on, on the same screen that cites crew members who
stood out, for better or worse, or the whole crew if they all did well.

When the submarine is finally lost, each player can share a summary of the voyage on
Bluesky. It has no names or room code in it, and nothing is posted until they
say so there.

It takes at least two to dive. To try it by yourself, open several tabs on one
computer, each of which counts as a player.

New to the code? [glossary.md](glossary.md) explains what it means by words like
voyage, drill and nudger.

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

`/controls.html`, which nothing links to, has every control on one page, both as
it is on a panel and in its drill.

## As an app

It can be installed, to run without any browser controls: with the Install button
on Android and desktop Chrome, or on an iPhone with Share → Add to Home Screen.

A service worker (`src/sw.js`, completed by `vite.config.ts`) keeps a copy of the
page. It still fetches the latest one whenever it can, and an open
app reloads when it's not in a room and there's a newer version, because phones with
different versions can't play together.

A version is a hash of the TypeScript and word lists in `src/`, filled in by `vite.config.ts`, so
nobody has to remember to change it. (`npm run dev` works it out once, when it
starts.) Phones also say when theirs was built, so that only those with the older
one are told to reload. They're listed in the room but aren't part of the crew, and
nobody can dive until they have reloaded or left.

## How phones connect

[Trystero](https://github.com/dmotz/trystero) introduces phones to each other
through public Nostr relays. Once connected, room traffic goes straight between
them. There is no TURN fallback, so networks that block phone-to-phone traffic
won't work; a phone hotspot is a good alternative.

If only some pairs of phones can reach each other, the ones in between pass
messages on (`src/mesh.ts`), so everyone sees the same crew. Anyone who can't be
reached at all is listed with a retry button, which reconnects without leaving
the room. The dive can't start until everybody can reach everybody.

What's stopping it is shown beside the dive button, and large above it if it's
held while something's wrong (`src/readiness.ts`). Each phone tells the others what's in its way,
so they all know and none of them starts without the rest. Someone who's still
connecting, or couldn't, doesn't stop the dive; they're warned that that player
will miss it. Nor can anyone dive alone.

While it's held, each phone plays a note of its own, a major third above the last
(`src/chord.ts`).

To use other relays, set `VITE_RELAY_URLS` (comma-separated) when running or
building.

## How the game works

One phone hosts: it runs the rules in `src/game/host.ts` and the others just send
it what they do. It also sends them all a copy of the game every second, so that
another phone can carry on from there (`src/game/succession.ts`). That happens at
once if the host leaves, or is silent for the three and a half seconds after which
the mesh gives a phone up; if it can still be reached but the game hears nothing
from it, after five seconds.

Anyone who drops out can come back by joining the same room again, even after
reloading the page, and gets their own panel back. New arrivals come in at the
next level.

A level needs two of its crew. With fewer it stands still, and whoever's left is
told who they're waiting for, for as long as it takes. If someone else is there
instead, the same level is dealt afresh to all of them after a few seconds.

To try out later mechanics, start at any level by adding `?level=5` to the
address before making or joining a room.

- **Rules:** `src/game/host.ts`. What it knows of a game is in `state.ts`, and how
  a level is dealt in `deal.ts`.
- **Difficulty:** `TUNING` in `src/game/tuning.ts`.
- **Widgets:** everything that players operate has a file in `src/game/widgets/`
  holding its rules, how it looks and responds, its drill and its
  demonstration, all to the interface in `widget.ts`. Adding one means writing a
  file and listing it in `index.ts`. Its `level` is the earliest that anyone can
  be given it.
- **Gauges:** each style (`wheel.ts`, `helm.ts`…) says what it's called, how its
  gauge looks and what moves it. The safe zone's arithmetic is in `src/game/zone.ts`.
- **Drills and demos:** `view.ts` asks a widget for its lesson and `demos.ts`
  works the ghostly finger, neither knowing what's being taught.
- **Depths:** `src/game/depths.ts`.
- **Silly names:** the lists in `src/game/words/`, one to a line in any order, which
  `src/game/words.ts` puts together (and `actions.ts`, for the verbs on buttons).
  Gauges' own are with their styles, and citations in `src/game/awards.ts`.
- **Icons:** `src/game/icons.ts`, for anything labelled without words. A widget's
  `options` can take some, and none repeats within a level.
- **Materials** (chrome, brass, bakelite…): gradients in `index.html`.
- **3D:** [three.js](https://threejs.org). A widget's `mount` is given a stage
  (`src/gfx/stage.ts`), where it can put meshes over one of its drawings. There's
  one scene and one camera for the whole screen, so everything shares a point of
  view. [models.md](models.md) is a guide to making more models.
- **Shaders:** `createSurface` (`src/gfx/surface.ts`) paints a canvas anywhere
  in the page with a fragment shader.
- **Smoke and water:** for mistakes, and for the end. `src/gfx/smoke.ts` and
  `src/gfx/flood.ts` draw them, and `src/gfx/slosh.ts` works out how the water moves.
  How much a splash adds and how fast it drains are at the top of `flood.ts`.
- **Vibration:** `src/game/haptics.ts` buzzes for trouble, and ticks for some
  controls as they're pressed or click into place. iPhones don't allow it.
- **Tilting:** `src/motion.ts` says how far the phone's been tipped, to light
  things by, and which way things would fall in it, for the water. iPhones have to
  be asked, which the room screen offers to do.

## Deployment

Pushing to `main` builds and publishes the site to GitHub Pages. This needs
Settings → Pages → Source set to "GitHub Actions".
