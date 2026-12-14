# Eclipse Tracker

A static website that shows the Sun, Earth and Moon, the shadows they cast, and when those shadows fall on each other.

## Run it

```bash
npm install
npm run dev          # local dev server
npm run build        # production build into dist/
npm run check:model  # checks the shadow maths against Astronomy Engine's eclipse searches, 1950–2100
```

## Deploy to Netlify

`netlify.toml` already sets the build: `npm run build`, publish folder `dist`, Node 20.
Connect the repo in Netlify, or drag the `dist/` folder onto Netlify's deploy page.

## How it works

- **`src/model.js`**: pure maths, no graphics. Gets the Sun and Moon positions from
  [Astronomy Engine](https://github.com/cosinekitty/astronomy) and turns them into the
  J2000 ecliptic frame, in km. From those it works out each shadow: its umbra and
  penumbra radii (by similar triangles) and how far its axis passes from the other body.
- **`src/eclipses.js`**: the eclipse list for 1950–2100, built in the background from
  Astronomy Engine's `SearchGlobalSolarEclipse` and `SearchLunarEclipse`.
- **`src/overview.js`**: the Three.js scene. The Earth and Moon are at true scale:
  sizes, distances, heights above the plane and shadow widths. The Sun is drawn much
  closer and smaller so it fits on screen. Eclipse highlights come from the km-accurate
  model, never from meshes overlapping on screen.
- **`src/panels.js`**: two true-scale cross-sections looking straight down each shadow.
  The Moon's-shadow panel draws Earth's daylit face from the Sun's direction, with the map.
- **`src/world.js`**: continents, oceans and borders from Natural Earth (the `world-atlas`
  package). It builds the 3D globe texture (50m detail) and draws the 2D panel map
  (110m detail). Loaded after the page appears. Earth's tilt and daily spin come from
  `earthAxes()` in the model (sidereal time + precession/nutation).
- **`src/path.js`**: a solar eclipse's ground track, sampled every minute. It gives the
  centre line (where the shadow axis meets Earth), the total/annular limits (rays offset by
  the umbra radius, perpendicular to the shadow's motion) and the partial limits (the same
  with the penumbra radius). It is drawn on the globe and in the Moon's-shadow panel, from
  2 days before a solar eclipse to 2 days after.
- **`src/chart.js`**: the "near misses" chart, showing the gap between each shadow's edge and
  the body it could fall on, sampled hourly.
- **`src/timeline.js`**: the eclipse timeline strip.

Link to a moment with `?t=2027-08-02T10:00Z`.

## Known simplifications

- Earth is treated as a sphere. For grazing eclipses this puts the shadow centre up to
  about 3° away from the library's oblate-Earth value; elsewhere it is within 1°. One
  knife-edge hybrid (20 May 1966) comes out total instead of annular.
- The eclipse list covers 1950–2100. Outside that range, the list, the Next/Prev buttons
  and the slow-down go quiet.
