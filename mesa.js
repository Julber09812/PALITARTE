/*
 * Portada: una mesa con palitos y mosaicos sueltos que se pueden mover.
 *   1. «Foto» 2D: se dibuja al instante, sin esperar a nada.
 *   2. Mesa 3D (three.js): se carga después, cuando la página ya se puede usar,
 *      y reemplaza a la foto. Se arrastra, se lanza y se toca cada pieza.
 *   3. Versión ligera: se queda la foto. La usan los equipos sin 3D o con poca
 *      memoria, quien ahorra datos o pide menos movimiento, y los que van lentos.
 * Subir una imagen no depende de nada de esto.
 * Para probar: #ligera o #completa al final de la dirección.
 */
(function () {
  'use strict';

  const api = window.__PALITOS__;
  const hero = document.getElementById('portada');
  const foto = document.getElementById('mesaFoto');
  const caja = document.getElementById('mesa3d');
  if (!api || !hero || !foto || !caja) return;
  const root = document.documentElement;

  // ------------------------------------------------------------------ piezas
  const COLORES = [[227, 48, 47], [255, 138, 31], [255, 205, 40], [40, 160, 85], [59, 167, 232], [38, 84, 190], [240, 120, 170], [226, 190, 138], [233, 203, 156]];
  const TINTA = { r: [227, 48, 47], n: [255, 138, 31], a: [255, 205, 40], v: [40, 160, 85], c: [59, 167, 232], m: [150, 96, 52], b: [250, 246, 236], k: [38, 38, 44], p: [226, 190, 138], s: [240, 120, 170] };
  // Cada letra es un color; mayúscula = sobresale una capa.
  const DIBUJOS = {
    estrella: [
      '......aa......', '......aa......', '.....aaaa.....', '.....aaaa.....', 'aaaaaaaaaaaaaa', '.aaaaaaaaaaaa.', '..aaaKaaKaaa..',
      '...aaKaaKaa...', '...aaaaaaaa...', '..aaaaSSaaaa..', '..aaaaaaaaaa..', '.aaaaa..aaaaa.', '.aaa......aaa.'],
    llama: [
      '..b.b.........', '..bbb.........', '.bbbbb........', '.bKbbb........', 'bbbbbb........', 'kbbbbb........', '..bbbb........',
      '..RRRR.....bb.', '..bbbbbbbbbbbb', '..bbNNNNNNbbb.', '..bbCCCCCCbbb.', '..bbRRRRRRbbb.', '..bbbbbbbbbb..', '..bb.bb..bb.b.', '..bb.bb..bb.b.', '..mm.mm..mm.m.'],
    pez: [
      '.....cccc......', '...cccccccc...n', '..cccNNcccccnnn', '.cBccNNccNNcnn.', 'cBKccNNccNNnnn.', 'cBBccNNccNNcnn.', '.ccccNNcccccnnn', '..ccccccccc...n', '....ccccc......'],
  };

  // Convierte un dibujo en el mismo formato que usa la herramienta.
  function dibujoAMosaico(filas) {
    const rows = filas.length, cols = Math.max(...filas.map((f) => f.length));
    const letras = [...new Set(filas.join('').toLowerCase().replace(/\./g, ''))];
    const grid = new Int16Array(rows * cols).fill(-1), alto = new Uint8Array(rows * cols);
    filas.forEach((f, r) => [...f].forEach((ch, c) => {
      if (ch === '.') return;
      grid[r * cols + c] = letras.indexOf(ch.toLowerCase());
      if (ch !== ch.toLowerCase()) alto[r * cols + c] = 1;
    }));
    const capa = (k) => {
      const out = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols;) {
          const ok = (q) => q < cols && grid[r * cols + q] >= 0 && alto[r * cols + q] >= k;
          if (!ok(c)) { c++; continue; }
          let e = c;
          while (ok(e) && e - c < 10) e++;
          out.push({ line: r, pos: c, len: e - c, rs: true, re: true, color: -1, k });
          c = e;
        }
      }
      return out;
    };
    const layers = [capa(0)], arriba = capa(1);
    if (arriba.length) layers.push(arriba);
    return { cols, rows, grid, layers, orient: 'h', ancho: 10, grosor: 2.4, minC: 0, minR: 0, usedCols: cols, usedRows: rows,
      nPieces: layers[0].length, palette: letras.map((l) => ({ rgb: TINTA[l] })) };
  }

  // ------------------------------------------------------------------- física
  // Vista desde arriba. Cada pieza es una cápsula: un segmento (hl) con radio r.
  // z es la altura sobre la mesa; tx y ty, cuánto se inclina.
  let azar = 7;
  const rnd = () => { azar = (azar * 16807) % 2147483647; return azar / 2147483647; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  let W = 0, H = 0, u = 1, HW = 0, HH = 0; // tamaño en px, px por mm y medio tamaño en mm
  let vertical = false, piezas = [], estorbos = [], principal = null, agarre = null;

  function medir() {
    const b = hero.getBoundingClientRect();
    W = Math.round(b.width); H = Math.round(b.height);
    vertical = W < 760;
    u = vertical ? clamp(W / 250, 1.3, 2.2) : Math.min(H / 290, W / 470);
    HW = W / 2 / u; HH = H / 2 / u;
    estorbos = [...document.querySelectorAll('.top [data-estorbo], #portada [data-estorbo]')].filter((e) => e.offsetParent).map((e) => {
      const q = e.getBoundingClientRect(), m = +e.dataset.estorbo || 0;
      return { x0: (q.left - b.left - m) / u - HW, x1: (q.right - b.left + m) / u - HW, y1: HH - (q.top - b.top - m) / u, y0: HH - (q.bottom - b.top + m) / u };
    });
  }

  function pieza(o) {
    const p = Object.assign({ x: 0, y: 0, a: 0, vx: 0, vy: 0, va: 0, z: 0, vz: 0, tx: 0, ty: 0, wx: 0, wy: 0, hl: 0, r: 5, esc: 1 }, o);
    p.m = p.hl ? 1 : 5;
    p.I = p.hl ? (p.hl * p.hl) / 2.5 : p.m * p.r * p.r * 0.5;
    piezas.push(p);
    return p;
  }
  const palito = (x, y, a, c) => pieza({ tipo: 'palito', x, y, a, hl: 52, r: 5.5, color: COLORES[c % COLORES.length] });
  function mosaico(R, x, y, a, tam) {
    const esc = tam / (Math.max(R.usedCols, R.usedRows) * R.ancho);
    return pieza({ tipo: 'mosaico', R, esc, x, y, a, r: (R.usedCols + R.usedRows) * R.ancho * esc * 0.245 });
  }

  function extremos(p) {
    const c = Math.cos(p.a) * p.hl, s = Math.sin(p.a) * p.hl;
    return [p.x - c, p.y - s, p.x + c, p.y + s];
  }
  // Puntos más cercanos entre dos segmentos.
  function cercanos(A, B) {
    const d1x = A[2] - A[0], d1y = A[3] - A[1], d2x = B[2] - B[0], d2y = B[3] - B[1];
    const rx = A[0] - B[0], ry = A[1] - B[1];
    const a = d1x * d1x + d1y * d1y, e = d2x * d2x + d2y * d2y, f = d2x * rx + d2y * ry;
    let s = 0, t = 0;
    if (a < 1e-6) t = e < 1e-6 ? 0 : clamp(f / e, 0, 1);
    else {
      const c = d1x * rx + d1y * ry;
      if (e < 1e-6) s = clamp(-c / a, 0, 1);
      else {
        const b = d1x * d2x + d1y * d2y, den = a * e - b * b;
        s = den > 1e-6 ? clamp((b * f - c * e) / den, 0, 1) : 0.5;
        t = (b * s + f) / e;
        if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
      }
    }
    return [A[0] + d1x * s, A[1] + d1y * s, B[0] + d2x * t, B[1] + d2y * t];
  }
  // Empuja la pieza en el punto (px, py) y le da el giro que corresponde.
  function empuja(p, px, py, nx, ny, prof, j) {
    const cx = px - p.x, cy = py - p.y, giro = cx * ny - cy * nx;
    p.x += nx * prof; p.y += ny * prof;
    p.a += clamp((giro * prof * p.m) / p.I, -0.04, 0.04);
    p.vx += (nx * j) / p.m; p.vy += (ny * j) / p.m;
    p.va += (giro * j) / p.I;
  }

  function paso(h) {
    for (const p of piezas) {
      if (agarre && agarre.p === p) {
        const g = agarre, c = Math.cos(p.a), s = Math.sin(p.a);
        const ox = g.lx * c - g.ly * s, oy = g.lx * s + g.ly * c;
        const ax = (g.x - p.x - ox) * 16, ay = (g.y - p.y - oy) * 16, k = 1 - Math.exp(-22 * h);
        p.vx += (ax - p.vx) * k; p.vy += (ay - p.vy) * k;
        p.va += ((ox * ay - oy * ax) * p.m * 1.4 / p.I) * h;
        p.va *= Math.exp(-5 * h);
        p.z += (26 - p.z) * (1 - Math.exp(-12 * h)); p.vz = 0;
        p.wx += (-p.vy * 0.0012 - p.tx) * 160 * h; p.wy += (p.vx * 0.0012 - p.ty) * 160 * h;
      } else {
        if (p.z > 0 || p.vz > 0) {
          p.vz -= 1100 * h; p.z += p.vz * h;
          if (p.z <= 0) {
            const golpe = -p.vz;
            p.z = 0; p.vz = golpe > 90 ? golpe * 0.28 : 0;
            p.wx += (rnd() - 0.5) * golpe * 0.008; p.wy += (rnd() - 0.5) * golpe * 0.008;
          }
        } else {
          const f = Math.exp(-3.4 * h);
          p.vx *= f; p.vy *= f; p.va *= f;
        }
      }
      p.wx += -p.tx * 260 * h; p.wy += -p.ty * 260 * h;
      const am = Math.exp(-9 * h); p.wx *= am; p.wy *= am;
      p.tx = clamp(p.tx + p.wx * h, -0.6, 0.6); p.ty = clamp(p.ty + p.wy * h, -0.6, 0.6);
      p.x += p.vx * h; p.y += p.vy * h; p.a += p.va * h;
    }
    const en = piezas.filter((p) => p.z < 7 && !(agarre && agarre.p === p));
    const E = en.map(extremos);
    for (let i = 0; i < en.length; i++) {
      for (let j = i + 1; j < en.length; j++) {
        const A = en[i], B = en[j], R = A.r + B.r + 1.5;
        if (Math.hypot(A.x - B.x, A.y - B.y) > R + A.hl + B.hl) continue;
        const q = cercanos(E[i], E[j]);
        let nx = q[0] - q[2], ny = q[1] - q[3], d = Math.hypot(nx, ny);
        if (d >= R) continue;
        if (d < 0.01) { nx = A.x - B.x || 0.1; ny = A.y - B.y || 0.1; d = Math.hypot(nx, ny); nx /= d; ny /= d; d = 0; } else { nx /= d; ny /= d; }
        const prof = Math.min((R - d) * 0.4, 1.2), wa = B.m / (A.m + B.m);
        const rel = (A.vx - B.vx) * nx + (A.vy - B.vy) * ny;
        const jj = rel < 0 ? (-1.35 * rel) / (1 / A.m + 1 / B.m) : 0;
        empuja(A, q[0], q[1], nx, ny, prof * wa, jj);
        empuja(B, q[2], q[3], -nx, -ny, prof * (1 - wa), jj);
      }
    }
    for (const p of en) {
      const e = extremos(p), pts = p.hl ? [0, 1, 0.5, 0.25, 0.75, 0.125, 0.375, 0.625, 0.875].map((k) => [e[0] + (e[2] - e[0]) * k, e[1] + (e[3] - e[1]) * k]) : [[p.x, p.y]];
      for (const [x, y] of pts) {
        const roce = (nx, ny, d) => { const v = p.vx * nx + p.vy * ny; empuja(p, x, y, nx, ny, Math.min(d * 0.5, 2), v < 0 ? -1.3 * v * p.m : 0); };
        const m = p.r * (p.hl ? 1 : 0.8); // los mosaicos pueden asomar un poco fuera del borde
        if (x < -HW + m) roce(1, 0, -HW + m - x); if (x > HW - m) roce(-1, 0, x - HW + m);
        if (y < -HH + m) roce(0, 1, -HH + m - y); if (y > HH - m) roce(0, -1, y - HH + m);
        for (const o of estorbos) {
          const cx = clamp(x, o.x0, o.x1), cy = clamp(y, o.y0, o.y1), dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
          if (d >= p.r) continue;
          if (d > 0.01) { roce(dx / d, dy / d, p.r - d); continue; }
          const sal = [[x - o.x0, -1, 0], [o.x1 - x, 1, 0], [y - o.y0, 0, -1], [o.y1 - y, 0, 1]].sort((q, w) => q[0] - w[0])[0];
          roce(sal[1], sal[2], sal[0] + p.r);
        }
      }
    }
  }
  const quieta = (p) => p.z === 0 && p.vz === 0 && Math.abs(p.vx) + Math.abs(p.vy) < 1.5 && Math.abs(p.va) < 0.02 && Math.abs(p.wx) + Math.abs(p.wy) + Math.abs(p.tx) + Math.abs(p.ty) < 0.02;

  // --------------------------------------------------------------- composición
  const MINIS = Object.fromEntries(Object.entries(DIBUJOS).map(([k, v]) => [k, dibujoAMosaico(v)]));
  function componer() {
    medir();
    quitar(piezas);
    piezas = []; principal = null; agarre = null; azar = 7;
    const R = window.PalitosR;
    const X = (f) => (f * 2 - 1) * HW, Y = (f) => (1 - f * 2) * HH; // de 0..1 a mm
    // Zona libre: en celular, debajo de los botones; en computadora, a la derecha.
    const libre = vertical && estorbos.length ? (HH - Math.min(...estorbos.filter((e) => e.y1 > 0 || e.y0 > -HH * 0.6).map((e) => e.y0))) / (2 * HH) : 0;
    if (vertical) {
      const Yl = (f) => Y(libre + (0.93 - libre) * f);
      if (R && R.nPieces) principal = mosaico(R, X(0.36), Yl(0.45), 0.1, 138);
      mosaico(MINIS.llama, X(0.84), Yl(0.3), -0.14, 84);
      mosaico(MINIS.estrella, X(0.83), Yl(0.78), 0.25, 74);
      [[0.3, 0.98, 0.12, 1], [0.05, 0.4, 1.45, 4], [0.62, 0.02, -0.2, 0], [0.6, 0.6, 1.2, 3], [0.45, 0.9, 0.3, 6]].forEach((q) => palito(X(q[0]), Yl(q[1]), q[2], q[3]));
    } else {
      if (R && R.nPieces) principal = mosaico(R, X(0.68), Y(0.44), 0.09, 158);
      mosaico(MINIS.llama, X(0.92), Y(0.3), -0.16, 100);
      mosaico(MINIS.estrella, X(0.54), Y(0.79), 0.3, 84);
      mosaico(MINIS.pez, X(0.86), Y(0.8), 0.18, 104);
      const lista = [[0.52, 0.17, 0.5, 0], [0.5, 0.42, 1.35, 4], [0.62, 0.1, 2.9, 5], [0.95, 0.62, 1.1, 3], [0.8, 0.6, 0.7, 8], [0.7, 0.84, -0.5, 1],
        [0.8, 0.13, -0.12, 2], [0.56, 0.6, -0.7, 6], [0.44, 0.92, 0.1, 7], [0.66, 0.95, -0.1, 4]];
      lista.slice(0, W < 1100 || H < 560 ? 6 : 10).forEach((q) => palito(X(q[0]), Y(q[1]), q[2], q[3]));
    }
    for (let i = 0; i < 260; i++) paso(1 / 120); // se acomodan antes de mostrarse
    // Lo que no encontró sitio y quedaría encima de un texto o un botón, no se pone.
    piezas = piezas.filter((p) => p === principal || (Math.abs(p.y) < HH - 3 && !tapaTexto(p)));
    for (const p of piezas) p.vx = p.vy = p.va = 0;
  }
  function tapaTexto(p) {
    const e = extremos(p);
    for (let k = 0; k <= 1; k += 0.05) {
      const x = e[0] + (e[2] - e[0]) * k, y = e[1] + (e[3] - e[1]) * k;
      if (estorbos.some((o) => Math.hypot(x - clamp(x, o.x0, o.x1), y - clamp(y, o.y0, o.y1)) < p.r * (p.hl ? 0.8 : 0.75))) return true;
    }
    return false;
  }

  // -------------------------------------------------------------- foto (2D)
  function dibujarFoto() {
    const d = Math.min(window.devicePixelRatio || 1, 2);
    foto.width = W * d; foto.height = H * d;
    const x = foto.getContext('2d');
    for (const p of piezas) {
      x.setTransform(d, 0, 0, d, 0, 0);
      x.translate((p.x + HW) * u, (HH - p.y) * u);
      x.rotate(-p.a);
      x.shadowColor = 'rgba(22,36,58,.32)'; x.shadowBlur = 9 * d; x.shadowOffsetX = 4 * d; x.shadowOffsetY = 6 * d;
      if (p.tipo === 'palito') {
        const L = 57 * u, r = 5.2 * u, g = x.createLinearGradient(0, -r, 0, r), c = p.color.join(',');
        g.addColorStop(0, `rgb(${p.color.map((v) => Math.min(255, v + 34)).join(',')})`); g.addColorStop(0.3, `rgb(${c})`);
        g.addColorStop(1, `rgb(${p.color.map((v) => Math.round(v * 0.86)).join(',')})`);
        x.fillStyle = g; x.beginPath();
        x.moveTo(-L + r, -r); x.lineTo(L - r, -r); x.arc(L - r, 0, r, -Math.PI / 2, Math.PI / 2); x.lineTo(-L + r, r); x.arc(-L + r, 0, r, Math.PI / 2, Math.PI * 1.5);
        x.fill();
      } else {
        const w = p.R.usedCols * p.R.ancho * p.esc * u, h = p.R.usedRows * p.R.ancho * p.esc * u;
        x.imageSmoothingQuality = 'high';
        x.drawImage(api.renderMosaicImage(p.R, Math.max(w, h) * d), -w / 2, -h / 2, w, h);
      }
    }
  }

  // --------------------------------------------------------------- mesa 3D
  let T = null, motor = null, render = null, escena, camara, luz, geoPalito, vetas, modo = 'foto', visible = true;
  const mira = { x: 0, y: 0, tx: 0, ty: 0 };

  function crearMesa() {
    render = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    render.setPixelRatio(Math.min(window.devicePixelRatio || 1, vertical ? 1.75 : 2));
    render.shadowMap.enabled = true;
    render.shadowMap.type = T.PCFShadowMap;
    caja.appendChild(render.domElement);
    render.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); aLigera('sin 3D'); });
    escena = new T.Scene();
    camara = new T.PerspectiveCamera(24, 1, 10, 5000);
    escena.add(new T.HemisphereLight(0xffffff, 0xd9cfc0, 1.75));
    luz = new T.DirectionalLight(0xffffff, 2.3);
    luz.castShadow = true;
    luz.shadow.mapSize.setScalar(vertical ? 1024 : 2048);
    luz.shadow.radius = 5; luz.shadow.bias = -0.0006; luz.shadow.normalBias = 0.4;
    escena.add(luz, luz.target);
    const piso = new T.Mesh(new T.PlaneGeometry(4000, 4000), new T.ShadowMaterial({ color: 0x16243a, opacity: 0.24 }));
    piso.receiveShadow = true;
    escena.add(piso);
    const s = new T.Shape(), L = 51.4, r = 4.6;
    s.moveTo(-L, -r); s.lineTo(L, -r); s.absarc(L, 0, r, -Math.PI / 2, Math.PI / 2, false); s.lineTo(-L, r); s.absarc(-L, 0, r, Math.PI / 2, Math.PI * 1.5, false);
    geoPalito = new T.ExtrudeGeometry(s, { depth: 1.6, bevelEnabled: true, bevelSize: 0.6, bevelThickness: 0.6, bevelSegments: 3, curveSegments: 14 });
    geoPalito.translate(0, 0, 0.6);
    // Veta de madera, en gris, para que se note bajo cualquier pintura.
    const c = document.createElement('canvas'); c.width = 256; c.height = 32;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 256, 32);
    for (let i = 0; i < 26; i++) {
      const y = rnd() * 32; x.strokeStyle = `rgba(80,50,20,${0.05 + rnd() * 0.12})`; x.lineWidth = 0.5 + rnd();
      x.beginPath(); x.moveTo(0, y); x.bezierCurveTo(80, y + rnd() * 5 - 2.5, 170, y + rnd() * 5 - 2.5, 256, y); x.stroke();
    }
    vetas = new T.CanvasTexture(c); vetas.colorSpace = T.SRGBColorSpace; vetas.wrapS = vetas.wrapT = T.RepeatWrapping; vetas.repeat.set(1 / 114, 1 / 11); vetas.anisotropy = 4;
    encuadrar();
  }
  function encuadrar() {
    render.setSize(W, H);
    camara.aspect = W / H;
    mover();
    camara.updateProjectionMatrix();
    luz.position.set(-160, 230, 420);
    const q = luz.shadow.camera, s = Math.hypot(HW, HH) * 1.05;
    q.left = q.bottom = -s; q.right = q.top = s; q.near = 10; q.far = 1100; q.updateProjectionMatrix();
  }
  function mover() {
    const d = H / u / 2 / Math.tan((camara.fov * Math.PI) / 360);
    camara.position.set(mira.x * 26, -d * 0.12 + mira.y * 20, d * 0.993);
    camara.lookAt(0, 0, 0);
  }

  function malla(p) {
    const g = new T.Group();
    if (p.tipo === 'palito') {
      const m = new T.Mesh(geoPalito, new T.MeshStandardMaterial({ color: new T.Color(`rgb(${p.color.join(',')})`), map: vetas, roughness: 0.55 }));
      g.add(m);
    } else if (p.R.cols * p.R.rows <= 2600) {
      g.add(motor.buildGroup(p.R, false));
      g.scale.setScalar(p.esc);
    } else {
      // Mosaico muy detallado: una lámina con su imagen, para que no pese.
      const w = p.R.usedCols * p.R.ancho * p.esc, h = p.R.usedRows * p.R.ancho * p.esc;
      const t = new T.CanvasTexture(api.renderMosaicImage(p.R, 1024)); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
      const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshStandardMaterial({ map: t, alphaTest: 0.5, roughness: 0.8, side: T.DoubleSide }));
      m.userData.lamina = true;
      g.add(m);
    }
    g.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    const caja3 = new T.Box3().setFromObject(g);
    p.piso = p.tipo === 'palito' ? 0 : -caja3.min.z + 0.4;
    escena.add(g);
    p.malla = g;
  }
  function quitar(lista) {
    for (const p of lista) {
      if (!p.malla) continue;
      escena.remove(p.malla);
      p.malla.traverse((o) => {
        if (!o.isMesh) return;
        if (o.geometry !== geoPalito) o.geometry.dispose();
        if (o.material.map && o.material.map !== vetas) o.material.map.dispose();
        o.material.dispose();
      });
      p.malla = null;
    }
  }
  function colocar() {
    for (const p of piezas) {
      if (!p.malla) malla(p);
      // Al inclinarse no debe atravesar la mesa.
      const alza = (Math.abs(Math.sin(p.tx)) + Math.abs(Math.sin(p.ty))) * (p.hl + p.r) * 0.5;
      p.malla.position.set(p.x, p.y, p.z + p.piso + alza);
      p.malla.rotation.set(p.tx, p.ty, p.a);
    }
  }

  // ---------------------------------------------------------------- animación
  const medida = { cuadros: 0, ms: [], calidad: 2, inicio3d: 0 };
  let antes = 0, resto = 0, activo = 0, ociosa = 0;
  function cuadro(ahora) {
    if (modo !== '3d') return;
    requestAnimationFrame(cuadro);
    if (!visible || document.hidden) { antes = 0; return; }
    const dt = antes ? (ahora - antes) / 1000 : 0;
    antes = ahora;
    mira.x += (mira.tx - mira.x) * 0.07; mira.y += (mira.ty - mira.y) * 0.07;
    const mirando = Math.abs(mira.tx - mira.x) + Math.abs(mira.ty - mira.y) > 0.004;
    const moviendo = agarre || !piezas.every(quieta);
    if (moviendo || mirando) activo = 4;
    // Si nadie toca nada, de vez en cuando una pieza da un saltito.
    if (!moviendo && ahora > ociosa) { ociosa = ahora + 3200; const p = piezas[Math.floor(Math.random() * piezas.length)]; if (p) salta(p, 0.6, 0.12); }
    if (activo <= 0) { resto = 0; return; } // todo quieto: no se gasta batería
    activo--;
    resto = Math.min(resto + dt, 0.05);
    while (resto >= 1 / 120) { paso(1 / 120); resto -= 1 / 120; }
    colocar();
    if (mirando) mover();
    render.render(escena, camara);
    if (dt > 0 && dt < 0.5) vigilar(dt * 1000);
  }
  // Mide la fluidez y baja la calidad en los equipos que no llegan.
  function vigilar(ms) {
    medida.cuadros++;
    if (medida.cuadros < 12) return;
    medida.ms.push(ms);
    if (medida.ms.length > 240) medida.ms.shift();
    if (medida.cuadros % 45 || forzada) return;
    const m = medida.ms.slice(-45).sort((a, b) => a - b)[22];
    if (m <= 30) return;
    if (--medida.calidad === 1) {
      render.setPixelRatio(1);
      luz.shadow.mapSize.setScalar(512);
      if (luz.shadow.map) { luz.shadow.map.dispose(); luz.shadow.map = null; }
      medida.cuadros = 0;
    } else aLigera('iba lento');
  }

  const salta = (p, f = 1, giro = 1) => { p.vz = 260 * f; p.va += (rnd() - 0.5) * 7 * f * giro; p.wx += (rnd() - 0.5) * 9 * f; p.wy += (rnd() - 0.5) * 9 * f; p.z = Math.max(p.z, 0.01); };

  function punto(e, z) {
    const b = hero.getBoundingClientRect();
    if (!T) return null;
    const v = new T.Vector3(((e.clientX - b.left) / W) * 2 - 1, 1 - ((e.clientY - b.top) / H) * 2, 0.5).unproject(camara).sub(camara.position);
    const k = (z - camara.position.z) / v.z;
    return { x: camara.position.x + v.x * k, y: camara.position.y + v.y * k };
  }
  function encontrar(q, holgura) {
    let mejor = null, md = Infinity;
    for (const p of piezas) {
      const e = extremos(p), c = cercanos([q.x, q.y, q.x, q.y], e);
      const d = Math.hypot(q.x - c[2], q.y - c[3]) - p.r;
      if (d < holgura && d < md) { md = d; mejor = p; }
    }
    return mejor;
  }
  function interaccion() {
    let ini = null;
    caja.addEventListener('pointerdown', (e) => {
      if (modo !== '3d') return;
      const q = punto(e, 3), p = encontrar(q, e.pointerType === 'touch' ? 9 : 3);
      if (!p) return;
      const c = Math.cos(-p.a), s = Math.sin(-p.a), dx = q.x - p.x, dy = q.y - p.y;
      agarre = { p, x: q.x, y: q.y, lx: dx * c - dy * s, ly: dx * s + dy * c, id: e.pointerId };
      ini = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      try { caja.setPointerCapture(e.pointerId); } catch (_) { /* sin captura */ }
      caja.classList.add('agarrando');
    });
    caja.addEventListener('pointermove', (e) => {
      if (modo !== '3d') return;
      if (agarre && agarre.id === e.pointerId) { const q = punto(e, 26); agarre.x = q.x; agarre.y = q.y; return; }
      if (e.pointerType === 'mouse') caja.classList.toggle('sobre', !!encontrar(punto(e, 3), 3));
    });
    const soltar = (e) => {
      if (!agarre || agarre.id !== e.pointerId) return;
      const p = agarre.p;
      agarre = null;
      caja.classList.remove('agarrando');
      const v = Math.hypot(p.vx, p.vy), t = v > 900 ? 900 / v : 1;
      p.vx *= t; p.vy *= t;
      if (e.type === 'pointerup' && ini && e.timeStamp - ini.t < 260 && Math.hypot(e.clientX - ini.x, e.clientY - ini.y) < 7) salta(p, 1.2);
    };
    caja.addEventListener('pointerup', soltar);
    caja.addEventListener('pointercancel', soltar); // en el celular, deslizar hacia arriba sigue bajando la página
    if (window.matchMedia('(pointer: fine)').matches) {
      hero.addEventListener('pointermove', (e) => { mira.tx = (e.clientX / window.innerWidth) * 2 - 1; mira.ty = 1 - (e.clientY / window.innerHeight) * 2; });
      hero.addEventListener('pointerleave', () => { mira.tx = mira.ty = 0; });
    }
  }

  // ------------------------------------------------------------------- modos
  const forzada = /^#(ligera|completa)$/.test(location.hash) ? location.hash.slice(1) : '';
  const menosMov = window.matchMedia('(prefers-reduced-motion: reduce)');
  function motivoLigera() {
    if (forzada) return forzada === 'ligera' ? 'forzada' : '';
    if (menosMov.matches) return 'menos movimiento';
    const red = navigator.connection;
    if (red && (red.saveData || /(^|-)2g|3g/.test(red.effectiveType || ''))) return 'datos o conexión lenta';
    if (navigator.deviceMemory && navigator.deviceMemory <= 2) return 'poca memoria';
    if (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2) return 'procesador lento';
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return 'sin 3D';
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      const nombre = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      const suelta = gl.getExtension('WEBGL_lose_context');
      if (suelta) suelta.loseContext();
      if (/swiftshader|llvmpipe|software|basic render/i.test(nombre)) return 'sin tarjeta gráfica';
    } catch (_) { return 'sin 3D'; }
    return '';
  }
  let motivo = '';
  function aLigera(por) {
    motivo = por;
    modo = 'ligera';
    root.classList.remove('mesa-3d');
    root.classList.add('mesa-ligera');
    if (render) { quitar(piezas); render.dispose(); render.domElement.remove(); render = null; }
    agarre = null;
    for (const p of piezas) { p.z = p.vz = p.vx = p.vy = p.va = p.tx = p.ty = 0; }
    dibujarFoto();
  }
  async function a3D() {
    if (!piezas.length) { componer(); dibujarFoto(); }
    const por = motivoLigera();
    if (por) { aLigera(por); return; }
    try {
      const t = performance.now();
      motor = window.__PALITOS3D__;
      T = await motor.engine();
      crearMesa();
      colocar();
      render.render(escena, camara);
      medida.inicio3d = Math.round(performance.now() - t);
      modo = '3d';
      root.classList.add('mesa-3d');
      interaccion();
      ociosa = performance.now() + 5000;
      piezas.forEach((p, i) => setTimeout(() => { if (!agarre || agarre.p !== p) salta(p, 0.75, 0.08); }, 120 + i * 70)); // saludo
      requestAnimationFrame(cuadro);
    } catch (e) {
      console.warn('[mesa] no se pudo mostrar el 3D', e);
      aLigera('error');
    }
  }

  // -------------------------------------------------- conexión con la página
  let imagenId = -1, pendiente = 0;
  function nuevoMosaico() {
    const R = window.PalitosR, id = api.state().srcId;
    if (!piezas.length) { imagenId = id; componer(); dibujarFoto(); return; }
    if (!R || !R.nPieces) return;
    const otra = id !== imagenId;
    imagenId = id;
    clearTimeout(pendiente);
    // Si solo cambió un ajuste, se espera a que la persona termine de moverlo.
    pendiente = setTimeout(() => {
      const v = principal || { x: 0, y: 0, a: 0.09 };
      if (principal) { quitar([principal]); piezas.splice(piezas.indexOf(principal), 1); if (agarre && agarre.p === principal) agarre = null; }
      principal = mosaico(R, v.x, v.y, v.a, vertical ? 138 : 158);
      piezas.unshift(piezas.pop());
      if (modo === '3d') { if (otra) { principal.z = 150; principal.wx = 4; principal.wy = -5; } activo = 4; } else dibujarFoto();
    }, otra ? 0 : 350);
  }
  window.addEventListener('palitos:result', () => {
    if (imagenId >= 0 && api.state().srcId !== imagenId) { // ya eligió una imagen: el plano pasa a ser el siguiente paso
      root.classList.add('con-imagen');
      document.querySelector('.btn-plano').textContent = 'Ver mi plano';
    }
    nuevoMosaico();
  });
  // El botón de subir es una etiqueta: que también funcione con el teclado.
  document.querySelector('.hero-actions .btn-primary').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); document.getElementById('file').click(); }
  });

  if (window.PalitosR) nuevoMosaico(); // el primer mosaico ya estaba calculado

  document.getElementById('sacudir').addEventListener('click', () => {
    piezas.forEach((p) => { salta(p, 1 + rnd() * 0.6); p.vx += (rnd() - 0.5) * 420; p.vy += (rnd() - 0.5) * 420; });
  });
  document.getElementById('masPalitos').addEventListener('click', () => {
    const sueltos = piezas.filter((p) => p.tipo === 'palito'), max = vertical ? 12 : 26;
    if (sueltos.length >= max) { quitar([sueltos[0]]); piezas.splice(piezas.indexOf(sueltos[0]), 1); }
    const p = palito((vertical ? rnd() - 0.5 : rnd() * 0.9) * HW, (rnd() - 0.6) * HH, rnd() * 6, Math.floor(rnd() * COLORES.length));
    p.z = 170; p.va = (rnd() - 0.5) * 8;
  });
  document.getElementById('ordenar').addEventListener('click', () => { componer(); piezas.forEach((p, i) => { p.z = 60 + i * 9; }); });

  if ('IntersectionObserver' in window) new IntersectionObserver((e) => { visible = e[0].isIntersecting; antes = 0; activo = 4; }).observe(hero);
  let espera = 0;
  const acomodar = () => {
    clearTimeout(espera);
    espera = setTimeout(() => {
      const b = hero.getBoundingClientRect();
      if (Math.abs(b.width - W) < 2 && Math.abs(b.height - H) < 2) return;
      componer();
      if (modo === '3d') { encuadrar(); activo = 4; } else dibujarFoto();
    }, 150);
  };
  if ('ResizeObserver' in window) new ResizeObserver(acomodar).observe(hero); else window.addEventListener('resize', acomodar);
  menosMov.addEventListener('change', () => { if (menosMov.matches && modo === '3d') aLigera('menos movimiento'); });

  // El 3D empieza cuando la página ya cargó y el navegador está libre.
  const empezar = () => (window.requestIdleCallback || ((f) => setTimeout(f, 300)))(a3D, { timeout: 2500 });
  if (document.readyState === 'complete') empezar(); else window.addEventListener('load', empezar);
  // Al llegar la letra del título cambian las medidas.
  if (document.fonts) document.fonts.ready.then(() => { if (piezas.length && modo === 'foto') { componer(); dibujarFoto(); } });

  window.__MESA__ = {
    estado: () => {
      const o = medida.ms.slice().sort((a, b) => a - b);
      return { modo, motivo, piezas: piezas.length, calidad: medida.calidad, preparar3dMs: medida.inicio3d, muestras: o.length,
        msMediana: +(o[Math.floor(o.length / 2)] || 0).toFixed(1), msP95: +(o[Math.floor(o.length * 0.95)] || 0).toFixed(1), triangulos: render ? render.info.render.triangles : 0, W, H };
    },
    piezas: () => piezas, paso, componer,
  };
})();
