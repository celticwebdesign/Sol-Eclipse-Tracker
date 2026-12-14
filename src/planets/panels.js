// 2D views of a planet system:
//  - 'sun':   looking along the sunlight. A moon in front of the disc casts its shadow on the planet;
//             a moon behind the disc is in the planet's shadow.
//  - 'earth': what a telescope on Earth sees (moons, shadow spots on the disc, the night-side edge).
import { setupCanvas } from '../panels.js';
import { COLORS } from '../overview.js';
import { vec } from '../model.js';
import { lightFrame, moonStatus, shadowSpot, bodyAxes, fromBody } from './engine.js';

const { sub, scale, dot, cross, norm } = vec;

export class PlanetPanel {
  constructor(canvas, caption, kind) {
    this.canvas = canvas;
    this.caption = caption;
    this.kind = kind;
    this.zoom = 1;
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom = Math.min(60, Math.max(0.02, this.zoom * Math.exp(-e.deltaY * 0.0015)));
    }, { passive: false });
    canvas.addEventListener('dblclick', () => { this.zoom = 1; });
  }

  /** Frame (right, up, toward-viewer) for this panel. */
  frame(st, f) {
    if (this.kind === 'sun') return { right: f.right, up: f.up, toward: scale(f.d, -1) };
    const toward = norm(st.earth); // from planet toward Earth
    let up = sub(st.north, scale(toward, dot(st.north, toward)));
    up = norm(up);
    // Seen from Earth, looking back along -toward: right = up × toward.
    const right = cross(up, toward);
    return { right, up, toward };
  }

  draw(sys, st, defaultHalfR, tracks = []) {
    const c = setupCanvas(this.canvas);
    if (!c) return;
    const { g, w, h } = c;
    if (w < 20 || h < 20) return;
    g.clearRect(0, 0, w, h);
    const f = lightFrame(sys, st);
    const fr = this.frame(st, f);
    const R = sys.radiusKm;
    const half = defaultHalfR * R / this.zoom;
    const px = Math.min(w, h) / 2 / half;
    const cx = w / 2, cy = h / 2;
    const P = (p) => ({ x: cx + dot(p, fr.right) * px, y: cy - dot(p, fr.up) * px, z: dot(p, fr.toward) });
    const status = moonStatus(sys, st, f);

    // Planet disc: oblate ellipse seen at this angle.
    const sinB = dot(st.north, fr.toward);
    const e2 = 1 - (sys.polarRadiusKm / R) ** 2;
    const bEff = R * Math.sqrt(1 - e2 * (1 - sinB * sinB));
    const tilt = 0; // pole is "up" in both frames
    const behindFirst = st.moons.map((m, i) => ({ m, i, p: P(m.pos) })).sort((a, b) => a.p.z - b.p.z);

    const drawMoon = ({ m, i, p }) => {
      const s = status[i];
      const r = Math.max(2.5, m.radiusKm * px);
      // Hidden behind the planet?
      const occulted = p.z < 0 && ((p.x - cx) / (R * px)) ** 2 + ((p.y - cy) / (bEff * px)) ** 2 < 1;
      const inShadow = s.eclipse === 'total' || s.eclipse === 'partial';
      g.beginPath();
      g.arc(p.x, p.y, r, 0, Math.PI * 2);
      if (occulted) { g.setLineDash([3, 3]); g.strokeStyle = 'rgba(255,255,255,0.45)'; g.stroke(); g.setLineDash([]); }
      else if (inShadow) { g.fillStyle = '#1a2233'; g.fill(); g.strokeStyle = COLORS.lunar; g.lineWidth = 1.5; g.stroke(); }
      else { g.fillStyle = m.color; g.fill(); }
      g.fillStyle = inShadow ? COLORS.lunar : s.transit ? COLORS.solar : 'rgba(220,226,240,0.85)';
      g.font = '11px system-ui, sans-serif';
      g.fillText(m.name, p.x + r + 3, p.y - r - 2);
    };

    // Moons behind the planet first.
    behindFirst.filter((o) => o.p.z < 0).forEach(drawMoon);

    // Planet: lit hemisphere toward the Sun.
    g.save();
    g.beginPath();
    g.ellipse(cx, cy, R * px, bEff * px, tilt, 0, Math.PI * 2);
    const sunDir = norm(st.sun);
    const lx = dot(sunDir, fr.right), ly = dot(sunDir, fr.up);
    const grad = g.createRadialGradient(cx + lx * R * px * 0.5, cy - ly * bEff * px * 0.5, R * px * 0.1, cx, cy, R * px * 1.05);
    grad.addColorStop(0, sys.colors.light);
    grad.addColorStop(0.7, sys.colors.base);
    grad.addColorStop(1, sys.colors.band);
    g.fillStyle = grad;
    g.fill();
    g.clip();
    // Bands for the gas giants.
    if (sys.id === 'jupiter' || sys.id === 'saturn') {
      g.globalAlpha = 0.25;
      g.fillStyle = sys.colors.band;
      for (let k = -4; k <= 4; k += 2) g.fillRect(cx - R * px, cy - (k * 0.18 + 0.06) * bEff * px, 2 * R * px, 0.1 * bEff * px);
      g.globalAlpha = 1;
    }
    // Night side (Earth view only; from the Sun the whole disc is lit).
    if (this.kind === 'earth') {
      const phaseCos = dot(sunDir, fr.toward);
      const away = lx >= 0 ? -1 : 1;
      const tw = R * px * phaseCos;
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.beginPath();
      for (let k = 0; k <= 32; k++) { const t = -Math.PI / 2 + (k / 32) * Math.PI; g.lineTo(cx + away * R * px * Math.cos(t), cy + bEff * px * Math.sin(t)); }
      for (let k = 32; k >= 0; k--) { const t = -Math.PI / 2 + (k / 32) * Math.PI; g.lineTo(cx + away * tw * Math.cos(t), cy + bEff * px * Math.sin(t)); }
      g.fill();
    }
    // Shadow spots on the planet.
    st.moons.forEach((m, i) => {
      if (!status[i].transit) return;
      const hit = shadowSpot(sys, st, m.pos, f);
      if (!hit) return;
      const p = P(hit.point);
      if (p.z < 0) return; // on the far side from this viewpoint
      g.fillStyle = 'rgba(0,0,0,0.55)';
      g.beginPath(); g.arc(p.x, p.y, Math.max(2, hit.penumbraKm * px), 0, Math.PI * 2); g.fill();
      g.fillStyle = '#000';
      g.beginPath(); g.arc(p.x, p.y, Math.max(1.5, Math.abs(hit.umbraKm) * px), 0, Math.PI * 2); g.fill();
    });
    // Shadow tracks: where each moon's shadow crosses (crossed / will cross) the planet, turning with it.
    if (tracks.length) {
      const ax = bodyAxes(sys, st.date);
      for (const tr of tracks) {
        g.strokeStyle = tr.active ? '#ff3b1f' : 'rgba(255,138,61,0.7)';
        g.lineWidth = tr.active ? 2 : 1.2;
        g.beginPath();
        let pen = false;
        for (const bp of tr.pts) {
          const q = P(fromBody(bp, ax));
          if (q.z < 0) { pen = false; continue; }
          if (pen) g.lineTo(q.x, q.y); else { g.moveTo(q.x, q.y); pen = true; }
        }
        g.stroke();
      }
    }
    g.restore();
    if (sys.rings && this.kind === 'earth') {
      g.strokeStyle = 'rgba(230,214,180,0.6)';
      g.lineWidth = Math.max(1, 0.3 * (sys.rings.outerKm - sys.rings.innerKm) * px * Math.abs(sinB));
      g.beginPath();
      g.ellipse(cx, cy, 1.85 * R * px, 1.85 * R * px * Math.abs(sinB) + 0.5, 0, 0, Math.PI * 2);
      g.stroke();
    }

    behindFirst.filter((o) => o.p.z >= 0).forEach(drawMoon);

    // Scale bar.
    const nice = [1e3, 2e3, 5e3, 1e4, 2e4, 5e4, 1e5, 2e5, 5e5, 1e6, 2e6];
    const bar = nice.find((v) => v * px > w * 0.18) || nice[nice.length - 1];
    g.strokeStyle = 'rgba(220,226,240,0.7)';
    g.fillStyle = 'rgba(220,226,240,0.8)';
    g.lineWidth = 1;
    g.beginPath(); g.moveTo(w - 12 - bar * px, h - 14); g.lineTo(w - 12, h - 14); g.stroke();
    g.font = '11px system-ui, sans-serif';
    g.textAlign = 'right';
    g.fillText(`${bar.toLocaleString('en-GB')} km`, w - 12, h - 20);
    g.textAlign = 'left';
    g.fillText('N ↑', 8, 16);
    if (this.kind === 'sun') { g.fillStyle = '#ffcf66'; g.fillText('Sunlight is coming straight at you', 8, h - 10); }
    return status;
  }
}
