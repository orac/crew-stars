# crew-stars

A cooperative shouting game for phones in the same room, inspired by Spaceteam.
It's a static web app: phones talk directly to each other over WebRTC, with no
game server.

So far it only does rooms: create or join one with a four-letter code (or its QR
code), then see who else is there, with the ping and network path to each person.

## Running it

```sh
npm install
npm run dev      # local development
npm run build    # static site in dist/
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

## Deployment

Pushing to `main` (or, for now, `claude/upbeat-maxwell-2ad1gd`) builds and publishes the site to GitHub Pages. This needs
Settings → Pages → Source set to "GitHub Actions".
