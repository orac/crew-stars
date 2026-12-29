# Glossary

What this project means by its own words. `Code names` are given where they
differ, or where it helps to know what to search for.

## The game

- **Voyage**: one whole game, from the first level to the loss of the submarine.
  There's no winning, only getting deeper. In the code, `Voyage` is one player's
  summary of it, which they can share at the end.
- **Dive**: setting off, either on a voyage or on its next level. The Dive button
  in the room needs everybody to **hold** it together for three seconds
  (`src/hold.ts`). It takes two: nobody can dive alone.
- **Blocker** and **warning**: a blocker is something that stops a dive: someone
  who can't be reached, someone on another version, a game already on, nobody else
  to dive with, or a player not holding. A warning, such as someone still
  connecting, doesn't: they'll just miss it. Together they're the **readiness**
  (`src/readiness.ts`).
- **Trouble**: a blocker as one phone tells the others about it, so that they're
  all stopped by it. Not holding isn't one, as they can see that for themselves.
- **Depth**: how a level is presented to players, in fathoms. Level 7 is "1,000
  fathoms", but level 1 is "Periscope depth". See `src/game/depths.ts`.
- **Seat**: a player's place in a voyage, with what they've learnt, kept even while
  they're away. The **occupant** is the phone playing it, which changes if they
  reload the page. The game deals in seats; only its edges deal in phones. (The
  phone's own memory of who it was, in `game.ts`, is also called `seat`.)
- **Crew**: the players in a level: those **dealt** a panel for it, whether or
  not they're still around. How many there are sets its goal, its damage
  and how long orders get.
- **Present** and **active**: present is anyone the host can hear, in the crew or
  not. Active is dealt and present: those actually playing. Someone present but
  not dealt waits for the next level.
- **Stalled**: said of a level with fewer than two active players. Nothing in it
  moves, and whoever's left is told who's **away**. If two or more are present all
  the same for a few seconds, the same level is dealt afresh to them.
- **Hull**: the crew's shared health. Missed orders damage it, successes repair it
  a little, and each level starts with it whole. At nothing, the voyage is over.
- **Progress** (shown as "Dive"): how close the crew is to clearing the level.
  Orders and gauges both move it.

## Orders and controls

- **Task**: what someone in the crew is doing: resting before the next order, or
  holding one. Orders run against a **countdown**, and end `done`, `missed` or
  `void`, the last being nobody's fault.
- **Order**: an instruction on one player's screen, such as "Turn the Moist
  Trousers to 4". It's for them to shout, as the control is usually on someone
  else's panel.
- **Holder** and **owner**: the player whose screen shows an order, and the player
  whose panel has the control for it. Now and then they're the same person.
- **Panel**: the set of controls one player has for one level.
- **Control**: one thing on a panel to operate, with a silly name of its own: a pair of
  words, as in "Haunted Kettle", or an **object**, as in "Tea Urn". Gauges and nudgers
  aren't controls.
- **Kind**: a type of control, such as `keypad` or `compass`. A panel's "Haunted
  Kettle" is a control; `keypad` is its kind.
- **Widget**: anything that players operate: a kind of control, or a gauge style
  (whose nudger is what's operated). Each can be **mounted** on
  the screen, and draws up its own **lesson**. They live in
  `src/game/widgets/`, one to a file, with their rules.
- **Actions**: the kind with buttons labelled with verbs, as in "DEFROST the
  Mainframe". Everyone always has one, and needs no drill for it.
- **Stateful**: said of a kind that stays where it's put, so an order for it must
  ask for a change. A patch bay remembers more than that, every cable in it, so it
  has its own rule for what an order would `change`.
- **Recovery**: how long after it's been worked a kind needs before anyone's asked for
  it again, as when a porthole's slime has to grow back.
- **Gradual**: said of a kind, such as the clock, that can only get to the right setting
  by way of wrong ones, so those don't count as strays.
- **Steps**: what an order comes to for a kind that's done a bit at a time and judged on
  every bit, as a tune is on every note. Each has to be the next one wanted. If it isn't,
  it's a **slip**, which is a stray, and the order has to be done from the beginning. A slip
  that was itself the first step can count as that beginning, or be followed by another.
- **Size**: how much of a panel a kind takes: `half` a row, a whole `row`, or a
  `block`, which is two rows if there are three, else one. `sides` takes up none of
  it, going down both edges of the screen as well as whatever fills the panel. A
  kind can also have `minRows`, to be dealt only to a panel that big.
- **Patch bay** (`patch`): the kind with **sockets** down both sides, joined by
  **cables** which hang over the panel but let touches through. Its orders give
  only two icons, so nobody can tell from one whose patch bay it's for.
- **Icon**: a picture that labels something without words, from `src/game/icons.ts`.
  Like names, none is used twice in a level.
- **Labels**: what's written beside a toggle or a lever, one for each way it can go. They
  come in sets, each a line of a list in `src/game/words/`: `label-pairs.txt` and
  `label-triplets.txt` for words, and `icon-pairs.txt` and `icon-triplets.txt` for
  icons, which are likelier the more practice the player has had with that kind.
- **Deal**: what a control is given besides its name: the values it offers, its
  number of digits if it takes a code, where it starts, and its **look**, which only
  decides things like its colour.
- **Stray**: operating a control in a way that no current order asks for. It does no
  damage, but can win an unflattering award. Putting one back where it was isn't one, and
  nor is carrying out an **overdue** order: one that ran out of time, and has done its
  damage already. Its owner can still do that until they've done another that was in time.
- **Mishap**: what a player sees when something's gone wrong on their phone: smoke out
  of whatever's to blame, a **splash** of water, and a buzz if the phone allows it. For a
  stray or a desync it's the control, and the water's from the top of the screen. For a
  missed order it's the holder's screen with the order on, and so is the water.
- **Flood**: the water on one player's screen (`src/gfx/flood.ts`). Splashes add to it,
  and it seeps away. It gets in nobody's way but their view's, and says nothing about
  the hull, until the submarine is lost and it fills the screen.

## Jobs for two

- **Gauge**: an instrument with a needle that drifts, and a safe zone to keep it in.
  One player, the **watcher**, can see it, and must shout to the one who can move it.
- **Safe zone**: the stretch of a gauge where its needle belongs, from `low` to
  `high` (a `Zone`, in `src/game/zone.ts`). Its **quality** is 1 in the middle, 0 at
  the edges and negative outside. Drills ask for the middle third.
- **Nudger**: what moves a gauge, on another player's screen. That player is also
  called the nudger. Most say how far to move (`by`); one that **stays** where
  it's put, the throttle, says where it now is (`to`).
- **Gauge style**: what a gauge measures, and so what its nudger looks like: a thumb
  wheel (`wheel`), a yoke for a heading (`helm`), a lever for a velocity
  (`throttle`) or a handwheel for a pressure (`valve`). Its file also has its
  gauges' names and its earliest level. The first level with any has only one gauge,
  however big the crew.
- **Boost**: what a gauge does to progress. It's greatest with the needle in the
  middle of the safe zone, and nothing outside it. After a couple of seconds outside
  (`gaugeGrace`), it turns negative.
- **Dive key** (`key`): the one kind of control that's only dealt in pairs, to two
  players, who must turn theirs at the same moment. Not a key on a keyboard or keypad.
  The order for them goes to one of the two, and names the other, their **partner**, who
  gets orders as usual meanwhile.
- **Desync**: the dive keys being turned too far apart, or only one of them at all. It
  does no damage, and they can try again until the order runs out of time.

## Learning

- **Hint**, or **drill** in the code: the screen before a level where a player tries
  out something new to them. The level waits until everyone has finished. In the
  code, `hint` is only the line of text under those drills that need explaining.
- **Lesson**: all that the drill screen needs for one drill: what it's called,
  its orders, which come one after another, and how to mount it and tell when each is
  done. Most have a single order, but a patch bay's has a cable to plug in and then unplug.
- **Shared drill**: one that takes two at once, as the dive key's does. The host says when
  they've managed it. Both of a pair do it if it's new to either, so it's the only drill
  that anyone can be given again.
- **Demo**: the ghostly hand that shows how to work a widget in a drill, to a
  player who hasn't touched it for ten seconds. A mounted widget says which
  **strokes** to make (press that, or follow this path), and `src/game/demos.ts`
  makes them.
- **Topic**: anything that has a drill: a kind or a gauge style.
- **Learnt** and **practice**: which topics a player has done the drill for, and how
  many levels they've got through with each kind of control. Each player's panels are
  built from what they've learnt, and codes get longer with practice.
- **Twin**: a kind so like another that the drill for either does for both, as with
  the toggle and the lights.
- **Seasoned**: said of a player who has learnt enough other controls to be given a
  gauge or a dive key.

## Awards

- **Report**: how a level, or the whole voyage, went: its depth and awards.
- **Citation**: an award given between levels, for that level. It's for a person, a
  couple or the whole crew, and none of them gets the same one twice in a game, even
  under another of its titles.
- **Whole-crew award**: a citation for everyone at once, such as for making no mistakes
  or for never letting a gauge out of the green, with a different one for each gauge
  style. There's one at most after each level, as well as any for those who stood out.
- **Honour**: an award given at the end, for the whole voyage. The screen calls them
  "Posthumous honours".

## Keeping phones together

- **Host**: the player's phone that runs the rules for everyone. There's no server.
- **Taking over**, or **migration** in the tests: another phone becoming the host,
  because the last one left or went quiet. It needs a current copy, and to hear
  nobody who can still hear the old host, and at least half of those it should.
  Everyone sees "Ada is the host now!" A phone that has heard there's a new host,
  but not yet from it, waits a few seconds for it even if the old one leaves.
- **Copy**: the whole state of the game, sent by the host to every other phone about
  once a second so that any of them could take over. It's one plain object (`Game`,
  in `src/game/state.ts`), so anything added to that is copied with it.
- **Term**: a count of changes of host. Messages from an earlier term are ignored.
- **Reign**: a term and the phone that hosted in it. Where two claim to be host,
  the later term wins, and in the same term whoever goes first.
- **Succession**: the rules for who is host, and when another phone takes over
  (`src/game/succession.ts`).
- **Goes first**, **turn**: where any of several phones could do something and
  only one should, they go in order of ID (`src/turns.ts`): in starting a dive,
  in taking over, and in settling two who took over at once. If the first can't
  take over, the next does a few seconds later.
- **Here**: said, by one phone of another, when it has introduced itself by saying
  something on the game's channels, and has done so lately. Being in the room
  isn't enough, as they may be reclaiming a seat.
- **Nap**: a phone having been asleep, which it can tell from its timers having
  stalled. It then gives the others a chance to be heard before concluding
  anything from their silence (`src/liveness.ts`).
- **Pulse**: what each phone tells the others about once a second: the latest term
  it knows of, whether it's in a game, whether it can hear the host, and whom it
  was before reloading.
- **Mesh**: the layer that passes messages on through a third phone when two can't
  connect directly (`src/mesh.ts`). It knows nothing about the game.
- **Relay**: a public Nostr server that introduces phones to each other. It carries
  nothing of the game itself. Not to be confused with the mesh passing messages on.
- **Version**: a hash of the code. Only phones with the same one are in a crew;
  the mesh lists the others as **mismatched**, each **older** than ours or not,
  going by when they were built.
