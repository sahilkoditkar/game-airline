// A simple computer player. It flies the title-screen demo and checks the
// balance in the tests, using only the actions a person has.
(function (g) {
  'use strict';
  const W = g.World, C = g.Content;

  function bot(sim, { reserve = 0.15, targets = null } = {}) {
    const S = sim.S;
    if (sim.dirty) sim.reroute();
    if (S.pending) { if (!sim.decide(0).ok) sim.decide(1); }
    const keep = Math.max(60e3, S.cash * reserve);
    sim.manage(keep);
    const budget = () => S.cash - keep;

    // The best new route between airports that are already open.
    const open = sim.openAirports();
    const hub = open.slice().sort((a, b) => W.cities[b].dem * sim.city[b].lv - W.cities[a].dem * sim.city[a].lv).slice(0, 14);
    let best = null;
    for (const a of hub) for (const b of open) {
      if (a === b || sim.routeBetween(a, b)) continue;
      if (sim.slotsFree(a) < 1 || sim.slotsFree(b) < 1) continue;
      for (const m of S.models) {
        const cost = sim.routePrice(a, b) + sim.planePrice(m);
        if (C.model[m].range < W.dist(a, b) || cost > budget()) continue;
        const f = sim.forecast(a, b, m), score = f.profit / cost * (sim.linked(a, b) ? 0.6 : 1.4);
        if (f.profit > 0 && (!best || score > best.score)) best = { a, b, m, score, cost };
      }
    }
    if (best && best.score > 0.06) return sim.openRoute(best.a, best.b, best.m);

    // Use what we have before buying more.
    const served = sim.servedCities();
    const reach = Math.max(...S.models.map((m) => C.model[m].range));
    const idle = open.filter((i) => !served.has(i) && open.some((j) => j !== i && W.dist(i, j) < reach));
    if (best && idle.length > 1 && best.score > 0.02) return sim.openRoute(best.a, best.b, best.m);

    // Otherwise put spare money into aircraft types, places and upgrades.
    const buys = [];
    for (const i of hub) if (sim.slotsFree(i) < 2 && sim.airportUpPrice(i)) buys.push([sim.airportUpPrice(i), () => sim.upgradeAirport(i)]);
    for (const m of C.MODELS) if (!S.models.includes(m.id) && sim.modelAllowed(m.id)) { buys.push([sim.modelPrice(m.id) * 0.5, () => sim.buyModel(m.id)]); break; }
    for (const c of S.open) for (const i of W.countries[c].cities) if (!sim.city[i]) buys.push([sim.airportPrice(i) * 0.9, () => sim.buyAirport(i)]);
    for (const c of W.countries) {
      if (S.open.includes(c.i) || (targets && !targets(c))) continue;
      const near = Math.min(...open.map((i) => W.dist(i, c.cities[0])));
      if (near < reach) buys.push([sim.countryPrice(c.i) * (0.7 + near / 9000), () => sim.buyCountry(c.i)]);
    }
    for (const t of C.TECH) { const p = sim.techPrice(t.id); if (p) buys.push([p * 1.5, () => sim.buyTech(t.id)]); }
    buys.sort((a, b) => a[0] - b[0]);
    for (const [cost, go] of buys) if (cost * 1.4 + 100e3 <= budget()) return go();
    return null;
  }

  g.bot = bot;
})(globalThis);
