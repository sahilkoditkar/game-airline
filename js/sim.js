// The airline simulation. No DOM code in here: the page, the tests and the
// title-screen demo all drive the same engine through step() and the actions.
(function (g) {
  'use strict';
  const W = g.World, C = g.Content;
  const { N, cities, countries, dist } = W;
  const { MONTH, AIRPORTS } = C;

  const TICK = 0.1;
  const BASE_DEMAND = 5;       // passengers per second per unit of city demand
  const REACH = 5;             // how much destination choice a city wants before it is satisfied
  const HOP_KM = 900;          // a change of planes feels like this many extra km
  const BANKRUPT_DAYS = 90;

  const fareKm = (km) => 42 + 0.6 * Math.pow(km, 0.86);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const appeal = (km) => Math.min(1, 0.25 + km / 700) / (1 + 0.8 * (km / 9000) ** 2);
  const emptyMonth = () => ({ fares: 0, fuel: 0, airports: 0, fleet: 0, interest: 0, rewards: 0, spend: 0, pax: 0, lost: 0 });
  const emptyRoute = () => ({ rev: 0, cost: 0, pax: 0, seats: 0 });
  const fmt = (n) => Math.round(n).toLocaleString('en-US');

  class Sim {
    constructor(S) {
      this.S = S;
      this.listeners = [];
      this.city = new Array(N).fill(null);
      this.next = new Int16Array(N * N).fill(-1);
      this.hops = new Uint8Array(N * N);
      this.comp = new Int16Array(N).fill(-1);
      this.pick = new Array(N).fill(null);
      this.dirty = true;
      this.ticks = 0;
      this.diff = C.DIFFICULTY[S.diff] || C.DIFFICULTY.normal;
      this.scen = S.scen ? C.SCENARIOS.find((x) => x.id === S.scen) : null;
    }

    // ---- creating, saving, loading ----------------------------------------
    static create({ name = 'Contrail', color = '#e0263c', start = 'DE', diff = 'normal', scen = null, seed, sandbox = false } = {}) {
      const sc = scen && C.SCENARIOS.find((x) => x.id === scen);
      const d = C.DIFFICULTY[sc ? 'normal' : diff];
      const S = {
        v: 1, name, color, scen: sc ? sc.id : null, diff: sc ? 'normal' : diff, sandbox,
        seed: seed ?? ((Math.random() * 2 ** 31) | 0), t: 0, start: sc ? sc.start : start,
        cash: sandbox ? 5e9 : sc ? sc.cash : d.cash, loan: sc && sc.loan ? sc.loan : 0, rep: 60,
        fuelBase: 1, fuel: 1, hedge: 0, hedgeAt: 1, fare: 'mid',
        open: [], routes: [], nextId: 1, tech: {}, models: ['sparrow'],
        ops: { owned: false, airports: true, planes: true, keep: 500e3 },
        effects: [], contracts: [], pending: null, goals: {}, hist: [], cur: emptyMonth(),
        pax: 0, bestMonth: 0, invested: 0, served: 0, lost: 0, red: 0,
        eventIn: 55, contractIn: 25, won: null, over: null,
      };
      const sim = new Sim(S);
      // Home airports: the biggest city plus the next biggest ones a small aircraft can reach.
      const base = W.byCode[S.start], first = base.cities[0];
      sim.openCountry(base.i, 1);
      for (const i of base.cities.slice(1)) {
        if (sim.openAirports().length < 3 && dist(first, i) < C.MODELS[0].range) sim.newAirport(i);
      }
      // Very small countries begin with a neighbour, so there is somewhere to fly.
      while (sim.openAirports().length < 3) {
        const home = W.byCode[S.start].cities[0];
        const pull = (c) => {
          const km = dist(home, c.cities[0]);
          return km > 1600 ? -km : Math.pow(cities[c.cities[0]].dem, 0.9) * appeal(km);
        };
        const near = countries.filter((c) => !S.open.includes(c.i) && c.value < 5).sort((a, b) => pull(b) - pull(a))[0];
        sim.openCountry(near.i, 1);
      }
      S.startCountries = S.open.slice();
      if (sandbox) S.models = C.MODELS.map((m) => m.id);
      return sim;
    }

    save() {
      const list = [];
      this.city.forEach((c, i) => c && list.push([i, c.lv, +c.g.toFixed(4), [...c.w].flat(), c.last, c.cur]));
      const routes = this.S.routes.map((r) => ({
        id: r.id, a: r.a, b: r.b, m: r.m, last: r.last, cur: r.cur, born: r.born,
        planes: r.planes.map((p) => [p.d, p.st, +p.p.toFixed(3), +p.tm.toFixed(2), p.ld.flat()]),
      }));
      return JSON.stringify({ ...this.S, routes, cities: list });
    }

    static load(json) {
      const { cities: list, routes, ...S } = JSON.parse(json);
      const pairs = (f) => { const o = []; for (let i = 0; i < f.length; i += 2) o.push([f[i], f[i + 1]]); return o; };
      S.routes = [];
      const sim = new Sim(S);
      for (const [i, lv, grow, w, last, cur] of list) {
        const c = sim.newAirport(i);
        Object.assign(c, { lv, g: grow, w: new Map(pairs(w)), last, cur });
        for (const n of c.w.values()) c.wt += n;
      }
      for (const r of routes) {
        const route = sim.newRoute(r.a, r.b, r.m, r.id);
        Object.assign(route, { last: r.last, cur: r.cur, born: r.born });
        route.planes = r.planes.map(([d, st, p, tm, ld]) => {
          const cargo = pairs(ld);
          return { d, st, p, tm, ld: cargo, n: cargo.reduce((s, x) => s + x[1], 0) };
        });
      }
      sim.refreshClosures();
      sim.reroute();
      sim.countQueues();
      return sim;
    }

    on(fn) { this.listeners.push(fn); return this; }
    emit(type, data) { for (const fn of this.listeners) fn(type, data); }
    news(text, tone = 'info', focus = null) { this.emit('news', { text, tone, focus }); }

    rand() {
      let t = (this.S.seed = (this.S.seed + 0x6d2b79f5) | 0);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    choice(list) { return list[Math.floor(this.rand() * list.length)]; }

    // ---- prices and derived numbers ---------------------------------------
    tech(id) { return this.S.tech[id] || 0; }
    get priceMult() { return this.diff.price; }
    get months() { return Math.floor(this.S.t / MONTH); }
    get fareMult() { return C.FARES.find((f) => f.id === this.S.fare).fare * (1 + 0.05 * this.tech('cabin')) * this.diff.fare; }
    capOf(i) { return Math.round(AIRPORTS[this.city[i].lv].cap * (1 + 0.15 * this.tech('term'))); }
    slotsOf(i) { return AIRPORTS[this.city[i].lv].slots; }
    slotsUsed(i) { let n = 0; for (const r of this.S.routes) if (r.a === i || r.b === i) n += r.planes.length; return n; }
    slotsFree(i) { return this.slotsOf(i) - this.slotsUsed(i); }
    openAirports() { const o = []; for (let i = 0; i < N; i++) if (this.city[i]) o.push(i); return o; }
    routesAt(i) { return this.S.routes.filter((r) => r.a === i || r.b === i); }
    routeBetween(a, b) { return this.S.routes.find((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a)); }

    planePrice(id) { return C.model[id].price * this.priceMult; }
    routePrice(a, b) { return Math.round((30e3 + 40 * dist(a, b)) * this.priceMult / 1e3) * 1e3; }
    airportUpPrice(i) { const l = AIRPORTS[this.city[i].lv + 1]; return l ? l.up * this.priceMult : null; }
    airportPrice(i, ahead = 0) {
      return Math.round((45e3 + 90e3 * cities[i].dem) * this.priceMult * (1 + 0.012 * (this.openAirports().length + ahead)) / 1e3) * 1e3;
    }
    countryPrice(c) {
      const grown = Math.pow(1 + 0.05 * Math.max(0, this.S.open.length - 1), 1.9);
      return Math.round(165e3 * Math.pow(Math.max(0.6, countries[c].value), 1.05) * this.priceMult * grown *
        (1 - 0.06 * this.tech('law')) / 1e4) * 1e4;
    }
    techPrice(id) { const t = C.TECH.find((x) => x.id === id), l = this.tech(id); return l >= t.max ? null : t.base * Math.pow(2.6, l) * this.priceMult; }
    modelPrice(id) { return C.model[id].rd * this.priceMult; }
    opsPrice() { return 2.5e6 * this.priceMult; }
    loanLimit() { return Math.round((400e3 + 0.3 * this.S.invested) / 5e4) * 5e4; }
    modelAllowed(id) { return !(this.scen && this.scen.models && !this.scen.models.includes(id)); }
    turnTime(m) { return (1.1 + m.seats / 260) * (1 - 0.12 * this.tech('turn')); }
    flightCost(m, km) { return (km * m.cost * this.S.fuel + m.seats * 5) * (1 - 0.06 * this.tech('fuel')); }
    ticket(m, km) { return fareKm(km) * this.fareMult * (m.fare || 1); }

    servedCities() { const s = new Set(); for (const r of this.S.routes) { s.add(r.a); s.add(r.b); } return s; }
    servedCountries(filter) {
      const s = new Set();
      for (const i of this.servedCities()) if (!filter || filter(countries[cities[i].c])) s.add(cities[i].c);
      return s.size;
    }
    servedRegions() { const s = new Set(); for (const i of this.servedCities()) s.add(countries[cities[i].c].region); return s.size; }
    bestAirport() { let b = 0; for (const c of this.city) if (c && c.lv > b) b = c.lv; return b; }
    longestRoute() { let b = 0; for (const r of this.S.routes) if (r.km > b) b = r.km; return Math.round(b); }
    openIn(code) { return W.byCode[code].cities.filter((i) => this.city[i]).length; }
    linked(a, b) { if (this.dirty) this.reroute(); return this.comp[a] >= 0 && this.comp[a] === this.comp[b]; }
    linkedCount(from, ids) { const a = W.byIata[from].i; return ids.filter((id) => this.linked(a, W.byIata[id].i)).length; }
    fleet() { let n = 0; for (const r of this.S.routes) n += r.planes.length; return n; }
    monthlyFixed() {
      let airports = 0, fleet = 0;
      for (const c of this.city) if (c) airports += AIRPORTS[c.lv].fixed;
      for (const r of this.S.routes) fleet += r.planes.length * C.model[r.m].price * 0.012;
      return { airports: airports * this.priceMult, fleet: fleet * this.priceMult, interest: this.S.loan * 0.01 };
    }

    // ---- money --------------------------------------------------------------
    can(cost) { return this.S.sandbox || this.S.cash >= cost; }
    spend(cost) { this.S.cash -= cost; this.S.cur.spend += cost; this.S.invested += Math.max(0, cost); }
    earn(amount) { this.S.cash += amount; this.S.cur.rewards += amount; }
    fail(why) { return { ok: false, why }; }

    // ---- actions ---------------------------------------------------------------
    newAirport(i) {
      return (this.city[i] = { lv: 1, g: 1, w: new Map(), wt: 0, acc: 0, closed: false, last: { in: 0, out: 0, lost: 0 }, cur: { in: 0, out: 0, lost: 0 } });
    }
    openCountry(c, airports = 1) {
      this.S.open.push(c);
      for (const i of countries[c].cities.slice(0, airports)) this.newAirport(i);
      this.dirty = true;
    }
    buyCountry(c) {
      if (this.S.open.includes(c)) return this.fail('Already open');
      const cost = this.countryPrice(c);
      if (!this.can(cost)) return this.fail('Not enough cash');
      this.spend(cost);
      this.openCountry(c);
      this.news(`${countries[c].name} is open for business`, 'good', { city: countries[c].cities[0] });
      this.emit('country', c);
      return { ok: true };
    }
    buyAirport(i) {
      if (!this.S.open.includes(cities[i].c)) return this.fail('Open the country first');
      if (this.city[i]) return this.fail('Already open');
      const cost = this.airportPrice(i);
      if (!this.can(cost)) return this.fail('Not enough cash');
      this.spend(cost);
      this.newAirport(i);
      this.dirty = true;
      this.emit('airport', i);
      return { ok: true };
    }
    upgradeAirport(i) {
      const cost = this.airportUpPrice(i);
      if (cost == null) return this.fail('Already at the top level');
      if (!this.can(cost)) return this.fail('Not enough cash');
      this.spend(cost);
      this.city[i].lv++;
      this.emit('upgrade', i);
      return { ok: true };
    }

    newRoute(a, b, m, id) {
      const r = { id, a, b, m, km: dist(a, b), planes: [], cur: emptyRoute(), last: emptyRoute(), qa: 0, qb: 0, born: this.S.t };
      this.S.routes.push(r);
      this.dirty = true;
      return r;
    }
    newPlane(d) { return { d, st: 0, p: 0, tm: 0.6 + this.rand(), ld: [], n: 0 }; }
    checkRoute(a, b, m, n = 1) {
      if (a === b) return this.fail('Pick two different airports');
      if (!this.city[a] || !this.city[b]) return this.fail('Both airports must be open');
      if (this.routeBetween(a, b)) return this.fail('You already fly this route');
      if (C.model[m].range < dist(a, b)) return this.fail(`Out of range for the ${C.model[m].name}`);
      for (const i of [a, b]) if (this.slotsFree(i) < n) return this.fail(`${cities[i].name} has no free aircraft slots`);
      if (!this.can(this.routePrice(a, b) + n * this.planePrice(m))) return this.fail('Not enough cash');
      return { ok: true };
    }
    openRoute(a, b, m, n = 1) {
      const check = this.checkRoute(a, b, m, n);
      if (!check.ok) return check;
      this.spend(this.routePrice(a, b) + n * this.planePrice(m));
      const r = this.newRoute(a, b, m, this.S.nextId++);
      for (let i = 0; i < n; i++) r.planes.push(this.newPlane(i % 2));
      this.reroute();
      this.emit('route', r);
      return { ok: true, route: r };
    }
    addPlane(r) {
      for (const i of [r.a, r.b]) if (this.slotsFree(i) < 1) return this.fail(`${cities[i].name} has no free aircraft slots`);
      if (!this.can(this.planePrice(r.m))) return this.fail('Not enough cash');
      this.spend(this.planePrice(r.m));
      r.planes.push(this.newPlane(r.qb > r.qa ? 1 : 0));
      this.emit('plane', r);
      return { ok: true };
    }
    unload(r, p) {
      // Anyone on board steps off at the airport the plane left.
      const at = p.d ? r.b : r.a, c = this.city[at];
      for (const [d, n] of p.ld) if (d !== at) { c.w.set(d, (c.w.get(d) || 0) + n); c.wt += n; }
    }
    sellPlane(r) {
      if (r.planes.length < 2) return this.fail('A route needs one aircraft. Close the route instead');
      let k = r.planes.findIndex((p) => !p.st);
      if (k < 0) k = r.planes.length - 1;
      this.unload(r, r.planes[k]);
      r.planes.splice(k, 1);
      this.S.cash += this.planePrice(r.m) / 2;
      this.S.cur.spend -= this.planePrice(r.m) / 2;
      return { ok: true };
    }
    swapPrice(r, m) { return r.planes.length * (this.planePrice(m) - this.planePrice(r.m) / 2); }
    swapModel(r, m) {
      if (m === r.m) return this.fail('Already in service here');
      if (!this.S.models.includes(m)) return this.fail('Develop this aircraft in the hangar first');
      if (C.model[m].range < r.km) return this.fail('This route is out of range');
      const cost = this.swapPrice(r, m);
      if (cost > 0 && !this.can(cost)) return this.fail('Not enough cash');
      this.spend(cost);
      r.m = m;
      this.emit('plane', r);
      return { ok: true };
    }
    closeRoute(r) {
      for (const p of r.planes) this.unload(r, p);
      const back = r.planes.length * this.planePrice(r.m) / 2;
      this.S.cash += back;
      this.S.cur.spend -= back;
      this.S.routes.splice(this.S.routes.indexOf(r), 1);
      this.reroute();
      this.dropStranded();
      return { ok: true, back };
    }
    dropStranded() {
      this.city.forEach((c, i) => {
        if (!c) return;
        for (const [d, n] of c.w) if (this.comp[i] < 0 || this.comp[i] !== this.comp[d]) { c.w.delete(d); c.wt -= n; }
      });
    }
    buyTech(id) {
      const cost = this.techPrice(id);
      if (cost == null) return this.fail('Fully upgraded');
      if (!this.can(cost)) return this.fail('Not enough cash');
      this.spend(cost);
      this.S.tech[id] = this.tech(id) + 1;
      return { ok: true };
    }
    buyModel(id) {
      if (this.S.models.includes(id)) return this.fail('Already developed');
      if (!this.modelAllowed(id)) return this.fail('Not available in this scenario');
      if (!this.can(this.modelPrice(id))) return this.fail('Not enough cash');
      this.spend(this.modelPrice(id));
      this.S.models.push(id);
      this.news(`The ${C.model[id].name} joins your catalogue`, 'good');
      return { ok: true };
    }
    buyOps() {
      if (this.S.ops.owned) return this.fail('Already running');
      if (!this.can(this.opsPrice())) return this.fail('Not enough cash');
      this.spend(this.opsPrice());
      this.S.ops.owned = true;
      return { ok: true };
    }
    setFare(id) { this.S.fare = id; }
    borrow(n) {
      const room = this.loanLimit() - this.S.loan;
      if (room <= 0) return this.fail('The bank will not lend more yet');
      n = Math.min(n, room);
      this.S.loan += n; this.S.cash += n;
      return { ok: true };
    }
    repay(n) {
      n = Math.min(n, this.S.loan);
      if (n <= 0) return this.fail('Nothing to repay');
      if (this.S.cash < n) return this.fail('Not enough cash');
      this.S.loan -= n; this.S.cash -= n;
      return { ok: true };
    }

    // What the planner shows before you commit. An estimate, not a promise.
    forecast(a, b, m, n = 1) {
      const mod = C.model[m], km = dist(a, b);
      const flow = (from, to) => {
        const own = this.pick[from] ? this.pick[from].total : 0;
        const joined = this.comp[from] >= 0 && this.comp[from] === this.comp[to];
        const beyond = !joined && this.pick[to] ? this.pick[to].total * 0.5 : 0;
        const w = this.attraction(from, to, 1) + beyond;
        return this.demandOf(from) * w / (own + w + REACH);
      };
      const wants = (flow(a, b) + flow(b, a)) * MONTH;
      const cycle = 2 * (km / mod.speed + this.turnTime(mod));
      const flights = n * 2 * MONTH / cycle, seats = flights * mod.seats;
      const pax = Math.min(wants, seats * 0.95);
      const profit = pax * this.ticket(mod, km) - flights * this.flightCost(mod, km) * clamp(pax / seats * 2, 0.25, 1) -
        n * mod.price * 0.012 * this.priceMult;
      return { wants, seats, pax, profit };
    }

    // ---- demand and routing ---------------------------------------------------
    demandOf(i) {
      const c = this.city[i];
      const fare = C.FARES.find((f) => f.id === this.S.fare);
      let mult = 1;
      for (const e of this.S.effects) if (e.type === 'demand' && (e.city === i || e.country === cities[i].c)) mult *= e.mult;
      return cities[i].dem * BASE_DEMAND * (c ? c.g : 1) * (0.55 + 0.0065 * this.S.rep) * fare.demand *
        (1 + 0.09 * this.tech('market')) * mult;
    }
    attraction(from, to, hops) {
      let mult = cities[from].c === cities[to].c ? 1.3 : 1;
      for (const e of this.S.effects) if (e.type === 'demand' && (e.city === to || e.country === cities[to].c)) mult *= e.mult;
      const c = this.city[to];
      return Math.pow(cities[to].dem, 0.9) * (c ? c.g : 1) * appeal(dist(from, to)) * Math.pow(0.72, hops - 1) * mult;
    }

    reroute() {
      this.dirty = false;
      const { next, hops, comp } = this;
      next.fill(-1);
      comp.fill(-1);
      const adj = new Map();
      const link = (a, r) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push(r); };
      this.routeAt = new Map();
      for (const r of this.S.routes) {
        link(r.a, r); link(r.b, r);
        this.routeAt.set(r.a * N + r.b, r); this.routeAt.set(r.b * N + r.a, r);
      }
      const nodes = [...adj.keys()];
      nodes.forEach((n, label) => {
        if (comp[n] >= 0) return;
        const stack = [n]; comp[n] = label;
        while (stack.length) {
          const x = stack.pop();
          for (const r of adj.get(x)) { const y = r.a === x ? r.b : r.a; if (comp[y] < 0) { comp[y] = label; stack.push(y); } }
        }
      });

      // Shortest path tree from every destination; next[c, d] is the first stop from c towards d.
      const cost = new Float64Array(N);
      const heap = [];
      const push = (k, v) => {
        let i = heap.length; heap.push([k, v]);
        while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= k) break; heap[i] = heap[p]; i = p; }
        heap[i] = [k, v];
      };
      const pop = () => {
        const top = heap[0], last = heap.pop();
        if (heap.length) {
          let i = 0;
          for (;;) {
            let c = 2 * i + 1; if (c >= heap.length) break;
            if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
            if (heap[c][0] >= last[0]) break;
            heap[i] = heap[c]; i = c;
          }
          heap[i] = last;
        }
        return top;
      };
      for (const d of nodes) {
        cost.fill(Infinity); cost[d] = 0; hops[d * N + d] = 0;
        push(0, d);
        while (heap.length) {
          const [k, x] = pop();
          if (k > cost[x]) continue;
          if (x !== d && this.city[x].closed) continue;      // no changing planes at a closed airport
          for (const r of adj.get(x)) {
            const y = r.a === x ? r.b : r.a, nk = k + r.km + HOP_KM;
            if (nk < cost[y]) { cost[y] = nk; next[y * N + d] = x; hops[y * N + d] = hops[x * N + d] + 1; push(nk, y); }
          }
        }
      }

      this.pick.fill(null);
      for (const c of nodes) {
        const ids = [], cum = [];
        let total = 0;
        for (const d of nodes) {
          if (d === c || next[c * N + d] < 0) continue;
          total += this.attraction(c, d, hops[c * N + d]);
          ids.push(d); cum.push(total);
        }
        if (ids.length) this.pick[c] = { ids, cum, total };
      }
    }

    // Places people here would love to fly to but cannot reach on your network yet.
    wishlist(i, count = 5) {
      const out = [];
      for (let d = 0; d < N; d++) {
        if (d === i || this.linked(i, d)) continue;
        const open = this.city[d] ? 1 : this.S.open.includes(cities[d].c) ? 0.8 : 0.45;
        out.push([d, this.attraction(i, d, 1) * open]);
      }
      return out.sort((a, b) => b[1] - a[1]).slice(0, count).map((x) => x[0]);
    }
    waitingList(i, count = 5) {
      const c = this.city[i];
      return [...c.w].sort((a, b) => b[1] - a[1]).slice(0, count);
    }

    spawn(i, dt) {
      const c = this.city[i], pick = this.pick[i];
      if (!pick || c.closed) return;
      // Word gets round when a terminal is packed, so fewer people turn up.
      const full = c.wt / this.capOf(i), put = full > 0.7 ? Math.max(0.35, 1 - (full - 0.7) * 2.2) : 1;
      c.acc += this.demandOf(i) * pick.total / (pick.total + REACH) * put * dt;
      let n = Math.floor(c.acc);
      if (n < 3) return;
      c.acc -= n;
      const room = this.capOf(i) - c.wt;
      if (n > room) { const over = n - Math.max(0, room); c.cur.lost += over; this.S.lost += over; this.S.cur.lost += over; n -= over; }
      if (n <= 0) return;
      const groups = Math.min(4, Math.ceil(n / 4));
      for (let k = 0; k < groups; k++) {
        const size = Math.floor(n / groups) + (k < n % groups ? 1 : 0);
        const x = this.rand() * pick.total;
        let lo = 0, hi = pick.cum.length - 1;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (pick.cum[mid] < x) lo = mid + 1; else hi = mid; }
        const d = pick.ids[lo];
        c.w.set(d, (c.w.get(d) || 0) + size);
        c.wt += size;
      }
    }

    // ---- flying ------------------------------------------------------------------
    board(r, p, seats) {
      const from = p.d ? r.b : r.a, to = p.d ? r.a : r.b, c = this.city[from], next = this.next;
      const queue = [];
      let total = 0;
      for (const [d, n] of c.w) if (next[from * N + d] === to) { queue.push([d, n]); total += n; }
      if (!total) return 0;
      const share = Math.min(1, seats / total);
      let left = Math.min(seats, total);
      p.ld = [];
      for (const [d, n] of queue) {
        const take = Math.min(left, Math.ceil(n * share));
        if (!take) break;
        left -= take;
        p.ld.push([d, take]);
        if (take === n) c.w.delete(d); else c.w.set(d, n - take);
        c.wt -= take;
      }
      p.n = p.ld.reduce((s, x) => s + x[1], 0);
      c.cur.out += p.n;
      return p.n;
    }

    depart(r, p, m) {
      const from = p.d ? r.b : r.a, to = p.d ? r.a : r.b;
      if (this.city[from].closed || this.city[to].closed) { p.tm = 0.5; return; }
      const here = p.d ? r.qb : r.qa, there = p.d ? r.qa : r.qb;
      // Wait a little for a decent load; stay parked while nobody wants to fly either way.
      if (here < m.seats * 0.4 && p.tm > -7) return;
      if (!here && !there) { p.tm = -7; return; }
      p.ld = []; p.n = 0;
      this.board(r, p, m.seats);
      if (p.d) r.qb = Math.max(0, r.qb - p.n); else r.qa = Math.max(0, r.qa - p.n);
      const cost = this.flightCost(m, r.km);
      this.S.cash -= cost; this.S.cur.fuel += cost;
      r.cur.cost += cost; r.cur.seats += m.seats;
      p.st = 1; p.p = 0;
    }

    arrive(r, p, m) {
      const at = p.d ? r.a : r.b, c = this.city[at];
      if (p.n) {
        const rev = p.n * this.ticket(m, r.km);
        this.S.cash += rev; this.S.cur.fares += rev;
        r.cur.rev += rev; r.cur.pax += p.n;
        const cap = this.capOf(at) * 1.3;
        for (const [d, n] of p.ld) {
          if (d === at) {
            this.S.pax += n; this.S.served += n; this.S.cur.pax += n; c.cur.in += n;
            c.g = Math.min(2.6, c.g + n / (cities[at].dem * 6000) * (1 - (c.g - 1) / 1.7));
            for (const k of this.S.contracts) if (k.type === 'airlift' && k.city === at) k.have += n;
          } else if (c.wt + n > cap) {
            c.cur.lost += n; this.S.lost += n * 1.5; this.S.cur.lost += n;
          } else { c.w.set(d, (c.w.get(d) || 0) + n); c.wt += n; }
        }
        if (this.listeners.length) this.emit('arrive', { city: at, rev, pax: p.n });
      }
      p.d ^= 1; p.st = 0; p.p = 0; p.ld = []; p.n = 0;
      p.tm = this.turnTime(m);
    }

    countQueues() {
      for (const r of this.S.routes) r.qa = r.qb = 0;
      for (let i = 0; i < N; i++) {
        const c = this.city[i];
        if (!c) continue;
        for (const [d, n] of c.w) {
          const via = this.next[i * N + d];
          if (via < 0) continue;
          const r = this.routeAt.get(i * N + via);
          if (r.a === i) r.qa += n; else r.qb += n;
        }
      }
    }

    step(dt = TICK) {
      const S = this.S;
      if (S.over) return;
      if (this.dirty) this.reroute();
      S.t += dt;
      const k = this.ticks++ % 5;
      for (let i = k; i < N; i += 5) if (this.city[i]) this.spawn(i, dt * 5);
      if (k === 0) this.countQueues();
      for (const r of S.routes) {
        const m = C.model[r.m], v = m.speed * dt / r.km;
        for (const p of r.planes) {
          if (p.st) { p.p += v; if (p.p >= 1) this.arrive(r, p, m); }
          else { p.tm -= dt; if (p.tm <= 0) this.depart(r, p, m); }
        }
      }
      if (Math.floor(S.t) !== Math.floor(S.t - dt)) this.day();
      if (Math.floor(S.t / MONTH) !== Math.floor((S.t - dt) / MONTH)) this.month();
    }

    // ---- once a day -----------------------------------------------------------
    day() {
      const S = this.S;
      S.served *= 0.97; S.lost *= 0.97;
      const calm = C.FARES.find((f) => f.id === S.fare).rep;
      const target = clamp((S.served > 20 ? 100 : 60) + calm - 170 * S.lost / (S.served + S.lost + 80), 5, 100);
      S.rep += (target - S.rep) * 0.012;

      const before = S.effects.length;
      S.effects = S.effects.filter((e) => e.until > S.t);
      if (S.effects.length !== before) { this.refreshClosures(); this.reroute(); }
      this.updateFuel();
      for (const e of S.effects) if (e.type === 'storm') { e.x += e.dx; e.y += e.dy; }

      if (S.cash < 0 && !S.sandbox) {
        S.red++;
        if (S.red === 1) this.news(`Overdrawn. The bank gives you ${BANKRUPT_DAYS} days to get back above zero`, 'bad');
        if (S.red > BANKRUPT_DAYS) return this.finish({ win: false, why: 'The bank ran out of patience' });
      } else S.red = 0;

      if (S.ops.owned) this.manage();
      if (!S.sandbox) {
        if (!S.pending && (S.eventIn -= this.diff.events * (this.scen && this.scen.events != null ? this.scen.events : 1)) <= 0) {
          S.eventIn = 45 + this.rand() * 45;
          if (S.routes.length > 2) this.randomEvent();
        }
        this.dayContracts();
      }
      this.checkGoals();
    }

    finish(result) {
      this.S.over = { ...result, month: this.months + 1 };
      this.emit('over', this.S.over);
    }

    checkGoals() {
      const S = this.S;
      if (this.scen) {
        const month = S.t / MONTH;
        if (this.scen.goals.every((q) => q.now(this) >= q.need)) {
          const stars = month <= this.scen.stars[0] ? 3 : month <= this.scen.stars[1] ? 2 : 1;
          return this.finish({ win: true, stars });
        }
        if (month >= this.scen.deadline) return this.finish({ win: false, why: 'Time ran out' });
        return;
      }
      if (S.sandbox) return;
      for (const q of C.GOALS) {
        if (S.goals[q.id] || q.now(this) < q.need) continue;
        S.goals[q.id] = this.months + 1;
        this.earn(q.reward);
        this.emit('goal', q);
        if (q.id === 'c197') { S.won = this.months + 1; this.emit('won', S.won); }
      }
    }

    // ---- once a month -----------------------------------------------------------
    month() {
      const S = this.S, m = S.cur, fixed = this.monthlyFixed();
      m.airports = fixed.airports; m.fleet = fixed.fleet; m.interest = fixed.interest;
      S.cash -= fixed.airports + fixed.fleet + fixed.interest;
      m.profit = m.fares - m.fuel - m.airports - m.fleet - m.interest;
      m.cash = S.cash; m.rep = S.rep; m.month = this.months;
      if (m.profit > S.bestMonth) S.bestMonth = m.profit;
      S.hist.push(m);
      if (S.hist.length > 240) S.hist.shift();
      S.cur = emptyMonth();
      for (const r of S.routes) { r.last = r.cur; r.cur = emptyRoute(); }
      for (const c of this.city) if (c) { c.last = c.cur; c.cur = { in: 0, out: 0, lost: 0 }; }
      S.fuelBase = clamp(S.fuelBase + (1 - S.fuelBase) * 0.12 + (this.rand() - 0.5) * 0.14, 0.65, 1.5);
      this.reroute();
      this.emit('month', m);
    }

    updateFuel() {
      const S = this.S;
      let f = S.fuelBase * (this.scen && this.scen.fuel ? this.scen.fuel : 1);
      for (const e of S.effects) if (e.type === 'fuel') f *= e.mult;
      S.fuel = S.hedge > S.t ? Math.min(f, S.hedgeAt) : f;
    }

    // ---- events --------------------------------------------------------------------
    refreshClosures() {
      for (const c of this.city) if (c) c.closed = false;
      for (const e of this.S.effects) if (e.type === 'closed' && this.city[e.city]) this.city[e.city].closed = true;
    }
    effect(e, days) { this.S.effects.push({ ...e, until: this.S.t + days, from: this.S.t }); }
    close(list, days, why) { for (const i of list) this.effect({ type: 'closed', city: i, why }, days); this.refreshClosures(); this.reroute(); }

    randomEvent(id) {
      const S = this.S, served = [...this.servedCities()];
      const busy = served.slice().sort((a, b) => (this.city[b].last.in + this.city[b].last.out) - (this.city[a].last.in + this.city[a].last.out));
      const pool = C.EVENTS.filter((e) => !(e.id === 'hedge' && S.hedge > S.t));
      if (!id) {
        let x = this.rand() * pool.reduce((s, e) => s + e.weight, 0);
        id = pool.find((e) => (x -= e.weight) <= 0).id;
      }
      const c = this.choice(served), city = cities[c], land = countries[city.c];
      const scale = Math.max(60e3, Math.max(0, ...S.hist.slice(-3).map((h) => h.profit)));
      const money = (k) => Math.round(scale * k / 1e4) * 1e4 || 1e4;
      const ask = (title, text, choices, focus) => { S.pending = { id, title, text, choices, city: focus ?? null }; this.emit('decision', S.pending); };

      if (id === 'storm') {
        const hit = served.filter((i) => Math.hypot(cities[i].x - city.x, cities[i].y - city.y) < 42).slice(0, 4);
        const days = 10 + Math.floor(this.rand() * 8);
        this.effect({ type: 'storm', x: city.x, y: city.y, r: 48, dx: 0.5 + this.rand(), dy: this.rand() - 0.6 }, days);
        this.close(hit, days, 'Storm');
        this.news(`Storm over ${city.name}. ${hit.length > 1 ? `${hit.length} airports are` : 'The airport is'} shut for ${days} days`, 'bad', { city: c });
      } else if (id === 'ash') {
        const hit = served.filter((i) => Math.hypot(cities[i].x - city.x, cities[i].y - city.y) < 95).slice(0, 9);
        this.effect({ type: 'ash', x: city.x, y: city.y, r: 100 }, 14);
        this.close(hit, 14, 'Ash cloud');
        this.news(`Volcanic ash near ${city.name} closes ${hit.length} airport${hit.length > 1 ? 's' : ''} for 14 days`, 'bad', { city: c });
      } else if (id === 'festival') {
        const what = this.choice(['A world cup final', 'A film festival', 'A music festival', 'An expo', 'A climate summit', 'Carnival']);
        this.effect({ type: 'demand', city: c, mult: 2.4, label: 'Event' }, 40);
        this.reroute();
        this.news(`${what} in ${city.name}: demand more than doubles for 40 days`, 'good', { city: c });
      } else if (id === 'boom') {
        this.effect({ type: 'demand', country: city.c, mult: 1.5, label: 'Tourism boom' }, 75);
        this.reroute();
        this.news(`Everyone wants to visit ${land.name}. Demand is up 50% for 75 days`, 'good', { city: c });
      } else if (id === 'fuelup' || id === 'fueldown') {
        const up = id === 'fuelup';
        this.effect({ type: 'fuel', mult: up ? 1.45 : 0.68 }, 60);
        this.updateFuel();
        this.news(up ? 'Refinery trouble pushes fuel up 45% for 60 days' : 'Oil glut: fuel is 32% cheaper for 60 days', up ? 'bad' : 'good');
      } else if (id === 'strike') {
        const t = busy[0];
        ask(`Strike at ${cities[t].name}`, `Ground crews at your busiest airport want a better deal. Without one they walk out for 18 days.`, [
          { label: 'Agree to the raise', note: 'Everyone keeps working', cost: money(0.35), then: [] },
          { label: 'Refuse', note: 'The airport shuts for 18 days', then: [['close', t, 18]] },
        ], t);
      } else if (id === 'viral') {
        ask('A video goes viral', `A passenger filmed their suitcase falling off a cart in ${city.name}. Forty million views and counting.`, [
          { label: 'Apologise and pay up', note: 'Reputation holds', cost: money(0.2), then: [['rep', 1]] },
          { label: 'Say nothing', note: 'Lose 9 reputation', then: [['rep', -9]] },
        ], c);
      } else if (id === 'hedge') {
        ask('A fuel contract', `A supplier offers to cap your fuel at today’s price for 12 months.`, [
          { label: 'Sign it', note: `Fuel never costs more than ${Math.round(S.fuel * 100)}% of normal`, cost: money(0.3), then: [['hedge']] },
          { label: 'Take your chances', note: 'Prices may fall as well as rise', then: [] },
        ]);
      } else if (id === 'rival') {
        ask('A rival folds', `A competitor in ${land.name} has stopped flying. Its customers are looking for a new airline.`, [
          { label: 'Win them over', note: `+80% demand in ${land.name} for 90 days`, cost: money(0.3), then: [['demand', city.c, 1.8, 90]] },
          { label: 'Leave it', note: 'Nothing changes', then: [] },
        ], c);
      } else if (id === 'film') {
        ask('Lights, camera', `A film crew wants to take over your terminal in ${city.name} for a chase scene.`, [
          { label: 'Let them film', note: 'The airport shuts for 8 days', cost: -money(0.55), then: [['close', c, 8]] },
          { label: 'Decline', note: 'Gain 2 reputation with regulars', then: [['rep', 2]] },
        ], c);
      } else if (id === 'inspect') {
        ask('Safety inspection', `Inspectors in ${land.name} found worn parts on your aircraft. Nothing dangerous, for now.`, [
          { label: 'Replace everything', note: 'Gain 3 reputation', cost: money(0.3), then: [['rep', 3]] },
          { label: 'Fix it later', note: `${city.name} shuts for 12 days, lose 4 reputation`, then: [['close', c, 12], ['rep', -4]] },
        ], c);
      }
    }

    decide(k) {
      const S = this.S, p = S.pending;
      if (!p) return this.fail('Nothing to decide');
      const c = p.choices[k];
      if (c.cost > 0 && !this.can(c.cost)) return this.fail('Not enough cash');
      if (c.cost) { S.cash -= c.cost; S.cur.rewards -= c.cost; }
      for (const [what, a, b, d] of c.then) {
        if (what === 'close') this.close([a], b, p.title);
        if (what === 'rep') S.rep = clamp(S.rep + a, 5, 100);
        if (what === 'hedge') { S.hedge = S.t + 12 * MONTH; S.hedgeAt = S.fuel; }
        if (what === 'demand') { this.effect({ type: 'demand', country: a, mult: b, label: 'New customers' }, d); this.reroute(); }
      }
      S.pending = null;
      return { ok: true };
    }

    // ---- contracts --------------------------------------------------------------------
    dayContracts() {
      const S = this.S;
      for (const k of S.contracts.slice()) {
        if (k.type === 'link') k.have = this.linked(k.a, k.city) ? 1 : 0;
        if (k.type === 'total') k.have = S.pax - k.base;
        if (k.have >= k.need) {
          S.contracts.splice(S.contracts.indexOf(k), 1);
          this.earn(k.reward);
          this.emit('contract', k);
        } else if (S.t > k.until) {
          S.contracts.splice(S.contracts.indexOf(k), 1);
          this.news(`Contract expired: ${k.text}`, 'info');
        }
      }
      if ((S.contractIn -= 1) <= 0) {
        S.contractIn = 40 + this.rand() * 40;
        if (S.contracts.length < 3 && S.routes.length) this.offerContract();
      }
    }
    offerContract() {
      const S = this.S, served = [...this.servedCities()];
      const kind = this.choice(['link', 'link', 'airlift', 'total']);
      const month = S.hist[S.hist.length - 1], flow = month ? month.pax : 0;
      // Rewards keep pace with the size of the airline.
      const worth = (n) => Math.round(Math.max(n, month ? month.profit * 0.2 : 0) / 1e4) * 1e4;
      const add = (k) => { S.contracts.push({ have: 0, from: S.t, ...k }); this.news(`New contract: ${k.text}`, 'info', { panel: 'goals' }); };
      if (kind === 'link') {
        const a = this.choice(served);
        const range = Math.max(...S.models.map((m) => C.model[m].range));
        const list = cities.filter((c) => !this.linked(a, c.i) && dist(a, c.i) < range * 1.4 && dist(a, c.i) > 250 &&
          (S.open.includes(c.c) || this.countryPrice(c.c) < Math.max(400e3, S.cash * 1.5)) && !S.contracts.some((k) => k.city === c.i));
        if (!list.length) return;
        const d = this.choice(list);
        const cost = (S.open.includes(d.c) ? 0 : this.countryPrice(d.c)) + (this.city[d.i] ? 0 : this.airportPrice(d.i));
        add({ type: 'link', a, city: d.i, need: 1, until: S.t + 6 * MONTH, reward: worth(120e3 + 60 * dist(a, d.i) + cost * 0.4),
          text: `Link ${cities[a].name} with ${d.name}` });
      } else if (kind === 'airlift') {
        const c = this.choice(served), base = Math.max(300, this.city[c].last.in);
        const need = Math.round(base * 5 / 100) * 100;
        add({ type: 'airlift', city: c, need, until: S.t + 4 * MONTH, reward: worth(need * 70), text: `Bring ${fmt(need)} people to ${cities[c].name}` });
      } else if (flow > 500) {
        const need = Math.round(flow * 4.2 / 500) * 500;
        add({ type: 'total', base: S.pax, need, until: S.t + 3 * MONTH, reward: worth(need * 40), text: `Carry ${fmt(need)} passengers` });
      }
    }

    // ---- problems and the operations centre ---------------------------------------------
    strain(r) { return Math.max(r.qa, r.qb) / (r.planes.length * C.model[r.m].seats); }
    problems() {
      const list = [];
      for (let i = 0; i < N; i++) {
        const c = this.city[i];
        if (!c || !this.pick[i]) continue;
        const full = c.wt / this.capOf(i);
        if (c.closed) list.push({ kind: 'closed', city: i, level: 0.5 });
        else if (full > 0.8) list.push({ kind: 'full', city: i, level: full });
      }
      for (const r of this.S.routes) {
        const s = this.strain(r);
        if (s > 1.6) list.push({ kind: 'queue', route: r, level: Math.min(1.5, s / 3) });
        else if (r.last.seats && r.last.rev < r.last.cost) list.push({ kind: 'loss', route: r, level: 0.4 });
      }
      return list.sort((a, b) => b.level - a.level);
    }
    bestFit(r) {
      // The next aircraft up that can fly this route and carries more people per month.
      const flow = (m) => m.seats / (r.km / m.speed + this.turnTime(m));
      const now = flow(C.model[r.m]);
      return this.S.models.map((id) => C.model[id]).filter((m) => m.range >= r.km && !m.fare && flow(m) > now * 1.2)
        .sort((a, b) => a.price - b.price)[0];
    }
    relieve(r, budget) {
      const add = this.planePrice(r.m);
      const blocked = [r.a, r.b].find((i) => this.slotsFree(i) < 1);
      const up = this.bestFit(r);
      if (up && (r.planes.length >= 3 || blocked != null) && this.swapPrice(r, up.id) <= budget) return this.swapModel(r, up.id).ok;
      if (blocked == null) return add <= budget && this.addPlane(r).ok;
      const cost = this.airportUpPrice(blocked);
      return cost != null && cost <= budget && this.upgradeAirport(blocked).ok;
    }
    manage(keep = this.S.ops.keep) {
      const { airports, planes } = this.S.ops;
      let acts = 0;
      for (const p of this.problems()) {
        if (acts >= 3) break;
        const budget = this.S.cash - keep;
        if (budget <= 0) break;
        if (p.kind === 'full' && airports) {
          const cost = this.airportUpPrice(p.city);
          if (cost != null && cost <= budget && this.upgradeAirport(p.city).ok) acts++;
        } else if (p.kind === 'queue' && planes) {
          const slots = Math.min(this.slotsFree(p.route.a), this.slotsFree(p.route.b));
          if ((slots > 0 || airports || this.bestFit(p.route)) && this.relieve(p.route, budget)) acts++;
        }
      }
    }
  }

  // How promising a home country is: the monthly profit its first small routes could make.
  Sim.homeMarket = (code) => {
    const sim = Sim.create({ start: code, seed: 1 }), o = sim.openAirports();
    let sum = 0;
    for (const a of o) for (const b of o) {
      if (a < b && dist(a, b) < C.MODELS[0].range) sum += Math.max(0, sim.forecast(a, b, 'sparrow').profit);
    }
    return sum;
  };

  g.Sim = Sim;
  Sim.TICK = TICK;
  Sim.BANKRUPT_DAYS = BANKRUPT_DAYS;
  Sim.fareKm = fareKm;
})(globalThis);
