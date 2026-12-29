// Every sound is synthesised, so there are no audio files to load.
(function (g) {
  'use strict';
  let ctx = null, out = null, musicBus = null, timer = null, bar = 0;
  const state = { sound: true, music: false };

  function ready() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = g.AudioContext || g.webkitAudioContext;
    if (!AC) return false;
    try { ctx = new AC(); } catch { return false; }
    out = ctx.createGain(); out.gain.value = 0.5; out.connect(ctx.destination);
    musicBus = ctx.createGain(); musicBus.gain.value = 0.16;
    const soft = ctx.createBiquadFilter(); soft.type = 'lowpass'; soft.frequency.value = 1500;
    musicBus.connect(soft); soft.connect(out);
    return true;
  }
  function note(freq, at, len, { type = 'sine', vol = 0.2, to = out, attack = 0.008 } = {}) {
    const o = ctx.createOscillator(), a = ctx.createGain(), t = ctx.currentTime + at;
    o.type = type; o.frequency.value = freq;
    a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(vol, t + attack); a.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(a); a.connect(to); o.start(t); o.stop(t + len + 0.05);
  }
  const bell = (f, at, len = 0.9, vol = 0.16) => { note(f, at, len, { vol }); note(f * 2.01, at, len * 0.5, { vol: vol * 0.3 }); };
  const SOUNDS = {
    tap: () => note(520, 0, 0.07, { type: 'triangle', vol: 0.12 }),
    no: () => { note(196, 0, 0.14, { type: 'triangle', vol: 0.2 }); note(165, 0.09, 0.18, { type: 'triangle', vol: 0.2 }); },
    buy: () => { note(660, 0, 0.12, { type: 'triangle', vol: 0.14 }); note(990, 0.06, 0.18, { type: 'triangle', vol: 0.12 }); },
    route: () => { bell(523, 0); bell(784, 0.13); },
    country: () => { bell(392, 0); bell(523, 0.12); bell(659, 0.24, 1.2); },
    news: () => { bell(740, 0, 0.8, 0.11); bell(587, 0.22, 1, 0.11); },
    bad: () => { bell(440, 0, 0.7, 0.14); bell(349, 0.2, 0.9, 0.14); },
    goal: () => [523, 659, 784, 1047].forEach((f, i) => bell(f, i * 0.1, 1, 0.14)),
  };
  const CHORDS = [[196, 247, 294, 370], [165, 196, 247, 330], [131, 196, 247, 330], [147, 220, 262, 330]];
  function music() {
    clearTimeout(timer);
    if (!state.music || !ready()) return;
    const chord = CHORDS[bar++ % CHORDS.length];
    chord.forEach((f, i) => note(f, i * 0.06, 6.4, { type: 'triangle', vol: 0.22, to: musicBus, attack: 1.6 }));
    for (let i = 0; i < 4; i++) if (Math.random() < 0.6) note(chord[(i * 2 + 1) % 4] * 2, 0.8 + i * 1.2, 1.8, { vol: 0.2, to: musicBus, attack: 0.05 });
    timer = setTimeout(music, 5600);
  }
  g.Audio2 = {
    state,
    play(name) { if (state.sound && ready()) SOUNDS[name](); },
    setSound(on) { state.sound = on; },
    setMusic(on) { state.music = on; if (on) music(); else { clearTimeout(timer); } },
    quiet(hidden) { if (ctx) (hidden ? ctx.suspend() : ctx.resume()); },
  };
})(globalThis);
