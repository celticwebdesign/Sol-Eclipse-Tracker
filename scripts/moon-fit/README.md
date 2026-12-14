# Moon orbit fitting tools

These rebuild `src/planets/moonOrbits.js` (fitted orbits for Phobos, Deimos, the Saturn moons and
Charon) and `public/data/telescopes.json` from JPL Horizons downloads.

- `hz.sh` / `hzut.sh` download Horizons vector tables into `$HORIZONS_DIR` (default `./horizons/`).
- `fit.mjs` fits one moon (writes `model_<id>.json` into `$MOONFIT_OUT`, default `.`);
  `*_final.json` are the fitted models used for the current build.
- `gen.mjs` writes `moonOrbits.js` from the models; `verify.mjs` compares against Horizons.
- `tel.mjs` builds the telescope position file; `telchk.mjs` checks it.

Run `npm run check:moons` after any change.
