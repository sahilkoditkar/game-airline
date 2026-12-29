// The static world: countries, cities, distances and the map projection.
(function (g) {
  'use strict';
  const raw = g.WORLD_DATA;
  const RAD = Math.PI / 180;
  const WIDTH = 4096;                 // map units around the globe
  const K = WIDTH / (2 * Math.PI);

  // Miller projection: familiar shapes without the giant Arctic of Mercator.
  const projX = (lon) => (lon + 180) * RAD * K;
  const projYraw = (lat) => 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * lat * RAD)) * K;
  const TOP = projYraw(83.7), BOTTOM = projYraw(-58);
  const projY = (lat) => TOP - projYraw(lat);

  const REGIONS = {
    EU: 'Europe', NA: 'North America', CB: 'Central America & Caribbean', SA: 'South America',
    AF: 'Africa', ME: 'Middle East', AS: 'Asia', OC: 'Oceania',
  };
  const WEALTH = [0, 0.72, 1, 1.32];

  const countries = raw.countries.map(([code, name, region, wealth], i) => (
    { i, code, name, region, wealth, cities: [], pop: 0, value: 0 }));
  const cities = raw.cities.map(([id, name, c, lat, lon, pop], i) => {
    const city = { i, id, name, c, lat, lon, pop, x: projX(lon), y: projY(lat) };
    // Travel demand grows slower than population and faster with income. The
    // small constant is tourism: tiny islands still get visitors.
    city.dem = Math.pow(pop + 0.12, 0.55) * WEALTH[countries[c].wealth];
    countries[c].cities.push(i);
    countries[c].pop += pop;
    countries[c].value += city.dem;
    return city;
  });
  for (const c of countries) c.cities.sort((a, b) => cities[b].dem - cities[a].dem);

  const N = cities.length;
  const distances = new Float32Array(N * N);
  for (let a = 0; a < N; a++) {
    const A = cities[a], la = A.lat * RAD, ca = Math.cos(la), sa = Math.sin(la);
    for (let b = a + 1; b < N; b++) {
      const B = cities[b], lb = B.lat * RAD;
      const cos = sa * Math.sin(lb) + ca * Math.cos(lb) * Math.cos((A.lon - B.lon) * RAD);
      distances[a * N + b] = distances[b * N + a] = 6371 * Math.acos(Math.min(1, Math.max(-1, cos)));
    }
  }
  const dist = (a, b) => distances[a * N + b];

  // Great-circle path in map units. x keeps going past the map edge so a
  // Tokyo - Los Angeles flight crosses the Pacific in one unbroken line.
  function arc(a, b) {
    const A = cities[a], B = cities[b];
    const v = (c) => {
      const la = c.lat * RAD, lo = c.lon * RAD;
      return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
    };
    const p = v(A), q = v(B), w = dist(a, b) / 6371, s = Math.sin(w) || 1e-9;
    const steps = Math.max(8, Math.min(64, Math.ceil(dist(a, b) / 160)));
    const out = new Float32Array((steps + 1) * 2);
    let last = A.x;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, m = Math.sin((1 - t) * w) / s, n = Math.sin(t * w) / s;
      const X = m * p[0] + n * q[0], Y = m * p[1] + n * q[1], Z = m * p[2] + n * q[2];
      let x = projX(Math.atan2(Y, X) / RAD);
      while (x - last > WIDTH / 2) x -= WIDTH;
      while (x - last < -WIDTH / 2) x += WIDTH;
      last = x;
      out[i * 2] = x;
      out[i * 2 + 1] = projY(Math.max(-58, Math.min(83.7, Math.atan2(Z, Math.hypot(X, Y)) / RAD)));
    }
    return out;
  }

  g.World = {
    WIDTH, HEIGHT: TOP - BOTTOM, REGIONS, N, countries, cities, dist, arc, projX, projY,
    byCode: Object.fromEntries(countries.map((c) => [c.code, c])),
    byIata: Object.fromEntries(cities.map((c) => [c.id, c])),
  };
})(globalThis);
