// Zoom-in satellite imagery for the 3D Earth, from NASA GIBS (Global Imagery Browse Services).
// When the camera gets close to Earth, the tiles under it are fetched (EPSG:4326 grid, 512 px tiles)
// and drawn onto one canvas, shown on a patch of sphere just above the global texture.
//   levels 3–7:  Blue Marble Next Generation (cloud-free, ~500 m per pixel)
//   levels 8–11: Landsat WELD annual true colour, 2000 (~30 m per pixel: towns and roads)
import * as THREE from 'three';

const BASE = 'https://gibs.earthdata.nasa.gov/wmts/epsg4326/best';
const TILE_PX = 512;
const tileDeg = (z) => 288 / 2 ** z; // GIBS EPSG:4326 grid: level 0 tiles are 288° (padded)
const MAX_TILES_X = 6, MAX_TILES_Y = 5;

function tileUrl(z, row, col) {
  return z <= 7
    ? `${BASE}/BlueMarble_NextGeneration/default/500m/${z}/${row}/${col}.jpeg`
    : `${BASE}/Landsat_WELD_CorrectedReflectance_TrueColor_Global_Annual/default/31.25m/${z}/${row}/${col}.jpeg`;
}

const cache = new Map(); // url → Promise<HTMLImageElement|null>
function loadTile(url) {
  if (!cache.has(url)) {
    cache.set(url, new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    }));
    if (cache.size > 400) cache.delete(cache.keys().next().value);
  }
  return cache.get(url);
}

export class TileLayer {
  /** earth: the Earth mesh (SphereGeometry: lon 0 → +X, 90°E → −Z, north → +Y). */
  constructor(earth, radius, makeMaterial) {
    this.earth = earth;
    this.radius = radius;
    this.canvas = document.createElement('canvas');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.material = makeMaterial(this.texture);
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.visible = false;
    this.mesh.renderOrder = 1;
    earth.add(this.mesh);
    this.key = '';
    this.enabled = true;
    this.status = '';
    this.lastCheck = 0;
  }

  update(camera) {
    const now = performance.now();
    if (now - this.lastCheck < 250) return;
    this.lastCheck = now;
    const R = this.radius;
    const camLocal = this.earth.worldToLocal(camera.getWorldPosition(new THREE.Vector3()));
    const d = camLocal.length();
    const alt = d - R;
    if (!this.enabled || d > R * 3) { this.hide(); return; }
    const dir = camLocal.clone().normalize();
    const lat = Math.asin(dir.y) * 180 / Math.PI;
    const lon = Math.atan2(-dir.z, dir.x) * 180 / Math.PI;
    // Ground width the camera sees (deg), limited by the horizon.
    const fov = (camera.fov * Math.PI) / 180;
    const viewDeg = (2 * alt * Math.tan(fov / 2) / R) * 180 / Math.PI;
    const horizonDeg = 2 * Math.acos(R / d) * 180 / Math.PI;
    const spanLat = Math.min(Math.max(viewDeg, 0.3) * 1.5, horizonDeg, 70);
    const z = Math.max(3, Math.min(11, Math.floor(Math.log2((288 * (MAX_TILES_Y - 1)) / spanLat))));
    const td = tileDeg(z);
    const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
    const spanLon = Math.min(spanLat / cosLat, td * (MAX_TILES_X - 1));
    let c0 = Math.floor((lon - spanLon / 2 + 180) / td), c1 = Math.floor((lon + spanLon / 2 + 180) / td);
    let r0 = Math.floor((90 - Math.min(90, lat + spanLat / 2)) / td), r1 = Math.floor((90 - Math.max(-90, lat - spanLat / 2)) / td);
    const cols = Math.round(360 / td), rows = Math.round(180 / td);
    c1 = Math.min(c1, c0 + MAX_TILES_X - 1);
    r0 = Math.max(0, r0); r1 = Math.min(rows - 1, r1, r0 + MAX_TILES_Y - 1);
    const key = `${z}/${r0}-${r1}/${c0}-${c1}`;
    if (key === this.key) return;
    this.key = key;
    this.build(z, r0, r1, c0, c1, cols);
  }

  build(z, r0, r1, c0, c1, cols) {
    const td = tileDeg(z);
    const nx = c1 - c0 + 1, ny = r1 - r0 + 1;
    const lonW = c0 * td - 180, latN = 90 - r0 * td;
    const lonSpan = nx * td, latSpan = Math.min(ny * td, latN + 90);
    this.canvas.width = nx * TILE_PX;
    this.canvas.height = ny * TILE_PX;
    const g = this.canvas.getContext('2d');
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    // Sphere patch: phi = lon + 180°, theta = 90° − lat (Three.js SphereGeometry conventions).
    const geo = new THREE.SphereGeometry(this.radius * 1.0004, Math.max(8, nx * 16), Math.max(8, ny * 16),
      ((lonW + 180) * Math.PI) / 180, (lonSpan * Math.PI) / 180,
      ((90 - latN) * Math.PI) / 180, (latSpan * Math.PI) / 180);
    this.mesh.geometry.dispose();
    this.mesh.geometry = geo;
    this.mesh.visible = false; // until the first tile arrives
    const key = this.key;
    let pending = nx * ny;
    this.status = 'loading';
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const cc = ((c % cols) + cols) % cols;
        loadTile(tileUrl(z, r, cc)).then((img) => {
          if (this.key !== key) return;
          pending--;
          if (img) {
            g.drawImage(img, (c - c0) * TILE_PX, (r - r0) * TILE_PX, TILE_PX, TILE_PX);
            this.texture.needsUpdate = true;
            this.mesh.visible = true;
          }
          if (!pending) this.status = z <= 7 ? 'Blue Marble, ~500 m' : 'Landsat, ~30 m';
        });
      }
    }
  }

  hide() {
    this.mesh.visible = false;
    this.key = '';
    this.status = '';
  }
}
