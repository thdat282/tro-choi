/*
 * ĐỐ VUI CẢ NHÀ - trò đố vui cho TV Samsung (trình duyệt Internet), chơi bằng remote
 *  Remote hư nút TRÁI nên chỉ dùng LÊN / XUỐNG / OK:
 *  - Dời con trỏ LÊN / XUỐNG tới đáp án (4 đáp án xếp dọc giữa màn hình), bấm OK để trả lời
 *  - Phím ↑ ↓ + OK cũng chọn được; phím số 1-4 trả lời nhanh (nếu remote có)
 *  - Back hoặc nút ⏸ giữa phía trên: tạm dừng
 *  Chơi 1 người (10 câu) hoặc 2-4 người chuyền remote (mỗi người 5 câu).
 *  Câu kiến thức nằm trong cau_hoi.js, câu toán do máy tự tạo.
 */
(function () {
  'use strict';

  var W = 1280, H = 720;
  var Q_TIME = 15;
  var LIST_PAGE = '../';
  var PCOLORS = ['#2f55ff', '#e0392b', '#1f9f2a', '#ff8a1f'];
  var BANK = (typeof CAU_HOI !== 'undefined') ? CAU_HOI : [];

  var KEY = {
    ENTER: 13, SPACE: 32, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40,
    ESC: 27, BACKSPACE: 8, BACK_TV: 10009, EXIT_TV: 10182
  };

  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');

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

  // ---------- Lưu ----------
  var save = loadSave();
  function loadSave() {
    var d = { best: 0, music: 1 };
    try {
      var s = JSON.parse(localStorage.getItem('dovui_save') || '{}');
      for (var k in d) if (typeof s[k] === 'number') d[k] = s[k];
    } catch (e) { /* bỏ qua */ }
    return d;
  }
  function writeSave() {
    try { localStorage.setItem('dovui_save', JSON.stringify(save)); } catch (e) { /* bỏ qua */ }
  }

  // ---------- Trạng thái ----------
  var state = 'menu';     // menu | turn | question | reveal | result | pause
  var pausedFrom = 'question';
  var players = [], qNum = 0, totalQ = 10, cur = null, sel = -1, timeLeft = Q_TIME;
  var reveal = null, used = {}, newRecord = false, lastTick = 0;
  var menuIndex = 0, pauseIndex = 0;
  var PAUSE_ITEMS = ['Tiếp tục', 'Chơi lại', 'Về menu'];
  var popups = [], parts = [];
  var time = 0;
  var pointer = { x: W / 2, y: H / 2 };

  var BTN_PAUSE = { x: W / 2 - 74, y: 40, w: 64, h: 64 };
  var BTN_MUSIC = { x: W / 2 + 10, y: 40, w: 64, h: 64 };
  var MENU_BTNS = [
    { x: W / 2 - 190, y: 250, w: 380, h: 96, n: 1 },
    { x: W / 2 - 190, y: 360, w: 380, h: 62, n: 2 },
    { x: W / 2 - 190, y: 434, w: 380, h: 62, n: 3 },
    { x: W / 2 - 190, y: 508, w: 380, h: 62, n: 4 },
    { x: W / 2 - 190, y: 584, w: 380, h: 56, n: 0 }   // về danh sách game
  ];
  function ansRect(i) { return { x: W / 2 - 340, y: 340 + i * 88, w: 680, h: 76 }; }
  function pauseRect(i) { return { x: 480, y: 305 + i * 70, w: 320, h: 60 }; }
  function inRect(r, x, y) { return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; }

  // ---------- Tạo câu hỏi ----------
  function ri(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function numChoices(ans) {
    var out = [ans];
    var ds = shuffle([1, -1, 2, -2, 3, -3, 10, -10, 5, -5]);
    for (var i = 0; i < ds.length && out.length < 4; i++) {
      var v = ans + ds[i];
      if (v >= 0 && out.indexOf(v) < 0) out.push(v);
    }
    while (out.length < 4) out.push(ans + out.length * 7);   // dự phòng
    return out;
  }
  function makeMath(diff) {
    var a, b, c, text, ans, kind = ri(0, 1);
    if (diff <= 1) { a = ri(1, 9); b = ri(1, 9); text = a + ' + ' + b; ans = a + b; }
    else if (diff === 2) {
      if (kind) { a = ri(10, 20); b = ri(1, 9); text = a + ' − ' + b; ans = a - b; }
      else { a = ri(5, 20); b = ri(5, 20); text = a + ' + ' + b; ans = a + b; }
    } else if (diff === 3) {
      if (kind) { a = ri(2, 9); b = ri(2, 9); text = a + ' × ' + b; ans = a * b; }
      else {
        // số nào lớn nhất
        var base = ri(10, 90), nums = shuffle([base, base + ri(1, 9), base - ri(1, 9), base + 10 + ri(0, 5)]);
        var mx = Math.max.apply(null, nums);
        return pack('Số nào LỚN NHẤT?', nums.map(String), String(mx));
      }
    } else if (diff === 4) {
      if (kind) { a = ri(11, 49); b = ri(11, 49); text = a + ' + ' + b; ans = a + b; }
      else { a = ri(30, 99); b = ri(11, 29); text = a + ' − ' + b; ans = a - b; }
    } else {
      if (kind) { b = ri(2, 9); c = ri(2, 9); a = b * c; text = a + ' ÷ ' + b; ans = c; }
      else { a = ri(2, 9); b = ri(2, 9); c = ri(1, 9); text = a + ' × ' + b + ' + ' + c; ans = a * b + c; }
    }
    return pack('Tính nhẩm:  ' + text + ' = ?', numChoices(ans).map(String), String(ans));
  }
  function pack(text, answers, correct) {
    var a = shuffle(answers.slice());
    return { text: text, answers: a, correct: a.indexOf(correct), math: true };
  }
  function makeKnowledge() {
    var free = [];
    for (var i = 0; i < BANK.length; i++) if (!used[i]) free.push(i);
    if (!free.length) { used = {}; for (var k = 0; k < BANK.length; k++) free.push(k); }
    var idx = free[Math.floor(Math.random() * free.length)];
    used[idx] = true;
    var row = BANK[idx];
    var a = shuffle(row.slice(1, 5));
    return { text: row[0], answers: a, correct: a.indexOf(row[1]), bank: idx };
  }
  function turnPlayer() { return qNum % players.length; }
  function makeQuestion() {
    var n = players.length;
    var k = Math.floor(qNum / n);                      // câu thứ mấy của người này
    var diff = Math.min(5, 1 + Math.floor(k * (n === 1 ? 0.5 : 0.8)));
    if (!BANK.length || Math.random() < 0.4) return makeMath(diff);
    return makeKnowledge();
  }

  // ---------- Luồng chơi ----------
  function resetRun() {
    players = []; qNum = 0; cur = null; reveal = null; sel = -1; used = {};
  }
  function startGame(n) {
    resetRun();
    for (var i = 0; i < n; i++) players.push({ score: 0, streak: 0, right: 0 });
    totalQ = n === 1 ? 10 : n * 5;
    newRecord = false;
    if (n > 1) state = 'turn'; else nextQuestion();
    beep(880, 0.1, 'triangle');
  }
  function nextQuestion() {
    cur = makeQuestion();
    sel = -1;
    timeLeft = Q_TIME;
    lastTick = Q_TIME;
    state = 'question';
  }
  function answer(i) {
    if (state !== 'question') return;
    var p = players[turnPlayer()];
    var ok = i === cur.correct;
    var gain = 0;
    if (ok) {
      p.streak++; p.right++;
      gain = 100 + Math.round(timeLeft * 10) + Math.min(200, (p.streak - 1) * 50);
      p.score += gain;
      beep(880, 0.1, 'triangle'); setTimeout(function () { beep(1320, 0.18, 'triangle'); }, 100);
      burst(W / 2, ansRect(i).y + 38, '#ffe066');
    } else {
      p.streak = 0;
      beep(200, 0.3, 'sawtooth');
    }
    reveal = { pick: i, ok: ok, gain: gain, t: 0 };
    state = 'reveal';
  }
  function afterReveal() {
    qNum++;
    if (qNum >= totalQ) finish();
    else if (players.length > 1) state = 'turn';
    else nextQuestion();
  }
  function finish() {
    state = 'result';
    if (players.length === 1 && players[0].score > save.best) {
      save.best = players[0].score; newRecord = true; writeSave();
    }
    if (save.music) cheer();
    for (var i = 0; i < 6; i++) burst(200 + i * 176, 120, PCOLORS[i % 4]);
  }
  function backToMenu() { resetRun(); state = 'menu'; menuIndex = 0; }
  function goList() { try { window.location.href = LIST_PAGE; } catch (e) { /* bỏ qua */ } }
  function pauseGame() { pausedFrom = state; state = 'pause'; pauseIndex = 0; }
  function pauseAction() {
    if (pauseIndex === 0) state = pausedFrom;
    else if (pauseIndex === 1) startGame(players.length || 1);
    else backToMenu();
  }
  function menuAction() {
    var b = MENU_BTNS[menuIndex];
    if (!b.n) goList(); else startGame(b.n);
  }
  function inGame() { return state === 'turn' || state === 'question' || state === 'reveal'; }

  // ---------- Âm thanh ----------
  var audio = null, noiseBuf = null;
  var bgm = null, bgmFailed = false, bgmUnlocked = false;
  var BGM_VOL = { menu: 0.5, play: 0.3, pause: 0.15, off: 0 };
  function musicMode() {
    if (state === 'pause') return 'pause';
    if (inGame()) return 'play';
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
    if (!save.music || document.hidden) { bgmPause(); return; }
    bgmPlay();
    var v = bgm.volume + (BGM_VOL[musicMode()] - bgm.volume) * Math.min(1, dt * 4);
    bgm.volume = Math.max(0, Math.min(1, v));
  }
  function ensureAudio() {
    ensureBgm();
    if (!bgmUnlocked && useBgm()) {
      bgmUnlocked = true;
      if (save.music) bgmPlay();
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
    if (!audio) return;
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
  function okNext() {
    // OK ở màn "tới lượt" / màn xem đáp án
    if (state === 'turn') nextQuestion();
    else if (state === 'reveal' && reveal.t > 0.7) afterReveal();
    else if (state === 'result') backToMenu();
  }

  document.addEventListener('keydown', function (e) {
    var k = e.keyCode;
    ensureAudio();
    if (k === KEY.EXIT_TV) { exitApp(); return; }
    if (k === 77) { toggleMusic(); return; }

    if (state === 'menu') {
      if (k === KEY.UP || k === KEY.LEFT) { menuIndex = Math.max(0, menuIndex - 1); beep(600, 0.04); }
      else if (k === KEY.DOWN || k === KEY.RIGHT) { menuIndex = Math.min(MENU_BTNS.length - 1, menuIndex + 1); beep(600, 0.04); }
      else if (isOk(k)) menuAction();
      else if (isBack(k)) goList();
    } else if (state === 'question') {
      if (k === KEY.UP) { sel = sel < 0 ? 0 : Math.max(0, sel - 1); beep(600, 0.03); }
      else if (k === KEY.DOWN) { sel = sel < 0 ? 0 : Math.min(3, sel + 1); beep(600, 0.03); }
      else if (k >= 49 && k <= 52) answer(k - 49);          // phím số 1-4
      else if (isOk(k)) { if (sel >= 0) answer(sel); }
      else if (isBack(k)) pauseGame();
    } else if (state === 'turn' || state === 'reveal') {
      if (isBack(k)) pauseGame();
      else if (isOk(k)) okNext();
    } else if (state === 'pause') {
      if (k === KEY.UP) pauseIndex = (pauseIndex + 2) % 3;
      else if (k === KEY.DOWN) pauseIndex = (pauseIndex + 1) % 3;
      else if (isBack(k)) state = pausedFrom;
      else if (isOk(k)) pauseAction();
    } else if (state === 'result') {
      if (isOk(k) || isBack(k)) backToMenu();
    }
    e.preventDefault();
  });

  function toCanvas(e) {
    var r = canvas.getBoundingClientRect();
    var src = e.changedTouches && e.changedTouches.length ? e.changedTouches[0] : e;
    return { x: (src.clientX - r.left) * W / r.width, y: (src.clientY - r.top) * H / r.height };
  }
  function onMove(e) {
    var p = toCanvas(e);
    pointer.x = p.x; pointer.y = p.y;
    if (state === 'menu') {
      for (var i = 0; i < MENU_BTNS.length; i++) if (inRect(MENU_BTNS[i], p.x, p.y)) menuIndex = i;
    } else if (state === 'question') {
      for (var j = 0; j < 4; j++) if (inRect(ansRect(j), p.x, p.y)) sel = j;
    } else if (state === 'pause') {
      for (var m = 0; m < 3; m++) if (inRect(pauseRect(m), p.x, p.y)) pauseIndex = m;
    }
  }
  function onClick(e) {
    var p = toCanvas(e);
    ensureAudio();
    pointer.x = p.x; pointer.y = p.y;
    if (inRect(BTN_MUSIC, p.x, p.y)) { toggleMusic(); return; }
    if (inGame() && inRect(BTN_PAUSE, p.x, p.y)) { pauseGame(); return; }
    if (state === 'menu') {
      for (var i = 0; i < MENU_BTNS.length; i++) {
        if (inRect(MENU_BTNS[i], p.x, p.y)) { menuIndex = i; menuAction(); return; }
      }
    } else if (state === 'question') {
      for (var j = 0; j < 4; j++) {
        if (inRect(ansRect(j), p.x, p.y)) { sel = j; answer(j); return; }
      }
    } else if (state === 'pause') {
      for (var m = 0; m < 3; m++) {
        if (inRect(pauseRect(m), p.x, p.y)) { pauseIndex = m; pauseAction(); return; }
      }
    } else {
      okNext();
    }
  }
  canvas.addEventListener('mousemove', onMove);
  canvas.addEventListener('click', onClick);
  canvas.addEventListener('touchmove', function (e) { onMove(e); e.preventDefault(); });
  canvas.addEventListener('touchend', function (e) { onMove(e); onClick(e); e.preventDefault(); });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (inGame()) pauseGame();
      if (audio) audio.suspend();
      bgmPause();
    } else if (audio) audio.resume();
  });

  // ---------- Cập nhật ----------
  function update(dt) {
    time += dt;
    updateBgm(dt);
    for (var i = popups.length - 1; i >= 0; i--) {
      popups[i].t -= dt; popups[i].y -= dt * 50;
      if (popups[i].t <= 0) popups.splice(i, 1);
    }
    for (var j = parts.length - 1; j >= 0; j--) {
      var q = parts[j];
      q.vy += 600 * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.life -= dt; q.rot += dt * 8;
      if (q.life <= 0 || q.y > H + 20) parts.splice(j, 1);
    }
    if (state === 'result' && Math.random() < dt * 6) {
      parts.push({ x: Math.random() * W, y: -10, vx: (Math.random() - 0.5) * 100, vy: 100, life: 4, rot: 0,
        color: PCOLORS[Math.floor(Math.random() * 4)] });
    }
    if (state === 'question') {
      timeLeft -= dt;
      if (timeLeft <= 5 && Math.ceil(timeLeft) < lastTick) { lastTick = Math.ceil(timeLeft); beep(1000, 0.04, 'square', 0.06); }
      if (timeLeft <= 0) { timeLeft = 0; answer(-1); }   // hết giờ
    } else if (state === 'reveal') {
      reveal.t += dt;
      if (reveal.t > 2.6) afterReveal();
    }
  }

  function burst(x, y, color) {
    for (var i = 0; i < 30; i++) {
      parts.push({ x: x, y: y, vx: (Math.random() - 0.5) * 800, vy: -Math.random() * 500, life: 0.6 + Math.random() * 0.6,
        rot: 0, color: color });
    }
  }

  // ---------- Vẽ ----------
  function font(size, w) { return (w || 'bold') + ' ' + size + 'px "Segoe UI", Arial, sans-serif'; }
  function text(t, x, y, size, color, align) {
    ctx.font = font(size);
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(4, size / 7);
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.strokeText(t, x, y);
    ctx.fillStyle = color || '#fff';
    ctx.fillText(t, x, y);
  }
  function plainText(t, x, y, size, color, align) {
    ctx.font = font(size);
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(t, x, y);
  }
  function measure(t, size) { ctx.font = font(size); var m = ctx.measureText(t); return m && m.width || t.length * size * 0.5; }
  function wrap(t, maxW, size) {
    var words = t.split(' '), lines = [], line = '';
    for (var i = 0; i < words.length; i++) {
      var test = line ? line + ' ' + words[i] : words[i];
      if (measure(test, size) > maxW && line) { lines.push(line); line = words[i]; } else line = test;
    }
    if (line) lines.push(line);
    return lines;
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
  function panel(x, y, w, h, color) { roundRect(x, y, w, h, 24, color || 'rgba(20,20,70,0.85)', 'rgba(255,255,255,0.7)'); }
  function button(r, title, sub, focused) {
    roundRect(r.x, r.y, r.w, r.h, 18, focused ? '#ffd23f' : '#2f6fd6', focused ? '#ffffff' : 'rgba(255,255,255,0.4)');
    if (sub) {
      text(title, r.x + r.w / 2, r.y + r.h * 0.38, 32, focused ? '#1b2a55' : '#ffffff');
      text(sub, r.x + r.w / 2, r.y + r.h * 0.75, 22, focused ? '#1b2a55' : '#ffe066');
    } else text(title, r.x + r.w / 2, r.y + r.h / 2, 28, focused ? '#1b2a55' : '#ffffff');
  }
  function pname(i) { return players.length === 1 ? 'Bạn' : 'Người ' + (i + 1); }

  function drawBackground() {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#5b3fd1');
    g.addColorStop(1, '#2f8fe8');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // dấu hỏi trôi nhẹ
    ctx.font = '900 90px "Arial Black", Arial, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    for (var i = 0; i < 9; i++) {
      var x = (i * 157 + time * 12) % (W + 100) - 50;
      var y = 80 + (i * 233) % 600 + Math.sin(time + i) * 12;
      ctx.fillText('?', x, y);
    }
  }

  function drawHud() {
    var hm = inRect(BTN_MUSIC, pointer.x, pointer.y);
    var bx = BTN_MUSIC.x, by = BTN_MUSIC.y;
    roundRect(bx, by, 64, 64, 14, hm ? '#ffd23f' : 'rgba(0,20,60,0.5)', 'rgba(255,255,255,0.8)');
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
    if (!inGame() && state !== 'pause') return;
    var hp = inRect(BTN_PAUSE, pointer.x, pointer.y) && state !== 'pause';
    roundRect(BTN_PAUSE.x, BTN_PAUSE.y, 64, 64, 14, hp ? '#ffd23f' : 'rgba(0,20,60,0.5)', 'rgba(255,255,255,0.8)');
    ctx.fillStyle = hp ? '#1b2a55' : '#ffffff';
    ctx.fillRect(BTN_PAUSE.x + 20, BTN_PAUSE.y + 16, 9, 32);
    ctx.fillRect(BTN_PAUSE.x + 35, BTN_PAUSE.y + 16, 9, 32);
    // điểm từng người (trái) + số câu (phải)
    for (var i = 0; i < players.length; i++) {
      var active = i === turnPlayer();
      roundRect(20, 20 + i * 50, 290, 42, 21, active ? PCOLORS[i] : 'rgba(0,20,60,0.45)', active ? '#ffffff' : null);
      text(pname(i) + ': ' + players[i].score, 40, 41 + i * 50, 24, '#ffffff', 'left');
    }
    text('Câu ' + Math.min(totalQ, qNum + 1) + ' / ' + totalQ, W - 30, 42, 30, '#ffffff', 'right');
  }

  function drawQuestion() {
    if (!cur) return;
    var pc = PCOLORS[turnPlayer()];
    roundRect(140, 130, 1000, 175, 22, '#ffffff', pc);
    var size = 40, lines = wrap(cur.text, 920, size);
    if (lines.length > 2) { size = 32; lines = wrap(cur.text, 920, size); }
    var lh = size * 1.25, y0 = 218 - (lines.length - 1) * lh / 2;
    lines.forEach(function (l, i) { plainText(l, W / 2, y0 + i * lh, size, '#1b2a55'); });
    // thanh thời gian
    var fr = Math.max(0, timeLeft / Q_TIME);
    roundRect(140, 314, 1000, 14, 7, 'rgba(255,255,255,0.3)');
    if (fr > 0.01) roundRect(140, 314, 1000 * fr, 14, 7, timeLeft <= 5 ? '#ff4d4d' : '#ffe066');
    if (state === 'question') text(Math.ceil(timeLeft) + '', 1180, 218, 48, timeLeft <= 5 ? '#ff6b6b' : '#ffffff');

    for (var i = 0; i < 4; i++) {
      var r = ansRect(i), fill = '#2f6fd6', fg = '#ffffff', stroke = 'rgba(255,255,255,0.4)';
      if (state === 'reveal' || (state === 'pause' && pausedFrom === 'reveal')) {
        if (i === cur.correct) { fill = '#2fbf2a'; stroke = '#ffffff'; }
        else if (reveal && i === reveal.pick) { fill = '#e02424'; stroke = '#ffffff'; }
        else fill = 'rgba(47,111,214,0.45)';
      } else if (i === sel) { fill = '#ffd23f'; fg = '#1b2a55'; stroke = '#ffffff'; }
      roundRect(r.x, r.y, r.w, r.h, 18, fill, stroke);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath(); ctx.arc(r.x + 42, r.y + r.h / 2, 24, 0, Math.PI * 2); ctx.fill();
      plainText('ABCD'[i], r.x + 42, r.y + r.h / 2 + 1, 28, '#1b2a55');
      var as = 34;
      while (as > 20 && measure(cur.answers[i], as) > r.w - 110) as -= 2;
      text(cur.answers[i], r.x + r.w / 2 + 30, r.y + r.h / 2, as, fg);
    }
    if (state === 'reveal') {
      var msg = reveal.ok ? 'ĐÚNG RỒI!  +' + reveal.gain : (reveal.pick < 0 ? 'HẾT GIỜ!' : 'SAI RỒI!');
      var col = reveal.ok ? 'rgba(30,150,40,0.95)' : 'rgba(200,30,30,0.95)';
      var sc = Math.min(1, reveal.t * 5);
      ctx.save(); ctx.translate(W / 2, 218); ctx.scale(sc, sc);
      roundRect(-300, -60, 600, 120, 26, col, '#ffffff');
      text(msg, 0, -8, 52, '#ffffff');
      if (!reveal.ok) text('Đáp án: ' + 'ABCD'[cur.correct] + '. ' + cur.answers[cur.correct], 0, 38, 24, '#ffe066');
      else if (players[turnPlayer()].streak > 1) text('Đúng liên tiếp ' + players[turnPlayer()].streak + ' câu!', 0, 38, 24, '#ffe066');
      ctx.restore();
    }
  }

  function drawTurn() {
    var i = turnPlayer();
    panel(290, 170, 700, 400, PCOLORS[i]);
    text('LƯỢT CỦA', W / 2, 240, 40, '#ffffff');
    text(pname(i).toUpperCase(), W / 2, 310, 84, '#ffe066');
    text('Chuyền remote cho ' + pname(i) + ' nhé!', W / 2, 400, 32, '#ffffff');
    text('Bấm OK khi sẵn sàng', W / 2, 490, 36, '#ffffff');
  }

  function drawMenu() {
    roundRect(W / 2 - 220, 110, 440, 545, 26, 'rgba(10,10,50,0.35)');
    text('ĐỐ VUI CẢ NHÀ', W / 2, 160, 58, '#ffffff');
    text(save.best ? 'Kỷ lục 1 người: ' + save.best + ' điểm' : 'Trả lời đúng và nhanh để được nhiều điểm', W / 2, 212, 22, '#ffe066');
    button(MENU_BTNS[0], '▶ 1 NGƯỜI CHƠI', '10 câu • Bấm OK', menuIndex === 0);
    button(MENU_BTNS[1], '2 NGƯỜI (chuyền remote)', '', menuIndex === 1);
    button(MENU_BTNS[2], '3 NGƯỜI', '', menuIndex === 2);
    button(MENU_BTNS[3], '4 NGƯỜI', '', menuIndex === 3);
    button(MENU_BTNS[4], 'Danh sách game', '', menuIndex === 4);
    text('Dùng nút LÊN / XUỐNG dời con trỏ tới nút, rồi bấm OK', W / 2, 690, 26, '#ffffff');
  }

  function drawResult() {
    panel(290, 110, 700, 520, 'rgba(20,20,70,0.9)');
    var order = players.map(function (p, i) { return i; }).sort(function (a, b) { return players[b].score - players[a].score; });
    if (players.length === 1) {
      var p = players[0];
      text('HOÀN THÀNH!', W / 2, 180, 58, '#ffe066');
      text(p.score + ' điểm', W / 2, 280, 80, '#ffffff');
      text('Đúng ' + p.right + ' / ' + totalQ + ' câu', W / 2, 370, 36, '#ffffff');
      text(newRecord ? 'KỶ LỤC MỚI!' : 'Kỷ lục: ' + save.best + ' điểm', W / 2, 440, 40, newRecord ? '#ffe066' : '#cfe8ff');
    } else {
      var top = players[order[0]].score;
      var winners = order.filter(function (i) { return players[i].score === top; });
      text(winners.length > 1 ? 'HÒA NHAU!' : pname(winners[0]).toUpperCase() + ' THẮNG!', W / 2, 180, 56, '#ffe066');
      order.forEach(function (pi, k) {
        var y = 265 + k * 75;
        roundRect(360, y - 30, 560, 60, 16, PCOLORS[pi], k === 0 ? '#ffe066' : null);
        text((k + 1) + '.  ' + pname(pi), 390, y, 34, '#ffffff', 'left');
        text(players[pi].score + ' điểm (' + players[pi].right + '/' + (totalQ / players.length) + ')', 890, y, 28, '#ffffff', 'right');
      });
    }
    text('Bấm OK để về menu', W / 2, 590, 32, '#cfe8ff');
  }

  function draw() {
    drawBackground();
    var s = state === 'pause' ? pausedFrom : state;
    if (s === 'menu') drawMenu();
    else if (s === 'turn') drawTurn();
    else if (s === 'question' || s === 'reveal') drawQuestion();
    else if (s === 'result') drawResult();
    drawHud();
    if (state === 'pause') {
      panel(400, 170, 480, 380);
      text('TẠM DỪNG', W / 2, 240, 60, '#ffe066');
      PAUSE_ITEMS.forEach(function (it, i) {
        var r = pauseRect(i);
        if (i === pauseIndex) roundRect(r.x, r.y, r.w, r.h, 14, 'rgba(255,224,102,0.3)');
        text(it, W / 2, 335 + i * 70, 40, i === pauseIndex ? '#ffe066' : '#fff');
      });
    }
    parts.forEach(function (q) {
      ctx.globalAlpha = Math.max(0, Math.min(1, q.life * 1.5));
      ctx.fillStyle = q.color;
      ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.rot); ctx.fillRect(-7, -4, 14, 8); ctx.restore();
    });
    ctx.globalAlpha = 1;
  }

  // ---------- Vòng lặp ----------
  resetRun();
  // dùng khi chạy thử: ?thu=1 vào câu hỏi ngay, ?thu=2 chơi 2 người, ?thu=kq xem bảng điểm
  if (location.search.indexOf('thu=1') >= 0) startGame(1);
  else if (location.search.indexOf('thu=2') >= 0) startGame(2);
  else if (location.search.indexOf('thu=kq') >= 0) {
    startGame(3);
    players[0].score = 1250; players[0].right = 4; players[1].score = 1630; players[1].right = 5; players[2].score = 880; players[2].right = 3;
    finish();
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
