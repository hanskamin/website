# hanskamin.com

An interactive miniature tennis club built with Next.js and Three.js. The court and its rooms share one renderer in the persistent app layout. The page routes select a view.

| Route | Interaction |
| --- | --- |
| / | Drag the court to orbit. The circular arrow restores the camera. |
| /music | Pick a release, then click the artwork to pause or resume. |
| /software | Select a job on the CRT to highlight the corresponding role in the timeline. |
| /volunteering | Choose a print in the album or a thumbnail in the gallery. |
| /play | Serve at 8–7 in the fifth set of a grass-court final. |

Move with WASD or the arrow keys. Press Space to toss, press it again in the green zone to serve, then swing with Space or a click. Hold a direction to aim. Move inside the service line and swing before the bounce to volley. Hold back for a drop volley. Get under a lob and swing high for a smash. The same button selects the stroke from the projected height and bounce. On touchscreens, drag on the left and tap on the right. Press P to pause and Escape to return home.

Court audio starts muted. Enabling sound loads recordings of shots, grass bounces and a tournament crowd. See the [recording credits and sample offsets](public/static/audio/CREDITS.md) to edit the sound banks used by `audio.ts`.

## Development

Run `bun install` and `bun dev`. Run `bun test tools` for the scoring, racquet contact and spectrum timing checks. Run `bun run build` for the production build.

Use `Button` and `GlassLink` from `app/experience/ui/Controls.tsx` for new controls. They use clear glass with zero tint by default. For a colored button, use `material="tinted"` and set its background color in `app/globals.css` so it also works without WebGL. Use `pull={false}` in scrolling lists.

`components/liquid-glass/` contains the [Liquid Glass UI](https://liquidglass.onemorethink.dev/docs) source and MIT license. To update it, copy the files from the [button](https://liquidglass.onemorethink.dev/r/button.json) and [slider](https://liquidglass.onemorethink.dev/r/slider.json) registry entries and match their UI SDK versions. Keep both local changes in `engine.ts`. The shader makes clear button centers transparent. The `data-glass-no-merge` attribute keeps buttons in scrolling panels separate.

The portfolio data lives in `app/experience/content.ts`. Music uses YouTube's iframe API. Local concert photography fills in for unavailable cover art.

The music page shows the cover of the current release. The bars on the cover are not random. `tools/waves.mjs` measures 32 frequency bands of each release 30 times a second and writes `public/static/waves/<id>.gz`. The page reads the file at the position of the player, so the bars move with the sound. A release without a file shows flat bars. Run the tool after you add a release. It needs `ffmpeg` and `yt-dlp`.

```sh
node tools/waves.mjs                 # every release without a file
node tools/waves.mjs <id> <file>     # one release, from a local audio file
```

In `app/experience/three/`, `world.ts` handles input and rendering. `camera.ts` controls the orbit and camera flight. The court geometry and landscaping live in `centreCourt.ts`, `stadium.ts`, `club.ts` and `turf.ts`. The software and volunteering rooms in `areas.ts` load on first visit. The player rigs, rules, and feedback live in `athlete.ts`, `players.ts`, `game.ts`, and `matchEffects.ts`. Software WebGL uses `courtCache.ts` to reuse depth and colour while the camera is still.

The homepage shows `public/static/court.webp` during startup and when WebGL 2 is unavailable. To regenerate it, render the opening view with reduced motion at 2600 × 1600. Save the transparent canvas crop at (780, 4) with a size of 1820 × 1480 pixels.

## Scene assets

The home demo and Play Match share one stadium. The camera moves from the miniature view to the baseline. The grass, net, stands, lights and scoreboards stay in place. The crowd loads separately. The two original athletes use procedural meshes, fabric that follows the thighs, two-segment limb solvers and separate wrist and racquet tracks. Distances are in metres.

The left-hander uses a two-handed backhand. The right-hander releases the support hand and finishes high. During the break after a winner, `replay.ts` interpolates recorded poses and restores the live animation after drawing. Reduced-motion mode and software WebGL skip replays.

Run `blender -b --python-exit-code 1 -P tools/gallery.py` from the repo root with Blender 4.3 to regenerate `public/static/sets/gallery.mesh.gz`. The script traces ambient light at each vertex for 20 spectators and four court officials. The match draws instances with different clothing, head tracking and staggered applause. Each figure has two little-endian uint32 counts (vertices and indices), ten bytes per vertex (int16 XYZ at 10000 units per metre, RGB and joint ID) and uint16 triangle indices.

The software and volunteering sets use Blender geometry and baked lighting. Their camera angles are deliberately limited. The projector in `areas.ts` uses the same lens and camera transform as `tools/sets.py`. The CRT screen and the photos are separate Three.js objects with depth testing. The site ships the generated assets in `public/static/sets`, so Blender is only needed to change a set.

To regenerate a set from the repo root, use Blender 4.3 with Cycles and the Liberation fonts. The last two arguments are the square image resolution and sample count. Resolutions above 1000 also export geometry. The script expects the fonts in `/usr/share/fonts/truetype/liberation`.

```sh
blender -b --python-exit-code 1 -P tools/sets.py -- software 1540 32
blender -b --python-exit-code 1 -P tools/sets.py -- volunteering 1540 24
```

Each gzip mesh contains a little-endian 32-bit vertex count, signed 16-bit XYZ triples at 4000 units per metre and unsigned 32-bit triangle indices aligned to a four-byte boundary.
