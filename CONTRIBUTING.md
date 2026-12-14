# Contributing

Thanks for your interest! Bug reports, accuracy checks, ideas and pull requests are all welcome.

## Getting started

```bash
npm install
npm run dev
```

## Before opening a pull request

- `npm run check:model` must pass. It compares the site's shadow geometry against
  Astronomy Engine for every eclipse from 1950 to 2100.
- `npm run build` must succeed.
- Keep the maths in pure modules (no DOM or Three.js) so it can be checked in Node, as
  `src/model.js` and `src/path.js` are.
- Describe *how you verified* any astronomical claim (a published catalogue, an almanac,
  or a check script).

## Reporting an accuracy problem

Please include the date and time (UTC), what the site shows, what you expected, and the
source you compared against (for example NASA's eclipse catalogue).

## Code style

Plain modern JavaScript (ES modules), small focused files, comments that explain *why*.
