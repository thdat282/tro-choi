/*
 * CHIM BAY 3D - kiểu Flappy Bird, chơi bằng remote TV Samsung, tay cầm, bàn phím hoặc chạm
 *  - Bấm nút nào cũng được (OK, mũi tên, nhấp chuột, nút A...): chim nhảy lên
 *  - Back / Esc hoặc nút ⏸ giữa phía trên: tạm dừng. Phím M: bật/tắt nhạc
 * Luật: bay lọt qua khe giữa hai ống, mỗi ống 1 điểm. Chạm ống hoặc chạm đất là thua.
 *
 * Vẽ 3D bằng WebGL thuần (không dùng thư viện) ở canvas #gl; chữ và nút ở canvas #hud.
 * Viết theo ES5 để chạy được trên trình duyệt TV đời cũ.
 */
(function () {
  'use strict';

  var W = 1280, H = 720;
  var LIST_PAGE = '../';
  var KEY = {
    ENTER: 13, SPACE: 32, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40,
    ESC: 27, BACKSPACE: 8, BACK_TV: 10009, EXIT_TV: 10182, MUSIC: 77
  };

  // ---------- Thông số bay (đơn vị: "mét" trong thế giới 3D) ----------
  var GRAVITY = 25, JUMP = 8.3, MAX_FALL = 12;
  var BIRD_R = 0.38;                  // bán kính va chạm (nhỏ hơn hình vẽ một chút cho dễ chịu)
  var SKY_TOP = 10;                   // trần bay
  var PIPE_R = 0.95, LIP_R = 1.15, LIP_H = 0.7;
  var PIPE_GAP_X = 7.6;               // khoảng cách giữa hai ống
  var STEP = 1 / 120;
  var LEVELS = [
    { name: 'Dễ', gap: 4.7, speed: 4.5 },
    { name: 'Vừa', gap: 3.9, speed: 5.3 },
    { name: 'Khó', gap: 3.3, speed: 6.3 }
  ];

  var stage = document.getElementById('stage');
  var glCanvas = document.getElementById('gl');
  var hud = document.getElementById('hud');
  var ctx = hud.getContext('2d');

  function fitScreen() {
    var vw = window.innerWidth || document.documentElement.clientWidth || W;
    var vh = window.innerHeight || document.documentElement.clientHeight || H;
    var s = Math.min(vw / W, vh / H);
    if (!(s > 0)) return;
    stage.style.width = Math.floor(W * s) + 'px';
    stage.style.height = Math.floor(H * s) + 'px';
  }
  fitScreen();
  window.addEventListener('resize', fitScreen);
  setTimeout(fitScreen, 500);

  // ---------- Dữ liệu lưu ----------
  var save = (function () {
    var d = { level: 0, best0: 0, best1: 0, best2: 0, music: 1 };
    try {
      var s = JSON.parse(localStorage.getItem('chimbay3d_save') || '{}');
      for (var k in d) if (typeof s[k] === 'number') d[k] = s[k];
    } catch (e) { /* bỏ qua */ }
    if (!LEVELS[d.level]) d.level = 0;
    return d;
  })();
  function writeSave() {
    try { localStorage.setItem('chimbay3d_save', JSON.stringify(save)); } catch (e) { /* bỏ qua */ }
  }
  function best() { return save['best' + save.level]; }

  // ---------- Trạng thái ----------
  // menu | ready (chờ bấm để bay) | play | dying (đang rơi) | over | pause
  var state = 'menu';
  var time = 0, stateTime = 0;
  var dist, bird, pipes, parts, score, newBest, flash;
  var sel = 0;                        // nút đang chọn
  var pointer = { x: -1, y: -1 };
  var bot = false;

  function setState(s) { state = s; stateTime = 0; sel = 0; }

  function reset() {
    dist = 0; score = 0; newBest = false; flash = 0;
    bird = { y: 5.2, v: 0, rot: 0, wing: 0, squash: 0 };
    pipes = []; parts = [];
    addPipes();
  }
  function addPipes() {
    while (!pipes.length || pipes[pipes.length - 1].x < dist + 45) {
      var p = pipes[pipes.length - 1];
      var lo = 1.3 + LEVELS[save.level].gap / 2, hi = SKY_TOP - 1 - LEVELS[save.level].gap / 2;
      // khe không lệch quá 2.8 so với ống trước để luôn kịp bay tới
      var y = p ? p.y + (Math.random() * 2 - 1) * 2.8 : 5;
      pipes.push({
        x: p ? p.x + PIPE_GAP_X : 13,
        y: Math.max(lo, Math.min(hi, y)),
        gap: LEVELS[save.level].gap, done: false
      });
    }
    while (pipes[0].x < dist - 14) pipes.shift();
  }
  function speed() { return LEVELS[save.level].speed * (1 + Math.min(0.25, score * 0.006)); }

  function flap() {
    if (state === 'ready') setState('play');
    if (state !== 'play') return;
    bird.v = JUMP;
    bird.wing = 1; bird.squash = 1;
    for (var i = 0; i < 3; i++) {
      addPart(-0.4, bird.y - 0.3, -1 - Math.random() * 2, -1 - Math.random() * 2, 0.16, 0.4, [1, 1, 1]);
    }
    flapSound();
  }
  function addPart(x, y, vx, vy, size, life, col) {
    parts.push({
      x: dist + x, y: y, z: (Math.random() - 0.5) * 0.8,
      vx: vx, vy: vy, vz: (Math.random() - 0.5) * 3,
      size: size, life: life, max: life, col: col, spin: Math.random() * 6
    });
  }
  function die() {
    setState('dying');
    flash = 1;
    bird.v = Math.max(bird.v, 5);
    for (var i = 0; i < 16; i++) {
      var a = Math.random() * 6.283, s = 2 + Math.random() * 4;
      addPart(0, bird.y, Math.cos(a) * s, Math.sin(a) * s + 2, 0.22, 0.9,
        i % 3 ? [1, 0.8, 0.15] : [1, 1, 1]);
    }
    if (score > best()) { save['best' + save.level] = score; newBest = true; writeSave(); }
    sweep(300, 70, 0.3, 'sawtooth', 0.16);
  }

  function hitRect(x0, x1, y0, y1) {
    var nx = Math.max(x0, Math.min(x1, dist)), ny = Math.max(y0, Math.min(y1, bird.y));
    var dx = dist - nx, dy = bird.y - ny;
    return dx * dx + dy * dy < BIRD_R * BIRD_R;
  }
  function hitPipe(p) {
    var a = p.y - p.gap / 2, b = p.y + p.gap / 2;
    return hitRect(p.x - LIP_R, p.x + LIP_R, a - LIP_H, a) || hitRect(p.x - PIPE_R, p.x + PIPE_R, -5, a) ||
      hitRect(p.x - LIP_R, p.x + LIP_R, b, b + LIP_H) || hitRect(p.x - PIPE_R, p.x + PIPE_R, b, 40);
  }

  function step(dt) {
    if (state === 'play') {
      if (bot) botPlay();
      dist += speed() * dt;
      bird.v = Math.max(-MAX_FALL, bird.v - GRAVITY * dt);
      bird.y += bird.v * dt;
      if (bird.y > SKY_TOP) { bird.y = SKY_TOP; bird.v = Math.min(0, bird.v); }
      for (var i = 0; i < pipes.length; i++) {
        var p = pipes[i];
        if (!p.done && p.x < dist) {
          p.done = true; score++;
          beep(880, 0.08, 'square', 0.06); setTimeout(ding, 80);
        }
        if (Math.abs(p.x - dist) < 2 && hitPipe(p)) { die(); return; }
      }
      if (bird.y < BIRD_R) { bird.y = BIRD_R; die(); }
    } else if (state === 'dying') {
      bird.v = Math.max(-16, bird.v - GRAVITY * dt);
      bird.y = Math.max(BIRD_R, bird.y + bird.v * dt);
    }
  }
  function ding() { beep(1320, 0.14, 'square', 0.06); }
  // tự chơi để chạy thử: index.html?thu=bot
  function botPlay() {
    for (var i = 0; i < pipes.length; i++) {
      if (pipes[i].x + LIP_R + BIRD_R > dist) {
        if (bird.y < pipes[i].y - 0.75 && bird.v < 0) flap();
        return;
      }
    }
  }

  var acc = 0;
  function update(dt) {
    time += dt; stateTime += dt;
    updateBgm(dt);
    if (state === 'pause') return;
    if (state === 'menu') {
      dist += 3 * dt;                 // cảnh nền trôi sau menu, không có ống
      bird.y = 5 + Math.sin(time * 2.2) * 0.35;
    } else {
      acc += dt;
      while (acc >= STEP) { step(STEP); acc -= STEP; }
      addPipes();
    }
    if (state === 'dying' && stateTime > 1) {
      setState('over');
      if (newBest) fanfare(); else sadJingle();
    }
    // dáng chim: ngẩng khi nhảy, chúi khi rơi
    var want = state === 'play' ? Math.max(-1.1, Math.min(0.5, bird.v * 0.075)) : 0;
    if (state === 'dying' || state === 'over') {
      if (bird.y > BIRD_R + 0.01) bird.rot -= 11 * dt;
    } else bird.rot += (want - bird.rot) * Math.min(1, dt * 12);
    bird.wing = Math.max(0, bird.wing - dt * 3);
    bird.squash = Math.max(0, bird.squash - dt * 5);
    flash = Math.max(0, flash - dt * 4);
    for (var i = parts.length - 1; i >= 0; i--) {
      var q = parts[i];
      q.life -= dt;
      if (q.life <= 0) { parts.splice(i, 1); continue; }
      q.vy -= 9 * dt;
      q.x += q.vx * dt; q.y = Math.max(0.1, q.y + q.vy * dt); q.z += q.vz * dt;
    }
  }

  // ---------- Âm thanh ----------
  var VOLUME = 0.8;                   // âm lượng chung cho nhạc nền và hiệu ứng (1 = 100%)
  var audio = null, noiseBuf = null, bgm = null, bgmFailed = false, bgmUnlocked = false;
  function bgmVolume() {
    if (state === 'play' || state === 'ready') return 0.7 * VOLUME;
    return (state === 'menu' ? 0.5 : 0.15) * VOLUME;
  }
  function bgmPlay() {
    if (!bgm || bgmFailed || !bgm.paused) return;
    try {
      var p = bgm.play();
      if (p && p['catch']) p['catch'](function () { bgmUnlocked = false; });
    } catch (e) { /* bỏ qua */ }
  }
  function updateBgm(dt) {
    if (!bgm || bgmFailed || !bgmUnlocked) return;
    if (!save.music || document.hidden) { if (!bgm.paused) bgm.pause(); return; }
    bgmPlay();
    bgm.volume = Math.max(0, Math.min(1, bgm.volume + (bgmVolume() - bgm.volume) * Math.min(1, dt * 4)));
  }
  // gọi trong lúc người dùng bấm (TV chặn tự phát âm thanh)
  function ensureAudio() {
    if (!bgm && !bgmFailed && typeof Audio !== 'undefined') {
      try {
        bgm = new Audio('nhac_nen.mp3');
        bgm.loop = true;
        bgm.volume = 0.5 * VOLUME;
        bgm.addEventListener('error', function () { bgmFailed = true; });
      } catch (e) { bgmFailed = true; }
    }
    if (bgm && !bgmUnlocked) { bgmUnlocked = true; if (save.music) bgmPlay(); }
    if (audio) { if (audio.state === 'suspended') audio.resume(); return; }
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audio = new AC();
    } catch (e2) { audio = null; }
  }
  function sweep(f0, f1, dur, type, vol, delay) {
    if (!audio) return;
    try {
      var t = audio.currentTime + (delay || 0);
      var o = audio.createOscillator(), g = audio.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      g.gain.setValueAtTime(vol * VOLUME, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(audio.destination);
      o.start(t); o.stop(t + dur);
    } catch (e) { /* bỏ qua */ }
  }
  // tiếng nhảy: "bloop" tròn tiếng + tiếng cánh vỗ gió, cao độ đổi nhẹ mỗi lần cho đỡ nhàm
  function flapSound() {
    if (!audio) return;
    try {
      var t = audio.currentTime, k = 0.94 + Math.random() * 0.12, i;
      var o = audio.createOscillator(), g = audio.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(260 * k, t);
      o.frequency.exponentialRampToValueAtTime(640 * k, t + 0.1);
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(0.1 * VOLUME, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      o.connect(g); g.connect(audio.destination);
      o.start(t); o.stop(t + 0.16);

      if (!noiseBuf) {
        noiseBuf = audio.createBuffer(1, Math.floor(audio.sampleRate * 0.2), audio.sampleRate);
        var d = noiseBuf.getChannelData(0);
        for (i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      var n = audio.createBufferSource(), f = audio.createBiquadFilter(), h = audio.createGain();
      n.buffer = noiseBuf;
      f.type = 'bandpass'; f.Q.value = 1.2;
      f.frequency.setValueAtTime(1500, t);
      f.frequency.exponentialRampToValueAtTime(450, t + 0.14);
      h.gain.setValueAtTime(0.001, t);
      h.gain.exponentialRampToValueAtTime(0.08 * VOLUME, t + 0.03);
      h.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      n.connect(f); f.connect(h); h.connect(audio.destination);
      n.start(t); n.stop(t + 0.17);
    } catch (e) { /* bỏ qua */ }
  }
  function beep(f, dur, type, vol, delay) { sweep(f, f, dur, type || 'sine', vol || 0.1, delay); }
  function fanfare() {
    [523, 659, 784, 1047, 784, 1047].forEach(function (f, i) { beep(f, i === 5 ? 0.6 : 0.15, 'square', 0.08, i * 0.12); });
  }
  function sadJingle() {
    [392, 370, 349, 330].forEach(function (f, i) { beep(f, i === 3 ? 0.6 : 0.2, 'triangle', 0.14, i * 0.2); });
  }
  function toggleMusic() {
    save.music = save.music ? 0 : 1;
    writeSave(); ensureAudio(); updateBgm(0);
  }

  // ---------- Nút bấm ----------
  // mọi nút ở cột giữa (remote hư nút trái, con trỏ không quay lại bên trái được)
  var BTN_PAUSE = { x: W / 2 - 74, y: 14, w: 64, h: 64 };
  var BTN_MUSIC = { x: W / 2 + 10, y: 14, w: 64, h: 64 };
  function inRect(r, x, y) { return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; }
  function btn(label, y, h, act) { return { x: W / 2 - 200, y: y, w: 400, h: h, label: label, act: act }; }

  function startGame() { reset(); setState('ready'); beep(880, 0.1, 'triangle'); }
  function toMenu() { reset(); setState('menu'); }
  function resume() { setState('ready'); }          // đứng yên chờ bấm, khỏi bị rơi bất ngờ
  function nextLevel() {
    save.level = (save.level + 1) % LEVELS.length;
    writeSave(); reset(); beep(1000, 0.08, 'triangle');
  }
  function goList() { try { window.location.href = LIST_PAGE; } catch (e) { /* bỏ qua */ } }
  function exitApp() {
    try { if (window.tizen && tizen.application) tizen.application.getCurrentApplication().exit(); } catch (e) { /* bỏ qua */ }
  }

  function buttons() {
    if (state === 'menu') {
      return [
        btn('▶ CHƠI', 290, 96, startGame),
        btn('Độ khó: ' + LEVELS[save.level].name, 402, 72, nextLevel),
        btn('Danh sách game', 490, 72, goList)
      ];
    }
    if (state === 'pause') {
      return [btn('Tiếp tục', 300, 72, resume), btn('Chơi lại', 388, 72, startGame), btn('Về menu', 476, 72, toMenu)];
    }
    if (state === 'over') return [btn('Chơi lại', 450, 72, startGame), btn('Về menu', 536, 72, toMenu)];
    return [];
  }
  // vừa thua xong còn đang bấm liên tục: bỏ qua các lần bấm trong chốc lát
  function locked() { return state === 'dying' || (state === 'over' && stateTime < 0.6); }
  function flying() { return state === 'play' || state === 'ready'; }

  // ---------- Điều khiển ----------
  var heldKeys = {}, sawKeyup = false;
  document.addEventListener('keydown', function (e) {
    var k = e.keyCode;
    // giữ nút không được tính là bấm nhiều lần (TV không gửi keyup thì chỉ dựa vào e.repeat)
    var rep = e.repeat || (sawKeyup && heldKeys[k]);
    heldKeys[k] = true;
    e.preventDefault();
    ensureAudio();
    if (k === KEY.EXIT_TV) { exitApp(); return; }
    var back = k === KEY.ESC || k === KEY.BACKSPACE || k === KEY.BACK_TV;
    if (k === KEY.MUSIC) { if (!rep) toggleMusic(); return; }

    if (flying()) {
      if (rep) return;
      if (back) setState('pause');
      else flap();
      return;
    }
    if (locked()) return;
    if (back) {
      if (rep) return;
      if (state === 'menu') goList();
      else if (state === 'pause') resume();
      else toMenu();
      return;
    }
    var list = buttons();
    if (k === KEY.UP || k === KEY.LEFT) { sel = Math.max(0, sel - 1); beep(600, 0.04); }
    else if (k === KEY.DOWN || k === KEY.RIGHT) { sel = Math.min(list.length - 1, sel + 1); beep(600, 0.04); }
    else if ((k === KEY.ENTER || k === KEY.SPACE) && !rep) list[sel].act();
  });
  document.addEventListener('keyup', function (e) { sawKeyup = true; heldKeys[e.keyCode] = false; });

  function locate(e) {
    var r = hud.getBoundingClientRect();
    var src = e.changedTouches && e.changedTouches.length ? e.changedTouches[0] : e;
    pointer.x = (src.clientX - r.left) * W / r.width;
    pointer.y = (src.clientY - r.top) * H / r.height;
  }
  function press() {
    ensureAudio();
    if (inRect(BTN_MUSIC, pointer.x, pointer.y)) { toggleMusic(); return; }
    if (flying()) {
      if (inRect(BTN_PAUSE, pointer.x, pointer.y)) setState('pause');
      else flap();
      return;
    }
    if (locked()) return;
    var list = buttons();
    for (var i = 0; i < list.length; i++) {
      if (inRect(list[i], pointer.x, pointer.y)) { sel = i; list[i].act(); return; }
    }
  }
  document.addEventListener('mousemove', function (e) {
    locate(e);
    var list = buttons();
    for (var i = 0; i < list.length; i++) if (inRect(list[i], pointer.x, pointer.y)) sel = i;
  });
  // phản ứng ngay khi nhấn xuống; TV nào chỉ gửi 'click' thì dùng 'click'
  var lastDown = -1e9;
  document.addEventListener('mousedown', function (e) { lastDown = Date.now(); locate(e); press(); });
  document.addEventListener('click', function (e) {
    if (Date.now() - lastDown < 1500) { lastDown = -1e9; return; }
    locate(e); press();
  });
  document.addEventListener('touchstart', function (e) { e.preventDefault(); locate(e); press(); }, { passive: false });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (flying()) setState('pause');
      if (audio) audio.suspend();
      if (bgm && !bgm.paused) bgm.pause();
    } else if (audio) audio.resume();
  });

  // ---------- WebGL ----------
  var gl = null;
  try {
    var opt = { alpha: false, antialias: true };
    gl = glCanvas.getContext('webgl', opt) || glCanvas.getContext('experimental-webgl', opt);
  } catch (e) { gl = null; }
  glCanvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); });
  glCanvas.addEventListener('webglcontextrestored', function () { window.location.reload(); });

  function program(vs, fs) {
    var p = gl.createProgram();
    [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function (s) {
      var sh = gl.createShader(s[0]);
      gl.shaderSource(sh, s[1]); gl.compileShader(sh);
      gl.attachShader(p, sh);
    });
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'shader');
    return p;
  }

  // mỗi đỉnh: vị trí (3), pháp tuyến (3), màu (3)
  function Builder() { this.v = []; }
  Builder.prototype.tri = function (a, b, c, na, nb, nc, col) {
    var P = [a, b, c], N = [na, nb, nc];
    for (var i = 0; i < 3; i++) this.v.push(P[i][0], P[i][1], P[i][2], N[i][0], N[i][1], N[i][2], col[0], col[1], col[2]);
  };
  Builder.prototype.quad = function (a, b, c, d, n, col) {
    this.tri(a, b, c, n, n, n, col); this.tri(a, c, d, n, n, n, col);
  };
  Builder.prototype.box = function (x, y, z, sx, sy, sz, col) {
    var a = x - sx / 2, b = x + sx / 2, c = y - sy / 2, d = y + sy / 2, e = z - sz / 2, f = z + sz / 2;
    this.quad([a, c, f], [b, c, f], [b, d, f], [a, d, f], [0, 0, 1], col);
    this.quad([b, c, e], [a, c, e], [a, d, e], [b, d, e], [0, 0, -1], col);
    this.quad([a, d, f], [b, d, f], [b, d, e], [a, d, e], [0, 1, 0], col);
    this.quad([a, c, e], [b, c, e], [b, c, f], [a, c, f], [0, -1, 0], col);
    this.quad([b, c, f], [b, c, e], [b, d, e], [b, d, f], [1, 0, 0], col);
    this.quad([a, c, e], [a, c, f], [a, d, f], [a, d, e], [-1, 0, 0], col);
    return this;
  };
  Builder.prototype.ball = function (x, y, z, rx, ry, rz, col, n) {
    n = n || 12;
    var m = Math.ceil(n * 0.6);
    function pt(i, j) {
      var t = Math.PI * i / m, p = 2 * Math.PI * j / n;
      var u = [Math.sin(t) * Math.cos(p), Math.cos(t), Math.sin(t) * Math.sin(p)];
      var q = [u[0] / rx, u[1] / ry, u[2] / rz], l = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2]);
      return { p: [x + u[0] * rx, y + u[1] * ry, z + u[2] * rz], n: [q[0] / l, q[1] / l, q[2] / l] };
    }
    for (var i = 0; i < m; i++) for (var j = 0; j < n; j++) {
      var a = pt(i, j), b = pt(i + 1, j), c = pt(i + 1, j + 1), d = pt(i, j + 1);
      if (i < m - 1) this.tri(a.p, b.p, c.p, a.n, b.n, c.n, col);
      if (i > 0) this.tri(a.p, c.p, d.p, a.n, c.n, d.n, col);
    }
    return this;
  };
  // ống / nón thẳng đứng: bán kính đáy r0, bán kính đỉnh r1
  Builder.prototype.tube = function (x, y0, y1, z, r0, r1, col, n, cap) {
    for (var j = 0; j < n; j++) {
      var a = 2 * Math.PI * j / n, b = 2 * Math.PI * (j + 1) / n;
      var ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
      var k = (r0 - r1) / (y1 - y0), l = Math.sqrt(1 + k * k);
      var na = [ca / l, k / l, sa / l], nb = [cb / l, k / l, sb / l];
      var p0 = [x + ca * r0, y0, z + sa * r0], p1 = [x + cb * r0, y0, z + sb * r0];
      var p2 = [x + cb * r1, y1, z + sb * r1], p3 = [x + ca * r1, y1, z + sa * r1];
      this.tri(p0, p1, p2, na, nb, nb, col);
      if (r1 > 0) this.tri(p0, p2, p3, na, nb, na, col);
      if (cap) {
        this.tri([x, y1, z], p3, p2, [0, 1, 0], [0, 1, 0], [0, 1, 0], cap);
        this.tri([x, y0, z], p0, p1, [0, -1, 0], [0, -1, 0], [0, -1, 0], cap);
      }
    }
    return this;
  };
  Builder.prototype.mesh = function () {
    var b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.v), gl.STATIC_DRAW);
    return { buf: b, n: this.v.length / 9 };
  };

  // ma trận 4x4 (theo cột)
  function mul(a, b) {
    var o = new Float32Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  }
  function perspective(fov, asp, n, f) {
    var t = 1 / Math.tan(fov / 2);
    return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
  }
  function norm(v) { var l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]); return [v[0] / l, v[1] / l, v[2] / l]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function lookAt(e, t) {
    var z = norm([e[0] - t[0], e[1] - t[1], e[2] - t[2]]), x = norm(cross([0, 1, 0], z)), y = cross(z, x);
    function d(a) { return -(a[0] * e[0] + a[1] * e[1] + a[2] * e[2]); }
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, d(x), d(y), d(z), 1]);
  }
  function place(x, y, z, sx, sy, sz) {
    return new Float32Array([sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, x, y, z, 1]);
  }
  function rotZ(a) { var c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); }
  function rotX(a) { var c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); }

  var M = {}, U = {}, progMain, progSky, skyBuf, uTop, uBot, viewProj;
  var SCENE_LEN = 120;                // cảnh nền lặp lại sau mỗi 120 mét

  function buildMeshes() {
    var GREEN = [0.36, 0.78, 0.25], LIGHT = [0.5, 0.9, 0.36], DARK = [0.1, 0.28, 0.1];
    // ống dưới: miệng ống ở y = 0, thân kéo xuống. Ống trên: lật ngược lại
    M.pipe = new Builder().tube(0, -14, -LIP_H, 0, PIPE_R, PIPE_R, GREEN, 20)
      .tube(0, -LIP_H, 0, 0, LIP_R, LIP_R, LIGHT, 20, LIGHT)
      .tube(0, 0, 0.01, 0, PIPE_R * 0.85, PIPE_R * 0.85, DARK, 20, DARK).mesh();

    var Y = [1, 0.8, 0.12], WH = [1, 1, 1], BK = [0.08, 0.08, 0.12], OR = [1, 0.45, 0.1];
    M.bird = new Builder().ball(0, 0, 0, 0.58, 0.5, 0.5, Y, 20)
      .ball(0.06, -0.17, 0, 0.46, 0.34, 0.42, [1, 0.95, 0.75], 16)
      .ball(0.34, 0.2, 0.3, 0.17, 0.19, 0.15, WH, 12).ball(0.34, 0.2, -0.3, 0.17, 0.19, 0.15, WH, 12)
      .ball(0.44, 0.2, 0.4, 0.075, 0.1, 0.065, BK, 10).ball(0.44, 0.2, -0.4, 0.075, 0.1, 0.065, BK, 10)
      .ball(0.62, 0.0, 0, 0.26, 0.09, 0.2, OR, 12).ball(0.57, -0.11, 0, 0.2, 0.07, 0.16, [0.88, 0.3, 0.08], 12)
      .ball(-0.58, 0.12, 0, 0.26, 0.08, 0.2, [0.95, 0.62, 0.08], 10)
      .ball(-0.02, 0.5, 0, 0.14, 0.14, 0.05, OR, 8).mesh();
    M.wing = new Builder().ball(-0.08, 0, 0.3, 0.27, 0.07, 0.36, [1, 0.62, 0.08], 12).mesh();
    M.cube = new Builder().box(0, 0, 0, 1, 1, 1, WH).mesh();
    M.shadow = new Builder().tube(0, 0, 0.01, 0, 1, 1, WH, 18, WH).mesh();

    // mặt đất: sọc cỏ vuông góc đường bay + lối đi cát dưới các ống
    var g = new Builder(), s = new Builder(), i, x, z;
    for (i = 0; i < SCENE_LEN / 2; i++) {
      var c = i % 2 ? [0.48, 0.8, 0.3] : [0.42, 0.74, 0.27];
      g.quad([i * 2, 0, 9], [i * 2 + 2, 0, 9], [i * 2 + 2, 0, -60], [i * 2, 0, -60], [0, 1, 0], c);
      var d = i % 2 ? [0.93, 0.83, 0.56] : [0.89, 0.78, 0.5];
      g.quad([i * 2, 0.02, 1.9], [i * 2 + 2, 0.02, 1.9], [i * 2 + 2, 0.02, -1.9], [i * 2, 0.02, -1.9], [0, 1, 0], d);
    }
    M.ground = g.mesh();

    // cây, đồi, mây (vị trí cố định theo công thức để cảnh lặp lại khớp nhau)
    function rnd(k) { var t = Math.sin(k * 127.1 + 11.7) * 43758.5453; return t - Math.floor(t); }
    for (i = 0; i < 26; i++) {
      x = (i + rnd(i) * 0.7) * SCENE_LEN / 26; z = -5 - rnd(i + 50) * 15;
      var h = 1.6 + rnd(i + 90) * 1.4;
      s.tube(x, 0, 0.9, z, 0.2, 0.16, [0.5, 0.33, 0.18], 6);
      if (i % 3) {
        s.tube(x, 0.7, 0.7 + h, z, 1.05, 0, [0.18, 0.55, 0.26], 8);
        s.tube(x, 1.5, 1.3 + h * 1.15, z, 0.78, 0, [0.24, 0.64, 0.3], 8);
      } else s.ball(x, 1.7, z, 1, 1.1, 1, [0.35, 0.68, 0.22], 8);
    }
    for (i = 0; i < 9; i++) {
      x = (i + 0.5) * SCENE_LEN / 9;
      s.ball(x, -1, -38 - rnd(i + 7) * 10, 9 + rnd(i) * 4, 5 + rnd(i + 20) * 6, 6, i % 2 ? [0.4, 0.7, 0.42] : [0.34, 0.63, 0.45], 14);
    }
    for (i = 0; i < 14; i++) {
      x = (i + rnd(i + 31) * 0.6) * SCENE_LEN / 14; z = -13 - rnd(i + 61) * 24;
      var y = 9 + rnd(i + 77) * 7, q = 0.9 + rnd(i + 15) * 0.8;
      s.ball(x, y, z, 1.7 * q, 0.75 * q, 0.9 * q, WH, 9);
      s.ball(x + 1.3 * q, y - 0.15, z, 1.1 * q, 0.55 * q, 0.7 * q, WH, 8);
      s.ball(x - 1.3 * q, y - 0.15, z, 1.2 * q, 0.5 * q, 0.7 * q, WH, 8);
    }
    M.scene = s.mesh();
  }

  function initGL() {
    progMain = program(
      'attribute vec3 aPos;attribute vec3 aNor;attribute vec3 aCol;' +
      'uniform mat4 uVP,uM;uniform vec3 uTint,uSun;varying vec3 vCol;varying float vFog;' +
      'void main(){vec4 w=uM*vec4(aPos,1.0);vec3 n=normalize(mat3(uM[0].xyz,uM[1].xyz,uM[2].xyz)*aNor);' +
      'float d=max(dot(n,normalize(vec3(-0.45,0.8,0.55))),0.0);' +
      'vCol=aCol*uTint*(uSun*(0.5+0.55*d)+vec3(0.06,0.07,0.1)*(n.y*0.5+0.5));' +
      'gl_Position=uVP*w;vFog=clamp((gl_Position.w-22.0)/60.0,0.0,0.75);}',
      'precision mediump float;varying vec3 vCol;varying float vFog;uniform vec3 uFog;uniform float uAlpha;' +
      'void main(){gl_FragColor=vec4(mix(vCol,uFog,vFog),uAlpha);}');
    ['uVP', 'uM', 'uTint', 'uSun', 'uFog', 'uAlpha'].forEach(function (k) { U[k] = gl.getUniformLocation(progMain, k); });
    U.aNor = gl.getAttribLocation(progMain, 'aNor');
    U.aCol = gl.getAttribLocation(progMain, 'aCol');
    progSky = program(
      'attribute vec2 aPos;varying float vY;void main(){vY=aPos.y*0.5+0.5;gl_Position=vec4(aPos,0.0,1.0);}',
      'precision mediump float;varying float vY;uniform vec3 uTop,uBot;' +
      'void main(){gl_FragColor=vec4(mix(uBot,uTop,smoothstep(0.35,1.0,vY)),1.0);}');
    uTop = gl.getUniformLocation(progSky, 'uTop');
    uBot = gl.getUniformLocation(progSky, 'uBot');
    skyBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    buildMeshes();
  }

  function drawMesh(m, model, tint, alpha) {
    gl.bindBuffer(gl.ARRAY_BUFFER, m.buf);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
    gl.vertexAttribPointer(U.aNor, 3, gl.FLOAT, false, 36, 12);
    gl.vertexAttribPointer(U.aCol, 3, gl.FLOAT, false, 36, 24);
    gl.uniformMatrix4fv(U.uM, false, model);
    gl.uniform3fv(U.uTint, tint || [1, 1, 1]);
    gl.uniform1f(U.uAlpha, alpha === undefined ? 1 : alpha);
    gl.drawArrays(gl.TRIANGLES, 0, m.n);
  }

  // bầu trời đổi dần mỗi 10 điểm: sáng -> hoàng hôn -> đêm -> sáng
  var SKIES = [
    { top: [0.16, 0.6, 0.9], bot: [0.78, 0.94, 0.98], sun: [1, 1, 1] },
    { top: [0.36, 0.3, 0.62], bot: [1, 0.72, 0.5], sun: [1, 0.86, 0.76] },
    { top: [0.04, 0.07, 0.22], bot: [0.2, 0.3, 0.52], sun: [0.6, 0.68, 0.92] }
  ];
  var skyPos = 0;
  function mix3(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

  function draw3D(dt) {
    var target = state === 'menu' ? 0 : Math.floor(score / 10);
    if (target < skyPos - 1) skyPos = target;       // ván mới: về ban ngày ngay
    skyPos += (target - skyPos) * Math.min(1, dt * 1.2);
    var i0 = Math.floor(skyPos), f = skyPos - i0;
    var A = SKIES[((i0 % 3) + 3) % 3], B = SKIES[(((i0 + 1) % 3) + 3) % 3];
    var fog = mix3(A.bot, B.bot, f);

    gl.viewport(0, 0, glCanvas.width, glCanvas.height);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.useProgram(progSky);
    gl.disableVertexAttribArray(1); gl.disableVertexAttribArray(2);
    gl.enableVertexAttribArray(0);
    gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.uniform3fv(uTop, mix3(A.top, B.top, f)); gl.uniform3fv(uBot, fog);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // máy quay chếch phía sau bên hông, nhìn về phía trước; đi theo chim một chút theo chiều cao
    var shake = flash * 0.18, sy = (bird.y - 5) * 0.12;
    var eye = [-5.2 + Math.sin(time * 90) * shake, 6.3 + sy + Math.cos(time * 77) * shake, 11.5];
    viewProj = mul(perspective(0.88, W / H, 0.5, 130), lookAt(eye, [2.9, 4.7 + sy, 0]));

    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(progMain);
    gl.enableVertexAttribArray(U.aNor); gl.enableVertexAttribArray(U.aCol);
    gl.uniformMatrix4fv(U.uVP, false, viewProj);
    gl.uniform3fv(U.uFog, fog); gl.uniform3fv(U.uSun, mix3(A.sun, B.sun, f));

    // cảnh vật: toạ độ tính theo chim (chim luôn ở x = 0)
    var base = -(dist % SCENE_LEN), i;
    for (i = -1; i <= 1; i++) {
      var off = base + i * SCENE_LEN;
      if (off > 110 || off + SCENE_LEN < -40) continue;
      drawMesh(M.ground, place(off, 0, 0, 1, 1, 1));
      drawMesh(M.scene, place(off, 0, 0, 1, 1, 1));
    }
    if (state !== 'menu') {
      for (i = 0; i < pipes.length; i++) {
        var p = pipes[i], x = p.x - dist;
        drawMesh(M.pipe, place(x, p.y - p.gap / 2, 0, 1, 1, 1));
        drawMesh(M.pipe, place(x, p.y + p.gap / 2, 0, 1, -1, 1));
      }
    }

    var bx = state === 'menu' ? -3.4 : 0;           // ở menu chim đứng lệch trái cho khỏi bị nút che
    var sq = bird.squash * 0.16;
    var model = mul(place(bx, bird.y, 0, 1, 1, 1), mul(rotZ(bird.rot), place(0, 0, 0, 1 - sq, 1 + sq, 1 - sq)));
    drawMesh(M.bird, model);
    var idle = state === 'menu' || state === 'ready' ? Math.sin(time * 14) * 0.5 : 0;
    var wa = idle + Math.sin(bird.wing * 9) * bird.wing * 1.1 - 0.1;
    drawMesh(M.wing, mul(model, mul(place(0, 0.02, 0.4, 1, 1, 1), rotX(-wa))));
    drawMesh(M.wing, mul(model, mul(place(0, 0.02, -0.4, 1, 1, -1), rotX(-wa))));
    for (i = 0; i < parts.length; i++) {
      var q = parts[i], s = q.size * q.life / q.max;
      drawMesh(M.cube, mul(place(q.x - dist, q.y, q.z, s, s, s), rotZ(q.spin + time * 5)), q.col);
    }

    // bóng đổ xuống đất giúp canh độ cao
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    var r = 0.62 - bird.y * 0.025;
    drawMesh(M.shadow, place(bx, 0.04, 0, r, 1, r), [0, 0, 0], 0.32);
    gl.depthMask(true);
  }

  // ---------- Chữ và nút ----------
  function roundRect(x, y, w, h, r, fill, stroke, lw) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 3; ctx.stroke(); }
  }
  function text(s, x, y, size, col, outline) {
    ctx.font = '900 ' + size + 'px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (outline) {
      ctx.lineJoin = 'round'; ctx.lineWidth = outline; ctx.strokeStyle = 'rgba(15,35,70,0.9)';
      ctx.strokeText(s, x, y);
    }
    ctx.fillStyle = col;
    ctx.fillText(s, x, y);
  }
  function icon(r, paint) {
    var hot = inRect(r, pointer.x, pointer.y);
    roundRect(r.x, r.y, r.w, r.h, 14, hot ? '#ffd23f' : 'rgba(0,40,80,0.55)', 'rgba(255,255,255,0.8)');
    ctx.fillStyle = ctx.strokeStyle = hot ? '#1b2a55' : '#ffffff';
    ctx.lineWidth = 4;
    paint(r.x, r.y);
  }
  function paintPause(x, y) { ctx.fillRect(x + 20, y + 16, 9, 32); ctx.fillRect(x + 35, y + 16, 9, 32); }
  function paintMusic(x, y) {
    ctx.beginPath();
    ctx.moveTo(x + 14, y + 25); ctx.lineTo(x + 23, y + 25); ctx.lineTo(x + 35, y + 14);
    ctx.lineTo(x + 35, y + 50); ctx.lineTo(x + 23, y + 39); ctx.lineTo(x + 14, y + 39);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    if (save.music) ctx.arc(x + 38, y + 32, 12, -1, 1);
    else {
      ctx.strokeStyle = '#ff4d4d';
      ctx.moveTo(x + 40, y + 22); ctx.lineTo(x + 54, y + 42);
      ctx.moveTo(x + 54, y + 22); ctx.lineTo(x + 40, y + 42);
    }
    ctx.stroke();
  }

  // chỉ vẽ lại khi có gì thay đổi, cho TV đỡ nặng
  var hudKey = '';
  function drawHud() {
    var fl = Math.ceil(flash * 8);
    var key = [state, sel, score, save.level, save.music, fl, best(),
      inRect(BTN_PAUSE, pointer.x, pointer.y), inRect(BTN_MUSIC, pointer.x, pointer.y)].join();
    if (key === hudKey) return;
    hudKey = key;
    ctx.clearRect(0, 0, W, H);
    if (fl) { ctx.fillStyle = 'rgba(255,255,255,' + fl / 12 + ')'; ctx.fillRect(0, 0, W, H); }

    if (state === 'menu') {
      text('CHIM BAY 3D', W / 2, 152, 92, '#ffd23f', 16);
      text('Kỷ lục (' + LEVELS[save.level].name + '): ' + best(), W / 2, 234, 36, '#ffffff', 8);
      text('Bấm nút bất kỳ để nhảy lên, bay lọt qua các ống', W / 2, 620, 32, '#ffffff', 8);
    } else if (state === 'ready') {
      text(String(score), W / 2, 140, 96, '#ffffff', 14);
      text('BẤM NÚT ĐỂ NHẢY LÊN', W / 2, 590, 56, '#ffd23f', 12);
    } else if (state === 'play' || state === 'dying') {
      text(String(score), W / 2, 140, 96, '#ffffff', 14);
    } else if (state === 'pause') {
      roundRect(W / 2 - 260, 170, 520, 410, 28, 'rgba(10,30,70,0.8)');
      text('TẠM DỪNG', W / 2, 236, 58, '#ffd23f');
    } else if (state === 'over') {
      roundRect(W / 2 - 300, 100, 600, 530, 28, 'rgba(10,30,70,0.82)');
      text(newBest ? 'KỶ LỤC MỚI!' : 'THUA RỒI!', W / 2, 160, 60, newBest ? '#ffd23f' : '#ff8080');
      text(String(score), W / 2, 275, 130, '#ffffff');
      text('Kỷ lục (' + LEVELS[save.level].name + '): ' + best(), W / 2, 385, 36, '#ffd23f');
    }
    buttons().forEach(function (b, i) {
      var on = i === sel;
      roundRect(b.x, b.y, b.w, b.h, 20, on ? '#ffd23f' : '#2f6fd6', on ? '#ffffff' : 'rgba(255,255,255,0.5)', 5);
      text(b.label, W / 2, b.y + b.h / 2 + 2, b.h > 80 ? 50 : 36, on ? '#1b2a55' : '#ffffff');
    });
    if (flying()) icon(BTN_PAUSE, paintPause);
    icon(BTN_MUSIC, paintMusic);
  }

  // ---------- Vòng lặp ----------
  reset();
  try {
    if (!gl) throw new Error('no webgl');
    initGL();
  } catch (err) {
    if (window.console) console.error(err);
    ctx.fillStyle = '#2a7fc0'; ctx.fillRect(0, 0, W, H);
    text('Trình duyệt này chưa hỗ trợ đồ hoạ 3D (WebGL)', W / 2, 320, 42, '#ffffff');
    text('Bấm OK để về danh sách game', W / 2, 400, 36, '#ffd23f');
    flap = nextLevel = startGame = goList;
    press = goList;
    return;
  }
  if (location.search.indexOf('thu=') >= 0) {
    bot = location.search.indexOf('thu=bot') >= 0;
    setState('ready');
    if (bot) flap();
  }
  var last = 0, slow = 0;
  function loop(now) {
    var raw = last ? (now - last) / 1000 : 0;
    last = now;
    var dt = Math.min(0.05, Math.max(0, raw));
    // TV yếu: chạy dưới ~35 hình/giây kéo dài 1.5 giây thì giảm độ phân giải cảnh 3D
    slow = raw > 0.028 && raw < 0.5 ? slow + raw : Math.max(0, slow - raw * 2);
    if (slow > 1.5 && glCanvas.width > 640) {
      glCanvas.width = glCanvas.width > 960 ? 960 : 640;
      glCanvas.height = glCanvas.width * 9 / 16;
      slow = 0;
    }
    update(dt);
    draw3D(dt);
    drawHud();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
