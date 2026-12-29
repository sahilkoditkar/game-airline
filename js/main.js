// Ties everything together: the loop, saves, title screens, tips and dialogs.
(function (g) {
  'use strict';
  const W = g.World, C = g.Content, I = g.Icons, Sim = g.Sim, UI = g.UI;
  const { cities, countries } = W;
  const { money, esc, span, btn } = UI;
  const $ = (id) => document.getElementById(id);
  const SPEEDS = [0, 1, 2.5, 6];

  // Storage can be blocked (private windows, embedded pages), so never let it break play.
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem('contrail.' + k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem('contrail.' + k, JSON.stringify(v)); return true; } catch { return false; } },
    del(k) { try { localStorage.removeItem('contrail.' + k); } catch { /* nothing to remove */ } },
  };

  const app = {
    sim: null, id: null, speed: 1, was: 1, playing: false, acc: 0,
    settings: { sound: true, music: false, coach: true, ...store.get('settings', {}) },
    form: { name: 'Contrail Air', color: '#e0263c', start: 'DE', diff: 'normal' },
  };

  // ---- title-screen demo ---------------------------------------------------------------------
  const DEMO = 'LHR-JFK LHR-CDG CDG-FCO LHR-DXB DXB-BOM BOM-DEL DEL-PEK PEK-HND HND-LAX LAX-JFK JFK-MIA MIA-GRU GRU-EZE GRU-LIS LIS-LHR CDG-CAI CAI-NBO NBO-JNB JNB-LAD LAD-LIS DXB-SIN SIN-SYD SYD-AKL SIN-HKG HKG-HND HKG-BKK BKK-DEL LAX-MEX MEX-BOG BOG-LIM LIM-SCL SCL-EZE LAX-HNL HNL-SYD YVR-LAX YYZ-JFK YYZ-LHR SVO-LHR SVO-IST IST-DXB LOS-LHR LOS-JNB ICN-HND MNL-HKG CGK-SIN PER-SIN PER-JNB KEF-LHR KEF-YYZ DXB-JNB HND-ANC ANC-SEA SEA-ORD ORD-LHR CPT-GRU HEL-HND CDG-DSS DSS-GRU'.split(' ');
  function demo() {
    const sim = Sim.create({ start: 'GB', seed: 7, sandbox: true });
    for (const pair of DEMO) {
      const [a, b] = pair.split('-').map((k) => W.byIata[k].i);
      for (const i of [a, b]) {
        if (!sim.S.open.includes(cities[i].c)) sim.openCountry(cities[i].c, 0);
        if (!sim.city[i]) sim.newAirport(i);
        sim.city[i].lv = 5;
      }
      const m = ['heron', 'condor', 'albatross'].find((x) => C.model[x].range >= W.dist(a, b));
      sim.openRoute(a, b, m, 2);
    }
    for (let i = 0; i < 260; i++) sim.step();
    sim.S.open = countries.map((c) => c.i);
    return sim;
  }

  // ---- saves ------------------------------------------------------------------------------------
  const saves = () => store.get('saves', []);
  function save() {
    if (!app.playing || !app.sim) return false;
    const S = app.sim.S;
    const entry = { id: app.id, name: S.name, color: S.color, mode: S.scen ? C.SCENARIOS.find((x) => x.id === S.scen).name : S.sandbox ? 'Sandbox' : C.DIFFICULTY[S.diff].name,
      cash: S.cash, land: S.open.length, t: S.t, at: Date.now() };
    const list = [entry, ...saves().filter((x) => x.id !== app.id)];
    for (const old of list.splice(8)) store.del('game.' + old.id);
    return store.set('game.' + app.id, app.sim.save()) && store.set('saves', list);
  }
  function drop(id) { store.del('game.' + id); store.set('saves', saves().filter((x) => x.id !== id)); }

  // ---- starting and leaving a game ------------------------------------------------------------------
  function play(sim, id) {
    app.sim = sim; app.id = id || Date.now().toString(36); app.playing = true; app.acc = 0;
    sim.on(heard);
    app.map.demo = false; app.map.enabled = true;
    app.map.setSim(sim);
    $('title').innerHTML = ''; $('title').hidden = true; $('game').hidden = false;
    $('h-name').textContent = sim.S.name; $('tail').setAttribute('fill', sim.S.color);
    document.documentElement.style.setProperty('--livery', sim.S.color);
    app.ui.close(); $('news').innerHTML = '';
    setSpeed(1);
    app.layout();
    app.map.fitCities(sim.servedCities().size ? [...sim.servedCities()] : sim.openAirports(), { jump: true, max: 2.6 });
    app.ui.hud(); coach();
    if (sim.S.pending) decision(sim.S.pending);
    else if (sim.S.over) ending(sim.S.over);
    save();
  }
  function begin(options) { play(Sim.create(options)); }
  function resume(id) {
    const json = store.get('game.' + id);
    try { play(Sim.load(json), id); } catch { drop(id); home(); }
  }
  function quit() {
    save();
    app.playing = false; app.speed = 1;
    $('game').hidden = true; $('modal').hidden = true; $('title').hidden = false;
    app.sim = demo(); app.map.demo = true; app.map.enabled = false; app.map.inset = { l: 0, r: 0, t: 0, b: 0 }; app.map.setSim(app.sim);
    Object.assign(app.map.cam, { x: 2500, y: 850, z: 0 }); app.map.cam.z = Math.max(app.map.minZ * 1.25, 0.42); app.map.clampCam();
    home();
  }

  function setSpeed(k) {
    app.speed = k; if (k) app.was = k;
    $('speed').innerHTML = [0, 1, 2, 3].map((n) => `<button data-act="speed" data-a="${n}" aria-pressed="${n === k}" aria-label="${n ? `Speed ${n}` : 'Pause'}">${n ? I.UI['play' + n] : I.UI.pause}</button>`).join('');
    document.body.classList.toggle('paused', !k);
  }

  // ---- what the simulation reports --------------------------------------------------------------------
  function heard(type, d) {
    const { ui, map } = app;
    if (type === 'arrive') return map.float(d.city, `+${money(d.rev)}`);
    if (type === 'news') { ui.toast(esc(d.text), d.tone, d.focus); if (d.tone !== 'info') g.Audio2.play(d.tone === 'bad' ? 'bad' : 'news'); map.changed(); }
    if (type === 'goal') { ui.toast(`<b>${d.name}</b> ${d.text}. ${money(d.reward)} bonus`, 'goal', { panel: 'goals' }); g.Audio2.play('goal'); }
    if (type === 'contract') { ui.toast(`<b>Contract complete</b> ${esc(d.text)}. ${money(d.reward)} paid`, 'goal'); g.Audio2.play('goal'); }
    if (type === 'decision') decision(d);
    if (type === 'over') ending(d);
    if (type === 'won') ending({ win: true, world: true, month: d });
    if (['route', 'country', 'airport', 'plane', 'upgrade', 'month'].includes(type)) { map.routesDirty = true; map.changed(); }
  }

  // ---- dialogs -------------------------------------------------------------------------------------------
  function modal(html, cls = '') {
    $('modal').innerHTML = `<div class="card ${cls}" role="dialog" aria-modal="true">${html}</div>`;
    $('modal').hidden = false;
    const first = $('modal').querySelector('button,input'); if (first) first.focus({ preventScroll: true });
  }
  function shut() { $('modal').hidden = true; $('modal').innerHTML = ''; }
  function decision(p) {
    if (p.city != null) app.map.goTo(p.city);
    g.Audio2.play('news');
    modal(`<h2>${esc(p.title)}</h2><p>${esc(p.text)}</p><p class="quiet">You have ${money(app.sim.S.cash)}.</p>
      <div class="choices">${p.choices.map((c, k) => `<button class="btn ${k ? '' : 'go'}" data-act="decide" data-a="${k}" ${c.cost > 0 && !app.sim.can(c.cost) ? 'aria-disabled="true"' : ''}><span>${esc(c.label)}<small>${esc(c.note)}</small></span>${c.cost ? `<b>${c.cost > 0 ? money(c.cost) : '+' + money(-c.cost)}</b>` : ''}</button>`).join('')}</div>`);
  }
  const starRow = (n) => `<div class="stars" aria-label="${n} of 3 stars">${[1, 2, 3].map((k) => `<span class="${k <= n ? 'on' : ''}">${I.UI.star}</span>`).join('')}</div>`;
  function ending(o) {
    const s = app.sim, S = s.S;
    if (o.win && S.scen) { const best = store.get('stars', {}); best[S.scen] = Math.max(best[S.scen] || 0, o.stars); store.set('stars', best); }
    g.Audio2.play(o.win ? 'goal' : 'bad');
    const facts = `<dl class="facts"><div><dt>Passengers</dt><dd>${UI.short(S.pax)}</dd></div><div><dt>Countries</dt><dd>${s.servedCountries()}</dd></div><div><dt>Best month</dt><dd>${money(S.bestMonth)}</dd></div></dl>`;
    modal(o.world ? `<h2>The whole world</h2><p>${esc(S.name)} now flies to every country on the map. It took ${span(o.month)}.</p>${facts}${btn('resume', 'Keep flying', { kind: 'go' })}`
      : o.win ? `<h2>${s.scen.name}: complete</h2>${starRow(o.stars)}<p>You finished in ${span(o.month)}.</p>${facts}${btn('free', 'Keep flying this airline', { kind: 'go' })}${btn('scenarios', 'Choose another scenario')}`
      : `<h2>Grounded</h2><p>${esc(o.why)}. ${esc(S.name)} flew for ${span(o.month)}.</p>${facts}${btn('again', 'Try again', { kind: 'go' })}${btn('leave', 'Go to the title screen')}`, 'end');
  }
  function help() {
    const rows = [
      ['routes', 'Draw routes', 'Drag from one airport to another, or select an airport and press New route. People change planes to reach anywhere on your network.'],
      ['people', 'Watch the rings', 'The ring around an airport fills as people wait. When it is full, people walk away and your reputation drops.'],
      ['plus', 'Keep up', 'Select a route to add aircraft or switch to a bigger type. Each aircraft takes one slot at both ends, so hubs need upgrades.'],
      ['world', 'Open countries', 'Price tags turn yellow when you can afford a country. Longer trips earn more but need aircraft with the range.'],
      ['money', 'Mind the money', 'Tickets pay on landing. Fuel is paid at take-off, upkeep at the end of each month. Ninety days in the red ends the game.'],
    ];
    modal(`<h2>How to play</h2><ul class="help">${rows.map(([i, t, x]) => `<li>${I.UI[i]}<div><b>${t}</b><p>${x}</p></div></li>`).join('')}</ul>${btn('resume', 'Got it', { kind: 'go' })}`);
  }

  // ---- title screens ----------------------------------------------------------------------------------------
  const ribbon = `<svg class="ribbon" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <g fill="none" stroke-width="47.5"><path stroke="#e0263c" d="M-60 800C420 800 620 640 860 470S1330 214 1700 190"/><path stroke="#ff8a34" d="M-60 846C440 846 650 680 888 507S1350 260 1700 236"/><path stroke="#ffc72c" d="M-60 892C460 892 680 720 916 544S1370 306 1700 282"/></g></svg>`;
  function screen(html, cls) { $('title').className = cls; $('title').innerHTML = `${ribbon}${html}`; $('title').hidden = false; $('title').scrollTop = 0; }
  function home() {
    const list = saves(), last = list[0];
    screen(`<div class="hero"><h1>Contrail</h1><p>Build an airline. Join up the world.</p>
      <nav>${last ? btn('load', 'Continue', { a: last.id, kind: 'go', note: `${esc(last.name)}, ${last.land} ${last.land === 1 ? 'country' : 'countries'}, ${UI.date(last.t)}` }) : ''}
      ${btn('new', 'New airline', { kind: last ? '' : 'go' })}${btn('scenarios', 'Scenarios')}${btn('sandbox', 'Sandbox')}${list.length > 1 ? btn('saves', 'Saved games') : ''}${btn('help', 'How to play')}</nav></div>${I.jet('#e0263c')}`, 'home');
  }
  let markets = null;
  function market(code) {
    if (!markets) markets = Object.fromEntries(countries.map((c) => [c.code, Sim.homeMarket(c.code)]));
    return markets[code];
  }
  const grade = (v) => (v > 75e3 ? 'Strong home market. A good place to begin' : v > 35e3 ? 'Fair home market. A steady start' : 'Thin home market. For experienced players');
  function fresh(sandbox = false) {
    const f = app.form;
    f.sandbox = sandbox;
    market('DE');
    const can = countries.filter((c) => market(c.code) >= 8e3);
    screen(`<form class="ticket" id="form"><header><button type="button" class="icon" data-act="home" aria-label="Back">${I.UI.back}</button><h2>${sandbox ? 'Sandbox' : 'New airline'}</h2></header>
      <div class="cols"><div>
        <label for="f-name">Airline name</label><input id="f-name" maxlength="22" value="${esc(f.name)}" autocomplete="off" spellcheck="false">
        <fieldset><legend>Livery</legend><div class="paint">${C.LIVERIES.map((l) => `<label style="--c:${l.color}"><input type="radio" name="color" value="${l.color}" ${l.color === f.color ? 'checked' : ''}><span>${l.name}</span></label>`).join('')}</div></fieldset>
        <div id="f-jet">${I.jet(f.color)}</div>
      </div><div>
        <label for="f-start">Home country</label>
        <select id="f-start">${Object.entries(W.REGIONS).map(([k, n]) => `<optgroup label="${n}">${can.filter((c) => c.region === k).sort((a, b) => a.name.localeCompare(b.name)).map((c) => `<option value="${c.code}" ${c.code === f.start ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>`).join('')}</select>
        <p class="quiet" id="f-market">${grade(market(f.start))}.</p>
        ${sandbox ? '<p>Every aircraft unlocked, five billion in the bank, no events and no way to go broke.</p>' : `<fieldset><legend>Challenge</legend><div class="modes">${Object.entries(C.DIFFICULTY).map(([k, d]) => `<label><input type="radio" name="diff" value="${k}" ${k === f.diff ? 'checked' : ''}><span><b>${d.name}</b>${d.text}</span></label>`).join('')}</div></fieldset>`}
        <button class="btn go" type="submit"><span>Start flying</span></button>
      </div></div></form>`, 'sheet');
    const form = $('form');
    form.addEventListener('input', () => {
      f.name = $('f-name').value; f.start = $('f-start').value;
      const color = form.elements.color.value;
      if (color !== f.color) { f.color = color; $('f-jet').innerHTML = I.jet(color); }
      if (form.elements.diff) f.diff = form.elements.diff.value;
      $('f-market').textContent = grade(market(f.start)) + '.';
      app.map.fitCities(W.byCode[f.start].cities, { max: 1.4 });
    });
    form.addEventListener('submit', (e) => { e.preventDefault(); begin({ ...f, name: f.name.trim() || 'Contrail Air' }); });
  }
  function scenarios() {
    const best = store.get('stars', {});
    screen(`<div class="ticket"><header><button class="icon" data-act="home" aria-label="Back">${I.UI.back}</button><h2>Scenarios</h2></header>
      <ul class="jobs">${C.SCENARIOS.map((s) => `<li><div><h3>${s.name}</h3>${starRow(best[s.id] || 0)}</div><p>${s.text}</p><ul>${s.goals.map((q) => `<li>${q.text}</li>`).join('')}</ul>
        <footer><span>${countries.find((c) => c.code === s.start).name} · ${s.level} · ${span(s.deadline)}</span>${btn('scenario', 'Fly it', { a: s.id, kind: 'go' })}</footer></li>`).join('')}</ul></div>`, 'sheet');
  }
  function shelf() {
    screen(`<div class="ticket"><header><button class="icon" data-act="home" aria-label="Back">${I.UI.back}</button><h2>Saved games</h2></header>
      <ul class="list">${saves().map((x) => `<li class="buy"><span><b>${esc(x.name)}</b><small>${esc(x.mode)}, ${x.land} ${x.land === 1 ? 'country' : 'countries'}, ${money(x.cash)}, ${UI.date(x.t)}</small></span>${btn('load', 'Play', { a: x.id, kind: 'go' })}${btn('drop', 'Delete', { a: x.id, kind: 'plain' })}</li>`).join('')}</ul></div>`, 'sheet');
  }

  // ---- tips for the first few minutes ---------------------------------------------------------------------------
  const TIPS = [
    { done: (s) => s.S.routes.length > 0, text: (s) => { const o = s.openAirports(); return `<b>Open your first route.</b> Drag from ${esc(cities[o[0]].name)} to ${esc(cities[o[1]].name)} on the map.`; } },
    { done: (s) => s.S.routes.length > 1, text: (s) => { const o = s.openAirports(), v = s.servedCities(), t = o.find((i) => !v.has(i)); return t != null ? `<b>Connect ${esc(cities[t].name)} too.</b> People will change planes to get across your network.` : '<b>Open a second route.</b> People will change planes to get across your network.'; } },
    { done: (s) => s.fleet() > s.S.routes.length || s.city.some((c) => c && c.lv > 1), text: () => '<b>Help a busy route.</b> Select a route line, then press + to add an aircraft when people are queueing.' },
    { done: (s) => s.S.open.length > s.S.startCountries.length, text: () => '<b>Go somewhere new.</b> A yellow price tag means you can afford that country. Select one on the map.' },
    { done: (s) => s.city.some((c) => c && c.lv > 1), text: () => '<b>Upgrade an airport.</b> Bigger airports hold more people and more aircraft. Select one to see the price.' },
  ];
  function coach() {
    const box = $('coach'), s = app.sim;
    if (!app.playing || !app.settings.coach || s.S.sandbox) { box.hidden = true; return; }
    const tip = TIPS.find((t) => !t.done(s));
    box.hidden = !tip;
    if (!tip) return;
    const html = `<p>${tip.text(s)}</p><button class="icon" data-act="no-tips" aria-label="Hide tips">${I.UI.close}</button>`;
    if (html !== coach.last) { box.innerHTML = html; coach.last = html; }
  }

  // ---- everything the buttons outside a panel can do ----------------------------------------------------------------
  const LEGEND = {
    livery: null,
    load: [['good', 'Room to spare'], ['warn', 'Busy'], ['bad', 'People queueing']],
    profit: [['good', 'Healthy profit'], ['warn', 'Thin profit'], ['bad', 'Losing money'], ['ink', 'New']],
  };
  app.act = function (name, a, el) {
    const { map, sim } = app, tap = () => g.Audio2.play('tap');
    switch (name) {
      case 'speed': tap(); return setSpeed(+a);
      case 'zoom': return map.zoomAt(map.w / 2, map.h / 2, +a);
      case 'whole': tap(); return map.fitCities(sim.servedCities().size ? [...sim.servedCities()] : sim.openAirports());
      case 'overlay': {
        tap();
        const keys = Object.keys(LEGEND); map.overlay = keys[(keys.indexOf(map.overlay) + 1) % keys.length]; map.routesDirty = true;
        const l = LEGEND[map.overlay]; $('legend').hidden = !l;
        if (l) $('legend').innerHTML = `<b>${map.overlay === 'load' ? 'How busy' : 'Profit last month'}</b>${l.map(([k, t]) => `<span class="${k}">${t}</span>`).join('')}`;
        return;
      }
      case 'no-tips': app.set('coach', false); return;
      case 'help': tap(); return help();
      case 'save': return app.ui.toast(save() ? 'Game saved' : 'This browser is not letting the game save', 'info');
      case 'quit': tap(); return quit();
      case 'decide': { const r = sim.decide(+a); if (!r.ok) return g.Audio2.play('no'); g.Audio2.play('buy'); shut(); return app.ui.hud(); }
      case 'resume': tap(); return shut();
      case 'free': tap(); sim.S.scen = null; sim.scen = null; sim.S.over = null; sim.S.goals = {}; shut(); return app.ui.close();
      case 'again': { const S = sim.S; shut(); drop(app.id); return begin({ name: S.name, color: S.color, start: S.start, diff: S.diff, scen: S.scen }); }
      case 'leave': shut(); drop(app.id); app.playing = false; return quit();
      case 'home': tap(); return home();
      case 'new': tap(); return fresh();
      case 'sandbox': tap(); return fresh(true);
      case 'scenarios': tap(); if (app.playing) quit(); return scenarios();
      case 'scenario': tap(); return begin({ name: app.form.name.trim() || 'Contrail Air', color: app.form.color, scen: a });
      case 'saves': tap(); return shelf();
      case 'load': tap(); return resume(a);
      case 'drop': if (el.textContent === 'Really delete?') { drop(a); return saves().length ? shelf() : home(); } el.innerHTML = '<span>Really delete?</span>'; return;
    }
  };
  app.set = function (k, on) {
    app.settings[k] = on; store.set('settings', app.settings);
    if (k === 'sound') g.Audio2.setSound(on);
    if (k === 'music') g.Audio2.setMusic(on);
    coach();
  };
  // Tell the map which part of the screen the panel covers, so it can centre things in the rest.
  app.layout = function () {
    if (!app.playing) return;
    const p = $('panel'), small = innerWidth < 760, box = p.hidden ? null : p.getBoundingClientRect();
    app.map.inset = { t: 64, l: small ? 0 : 76, r: box && !small ? box.width + 16 : 0, b: small ? (box ? innerHeight - box.top : 64) : 0 };
    document.body.classList.toggle('open', !p.hidden);
  };

  // ---- the loop -----------------------------------------------------------------------------------------------------
  let before = performance.now(), slow = 0, saved = before;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - before) / 1000); before = now;
    const sim = app.sim, held = app.playing && !$('modal').hidden;
    if (sim && !held) {
      app.acc += dt * SPEEDS[app.speed];
      let guard = 12;
      while (app.acc >= Sim.TICK && guard--) { sim.step(); app.acc -= Sim.TICK; if (sim.S.pending || sim.S.over) break; }
      if (app.acc > Sim.TICK) app.acc = 0;
    }
    if (app.map.demo && !app.map.still && $('title').className === 'home') { app.map.cam.x += dt * 9; app.map.clampCam(); app.map.dirty = true; }
    app.map.draw(now, app.acc);
    if (!app.playing) return;
    if (now - slow > 400) { slow = now; app.ui.hud(); app.ui.alerts(); app.ui.refresh(); coach(); if (app.map.overlay !== 'livery') app.map.routesDirty = true; }
    if (now - saved > 20000) { saved = now; save(); }
  }

  // ---- start ------------------------------------------------------------------------------------------------------------
  app.map = new g.MapView($('base'), $('live'), {
    pick(h) {
      const ui = app.ui;
      if (!h) return ui.close();
      g.Audio2.play('tap');
      if (h.city != null) ui.show('city', h.city); else if (h.route) ui.show('route', h.route); else ui.show('country', h.country);
    },
    plan(p) {
      const box = $('hint');
      box.hidden = !p;
      if (p) { if (app.ui.view) { app.ui.view = null; $('panel').hidden = true; app.map.select = null; app.ui.dock(); app.layout(); } box.innerHTML = `<span>Choose where to fly from <b>${esc(cities[p.from].name)}</b></span><button class="link" data-act="plan-cancel">Cancel</button>`; }
    },
    route(from, to) { $('hint').hidden = true; g.Audio2.play('tap'); app.ui.openPlan(from, to); },
  });
  app.ui = new UI(app);
  $('dock').innerHTML = [['routes', 'Routes', 'routes'], ['world', 'World', 'world'], ['hangar', 'Hangar', 'hangar'], ['hq', 'HQ', 'hq'], ['finance', 'Finance', 'money'], ['goals', 'Goals', 'goals'], ['menu', 'Menu', 'menu']]
    .map(([k, n, i]) => `<button data-act="view" data-a="${k}" aria-pressed="false">${I.UI[i]}<span>${n}</span>${k === 'goals' ? '<em id="goal-badge" hidden></em>' : ''}</button>`).join('');
  [...document.querySelectorAll('#tools button')].forEach((b, i) => { b.innerHTML = [I.UI.plus, I.UI.minus, I.UI.globe, I.UI.layers][i]; });
  g.Audio2.setSound(app.settings.sound);
  if (app.settings.music) addEventListener('pointerdown', () => g.Audio2.setMusic(app.settings.music), { once: true });

  addEventListener('keydown', (e) => {
    if (!app.playing || e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    if (!$('modal').hidden) { if (e.key === 'Escape' && $('modal').querySelector('[data-act=resume]')) shut(); return; }
    const pan = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (pan) { app.map.goal = null; app.map.cam.x += pan[0] * 90 / app.map.cam.z; app.map.cam.y += pan[1] * 90 / app.map.cam.z; app.map.clampCam(); app.map.changed(); e.preventDefault(); }
    else if (e.key === ' ') { if (e.target.tagName === 'BUTTON' && e.target.closest('#panel')) return; e.preventDefault(); setSpeed(app.speed ? 0 : app.was); }
    else if (['1', '2', '3'].includes(e.key)) setSpeed(+e.key);
    else if (e.key === '+' || e.key === '=') app.act('zoom', 1.5);
    else if (e.key === '-') app.act('zoom', 0.667);
    else if (e.key === 'Escape') { if (app.map.plan && !app.map.plan.fixed) app.map.endPlan(false); else app.ui.close(); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); g.Audio2.quiet(document.hidden); before = performance.now(); });
  addEventListener('pagehide', save);
  addEventListener('resize', () => app.layout());
  if (document.fonts) document.fonts.ready.then(() => app.map.changed());

  g.app = app;
  quit();
  requestAnimationFrame(frame);
})(globalThis);
