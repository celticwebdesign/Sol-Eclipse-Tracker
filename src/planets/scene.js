// 3D view of a planet, its moons, orbits and shadows. 1 scene unit = the planet's equatorial radius.
// Scene axes: +Y = planet's north pole, +X = toward the Sun (projected onto the equator), Z = X × Y.
// So the planet's equator is horizontal and the Sun is always to the right, at true direction.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ShadowCone, glowTexture, ringTexture, COLORS, loadTexture } from '../overview.js';
import { vec, SUN_RADIUS_KM } from '../model.js';
import { patchMaterial, patchMulti, MAX_CASTERS } from '../shading.js';
import { lightFrame, moonStatus, shadowSpot, bodyAxes } from './engine.js';

const { sub, scale, dot, cross, norm, len } = vec;

function planetTexture(sys) {
  const W = 1024, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const { base, band, light, spot } = sys.colors;
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  let seed = sys.id.length * 9301;
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  if (sys.id === 'jupiter' || sys.id === 'saturn') {
    // Latitude bands with a little waviness.
    const bands = sys.id === 'jupiter' ? 18 : 26;
    for (let i = 0; i < bands; i++) {
      const y0 = (i / bands) * H, h = H / bands;
      g.fillStyle = i % 2 ? band : light;
      g.globalAlpha = 0.35 + rnd() * 0.45;
      g.beginPath();
      g.moveTo(0, y0);
      for (let x = 0; x <= W; x += 16) g.lineTo(x, y0 + Math.sin(x / 40 + i) * 2 * rnd());
      g.lineTo(W, y0 + h); g.lineTo(0, y0 + h);
      g.fill();
    }
    g.globalAlpha = 1;
    if (spot) { // Great Red Spot, ~22°S
      g.fillStyle = spot; g.globalAlpha = 0.8;
      g.beginPath(); g.ellipse(W * 0.3, H * (0.5 + 22 / 180), 34, 16, 0, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
    }
  } else {
    for (let i = 0; i < 260; i++) {
      g.fillStyle = rnd() < 0.5 ? band : light;
      g.globalAlpha = 0.12 + rnd() * 0.25;
      g.beginPath();
      g.ellipse(rnd() * W, H * 0.15 + rnd() * H * 0.7, 10 + rnd() * 70, 6 + rnd() * 30, rnd() * 3, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
    if (sys.id === 'mars') { g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, W, 18); g.fillRect(0, H - 26, W, 26); }
    if (sys.id === 'pluto') { // Tombaugh Regio, the bright "heart"
      g.fillStyle = '#f3ece2'; g.globalAlpha = 0.85;
      g.beginPath(); g.ellipse(W * 0.5, H * 0.45, 60, 70, 0.3, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** New Horizons never saw Pluto's far south (it was in winter darkness): fill it with a neutral tone. */
function fillUnimaged(img) {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height);
  const p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    if (p[i] + p[i + 1] + p[i + 2] < 30) { p[i] = 120; p[i + 1] = 104; p[i + 2] = 94; }
  }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function ringMesh(sys) {
  const inner = sys.rings.innerKm / sys.radiusKm, outer = sys.rings.outerKm / sys.radiusKm;
  // Radial texture: C ring (faint), B ring (bright), Cassini division, A ring.
  const c = document.createElement('canvas');
  c.width = 512; c.height = 4;
  const g = c.getContext('2d');
  const km = (r) => ((r - sys.rings.innerKm) / (sys.rings.outerKm - sys.rings.innerKm)) * 512;
  const seg = (a, b, col) => { g.fillStyle = col; g.fillRect(km(a), 0, km(b) - km(a), 4); };
  seg(74658, 92000, 'rgba(160,140,110,0.25)');
  seg(92000, 117580, 'rgba(230,214,180,0.85)');
  seg(117580, 122170, 'rgba(60,50,40,0.08)');
  seg(122170, 136775, 'rgba(205,190,160,0.65)');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const N = 256, pos = [], uv = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    pos.push(Math.cos(a) * inner, 0, Math.sin(a) * inner, Math.cos(a) * outer, 0, Math.sin(a) * outer);
    uv.push(0, 0.5, 1, 0.5);
    if (i < N) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
}

export class PlanetScene {
  constructor(container, labelLayer) {
    this.container = container;
    this.labelLayer = labelLayer;
    const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(renderer.domElement);
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#05070d');
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.001, 5000);
    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.minDistance = 1.3;
    this.controls.maxDistance = 1500;
    this.sunLight = new THREE.DirectionalLight('#ffffff', 3.2);
    this.sunLight.position.set(1, 0, 0);
    this.scene.add(this.sunLight, new THREE.AmbientLight('#8899bb', 0.1));
    this.addStars();
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.sys = null;
    this.resize();
    new ResizeObserver(() => this.resize()).observe(container);
  }

  addStars() {
    const n = 2500, p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(2500);
      p.set([v.x, v.y, v.z], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: '#8ea0c0', size: 1.2, sizeAttenuation: false })));
  }

  /** Build the meshes for one planet system. */
  setSystem(sys) {
    this.root.clear();
    this.labelLayer.replaceChildren();
    this.sys = sys;
    const R = sys.radiusKm;
    this.planet = new THREE.Mesh(
      new THREE.SphereGeometry(1, 96, 64),
      new THREE.MeshStandardMaterial({ map: planetTexture(sys), roughness: 1, metalness: 0 }),
    );
    // Swap in the NASA map once it has loaded (the drawn texture is only a placeholder).
    const planetMesh = this.planet;
    const file = { mars: 'mars.jpg', jupiter: 'jupiter.jpg', saturn: 'saturn.jpg', pluto: 'pluto.jpg' }[sys.id];
    if (file) {
      const tex = loadTexture(file, () => {
        if (this.planet !== planetMesh) return;
        let t = tex;
        if (sys.id === 'pluto') t = fillUnimaged(tex.image);
        t.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
        planetMesh.material.map = t;
        planetMesh.material.needsUpdate = true;
      });
    }
    this.planetShade = patchMulti(this.planet.material);
    this.planet.scale.set(1, sys.polarRadiusKm / R, 1);
    this.root.add(this.planet);
    const axis = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -1.5, 0), new THREE.Vector3(0, 1.5, 0)]);
    this.root.add(new THREE.Line(axis, new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.35 })));
    if (sys.rings) this.root.add(ringMesh(sys));

    const ringTex = ringTexture();
    this.moons = sys.moons.map((m) => {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(m.radiusKm / R, 32, 24),
        new THREE.MeshStandardMaterial({ color: m.color, roughness: 1, metalness: 0 }),
      );
      const shade = patchMaterial(mesh.material, { shadow: true }); // the planet's shadow on this moon
      const ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex, color: '#dddddd', sizeAttenuation: false, depthTest: false, transparent: true, opacity: 0.55 }));
      ring.scale.set(0.03, 0.03, 1);
      ring.renderOrder = 5;
      const orbit = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: m.color, transparent: true, opacity: 0.35 }));
      // Moon's shadow: thin cone from the moon to the planet, plus a dark spot where it lands.
      const cone = new ShadowCone(COLORS.solar, 0.1);
      const spot = new THREE.Mesh(
        new THREE.CircleGeometry(1, 48),
        new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }),
      );
      spot.visible = false;
      this.root.add(mesh, ring, orbit, cone.mesh, spot);
      const label = document.createElement('div');
      label.className = 'label';
      label.textContent = m.name;
      this.labelLayer.appendChild(label);
      return { def: m, mesh, ring, orbit, cone, spot, label, shade, base: new THREE.Color(m.color), orbitKey: '' };
    });
    // Planet's shadow.
    this.umbra = new ShadowCone(COLORS.lunar, 0.2);
    this.penumbra = new ShadowCone(COLORS.lunar, 0.05);
    this.root.add(this.penumbra.mesh, this.umbra.mesh);
    // Sun marker (direction only).
    this.sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,230,150,1)', 'rgba(255,170,60,0.35)'), depthWrite: false, blending: THREE.AdditiveBlending }));
    this.root.add(this.sun);
    this.sunLabel = document.createElement('div');
    this.sunLabel.className = 'label label-sun';
    this.sunLabel.textContent = 'Sun (direction)';
    this.planetLabel = document.createElement('div');
    this.planetLabel.className = 'label';
    this.planetLabel.textContent = sys.name;
    this.labelLayer.append(this.sunLabel, this.planetLabel);
    this.extent = 0; // set on first update
    this.needsView = true;
  }

  /** Basis that maps planet-centred EQJ km into scene units. */
  basis(st) {
    const y = st.north;
    let x = sub(st.sun, scale(y, dot(st.sun, y)));
    x = norm(x);
    const z = cross(x, y);
    const R = this.sys.radiusKm;
    return (p) => new THREE.Vector3(dot(p, x) / R, dot(p, y) / R, dot(p, z) / R);
  }

  update(st, ms, sampleOrbit) {
    const sys = this.sys;
    const R = sys.radiusKm;
    const to = this.basis(st);
    this.toScene = to;
    const f = lightFrame(sys, st);
    const status = moonStatus(sys, st, f);
    const d = to(f.d).normalize(); // sunlight direction, scene
    const sunDir = d.clone().negate();
    this.sunLight.position.copy(sunDir);
    // True orientation: texture longitude 0 on the prime meridian, so shadow tracks turn with the planet.
    const ax = bodyAxes(sys, st.date);
    const dirOf = (v) => to(v).normalize();
    const pmDir = dirOf(ax.pm), nDir = dirOf(ax.n), back = dirOf(ax.e).negate();
    this.planet.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(pmDir, nDir, back));

    if (!this.extent) {
      this.extent = Math.max(...st.moons.map((m) => len(m.pos))) / R;
      this.focus = Math.max(...st.moons.slice(0, Math.min(st.moons.length, sys.id === 'saturn' ? 6 : 4)).map((m) => len(m.pos))) / R;
    }
    if (this.needsView) { this.view('system'); this.needsView = false; }

    this.sun.position.copy(sunDir).multiplyScalar(this.extent * 1.25);
    const sunSize = this.extent * 0.12;
    this.sun.scale.set(sunSize, sunSize, 1);

    // Planet shadow cones, out past the farthest moon.
    const L = this.extent * 1.15;
    const kAt = (s) => ({
      u: (R - (SUN_RADIUS_KM - R) * s / st.sunDist) / R,
      p: (R + (SUN_RADIUS_KM + R) * s / st.sunDist) / R,
    });
    const end = kAt(L * R);
    this.umbra.update(new THREE.Vector3(), d, L, 1, end.u);
    this.penumbra.update(new THREE.Vector3(), d, L, 1, end.p);
    const anyEclipse = status.some((s) => s.eclipse === 'total' || s.eclipse === 'partial');
    this.umbra.setActive(anyEclipse);

    this.moons.forEach((m, i) => {
      const mp = st.moons[i].pos;
      const p = to(mp);
      m.mesh.position.copy(p);
      m.ring.position.copy(p);
      const s = status[i];
      // Planet's shadow on this moon, per pixel (the planet is drawn as a sphere of radius 1 here).
      m.shade.uO.value.set(0, 0, 0);
      m.shade.uD.value.copy(d);
      m.shade.uR0.value = 1;
      m.shade.uRs.value = SUN_RADIUS_KM / R;
      m.shade.uDist.value = st.sunDist / R;
      m.shade.uOn.value = 1;
      m.ring.material.color.set(s.eclipse === 'total' || s.eclipse === 'partial' ? COLORS.lunar : s.transit ? COLORS.solar : '#dddddd');
      // Moon shadow toward the planet: only drawn when the moon is on the Sun's side.
      if (!s.behind) {
        const dist = Math.max(0.01, -s.s / R);
        const rEnd = (st.moons[i].radiusKm + (SUN_RADIUS_KM + st.moons[i].radiusKm) * dist * R / st.sunDist) / R;
        m.cone.update(p, d, dist, st.moons[i].radiusKm / R, rEnd);
        m.cone.mesh.visible = true;
        m.cone.setActive(s.transit);
      } else m.cone.mesh.visible = false;
      const hit = null; // moon shadows on the planet are now drawn per pixel (planetShade)
      if (hit) {
        const hp = to(hit.point);
        const n = hp.clone().normalize();
        m.spot.position.copy(hp).addScaledVector(n, 0.002);
        m.spot.lookAt(hp.clone().add(n));
        const r = Math.max(hit.penumbraKm, 1) / R;
        m.spot.scale.set(r, r, 1);
        m.spot.visible = true;
      } else m.spot.visible = false;
      // Orbit line: refresh when the moon has moved on.
      const key = `${Math.round(ms / 3600e3 / 6)}`;
      if (key !== m.orbitKey && sampleOrbit) {
        const pts = sampleOrbit(i, ms);
        if (pts) { m.orbit.geometry.dispose(); m.orbit.geometry = new THREE.BufferGeometry().setFromPoints(pts.map(to)); m.orbitKey = key; }
      }
    });
    // Moon shadows on the planet.
    const ps = this.planetShade;
    ps.uCD.value.copy(d);
    ps.uCRs.value = SUN_RADIUS_KM / R;
    let n = 0;
    st.moons.forEach((mm, i) => {
      if (n >= MAX_CASTERS || status[i].behind) return;
      ps.uCO.value[n].copy(this.moons[i].mesh.position);
      ps.uCR.value[n] = mm.radiusKm / R;
      ps.uCDist.value[n] = len(sub(mm.pos, st.sun)) / R;
      n++;
    });
    ps.uCN.value = n;
    this.status = status;
  }

  /** Shadow tracks (body-fixed km) drawn on the planet; active ones brighter. */
  setTracks(tracks) {
    if (this.trackGroup) {
      this.planet.remove(this.trackGroup);
      this.trackGroup.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    }
    this.trackGroup = new THREE.Group();
    const R = this.sys.radiusKm, Rp = this.sys.polarRadiusKm;
    for (const tr of tracks) {
      if (tr.pts.length < 2) continue;
      const lift = 1.004;
      const pts = tr.pts.map((p) => new THREE.Vector3((p.x / R) * lift, (p.y / Rp) * lift, (-p.z / R) * lift));
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: tr.active ? '#ff3b1f' : '#ff8a3d', transparent: true, opacity: tr.active ? 1 : 0.6 }));
      line.renderOrder = 3;
      this.trackGroup.add(line);
    }
    this.planet.add(this.trackGroup);
  }

  view(name) {
    const e = this.focus || 10;
    const c = this.controls;
    c.target.set(0, 0, 0);
    if (name === 'system') this.camera.position.set(e * 0.55, e * 0.9, e * 2.1);
    if (name === 'top') this.camera.position.set(0.001, e * 2.6, 0);
    if (name === 'sun') {
      // Look along the sunlight, from just outside the planet on the Sun's side.
      const p = this.sunLight.position.clone().normalize().multiplyScalar(6);
      this.camera.position.copy(p);
    }
    if (name === 'close') this.camera.position.set(2.2, 1.2, 3.2);
    c.update();
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render() {
    if (!this.sys) return;
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    const w = this.container.clientWidth, h = this.container.clientHeight;
    const place = (el, pos) => {
      const v = pos.clone().project(this.camera);
      const vis = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
      el.style.display = vis ? '' : 'none';
      if (vis) el.style.transform = `translate(${((v.x + 1) / 2) * w + 8}px, ${((1 - v.y) / 2) * h - 8}px)`;
    };
    this.moons.forEach((m) => place(m.label, m.mesh.position));
    place(this.planetLabel, new THREE.Vector3(0, 1.1, 0));
    place(this.sunLabel, this.sun.position);
  }
}
