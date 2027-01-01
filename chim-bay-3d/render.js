/*
 * render.js - phần vẽ 3D của CHIM BAY 3D: dòng sông giữa rừng, nhìn từ sau lưng chim.
 * WebGL 1 thuần, không thư viện. Cây cỏ, chim, nền trời là ảnh tách nền đặt trong không gian 3D;
 * mặt nước, bờ sông và ống là hình 3D thật.
 *   cay.webp  : liễu, cây tán rộng, bụi hoa, lau sậy        chim.webp : chim từ sau lưng, chim ở menu
 *   co.jpg    : mặt cỏ (lát kín được)                       nen.jpg   : rừng xa trong sương
 * Trục: +x là hướng bay, +y lên trên, +z sang phải. Chim luôn ở x = 0, mặt nước ở y = 0.
 *
 * Dùng: createScene(gl, canvas, function (err, scene) { scene.draw({...}); scene.setQuality(0..4); })
 */
window.createScene = function (gl, canvas, ready) {
  'use strict';

  var LEN = 96, SUB = 16, NSUB = LEN / SUB;     // cảnh dài 96 m lặp lại, chia 6 khúc 16 m
  var QUALITY = [
    { w: 1920, reflect: true, ahead: 6 },
    { w: 1280, reflect: true, ahead: 6 },
    { w: 1280, reflect: false, ahead: 6 },
    { w: 960, reflect: false, ahead: 5 },
    { w: 640, reflect: false, ahead: 4 }
  ];
  var quality = 1, aspect = 16 / 9;
  // giữ nguyên số điểm ảnh của từng mức, chỉ đổi hình dạng khung theo màn hình
  function resize() {
    var w = QUALITY[quality].w, k = Math.sqrt(aspect * 9 / 16);
    canvas.width = Math.round(w * k); canvas.height = Math.round(w * k / aspect);
  }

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
  function rotX(a) { var c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); }
  function rotZ(a) { var c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); }
  function mix3(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  var seed = 4127;
  function R() {                                 // ngẫu nhiên có hạt giống: lần nào mở cũng cùng một khu rừng
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  }
  function rr(a, b) { return a + (b - a) * R(); }

  // ---------- Texture ----------
  var aniso = gl.getExtension('EXT_texture_filter_anisotropic') || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
  function texture(unit, upload, wrap, mip) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    upload();
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  }
  function imageTexture(unit, img, wrap, mip) {
    texture(unit, function () { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); }, wrap, mip);
  }
  // ảnh nhiễu 256 x 256 lặp được: R = mây nhiễu, G = nhiễu hạt, BA = độ dốc (làm gợn sóng)
  function noiseTexture(unit) {
    var N = 256, h = new Float32Array(N * N), x, y, o, i, amp = 0.5;
    for (o = 4; o <= 64; o *= 2) {
      var g = [];
      for (i = 0; i < o * o; i++) g.push(R());
      for (y = 0; y < N; y++) for (x = 0; x < N; x++) {
        var fx = x * o / N, fy = y * o / N, ix = Math.floor(fx), iy = Math.floor(fy);
        fx -= ix; fy -= iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
        var jx = (ix + 1) % o, jy = (iy + 1) % o;
        h[y * N + x] += amp * ((g[iy * o + ix] * (1 - fx) + g[iy * o + jx] * fx) * (1 - fy) + (g[jy * o + ix] * (1 - fx) + g[jy * o + jx] * fx) * fy);
      }
      amp *= 0.55;
    }
    var out = new Uint8Array(N * N * 4);
    function b(v) { return Math.max(0, Math.min(255, v)); }
    for (y = 0; y < N; y++) for (x = 0; x < N; x++) {
      i = y * N + x;
      out[i * 4] = b((h[i] - 0.15) * 300); out[i * 4 + 1] = R() * 255;
      out[i * 4 + 2] = b(128 + (h[y * N + (x + 1) % N] - h[y * N + (x + N - 1) % N]) * 1500);
      out[i * 4 + 3] = b(128 + (h[(y + 1) % N * N + x] - h[(y + N - 1) % N * N + x]) * 1500);
    }
    texture(unit, function () { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, out); }, gl.REPEAT, true);
  }
  // vị trí từng hình trong cay.webp / chim.webp (điểm ảnh: x, y, rộng, cao)
  var PIC = {
    willow: [8, 29, 1008, 987, 2048], oak: [1038, 8, 995, 1008, 2048], bush: [8, 1199, 1008, 453, 2048], reed: [1032, 1204, 1008, 448, 2048],
    back: [6, 6, 1012, 393, 1024], side: [64, 420, 895, 598, 1024]
  };

  // ---------- Shader ----------
  // uGrade: màu chung theo giờ trong ngày. Sương mù lấy đúng màu giữa ảnh nền để cảnh gần tan vào nền xa.
  var HEAD = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n' +
    'uniform vec3 uGrade,uEye;uniform float uTime,uClip;const vec3 FOG=vec3(0.86,0.90,0.80);const vec3 SUN=vec3(0.66,0.62,-0.42);' +
    'float fogAt(vec3 w){float l=length(w-uEye)*0.0155;return 1.0-exp(-l*l*1.25);}' +
    'vec3 finish(vec3 c,vec3 w){return mix(c,FOG,fogAt(w)*0.93)*uGrade;}\n' +
    'vec2 backUv(vec3 d){return vec2(clamp(0.555+0.43*d.z/max(d.x,0.15),0.01,0.99),clamp(0.715-0.77*d.y/max(d.x,0.15),0.01,0.99));}\n';
  var VARY = 'varying vec3 vW,vN,vC;varying vec2 vUv;';
  var VERT = 'attribute vec3 aPos,aNor,aCol;attribute vec2 aUv;attribute float aSway;uniform mat4 uVP,uM;uniform float uT;' + VARY +
    'void main(){vec4 w=uM*vec4(aPos,1.0);float q=aPos.x*0.5+aPos.z*0.6;' +
    'w.z+=(sin(uT*1.0+q)+0.6*sin(uT*2.1+q*3.0+aPos.y))*aSway;w.y+=sin(uT*1.7+q*2.3)*aSway*0.35;' +
    'vN=mat3(uM[0].xyz,uM[1].xyz,uM[2].xyz)*aNor;vW=w.xyz;vC=aCol;vUv=aUv;gl_Position=uVP*w;}';
  // chim: uWing = góc vỗ; đoạn cánh ngoài vai xoay quanh khớp vai, càng xa càng cong
  var VERT_BIRD = 'attribute vec3 aPos;attribute vec2 aUv;uniform mat4 uVP,uM;uniform float uWing,uFold;varying vec3 vW;varying vec2 vUv;varying float vL;' +
    'void main(){vec3 p=aPos;float s=sign(p.z),r=max(abs(p.z)-0.2,0.0),a=uWing*(0.45+0.5*r);' +
    'if(r>0.0){p.z=s*(0.2+r*cos(a)*(1.0-uFold*0.12));p.y+=r*sin(a);p.x-=r*uFold*0.25;}' +
    'vL=1.0+0.16*clamp(a,-1.0,1.0)*min(r*3.0,1.0);vUv=aUv;vec4 w=uM*vec4(p,1.0);vW=w.xyz;gl_Position=uVP*w;}';
  var FRAG = {
    card: 'uniform sampler2D uTex;uniform float uLod;' + VARY +
      'void main(){if(uClip>0.5&&vW.y<0.0)discard;vec4 t=texture2D(uTex,vUv,uLod);t.a*=min(vN.y*1.3,1.0);if(t.a<0.04)discard;gl_FragColor=vec4(finish(t.rgb*vC,vW),t.a);}',
    bird: 'uniform sampler2D uTex;varying vec3 vW;varying vec2 vUv;varying float vL;uniform vec3 uTint;' +
      'void main(){if(uClip>0.5&&vW.y<0.0)discard;vec4 t=texture2D(uTex,vUv,-0.5);if(t.a<0.03)discard;gl_FragColor=vec4(t.rgb*vL*uTint*mix(uGrade,vec3(1.0),0.3),t.a);}',
    ground: 'uniform sampler2D uTex,uNoise;uniform float uOff;' + VARY +
      'void main(){vec2 p=vec2(vW.x+uOff,vW.z);vec4 a=texture2D(uNoise,p/8.0);vec3 g=texture2D(uTex,p/4.0).rgb;\n#ifdef LITE\nvec4 e=a;g*=0.78+0.5*e.r;\n#else\n' +
      'vec4 e=texture2D(uNoise,p/32.0);g=mix(g,texture2D(uTex,p.yx/8.0+0.37).rgb,0.45)*(0.78+0.5*e.r);\n#endif\n' +
      'float k=smoothstep(0.0,0.14,vW.y+(a.r-0.5)*0.22);' +                          // sát nước: đất ướt sẫm màu
      'vec3 s=mix(vec3(0.30,0.27,0.18),vec3(0.52,0.47,0.34),a.r);' +
      's*=mix(0.72,1.0,smoothstep(-0.02,0.1,vW.y));float sun=smoothstep(0.46,0.62,e.r*0.55+a.r*0.45);' +
      'gl_FragColor=vec4(finish(mix(s,g,k)*vC*(0.8+0.42*sun*vec3(1.05,1.0,0.8)),vW),1.0);}',
    // ống thép sơn xanh bóng, phản chiếu khu rừng
    pipe: 'uniform sampler2D uNoise,uBack;uniform float uFade;' + VARY +
      'void main(){if(uClip>0.5&&vW.y<0.0)discard;vec4 m=texture2D(uNoise,vec2(vUv.x*2.0,vW.y*0.11)),b=texture2D(uNoise,vec2(vUv.x*4.0,vW.y*0.45));' +
      'if(b.g*0.6+m.r*0.4<uFade)discard;' +
      'vec3 n=normalize(vN+vec3(b.b-0.5,0.0,b.a-0.5)*0.05),v=normalize(vW-uEye);if(dot(n,v)>0.15)n=-n;vec3 r=reflect(v,n);' +
      'float nv=max(dot(n,-v),0.0),fr=0.06+0.94*pow(1.0-nv,3.5),dirt=smoothstep(0.5,0.85,m.r*0.6+b.r*0.4);' +
      'float wet=1.0-smoothstep(0.05,0.8,vW.y+b.r*0.45-0.15);' +
      'vec3 al=mix(vec3(0.05,0.66,0.20),vec3(0.07,0.42,0.14),dirt*0.7)*vC;al=mix(al,vec3(0.07,0.14,0.06),wet*0.75);' +
      'float d=dot(n,SUN);vec3 c=al*(0.56+0.40*max(d,0.0)+0.42*max(dot(n,normalize(vec3(-0.5,0.5,-0.7))),0.0)+0.12*n.y);' +
      'vec3 env=texture2D(uBack,vec2(0.5+0.42*r.z,clamp(0.62-0.55*r.y,0.02,0.98))).rgb;env*=mix(vec3(0.45,0.6,0.42),vec3(1.0),smoothstep(-0.3,0.25,r.y));' +
      'c=mix(c,env,fr*(0.62-0.3*dirt)*(1.0-wet*0.5));' +
      'float key=pow(max(dot(r,normalize(vec3(-0.35,0.35,-0.87))),0.0),38.0),rim=pow(max(dot(r,normalize(vec3(0.2,0.3,0.93))),0.0),22.0);' +
      'c+=vec3(1.0,0.98,0.88)*(key*0.6+rim*0.16)*(1.0-dirt*0.6);gl_FragColor=vec4(finish(c,vW),1.0);}',
    water: 'uniform sampler2D uNoise,uBack,uRefl;uniform float uOff,uHasRefl;uniform vec2 uRes;' + VARY +
      'void main(){vec2 p=vec2(vW.x+uOff,vW.z);vec3 e=vW-uEye;float l=length(e);vec3 v=e/l;' +
      'vec4 a=texture2D(uNoise,p/16.0+uTime*vec2(0.018,0.006)),b=texture2D(uNoise,p/8.0+uTime*vec2(0.045,-0.018)),d=b;\n#ifndef LITE\nd=texture2D(uNoise,p*3.0/16.0+uTime*vec2(0.03,0.035));\n#endif\n' +
      'vec2 w=a.ba*0.9+b.ba+d.ba*0.8-1.35;float calm=1.0/(1.0+l*0.045);vec3 n=normalize(vec3(w.x*0.42*calm,1.0,w.y*0.42*calm));' +
      'float fr=0.05+0.95*pow(1.0-max(dot(n,-v),0.0),4.0);vec3 r=reflect(v,n);r.y=abs(r.y)+0.02;' +
      'vec3 env=texture2D(uBack,backUv(r)).rgb*vec3(0.88,0.97,0.9);' +
      'if(uHasRefl>0.5){vec2 q=gl_FragCoord.xy/uRes+w*vec2(0.05,0.10)*calm;env=texture2D(uRefl,clamp(q,0.003,0.997)).rgb;}' +
      'float dep=vC.r,s=smoothstep(0.0,0.6,dep+(a.r-0.5)*0.22);' +                   // 0 sát bờ, 1 giữa dòng
      'vec3 body=mix(vec3(0.34,0.43,0.28),vec3(0.03,0.47,0.47),s);body*=0.70+0.55*b.r;body+=vec3(0.02,0.10,0.09)*smoothstep(0.55,0.9,d.r);' +
      'vec3 c=mix(body,env,clamp(fr*1.05,0.0,0.92));' +
      'float gl=smoothstep(0.975,1.0,dot(normalize(vec3(r.x,r.y*1.5,r.z)),normalize(vec3(0.80,0.50,-0.30))));c+=vec3(1.0,0.97,0.85)*gl*0.38;' +
      'float fo=smoothstep(0.50,0.85,b.r*0.5+d.r*0.35+(1.0-smoothstep(0.0,0.10,dep))*0.35);c=mix(c,vec3(0.86,0.93,0.88),fo*0.42*(1.0-smoothstep(0.05,0.3,dep)));' +
      'gl_FragColor=vec4(finish(c,vW),smoothstep(0.0,0.13,dep+(b.r-0.5)*0.05));}',
    sky: 'varying vec2 vP;uniform vec3 uRight,uUp,uFwd;uniform vec2 uTan;uniform sampler2D uBack;' +
      'void main(){vec3 d=uFwd+uRight*vP.x*uTan.x+uUp*vP.y*uTan.y;if(uClip>0.5)d.y=-d.y;gl_FragColor=vec4(texture2D(uBack,backUv(d)).rgb*uGrade,1.0);}',
    // đốm mềm: 0 tròn mờ, 1 vòng gợn nước, 2 tia nắng, 3 giọt nước / lông bay
    soft: 'varying vec2 vP;uniform vec4 uCol;uniform float uKind;' +
      'void main(){float d=length(vP),a;if(uKind<0.5)a=pow(max(1.0-d,0.0),1.6);' +
      'else if(uKind<1.5)a=smoothstep(0.60,0.72,d)*(1.0-smoothstep(0.74,1.0,d))*(0.6+0.4*sin(atan(vP.y,vP.x)*7.0+uTime*1.5));' +
      'else if(uKind<2.5)a=pow(max(1.0-abs(vP.x),0.0),2.0)*smoothstep(-1.0,0.2,vP.y)*(1.0-smoothstep(0.5,1.0,vP.y));' +
      'else a=1.0-smoothstep(0.55,1.0,d);gl_FragColor=vec4(uCol.rgb*uGrade,uCol.a*a);}'
  };
  var ATTR = ['aPos', 'aNor', 'aUv', 'aCol', 'aSway'], SIZE = [3, 3, 2, 3, 1];
  function program(vs, fs, lite) {
    var p = gl.createProgram();
    [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, (lite ? '#define LITE\n' : '') + HEAD + fs]].forEach(function (s) {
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
  var P = {};
  ['card', 'ground', 'pipe', 'water'].forEach(function (k) { P[k] = program(VERT, FRAG[k]); });
  ['ground', 'water'].forEach(function (k) { P[k + 'Lite'] = program(VERT, FRAG[k], true); });   // bản nhẹ cho TV yếu
  P.bird = program(VERT_BIRD, FRAG.bird);
  P.sky = program('attribute vec3 aPos;varying vec2 vP;void main(){vP=aPos.xy;gl_Position=vec4(aPos.xy,0.9999,1.0);}', FRAG.sky);
  P.soft = program('attribute vec3 aPos;varying vec2 vP;uniform mat4 uVP,uM;void main(){vP=aPos.xy;gl_Position=uVP*uM*vec4(aPos,1.0);}', FRAG.soft);

  // ---------- Dựng hình ----------
  function Mesh() { this.v = []; }
  Mesh.prototype.vert = function (p, n, uv, c, s) { this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1], c[0], c[1], c[2], s || 0); };
  Mesh.prototype.done = function () {
    var b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.v), gl.STATIC_DRAW);
    var n = this.v.length / 12; this.v = null;
    return { b: b, n: n };
  };
  // ảnh dựng đứng quay mặt về máy quay, chia lưới để lay động. root: phần chân mờ dần vào đất. f(u, v): vị trí, màu, độ lay (u, v từ 0 tới 1, v = 0 là chân)
  function picture(m, pic, nx, ny, flip, f, root) {
    var t = PIC[pic], q = function (i, j) {
      var u = i / nx, v = root ? (j < 2 ? j * root : root + (1 - root) * (j - 1) / (ny - 1)) : j / ny, o = f(u, v), k = flip ? 1 - u : u;
      m.vert(o.p, [0, j || !root ? 1 : 0, 0], [(t[0] + k * t[2]) / t[4], (t[1] + (1 - v) * t[3]) / t[4]], o.c, o.s);
    };
    for (var i = 0; i < nx; i++) for (var j = 0; j < ny; j++) { q(i, j); q(i + 1, j); q(i + 1, j + 1); q(i, j); q(i + 1, j + 1); q(i, j + 1); }
  }

  // mép sông mỗi bên (side = -1 trái, 1 phải); lặp lại sau LEN mét
  var W0 = 2 * Math.PI / LEN;
  function edge(x, side) {
    return 5.2 + 0.8 * Math.sin(x * W0 * 2 + side) + 0.5 * Math.sin(x * W0 * 5 + side * 2.3) + 0.22 * Math.sin(x * W0 * 11 + side) + 0.12 * Math.sin(x * W0 * 27 + side * 4);
  }
  function height(x, z) {
    var side = z < 0 ? -1 : 1, d = Math.abs(z) - edge(x, side);
    if (d < 0) return Math.max(-1.3, d * 0.4);
    return 0.3 * (1 - Math.exp(-d * 1.5)) + d * 0.06 + Math.max(0, d - 7) * 0.2 + 0.14 * Math.sin(x * W0 * 9 + z) * Math.min(1, d * 0.5);
  }

  var chunks = [], shade = [], cards = [], i, s, k;
  for (i = 0; i < NSUB; i++) chunks.push({ cards: new Mesh(), ground: new Mesh(), water: new Mesh() });

  // w: bề rộng (m). Chiều cao theo tỉ lệ ảnh. sink: phần chân chìm xuống đất
  function plant(pic, x, z, w, o) {
    x = ((x % LEN) + LEN) % LEN;
    cards.push({ pic: pic, x: x, z: z, w: w, h: w * PIC[pic][3] / PIC[pic][2] * (o.tall || 1), y: height(x, z) - (o.sink || 0), tint: o.tint, sway: o.sway, flip: R() < 0.5, foot: o.foot === undefined ? 0.55 : o.foot, n: o.n || 1 });
    shade.push([x, z, w * (o.shadow || 0.4)]);
  }
  function green(lo, hi) { var g = rr(lo, hi); return [g * rr(0.93, 1.09), g, g * rr(0.82, 1)]; }
  for (k = 0; k < 2; k++) {
    s = k ? 1 : -1;
    for (i = 0; i < 6; i++) {                    // liễu rủ ven sông
      var wx = (i + 0.25 + k * 0.5) * LEN / 6 + rr(-2, 2), ww = rr(9, 11.5);
      plant('willow', wx, s * (Math.max(edge(wx, s) + 1, 3.1 + ww / 2) + rr(0, 0.8)), ww, { tint: green(0.95, 1.1), sway: 0.07, sink: 0.15, n: 4, foot: 0.8 });
    }
    for (i = 0; i < 9; i++) {                    // cây tán rộng phía sau
      var ox = (i + R()) * LEN / 9;
      plant('oak', ox, s * (edge(ox, s) + rr(6.5, 10)), rr(10, 14), { tint: green(0.85, 1.05), sway: 0.035, sink: 0.2, n: 3, foot: 0.75 });
    }
    for (i = 0; i < 22; i++) {                   // rừng sâu
      var fx = (i + R()) * LEN / 22;
      plant(R() < 0.72 ? 'oak' : 'willow', fx, s * rr(19, 32), rr(13, 19), { tint: green(0.6, 0.85), sway: 0, sink: 0.4, tall: rr(1, 1.25) });
    }
    for (i = 0; i < 26; i++) {                   // tầng bụi che chân rừng
      var bx = (i + R()) * LEN / 26;
      plant('bush', bx, s * rr(13, 20), rr(7, 10), { tint: green(0.5, 0.75), sway: 0.01, sink: 0.3, tall: rr(1, 1.5) });
    }
    for (i = 0; i < 44; i++) {                   // bụi hoa trên bờ
      var hx = (i + R()) * LEN / 44;
      plant('bush', hx, s * (edge(hx, s) + 1.3 + Math.pow(R(), 1.3) * 7), rr(2.4, 4.6), { tint: green(0.85, 1.15), sway: 0.018, sink: 0.12, n: 2 });
    }
    for (i = 0; i < 40; i++) {                   // lau sậy sát mép nước
      var rx = (i + R()) * LEN / 40;
      plant('reed', rx, s * (edge(rx, s) + rr(0.1, 1)), rr(1.5, 3.1), { tint: green(0.9, 1.15), sway: 0.03, sink: 0.1, n: 2, shadow: 0.3 });
    }
  }
  // máy quay chỉ nhìn về +x nên xếp sẵn từ xa tới gần là trộn màu trong suốt luôn đúng
  cards.sort(function (a, b) { return b.x - a.x; });
  cards.forEach(function (c) {
    picture(chunks[Math.floor(c.x / SUB)].cards, c.pic, c.n > 1 ? 3 : 1, c.n + 1, c.flip, function (u, v) {
      var l = c.foot + (1 - c.foot) * Math.min(1, v * 2);           // sẫm dần về phía gốc
      return { p: [c.x, c.y + v * c.h, c.z + (u - 0.5) * c.w], c: [c.tint[0] * l, c.tint[1] * l, c.tint[2] * l], s: c.sway * v * (0.4 + 1.2 * Math.abs(u - 0.5)) };
    }, c.pic === 'bush' || c.pic === 'reed' ? 0.2 : 0.03);
  });

  // mặt đất và mặt nước theo lưới
  (function () {
    var D = [-7, -2.4, -0.8, -0.25, 0, 0.2, 0.5, 1.1, 2.2, 4, 6.5, 10, 16, 26, 44];
    function gv(m, x, side, d) {
      var z = side * (edge(x, side) + d), y = height(x, z), q = 0.25, ao = 1;
      shade.forEach(function (t) {
        var dx = Math.abs(t[0] - x % LEN); dx = Math.min(dx, LEN - dx);
        var r = Math.sqrt(dx * dx + (t[1] - z) * (t[1] - z)) / t[2];
        if (r < 1) ao *= 0.66 + 0.34 * r;
      });
      ao = Math.max(0.42, ao);
      m.vert([x, y, z], norm([height(x - q, z) - height(x + q, z), 2 * q, height(x, z - q) - height(x, z + q)]), [0, 0], [ao, ao, ao]);
    }
    for (var c = 0; c < NSUB; c++) for (var i = 0; i < 16; i++) {
      var x0 = c * SUB + i * SUB / 16, x1 = x0 + SUB / 16, s, j;
      for (s = -1; s <= 1; s += 2) for (j = 0; j < D.length - 1; j++) {
        var m = chunks[c].ground;
        gv(m, x0, s, D[j]); gv(m, x1, s, D[j]); gv(m, x1, s, D[j + 1]); gv(m, x0, s, D[j]); gv(m, x1, s, D[j + 1]); gv(m, x0, s, D[j + 1]);
      }
      if (i % 2) continue;
      var X1 = x0 + SUB / 8, wm = chunks[c].water;
      var wv = function (x, j) {
        var z = -7.5 + j * 0.625;
        wm.vert([x, 0, z], [0, 1, 0], [0, 0], [Math.max(0, (edge(x, z < 0 ? -1 : 1) - Math.abs(z)) / 4.5), 0, 0]);
      };
      for (j = 0; j < 24; j++) { wv(x0, j); wv(X1, j); wv(X1, j + 1); wv(x0, j); wv(X1, j + 1); wv(x0, j + 1); }
    }
  })();
  chunks.forEach(function (c) { for (var k in c) c[k] = c[k].done(); });

  // ống: miệng ở y = 0, thân kéo xuống; ống trên thì lật ngược
  var pipeMesh = (function () {
    var m = new Mesh(), N = 48, i, j;
    // đường viền mặt cắt: [bán kính, cao độ]
    var prof = [[0.95, -16], [0.95, -4.25], [1.03, -4.2], [1.03, -3.95], [0.95, -3.9], [0.95, -0.86], [1.06, -0.80], [1.13, -0.74], [1.15, -0.66], [1.15, -0.12], [1.13, -0.04], [1.08, 0], [0.9, 0], [0.85, -0.05], [0.82, -2.4]];
    for (i = 0; i < prof.length - 1; i++) {
      var a = prof[i], b = prof[i + 1], nr = b[1] - a[1], ny = a[0] - b[0], g = i >= 13 ? 0.2 : i === 4 ? 0.95 : 1;
      var c0 = i === 4 ? [0.95, 0.95, 0.95] : [g, g, g], c1 = i === 4 ? [0.5, 0.5, 0.5] : i === 13 ? [0.05, 0.05, 0.05] : c0;   // tối dần dưới vành
      for (j = 0; j < N; j++) {
        var v = function (q, e, col) { var w = (j + e) / N * 6.2832, c = Math.cos(w), s = Math.sin(w); m.vert([c * q[0], q[1], s * q[0]], norm([c * nr, ny, s * nr]), [(j + e) / N, 0], col); };
        v(a, 0, c0); v(a, 1, c0); v(b, 1, c1); v(a, 0, c0); v(b, 1, c1); v(b, 0, c1);
      }
    }
    return m.done();
  })();

  // chim nhìn từ sau lưng: lưới dày để cánh cong mượt; gốc toạ độ đặt giữa thân
  var BIRD_SPAN = 2.9, back = PIC.back, px = BIRD_SPAN / back[2];
  var birdMesh = (function () {
    var m = new Mesh();
    picture(m, 'back', 40, 4, false, function (u, v) { return { p: [0, (211 - back[1] - (1 - v) * back[3]) * px, (back[0] + u * back[2] - 513) * px], c: [1, 1, 1] }; });
    return m.done();
  })();
  var sideMesh = (function () {
    var m = new Mesh(), w = 2.5, h = w * PIC.side[3] / PIC.side[2];
    picture(m, 'side', 1, 1, false, function (u, v) { return { p: [0, (v - 0.5) * h, (u - 0.5) * w], c: [1, 1, 1] }; });
    return m.done();
  })();
  var quad = (function () {
    var m = new Mesh();
    [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].forEach(function (p) { m.vert([p[0], p[1], 0], [0, 0, 1], [0, 0], [1, 1, 1]); });
    return m.done();
  })();

  // ảnh phản chiếu mặt nước
  var RW = 640, RH = 360, rt = null;
  function makeReflection() {
    var fb = gl.createFramebuffer(), rb = gl.createRenderbuffer(), tex;
    texture(5, function () { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, RW, RH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); }, gl.CLAMP_TO_EDGE, false);
    tex = gl.getParameter(gl.TEXTURE_BINDING_2D);
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, RW, RH);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) rt = { tex: tex, fb: fb };
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // ---------- Vẽ ----------
  var UNIT = { uNoise: 0, uBack: 1, uRefl: 5 };  // 2: cây, 3: chim, 4: cỏ
  var F = {}, cur = null, bound = null;
  function use(name, tex) {
    cur = (quality > 2 && P[name + 'Lite']) || P[name];
    var u = cur.u;
    gl.useProgram(cur.p);
    if (u.uVP) gl.uniformMatrix4fv(u.uVP, false, F.vp);
    if (u.uGrade) gl.uniform3fv(u.uGrade, F.clip ? [1, 1, 1] : F.grade);
    if (u.uEye) gl.uniform3fv(u.uEye, F.eye);
    if (u.uTime) gl.uniform1f(u.uTime, F.time);
    if (u.uT) gl.uniform1f(u.uT, F.time);
    if (u.uClip) gl.uniform1f(u.uClip, F.clip);
    if (u.uOff) gl.uniform1f(u.uOff, F.off);
    for (var k in UNIT) if (u[k]) gl.uniform1i(u[k], UNIT[k]);
    if (u.uTex) gl.uniform1i(u.uTex, tex);
  }
  function draw(m, model) {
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
  // tấm phẳng quay mặt về máy quay (máy quay luôn nhìn theo +x) và tấm nằm trên mặt nước
  function facing(x, y, z, sx, sy) { return new Float32Array([0, 0, sx, 0, 0, sy, 0, 0, 1, 0, 0, 0, x, y, z, 1]); }
  function flat(x, y, z, r) { return new Float32Array([r, 0, 0, 0, 0, 0, r, 0, 0, 1, 0, 0, x, y, z, 1]); }
  function eachChunk(key, ahead) {               // từ xa tới gần
    var first = Math.floor((F.dist - 6) / SUB);
    for (var i = ahead - 1; i >= 0; i--) {
      var k = first + i;
      draw(chunks[((k % NSUB) + NSUB) % NSUB][key], mat(Math.floor(k / NSUB) * LEN - F.dist, 0, 0, 1, 1, 1));
    }
  }
  function blend(on) {
    if (on) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); } else gl.disable(gl.BLEND);
    gl.depthMask(!on);
  }
  function sky() {
    gl.disable(gl.DEPTH_TEST);
    use('sky');
    gl.uniform3fv(cur.u.uRight, F.right); gl.uniform3fv(cur.u.uUp, F.up); gl.uniform3fv(cur.u.uFwd, F.fwd);
    gl.uniform2f(cur.u.uTan, F.tan * aspect, F.tan);
    draw(quad);
    gl.enable(gl.DEPTH_TEST);
  }
  function pipes(g) {
    use('pipe');
    for (var i = 0; i < g.pipes.length; i++) {
      var p = g.pipes[i], x = p.x - F.dist;
      if (x < -2.6 || x > 90) continue;
      // ống vừa bay qua thì tan dần, để không che mất con chim
      gl.uniform1f(cur.u.uFade, x < -0.6 ? (-0.6 - x) / 1.5 : 0);
      draw(pipeMesh, mat(x, p.y - p.gap / 2, 0, 1, 1, 1));
      draw(pipeMesh, mat(x, p.y + p.gap / 2, 0, 1, -1, 1));
    }
  }
  function bird(g) {
    use('bird', 3);
    var b = g.bird, sq = b.squash * 0.07, t = g.menu ? 1 : 1 + b.squash * 0.05;
    gl.uniform3f(cur.u.uTint, t, t, t);
    if (g.menu) {
      gl.uniform1f(cur.u.uWing, 0); gl.uniform1f(cur.u.uFold, 0);
// menu.left: mép phải (0..1 nửa màn hình) của khoảng trống bên trái; không có thì đặt giữa ô x, y, w, h
      var D = -F.eye0[0], hw = F.tan * aspect * D, m = g.menu, y = b.y, z, sc;
      if (m.left !== undefined) {
        var inner = (1 - m.left) * hw;
        sc = Math.min(1, (hw - inner) * 0.94 / 2.5);
        z = Math.max(-2.9, -(inner + hw) / 2);
      } else {
        sc = Math.min(1.25, m.w * 2 * hw / 2.5, m.h * 2 * F.tan * D / 1.67);
        z = m.x * hw;
        y = F.eye0[1] + D * (F.fwd[1] + F.up[1] * m.y * F.tan) / (F.fwd[0] + F.up[0] * m.y * F.tan) + (b.y - 5.2) * 0.4;
      }
      draw(sideMesh, mul(mat(0, y, z, 1, sc, sc), rotX(Math.sin(F.time * 2.2 + 1) * 0.05)));
      return;
    }
    gl.uniform1f(cur.u.uWing, g.wing); gl.uniform1f(cur.u.uFold, g.fold);
    // ngẩng / chúi: nghiêng tấm ảnh và co giãn chiều cao; khi thua thì quay tròn rơi xuống
    var model = mul(mat(0, b.y, g.birdZ, 1, (1 - sq) * (g.dead ? 1 : 1 + b.rot * 0.13), 1 + sq),
      g.dead ? rotX(b.rot) : mul(rotX(Math.sin(F.time * 1.9) * 0.035), rotZ(-b.rot * 0.45)));
    draw(birdMesh, model);
  }
  function world(g, q) {
    blend(false);
    sky(); pipes(g);
    if (!F.clip) { use('ground', 4); eachChunk('ground', q.ahead); }
  }
  function plants(g, ahead) {
    blend(true);
    use('card', 2); gl.uniform1f(cur.u.uLod, F.clip ? 0 : -0.7);
    eachChunk('cards', ahead);
  }

  var MOODS = [[1, 1, 1], [1.06, 0.83, 0.66], [0.30, 0.44, 0.68]];     // ban ngày, hoàng hôn, đêm trăng

  var api = {
    levels: QUALITY.length,
    quality: function () { return quality; },
    setAspect: function (a) { if (a !== aspect) { aspect = a; resize(); } },
    setQuality: function (n) {
      quality = Math.max(0, Math.min(QUALITY.length - 1, n));
      resize();
      if (aniso) [2, 4].forEach(function (t) {
        gl.activeTexture(gl.TEXTURE0 + t);
        gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, quality < 2 ? 4 : 1);
      });
    },
    /* g: time, dist, bird{y,rot,squash}, wing, fold, birdZ, menu, dead, pipes[{x,y,gap}], parts, mood, camY, shake */
    draw: function (g) {
      var q = QUALITY[quality], i, x, m0 = Math.floor(g.mood);
      F.grade = mix3(MOODS[m0 % 3], MOODS[(m0 + 1) % 3], g.mood - m0);
      F.time = g.time % 1000; F.dist = g.dist; F.off = g.dist % 32;

      // máy quay sau lưng, cao hơn chim một chút
      var eye = [-4.9, g.camY + 1.75 + Math.cos(g.time * 77) * g.shake, Math.sin(g.time * 90) * g.shake];
      var fwd = norm([9, g.camY * 0.9 + 0.6 - eye[1], 0]), right = norm(cross(fwd, [0, 1, 0])), up = cross(right, fwd);
      F.eye = F.eye0 = eye; F.fwd = fwd; F.right = right; F.up = up; F.tan = Math.max(Math.tan(0.5), 0.42 / aspect);   // màn hình dọc: mở rộng góc nhìn để thấy trọn đôi cánh
      var n = 0.25, f = 160, k = 1 / F.tan;
      var proj = new Float32Array([k / aspect, 0, 0, 0, 0, k, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
      function d(a) { return -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]); }
      var vp = mul(proj, new Float32Array([right[0], up[0], -fwd[0], 0, right[1], up[1], -fwd[1], 0, right[2], up[2], -fwd[2], 0, d(right), d(up), -d(fwd), 1]));

      var refl = q.reflect && rt;
      if (refl) {
        gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fb); gl.viewport(0, 0, RW, RH);
        gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
        F.clip = 1; F.vp = mul(vp, mat(0, 0, 0, 1, -1, 1)); F.eye = [eye[0], -eye[1], eye[2]];
        world(g, q); plants(g, 4); bird(g);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.bindTexture(gl.TEXTURE_2D, rt.tex);
      }
      F.clip = 0; F.vp = vp; F.eye = eye;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
      world(g, q);
      blend(true);
      gl.depthMask(true);
      use('water');
      if (!rt) gl.uniform1i(cur.u.uRefl, 1);
      gl.uniform1f(cur.u.uHasRefl, refl ? 1 : 0); gl.uniform2f(cur.u.uRes, canvas.width, canvas.height);
      eachChunk('water', q.ahead);

      // gợn nước quanh chân ống, bóng chim
      blend(true);
      use('soft');
      for (i = 0; i < g.pipes.length; i++) {
        x = g.pipes[i].x - F.dist;
        if (x < -1 || x > 45) continue;
        soft(0, flat(x, 0.02, 0, 1.9), [0, 0.12, 0.12], 0.75);
        soft(1, flat(x, 0.03, 0, 1.55 + 0.07 * Math.sin(g.time * 2.4 + i)), [0.9, 0.97, 0.94], 0.5 * (1 - x / 45));
      }
      soft(0, flat(0, 0.035, g.birdZ, 1.15 - g.bird.y * 0.04), [0, 0.07, 0.08], 0.6);

      plants(g, q.ahead);

      // sương là là trên mặt sông, tia nắng
      use('soft');
      for (i = 5; i >= 0; i--) {
        x = 20 + i * 11 - F.dist % 11;
        soft(0, facing(x, 0.7, Math.sin(Math.floor((F.dist + x) / 11 + 0.5) * 2.1) * 4, 12, 1.9), [0.88, 0.92, 0.84], 0.26 * Math.min(1, (x - 9) / 9));
      }
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      for (i = 0; i < 4; i++) {
        x = 12 + i * 15 - F.dist % 15;
        var id = Math.floor((F.dist + x) / 15 + 0.5);
        soft(2, mul(facing(x, 7, Math.sin(id * 3.7) * 6 - 2, 1.7 + (id % 3) * 0.6, 10), rotZ(0.42)), [1, 0.95, 0.75], 0.15 * Math.min(1, Math.max(0, (x - 3) / 8)));
      }
      for (i = 0; i < 20; i++) {                 // phấn hoa; ban đêm là đom đóm
        x = ((i * 7.31 - F.dist) % 24 + 24) % 24 - 1;
        var tw = 0.5 + 0.5 * Math.sin(g.time * 2 + i * 1.7), night = m0 % 3 === 2;
        soft(0, facing(x, 1 + (i * 2.77) % 7 + Math.sin(g.time * 0.6 + i) * 0.5, ((i * 4.13) % 10) - 5 + Math.sin(g.time * 0.4 + i * 2) * 0.6, night ? 0.1 : 0.045, night ? 0.1 : 0.045), night ? [2.6, 2.4, 0.5] : [1, 0.97, 0.8], 0.15 + 0.6 * tw);
      }
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      bird(g);
      use('soft');
      for (i = 0; i < g.parts.length; i++) {
        var p = g.parts[i], a = p.life / p.max, r = p.size * (0.4 + 0.6 * a) * 0.5;
        soft(3, facing(p.x - F.dist, p.y, p.z, r, r), p.col, Math.min(1, a * 1.6) * 0.9);
      }
      blend(false);
    }
  };

  // ---------- Tải ảnh ----------
  noiseTexture(0);
  for (i = 0; i < 5; i++) gl.enableVertexAttribArray(i);
  var wait = 4, failed = false;
  function load(unit, src, wrap, mip) {
    var img = new Image(), tries = 0;
    img.onload = function () {
      if (failed) return;
      try {
        imageTexture(unit, img, wrap, mip);
        if (--wait === 0) { makeReflection(); api.setQuality(quality); ready(null, api); }
      } catch (e) { failed = true; ready(e); }
    };
    img.onerror = function () {                  // mạng chập chờn thì thử lại; TV cũ không đọc được WebP thì lấy bản PNG
      if (failed) return;
      if (++tries < 4) setTimeout(function () { img.src = (tries % 2 ? src.replace('.webp', '.png') : src) + '&l=' + tries; }, 800 * tries);
      else { failed = true; ready(new Error('image ' + src)); }
    };
    img.src = src;
  }
  load(1, 'nen.jpg?v=1', gl.CLAMP_TO_EDGE, false);
  load(2, 'cay.webp?v=1', gl.CLAMP_TO_EDGE, true);
  load(3, 'chim.webp?v=1', gl.CLAMP_TO_EDGE, true);
  load(4, 'co.jpg?v=1', gl.REPEAT, true);
};
