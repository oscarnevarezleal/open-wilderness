# Open Wilderness

Run through the streets you grew up on. Don't stop. After long enough, the night gives way.

A freely explorable, open-world reinterpretation of *The Wilderness Downtown* (2010), the interactive film by
Chris Milk with Arcade Fire and friends at Google. Built with three.js, TypeScript and WebGL.

```
npm install
npm run dev      # http://localhost:5173
npm test
npm run build
npm run build:artifact   # one self-contained HTML file, invented suburb only
```

## What happens

- **Go back.** Type an address and its streets and buildings load from OpenStreetMap, streaming in as you run. Where
  streets are mapped but houses are not, houses are imagined. Or skip the address and run through an invented suburb.
- **Momentum drives everything.** Keep running and the score builds, trees break through the ground around you, and
  browser windows open onto other views of you. Near the top, the sodium-lit night breaks into a white void.
- **Animals** come together out of shards and run with you: a stag first, then deer, foxes and horses. Stop, and they come apart.
- **Birds** settle on the road ahead and scatter as you come through.
- **Letters.** What you write grows out of the ground as branches, and stays there.
- **Home** is always marked. Trees you have woken stay awake when you return.

| | |
|---|---|
| Run, walk, jump | `W A S D` or arrows, `Shift`, `Space` |
| Look | Mouse (click to capture, or drag), or right thumb |
| Write a letter | `E` |
| Whistle for the birds | `F` |
| Windows, sound, restart the run | `V`, `M`, `H` |

## How it is put together

| | |
|---|---|
| `src/world/osm.ts`, `procedural.ts` | Two sources of the same thing: chunks of roads, buildings and planting density |
| `src/world/world.ts` | Streams 160 m chunks, wakes trees, remembers them |
| `src/world/build.ts`, `materials.ts` | Chunk meshes; every look, including night to void, is one `white` uniform |
| `src/world/trees.ts`, `src/letters.ts` | Growth: vertices sit on their branch until growth reaches them |
| `src/animals.ts`, `src/birds.ts`, `src/runner.ts` | Procedural bodies and movement; there are no model files |
| `src/view.ts` | Cameras, the live windows, film grade |
| `src/audio.ts` | Generative score |

## Relationship to the original

This is an independent homage, not affiliated with or endorsed by its makers. It contains none of the original's code,
artwork, footage or music. No public source release was found, and the site's terms (@radical.media) reserve all
rights and rule out copies and derivative works. Everything here is written or generated from scratch.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. Address search uses the public
Nominatim service and map data the public Overpass servers. Both are shared and rate-limited: host your own, or use a
commercial provider, before sending real traffic.
