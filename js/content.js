// Game content: aircraft, airports, upgrades, events, goals and scenarios.
// Tuning numbers live here so the balance can be changed without touching the engine.
(function (g) {
  'use strict';

  // speed: km per second of game time. cost: fuel and crew per km.
  const MODELS = [
    { id: 'sparrow', name: 'Sparrow 50', kind: 'Turboprop', seats: 50, range: 1700, speed: 175, price: 80e3, cost: 3.6, rd: 0, shape: 'prop' },
    { id: 'swift', name: 'Swift 95', kind: 'Regional jet', seats: 95, range: 3200, speed: 225, price: 210e3, cost: 6, rd: 350e3, shape: 'small' },
    { id: 'merlin', name: 'Merlin 180', kind: 'Narrow-body', seats: 180, range: 6200, speed: 245, price: 560e3, cost: 10, rd: 1.6e6, shape: 'narrow' },
    { id: 'pelican', name: 'Pelican 320', kind: 'Short-haul shuttle', seats: 320, range: 2800, speed: 225, price: 1.15e6, cost: 15.5, rd: 5e6, shape: 'wide' },
    { id: 'heron', name: 'Heron 270', kind: 'Wide-body', seats: 270, range: 10500, speed: 250, price: 1.5e6, cost: 14, rd: 8e6, shape: 'wide' },
    { id: 'condor', name: 'Condor 390', kind: 'Long-haul wide-body', seats: 390, range: 14800, speed: 255, price: 3.2e6, cost: 19, rd: 26e6, shape: 'wide' },
    { id: 'albatross', name: 'Albatross 600', kind: 'Double-decker', seats: 600, range: 16500, speed: 255, price: 6.8e6, cost: 27, rd: 75e6, shape: 'jumbo' },
    { id: 'peregrine', name: 'Peregrine SST', kind: 'Supersonic', seats: 140, range: 9500, speed: 560, price: 7.5e6, cost: 22, rd: 120e6, fare: 2.1, shape: 'sst' },
  ];

  // cap: people the terminal can hold. slots: aircraft that can use the airport.
  const AIRPORTS = [
    null,
    { name: 'Airstrip', cap: 140, slots: 5, up: 0, fixed: 1.5e3 },
    { name: 'Local airport', cap: 300, slots: 10, up: 90e3, fixed: 4e3 },
    { name: 'Regional airport', cap: 600, slots: 17, up: 260e3, fixed: 10e3 },
    { name: 'City airport', cap: 1100, slots: 27, up: 700e3, fixed: 24e3 },
    { name: 'International', cap: 2000, slots: 40, up: 1.8e6, fixed: 55e3 },
    { name: 'Major hub', cap: 3500, slots: 58, up: 4.5e6, fixed: 120e3 },
    { name: 'Global hub', cap: 6000, slots: 82, up: 11e6, fixed: 260e3 },
    { name: 'Megahub', cap: 10000, slots: 120, up: 26e6, fixed: 550e3 },
  ];

  const TECH = [
    { id: 'fuel', name: 'Lean-burn engines', text: 'Fuel and crew cost per km', step: '−6%', max: 5, base: 400e3 },
    { id: 'turn', name: 'Fast turnarounds', text: 'Time spent at the gate', step: '−12%', max: 5, base: 350e3 },
    { id: 'cabin', name: 'Better cabins', text: 'Fare paid by every passenger', step: '+5%', max: 5, base: 600e3 },
    { id: 'market', name: 'Marketing', text: 'Passengers who want to fly', step: '+9%', max: 5, base: 500e3 },
    { id: 'term', name: 'Smart terminals', text: 'Room in every terminal', step: '+15%', max: 5, base: 450e3 },
    { id: 'law', name: 'Government relations', text: 'Price of new countries', step: '−6%', max: 5, base: 700e3 },
  ];

  const FARES = [
    { id: 'low', name: 'Budget', fare: 0.82, demand: 1.32, rep: 0, text: 'Cheaper tickets, fuller planes' },
    { id: 'mid', name: 'Standard', fare: 1, demand: 1, rep: 0, text: 'The balanced choice' },
    { id: 'high', name: 'Premium', fare: 1.28, demand: 0.7, rep: -4, text: 'Fewer passengers who pay more' },
  ];

  const LIVERIES = [
    { id: 'red', name: 'Vermilion', color: '#e0263c' },
    { id: 'plum', name: 'Plum', color: '#8b2a7b' },
    { id: 'blue', name: 'Cobalt', color: '#1f4fc4' },
    { id: 'green', name: 'Fern', color: '#12794a' },
    { id: 'orange', name: 'Tangerine', color: '#e4610b' },
    { id: 'ink', name: 'Ink', color: '#17323f' },
  ];

  const DIFFICULTY = {
    easy: { name: 'Relaxed', cash: 1.6e6, price: 0.8, fare: 1.12, events: 0.6, text: 'More cash, cheaper growth, calmer skies' },
    normal: { name: 'Standard', cash: 900e3, price: 1, fare: 1, events: 1, text: 'The intended challenge' },
    hard: { name: 'Turbulent', cash: 550e3, price: 1.25, fare: 0.92, events: 1.6, text: 'Tight money and frequent trouble' },
  };

  // Free-play goals. Each is claimed automatically and pays its reward once.
  const GOALS = [
    { id: 'r1', name: 'Wheels up', text: 'Open your first route', reward: 40e3, now: (s) => s.S.routes.length, need: 1 },
    { id: 'p1', name: 'First thousand', text: 'Carry 1,000 passengers', reward: 60e3, now: (s) => s.S.pax, need: 1e3 },
    { id: 'r4', name: 'A real network', text: 'Run 4 routes at once', reward: 80e3, now: (s) => s.S.routes.length, need: 4 },
    { id: 'c2', name: 'Passport stamped', text: 'Fly to 2 countries', reward: 150e3, now: (s) => s.servedCountries(), need: 2 },
    { id: 'l3', name: 'Laying concrete', text: 'Build a level 3 airport', reward: 200e3, now: (s) => s.bestAirport(), need: 3 },
    { id: 'p2', name: 'Busy departures', text: 'Carry 25,000 passengers', reward: 300e3, now: (s) => s.S.pax, need: 25e3 },
    { id: 'c5', name: 'Good neighbours', text: 'Fly to 5 countries', reward: 500e3, now: (s) => s.servedCountries(), need: 5 },
    { id: 'm1', name: 'In the black', text: 'Earn $500K profit in one month', reward: 500e3, now: (s) => s.S.bestMonth, need: 500e3, money: 1 },
    { id: 'd1', name: 'Long haul', text: 'Fly a route over 5,000 km', reward: 800e3, now: (s) => s.longestRoute(), need: 5000 },
    { id: 'c12', name: 'Continental', text: 'Fly to 12 countries', reward: 1.5e6, now: (s) => s.servedCountries(), need: 12 },
    { id: 'p3', name: 'A quarter million', text: 'Carry 250,000 passengers', reward: 2e6, now: (s) => s.S.pax, need: 250e3 },
    { id: 'g4', name: 'Four corners', text: 'Fly to 4 world regions', reward: 3e6, now: (s) => s.servedRegions(), need: 4 },
    { id: 'm2', name: 'Money machine', text: 'Earn $5M profit in one month', reward: 4e6, now: (s) => s.S.bestMonth, need: 5e6, money: 1 },
    { id: 'l6', name: 'Major league', text: 'Build a level 6 airport', reward: 5e6, now: (s) => s.bestAirport(), need: 6 },
    { id: 'c30', name: 'Household name', text: 'Fly to 30 countries', reward: 8e6, now: (s) => s.servedCountries(), need: 30 },
    { id: 'g8', name: 'Everywhere at once', text: 'Fly to all 8 world regions', reward: 12e6, now: (s) => s.servedRegions(), need: 8 },
    { id: 'p4', name: 'Two million thanks', text: 'Carry 2,000,000 passengers', reward: 15e6, now: (s) => s.S.pax, need: 2e6 },
    { id: 'c75', name: 'Flag carrier of flags', text: 'Fly to 75 countries', reward: 30e6, now: (s) => s.servedCountries(), need: 75 },
    { id: 'c130', name: 'Nearly there', text: 'Fly to 130 countries', reward: 60e6, now: (s) => s.servedCountries(), need: 130 },
    { id: 'c197', name: 'The whole world', text: 'Fly to every country on the map', reward: 250e6, now: (s) => s.servedCountries(), need: 197 },
  ];

  const inRegion = (regions) => (s) => s.servedCountries((c) => regions.includes(c.region));
  const linked = (from, ids) => (s) => s.linkedCount(from, ids);

  // deadline and stars are in months. Finishing within stars[0] earns 3 stars, stars[1] earns 2.
  const SCENARIOS = [
    {
      id: 'first', name: 'First flight', start: 'DE', cash: 1.2e6, deadline: 30, stars: [12, 20], level: 'Easy',
      text: 'Six German cities, a small fleet and an open sky. A gentle first job that teaches the ropes.',
      events: 0.4,
      goals: [
        { text: 'Carry 20,000 passengers', now: (s) => s.S.pax, need: 20e3 },
        { text: 'Fly to 3 countries', now: (s) => s.servedCountries(), need: 3 },
      ],
    },
    {
      id: 'euro', name: 'Continental breakfast', start: 'BE', cash: 1.5e6, deadline: 60, stars: [30, 44], level: 'Medium',
      text: 'From a small start in Brussels, make Europe feel like a single city.',
      goals: [
        { text: 'Fly to 15 European countries', now: inRegion(['EU']), need: 15 },
        { text: 'Carry 200,000 passengers', now: (s) => s.S.pax, need: 200e3 },
      ],
    },
    {
      id: 'islands', name: 'Island hopper', start: 'ID', cash: 1.1e6, deadline: 60, stars: [30, 45], level: 'Medium',
      text: 'Thousands of islands and only small aircraft. Your factory order stops at the Merlin.',
      models: ['sparrow', 'swift', 'merlin'],
      goals: [
        { text: 'Open 7 Indonesian airports', now: (s) => s.openIn('ID'), need: 7 },
        { text: 'Link Jakarta to Manila, Singapore, Dili, Port Moresby and Darwin', now: linked('CGK', ['MNL', 'SIN', 'DIL', 'POM', 'DRW']), need: 5 },
      ],
    },
    {
      id: 'silk', name: 'The new Silk Road', start: 'TR', cash: 1.8e6, deadline: 84, stars: [44, 62], level: 'Hard',
      text: 'Join Istanbul to Shanghai by way of the old caravan cities.',
      goals: [
        { text: 'Link Istanbul to Tbilisi, Tehran, Tashkent, Kabul, Delhi, Xi’an and Shanghai', now: linked('IST', ['TBS', 'IKA', 'TAS', 'KBL', 'DEL', 'XIY', 'PVG']), need: 7 },
        { text: 'Fly to 10 countries', now: (s) => s.servedCountries(), need: 10 },
      ],
    },
    {
      id: 'africa', name: 'One Africa', start: 'KE', cash: 1.6e6, deadline: 96, stars: [54, 74], level: 'Hard',
      text: 'Too many trips across Africa still connect through Europe. Fix that.',
      goals: [
        { text: 'Fly to 30 African countries', now: inRegion(['AF']), need: 30 },
        { text: 'Link Nairobi to Lagos, Cairo, Johannesburg and Dakar', now: linked('NBO', ['LOS', 'CAI', 'JNB', 'DSS']), need: 4 },
      ],
    },
    {
      id: 'oil', name: 'Oil shock', start: 'AE', cash: 2.4e6, deadline: 84, stars: [42, 60], level: 'Hard',
      text: 'Fuel costs half as much again and is not coming down. Only full planes make money.',
      fuel: 1.55,
      goals: [
        { text: 'Earn $2.5M profit in one month', now: (s) => s.S.bestMonth, need: 2.5e6, money: 1 },
        { text: 'Raise reputation to 85', now: (s) => Math.floor(s.S.rep), need: 85 },
      ],
    },
    {
      id: 'debt', name: 'Red ink', start: 'BR', cash: 1.8e6, loan: 6e6, deadline: 60, stars: [30, 44], level: 'Expert',
      text: 'You inherit a proud name and $6M of debt. The bank wants every cent back.',
      goals: [
        { text: 'Repay the whole loan', now: (s) => 6e6 - Math.min(6e6, s.S.loan), need: 6e6, money: 1 },
        { text: 'Hold $5M in cash with no debt', now: (s) => (s.S.loan > 0 ? 0 : Math.max(0, s.S.cash)), need: 5e6, money: 1 },
      ],
    },
  ];

  // Random events. weight sets how often each comes up; choices make it a decision.
  const EVENTS = [
    { id: 'storm', weight: 3 }, { id: 'ash', weight: 1 }, { id: 'festival', weight: 3 },
    { id: 'boom', weight: 2 }, { id: 'fuelup', weight: 1.6 }, { id: 'fueldown', weight: 1.6 },
    { id: 'strike', weight: 2 }, { id: 'viral', weight: 1.4 }, { id: 'hedge', weight: 1.2 },
    { id: 'rival', weight: 1.4 }, { id: 'film', weight: 1.2 }, { id: 'inspect', weight: 1.4 },
  ];

  const MONTH = 30;   // seconds of game time in a month; one second is one day
  g.Content = { MODELS, AIRPORTS, TECH, FARES, LIVERIES, DIFFICULTY, GOALS, SCENARIOS, EVENTS, MONTH,
    model: Object.fromEntries(MODELS.map((m) => [m.id, m])) };
})(globalThis);
