/*
 * gamepad.js - cho phép chơi "Trò Chơi Cả Nhà" bằng tay cầm (USB / Bluetooth).
 * Đọc tay cầm qua Gamepad API rồi giả lập phím remote, nên game không cần sửa gì:
 *   D-pad / cần trái  -> ↑ ↓ ← →
 *   A, X, Y           -> OK (Enter)
 *   B, Select, Start  -> Back (tạm dừng / quay lại)
 *   LB, RB            -> M (bật/tắt nhạc)
 * Giữ mũi tên > 400 ms thì tự lặp mỗi 120 ms.
 * Viết theo ES5 để chạy được trên trình duyệt TV Samsung đời cũ.
 */
(function () {
  'use strict';

  if (!navigator.getGamepads && !navigator.webkitGetGamepads) return;

  var K = { UP: 38, DOWN: 40, LEFT: 37, RIGHT: 39, OK: 13, BACK: 10009, MUSIC: 77 };
  var DEAD = 0.5, REPEAT_DELAY = 400, REPEAT_EVERY = 120;
  var ARROWS = [K.UP, K.DOWN, K.LEFT, K.RIGHT];

  // trạng thái phím ảo đang giữ: keyCode -> { since, last }
  var down = {};

  function sendKey(type, code) {
    var ev;
    try {
      ev = new KeyboardEvent(type, { bubbles: true, cancelable: true });
    } catch (err) {
      ev = document.createEvent('Event');
      ev.initEvent(type, true, true);
    }
    // Chromium bỏ qua keyCode truyền vào constructor -> ghi đè bằng getter
    try {
      Object.defineProperty(ev, 'keyCode', { get: function () { return code; } });
      Object.defineProperty(ev, 'which', { get: function () { return code; } });
    } catch (err2) { /* bỏ qua */ }
    ev.fromGamepad = true;
    document.dispatchEvent(ev);
  }

  function pressed(b) {
    if (!b) return false;
    return typeof b === 'object' ? (b.pressed || b.value > 0.5) : b > 0.5;
  }

  function readWanted(pads) {
    var want = {};
    for (var i = 0; i < pads.length; i++) {
      var p = pads[i];
      if (!p || p.connected === false) continue;
      var b = p.buttons || [], a = p.axes || [];
      // mũi tên: D-pad (12-15) + cần trái (trục 0, 1)
      if (pressed(b[12]) || a[1] < -DEAD) want[K.UP] = true;
      if (pressed(b[13]) || a[1] > DEAD) want[K.DOWN] = true;
      if (pressed(b[14]) || a[0] < -DEAD) want[K.LEFT] = true;
      if (pressed(b[15]) || a[0] > DEAD) want[K.RIGHT] = true;
      // một số tay cầm không chuẩn báo D-pad ở trục 6, 7
      if (p.mapping !== 'standard' && a.length >= 8) {
        if (a[7] < -DEAD) want[K.UP] = true;
        if (a[7] > DEAD) want[K.DOWN] = true;
        if (a[6] < -DEAD) want[K.LEFT] = true;
        if (a[6] > DEAD) want[K.RIGHT] = true;
      }
      if (pressed(b[0]) || pressed(b[2]) || pressed(b[3])) want[K.OK] = true;
      if (pressed(b[1]) || pressed(b[8]) || pressed(b[9])) want[K.BACK] = true;
      if (pressed(b[4]) || pressed(b[5])) want[K.MUSIC] = true;
    }
    return want;
  }

  function getPads() {
    var g = navigator.getGamepads ? navigator.getGamepads() : navigator.webkitGetGamepads();
    return g || [];
  }

  function loop() {
    var now = Date.now();
    var want = readWanted(getPads());
    var code;

    // nhả phím không còn giữ
    for (code in down) {
      if (down.hasOwnProperty(code) && !want[code]) {
        delete down[code];
        sendKey('keyup', +code);
      }
    }
    // nhấn phím mới + lặp mũi tên khi giữ lâu
    for (code in want) {
      if (!want.hasOwnProperty(code)) continue;
      var c = +code;
      if (!down[c]) {
        down[c] = { since: now, last: now };
        sendKey('keydown', c);
      } else if (ARROWS.indexOf(c) >= 0 &&
                 now - down[c].since > REPEAT_DELAY &&
                 now - down[c].last > REPEAT_EVERY) {
        down[c].last = now;
        sendKey('keydown', c);
      }
    }
    (window.requestAnimationFrame || function (f) { setTimeout(f, 16); })(loop);
  }

  // thông báo nhỏ khi tay cầm kết nối
  function toast(msg) {
    var d = document.createElement('div');
    d.textContent = msg;
    d.style.cssText = 'position:fixed;top:20px;left:50%;transform:translateX(-50%);' +
      '-webkit-transform:translateX(-50%);background:rgba(0,0,0,.8);color:#fff;' +
      'font:bold 28px sans-serif;padding:12px 24px;border-radius:12px;z-index:99999;';
    (document.body || document.documentElement).appendChild(d);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 2000);
  }
  window.addEventListener('gamepadconnected', function () { toast('🎮 Đã kết nối tay cầm'); });
  window.addEventListener('gamepaddisconnected', function () { toast('🎮 Tay cầm đã ngắt'); });

  loop();
})();
