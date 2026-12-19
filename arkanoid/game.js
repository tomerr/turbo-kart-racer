(() => {
  "use strict";
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const overlay = document.getElementById("overlay");
  const startBtn = document.getElementById("startBtn");
  const gameWrap = document.getElementById("gameWrap");
  const isTouch = window.matchMedia("(pointer: coarse)").matches || "ontouchstart" in window;

  let W = canvas.width;
  let H = canvas.height;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  function resize() {
    const rect = gameWrap.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, isTouch ? 1.75 : 2);
    canvas.width = Math.max(320, Math.round(rect.width * dpr));
    canvas.height = Math.max(420, Math.round(rect.height * dpr));
    W = canvas.width;
    H = canvas.height;
  }
  window.addEventListener("resize", resize);
  window.addEventListener("orientationchange", () => setTimeout(resize, 120));

  const POWERS = {
    S: { name: "Shooting", color: "#ff5964", seconds: 18 },
    G: { name: "Glue paddle", color: "#06d6a0", seconds: 20 },
    L: { name: "Extra life", color: "#ff8fab", seconds: 0 },
    N: { name: "Skip level", color: "#ffd23f", seconds: 0 },
    P: { name: "Piercing ball", color: "#c77dff", seconds: 14 },
    W: { name: "Wide paddle", color: "#4cc9f0", seconds: 20 },
    M: { name: "Multi-ball", color: "#fb8500", seconds: 0 }
  };
  const POWER_POOL = ["S", "G", "P", "W", "M", "S", "G", "P", "L", "N"];
  const BRICK_COLORS = ["#ff5964", "#fb8500", "#ffd23f", "#06d6a0", "#00bbf9", "#9b5de5", "#f15bb5", "#4cc9f0"];

  let state = "ready"; // ready | playing | paused | over | win
  let level = 1;
  let score = 0;
  let lives = 3;
  let bricks = [];
  let balls = [];
  let letters = [];
  let lasers = [];
  let particles = [];
  let paddle = { x: 0.5, w: 0.19, targetX: 0.5 };
  let keys = { left: false, right: false };
  let timers = { S: 0, G: 0, P: 0, W: 0 };
  let gluedBall = null;
  let message = "";
  let messageTimer = 0;
  let shake = 0;
  let shootCooldown = 0;
  let tiltEnabled = false;
  let tiltNeutral = null;
  let tiltValue = 0;
  let tiltFiltered = 0;
  let lastTiltAt = 0;
  let lastPointerAt = 0;
  let stars = Array.from({ length: 110 }, () => ({ x: Math.random(), y: Math.random(), s: Math.random() * 1.8 + 0.4, tw: Math.random() * 6.28 }));

  let audioCtx = null;
  function beep(freq, dur = 0.07, type = "square", vol = 0.045) {
    if (!audioCtx) return;
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    o.connect(g).connect(audioCtx.destination);
    o.start();
    o.stop(audioCtx.currentTime + dur);
  }
  function buzz(p) { if (isTouch && navigator.vibrate) navigator.vibrate(p); }
  function showMessage(text, secs = 2) { message = text; messageTimer = secs; }

  const LEVELS = [
    ["1111111111","2222222222","3333333333","4444444444","5555555555","6666666666"],
    ["1.1.1.1.1.",".22222222.","33.3333.33",".44444444.","5.5.55.5.5","6666666666","..777777.."],
    ["8888888888","8..1111..8","8.222222.8","8.2.88.2.8","8.222222.8","8..3333..8","8888888888"],
    [".1..22..1.","11.2222.11","1113333111",".44444444.","55.5555.55","666.66.666","7777777777","..8.88.8.."],
    ["9999999999","9.111111.9","9.1.22.1.9","9.1.22.1.9","9.111111.9","9.333333.9","9999999999","4444444444"]
  ];

  function buildLevel(n) {
    const pattern = LEVELS[(n - 1) % LEVELS.length];
    const cols = 10;
    const rows = pattern.length;
    const marginX = 0.045;
    const top = 0.13;
    const bw = (1 - marginX * 2) / cols;
    const bh = 0.034;
    bricks = [];
    pattern.forEach((row, r) => {
      [...row.padEnd(cols, ".")].forEach((ch, c) => {
        if (ch === ".") return;
        const kind = ch === "8" ? "silver" : ch === "9" ? "gold" : "normal";
        bricks.push({
          x: marginX + c * bw, y: top + r * (bh + 0.006), w: bw - 0.006, h: bh,
          color: BRICK_COLORS[(Number(ch) - 1) % BRICK_COLORS.length],
          kind, hp: kind === "silver" ? 2 : kind === "gold" ? 999 : 1,
          alive: true, flash: 0
        });
      });
    });
    letters = [];
    lasers = [];
    resetBall();
  }

  function paddleWidth() { return timers.W > 0 ? 0.30 : 0.21; }
  function paddleY() { return 0.925; }

  function resetBall() {
    balls = [{ x: paddle.x, y: paddleY() - 0.022, vx: 0, vy: 0, r: 0.013, stuck: true, trail: [] }];
    gluedBall = balls[0];
  }

  function launchBall() {
    const ball = balls.find((b) => b.stuck);
    if (!ball) return false;
    ball.stuck = false;
    gluedBall = null;
    const angle = -Math.PI / 2 + (Math.random() * 0.5 - 0.25);
    const speed = 0.56 + level * 0.03;
    ball.vx = Math.cos(angle) * speed;
    ball.vy = Math.sin(angle) * speed;
    beep(660, 0.08, "triangle", 0.06);
    return true;
  }

  async function enableTilt() {
    try {
      if (typeof DeviceOrientationEvent !== "undefined"
          && typeof DeviceOrientationEvent.requestPermission === "function") {
        const result = await DeviceOrientationEvent.requestPermission();
        if (result !== "granted") return;
      }
      if (typeof DeviceMotionEvent !== "undefined"
          && typeof DeviceMotionEvent.requestPermission === "function") {
        await DeviceMotionEvent.requestPermission().catch(() => {});
      }
      tiltEnabled = true;
      tiltNeutral = null; // calibrate on first reading
    } catch (e) { /* tilt unavailable; drag still works */ }
  }

  function onOrientation(event) {
    if (!tiltEnabled || event.gamma === null || event.gamma === undefined) return;
    if (tiltNeutral === null) tiltNeutral = event.gamma;
    const delta = event.gamma - tiltNeutral;
    // Gentle curve: small tilts move slowly, bigger tilts move faster.
    const raw = clamp(delta / 26, -1, 1);
    tiltValue = Math.sign(raw) * Math.pow(Math.abs(raw), 1.35);
    // Low-pass filter so sensor noise never makes the paddle jitter.
    const now = performance.now();
    const dt = clamp((now - lastTiltAt) / 1000, 0.001, 0.1);
    lastTiltAt = now;
    const alpha = 1 - Math.exp(-dt / 0.09);
    tiltFiltered += (tiltValue - tiltFiltered) * alpha;
  }
  window.addEventListener("deviceorientation", onOrientation);

  function goFullscreen() {
    const el = document.documentElement;
    if (el.requestFullscreen && !document.fullscreenElement) {
      el.requestFullscreen().catch(() => {});
    }
    if (screen.orientation && screen.orientation.lock) {
      screen.orientation.lock("portrait").catch(() => {});
    }
  }

  function startGame() {
    if (!audioCtx) {
      try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* no audio */ }
    }
    if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
    level = 1;
    score = 0;
    lives = 3;
    timers = { S: 0, G: 0, P: 0, W: 0 };
    paddle.x = paddle.targetX = 0.5;
    buildLevel(level);
    overlay.classList.add("hidden");
    state = "playing";
    if (isTouch) { enableTilt(); goFullscreen(); }
    showMessage(isTouch ? "Tilt to move — tap to launch!" : "Level 1 — tap to launch!", 2.4);
  }

  function nextLevel(skipped) {
    level += 1;
    timers.S = timers.G = timers.P = 0;
    if (level > LEVELS.length) {
      state = "win";
      showEnd(true);
      return;
    }
    buildLevel(level);
    showMessage(skipped ? `⏭ Skipped! Level ${level}` : `Level ${level}!`, 2.2);
    beep(880, 0.14, "triangle", 0.07);
    setTimeout(() => beep(1174, 0.18, "triangle", 0.07), 120);
  }

  function showEnd(won) {
    overlay.innerHTML = `<div class="card">
      <div class="badge">${won ? "YOU WIN" : "GAME OVER"}</div>
      <h2>${won ? "🏆 Brick champion!" : "💥 Out of lives"}</h2>
      <p>Final score <strong>${score}</strong> · reached level <strong>${Math.min(level, LEVELS.length)}</strong></p>
      <button id="againBtn" class="primary" type="button">Play again</button>
    </div>`;
    overlay.classList.remove("hidden");
    document.getElementById("againBtn").addEventListener("click", startGame);
  }

  function loseLife() {
    lives -= 1;
    buzz([70, 40, 70]);
    beep(196, 0.35, "sawtooth", 0.07);
    timers = { S: 0, G: 0, P: 0, W: 0 };
    if (lives < 0) {
      state = "over";
      showEnd(false);
    } else {
      showMessage(lives === 0 ? "Last life!" : `${lives} ${lives === 1 ? "life" : "lives"} left`, 2);
      resetBall();
    }
  }

  function spawnLetter(x, y) {
    if (Math.random() > 0.20) return;
    const letter = POWER_POOL[Math.floor(Math.random() * POWER_POOL.length)];
    letters.push({ letter, x, y, vy: 0.16, spin: Math.random() * 6.28 });
  }

  function applyPower(letter) {
    const power = POWERS[letter];
    score += 50;
    buzz(25);
    beep(990, 0.1, "triangle", 0.07);
    setTimeout(() => beep(1480, 0.13, "triangle", 0.06), 80);
    if (letter === "L") {
      lives += 1;
      showMessage("❤️ Extra life!", 2);
    } else if (letter === "N") {
      showMessage("⏭ Skip level!", 1.6);
      nextLevel(true);
    } else if (letter === "M") {
      const source = balls.find((b) => !b.stuck) || balls[0];
      for (let i = 0; i < 2; i++) {
        const speed = Math.hypot(source.vx, source.vy) || 0.65;
        const angle = Math.atan2(source.vy, source.vx) + (i === 0 ? 0.45 : -0.45);
        balls.push({ x: source.x, y: source.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, r: source.r, stuck: false, trail: [] });
      }
      showMessage("⚪ Multi-ball!", 2);
    } else {
      timers[letter] = power.seconds;
      showMessage(`${letter} — ${power.name}!`, 2);
    }
  }

  function breakBrick(brick) {
    brick.alive = false;
    score += brick.kind === "silver" ? 30 : 10;
    for (let i = 0; i < 14; i++) {
      particles.push({
        x: (brick.x + brick.w / 2) * W, y: (brick.y + brick.h / 2) * H,
        vx: (Math.random() - 0.5) * W * 0.35, vy: (Math.random() - 0.7) * H * 0.3,
        life: 0.55, age: 0, size: 2 + Math.random() * 4, color: brick.color
      });
    }
    spawnLetter(brick.x + brick.w / 2, brick.y + brick.h / 2);
    beep(520 + Math.random() * 420, 0.05, "square", 0.035);
    if (bricks.every((b) => !b.alive || b.kind === "gold")) {
      score += 200;
      nextLevel(false);
    }
  }

  function hitBrick(brick) {
    if (brick.kind === "gold") {
      beep(220, 0.06, "square", 0.04);
      brick.flash = 0.15;
      return;
    }
    brick.hp -= 1;
    brick.flash = 0.15;
    if (brick.hp <= 0) breakBrick(brick);
    else beep(340, 0.06, "square", 0.045);
  }

  function shoot() {
    if (timers.S <= 0 || shootCooldown > 0 || state !== "playing") return;
    shootCooldown = 0.22;
    const pw = paddleWidth();
    [-0.42, 0.42].forEach((off) => {
      lasers.push({ x: paddle.x + off * pw, y: paddleY() - 0.02, vy: -1.5 });
    });
    beep(1560, 0.07, "sawtooth", 0.035);
    buzz(8);
  }

  function update(dt) {
    if (messageTimer > 0) messageTimer -= dt;
    shake = Math.max(0, shake - dt * 3);
    shootCooldown = Math.max(0, shootCooldown - dt);
    particles.forEach((pt) => {
      pt.age += dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += H * 0.55 * dt;
    });
    particles = particles.filter((pt) => pt.age < pt.life);
    if (state !== "playing") return;

    Object.keys(timers).forEach((k) => { timers[k] = Math.max(0, timers[k] - dt); });

    // Paddle
    const pw = paddleWidth();
    if (keys.left) paddle.targetX -= dt * 1.15;
    if (keys.right) paddle.targetX += dt * 1.15;
    if (tiltEnabled && performance.now() - lastPointerAt > 800) {
      const tilt = Math.abs(tiltFiltered) < 0.035 ? 0 : tiltFiltered;
      paddle.targetX += tilt * dt * 1.55;
    }
    paddle.targetX = clamp(paddle.targetX, pw / 2, 1 - pw / 2);
    paddle.x = lerp(paddle.x, paddle.targetX, 1 - Math.exp(-dt / 0.045));

    // Balls (sub-stepped so fast balls don't tunnel)
    const steps = 4;
    for (let s = 0; s < steps; s++) {
      const sdt = dt / steps;
      balls.forEach((ball) => {
        if (ball.stuck) {
          ball.x = paddle.x + (ball.stuckOffset || 0);
          ball.y = paddleY() - 0.022;
          return;
        }
        ball.trail.push({ x: ball.x, y: ball.y });
        if (ball.trail.length > 14) ball.trail.shift();
        ball.x += ball.vx * sdt;
        ball.y += ball.vy * sdt * (W / H) * 1.35;

        if (ball.x < ball.r) { ball.x = ball.r; ball.vx = Math.abs(ball.vx); beep(300, 0.04, "square", 0.03); }
        if (ball.x > 1 - ball.r) { ball.x = 1 - ball.r; ball.vx = -Math.abs(ball.vx); beep(300, 0.04, "square", 0.03); }
        if (ball.y < 0.055 + ball.r) { ball.y = 0.055 + ball.r; ball.vy = Math.abs(ball.vy); beep(300, 0.04, "square", 0.03); }

        // Paddle bounce with angle control
        const py = paddleY();
        if (ball.vy > 0 && ball.y + ball.r >= py && ball.y < py + 0.03
            && Math.abs(ball.x - paddle.x) <= pw / 2 + ball.r) {
          if (timers.G > 0) {
            ball.stuck = true;
            ball.stuckOffset = clamp(ball.x - paddle.x, -pw / 2, pw / 2);
            gluedBall = ball;
            beep(440, 0.07, "sine", 0.06);
            showMessage("🧲 Glued! Tap to release", 1.2);
          } else {
            const rel = clamp((ball.x - paddle.x) / (pw / 2), -1, 1);
            const speed = Math.min(1.05, Math.hypot(ball.vx, ball.vy) * 1.012 + 0.004);
            const angle = -Math.PI / 2 + rel * 1.05;
            ball.vx = Math.cos(angle) * speed;
            ball.vy = Math.sin(angle) * speed;
            ball.y = py - ball.r;
            beep(392, 0.05, "square", 0.04);
          }
        }

        // Brick collisions
        for (const brick of bricks) {
          if (!brick.alive) continue;
          if (ball.x + ball.r < brick.x || ball.x - ball.r > brick.x + brick.w
              || ball.y + ball.r * (W / H) < brick.y || ball.y - ball.r * (W / H) > brick.y + brick.h) continue;
          const piercing = timers.P > 0 && brick.kind !== "gold";
          if (!piercing) {
            const overlapLeft = (ball.x + ball.r) - brick.x;
            const overlapRight = (brick.x + brick.w) - (ball.x - ball.r);
            const overlapTop = (ball.y + ball.r) - brick.y;
            const overlapBottom = (brick.y + brick.h) - (ball.y - ball.r);
            const minOverlap = Math.min(overlapLeft, overlapRight, overlapTop, overlapBottom);
            if (minOverlap === overlapLeft || minOverlap === overlapRight) ball.vx *= -1;
            else ball.vy *= -1;
          }
          hitBrick(brick);
          if (!piercing) break;
        }
      });
    }
    balls = balls.filter((b) => b.y < 1.04);
    if (!balls.length) loseLife();

    // Falling letters
    letters.forEach((item) => {
      item.y += item.vy * dt;
      item.spin += dt * 4;
    });
    letters = letters.filter((item) => {
      const caught = item.y > paddleY() - 0.025 && item.y < paddleY() + 0.035
        && Math.abs(item.x - paddle.x) <= pw / 2 + 0.02;
      if (caught) applyPower(item.letter);
      return !caught && item.y < 1.03;
    });

    // Lasers
    lasers.forEach((laser) => { laser.y += laser.vy * dt; });
    lasers = lasers.filter((laser) => {
      if (laser.y < 0.05) return false;
      const brick = bricks.find((b) => b.alive
        && laser.x >= b.x && laser.x <= b.x + b.w
        && laser.y >= b.y && laser.y <= b.y + b.h);
      if (brick) {
        hitBrick(brick);
        return false;
      }
      return true;
    });

    bricks.forEach((b) => { b.flash = Math.max(0, b.flash - dt); });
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

  function render() {
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#0d1440");
    bg.addColorStop(0.6, "#101a52");
    bg.addColorStop(1, "#1c0f3d");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Starfield + nebula glow
    const t = performance.now() / 1000;
    stars.forEach((star) => {
      ctx.globalAlpha = 0.35 + 0.45 * Math.abs(Math.sin(t * 1.6 + star.tw));
      ctx.fillStyle = "#dbe7ff";
      ctx.beginPath();
      ctx.arc(star.x * W, star.y * H, star.s * (W / 720), 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    const nebula = ctx.createRadialGradient(W * 0.78, H * 0.2, 10, W * 0.78, H * 0.2, W * 0.55);
    nebula.addColorStop(0, "rgba(155,93,229,.20)");
    nebula.addColorStop(1, "rgba(155,93,229,0)");
    ctx.fillStyle = nebula;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake * 10, (Math.random() - 0.5) * shake * 8);

    // Walls
    ctx.fillStyle = "rgba(120,160,255,.16)";
    ctx.fillRect(0, 0.05 * H, W * 0.012, H);
    ctx.fillRect(W * 0.988, 0.05 * H, W * 0.012, H);
    ctx.fillRect(0, 0.05 * H, W, 3);

    // Bricks
    bricks.forEach((brick) => {
      if (!brick.alive) return;
      const x = brick.x * W;
      const y = brick.y * H;
      const w = brick.w * W;
      const h = brick.h * H;
      let color = brick.color;
      if (brick.kind === "silver") color = brick.hp === 2 ? "#c7d0dd" : "#8d99ad";
      if (brick.kind === "gold") color = "#e9c46a";
      const grad = ctx.createLinearGradient(x, y, x, y + h);
      grad.addColorStop(0, "#ffffff");
      grad.addColorStop(0.22, color);
      grad.addColorStop(1, color);
      ctx.fillStyle = brick.flash > 0 ? "#ffffff" : grad;
      roundedRect(x, y, w, h, h * 0.28);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.5)";
      roundedRect(x + w * 0.06, y + h * 0.1, w * 0.88, h * 0.24, h * 0.12);
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,.35)";
      ctx.lineWidth = 1;
      roundedRect(x, y, w, h, h * 0.28);
      ctx.stroke();
      if (brick.kind !== "normal") {
        ctx.fillStyle = "rgba(20,24,40,.75)";
        ctx.font = `1000 ${h * 0.62}px system-ui`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(brick.kind === "gold" ? "★" : String(brick.hp), x + w / 2, y + h / 2 + 1);
        ctx.textBaseline = "alphabetic";
      }
    });

    // Falling letters
    letters.forEach((item) => {
      const power = POWERS[item.letter];
      const x = item.x * W;
      const y = item.y * H;
      const size = W * 0.052;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.sin(item.spin) * 0.18);
      ctx.shadowColor = power.color;
      ctx.shadowBlur = 18;
      const grad = ctx.createLinearGradient(-size / 2, -size / 2, size / 2, size / 2);
      grad.addColorStop(0, "#ffffff");
      grad.addColorStop(0.35, power.color);
      grad.addColorStop(1, power.color);
      ctx.fillStyle = grad;
      roundedRect(-size / 2, -size / 2, size, size, size * 0.3);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(255,255,255,.9)";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "#10142e";
      ctx.font = `1000 ${size * 0.66}px system-ui`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(item.letter, 0, size * 0.04);
      ctx.restore();
    });
    ctx.textBaseline = "alphabetic";

    // Lasers
    lasers.forEach((laser) => {
      const x = laser.x * W;
      const y = laser.y * H;
      ctx.save();
      ctx.shadowColor = "#ff5964";
      ctx.shadowBlur = 14;
      ctx.fillStyle = "#ffe3e6";
      roundedRect(x - 2.5, y, 5, H * 0.035, 3);
      ctx.fill();
      ctx.fillStyle = "#ff5964";
      roundedRect(x - 1.4, y, 2.8, H * 0.035, 2);
      ctx.fill();
      ctx.restore();
    });

    // Particles
    particles.forEach((pt) => {
      ctx.globalAlpha = clamp(1 - pt.age / pt.life, 0, 1);
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x, pt.y, pt.size, pt.size);
    });
    ctx.globalAlpha = 1;

    // Paddle
    const pw = paddleWidth() * W;
    const px = paddle.x * W;
    const py = paddleY() * H;
    const ph = H * 0.02;
    ctx.save();
    ctx.shadowColor = timers.G > 0 ? "#06d6a0" : "#00bbf9";
    ctx.shadowBlur = 20;
    const pgrad = ctx.createLinearGradient(px - pw / 2, py, px + pw / 2, py);
    pgrad.addColorStop(0, "#4361ee");
    pgrad.addColorStop(0.5, "#e0fbfc");
    pgrad.addColorStop(1, "#4361ee");
    ctx.fillStyle = pgrad;
    roundedRect(px - pw / 2, py, pw, ph, ph / 2);
    ctx.fill();
    ctx.restore();
    if (timers.S > 0) {
      ctx.fillStyle = "#ff5964";
      [-0.42, 0.42].forEach((off) => {
        ctx.fillRect(px + off * pw - 4, py - H * 0.018, 8, H * 0.02);
      });
    }
    if (timers.G > 0) {
      ctx.fillStyle = "rgba(6,214,160,.85)";
      roundedRect(px - pw / 2, py - 4, pw, 5, 3);
      ctx.fill();
    }

    // Balls with trails
    balls.forEach((ball) => {
      ball.trail.forEach((pos, i) => {
        ctx.globalAlpha = (i / ball.trail.length) * 0.35;
        ctx.fillStyle = timers.P > 0 ? "#c77dff" : "#9fd8ff";
        ctx.beginPath();
        ctx.arc(pos.x * W, pos.y * H, ball.r * W * (i / ball.trail.length), 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.globalAlpha = 1;
      const x = ball.x * W;
      const y = ball.y * H;
      const r = ball.r * W;
      ctx.save();
      ctx.shadowColor = timers.P > 0 ? "#c77dff" : "#ffffff";
      ctx.shadowBlur = timers.P > 0 ? 26 : 14;
      const bgrad = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
      bgrad.addColorStop(0, "#ffffff");
      bgrad.addColorStop(0.6, timers.P > 0 ? "#e0aaff" : "#cfe9ff");
      bgrad.addColorStop(1, timers.P > 0 ? "#7b2cbf" : "#6aa8d8");
      ctx.fillStyle = bgrad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    ctx.restore();
    renderHUD();
  }

  function renderHUD() {
    const ui = clamp(W / 720, 0.62, 1.5);
    ctx.save();
    ctx.scale(ui, ui);
    const w = W / ui;
    ctx.textAlign = "left";
    ctx.fillStyle = "#fff";
    ctx.font = "900 24px system-ui";
    ctx.fillText(`Score ${score}`, 18, 36);
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffd23f";
    ctx.fillText(`Level ${Math.min(level, LEVELS.length)}`, w / 2, 36);
    ctx.textAlign = "right";
    ctx.fillStyle = "#ff8fab";
    ctx.fillText("❤️".repeat(Math.max(0, lives + 1)), w - 18, 36);

    // Active power timers
    let tx = 18;
    Object.entries(timers).forEach(([letter, secs]) => {
      if (secs <= 0) return;
      const power = POWERS[letter];
      ctx.fillStyle = "rgba(10,14,38,.78)";
      roundedRect(tx, 48, 92, 30, 10);
      ctx.fill();
      ctx.fillStyle = power.color;
      ctx.font = "1000 17px system-ui";
      ctx.textAlign = "left";
      ctx.fillText(`${letter} ${Math.ceil(secs)}s`, tx + 12, 69);
      ctx.fillStyle = "rgba(255,255,255,.25)";
      ctx.fillRect(tx + 10, 73, 72, 3);
      ctx.fillStyle = power.color;
      ctx.fillRect(tx + 10, 73, 72 * clamp(secs / power.seconds, 0, 1), 3);
      tx += 102;
    });

    if (messageTimer > 0 && message) {
      ctx.textAlign = "center";
      ctx.font = "1000 34px system-ui";
      ctx.lineWidth = 7;
      ctx.strokeStyle = "rgba(8,10,32,.8)";
      ctx.strokeText(message, w / 2, 128);
      ctx.fillStyle = "#fff";
      ctx.fillText(message, w / 2, 128);
    }
    if (tiltEnabled && state === "playing") {
      const barW = Math.min(220, w * 0.4);
      const bx = w / 2 - barW / 2;
      const by = H / ui - 26;
      ctx.fillStyle = "rgba(10,14,38,.7)";
      roundedRect(bx, by, barW, 14, 7);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.35)";
      ctx.fillRect(w / 2 - 1, by + 2, 2, 10);
      ctx.fillStyle = "#06d6a0";
      ctx.beginPath();
      ctx.arc(w / 2 + tiltFiltered * (barW / 2 - 10), by + 7, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = "700 11px system-ui";
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(255,255,255,.75)";
      ctx.fillText("◀ tilt ▶", w / 2, by - 5);
    }
    if (state === "paused") {
      ctx.fillStyle = "rgba(5,8,28,.6)";
      ctx.fillRect(0, 0, w, H / ui);
      ctx.textAlign = "center";
      ctx.fillStyle = "#fff";
      ctx.font = "1000 52px system-ui";
      ctx.fillText("Paused", w / 2, H / ui / 2);
    }
    ctx.restore();
  }

  function action() {
    if (state === "ready" || state === "over" || state === "win") { startGame(); return; }
    if (state !== "playing") return;
    if (!launchBall()) shoot();
  }

  function pointerToPaddle(event) {
    lastPointerAt = performance.now();
    const rect = canvas.getBoundingClientRect();
    paddle.targetX = clamp((event.clientX - rect.left) / rect.width, 0, 1);
  }
  canvas.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch") return; // tilt controls on mobile
    pointerToPaddle(event);
  });
  canvas.addEventListener("pointerdown", () => {
    action(); // tap only launches/shoots — it never moves the paddle
  });
  document.addEventListener("touchmove", (event) => {
    if (event.target === canvas) event.preventDefault();
  }, { passive: false });

  window.addEventListener("keydown", (event) => {
    if (event.code === "ArrowLeft" || event.code === "KeyA") { keys.left = true; event.preventDefault(); }
    else if (event.code === "ArrowRight" || event.code === "KeyD") { keys.right = true; event.preventDefault(); }
    else if (event.code === "Space") { event.preventDefault(); action(); }
    else if (event.code === "KeyP" || event.code === "Escape") {
      if (state === "playing") state = "paused";
      else if (state === "paused") state = "playing";
    } else if (event.code === "Enter" && state !== "playing") startGame();
  });
  window.addEventListener("keyup", (event) => {
    if (event.code === "ArrowLeft" || event.code === "KeyA") keys.left = false;
    if (event.code === "ArrowRight" || event.code === "KeyD") keys.right = false;
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && state === "playing") state = "paused";
  });
  startBtn.addEventListener("click", startGame);

  resize();
  buildLevel(1);
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  let last = performance.now();
  function frame(now) {
    const dt = clamp((now - last) / 1000, 0, 1 / 20);
    last = now;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
