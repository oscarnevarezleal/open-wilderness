# Open Wilderness

An endless land to wander, in the browser. There is always something on the horizon; go and see what it is.

You are someone small in a wide hat. Walk, leap, and leap again: the third leap in a row opens your wings and you fly. The land has six kinds of country and seven kinds of wonder, each hundreds of metres tall and visible from far off. Reach one and it wakes, and somewhere in the distance another answers. Giants walk through on business of their own. Nothing points the way, and nothing is counted against you.

## Controls

| | |
|---|---|
| W A S D | walk; in the air, A and D bank, S slows you |
| Mouse, or drag | look; in the air, you go where you look |
| Space | leap; three in a row to fly; hold to climb |
| Shift | hurry |
| R (hold) | rest, and let the hours pour past |
| M | sound on or off |

Stepping off anything high enough also starts you flying. To land, look down or hold S. On a touch screen the left thumb walks, the right thumb looks, and there is a Leap button.

Your land, place and woken wonders are kept in the browser. `?world=123` opens a particular land.

## Running it

```sh
npm install
npm run dev             # play locally
npm test                # generator and movement tests
npm run build           # static site in dist/
npm run build:artifact  # one self-contained page in dist-artifact/
```

## How it works

There are no asset files. Everything is computed from a seed.

- `src/gen`: the land as a pure function of position, so it never ends and is the same each time you return. Tiles, scattered stones and trees are made in web workers. `wonders.ts` places the wonders and picks a starting point with at least one in sight.
- `src/render`: a quadtree terrain that morphs between levels of detail out to the horizon, on a slightly curved planet; a scattered-light sky that also tints distance; grass, water, and the final picture.
- `src/colossi.ts`, `src/striders.ts`, `src/traveller.ts`: the wonders, the giants, and you.
- `src/audio.ts`: wind and music, generated as you go.

The scene is kept centred near you as you travel, so nothing trembles however far you go.

## Origin

This began as a wish to revisit the feeling of *The Wilderness Downtown* (2010). It became something else, and contains none of that work's code, art or music.
