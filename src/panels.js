// True-scale shadow cross-sections, looking along each shadow's axis (ecliptic north up).
import { EARTH_RADIUS_KM, MOON_RADIUS_KM, vec, latLonOf } from './model.js';
import { drawGlobe } from './world.js';
import { sampleHour, hourIndex, HOUR } from './samples.js';
import { COLORS } from './overview.js';

const fmtKm = (km) => `${Math.round(km).toLocaleString('en-GB')} km`;

function setupCanvas(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, w, h };
}

export class ShadowPanel {
  /** kind: 'solar' (Moon's shadow at Earth) or 'lunar' (Earth's shadow at the Moon). */
  constructor(canvas, captionEl, kind) {
    this.canvas = canvas;
    this.caption = captionEl;
    this.kind = kind;
    this.halfWidthKm = 18000;
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.halfWidthKm = Math.min(400000, Math.max(5000, this.halfWidthKm * Math.exp(e.deltaY * 0.0015)));
    }, { passive: false });
  }

  draw(state) {
    if (this.canvas.clientWidth < 20 || this.canvas.clientHeight < 20) return; // hidden (other tab)
    const { g, w, h } = setupCanvas(this.canvas);
    const cx = w / 2;
    const cy = h / 2;
    const k = (Math.min(w, h) / 2 - 8) / this.halfWidthKm; // px per km
    const X = (right) => cx + right * k;
    const Y = (up) => cy - up * k;
    const geo = state[this.kind];
    const color = COLORS[this.kind];

    g.clearRect(0, 0, w, h);
    g.fillStyle = '#05070d';
    g.fillRect(0, 0, w, h);
    this.drawScale(g, w, h, k);

    // Ecliptic plane guide (horizontal line) — the "up" axis is ecliptic north.
    g.strokeStyle = 'rgba(120,150,200,0.25)';
    g.setLineDash([4, 5]);
    g.beginPath(); g.moveTo(0, cy); g.lineTo(w, cy); g.stroke();
    g.setLineDash([]);
    g.fillStyle = 'rgba(150,170,210,0.55)';
    g.font = '10px system-ui, sans-serif';
    g.fillText('N ↑', 6, 14);

    // Hourly trail (±12 h).
    const h0 = hourIndex(state.date.getTime());
    const trail = [];
    for (let i = -12; i <= 12; i++) {
      const s = sampleHour(h0 + i);
      if (s) trail.push({ i, s: s[this.kind] });
    }

    if (this.kind === 'solar') this.drawSolar(g, w, h, X, Y, k, geo, color, trail, state);
    else this.drawLunar(g, w, h, X, Y, k, geo, color, trail);
  }

  drawScale(g, w, h, k) {
    // Scale bar with a "nice" length.
    const target = this.halfWidthKm / 2.5;
    const pow = 10 ** Math.floor(Math.log10(target));
    const nice = [1, 2, 5, 10].map((m) => m * pow).find((v) => v >= target) || target;
    const px = nice * k;
    g.strokeStyle = 'rgba(200,210,230,0.6)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(w - 10 - px, h - 12); g.lineTo(w - 10, h - 12);
    g.moveTo(w - 10 - px, h - 16); g.lineTo(w - 10 - px, h - 8);
    g.moveTo(w - 10, h - 16); g.lineTo(w - 10, h - 8);
    g.stroke();
    g.fillStyle = 'rgba(200,210,230,0.75)';
    g.font = '10px system-ui, sans-serif';
    g.textAlign = 'right';
    g.fillText(fmtKm(nice), w - 10, h - 20);
    g.textAlign = 'left';
  }

  edgeArrow(g, w, h, X, Y, right, up, text, color) {
    // Arrow at the panel edge pointing toward an off-screen point.
    const cx = w / 2, cy = h / 2;
    const dx = X(right) - cx, dy = Y(up) - cy;
    const t = Math.min((w / 2 - 22) / Math.abs(dx || 1e-9), (h / 2 - 22) / Math.abs(dy || 1e-9));
    const ax = cx + dx * t, ay = cy + dy * t;
    const ang = Math.atan2(dy, dx);
    g.save();
    g.translate(ax, ay);
    g.rotate(ang);
    g.fillStyle = color;
    g.beginPath(); g.moveTo(10, 0); g.lineTo(-6, -7); g.lineTo(-6, 7); g.closePath(); g.fill();
    g.restore();
    g.fillStyle = color;
    g.font = '11px system-ui, sans-serif';
    g.textAlign = ax > cx ? 'right' : 'left';
    g.fillText(text, ax + (ax > cx ? -14 : 14), ay + (ay > cy ? -10 : 18));
    g.textAlign = 'left';
  }

  drawTrail(g, X, Y, trail, pick, color) {
    g.strokeStyle = color;
    g.globalAlpha = 0.55;
    g.setLineDash([2, 4]);
    g.beginPath();
    let started = false;
    for (const { s } of trail) {
      if (!s.facing) { started = false; continue; }
      const [r, u] = pick(s);
      if (!started) { g.moveTo(X(r), Y(u)); started = true; } else g.lineTo(X(r), Y(u));
    }
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = color;
    for (const { i, s } of trail) {
      if (!s.facing || i % 3) continue;
      const [r, u] = pick(s);
      g.beginPath(); g.arc(X(r), Y(u), i === 0 ? 0 : 1.6, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
  }

  drawSolar(g, w, h, X, Y, k, geo, color, trail, state) {
    // Centred on Earth, seen from the Sun: the whole visible disc is the daytime side.
    // The shadow axis is at -(right, up) from Earth.
    const ax = state.earthAxes;
    const toSun = vec.scale(geo.d, -1);
    const centre = latLonOf(toSun, ax);
    const ref = vec.norm(vec.add(toSun, vec.scale(geo.upVec, 0.5)));
    const refLL = latLonOf(ref, ax);
    const refXY = [X(vec.dot(ref, geo.rightVec) * EARTH_RADIUS_KM), Y(vec.dot(ref, geo.upVec) * EARTH_RADIUS_KM)];
    drawGlobe(g, X(0), Y(0), EARTH_RADIUS_KM * k, centre, [refLL.lon, refLL.lat], refXY, this.eclipsePath);

    if (!geo.facing) {
      this.caption.innerHTML = `The Moon is on the <b>far side</b> of Earth from the Sun, so its shadow points away from us.`;
      this.caption.dataset.state = 'none';
      return;
    }
    this.drawTrail(g, X, Y, trail, (s) => [-s.right, -s.up], color);
    const ar = -geo.right, au = -geo.up;
    const onScreen = Math.abs(ar) < this.halfWidthKm * 1.6 && Math.abs(au) < this.halfWidthKm * 1.6;
    // Penumbra
    g.fillStyle = color + '66';
    g.strokeStyle = color;
    g.lineWidth = 1.5;
    g.beginPath(); g.arc(X(ar), Y(au), geo.rP * k, 0, Math.PI * 2); g.fill(); g.stroke();
    g.lineWidth = 1;
    // Umbra (or antumbra if negative), sized where it meets the surface when it does.
    const ru = Math.abs(geo.rUSurface ?? geo.rU) * k;
    g.fillStyle = (geo.rUSurface ?? geo.rU) > 0 ? '#1a0b05' : color + 'aa';
    g.beginPath(); g.arc(X(ar), Y(au), Math.max(ru, 1.5), 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = 1;
    g.beginPath(); g.arc(X(ar), Y(au), Math.max(ru, 1.5), 0, Math.PI * 2); g.stroke();

    if (!onScreen) this.edgeArrow(g, w, h, X, Y, ar, au, `shadow ${fmtKm(geo.miss)} from Earth's centre`, color);
    else {
      g.fillStyle = color;
      g.font = '10px system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillText((geo.rUSurface ?? geo.rU) > 0 ? 'umbra inside penumbra' : 'antumbra inside penumbra', X(ar), Y(au) - geo.rP * k - 5);
      g.textAlign = 'left';
    }

    const gap = geo.miss - EARTH_RADIUS_KM - geo.rP;
    const dir = au > 0 ? 'north' : 'south';
    if (geo.status === 'none') {
      this.caption.innerHTML = `Moon's shadow misses Earth by <b>${fmtKm(gap)}</b> (passing ${dir}).`;
    } else {
      const label = { partial: 'Partial solar eclipse', total: 'Total solar eclipse', annular: 'Annular solar eclipse' }[geo.status];
      let where = `Axis ${fmtKm(geo.miss)} from Earth's centre.`;
      if (geo.miss < EARTH_RADIUS_KM) {
        const hit = vec.add(state.moon, vec.scale(geo.d, geo.s - Math.sqrt(EARTH_RADIUS_KM ** 2 - geo.miss ** 2)));
        const ll = latLonOf(hit, ax);
        where = `Shadow centre over ${Math.abs(ll.lat).toFixed(1)}°${ll.lat >= 0 ? 'N' : 'S'}, ${Math.abs(ll.lon).toFixed(1)}°${ll.lon >= 0 ? 'E' : 'W'}.`;
      }
      this.caption.innerHTML = `<b>${label}</b>: the Moon's shadow is on Earth. ${where}`;
    }
    this.caption.dataset.state = geo.status;
  }

  drawLunar(g, w, h, X, Y, k, geo, color, trail) {
    // Centred on Earth's shadow axis.
    g.fillStyle = color + '30';
    g.strokeStyle = color;
    g.beginPath(); g.arc(X(0), Y(0), geo.rP * k, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#0c1630';
    g.beginPath(); g.arc(X(0), Y(0), Math.max(geo.rU, 0) * k, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = 'rgba(170,200,255,0.6)';
    g.font = '10px system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText('umbra', X(0), Y(0) + 3);
    g.fillText('penumbra', X(0), Y(0) - (geo.rU + (geo.rP - geo.rU) / 2) * k + 3);
    g.textAlign = 'left';

    if (!geo.facing) {
      this.caption.innerHTML = `The Moon is on the <b>Sun's side</b> of Earth, nowhere near Earth's shadow.`;
      this.caption.dataset.state = 'none';
      return;
    }
    this.drawTrail(g, X, Y, trail, (s) => [s.right, s.up], '#dddddd');
    const onScreen = Math.abs(geo.right) < this.halfWidthKm * 1.1 && Math.abs(geo.up) < this.halfWidthKm * 1.1;
    if (onScreen) {
      const inUmbra = geo.status === 'total' || geo.status === 'partial';
      g.fillStyle = geo.status === 'total' ? '#a8452e' : inUmbra ? '#b9a79a' : '#d8d5cf';
      g.beginPath(); g.arc(X(geo.right), Y(geo.up), MOON_RADIUS_KM * k, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#fff';
      g.stroke();
    } else {
      this.edgeArrow(g, w, h, X, Y, geo.right, geo.up, `Moon ${fmtKm(geo.miss)} from shadow axis`, '#dddddd');
    }
    const gap = geo.miss - MOON_RADIUS_KM - geo.rP;
    const dir = geo.up > 0 ? 'north' : 'south';
    if (geo.status === 'none') {
      this.caption.innerHTML = `Moon misses Earth's shadow by <b>${fmtKm(gap)}</b> (passing ${dir}).`;
    } else {
      const label = { penumbral: 'Penumbral lunar eclipse', partial: 'Partial lunar eclipse', total: 'Total lunar eclipse' }[geo.status];
      this.caption.innerHTML = `<b>${label}</b>: the Moon is in Earth's shadow.`;
    }
    this.caption.dataset.state = geo.status;
  }
}

export { setupCanvas, fmtKm, HOUR };
