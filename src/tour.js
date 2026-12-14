// Guided tour: a dozen short stops that set the time, tab and camera, and point at one part of the page.
// `api` is supplied by main.js: { setBody, setMode, seek, setSpeed, setPlaying, view, nextEvent }.

const STEPS = [
  {
    target: '#earth-page .overview', title: 'Two shadows, always',
    text: 'The Sun lights the Earth and Moon, so both always cast a long shadow into space: Earth\'s in blue, the Moon\'s in orange. An eclipse is simply one of them landing on the other.',
    go: (a) => { a.setBody('earth'); a.setMode('both'); a.seek(Date.parse('2027-07-20T00:00Z')); a.setSpeed(21600); a.setPlaying(true); a.view('system'); },
  },
  {
    target: '#earth-page .overview', title: 'Why not every month?',
    text: 'The Moon\'s orbit is tilted about 5° to ours. Seen side-on, the Moon usually passes above or below the shadows. Only when the tilt\'s crossing points (the nodes) line up with the Sun, twice a year, can the shadows land.',
    go: (a) => { a.setBody('earth'); a.setMode('both'); a.view('edge'); a.setSpeed(21600); a.setPlaying(true); },
  },
  {
    target: '.chart-card', title: 'Near misses',
    text: 'Every new and full Moon the shadow sweeps past. This chart is the gap between each shadow and the body it could hit. When a dip goes below the red line, there is an eclipse.',
    go: (a) => { a.setBody('earth'); a.setMode('both'); a.setSpeed(21600); a.setPlaying(true); },
  },
  {
    target: '#panel-solar', title: 'A total solar eclipse',
    text: '2 August 2027: the Moon\'s shadow crosses Spain, North Africa and Egypt, with over six minutes of totality near Luxor. This panel looks straight down the shadow at true scale; the red line on the globe is the path.',
    go: (a) => { a.setBody('earth'); a.seek(Date.parse('2027-08-02T08:40Z')); a.setSpeed(600); a.setPlaying(true); a.view('earth'); },
  },
  {
    target: '.map-card', title: 'Every path, decade by decade',
    text: 'The paths of all the total and annular eclipses around the date you\'re viewing. Hover one for its date, click it to watch. Switch to a century to see how they criss-cross the world.',
    go: (a) => { a.setBody('earth'); a.setMode('both'); a.seek(Date.parse('2027-08-02T09:30Z')); a.setSpeed(600); a.setPlaying(true); },
  },
  {
    target: '.loc-card', title: 'From where you are',
    text: 'Pick your place (your browser\'s location, typed in, or a click on the map) to see which eclipses you can actually see, with times, and the Sun and Moon in your own sky. It stays in your browser only.',
    go: (a) => { a.setBody('earth'); a.setMode('both'); a.seek(Date.parse('2027-08-02T09:30Z')); a.setSpeed(600); a.setPlaying(true); },
  },
  {
    target: '#panel-lunar', title: 'A total lunar eclipse',
    text: '7 September 2025: the Moon slides into Earth\'s shadow and turns copper-red. It is lit only by sunlight bent through Earth\'s atmosphere.',
    go: (a) => { a.setBody('earth'); a.seek(Date.parse('2025-09-07T17:20Z')); a.setSpeed(600); a.setPlaying(true); a.view('moon'); },
  },
  {
    target: '.moonview-card', title: 'The same moment, from the Moon',
    text: 'Standing on the Moon you\'d see the Earth cover the Sun, ringed in red by every sunrise and sunset on Earth at once. That ring is the light that reddens the Moon.',
    go: (a) => { a.setBody('earth'); a.setMode('both'); a.seek(Date.parse('2025-09-07T18:05Z')); a.setSpeed(60); a.setPlaying(true); },
  },
  {
    target: '.saros-card', title: 'Eclipse families',
    text: 'Every 18 years, 11 days and 8 hours the Sun, Moon and nodes line up almost exactly again, so eclipses come in families (Saros series) of 70 or so, each a third of the world further west.',
    go: (a) => { a.setBody('earth'); a.setMode('both'); a.seek(Date.parse('2025-09-07T18:11Z')); a.setSpeed(60); a.setPlaying(true); },
  },
  {
    target: '.famous-card', title: 'Eclipses in history',
    text: 'Eclipses dated battles and calendars and tested Einstein. Watch the ones on this list as they happened, back to 763 BC. The further back, the less certain the times: see the accuracy note.',
    go: (a) => { a.setBody('earth'); a.setMode('both'); a.seek(Date.parse('2025-09-07T18:11Z')); a.setSpeed(60); a.setPlaying(true); },
  },
  {
    target: '#planet-page .overview', title: 'Eclipses on other worlds',
    text: 'Jupiter\'s moons cast their shadows on its clouds almost every day, and plunge into its shadow on every orbit. The red line is a moon\'s shadow path across the planet.',
    go: (a) => { a.setBody('jupiter'); a.setSpeed(600); a.setPlaying(true); a.nextEvent(); },
  },
  {
    target: '#transit-page .overview', title: 'Transits: tiny eclipses',
    text: 'Mercury and Venus can pass in front of the Sun as small black dots. This is Mercury on 11 November 2019. The next Venus transit is in 2117.',
    go: (a) => { a.setBody('transits'); a.seek(Date.parse('2019-11-11T13:30Z')); a.setSpeed(600); a.setPlaying(true); },
  },
  {
    target: '.controls', title: 'Over to you',
    text: 'Play, pause and reverse time, change speed, jump to the next eclipse, or type any date from 2000 BC to AD 3000. "Copy link" shares exactly what you are looking at.',
    go: (a) => { a.setBody('earth'); a.setMode('both'); a.seek(Date.now()); a.setSpeed(1); a.setPlaying(true); a.view('system'); },
  },
];

export class Tour {
  constructor(api) {
    this.api = api;
    this.i = -1;
    const el = document.createElement('div');
    el.className = 'tour';
    el.hidden = true;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Guided tour');
    el.innerHTML = `<div class="tour-step"></div><h3></h3><p></p>
      <div class="tour-buttons"><button data-t="close">Close</button><span></span><button data-t="back">Back</button><button data-t="next" class="primary">Next</button></div>`;
    document.body.appendChild(el);
    this.el = el;
    el.addEventListener('click', (e) => {
      const t = e.target.dataset.t;
      if (t === 'close') this.end();
      else if (t === 'back') this.go(this.i - 1);
      else if (t === 'next') this.go(this.i + 1);
    });
    document.addEventListener('keydown', (e) => {
      if (this.i < 0) return;
      if (e.key === 'Escape') this.end();
      else if (e.key === 'ArrowRight' && !e.target.closest('input, select, [role=tab]')) this.go(this.i + 1);
      else if (e.key === 'ArrowLeft' && !e.target.closest('input, select, [role=tab]')) this.go(this.i - 1);
    });
  }

  start() { this.go(0); }

  go(i) {
    if (i < 0) return;
    if (i >= STEPS.length) { this.end(); return; }
    this.i = i;
    const s = STEPS[i];
    document.querySelectorAll('.tour-focus').forEach((n) => n.classList.remove('tour-focus'));
    s.go(this.api);
    this.el.hidden = false;
    this.el.querySelector('.tour-step').textContent = `${i + 1} of ${STEPS.length}`;
    this.el.querySelector('h3').textContent = s.title;
    this.el.querySelector('p').textContent = s.text;
    this.el.querySelector('[data-t=back]').disabled = i === 0;
    this.el.querySelector('[data-t=next]').textContent = i === STEPS.length - 1 ? 'Finish' : 'Next';
    // Scroll a moment later, once the tab switch has laid the page out.
    const t = document.querySelector(s.target);
    if (t) {
      t.classList.add('tour-focus');
      setTimeout(() => t.scrollIntoView({ behavior: 'smooth', block: 'center' }), 30);
    }
    this.el.querySelector('[data-t=next]').focus({ preventScroll: true });
  }

  end() {
    this.i = -1;
    this.el.hidden = true;
    document.querySelectorAll('.tour-focus').forEach((n) => n.classList.remove('tour-focus'));
  }
}
