// 3D overview. Earth and Moon (sizes, distances, heights, shadow widths) are at TRUE scale.
// Only the Sun is not: it is drawn much closer and smaller so it fits on screen.
// 1 scene unit = 1000 km. Ecliptic (x, y, z) maps to scene (x, z, -y), so ecliptic north is up.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { makeBordersCanvas, PATH_COLORS } from './world.js';
import { patchMaterial } from './shading.js';
import { TileLayer } from './tiles.js';
import { SatLayer } from './satlayer.js';

const loader = new THREE.TextureLoader();
export function loadTexture(name, onLoad) {
  const t = loader.load(`${import.meta.env.BASE_URL}textures/${name}`, onLoad);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
import { positions, EARTH_RADIUS_KM, EARTH_SHADOW_RADIUS_KM, MOON_RADIUS_KM, SUN_RADIUS_KM, vec } from './model.js';

const U = 1 / 1000; // scene units per km
const SUN_DRAW_DIST = 1300; // scene units (not to scale)
const SUN_DRAW_RADIUS = 32;
const toScene = (p) => new THREE.Vector3(p.x * U, p.z * U, -p.y * U);
// Same axis mapping for unit direction vectors (no km scaling).
const dirScene = (p) => new THREE.Vector3(p.x, p.z, -p.y);

export const COLORS = {
  solar: '#ff8a3d', // Moon's shadow
  lunar: '#4f9dff', // Earth's shadow
  above: '#7fe0ff',
  below: '#c08bff',
};

export function glowTexture(inner, outer) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.35, outer);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function ringTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(255,255,255,0.85)';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(32, 32, 26, 0, Math.PI * 2);
  g.stroke();
  return new THREE.CanvasTexture(c);
}

/** A truncated cone from `start` along unit `dir` for `length`, radius r0 at start and r1 at end. */
export class ShadowCone {
  constructor(color, opacity) {
    this.material = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.baseOpacity = opacity;
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.renderOrder = 2;
    this.key = '';
  }
  update(start, dir, length, r0, r1) {
    const key = `${length.toFixed(1)}|${r0.toFixed(3)}|${r1.toFixed(3)}`;
    if (key !== this.key) {
      this.mesh.geometry.dispose();
      // CylinderGeometry: radiusTop at +Y. +Y will point back toward the caster.
      this.mesh.geometry = new THREE.CylinderGeometry(r0, Math.max(r1, 0.0001), length, 64, 1, true);
      this.key = key;
    }
    this.mesh.position.copy(start).addScaledVector(dir, length / 2);
    this.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().negate());
  }
  setActive(active) {
    this.material.opacity = active ? Math.min(1, this.baseOpacity * 3.2) : this.baseOpacity;
  }
}

export class Overview {
  constructor(container, labelLayer) {
    this.container = container;
    this.labelLayer = labelLayer;
    this.lockToSun = true;

    const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#05070d');
    this.scene = scene;
    this.world = new THREE.Group(); // everything that rotates when "lock to Sun" is on
    scene.add(this.world);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.01, 20000);
    this.camera.position.set(250, 800, 1750);
    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.target.set(350, 0, 0);
    this.controls.minDistance = 6.5; // ~130 km above Earth's surface when looking at Earth
    this.controls.maxDistance = 6000;

    this.addStars();

    // Ecliptic plane (Earth's orbital plane).
    const plane = new THREE.Mesh(
      new THREE.CircleGeometry(520, 128),
      new THREE.MeshBasicMaterial({ color: '#1d2a44', transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }),
    );
    plane.rotation.x = -Math.PI / 2;
    this.world.add(plane);
    const grid = new THREE.PolarGridHelper(520, 12, 6, 128, '#2b3d63', '#22324f');
    grid.material.transparent = true;
    grid.material.opacity = 0.5;
    this.world.add(grid);

    // Lights: the Sun is effectively a directional light from its true direction.
    this.sunLight = new THREE.DirectionalLight('#ffffff', 3.2);
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);
    scene.add(new THREE.AmbientLight('#8899bb', 0.12));

    // Bodies.
    // Earth: NASA Blue Marble (cloud-free satellite mosaic) by day, Black Marble city lights by night.
    const earthMat = new THREE.MeshStandardMaterial({
      map: loadTexture('earth-day.jpg'), emissiveMap: loadTexture('earth-night.jpg'),
      emissive: new THREE.Color('#ffd9a0'), emissiveIntensity: 1.4, roughness: 0.85, metalness: 0,
    });
    this.earthShade = patchMaterial(earthMat, { shadow: true, night: true });
    this.earth = new THREE.Mesh(new THREE.SphereGeometry(EARTH_RADIUS_KM * U, 128, 96), earthMat);
    // NASA satellite tiles when zoomed in close.
    this.tiles = new TileLayer(this.earth, EARTH_RADIUS_KM * U, (tex) => {
      const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0, transparent: true });
      patchMaterial(m, { shadow: true, dayOnly: true, uniforms: this.earthShade });
      return m;
    });
    this.world.add(this.earth);
    // Earth's axis, so the tilt is visible.
    const axisGeom = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -9.5, 0), new THREE.Vector3(0, 9.5, 0)]);
    this.earth.add(new THREE.Line(axisGeom, new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5 })));
    this.earthBasis = new THREE.Matrix4();
    this.moon = new THREE.Mesh(
      new THREE.SphereGeometry(MOON_RADIUS_KM * U, 48, 32),
      (() => {
        const m = new THREE.MeshStandardMaterial({ map: loadTexture('moon.jpg'), roughness: 1, metalness: 0 });
        this.moonShade = patchMaterial(m, { shadow: true, red: true });
        return m;
      })(),
    );
    this.world.add(this.moon);
    this.moonBasis = new THREE.Matrix4();
    this.sun = new THREE.Mesh(
      new THREE.SphereGeometry(SUN_DRAW_RADIUS, 48, 32),
      new THREE.MeshBasicMaterial({ color: '#ffd76a' }),
    );
    const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture('rgba(255,230,150,1)', 'rgba(255,170,60,0.35)'), depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    sunGlow.scale.set(SUN_DRAW_RADIUS * 7, SUN_DRAW_RADIUS * 7, 1);
    this.sun.add(sunGlow);
    this.world.add(this.sun);

    // Screen-space rings so the tiny true-scale bodies are easy to find.
    const ringTex = ringTexture();
    const mkRing = (color) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex, color, sizeAttenuation: false, depthTest: false, transparent: true, opacity: 0.6 }));
      s.scale.set(0.045, 0.045, 1);
      s.renderOrder = 5;
      return s;
    };
    this.earthRing = mkRing('#9fc6ff');
    this.moonRing = mkRing('#dddddd');
    this.world.add(this.earthRing, this.moonRing);

    // Sun direction line.
    this.sunLine = this.makeLine('#ffcf66', 0.35, true);
    // Node line through Earth.
    this.nodeLine = this.makeLine('#ffffff', 0.55, true);
    // Moon's height above/below the ecliptic.
    this.dropLine = this.makeLine('#ffffff', 0.7, false);

    // Moon's orbit (coloured above / below the ecliptic).
    this.orbitGeom = new THREE.BufferGeometry();
    this.orbit = new THREE.Line(this.orbitGeom, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 }));
    this.world.add(this.orbit);
    this.orbitCentre = null;

    // Shadow cones.
    this.earthUmbra = new ShadowCone(COLORS.lunar, 0.22);
    this.earthPenumbra = new ShadowCone(COLORS.lunar, 0.06);
    this.moonUmbra = new ShadowCone(COLORS.solar, 0.3);
    this.moonPenumbra = new ShadowCone(COLORS.solar, 0.07);
    for (const c of [this.earthPenumbra, this.earthUmbra, this.moonPenumbra, this.moonUmbra]) this.world.add(c.mesh);

    // HTML labels.
    this.labels = {};
    for (const [k, text] of Object.entries({
      earth: 'Earth', moon: 'Moon', sun: 'Sun (not to scale)', asc: '☊ Ascending node', desc: '☋ Descending node',
    })) {
      const el = document.createElement('div');
      el.className = `label label-${k}`;
      el.textContent = text;
      labelLayer.appendChild(el);
      this.labels[k] = el;
    }

    // Satellites and space telescopes.
    this.sats = new SatLayer(this.world, labelLayer);

    this.resize();
    new ResizeObserver(() => this.resize()).observe(container);
    this.view('system');
  }

  /** Country borders and coastlines over the satellite image, once the map data has loaded. */
  setEarthMap() {
    const tex = new THREE.CanvasTexture(makeBordersCanvas(4096));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.borders = new THREE.Mesh(
      new THREE.SphereGeometry(EARTH_RADIUS_KM * U * 1.0008, 128, 96),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.75 }),
    );
    this.borders.visible = this.showBorders ?? true;
    this.earth.add(this.borders);
  }
  /** A marker on the globe for the user's chosen place (null to remove). */
  setLocation(loc) {
    if (this.locMark) { this.earth.remove(this.locMark); this.locMark = null; }
    if (!loc) return;
    const R = EARTH_RADIUS_KM * U * 1.002;
    const lat = (loc.lat * Math.PI) / 180, lon = (loc.lon * Math.PI) / 180;
    const g = new THREE.Group();
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), new THREE.MeshBasicMaterial({ color: '#ff4fd8' }));
    const ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTexture(), color: '#ff4fd8', sizeAttenuation: false, depthTest: false, transparent: true }));
    ring.scale.set(0.025, 0.025, 1);
    g.add(dot, ring);
    g.position.set(R * Math.cos(lat) * Math.cos(lon), R * Math.sin(lat), -R * Math.cos(lat) * Math.sin(lon));
    this.locMark = g;
    this.earth.add(g);
  }

  setBorders(on) {
    this.showBorders = on;
    if (this.borders) this.borders.visible = on;
  }

  /** Tabs: show both shadows, only the Moon's (solar) or only Earth's (lunar). */
  setMode(mode) {
    const solar = mode !== 'lunar', lunar = mode !== 'solar';
    this.moonUmbra.mesh.visible = this.moonPenumbra.mesh.visible = solar;
    this.earthUmbra.mesh.visible = this.earthPenumbra.mesh.visible = lunar;
  }

  /** Show a solar eclipse ground track on the globe (null to clear). Lines ride with Earth's spin. */
  setEclipsePath(ep) {
    if (this.pathGroup) {
      this.earth.remove(this.pathGroup);
      this.pathGroup.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
      this.pathGroup = null;
    }
    if (!ep) return;
    const R = EARTH_RADIUS_KM * U * 1.004;
    // SphereGeometry space: lon 0 → +X, lon 90°E → −Z, North Pole → +Y.
    const local = ([lon, lat]) => {
      const a = lon * Math.PI / 180, b = lat * Math.PI / 180;
      return new THREE.Vector3(R * Math.cos(b) * Math.cos(a), R * Math.sin(b), -R * Math.cos(b) * Math.sin(a));
    };
    const group = new THREE.Group();
    const add = (segs, color, opacity) => {
      for (const seg of segs) {
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(seg.map(local)),
          new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity }),
        );
        group.add(line);
      }
    };
    add(ep.penumbraLimits, '#ffdc96', 0.45);
    add(ep.umbraLimits, PATH_COLORS.umbra, 0.95);
    add(ep.centre, PATH_COLORS.centre, 1);
    this.earth.add(group);
    this.pathGroup = group;
  }

  makeLine(color, opacity, dashed) {
    const geom = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(1, 0, 0)]);
    const mat = dashed
      ? new THREE.LineDashedMaterial({ color, transparent: true, opacity, dashSize: 8, gapSize: 6 })
      : new THREE.LineBasicMaterial({ color, transparent: true, opacity });
    const line = new THREE.Line(geom, mat);
    this.world.add(line);
    return line;
  }

  setLine(line, a, b) {
    const pos = line.geometry.attributes.position;
    pos.setXYZ(0, a.x, a.y, a.z);
    pos.setXYZ(1, b.x, b.y, b.z);
    pos.needsUpdate = true;
    line.geometry.computeBoundingSphere();
    if (line.material.isLineDashedMaterial) line.computeLineDistances();
  }

  addStars() {
    const n = 2500;
    const pts = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1;
      const th = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      pts.set([r * Math.cos(th) * 9000, u * 9000, r * Math.sin(th) * 9000], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    this.scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: '#aab4cc', size: 1.4, sizeAttenuation: false })));
  }

  resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Rebuild the Moon's orbit path (±15 days) when time has moved far enough. */
  updateOrbit(ms) {
    if (this.orbitCentre !== null && Math.abs(ms - this.orbitCentre) < 1.5 * 86400e3) return;
    this.orbitCentre = ms;
    const pts = [];
    const cols = [];
    const above = new THREE.Color(COLORS.above);
    const below = new THREE.Color(COLORS.below).multiplyScalar(0.8);
    for (let hrs = -15 * 24; hrs <= 15 * 24; hrs += 3) {
      const m = positions(new Date(ms + hrs * 3600e3)).moon;
      pts.push(toScene(m));
      const c = m.z >= 0 ? above : below;
      cols.push(c.r, c.g, c.b);
    }
    this.orbitGeom.setFromPoints(pts);
    this.orbitGeom.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  }

  update(state) {
    const sunDir = vec.norm(state.sun);
    const sunScene = dirScene(sunDir).multiplyScalar(SUN_DRAW_DIST);
    const moonScene = toScene(state.moon);

    // Keep the Sun fixed on screen (to the right) if locked.
    const sunLon = Math.atan2(sunDir.y, sunDir.x);
    this.world.rotation.y = this.lockToSun ? -sunLon : 0;
    this.world.updateMatrixWorld();

    // Earth's real orientation (tilt + daily spin). SphereGeometry puts lon 0 at +X,
    // lon 90°E at -Z and the North Pole at +Y in its own space.
    const ax = state.earthAxes;
    this.earthBasis.makeBasis(dirScene(ax.x), dirScene(ax.z), dirScene(ax.y).negate());
    this.earth.quaternion.setFromRotationMatrix(this.earthBasis);

    this.sun.position.copy(sunScene);
    this.moon.position.copy(moonScene);
    this.moonRing.position.copy(moonScene);
    this.sunLight.position.copy(sunScene).applyMatrix4(this.world.matrixWorld);
    this.sunLight.target.position.set(0, 0, 0);

    this.updateOrbit(state.date.getTime());

    this.setLine(this.sunLine, new THREE.Vector3(), dirScene(sunDir).multiplyScalar(SUN_DRAW_DIST - SUN_DRAW_RADIUS));
    const asc = dirScene(state.ascNode).multiplyScalar(470);
    this.setLine(this.nodeLine, asc.clone().negate(), asc);
    this.setLine(this.dropLine, moonScene, new THREE.Vector3(moonScene.x, 0, moonScene.z));
    this.dropLine.material.color.set(state.moon.z >= 0 ? COLORS.above : COLORS.below);

    // Earth's shadow: straight away from the Sun, true radii.
    const away = dirScene(sunDir).negate().normalize();
    const L = 520; // scene units, past the Moon's orbit
    const sKm = L / U;
    const D = state.sunDist;
    const eU1 = (EARTH_SHADOW_RADIUS_KM - (SUN_RADIUS_KM - EARTH_SHADOW_RADIUS_KM) * sKm / D) * U;
    const eP1 = (EARTH_SHADOW_RADIUS_KM + (SUN_RADIUS_KM + EARTH_SHADOW_RADIUS_KM) * sKm / D) * U;
    this.earthUmbra.update(new THREE.Vector3(), away, L, EARTH_SHADOW_RADIUS_KM * U, eU1);
    this.earthPenumbra.update(new THREE.Vector3(), away, L, EARTH_SHADOW_RADIUS_KM * U, eP1);

    // Moon's shadow: from the Moon along the Sun→Moon axis.
    const d = dirScene(state.solar.d).normalize();
    const Dm = vec.len(vec.sub(state.moon, state.sun));
    const umbraLenKm = MOON_RADIUS_KM * Dm / (SUN_RADIUS_KM - MOON_RADIUS_KM);
    const mL = 480;
    const mU = Math.min(mL, umbraLenKm * U);
    this.moonUmbra.update(moonScene, d, mU, MOON_RADIUS_KM * U, (MOON_RADIUS_KM - (SUN_RADIUS_KM - MOON_RADIUS_KM) * (mU / U) / Dm) * U);
    this.moonPenumbra.update(moonScene, d, mL, MOON_RADIUS_KM * U, (MOON_RADIUS_KM + (SUN_RADIUS_KM + MOON_RADIUS_KM) * (mL / U) / Dm) * U);

    // Per-pixel shadows on the surfaces (world space; Earth sits at the world origin).
    const wm = this.world.matrixWorld;
    const sunW = dirScene(sunDir).transformDirection(wm);
    const mU_ = this.moonShade, eU_ = this.earthShade;
    mU_.uO.value.set(0, 0, 0);
    mU_.uD.value.copy(away).transformDirection(wm);
    mU_.uR0.value = EARTH_SHADOW_RADIUS_KM * U;
    mU_.uRs.value = SUN_RADIUS_KM * U;
    mU_.uDist.value = D * U;
    mU_.uOn.value = 1;
    eU_.uO.value.copy(moonScene).applyMatrix4(wm);
    eU_.uD.value.copy(d).transformDirection(wm);
    eU_.uR0.value = MOON_RADIUS_KM * U;
    eU_.uRs.value = SUN_RADIUS_KM * U;
    eU_.uDist.value = Dm * U;
    eU_.uOn.value = 1;
    eU_.uSunW.value.copy(sunW);
    // The Moon keeps its near side (longitude 0) toward Earth.
    const toEarth = moonScene.clone().negate().normalize();
    const north = new THREE.Vector3(0, 1, 0);
    const zAx = new THREE.Vector3().crossVectors(toEarth, north).normalize();
    const yAx = new THREE.Vector3().crossVectors(zAx, toEarth).normalize();
    this.moonBasis.makeBasis(toEarth, yAx, zAx);
    this.moon.quaternion.setFromRotationMatrix(this.moonBasis);

    const solarOn = state.solar.status !== 'none';
    const lunarOn = state.lunar.status !== 'none';
    this.moonUmbra.setActive(solarOn);
    this.moonPenumbra.setActive(solarOn);
    this.earthUmbra.setActive(lunarOn);
    this.earthPenumbra.setActive(lunarOn);

    if (this.follow) {
      // Carry the camera along with the Moon, keeping the user's chosen angle.
      const m = this.moon.getWorldPosition(new THREE.Vector3());
      const delta = m.clone().sub(this.lastFollow);
      this.camera.position.add(delta);
      this.controls.target.add(delta);
      this.lastFollow = m;
    }
    this.sats.update(state);
    this.controls.update();
    this.tiles.update(this.camera);
    this.renderer.render(this.scene, this.camera);
    this.placeLabel('earth', new THREE.Vector3(0, 9, 0));
    this.placeLabel('moon', moonScene.clone().add(new THREE.Vector3(0, 4, 0)));
    this.placeLabel('sun', sunScene.clone().add(new THREE.Vector3(0, SUN_DRAW_RADIUS * 1.6, 0)));
    this.placeLabel('asc', asc);
    this.sats.placeLabels((el, pos) => this.placeEl(el, pos));
    this.placeLabel('desc', asc.clone().negate());
  }

  placeLabel(key, worldPos) { this.placeEl(this.labels[key], worldPos); }

  placeEl(el, worldPos) {
    const p = worldPos.clone().applyMatrix4(this.world.matrixWorld).project(this.camera);
    if (p.z > 1 || p.z < -1) { el.style.display = 'none'; return; }
    el.style.display = '';
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    el.style.transform = `translate(${((p.x + 1) / 2) * w}px, ${((1 - p.y) / 2) * h}px) translate(-50%, -100%)`;
  }

  /** Camera presets. */
  view(name) {
    const c = this.controls;
    const presets = {
      system: { pos: [250, 800, 1750], target: [350, 0, 0] },
      top: { pos: [0, 900, 0.01], target: [0, 0, 0] },
      edge: { pos: [0, 25, 760], target: [0, 0, 0] }, // side-on: shows heights above/below the plane
      earth: { pos: [34, 14, 26], target: [0, 0, 0] }, // sunlit side (Sun is at +X when locked)
    };
    this.follow = name === 'moon';
    if (name === 'moon') {
      const m = this.moon.getWorldPosition(new THREE.Vector3());
      this.lastFollow = m.clone();
      c.target.copy(m);
      this.camera.position.copy(m).add(new THREE.Vector3(-14, 7, 14));
    } else {
      const p = presets[name];
      c.target.set(...p.target);
      this.camera.position.set(...p.pos);
      // Narrow (portrait) screens: back off so the whole scene still fits across.
      const widen = Math.max(1, 1.25 / this.camera.aspect);
      if (widen > 1) {
        if (name === 'system') c.target.set(200, 0, 0);
        this.camera.position.sub(c.target).multiplyScalar(widen).add(c.target);
      }
    }
    c.update();
  }
}
