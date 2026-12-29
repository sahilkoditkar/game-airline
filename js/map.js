// Draws the world and turns pointer input into game selections.
// Two canvases: `base` holds land and is redrawn only when the view or a border
// colour changes; `live` holds routes, aircraft and labels and is redrawn every frame.
(function (g) {
  'use strict';
  const W = g.World, C = g.Content, raw = g.WORLD_DATA;
  const { cities, countries, WIDTH, HEIGHT } = W;
  const TAU = Math.PI * 2;
  const COL = {
    sea: '#3b98b1', shallow: '#56adc2', grid: 'rgba(255,255,255,.10)', oceans: 'rgba(255,255,255,.34)',
    locked: '#8ccad3', lockedHover: '#a3d8de', wild: '#7fc0cb', border: 'rgba(24,96,116,.38)', openBorder: 'rgba(150,104,40,.36)',
    open: ['#fff6dc', '#fdebc4', '#fbf1d0', '#f8e6d2', '#f6f0cf'], pick: '#ffd65c',
    ink: '#0e2f3c', halo: 'rgba(255,250,235,.92)', good: '#17935a', warn: '#f59a0b', bad: '#dc2436',
  };

  // ---- borders to paths, once ------------------------------------------------
  const arcs = raw.arcs.map((a) => {
    const out = new Float32Array(a.length);
    let x = 0, y = 0;
    for (let i = 0; i < a.length; i += 2) {
      x += a[i]; y += a[i + 1];
      out[i] = W.projX(x / raw.precision);
      out[i + 1] = W.projY(Math.max(-58, Math.min(83.7, y / raw.precision)));
    }
    return out;
  });
  const land = [], allLand = new Path2D(), borders = new Path2D(), arcUse = new Map();
  for (const [id, polys] of raw.shapes) {
    const path = new Path2D(), box = [1e9, 1e9, -1e9, -1e9];
    for (const poly of polys) for (const ring of poly) {
      let first = true;
      for (const k of ring) {
        const a = arcs[k < 0 ? ~k : k], n = a.length / 2;
        const key = k < 0 ? ~k : k;
        if (!arcUse.has(key)) arcUse.set(key, id); else if (arcUse.get(key) !== id) arcUse.set(key, 'shared');
        for (let i = first ? 0 : 1; i < n; i++) {
          const j = (k < 0 ? n - 1 - i : i) * 2;
          if (first) { path.moveTo(a[j], a[j + 1]); first = false; } else path.lineTo(a[j], a[j + 1]);
          if (a[j] < box[0]) box[0] = a[j]; if (a[j] > box[2]) box[2] = a[j];
          if (a[j + 1] < box[1]) box[1] = a[j + 1]; if (a[j + 1] > box[3]) box[3] = a[j + 1];
        }
      }
      path.closePath();
    }
    allLand.addPath(path);
    land.push({ id, path, box });
  }
  for (const [k, use] of arcUse) if (use === 'shared') {
    const a = arcs[k];
    borders.moveTo(a[0], a[1]);
    for (let i = 2; i < a.length; i += 2) borders.lineTo(a[i], a[i + 1]);
  }
  const probe = document.createElement('canvas').getContext('2d');

  const OCEANS = [['Atlantic Ocean', 28, -42], ['Atlantic Ocean', -25, -14], ['Pacific Ocean', 22, -160], ['Pacific Ocean', -28, -122], ['Indian Ocean', -22, 78], ['Arctic Ocean', 78, 0], ['Southern Ocean', -54, 60]];

  class MapView {
    constructor(base, live, hooks) {
      this.base = base; this.live = live;
      this.b = base.getContext('2d'); this.c = live.getContext('2d');
      this.hooks = hooks;
      this.sim = null;
      this.cam = { x: 2200, y: 700, z: 0.5 };
      this.goal = null;
      this.select = null;          // { city } | { country } | { route }
      this.hover = null;
      this.plan = null;            // { from, to?, x, y } while a route is being drawn
      this.overlay = 'livery';
      this.floats = [];
      this.sprites = {};
      this.inset = { l: 0, r: 0, t: 0, b: 0 };
      this.enabled = true;
      this.pointers = new Map();
      this.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.dirty = true; this.labelsDirty = true; this.routesDirty = true;
      this.resize();
      new ResizeObserver(() => this.resize()).observe(live.parentElement);
      this.bind();
    }

    setSim(sim) {
      this.sim = sim; this.select = this.hover = this.plan = null; this.floats = []; this.sprites = {};
      this.dirty = this.labelsDirty = this.routesDirty = true;
    }

    resize() {
      const r = this.live.parentElement.getBoundingClientRect();
      this.w = Math.max(200, r.width); this.h = Math.max(200, r.height);
      this.dpr = Math.min(2, g.devicePixelRatio || 1);
      for (const c of [this.base, this.live]) { c.width = this.w * this.dpr; c.height = this.h * this.dpr; }
      this.minZ = Math.max(this.w / WIDTH, 0.6 * this.h / HEIGHT);
      this.maxZ = 9;
      this.clampCam();
      this.changed();
    }
    changed() { this.dirty = true; this.labelsDirty = true; }

    clampCam() {
      const c = this.cam;
      c.z = Math.min(this.maxZ, Math.max(this.minZ, c.z));
      c.x = ((c.x % WIDTH) + WIDTH) % WIDTH;
      const half = this.h / 2 / c.z, pad = 60 / c.z;
      c.y = HEIGHT + 2 * pad <= half * 2 ? HEIGHT / 2 : Math.min(HEIGHT + pad - half, Math.max(half - pad, c.y));
    }
    offsets() {
      const half = this.w / 2 / this.cam.z, out = [];
      for (let k = Math.floor((this.cam.x - half) / WIDTH) - 1; k <= Math.floor((this.cam.x + half) / WIDTH) + 1; k++) out.push(k * WIDTH);
      return out;
    }
    sx(x) { return (x - this.cam.x) * this.cam.z + this.w / 2; }
    sy(y) { return (y - this.cam.y) * this.cam.z + this.h / 2; }
    // Screen x for the copy of the world nearest the middle of the view.
    near(x) {
      let d = x - this.cam.x;
      if (d > WIDTH / 2) d -= WIDTH; else if (d < -WIDTH / 2) d += WIDTH;
      return d * this.cam.z + this.w / 2;
    }
    toWorld(px, py) { return [(px - this.w / 2) / this.cam.z + this.cam.x, (py - this.h / 2) / this.cam.z + this.cam.y]; }

    zoomAt(px, py, f) {
      this.goal = null;
      const [wx, wy] = this.toWorld(px, py);
      const z = Math.min(this.maxZ, Math.max(this.minZ, this.cam.z * f));
      this.cam.x = wx - (px - this.w / 2) / z; this.cam.y = wy - (py - this.h / 2) / z; this.cam.z = z;
      this.clampCam(); this.changed();
    }
    // Glide so that the given map box fits in the part of the view not covered by panels.
    fit(box, { max = 3.2, jump = false } = {}) {
      const i = this.inset, vw = Math.max(120, this.w - i.l - i.r - 90), vh = Math.max(120, this.h - i.t - i.b - 90);
      const z = Math.min(max, this.maxZ, Math.max(this.minZ, Math.min(vw / Math.max(1, box[2] - box[0]), vh / Math.max(1, box[3] - box[1]))));
      const goal = { x: (box[0] + box[2]) / 2 + (i.r - i.l) / 2 / z, y: (box[1] + box[3]) / 2 + (i.b - i.t) / 2 / z, z };
      if (jump || this.still) { Object.assign(this.cam, goal); this.goal = null; this.clampCam(); this.changed(); } else this.goal = goal;
    }
    fitCities(list, opt) {
      const box = [1e9, 1e9, -1e9, -1e9], x0 = cities[list[0]].x;
      for (const i of list) {
        let x = cities[i].x;
        if (x - x0 > WIDTH / 2) x -= WIDTH; if (x - x0 < -WIDTH / 2) x += WIDTH;
        box[0] = Math.min(box[0], x); box[2] = Math.max(box[2], x);
        box[1] = Math.min(box[1], cities[i].y); box[3] = Math.max(box[3], cities[i].y);
      }
      this.fit(box, opt);
    }
    goTo(i) { this.fitCities([i], { max: Math.max(1.6, this.cam.z) }); }

    covered(i) {
      const x = this.near(cities[i].x), y = this.sy(cities[i].y), n = this.inset;
      return x < n.l + 12 || x > this.w - n.r - 12 || y < n.t + 12 || y > this.h - n.b - 12;
    }

    // ---- land layer ----------------------------------------------------------------
    drawBase() {
      this.dirty = false;
      const c = this.b, { z } = this.cam, d = this.dpr;
      c.setTransform(d, 0, 0, d, 0, 0);
      c.fillStyle = COL.sea; c.fillRect(0, 0, this.w, this.h);
      c.strokeStyle = COL.grid; c.lineWidth = 1; c.beginPath();
      for (let lat = -45; lat <= 75; lat += 15) { const y = Math.round(this.sy(W.projY(lat))) + 0.5; c.moveTo(0, y); c.lineTo(this.w, y); }
      const step = WIDTH / 24, from = Math.floor((this.cam.x - this.w / 2 / z) / step);
      for (let k = from; this.sx(k * step) < this.w; k++) { const x = Math.round(this.sx(k * step)) + 0.5; c.moveTo(x, 0); c.lineTo(x, this.h); }
      c.stroke();
      c.lineJoin = 'round';
      const open = new Set(this.sim ? this.sim.S.open : []);
      const pick = this.select && this.select.country, over = this.hover && this.hover.country;
      const x0 = this.cam.x - this.w / 2 / z, x1 = this.cam.x + this.w / 2 / z, y0 = this.cam.y - this.h / 2 / z, y1 = this.cam.y + this.h / 2 / z;
      for (const off of this.offsets()) {
        if (off - WIDTH / 8 > x1 || off + WIDTH * 1.125 < x0) continue;
        c.setTransform(d * z, 0, 0, d * z, d * (this.w / 2 - (this.cam.x - off) * z), d * (this.h / 2 - this.cam.y * z));
        c.strokeStyle = COL.shallow; c.lineWidth = 9 / z; c.stroke(allLand);
        for (const s of land) {
          if (s.box[0] + off > x1 || s.box[2] + off < x0 || s.box[1] > y1 || s.box[3] < y0) continue;
          c.fillStyle = s.id < 0 ? COL.wild : s.id === pick ? COL.pick : open.has(s.id) ? COL.open[s.id % 5] : s.id === over ? COL.lockedHover : COL.locked;
          c.fill(s.path, 'evenodd');
        }
        c.strokeStyle = COL.border; c.lineWidth = 0.9 / z; c.stroke(borders);
      }
      c.setTransform(d, 0, 0, d, 0, 0);
      c.fillStyle = COL.oceans; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = `italic 700 ${Math.max(13, Math.min(34, 34 * z))}px Kanit, sans-serif`;
      if ('letterSpacing' in c) c.letterSpacing = `${Math.max(2, 7 * z)}px`;
      for (const [name, lat, lon] of OCEANS) for (const off of this.offsets()) c.fillText(name, this.sx(W.projX(lon) + off), this.sy(W.projY(lat)));
      if ('letterSpacing' in c) c.letterSpacing = '0px';
    }

    // ---- moving layer ---------------------------------------------------------------
    path(r) { return r.path || (r.path = W.arc(r.a, r.b)); }
    buildRoutes() {
      this.routesDirty = false;
      this.count = this.sim.S.routes.length;
      const groups = {};
      for (const r of this.sim.S.routes) {
        const key = this.overlay === 'livery' ? 'all' : this.grade(r);
        const p = groups[key] || (groups[key] = new Path2D()), a = this.path(r);
        p.moveTo(a[0], a[1]);
        for (let i = 2; i < a.length; i += 2) p.lineTo(a[i], a[i + 1]);
      }
      this.groups = groups;
    }
    grade(r) {
      if (this.overlay === 'load') { const s = this.sim.strain(r); return s > 1.6 ? 'bad' : s > 0.8 ? 'warn' : 'good'; }
      const p = r.last.rev - r.last.cost;
      return !r.last.seats ? 'ink' : p < 0 ? 'bad' : p < r.last.cost * 0.4 ? 'warn' : 'good';
    }
    at(path, t) {
      const n = path.length / 2 - 1, f = Math.min(n - 1e-6, Math.max(0, t * n)), i = Math.floor(f) * 2, u = f - i / 2;
      const x = path[i] + (path[i + 2] - path[i]) * u, y = path[i + 1] + (path[i + 3] - path[i + 1]) * u;
      return [x, y, Math.atan2(path[i + 3] - path[i + 1], path[i + 2] - path[i])];
    }
    sprite(shape, color) {
      const key = shape + color;
      if (this.sprites[key]) return this.sprites[key];
      const s = document.createElement('canvas'); s.width = s.height = 96;
      const c = s.getContext('2d');
      c.translate(48, 48); c.scale(2.7, 2.7);
      const p = new Path2D(g.Icons.PLANES[shape]);
      c.lineJoin = 'round'; c.strokeStyle = '#fffdf6'; c.lineWidth = 3.4; c.stroke(p);
      c.fillStyle = color; c.fill(p);
      return (this.sprites[key] = s);
    }

    draw(time, lead) {
      const sim = this.sim, c = this.c, d = this.dpr;
      if (this.goal) {
        const k = 0.14, t = this.goal, cam = this.cam;
        let dx = t.x - cam.x; while (dx > WIDTH / 2) dx -= WIDTH; while (dx < -WIDTH / 2) dx += WIDTH;
        cam.x += dx * k; cam.y += (t.y - cam.y) * k; cam.z *= Math.pow(t.z / cam.z, k);
        if (Math.abs(dx) * cam.z < 0.5 && Math.abs(t.z / cam.z - 1) < 0.003) this.goal = null;
        this.clampCam(); this.changed();
      }
      if (this.dirty) this.drawBase();
      c.setTransform(d, 0, 0, d, 0, 0);
      c.clearRect(0, 0, this.w, this.h);
      if (!sim) return;
      if (this.routesDirty || this.count !== sim.S.routes.length) this.buildRoutes();
      const z = this.cam.z, offs = this.offsets(), S = sim.S;
      const world = (off) => c.setTransform(d * z, 0, 0, d * z, d * (this.w / 2 - (this.cam.x - off) * z), d * (this.h / 2 - this.cam.y * z));
      const flat = () => c.setTransform(d, 0, 0, d, 0, 0);
      c.lineCap = c.lineJoin = 'round';

      this.drawWeather(time, offs, world);

      // Routes: a pale casing under a livery line, so they read over land and sea.
      const thin = Math.min(2.4, 1.1 + z * 0.55);
      for (const off of offs) {
        world(off);
        for (const [key, p] of Object.entries(this.groups)) {
          c.strokeStyle = 'rgba(255,253,246,.78)'; c.lineWidth = (thin + 2.2) / z; c.stroke(p);
          c.strokeStyle = key === 'all' ? S.color : COL[key]; c.lineWidth = thin / z; c.stroke(p);
        }
        const r = this.select && this.select.route;
        if (r) this.strokeArc(c, this.path(r), 6 / z, COL.pick, S.color, 3 / z);
        const h = this.hover && this.hover.route;
        if (h && h !== r) this.strokeArc(c, this.path(h), 5 / z, '#fff', S.color, 3 / z);
      }
      if (this.plan) this.drawPlan(c, offs, world, flat);
      flat();
      this.drawCities(time);
      this.drawPlanes(lead, offs);
      flat();
      if (!this.demo) this.drawLabels();
      this.drawFloats(time);
      if (this.plan) this.drawPlanTip();
    }

    strokeArc(c, a, wide, casing, color, width) {
      c.beginPath(); c.moveTo(a[0], a[1]);
      for (let i = 2; i < a.length; i += 2) c.lineTo(a[i], a[i + 1]);
      c.strokeStyle = casing; c.lineWidth = wide; c.stroke();
      if (color) { c.strokeStyle = color; c.lineWidth = width; c.stroke(); }
    }

    drawWeather(time, offs, world) {
      const c = this.c;
      for (const e of this.sim.S.effects) {
        if (e.type !== 'storm' && e.type !== 'ash') continue;
        const ash = e.type === 'ash', spin = this.still ? 0 : time / 900;
        for (const off of offs) {
          world(off);
          c.translate(e.x, e.y);
          const grad = c.createRadialGradient(0, 0, 0, 0, 0, e.r);
          grad.addColorStop(0, ash ? 'rgba(74,66,70,.72)' : 'rgba(38,58,84,.72)'); grad.addColorStop(0.65, ash ? 'rgba(74,66,70,.42)' : 'rgba(38,58,84,.45)'); grad.addColorStop(1, 'rgba(60,60,80,0)');
          c.fillStyle = grad; c.beginPath(); c.arc(0, 0, e.r, 0, TAU); c.fill();
          if (!ash) {
            c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 2.2;
            for (let k = 0; k < 3; k++) {
              c.beginPath();
              for (let i = 0; i <= 18; i++) { const t = i / 18, a = spin + k * TAU / 3 + t * 3.6, q = 4 + t * e.r * 0.62; c.lineTo(Math.cos(a) * q, Math.sin(a) * q * 0.86); }
              c.stroke();
            }
          }
        }
      }
    }

    marker(i) { const a = this.sim.city[i]; return Math.min(1.5, 0.72 + this.cam.z * 0.24) * (a ? 4.3 + a.lv * 0.75 : 2.6); }
    drawCities(time) {
      const c = this.c, sim = this.sim, open = new Set(sim.S.open), z = this.cam.z;
      for (const city of cities) {
        const x = this.near(city.x), y = this.sy(city.y);
        if (x < -20 || y < -20 || x > this.w + 20 || y > this.h + 20) continue;
        const a = sim.city[city.i], r = this.marker(city.i);
        if (!a) {
          const mine = open.has(city.c);
          if (!mine && z < 0.75 && countries[city.c].cities[0] !== city.i) continue;
          c.beginPath(); c.arc(x, y, mine ? r + 0.8 : r * 0.8, 0, TAU);
          c.fillStyle = mine ? '#fffdf6' : 'rgba(14,60,76,.55)'; c.fill();
          if (mine) { c.strokeStyle = 'rgba(14,47,60,.55)'; c.lineWidth = 1.4; c.stroke(); }
          continue;
        }
        const full = Math.min(1, a.wt / sim.capOf(city.i));
        if (full > 0.9 && !this.still) {
          const t = (time / 900) % 1;
          c.beginPath(); c.arc(x, y, r + 3 + t * 9, 0, TAU); c.strokeStyle = `rgba(220,36,54,${0.7 * (1 - t)})`; c.lineWidth = 2; c.stroke();
        }
        c.beginPath(); c.arc(x, y, r + 2.6, 0, TAU); c.fillStyle = '#fffdf6'; c.fill();
        c.strokeStyle = 'rgba(14,47,60,.35)'; c.lineWidth = 0.8; c.stroke();
        if (full > 0.02) {
          c.beginPath(); c.arc(x, y, r + 0.8, -TAU / 4, -TAU / 4 + TAU * full);
          c.strokeStyle = full > 0.9 ? COL.bad : full > 0.6 ? COL.warn : COL.good; c.lineWidth = 2.8; c.lineCap = 'butt'; c.stroke(); c.lineCap = 'round';
        }
        c.beginPath(); c.arc(x, y, Math.max(1.6, r - 1.8), 0, TAU); c.fillStyle = a.closed ? '#8b97a0' : COL.ink; c.fill();
        if (a.closed) {
          c.strokeStyle = '#fff'; c.lineWidth = 1.8; const q = r * 0.34; c.beginPath(); c.moveTo(x - q, y - q); c.lineTo(x + q, y + q); c.moveTo(x + q, y - q); c.lineTo(x - q, y + q); c.stroke();
        }
        const on = (this.select && this.select.city === city.i) || (this.hover && this.hover.city === city.i);
        if (on) { c.beginPath(); c.arc(x, y, r + 5.5, 0, TAU); c.strokeStyle = this.select && this.select.city === city.i ? COL.pick : '#fff'; c.lineWidth = 3; c.stroke(); }
      }
      // The chosen airport stays marked even before it is open.
      const s = this.select && this.select.city;
      if (s != null && !sim.city[s]) { c.beginPath(); c.arc(this.near(cities[s].x), this.sy(cities[s].y), 8, 0, TAU); c.strokeStyle = COL.pick; c.lineWidth = 3; c.stroke(); }
    }

    drawPlanes(lead, offs) {
      const c = this.c, d = this.dpr, z = this.cam.z, S = this.sim.S;
      const size = Math.min(34, 13 + z * 6.5) * (S.routes.length > 250 && z < 0.8 ? 0.72 : 1);
      const trail = new Path2D(), todo = [];
      for (const r of S.routes) {
        const m = C.model[r.m], path = this.path(r), v = m.speed * lead / r.km;
        for (const p of r.planes) {
          if (!p.st) continue;
          const t = Math.min(1, p.p + v), u = p.d ? 1 - t : t;
          const [wx, wy, angle] = this.at(path, u);
          const back = Math.max(0, t - Math.min(0.12, 260 / r.km)), [bx, by] = this.at(path, p.d ? 1 - back : back);
          for (const off of offs) {
            const x = this.sx(wx + off), y = this.sy(wy);
            if (x < -30 || y < -30 || x > this.w + 30 || y > this.h + 30) continue;
            trail.moveTo(x, y); trail.lineTo(this.sx(bx + off), this.sy(by));
            todo.push([m, x, y, p.d ? angle + Math.PI : angle]);
          }
        }
      }
      c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = Math.min(3, 1.2 + z * 0.6); c.stroke(trail);
      for (const [m, x, y, a] of todo) {
        const s = size * (0.72 + Math.min(0.5, m.seats / 1000)), cos = Math.cos(a) * d, sin = Math.sin(a) * d;
        c.setTransform(cos, sin, -sin, cos, x * d, y * d);
        c.drawImage(this.sprite(m.shape, S.color === '#17323f' ? '#0e2f3c' : S.color), -s / 2, -s / 2, s, s);
      }
    }

    // Place names and prices, most important first, skipping any that would overlap.
    layoutLabels() {
      this.labelsDirty = false; this.labelTime = performance.now();
      const c = this.c, sim = this.sim, z = this.cam.z, S = sim.S, open = new Set(S.open), out = [], cells = [];
      const free = (b) => !cells.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]);
      const inView = (x, y) => x > -40 && y > -10 && x < this.w + 40 && y < this.h + 10;
      const list = [], own = sim.openAirports(), reach = Math.max(...S.models.map((m) => C.model[m].range));
      for (const city of cities) {
        const x = this.near(city.x), y = this.sy(city.y);
        if (!inView(x, y)) continue;
        const a = sim.city[city.i], sel = this.select && this.select.city === city.i;
        if (a) { const r = this.marker(city.i) + 2; cells.push([x - r, y - r, x + r, y + r]); list.push([sel ? 1e4 : 100 + a.lv * 4 + city.dem, city, x, y, 'open']); }
        else if (sel) list.push([1e4, city, x, y, 'shut']);
        else if (open.has(city.c)) { if (z > 0.9) list.push([20 + city.dem, city, x, y, 'shut']); }
        else if (countries[city.c].cities[0] === city.i && !this.demo) {
          const price = sim.countryPrice(city.c), can = S.cash >= price && own.some((i) => W.dist(i, city.i) < reach);
          if (z > 0.55 || can) list.push([(can ? 40 : 5) + countries[city.c].value / 10, city, x, y, 'land', price, can]);
        }
      }
      list.sort((p, q) => q[0] - p[0]);
      for (const [, city, x, y, kind, price, can] of list) {
        const text = kind === 'land' ? countries[city.c].name : city.name;
        const big = kind === 'open' && city.dem > 3.4;
        const font = kind === 'open' ? `${big ? 700 : 600} ${big ? 14 : 13}px Barlow, sans-serif` : '600 12px Barlow, sans-serif';
        c.font = font;
        const extra = kind === 'land' ? ' ' + g.UI.money(price) : '';
        const w = c.measureText(text + extra).width, r = this.marker(city.i) + 5, h = 15, pad = kind === 'land' ? 6 : 1;
        const spots = kind === 'land' ? [[x - w / 2, y - r - 6]] : [[x + r, y], [x - r - w, y], [x - w / 2, y - r - 7], [x - w / 2, y + r + 7]];
        for (const [lx, ly] of spots) {
          const box = [lx - pad - 1, ly - h / 2 - 2, lx + w + pad + 1, ly + h / 2 + 2];
          if (!free(box)) continue;
          cells.push(box);
          out.push({ text, extra, font, x: lx, y: ly, w, kind, can, city: city.i, box });
          break;
        }
      }
      this.labels = out;
    }
    drawLabels() {
      if (this.labelsDirty || performance.now() - this.labelTime > 1000) this.layoutLabels();
      const c = this.c;
      c.textAlign = 'left'; c.textBaseline = 'middle';
      for (const l of this.labels) {
        c.font = l.font;
        if (l.kind === 'land') {
          c.fillStyle = l.can ? '#ffc72c' : 'rgba(18,82,102,.82)';
          c.beginPath(); c.roundRect(l.box[0], l.box[1], l.box[2] - l.box[0], l.box[3] - l.box[1], 5); c.fill();
          c.fillStyle = l.can ? COL.ink : '#e8f6f8'; c.fillText(l.text + l.extra, l.x, l.y + 0.5);
        } else {
          c.strokeStyle = COL.halo; c.lineWidth = 3.4; c.strokeText(l.text, l.x, l.y);
          c.fillStyle = l.kind === 'open' ? COL.ink : '#4b6b76'; c.fillText(l.text, l.x, l.y);
        }
      }
    }

    float(city, text) {
      if (this.cam.z < 0.8 || this.still || this.floats.length > 30) return;
      const x = this.near(cities[city].x), y = this.sy(cities[city].y);
      if (x < 0 || y < 0 || x > this.w || y > this.h) return;
      const last = this.floats.find((f) => f.city === city && performance.now() - f.t < 350);
      if (!last) this.floats.push({ city, text, t: performance.now() });
    }
    drawFloats(time) {
      const c = this.c;
      c.textAlign = 'center'; c.font = '700 13px Barlow, sans-serif';
      this.floats = this.floats.filter((f) => time - f.t < 1300);
      for (const f of this.floats) {
        const t = (time - f.t) / 1300, x = this.near(cities[f.city].x), y = this.sy(cities[f.city].y) - 16 - t * 26;
        c.globalAlpha = Math.max(0, Math.min(1, 2 - t * 2));
        c.strokeStyle = 'rgba(255,253,246,.95)'; c.lineWidth = 3.5; c.strokeText(f.text, x, y);
        c.fillStyle = '#0d7a48'; c.fillText(f.text, x, y);
      }
      c.globalAlpha = 1;
    }

    // ---- planning a route ------------------------------------------------------------------
    ring(i, km) {
      const A = cities[i], RAD = Math.PI / 180, w = km / 6371, la = A.lat * RAD, out = [];
      let last = A.x;
      for (let k = 0; k <= 90; k++) {
        const b = k / 90 * TAU, lat = Math.asin(Math.sin(la) * Math.cos(w) + Math.cos(la) * Math.sin(w) * Math.cos(b));
        const lon = A.lon * RAD + Math.atan2(Math.sin(b) * Math.sin(w) * Math.cos(la), Math.cos(w) - Math.sin(la) * Math.sin(lat));
        let x = W.projX(lon / RAD);
        while (x - last > WIDTH / 2) x -= WIDTH; while (x - last < -WIDTH / 2) x += WIDTH;
        last = x; out.push([x, W.projY(Math.max(-58, Math.min(83.7, lat / RAD)))]);
      }
      return out;
    }
    drawPlan(c, offs, world, flat) {
      const p = this.plan, z = this.cam.z, S = this.sim.S;
      const best = S.models.map((m) => C.model[m]).sort((a, b) => b.range - a.range)[0];
      const ring = this.ring(p.from, best.range);
      for (const off of offs) {
        world(off);
        if (best.range < 9000) {
          c.beginPath(); ring.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y)));
          c.fillStyle = 'rgba(255,255,255,.12)'; c.fill();
          c.setLineDash([7 / z, 6 / z]); c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = 1.6 / z; c.stroke(); c.setLineDash([]);
        }
        if (p.to != null) this.strokeArc(c, p.arc || (p.arc = W.arc(p.from, p.to)), 7 / z, '#fffdf6', this.planOk(p) ? S.color : COL.bad, 3.4 / z);
      }
      if (p.to == null && p.x != null) {
        flat();
        const x = this.near(cities[p.from].x), y = this.sy(cities[p.from].y);
        c.beginPath(); c.moveTo(x, y); c.lineTo(p.x, p.y);
        c.setLineDash([8, 7]); c.strokeStyle = '#fffdf6'; c.lineWidth = 3; c.stroke(); c.setLineDash([]);
      }
    }
    planOk(p) {
      const km = W.dist(p.from, p.to);
      return !this.sim.routeBetween(p.from, p.to) && this.sim.S.models.some((m) => C.model[m].range >= km);
    }
    drawPlanTip() {
      const p = this.plan, c = this.c;
      if (p.to == null || p.fixed) return;
      const km = Math.round(W.dist(p.from, p.to)), known = this.sim.routeBetween(p.from, p.to);
      const text = `${cities[p.to].name}  ${km.toLocaleString('en-US')} km${known ? ' · already flying' : this.planOk(p) ? '' : ' · out of range'}`;
      c.font = '700 14px Barlow, sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle';
      const w = c.measureText(text).width, x = Math.max(8, Math.min(this.w - w - 28, this.near(cities[p.to].x) - w / 2 - 10)), y = this.sy(cities[p.to].y) - 44;
      c.fillStyle = COL.ink; c.beginPath(); c.roundRect(x, y, w + 20, 28, 6); c.fill();
      c.fillStyle = '#fff'; c.fillText(text, x + 10, y + 15);
    }

    // ---- input ---------------------------------------------------------------------------------
    hitCity(px, py, reach, test = () => true) {
      let best = null, bd = reach;
      const open = new Set(this.sim.S.open);
      for (const city of cities) {
        if (!test(city)) continue;
        const own = this.sim.city[city.i];
        if (!own && !open.has(city.c) && this.cam.z < 0.75 && countries[city.c].cities[0] !== city.i) continue;
        const d = Math.hypot(this.near(city.x) - px, this.sy(city.y) - py) - (own ? 4 : 0);
        if (d < bd) { bd = d; best = city.i; }
      }
      return best;
    }
    hitRoute(px, py, reach) {
      let best = null, bd = reach;
      for (const r of this.sim.S.routes) {
        const a = this.path(r);
        for (const off of this.offsets()) for (let i = 0; i < a.length - 2; i += 2) {
          const x1 = this.sx(a[i] + off), y1 = this.sy(a[i + 1]), x2 = this.sx(a[i + 2] + off), y2 = this.sy(a[i + 3]);
          const dx = x2 - x1, dy = y2 - y1, t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1)));
          const d = Math.hypot(px - x1 - t * dx, py - y1 - t * dy);
          if (d < bd) { bd = d; best = r; }
        }
      }
      return best;
    }
    hitCountry(px, py) {
      let [x, y] = this.toWorld(px, py);
      x = ((x % WIDTH) + WIDTH) % WIDTH;
      for (const q of [x, x + WIDTH, x - WIDTH]) for (const s of land) {
        if (s.id >= 0 && q >= s.box[0] && q <= s.box[2] && y >= s.box[1] && y <= s.box[3] && probe.isPointInPath(s.path, q, y, 'evenodd')) return s.id;
      }
      return null;
    }
    hit(px, py, touch) {
      const mine = new Set(this.sim.S.open);
      const near = this.hitCity(px, py, touch ? 20 : 11, (c) => mine.has(c.c));
      if (near != null) return { city: near };
      const tag = (this.labels || []).find((l) => px >= l.box[0] && px <= l.box[2] && py >= l.box[1] && py <= l.box[3]);
      if (tag) return tag.kind === 'land' ? { country: cities[tag.city].c } : { city: tag.city };
      const r = this.hitRoute(px, py, touch ? 13 : 7);
      if (r) return { route: r };
      const dot = this.hitCity(px, py, touch ? 16 : 8);
      const c = dot != null ? cities[dot].c : this.hitCountry(px, py);
      return c != null ? { country: c } : null;
    }

    startPlan(from) { this.plan = { from, to: null, x: null, y: null }; this.hooks.plan(this.plan); }
    aim(px, py, touch) {
      const p = this.plan;
      p.x = px; p.y = py;
      const to = this.hitCity(px, py, touch ? 34 : 22, (c) => c.i !== p.from);
      if (to !== p.to) { p.to = to; p.arc = null; }
    }
    endPlan(ok) {
      const p = this.plan;
      if (!p || p.fixed) return;
      this.plan = null;
      if (ok && p.to != null) this.hooks.route(p.from, p.to); else this.hooks.plan(null);
    }

    bind() {
      const el = this.live;
      const pos = (e) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      el.addEventListener('pointerdown', (e) => {
        if (!this.enabled || !this.sim || e.button > 0) return;
        const [x, y] = pos(e), touch = e.pointerType !== 'mouse';
        el.setPointerCapture(e.pointerId);
        this.pointers.set(e.pointerId, [x, y]);
        this.goal = null;
        if (this.pointers.size === 2) {
          const [a, b] = [...this.pointers.values()];
          this.pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 };
          if (this.press && this.press.drawing) this.endPlan(false);
          this.press = null;
          return;
        }
        const from = this.plan && !this.plan.fixed ? null : this.hitCity(x, y, touch ? 20 : 12, (c) => !!this.sim.city[c.i]);
        this.press = { x, y, lx: x, ly: y, moved: false, from, touch, armed: !!(this.plan && !this.plan.fixed) };
        if (this.press.armed) this.aim(x, y, touch);
      });
      el.addEventListener('pointermove', (e) => {
        if (!this.enabled || !this.sim) return;
        const [x, y] = pos(e);
        if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, [x, y]);
        if (this.pinch && this.pointers.size === 2) {
          const [a, b] = [...this.pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
          this.cam.x -= (mx - this.pinch.x) / this.cam.z; this.cam.y -= (my - this.pinch.y) / this.cam.z;
          this.zoomAt(mx, my, d / this.pinch.d);
          this.pinch = { d, x: mx, y: my };
          return;
        }
        const p = this.press;
        if (!p) {
          if (e.pointerType !== 'mouse') return;
          if (this.plan && !this.plan.fixed) return this.aim(x, y, false);
          const h = this.hit(x, y, false), was = this.hover;
          el.style.cursor = h ? 'pointer' : 'grab';
          if ((h && h.country) !== (was && was.country)) this.dirty = true;
          this.hover = h;
          return;
        }
        if (!p.moved && Math.hypot(x - p.x, y - p.y) < (p.touch ? 9 : 5)) return;
        if (!p.moved) {
          p.moved = true;
          if (p.from != null) { p.drawing = true; this.startPlan(p.from); }
        }
        if (p.drawing) this.aim(x, y, p.touch);
        else {
          el.style.cursor = 'grabbing';
          this.cam.x -= (x - p.lx) / this.cam.z; this.cam.y -= (y - p.ly) / this.cam.z;
          this.clampCam(); this.changed();
          if (p.armed) { this.plan.to = null; this.plan.x = null; }
        }
        p.lx = x; p.ly = y;
      });
      const up = (e) => {
        const p = this.press;
        this.pointers.delete(e.pointerId);
        if (this.pointers.size < 2) this.pinch = null;
        this.press = null;
        el.style.cursor = 'grab';
        if (!p || !this.enabled || !this.sim) return;
        if (e.type === 'pointercancel') { if (p.drawing) this.endPlan(false); return; }
        if (p.drawing) return this.endPlan(true);
        if (p.moved) return;
        if (p.armed) return this.endPlan(true);
        this.hooks.pick(this.hit(p.x, p.y, p.touch));
      };
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('pointerleave', () => { if (this.hover) { this.hover = null; this.dirty = true; } });
      el.addEventListener('wheel', (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        const [x, y] = pos(e);
        this.zoomAt(x, y, Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * (e.ctrlKey ? 0.01 : 0.0022)));
      }, { passive: false });
    }
  }

  g.MapView = MapView;
})(globalThis);
