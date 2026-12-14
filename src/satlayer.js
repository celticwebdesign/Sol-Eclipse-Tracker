// Earth satellites (live CelesTrak elements via /api/tle, SGP4) and space telescopes
// (JPL Horizons tables) in the 3D view, coloured by whether they are in Earth's shadow.
import * as THREE from 'three';
import { fetchGroup, makeSats, satPosition, shadowStatus, nextShadowCrossings, FEATURED, elementAgeDays } from './satellites.js';
import { loadTelescopes, telescopePosition, telescopeNames } from './telescopes.js';
import { ringTexture } from './overview.js';
import { earthAxes } from './model.js';
import * as Astronomy from 'astronomy-engine';

const U = 1 / 1000;
const toScene = (p) => new THREE.Vector3(p.x * U, p.z * U, -p.y * U);
const EQJ_TO_ECL = Astronomy.Rotation_EQJ_ECL();
const STATUS_COLOR = { sunlit: new THREE.Color('#f4f1e0'), penumbra: new THREE.Color('#ffb04d'), umbra: new THREE.Color('#4f6dff') };
const DEFAULT_GROUPS = ['stations', 'science', 'gps-ops', 'geo'];
export const VALID_DAYS = 10; // satellite elements are only meaningful within days of their epoch

function makeLabel(layer, text, cls) {
  const el = document.createElement('div');
  el.className = `label ${cls}`;
  el.textContent = text;
  layer.appendChild(el);
  return el;
}

export class SatLayer {
  constructor(world, labelLayer) {
    this.world = world;
    this.labelLayer = labelLayer;
    this.group = new THREE.Group();
    world.add(this.group);
    this.sats = [];
    this.byNorad = new Map();
    this.points = null;
    this.rr = 0;
    this.showSats = true;
    this.showTelescopes = true;
    this.allActive = false;
    this.status = 'loading satellites…';
    this.featured = [];
    this.telescopes = null;
    this.telMarks = [];
    this.loadGroups(DEFAULT_GROUPS);
    loadTelescopes(`${import.meta.env.BASE_URL}data/telescopes.json`).then((d) => { this.telescopes = d; this.buildTelescopes(); }).catch((e) => console.error(e));
  }

  async loadGroups(groups) {
    try {
      const lists = await Promise.all(groups.map((g) => fetchGroup(g).catch(() => [])));
      const seen = new Set(this.sats.map((s) => s.norad));
      for (const s of makeSats(lists.flat())) {
        if (seen.has(s.norad)) continue;
        seen.add(s.norad);
        this.sats.push(s);
        this.byNorad.set(s.norad, s);
      }
      this.buildPoints();
      this.status = this.sats.length ? '' : 'satellite data unavailable';
    } catch (e) {
      console.error(e);
      this.status = 'satellite data unavailable';
    }
  }

  setAllActive(on) {
    this.allActive = on;
    if (on) { this.status = 'loading every active satellite (a few MB)…'; this.loadGroups(['active']); }
  }

  buildPoints() {
    if (this.points) { this.group.remove(this.points); this.points.geometry.dispose(); }
    const n = this.sats.length;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({ size: 3, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false }));
    this.points.renderOrder = 4;
    this.points.frustumCulled = false;
    this.group.add(this.points);
    for (const f of this.featured) f.label.remove();
    const ring = ringTexture();
    this.featured = FEATURED.map((f) => {
      const sat = this.byNorad.get(f.norad);
      if (!sat) return null;
      const mark = new THREE.Sprite(new THREE.SpriteMaterial({ map: ring, color: '#ffffff', sizeAttenuation: false, depthTest: false, transparent: true, opacity: 0.8 }));
      mark.scale.set(0.022, 0.022, 1);
      mark.renderOrder = 6;
      this.group.add(mark);
      return { ...f, sat, mark, label: makeLabel(this.labelLayer, f.name.replace(/ \(.*\)/, ''), 'label-sat'), crossings: [], crossAt: 0 };
    }).filter(Boolean);
  }

  buildTelescopes() {
    const ring = ringTexture();
    this.telMarks = telescopeNames(this.telescopes).map((name) => {
      const mark = new THREE.Sprite(new THREE.SpriteMaterial({ map: ring, color: '#c08bff', sizeAttenuation: false, depthTest: false, transparent: true, opacity: 0.9 }));
      mark.scale.set(0.03, 0.03, 1);
      mark.renderOrder = 6;
      this.group.add(mark);
      return { name, mark, label: makeLabel(this.labelLayer, name, 'label-tel'), pos: null, status: null };
    });
  }

  /** Is the sim time close enough to the element sets for satellites to mean anything? */
  inRange(ms) {
    const s = this.sats[0];
    return !!s && Math.abs(elementAgeDays(s, new Date(ms))) < VALID_DAYS;
  }

  update(state) {
    const ms = state.date.getTime();
    const satsOn = this.showSats && this.inRange(ms);
    if (this.points) this.points.visible = satsOn;
    for (const f of this.featured) { f.mark.visible = satsOn; f.label.style.visibility = satsOn ? '' : 'hidden'; }
    if (satsOn && this.points) {
      const axes = earthAxes(state.date);
      const pos = this.points.geometry.attributes.position, col = this.points.geometry.attributes.color;
      // Big lists are updated a slice per frame; small lists every frame.
      const n = this.sats.length, per = n > 2500 ? 2500 : n;
      for (let k = 0; k < per; k++) {
        const i = (this.rr + k) % n;
        const p = satPosition(this.sats[i], state.date, axes);
        if (!p) { pos.setXYZ(i, 0, 0, 0); continue; }
        const v = toScene(p);
        pos.setXYZ(i, v.x, v.y, v.z);
        const c = STATUS_COLOR[shadowStatus(p, state.sun)];
        col.setXYZ(i, c.r, c.g, c.b);
      }
      this.rr = (this.rr + per) % Math.max(1, n);
      pos.needsUpdate = col.needsUpdate = true;
      for (const f of this.featured) {
        const p = satPosition(f.sat, state.date, axes);
        if (!p) continue;
        f.pos = toScene(p);
        f.status = shadowStatus(p, state.sun);
        f.altitudeKm = p.altitudeKm;
        f.mark.position.copy(f.pos);
        f.mark.material.color.copy(STATUS_COLOR[f.status]);
        // Next shadow entry/exit: refresh now and then (it scans a day of orbit).
        if (Math.abs(ms - f.crossAt) > 20 * 60e3 || (f.crossings[0] && f.crossings[0].time < state.date)) {
          f.crossAt = ms;
          f.crossings = nextShadowCrossings(f.sat, state.date, 26);
        }
      }
    }
    const telOn = this.showTelescopes && this.telescopes;
    for (const t of this.telMarks) {
      const q = telOn ? telescopePosition(this.telescopes, t.name, state.date) : null;
      t.mark.visible = !!q;
      t.label.style.visibility = q ? '' : 'hidden';
      if (!q) { t.pos = null; continue; }
      const e = Astronomy.RotateVector(EQJ_TO_ECL, new Astronomy.Vector(q.x, q.y, q.z, Astronomy.MakeTime(state.date)));
      const p = { x: e.x, y: e.y, z: e.z };
      t.pos = toScene(p);
      t.distKm = Math.hypot(p.x, p.y, p.z);
      t.status = shadowStatus(p, state.sun);
      t.mark.position.copy(t.pos);
    }
  }

  placeLabels(place) {
    for (const f of this.featured) if (f.pos && f.mark.visible) place(f.label, f.pos);
    for (const t of this.telMarks) if (t.pos) place(t.label, t.pos);
  }

  /** Rows for the info card. */
  rows(ms) {
    const out = [];
    const rel = (t) => { const m = Math.round((t - ms) / 60e3); return m < 90 ? `${m} min` : `${(m / 60).toFixed(1)} h`; };
    if (this.showSats && this.inRange(ms)) {
      for (const f of this.featured) {
        if (!f.status) continue;
        const next = f.crossings.find((c) => c.zone === 'umbra');
        const what = f.status === 'umbra' ? "in Earth's shadow" : f.status === 'penumbra' ? 'at the shadow edge' : 'in sunlight';
        const nxt = next ? `${next.kind === 'enter' ? 'enters' : 'leaves'} the shadow in ${rel(next.time)}` : 'no shadow in the next day';
        out.push({ name: f.name, status: f.status, text: `${what} · ${Math.round(f.altitudeKm).toLocaleString('en-GB')} km up · ${nxt}`, note: f.note });
      }
    }
    for (const t of this.telMarks) {
      if (!t.pos) continue;
      const what = t.status === 'umbra' ? "in Earth's shadow" : t.status === 'penumbra' ? "in Earth's penumbra" : 'in sunlight';
      out.push({ name: t.name, status: t.status, text: `${what} · ${Math.round(t.distKm / 1000).toLocaleString('en-GB')},000 km from Earth`, tel: true });
    }
    return out;
  }
}
