<div align="center">

# ☀️🌍🌑 Sol Eclipse Tracker

**[Open the live site → sol-eclipse-tracker.netlify.app](https://sol-eclipse-tracker.netlify.app)**

[![CI](https://github.com/celticwebdesign/Sol-Eclipse-Tracker/actions/workflows/ci.yml/badge.svg)](https://github.com/celticwebdesign/Sol-Eclipse-Tracker/actions/workflows/ci.yml)
[![Netlify Status](https://api.netlify.com/api/v1/badges/7842cba7-547f-4cf7-a78c-a7c00780d60d/deploy-status)](https://app.netlify.com/projects/sol-eclipse-tracker/deploys)
[![License: MIT](https://img.shields.io/badge/license-MIT-yellow.svg)](LICENSE)
[![Built with Three.js](https://img.shields.io/badge/built%20with-three.js-black.svg)](https://threejs.org)

### See the shadows of the Earth and Moon in 3D, and watch them turn into eclipses.

*The Earth and Moon always cast shadows. Most of the time they miss each other. This shows you when they don't.*

<a href="https://sol-eclipse-tracker.netlify.app/?t=2027-08-02T10:06Z"><img src="docs/images/hero.jpg" alt="Sol Eclipse Tracker during the total solar eclipse of 2 August 2027: the Earth–Moon system in 3D with the Moon's shadow falling on Earth, and a true-scale view of the shadow over Egypt" width="900"></a>

A free, open-source eclipse simulator that runs in your browser. Scrub through time, speed it up, and watch every solar and lunar eclipse from 1950 to 2100 happen, with the paths of totality drawn on a world globe.

</div>

---

## What it does

- **3D Sun–Earth–Moon view at true scale.** Sizes, distances and shadow widths of the Earth and Moon are real (only the Sun is brought closer so it fits on screen). The Moon's orbit is coloured above and below Earth's orbital plane, and the node line is shown, so you can see *why* there isn't an eclipse every month.
- **Both shadows, all the time.** The Moon's shadow (umbra and penumbra) and Earth's shadow are drawn as cones that light up when they land.
- **Globe with countries.** Earth is a world map (Natural Earth) with its real tilt and daily spin and day/night lighting.
- **Eclipse paths.** Around each solar eclipse, the centre line, the limits of totality or annularity and the limits of the partial eclipse are drawn on the globe.
- **True-scale shadow cross-sections.** Look straight down each shadow and see exactly where it falls and by how many kilometres it misses.
- **Near-miss chart.** Hour by hour, how close each shadow comes to the other body. Every dip below the line is an eclipse.
- **Every eclipse 1950–2100.** A list and timeline of all 681 solar and lunar eclipses, with one-click "Watch" buttons. **Solar** and **Lunar** tabs filter everything.
- **Time machine.** Play, reverse, real time up to a month per second, with automatic slow-down at eclipses. Share any moment with a link such as [`?t=2027-08-02T10:06Z`](https://sol-eclipse-tracker.netlify.app/?t=2027-08-02T10:06Z).

## Quick start

```bash
git clone https://github.com/celticwebdesign/Sol-Eclipse-Tracker.git
cd Sol-Eclipse-Tracker
npm install
npm run dev          # local dev server
npm run build        # production build into dist/
npm run check:model  # checks the shadow maths against Astronomy Engine, 1950–2100
```

No accounts or API keys needed. It's a static site: deploy `dist/` anywhere. `netlify.toml` is included.

## How accurate is it?

Positions of the Sun and Moon come from [Astronomy Engine](https://github.com/cosinekitty/astronomy). The site's own shadow geometry is checked against Astronomy Engine's eclipse predictions for **every eclipse, full moon and new moon from 1950 to 2100** (`npm run check:model`).

| Check | Result |
|---|---|
| Miss distance of the Moon's shadow at each solar eclipse | within ~5 km of Astronomy Engine |
| Lunar eclipse type (penumbral / partial / total) | matches at every eclipse |
| No false eclipses at any full or new moon | 3,736 checked |
| Paths of totality | 2024 path passes Mazatlán, Dallas and Cleveland; 2027 path passes Gibraltar, Luxor and Jeddah |

Known simplifications: Earth is treated as a sphere. For grazing eclipses this can move the shadow centre by up to about 3°. One knife-edge hybrid eclipse (20 May 1966) comes out total instead of annular.

## How it works

| File | What it does |
|---|---|
| `src/model.js` | Pure maths: Sun and Moon positions (J2000 ecliptic, km), umbra and penumbra by similar triangles, Earth's orientation |
| `src/eclipses.js` | Eclipse catalogue from Astronomy Engine's eclipse searches |
| `src/path.js` | Ground track of a solar eclipse (centre line and limits) |
| `src/overview.js` | Three.js scene |
| `src/panels.js`, `src/chart.js`, `src/timeline.js` | 2D views |
| `src/world.js` | World map (Natural Earth via `world-atlas`) for the globe and panels |

Built with [Vite](https://vite.dev), [Three.js](https://threejs.org), [Astronomy Engine](https://github.com/cosinekitty/astronomy), [d3-geo](https://github.com/d3/d3-geo) and [TopoJSON](https://github.com/topojson/topojson-client).

## Roadmap

Coming next: eclipses on other worlds (Mars, Jupiter, Saturn, Pluto), Earth satellites and space telescopes passing through Earth's shadow, satellite imagery and city lights, local eclipse times for your location, a map of eclipse paths, Saros families, historic eclipses from 2000 BC, transits of Mercury and Venus, calendar export and a guided tour.

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). For security issues, see [SECURITY.md](SECURITY.md).

## Credits and data

- Planetary positions and eclipse predictions: [Astronomy Engine](https://github.com/cosinekitty/astronomy) by Don Cross (MIT).
- Country borders and coastlines: [Natural Earth](https://www.naturalearthdata.com) (public domain), via [world-atlas](https://github.com/topojson/world-atlas).

## Licence

[MIT](LICENSE) © 2026 Darren Stevens
