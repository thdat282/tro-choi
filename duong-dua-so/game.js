/*
 * ĐƯỜNG ĐUA SỐ - game chạy ăn số, chơi bằng remote TV Samsung (hoặc bàn phím)
 *  Remote bị hư nút TRÁI nên dùng LÊN / XUỐNG:
 *  - Trình duyệt TV (con trỏ): con trỏ ở nửa trên = rẽ trái, nửa dưới = rẽ phải; OK = nhấp
 *  - Phím: ↑ rẽ trái, ↓ rẽ phải (← → vẫn dùng được trên máy tính); OK / Enter: chọn
 *  - Back / Esc: tạm dừng
 *  Mọi nút bấm đều nằm ở cột giữa màn hình để chỉ cần lên/xuống là tới.
 * Luật: ăn số XANH để cộng điểm. Đụng số ĐỎ: nếu số của bạn lớn hơn thì nuốt luôn,
 * nhỏ hơn thì thua. Hộp XANH LÁ là bệ nhảy. Về đích bay vào vùng nhân thưởng.
 */
(function () {
  'use strict';

  var W = 1280, H = 720;
  var F = 600;            // tiêu cự phối cảnh
  var HOR = 150;          // đường chân trời
  var RW = 2.6;           // nửa bề rộng đường
  var LANES = [-1.7, 0, 1.7];
  var ZONE = 5;           // chiều dài mỗi vùng nhân thưởng
  var MULTS = [1, 1.2, 1.4, 1.6, 1.8, 2, 2.5, 3, 4, 5];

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
    var d = { level: 1, coins: 0, upStart: 0, upIncome: 0, music: 1 };
    try {
      var s = JSON.parse(localStorage.getItem('duongduaso_save') || '{}');
      for (var k in d) if (typeof s[k] === 'number') d[k] = s[k];
    } catch (e) { /* bỏ qua */ }
    return d;
  }
  function writeSave() {
    try { localStorage.setItem('duongduaso_save', JSON.stringify(save)); } catch (e) { /* bỏ qua */ }
  }
  function startValue() { return 10 + save.upStart * 5; }
  function incomeMult() { return 1 + save.upIncome * 0.1; }
  function costStart() { return 60 * (save.upStart + 1); }
  function costIncome() { return 100 * (save.upIncome + 1); }

  // ---------- Trạng thái ----------
  var state = 'menu';     // menu | play | pause | finish | complete | over
  var player, objs, popups, parts, levelLen, maxPossible, cam;
  var menuIndex = 1;      // 0: nâng số, 1: chơi, 2: nâng thu nhập
  var pauseIndex = 0;
  var PAUSE_ITEMS = ['Tiếp tục', 'Chơi lại', 'Về menu'];
  var finishBand = 0, finishTarget = 0, finishTimer = 0, earned = 0, lostTo = 0;
  var held = { left: 0, right: 0, up: 0, down: 0 };
  var time = 0;
  // con trỏ chuột (trình duyệt TV Samsung: mũi tên dời con trỏ, OK = nhấp)
  var pointer = { x: W / 2, y: H / 2, steer: false };
  // các nút đều ở cột giữa (remote hư nút trái, con trỏ không quay lại bên trái được)
  var BTN_PAUSE = { x: W / 2 - 74, y: 60, w: 64, h: 64 };
  var BTN_MUSIC = { x: W / 2 + 10, y: 60, w: 64, h: 64 };
  // MENU_BTNS[menuIndex]: 0 = Số khởi đầu, 1 = CHƠI, 2 = Thu nhập, 3 = Game khác
  var MENU_BTNS = [
    { x: W / 2 - 190, y: 380, w: 380, h: 76 },
    { x: W / 2 - 190, y: 262, w: 380, h: 104 },
    { x: W / 2 - 190, y: 470, w: 380, h: 76 },
    { x: W / 2 - 190, y: 560, w: 380, h: 60 }
  ];
  var MENU_ORDER = [1, 0, 2, 3];   // thứ tự từ trên xuống: CHƠI, Số khởi đầu, Thu nhập, Game khác
  var OTHER_GAME = '../';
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

  function buildLevel() {
    var lv = save.level;
    var rnd = rng32(lv * 9973 + 7);
    var step = Math.max(1, Math.floor(lv / 3));
    // chặng dài: màn 1 ~480 (khoảng 35 giây), dài dần, tối đa 1400
    levelLen = Math.min(1400, 450 + lv * 30);
    objs = [];
    var pot = startValue();
    var z = 18;
    var lastRest = 0;

    function pick() { return Math.floor(rnd() * 3); }
    function others(l) { return [0, 1, 2].filter(function (i) { return i !== l; }); }

    while (z < levelLen - 12) {
      var r = rnd();
      if (z - lastRest > 120) {
        // đoạn nghỉ: 2 chuỗi số xanh ở 2 làn, không có số đỏ
        var restLanes = [0, 1, 2].sort(function () { return rnd() - 0.5; }).slice(0, 2);
        var rk = 6, best = 0;
        restLanes.forEach(function (l) {
          var sum = 0;
          for (var j = 0; j < rk; j++) {
            var rv2 = (j + 1) * step;
            objs.push({ type: 'blue', x: LANES[l], z: z + j * 1.8, v: rv2 });
            sum += rv2;
          }
          best = Math.max(best, sum);
        });
        pot += best;           // chỉ ăn được một làn
        lastRest = z;
        z += rk * 1.8 + 8;
      } else if (r < 0.5 || lv < 2 && r < 0.8) {
        // chuỗi số xanh 1,2,3... trong một làn
        var lane = pick();
        var k = 3 + Math.floor(rnd() * 5);
        for (var i = 0; i < k; i++) {
          var v = (i + 1) * step;
          objs.push({ type: 'blue', x: LANES[lane], z: z + i * 1.8, v: v });
          pot += v;
        }
        if (rnd() < 0.6) {
          var ol = others(lane)[Math.floor(rnd() * 2)];
          var small = rnd() < 0.5;
          var rv = nice(small ? pot * (0.25 + rnd() * 0.2) : pot * (1.6 + rnd()));
          objs.push({ type: 'red', x: LANES[ol], z: z + k * 0.9, v: rv });
          if (small) pot += rv;
        }
        z += k * 1.8 + 7;
      } else if (r < 0.8) {
        // cổng đỏ: một số nhỏ (nuốt được), một số lớn (phải né), một số xanh thưởng
        var lanes = [0, 1, 2].sort(function () { return rnd() - 0.5; });
        var sv = nice(pot * (0.3 + rnd() * 0.15));
        objs.push({ type: 'red', x: LANES[lanes[0]], z: z, v: sv });
        objs.push({ type: 'red', x: LANES[lanes[1]], z: z, v: nice(pot * (2 + rnd())) });
        objs.push({ type: 'blue', x: LANES[lanes[2]], z: z, v: 5 * step });
        pot += Math.max(sv, 5 * step);
        z += 12;
      } else {
        // bệ nhảy + bức tường đỏ chắn cả 3 làn
        var jl = pick();
        objs.push({ type: 'jump', x: LANES[jl], z: z, v: 0 });
        var wall = nice(pot * 3);
        for (var w = 0; w < 3; w++) objs.push({ type: 'red', x: LANES[w], z: z + 5, v: wall });
        z += 15;
      }
    }
    maxPossible = pot;
    objs.forEach(function (o) { o.alive = true; });
  }

  function resetRun() {
    buildLevel();
    player = { x: 0, y: 0, vy: 0, z: 0, v: startValue(), speed: 13 + Math.min(7, save.level * 0.25), bump: 0 };
    cam = { x: 0, y: 2.2, z: -5 };
    popups = [];
    parts = [];
  }

  // ---------- Âm thanh ----------
  var audio = null, musicBus = null, noiseBuf = null;

  // ----- Nhạc nền từ file nhac_nen.mp3 (nằm cạnh index.html) -----
  var bgm = null, bgmFailed = false, bgmUnlocked = false;
  var BGM_VOL = { menu: 0.5, play: 0.8, pause: 0.15, off: 0 };
  function ensureBgm() {
    if (bgm || bgmFailed || typeof Audio === 'undefined') return;
    try {
      bgm = new Audio('../nhac_nen.mp3');
      bgm.loop = true;
      bgm.preload = 'auto';
      bgm.volume = BGM_VOL.menu;
      // không tải được file -> quay về nhạc tự tạo bằng code
      bgm.addEventListener('error', function () { bgmFailed = true; try { bgm.pause(); } catch (e) { /* bỏ qua */ } });
    } catch (e) { bgmFailed = true; bgm = null; }
  }
  function useBgm() { return !!bgm && !bgmFailed; }
  function bgmPlay() {
    if (!useBgm() || !bgm.paused) return;
    try {
      var p = bgm.play();
      if (p && p.catch) p.catch(function () { /* trình duyệt chưa cho phát, thử lại lần bấm sau */ bgmUnlocked = false; });
    } catch (e) { /* bỏ qua */ }
  }
  function bgmPause() { if (bgm && !bgm.paused) bgm.pause(); }
  // gọi mỗi khung hình: phát / dừng / chỉnh âm lượng theo màn hình
  function updateBgm(dt) {
    if (!useBgm() || !bgmUnlocked) return;
    var mode = musicMode();
    if (!save.music || mode === 'off' || document.hidden) { bgmPause(); return; }
    bgmPlay();
    var target = BGM_VOL[mode];
    var v = bgm.volume + (target - bgm.volume) * Math.min(1, dt * 4);
    bgm.volume = Math.max(0, Math.min(1, v));
  }

  function ensureAudio() {
    // lần bấm đầu tiên: mở khoá nhạc nền (TV chặn tự phát âm thanh)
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
      musicBus = audio.createGain();
      musicBus.gain.value = 0;
      musicBus.connect(audio.destination);
      // bộ đệm tiếng ồn trắng dùng cho trống, vỗ tay, tiếng hò reo
      noiseBuf = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
      var data = noiseBuf.getChannelData(0);
      for (var i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      startMusic();
    } catch (e) { audio = null; }
  }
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

  // ---------- Nhạc nền cổ động (tự sáng tác bằng Web Audio) ----------
  // Vòng 4 ô nhịp, hợp âm C - G - Am - F, mỗi ô 16 nốt móc kép.
  var ROOTS = [36, 43, 45, 41];
  var MELODY = [
    72, 0, 76, 0, 79, 0, 76, 0, 72, 0, 74, 0, 76, 0, 0, 0,
    74, 0, 79, 0, 83, 0, 79, 0, 74, 0, 76, 0, 74, 0, 0, 0,
    72, 0, 76, 0, 81, 0, 76, 0, 72, 0, 71, 0, 69, 0, 0, 0,
    69, 0, 72, 0, 77, 0, 76, 0, 74, 0, 72, 0, 74, 0, 79, 0
  ];
  var BASS_STEPS = [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0];
  var music = { step: 0, next: 0, timer: null, mode: 'menu', tempo: 124 };

  function midi(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  function startMusic() {
    if (!audio || music.timer) return;
    music.next = audio.currentTime + 0.1;
    music.timer = setInterval(scheduleMusic, 25);
  }

  function musicMode() {
    if (state === 'play' || state === 'finish') return 'play';
    if (state === 'pause') return 'pause';
    if (state === 'over') return 'off';
    return 'menu';
  }

  function scheduleMusic() {
    if (!audio || audio.state !== 'running') return;
    music.mode = musicMode();
    // có file nhạc nền thì nhạc tự tạo im lặng (chỉ dùng dự phòng khi file lỗi)
    if (useBgm()) {
      musicBus.gain.setTargetAtTime(0, audio.currentTime, 0.05);
      music.next = audio.currentTime + 0.05;
      return;
    }
    // âm lượng theo màn hình, mượt
    var vol = !save.music || music.mode === 'off' ? 0 : music.mode === 'pause' ? 0.06 : music.mode === 'menu' ? 0.22 : 0.3;
    musicBus.gain.setTargetAtTime(vol, audio.currentTime, 0.15);
    // nhạc nhanh dần khi gần đích
    var prog = player && levelLen ? Math.min(1, player.z / levelLen) : 0;
    music.tempo = music.mode === 'play' ? 124 + prog * 16 : 118;
    var stepDur = 60 / music.tempo / 4;
    if (music.next < audio.currentTime) music.next = audio.currentTime + 0.05;
    while (music.next < audio.currentTime + 0.12) {
      playStep(music.step, music.next, music.mode);
      music.next += stepDur;
      music.step = (music.step + 1) % 64;
    }
  }

  function playStep(step, t, mode) {
    if (mode === 'off' || !save.music) return;
    var s = step % 16, bar = Math.floor(step / 16);
    // trống: "bùm ... bùm-bùm" + vỗ tay ở phách 2 và 4
    if (s === 0 || s === 8 || s === 10) kick(t);
    if (s === 4 || s === 12) clap(t);
    if (s % 2 === 0) hat(t, s % 4 === 2 ? 0.07 : 0.035);
    if (BASS_STEPS[s]) bass(midi(ROOTS[bar] + (s === 14 ? 12 : 0)), t);
    if (mode === 'play') {
      var m = MELODY[step];
      if (m) lead(midi(m), t);
      if (s === 0) pad(ROOTS[bar], t, 60 / music.tempo * 4);
    }
  }

  function env(g, t, peak, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  function kick(t) {
    var o = audio.createOscillator(), g = audio.createGain();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
    env(g, t, 0.9, 0.22);
    o.connect(g); g.connect(musicBus);
    o.start(t); o.stop(t + 0.25);
  }
  function noise(t, dur, type, freq, peak, out) {
    var s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain();
    s.buffer = noiseBuf;
    f.type = type; f.frequency.value = freq;
    env(g, t, peak, dur);
    s.connect(f); f.connect(g); g.connect(out || musicBus);
    s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.02);
  }
  function clap(t) {
    // 3 tiếng nối nhau rất nhanh -> nghe như nhiều người cùng vỗ tay
    noise(t, 0.03, 'bandpass', 1400, 0.5);
    noise(t + 0.012, 0.03, 'bandpass', 1200, 0.45);
    noise(t + 0.025, 0.14, 'bandpass', 1100, 0.5);
  }
  function hat(t, v) { noise(t, 0.04, 'highpass', 7000, v); }
  function bass(freq, t) {
    var o = audio.createOscillator(), f = audio.createBiquadFilter(), g = audio.createGain();
    o.type = 'sawtooth'; o.frequency.value = freq;
    f.type = 'lowpass'; f.frequency.value = 700;
    env(g, t, 0.28, 0.2);
    o.connect(f); f.connect(g); g.connect(musicBus);
    o.start(t); o.stop(t + 0.22);
  }
  function lead(freq, t) {
    var o = audio.createOscillator(), g = audio.createGain();
    o.type = 'square'; o.frequency.value = freq;
    env(g, t, 0.07, 0.16);
    o.connect(g); g.connect(musicBus);
    o.start(t); o.stop(t + 0.18);
  }
  function pad(root, t, dur) {
    // hợp âm nền (gốc, quãng 3, quãng 5) - Am dùng quãng 3 thứ
    var third = root === 45 ? 3 : 4;
    [24, 24 + third, 31].forEach(function (iv) {
      var o = audio.createOscillator(), g = audio.createGain();
      o.type = 'triangle'; o.frequency.value = midi(root + iv);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.035, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(musicBus);
      o.start(t); o.stop(t + dur + 0.05);
    });
  }

  // tiếng đám đông hò reo + đoạn nhạc chiến thắng khi về đích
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
    // tiếng huýt sáo
    [0.3, 0.9].forEach(function (d) {
      var o = audio.createOscillator(), g = audio.createGain();
      o.frequency.setValueAtTime(1800, t + d);
      o.frequency.exponentialRampToValueAtTime(2600, t + d + 0.25);
      env(g, t + d, 0.05, 0.35);
      o.connect(g); g.connect(audio.destination);
      o.start(t + d); o.stop(t + d + 0.4);
    });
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
    updateBgm(0);     // bật/tắt nhạc nền ngay trong lúc bấm (TV cho phép phát khi người dùng bấm)
  }

  // ---------- Điều khiển ----------
  function exitApp() {
    try {
      if (window.tizen && tizen.application) { tizen.application.getCurrentApplication().exit(); }
    } catch (e) { /* bỏ qua */ }
  }
  function isOk(k) { return k === KEY.ENTER || k === KEY.SPACE; }
  function isBack(k) { return k === KEY.ESC || k === KEY.BACKSPACE || k === KEY.BACK_TV; }

  function pauseGame() { state = 'pause'; pauseIndex = 0; }
  function pauseAction() {
    if (pauseIndex === 0) state = 'play';
    else if (pauseIndex === 1) { resetRun(); state = 'play'; }
    else { resetRun(); state = 'menu'; menuIndex = 1; }
  }
  function backToMenu() { resetRun(); state = 'menu'; menuIndex = 1; }

  // ----- Bàn phím (remote gửi phím, hoặc bàn phím máy tính) -----
  // ↑ = rẽ trái, ↓ = rẽ phải (thay cho nút trái bị hư); ← → vẫn dùng được
  document.addEventListener('keydown', function (e) {
    var k = e.keyCode;
    ensureAudio();
    if (k === KEY.EXIT_TV) { exitApp(); return; }
    if (k === 77) { toggleMusic(); return; }       // phím M: bật/tắt nhạc
    var t = performance.now();
    if (k === KEY.LEFT) { held.left = t; pointer.steer = false; }
    if (k === KEY.RIGHT) { held.right = t; pointer.steer = false; }
    if (k === KEY.UP) { held.up = t; pointer.steer = false; }
    if (k === KEY.DOWN) { held.down = t; pointer.steer = false; }

    if (state === 'menu') {
      if (k === KEY.UP || k === KEY.LEFT) { menuMove(-1); beep(600, 0.04); }
      else if (k === KEY.DOWN || k === KEY.RIGHT) { menuMove(1); beep(600, 0.04); }
      else if (isOk(k)) menuAction();
      else if (isBack(k)) exitApp();
    } else if (state === 'play') {
      if (isBack(k)) pauseGame();
    } else if (state === 'pause') {
      if (k === KEY.UP) pauseIndex = (pauseIndex + 2) % 3;
      else if (k === KEY.DOWN) pauseIndex = (pauseIndex + 1) % 3;
      else if (isBack(k)) state = 'play';
      else if (isOk(k)) pauseAction();
    } else if (state === 'complete' || state === 'over') {
      if (isOk(k) || isBack(k)) backToMenu();
    }
    e.preventDefault();
  });
  document.addEventListener('keyup', function (e) {
    if (e.keyCode === KEY.LEFT) held.left = 0;
    if (e.keyCode === KEY.RIGHT) held.right = 0;
    if (e.keyCode === KEY.UP) held.up = 0;
    if (e.keyCode === KEY.DOWN) held.down = 0;
  });

  // ----- Con trỏ / nhấp chuột (trình duyệt Internet trên TV Samsung) -----
  function toCanvas(e) {
    var r = canvas.getBoundingClientRect();
    var src = e.changedTouches && e.changedTouches.length ? e.changedTouches[0] : e;
    return { x: (src.clientX - r.left) * W / r.width, y: (src.clientY - r.top) * H / r.height };
  }
  function onMove(e) {
    var p = toCanvas(e);
    pointer.x = p.x; pointer.y = p.y;
    if (state === 'play') pointer.steer = true;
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
    } else if (state === 'play') {
      if (inRect(BTN_PAUSE, p.x, p.y)) pauseGame();
      else pointer.steer = true;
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
      if (state === 'play') pauseGame();
      if (audio) audio.suspend();
      bgmPause();
    } else if (audio) audio.resume();
  });

  function menuAction() {
    if (menuIndex === 1) { state = 'play'; beep(880, 0.1, 'triangle'); return; }
    if (menuIndex === 3) {
      try { window.location.href = OTHER_GAME; } catch (e) { /* bỏ qua */ }
      return;
    }
    var cost = menuIndex === 0 ? costStart() : costIncome();
    if (save.coins < cost) { beep(180, 0.15, 'square'); return; }
    save.coins -= cost;
    if (menuIndex === 0) { save.upStart++; player.v = startValue(); } else save.upIncome++;
    writeSave();
    beep(1000, 0.08, 'triangle'); setTimeout(function () { beep(1400, 0.1, 'triangle'); }, 80);
  }

  function isHeld(t) {
    // nếu TV không gửi keyup, tự nhả phím sau 600ms không có tín hiệu lặp
    return t && performance.now() - t < 600;
  }

  // ---------- Cập nhật ----------
  function update(dt) {
    time += dt;
    updateBgm(dt);
    if (state === 'pause' || state === 'menu' || state === 'complete' || state === 'over') {
      followCam(dt);
      updateFx(dt);
      return;
    }

    if (state === 'play') {
      // ↓ / → rẽ phải, ↑ / ← rẽ trái
      var dir = (isHeld(held.right) || isHeld(held.down) ? 1 : 0) - (isHeld(held.left) || isHeld(held.up) ? 1 : 0);
      if (pointer.steer && !dir) {
        // lái theo chiều DỌC của con trỏ (remote hư nút trái):
        // nửa trên màn hình = rẽ trái, nửa dưới = rẽ phải, giữa = giữa đường
        var k = (pointer.y - H / 2) / (H * 0.3);
        var target = Math.max(-1, Math.min(1, k)) * (RW - 0.6);
        var diff = target - player.x;
        var maxStep = 8 * dt;
        player.x += Math.max(-maxStep, Math.min(maxStep, diff));
      } else {
        player.x += dir * 6.5 * dt;
      }
      player.x = Math.max(-RW + 0.6, Math.min(RW - 0.6, player.x));
      player.pz = player.z;
      player.z += player.speed * dt;

      // nhảy
      if (player.y > 0 || player.vy > 0) {
        player.vy -= 18 * dt;
        player.y = Math.max(0, player.y + player.vy * dt);
        if (player.y === 0) player.vy = 0;
      }

      collide();

      if (player.z >= levelLen && state === 'play') startFinish();
    } else if (state === 'finish') {
      player.x += (0 - player.x) * Math.min(1, dt * 3);
      var d = finishTarget - player.z;
      player.z += Math.max(0, Math.min(d, Math.max(3, d * 1.6) * dt));
      if (d < 0.05) {
        finishTimer += dt;
        if (finishTimer > 0.6) completeLevel();
      }
    }
    if (player.bump > 0) player.bump = Math.max(0, player.bump - dt * 4);
    followCam(dt);
    updateFx(dt);
  }

  function followCam(dt) {
    if (!player) return;
    cam.z = player.z - 5;
    cam.x += (player.x * 0.6 - cam.x) * Math.min(1, dt * 5);
  }

  function updateFx(dt) {
    for (var i = popups.length - 1; i >= 0; i--) {
      popups[i].t -= dt;
      popups[i].y += dt * 1.5;
      if (popups[i].t <= 0) popups.splice(i, 1);
    }
    for (var j = parts.length - 1; j >= 0; j--) {
      var p = parts[j];
      p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
      if (p.life <= 0) parts.splice(j, 1);
    }
  }

  function collide() {
    for (var i = 0; i < objs.length; i++) {
      var o = objs[i];
      // kiểm tra cả đoạn vừa chạy qua trong khung hình này
      if (!o.alive || o.z < player.pz - 0.4 || o.z > player.z + 0.4) continue;
      var dx = Math.abs(o.x - player.x);
      if (o.type === 'blue' && dx < 0.8 && player.y < 1.2) {
        o.alive = false;
        player.v += o.v;
        player.bump = 1;
        popups.push({ text: '+' + o.v, x: o.x, y: 1.4, z: o.z, t: 0.8, color: '#2f55ff' });
        beep(700 + Math.min(800, player.v), 0.06, 'triangle');
      } else if (o.type === 'red' && dx < 0.95 && player.y < 0.6) {
        if (player.v > o.v) {
          o.alive = false;
          player.v += o.v;
          player.bump = 1;
          popups.push({ text: '+' + o.v, x: o.x, y: 1.6, z: o.z, t: 1, color: '#e02424' });
          burst(o, '#e02424');
          beep(300, 0.12, 'square'); setTimeout(function () { beep(600, 0.1, 'square'); }, 60);
        } else {
          lostTo = o.v;
          state = 'over';
          burst(player, '#2f55ff');
          sadJingle();
          return;
        }
      } else if (o.type === 'jump' && dx < 0.8 && player.y === 0) {
        o.alive = false;
        player.vy = 8;
        popups.push({ text: 'NHẢY!', x: o.x, y: 2, z: o.z, t: 0.8, color: '#3fbf2a' });
        beep(500, 0.2, 'sine'); setTimeout(function () { beep(900, 0.15, 'sine'); }, 90);
      }
    }
  }

  function burst(o, color) {
    var p = proj(o.x, 0.6, o.z);
    if (!p) return;
    for (var i = 0; i < 30; i++) {
      parts.push({
        x: p.x, y: p.y, vx: (Math.random() - 0.5) * 700, vy: -Math.random() * 600,
        life: 0.6 + Math.random() * 0.5, color: color
      });
    }
  }

  function startFinish() {
    state = 'finish';
    finishTimer = 0;
    var ratio = player.v / Math.max(1, maxPossible);
    finishBand = Math.max(0, Math.min(MULTS.length - 1, Math.floor(ratio * MULTS.length)));
    finishTarget = levelLen + 3 + finishBand * ZONE + ZONE / 2;
    player.y = 0; player.vy = 0;
    beep(660, 0.15, 'triangle');
  }

  function completeLevel() {
    var mult = MULTS[finishBand];
    earned = Math.max(1, Math.round(player.v * mult * incomeMult() / 30));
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

  // ---------- Vẽ ----------
  function proj(x, y, z) {
    var dz = z - cam.z;
    if (dz < 0.6) return null;
    var s = F / dz;
    return { x: W / 2 + (x - cam.x) * s, y: HOR + (cam.y - y) * s, s: s };
  }

  function quad(z0, z1, x0, x1, color) {
    var a = proj(x0, 0, z0), b = proj(x1, 0, z0), c = proj(x1, 0, z1), d = proj(x0, 0, z1);
    if (!a || !b || !c || !d) return;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y);
    ctx.closePath();
    ctx.fill();
  }

  function drawWorld() {
    // trời
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#2aa7e0');
    g.addColorStop(0.5, '#6fd0f0');
    g.addColorStop(1, '#bff0f5');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    var near = cam.z + 0.7;
    var endZ = levelLen + 3 + MULTS.length * ZONE;
    var far = Math.min(endZ, cam.z + 420);
    if (far <= near) return;

    // thành đường (bóng đổ) + mặt đường
    quad(near, far, -RW - 0.15, RW + 0.15, '#c9d3dc');
    quad(near, Math.min(far, levelLen), -RW, RW, '#f4f6f8');
    // vạch kẻ mờ cho cảm giác tốc độ
    var startStripe = Math.ceil(near / 6) * 6;
    for (var z = startStripe; z < Math.min(far, levelLen) && z < cam.z + 120; z += 6) {
      quad(z, z + 0.5, -RW, RW, '#e6eaee');
    }
    // vạch đích ca-rô
    if (levelLen > near && levelLen < far) {
      for (var c = 0; c < 8; c++) {
        var x0 = -RW + c * (RW * 2 / 8);
        quad(levelLen, levelLen + 0.6, x0, x0 + RW / 4, c % 2 ? '#222' : '#fff');
        quad(levelLen + 0.6, levelLen + 1.2, x0, x0 + RW / 4, c % 2 ? '#fff' : '#222');
      }
    }
    // dốc ra vùng thưởng
    quad(Math.max(near, levelLen + 1.2), levelLen + 3, -RW, RW, '#f4f6f8');
    // vùng nhân thưởng
    for (var b = 0; b < MULTS.length; b++) {
      var z0 = levelLen + 3 + b * ZONE;
      if (z0 + ZONE < near || z0 > far) continue;
      var hue = 120 - b * 12;
      quad(Math.max(near, z0), z0 + ZONE, -RW, RW, 'hsl(' + hue + ',70%,' + (b % 2 ? 55 : 62) + '%)');
      var p = proj(0, 0.05, z0 + ZONE / 2);
      if (p && p.s > 4) {
        drawNumber('x' + MULTS[b], p.x, p.y - p.s * 0.2, p.s * 0.55, '#ffffff', '#2a6a2a', 2);
      }
    }
  }

  // số kiểu 3D: nhiều lớp lệch tạo độ dày
  function drawNumber(t, x, y, size, front, side, depth) {
    if (size < 4) return;
    ctx.font = '900 ' + Math.round(size) + 'px "Arial Black", "Segoe UI Black", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    var layers = Math.max(1, Math.min(6, Math.round(size / 14)));
    var off = (depth || 3) * size / 100;
    ctx.fillStyle = side;
    for (var i = layers; i >= 1; i--) ctx.fillText(t, x + i * off * 0.4, y + i * off);
    ctx.lineWidth = Math.max(2, size / 14);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.strokeText(t, x, y);
    ctx.fillStyle = front;
    ctx.fillText(t, x, y);
  }

  function drawJumpPad(p) {
    var s = p.s * 0.9;
    var x = p.x - s / 2, y = p.y - s;
    ctx.fillStyle = '#4fa12a';
    ctx.fillRect(x + s * 0.12, y + s * 0.12, s, s);
    ctx.fillStyle = '#8ee63c';
    ctx.fillRect(x, y, s, s);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(2, s / 10);
    for (var i = 0; i < 2; i++) {
      var yy = y + s * (0.45 + i * 0.25);
      ctx.beginPath();
      ctx.moveTo(x + s * 0.2, yy);
      ctx.lineTo(x + s * 0.5, yy - s * 0.22);
      ctx.lineTo(x + s * 0.8, yy);
      ctx.stroke();
    }
  }

  function drawObjects() {
    var list = objs.filter(function (o) {
      return o.alive && o.z > cam.z + 0.7 && o.z < cam.z + 160;
    });
    list.sort(function (a, b) { return b.z - a.z; });

    var playerDrawn = false;
    function drawPlayer() {
      if (playerDrawn || state === 'over') return;
      playerDrawn = true;
      var p = proj(player.x, player.y, player.z);
      if (!p) return;
      var bob = Math.sin(time * 14) * p.s * 0.03;
      var size = p.s * (0.95 + player.bump * 0.25);
      // bóng dưới chân
      var sh = proj(player.x, 0, player.z);
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.beginPath();
      ctx.ellipse(sh.x, sh.y, sh.s * 0.9, sh.s * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();
      drawNumber(String(player.v), p.x, p.y + bob, size, '#2f55ff', '#1a2d99', 4);
    }

    list.forEach(function (o) {
      if (o.z < player.z) drawPlayer();
      var p = proj(o.x, 0, o.z);
      if (!p) return;
      if (o.type === 'blue') drawNumber(String(o.v), p.x, p.y, p.s * 0.6, '#3b63ff', '#1d2f9e', 3);
      else if (o.type === 'red') drawNumber(String(o.v), p.x, p.y, p.s * 0.85, '#e8262b', '#8f1014', 4);
      else drawJumpPad(p);
    });
    drawPlayer();

    popups.forEach(function (u) {
      var p = proj(u.x, u.y, u.z);
      if (!p) return;
      ctx.globalAlpha = Math.max(0, Math.min(1, u.t * 2));
      drawNumber(u.text, p.x, p.y, p.s * 0.5, u.color, '#ffffff', 1);
      ctx.globalAlpha = 1;
    });
    parts.forEach(function (q) {
      ctx.globalAlpha = Math.max(0, q.life);
      ctx.fillStyle = q.color;
      ctx.fillRect(q.x - 6, q.y - 6, 12, 12);
    });
    ctx.globalAlpha = 1;
  }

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

  function drawHud() {
    text('Màn ' + save.level, 30, 40, 34, '#fff', 'left');
    roundRect(W - 230, 16, 210, 50, 25, 'rgba(0,40,80,0.45)');
    coinIcon(W - 200, 41, 15);
    text(fmt(save.coins), W - 40, 42, 30, '#ffe066', 'right');

    if (state === 'play' || state === 'pause' || state === 'finish') {
      var pr = Math.min(1, player.z / levelLen);
      roundRect(440, 26, 400, 22, 11, 'rgba(255,255,255,0.5)');
      if (pr > 0.03) roundRect(440, 26, 400 * pr, 22, 11, '#3b63ff');
    }

    // nút tạm dừng (chỉ khi đang chơi)
    if (state === 'play') {
      var hp = inRect(BTN_PAUSE, pointer.x, pointer.y);
      roundRect(BTN_PAUSE.x, BTN_PAUSE.y, BTN_PAUSE.w, BTN_PAUSE.h, 14,
        hp ? '#ffd23f' : 'rgba(0,40,80,0.55)', 'rgba(255,255,255,0.8)');
      ctx.fillStyle = hp ? '#1b2a55' : '#ffffff';
      ctx.fillRect(BTN_PAUSE.x + 20, BTN_PAUSE.y + 16, 9, 32);
      ctx.fillRect(BTN_PAUSE.x + 35, BTN_PAUSE.y + 16, 9, 32);
    }
    // nút loa bật/tắt nhạc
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

  function button(x, y, w, h, title, sub, focused, enabled) {
    roundRect(x, y, w, h, 18, enabled ? (focused ? '#ffd23f' : '#2f6fd6') : '#7a8794',
      focused ? '#ffffff' : 'rgba(255,255,255,0.4)');
    if (!sub) { text(title, x + w / 2, y + h / 2, 28, focused ? '#1b2a55' : '#ffffff'); return; }
    text(title, x + w / 2, y + h * 0.36, 30, focused ? '#1b2a55' : '#ffffff');
    text(sub, x + w / 2, y + h * 0.72, 26, focused ? '#1b2a55' : '#ffe066');
  }

  function drawMenu() {
    // nền mờ cho cột nút dễ nhìn
    roundRect(W / 2 - 220, 140, 440, 495, 26, 'rgba(10,30,70,0.35)');
    text('ĐƯỜNG ĐUA SỐ', W / 2, 180, 60, '#ffffff');
    text('Ăn số xanh • Né số đỏ lớn hơn mình', W / 2, 232, 24, '#ffffff');
    var b0 = MENU_BTNS[0], b1 = MENU_BTNS[1], b2 = MENU_BTNS[2];
    button(b1.x, b1.y, b1.w, b1.h, '▶ CHƠI', 'Bấm OK', menuIndex === 1, true);
    button(b0.x, b0.y, b0.w, b0.h, 'Số khởi đầu +5', costStart() + ' xu', menuIndex === 0, save.coins >= costStart());
    button(b2.x, b2.y, b2.w, b2.h, 'Thu nhập +10%', costIncome() + ' xu', menuIndex === 2, save.coins >= costIncome());
    var b3 = MENU_BTNS[3];
    button(b3.x, b3.y, b3.w, b3.h, 'Danh sách game', '', menuIndex === 3, true);
    text('Dùng nút LÊN / XUỐNG dời con trỏ tới nút, rồi bấm OK', W / 2, 680, 26, '#ffffff');
  }

  function panel(x, y, w, h, color) {
    roundRect(x, y, w, h, 24, color || 'rgba(10,30,70,0.82)', 'rgba(255,255,255,0.7)');
  }

  function draw() {
    drawWorld();
    if (player) drawObjects();
    drawHud();

    if (state === 'menu') drawMenu();
    else if (state === 'play' && player.z < 10) {
      text('Dời con trỏ LÊN để rẽ TRÁI', W / 2, 600, 38, '#ffffff');
      text('Dời con trỏ XUỐNG để rẽ PHẢI', W / 2, 655, 38, '#ffffff');
    }
    else if (state === 'pause') {
      panel(400, 170, 480, 380);
      text('TẠM DỪNG', W / 2, 240, 60, '#ffe066');
      PAUSE_ITEMS.forEach(function (it, i) {
        var y = 335 + i * 70;
        var r = pauseRect(i);
        if (i === pauseIndex) roundRect(r.x, r.y, r.w, r.h, 14, 'rgba(255,224,102,0.3)');
        text(it, W / 2, y, 40, i === pauseIndex ? '#ffe066' : '#fff');
      });
    } else if (state === 'complete') {
      ctx.save();
      ctx.fillStyle = '#7ed321';
      ctx.beginPath();
      ctx.moveTo(380, 110); ctx.lineTo(900, 110); ctx.lineTo(840, 400); ctx.lineTo(440, 400);
      ctx.closePath(); ctx.fill();
      ctx.restore();
      text('HOÀN THÀNH!', W / 2, 165, 54, '#ffe066');
      drawNumber(fmt(earned), W / 2, 330, 140, '#ffffff', '#3d7a10', 3);
      text('x' + MULTS[finishBand] + (save.upIncome ? '  (thu nhập +' + save.upIncome * 10 + '%)' : ''), W / 2, 440, 34, '#ffffff');
      text('Bấm OK để tiếp tục', W / 2, 620, 40, '#ffffff');
    } else if (state === 'over') {
      panel(340, 170, 600, 380, 'rgba(90,10,20,0.85)');
      text('THUA RỒI!', W / 2, 240, 70, '#ff6b6b');
      text('Số của bạn: ' + player.v + '  <  ' + lostTo, W / 2, 335, 38, '#ffffff');
      text('Ăn thêm số xanh trước khi đụng số đỏ!', W / 2, 400, 28, '#ffe066');
      text('Bấm OK để chơi lại', W / 2, 480, 36, '#cfe8ff');
    }
  }

  // ---------- Vòng lặp ----------
  resetRun();
  // dùng khi chạy thử: index.html?thu=1 sẽ vào chơi ngay
  if (location.search.indexOf('thu=1') >= 0) {
    state = 'play';
    var mz = /z=(\d+)/.exec(location.search);
    if (mz) player.z = Math.min(levelLen + 40, parseInt(mz[1], 10));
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
