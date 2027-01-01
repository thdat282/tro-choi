/*
 * render.js - phần vẽ 3D của CHIM BAY 3D: dòng sông giữa rừng, nhìn từ sau lưng chim.
 * WebGL 1 thuần, không thư viện, không tải ảnh: mọi texture và cây cối đều tự sinh lúc mở game.
 * Trục: +x là hướng bay, +y lên trên, +z sang phải. Chim luôn ở x = 0, mặt nước ở y = 0.
 *
 * Dùng: var s = createScene(gl, canvas); s.draw({...trạng thái...}); s.setQuality(0..4)
 */
window.createScene = function (gl, canvas) {
  'use strict';

  var LEN = 96, SUB = 16, NSUB = LEN / SUB;     // cảnh dài 96 m lặp lại, chia 6 khúc 16 m
  var QUALITY = [
    { w: 1280, reflect: true, shells: 16, ahead: 6 },
    { w: 1280, reflect: false, shells: 10, ahead: 5 },
    { w: 1280, reflect: false, shells: 6, ahead: 5, lite: true },   // lite: cây là ảnh chụp sẵn
    { w: 960, reflect: false, shells: 4, ahead: 5, lite: true },
    { w: 640, reflect: false, shells: 3, ahead: 4, lite: true }
  ];
  var quality = 0;

  // ---------- Toán ----------
  function mul(a, b) {
    var o = new Float32Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  }
  function norm(v) { var l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function mat(x, y, z, sx, sy, sz) { return new Float32Array([sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, x, y, z, 1]); }
  function rot(axis, a) {
    var c = Math.cos(a), s = Math.sin(a);
    if (axis === 'x') return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
    if (axis === 'y') return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
    return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }
  function mix3(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  var seed = 20261;
  function R() {                                 // ngẫu nhiên có hạt giống: lần nào mở cũng cùng một khu rừng
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  }
  function rr(a, b) { return a + (b - a) * R(); }

  // ---------- Texture ----------
  var aniso = gl.getExtension('EXT_texture_filter_anisotropic') || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
  var hasDeriv = !!gl.getExtension('OES_standard_derivatives');
  function texture(upload, wrap) {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    upload();
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    return t;
  }

  // các ô trong tấm ảnh chung 1024 x 1024: [u0, v0, u1, v1], v = 0 là mép trên
  function cell(x, y, w, h) { return [(x + 3) / 1024, (y + 3) / 1024, (x + w - 3) / 1024, (y + h - 3) / 1024]; }
  var T = {
    leaf: cell(0, 0, 512, 512), willow: cell(512, 0, 512, 512),
    grass: cell(0, 512, 512, 256), flower: cell(0, 768, 512, 256),
    bark: cell(512, 512, 256, 256), feather: cell(768, 512, 200, 256), bush: cell(512, 768, 512, 256),
    white: [1000 / 1024, 540 / 1024, 1000 / 1024, 540 / 1024]
  };
  function makeAtlas() {
    var cv = document.createElement('canvas');
    cv.width = cv.height = 1024;
    var c = cv.getContext('2d'), i, j;
    function hsl(h, s, l) { return 'hsl(' + h + ',' + s + '%,' + l + '%)'; }
    function leaf(x, y, len, wid, ang, col, rib) {
      c.save(); c.translate(x, y); c.rotate(ang);
      c.fillStyle = col;
      c.beginPath(); c.moveTo(0, 0);
      c.quadraticCurveTo(len * 0.35, -wid, len, 0);
      c.quadraticCurveTo(len * 0.35, wid, 0, 0);
      c.fill();
      c.strokeStyle = rib; c.lineWidth = Math.max(1, wid * 0.12);
      c.beginPath(); c.moveTo(0, 0); c.lineTo(len * 0.9, 0); c.stroke();
      c.restore();
    }
    function clip(x, y, w, h, f) {
      c.save(); c.beginPath(); c.rect(x + 4, y + 4, w - 8, h - 8); c.clip(); c.translate(x, y); f(); c.restore();
    }
    // chùm lá: lá tối vẽ trước, lá sáng vẽ sau
    clip(0, 0, 512, 512, function () {
      for (i = 0; i < 9; i++) {
        var a = rr(0, 6.28);
        c.strokeStyle = '#4b3a22'; c.lineWidth = 4;
        c.beginPath(); c.moveTo(256, 256); c.lineTo(256 + Math.cos(a) * 190, 256 + Math.sin(a) * 190); c.stroke();
      }
      for (i = 0; i < 760; i++) {
        var q = i / 760, r = Math.pow(R(), 0.6) * 205, b = rr(0, 6.28);
        leaf(256 + Math.cos(b) * r, 256 + Math.sin(b) * r, rr(20, 36), rr(6, 10.5), b + rr(-1.1, 1.1),
          hsl(rr(82, 112), rr(50, 68), 17 + q * 27 + rr(-4, 5)), 'rgba(215,240,140,0.35)');
      }
    });
    // nhánh liễu rủ
    clip(512, 0, 512, 512, function () {
      for (i = 0; i < 15; i++) {
        var x = 30 + i * 32 + rr(-9, 9), end = rr(380, 505), ph = rr(0, 6);
        for (j = 0; j < end; j += 7) {
          var xx = x + Math.sin(j * 0.012 + ph) * 9, l = 34 + i % 3 * 7 + rr(-5, 8);
          leaf(xx, j, rr(26, 42), rr(3.5, 5.5), 1.57 + (j % 2 ? 1 : -1) * rr(0.25, 0.75),
            hsl(rr(72, 94), rr(55, 72), l), 'rgba(240,255,170,0.3)');
        }
      }
    });
    function blades(n, w, h, hue) {
      for (i = 0; i < n; i++) {
        var x = rr(0.16, 0.84) * w, lean = (x / w - 0.5) * 150 + rr(-45, 45), top = rr(0.03, 0.5) * h, q = i / n;
        c.fillStyle = hsl(hue + rr(-14, 14), rr(48, 66), 18 + q * 26);
        c.beginPath(); c.moveTo(x - 5, h); c.quadraticCurveTo(x - 3, h * 0.5, x + lean, top);
        c.quadraticCurveTo(x + 5, h * 0.55, x + 5, h); c.fill();
      }
    }
    clip(0, 512, 512, 256, function () { blades(110, 512, 256, 92); });
    clip(0, 768, 512, 256, function () {
      blades(55, 512, 256, 100);
      var cols = ['#ffffff', '#f7e9ff', '#c79bf2', '#ffd84a', '#ff9fc0'];
      for (i = 0; i < 34; i++) {
        var x = rr(60, 452), y = rr(22, 130), s = rr(7, 12);
        c.fillStyle = cols[Math.floor(R() * cols.length)];
        for (j = 0; j < 5; j++) { c.beginPath(); c.arc(x + Math.cos(j * 1.257) * s * 0.75, y + Math.sin(j * 1.257) * s * 0.75, s * 0.62, 0, 7); c.fill(); }
        c.fillStyle = '#f5b51d'; c.beginPath(); c.arc(x, y, s * 0.4, 0, 7); c.fill();
      }
    });
    clip(512, 768, 512, 256, function () {
      for (i = 0; i < 420; i++) {
        var q = i / 420, a = rr(-3.14, 0), r = Math.sqrt(R());
        leaf(256 + Math.cos(a) * r * 200, 250 + Math.sin(a) * r * 195, rr(18, 32), rr(7, 11), a + rr(-0.9, 0.9),
          hsl(rr(92, 128), rr(42, 60), 15 + q * 24 + rr(-3, 4)), 'rgba(200,235,140,0.3)');
      }
    });
    // vỏ cây
    c.fillStyle = '#6a5440'; c.fillRect(512, 512, 256, 256);
    clip(508, 508, 264, 264, function () {
      for (i = 0; i < 420; i++) {
        var x = rr(0, 264), y = rr(-40, 250), l = rr(20, 90);
        c.strokeStyle = R() < 0.5 ? 'rgba(38,27,18,' + rr(0.2, 0.55) + ')' : 'rgba(165,142,112,' + rr(0.1, 0.4) + ')';
        c.lineWidth = rr(1, 5);
        c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + rr(-9, 9), y + l / 2, x + rr(-5, 5), y + l); c.stroke();
      }
      for (i = 0; i < 60; i++) { c.fillStyle = 'rgba(95,125,50,0.16)'; c.beginPath(); c.arc(rr(0, 264), rr(0, 264), rr(6, 26), 0, 7); c.fill(); }
    });
    // lông vũ: gốc ở dưới, ngọn ở trên
    clip(768, 512, 200, 256, function () {
      c.beginPath(); c.moveTo(100, 252); c.bezierCurveTo(8, 210, 6, 60, 92, 8);
      c.bezierCurveTo(192, 55, 194, 205, 100, 252);
      c.fillStyle = '#f4f4f4'; c.fill(); c.save(); c.clip();
      for (i = 0; i < 130; i++) {
        var y = -10 + i * 2.3;
        c.strokeStyle = i % 2 ? 'rgba(120,110,100,0.34)' : 'rgba(255,255,255,0.6)'; c.lineWidth = 1.4;
        c.beginPath(); c.moveTo(100, y + 34); c.quadraticCurveTo(50, y + 20, 4, y - 14); c.stroke();
        c.beginPath(); c.moveTo(100, y + 34); c.quadraticCurveTo(150, y + 20, 196, y - 14); c.stroke();
      }
      c.restore();
      c.strokeStyle = '#ffffff'; c.lineWidth = 5; c.beginPath(); c.moveTo(100, 252); c.lineTo(95, 20); c.stroke();
    });
    c.fillStyle = '#ffffff'; c.fillRect(972, 512, 52, 60);

    // điểm trong suốt: tô màu xanh lá trung bình để mép lá không bị viền đen khi thu nhỏ
    var img = c.getImageData(0, 0, 1024, 1024), d = img.data;
    for (i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 8) {
        var p = i / 4, feather = (p % 1024) >= 768 && p >= 512 * 1024 && p < 768 * 1024;
        d[i] = feather ? 235 : 82; d[i + 1] = feather ? 235 : 118; d[i + 2] = feather ? 235 : 38;
      }
    }
    return texture(function () {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    }, gl.CLAMP_TO_EDGE);
  }

  // ảnh nhiễu 256 x 256 lặp được: R = mây nhiễu, G = nhiễu hạt, BA = độ dốc (làm gợn sóng)
  function makeNoise() {
    var N = 256, h = new Float32Array(N * N), x, y, o, i;
    var amp = 0.5;
    for (o = 4; o <= 64; o *= 2) {
      var g = [];
      for (i = 0; i < o * o; i++) g.push(R());
      for (y = 0; y < N; y++) for (x = 0; x < N; x++) {
        var fx = x * o / N, fy = y * o / N, ix = Math.floor(fx), iy = Math.floor(fy);
        fx -= ix; fy -= iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
        var jx = (ix + 1) % o, jy = (iy + 1) % o;
        h[y * N + x] += amp * ((g[iy * o + ix] * (1 - fx) + g[iy * o + jx] * fx) * (1 - fy) +
          (g[jy * o + ix] * (1 - fx) + g[jy * o + jx] * fx) * fy);
      }
      amp *= 0.55;
    }
    var out = new Uint8Array(N * N * 4);
    for (y = 0; y < N; y++) for (x = 0; x < N; x++) {
      i = y * N + x;
      var dx = h[y * N + (x + 1) % N] - h[y * N + (x + N - 1) % N], dy = h[(y + 1) % N * N + x] - h[(y + N - 1) % N * N + x];
      out[i * 4] = Math.max(0, Math.min(255, (h[i] - 0.15) * 300));
      out[i * 4 + 1] = R() * 255;
      out[i * 4 + 2] = Math.max(0, Math.min(255, 128 + dx * 1500));
      out[i * 4 + 3] = Math.max(0, Math.min(255, 128 + dy * 1500));
    }
    return texture(function () {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, out);
    }, gl.REPEAT);
  }

  // ---------- Shader ----------
  var HEAD = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n' +
    'uniform vec3 uSunCol,uAmb,uFog,uEye;uniform float uTime,uRaw,uClip;' +
    'const vec3 SUN=vec3(0.609,0.711,-0.352);' +
    // uRaw = 1: đang vẽ vào ảnh phản chiếu, giữ ánh sáng gốc
    'vec3 tone(vec3 c){if(uRaw>0.5)return sqrt(c*0.4);c*=0.78;c=(c*(2.51*c+0.03))/(c*(2.43*c+0.59)+0.14);return pow(clamp(c,0.0,1.0),vec3(0.4545));}' +
    'vec3 finish(vec3 c,vec3 w){vec3 d=w-uEye;float l=length(d);d/=l;' +
    'float f=1.0-exp(-pow(l*0.0135,2.0));float s=pow(max(dot(d,SUN),0.0),5.0);' +
    'return tone(mix(c,uFog+uSunCol*s*0.3,f));}\n';
  var VARY = 'varying vec3 vW,vN,vC;varying vec2 vUv;varying float vS;';
  var VERT = 'attribute vec3 aPos,aNor,aCol;attribute vec2 aUv;attribute float aSway;' +
    'uniform mat4 uVP,uM;uniform float uT,uBend,uShell;' + VARY +
    'void main(){vec3 p=aPos+aNor*uShell;p.x-=uShell*uShell*1.2;p.y+=uBend*aSway*aSway;' +
    'vec4 w=uM*vec4(p,1.0);vN=normalize(mat3(uM[0].xyz,uM[1].xyz,uM[2].xyz)*aNor);' +
    'if(uBend==0.0){float q=aPos.x*0.45+aPos.z*0.7;w.z+=(sin(uT*1.1+q)+0.5*sin(uT*2.3+q*2.0))*aSway*0.16;w.x+=sin(uT*0.9+q*1.3)*aSway*0.1;}' +
    'vW=w.xyz;vC=aCol;vUv=aUv;vS=aSway;gl_Position=uVP*w;}';

  var FRAG = {
    // lá, cỏ, thân cây, lông vũ
    leaf: 'uniform sampler2D uAtlas;uniform vec3 uTint;uniform float uBake;' + VARY +
      'void main(){if(uClip>0.5&&vW.y<0.0)discard;vec4 t=texture2D(uAtlas,vUv,-0.6);' +
      'float l=length(vW-uEye);float a=t.a*(1.0+l*0.012);if(a<0.38)discard;\n' +
      '#ifdef DERIV\na=clamp((a-0.5)/max(fwidth(a),0.001)+0.5,0.0,1.0);if(a<0.05)discard;\n#else\na=1.0;\n#endif\n' +
      'vec3 al=t.rgb*t.rgb*vC*uTint;vec3 n=normalize(vN),v=normalize(vW-uEye);float d=dot(n,SUN);' +
      'float tr=pow(max(dot(v,SUN),0.0),2.0)*0.75+0.18;' +                         // nắng xuyên qua lá
      'if(uBake>0.5){gl_FragColor=vec4(sqrt(clamp(al*(0.5+1.1*max(d,0.0)+0.35*n.y),0.0,1.0)),1.0);return;}' +
      'vec3 c=al*(uSunCol*(max(d,0.0)*0.95+max(0.35-d*0.35,0.0)*tr)+uAmb*(0.6+0.4*n.y));' +
      'gl_FragColor=vec4(finish(c,vW),a);}',
    // bờ sông: đất, cỏ, đốm nắng
    ground: 'uniform sampler2D uNoise;uniform float uOff;' + VARY +
      'void main(){if(uClip>0.5&&vW.y<-0.05)discard;vec2 p=vec2(vW.x+uOff,vW.z);' +
      'vec4 a=texture2D(uNoise,p/8.0),b=texture2D(uNoise,p/2.0),e=texture2D(uNoise,p/32.0);' +
      'vec3 g=mix(vec3(0.045,0.11,0.018),vec3(0.11,0.2,0.035),b.r*0.7+a.r*0.3);g*=0.75+0.5*b.g;' +
      'vec3 s=mix(vec3(0.10,0.075,0.045),vec3(0.3,0.25,0.17),b.r);' +
      'float k=smoothstep(0.1,0.4,vW.y+(a.r-0.5)*0.35);vec3 al=mix(s*(vW.y<0.05?0.55:1.0),g,k);' +
      'vec3 n=normalize(vN+vec3(b.b-0.5,0.0,b.a-0.5)*0.9);' +
      'float sh=smoothstep(0.42,0.6,e.r*0.6+a.r*0.4);' +
      'vec3 c=al*vC*(uSunCol*max(dot(n,SUN),0.0)*(0.25+1.1*sh)+uAmb*0.9);gl_FragColor=vec4(finish(c,vW),1.0);}',
    // ống kim loại sơn xanh, bóng, có vệt ố và rêu
    pipe: 'uniform sampler2D uNoise;uniform float uFade;' + VARY +
      'void main(){if(uClip>0.5&&vW.y<0.0)discard;vec4 m=texture2D(uNoise,vec2(vUv.x*2.0,vW.y*0.12)),b=texture2D(uNoise,vec2(vUv.x*3.0,vW.y*0.5));' +
      'if(b.g*0.6+m.r*0.4<uFade)discard;' +
      'vec3 n=normalize(vN+vec3(b.b-0.5,0.0,b.a-0.5)*0.10),v=normalize(vW-uEye);if(dot(n,v)>0.15)n=-n;vec3 r=reflect(v,n);' +
      'float dirt=smoothstep(0.45,0.8,m.r*0.65+b.r*0.35);float wet=1.0-smoothstep(0.0,1.1,vW.y+b.r*0.5-0.2);' +
      'vec3 al=vC*mix(vec3(0.02,0.36,0.07),vec3(0.025,0.15,0.035),dirt*0.75);al=mix(al,vec3(0.02,0.055,0.015),wet*0.8);' +
      'vec4 w=texture2D(uNoise,r.xz*0.35+vec2(r.y*0.3,0.0));' +
      'vec3 env=mix(vec3(0.03,0.085,0.02),uFog*1.25,smoothstep(0.05,0.6,r.y+w.r*0.5-0.2));' +
      'float fr=0.05+0.95*pow(1.0-max(dot(n,-v),0.0),4.0);float gl=1.0-dirt*0.55;' +
      'vec3 c=al*(uSunCol*max(dot(n,SUN)*0.85+0.15,0.0)+uAmb*(0.75+0.25*n.y))+env*fr*gl*0.8;' +
      'vec3 key=normalize(vec3(-0.45,0.55,-0.7));' +                                // vệt sáng dọc thân ống
      'c+=uSunCol*(pow(max(dot(r,SUN),0.0),60.0)*1.6+pow(max(dot(r,key),0.0),26.0)*0.42)*gl;' +
      'gl_FragColor=vec4(finish(c,vW),1.0);}',
    // lông tơ: vẽ nhiều lớp vỏ chồng lên nhau
    fur: 'uniform sampler2D uNoise;uniform float uLayer;' + VARY +
      'void main(){if(uClip>0.5&&vW.y<0.0)discard;float h=texture2D(uNoise,vUv,-1.5).g;if(h<uLayer*0.92)discard;' +
      'vec3 n=normalize(vN),v=normalize(vW-uEye);float d=dot(n,SUN);' +
      'vec3 al=vC*(0.3+0.75*uLayer)*(0.75+0.45*h);float rim=pow(1.0-max(dot(n,-v),0.0),3.0);' +
      'vec3 c=al*(uSunCol*max(d*0.55+0.45,0.0)+uAmb*(0.9+0.4*n.y))+vC*uSunCol*rim*0.22;gl_FragColor=vec4(finish(c,vW),1.0);}',
    water: 'uniform sampler2D uNoise,uRefl;uniform float uOff,uHasRefl;uniform vec2 uRes;' + VARY +
      'void main(){vec2 p=vec2(vW.x+uOff,vW.z);vec3 e=vW-uEye;float l=length(e);vec3 v=e/l;' +
      'vec4 a=texture2D(uNoise,p/16.0+vec2(uTime*0.021,uTime*0.008)),b=texture2D(uNoise,p/8.0+vec2(uTime*0.05,-uTime*0.022)),' +
      'd=texture2D(uNoise,p*3.0/32.0+vec2(uTime*0.035,uTime*0.03));' +
      'vec2 w=(a.ba+b.ba+d.ba-1.5);vec3 n=normalize(vec3(w.x*0.55,1.0,w.y*0.55));' +
      'float fr=0.03+0.97*pow(1.0-max(dot(n,-v),0.0),5.0);vec3 r=reflect(v,n);r.y=abs(r.y);' +
      'vec3 env=mix(vec3(0.03,0.08,0.03),uFog,smoothstep(0.12,0.65,r.y+a.r*0.25));' +
      'if(uHasRefl>0.5){vec2 q=gl_FragCoord.xy/uRes+w*vec2(0.055,0.09)/(1.0+l*0.05);vec3 t=texture2D(uRefl,clamp(q,0.002,0.998)).rgb;env=t*t*2.5;}' +
      'float dep=clamp(vC.r,0.0,1.0);' +                                              // 0 sát bờ, 1 giữa dòng
      'vec3 body=mix(vec3(0.07,0.17,0.10),vec3(0.006,0.135,0.15),smoothstep(0.0,0.55,dep+(a.r-0.5)*0.25));' +
      'body*=(uSunCol*0.62+uAmb*0.75)*(0.75+0.6*b.r);' +
      'vec3 c=mix(body,env,clamp(fr*0.95+0.07,0.0,1.0));' +
      'c+=uSunCol*(pow(max(dot(r,SUN),0.0),240.0)*3.5+pow(max(dot(r,SUN),0.0),24.0)*0.10);' +
      'float fo=smoothstep(0.64,0.9,b.r*0.55+d.r*0.45+(1.0-smoothstep(0.0,0.13,dep))*0.24);c=mix(c,(uSunCol*0.5+uAmb)*0.55,fo*0.55);' +
      'gl_FragColor=vec4(finish(c,vW),1.0);}',
    sky: 'varying vec2 vP;uniform vec3 uRight,uUp,uFwd,uTop;uniform vec2 uTan;uniform sampler2D uNoise;' +
      'void main(){vec3 d=normalize(uFwd+uRight*vP.x*uTan.x+uUp*vP.y*uTan.y);if(uClip>0.5)d.y=-d.y;float s=max(dot(d,SUN),0.0);' +
      'vec3 c=mix(uFog,uTop,smoothstep(0.08,0.75,d.y));vec2 q=d.xz/(abs(d.y)+0.25);' +
      'float cl=texture2D(uNoise,q*0.13+uTime*0.002).r;c=mix(c,uFog*1.15,smoothstep(0.45,0.8,cl)*0.6*smoothstep(0.1,0.4,d.y));' +
      'c+=uSunCol*(pow(s,5.0)*0.3+pow(s,90.0)*1.2);gl_FragColor=vec4(tone(c),1.0);}',
    // đốm mềm: 0 tròn mờ, 1 vòng bọt nước, 2 tia nắng, 3 giọt nước / hạt
    soft: 'varying vec2 vP;uniform vec4 uCol;uniform float uKind;' +
      'void main(){float d=length(vP),a;if(uKind<0.5)a=pow(max(1.0-d,0.0),1.6);' +
      'else if(uKind<1.5)a=smoothstep(0.62,0.72,d)*(1.0-smoothstep(0.74,1.0,d))*(0.6+0.4*sin(atan(vP.y,vP.x)*9.0+uTime*2.0));' +
      'else if(uKind<2.5)a=pow(max(1.0-abs(vP.x),0.0),2.0)*smoothstep(-1.0,0.2,vP.y)*(1.0-smoothstep(0.5,1.0,vP.y));' +
      'else a=1.0-smoothstep(0.7,1.0,d);gl_FragColor=vec4(uCol.rgb,uCol.a*a);}'
  };
  var ATTR = ['aPos', 'aNor', 'aUv', 'aCol', 'aSway'], SIZE = [3, 3, 2, 3, 1];
  function program(vs, fs) {
    var p = gl.createProgram();
    [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function (s) {
      var sh = gl.createShader(s[0]);
      gl.shaderSource(sh, s[1]); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) || 'shader');
      gl.attachShader(p, sh);
    });
    ATTR.forEach(function (a, i) { gl.bindAttribLocation(p, i, a); });
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
    var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) { var name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
    return { p: p, u: u };
  }
  var DER = hasDeriv ? '#extension GL_OES_standard_derivatives : enable\n#define DERIV\n' : '';
  var P = {};
  ['leaf', 'ground', 'pipe', 'fur', 'water'].forEach(function (k) { P[k] = program(VERT, (k === 'leaf' ? DER : '') + HEAD + FRAG[k]); });
  P.sky = program('attribute vec3 aPos;varying vec2 vP;void main(){vP=aPos.xy;gl_Position=vec4(aPos.xy,0.9999,1.0);}', HEAD + FRAG.sky);
  P.soft = program('attribute vec3 aPos;varying vec2 vP;uniform mat4 uVP,uM;void main(){vP=aPos.xy;gl_Position=uVP*uM*vec4(aPos,1.0);}', HEAD + FRAG.soft);

  // ---------- Dựng hình ----------
  function Mesh() { this.v = []; }
  Mesh.prototype = {
    vert: function (p, n, uv, c, s) { this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1], c[0], c[1], c[2], s || 0); },
    done: function () {
      var b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.v), gl.STATIC_DRAW);
      var n = this.v.length / 12; this.v = null;
      return { b: b, n: n };
    },
    // tấm ảnh: tâm c, hai cạnh nửa a (ngang) và b (dọc)
    card: function (c, a, b, n, t, col, colLow, s0, s1) {
      var me = this;
      function q(i, j) {
        me.vert([c[0] + a[0] * i + b[0] * j, c[1] + a[1] * i + b[1] * j, c[2] + a[2] * i + b[2] * j], n,
          [i < 0 ? t[0] : t[2], j < 0 ? t[3] : t[1]], j < 0 ? colLow : col, j < 0 ? s0 : s1);
      }
      q(-1, -1); q(1, -1); q(1, 1); q(-1, -1); q(1, 1); q(-1, 1);
    },
    // ống cong nối hai điểm
    tube: function (p0, p1, r0, r1, t, col, n) {
      var d = norm([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]);
      var a = norm(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), b = cross(d, a), me = this;
      function q(j, k) {
        var w = j / n * 6.2832, c = Math.cos(w), s = Math.sin(w), r = k ? r1 : r0, o = k ? p1 : p0;
        var m = [a[0] * c + b[0] * s, a[1] * c + b[1] * s, a[2] * c + b[2] * s];
        var u = Math.abs((j / n * 2) % 2 - 1);
        me.vert([o[0] + m[0] * r, o[1] + m[1] * r, o[2] + m[2] * r], m, [t[0] + (t[2] - t[0]) * u, k ? t[1] : t[3]], col);
      }
      for (var j = 0; j < n; j++) { q(j, 0); q(j + 1, 0); q(j + 1, 1); q(j, 0); q(j + 1, 1); q(j, 1); }
    },
    ball: function (c, r, col, n, t, uvs, lump) {
      var m = Math.ceil(n * 0.6), me = this;
      function q(i, j) {
        var a = Math.PI * i / m, b = 2 * Math.PI * (j % n) / n;
        var u = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)];
        var k = lump ? 1 + lump * Math.sin(u[0] * 5 + c[0]) * Math.cos(u[2] * 4 + u[1] * 3) : 1;
        var uv = t ? [t[0] + (t[2] - t[0]) * Math.abs(j / n * 2 - 1), t[1] + (t[3] - t[1]) * i / m] : [j / n * uvs, i / m * uvs * 0.5];
        me.vert([c[0] + u[0] * r[0] * k, c[1] + u[1] * r[1] * k, c[2] + u[2] * r[2] * k],
          norm([u[0] / r[0], u[1] / r[1], u[2] / r[2]]), uv, col);
      }
      for (var i = 0; i < m; i++) for (var j = 0; j < n; j++) {
        q(i, j); q(i + 1, j); q(i + 1, j + 1); q(i, j); q(i + 1, j + 1); q(i, j + 1);
      }
    }
  };

  // mép sông mỗi bên (side = -1 trái, 1 phải); lặp lại sau LEN mét
  function edge(x, side) {
    var k = 2 * Math.PI / LEN;
    return 5.3 + 0.9 * Math.sin(x * k * 2 + side) + 0.55 * Math.sin(x * k * 5 + side * 2.3) + 0.25 * Math.sin(x * k * 11 + side) + 0.13 * Math.sin(x * k * 27 + side * 4);
  }
  var flatGround = false;
  function height(x, z) {
    if (flatGround) return 0;
    var side = z < 0 ? -1 : 1, d = Math.abs(z) - edge(x, side), k = 2 * Math.PI / LEN;
    if (d < 0) return Math.max(-1.3, d * 0.75);
    return 0.38 * (1 - Math.exp(-d * 2.2)) + d * 0.07 + Math.max(0, d - 7) * 0.22 +
      0.16 * Math.sin(x * k * 9 + z) * Math.min(1, d * 0.5);
  }

  var trees = [];
  function randDir() { var a = rr(0, 6.2832), y = rr(-1, 1), s = Math.sqrt(1 - y * y); return [Math.cos(a) * s, y, Math.sin(a) * s]; }

  // mảng sáng tối lớn trong tán lá, cho tán có khối
  function clump(x, y, z) {
    var v = Math.sin(x * 1.7 + y * 0.9) + Math.sin(y * 2.3 - z * 1.1) + Math.sin(z * 1.9 + x * 0.6);
    return 0.72 + 0.17 * v;
  }

  function puff(m, c, r, count, size, tint, t) {
    for (var i = 0; i < count; i++) {
      var d = randDir(); if (d[1] < -0.35) d[1] *= -0.6;
      var k = rr(0.55, 1), p = [c[0] + d[0] * r[0] * k, c[1] + d[1] * r[1] * k, c[2] + d[2] * r[2] * k];
      var f = norm([d[0] * 0.6 + rr(-0.5, 0.5) - 0.7, d[1] * 0.5 + rr(-0.3, 0.5), d[2] * 0.6 + rr(-0.5, 0.5)]);
      var a = norm(cross(f, [0.1, 1, 0.1])), b = cross(a, f), s = size * rr(0.75, 1.25), w = rr(0, 6.28);
      var ca = Math.cos(w) * s, sa = Math.sin(w) * s;
      var A = [a[0] * ca + b[0] * sa, a[1] * ca + b[1] * sa, a[2] * ca + b[2] * sa];
      var B = [b[0] * ca - a[0] * sa, b[1] * ca - a[1] * sa, b[2] * ca - a[2] * sa];
      var ao = (0.35 + 0.65 * k * k) * (0.68 + 0.36 * d[1]) * rr(0.85, 1.15) * clump(p[0], p[1], p[2]);
      var col = [tint[0] * ao, tint[1] * ao, tint[2] * ao];
      m.card(p, A, B, norm([d[0], d[1] + 0.35, d[2]]), t || T.leaf, col, col, 0.25, 0.25);
    }
  }
  var BARK = [0.8, 0.78, 0.74];
  function oak(m, x, z, h, dense) {
    var y = height(x, z) - 0.2, r = h * 0.045, lx = rr(-0.5, 0.5), lz = (z < 0 ? 1 : -1) * rr(0.2, 1);
    var top = [x + lx, y + h * 0.62, z + lz];
    m.tube([x, y, z], [x + lx * 0.4, y + h * 0.3, z + lz * 0.3], r * 1.5, r, T.bark, BARK, 8);
    m.tube([x + lx * 0.4, y + h * 0.3, z + lz * 0.3], top, r, r * 0.6, T.bark, BARK, 7);
    var g = rr(0.8, 1.15), tint = [g * rr(0.8, 1.2), g, g * 0.85];
    for (var i = 0; i < 5; i++) {
      var a = i * 1.257 + rr(-0.4, 0.4), s = h * 0.24, c = [top[0] + Math.cos(a) * s, top[1] + rr(-0.05, 0.16) * h, top[2] + Math.sin(a) * s];
      m.tube([x + lx * 0.7, y + h * 0.42, z + lz * 0.7], c, r * 0.5, r * 0.15, T.bark, BARK, 5);
      puff(m, c, [h * 0.21, h * 0.16, h * 0.21], dense, h * 0.15, tint);
    }
    puff(m, [top[0], top[1] + h * 0.2, top[2]], [h * 0.24, h * 0.18, h * 0.24], dense, h * 0.15, tint);
    trees.push([x, z, h * 0.45]);
  }
  function willow(m, x, z, h) {
    var y = height(x, z) - 0.2, toward = z < 0 ? 1 : -1;
    var top = [x + rr(-0.4, 0.4), y + h * 0.66, z + toward * h * 0.13];
    m.tube([x, y, z], [x, y + h * 0.3, z + toward * 0.2], h * 0.075, h * 0.05, T.bark, BARK, 9);
    m.tube([x, y + h * 0.3, z + toward * 0.2], top, h * 0.05, h * 0.03, T.bark, BARK, 7);
    var tint = [0.8, 0.95, 0.5], i, j;
    puff(m, [top[0], top[1] + h * 0.1, top[2]], [h * 0.3, h * 0.19, h * 0.3], 44, h * 0.13, [0.75, 0.92, 0.5]);
    for (i = 0; i < 96; i++) {
      var a = i * 2.39996, rad = h * (0.13 + 0.3 * Math.sqrt((i + 0.5) / 96)), cs = Math.cos(a), sn = Math.sin(a);
      var wd = h * rr(0.07, 0.11), yt = top[1] + h * (0.26 - 0.5 * Math.pow(rad / h, 1.3)) + rr(-0.2, 0.2);
      var gx = top[0] + cs * rad, gz = top[2] + sn * rad;
      if (Math.abs(gz) < 4.3) continue;           // chừa đường bay
      var yb = Math.max(0.15, height(gx, gz) + 0.3) + Math.pow(R(), 1.5) * h * 0.25, yaw = a + 1.57 + rr(-0.7, 0.7);
      var ax = Math.cos(yaw) * wd, az = Math.sin(yaw) * wd, ao = (0.2 + 0.85 * rad / (h * 0.43)) * rr(0.65, 1.15) * clump(gx * 1.6, 0, gz * 1.6), n = norm([cs, 0.55, sn]);
      var K = 4, pr = null;
      for (j = 0; j <= K; j++) {
        var f = j / K, out = h * 0.1 * (1 - Math.pow(1 - f, 2.2)), yy = yt + (yb - yt) * Math.pow(f, 1.25);
        var sh = ao * (1.15 - 0.45 * f), cur = { p: [gx + cs * out, yy, gz + sn * out], v: T.willow[1] + (T.willow[3] - T.willow[1]) * f, c: [tint[0] * sh, tint[1] * sh, tint[2] * sh], s: f * f * 2.4 };
        if (pr) {
          var q = function (o, e) { m.vert([o.p[0] + ax * e, o.p[1], o.p[2] + az * e], n, [e < 0 ? T.willow[0] : T.willow[2], o.v], o.c, o.s); };
          q(pr, -1); q(pr, 1); q(cur, 1); q(pr, -1); q(cur, 1); q(cur, -1);
        }
        pr = cur;
      }
    }
    trees.push([x, z, h * 0.5]);
  }
  function tuft(m, x, z, w, h, t, tint, lite) {
    var y = height(x, z), a = rr(0.9, 2.2), lo = [tint[0] * 0.4, tint[1] * 0.4, tint[2] * 0.4];
    if (lite) inChunk(x).grass.card([x, y + h * 1.15, z], [0, 0, w * 1.4], [0, h * 1.25, 0], [0, 0.95, -0.3], t, tint, lo, 0, h * 0.7);
    for (var i = 0; i < 2; i++) {
      var b = a + i * 1.4;
      m.card([x, y + h * 0.92, z], [Math.cos(b) * w, 0, Math.sin(b) * w], [0, h, 0], [0, 0.95, -0.3], t, tint, lo, 0, h * 0.7);
    }
  }

  var chunks = [], i, s, side;
  for (i = 0; i < NSUB; i++) chunks.push({ leaf: new Mesh(), far: new Mesh(), ground: new Mesh(), water: new Mesh(), trees: new Mesh(), grass: new Mesh() });
  function inChunk(x) { return chunks[Math.floor(((x % LEN) + LEN) % LEN / SUB)]; }

  function treeCard(kind, x, z, h, shade) {
    var k = h / 10, u = (kind % 4) / 4, v = kind < 4 ? 0 : 0.5, e = 0.004, c = [shade, shade, shade];
    inChunk(x).trees.card([x, height(x, z) - 0.2 + 6.5 * k, z], [0, 0, 7 * k], [0, 7 * k, 0], norm([0.1, 1, -0.2]),
      [u + e, v + 0.5 - e, u + 0.25 - e, v + e], c, c, 0, 0.5);
  }

  for (s = 0; s < 2; s++) {
    side = s ? 1 : -1;
    // liễu rủ sát mép nước, xen kẽ hai bên
    for (i = 0; i < 5; i++) {
      var wx = i * LEN / 5 + 5 + s * 9.5 + rr(-2, 2);
      var wz = side * (edge(wx, side) + rr(2.2, 3.6)), wh = rr(7.5, 10);
      willow(inChunk(wx).leaf, wx, wz, wh); treeCard(s + (i % 2) * 2, wx, wz, wh, rr(0.6, 0.85));
    }
    for (i = 0; i < 9; i++) {
      var ox = i * LEN / 9 + rr(0, 7), oz = edge(ox, side) + rr(4.5, 9);
      var oh = rr(8, 12.5);
      oak(inChunk(ox).leaf, ox, side * oz, oh, 17); treeCard(4 + i % 3, ox, side * oz, oh, rr(0.85, 1.1));
    }
    // rừng phía sau: cây to, ít chi tiết
    for (i = 0; i < 24; i++) {
      var fx = (i + R()) * LEN / 24, fz = side * rr(14, 27), fh = rr(11, 17), fy = height(fx, fz);
      var g = rr(0.55, 0.9), fm = inChunk(fx).far;
      treeCard(7, fx, fz, fh, g * 1.15);
      fm.tube([fx, fy - 0.5, fz], [fx, fy + fh * 0.5, fz], 0.4, 0.25, T.bark, [0.6, 0.6, 0.55], 5);
      puff(fm, [fx, fy + fh * 0.58, fz], [fh * 0.32, fh * 0.42, fh * 0.32], 34, fh * 0.17, [g * rr(0.8, 1.1), g, g * 0.8]);
    }
    for (i = 0; i < 62; i++) {
      var bx = rr(0, LEN), bz = side * (edge(bx, side) + 0.5 + Math.pow(R(), 1.5) * 11), bs = rr(0.55, 1.25), bt = rr(0.6, 1.05);
      for (var k = 0; k < 4; k++) tuft(inChunk(bx).leaf, bx + rr(-0.6, 0.6) * bs, bz + rr(-0.5, 0.5) * bs, bs, bs * 0.5, T.bush, [bt, bt, bt * 0.9], k === 0);
    }
    for (i = 0; i < 900; i++) {
      var tx = rr(0, LEN), tz = side * (edge(tx, side) + 0.02 + Math.pow(R(), 2) * 9), ts = rr(0.3, 0.62), fl = R() < 0.18, tt = rr(0.5, 0.95);
      tuft(inChunk(tx).leaf, tx, tz, ts * 1.15, ts * (fl ? 0.72 : 0.62), fl ? T.flower : T.grass, [tt, tt, tt], i % 3 === 0);
    }
    for (i = 0; i < 20; i++) {
      var rx = rr(0, LEN), rz = side * (edge(rx, side) + rr(-0.7, 0.35)), rs = rr(0.2, 0.62), rc = rr(0.8, 1.2);
      inChunk(rx).leaf.ball([rx, height(rx, rz) + rs * 0.15, rz], [rs * 1.25, rs * 0.7, rs], [rc, rc * 1.06, rc], 9, T.bark, 0, 0.16);
    }
    // bèo súng
    for (i = 0; i < 26; i++) {
      var lx = rr(0, LEN), lz = side * (edge(lx, side) - rr(0.5, 1.6)), lr = rr(0.16, 0.34), lm = inChunk(lx).leaf, la = rr(0, 6);
      for (var lj = 0; lj < 9; lj++) {
        [[0, 0], [lj, 1], [lj + 1, 1]].forEach(function (e) {
          var w = la + e[0] * 0.64;
          lm.vert([lx + Math.cos(w) * lr * e[1], 0.03, lz + Math.sin(w) * lr * e[1]], [0, 1, 0], T.white, e[1] ? [0.13, 0.3, 0.06] : [0.08, 0.19, 0.05]);
        });
      }
    }
  }

  // mặt đất và mặt nước theo lưới
  (function () {
    var D = [-7, -2.4, -0.8, -0.25, 0, 0.2, 0.5, 1.1, 2.2, 4, 6.5, 10, 16, 26, 42];
    function gv(m, x, side, d) {
      var e = edge(x, side), z = side * (e + d), y = height(x, z), q = 0.25;
      var n = norm([height(x - q, z) - height(x + q, z), 2 * q, height(x, z - q) - height(x, z + q)]), ao = 1;
      trees.forEach(function (t) {
        var dx = Math.abs(t[0] - ((x % LEN) + LEN) % LEN); dx = Math.min(dx, LEN - dx);
        var r = Math.sqrt(dx * dx + (t[1] - z) * (t[1] - z)) / t[2];
        if (r < 1) ao *= 0.5 + 0.5 * r;
      });
      ao = Math.max(0.3, ao);
      m.vert([x, y, z], n, [0, 0], [ao, ao, ao]);
    }
    for (var c = 0; c < NSUB; c++) for (var i = 0; i < 12; i++) {
      var x0 = c * SUB + i * SUB / 12, x1 = x0 + SUB / 12, s, j;
      for (s = -1; s <= 1; s += 2) for (j = 0; j < D.length - 1; j++) {
        var m = chunks[c].ground;
        gv(m, x0, s, D[j]); gv(m, x1, s, D[j]); gv(m, x1, s, D[j + 1]);
        gv(m, x0, s, D[j]); gv(m, x1, s, D[j + 1]); gv(m, x0, s, D[j + 1]);
      }
      if (i % 2) continue;
      var X1 = x0 + SUB / 6, wm = chunks[c].water;
      var wv = function (x, j) {
        var z = -7.5 + j * 1.25, d = (edge(x, z < 0 ? -1 : 1) - Math.abs(z)) / 4.5;
        wm.vert([x, 0, z], [0, 1, 0], [0, 0], [Math.max(0, d), 0, 0]);
      };
      for (j = 0; j < 12; j++) { wv(x0, j); wv(X1, j); wv(X1, j + 1); wv(x0, j); wv(X1, j + 1); wv(x0, j + 1); }
    }
  })();
  chunks.forEach(function (c) { for (var k in c) c[k] = c[k].done(); });

  // ống: miệng ở y = 0, thân kéo xuống; ống trên thì lật ngược
  var pipeMesh = (function () {
    var m = new Mesh(), N = 40, W = [1, 1, 1];
    // đường viền mặt cắt: [bán kính, cao độ]
    var prof = [[0.95, -16], [0.95, -3.2], [1.04, -3.15], [1.04, -2.9], [0.95, -2.85], [0.95, -0.78], [1.1, -0.72], [1.15, -0.64], [1.15, -0.08], [1.1, 0], [0.9, 0], [0.84, -0.08], [0.8, -2.2]];
    for (var i = 0; i < prof.length - 1; i++) {
      var a = prof[i], b = prof[i + 1], nr = b[1] - a[1], ny = a[0] - b[0], col = i >= 11 ? [0.18, 0.18, 0.18] : W;
      for (var j = 0; j < N; j++) {
        var v = function (q, e) { var w = (j + e) / N * 6.2832, c = Math.cos(w), s = Math.sin(w); m.vert([c * q[0], q[1], s * q[0]], norm([c * nr, ny, s * nr]), [(j + e) / N, 0], col); };
        v(a, 0); v(a, 1); v(b, 1); v(a, 0); v(b, 1); v(b, 0);
      }
    }
    for (i = 0; i < 12; i++) {                    // bu lông quanh miệng ống
      var w = i / 12 * 6.2832;
      m.ball([Math.cos(w) * 1.15, -0.36, Math.sin(w) * 1.15], [0.055, 0.055, 0.055], [1.1, 1.1, 1.1], 7, null, 1);
    }
    return m.done();
  })();

  // chim
  var furMesh, faceMesh, wingMesh, tailMesh;
  (function () {
    // thân là một khối liền hình giọt nước: [x, bán kính, tâm y] từ đuôi tới mỏ
    var PROF = [[-0.62, 0.02, 0.03], [-0.52, 0.13, 0.03], [-0.38, 0.25, 0.015], [-0.2, 0.345, 0], [0, 0.385, 0], [0.18, 0.37, 0.03],
      [0.32, 0.318, 0.085], [0.43, 0.285, 0.13], [0.54, 0.262, 0.155], [0.64, 0.215, 0.165], [0.72, 0.13, 0.16], [0.755, 0.01, 0.155]];
    function prof(x) {
      for (var i = 1; i < PROF.length - 1 && PROF[i][0] < x; i++) { /* tìm đoạn */ }
      var a = PROF[i - 1], b = PROF[i], f = Math.max(0, Math.min(1, (x - a[0]) / (b[0] - a[0])));
      f = f * f * (3 - 2 * f) * 0.5 + f * 0.5;
      return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    }
    function surf(x, w) {                         // w = 0: đỉnh lưng, PI: bụng
      var q = prof(x), e = 0.012, k = (prof(x + e)[0] - prof(x - e)[0]) / (2 * e), c = Math.cos(w), s = Math.sin(w);
      return { p: [x, q[1] + c * q[0], s * q[0] * 1.03], n: norm([-Math.max(-3, Math.min(3, k)), c, s]) };
    }
    function plume(x, w) {                        // lưng vàng ô-liu, đầu và ức vàng tươi, bụng nhạt
      var back = Math.max(0, Math.cos(w)), belly = Math.max(0, -Math.cos(w)), head = Math.max(0, Math.min(1, (x - 0.25) * 4));
      var c = mix3([1.0, 0.5, 0.012], [0.82, 0.41, 0.014], back * (1 - head));
      c = mix3(c, [1.1, 0.62, 0.015], head);
      return mix3(c, [0.86, 0.62, 0.24], belly * (1 - head) * 0.8);
    }
    var m = new Mesh(), N = 30, K0 = 26, i, j;
    for (i = 0; i < K0; i++) for (j = 0; j < N; j++) {
      var bv = function (a, b) {
        var x = -0.62 + 1.375 * (0.5 - 0.5 * Math.cos(Math.PI * a / K0)), w = b / N * 6.2832, q = surf(x, w), ao = 0.72 + 0.28 * Math.cos(w);
        var c = plume(x, w);
        m.vert(q.p, q.n, [x * 0.62, b / N * 1.0], [c[0] * ao, c[1] * ao, c[2] * ao]);
      };
      bv(i, j); bv(i + 1, j); bv(i + 1, j + 1); bv(i, j); bv(i + 1, j + 1); bv(i, j + 1);
    }
    furMesh = m.done();

    m = new Mesh();
    var K = [0.006, 0.006, 0.008];
    // lông phủ thân: xếp lớp như vảy, hướng về đuôi
    function scale(x, w, len, wid, lift, k) {
      var q = surf(x, w), n = q.n, d = norm([-1, 0, 0]), dn = d[0] * n[0];
      d = norm([d[0] - n[0] * dn, -n[1] * dn, -n[2] * dn]);
      var s = cross(n, d), t = T.feather, c = plume(x, w), ao = (0.72 + 0.28 * Math.cos(w)) * k;
      var v = function (f, e) {
        var h = 0.022 + lift * f - Math.abs(e) * 0.01, g = ao * (0.42 + 0.75 * f);
        m.vert([q.p[0] + d[0] * len * f + s[0] * wid * e + n[0] * h, q.p[1] + d[1] * len * f + s[1] * wid * e + n[1] * h, q.p[2] + d[2] * len * f + s[2] * wid * e + n[2] * h],
          norm([n[0] + s[0] * e * 0.5 + d[0] * 0.25, n[1] + s[1] * e * 0.5 + d[1] * 0.25, n[2] + s[2] * e * 0.5 + d[2] * 0.25]),
          [e < 0 ? t[0] : t[2], t[3] + (t[1] - t[3]) * f], [c[0] * g, c[1] * g, c[2] * g]);
      };
      v(0, -1); v(0, 1); v(1, 1); v(0, -1); v(1, 1); v(1, -1);
    }
    for (i = 0; i < 17; i++) {
      var sx = -0.5 + i * 0.062, cnt = Math.round(9 + prof(sx)[0] * 42), sz = sx > 0.3 ? 0.62 : 1;
      for (j = 0; j < cnt; j++) {
        var sw = (j + (i % 2) * 0.5 + rr(-0.22, 0.22)) / cnt * 6.2832;
        scale(sx + rr(-0.015, 0.015), sw, rr(0.12, 0.16) * sz, rr(0.04, 0.052) * sz, 0.022, rr(0.8, 1.18));
      }
    }
    [-1, 1].forEach(function (s) {
      m.ball([0.6, 0.235, s * 0.2], [0.05, 0.052, 0.036], [0.05, 0.03, 0.015], 12, T.white);
      m.ball([0.606, 0.238, s * 0.212], [0.04, 0.042, 0.032], K, 12, T.white);
      m.ball([0.618, 0.256, s * 0.24], [0.009, 0.01, 0.008], [1, 1, 1], 6, T.white);
      m.tube([-0.05, -0.33, s * 0.12], [-0.26, -0.4, s * 0.13], 0.018, 0.014, T.white, [0.35, 0.14, 0.05], 6);
      for (var t = -1; t <= 1; t++) m.tube([-0.26, -0.4, s * 0.13], [-0.4, -0.41, s * 0.13 + t * 0.045], 0.012, 0.005, T.white, [0.3, 0.12, 0.045], 5);
    });
    // mỏ hình nón hơi cong
    m.tube([0.71, 0.175, 0], [0.86, 0.15, 0], 0.062, 0.03, T.white, [0.55, 0.2, 0.03], 10);
    m.tube([0.86, 0.15, 0], [0.93, 0.125, 0], 0.03, 0.003, T.white, [0.4, 0.13, 0.02], 10);
    m.tube([0.7, 0.13, 0], [0.87, 0.118, 0], 0.045, 0.004, T.white, [0.36, 0.11, 0.02], 8);
    faceMesh = m.done();

    // một chiếc lông: gốc p, hướng d, dài len, rộng w
    function feather(m, p, d, len, w, col, lift, tip) {
      var side = norm(cross(d, [0, 1, 0])), K = 4, t = T.feather, shade = rr(0.86, 1.12);
      for (var i = 0; i < K; i++) {
        var q = function (f, e) {
          var y = p[1] + lift * f * (1 - f) * 2 - Math.abs(e) * 0.012;
          var pos = [p[0] + d[0] * len * f + side[0] * w * e, y, p[2] + d[2] * len * f + side[2] * w * e], k = (0.3 + 0.8 * f) * shade, dark = tip ? Math.max(0, Math.min(1, (f - 0.45) * 2.2)) : 0;
          var cc = mix3(col, [0.1, 0.045, 0.012], dark * (tip || 0));
          m.vert(pos, norm([side[0] * e * 0.35 - 0.2, 1, side[2] * e * 0.35]), [e < 0 ? t[0] : t[2], t[3] + (t[1] - t[3]) * f], [cc[0] * k, cc[1] * k, cc[2] * k], Math.max(0, pos[2]));
        };
        var a = i / K, b = (i + 1) / K;
        q(a, -1); q(a, 1); q(b, 1); q(a, -1); q(b, 1); q(b, -1);
      }
    }
    m = new Mesh();
    var f, a;
    for (i = 0; i < 16; i++) {
      f = i / 15; a = 0.05 + 1.3 * f * f;
      feather(m, [0.12 - f * 0.05, -0.012 + i * 0.002, 0.02 + f * 0.78], [-Math.cos(a), 0, Math.sin(a)], 0.56 + 0.4 * f, 0.088 - 0.016 * f, [0.9, 0.42, 0.014], 0.05, 0.85 * f);
    }
    for (i = 0; i < 15; i++) {
      f = i / 14; a = 0.05 + 1.25 * f * f;
      feather(m, [0.15 - f * 0.05, 0.03 + i * 0.002, 0.02 + f * 0.74], [-Math.cos(a), 0, Math.sin(a)], 0.38 + 0.12 * f, 0.07, [0.96, 0.48, 0.016], 0.07, 0.25);
    }
    for (i = 0; i < 16; i++) {
      f = i / 15; a = 0.1 + 1.2 * f * f;
      feather(m, [0.18 - f * 0.05, 0.065 + i * 0.002, 0.01 + f * 0.72], [-Math.cos(a), 0, Math.sin(a)], 0.25 + 0.05 * f, 0.055, [0.86, 0.45, 0.025], 0.07);
    }
    for (i = 0; i < 18; i++) {                    // hàng lông nhỏ sát mép trước cánh
      f = i / 17; a = 0.15 + 1.1 * f * f;
      feather(m, [0.2 - f * 0.05, 0.085 + i * 0.001, f * 0.7], [-Math.cos(a), 0, Math.sin(a)], 0.14, 0.038, [0.9, 0.5, 0.04], 0.1);
    }
    wingMesh = m.done();
    m = new Mesh();
    for (i = -3; i <= 3; i++) { a = i * 0.17; feather(m, [-0.42, 0.05 - Math.abs(i) * 0.012, i * 0.03], [-Math.cos(a), 0, Math.sin(a)], 0.56 - Math.abs(i) * 0.02, 0.07, [0.9, 0.44, 0.015], 0.05, 0.6); }
    tailMesh = m.done();
  })();
  var quad = (function () { var m = new Mesh(); m.card([0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], T.white, [1, 1, 1], [1, 1, 1], 0, 0); return m.done(); })();

  var atlas = makeAtlas(), noise = makeNoise();

  // ảnh phản chiếu mặt nước
  var RW = 640, RH = 360, rt = (function () {
    var tex = gl.createTexture(), fb = gl.createFramebuffer(), rb = gl.createRenderbuffer();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, RW, RH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(function (p) { gl.texParameteri(gl.TEXTURE_2D, p[0], p[1]); });
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, RW, RH);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex: tex, fb: fb, ok: ok };
  })();
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, atlas);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, noise);
  for (i = 0; i < 5; i++) gl.enableVertexAttribArray(i);

  // ---------- Chụp cây thành ảnh cho mức đồ hoạ nhẹ ----------
  function bakeTrees() {
    var W = 2048, H = 1024, tex = gl.createTexture(), fb = gl.createFramebuffer(), rb = gl.createRenderbuffer(), k;
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, W, H);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    gl.clearColor(0.28, 0.4, 0.14, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    F.sun = F.amb = F.fog = [1, 1, 1]; F.time = 0; F.raw = 0;
    flatGround = true;
    for (k = 0; k < 8; k++) {
      var m = new Mesh(), z = k % 2 ? 40 : -40;
      if (k < 4) willow(m, 0, z, 10);
      else if (k < 7) oak(m, 0, z, 10, 20);
      else { m.tube([0, -0.5, z], [0, 5, z], 0.3, 0.2, T.bark, [0.6, 0.6, 0.55], 6); puff(m, [0, 5.9, z], [3.3, 4.2, 3.3], 60, 1.6, [0.9, 1, 0.8]); }
      var g = m.done();
      // chiếu song song, nhìn theo +x: z -> ngang, y -> dọc, x -> sâu
      F.vp = new Float32Array([0, 0, 1 / 50, 0, 0, 1 / 7, 0, 0, 1 / 7, 0, 0, 0, -z / 7, -6.3 / 7, 0, 1]);
      F.eye = [-60, 5, z];
      gl.viewport(k % 4 * 512, k < 4 ? 0 : 512, 512, 512);
      use('leaf'); gl.uniform1f(cur.u.uBake, 1);
      draw(g, mat(0, 0, 0, 1, 1, 1));
      gl.uniform1f(cur.u.uBake, 0);
      gl.deleteBuffer(g.b); bound = null;
    }
    flatGround = false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb); gl.deleteRenderbuffer(rb);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, tex);
  }

  // ---------- Vẽ ----------
  var F = {}, cur = null;                        // F: thông số chung của khung hình
  function use(name) {
    cur = P[name];
    var u = cur.u;
    gl.useProgram(cur.p);
    if (u.uVP) gl.uniformMatrix4fv(u.uVP, false, F.vp);
    if (u.uSunCol) gl.uniform3fv(u.uSunCol, F.sun);
    if (u.uAmb) gl.uniform3fv(u.uAmb, F.amb);
    if (u.uFog) gl.uniform3fv(u.uFog, F.fog);
    if (u.uEye) gl.uniform3fv(u.uEye, F.eye);
    if (u.uTime) gl.uniform1f(u.uTime, F.time);
    if (u.uT) gl.uniform1f(u.uT, F.time);
    if (u.uRaw) gl.uniform1f(u.uRaw, F.raw);
    if (u.uClip) gl.uniform1f(u.uClip, F.raw);
    if (u.uOff) gl.uniform1f(u.uOff, F.off);
    if (u.uAtlas) gl.uniform1i(u.uAtlas, 0);
    if (u.uNoise) gl.uniform1i(u.uNoise, 1);
    if (u.uBend) gl.uniform1f(u.uBend, 0);
    if (u.uShell) gl.uniform1f(u.uShell, 0);
    if (u.uTint) gl.uniform3f(u.uTint, 1, 1, 1);
  }
  var bound = null;
  function draw(m, model) {
    if (!m.n) return;
    if (bound !== m.b) {
      bound = m.b;
      gl.bindBuffer(gl.ARRAY_BUFFER, m.b);
      for (var i = 0, o = 0; i < 5; i++) { gl.vertexAttribPointer(i, SIZE[i], gl.FLOAT, false, 48, o); o += SIZE[i] * 4; }
    }
    if (cur.u.uM) gl.uniformMatrix4fv(cur.u.uM, false, model);
    gl.drawArrays(gl.TRIANGLES, 0, m.n);
  }
  function soft(kind, model, col, alpha) {
    gl.uniform1f(cur.u.uKind, kind);
    gl.uniform4f(cur.u.uCol, col[0], col[1], col[2], alpha);
    draw(quad, model);
  }
  // tấm phẳng quay mặt về phía sau (máy quay luôn nhìn theo +x)
  function facing(x, y, z, sx, sy) { return new Float32Array([0, 0, sx, 0, 0, sy, 0, 0, 1, 0, 0, 0, x, y, z, 1]); }
  function flat(x, y, z, r) { return new Float32Array([r, 0, 0, 0, 0, 0, r, 0, 0, 1, 0, 0, x, y, z, 1]); }

  function eachChunk(key, ahead) {
    var first = Math.floor((F.dist - 8) / SUB);
    for (var i = 0; i < ahead; i++) {
      var k = first + i, c = chunks[((k % NSUB) + NSUB) % NSUB];
      draw(c[key], mat(Math.floor(k / NSUB) * LEN - F.dist, 0, 0, 1, 1, 1));
    }
  }

  function drawBird(g, shells) {
    var sq = g.bird.squash * 0.13, model = mul(mat(0, g.bird.y, g.birdZ, 1, 1, 1),
      mul(rot('y', -g.yaw), mul(rot('z', g.bird.rot), mat(0, 0, 0, 1 - sq, 1 + sq, 1 - sq))));
    use('fur');
    for (var i = 0; i < shells; i++) {
      var f = i / (shells - 1);
      gl.uniform1f(cur.u.uShell, f * 0.034); gl.uniform1f(cur.u.uLayer, f);
      draw(furMesh, model);
    }
    use('leaf');
    gl.uniform3f(cur.u.uTint, 1.5, 1.5, 1.5);     // bù sáng vì nắng chiếu từ phía trước mặt chim
    draw(faceMesh, model);
    gl.uniform3f(cur.u.uTint, 1.15, 1.15, 1.15);
    var tail = mul(model, rot('z', 0.25 - g.bird.rot * 0.2));
    draw(tailMesh, tail);
    var a = g.wing;                              // góc vỗ cánh: dương là giơ lên
    gl.uniform1f(cur.u.uBend, -0.16 - a * 0.14 + g.wingLag);
    for (var s = -1; s <= 1; s += 2) {
      // s < 0 là cánh trái (lật gương); nghiêng mép sau xuống để nhìn từ sau lưng thấy rõ mặt cánh
      draw(wingMesh, mul(model, mul(mat(0.05, 0.13, s * 0.27, 1, 1, s), mul(rot('x', -a), rot('z', 0.55)))));
    }
  }

  function world(g, q) {
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    var ahead = F.raw ? Math.min(4, q.ahead) : q.ahead, i;
    drawBird(g, F.raw ? 3 : q.shells);
    use('pipe');
    for (i = 0; i < g.pipes.length; i++) {
      var p = g.pipes[i], x = p.x - F.dist;
      if (x < -2.6 || x > 85) continue;
      // ống vừa bay qua thì tan dần, để không che mất con chim
      gl.uniform1f(cur.u.uFade, x < -0.6 ? (-0.6 - x) / 1.5 : 0);
      draw(pipeMesh, mat(x, p.y - p.gap / 2, 0, 1, 1, 1));
      draw(pipeMesh, mat(x, p.y + p.gap / 2, 0, 1, -1, 1));
    }
    if (F.a2c && !F.raw) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    use('leaf');
    if (q.lite) {
      eachChunk('grass', Math.min(3, ahead));
      gl.uniform1i(cur.u.uAtlas, 3); eachChunk('trees', ahead); gl.uniform1i(cur.u.uAtlas, 0);
    } else { eachChunk('leaf', ahead); eachChunk('far', ahead); }
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    use('ground'); eachChunk('ground', ahead);
    use('sky');
    gl.uniform3fv(cur.u.uRight, F.right); gl.uniform3fv(cur.u.uUp, F.up); gl.uniform3fv(cur.u.uFwd, F.fwd);
    gl.uniform3fv(cur.u.uTop, F.top); gl.uniform2f(cur.u.uTan, F.tan * 16 / 9, F.tan);
    draw(quad);
  }

  var MOODS = [                                  // ban ngày, hoàng hôn, đêm trăng
    { sun: [3.6, 3.15, 2.2], amb: [0.46, 0.62, 0.6], fog: [0.56, 0.76, 0.6], top: [0.22, 0.5, 0.78] },
    { sun: [3.5, 1.85, 0.85], amb: [0.58, 0.5, 0.6], fog: [0.92, 0.56, 0.36], top: [0.3, 0.27, 0.5] },
    { sun: [0.6, 0.85, 1.35], amb: [0.16, 0.25, 0.42], fog: [0.07, 0.15, 0.25], top: [0.015, 0.035, 0.1] }
  ];

  bakeTrees();
  return {
    levels: QUALITY.length,
    quality: function () { return quality; },
    setQuality: function (n) {
      quality = Math.max(0, Math.min(QUALITY.length - 1, n));
      canvas.width = QUALITY[quality].w; canvas.height = QUALITY[quality].w * 9 / 16;
      if (aniso) {
        gl.activeTexture(gl.TEXTURE0);
        gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, quality > 0 ? 1 : 4);
      }
    },
    /* g: time, dist, bird{y,rot,squash}, wing, wingLag, birdZ, yaw, pipes[{x,y,gap}], parts, mood, camY, shake, water */
    draw: function (g) {
      var q = QUALITY[quality], i, x;
      var m0 = Math.floor(g.mood), t = g.mood - m0, A = MOODS[m0 % 3], B = MOODS[(m0 + 1) % 3];
      F.sun = mix3(A.sun, B.sun, t); F.amb = mix3(A.amb, B.amb, t); F.fog = mix3(A.fog, B.fog, t); F.top = mix3(A.top, B.top, t);
      F.time = g.time % 1000; F.dist = g.dist; F.off = g.dist % 32;
      F.a2c = hasDeriv && gl.getParameter(gl.SAMPLES) > 1;

      // máy quay sau lưng, cao hơn chim một chút
      var eye = [-4.7, g.camY + 1.95 + Math.cos(g.time * 77) * g.shake, Math.sin(g.time * 90) * g.shake];
      var fwd = norm([9, g.camY * 0.9 + 0.55 - eye[1], 0]), right = norm(cross(fwd, [0, 1, 0])), up = cross(right, fwd);
      F.eye = eye; F.fwd = fwd; F.right = right; F.up = up; F.tan = Math.tan(0.5);
      var n = 0.25, f = 160, k = 1 / F.tan;
      var proj = new Float32Array([k * 9 / 16, 0, 0, 0, 0, k, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
      function d(a) { return -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]); }
      var view = new Float32Array([right[0], up[0], -fwd[0], 0, right[1], up[1], -fwd[1], 0, right[2], up[2], -fwd[2], 0, d(right), d(up), -d(fwd), 1]);
      var vp = mul(proj, view);

      var refl = q.reflect && rt.ok;
      if (refl) {
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fb); gl.viewport(0, 0, RW, RH);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        F.raw = 1; F.vp = mul(vp, mat(0, 0, 0, 1, -1, 1));
        // nhìn lên từ dưới mặt nước
        F.eye = [eye[0], -eye[1], eye[2]];
        world(g, q);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        F.eye = eye;
      }
      F.raw = 0; F.vp = vp;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      world(g, q);

      use('water');
      if (refl) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, rt.tex); }
      gl.uniform1i(cur.u.uRefl, refl ? 2 : 1);
      gl.uniform1f(cur.u.uHasRefl, refl ? 1 : 0); gl.uniform2f(cur.u.uRes, canvas.width, canvas.height);
      eachChunk('water', q.ahead);

      // các lớp mờ: bọt nước, bóng chim, sương, tia nắng, hạt bay
      gl.enable(gl.BLEND); gl.depthMask(false);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      use('soft');
      var lit = Math.min(1, F.sun[0] * 0.3 + 0.12), foam = [0.85 * lit, 0.95 * lit, 0.95 * lit];
      for (i = 0; i < g.pipes.length; i++) {
        x = g.pipes[i].x - F.dist;
        if (x < -1 || x > 40) continue;
        soft(1, flat(x, 0.03, 0, 1.5 + 0.08 * Math.sin(g.time * 3 + i)), foam, 0.5 * (1 - x / 40));
      }
      soft(0, flat(0, 0.035, g.birdZ, 0.95 - g.bird.y * 0.03), [0, 0.03, 0.04], 0.6);
      var fg = [Math.pow(F.fog[0] * 0.8, 0.45), Math.pow(F.fog[1] * 0.8, 0.45), Math.pow(F.fog[2] * 0.8, 0.45)];
      for (i = 5; i >= 0; i--) {
        x = 14 + i * 11 - F.dist % 11;
        soft(0, facing(x, 0.9, Math.sin(Math.floor((F.dist + x) / 11 + 0.5) * 2.1) * 4, 11, 2), fg, 0.2 * Math.min(1, (x - 3) / 9));
      }
      for (i = 0; i < g.parts.length; i++) {
        var p = g.parts[i], a = p.life / p.max;
        soft(3, facing(p.x - F.dist, p.y, p.z, p.size * (0.4 + 0.6 * a) * 0.5, p.size * (0.4 + 0.6 * a) * 0.5), [p.col[0] * (lit * 0.7 + 0.3), p.col[1] * (lit * 0.7 + 0.3), p.col[2] * (lit * 0.7 + 0.3)], Math.min(1, a * 1.6));
      }
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      var sc = [F.sun[0] * 0.28, F.sun[1] * 0.28, F.sun[2] * 0.28];
      for (i = 0; i < 5; i++) {
        x = 9 + i * 13 - F.dist % 13;
        var id = Math.floor((F.dist + x) / 13 + 0.5), z = Math.sin(id * 3.7) * 6 - 1;
        soft(2, mul(facing(x, 6.5, z, 1.5 + (id % 3) * 0.5, 9), rot('z', -0.38)), sc, 0.13 * Math.min(1, Math.max(0, (x - 2) / 7)));
      }
      for (i = 0; i < 26; i++) {
        x = ((i * 7.31 - F.dist * 1.0) % 24 + 24) % 24 - 2;
        var tw = 0.5 + 0.5 * Math.sin(g.time * 2 + i * 1.7);
        soft(0, facing(x, 1 + (i * 2.77) % 7 + Math.sin(g.time * 0.6 + i) * 0.5, ((i * 4.13) % 10) - 5 + Math.sin(g.time * 0.4 + i * 2) * 0.6, 0.06, 0.06), m0 % 3 === 2 ? [0.8, 1, 0.3] : sc, 0.2 + 0.65 * tw);
      }
      gl.depthMask(true); gl.disable(gl.BLEND);
    }
  };
};
