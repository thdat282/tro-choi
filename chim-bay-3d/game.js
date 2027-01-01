/*
 * CHIM BAY 3D - kiểu Flappy Bird, chơi bằng remote TV Samsung, tay cầm, bàn phím hoặc chạm
 *  - Bấm nút nào cũng được (OK, mũi tên, nhấp chuột, nút A...): chim nhảy lên
 *    Trình duyệt TV dùng mũi tên để dời con trỏ: mỗi lần con trỏ nhích cũng tính là một lần bấm
 *  - Back / Esc hoặc nút ⏸ giữa phía trên: tạm dừng. Phím M: bật/tắt nhạc
 * Luật: bay lọt qua khe giữa hai ống, mỗi ống 1 điểm. Chạm ống hoặc rơi xuống sông là thua.
 *
 * Cảnh 3D nằm ở render.js (canvas #gl); file này lo luật chơi, điều khiển, âm thanh, chữ và nút (canvas #hud).
 * Viết theo ES5 để chạy được trên trình duyệt TV đời cũ.
 */
(function () {
  'use strict';

  // khung vẽ chữ và nút: luôn cao ít nhất 720, rộng hẹp theo màn hình (TV 16:9 là 1280 x 720)
  var W = 1280, H = 720, TOP = 0, tall = false;
  var LIST_PAGE = '../';
  var KEY = {
    ENTER: 13, SPACE: 32, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40,
    ESC: 27, BACKSPACE: 8, BACK_TV: 10009, EXIT_TV: 10182, MUSIC: 77
  };

  // ---------- Thông số bay (đơn vị: "mét" trong thế giới 3D) ----------
  var GRAVITY = 17, JUMP = 6.4, MAX_FALL = 7.5;   // rơi chậm, nhảy êm cho dễ lái bằng remote
  var BIRD_R = 0.38;                  // bán kính va chạm (nhỏ hơn hình vẽ một chút cho dễ chịu)
  var SKY_TOP = 10;                   // trần bay
  var PIPE_R = 0.95, LIP_R = 1.15, LIP_H = 0.7;
  var PIPE_GAP_X = 8.6;               // khoảng cách giữa hai ống
  var STEP = 1 / 120;
  var LEVELS = [
    { name: 'Dễ', gap: 5.3, speed: 3.9 },
    { name: 'Vừa', gap: 4.4, speed: 4.8 },
    { name: 'Khó', gap: 3.7, speed: 5.8 }
  ];

  var stage = document.getElementById('stage');
  var glCanvas = document.getElementById('gl');
  var hud = document.getElementById('hud');
  var ctx = hud.getContext('2d');

  // Trình duyệt TV không gửi phím mũi tên cho trang mà dời con trỏ (xem arrowFromPointer)
  var IS_TV = /tizen|smart-?tv|web0s|webos|netcast|hbbtv|viera|bravia|android tv/i.test(navigator.userAgent) ||
    location.search.indexOf('tv=1') >= 0;
  var IS_TOUCH = !IS_TV && ('ontouchstart' in window || navigator.maxTouchPoints > 0);
  var safe = document.getElementById('safe');       // phần bị tai thỏ / thanh trạng thái che
  var banner = null;                                // màn hình "đang tải" hoặc báo lỗi

  // phủ kín màn hình mọi cỡ: TV, máy tính, điện thoại, iPad, cầm ngang hay dọc
  function fitScreen() {
    var vw = window.innerWidth || document.documentElement.clientWidth || W;
    var vh = window.innerHeight || document.documentElement.clientHeight || H;
    if (!(vw > 0 && vh > 0)) return;
    var a = Math.max(0.4, Math.min(2.6, vw / vh));
    var sw = Math.min(vw, Math.round(vh * a)), sh = Math.min(vh, Math.round(vw / a));
    tall = a < 1.25;                                // màn hình dọc: chim ở menu bay phía trên
    H = tall ? Math.round(Math.max(960, 720 / a)) : 720;
    W = Math.round(H * a);
    TOP = safe ? safe.offsetHeight * H / sh : 0;
    stage.style.width = sw + 'px';
    stage.style.height = sh + 'px';
    var k = IS_TV ? 1 : Math.max(1, Math.min(2, sw * (window.devicePixelRatio || 1) / W));   // chữ nét trên máy màn hình dày điểm ảnh
    var pw = Math.round(W * k), ph = Math.round(H * k);
    if (hud.width !== pw || hud.height !== ph) { hud.width = pw; hud.height = ph; }
    ctx.setTransform(k, 0, 0, k, 0, 0);
    if (scene) scene.setAspect(a);
    placeIcons();
    hudKey = '';
    if (banner) banner();
  }
  fitScreen();
  window.addEventListener('resize', fitScreen);
  window.addEventListener('orientationchange', function () { setTimeout(fitScreen, 300); });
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
  // điểm cao nhất của lần chơi này (từng độ khó): giữ tới khi đóng trang, khác với kỷ lục lưu mãi
  var session = [0, 0, 0];
  try {
    var old = JSON.parse(sessionStorage.getItem('chimbay3d_lan_nay') || '[]');
    for (var si = 0; si < 3; si++) if (typeof old[si] === 'number') session[si] = old[si];
  } catch (e) { /* bỏ qua */ }
  function keepScore() {
    if (score > session[save.level]) {
      session[save.level] = score;
      try { sessionStorage.setItem('chimbay3d_lan_nay', JSON.stringify(session)); } catch (e) { /* bỏ qua */ }
    }
    if (score > best()) { save['best' + save.level] = score; newBest = true; writeSave(); }
  }

  // ---------- Trạng thái ----------
  // menu | ready (chờ bấm để bay) | play | dying (đang rơi) | over | pause
  var state = 'menu';
  var time = 0, stateTime = 0;
  var dist, bird, pipes, parts, score = 0, newBest, flash;
  var sel = 0;                        // nút đang chọn
  var pointer = { x: -1, y: -1 };
  var bot = false;

  function setState(s) { state = s; stateTime = 0; sel = 0; }

  function reset() {
    keepScore();                      // bỏ dở giữa chừng vẫn tính điểm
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
    keepScore();
    sweep(300, 70, 0.3, 'sawtooth', 0.16);
  }

  function splash() {
    for (var i = 0; i < 26; i++) {
      addPart((Math.random() - 0.5) * 0.5, 0.15, (Math.random() - 0.5) * 3, 3 + Math.random() * 4.5, 0.1 + Math.random() * 0.13, 0.8, [0.85, 0.97, 1]);
    }
    sweep(900, 180, 0.28, 'sine', 0.1);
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
      if (bird.y < BIRD_R) { bird.y = BIRD_R; die(); splash(); bird.v = 0; }
    } else if (state === 'dying') {
      bird.v = Math.max(-16, bird.v - GRAVITY * dt);
      if (bird.y > BIRD_R && bird.y + bird.v * dt <= BIRD_R) splash();
      bird.y = Math.max(BIRD_R * 0.6, bird.y + bird.v * dt);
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
  var BTN_PAUSE, BTN_MUSIC;
  function placeIcons() {
    BTN_PAUSE = { x: W / 2 - 74, y: 14 + TOP, w: 64, h: 64 };
    BTN_MUSIC = { x: W / 2 + 10, y: 14 + TOP, w: 64, h: 64 };
  }
  // màn hình dọc: dời khối chữ và nút xuống; menu chừa chỗ phía trên cho con chim
  function off() { return Math.round((H - 720) * (state === 'menu' ? (H > 1100 ? 0.55 : 1) : 0.5)); }
  function inRect(r, x, y) { return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; }
  function btn(label, y, h, act) { return { x: W / 2 - 200, y: y + off(), w: 400, h: h, label: label, act: act }; }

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
  function locked() { return !scene || state === 'dying' || (state === 'over' && stateTime < 0.6); }
  function flying() { return state === 'play' || state === 'ready'; }

  // ---------- Điều khiển ----------
  var heldKeys = {}, sawKeyup = false, failed = false;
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

    if (!scene) { if (!rep && (back || failed)) goList(); return; }     // đang tải hoặc không có 3D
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
  // Trình duyệt TV không gửi phím mũi tên cho trang mà dời con trỏ. Mỗi lần con trỏ bắt đầu nhích
  // (hoặc đổi hướng) là một lần bấm nút. Chỉ bật trên TV, để chuột máy tính không làm chim nhảy lung tung.
  var lastMove = -1e9, lastDir = '';
  function arrowFromPointer(x0, y0) {
    var dx = pointer.x - x0, dy = pointer.y - y0, now = Date.now();
    if (x0 < 0 || (Math.abs(dx) < 1 && Math.abs(dy) < 1)) return;
    var dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : (dy > 0 ? 'D' : 'U');
    var fresh = now - lastMove > 90 || dir !== lastDir;
    lastMove = now; lastDir = dir;
    if (fresh && flying() && !(state === 'ready' && stateTime < 0.4)) flap();
  }
  document.addEventListener('mousemove', function (e) {
    var x0 = pointer.x, y0 = pointer.y;
    locate(e);
    if (IS_TV) arrowFromPointer(x0, y0);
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
  // iPhone / iPad chỉ cho bật tiếng lúc nhấc ngón tay
  document.addEventListener('touchend', function () { ensureAudio(); pointer.x = pointer.y = -1; });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      keepScore();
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

  var scene = null, mood = 0, camY = 5;
  // đo thử lúc mở game: vẽ vài hình ở từng mức, lấy mức đẹp nhất mà máy vẽ kịp
  function pickQuality() {
    var px = new Uint8Array(4);
    for (var q = 0; q < scene.levels; q++) {
      scene.setQuality(q);
      var t = 0;
      for (var i = 0; i < 4; i++) {
        if (i === 1) t = Date.now();              // hình đầu còn phải nạp dữ liệu nên không tính
        draw3D(0);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        if (i && Date.now() - t > 80) break;
      }
      if (Date.now() - t < 48) return;            // dưới 16 ms mỗi hình
    }
  }
  function draw3D(dt) {
    // trời đổi dần mỗi 10 điểm: ban ngày -> hoàng hôn -> đêm trăng -> ban ngày
    var target = state === 'menu' ? 0 : Math.floor(score / 10);
    if (target < mood - 1) mood = target;           // ván mới: về ban ngày ngay
    mood += (target - mood) * Math.min(1, dt * 1.2);
    camY += (Math.max(1.6, bird.y * 0.85 + 0.75) - camY) * Math.min(1, dt * 7);
    // cánh: lượn nhẹ khi thường, quạt mạnh một nhịp khi nhảy
    var calm = Math.sin(time * 9) * 0.28 + 0.12;
    var beat = bird.wing > 0 ? Math.cos((1 - bird.wing) * 6.283) * 0.95 : calm;
    var k = Math.min(1, bird.wing * 4);
    var menu = null;
    if (state === 'menu' && tall) {                 // chỗ trống giữa nút nhạc và tên game
      var y0 = TOP + 84, y1 = 100 + off();
      menu = { x: 0, y: 1 - (y0 + y1) / H, w: 0.84, h: (y1 - y0) / H * 0.94 };
    } else if (state === 'menu') menu = { left: 1 - 440 / W };      // bên trái cột nút
    scene.draw({
      time: time, dist: dist, bird: bird, pipes: state === 'menu' ? [] : pipes, parts: parts, mood: mood,
      wing: calm + (beat - calm) * k, fold: k * Math.max(0, Math.sin((1 - bird.wing) * 6.283 + 3.14)),
      birdZ: state === 'menu' ? -2.9 : 0, menu: menu, dead: state === 'dying' || state === 'over',
      camY: camY, shake: flash * 0.12
    });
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
    var tw = ctx.measureText(s).width, room = W - 48;
    if (tw > room) ctx.font = '900 ' + Math.floor(size * room / tw) + 'px "Segoe UI", Arial, sans-serif';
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

    var o = off(), lv = LEVELS[save.level].name, now = Math.max(session[save.level], score);
    if (state === 'menu') {
      text('CHIM BAY 3D', W / 2, 152 + o, 92, '#ffd23f', 16);
      text('Lần này: ' + now + '   •   Kỷ lục (' + lv + '): ' + best(), W / 2, 234 + o, 36, '#ffffff', 8);
      text(IS_TOUCH ? 'Chạm màn hình để bay lên, lọt qua các ống' : 'Bấm ▲ ▼ ◀ ▶ hoặc OK để bay lên, lọt qua các ống', W / 2, 620 + o, 32, '#ffffff', 8);
    } else if (flying() || state === 'dying') {
      text(String(score), W / 2, 140 + TOP, 96, '#ffffff', 14);
      text('Cao nhất lần này: ' + now, W / 2, 210 + TOP, 30, '#ffe38a', 7);
      if (state === 'ready') text(IS_TOUCH ? 'CHẠM MÀN HÌNH ĐỂ BAY' : 'BẤM ▲ ▼ ◀ ▶ HOẶC OK ĐỂ BAY', W / 2, H - 130, 56, '#ffd23f', 12);
    } else if (state === 'pause') {
      roundRect(W / 2 - 260, 170 + o, 520, 410, 28, 'rgba(10,30,70,0.8)');
      text('TẠM DỪNG', W / 2, 236 + o, 58, '#ffd23f');
    } else if (state === 'over') {
      roundRect(W / 2 - 300, 100 + o, 600, 530, 28, 'rgba(10,30,70,0.82)');
      text(newBest ? 'KỶ LỤC MỚI!' : 'THUA RỒI!', W / 2, 155 + o, 60, newBest ? '#ffd23f' : '#ff8080');
      text(String(score), W / 2, 260 + o, 124, '#ffffff');
      text('Cao nhất lần này: ' + now, W / 2, 358 + o, 36, '#ffffff');
      text('Kỷ lục (' + lv + '): ' + best(), W / 2, 408 + o, 36, '#ffd23f');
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
  var mq = /q=(\d)/.exec(location.search);         // chạy thử: &q=0..4 cố định mức đồ hoạ
  function no3D(err) {
    if (window.console) console.error(err);
    var net = /^image /.test(err.message);
    banner = function () {
      ctx.fillStyle = '#16392c'; ctx.fillRect(0, 0, W, H);
      text(net ? 'Không tải được hình ảnh, hãy kiểm tra mạng' : 'Trình duyệt này chưa hỗ trợ đồ hoạ 3D (WebGL)', W / 2, H / 2 - 40, 42, '#ffffff');
      text((IS_TOUCH ? 'Chạm' : 'Bấm OK') + ' để về danh sách game', W / 2, H / 2 + 40, 36, '#ffd23f');
    };
    banner();
    press = goList;
    failed = true;
  }
  function begin(err, s) {
    if (err) { no3D(err); return; }
    scene = s;
    banner = null;
    fitScreen();
    if (mq) scene.setQuality(+mq[1]); else pickQuality();
    if (location.search.indexOf('thu=') >= 0) {
      bot = location.search.indexOf('thu=bot') >= 0;
      setState('ready');
      if (bot) flap();
    }
    hudKey = '';
    requestAnimationFrame(loop);
  }
  var last = 0, slow = 0;
  function loop(now) {
    var raw = last ? (now - last) / 1000 : 0;
    last = now;
    var dt = Math.min(0.05, Math.max(0, raw));
    // TV yếu: chạy dưới ~35 hình/giây kéo dài 1.5 giây thì bớt phản chiếu, rồi giảm độ phân giải
    slow = raw > 0.028 ? slow + Math.min(raw, 0.5) : Math.max(0, slow - raw * 2);
    if (slow > 1.5 && !mq && scene.quality() < scene.levels - 1) {
      scene.setQuality(scene.quality() + 1);
      slow = 0;
    }
    update(dt);
    draw3D(dt);
    drawHud();
    requestAnimationFrame(loop);
  }
  banner = function () {
    ctx.fillStyle = '#16392c'; ctx.fillRect(0, 0, W, H);
    text('Đang tải khu rừng...', W / 2, H / 2, 44, '#ffffff');
  };
  banner();
  try {
    if (!gl) throw new Error('no webgl');
    window.createScene(gl, glCanvas, begin);
  } catch (err) { no3D(err); }
})();
