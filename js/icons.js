// Vector art shared by the canvas map and the HTML panels.
(function (g) {
  'use strict';
  // Aircraft seen from above, nose to the right, centred on 0,0 and about 24 units long.
  const PLANES = {
    prop: 'M10.5 0C10 -1.4 8 -1.7 6 -1.7L3.4 -1.7L3 -12L-.4 -12L-1.4 -1.7L-7.6 -1L-8.4 -4.6L-10.4 -4.6L-10.2 0L-10.4 4.6L-8.4 4.6L-7.6 1L-1.4 1.7L-.4 12L3 12L3.4 1.7L6 1.7C8 1.7 10 1.4 10.5 0ZM3 -6.6L6 -6.6L6 -4.6L3 -4.6ZM3 4.6L6 4.6L6 6.6L3 6.6Z',
    small: 'M11.5 0C10.5 -1.3 8.6 -1.5 7 -1.5L2 -1.5L-3.6 -9.6L-5.8 -9.6L-2.6 -1.5L-5 -1.5L-5 -3.4L-8 -3.4L-8.2 -1.3L-10.4 -4L-12 -4L-11 0L-12 4L-10.4 4L-8.2 1.3L-8 3.4L-5 3.4L-5 1.5L-2.6 1.5L-5.8 9.6L-3.6 9.6L2 1.5L7 1.5C8.6 1.5 10.5 1.3 11.5 0Z',
    narrow: 'M12.5 0C11.5 -1.4 9.4 -1.6 7.6 -1.6L2.8 -1.6L.8 -4.4L2.2 -4.4L2.2 -6L-.4 -6L-4 -11.4L-6.2 -11.4L-2.8 -1.6L-8 -1.3L-10.6 -4.6L-12.2 -4.6L-11 0L-12.2 4.6L-10.6 4.6L-8 1.3L-2.8 1.6L-6.2 11.4L-4 11.4L-.4 6L2.2 6L2.2 4.4L.8 4.4L2.8 1.6L7.6 1.6C9.4 1.6 11.5 1.4 12.5 0Z',
    wide: 'M13.5 0C12.4 -1.9 10.2 -2.1 8.4 -2.1L3.8 -2.1L1.6 -4.8L3.4 -4.8L3.4 -7L-.2 -7L-4.6 -13L-7 -13L-3.2 -2.1L-8.4 -1.7L-11.4 -5.6L-13.2 -5.6L-11.8 0L-13.2 5.6L-11.4 5.6L-8.4 1.7L-3.2 2.1L-7 13L-4.6 13L-.2 7L3.4 7L3.4 4.8L1.6 4.8L3.8 2.1L8.4 2.1C10.2 2.1 12.4 1.9 13.5 0Z',
    jumbo: 'M14.5 0C13.6 -2.3 11 -2.6 9 -2.6L4.6 -2.6L2.8 -4.6L4.6 -4.6L4.6 -6.6L1.2 -6.6L-1.2 -9.2L.8 -9.2L.8 -11L-2.6 -11L-5.4 -14L-8 -14L-3.8 -2.6L-9 -2L-12.4 -6.4L-14.4 -6.4L-12.8 0L-14.4 6.4L-12.4 6.4L-9 2L-3.8 2.6L-8 14L-5.4 14L-2.6 11L.8 11L.8 9.2L-1.2 9.2L1.2 6.6L4.6 6.6L4.6 4.6L2.8 4.6L4.6 2.6L9 2.6C11 2.6 13.6 2.3 14.5 0Z',
    sst: 'M16 0C13 -.9 9 -1.2 5.4 -1.3L-1.6 -4.2L-9.4 -8.6L-11.6 -8.6L-10.8 -1.4L-13.6 0L-10.8 1.4L-11.6 8.6L-9.4 8.6L-1.6 4.2L5.4 1.3C9 1.2 13 .9 16 0Z',
  };

  const stroke = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const UI = {
    routes: stroke('<circle cx="5" cy="18" r="2.4"/><circle cx="19" cy="6" r="2.4"/><path d="M6.5 16C8 9 12 6 16.5 6"/>'),
    world: stroke('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3.6 6 3.6 9s-.6 6-3.6 9c-3-3-3.6-6-3.6-9S9 6 12 3Z"/>'),
    hangar: stroke('<path d="M3 20V11l9-6 9 6v9"/><path d="M7 20v-6h10v6M7 17h10"/>'),
    hq: stroke('<path d="M4 20V8l7-4v16M11 20V10l9 3v7M3 20h18M7 10v.01M7 14v.01M15 15.5v.01"/>'),
    money: stroke('<path d="M4 20V11M10 20V5M16 20v-7M21 20H3"/>'),
    goals: stroke('<path d="M6 21V4M6 5h12l-3 4 3 4H6"/>'),
    menu: stroke('<path d="M4 7h16M4 12h16M4 17h16"/>'),
    close: stroke('<path d="M6 6l12 12M18 6L6 18"/>'),
    plus: stroke('<path d="M12 5v14M5 12h14"/>'),
    minus: stroke('<path d="M5 12h14"/>'),
    globe: stroke('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
    layers: stroke('<path d="M12 4l9 5-9 5-9-5 9-5ZM4 14l8 4.5 8-4.5"/>'),
    warn: stroke('<path d="M12 4l9 16H3L12 4ZM12 10v4M12 17v.01"/>'),
    check: stroke('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
    back: stroke('<path d="M14 6l-6 6 6 6"/>'),
    people: stroke('<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-4 2.5-6 6-6s6 2 6 6M16 5.2a3.2 3.2 0 010 5.8M17.5 14.4c2.2.7 3.5 2.6 3.5 5.6"/>'),
    star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.8l2.8 6 6.4.8-4.7 4.5 1.2 6.5L12 17.4l-5.7 3.2 1.2-6.5L2.8 9.600l6.400-.8z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
  };
  for (const n of [1, 2, 3]) {
    UI['play' + n] = `<svg viewBox="0 0 ${10 + n * 8} 24" aria-hidden="true"><path fill="currentColor" d="${Array.from({ length: n }, (_, i) => `M${5 + i * 8} 5l9 7-9 7z`).join('')}"/></svg>`;
  }
  const plane = (shape, color = 'currentColor') =>
    `<svg class="plane" viewBox="-17 -15 34 30" aria-hidden="true"><path transform="rotate(-90)" fill="${color}" d="${PLANES[shape]}"/></svg>`;

  // The side view used on the title screen. The livery colour paints the tail.
  const jet = (livery) => `
    <svg class="jet" viewBox="0 0 700 250" aria-hidden="true">
      <defs><clipPath id="body"><path d="M66 96C180 90 440 88 548 90C612 92 652 108 668 127C652 146 604 156 540 156L210 156C150 154 96 132 52 108Z"/></clipPath></defs>
      <path fill="#c9d6d8" d="M352 134L430 134L338 82L318 82Z"/>
      <path fill="${livery}" d="M52 104L10 14Q9 8 16 8L56 8Q62 8 66 14L150 94Z"/>
      <path fill="#fff" fill-opacity=".9" d="M24 34L73 34L84 48L30 48Z"/>
      <path fill="#ffc72c" d="M33 55L90 55L98 66L38 66Z"/>
      <path fill="#fffdf6" d="M66 96C180 90 440 88 548 90C612 92 652 108 668 127C652 146 604 156 540 156L210 156C150 154 96 132 52 108Z"/>
      <g clip-path="url(#body)">
        <path fill="#e0263c" d="M20 128L700 122L700 129L20 136Z"/><path fill="#ff8a34" d="M20 136L700 129L700 136L20 144Z"/><path fill="#ffc72c" d="M20 144L700 136L700 142L20 152Z"/>
        <path fill="#0e2f3c" fill-opacity=".09" d="M20 146L700 146L700 160L20 160Z"/>
      </g>
      <g fill="#0e2f3c">${Array.from({ length: 27 }, (_, i) => `<rect x="${168 + i * 14.500}" y="${107 - (i > 20 ? 0 : 0)}" width="6.500" height="9" rx="3"/>`).join('')}<path d="M606 104L634 108Q642 112 646 117L616 116Z"/></g>
      <path fill="#0e2f3c" fill-opacity=".25" d="M148 103h9v24h-9zM572 102h10v25h-10z"/>
      <path fill="#dfe8e6" d="M44 104L112 104L46 126L18 126Z"/>
      <rect x="318" y="162" width="78" height="31" rx="14" fill="${livery}"/><path fill="#0e2f3c" d="M384 163q14 3 14 15t-14 15q6-15 0-30Z"/>
      <path fill="#eef3f0" d="M268 140L420 140Q410 150 392 156L206 236Q190 242 176 240L170 238Z"/>
      <path fill="#0e2f3c" fill-opacity=".14" d="M268 140L300 140L186 239L170 238Z"/>
    </svg>`;

  g.Icons = { PLANES, UI, plane, jet };
})(globalThis);
