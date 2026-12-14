// The sky seen from the middle of the Moon's near side, looking at Earth.
// In a lunar eclipse the Earth covers the Sun and its rim glows red: every sunrise and sunset
// on Earth at once. True angular sizes; ecliptic north is up.
import { setupCanvas } from './panels.js';
import { vec, EARTH_RADIUS_KM, SUN_RADIUS_KM } from './model.js';

const DEG = 180 / Math.PI;
const ATMOS_KM = 60; // glow thickness drawn around the limb (exaggerated a little to be seen)

export class MoonView {
  constructor(canvas, caption) {
    this.canvas = canvas;
    this.caption = caption;
    this.zoom = 1;
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom = Math.min(8, Math.max(0.25, this.zoom * Math.exp(-e.deltaY * 0.0015))); }, { passive: false });
  }

  /** Geometry from the Moon: Earth and Sun angular radii, separation and the Sun's offset (deg). */
  static geometry(state) {
    const toEarth = vec.scale(state.moon, -1);
    const toSun = vec.sub(state.sun, state.moon);
    const dE = vec.len(toEarth), dS = vec.len(toSun);
    const e = vec.norm(toEarth), s = vec.norm(toSun);
    const rE = Math.asin(EARTH_RADIUS_KM / dE) * DEG;
    const rS = Math.asin(SUN_RADIUS_KM / dS) * DEG;
    const sep = Math.acos(Math.max(-1, Math.min(1, vec.dot(e, s)))) * DEG;
    // Sky axes around the Earth direction: up = ecliptic north projected, right = up × e... (as seen).
    const north = { x: 0, y: 0, z: 1 };
    const up = vec.norm(vec.sub(north, vec.scale(e, vec.dot(north, e))));
    const right = vec.cross(e, up);
    const pa = Math.atan2(vec.dot(s, up), vec.dot(s, right)); // direction of the Sun on the sky
    // Earth's phase from the Moon: angle at Earth between the Sun and the Moon.
    const phase = Math.acos(Math.max(-1, Math.min(1, vec.dot(vec.norm(state.sun), vec.norm(state.moon))))) ;
    return { rE, rS, sep, pa, dx: sep * Math.cos(pa), dy: sep * Math.sin(pa), phase, dE };
  }

  draw(state) {
    const { g, w, h } = setupCanvas(this.canvas);
    if (w < 20) return;
    const G = MoonView.geometry(state);
    const near = G.sep < 8;
    const field = (near ? Math.max(3.2, G.sep * 2.6) : 4) / this.zoom;
    const px = w / field;
    const cx = w / 2, cy = h / 2;
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    const RE = G.rE * px, RS = G.rS * px;
    // How much of the Sun is hidden behind Earth (0..1), and how centred it is.
    const overlap = Math.max(0, Math.min(1, (G.rE + G.rS - G.sep) / (2 * G.rS)));
    const depth = Math.max(0, Math.min(1, (G.rE - G.sep) / G.rE)); // 1 = Sun dead behind Earth's centre
    // The Sun (behind Earth).
    if (near) {
      const sx = cx + G.dx * px, sy = cy - G.dy * px;
      const glow = g.createRadialGradient(sx, sy, RS, sx, sy, RS * 4);
      glow.addColorStop(0, 'rgba(255,250,230,0.5)');
      glow.addColorStop(1, 'rgba(255,250,230,0)');
      g.fillStyle = glow; g.beginPath(); g.arc(sx, sy, RS * 4, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fffbe8'; g.beginPath(); g.arc(sx, sy, RS, 0, Math.PI * 2); g.fill();
    }
    // Earth: night side dark, day side lit, terminator ellipse facing the Sun.
    g.save();
    g.translate(cx, cy);
    g.fillStyle = '#05070d';
    g.beginPath(); g.arc(0, 0, RE, 0, Math.PI * 2); g.fill();
    if (overlap < 1) {
      g.rotate(-G.pa);
      const k = Math.cos(G.phase); // +1: full Earth (new Moon), -1: dark Earth (full Moon)
      g.fillStyle = `rgba(120,170,235,${Math.max(0.15, 1 - overlap)})`;
      g.beginPath();
      g.arc(0, 0, RE, -Math.PI / 2, Math.PI / 2, false); // the half towards the Sun (+x)
      g.ellipse(0, 0, Math.abs(k) * RE, RE, 0, Math.PI / 2, -Math.PI / 2, k < 0);
      g.fill();
      g.rotate(G.pa);
    }
    // The red ring of sunsets: brightest on the Sun's side, all round when the Sun is centred.
    if (G.sep < G.rE + G.rS * 3) {
      const ring = (ATMOS_KM / EARTH_RADIUS_KM) * RE + 1.5;
      const strength = Math.min(1, (G.rE + G.rS * 3 - G.sep) / (G.rS * 3));
      const grad = g.createRadialGradient(0, 0, RE - 0.5, 0, 0, RE + ring * 2.2);
      grad.addColorStop(0, `rgba(255,90,40,${0.95 * strength})`);
      grad.addColorStop(0.35, `rgba(255,140,60,${0.6 * strength})`);
      grad.addColorStop(1, 'rgba(255,120,60,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(0, 0, RE + ring * 2.2, 0, Math.PI * 2); g.arc(0, 0, RE - 0.5, 0, Math.PI * 2, true); g.fill('evenodd');
      if (depth < 1 && overlap > 0) {
        // Extra glow where the Sun is about to appear (or has just gone).
        const ax = Math.cos(G.pa) * RE, ay = -Math.sin(G.pa) * RE;
        const spot = g.createRadialGradient(ax, ay, 0, ax, ay, RE * 0.6);
        spot.addColorStop(0, `rgba(255,170,90,${0.7 * (1 - depth)})`);
        spot.addColorStop(1, 'rgba(255,170,90,0)');
        g.fillStyle = spot; g.beginPath(); g.arc(ax, ay, RE * 0.6, 0, Math.PI * 2); g.fill();
      }
    }
    g.restore();
    g.fillStyle = 'rgba(230,236,250,0.85)';
    g.font = '11px system-ui, sans-serif';
    g.fillText(`Earth ${(G.rE * 2).toFixed(2)}° across (the Sun: ${(G.rS * 2).toFixed(2)}°)`, 8, 16);
    let text;
    if (overlap >= 1) text = depth > 0.3 ? 'Total eclipse of the Sun by the Earth: all of Earth\'s sunrises and sunsets ring it in red. This is why the Moon turns red.' : 'The Sun has just gone behind the Earth: a red rim of sunsets lights the Moon.';
    else if (overlap > 0) text = `The Earth is covering ${Math.round(overlap * 100)}% of the Sun's width: from here, a partial eclipse of the Sun.`;
    else if (near) text = `The Sun is ${G.sep.toFixed(1)}° from the Earth's edge${G.sep < G.rE + G.rS + 1.3 ? ': the Moon is in Earth\'s penumbra, a little dimmer' : ''}.`;
    else text = `The Sun is ${Math.round(G.sep)}° away from the Earth in this sky. Earth is ${Math.round((1 + Math.cos(G.phase)) * 50)}% lit, the opposite of the Moon's phase seen from Earth.`;
    this.caption.textContent = text;
  }
}
