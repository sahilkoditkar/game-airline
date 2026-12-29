// Panels, top bar and notices. Each view is a function that returns HTML; the open
// one is redrawn twice a second, and buttons carry their action in data-act.
(function (g) {
  'use strict';
  const W = g.World, C = g.Content, I = g.Icons, Sim = g.Sim;
  const { cities, countries } = W;

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => Math.round(n).toLocaleString('en-US');
  const short = (n) => (n >= 1e6 ? (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + 'M' : n >= 1e4 ? (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + 'K' : num(n));
  function money(n) {
    const a = Math.abs(n), sign = n < 0 ? '−' : '';
    if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(2)}B`;
    if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(a >= 1e8 ? 0 : a >= 1e7 ? 1 : 2)}M`;
    if (a >= 1e3) return `${sign}$${(a / 1e3).toFixed(0)}K`;
    return `${sign}$${a.toFixed(0)}`;
  }
  const signed = (n) => (n > 0 ? '+' : '') + money(n);
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const date = (t) => { const m = Math.floor(t / C.MONTH); return `${Math.floor(t % C.MONTH) + 1} ${MONTHS[m % 12]}, year ${Math.floor(m / 12) + 1}`; };
  const span = (m) => (m < 24 ? `${m} month${m === 1 ? '' : 's'}` : `${Math.floor(m / 12)} years${m % 12 ? ` ${m % 12} mo` : ''}`);
  const city = (i) => esc(cities[i].name);
  const land = (i) => esc(countries[cities[i].c].name);

  const btn = (act, label, { a = '', kind = '', off = false, note = '', price = null } = {}) =>
    `<button class="btn ${kind}" data-act="${act}" data-a="${esc(a)}" ${off ? 'aria-disabled="true"' : ''}><span>${label}${note ? `<small>${note}</small>` : ''}</span>${price != null ? `<b>${money(price)}</b>` : ''}</button>`;
  const meter = (label, value, now, max, tone) =>
    `<div class="meter"><div><span>${label}</span><b>${value}</b></div><i><u class="${tone || ''}" style="width:${Math.min(100, max ? now / max * 100 : 0).toFixed(1)}%"></u></i></div>`;
  const facts = (list) => `<dl class="facts">${list.map(([k, v, c]) => `<div><dt>${k}</dt><dd class="${c || ''}">${v}</dd></div>`).join('')}</dl>`;
  const head = (title, sub = '', code = '') =>
    `<header>${code ? `<em class="code">${esc(code)}</em>` : ''}<div><h2 tabindex="-1">${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div><button class="icon" data-act="close" aria-label="Close panel">${I.UI.close}</button></header>`;
  const tone = (x) => (x > 0.9 ? 'bad' : x > 0.6 ? 'warn' : 'good');

  class Ui {
    constructor(app) {
      this.app = app;
      this.view = null;
      this.sort = 'profit';
      this.find = '';
      this.order = 'price';
      this.$ = (id) => document.getElementById(id);
      this.panel = this.$('panel');
      this.toasts = this.$('news');
      this.last = '';
      document.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        if (b.getAttribute('aria-disabled') === 'true') return g.Audio2.play('no');
        this.act(b.dataset.act, b.dataset.a, b);
      });
      this.panel.addEventListener('pointerdown', () => { this.held = true; });
      addEventListener('pointerup', () => setTimeout(() => { this.held = false; }, 0));
      addEventListener('pointercancel', () => { this.held = false; });
      document.addEventListener('input', (e) => {
        if (e.target.id === 'find') { this.find = e.target.value; this.refresh(true); }
        if (e.target.id === 'keep') { this.sim.S.ops.keep = +e.target.value; this.$('keep-now').textContent = money(+e.target.value); }
      });
    }
    get sim() { return this.app.sim; }

    // ---- opening and drawing a view -----------------------------------------------
    show(type, id) {
      this.view = { type, id, armed: false };
      if (type === 'plan') this.view = { type, ...id };
      this.app.map.select = type === 'city' ? { city: id } : type === 'country' ? { country: id } : type === 'route' ? { route: id } : null;
      this.app.map.plan = type === 'plan' ? { from: id.from, to: id.to, fixed: true } : null;
      this.app.map.changed();
      this.last = '';
      this.panel.hidden = false;
      this.refresh(true);
      this.panel.querySelector('.body').scrollTop = 0;
      this.dock();
      this.app.layout();
      // On a phone the panel can land on top of what was just selected.
      const at = type === 'city' ? [id] : type === 'plan' ? [id.from, id.to] : type === 'route' ? [id.a, id.b] : type === 'country' ? [countries[id].cities[0]] : [];
      if (at.some((i) => this.app.map.covered(i))) this.app.map.fitCities(at, { max: Math.max(this.app.map.cam.z, 1) });
    }
    close() {
      this.view = null; this.panel.hidden = true; this.last = '';
      this.app.map.select = null; this.app.map.plan = null; this.app.map.changed();
      this.dock();
      this.app.layout();
    }
    dock() { document.querySelectorAll('#dock [data-a]').forEach((b) => b.setAttribute('aria-pressed', String(!!this.view && this.view.type === b.dataset.a))); }
    refresh(force) {
      if (!this.view || !this.sim || (this.held && !force)) return;
      const v = this.view;
      if (v.type === 'route' && !this.sim.S.routes.includes(v.id)) return this.close();
      const { top, body } = this['view_' + v.type](v);
      if (top !== this.lastTop || !this.last) {
        const typing = document.activeElement && document.activeElement.id === 'find';
        if (!typing || !this.last) this.panel.innerHTML = `${top}<div class="body"></div>`;
        this.lastTop = top;
        this.last = '';
      }
      if (body === this.last) return;
      const box = this.panel.querySelector('.body'), f = document.activeElement;
      const key = f && box.contains(f) && f.dataset.act ? [f.dataset.act, f.dataset.a] : null;
      if (f && f.id === 'keep') return;
      box.innerHTML = body;
      this.last = body;
      if (key) { const again = [...box.querySelectorAll('[data-act]')].find((b) => b.dataset.act === key[0] && b.dataset.a === key[1]); if (again) again.focus({ preventScroll: true }); }
    }

    // ---- views ---------------------------------------------------------------------------
    view_city({ id: i }) {
      const s = this.sim, a = s.city[i], c = cities[i];
      const top = head(city(i), `${land(i)} · ${c.pop < 1 ? num(c.pop * 1e6) : c.pop.toFixed(1) + 'M'} people`, c.id);
      if (!a) {
        const p = s.airportPrice(i);
        return { top, body: `<p>You hold a licence for ${land(i)}, but this city has no airport of yours yet.</p>${btn('airport', 'Open airport', { a: i, kind: 'go', price: p, off: !s.can(p) })}` };
      }
      const cap = s.capOf(i), used = s.slotsUsed(i), slots = s.slotsOf(i), up = s.airportUpPrice(i), next = C.AIRPORTS[a.lv + 1];
      const routes = s.routesAt(i).sort((p, q) => s.strain(q) - s.strain(p));
      const event = s.S.effects.find((e) => (e.type === 'demand' && (e.city === i || e.country === c.c)));
      const shut = s.S.effects.find((e) => e.type === 'closed' && e.city === i);
      const wish = s.wishlist(i, 6);
      return { top, body: `
        ${shut ? `<p class="note bad">${esc(shut.why)}: closed for ${Math.ceil(shut.until - s.S.t)} more days. Aircraft wait at the gate.</p>` : ''}
        ${event ? `<p class="note good">${esc(event.label)}: extra passengers for ${Math.ceil(event.until - s.S.t)} more days.</p>` : ''}
        ${meter('People waiting', `${num(a.wt)} of ${num(cap)}`, a.wt, cap, tone(a.wt / cap))}
        ${meter('Aircraft slots', `${used} of ${slots}`, used, slots, used >= slots ? 'warn' : 'ink')}
        ${btn('plan-from', 'New route from here', { a: i, kind: 'go', off: used >= slots })}
        ${up != null ? btn('upgrade', `Upgrade to ${next.name.toLowerCase()}`, { a: i, price: up, off: !s.can(up), note: `Room for ${num(next.cap * (1 + 0.15 * s.tech('term')))} people and ${next.slots} aircraft` }) : '<p class="note">This is as big as airports get.</p>'}
        ${facts([['Arrived last month', num(a.last.in)], ['Left last month', num(a.last.out)], ['Turned away', num(a.last.lost + a.cur.lost), a.last.lost + a.cur.lost ? 'bad' : '']])}
        <h3>Routes</h3>
        ${routes.length ? `<ul class="list">${routes.map((r) => this.routeRow(r, r.a === i ? r.b : r.a)).join('')}</ul>` : '<p class="quiet">Nothing flies here yet. People will only come once there is somewhere to go.</p>'}
        ${wish.length ? `<h3>Where people here want to go</h3><ul class="list">${wish.map((d) => `<li><button data-act="plan" data-a="${i},${d}"><span>${city(d)}<small>${land(d)}</small></span><b>${num(W.dist(i, d))} km</b></button></li>`).join('')}</ul>` : ''}` };
    }
    routeRow(r, to) {
      const s = this.sim, st = s.strain(r), wait = r.qa + r.qb;
      const label = to != null ? city(to) : `${city(r.a)} – ${city(r.b)}`;
      return `<li><button data-act="route" data-a="${r.id}"><span>${label}<small>${r.planes.length} × ${C.model[r.m].name}</small></span><b class="${st > 1.6 ? 'bad' : ''}">${num(wait)} waiting</b></button></li>`;
    }

    view_country({ id: c }) {
      const s = this.sim, k = countries[c], open = s.S.open.includes(c);
      const top = head(esc(k.name), W.REGIONS[k.region]);
      if (open) {
        return { top, body: `<ul class="list">${k.cities.map((i) => (s.city[i]
          ? `<li><button data-act="city" data-a="${i}"><span>${city(i)}<small>${C.AIRPORTS[s.city[i].lv].name}</small></span><b>${num(s.city[i].wt)} waiting</b></button></li>`
          : `<li class="buy"><span>${city(i)}<small>${cities[i].pop.toFixed(1)}M people</small></span>${btn('airport', 'Open', { a: i, price: s.airportPrice(i), off: !s.can(s.airportPrice(i)) })}</li>`)).join('')}</ul>` };
      }
      const price = s.countryPrice(c), first = k.cities[0];
      const near = s.openAirports().sort((a, b) => W.dist(a, first) - W.dist(b, first))[0], km = W.dist(near, first);
      const fit = C.MODELS.find((m) => m.range >= km && s.S.models.includes(m.id));
      const short = s.S.cash < price ? price - s.S.cash : 0;
      return { top, body: `
        ${facts([['Cities', k.cities.length], ['People in them', `${k.pop.toFixed(1)}M`], ['Travel demand', k.value > 12 ? 'Huge' : k.value > 5 ? 'High' : k.value > 2 ? 'Medium' : 'Low']])}
        <p>${city(first)} is ${num(km)} km from ${city(near)}. ${fit ? `Your ${fit.name} can fly that.` : '<strong>None of your aircraft can fly that far yet.</strong>'}</p>
        ${btn('country', `Open ${esc(k.name)}`, { a: c, kind: 'go', price, off: !s.can(price), note: `Includes an airport in ${city(first)}` })}
        ${short ? `<p class="quiet">You need ${money(short)} more.</p>` : ''}
        ${fit ? btn('plan', `Open and fly from ${city(near)}`, { a: `${near},${first}` }) : ''}
        ${k.cities.length > 1 ? `<h3>Airports you could add</h3><p class="quiet">${k.cities.slice(1).map(city).join(', ')}</p>` : ''}` };
    }

    planCost(p) {
      const s = this.sim, c = cities[p.to].c, rows = [];
      const needLand = !s.S.open.includes(c), free = needLand && countries[c].cities[0] === p.to;
      if (needLand) rows.push([`Open ${esc(countries[c].name)}`, s.countryPrice(c)]);
      if (!s.city[p.to] && !free) rows.push([`Airport in ${city(p.to)}`, s.airportPrice(p.to, needLand ? 1 : 0)]);
      rows.push(['Route rights', s.routePrice(p.from, p.to)]);
      rows.push([`${p.n} × ${C.model[p.m].name}`, p.n * s.planePrice(p.m)]);
      return { rows, total: rows.reduce((t, r) => t + r[1], 0), needLand };
    }
    planProblem(p) {
      const s = this.sim, km = W.dist(p.from, p.to);
      if (s.routeBetween(p.from, p.to)) return 'You already fly this route.';
      if (!s.S.models.some((m) => C.model[m].range >= km)) {
        const m = C.MODELS.find((x) => x.range >= km && s.modelAllowed(x.id));
        return m ? `Too far for your aircraft. The ${m.name} could do it: develop it in the hangar.` : 'No aircraft can fly this far. Connect through a city in between.';
      }
      if (s.slotsFree(p.from) < p.n) return `${city(p.from)} has no free aircraft slots. Upgrade the airport first.`;
      if (s.city[p.to] && s.slotsFree(p.to) < p.n) return `${city(p.to)} has no free aircraft slots. Upgrade the airport first.`;
      return null;
    }
    bestModel(from, to) {
      const s = this.sim, km = W.dist(from, to);
      const fit = s.S.models.filter((m) => C.model[m].range >= km);
      const score = (m) => s.forecast(from, to, m).profit / (s.planePrice(m) + s.routePrice(from, to));
      return fit.sort((a, b) => score(b) - score(a))[0] || C.MODELS.find((m) => m.range >= km)?.id || 'albatross';
    }
    openPlan(from, to) { this.show('plan', { from, to, m: this.bestModel(from, to), n: 1 }); }
    view_plan(p) {
      const s = this.sim, km = W.dist(p.from, p.to), bad = this.planProblem(p), f = s.forecast(p.from, p.to, p.m, p.n), cost = this.planCost(p);
      const top = head(`${city(p.from)} – ${city(p.to)}`, `New route · ${num(km)} km`);
      const dupe = s.routeBetween(p.from, p.to);
      if (bad) return { top, body: `<p class="note bad">${bad}</p>${dupe ? btn('route', 'See this route', { a: dupe.id }) : ''}${/hangar/.test(bad) ? btn('view', 'Go to the hangar', { a: 'hangar' }) : ''}${/slots/.test(bad) ? btn('city', 'See the airport', { a: s.slotsFree(p.from) < p.n ? p.from : p.to }) : ''}` };
      const models = s.S.models.filter((m) => C.model[m].range >= km);
      const months = f.profit > 0 ? Math.ceil(cost.total / f.profit) : null;
      return { top, body: `
        <div class="pick">${models.map((m) => `<button data-act="plan-model" data-a="${m}" aria-pressed="${m === p.m}">${I.plane(C.model[m].shape)}<span>${C.model[m].name}<small>${C.model[m].seats} seats</small></span></button>`).join('')}</div>
        <div class="step"><span>Aircraft</span><button class="icon" data-act="plan-n" data-a="-1" aria-label="One less aircraft" ${p.n < 2 ? 'aria-disabled="true"' : ''}>${I.UI.minus}</button><b>${p.n}</b><button class="icon" data-act="plan-n" data-a="1" aria-label="One more aircraft" ${p.n > 4 ? 'aria-disabled="true"' : ''}>${I.UI.plus}</button></div>
        <h3>Forecast</h3>
        ${facts([['Demand a month', num(f.wants)], ['Seats a month', num(f.seats)], ['Profit a month', signed(f.profit), f.profit < 0 ? 'bad' : 'good']])}
        <p class="quiet">${f.profit <= 0 ? 'Too few people want this trip for these aircraft to pay their way.' : f.wants > f.seats * 1.3 ? 'More people want to fly than you have seats. Consider bigger or more aircraft.' : `Pays for itself in about ${span(months)}.`}</p>
        <h3>Cost</h3>
        <table>${cost.rows.map(([k, v]) => `<tr><td>${k}</td><td>${money(v)}</td></tr>`).join('')}</table>
        ${btn('plan-go', 'Start flying', { kind: 'go', price: cost.total, off: !s.can(cost.total) })}
        ${s.can(cost.total) ? '' : `<p class="quiet">You need ${money(cost.total - s.S.cash)} more.</p>`}` };
    }

    view_route(v) {
      const r = v.id, s = this.sim, m = C.model[r.m], price = s.planePrice(r.m);
      const top = head(`${city(r.a)} – ${city(r.b)}`, `${num(r.km)} km`);
      const load = r.last.seats ? r.last.pax / r.last.seats : null, profit = r.last.rev - r.last.cost - r.planes.length * m.price * 0.012 * s.priceMult;
      const st = s.strain(r), blocked = [r.a, r.b].find((i) => s.slotsFree(i) < 1);
      const others = s.S.models.filter((x) => x !== r.m && C.model[x].range >= r.km);
      const seats = r.planes.length * m.seats;
      return { top, body: `
        <div class="craft">${I.plane(m.shape, s.S.color)}<div><b>${r.planes.length} × ${m.name}</b><small>${m.seats} seats · ${m.kind.toLowerCase()}</small></div>
          <button class="icon" data-act="plane-sell" aria-label="Sell one aircraft for ${money(price / 2)}" title="Sell one for ${money(price / 2)}" ${r.planes.length < 2 ? 'aria-disabled="true"' : ''}>${I.UI.minus}</button>
          <button class="icon go" data-act="plane-add" aria-label="Buy one more aircraft for ${money(price)}" title="Buy one for ${money(price)}" ${!s.can(price) || blocked != null ? 'aria-disabled="true"' : ''}>${I.UI.plus}</button></div>
        <p class="quiet">One more costs ${money(price)}. ${blocked != null ? `<strong>${city(blocked)} has no free slots.</strong> <button class="link" data-act="city" data-a="${blocked}">Upgrade it</button>` : ''}</p>
        ${st > 1.6 ? '<p class="note warn">People are queueing faster than you carry them. Add aircraft or use a bigger type.</p>' : ''}
        ${meter(`Waiting in ${city(r.a)}`, num(r.qa), r.qa, seats * 2, tone(r.qa / seats / 2))}
        ${meter(`Waiting in ${city(r.b)}`, num(r.qb), r.qb, seats * 2, tone(r.qb / seats / 2))}
        <h3>Last month</h3>
        ${facts([['Passengers', num(r.last.pax)], ['Seats filled', load == null ? '–' : `${Math.round(load * 100)}%`, load != null && load < 0.5 ? 'bad' : ''], ['Profit', load == null ? '–' : signed(profit), load == null ? '' : profit < 0 ? 'bad' : 'good']])}
        ${others.length ? `<h3>Change aircraft type</h3><ul class="list">${others.map((x) => { const q = s.swapPrice(r, x), n = C.model[x]; return `<li class="buy"><span>${n.name}<small>${n.seats} seats · ${num(n.speed / 250 * 900)} km/h</small></span>${btn('swap', q > 0 ? 'Swap' : 'Swap, get', { a: x, price: Math.abs(q), off: q > 0 && !s.can(q) })}</li>`; }).join('')}</ul>` : ''}
        ${btn('route-close', v.armed ? `Really close it? You get ${money(r.planes.length * price / 2)} back` : 'Close this route', { kind: v.armed ? 'danger' : 'plain' })}` };
    }

    view_routes() {
      const s = this.sim, key = { profit: (r) => r.last.rev - r.last.cost, wait: (r) => s.strain(r), weak: (r) => (r.last.seats ? r.last.cost - r.last.rev : -1e12) }[this.sort];
      const list = s.S.routes.slice().sort((a, b) => key(b) - key(a));
      const top = `${head('Routes', `${list.length} route${list.length === 1 ? '' : 's'}, ${s.fleet()} aircraft`)}
        <div class="tabs">${[['profit', 'Profit'], ['weak', 'Weakest'], ['wait', 'Busiest']].map(([k, n]) => `<button data-act="sort" data-a="${k}" aria-pressed="${this.sort === k}">${n}</button>`).join('')}</div>`;
      return { top, body: list.length ? `<ul class="list">${list.slice(0, 200).map((r) => {
        const p = r.last.rev - r.last.cost, st = s.strain(r);
        return `<li><button data-act="route" data-a="${r.id}"><span>${city(r.a)} – ${city(r.b)}<small>${r.planes.length} × ${C.model[r.m].name} · ${r.last.seats ? `${Math.round(r.last.pax / r.last.seats * 100)}% full` : 'new'}${st > 1.6 ? ' · <strong class="bad">queues</strong>' : ''}</small></span><b class="${p < 0 ? 'bad' : ''}">${r.last.seats ? signed(p) : '–'}</b></button></li>`;
      }).join('')}</ul>` : '<p class="quiet">No routes yet. Drag from one airport to another on the map to open the first.</p>' };
    }

    view_world() {
      const s = this.sim, S = s.S, q = this.find.trim().toLowerCase();
      const top = `${head('World', `${S.open.length} of ${countries.length} countries open`)}
        <div class="tabs"><input id="find" type="search" placeholder="Find a country or city" aria-label="Find a country or city" value="${esc(this.find)}" autocomplete="off">
        ${[['price', 'Cheapest'], ['near', 'Nearest']].map(([k, n]) => `<button data-act="order" data-a="${k}" aria-pressed="${this.order === k}">${n}</button>`).join('')}</div>`;
      const mine = s.openAirports(), gap = new Map();
      for (const c of countries) { let d = 1e9; for (const i of mine) d = Math.min(d, W.dist(i, c.cities[0])); gap.set(c.i, d); }
      const match = (c) => !q || c.name.toLowerCase().includes(q) || c.cities.some((i) => cities[i].name.toLowerCase().includes(q) || cities[i].id.toLowerCase() === q);
      const shut = countries.filter((c) => !S.open.includes(c.i) && match(c)).sort((a, b) => (this.order === 'near' ? gap.get(a.i) - gap.get(b.i) : s.countryPrice(a.i) - s.countryPrice(b.i)));
      const open = countries.filter((c) => S.open.includes(c.i) && match(c)).sort((a, b) => b.value - a.value);
      const reach = Math.max(...S.models.map((m) => C.model[m].range));
      const row = (c) => `<li><button data-act="see-country" data-a="${c.i}"><span>${esc(c.name)}<small>${S.open.includes(c.i) ? `${c.cities.filter((i) => s.city[i]).length} of ${c.cities.length} airports open` : `${c.cities.length} ${c.cities.length === 1 ? 'city' : 'cities'} · ${num(gap.get(c.i))} km away${gap.get(c.i) > reach ? ', out of range' : ''}`}</small></span>${S.open.includes(c.i) ? '' : `<b class="${S.cash >= s.countryPrice(c.i) ? 'good' : ''}">${money(s.countryPrice(c.i))}</b>`}</button></li>`;
      const regions = Object.entries(W.REGIONS).map(([k, n]) => { const all = countries.filter((c) => c.region === k), got = all.filter((c) => S.open.includes(c.i)).length; return meter(n, `${got} of ${all.length}`, got, all.length, 'ink'); }).join('');
      return { top, body: `${shut.length ? `<h3>Not open yet</h3><ul class="list">${shut.slice(0, q ? 60 : 40).map(row).join('')}</ul>` : ''}
        ${open.length ? `<h3>Open</h3><ul class="list">${open.map(row).join('')}</ul>` : ''}${!shut.length && !open.length ? '<p class="quiet">No match.</p>' : ''}${q ? '' : `<h3>By region</h3>${regions}`}` };
    }

    view_hangar() {
      const s = this.sim;
      return { top: head('Hangar', 'Develop a type once, then use it on any route'), body: C.MODELS.filter((m) => s.modelAllowed(m.id)).map((m) => {
        const own = s.S.models.includes(m.id), cost = s.modelPrice(m.id), n = s.S.routes.reduce((t, r) => t + (r.m === m.id ? r.planes.length : 0), 0);
        return `<article class="model ${own ? '' : 'locked'}">${I.plane(m.shape, own ? s.S.color : '#7d969e')}<div><h3>${m.name}</h3><p>${m.kind}${m.fare ? ', double fares' : ''}</p>
          <dl><div><dt>Seats</dt><dd>${m.seats}</dd></div><div><dt>Range</dt><dd>${num(m.range)} km</dd></div><div><dt>Speed</dt><dd>${num(m.speed / 250 * 900)} km/h</dd></div><div><dt>Each</dt><dd>${money(s.planePrice(m.id))}</dd></div></dl>
          ${own ? `<p class="quiet">${n ? `${n} in service` : 'Ready to order from any route'}</p>` : btn('develop', 'Develop', { a: m.id, price: cost, off: !s.can(cost), kind: 'go' })}</div></article>`;
      }).join('') };
    }

    view_hq() {
      const s = this.sim, S = s.S, o = S.ops;
      return { top: head('Headquarters', 'Upgrades that help your whole network'), body: `
        <h3>Ticket prices</h3>
        <div class="tabs wide">${C.FARES.map((f) => `<button data-act="fare" data-a="${f.id}" aria-pressed="${S.fare === f.id}">${f.name}</button>`).join('')}</div>
        <p class="quiet">${C.FARES.find((f) => f.id === S.fare).text}.</p>
        <h3>Upgrades</h3>
        <ul class="list">${C.TECH.map((t) => { const l = s.tech(t.id), p = s.techPrice(t.id); return `<li class="buy"><span>${t.name}<small>${t.text} ${t.step} per level</small><i class="pips" aria-label="Level ${l} of ${t.max}">${Array.from({ length: t.max }, (_, k) => `<u class="${k < l ? 'on' : ''}"></u>`).join('')}</i></span>${p == null ? '<b class="good">Complete</b>' : btn('tech', 'Buy', { a: t.id, price: p, off: !s.can(p) })}</li>`; }).join('')}</ul>
        <h3>Operations centre</h3>
        ${o.owned ? `<p class="quiet">Your managers watch every airport and route, and spend money to keep them moving.</p>
          <label class="switch"><input type="checkbox" data-act="ops" data-a="airports" ${o.airports ? 'checked' : ''}><span>Upgrade crowded airports</span></label>
          <label class="switch"><input type="checkbox" data-act="ops" data-a="planes" ${o.planes ? 'checked' : ''}><span>Add aircraft where people queue</span></label>
          <label class="range"><span>Always keep <b id="keep-now">${money(o.keep)}</b> in cash</span><input id="keep" type="range" min="0" max="20000000" step="250000" value="${o.keep}"></label>`
        : `<p>Hire managers who upgrade crowded airports and add aircraft for you, within a budget you set.</p>${btn('ops-buy', 'Set up', { price: s.opsPrice(), off: !s.can(s.opsPrice()), kind: 'go' })}`}` };
    }

    view_finance() {
      const s = this.sim, S = s.S, h = S.hist, last = h[h.length - 1], cur = S.cur, room = s.loanLimit() - S.loan;
      const step = Math.max(250e3, Math.round(s.loanLimit() / 4 / 5e4) * 5e4);
      const row = (k, f, strong) => `<tr class="${strong ? 'sum' : ''}"><td>${k}</td><td>${last ? money(f(last)) : '–'}</td><td>${money(f(cur))}</td></tr>`;
      return { top: head('Finance', `Fuel at ${Math.round(S.fuel * 100)}% of its normal price${S.hedge > S.t ? ' (capped)' : ''}`), body: `
        ${facts([['Cash', money(S.cash), S.cash < 0 ? 'bad' : ''], ['Debt', money(S.loan)], ['Best month', money(S.bestMonth)]])}
        <h3>Monthly profit</h3>${this.chart(h.slice(-24))}
        <table><tr><th></th><th>Last month</th><th>This month</th></tr>
          ${row('Tickets', (m) => m.fares)}${row('Fuel and crew', (m) => -m.fuel)}${row('Airports', (m) => -m.airports)}${row('Aircraft upkeep', (m) => -m.fleet)}${row('Interest', (m) => -m.interest)}
          ${row('Profit', (m) => m.fares - m.fuel - m.airports - m.fleet - m.interest, true)}${row('Rewards and events', (m) => m.rewards)}${row('Invested', (m) => -m.spend)}</table>
        <p class="quiet">Upkeep and interest are paid on the last day of the month.</p>
        <h3>Bank</h3><p>You can borrow up to ${money(s.loanLimit())} at 1% a month. The limit grows with your investments.</p>
        <div class="pair">${btn('borrow', 'Borrow', { a: step, price: Math.min(step, Math.max(0, room)), off: room <= 0 })}${btn('repay', 'Repay', { a: step, price: Math.min(step, S.loan), off: S.loan <= 0 || S.cash < Math.min(step, S.loan) })}</div>` };
    }
    chart(h) {
      if (h.length < 2) return '<p class="quiet">The chart begins after two full months.</p>';
      const v = h.map((m) => m.profit), hi = Math.max(0, ...v), lo = Math.min(0, ...v), range = hi - lo || 1, zero = hi / range * 100;
      return `<figure class="chart" role="img" aria-label="Profit in each of the last ${h.length} months, latest ${money(v[v.length - 1])}">
        <figcaption><span>${money(hi)}</span>${lo < 0 ? `<span>${money(lo)}</span>` : '<span>$0</span>'}</figcaption>
        <div style="--zero:${zero}%">${h.map((m) => { const y = Math.abs(m.profit) / range * 100; return `<span data-tip="${MONTHS[(m.month - 1) % 12]}, year ${Math.floor((m.month - 1) / 12) + 1}: ${money(m.profit)}"><u class="${m.profit < 0 ? 'neg' : ''}" style="${m.profit < 0 ? `top:${zero}%` : `bottom:${100 - zero}%`};height:${Math.max(1, y)}%"></u></span>`; }).join('')}</div></figure>`;
    }

    view_goals() {
      const s = this.sim, S = s.S;
      const bar = (q) => { const now = Math.max(0, q.now(s)), show = q.money ? money : q.need >= 1e5 ? short : num; return meter(q.text, `${show(Math.min(now, q.need))} of ${show(q.need)}`, now, q.need, now >= q.need ? 'good' : 'ink'); };
      const contracts = S.contracts.length ? S.contracts.map((k) => {
        const left = Math.ceil(k.until - S.t);
        return `<article class="deal"><div><b>${esc(k.text)}</b><strong class="good">${money(k.reward)}</strong></div>${k.need > 1 ? meter(`${left} days left`, `${num(Math.max(0, k.have))} of ${num(k.need)}`, k.have, k.need, 'ink') : `<p class="quiet">${left} days left. Any number of changes counts.</p>`}${k.type === 'link' ? btn('plan', 'Plan a direct route', { a: `${k.a},${k.city}` }) : k.type === 'airlift' ? btn('city', `Go to ${city(k.city)}`, { a: k.city }) : ''}</article>`;
      }).join('') : `<p class="quiet">${S.sandbox ? 'No contracts in the sandbox.' : 'Nothing on offer. New contracts arrive every month or two.'}</p>`;
      if (s.scen) {
        const left = Math.max(0, s.scen.deadline - Math.floor(S.t / C.MONTH));
        return { top: head(s.scen.name, `${span(left)} left`), body: `<p>${s.scen.text}</p>${s.scen.goals.map(bar).join('')}
          <p class="quiet">Finish within ${span(s.scen.stars[0])} for three stars, ${span(s.scen.stars[1])} for two.</p><h3>Contracts</h3>${contracts}` };
      }
      const todo = C.GOALS.filter((q) => !S.goals[q.id]), done = C.GOALS.filter((q) => S.goals[q.id]);
      return { top: head('Goals', `${done.length} of ${C.GOALS.length} complete`), body: `<h3>Contracts</h3>${contracts}
        <h3>Next goals</h3>${S.sandbox ? '<p class="quiet">The sandbox has no goals. Build what you like.</p>' : todo.slice(0, 5).map((q) => `<article class="deal"><div><b>${q.name}</b><strong class="good">${money(q.reward)}</strong></div>${bar(q)}</article>`).join('')}
        ${done.length ? `<h3>Complete</h3><ul class="done">${done.map((q) => `<li>${I.UI.check}${q.name}</li>`).join('')}</ul>` : ''}` };
    }

    view_menu() {
      const a = this.app.settings;
      return { top: head('Menu', esc(this.sim.S.name)), body: `
        <label class="switch"><input type="checkbox" data-act="set" data-a="sound" ${a.sound ? 'checked' : ''}><span>Sound effects</span></label>
        <label class="switch"><input type="checkbox" data-act="set" data-a="music" ${a.music ? 'checked' : ''}><span>Music</span></label>
        <label class="switch"><input type="checkbox" data-act="set" data-a="coach" ${a.coach ? 'checked' : ''}><span>Tips for new players</span></label>
        ${btn('help', 'How to play')}${btn('save', 'Save now', { note: 'The game also saves itself every 20 seconds' })}${btn('quit', 'Save and go to the title screen')}
        <h3>Keyboard</h3><table class="keys"><tr><td>Space</td><td>Pause</td></tr><tr><td>1 2 3</td><td>Speed</td></tr><tr><td>+ −</td><td>Zoom</td></tr><tr><td>Arrow keys</td><td>Move the map</td></tr><tr><td>Esc</td><td>Close or cancel</td></tr></table>
        <p class="quiet">Borders from Natural Earth. City locations from GeoNames, CC BY 4.0. The aircraft are fictional.</p>` };
    }

    // ---- top bar, alerts and notices ------------------------------------------------------------
    hud() {
      const s = this.sim, S = s.S, set = (id, v) => { const e = this.$(id); if (e.textContent !== v) e.textContent = v; };
      const last = S.hist[S.hist.length - 1];
      set('h-cash', money(S.cash)); this.$('h-cash').classList.toggle('bad', S.cash < 0);
      set('h-net', last ? `${signed(last.profit)} last month` : 'First month');
      set('h-pax', short(S.pax)); set('h-rep', `${Math.round(S.rep)}%`); this.$('h-rep').classList.toggle('bad', S.rep < 40);
      set('h-land', `${S.open.length}`); set('h-fuel', `${Math.round(S.fuel * 100)}%`); this.$('h-fuel').classList.toggle('bad', S.fuel > 1.3);
      set('h-date', date(S.t));
      const news = S.contracts.length; const badge = this.$('goal-badge'); badge.hidden = !news; if (news) badge.textContent = news;
    }
    alerts() {
      const s = this.sim, box = this.$('alerts');
      const all = s.problems(), losing = all.filter((p) => p.kind === 'loss');
      const list = all.filter((p) => p.kind !== 'loss').slice(0, innerWidth < 760 ? 2 : 4).map((p) => {
        if (p.kind === 'full') return ['bad', `city" data-a="${p.city}`, `${city(p.city)} is ${Math.min(130, Math.round(p.level * 100))}% full`];
        if (p.kind === 'closed') return ['quiet', `city" data-a="${p.city}`, `${city(p.city)} is closed`];
        return ['warn', `route" data-a="${p.route.id}`, `Queues: ${city(p.route.a)} – ${city(p.route.b)}`];
      });
      if (losing.length && list.length < 4) {
        const r = losing[0].route;
        list.push(losing.length > 1 ? ['quiet', 'weak" data-a="', `${losing.length} routes are losing money`] : ['quiet', `route" data-a="${r.id}`, `Losing money: ${city(r.a)} – ${city(r.b)}`]);
      }
      if (s.S.red > 0) list.unshift(['bad', 'view" data-a="finance', `Overdrawn: ${Math.max(0, Sim.BANKRUPT_DAYS - s.S.red)} days left`]);
      const html = list.map(([k, act, text]) => `<button class="${k}" data-act="${act}">${I.UI.warn}${text}</button>`).join('');
      if (html !== this.lastAlerts && !this.held) { box.innerHTML = html; this.lastAlerts = html; }
    }
    toast(text, kind = 'info', focus = null) {
      const b = document.createElement(focus ? 'button' : 'div');
      b.className = `toast ${kind}`; b.innerHTML = text;
      if (focus) b.onclick = () => { b.remove(); if (focus.city != null) { this.app.map.goTo(focus.city); this.show('city', focus.city); if (!this.sim.city[focus.city]) this.show('country', cities[focus.city].c); } if (focus.panel) this.show(focus.panel); };
      this.toasts.prepend(b);
      while (this.toasts.children.length > 4) this.toasts.lastChild.remove();
      setTimeout(() => b.classList.add('out'), 7000); setTimeout(() => b.remove(), 7500);
    }

    // ---- actions -----------------------------------------------------------------------------------
    did(result, sound = 'buy') {
      if (result.ok) g.Audio2.play(sound); else { g.Audio2.play('no'); this.toast(esc(result.why), 'bad'); }
      this.app.map.changed(); this.app.map.routesDirty = true;
      this.hud(); this.refresh(true);
      return result.ok;
    }
    act(name, a, el) {
      const s = this.sim, app = this.app, v = this.view;
      const route = () => s.S.routes.find((r) => r.id === +a);
      const tap = () => g.Audio2.play('tap');
      switch (name) {
        case 'close': tap(); return this.close();
        case 'view': tap(); return v && v.type === a ? this.close() : this.show(a);
        case 'city': tap(); if (app.map.cam.z < 1.2 || !el.closest('#panel')) app.map.goTo(+a); return this.show('city', +a);
        case 'see-country': tap(); app.map.fitCities(countries[+a].cities, { max: 2.2 }); return this.show('country', +a);
        case 'route': { const r = route(); if (!r) return; tap(); app.map.fitCities([r.a, r.b]); return this.show('route', r); }
        case 'country': { const ok = this.did(s.buyCountry(+a), 'country'); if (ok) { app.map.goTo(countries[+a].cities[0]); this.show('city', countries[+a].cities[0]); } return; }
        case 'airport': if (this.did(s.buyAirport(+a), 'country') && v && v.type === 'city') this.show('city', +a); return;
        case 'upgrade': return this.did(s.upgradeAirport(+a));
        case 'plan-from': tap(); app.map.startPlan(+a); return;
        case 'plan': { tap(); const [f, t] = a.split(',').map(Number); app.map.fitCities([f, t]); return this.openPlan(f, t); }
        case 'plan-cancel': tap(); return app.map.endPlan(false);
        case 'plan-model': tap(); v.m = a; return this.refresh(true);
        case 'plan-n': tap(); v.n = Math.max(1, Math.min(5, v.n + +a)); return this.refresh(true);
        case 'plan-go': return this.launch(v);
        case 'plane-add': return this.did(s.addPlane(v.id));
        case 'plane-sell': return this.did(s.sellPlane(v.id));
        case 'swap': return this.did(s.swapModel(v.id, a));
        case 'route-close': if (!v.armed) { tap(); v.armed = true; return this.refresh(true); } s.closeRoute(v.id); this.did({ ok: true }); return this.close();
        case 'weak': tap(); this.sort = 'weak'; return this.show('routes');
        case 'sort': tap(); this.sort = a; return this.refresh(true);
        case 'order': tap(); this.order = a; return this.refresh(true);
        case 'develop': return this.did(s.buyModel(a), 'goal');
        case 'tech': return this.did(s.buyTech(a));
        case 'fare': tap(); s.setFare(a); return this.refresh(true);
        case 'ops-buy': return this.did(s.buyOps(), 'goal');
        case 'ops': s.S.ops[a] = el.checked; return;
        case 'borrow': return this.did(s.borrow(+a));
        case 'repay': return this.did(s.repay(Math.min(+a, s.S.loan)));
        case 'set': return app.set(a, el.checked);
        default: return app.act(name, a, el);
      }
    }
    launch(p) {
      const s = this.sim, c = cities[p.to].c, cost = this.planCost(p);
      if (!s.can(cost.total)) return this.did(s.fail('Not enough cash'));
      if (this.planProblem(p)) return this.refresh(true);
      if (cost.needLand) s.buyCountry(c);
      if (!s.city[p.to]) s.buyAirport(p.to);
      const r = s.openRoute(p.from, p.to, p.m, p.n);
      if (this.did(r, 'route')) this.show('route', r.route);
    }
  }

  Object.assign(Ui, { money, num, short, signed, date, span, esc, btn, meter });
  g.UI = Ui;
})(globalThis);
