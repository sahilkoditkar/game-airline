const test = require('node:test');
const assert = require('node:assert/strict');
const { World, Content, Sim, bot } = require('./load.cjs');

const id = (k) => World.byIata[k].i;
const run = (sim, days) => { for (let i = 0; i < days * 10; i++) sim.step(); };
const germany = () => Sim.create({ start: 'DE', seed: 42 });

test('the world is complete and sane', () => {
  assert.equal(World.countries.length, 197);
  assert.equal(new Set(World.cities.map((c) => c.id)).size, World.N);
  const near = (a, b, km) => assert.ok(Math.abs(World.dist(id(a), id(b)) - km) < km * 0.03, `${a}-${b} is ${World.dist(id(a), id(b))}`);
  near('LHR', 'JFK', 5570); near('SYD', 'AKL', 2156); near('HND', 'LAX', 8815);
});

test('paths across the Pacific do not jump over the map', () => {
  const a = World.arc(id('HND'), id('LAX'));
  for (let i = 2; i < a.length; i += 2) assert.ok(Math.abs(a[i] - a[i - 2]) < 200);
});

test('a first route carries people and makes money', () => {
  const s = germany();
  assert.ok(s.openRoute(id('BER'), id('MUC'), 'sparrow').ok);
  run(s, 95);
  assert.ok(s.S.pax > 500, `carried ${s.S.pax}`);
  assert.ok(s.S.hist[2].profit > 0);
});

test('the rules for routes are enforced', () => {
  const s = germany(), [a, b] = [id('BER'), id('MUC')];
  assert.ok(s.openRoute(a, b, 'sparrow').ok);
  assert.match(s.openRoute(b, a, 'sparrow').why, /already/);
  assert.match(s.openRoute(a, id('JFK'), 'sparrow').why, /open/);
  s.S.cash = 1e9;
  s.buyCountry(World.byCode.US.i);
  assert.match(s.openRoute(a, id('JFK'), 'sparrow').why, /range/i);
  while (s.slotsFree(a)) assert.ok(s.addPlane(s.S.routes[0]).ok);
  assert.match(s.addPlane(s.S.routes[0]).why, /slots/);
  assert.match(s.openRoute(a, id('HAM'), 'sparrow').why, /slots/);
  s.S.cash = 0;
  assert.match(s.upgradeAirport(a).why, /cash/);
});

test('people change planes to reach places without a direct flight', () => {
  const s = germany();
  s.openRoute(id('BER'), id('MUC'), 'sparrow'); s.openRoute(id('MUC'), id('HAM'), 'sparrow');
  assert.equal(s.next[id('BER') * World.N + id('HAM')], id('MUC'));
  run(s, 60);
  assert.ok(s.city[id('HAM')].last.in > 0);
});

test('nobody is lost or invented when a route closes', () => {
  const s = germany();
  s.openRoute(id('BER'), id('MUC'), 'sparrow'); s.openRoute(id('MUC'), id('HAM'), 'sparrow');
  run(s, 40);
  s.closeRoute(s.S.routes[0]);
  for (const c of s.city) if (c) assert.equal(c.wt, [...c.w.values()].reduce((n, x) => n + x, 0));
  assert.equal(s.city[id('BER')].wt, 0);
  run(s, 30);
});

test('a saved game continues exactly where it stopped', () => {
  const s = germany();
  for (let i = 0; i < 700; i++) { run(s, 1); if (i % 3 === 0) bot(s); }
  const copy = Sim.load(s.save());
  assert.equal(copy.S.cash, s.S.cash);
  assert.equal(copy.fleet(), s.fleet());
  assert.equal(copy.city.filter(Boolean).reduce((n, c) => n + c.wt, 0), s.city.filter(Boolean).reduce((n, c) => n + c.wt, 0));
  run(copy, 60);
  assert.ok(copy.S.pax > s.S.pax);
});

test('a closed airport stops flights until it opens again', () => {
  const s = germany();
  s.openRoute(id('BER'), id('MUC'), 'sparrow');
  run(s, 30);
  s.close([id('MUC')], 20, 'Test');
  run(s, 8);
  assert.ok(s.S.routes[0].planes.every((p) => !p.st));
  run(s, 25);
  assert.ok(!s.city[id('MUC')].closed);
  const before = s.S.pax;
  run(s, 20);
  assert.ok(s.S.pax > before);
});

test('every random event can be started and answered', () => {
  for (const e of Content.EVENTS) for (const pick of [0, 1]) {
    const s = germany();
    s.S.cash = 5e6;
    s.openRoute(id('BER'), id('MUC'), 'sparrow'); s.openRoute(id('MUC'), id('HAM'), 'sparrow');
    run(s, 35);
    s.randomEvent(e.id);
    if (s.S.pending) assert.ok(s.decide(pick).ok, e.id);
    run(s, 100);
    assert.ok(Number.isFinite(s.S.cash) && Number.isFinite(s.S.rep), e.id);
  }
});

test('ninety days overdrawn ends the game', () => {
  const s = germany();
  s.S.cash = -1e6;
  run(s, 100);
  assert.equal(s.S.over.win, false);
});

test('loans respect the limit and can be repaid', () => {
  const s = germany(), limit = s.loanLimit();
  assert.ok(s.borrow(1e12).ok);
  assert.equal(s.S.loan, limit);
  assert.equal(s.borrow(1).ok, false);
  assert.ok(s.repay(1e12).ok);
  assert.equal(s.S.loan, 0);
});
