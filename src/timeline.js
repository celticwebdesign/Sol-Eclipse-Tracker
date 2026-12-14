import { yearOf, fromCalendar, eraYear } from './dates.js';
// Timeline strip of eclipses. Click or drag to scrub; scroll to zoom.
import { COLORS } from './overview.js';
import { setupCanvas } from './panels.js';

const YEAR = 365.2425 * 86400e3;

export class Timeline {
  constructor(canvas, onSeek) {
    this.canvas = canvas;
    this.onSeek = onSeek;
    this.spanYears = 12;
    this.mode = 'both';
    this.start = null; // window start (ms); re-centred when the time leaves the window
    this.dragging = false;
    const seek = (e) => {
      const w = canvas.clientWidth;
      onSeek(this.start + (e.offsetX / w) * this.spanYears * YEAR);
    };
    canvas.addEventListener('pointerdown', (e) => { this.dragging = true; canvas.setPointerCapture(e.pointerId); seek(e); });
    canvas.addEventListener('pointermove', (e) => { if (this.dragging) seek(e); });
    canvas.addEventListener('pointerup', () => { this.dragging = false; });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const w = canvas.clientWidth;
      const at = this.start + (e.offsetX / w) * this.spanYears * YEAR;
      const next = Math.min(100, Math.max(0.25, this.spanYears * Math.exp(e.deltaY * 0.0015)));
      this.start = at - (e.offsetX / w) * next * YEAR;
      this.spanYears = next;
    }, { passive: false });
  }

  draw(now, eclipses) {
    const { g, w, h } = setupCanvas(this.canvas);
    const span = this.spanYears * YEAR;
    if (this.start === null || (!this.dragging && (now < this.start || now > this.start + span))) {
      this.start = now - span * 0.25;
    }
    const X = (t) => ((t - this.start) / span) * w;
    g.fillStyle = '#070a12';
    g.fillRect(0, 0, w, h);

    // Year ticks.
    g.font = '10px system-ui, sans-serif';
    // Calendar of the page (Julian before 1582), so BC years label correctly.
    const y0 = yearOf(this.start);
    const y1 = yearOf(this.start + span);
    const every = this.spanYears > 40 ? 10 : this.spanYears > 15 ? 5 : this.spanYears > 4 ? 1 : 0;
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    for (let y = y0; y <= y1 + 1; y++) {
      for (let m = 0; m < 12; m++) {
        if (m && every) continue;
        if (every && y % every) continue;
        const t = fromCalendar(y, m + 1, 1);
        const x = X(t);
        if (x < 0 || x > w) continue;
        g.strokeStyle = m ? 'rgba(140,160,200,0.12)' : 'rgba(140,160,200,0.35)';
        g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
        g.fillStyle = 'rgba(170,185,215,0.75)';
        g.fillText(m ? MON[m] : eraYear(y), x + 3, h - 5);
      }
    }

    // Eclipse marks: solar on the top row, lunar on the bottom row; height by kind.
    const kindH = { total: 1, annular: 0.85, partial: 0.6, penumbral: 0.35 };
    // Both: solar row above the line, lunar below. Single type: one full-height row.
    const single = this.mode !== 'both';
    const rowH = single ? h - 20 : (h - 18) / 2;
    for (const e of eclipses) {
      const x = X(e.peak.getTime());
      if (x < -2 || x > w + 2) continue;
      const solar = e.type === 'solar';
      const len = rowH * kindH[e.kind];
      const yTop = single || solar ? 2 + (rowH - len) : 2 + rowH;
      g.fillStyle = solar ? COLORS.solar : COLORS.lunar;
      g.globalAlpha = e.kind === 'total' ? 1 : 0.75;
      g.fillRect(x - 1, yTop, 2.4, len);
    }
    g.globalAlpha = 1;
    g.strokeStyle = 'rgba(140,160,200,0.25)';
    g.beginPath(); g.moveTo(0, 2 + rowH); g.lineTo(w, 2 + rowH); g.stroke();
    if (single) {
      g.fillStyle = 'rgba(170,185,215,0.6)';
      g.textAlign = 'right';
      g.fillText('Taller = deeper (total > annular > partial > penumbral)', w - 6, 12);
      g.textAlign = 'left';
    }

    // Now cursor.
    const nx = X(now);
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(nx, 0); g.lineTo(nx, h); g.stroke();
    g.lineWidth = 1;
  }
}
