# hanskamin.com

An interactive miniature tennis club built with Next.js and Three.js. The court and its rooms share one renderer in the persistent app layout. The page routes select a view.

| Route | Interaction |
| --- | --- |
| / | Drag the court to orbit. The circular arrow restores the camera. |
| /music | Select a track to start playback and animate the stage. |
| /software | Pick a monitor to highlight a role in the career timeline. |
| /volunteering | Pick a frame or gallery dot to change photos. |
| /play | Serve for the title in a fifth-set game against the CPU. |

Move with WASD or the arrow keys. Press Space to toss, press it again in the green zone to serve, then swing with Space or a click. Hold a direction to aim. On touchscreens, drag on the left and tap on the right. Press P to pause and Escape to return home.

## Development

Run `bun install` and `bun dev`. Run `bun run build` for the production build.

The portfolio data lives in `app/experience/content.ts`. Music uses YouTube's iframe API. Local concert photography fills in for unavailable cover art.

In `app/experience/three/`, `world.ts` owns the camera, input, and render loop. The court geometry and landscaping live in `stadium.ts` and `club.ts`. The rooms in `areas.ts` load on first visit. The player rigs, rules, and feedback live in `players.ts`, `game.ts`, and `matchEffects.ts`. Software WebGL uses `courtCache.ts` to reuse depth and colour while the camera is still.

The homepage shows `public/static/court.webp` during startup and when WebGL 2 is unavailable. It is a transparent still of the opening view, cropped to 70% of a 2600 × 1600 viewport at (780, 70) with a height of 1400 pixels.
