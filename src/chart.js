// "Near-miss" chart: how close each shadow comes to the other body, hour by hour.
import { EARTH_RADIUS_KM, MOON_RADIUS_KM } from './model.js';
import { sampleHour, hourIndex, HOUR } from './samples.js';
import { COLORS } from './overview.js';
import { setupCanvas } from './panels.js';

const DAY = 86400e3;
const Y_MAX_KM = 45000;

/**
 * Plotted value: distance from the shadow's outer edge (penumbra) to the target's limb, in km.
 * Below zero = the shadow is touching the body = eclipse.
 */
const gapSolar = (s) => s.miss - EARTH_RADIUS_KM - s.rP;
const gapLunar = (s) => s.miss - MOON_RADIUS_KM - s.rP;

export class MissChart {
  constructor(canvas, onSeek) {
    this.canvas = canvas;
    this.spanDays = 60;
    this.mode = 'both';
    this.onSeek = onSeek;
    this.lastLayout = null;
    canvas.addEventListener('click', (e) => {
      if (!this.lastLayout) return;
      const { left, plotW, t0, span } = this.lastLayout;
      const x = e.offsetX - left;
      if (x < 0 || x > plotW) return;
      onSeek(t0 + (x / plotW) * span);
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.spanDays = Math.min(400, Math.max(4, this.spanDays * Math.exp(e.deltaY * 0.0015)));
    }, { passive: false });
  }

  draw(state, eclipses) {
    const { g, w, h } = setupCanvas(this.canvas);
    const left = 58, right = 10, top = 10, bottom = 22;
    const plotW = w - left - right;
    const plotH = h - top - bottom;
    const now = state.date.getTime();
    const span = this.spanDays * DAY;
    const t0 = now - span / 2;
    this.lastLayout = { left, plotW, t0, span };
    const X = (t) => left + ((t - t0) / span) * plotW;
    // y: gap from -12,000 km (deep in shadow) to Y_MAX_KM.
    const yMin = -12000;
    const Y = (km) => top + plotH * (1 - (Math.min(Y_MAX_KM, km) - yMin) / (Y_MAX_KM - yMin));

    g.fillStyle = '#070a12';
    g.fillRect(0, 0, w, h);

    // "Contact" zone.
    g.fillStyle = 'rgba(255,80,80,0.10)';
    g.fillRect(left, Y(0), plotW, Y(yMin) - Y(0));
    g.strokeStyle = 'rgba(255,110,110,0.7)';
    g.beginPath(); g.moveTo(left, Y(0)); g.lineTo(left + plotW, Y(0)); g.stroke();
    g.fillStyle = 'rgba(255,140,140,0.85)';
    g.font = '10px system-ui, sans-serif';
    g.fillText('shadow touches → eclipse', left + 6, Y(0) + 12);

    // Y grid.
    g.textAlign = 'right';
    for (let km = 0; km <= Y_MAX_KM; km += 10000) {
      g.strokeStyle = 'rgba(140,160,200,0.12)';
      g.beginPath(); g.moveTo(left, Y(km)); g.lineTo(left + plotW, Y(km)); g.stroke();
      g.fillStyle = 'rgba(170,185,215,0.7)';
      g.fillText(km === 0 ? '0' : `${km / 1000}k km`, left - 6, Y(km) + 3);
    }
    g.textAlign = 'left';

    // X grid: day ticks or month ticks depending on span.
    const tickDays = this.spanDays > 150 ? 30 : this.spanDays > 50 ? 7 : this.spanDays > 14 ? 2 : 1;
    const first = Math.ceil(t0 / DAY) * DAY;
    g.fillStyle = 'rgba(170,185,215,0.7)';
    for (let t = first; t < t0 + span; t += DAY) {
      const d = new Date(t);
      const isMonth = d.getUTCDate() === 1;
      const dayNum = Math.floor(t / DAY);
      if (!(isMonth || (tickDays < 30 && dayNum % tickDays === 0))) continue;
      g.strokeStyle = isMonth ? 'rgba(140,160,200,0.25)' : 'rgba(140,160,200,0.08)';
      g.beginPath(); g.moveTo(X(t), top); g.lineTo(X(t), top + plotH); g.stroke();
      if (isMonth || tickDays <= 2) {
        const label = isMonth ? d.toLocaleString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : String(d.getUTCDate());
        g.fillText(label, X(t) + 2, h - 6);
      }
    }

    // Series. Sample spacing adapts to the span (never finer than 1 h).
    const stepH = Math.max(1, Math.round((this.spanDays * 24) / plotW));
    const hStart = hourIndex(t0);
    const hEnd = hourIndex(t0 + span) + 1;
    const series = [['solar', gapSolar, COLORS.solar], ['lunar', gapLunar, COLORS.lunar]].filter(([k]) => this.mode === 'both' || this.mode === k);
    for (const [kind, gap, color] of series) {
      g.strokeStyle = color;
      g.lineWidth = 1.6;
      g.beginPath();
      let pen = false;
      for (let hh = Math.floor(hStart / stepH) * stepH; hh <= hEnd; hh += stepH) {
        const s = sampleHour(hh);
        if (!s || !s[kind].facing) { pen = false; continue; }
        const x = X(hh * HOUR), y = Y(gap(s[kind]));
        if (!pen) { g.moveTo(x, y); pen = true; } else g.lineTo(x, y);
      }
      g.stroke();
    }
    g.lineWidth = 1;

    // Eclipse markers.
    for (const e of eclipses) {
      const t = e.peak.getTime();
      if (t < t0 || t > t0 + span) continue;
      g.fillStyle = e.type === 'solar' ? COLORS.solar : COLORS.lunar;
      g.beginPath();
      g.moveTo(X(t), top + plotH - 2); g.lineTo(X(t) - 5, top + plotH - 11); g.lineTo(X(t) + 5, top + plotH - 11);
      g.fill();
    }

    // Now cursor.
    g.strokeStyle = '#ffffff';
    g.globalAlpha = 0.8;
    g.beginPath(); g.moveTo(X(now), top); g.lineTo(X(now), top + plotH); g.stroke();
    g.globalAlpha = 1;

    // Current values.
    const nowGap = (kind, fn) => (state[kind].facing ? fn(state[kind]) : null);
    const sg = this.mode === 'lunar' ? null : nowGap('solar', gapSolar);
    const lg = this.mode === 'solar' ? null : nowGap('lunar', gapLunar);
    for (const [val, color] of [[sg, COLORS.solar], [lg, COLORS.lunar]]) {
      if (val === null || val > Y_MAX_KM) continue;
      g.fillStyle = color;
      g.beginPath(); g.arc(X(now), Y(val), 3.5, 0, Math.PI * 2); g.fill();
    }
  }
}
