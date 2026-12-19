(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const overlay = document.getElementById("overlay");
  const startBtn = document.getElementById("startBtn");
  const restartBtn = document.getElementById("restartBtn");
  const soundBtn = document.getElementById("soundBtn");

  const WIDTH = canvas.width;
  const HEIGHT = canvas.height;
  const SEGMENT_LENGTH = 200;
  const RUMBLE_LENGTH = 3;
  const ROAD_WIDTH = 2100;
  const CAMERA_HEIGHT = 1150;
  const CAMERA_DEPTH = 0.84;
  const DRAW_DISTANCE = 150;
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
      if (i % 9 === 0) {
        segment.scenery = {
          side: i % 18 === 0 ? -1 : 1,
          offset: 1.75 + ((i * 37) % 10) / 18,
          type: ["tree", "sign", "tree", "balloon", "cone"][(i / 9) % 5]
        };
      }
    });
  }

  const rivalDefs = [
    { name: "Nova", color: "#ff5964", skill: 0.96 },
    { name: "Bolt", color: "#ffd23f", skill: 0.94 },
    { name: "Pico", color: "#06d6a0", skill: 0.925 },
    { name: "Vega", color: "#9b5de5", skill: 0.91 },
    { name: "Rocco", color: "#f15bb5", skill: 0.895 },
    { name: "Mina", color: "#00bbf9", skill: 0.88 },
    { name: "Turbo", color: "#fb8500", skill: 0.865 }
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
  let skyOffset = 0;
  let hillOffset = 0;
  let finishedPosition = null;

  let audioCtx = null;
  let engineOsc = null;
  let engineGain = null;
  let soundOn = false;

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
    finishedPosition = null;
    rivals = rivalDefs.map((def, i) => ({
      ...def,
      progress: (i + 2) * SEGMENT_LENGTH * 2.2,
      offset: [-0.55, 0.55, -0.25, 0.25, -0.7, 0.7, 0][i],
      baseOffset: [-0.55, 0.55, -0.25, 0.25, -0.7, 0.7, 0][i],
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

  function currentPosition() {
    const progress = playerProgress();
    return 1 + rivals.filter((rival) => rival.progress > progress).length;
  }

  function showMessage(text, seconds = 2.2) {
    message = text;
    messageTimer = seconds;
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

  function setSound(on) {
    soundOn = on;
    soundBtn.textContent = on ? "🔊 Sound on" : "🔇 Sound off";
    soundBtn.setAttribute("aria-pressed", String(on));
    if (on && !audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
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
    showMessage(`Got ${item}! Press Space to use it.`);
    beep(880, 0.12, "triangle", 0.09);
    setTimeout(() => beep(1320, 0.14, "triangle", 0.07), 90);
  }

  function useItem() {
    if (state !== "racing" || !item) return;
    const used = item;
    item = null;

    if (used === "Turbo") {
      boostTimer = Math.max(boostTimer, 2.4);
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

      oilSlicks.forEach((oil) => {
        if (oil.owner !== rival.name && Math.abs(rival.progress - oil.progress) < SEGMENT_LENGTH * 0.7 && Math.abs(rival.offset - oil.offset) < 0.45 && rival.slowTimer <= 0) {
          rival.slowTimer = 2.4;
          oil.life = 0;
          if (oil.owner === "player") showMessage(`${rival.name} slipped on your oil!`);
        }
      });

      if (!rival.finishedAt && rival.progress >= TOTAL_LAPS * trackLength) {
        rival.finishedAt = raceTime;
      }
    });
  }

  function finishRace() {
    state = "finished";
    finishedPosition = currentPosition();
    const title = finishedPosition === 1 ? "🏆 You win!" : `Finished ${ordinal(finishedPosition)}`;
    overlay.innerHTML = `
      <div class="card">
        <div class="badge">RACE COMPLETE</div>
        <h2>${title}</h2>
        <p>Total time <strong>${formatTime(raceTime)}</strong><br>Best lap <strong>${formatTime(bestLap)}</strong></p>
        <button id="againBtn" type="button" class="primary">Race again</button>
      </div>`;
    overlay.classList.remove("hidden");
    document.getElementById("againBtn").addEventListener("click", startRace);
    beep(784, 0.18, "triangle", 0.09);
    setTimeout(() => beep(1046, 0.28, "triangle", 0.09), 160);
  }

  function update(dt) {
    if (messageTimer > 0) messageTimer -= dt;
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
    const steer = (keys.left ? -1 : 0) + (keys.right ? 1 : 0);
    const drifting = keys.drift && steer !== 0 && speed > MAX_SPEED * 0.42 && spinTimer <= 0;

    if (drifting) {
      driftCharge += dt;
      playerX += steer * dt * (2.15 + speedPercent * 0.75);
      if (driftCharge > 0.75 && Math.random() < dt * 8) beep(1200 + Math.random() * 500, 0.04, "sawtooth", 0.015);
    } else {
      if (wasDrifting && driftCharge > 0.75) {
        boostTimer = Math.max(boostTimer, driftCharge > 1.6 ? 1.5 : 0.85);
        showMessage(driftCharge > 1.6 ? "Super drift boost!" : "Drift boost!", 1.4);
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
    } else if (keys.up) {
      speed += MAX_SPEED * (boostTimer > 0 ? 0.72 : 0.48) * dt;
    } else if (keys.down) {
      speed -= MAX_SPEED * 1.05 * dt;
    } else {
      speed -= MAX_SPEED * 0.22 * dt;
    }
    speed = clamp(speed, 0, maxSpeed);
    if (offRoad && speed > MAX_SPEED * 0.25) shake = Math.max(shake, 0.35);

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
        finishRace();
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
    p.screen.scale = CAMERA_DEPTH / Math.max(1, p.camera.z);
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

  function renderBackground() {
    const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT * 0.62);
    sky.addColorStop(0, "#4db8ff");
    sky.addColorStop(0.62, "#9fe3ff");
    sky.addColorStop(1, "#e8fbff");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // Sun
    ctx.fillStyle = "#fff3a6";
    ctx.beginPath();
    ctx.arc(WIDTH * 0.84, 82, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255,243,166,.35)";
    ctx.beginPath();
    ctx.arc(WIDTH * 0.84, 82, 66, 0, Math.PI * 2);
    ctx.fill();

    // Clouds
    ctx.fillStyle = "rgba(255,255,255,.92)";
    for (let i = 0; i < 7; i++) {
      const x = ((i * 190 - skyOffset * 0.35) % (WIDTH + 260) + WIDTH + 260) % (WIDTH + 260) - 130;
      const y = 48 + (i % 3) * 38;
      ctx.beginPath();
      ctx.ellipse(x, y, 58, 20, 0, 0, Math.PI * 2);
      ctx.ellipse(x + 42, y + 4, 44, 16, 0, 0, Math.PI * 2);
      ctx.ellipse(x - 44, y + 6, 40, 15, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Distant hills / mountains
    const horizon = HEIGHT * 0.56;
    ctx.fillStyle = "#6ccb7f";
    ctx.beginPath();
    ctx.moveTo(0, horizon);
    for (let x = 0; x <= WIDTH; x += 40) {
      const y = horizon - 54 - Math.sin((x + hillOffset) * 0.012) * 34 - Math.sin((x - hillOffset * 0.4) * 0.027) * 16;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(WIDTH, horizon);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#49ad68";
    ctx.beginPath();
    ctx.moveTo(0, horizon + 18);
    for (let x = 0; x <= WIDTH; x += 40) {
      const y = horizon - 8 - Math.sin((x - hillOffset * 1.7) * 0.016) * 24;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(WIDTH, horizon + 18);
    ctx.closePath();
    ctx.fill();
  }

  function renderSegment(segment) {
    const p1 = segment.p1.screen;
    const p2 = segment.p2.screen;
    const alt = segment.color === 0;
    const grass = alt ? "#58c96b" : "#4cb85f";
    const road = alt ? "#5b5f6e" : "#545866";
    const rumble = alt ? "#ffffff" : "#e63946";
    const lane = alt ? "#f8f9fa" : null;

    ctx.fillStyle = grass;
    ctx.fillRect(0, p2.y, WIDTH, p1.y - p2.y);

    const r1 = p1.w / 7;
    const r2 = p2.w / 7;
    polygon(p1.x - p1.w - r1, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - p2.w - r2, p2.y, rumble);
    polygon(p1.x + p1.w + r1, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x + p2.w + r2, p2.y, rumble);
    polygon(p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, road);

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

    if (segment.fog > 0.02) {
      ctx.fillStyle = `rgba(210, 240, 255, ${segment.fog * 0.72})`;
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
    ctx.rotate(steer * 0.055 + (options.spin ? Math.sin(raceTime * 18) * 0.35 : 0));

    // Shadow
    ctx.fillStyle = "rgba(0,0,0,.28)";
    ctx.beginPath();
    ctx.ellipse(0, 2 * scale, w * 0.52, h * 0.13, 0, 0, Math.PI * 2);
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
      ctx.fillStyle = "#d9dee8";
      ctx.beginPath();
      ctx.arc(w * ox, h * oy + h * hh / 2, Math.max(2, w * 0.045), 0, Math.PI * 2);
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

    // Helmet
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(0, -h * 0.94, w * 0.19, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, -h * 0.98, w * 0.19, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#17203a";
    roundedRect(-w * 0.15, -h * 1.00, w * 0.30, h * 0.13, 8 * scale);
    ctx.fill();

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
    const size = clamp(scale * WIDTH * 0.55, 0, 150);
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
    const size = clamp(p.scale * WIDTH * 0.34, 0, 92);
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
      if (segment.p1.camera.z <= CAMERA_DEPTH || segment.p2.screen.y >= segment.p1.screen.y || segment.p2.screen.y >= maxY) continue;
      renderSegment(segment);
      visible.push(segment);
      maxY = segment.p1.screen.y;
    }

    // Sprites and rivals, far to near.
    for (let n = visible.length - 1; n >= 0; n--) {
      const segment = visible[n];
      drawScenery(segment);
      drawOil(segment);
      drawItemBox(segment);

      rivals.forEach((rival) => {
        const rivalSegment = findSegment(rival.progress);
        if (rivalSegment.index !== segment.index) return;
        const relative = rival.progress - playerProgress();
        if (relative < -SEGMENT_LENGTH * 2 || relative > DRAW_DISTANCE * SEGMENT_LENGTH) return;
        const p = segment.p1.screen;
        const scale = clamp(p.scale * 1.55, 0, 1.15);
        const kartX = p.x + rival.offset * p.w;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, WIDTH, segment.clip + 8);
        ctx.clip();
        drawKart(kartX, p.y, scale, rival.color, {
          name: rival.name,
          bounce: Math.sin(raceTime * 18 + rival.wobble) * 2 * scale,
          spin: rival.slowTimer > 2.2
        });
        ctx.restore();
      });
    }

    renderPlayer();
    renderHUD();
  }

  function renderPlayer() {
    const speedPercent = speed / MAX_SPEED;
    const steer = (keys.left ? -1 : 0) + (keys.right ? 1 : 0);
    const bounce = Math.sin(raceTime * 28) * speedPercent * 2.2;
    const shakeX = shake > 0 ? (Math.random() - 0.5) * shake * 12 : 0;
    const shakeY = shake > 0 ? (Math.random() - 0.5) * shake * 7 : 0;
    const x = WIDTH / 2 + shakeX;
    const y = HEIGHT - 28 + shakeY;

    if (shieldTimer > 0) {
      ctx.strokeStyle = "rgba(0,229,255,.75)";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.ellipse(x, y - 72, 132, 92, 0, 0, Math.PI * 2);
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

    drawKart(x, y, 1.18, "#247bff", {
      steer,
      bounce,
      boost: boostTimer > 0,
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
    ctx.fillText(`${ordinal(currentPosition())} / 8`, 36, 58);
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
    ctx.fillText("ITEM  [SPACE]", 36, HEIGHT - 82);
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
      ctx.fillText("Press P or Esc to continue", WIDTH / 2, HEIGHT / 2 + 42);
    }
  }

  function startRace() {
    resetRace();
    overlay.classList.add("hidden");
    state = "countdown";
    canvas.focus?.();
  }

  function togglePause() {
    if (state === "racing") {
      state = "paused";
      if (engineGain) engineGain.gain.value = 0;
    } else if (state === "paused") {
      state = "racing";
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

  document.querySelectorAll("[data-key]").forEach((button) => {
    const key = button.dataset.key;
    const press = (event) => {
      event.preventDefault();
      if (key === "item") useItem();
      else keys[key] = true;
    };
    const release = (event) => {
      event.preventDefault();
      if (key !== "item") keys[key] = false;
    };
    button.addEventListener("pointerdown", press);
    button.addEventListener("pointerup", release);
    button.addEventListener("pointerleave", release);
    button.addEventListener("pointercancel", release);
  });

  startBtn.addEventListener("click", startRace);
  restartBtn.addEventListener("click", startRace);
  soundBtn.addEventListener("click", () => setSound(!soundOn));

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
