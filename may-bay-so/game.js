/*
 * MÁY BAY SỐ - game bay cuộn ngang, chơi bằng remote TV Samsung (trình duyệt Internet)
 *  Remote hư nút TRÁI nên chỉ dùng LÊN / XUỐNG / OK:
 *  - Dời con trỏ LÊN / XUỐNG: máy bay bay lên / xuống (phím ↑ ↓ cũng được)
 *  - OK (nhấp) / Enter: bắn loạt đạn; máy bay cũng tự bắn chậm
 *  - Back / Esc hoặc nút ⏸ giữa phía trên: tạm dừng
 * Luật: bay qua CỔNG phép tính có lợi (+, ×) để số lớn lên, tránh cổng hại (−, ÷).
 * Đụng mây ĐỎ: số mình lớn hơn thì nuốt luôn, nhỏ hơn thì thua. Bắn để mây nhỏ lại.
 * Cuối chặng: bắn hạ TRÙM trước khi hết giờ.
 */
(function () {
  'use strict';

  var W = 1280, H = 720;
  var TOP = 150, BOT = 690;           // vùng bay
  var PX = 250;                       // vị trí máy bay trên màn hình (ngang)
  var BAND_H = (BOT - TOP) / 3;       // chiều cao mỗi ô cổng
  var BOSS_X = 1060, BOSS_TIME = 15;
  var OTHER_GAME = '../';

  var KEY = {
    ENTER: 13, SPACE: 32, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40,
    ESC: 27, BACKSPACE: 8, BACK_TV: 10009, EXIT_TV: 10182
  };

  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');

  // co giãn canvas vừa khít khung nhìn (trình duyệt TV có thanh địa chỉ chiếm chỗ)
  function fitScreen() {
    var vw = window.innerWidth || document.documentElement.clientWidth || W;
    var vh = window.innerHeight || document.documentElement.clientHeight || H;
    var s = Math.min(vw / W, vh / H);
    if (!(s > 0)) return;
    canvas.style.width = Math.floor(W * s) + 'px';
    canvas.style.height = Math.floor(H * s) + 'px';
  }
  if (canvas.style) {
    fitScreen();
    window.addEventListener('resize', fitScreen);
    setTimeout(fitScreen, 500);
  }

  // ---------- Dữ liệu lưu ----------
  var save = loadSave();
  function loadSave() {
    var d = { level: 1, coins: 0, upStart: 0, upDmg: 0, music: 1 };
    try {
      var s = JSON.parse(localStorage.getItem('maybayso_save') || '{}');
      for (var k in d) if (typeof s[k] === 'number') d[k] = s[k];
    } catch (e) { /* bỏ qua */ }
    return d;
  }
  function writeSave() {
    try { localStorage.setItem('maybayso_save', JSON.stringify(save)); } catch (e) { /* bỏ qua */ }
  }
  function startValue() { return 10 + save.upStart * 5; }
  function dmgMult() { return 1 + save.upDmg * 0.2; }
  function costStart() { return 60 * (save.upStart + 1); }
  function costDmg() { return 100 * (save.upDmg + 1); }

  // ---------- Trạng thái ----------
  var state = 'menu';     // menu | play | boss | pause | complete | over
  var pausedFrom = 'play';
  var player, objs, bullets, popups, parts, levelLen, speed, maxPossible, boss;
  var runCoins = 0, earned = 0, lostTo = 0, lostReason = '';
  var fireTimer = 0, volleyLeft = 0, volleyTimer = 0;
  var menuIndex = 1;      // 0: Số khởi đầu, 1: CHƠI, 2: Đạn mạnh, 3: Game khác
  var pauseIndex = 0;
  var PAUSE_ITEMS = ['Tiếp tục', 'Chơi lại', 'Về menu'];
  var held = { up: 0, down: 0 };
  var time = 0;
  var pointer = { x: W / 2, y: H / 2, steer: false };
  // mọi nút ở cột giữa (con trỏ không quay lại bên trái được)
  var BTN_PAUSE = { x: W / 2 - 74, y: 60, w: 64, h: 64 };
  var BTN_MUSIC = { x: W / 2 + 10, y: 60, w: 64, h: 64 };
  var MENU_BTNS = [
    { x: W / 2 - 190, y: 380, w: 380, h: 76 },   // 0 Số khởi đầu
    { x: W / 2 - 190, y: 262, w: 380, h: 104 },  // 1 CHƠI
    { x: W / 2 - 190, y: 470, w: 380, h: 76 },   // 2 Đạn mạnh
    { x: W / 2 - 190, y: 560, w: 380, h: 60 }    // 3 Game khác
  ];
  var MENU_ORDER = [1, 0, 2, 3];
  function menuMove(d) {
    var pos = MENU_ORDER.indexOf(menuIndex);
    pos = Math.max(0, Math.min(MENU_ORDER.length - 1, pos + d));
    menuIndex = MENU_ORDER[pos];
  }
  function inRect(r, x, y) { return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; }
  function pauseRect(i) { return { x: 480, y: 305 + i * 70, w: 320, h: 60 }; }

  // ---------- Tạo màn chơi ----------
  function rng32(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function nice(v) {
    v = Math.max(1, v);
    if (v < 10) return Math.round(v);
    var mag = Math.pow(10, Math.floor(Math.log(v) / Math.LN10));
    return Math.max(1, Math.round(v / mag * 2) / 2 * mag);
  }
  function applyOp(v, op) {
    if (op.k === '+') return v + op.n;
    if (op.k === '-') return Math.max(1, v - op.n);
    if (op.k === 'x') return v * op.n;
    return Math.max(1, Math.floor(v / op.n));
  }
  function opText(op) {
    return (op.k === '+' ? '+' : op.k === '-' ? '−' : op.k === 'x' ? '×' : '÷') + op.n;
  }
  function opGood(op) { return op.k === '+' || op.k === 'x'; }

  function buildLevel() {
    var lv = save.level;
    var rnd = rng32(lv * 7919 + 3);
    speed = 280 + Math.min(160, lv * 10);
    levelLen = Math.min(20000, 9000 + lv * 600);     // màn 1 ~ 34 giây
    objs = [];
    var pot = startValue();
    var x = 900;
    function randY(m) { return TOP + m + rnd() * (BOT - TOP - 2 * m); }

    while (x < levelLen - 500) {
      var r = rnd();
      if (r < 0.42) {
        // cột cổng: 1 cổng lợi nhiều, 1 cổng lợi ít, 1 cổng hại
        var big = rnd() < 0.5 && pot > 8 ? { k: 'x', n: 2 } : { k: '+', n: nice(pot * (0.6 + rnd() * 0.4)) };
        var small = { k: '+', n: nice(pot * (0.15 + rnd() * 0.15)) };
        var bad = rnd() < 0.5 ? { k: '-', n: nice(pot * (0.3 + rnd() * 0.3)) } : { k: '/', n: 2 };
        var ops = [big, small, bad].sort(function () { return rnd() - 0.5; });
        objs.push({ type: 'gate', x: x, ops: ops, used: false });
        pot = applyOp(pot, big);
        x += 700;
      } else if (r < 0.8) {
        // mây đỏ mang số: có cái nhỏ (nuốt được), có cái lớn (phải né hoặc bắn)
        var cnt = 1 + Math.floor(rnd() * 2);
        for (var i = 0; i < cnt; i++) {
          var smallCloud = rnd() < 0.5;
          var n = nice(smallCloud ? pot * (0.25 + rnd() * 0.25) : pot * (1.3 + rnd() * 0.9));
          objs.push({ type: 'cloud', x: x + i * 260, y: randY(70), n: n, r: 52, alive: true });
          if (smallCloud) pot += n;
        }
        x += 260 * cnt + 380;
      } else {
        // hàng xu hình sóng
        var by = randY(90), amp = 40 + rnd() * 60;
        for (var j = 0; j < 6; j++) {
          objs.push({ type: 'coin', x: x + j * 75, y: by + Math.sin(j * 0.9) * amp, alive: true });
        }
        x += 6 * 75 + 300;
      }
    }
    maxPossible = pot;
  }

  function resetRun() {
    buildLevel();
    player = { y: (TOP + BOT) / 2, v: startValue(), dist: 0, pdist: 0, bump: 0, tilt: 0 };
    bullets = [];
    popups = [];
    parts = [];
    boss = null;
    runCoins = 0;
    fireTimer = 0.3; volleyLeft = 0; volleyTimer = 0;
  }

  function damage() { return Math.max(1, Math.round(player.v / 8 * dmgMult())); }

  // ---------- Âm thanh ----------
  var audio = null, noiseBuf = null;
  var bgm = null, bgmFailed = false, bgmUnlocked = false;
  var BGM_VOL = { menu: 0.5, play: 0.8, pause: 0.15, off: 0 };
  function musicMode() {
    if (state === 'play' || state === 'boss') return 'play';
    if (state === 'pause') return 'pause';
    if (state === 'over') return 'off';
    return 'menu';
  }
  function ensureBgm() {
    if (bgm || bgmFailed || typeof Audio === 'undefined') return;
    try {
      bgm = new Audio('../nhac_nen.mp3');
      bgm.loop = true;
      bgm.preload = 'auto';
      bgm.volume = BGM_VOL.menu;
      bgm.addEventListener('error', function () { bgmFailed = true; try { bgm.pause(); } catch (e) { /* bỏ qua */ } });
    } catch (e) { bgmFailed = true; bgm = null; }
  }
  function useBgm() { return !!bgm && !bgmFailed; }
  function bgmPlay() {
    if (!useBgm() || !bgm.paused) return;
    try {
      var p = bgm.play();
      if (p && p.catch) p.catch(function () { bgmUnlocked = false; });
    } catch (e) { /* bỏ qua */ }
  }
  function bgmPause() { if (bgm && !bgm.paused) bgm.pause(); }
  function updateBgm(dt) {
    if (!useBgm() || !bgmUnlocked) return;
    var mode = musicMode();
    if (!save.music || mode === 'off' || document.hidden) { bgmPause(); return; }
    bgmPlay();
    var v = bgm.volume + (BGM_VOL[mode] - bgm.volume) * Math.min(1, dt * 4);
    bgm.volume = Math.max(0, Math.min(1, v));
  }
  function ensureAudio() {
    ensureBgm();
    if (!bgmUnlocked && useBgm()) {
      bgmUnlocked = true;
      if (save.music && musicMode() !== 'off') bgmPlay();
    }
    if (audio) {
      if (audio.state === 'suspended' && !document.hidden) audio.resume();
      return;
    }
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audio = new AC();
      noiseBuf = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
      var data = noiseBuf.getChannelData(0);
      for (var i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    } catch (e) { audio = null; }
  }
  function midi(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  function beep(freq, dur, type, vol) {
    if (!audio) return;
    try {
      var o = audio.createOscillator(), g = audio.createGain();
      o.type = type || 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(vol || 0.12, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
      o.connect(g); g.connect(audio.destination);
      o.start(); o.stop(audio.currentTime + dur);
    } catch (e) { /* bỏ qua */ }
  }
  function env(g, t, peak, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  function cheer() {
    if (!audio || !save.music) return;
    var t = audio.currentTime;
    for (var i = 0; i < 4; i++) {
      var s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain();
      s.buffer = noiseBuf; s.loop = true;
      f.type = 'bandpass'; f.frequency.value = 700 + i * 350; f.Q.value = 0.8;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.18, t + 0.4 + i * 0.1);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
      s.connect(f); f.connect(g); g.connect(audio.destination);
      s.start(t, i * 0.3); s.stop(t + 2.7);
    }
    [72, 76, 79, 84, 0, 79, 84].forEach(function (m, i) {
      if (!m) return;
      var o = audio.createOscillator(), g = audio.createGain();
      o.type = 'square'; o.frequency.value = midi(m);
      env(g, t + i * 0.12, 0.09, i === 6 ? 0.6 : 0.14);
      o.connect(g); g.connect(audio.destination);
      o.start(t + i * 0.12); o.stop(t + i * 0.12 + 0.7);
    });
  }
  function sadJingle() {
    if (!audio) return;
    [67, 66, 65, 64].forEach(function (m, i) {
      var o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.22;
      o.type = 'triangle'; o.frequency.value = midi(m);
      env(g, t, 0.15, i === 3 ? 0.7 : 0.22);
      o.connect(g); g.connect(audio.destination);
      o.start(t); o.stop(t + 0.75);
    });
  }
  function toggleMusic() {
    save.music = save.music ? 0 : 1;
    writeSave();
    ensureAudio();
    updateBgm(0);
  }

  // ---------- Điều khiển ----------
  function exitApp() {
    try {
      if (window.tizen && tizen.application) { tizen.application.getCurrentApplication().exit(); }
    } catch (e) { /* bỏ qua */ }
  }
  function isOk(k) { return k === KEY.ENTER || k === KEY.SPACE; }
  function isBack(k) { return k === KEY.ESC || k === KEY.BACKSPACE || k === KEY.BACK_TV; }
  function inFlight() { return state === 'play' || state === 'boss'; }
  function pauseGame() { pausedFrom = state; state = 'pause'; pauseIndex = 0; }
  function pauseAction() {
    if (pauseIndex === 0) state = pausedFrom;
    else if (pauseIndex === 1) { resetRun(); state = 'play'; }
    else backToMenu();
  }
  function backToMenu() { resetRun(); state = 'menu'; menuIndex = 1; }
  function goOtherGame() {
    try { window.location.href = OTHER_GAME; } catch (e) { /* bỏ qua */ }
  }
  function volley() {
    // bấm OK: thêm loạt 3 viên đạn
    volleyLeft = Math.min(6, volleyLeft + 3);
  }

  document.addEventListener('keydown', function (e) {
    var k = e.keyCode;
    ensureAudio();
    if (k === KEY.EXIT_TV) { exitApp(); return; }
    if (k === 77) { toggleMusic(); return; }       // phím M
    var t = performance.now();
    if (k === KEY.UP) { held.up = t; held.down = 0; pointer.steer = false; }
    if (k === KEY.DOWN) { held.down = t; held.up = 0; pointer.steer = false; }

    if (state === 'menu') {
      if (k === KEY.UP || k === KEY.LEFT) { menuMove(-1); beep(600, 0.04); }
      else if (k === KEY.DOWN || k === KEY.RIGHT) { menuMove(1); beep(600, 0.04); }
      else if (isOk(k)) menuAction();
      else if (isBack(k)) exitApp();
    } else if (inFlight()) {
      if (isBack(k)) pauseGame();
      else if (isOk(k)) volley();
    } else if (state === 'pause') {
      if (k === KEY.UP) pauseIndex = (pauseIndex + 2) % 3;
      else if (k === KEY.DOWN) pauseIndex = (pauseIndex + 1) % 3;
      else if (isBack(k)) state = pausedFrom;
      else if (isOk(k)) pauseAction();
    } else if (state === 'complete' || state === 'over') {
      if (isOk(k) || isBack(k)) backToMenu();
    }
    e.preventDefault();
  });
  document.addEventListener('keyup', function (e) {
    if (e.keyCode === KEY.UP) held.up = 0;
    if (e.keyCode === KEY.DOWN) held.down = 0;
  });

  function toCanvas(e) {
    var r = canvas.getBoundingClientRect();
    var src = e.changedTouches && e.changedTouches.length ? e.changedTouches[0] : e;
    return { x: (src.clientX - r.left) * W / r.width, y: (src.clientY - r.top) * H / r.height };
  }
  function onMove(e) {
    var p = toCanvas(e);
    pointer.x = p.x; pointer.y = p.y;
    if (inFlight()) pointer.steer = true;
    if (state === 'menu') {
      for (var i = 0; i < MENU_BTNS.length; i++) if (inRect(MENU_BTNS[i], p.x, p.y)) menuIndex = i;
    } else if (state === 'pause') {
      for (var j = 0; j < 3; j++) if (inRect(pauseRect(j), p.x, p.y)) pauseIndex = j;
    }
  }
  function onClick(e) {
    var p = toCanvas(e);
    ensureAudio();
    pointer.x = p.x; pointer.y = p.y;
    if (inRect(BTN_MUSIC, p.x, p.y)) { toggleMusic(); return; }
    if (state === 'menu') {
      for (var i = 0; i < MENU_BTNS.length; i++) {
        if (inRect(MENU_BTNS[i], p.x, p.y)) { menuIndex = i; menuAction(); return; }
      }
    } else if (inFlight()) {
      if (inRect(BTN_PAUSE, p.x, p.y)) pauseGame();
      else { pointer.steer = true; volley(); }
    } else if (state === 'pause') {
      for (var j = 0; j < 3; j++) {
        if (inRect(pauseRect(j), p.x, p.y)) { pauseIndex = j; pauseAction(); return; }
      }
    } else if (state === 'complete' || state === 'over') {
      backToMenu();
    }
  }
  canvas.addEventListener('mousemove', onMove);
  canvas.addEventListener('click', onClick);
  canvas.addEventListener('touchmove', function (e) { onMove(e); e.preventDefault(); });
  canvas.addEventListener('touchend', function (e) { onMove(e); onClick(e); e.preventDefault(); });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (inFlight()) pauseGame();
      if (audio) audio.suspend();
      bgmPause();
    } else if (audio) audio.resume();
  });

  function menuAction() {
    if (menuIndex === 1) { state = 'play'; beep(880, 0.1, 'triangle'); return; }
    if (menuIndex === 3) { goOtherGame(); return; }
    var cost = menuIndex === 0 ? costStart() : costDmg();
    if (save.coins < cost) { beep(180, 0.15, 'square'); return; }
    save.coins -= cost;
    if (menuIndex === 0) { save.upStart++; player.v = startValue(); } else save.upDmg++;
    writeSave();
    beep(1000, 0.08, 'triangle'); setTimeout(function () { beep(1400, 0.1, 'triangle'); }, 80);
  }

  function isHeld(t) { return t && performance.now() - t < 600; }

  // ---------- Cập nhật ----------
  function sx(worldX) { return worldX - player.dist + PX; }

  function shoot() {
    bullets.push({ x: player.dist + 40, y: player.y });
    beep(1200, 0.03, 'square', 0.03);
  }

  function update(dt) {
    time += dt;
    updateBgm(dt);
    updateFx(dt);
    if (!inFlight()) return;

    // lái: phím ↑ ↓ hoặc vị trí dọc của con trỏ
    var dir = (isHeld(held.down) ? 1 : 0) - (isHeld(held.up) ? 1 : 0);
    var oldY = player.y;
    if (dir) player.y += dir * 480 * dt;
    else if (pointer.steer) {
      var diff = pointer.y - player.y, step = 700 * dt;
      player.y += Math.max(-step, Math.min(step, diff));
    }
    player.y = Math.max(TOP + 30, Math.min(BOT - 30, player.y));
    player.tilt += ((player.y - oldY) / Math.max(dt, 0.001) / 900 - player.tilt) * Math.min(1, dt * 8);
    if (player.bump > 0) player.bump = Math.max(0, player.bump - dt * 4);

    // bắn: tự bắn chậm + loạt đạn khi bấm OK
    fireTimer -= dt;
    if (fireTimer <= 0) { shoot(); fireTimer = 0.45; }
    if (volleyLeft > 0) {
      volleyTimer -= dt;
      if (volleyTimer <= 0) { shoot(); volleyLeft--; volleyTimer = 0.07; }
    }

    if (state === 'play') {
      player.pdist = player.dist;
      player.dist += speed * dt;
    }
    for (var i = bullets.length - 1; i >= 0; i--) {
      bullets[i].x += (900 + (state === 'play' ? speed : 0)) * dt;
      if (sx(bullets[i].x) > W + 40) bullets.splice(i, 1);
    }

    if (state === 'play') {
      collide();
      if (state === 'play' && player.dist >= levelLen) startBoss();
    } else if (state === 'boss') {
      updateBoss(dt);
    }
  }

  function collide() {
    var y = player.y;
    for (var i = 0; i < objs.length; i++) {
      var o = objs[i];
      if (o.type === 'gate') {
        if (!o.used && player.pdist < o.x && player.dist >= o.x) {
          o.used = true;
          var band = Math.max(0, Math.min(2, Math.floor((y - TOP) / BAND_H)));
          var op = o.ops[band];
          var before = player.v;
          player.v = applyOp(player.v, op);
          player.bump = 1;
          popups.push({ text: opText(op), x: PX + 60, y: y - 50, t: 1, color: opGood(op) ? '#2fbf2a' : '#e02424' });
          if (player.v >= before) beep(900, 0.08, 'triangle'); else beep(220, 0.15, 'sawtooth');
        }
        continue;
      }
      if (!o.alive) continue;
      var dx = o.x - player.dist;
      if (o.type === 'coin') {
        if (Math.abs(dx) < 34 && Math.abs(o.y - y) < 40) {
          o.alive = false; runCoins++;
          beep(1500, 0.05, 'sine', 0.08);
        }
      } else if (o.type === 'cloud') {
        // đạn trúng mây
        for (var b = bullets.length - 1; b >= 0; b--) {
          var bl = bullets[b];
          if (Math.abs(bl.x - o.x) < o.r && Math.abs(bl.y - o.y) < o.r) {
            bullets.splice(b, 1);
            o.n -= damage();
            if (o.n <= 0) {
              o.alive = false; runCoins += 2;
              burst(sx(o.x), o.y, '#ff6b6b');
              beep(500, 0.1, 'square');
              break;
            }
          }
        }
        if (!o.alive) continue;
        // máy bay đụng mây
        if (Math.abs(dx) < o.r + 34 && Math.abs(o.y - y) < o.r + 18) {
          if (player.v > o.n) {
            o.alive = false;
            player.v += o.n;
            player.bump = 1;
            popups.push({ text: '+' + o.n, x: PX + 60, y: y - 50, t: 1, color: '#e02424' });
            burst(sx(o.x), o.y, '#e02424');
            beep(300, 0.1, 'square'); setTimeout(function () { beep(600, 0.1, 'square'); }, 60);
          } else {
            lose(o.n, 'cloud');
            return;
          }
        }
      }
    }
  }

  function startBoss() {
    state = 'boss';
    var hp = nice(Math.max(maxPossible, player.v) * 2.5);
    boss = { hp: hp, max: hp, y: (TOP + BOT) / 2, t: 0, time: BOSS_TIME };
    bullets = [];
    popups.push({ text: 'TRÙM!', x: W / 2, y: 300, t: 1.5, color: '#ffe066' });
    beep(150, 0.4, 'sawtooth');
  }

  function updateBoss(dt) {
    boss.t += dt;
    boss.time -= dt;
    boss.y = (TOP + BOT) / 2 + Math.sin(boss.t * 1.3) * 170;
    for (var b = bullets.length - 1; b >= 0; b--) {
      var bl = bullets[b];
      var bx = sx(bl.x);
      if (bx > BOSS_X - 100 && Math.abs(bl.y - boss.y) < 110) {
        bullets.splice(b, 1);
        boss.hp -= damage();
        parts.push({ x: bx, y: bl.y, vx: -200, vy: -150, life: 0.3, color: '#ffe066' });
        if (boss.hp <= 0) {
          boss.hp = 0;
          burst(BOSS_X, boss.y, '#ff6b6b'); burst(BOSS_X, boss.y, '#ffe066');
          completeLevel();
          return;
        }
      }
    }
    if (boss.time <= 0) { boss.time = 0; lose(boss.hp, 'boss'); }
  }

  function lose(n, reason) {
    lostTo = n;
    lostReason = reason;
    state = 'over';
    burst(PX, player.y, '#2f55ff');
    sadJingle();
  }

  function completeLevel() {
    earned = Math.max(1, Math.round(player.v / 4) + runCoins * 3 + Math.ceil(boss.time) * 10);
    save.coins += earned;
    save.level++;
    writeSave();
    state = 'complete';
    if (save.music) cheer();
    else {
      [523, 659, 784, 1047].forEach(function (f, i) {
        setTimeout(function () { beep(f, 0.15, 'triangle'); }, i * 110);
      });
    }
  }

  function burst(x, y, color) {
    for (var i = 0; i < 26; i++) {
      parts.push({
        x: x, y: y, vx: (Math.random() - 0.5) * 700, vy: (Math.random() - 0.7) * 600,
        life: 0.5 + Math.random() * 0.5, color: color
      });
    }
  }

  function updateFx(dt) {
    if (!popups) return;
    for (var i = popups.length - 1; i >= 0; i--) {
      popups[i].t -= dt;
      popups[i].y -= dt * 60;
      if (popups[i].t <= 0) popups.splice(i, 1);
    }
    for (var j = parts.length - 1; j >= 0; j--) {
      var p = parts[j];
      p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
      if (p.life <= 0) parts.splice(j, 1);
    }
  }

  // ---------- Vẽ ----------
  function text(t, x, y, size, color, align) {
    ctx.font = 'bold ' + size + 'px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(4, size / 7);
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.strokeText(t, x, y);
    ctx.fillStyle = color || '#fff';
    ctx.fillText(t, x, y);
  }
  function drawNumber(t, x, y, size, front, side, depth) {
    if (size < 4) return;
    ctx.font = '900 ' + Math.round(size) + 'px "Arial Black", "Segoe UI Black", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var layers = Math.max(1, Math.min(5, Math.round(size / 14)));
    var off = (depth || 3) * size / 100;
    ctx.fillStyle = side;
    for (var i = layers; i >= 1; i--) ctx.fillText(t, x + i * off * 0.4, y + i * off);
    ctx.lineWidth = Math.max(2, size / 12);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.strokeText(t, x, y);
    ctx.fillStyle = front;
    ctx.fillText(t, x, y);
  }
  function roundRect(x, y, w, h, r, fill, stroke) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.lineWidth = 5; ctx.strokeStyle = stroke; ctx.stroke(); }
  }
  function coinIcon(x, y, r) {
    ctx.fillStyle = '#ffcf33';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#c98a00'; ctx.lineWidth = 3; ctx.stroke();
  }
  function fmt(n) {
    if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
    if (n >= 1e4) return (n / 1e3).toFixed(1) + 'K';
    return String(n);
  }
  function panel(x, y, w, h, color) {
    roundRect(x, y, w, h, 24, color || 'rgba(10,30,70,0.82)', 'rgba(255,255,255,0.7)');
  }
  function button(r, title, sub, focused, enabled) {
    roundRect(r.x, r.y, r.w, r.h, 18, enabled ? (focused ? '#ffd23f' : '#2f6fd6') : '#7a8794',
      focused ? '#ffffff' : 'rgba(255,255,255,0.4)');
    if (sub) {
      text(title, r.x + r.w / 2, r.y + r.h * 0.36, 30, focused ? '#1b2a55' : '#ffffff');
      text(sub, r.x + r.w / 2, r.y + r.h * 0.74, 24, focused ? '#1b2a55' : '#ffe066');
    } else {
      text(title, r.x + r.w / 2, r.y + r.h / 2, 28, focused ? '#1b2a55' : '#ffffff');
    }
  }

  function cloudShape(x, y, r, fill) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x - r * 0.55, y + r * 0.1, r * 0.6, 0, Math.PI * 2);
    ctx.arc(x, y - r * 0.25, r * 0.75, 0, Math.PI * 2);
    ctx.arc(x + r * 0.55, y + r * 0.1, r * 0.6, 0, Math.PI * 2);
    ctx.arc(x, y + r * 0.25, r * 0.6, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawBackground() {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#2aa7e0');
    g.addColorStop(0.7, '#8fdcf5');
    g.addColorStop(1, '#d8f6fb');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    var d = player ? player.dist : time * 100;
    // mây trắng xa (trôi chậm)
    for (var i = 0; i < 7; i++) {
      var cx = ((i * 330 - d * 0.25) % (W + 400) + W + 400) % (W + 400) - 200;
      cloudShape(cx, 130 + (i * 97) % 380, 40 + (i % 3) * 14, 'rgba(255,255,255,0.75)');
    }
    // đồi xa
    ctx.fillStyle = '#7cc96b';
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (var x = 0; x <= W; x += 40) {
      var wx = x + d * 0.4;
      ctx.lineTo(x, H - 50 - Math.sin(wx / 210) * 22 - Math.sin(wx / 87) * 10);
    }
    ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#56a84a';
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (var x2 = 0; x2 <= W; x2 += 40) {
      var wx2 = x2 + d * 0.7;
      ctx.lineTo(x2, H - 18 - Math.sin(wx2 / 150) * 12);
    }
    ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  }

  function drawGate(o) {
    var x = sx(o.x);
    if (x < -80 || x > W + 80) return;
    for (var b = 0; b < 3; b++) {
      var op = o.ops[b];
      var y0 = TOP + b * BAND_H;
      var good = opGood(op);
      ctx.fillStyle = o.used ? 'rgba(200,200,200,0.25)' : good ? 'rgba(60,200,80,0.45)' : 'rgba(230,50,50,0.45)';
      ctx.fillRect(x - 40, y0 + 4, 80, BAND_H - 8);
      ctx.strokeStyle = good ? '#1f8f2a' : '#a01818';
      ctx.lineWidth = 4;
      ctx.strokeRect(x - 40, y0 + 4, 80, BAND_H - 8);
      if (!o.used) drawNumber(opText(op), x, y0 + BAND_H / 2, op.n >= 100 ? 30 : 40, '#ffffff', good ? '#1f6f22' : '#7a1010', 2);
    }
  }

  function drawPlane() {
    var y = player.y, x = PX;
    var s = 1 + player.bump * 0.15;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.max(-0.35, Math.min(0.35, player.tilt)));
    ctx.scale(s, s);
    // thân
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(0, 0, 62, 20, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ff8a1f';
    ctx.fillRect(-62, -4, 110, 8);
    // đuôi
    ctx.fillStyle = '#2f55ff';
    ctx.beginPath(); ctx.moveTo(-50, -6); ctx.lineTo(-72, -38); ctx.lineTo(-58, -38); ctx.lineTo(-34, -8); ctx.fill();
    // cánh
    ctx.beginPath(); ctx.moveTo(-10, 4); ctx.lineTo(-34, 40); ctx.lineTo(-18, 40); ctx.lineTo(18, 6); ctx.fill();
    // buồng lái
    ctx.fillStyle = '#7fd3ff';
    ctx.beginPath(); ctx.ellipse(28, -10, 16, 9, 0, 0, Math.PI * 2); ctx.fill();
    // cánh quạt (xoay)
    ctx.fillStyle = 'rgba(60,60,60,0.6)';
    var p = Math.abs(Math.sin(time * 40)) * 26 + 4;
    ctx.fillRect(60, -p, 6, p * 2);
    ctx.restore();
    // con số trên đầu máy bay
    drawNumber(fmt(player.v), x, y - 52, 46, '#2f55ff', '#1a2d99', 3);
  }

  function drawBoss() {
    if (!boss) return;
    var r = 110;
    var shake = Math.sin(time * 30) * 2;
    cloudShape(BOSS_X + shake, boss.y, r, '#7a1020');
    cloudShape(BOSS_X + shake, boss.y - 6, r * 0.9, '#c0203a');
    // mắt giận
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(BOSS_X - 34, boss.y - 30, 13, 0, Math.PI * 2); ctx.arc(BOSS_X + 34, boss.y - 30, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.arc(BOSS_X - 38, boss.y - 28, 6, 0, Math.PI * 2); ctx.arc(BOSS_X + 30, boss.y - 28, 6, 0, Math.PI * 2); ctx.fill();
    drawNumber(fmt(boss.hp), BOSS_X, boss.y + 30, 54, '#ffffff', '#5a0a14', 3);
    // thanh máu + đồng hồ
    roundRect(W / 2 - 220, 135, 440, 20, 10, 'rgba(0,0,0,0.35)');
    if (boss.hp > 0) roundRect(W / 2 - 220, 135, 440 * boss.hp / boss.max, 20, 10, '#ff4d4d');
    text('Bắn hạ TRÙM! Còn ' + Math.ceil(boss.time) + ' giây', W / 2, 178, 30, boss.time < 5 ? '#ff6b6b' : '#ffffff');
  }

  function drawWorld() {
    drawBackground();
    if (!player) return;
    objs.forEach(function (o) {
      if (o.type === 'gate') { drawGate(o); return; }
      if (!o.alive) return;
      var x = sx(o.x);
      if (x < -100 || x > W + 100) return;
      if (o.type === 'coin') {
        var w = Math.abs(Math.cos(time * 5 + o.x)) * 16 + 3;
        ctx.fillStyle = '#ffcf33';
        ctx.beginPath(); ctx.ellipse(x, o.y, w, 18, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#c98a00'; ctx.lineWidth = 3; ctx.stroke();
      } else {
        var danger = o.n >= player.v;
        cloudShape(x, o.y, o.r, danger ? '#d92b3a' : '#ff9aa2');
        drawNumber(fmt(o.n), x, o.y + 4, 36, '#ffffff', danger ? '#6a0a12' : '#a0404a', 2);
      }
    });
    drawBoss();
    // đạn
    ctx.fillStyle = '#ffe066';
    bullets.forEach(function (b) {
      var x = sx(b.x);
      ctx.fillRect(x - 10, b.y - 3, 20, 6);
    });
    if (state !== 'over') drawPlane();
    popups.forEach(function (u) {
      ctx.globalAlpha = Math.max(0, Math.min(1, u.t * 2));
      drawNumber(u.text, u.x, u.y, 44, u.color, '#ffffff', 1);
      ctx.globalAlpha = 1;
    });
    parts.forEach(function (q) {
      ctx.globalAlpha = Math.max(0, q.life * 1.5);
      ctx.fillStyle = q.color;
      ctx.fillRect(q.x - 6, q.y - 6, 12, 12);
    });
    ctx.globalAlpha = 1;
  }

  function drawHud() {
    text('Màn ' + save.level, 30, 40, 34, '#fff', 'left');
    roundRect(W - 230, 16, 210, 50, 25, 'rgba(0,40,80,0.45)');
    coinIcon(W - 200, 41, 15);
    text(fmt(save.coins + (inFlight() || state === 'pause' ? runCoins : 0)), W - 40, 42, 30, '#ffe066', 'right');
    if (state === 'play' || (state === 'pause' && pausedFrom === 'play')) {
      var pr = Math.min(1, player.dist / levelLen);
      roundRect(440, 26, 400, 22, 11, 'rgba(255,255,255,0.5)');
      if (pr > 0.03) roundRect(440, 26, 400 * pr, 22, 11, '#3b63ff');
    }
    if (inFlight()) {
      var hp = inRect(BTN_PAUSE, pointer.x, pointer.y);
      roundRect(BTN_PAUSE.x, BTN_PAUSE.y, BTN_PAUSE.w, BTN_PAUSE.h, 14,
        hp ? '#ffd23f' : 'rgba(0,40,80,0.55)', 'rgba(255,255,255,0.8)');
      ctx.fillStyle = hp ? '#1b2a55' : '#ffffff';
      ctx.fillRect(BTN_PAUSE.x + 20, BTN_PAUSE.y + 16, 9, 32);
      ctx.fillRect(BTN_PAUSE.x + 35, BTN_PAUSE.y + 16, 9, 32);
    }
    var hm = inRect(BTN_MUSIC, pointer.x, pointer.y);
    var bx = BTN_MUSIC.x, by = BTN_MUSIC.y;
    roundRect(bx, by, BTN_MUSIC.w, BTN_MUSIC.h, 14, hm ? '#ffd23f' : 'rgba(0,40,80,0.55)', 'rgba(255,255,255,0.8)');
    var ic = hm ? '#1b2a55' : '#ffffff';
    ctx.fillStyle = ic;
    ctx.beginPath();
    ctx.moveTo(bx + 14, by + 25); ctx.lineTo(bx + 23, by + 25); ctx.lineTo(bx + 35, by + 14);
    ctx.lineTo(bx + 35, by + 50); ctx.lineTo(bx + 23, by + 39); ctx.lineTo(bx + 14, by + 39);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = save.music ? ic : '#ff4d4d';
    ctx.lineWidth = 4;
    ctx.beginPath();
    if (save.music) {
      ctx.arc(bx + 38, by + 32, 8, -0.9, 0.9);
      ctx.moveTo(bx + 44, by + 18); ctx.arc(bx + 38, by + 32, 15, -1.0, 1.0);
    } else {
      ctx.moveTo(bx + 40, by + 22); ctx.lineTo(bx + 54, by + 42);
      ctx.moveTo(bx + 54, by + 22); ctx.lineTo(bx + 40, by + 42);
    }
    ctx.stroke();
  }

  function drawMenu() {
    roundRect(W / 2 - 220, 140, 440, 495, 26, 'rgba(10,30,70,0.35)');
    text('MÁY BAY SỐ', W / 2, 178, 60, '#ffffff');
    text('Bay qua cổng có lợi • Bắn mây đỏ • Hạ trùm', W / 2, 228, 24, '#ffffff');
    button(MENU_BTNS[1], '▶ CHƠI', 'Bấm OK', menuIndex === 1, true);
    button(MENU_BTNS[0], 'Số khởi đầu +5', costStart() + ' xu', menuIndex === 0, save.coins >= costStart());
    button(MENU_BTNS[2], 'Đạn mạnh +20%', costDmg() + ' xu', menuIndex === 2, save.coins >= costDmg());
    button(MENU_BTNS[3], 'Danh sách game', '', menuIndex === 3, true);
    text('Dùng nút LÊN / XUỐNG dời con trỏ tới nút, rồi bấm OK', W / 2, 680, 26, '#ffffff');
  }

  function draw() {
    drawWorld();
    drawHud();
    if (state === 'menu') drawMenu();
    else if (state === 'play' && player.dist < 1500) {
      text('Dời con trỏ LÊN / XUỐNG để bay', W / 2, 600, 36, '#ffffff');
      text('Bấm OK để bắn loạt đạn', W / 2, 650, 32, '#ffffff');
    } else if (state === 'pause') {
      panel(400, 170, 480, 380);
      text('TẠM DỪNG', W / 2, 240, 60, '#ffe066');
      PAUSE_ITEMS.forEach(function (it, i) {
        var r = pauseRect(i);
        if (i === pauseIndex) roundRect(r.x, r.y, r.w, r.h, 14, 'rgba(255,224,102,0.3)');
        text(it, W / 2, 335 + i * 70, 40, i === pauseIndex ? '#ffe066' : '#fff');
      });
    } else if (state === 'complete') {
      panel(340, 150, 600, 420, 'rgba(30,110,30,0.88)');
      text('HẠ TRÙM THÀNH CÔNG!', W / 2, 215, 48, '#ffe066');
      drawNumber('+' + fmt(earned), W / 2, 330, 110, '#ffffff', '#3d7a10', 3);
      text('xu', W / 2, 410, 34, '#ffe066');
      text('Số cuối: ' + fmt(player.v) + '  •  Nhặt ' + runCoins + ' xu  •  Còn ' + Math.ceil(boss.time) + ' giây', W / 2, 465, 24, '#ffffff');
      text('Bấm OK để tiếp tục', W / 2, 530, 34, '#ffffff');
    } else if (state === 'over') {
      panel(340, 170, 600, 380, 'rgba(90,10,20,0.85)');
      text('THUA RỒI!', W / 2, 240, 70, '#ff6b6b');
      if (lostReason === 'boss') {
        text('Hết giờ, trùm còn ' + fmt(lostTo), W / 2, 335, 36, '#ffffff');
        text('Ăn thêm số để đạn mạnh hơn!', W / 2, 400, 28, '#ffe066');
      } else {
        text('Số của bạn: ' + fmt(player.v) + '  <  ' + fmt(lostTo), W / 2, 335, 36, '#ffffff');
        text('Né mây đỏ lớn, hoặc bắn cho nó nhỏ lại!', W / 2, 400, 28, '#ffe066');
      }
      text('Bấm OK để chơi lại', W / 2, 480, 36, '#cfe8ff');
    }
  }

  // ---------- Vòng lặp ----------
  resetRun();
  // dùng khi chạy thử: index.html?thu=1 vào chơi ngay, &d=... nhảy tới quãng đường
  if (location.search.indexOf('thu=1') >= 0) {
    state = 'play';
    var md = /d=(\d+)/.exec(location.search);
    if (md) player.dist = player.pdist = Math.min(levelLen, parseInt(md[1], 10));
  }
  var last = performance.now();
  function loop(now) {
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    draw();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
