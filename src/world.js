// World map: continents, oceans and country borders from Natural Earth (via world-atlas, public domain).
// Loaded lazily so the page appears before the map data arrives.
import { feature, mesh } from 'topojson-client';
import { geoEquirectangular, geoOrthographic, geoPath, geoGraticule10 } from 'd3-geo';

export const MAP_COLORS = {
  ocean: '#16457f',
  land: '#5d8a4a',
  border: 'rgba(245, 240, 220, 0.75)',
  coast: 'rgba(230, 240, 255, 0.55)',
  graticule: 'rgba(200, 220, 255, 0.12)',
};

let detailed = null; // 50m: for the 3D globe texture
let simple = null; // 110m: for the 2D panel, drawn every frame

function build(topo) {
  const o = topo.objects.countries;
  return {
    land: feature(topo, o),
    borders: mesh(topo, o, (a, b) => a !== b),
    coast: mesh(topo, o, (a, b) => a === b),
  };
}

export async function loadWorld() {
  const [c110, c50] = await Promise.all([
    import('world-atlas/countries-110m.json'),
    import('world-atlas/countries-50m.json'),
  ]);
  simple = build(c110.default);
  detailed = build(c50.default);
  return { simple, detailed };
}
export const worldReady = () => simple !== null;

/** Equirectangular texture (u: lon -180→180, v: lat 90→-90), as Three.js spheres expect. */
/** Transparent texture with only coastlines and country borders, to lay over satellite imagery. */
export function makeBordersCanvas(width = 4096) {
  const height = width / 2;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  const proj = geoEquirectangular().scale(width / (2 * Math.PI)).translate([width / 2, height / 2]);
  const path = geoPath(proj, g);
  g.beginPath(); path(detailed.coast); g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1; g.stroke();
  g.beginPath(); path(detailed.borders); g.strokeStyle = 'rgba(255,235,170,0.7)'; g.lineWidth = 1.3; g.stroke();
  return canvas;
}

export function makeEarthTextureCanvas(width = 4096) {
  const height = width / 2;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  const proj = geoEquirectangular().scale(width / (2 * Math.PI)).translate([width / 2, height / 2]);
  const path = geoPath(proj, g);
  g.fillStyle = MAP_COLORS.ocean;
  g.fillRect(0, 0, width, height);
  g.beginPath(); path(geoGraticule10()); g.strokeStyle = MAP_COLORS.graticule; g.lineWidth = 1; g.stroke();
  g.beginPath(); path(detailed.land); g.fillStyle = MAP_COLORS.land; g.fill();
  g.beginPath(); path(detailed.coast); g.strokeStyle = MAP_COLORS.coast; g.lineWidth = 1.2; g.stroke();
  g.beginPath(); path(detailed.borders); g.strokeStyle = MAP_COLORS.border; g.lineWidth = 1.4; g.stroke();
  return canvas;
}

const ortho = geoOrthographic().clipAngle(90).precision(0.5);

/**
 * Draw the globe on a 2D canvas, seen from direction `viewFrom` (lat/lon of the point facing
 * the viewer), with a screen rotation so that `refPoint` (lon, lat) lands at screen position `refXY`.
 * cx, cy, r: disc centre and radius in px.
 */
export function drawGlobe(g, cx, cy, r, centre, refLonLat, refXY, eclipsePath = null) {
  if (!simple) {
    g.fillStyle = MAP_COLORS.ocean;
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
    return;
  }
  ortho.scale(r).translate([cx, cy]).rotate([-centre.lon, -centre.lat, 0]).angle(0);
  // Find the in-plane rotation that puts the reference point where our own projection says it is.
  const p0 = ortho(refLonLat);
  if (p0) {
    const want = Math.atan2(refXY[1] - cy, refXY[0] - cx);
    const got = Math.atan2(p0[1] - cy, p0[0] - cx);
    let best = 0, bestErr = Infinity;
    for (const sign of [1, -1]) {
      const deg = sign * (want - got) * 180 / Math.PI;
      ortho.angle(deg);
      const p = ortho(refLonLat);
      const err = Math.hypot(p[0] - refXY[0], p[1] - refXY[1]);
      if (err < bestErr) { bestErr = err; best = deg; }
    }
    ortho.angle(best);
  }
  const path = geoPath(ortho, g);
  g.save();
  g.beginPath(); path({ type: 'Sphere' }); g.fillStyle = MAP_COLORS.ocean; g.fill();
  g.beginPath(); path(geoGraticule10()); g.strokeStyle = MAP_COLORS.graticule; g.lineWidth = 0.6; g.stroke();
  g.beginPath(); path(simple.land); g.fillStyle = MAP_COLORS.land; g.fill();
  g.beginPath(); path(simple.borders); g.strokeStyle = MAP_COLORS.border; g.lineWidth = 0.5; g.stroke();
  if (eclipsePath) drawPath(g, path, eclipsePath);
  g.beginPath(); path({ type: 'Sphere' }); g.strokeStyle = 'rgba(160,200,255,0.6)'; g.lineWidth = 1; g.stroke();
  g.restore();
}

export const PATH_COLORS = { centre: '#ff3b1f', umbra: '#ffd166', penumbra: 'rgba(255, 220, 150, 0.55)' };

function drawPath(g, path, ep) {
  const ml = (segs) => ({ type: 'MultiLineString', coordinates: segs });
  g.save();
  g.setLineDash([3, 3]);
  g.beginPath(); path(ml(ep.penumbraLimits)); g.strokeStyle = PATH_COLORS.penumbra; g.lineWidth = 1; g.stroke();
  g.setLineDash([]);
  g.beginPath(); path(ml(ep.umbraLimits)); g.strokeStyle = PATH_COLORS.umbra; g.lineWidth = 1.2; g.stroke();
  g.beginPath(); path(ml(ep.centre)); g.strokeStyle = PATH_COLORS.centre; g.lineWidth = 1.8; g.stroke();
  g.restore();
}

/** Fill ocean, land and borders for any d3 geoPath bound to a 2D context (flat maps). */
export function drawWorldFlat(g, path) {
  g.beginPath(); path({ type: 'Sphere' }); g.fillStyle = MAP_COLORS.ocean; g.fill();
  g.beginPath(); path(geoGraticule10()); g.strokeStyle = MAP_COLORS.graticule; g.lineWidth = 0.6; g.stroke();
  if (!simple) return;
  g.beginPath(); path(simple.land); g.fillStyle = MAP_COLORS.land; g.fill();
  g.beginPath(); path(simple.borders); g.strokeStyle = MAP_COLORS.border; g.lineWidth = 0.4; g.stroke();
}
