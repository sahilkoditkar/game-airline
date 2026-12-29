// Lets the computer player fly, to catch changes that make the game impossible or trivial.
const test = require('node:test');
const assert = require('node:assert/strict');
const { World, Content, Sim, bot } = require('./load.cjs');

function fly(options, months, targets) {
  const s = Sim.create({ seed: 1, ...options });
  while (s.months < months && !s.S.over) { for (let i = 0; i < 20; i++) s.step(); bot(s, { targets }); }
  return s;
}

for (const [start, diff] of [['DE', 'normal'], ['IN', 'normal'], ['BE', 'normal'], ['JP', 'easy'], ['US', 'hard']]) {
  test(`${start} on ${diff} grows without going broke or exploding`, () => {
    const s = fly({ start, diff }, 40);
    assert.equal(s.S.over, null);
    assert.ok(s.servedCountries() >= 6, `served ${s.servedCountries()}`);
    assert.ok(s.S.bestMonth > 3e5 && s.S.bestMonth < 4e7, `best month ${s.S.bestMonth}`);
  });
}

test('every scenario starts with somewhere to fly', () => {
  for (const c of Content.SCENARIOS) {
    const s = Sim.create({ scen: c.id, seed: 1 });
    assert.ok(s.openAirports().length >= 3, c.id);
    assert.ok(Sim.homeMarket(c.start) >= 8e3, c.id);
    assert.ok(c.goals.every((q) => q.now(s) < q.need), c.id);
  }
});

test('the first scenario and the European one can be won', () => {
  assert.equal(fly({ scen: 'first' }, 31).S.over?.win, true);
  assert.equal(fly({ scen: 'euro' }, 61, (c) => c.region === 'EU').S.over?.win, true);
});
