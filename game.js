(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const overlay = document.getElementById("overlay");
  const startBtn = document.getElementById("startBtn");
  const restartBtn = document.getElementById("restartBtn");
  const soundBtn = document.getElementById("soundBtn");
  const musicBtn = document.getElementById("musicBtn");
  const tiltBtn = document.getElementById("tiltBtn");
  const fullscreenBtn = document.getElementById("fullscreenBtn");
  const fsHint = document.getElementById("fsHint");
  const pauseMenu = document.getElementById("pauseMenu");
  const resumeBtn = document.getElementById("resumeBtn");
  const installBtn = document.getElementById("installBtn");
  const gameWrap = document.getElementById("gameWrap");
  const rotateHint = document.getElementById("rotateHint");
  const isTouch = window.matchMedia("(pointer: coarse)").matches || "ontouchstart" in window;

  let WIDTH = canvas.width;
  let HEIGHT = canvas.height;
  let cameraDepth = 0.84;

  function resizeCanvas() {
    const rect = gameWrap.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, isTouch ? 1.75 : 2);
    const w = Math.max(320, Math.round(rect.width * dpr));
    const h = Math.max(240, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    WIDTH = canvas.width;
    HEIGHT = canvas.height;
    rotateHint.hidden = !(isTouch && window.innerHeight > window.innerWidth);
  }
  window.addEventListener("resize", resizeCanvas);
  window.addEventListener("orientationchange", () => setTimeout(resizeCanvas, 120));
  const SEGMENT_LENGTH = 200;
  const RUMBLE_LENGTH = 3;
  const ROAD_WIDTH = 2850;
  const CAMERA_HEIGHT = 1020;
  const CAMERA_DEPTH = 0.84; // base; cameraDepth eases wider at speed
  const DRAW_DISTANCE = 185;
  const PLAYER_Z = CAMERA_HEIGHT * CAMERA_DEPTH;
  const MAX_SPEED = 9800;
  const TOTAL_LAPS = 3;

  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeIn = (a, b, t) => a + (b - a) * t * t;
  const easeInOut = (a, b, t) => a + (b - a) * (-Math.cos(t * Math.PI) / 2 + 0.5);
  const overlap = (x1, w1, x2, w2, percent = 1) => {
    const half1 = (w1 * percent) / 2;
    const half2 = (w2 * percent) / 2;
    return x1 - half1 < x2 + half2 && x1 + half1 > x2 - half2;
  };
  const formatTime = (seconds) => {
    if (!Number.isFinite(seconds)) return "--:--.-";
    const m = Math.floor(seconds / 60);
    const s = seconds - m * 60;
    return `${m}:${s.toFixed(1).padStart(4, "0")}`;
  };
  const ordinal = (n) => `${n}${["th", "st", "nd", "rd"][n % 10 > 3 || Math.floor(n % 100 / 10) === 1 ? 0 : n % 10]}`;

  let segments = [];
  let trackLength = 0;
  let lastY = 0;

  function addSegment(curve, y) {
    const n = segments.length;
    segments.push({
      index: n,
      curve,
      p1: { world: { y: lastY, z: n * SEGMENT_LENGTH }, camera: {}, screen: {} },
      p2: { world: { y, z: (n + 1) * SEGMENT_LENGTH }, camera: {}, screen: {} },
      color: Math.floor(n / RUMBLE_LENGTH) % 2,
      itemBox: null,
      poop: null,
      boostPad: false,
      scenery: null,
      looped: false,
      fog: 0,
      clip: HEIGHT
    });
    lastY = y;
  }

  function addRoad(enter, hold, leave, curve, y = 0) {
    const startY = lastY;
    const endY = startY + y * SEGMENT_LENGTH;
    const total = enter + hold + leave;
    for (let n = 0; n < enter; n++) addSegment(easeIn(0, curve, n / enter), easeInOut(startY, endY, n / total));
    for (let n = 0; n < hold; n++) addSegment(curve, easeInOut(startY, endY, (enter + n) / total));
    for (let n = 0; n < leave; n++) addSegment(easeInOut(curve, 0, n / leave), easeInOut(startY, endY, (enter + hold + n) / total));
  }

  function buildTrack() {
    segments = [];
    lastY = 0;

    addRoad(35, 35, 35, 0, 0);          // start straight
    addRoad(35, 45, 35, 2.2, 12);       // sweeping right, uphill
    addRoad(30, 35, 30, -3.4, -8);      // left hairpin-ish
    addRoad(25, 45, 25, 0, 18);         // climb
    addRoad(35, 40, 35, 4.2, -22);      // fast downhill right
    addRoad(30, 30, 30, -2.0, 0);
    addRoad(25, 25, 25, 5.2, 6);        // tight right
    addRoad(25, 25, 25, -5.2, -6);      // tight left (S-bend)
    addRoad(35, 55, 35, 0, 24);         // long climb
    addRoad(40, 45, 40, -2.8, -30);     // downhill left
    addRoad(30, 35, 30, 3.2, 0);
    addRoad(25, 45, 25, 0, -12);
    addRoad(35, 35, 35, -4.6, 14);
    addRoad(35, 50, 35, 1.8, -10);
    addRoad(30, 30, 30, 0, 0);

    // Flatten the join back to the start line.
    const joinSegments = 45;
    const startJoinY = lastY;
    for (let n = 0; n < joinSegments; n++) {
      addSegment(0, easeInOut(startJoinY, 0, n / joinSegments));
    }

    trackLength = segments.length * SEGMENT_LENGTH;

    const itemOffsets = [-0.62, 0, 0.62, -0.35, 0.35];
    segments.forEach((segment, i) => {
      if (i > 70 && i % 58 === 0) {
        segment.itemBox = { offset: itemOffsets[(i / 58) % itemOffsets.length], takenOnLap: -1 };
      }
      if (i > 120 && i % 145 === 0) segment.boostPad = true;
      if (i > 90 && i % 97 === 13 && !segment.itemBox && !segment.boostPad) {
        segment.poop = {
          offset: [-0.62, -0.28, 0.08, 0.34, 0.66, -0.05][Math.floor(i / 97) % 6],
          hitOnLap: -1,
          lastRivalHit: -10
        };
      }
      if (i % 9 === 0) {
        segment.scenery = {
          side: i % 18 === 0 ? -1 : 1,
          offset: 1.75 + ((i * 37) % 10) / 18,
          type: ["pine", "sign", "tree", "billboard", "lamp", "bush", "grandstand", "tyres", "balloon", "cone"][(i / 9) % 10]
        };
      }
    });
  }

  const rivalDefs = [
    { name: "Nova", color: "#ff5964", skill: 0.965 },
    { name: "Bolt", color: "#ffd23f", skill: 0.945 },
    { name: "Pico", color: "#06d6a0", skill: 0.925 }
  ];

  const keys = { left: false, right: false, up: false, down: false, drift: false };
  let state = "ready"; // ready | countdown | racing | paused | finished
  let position = 0;
  let playerX = 0;
  let speed = 0;
  let lap = 1;
  let raceTime = 0;
  let lapStartTime = 0;
  let bestLap = Infinity;
  let countdown = 3.999;
  let lastCountdownBeep = 4;
  let boostTimer = 0;
  let shieldTimer = 0;
  let spinTimer = 0;
  let driftCharge = 0;
  let wasDrifting = false;
  let shake = 0;
  let item = null;
  let message = "";
  let messageTimer = 0;
  let rivals = [];
  let oilSlicks = [];
  let steerSmooth = 0;
  let steerAnalog = 0;
  let tiltSteer = 0;
  let tiltOn = false;
  let tiltNeutral = 0;
  let tiltCalibrateUntil = 0;
  let tiltPermissionAsked = false;
  let tiltMotionSeen = false;
  let particles = [];
  let splatTimer = 0;
  let splatBlobs = [];
  let braking = false;
  let skyOffset = 0;
  let hillOffset = 0;
  let finishedPosition = null;

  let audioCtx = null;
  let engineOsc = null;
  let engineGain = null;
  let soundOn = false;
  let musicOn = true;
  let musicGain = null;
  let musicFilter = null;
  let duckGain = null;
  let musicTimer = null;
  let musicStep = 0;
  let musicNextTime = 0;
  let noiseBuffer = null;

  function resetRace() {
    buildTrack();
    position = 0;
    playerX = 0;
    speed = 0;
    lap = 1;
    raceTime = 0;
    lapStartTime = 0;
    bestLap = Infinity;
    countdown = 3.999;
    lastCountdownBeep = 4;
    boostTimer = 0;
    shieldTimer = 0;
    spinTimer = 0;
    driftCharge = 0;
    wasDrifting = false;
    shake = 0;
    item = null;
    message = "";
    messageTimer = 0;
    oilSlicks = [];
    particles = [];
    splatTimer = 0;
    splatBlobs = [];
    steerSmooth = 0;
    finishedPosition = null;
    rivals = rivalDefs.map((def, i) => ({
      ...def,
      progress: (i + 2) * SEGMENT_LENGTH * 2.2,
      offset: [-0.55, 0.55, -0.25, 0.25, -0.7, 0.7, 0, -0.4, 0.4, -0.62, 0.62, -0.15, 0.15, -0.8, 0.8][i],
      baseOffset: [-0.55, 0.55, -0.25, 0.25, -0.7, 0.7, 0, -0.4, 0.4, -0.62, 0.62, -0.15, 0.15, -0.8, 0.8][i],
      speed: 0,
      slowTimer: 0,
      finishedAt: null,
      wobble: Math.random() * Math.PI * 2
    }));
  }

  function findSegment(z) {
    const wrapped = ((z % trackLength) + trackLength) % trackLength;
    return segments[Math.floor(wrapped / SEGMENT_LENGTH) % segments.length];
  }

  function playerProgress() {
    return (lap - 1) * trackLength + position;
  }

  function standings() {
    const entries = rivals.map((rival) => ({
      name: rival.name, color: rival.color, progress: rival.progress,
      finishedAt: rival.finishedAt, me: false
    }));
    entries.push({
      name: "You", color: "#247bff", progress: playerProgress(),
      finishedAt: null, me: true
    });
    return entries.sort((a, b) => {
      if (a.finishedAt && b.finishedAt) return a.finishedAt - b.finishedAt;
      if (a.finishedAt) return -1;
      if (b.finishedAt) return 1;
      return b.progress - a.progress;
    });
  }

  function currentPosition() {
    const progress = playerProgress();
    return 1 + rivals.filter((rival) => rival.progress > progress).length;
  }

  function showMessage(text, seconds = 2.2) {
    message = text;
    messageTimer = seconds;
  }

  function buzz(pattern) {
    if (isTouch && navigator.vibrate) navigator.vibrate(pattern);
  }

  function spawnParticles(x, y, count, options = {}) {
    for (let i = 0; i < count; i++) {
      particles.push({
        x, y,
        vx: (Math.random() - 0.5) * (options.spread || 160),
        vy: (Math.random() - 0.7) * (options.rise || 90),
        life: 0.45 + Math.random() * 0.7,
        age: 0,
        size: (options.size || 5) * (0.6 + Math.random()),
        color: options.color || "rgba(255,255,255,.55)",
        grow: options.grow || 14
      });
    }
    if (particles.length > 340) particles.splice(0, particles.length - 340);
  }

  function squishSound() {
    ensureAudio();
    const t = audioCtx.currentTime;
    // Wet splat: filtered noise burst + a pitch-dropping squelch.
    const source = audioCtx.createBufferSource();
    source.buffer = noiseBuffer;
    const filter = audioCtx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1400, t);
    filter.frequency.exponentialRampToValueAtTime(180, t + 0.32);
    const gain = audioCtx.createGain();
    gain.gain.setValueAtTime(0.65, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
    source.connect(filter).connect(gain).connect(audioCtx.destination);
    source.start(t, Math.random() * 0.2);
    source.stop(t + 0.42);
    const osc = audioCtx.createOscillator();
    const oscGain = audioCtx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(320, t);
    osc.frequency.exponentialRampToValueAtTime(55, t + 0.3);
    oscGain.gain.setValueAtTime(0.4, t);
    oscGain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
    osc.connect(oscGain).connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + 0.38);
    // Little secondary squelches as it settles.
    [0.12, 0.24].forEach((delay, i) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(220 - i * 60, t + delay);
      o.frequency.exponentialRampToValueAtTime(70, t + delay + 0.12);
      g.gain.setValueAtTime(0.16, t + delay);
      g.gain.exponentialRampToValueAtTime(0.001, t + delay + 0.14);
      o.connect(g).connect(audioCtx.destination);
      o.start(t + delay);
      o.stop(t + delay + 0.16);
    });
  }

  function splatScreen() {
    splatTimer = 2.8;
    splatBlobs = [];
    for (let i = 0; i < 46; i++) {
      splatBlobs.push({
        x: Math.random(),
        y: Math.random() * 0.92,
        r: 0.03 + Math.random() * 0.11,
        drip: 0.04 + Math.random() * 0.22,
        shade: Math.random()
      });
    }
  }

  function beep(freq = 660, duration = 0.12, type = "sine", volume = 0.08) {
    if (!soundOn || !audioCtx) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  }

  function ensureAudio() {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      musicFilter = audioCtx.createBiquadFilter();
      musicFilter.type = "lowpass";
      musicFilter.frequency.value = 5200;
      duckGain = audioCtx.createGain();
      duckGain.gain.value = 1;
      musicGain = audioCtx.createGain();
      musicGain.gain.value = 0.5;
      musicFilter.connect(duckGain).connect(musicGain).connect(audioCtx.destination);
      const len = audioCtx.sampleRate * 0.5;
      noiseBuffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (audioCtx.state === "suspended") audioCtx.resume();
    return audioCtx;
  }

  const midiHz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

  function playNote(midi, time, duration, type, volume, destination, vibrato) {
    const osc = audioCtx.createOscillator();
    if (vibrato) {
      const lfo = audioCtx.createOscillator();
      const lfoGain = audioCtx.createGain();
      lfo.frequency.value = 6.2;
      lfoGain.gain.setValueAtTime(0, time);
      lfoGain.gain.linearRampToValueAtTime(midiHz(midi) * 0.012, time + duration * 0.6);
      lfo.connect(lfoGain).connect(osc.frequency);
      lfo.start(time);
      lfo.stop(time + duration + 0.05);
    }
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = midiHz(midi);
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(volume, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
    osc.connect(gain).connect(destination || musicFilter);
    osc.start(time);
    osc.stop(time + duration + 0.05);
  }

  function playDrum(kind, time) {
    if (kind === "kick") {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(150, time);
      osc.frequency.exponentialRampToValueAtTime(42, time + 0.12);
      gain.gain.setValueAtTime(0.55, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.16);
      osc.connect(gain).connect(musicGain);
      osc.start(time);
      osc.stop(time + 0.2);
      // Sidechain pump: everything else ducks under the kick.
      if (duckGain) {
        duckGain.gain.cancelScheduledValues(time);
        duckGain.gain.setValueAtTime(0.55, time);
        duckGain.gain.linearRampToValueAtTime(1, time + 0.22);
      }
      return;
    }
    const source = audioCtx.createBufferSource();
    source.buffer = noiseBuffer;
    const filter = audioCtx.createBiquadFilter();
    const gain = audioCtx.createGain();
    if (kind === "snare") {
      filter.type = "bandpass";
      filter.frequency.value = 1900;
      gain.gain.setValueAtTime(0.32, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.13);
    } else { // hat
      filter.type = "highpass";
      filter.frequency.value = 7500;
      gain.gain.setValueAtTime(0.11, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.045);
    }
    source.connect(filter).connect(gain).connect(musicGain);
    source.start(time, Math.random() * 0.2);
    source.stop(time + 0.18);
  }

  // An earworm 145 BPM loop: an 8-bar hook you will hum afterwards.
  // Am - F - C - G twice, ending on E for tension before the drop back.
  const CHORDS = [
    { root: 45, tones: [57, 60, 64] },  // Am
    { root: 41, tones: [53, 57, 60] },  // F
    { root: 48, tones: [60, 64, 67] },  // C
    { root: 43, tones: [55, 59, 62] },  // G
    { root: 45, tones: [57, 60, 64] },  // Am
    { root: 41, tones: [53, 57, 60] },  // F
    { root: 48, tones: [60, 64, 67] },  // C
    { root: 40, tones: [52, 56, 59] }   // E (tension!)
  ];
  // The hook: a short motif, answered, then climbed. -1 = rest.
  const LEAD = [
    76, -1, 76, 79, -1, 76, -1, 72, 74, -1, 72, -1, 69, -1, -1, -1,
    72, -1, 72, 76, -1, 72, -1, 69, 70, -1, 69, -1, 65, -1, -1, -1,
    76, -1, 76, 79, -1, 76, -1, 79, 81, -1, 79, 76, 74, -1, -1, -1,
    74, -1, 74, 79, -1, 74, -1, 71, 72, -1, 71, -1, 67, -1, 71, -1,
    76, -1, 76, 79, -1, 76, -1, 72, 74, -1, 72, -1, 69, -1, 72, -1,
    77, -1, 76, 72, -1, 69, -1, 72, 74, -1, 72, 69, 65, -1, -1, -1,
    79, -1, 81, 84, -1, 81, 79, -1, 76, -1, 74, 76, 79, -1, -1, -1,
    80, -1, 80, 76, -1, 75, -1, 76, 79, -1, 76, -1, 71, -1, -1, -1
  ];
  const BPM = 145;

  function scheduleMusicStep(step, time) {
    const bar = Math.floor(step / 16) % 8;
    const s16 = step % 16;
    const chord = CHORDS[bar];
    const stepDur = 60 / BPM / 4;
    const fillBar = bar === 7;

    if (s16 % 4 === 0) playDrum("kick", time);
    if (fillBar && s16 >= 12) playDrum("snare", time); // drum fill into the drop
    else if (s16 === 4 || s16 === 12) playDrum("snare", time);
    if (s16 % 2 === 0) playDrum("hat", time);
    if (s16 === 7 || s16 === 15) playDrum("hat", time + stepDur / 2);
    // Riser noise in the last bar.
    if (fillBar && s16 === 0) {
      const source = audioCtx.createBufferSource();
      source.buffer = noiseBuffer;
      source.loop = true;
      const filter = audioCtx.createBiquadFilter();
      filter.type = "bandpass";
      filter.Q.value = 6;
      filter.frequency.setValueAtTime(500, time);
      filter.frequency.exponentialRampToValueAtTime(5200, time + stepDur * 16);
      const gain = audioCtx.createGain();
      gain.gain.setValueAtTime(0.001, time);
      gain.gain.exponentialRampToValueAtTime(0.14, time + stepDur * 15);
      gain.gain.exponentialRampToValueAtTime(0.001, time + stepDur * 16);
      source.connect(filter).connect(gain).connect(musicGain);
      source.start(time);
      source.stop(time + stepDur * 16 + 0.05);
    }

    // Funky syncopated bass: root, root, octave, fifth, walk-up.
    const bassPattern = [0, -1, 0, 12, -1, 0, -1, 7, 0, -1, 0, 12, -1, 10, 12, -1];
    const bassNote = bassPattern[s16];
    if (bassNote >= 0) {
      playNote(chord.root + bassNote, time, stepDur * 1.6, "triangle", 0.36);
      playNote(chord.root + bassNote, time, stepDur * 1.1, "square", 0.08);
    }
    // Chord stabs answering the lead.
    if (s16 === 6 || s16 === 14) {
      chord.tones.forEach((tone) => playNote(tone + 12, time, stepDur * 1.5, "sawtooth", 0.04));
    }
    // Arpeggio sparkle, quieter under the hook.
    const arpTone = chord.tones[[0, 1, 2, 1][s16 % 4]] + 24;
    playNote(arpTone, time, stepDur * 0.9, "square", 0.032);
    // The hook itself, doubled with a soft octave and vibrato.
    const lead = LEAD[step % 128];
    if (lead > 0) {
      playNote(lead, time, stepDur * 2.8, "triangle", 0.23, null, true);
      playNote(lead, time, stepDur * 2.2, "square", 0.045);
      playNote(lead + 12, time, stepDur * 1.6, "sine", 0.045);
    }
  }

  function startMusic() {
    if (!musicOn || musicTimer) return;
    ensureAudio();
    musicStep = 0;
    musicNextTime = audioCtx.currentTime + 0.06;
    const tick = () => {
      const stepDur = 60 / BPM / 4;
      while (musicNextTime < audioCtx.currentTime + 0.14) {
        scheduleMusicStep(musicStep, musicNextTime);
        musicStep += 1;
        musicNextTime += stepDur;
      }
      // Open the filter up as the race heats up.
      const target = state === "racing" ? 3800 + (speed / MAX_SPEED) * 5200 : 2600;
      musicFilter.frequency.setTargetAtTime(target, audioCtx.currentTime, 0.25);
      musicGain.gain.setTargetAtTime(state === "paused" ? 0.16 : 0.5, audioCtx.currentTime, 0.2);
    };
    tick();
    musicTimer = setInterval(tick, 40);
    if (musicTimer && musicTimer.unref) musicTimer.unref();
  }

  function stopMusic() {
    if (musicTimer) clearInterval(musicTimer);
    musicTimer = null;
  }

  function setMusic(on) {
    musicOn = on;
    musicBtn.textContent = on ? "🎵 Music on" : "🎵 Music off";
    musicBtn.setAttribute("aria-pressed", String(on));
    if (on) startMusic();
    else stopMusic();
  }

  function setSound(on) {
    soundOn = on;
    soundBtn.textContent = on ? "🔊 Sound on" : "🔇 Sound off";
    soundBtn.setAttribute("aria-pressed", String(on));
    if (on) ensureAudio();
    if (on && !engineOsc) {
      engineOsc = audioCtx.createOscillator();
      engineGain = audioCtx.createGain();
      engineOsc.type = "sawtooth";
      engineOsc.frequency.value = 55;
      engineGain.gain.value = 0;
      engineOsc.connect(engineGain).connect(audioCtx.destination);
      engineOsc.start();
    }
    if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
    if (!on && engineGain) engineGain.gain.value = 0;
  }

  function giveItem() {
    const pos = currentPosition();
    const pool = pos <= 2
      ? ["Oil Slick", "Shield", "Turbo"]
      : pos <= 5
        ? ["Turbo", "Shield", "Rocket", "Oil Slick"]
        : ["Rocket", "Turbo", "Turbo", "Shield"];
    item = pool[Math.floor(Math.random() * pool.length)];
    showMessage(isTouch ? `Got ${item}! Tap to use it.` : `Got ${item}! Press Space to use it.`);
    buzz(25);
    beep(880, 0.12, "triangle", 0.09);
    setTimeout(() => beep(1320, 0.14, "triangle", 0.07), 90);
  }

  function useItem() {
    if (state !== "racing" || !item) return;
    const used = item;
    item = null;

    if (used === "Turbo") {
      boostTimer = Math.max(boostTimer, 2.4);
      buzz([18, 30, 18]);
      showMessage("Turbo boost!");
      beep(440, 0.35, "sawtooth", 0.06);
    } else if (used === "Shield") {
      shieldTimer = 8;
      showMessage("Shield up!");
      beep(740, 0.2, "sine", 0.08);
    } else if (used === "Oil Slick") {
      oilSlicks.push({ progress: playerProgress() - SEGMENT_LENGTH * 2, offset: playerX, owner: "player", life: 25 });
      showMessage("Oil slick dropped!");
      beep(300, 0.18, "square", 0.05);
    } else if (used === "Rocket") {
      const ahead = rivals
        .filter((rival) => rival.progress > playerProgress())
        .sort((a, b) => a.progress - b.progress)[0];
      if (ahead) {
        ahead.slowTimer = Math.max(ahead.slowTimer, 3.2);
        showMessage(`Rocket hit ${ahead.name}!`);
      } else {
        boostTimer = Math.max(boostTimer, 1.4);
        showMessage("No one ahead — rocket boost!");
      }
      beep(980, 0.25, "sawtooth", 0.07);
    }
  }

  function updateRivals(dt) {
    const progress = playerProgress();
    rivals.forEach((rival) => {
      const segment = findSegment(rival.progress);
      const curvePenalty = 1 - Math.min(0.22, Math.abs(segment.curve) * 0.035);
      const rubberBand = clamp(1 + (progress - rival.progress) / trackLength * 0.10, 0.94, 1.07);
      let target = MAX_SPEED * rival.skill * curvePenalty * rubberBand;
      if (rival.slowTimer > 0) {
        rival.slowTimer -= dt;
        target *= 0.38;
      }
      rival.speed = lerp(rival.speed, target, clamp(dt * 1.8, 0, 1));
      rival.progress += rival.speed * dt;
      rival.wobble += dt * 0.9;
      rival.offset = clamp(rival.baseOffset + Math.sin(rival.wobble) * 0.28 - segment.curve * 0.035, -0.85, 0.85);

      if (segment.poop && Math.abs(rival.offset - segment.poop.offset) < 0.4
          && raceTime - segment.poop.lastRivalHit > 6 && rival.slowTimer <= 0) {
        segment.poop.lastRivalHit = raceTime;
        rival.slowTimer = 2.1;
        showMessage(`💩 ${rival.name} drove through poop!`, 1.6);
      }

      oilSlicks.forEach((oil) => {
        if (oil.owner !== rival.name && Math.abs(rival.progress - oil.progress) < SEGMENT_LENGTH * 0.7 && Math.abs(rival.offset - oil.offset) < 0.45 && rival.slowTimer <= 0) {
          rival.slowTimer = 2.4;
          oil.life = 0;
          if (oil.owner === "player") showMessage(`${rival.name} slipped on your oil!`);
        }
      });

      if (!rival.finishedAt && rival.progress >= TOTAL_LAPS * trackLength) {
        rival.finishedAt = raceTime;
        if (state === "racing") {
          showMessage(`🏁 ${rival.name} finished first!`, 2.5);
          setTimeout(() => finishRace({ name: rival.name, me: false }), 900);
        }
      }
    });
  }

  function finishRace(winner) {
    if (state === "finished") return;
    state = "finished";
    const board = standings();
    finishedPosition = board.findIndex((entry) => entry.me) + 1;
    const playerWon = !winner || winner.me;
    const winnerName = playerWon ? "You" : winner.name;
    const title = playerWon
      ? "🏆 You win the gold trophy!"
      : `${winnerName} wins the gold trophy`;
    const rows = board.map((entry, i) => `
        <div class="${entry.me ? "me" : ""} ${i === 0 ? "winner-row" : ""}">
          <span>${i + 1}. ${i === 0 ? "🏆 " : ""}${entry.name}</span>
          <span>${entry.finishedAt ? formatTime(entry.finishedAt) : entry.me ? formatTime(raceTime) : `-${Math.max(0, Math.round((board[0].progress - entry.progress) / 55))}m`}</span>
        </div>`).join("");
    overlay.innerHTML = `
      <div class="card">
        <div class="badge">RACE OVER · 3 LAPS COMPLETE</div>
        <div class="trophy">🏆</div>
        <h2>${title}</h2>
        <p>${playerWon
          ? `Champion! You finished 1st of ${board.length} in <strong>${formatTime(raceTime)}</strong>.`
          : `You finished <strong>${ordinal(finishedPosition)}</strong> of ${board.length}. Best lap <strong>${formatTime(bestLap)}</strong>.`}</p>
        <div class="standings">${rows}</div>
        <button id="againBtn" type="button" class="primary">Race again</button>
      </div>`;
    overlay.classList.remove("hidden");
    document.getElementById("againBtn").addEventListener("click", startRace);
    // Confetti burst over the finish.
    for (let i = 0; i < 90; i++) {
      spawnParticles(Math.random() * WIDTH, HEIGHT * 0.15, 1, {
        color: ["#ffd23f", "#ff5964", "#00bbf9", "#06d6a0", "#f15bb5"][i % 5],
        size: HEIGHT * 0.008, spread: 260, rise: 320
      });
    }
    buzz(playerWon ? [40, 60, 40, 60, 120] : [70, 50, 70]);
    // Little victory fanfare.
    ensureAudio();
    [523, 659, 784, 1046, 784, 1046].forEach((freq, i) => {
      setTimeout(() => beep(freq, 0.32, "triangle", 0.1), i * 150);
    });
    if (!soundOn) {
      // Fanfare should be heard even if engine sound is off: play via music bus.
      [523, 659, 784, 1046].forEach((midiFreq, i) => {
        const t = audioCtx.currentTime + i * 0.15;
        playNote([72, 76, 79, 84][i], t, 0.4, "triangle", 0.22);
      });
    }
  }

  function update(dt) {
    if (messageTimer > 0) messageTimer -= dt;
    particles.forEach((particle) => {
      particle.age += dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += 60 * dt;
      particle.size += particle.grow * dt;
    });
    particles = particles.filter((particle) => particle.age < particle.life);
    if (splatTimer > 0) splatTimer = Math.max(0, splatTimer - dt);
    oilSlicks.forEach((oil) => { oil.life -= dt; });
    oilSlicks = oilSlicks.filter((oil) => oil.life > 0);

    if (state === "countdown") {
      countdown -= dt;
      const beepNumber = Math.ceil(countdown);
      if (beepNumber !== lastCountdownBeep && beepNumber >= 1 && beepNumber <= 3) {
        lastCountdownBeep = beepNumber;
        beep(440, 0.14, "square", 0.07);
      }
      if (countdown <= 0) {
        state = "racing";
        showMessage("GO!", 1.1);
        beep(880, 0.35, "square", 0.09);
      }
      return;
    }

    if (state !== "racing") return;

    raceTime += dt;
    boostTimer = Math.max(0, boostTimer - dt);
    shieldTimer = Math.max(0, shieldTimer - dt);
    spinTimer = Math.max(0, spinTimer - dt);
    shake = Math.max(0, shake - dt * 2.5);

    const playerSegment = findSegment(position + PLAYER_Z);
    const speedPercent = speed / MAX_SPEED;
    const digitalSteer = (keys.left ? -1 : 0) + (keys.right ? 1 : 0);
    const rawSteer = clamp(digitalSteer + steerAnalog + (tiltOn ? tiltSteer : 0), -1, 1);
    steerSmooth = lerp(steerSmooth, rawSteer, clamp(dt * 11, 0, 1));
    const steer = steerSmooth;
    braking = keys.down && speed > MAX_SPEED * 0.08;
    const drifting = keys.drift && Math.abs(steer) > 0.25 && speed > MAX_SPEED * 0.42 && spinTimer <= 0;

    if (drifting) {
      driftCharge += dt;
      playerX += steer * dt * (2.15 + speedPercent * 0.75);
      spawnParticles(WIDTH / 2 + (Math.random() - 0.5) * WIDTH * 0.16, HEIGHT - HEIGHT * 0.055, 2,
        { color: "rgba(235,240,248,.5)", size: HEIGHT * 0.012, spread: 220, rise: 70 });
      if (driftCharge > 0.75 && Math.random() < dt * 8) beep(1200 + Math.random() * 500, 0.04, "sawtooth", 0.015);
    } else {
      if (wasDrifting && driftCharge > 0.75) {
        boostTimer = Math.max(boostTimer, driftCharge > 1.6 ? 1.5 : 0.85);
        showMessage(driftCharge > 1.6 ? "Super drift boost!" : "Drift boost!", 1.4);
        buzz([15, 25, 35]);
        beep(660, 0.22, "sawtooth", 0.06);
      }
      driftCharge = 0;
      playerX += steer * dt * (1.35 + speedPercent * 1.15);
    }
    wasDrifting = drifting;

    // Centrifugal force pushes the kart out of corners.
    playerX -= dt * speedPercent * playerSegment.curve * 0.34;
    playerX = clamp(playerX, -2.4, 2.4);

    const offRoad = Math.abs(playerX) > 1.02;
    const maxSpeed = (boostTimer > 0 ? MAX_SPEED * 1.42 : MAX_SPEED) * (offRoad ? 0.46 : 1);

    if (spinTimer > 0) {
      speed = Math.max(0, speed - MAX_SPEED * 1.5 * dt);
    } else if (keys.up || (isTouch && !keys.down)) {
      const headroom = clamp(1 - speed / (maxSpeed * 1.06), 0.12, 1);
      speed += MAX_SPEED * (boostTimer > 0 ? 0.78 : 0.52) * headroom * dt;
    } else if (keys.down) {
      speed -= MAX_SPEED * 1.05 * dt;
    } else {
      speed -= MAX_SPEED * 0.22 * dt;
    }
    speed = clamp(speed, 0, maxSpeed);
    if (offRoad && speed > MAX_SPEED * 0.25) {
      shake = Math.max(shake, 0.35);
      spawnParticles(WIDTH / 2 + (Math.random() - 0.5) * WIDTH * 0.2, HEIGHT - HEIGHT * 0.05, 2,
        { color: "rgba(150,116,72,.55)", size: HEIGHT * 0.014, spread: 260, rise: 120 });
      if (Math.random() < dt * 6) buzz(8);
    }
    if (boostTimer > 0 && speed > MAX_SPEED * 0.5) {
      spawnParticles(WIDTH / 2 + (Math.random() < 0.5 ? -1 : 1) * WIDTH * 0.055, HEIGHT - HEIGHT * 0.075, 1,
        { color: "rgba(0,229,255,.65)", size: HEIGHT * 0.01, spread: 40, rise: -40, grow: -4 });
    }

    cameraDepth = lerp(cameraDepth, CAMERA_DEPTH - speedPercent * 0.13 - (boostTimer > 0 ? 0.05 : 0), clamp(dt * 3, 0, 1));
    const oldPosition = position;
    position += speed * dt;
    skyOffset += playerSegment.curve * speedPercent * dt * 12;
    hillOffset += playerSegment.curve * speedPercent * dt * 28;

    if (position >= trackLength) {
      position -= trackLength;
      const lapTime = raceTime - lapStartTime;
      bestLap = Math.min(bestLap, lapTime);
      lapStartTime = raceTime;
      lap += 1;
      if (lap > TOTAL_LAPS) {
        finishRace({ name: "You", me: true });
        return;
      }
      showMessage(lap === TOTAL_LAPS ? "Final lap!" : `Lap ${lap} — ${formatTime(lapTime)}`, 2.4);
      beep(784, 0.16, "triangle", 0.08);
    } else if (position < 0) {
      position += trackLength;
    }

    updateRivals(dt);

    // Item boxes and boost pads.
    const segment = findSegment(position + PLAYER_Z);
    if (segment.itemBox && segment.itemBox.takenOnLap !== lap && Math.abs(playerX - segment.itemBox.offset) < 0.58 && !item) {
      segment.itemBox.takenOnLap = lap;
      giveItem();
    }
    if (segment.boostPad && Math.abs(playerX) < 0.72 && boostTimer < 0.4) {
      boostTimer = 1.25;
      showMessage("Boost pad!", 1.2);
      beep(880, 0.2, "sawtooth", 0.06);
    }

    // Poop piles: avoid them!
    [segment, segments[(segment.index + segments.length - 1) % segments.length]].forEach((seg) => {
      if (!seg.poop || seg.poop.hitOnLap === lap) return;
      if (Math.abs(playerX - seg.poop.offset) >= 0.42) return;
      seg.poop.hitOnLap = lap;
      spawnParticles(WIDTH / 2, HEIGHT - HEIGHT * 0.06, 26,
        { color: "rgba(122,82,40,.85)", size: HEIGHT * 0.013, spread: 420, rise: 260 });
      splatScreen();
      squishSound();
      if (shieldTimer > 0) {
        showMessage("💩 Shield blocked the poop!", 1.6);
        buzz(30);
      } else if (spinTimer <= 0) {
        spinTimer = 1.15;
        speed *= 0.45;
        shake = 1;
        showMessage("💩 POOP! You spun out!", 2);
        buzz([60, 40, 90]);
      }
    });

    // Oil slicks.
    oilSlicks.forEach((oil) => {
      if (oil.owner !== "player" && Math.abs(playerProgress() - oil.progress) < SEGMENT_LENGTH * 0.7 && Math.abs(playerX - oil.offset) < 0.45) {
        oil.life = 0;
        if (shieldTimer > 0) {
          showMessage("Shield blocked the oil!");
        } else if (spinTimer <= 0) {
          spinTimer = 1.5;
          shake = 1;
          showMessage("You spun out!");
          buzz([70, 40, 70]);
          beep(220, 0.35, "square", 0.07);
        }
      }
    });

    // Rival collisions.
    rivals.forEach((rival) => {
      const relative = rival.progress - playerProgress();
      if (Math.abs(relative) < SEGMENT_LENGTH * 0.85 && overlap(playerX, 0.72, rival.offset, 0.72, 0.82)) {
        if (shieldTimer > 0 || boostTimer > 0) {
          rival.slowTimer = Math.max(rival.slowTimer, 1.6);
          showMessage(`Bumped ${rival.name}!`, 1.3);
        } else if (speed > rival.speed) {
          speed = rival.speed * 0.82;
          shake = Math.max(shake, 0.7);
          buzz(45);
          playerX += playerX < rival.offset ? -0.12 : 0.12;
          beep(160, 0.12, "square", 0.06);
        }
      }
    });

    if (soundOn && engineOsc && engineGain) {
      engineOsc.frequency.value = 52 + speedPercent * 190 + (boostTimer > 0 ? 45 : 0);
      engineGain.gain.value = state === "racing" ? 0.018 + speedPercent * 0.025 : 0;
    }

    // Keep oldPosition referenced for future ghost/replay features.
    void oldPosition;
  }

  function project(p, cameraX, cameraY, cameraZ) {
    p.camera.x = (p.world.x || 0) - cameraX;
    p.camera.y = p.world.y - cameraY;
    p.camera.z = p.world.z - cameraZ;
    p.screen.scale = cameraDepth / Math.max(1, p.camera.z);
    p.screen.x = Math.round(WIDTH / 2 + p.screen.scale * p.camera.x * WIDTH / 2);
    p.screen.y = Math.round(HEIGHT / 2 - p.screen.scale * p.camera.y * HEIGHT / 2);
    p.screen.w = Math.round(p.screen.scale * ROAD_WIDTH * WIDTH / 2);
  }

  function polygon(x1, y1, x2, y2, x3, y3, x4, y4, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x3, y3);
    ctx.lineTo(x4, y4);
    ctx.closePath();
    ctx.fill();
  }

  function roundedRect(x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  // ---- Procedural photo-style textures (generated once at runtime) ----
  let grassPattern = null;
  let mountainFar = null;
  let mountainNear = null;

  function seededRandom(seed) {
    let s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return () => (s = s * 16807 % 2147483647) / 2147483647;
  }

  function makeGrassTexture() {
    const size = 256;
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const g = c.getContext("2d");
    const rand = seededRandom(1234567);
    // Soil/grass base with patchy variation.
    g.fillStyle = "#4d9e4f";
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 260; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 8 + rand() * 34;
      const grad = g.createRadialGradient(x, y, 1, x, y, r);
      const tone = rand();
      grad.addColorStop(0, tone > 0.6 ? "rgba(126,196,84,.34)" : tone > 0.3 ? "rgba(46,120,52,.34)" : "rgba(150,170,80,.26)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grad;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    // Thousands of individual blades.
    for (let i = 0; i < 5200; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const h = 4 + rand() * 9;
      const lean = (rand() - 0.5) * 4;
      const green = 110 + Math.floor(rand() * 110);
      g.strokeStyle = `rgba(${green * 0.42},${green},${green * 0.38},${0.55 + rand() * 0.45})`;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + lean * 0.4, y - h * 0.6, x + lean, y - h);
      g.stroke();
    }
    // Tiny wildflowers and dry specks.
    for (let i = 0; i < 90; i++) {
      g.fillStyle = ["rgba(255,255,255,.85)", "rgba(255,230,120,.9)", "rgba(255,170,200,.8)"][i % 3];
      g.beginPath();
      g.arc(rand() * size, rand() * size, 1 + rand() * 1.3, 0, Math.PI * 2);
      g.fill();
    }
    return ctx.createPattern(c, "repeat");
  }

  function makeMountainTexture(seed, palette) {
    const w = 1400;
    const h = 420;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d");
    const rand = seededRandom(seed);
    // Fractal ridge line (midpoint displacement), tileable by wrapping heights.
    const points = 129;
    const heights = new Float32Array(points);
    heights[0] = heights[points - 1] = 0.52;
    let step = points - 1;
    let amp = 0.34;
    while (step > 1) {
      const half = step / 2;
      for (let i = half; i < points - 1; i += step) {
        heights[i] = (heights[i - half] + heights[i + half]) / 2 + (rand() - 0.5) * amp;
      }
      step = half;
      amp *= 0.58;
    }
    const ridgeY = (x) => {
      const t = (x / w) * (points - 1);
      const i = Math.floor(t);
      const f = t - i;
      const v = heights[i] * (1 - f) + heights[Math.min(points - 1, i + 1)] * f;
      return h * (0.92 - clamp(v, 0.08, 0.96) * 0.86);
    };
    // Rock face: vertical strata streaks clipped to the ridge silhouette.
    g.save();
    g.beginPath();
    g.moveTo(0, h);
    for (let x = 0; x <= w; x += 7) g.lineTo(x, ridgeY(x));
    g.lineTo(w, h);
    g.closePath();
    g.clip();
    const base = g.createLinearGradient(0, 0, 0, h);
    base.addColorStop(0, palette[0]);
    base.addColorStop(0.55, palette[1]);
    base.addColorStop(1, palette[2]);
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    // Sunlit and shadowed facets following the ridge slope.
    for (let x = 0; x < w; x += 7) {
      const slope = ridgeY(x + 7) - ridgeY(x);
      g.fillStyle = slope < 0 ? "rgba(255,244,220,.20)" : "rgba(18,28,52,.24)";
      g.fillRect(x, ridgeY(x), 7, h - ridgeY(x));
    }
    // Rock grain: thousands of short streaks and scree.
    for (let i = 0; i < 5200; i++) {
      const x = rand() * w;
      const y = ridgeY(x) + rand() * (h - ridgeY(x));
      const len = 4 + rand() * 22;
      g.strokeStyle = rand() > 0.5 ? "rgba(255,255,255,.10)" : "rgba(10,18,36,.16)";
      g.lineWidth = 1 + rand() * 1.6;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (rand() - 0.5) * 6, y + len);
      g.stroke();
    }
    // Snow on the high ground, with ragged edges.
    for (let x = 0; x < w; x += 5) {
      const y = ridgeY(x);
      const snowDepth = clamp((h * 0.34 - y) * 0.9, 0, 90) * (0.65 + rand() * 0.6);
      if (snowDepth > 3) {
        const grad = g.createLinearGradient(0, y, 0, y + snowDepth);
        grad.addColorStop(0, "rgba(255,255,255,.97)");
        grad.addColorStop(1, "rgba(226,238,250,0)");
        g.fillStyle = grad;
        g.fillRect(x, y, 5, snowDepth);
      }
    }
    // Forested lower slopes.
    for (let i = 0; i < 2600; i++) {
      const x = rand() * w;
      const y = h * 0.62 + rand() * h * 0.38;
      if (y < ridgeY(x) + 8) continue;
      const s = 3 + rand() * 7;
      g.fillStyle = `rgba(${18 + rand() * 22},${66 + rand() * 44},${40 + rand() * 26},.85)`;
      g.beginPath();
      g.moveTo(x - s * 0.5, y);
      g.lineTo(x, y - s * 1.8);
      g.lineTo(x + s * 0.5, y);
      g.closePath();
      g.fill();
    }
    g.restore();
    return c;
  }

  function ensureTextures() {
    if (!grassPattern) grassPattern = makeGrassTexture();
    if (!mountainFar) mountainFar = makeMountainTexture(987654, ["#8fa8c8", "#6d86ad", "#546e94"]);
    if (!mountainNear) mountainNear = makeMountainTexture(246813, ["#7d8aa0", "#5d6d84", "#3f5a4c"]);
  }

  function renderBackground() {
    ensureTextures();
    const horizon = HEIGHT * 0.56;
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, "#2f7fe0");
    sky.addColorStop(0.45, "#6ec3f7");
    sky.addColorStop(0.8, "#bfe9fb");
    sky.addColorStop(1, "#fdeec9");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // Sun with a soft glow, drifting slowly against the turns.
    const sunX = WIDTH * 0.82 - skyOffset * 0.06;
    const sunY = HEIGHT * 0.14;
    const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, HEIGHT * 0.24);
    glow.addColorStop(0, "rgba(255,244,190,.95)");
    glow.addColorStop(0.25, "rgba(255,236,170,.45)");
    glow.addColorStop(1, "rgba(255,236,170,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(sunX - HEIGHT * 0.24, sunY - HEIGHT * 0.24, HEIGHT * 0.48, HEIGHT * 0.48);
    ctx.fillStyle = "#fff6cf";
    ctx.beginPath();
    ctx.arc(sunX, sunY, HEIGHT * 0.045, 0, Math.PI * 2);
    ctx.fill();
    // God rays fanning from the sun.
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    for (let i = 0; i < 7; i++) {
      const angle = 0.5 + i * 0.32 + Math.sin(raceTime * 0.1 + i) * 0.02;
      const len = HEIGHT * 1.15;
      const grad = ctx.createLinearGradient(sunX, sunY, sunX + Math.cos(angle) * len, sunY + Math.sin(angle) * len);
      grad.addColorStop(0, "rgba(255,240,190,.16)");
      grad.addColorStop(1, "rgba(255,240,190,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(sunX, sunY);
      ctx.lineTo(sunX + Math.cos(angle - 0.045) * len, sunY + Math.sin(angle - 0.045) * len);
      ctx.lineTo(sunX + Math.cos(angle + 0.045) * len, sunY + Math.sin(angle + 0.045) * len);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // Birds drifting across the sky.
    ctx.strokeStyle = "rgba(30,50,80,.65)";
    ctx.lineWidth = Math.max(1.4, HEIGHT * 0.003);
    ctx.lineCap = "round";
    for (let i = 0; i < 6; i++) {
      const span = WIDTH + 200;
      const bx = ((i * 260 + raceTime * (14 + i * 3) - skyOffset * 0.2) % span + span) % span - 100;
      const by = HEIGHT * (0.1 + (i % 3) * 0.05) + Math.sin(raceTime * 1.4 + i * 2) * 6;
      const flap = Math.sin(raceTime * 9 + i * 1.7) * HEIGHT * 0.008;
      const wing = HEIGHT * 0.018;
      ctx.beginPath();
      ctx.moveTo(bx - wing, by - flap);
      ctx.quadraticCurveTo(bx - wing * 0.4, by + wing * 0.35, bx, by);
      ctx.quadraticCurveTo(bx + wing * 0.4, by + wing * 0.35, bx + wing, by - flap);
      ctx.stroke();
    }

    // Layered clouds with shaded undersides.
    for (let i = 0; i < 8; i++) {
      const depth = 0.25 + (i % 3) * 0.22;
      const span = WIDTH + 360;
      const x = ((i * 230 - skyOffset * depth) % span + span) % span - 180;
      const y = HEIGHT * (0.07 + (i % 3) * 0.055);
      const s = HEIGHT * (0.055 + (i % 3) * 0.018);
      ctx.fillStyle = "rgba(190,214,238,.85)";
      ctx.beginPath();
      ctx.ellipse(x, y + s * 0.34, s * 1.9, s * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.96)";
      ctx.beginPath();
      ctx.ellipse(x, y, s * 1.7, s * 0.62, 0, 0, Math.PI * 2);
      ctx.ellipse(x + s * 1.05, y + s * 0.16, s * 1.15, s * 0.5, 0, 0, Math.PI * 2);
      ctx.ellipse(x - s * 1.1, y + s * 0.2, s * 1.05, s * 0.46, 0, 0, Math.PI * 2);
      ctx.ellipse(x + s * 0.25, y - s * 0.42, s * 0.95, s * 0.58, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Real-world style mountain ranges: two textured layers with parallax.
    const drawRange = (img, heightFrac, offset, alpha) => {
      const imgH = HEIGHT * heightFrac;
      const imgW = imgH * (img.width / img.height);
      const y = horizon - imgH + HEIGHT * 0.035;
      let x = -((offset % imgW) + imgW) % imgW;
      ctx.save();
      ctx.globalAlpha = alpha;
      for (; x < WIDTH; x += imgW) ctx.drawImage(img, x, y, imgW, imgH);
      ctx.restore();
    };
    drawRange(mountainFar, 0.46, hillOffset * 0.55, 0.82);
    // Atmospheric haze between the ranges.
    const haze = ctx.createLinearGradient(0, horizon - HEIGHT * 0.3, 0, horizon + HEIGHT * 0.04);
    haze.addColorStop(0, "rgba(205,232,248,0)");
    haze.addColorStop(1, "rgba(205,232,248,.5)");
    ctx.fillStyle = haze;
    ctx.fillRect(0, horizon - HEIGHT * 0.3, WIDTH, HEIGHT * 0.34);
    drawRange(mountainNear, 0.34, hillOffset * 1.15, 1);

    // Grassy foothills rolling into the track.
    const hills = ctx.createLinearGradient(0, horizon - HEIGHT * 0.1, 0, horizon + HEIGHT * 0.06);
    hills.addColorStop(0, "#69b95e");
    hills.addColorStop(1, "#478f43");
    ctx.fillStyle = hills;
    ctx.beginPath();
    ctx.moveTo(0, horizon + HEIGHT * 0.05);
    for (let x = 0; x <= WIDTH; x += 28) {
      const y = horizon - HEIGHT * 0.012
        - Math.sin((x - hillOffset * 1.9) * 0.011) * HEIGHT * 0.03
        - Math.sin((x + hillOffset) * 0.023) * HEIGHT * 0.012;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(WIDTH, horizon + HEIGHT * 0.05);
    ctx.closePath();
    ctx.fill();
  }

  function renderSegment(segment) {
    const p1 = segment.p1.screen;
    const p2 = segment.p2.screen;
    const alt = segment.color === 0;
    const grass = alt ? "#57bd63" : "#4cab57";
    const road = alt ? "#4c4f59" : "#464a55";
    const rumble = alt ? "#ffffff" : "#e63946";
    const lane = alt ? "#f8f9fa" : null;

    ctx.fillStyle = grass;
    ctx.fillRect(0, p2.y, WIDTH, p1.y - p2.y);
    if (grassPattern && p1.y > HEIGHT * 0.52) {
      ctx.save();
      ctx.globalAlpha = clamp((p1.y / HEIGHT - 0.52) * 1.5, 0, 0.75);
      const scale = clamp(p1.w / 620, 0.35, 2.6);
      if (grassPattern.setTransform) {
        grassPattern.setTransform(new DOMMatrix()
          .translate(-playerX * p1.w * 0.6, segment.index * 13 % 256)
          .scale(scale, scale * 0.62));
      }
      ctx.fillStyle = grassPattern;
      ctx.fillRect(0, p2.y, WIDTH, p1.y - p2.y + 1);
      ctx.restore();
    }
    // Mown stripes sweeping with the road, plus a gravel shoulder.
    ctx.fillStyle = alt ? "rgba(255,255,255,.05)" : "rgba(0,60,20,.07)";
    polygon(0, p1.y, p1.x - p1.w * 1.16, p1.y, p2.x - p2.w * 1.16, p2.y, 0, p2.y, ctx.fillStyle);
    polygon(p1.x + p1.w * 1.16, p1.y, WIDTH, p1.y, WIDTH, p2.y, p2.x + p2.w * 1.16, p2.y, ctx.fillStyle);
    polygon(p1.x - p1.w * 1.16, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - p2.w * 1.16, p2.y, alt ? "#c9b18c" : "#bfa57e");
    polygon(p1.x + p1.w, p1.y, p1.x + p1.w * 1.16, p1.y, p2.x + p2.w * 1.16, p2.y, p2.x + p2.w, p2.y, alt ? "#c9b18c" : "#bfa57e");

    const r1 = p1.w / 7;
    const r2 = p2.w / 7;
    polygon(p1.x - p1.w - r1, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - p2.w - r2, p2.y, rumble);
    polygon(p1.x + p1.w + r1, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x + p2.w + r2, p2.y, rumble);
    polygon(p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, road);
    // Polished tyre lines where karts actually run.
    [-0.46, 0.46].forEach((offset) => {
      polygon(
        p1.x + p1.w * offset - p1.w * 0.17, p1.y,
        p1.x + p1.w * offset + p1.w * 0.17, p1.y,
        p2.x + p2.w * offset + p2.w * 0.17, p2.y,
        p2.x + p2.w * offset - p2.w * 0.17, p2.y,
        "rgba(18,20,28,.20)"
      );
    });
    // Asphalt speckle, deterministic per segment so it doesn't shimmer.
    if (p1.w > 110) {
      ctx.fillStyle = "rgba(255,255,255,.13)";
      for (let i = 0; i < 5; i++) {
        const seed = Math.sin(segment.index * 127.1 + i * 311.7) * 43758.5453;
        const frac = seed - Math.floor(seed);
        const sx = lerp(p1.x - p1.w * 0.92, p1.x + p1.w * 0.92, frac);
        ctx.fillRect(sx, p1.y - 1, Math.max(1, p1.w * 0.008), 1.4);
      }
    }
    // Solid edge lines.
    [-0.965, 0.965].forEach((offset) => {
      polygon(
        p1.x + p1.w * offset - p1.w * 0.022, p1.y,
        p1.x + p1.w * offset + p1.w * 0.022, p1.y,
        p2.x + p2.w * offset + p2.w * 0.022, p2.y,
        p2.x + p2.w * offset - p2.w * 0.022, p2.y,
        "rgba(248,250,252,.92)"
      );
    });

    if (segment.index < 3) {
      // Chequered start/finish strip.
      const squares = 10;
      for (let i = 0; i < squares; i++) {
        const x1a = lerp(p1.x - p1.w, p1.x + p1.w, i / squares);
        const x1b = lerp(p1.x - p1.w, p1.x + p1.w, (i + 1) / squares);
        const x2a = lerp(p2.x - p2.w, p2.x + p2.w, i / squares);
        const x2b = lerp(p2.x - p2.w, p2.x + p2.w, (i + 1) / squares);
        polygon(x1a, p1.y, x1b, p1.y, x2b, p2.y, x2a, p2.y, (i + segment.index) % 2 ? "#111" : "#fff");
      }
    } else if (lane) {
      const laneW1 = p1.w / 42;
      const laneW2 = p2.w / 42;
      [-0.38, 0.38].forEach((offset) => {
        polygon(
          p1.x + p1.w * offset - laneW1, p1.y,
          p1.x + p1.w * offset + laneW1, p1.y,
          p2.x + p2.w * offset + laneW2, p2.y,
          p2.x + p2.w * offset - laneW2, p2.y,
          lane
        );
      });
    }

    if (segment.boostPad) {
      polygon(
        p1.x - p1.w * 0.62, p1.y,
        p1.x + p1.w * 0.62, p1.y,
        p2.x + p2.w * 0.62, p2.y,
        p2.x - p2.w * 0.62, p2.y,
        "rgba(0, 229, 255, .72)"
      );
      ctx.fillStyle = "rgba(255,255,255,.9)";
      ctx.font = `900 ${Math.max(8, p1.w * 0.11)}px system-ui`;
      ctx.textAlign = "center";
      ctx.fillText("▲▲▲", p1.x, p1.y - 2);
    }

    // Steel guardrails through the corners.
    if (Math.abs(segment.curve) > 1.1) {
      [-1, 1].forEach((side) => {
        const railH1 = Math.max(2, p1.w * 0.055);
        const railH2 = Math.max(1, p2.w * 0.055);
        const x1 = p1.x + side * p1.w * 1.24;
        const x2 = p2.x + side * p2.w * 1.24;
        polygon(x1, p1.y - railH1, x1 + side * p1.w * 0.035, p1.y - railH1,
          x2 + side * p2.w * 0.035, p2.y - railH2, x2, p2.y - railH2, "#aeb8c6");
        polygon(x1, p1.y - railH1 * 0.55, x1 + side * p1.w * 0.035, p1.y - railH1 * 0.55,
          x2 + side * p2.w * 0.035, p2.y - railH2 * 0.55, x2, p2.y - railH2 * 0.55, "#7e8898");
        if (segment.index % 4 === 0) {
          ctx.fillStyle = "#5b6472";
          ctx.fillRect(x1 - Math.max(1, p1.w * 0.012), p1.y - railH1, Math.max(2, p1.w * 0.024), railH1);
        }
      });
    }
    // Cracks and patched asphalt, deterministic per segment.
    if (p1.w > 130 && segment.index % 6 === 2) {
      const seed = Math.sin(segment.index * 91.7) * 24634.6;
      const frac = seed - Math.floor(seed);
      const cx = lerp(p1.x - p1.w * 0.7, p1.x + p1.w * 0.7, frac);
      ctx.strokeStyle = "rgba(20,22,30,.5)";
      ctx.lineWidth = Math.max(1, p1.w * 0.006);
      ctx.beginPath();
      ctx.moveTo(cx, p1.y);
      ctx.lineTo(cx + p1.w * 0.08, p1.y - (p1.y - p2.y) * 0.5);
      ctx.lineTo(cx + p1.w * 0.03, p2.y);
      ctx.stroke();
    }

    if (segment.fog > 0.02) {
      ctx.fillStyle = `rgba(205, 232, 248, ${segment.fog * 0.78})`;
      ctx.fillRect(0, p2.y, WIDTH, p1.y - p2.y);
    }
  }

  function drawKart(x, y, scale, color, options = {}) {
    const w = 190 * scale;
    const h = 118 * scale;
    if (w < 4) return;
    const steer = options.steer || 0;
    const bounce = options.bounce || 0;

    ctx.save();
    ctx.translate(x, y + bounce);
    ctx.rotate(steer * 0.09 + (options.spin ? Math.sin(raceTime * 18) * 0.35 : 0));

    // Soft contact shadow, offset away from the sun.
    ctx.fillStyle = "rgba(10,20,30,.34)";
    ctx.beginPath();
    ctx.ellipse(-w * 0.05, 3 * scale, w * 0.56, h * 0.14, 0, 0, Math.PI * 2);
    ctx.fill();

    // Boost flames
    if (options.boost) {
      [-0.24, 0.24].forEach((offset) => {
        const flame = (34 + Math.random() * 28) * scale;
        const grad = ctx.createLinearGradient(0, -h * 0.18, 0, flame);
        grad.addColorStop(0, "#fff");
        grad.addColorStop(0.35, "#00e5ff");
        grad.addColorStop(1, "rgba(0,229,255,0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(w * offset - 13 * scale, -h * 0.16);
        ctx.lineTo(w * offset + 13 * scale, -h * 0.16);
        ctx.lineTo(w * offset, flame);
        ctx.closePath();
        ctx.fill();
      });
    }

    // Wheels
    ctx.fillStyle = "#151722";
    [[-0.48, -0.34, 0.22, 0.42], [0.48, -0.34, 0.22, 0.42], [-0.42, -0.78, 0.17, 0.32], [0.42, -0.78, 0.17, 0.32]].forEach(([ox, oy, ww, hh]) => {
      roundedRect(w * ox - w * ww / 2, h * oy, w * ww, h * hh, 12 * scale);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.16)";
      ctx.fillRect(w * ox - w * ww / 2, h * oy + h * hh * 0.18, w * ww, Math.max(1, h * 0.035));
      ctx.fillRect(w * ox - w * ww / 2, h * oy + h * hh * 0.55, w * ww, Math.max(1, h * 0.035));
      const rimGrad = ctx.createRadialGradient(w * ox - 2 * scale, h * oy + h * hh / 2 - 2 * scale, 1, w * ox, h * oy + h * hh / 2, w * 0.07);
      rimGrad.addColorStop(0, "#f4f7fb");
      rimGrad.addColorStop(1, "#8b95a8");
      ctx.fillStyle = rimGrad;
      ctx.beginPath();
      ctx.arc(w * ox, h * oy + h * hh / 2, Math.max(2, w * 0.055), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#39404f";
      ctx.beginPath();
      ctx.arc(w * ox, h * oy + h * hh / 2, Math.max(1, w * 0.02), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#151722";
    });

    // Body
    const bodyGrad = ctx.createLinearGradient(0, -h, 0, 0);
    bodyGrad.addColorStop(0, color);
    bodyGrad.addColorStop(1, shade(color, -28));
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(-w * 0.46, -h * 0.12);
    ctx.lineTo(-w * 0.34, -h * 0.58);
    ctx.quadraticCurveTo(0, -h * 0.72, w * 0.34, -h * 0.58);
    ctx.lineTo(w * 0.46, -h * 0.12);
    ctx.quadraticCurveTo(0, h * 0.04, -w * 0.46, -h * 0.12);
    ctx.closePath();
    ctx.fill();

    // Nose stripe and spoiler
    ctx.fillStyle = "rgba(255,255,255,.88)";
    ctx.beginPath();
    ctx.moveTo(-w * 0.10, -h * 0.62);
    ctx.lineTo(w * 0.10, -h * 0.62);
    ctx.lineTo(w * 0.17, -h * 0.13);
    ctx.lineTo(-w * 0.17, -h * 0.13);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = shade(color, -18);
    roundedRect(-w * 0.48, -h * 0.72, w * 0.96, h * 0.13, 10 * scale);
    ctx.fill();
    ctx.fillRect(-w * 0.36, -h * 0.62, w * 0.08, h * 0.24);
    ctx.fillRect(w * 0.28, -h * 0.62, w * 0.08, h * 0.24);

    // Seat and driver
    ctx.fillStyle = "#23263a";
    roundedRect(-w * 0.24, -h * 0.86, w * 0.48, h * 0.42, 18 * scale);
    ctx.fill();
    ctx.fillStyle = color;
    roundedRect(-w * 0.20, -h * 0.82, w * 0.40, h * 0.34, 16 * scale);
    ctx.fill();

    // Driver arms reaching to the wheel, suit stripes.
    ctx.strokeStyle = shade(color, -35);
    ctx.lineWidth = Math.max(2, w * 0.075);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-w * 0.17, -h * 0.68);
    ctx.quadraticCurveTo(-w * 0.26, -h * 0.5, -w * 0.13, -h * 0.42);
    ctx.moveTo(w * 0.17, -h * 0.68);
    ctx.quadraticCurveTo(w * 0.26, -h * 0.5, w * 0.13, -h * 0.42);
    ctx.stroke();
    ctx.fillStyle = "#22263a";
    ctx.beginPath();
    ctx.arc(-w * 0.13, -h * 0.42, w * 0.045, 0, Math.PI * 2);
    ctx.arc(w * 0.13, -h * 0.42, w * 0.045, 0, Math.PI * 2);
    ctx.fill();
    // Steering wheel rim.
    ctx.strokeStyle = "#151722";
    ctx.lineWidth = Math.max(2, w * 0.035);
    ctx.beginPath();
    ctx.ellipse(0, -h * 0.44, w * 0.15, h * 0.075, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Number plate.
    ctx.fillStyle = "#ffffff";
    roundedRect(-w * 0.11, -h * 0.34, w * 0.22, h * 0.16, 6 * scale);
    ctx.fill();
    ctx.fillStyle = "#17203a";
    ctx.font = `1000 ${Math.max(7, h * 0.13)}px system-ui`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(options.number || 7), 0, -h * 0.255);
    ctx.textBaseline = "alphabetic";

    // Helmet
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(0, -h * 0.94, w * 0.19, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, -h * 0.98, w * 0.19, Math.PI, Math.PI * 2);
    ctx.fill();
    const visor = ctx.createLinearGradient(-w * 0.15, -h * 1.0, w * 0.15, -h * 0.87);
    visor.addColorStop(0, "#3d5a80");
    visor.addColorStop(0.45, "#101b30");
    visor.addColorStop(1, "#274b73");
    ctx.fillStyle = visor;
    roundedRect(-w * 0.15, -h * 1.00, w * 0.30, h * 0.13, 8 * scale);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.5)";
    ctx.beginPath();
    ctx.moveTo(-w * 0.11, -h * 0.985);
    ctx.lineTo(-w * 0.03, -h * 0.985);
    ctx.lineTo(-w * 0.08, -h * 0.895);
    ctx.lineTo(-w * 0.13, -h * 0.895);
    ctx.closePath();
    ctx.fill();

    // Glossy highlight sweeping over the bodywork.
    ctx.fillStyle = "rgba(255,255,255,.28)";
    ctx.beginPath();
    ctx.moveTo(-w * 0.40, -h * 0.30);
    ctx.quadraticCurveTo(-w * 0.18, -h * 0.60, w * 0.05, -h * 0.64);
    ctx.quadraticCurveTo(-w * 0.12, -h * 0.44, -w * 0.30, -h * 0.20);
    ctx.closePath();
    ctx.fill();

    // Rear light bar; flares bright when braking.
    ctx.fillStyle = options.braking ? "#ff2d3f" : "rgba(190,30,45,.85)";
    if (options.braking) { ctx.shadowColor = "#ff2d3f"; ctx.shadowBlur = 18 * scale; }
    roundedRect(-w * 0.30, -h * 0.24, w * 0.60, h * 0.055, 6 * scale);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Exhausts
    ctx.fillStyle = "#9aa3b2";
    [-0.24, 0.24].forEach((offset) => {
      ctx.beginPath();
      ctx.ellipse(w * offset, -h * 0.14, w * 0.07, h * 0.055, 0, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.restore();

    if (options.name && scale > 0.24) {
      ctx.font = `800 ${Math.max(11, 15 * scale)}px system-ui`;
      ctx.textAlign = "center";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(0,0,0,.45)";
      ctx.strokeText(options.name, x, y - h * 1.22);
      ctx.fillStyle = "#fff";
      ctx.fillText(options.name, x, y - h * 1.22);
    }
  }

  function shade(hex, amount) {
    const num = parseInt(hex.slice(1), 16);
    const r = clamp((num >> 16) + amount, 0, 255);
    const g = clamp(((num >> 8) & 0xff) + amount, 0, 255);
    const b = clamp((num & 0xff) + amount, 0, 255);
    return `rgb(${r},${g},${b})`;
  }

  function drawScenery(segment) {
    if (!segment.scenery) return;
    const p = segment.p1.screen;
    const scale = p.scale;
    const x = p.x + segment.scenery.side * segment.scenery.offset * p.w;
    const y = p.y;
    const size = clamp(scale * WIDTH * 0.55, 0, HEIGHT * 0.30);
    if (size < 3 || y > segment.clip + size) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, WIDTH, segment.clip);
    ctx.clip();

    if (segment.scenery.type === "tree") {
      ctx.fillStyle = "#7a4a21";
      ctx.fillRect(x - size * 0.05, y - size * 0.55, size * 0.10, size * 0.55);
      ctx.fillStyle = "#1f9d55";
      [[0, -0.82, 0.42], [-0.28, -0.62, 0.32], [0.28, -0.62, 0.32]].forEach(([ox, oy, r]) => {
        ctx.beginPath();
        ctx.arc(x + size * ox, y + size * oy, size * r, 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (segment.scenery.type === "pine") {
      ctx.fillStyle = "rgba(10,30,20,.3)";
      ctx.beginPath();
      ctx.ellipse(x - size * 0.18, y, size * 0.5, size * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#6b4226";
      ctx.fillRect(x - size * 0.045, y - size * 0.34, size * 0.09, size * 0.34);
      for (let layer = 0; layer < 4; layer++) {
        const ly = y - size * (0.28 + layer * 0.26);
        const lw = size * (0.52 - layer * 0.1);
        ctx.fillStyle = ["#17603a", "#1c7445", "#22854f", "#2a9a5b"][layer];
        ctx.beginPath();
        ctx.moveTo(x - lw, ly);
        ctx.lineTo(x, ly - size * 0.52);
        ctx.lineTo(x + lw, ly);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,.14)";
        ctx.beginPath();
        ctx.moveTo(x, ly - size * 0.52);
        ctx.lineTo(x + lw, ly);
        ctx.lineTo(x + lw * 0.35, ly);
        ctx.closePath();
        ctx.fill();
      }
    } else if (segment.scenery.type === "billboard") {
      ctx.fillStyle = "#565d6b";
      ctx.fillRect(x - size * 0.34, y - size * 0.62, size * 0.07, size * 0.62);
      ctx.fillRect(x + size * 0.27, y - size * 0.62, size * 0.07, size * 0.62);
      const board = ctx.createLinearGradient(x, y - size * 1.35, x, y - size * 0.6);
      const hues = [["#ff5964", "#c9184a"], ["#00bbf9", "#0077b6"], ["#ffd23f", "#fb8500"], ["#9b5de5", "#5a189a"]];
      const pair = hues[segment.index % 4];
      board.addColorStop(0, pair[0]);
      board.addColorStop(1, pair[1]);
      ctx.fillStyle = board;
      roundedRect(x - size * 0.72, y - size * 1.38, size * 1.44, size * 0.78, size * 0.07);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,.85)";
      ctx.lineWidth = Math.max(1.5, size * 0.035);
      ctx.stroke();
      ctx.fillStyle = "#fff";
      ctx.font = `1000 ${Math.max(8, size * 0.34)}px system-ui`;
      ctx.textAlign = "center";
      ctx.fillText(["TURBO!", "GO GO GO", "DRIFT ★", "LAP IT"][segment.index % 4], x, y - size * 0.88);
    } else if (segment.scenery.type === "lamp") {
      ctx.strokeStyle = "#3c4354";
      ctx.lineWidth = Math.max(2, size * 0.05);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y - size * 1.25);
      ctx.quadraticCurveTo(x, y - size * 1.42, x - segment.scenery.side * size * 0.42, y - size * 1.42);
      ctx.stroke();
      ctx.fillStyle = "#fff3c4";
      ctx.beginPath();
      ctx.ellipse(x - segment.scenery.side * size * 0.46, y - size * 1.4, size * 0.13, size * 0.07, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (segment.scenery.type === "bush") {
      ctx.fillStyle = "rgba(10,30,20,.28)";
      ctx.beginPath();
      ctx.ellipse(x - size * 0.12, y, size * 0.46, size * 0.08, 0, 0, Math.PI * 2);
      ctx.fill();
      [["#1e7a46", 0, -0.3, 0.36], ["#27975a", -0.3, -0.2, 0.27], ["#2fae66", 0.3, -0.22, 0.29], ["#3cc474", 0.05, -0.46, 0.26]].forEach(([c, ox, oy, r]) => {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(x + size * ox, y + size * oy, size * r, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.fillStyle = "#ff8fab";
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.arc(x + Math.sin(segment.index * 3 + i * 2.1) * size * 0.34, y - size * (0.22 + (i % 3) * 0.13), Math.max(1.5, size * 0.035), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (segment.scenery.type === "grandstand") {
      const w = size * 2.1;
      const h = size * 1.15;
      ctx.fillStyle = "rgba(10,30,20,.3)";
      ctx.beginPath();
      ctx.ellipse(x, y, w * 0.55, size * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
      // Tiered stand full of colourful crowd dots.
      for (let row = 0; row < 5; row++) {
        const ry = y - h * (0.18 + row * 0.15);
        ctx.fillStyle = row % 2 ? "#39415c" : "#454f6e";
        ctx.fillRect(x - w / 2 + row * size * 0.05, ry - h * 0.15, w - row * size * 0.1, h * 0.15);
        for (let seat = 0; seat < 16; seat++) {
          const sx = x - w / 2 + (seat + 0.5) * (w / 16) + Math.sin(segment.index * 7 + row * 13 + seat * 3.1) * size * 0.02;
          ctx.fillStyle = ["#ff5964", "#ffd23f", "#00bbf9", "#f1fa8c", "#ff9ff3", "#ffffff"][(seat + row * 3 + segment.index) % 6];
          ctx.beginPath();
          ctx.arc(sx, ry - h * 0.075 + Math.abs(Math.sin(raceTime * 4 + seat + row)) * -size * 0.015,
            Math.max(1.2, size * 0.032), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Roof on pillars.
      ctx.fillStyle = "#2b3350";
      ctx.fillRect(x - w / 2, y - h * 1.02, size * 0.06, h * 0.3);
      ctx.fillRect(x + w / 2 - size * 0.06, y - h * 1.02, size * 0.06, h * 0.3);
      const roof = ctx.createLinearGradient(x, y - h * 1.25, x, y - h);
      roof.addColorStop(0, "#ff5964");
      roof.addColorStop(1, "#c9184a");
      ctx.fillStyle = roof;
      ctx.beginPath();
      ctx.moveTo(x - w * 0.56, y - h);
      ctx.lineTo(x - w * 0.48, y - h * 1.22);
      ctx.lineTo(x + w * 0.48, y - h * 1.22);
      ctx.lineTo(x + w * 0.56, y - h);
      ctx.closePath();
      ctx.fill();
    } else if (segment.scenery.type === "tyres") {
      const stackColors = ["#e63946", "#f8f9fa", "#1d3557", "#f8f9fa"];
      for (let layer = 0; layer < 4; layer++) {
        const ty = y - size * (0.14 + layer * 0.24);
        ctx.fillStyle = "#191c26";
        ctx.beginPath();
        ctx.ellipse(x, ty, size * 0.34, size * 0.15, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = stackColors[layer];
        ctx.beginPath();
        ctx.ellipse(x, ty - size * 0.045, size * 0.34, size * 0.13, 0, Math.PI, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#2c3040";
        ctx.beginPath();
        ctx.ellipse(x, ty - size * 0.05, size * 0.16, size * 0.065, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (segment.scenery.type === "sign") {
      ctx.fillStyle = "#6b7280";
      ctx.fillRect(x - size * 0.03, y - size * 0.75, size * 0.06, size * 0.75);
      ctx.fillStyle = "#ffd23f";
      roundedRect(x - size * 0.42, y - size * 1.08, size * 0.84, size * 0.42, size * 0.08);
      ctx.fill();
      ctx.fillStyle = "#222";
      ctx.font = `900 ${Math.max(8, size * 0.28)}px system-ui`;
      ctx.textAlign = "center";
      ctx.fillText(segment.curve > 0.4 ? "▶" : segment.curve < -0.4 ? "◀" : "★", x, y - size * 0.78);
    } else if (segment.scenery.type === "balloon") {
      ctx.strokeStyle = "rgba(0,0,0,.35)";
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y - size * 0.75);
      ctx.stroke();
      ctx.fillStyle = ["#ff5964", "#ffd23f", "#00bbf9", "#9b5de5"][segment.index % 4];
      ctx.beginPath();
      ctx.ellipse(x, y - size * 1.05, size * 0.34, size * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = "#ff7b00";
      ctx.beginPath();
      ctx.moveTo(x - size * 0.28, y);
      ctx.lineTo(x, y - size * 0.72);
      ctx.lineTo(x + size * 0.28, y);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.fillRect(x - size * 0.17, y - size * 0.38, size * 0.34, size * 0.13);
    }
    ctx.restore();
  }

  function drawItemBox(segment) {
    if (!segment.itemBox || segment.itemBox.takenOnLap === lap) return;
    const p = segment.p1.screen;
    const size = clamp(p.scale * WIDTH * 0.34, 0, HEIGHT * 0.16);
    if (size < 4) return;
    const x = p.x + segment.itemBox.offset * p.w;
    const y = p.y - size * (0.72 + Math.sin(raceTime * 4 + segment.index) * 0.08);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, WIDTH, segment.clip);
    ctx.clip();
    ctx.translate(x, y);
    ctx.rotate(Math.sin(raceTime * 3 + segment.index) * 0.12);
    const grad = ctx.createLinearGradient(-size / 2, -size / 2, size / 2, size / 2);
    grad.addColorStop(0, "#fff7ae");
    grad.addColorStop(0.5, "#ffd23f");
    grad.addColorStop(1, "#ff9f1c");
    ctx.fillStyle = grad;
    roundedRect(-size / 2, -size / 2, size, size, size * 0.18);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,.9)";
    ctx.lineWidth = Math.max(2, size * 0.06);
    ctx.stroke();
    ctx.fillStyle = "#7c2d12";
    ctx.font = `1000 ${size * 0.68}px system-ui`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("?", 0, size * 0.03);
    ctx.restore();
  }

  function drawGantry(segment) {
    const p = segment.p1.screen;
    if (p.w < 30) return;
    const leftX = p.x - p.w * 1.18;
    const rightX = p.x + p.w * 1.18;
    const topY = p.y - p.w * 0.62;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, WIDTH, segment.clip + p.w * 0.7);
    ctx.clip();
    // Truss pillars
    [leftX, rightX].forEach((x) => {
      ctx.fillStyle = "#39415c";
      ctx.fillRect(x - p.w * 0.035, topY, p.w * 0.07, p.y - topY);
      ctx.strokeStyle = "rgba(255,255,255,.5)";
      ctx.lineWidth = Math.max(1, p.w * 0.008);
      for (let i = 0; i < 6; i++) {
        const y1 = topY + (p.y - topY) * i / 6;
        const y2 = topY + (p.y - topY) * (i + 1) / 6;
        ctx.beginPath();
        ctx.moveTo(x - p.w * 0.035, y1);
        ctx.lineTo(x + p.w * 0.035, y2);
        ctx.moveTo(x + p.w * 0.035, y1);
        ctx.lineTo(x - p.w * 0.035, y2);
        ctx.stroke();
      }
    });
    // Banner with chequered trim
    const bannerH = p.w * 0.17;
    const grad = ctx.createLinearGradient(leftX, topY, rightX, topY);
    grad.addColorStop(0, "#123ca0");
    grad.addColorStop(0.5, "#247bff");
    grad.addColorStop(1, "#123ca0");
    ctx.fillStyle = grad;
    ctx.fillRect(leftX, topY, rightX - leftX, bannerH);
    const squares = 24;
    for (let i = 0; i < squares; i++) {
      ctx.fillStyle = i % 2 ? "#111" : "#fff";
      ctx.fillRect(leftX + (rightX - leftX) * i / squares, topY, (rightX - leftX) / squares, bannerH * 0.16);
      ctx.fillStyle = i % 2 ? "#fff" : "#111";
      ctx.fillRect(leftX + (rightX - leftX) * i / squares, topY + bannerH * 0.84, (rightX - leftX) / squares, bannerH * 0.16);
    }
    ctx.fillStyle = "#fff";
    ctx.font = `1000 ${Math.max(9, bannerH * 0.52)}px system-ui`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("🏁 TURBO KART RACER 🏁", p.x, topY + bannerH * 0.52);
    ctx.textBaseline = "alphabetic";
    // Traffic lights on the gantry
    const lightR = Math.max(2, p.w * 0.022);
    ["#ff2d3f", "#ffd23f", "#2ee66b"].forEach((color, i) => {
      ctx.fillStyle = state === "countdown" && Math.ceil(countdown) > 2 - i ? color : "rgba(20,24,40,.85)";
      ctx.beginPath();
      ctx.arc(p.x + (i - 1) * lightR * 3.2, topY - lightR * 1.8, lightR, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }

  function drawPoop(segment) {
    if (!segment.poop) return;
    const p = segment.p1.screen;
    const size = clamp(p.w * 0.30, 0, HEIGHT * 0.13);
    if (size < 4) return;
    const x = p.x + segment.poop.offset * p.w;
    const y = p.y;
    const squashed = segment.poop.hitOnLap === lap;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, WIDTH, segment.clip + 4);
    ctx.clip();

    // Shadow + splat ring
    ctx.fillStyle = "rgba(40,26,10,.35)";
    ctx.beginPath();
    ctx.ellipse(x, y, size * (squashed ? 0.95 : 0.72), size * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();

    // Classic swirl: stacked glossy coils.
    const squashY = squashed ? 0.38 : 1;
    const coils = [
      [0, -0.16, 0.62, 0.30, "#6f4520"],
      [-0.05, -0.42, 0.48, 0.26, "#7d5127"],
      [0.04, -0.66, 0.34, 0.22, "#8a5a2e"],
      [-0.02, -0.86, 0.20, 0.17, "#96662f"]
    ];
    coils.forEach(([ox, oy, rx, ry, color]) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(x + size * ox, y + size * oy * squashY, size * rx, size * ry * squashY, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,220,170,.35)";
      ctx.beginPath();
      ctx.ellipse(x + size * (ox - rx * 0.35), y + size * (oy - ry * 0.45) * squashY,
        size * rx * 0.38, size * ry * 0.34 * squashY, -0.4, 0, Math.PI * 2);
      ctx.fill();
    });
    if (!squashed) {
      // Curly tip
      ctx.strokeStyle = "#96662f";
      ctx.lineWidth = Math.max(2, size * 0.11);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x - size * 0.02, y - size * 0.98);
      ctx.quadraticCurveTo(x + size * 0.22, y - size * 1.22, x + size * 0.34, y - size * 1.08);
      ctx.stroke();

      // Stink lines + orbiting flies when close enough to smell it.
      if (size > HEIGHT * 0.035) {
        ctx.strokeStyle = "rgba(120,190,90,.75)";
        ctx.lineWidth = Math.max(1.5, size * 0.045);
        [-0.34, 0, 0.34].forEach((ox, i) => {
          const wobble = Math.sin(raceTime * 5 + segment.index + i * 2) * size * 0.07;
          ctx.beginPath();
          ctx.moveTo(x + size * ox, y - size * 1.05);
          ctx.quadraticCurveTo(x + size * ox + wobble, y - size * 1.3,
            x + size * ox - wobble, y - size * 1.52);
          ctx.stroke();
        });
        ctx.fillStyle = "#22252e";
        for (let i = 0; i < 3; i++) {
          const a = raceTime * (5 + i) + i * 2.1 + segment.index;
          const fx = x + Math.cos(a) * size * 0.55;
          const fy = y - size * 1.18 + Math.sin(a * 1.7) * size * 0.16;
          ctx.beginPath();
          ctx.arc(fx, fy, Math.max(1.4, size * 0.045), 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "rgba(255,255,255,.65)";
          ctx.beginPath();
          ctx.ellipse(fx - size * 0.05, fy - size * 0.05, size * 0.055, size * 0.03, -0.6, 0, Math.PI * 2);
          ctx.ellipse(fx + size * 0.05, fy - size * 0.05, size * 0.055, size * 0.03, 0.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#22252e";
        }
      }
    }
    ctx.restore();
  }

  function drawOil(segment) {
    oilSlicks.forEach((oil) => {
      const oilSegment = findSegment(oil.progress);
      if (oilSegment.index !== segment.index) return;
      const p = segment.p1.screen;
      const x = p.x + oil.offset * p.w;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, WIDTH, segment.clip);
      ctx.clip();
      ctx.fillStyle = "rgba(12,12,20,.82)";
      ctx.beginPath();
      ctx.ellipse(x, p.y - 2, Math.max(3, p.w * 0.28), Math.max(2, p.w * 0.045), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(120,180,255,.35)";
      ctx.beginPath();
      ctx.ellipse(x - p.w * 0.08, p.y - 4, Math.max(2, p.w * 0.12), Math.max(1, p.w * 0.018), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  }

  function render() {
    renderBackground();

    const baseSegment = findSegment(position);
    const basePercent = (position % SEGMENT_LENGTH) / SEGMENT_LENGTH;
    const playerSegment = findSegment(position + PLAYER_Z);
    const playerPercent = ((position + PLAYER_Z) % SEGMENT_LENGTH) / SEGMENT_LENGTH;
    const playerY = lerp(playerSegment.p1.world.y, playerSegment.p2.world.y, playerPercent);
    let maxY = HEIGHT;
    let x = 0;
    let dx = -(baseSegment.curve * basePercent);

    const visible = [];
    for (let n = 0; n < DRAW_DISTANCE; n++) {
      const segment = segments[(baseSegment.index + n) % segments.length];
      segment.looped = segment.index < baseSegment.index;
      segment.fog = Math.pow(n / DRAW_DISTANCE, 2.2);
      segment.clip = maxY;
      const loopOffset = segment.looped ? trackLength : 0;
      project(segment.p1, playerX * ROAD_WIDTH - x, playerY + CAMERA_HEIGHT, position - loopOffset);
      project(segment.p2, playerX * ROAD_WIDTH - x - dx, playerY + CAMERA_HEIGHT, position - loopOffset);
      x += dx;
      dx += segment.curve;
      if (segment.p1.camera.z <= cameraDepth || segment.p2.screen.y >= segment.p1.screen.y || segment.p2.screen.y >= maxY) continue;
      renderSegment(segment);
      visible.push(segment);
      maxY = segment.p1.screen.y;
    }

    // Sprites and rivals, far to near.
    const rivalsBySegment = new Map();
    rivals.forEach((rival) => {
      const idx = findSegment(rival.progress).index;
      if (!rivalsBySegment.has(idx)) rivalsBySegment.set(idx, []);
      rivalsBySegment.get(idx).push(rival);
    });
    for (let n = visible.length - 1; n >= 0; n--) {
      const segment = visible[n];
      drawScenery(segment);
      if (segment.index === 2) drawGantry(segment);
      drawPoop(segment);
      drawOil(segment);
      drawItemBox(segment);

      (rivalsBySegment.get(segment.index) || []).forEach((rival) => {
        const relative = rival.progress - playerProgress();
        if (relative < -SEGMENT_LENGTH * 2 || relative > DRAW_DISTANCE * SEGMENT_LENGTH) return;
        const p = segment.p1.screen;
        const scale = clamp(p.scale * 1.55 * (WIDTH / 960), 0, 1.15 * (WIDTH / 960));
        const kartX = p.x + rival.offset * p.w;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, WIDTH, segment.clip + 8);
        ctx.clip();
        drawKart(kartX, p.y, scale, rival.color, {
          name: rival.name,
          number: rivals.indexOf(rival) + 2,
          bounce: Math.sin(raceTime * 18 + rival.wobble) * 2 * scale,
          spin: rival.slowTimer > 2.2
        });
        ctx.restore();
      });
    }

    renderPlayer();
    renderParticles();
    renderSpeedFeel();
    renderSplat();
    const ui = clamp(HEIGHT / 600, 0.6, 1.7);
    const realW = WIDTH;
    const realH = HEIGHT;
    ctx.save();
    ctx.scale(ui, ui);
    WIDTH = realW / ui;
    HEIGHT = realH / ui;
    renderHUD();
    WIDTH = realW;
    HEIGHT = realH;
    ctx.restore();
  }

  function renderParticles() {
    particles.forEach((particle) => {
      const alpha = clamp(1 - particle.age / particle.life, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, Math.max(0.6, particle.size), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  }

  function renderSpeedFeel() {
    const speedPercent = speed / MAX_SPEED;
    // Vignette for a camera-like frame.
    const vignette = ctx.createRadialGradient(WIDTH / 2, HEIGHT / 2, HEIGHT * 0.42, WIDTH / 2, HEIGHT / 2, HEIGHT * 0.95);
    vignette.addColorStop(0, "rgba(0,0,0,0)");
    vignette.addColorStop(1, `rgba(5,8,24,${0.16 + speedPercent * 0.14})`);
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    // Warm golden-hour grade.
    ctx.fillStyle = "rgba(255,176,84,.07)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    // Wind streaks at high speed.
    if (speedPercent > 0.72 && state === "racing") {
      ctx.strokeStyle = `rgba(255,255,255,${(speedPercent - 0.72) * 0.9})`;
      ctx.lineWidth = Math.max(1.5, HEIGHT * 0.003);
      for (let i = 0; i < 14; i++) {
        const angle = (i / 14) * Math.PI * 2 + Math.sin(raceTime * 7 + i) * 0.14;
        const inner = HEIGHT * (0.42 + (i % 3) * 0.07);
        const len = HEIGHT * 0.1 * speedPercent;
        const cx = WIDTH / 2 + Math.cos(angle) * inner * 1.5;
        const cy = HEIGHT / 2 + Math.sin(angle) * inner;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(angle) * len, cy + Math.sin(angle) * len * 0.55);
        ctx.stroke();
      }
    }
  }

  function renderSplat() {
    if (splatTimer <= 0 || !splatBlobs.length) return;
    const progress = 1 - splatTimer / 2.8; // 0 fresh splat -> 1 washed clean
    const washX = progress < 0.35 ? -0.1 : (progress - 0.35) / 0.65 * 1.25 - 0.1;
    ctx.save();
    // Brown wash film that the wiper sweep clears away.
    splatBlobs.forEach((blob) => {
      if (blob.x < washX) return;
      const x = blob.x * WIDTH;
      const y = blob.y * HEIGHT + progress * blob.drip * HEIGHT * 0.35;
      const r = blob.r * HEIGHT;
      const grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
      grad.addColorStop(0, blob.shade > 0.5 ? "rgba(146,102,52,.92)" : "rgba(112,74,34,.94)");
      grad.addColorStop(1, "rgba(84,54,22,.88)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * 0.82, blob.shade * 2, 0, Math.PI * 2);
      ctx.fill();
      // Drip running down from the blob.
      ctx.fillRect(x - r * 0.14, y, r * 0.28, blob.drip * HEIGHT * (0.35 + progress * 0.65));
      ctx.beginPath();
      ctx.arc(x, y + blob.drip * HEIGHT * (0.35 + progress * 0.65), r * 0.2, 0, Math.PI * 2);
      ctx.fill();
    });
    // The wash sweep itself: a foamy edge moving across the screen.
    if (washX > -0.05 && washX < 1.1) {
      const x = washX * WIDTH;
      const foam = ctx.createLinearGradient(x - WIDTH * 0.09, 0, x + WIDTH * 0.03, 0);
      foam.addColorStop(0, "rgba(190,230,255,0)");
      foam.addColorStop(0.75, "rgba(210,240,255,.55)");
      foam.addColorStop(1, "rgba(255,255,255,.85)");
      ctx.fillStyle = foam;
      ctx.fillRect(x - WIDTH * 0.09, 0, WIDTH * 0.12, HEIGHT);
      ctx.fillStyle = "rgba(255,255,255,.9)";
      for (let i = 0; i < 26; i++) {
        const by = ((i * 137) % 100) / 100 * HEIGHT;
        ctx.beginPath();
        ctx.arc(x - Math.random() * WIDTH * 0.05, by, 2 + (i % 4) * 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function renderPlayer() {
    const speedPercent = speed / MAX_SPEED;
    const steer = steerSmooth;
    const bounce = Math.sin(raceTime * 28) * speedPercent * HEIGHT * 0.004;
    const shakeX = shake > 0 ? (Math.random() - 0.5) * shake * 12 : 0;
    const shakeY = shake > 0 ? (Math.random() - 0.5) * shake * 7 : 0;
    const x = WIDTH / 2 + shakeX;
    const y = HEIGHT - HEIGHT * 0.045 + shakeY;

    if (shieldTimer > 0) {
      ctx.strokeStyle = "rgba(0,229,255,.75)";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.ellipse(x, y - HEIGHT * 0.12, HEIGHT * 0.22, HEIGHT * 0.155, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "rgba(0,229,255,.10)";
      ctx.fill();
    }

    if (wasDrifting && driftCharge > 0.25) {
      ctx.fillStyle = driftCharge > 1.6 ? "#ff9f1c" : "#00e5ff";
      for (let i = 0; i < 18; i++) {
        const px = x + (Math.random() - 0.5) * 190;
        const py = y - Math.random() * 28;
        ctx.beginPath();
        ctx.arc(px, py, 2 + Math.random() * 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawKart(x, y, clamp(HEIGHT / 600, 0.55, 1.5) * 1.18, "#247bff", {
      steer,
      bounce,
      boost: boostTimer > 0,
      braking,
      spin: spinTimer > 0
    });
  }

  function pill(x, y, w, h, fill = "rgba(10,14,38,.72)") {
    ctx.fillStyle = fill;
    roundedRect(x, y, w, h, 16);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,.18)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  function renderHUD() {
    ctx.textBaseline = "alphabetic";

    pill(18, 18, 190, 82);
    ctx.fillStyle = "#fff";
    ctx.font = "900 34px system-ui";
    ctx.textAlign = "left";
    ctx.fillText(`${ordinal(currentPosition())} / ${rivals.length + 1}`, 36, 58);
    ctx.font = "700 16px system-ui";
    ctx.fillStyle = "#cbd5ff";
    ctx.fillText(`Lap ${Math.min(lap, TOTAL_LAPS)} of ${TOTAL_LAPS}`, 36, 84);

    pill(WIDTH - 228, 18, 210, 82);
    ctx.fillStyle = "#fff";
    ctx.font = "900 30px system-ui";
    ctx.textAlign = "right";
    ctx.fillText(formatTime(raceTime), WIDTH - 38, 56);
    ctx.font = "700 15px system-ui";
    ctx.fillStyle = "#cbd5ff";
    ctx.fillText(`Best lap ${formatTime(bestLap)}`, WIDTH - 38, 84);

    // Compact rank strip (full standings at the finish).
    const board = standings();
    const myRank = board.findIndex((entry) => entry.me) + 1;
    const leaderGap = Math.max(0, Math.round((board[0].progress - playerProgress()) / 55));
    const stripText = myRank === 1
      ? `👑 P1/${board.length} · You lead`
      : `P${myRank}/${board.length} · ${board[0].name} leads by ${leaderGap}m`;
    ctx.font = "800 14px system-ui";
    const stripW = ctx.measureText(stripText).width + 34;
    pill(WIDTH / 2 - stripW / 2, 70, stripW, 30);
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffe9a8";
    ctx.fillText(stripText, WIDTH / 2, 90);

    // Speedometer
    const kmh = Math.round(speed / MAX_SPEED * 128 + (boostTimer > 0 ? 18 : 0));
    pill(WIDTH - 198, HEIGHT - 112, 180, 88);
    ctx.fillStyle = boostTimer > 0 ? "#00e5ff" : "#fff";
    ctx.font = "1000 44px system-ui";
    ctx.textAlign = "right";
    ctx.fillText(String(kmh), WIDTH - 72, HEIGHT - 58);
    ctx.font = "800 16px system-ui";
    ctx.fillStyle = "#cbd5ff";
    ctx.fillText("km/h", WIDTH - 34, HEIGHT - 58);

    // Item slot
    pill(18, HEIGHT - 112, 190, 88, item ? "rgba(124,45,18,.82)" : "rgba(10,14,38,.72)");
    ctx.textAlign = "left";
    ctx.fillStyle = "#ffd23f";
    ctx.font = "900 15px system-ui";
    ctx.fillText(isTouch ? "ITEM  [TAP]" : "ITEM  [SPACE]", 36, HEIGHT - 82);
    ctx.fillStyle = "#fff";
    ctx.font = "900 25px system-ui";
    ctx.fillText(item || "—", 36, HEIGHT - 48);

    // Race progress
    const barX = WIDTH / 2 - 210;
    const barY = 28;
    const barW = 420;
    pill(barX - 14, 16, barW + 28, 48);
    ctx.fillStyle = "rgba(255,255,255,.22)";
    roundedRect(barX, barY + 12, barW, 8, 999);
    ctx.fill();
    const totalRace = TOTAL_LAPS * trackLength;
    rivals.forEach((rival) => {
      const px = barX + clamp(rival.progress / totalRace, 0, 1) * barW;
      ctx.fillStyle = rival.color;
      ctx.beginPath();
      ctx.arc(px, barY + 16, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.stroke();
    });
    const playerPx = barX + clamp(playerProgress() / totalRace, 0, 1) * barW;
    ctx.fillStyle = "#247bff";
    ctx.beginPath();
    ctx.arc(playerPx, barY + 16, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 3;
    ctx.stroke();

    if (tiltOn && state === "racing") {
      const barW2 = 190;
      const barX2 = WIDTH / 2 - barW2 / 2;
      const barY2 = HEIGHT - 34;
      pill(barX2 - 12, barY2 - 13, barW2 + 24, 30);
      ctx.fillStyle = "rgba(255,255,255,.25)";
      roundedRect(barX2, barY2, barW2, 5, 999);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.fillRect(WIDTH / 2 - 1, barY2 - 4, 2, 13);
      const knobX = WIDTH / 2 + tiltSteer * (barW2 / 2 - 8);
      ctx.fillStyle = "#ffd23f";
      ctx.beginPath();
      ctx.arc(knobX, barY2 + 2.5, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,.4)";
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    if (driftCharge > 0.25 && state === "racing") {
      ctx.textAlign = "center";
      ctx.font = "1000 24px system-ui";
      ctx.fillStyle = driftCharge > 1.6 ? "#ff9f1c" : "#00e5ff";
      ctx.strokeStyle = "rgba(0,0,0,.5)";
      ctx.lineWidth = 5;
      const label = driftCharge > 1.6 ? "SUPER DRIFT!" : "DRIFTING…";
      ctx.strokeText(label, WIDTH / 2, HEIGHT - 132);
      ctx.fillText(label, WIDTH / 2, HEIGHT - 132);
    }

    if (messageTimer > 0 && message) {
      ctx.textAlign = "center";
      ctx.font = "1000 34px system-ui";
      ctx.lineWidth = 7;
      ctx.strokeStyle = "rgba(10,14,38,.72)";
      ctx.strokeText(message, WIDTH / 2, 122);
      ctx.fillStyle = "#fff";
      ctx.fillText(message, WIDTH / 2, 122);
    }

    if (state === "countdown") {
      const n = Math.ceil(countdown);
      ctx.textAlign = "center";
      ctx.font = "1000 118px system-ui";
      ctx.lineWidth = 14;
      ctx.strokeStyle = "rgba(10,14,38,.78)";
      const label = n >= 1 ? String(n) : "GO!";
      ctx.strokeText(label, WIDTH / 2, HEIGHT / 2 + 20);
      ctx.fillStyle = n === 1 ? "#ffd23f" : "#fff";
      ctx.fillText(label, WIDTH / 2, HEIGHT / 2 + 20);
    }

    if (state === "paused") {
      ctx.fillStyle = "rgba(8,10,30,.55)";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      ctx.textAlign = "center";
      ctx.fillStyle = "#fff";
      ctx.font = "1000 58px system-ui";
      ctx.fillText("Paused", WIDTH / 2, HEIGHT / 2);
      ctx.font = "700 20px system-ui";
      ctx.fillText(isTouch ? "Tap Resume to continue" : "Press P or Esc to continue", WIDTH / 2, HEIGHT / 2 + 42);
    }
  }

  const isStandalone = window.matchMedia("(display-mode: fullscreen)").matches
    || window.matchMedia("(display-mode: standalone)").matches
    || window.navigator.standalone === true;
  const isIPhoneSafari = /iPhone/.test(navigator.userAgent) && !isStandalone;

  function fullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  async function goFullscreen() {
    if (fullscreenElement() || isStandalone) return true;
    const el = gameWrap;
    try {
      if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: "hide" });
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
      else return false;
    } catch (e) {
      try { await el.requestFullscreen(); } catch (e2) { return false; }
    }
    if (screen.orientation && screen.orientation.lock) {
      screen.orientation.lock("landscape").catch(() => {});
    }
    setTimeout(resizeCanvas, 80);
    return true;
  }

  function exitFullscreen() {
    if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
    else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
  }

  function syncFullscreenUI() {
    const active = Boolean(fullscreenElement()) || isStandalone;
    document.body.classList.toggle("fs-mode", active);
    fullscreenBtn.textContent = active ? "⛶ Exit full screen" : "⛶ Full screen";
    setTimeout(resizeCanvas, 80);
  }
  document.addEventListener("fullscreenchange", syncFullscreenUI);
  document.addEventListener("webkitfullscreenchange", syncFullscreenUI);

  fullscreenBtn.addEventListener("click", async () => {
    if (fullscreenElement()) { exitFullscreen(); return; }
    if (!(await goFullscreen()) && isIPhoneSafari) {
      showMessage("On iPhone: Share → Add to Home Screen for full screen", 3.4);
    }
  });

  if (isStandalone) {
    fullscreenBtn.hidden = true;
    if (fsHint) fsHint.textContent = "You are playing full screen. Tilt to steer, hold GAS to drive.";
  } else if (isIPhoneSafari && fsHint) {
    fsHint.textContent = "For true full screen on iPhone: tap Share, then Add to Home Screen, and open Turbo Kart from there.";
  }

  function goImmersive() {
    goFullscreen();
  }

  function startRace() {
    goImmersive();
    if (musicOn) startMusic();
    if (isTouch && !tiltOn && !tiltPermissionAsked) {
      tiltPermissionAsked = true;
      enableTilt();
    } else if (tiltOn) {
      tiltCalibrateUntil = performance.now() + 650;
    }
    resetRace();
    overlay.classList.add("hidden");
    pauseMenu.classList.add("hidden");
    state = "countdown";
    canvas.focus?.();
  }

  function togglePause() {
    if (state === "racing") {
      state = "paused";
      if (engineGain) engineGain.gain.value = 0;
      pauseMenu.classList.remove("hidden");
    } else if (state === "paused") {
      state = "racing";
      pauseMenu.classList.add("hidden");
    }
  }

  const keyMap = {
    ArrowLeft: "left", KeyA: "left",
    ArrowRight: "right", KeyD: "right",
    ArrowUp: "up", KeyW: "up",
    ArrowDown: "down", KeyS: "down",
    ShiftLeft: "drift", ShiftRight: "drift"
  };

  window.addEventListener("keydown", (event) => {
    if (keyMap[event.code]) {
      keys[keyMap[event.code]] = true;
      event.preventDefault();
    } else if (event.code === "Space") {
      event.preventDefault();
      if (state === "ready" || state === "finished") startRace();
      else useItem();
    } else if (event.code === "KeyP" || event.code === "Escape") {
      togglePause();
    } else if (event.code === "Enter" && (state === "ready" || state === "finished")) {
      startRace();
    }
  });

  window.addEventListener("keyup", (event) => {
    if (keyMap[event.code]) {
      keys[keyMap[event.code]] = false;
      event.preventDefault();
    }
  });

  // No buttons while racing: tilt/slide to steer, the kart drives
  // itself, hold left = brake, hold right = drift, tap = use item,
  // tap the top of the screen = pause menu.
  let steerPointer = null;
  let steerStartX = 0;
  let pointerStart = null;
  canvas.addEventListener("pointerdown", (event) => {
    if (state !== "racing") return;
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    pointerStart = { id: event.pointerId, x, y, time: performance.now(), clientX: event.clientX };
    steerPointer = event.pointerId;
    steerStartX = event.clientX;
    if (y < 0.14) { togglePause(); pointerStart = null; return; }
    if (isTouch) {
      if (x < 0.34) keys.down = true;
      else if (x > 0.66) keys.drift = true;
    }
  });
  canvas.addEventListener("pointermove", (event) => {
    if (event.pointerId !== steerPointer || !pointerStart) return;
    const dx = event.clientX - steerStartX;
    if (Math.abs(dx) > 14) {
      steerAnalog = clamp(dx / 90, -1, 1);
      keys.down = false;
      keys.drift = false;
    }
  });
  const endPointer = (event) => {
    if (!pointerStart || event.pointerId !== pointerStart.id) return;
    const quickTap = performance.now() - pointerStart.time < 260
      && Math.abs(event.clientX - pointerStart.clientX) < 16;
    if (quickTap && state === "racing") useItem();
    pointerStart = null;
    steerPointer = null;
    steerAnalog = 0;
    if (isTouch) { keys.down = false; keys.drift = false; }
  };
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);
  document.addEventListener("gesturestart", (event) => event.preventDefault());
  document.addEventListener("touchmove", (event) => {
    if (event.target === canvas) event.preventDefault();
  }, { passive: false });

  // Tilt steering from the accelerometer: tilt the phone left/right
  // like a steering wheel. Gravity is projected onto the screen's
  // horizontal axis, so it works in portrait and both landscapes.
  function tiltRawFromGravity(gx, gy) {
    const angle = (screen.orientation && screen.orientation.angle) || 0;
    let component;
    if (angle === 90) component = -gy;
    else if (angle === 270 || angle === -90) component = gy;
    else if (angle === 180) component = -gx;
    else component = gx;
    return clamp(component / 9.81, -1, 1);
  }

  function applyTilt(raw) {
    if (performance.now() < tiltCalibrateUntil) {
      // Average the held position as "straight ahead".
      tiltNeutral = lerp(tiltNeutral, raw, 0.18);
      tiltSteer = 0;
      return;
    }
    const adjusted = (raw - tiltNeutral) / 0.42; // ~25 degrees = full lock
    tiltSteer = Math.abs(adjusted) < 0.07 ? 0 : clamp(adjusted, -1, 1);
  }

  function onDeviceMotion(event) {
    const g = event.accelerationIncludingGravity;
    if (!g || g.x === null) return;
    tiltMotionSeen = true;
    applyTilt(tiltRawFromGravity(g.x, g.y));
  }

  function onDeviceOrientation(event) {
    // Fallback where devicemotion gravity is unavailable.
    if (tiltMotionSeen || event.beta === null || event.gamma === null) return;
    const angle = (screen.orientation && screen.orientation.angle) || 0;
    let degrees;
    if (angle === 90) degrees = -event.beta;
    else if (angle === 270 || angle === -90) degrees = event.beta;
    else if (angle === 180) degrees = -event.gamma;
    else degrees = event.gamma;
    applyTilt(clamp(Math.sin(degrees * Math.PI / 180), -1, 1));
  }

  async function enableTilt() {
    if (tiltOn) return true;
    // iOS requires a permission prompt from a user gesture.
    for (const EventType of [window.DeviceMotionEvent, window.DeviceOrientationEvent]) {
      if (EventType && typeof EventType.requestPermission === "function") {
        try {
          const result = await EventType.requestPermission();
          if (result !== "granted") return false;
        } catch (e) { return false; }
        break;
      }
    }
    tiltOn = true;
    tiltNeutral = 0;
    tiltCalibrateUntil = performance.now() + 650;
    window.addEventListener("devicemotion", onDeviceMotion);
    window.addEventListener("deviceorientation", onDeviceOrientation);
    tiltBtn.setAttribute("aria-pressed", "true");
    tiltBtn.textContent = "📱 Tilt on";
    showMessage("Tilt steering on — hold steady…", 1.8);
    buzz(20);
    return true;
  }

  function disableTilt() {
    tiltOn = false;
    tiltSteer = 0;
    window.removeEventListener("devicemotion", onDeviceMotion);
    window.removeEventListener("deviceorientation", onDeviceOrientation);
    tiltBtn.setAttribute("aria-pressed", "false");
    tiltBtn.textContent = "📱 Tilt steering";
  }

  tiltBtn.addEventListener("click", async () => {
    if (tiltOn) {
      // Tap again to recalibrate to however you're holding the phone now.
      tiltCalibrateUntil = performance.now() + 650;
      showMessage("Recalibrating tilt — hold steady…", 1.4);
      buzz(15);
    } else if (!(await enableTilt())) {
      showMessage("Motion permission denied — touch steering still works", 2.6);
    }
  });

  // Install prompt (Android / desktop Chrome) + offline support.
  let installPrompt = null;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
    installBtn.hidden = false;
  });
  installBtn.addEventListener("click", async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice.catch(() => {});
    installPrompt = null;
    installBtn.hidden = true;
  });
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    let reloadingForUpdate = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (reloadingForUpdate || sessionStorage.getItem("kart-sw-reloaded")) return;
      reloadingForUpdate = true;
      sessionStorage.setItem("kart-sw-reloaded", "1");
      location.reload();
    });
    navigator.serviceWorker.register("sw.js?v=8")
      .then((registration) => registration.update())
      .catch(() => {});
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && state === "racing") togglePause();
  });

  resumeBtn.addEventListener("click", togglePause);
  startBtn.addEventListener("click", startRace);
  restartBtn.addEventListener("click", startRace);
  soundBtn.addEventListener("click", () => setSound(!soundOn));
  musicBtn.addEventListener("click", () => setMusic(!musicOn));

  resizeCanvas();
  resetRace();
  let lastTime = performance.now();
  function frame(now) {
    const dt = clamp((now - lastTime) / 1000, 0, 1 / 20);
    lastTime = now;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
