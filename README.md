# hanskamin.com

An interactive miniature tennis club built with Next.js and Three.js. The court and its rooms share one renderer in the persistent app layout. The page routes select a view.

| Route | Interaction |
| --- | --- |
| / | Drag the court to orbit. The circular arrow restores the camera. |
| /music | Pick a release, then click the artwork to pause or resume. |
| /software | Select a job on the CRT to highlight the corresponding role in the timeline. |
| /volunteering | Choose a print in the album or a thumbnail in the gallery. |
| /play | Serve at 8–7 in the fifth set of a grass-court final, at night under the lights. |

Move with WASD or the arrow keys. Press Space to toss, press it again in the green zone to serve, then swing with Space or a click. Hold a direction to aim. If you hold none, the ball goes to the backhand of the rival. Move inside the service line and swing before the bounce to volley. Hold back for a drop volley. Get under a lob and swing high for a smash. The same button selects the stroke from the projected height and bounce. A wide or low ball on the backhand side becomes a slice with one hand. On touchscreens, drag on the left and tap on the right. Press P to pause and Escape to return home.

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

In `app/experience/three/`, `world.ts` handles input and rendering. `camera.ts` controls the orbit and camera flight. The court geometry and landscaping live in `centreCourt.ts`, `stadium.ts`, `club.ts` and `turf.ts`. The software and volunteering rooms in `areas.ts` load on first visit. The player rigs, rules, and feedback live in `athlete.ts`, `players.ts`, `game.ts`, and `matchEffects.ts`. `figure.ts` puts the body, clothes, shoes and hair on a rig, and `racquet.ts` makes the racquet. The crowd is in `gallery.ts` and the plants are in `plants.ts`. Software WebGL uses `courtCache.ts` to reuse depth and colour while the camera is still.

Four banks of lamps on the roof light Centre Court at night. `light.ts` draws a shadow map for each bank and has the function `lit()`, which all materials use. `sky.ts` makes the night sky and the reflections. `film.ts` turns the lit scene into the final picture: contact shade, haze, lens blur, shutter blur, bloom and the film curve. `motion.ts` measures the speed of the players for the shutter blur. When the graphics card is too slow, `world.ts` lowers the edge samples, then the resolution, then the blur. In development, `window.__stage` gives access to the renderer.

`public/static/sets/light.gz` holds the light that bounces between the grass, the stands and the roof. Measure it again after you change the stadium, the crowd or the lamps. The tool needs Playwright with Chromium and a running `bun dev`.

```sh
node tools/light.mjs                 # or add the address of the dev server
```

The homepage shows `public/static/court.webp` during startup and when WebGL 2 is unavailable. To regenerate it, render the opening view with reduced motion at 2600 × 1600. Save the transparent canvas crop at (780, 4) with a size of 1820 × 1480 pixels.

## Scene assets

The home demo and Play Match share one stadium. The camera moves from the miniature view to the baseline. The grass, net, stands, lights and scoreboards stay in place. The crowd loads separately. The two original athletes have skinned bodies on two-segment limb solvers, with separate wrist and racquet tracks. Their faces are invented. Distances are in metres.

The left-hander uses a two-handed backhand and ends most forehands above the head. The right-hander releases the support hand, opens that arm behind the body and finishes high. Both also have a slice. The hand without the racquet has its own finger joints. It holds the throat of the racquet between shots, points at the ball, lifts it for the serve or makes a fist.

The 2008 final is the model for the match in `game.ts`. The left-hander sends heavy topspin and most serves to the backhand of the right-hander, waits deep and makes few errors. The right-hander stands close to the baseline, chips returns, attacks with a flat forehand and goes to the net. Topspin jumps from the grass and slice stays low. A test plays the demo for 9000 seconds and compares serves, points and strokes with the numbers of the final. During the break after a winner, `replay.ts` interpolates recorded poses and restores the live animation after drawing. Reduced-motion mode and software WebGL skip replays.

`tools/athletes/build.sh` regenerates the athletes in `public/static/sets/players` and the crowd in `public/static/sets/gallery.mesh.gz`. The comment at the top lists the inputs. The body shapes, skin textures, hair caps and the clothes of the crowd come from [MakeHuman](http://www.makehumancommunity.org), whose assets are CC0. The scripts shape the bodies, simulate the shirts and shorts as cloth, make the shoes, socks and hair, and trace ambient light at each vertex. A full build takes about two minutes.

```sh
tools/athletes/build.sh <work folder>                # everything
tools/athletes/build.sh <work folder> pack mesh      # only these steps
```

The crowd file holds 20 spectators and four court officials, then the same 24 figures with fewer triangles for the upper rows. The match draws instances with different clothing, head tracking and staggered applause. Each figure has two little-endian uint32 counts (vertices and indices), ten bytes per vertex (int16 XYZ at 10000 units per metre, RGB and joint ID) and uint16 triangle indices. `tools/gallery.py` made the previous crowd. Its file has only 24 figures, so the current reader cannot use it.

The software and volunteering sets use Blender geometry and baked lighting. Their camera angles are deliberately limited. The projector in `areas.ts` uses the same lens and camera transform as `tools/sets.py`. The CRT screen and the photos are separate Three.js objects with depth testing. The site ships the generated assets in `public/static/sets`, so Blender is only needed to change a set.

To regenerate a set from the repo root, use Blender 4.3 with Cycles and the Liberation fonts. The last two arguments are the square image resolution and sample count. Resolutions above 1000 also export geometry. The script expects the fonts in `/usr/share/fonts/truetype/liberation`.

```sh
blender -b --python-exit-code 1 -P tools/sets.py -- software 1540 32
blender -b --python-exit-code 1 -P tools/sets.py -- volunteering 1540 24
```

Each gzip mesh contains a little-endian 32-bit vertex count, signed 16-bit XYZ triples at 4000 units per metre and unsigned 32-bit triangle indices aligned to a four-byte boundary.
