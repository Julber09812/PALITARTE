/*
 * Descargas y compartir (script clásico, IIFE):
 *   - Guía paso a paso en PDF (portada, materiales y una página por capa).
 *   - Plantilla a tamaño real en PDF, repartida en hojas A4 / Carta / A3.
 *   - Imagen del plano (PNG).
 *   - A2, A1 y Mural de clase: «Premium · Próximamente».
 *   - Compartir una imagen del mosaico con la marca.
 * jsPDF (lib/vendor) se carga solo al descargar un PDF.
 */
(function () {
  'use strict';

  const api = window.__PALITOS__;
  if (!api) return;
  const $ = (s) => document.querySelector(s);

  // TODO: pega aquí el enlace de un formulario (por ejemplo, Google Forms) para
  // que la gente deje su correo y le avises cuando lleguen A2, A1 y el Mural de clase.
  const FORM_URL = '';
  const SITE = 'palitarte.vercel.app';

  const PAPERS = {
    a4: { name: 'A4', w: 210, h: 297 },
    carta: { name: 'Carta', w: 215.9, h: 279.4 },
    a3: { name: 'A3', w: 297, h: 420 },
  };
  const NAVY = [30, 58, 95], ORANGE = [255, 138, 31], MUTED = [91, 107, 128];
  const LINE = [242, 222, 194], SOFT = [255, 225, 189], CREAM = [255, 246, 233], GRID = [236, 228, 214];

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  const fmt = (n) => n.toLocaleString('es');
  const cm = (mm) => (mm / 10).toLocaleString('es', { maximumFractionDigits: 1 });
  const cellAt = (R, p, i) => (R.orient === 'h' ? { r: p.line, c: p.pos + i } : { r: p.pos + i, c: p.line });
  const colorOf = (R, p, i) => {
    if (p.color >= 0) return p.color;
    const { r, c } = cellAt(R, p, i);
    return R.grid[r * R.cols + c];
  };

  function saveBlob(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  // ------------------------------------------------------------ jsPDF diferido
  let jspdfLoading = null;
  function loadJsPDF() {
    if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
    if (jspdfLoading) return jspdfLoading;
    jspdfLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'lib/vendor/jspdf.umd.min.js';
      s.onload = () => (window.jspdf && window.jspdf.jsPDF ? resolve(window.jspdf.jsPDF) : reject(new Error('jsPDF no disponible')));
      s.onerror = () => { jspdfLoading = null; reject(new Error('No se pudo cargar jsPDF')); };
      document.head.appendChild(s);
    });
    return jspdfLoading;
  }

  // --------------------------------------------------------- dibujo en el PDF
  // Contorno de un palito con puntas redondeadas (curvas de Bézier).
  function stickOutline(doc, b, horiz, rs, re, style) {
    const K = 0.5523;
    const segs = [];
    let x0, y0;
    if (horiz) {
      const r = b.h / 2, k = K * r;
      const xa = b.x + (rs ? r : 0), xb = b.x + b.w - (re ? r : 0);
      x0 = xa; y0 = b.y;
      segs.push([xb - xa, 0]);
      if (re) { segs.push([k, 0, r, r - k, r, r]); segs.push([0, k, -(r - k), r, -r, r]); }
      else segs.push([0, b.h]);
      segs.push([-(xb - xa), 0]);
      if (rs) { segs.push([-k, 0, -r, -(r - k), -r, -r]); segs.push([0, -k, r - k, -r, r, -r]); }
      else segs.push([0, -b.h]);
    } else {
      const r = b.w / 2, k = K * r;
      const ya = b.y + (rs ? r : 0), yb = b.y + b.h - (re ? r : 0);
      x0 = b.x; y0 = ya;
      segs.push([0, yb - ya]);
      if (re) { segs.push([0, k, r - k, r, r, r]); segs.push([k, 0, r, -(r - k), r, -r]); }
      else segs.push([b.w, 0]);
      segs.push([0, -(yb - ya)]);
      if (rs) { segs.push([0, -k, -(r - k), -r, -r, -r]); segs.push([-k, 0, -r, r - k, -r, r]); }
      else segs.push([-b.w, 0]);
    }
    doc.lines(segs, x0, y0, [1, 1], style, true);
  }

  // Un palito (o trozo) con sus tramos pintados, contorno y números.
  function drawPiece(doc, R, p, ox, oy, cell, opt) {
    const horiz = R.orient === 'h';
    const g = cell * 0.07;
    let bx, by, bw, bh;
    if (horiz) { bx = ox + (p.pos - opt.c0) * cell; by = oy + (p.line - opt.r0) * cell; bw = p.len * cell; bh = cell; }
    else { bx = ox + (p.line - opt.c0) * cell; by = oy + (p.pos - opt.r0) * cell; bw = cell; bh = p.len * cell; }
    const b = { x: bx + g / 2, y: by + g / 2, w: bw - g, h: bh - g };
    const r = (horiz ? b.h : b.w) / 2;
    const start = horiz ? b.x : b.y, end = horiz ? b.x + b.w : b.y + b.h;
    const base = horiz ? bx : by;
    for (let i = 0; i < p.len; i++) {
      let s = base + i * cell, e = s + cell;
      if (i === 0) s = start;
      if (i === p.len - 1) e = end;
      let rgb = R.palette[colorOf(R, p, i)].rgb;
      if (opt.ghost) rgb = rgb.map((v) => Math.round(v + (255 - v) * 0.8));
      doc.setFillColor(rgb[0], rgb[1], rgb[2]);
      let a0 = s, a1 = e;
      const circle = (center) => {
        if (horiz) doc.circle(center, b.y + r, r, 'F');
        else doc.circle(b.x + r, center, r, 'F');
      };
      if (i === 0 && p.rs) { circle(s + r); a0 = s + r; }
      if (i === p.len - 1 && p.re) { circle(e - r); a1 = e - r; }
      if (a1 > a0 + 0.01) {
        if (horiz) doc.rect(a0, b.y, a1 - a0, b.h, 'F');
        else doc.rect(b.x, a0, b.w, a1 - a0, 'F');
      }
    }
    if (opt.ghost) { doc.setDrawColor(205, 200, 190); doc.setLineWidth(0.1); }
    else { doc.setDrawColor(70, 60, 50); doc.setLineWidth(0.2); }
    stickOutline(doc, b, horiz, p.rs, p.re, 'S');

    if (opt.numbers && !opt.ghost) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(opt.fontPt);
      const label = (ci, x, y) => {
        const c = R.palette[ci].rgb;
        if (lum(c) > 140) doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]); else doc.setTextColor(255, 255, 255);
        doc.text(String(ci + 1), x, y, { align: 'center', baseline: 'middle' });
      };
      if (p.color >= 0) {
        if (horiz) label(p.color, bx + bw / 2, by + bh / 2);
        else label(p.color, bx + bw / 2, by + bh / 2);
      } else {
        for (let i = 0; i < p.len; i++) {
          const { r: rr, c } = cellAt(R, p, i);
          if (c < opt.c0 || c >= opt.c1 || rr < opt.r0 || rr >= opt.r1) continue;
          label(colorOf(R, p, i), ox + (c - opt.c0 + 0.5) * cell, oy + (rr - opt.r0 + 0.5) * cell);
        }
      }
    }
  }

  const pieceInTile = (R, p, t) => {
    if (R.orient === 'h') return p.line >= t.r0 && p.line < t.r1 && p.pos < t.c1 && p.pos + p.len > t.c0;
    return p.line >= t.c0 && p.line < t.c1 && p.pos < t.r1 && p.pos + p.len > t.r0;
  };

  // Un trozo (t) de una capa: cuadrícula, capa anterior en gris, piezas, reglas.
  function drawTile(doc, R, k, t, ox, oy, cell, fontPt) {
    const w = (t.c1 - t.c0) * cell, h = (t.r1 - t.r0) * cell;
    doc.setDrawColor(GRID[0], GRID[1], GRID[2]);
    doc.setLineWidth(0.1);
    for (let c = 0; c <= t.c1 - t.c0; c++) doc.line(ox + c * cell, oy, ox + c * cell, oy + h);
    for (let r = 0; r <= t.r1 - t.r0; r++) doc.line(ox, oy + r * cell, ox + w, oy + r * cell);
    const opt = { c0: t.c0, c1: t.c1, r0: t.r0, r1: t.r1, numbers: true, fontPt, ghost: false };
    doc.saveGraphicsState();
    doc.rect(ox, oy, w, h, null);
    doc.clip();
    doc.discardPath();
    if (k > 0) for (const p of R.layers[k - 1]) if (pieceInTile(R, p, t)) drawPiece(doc, R, p, ox, oy, cell, { ...opt, ghost: true });
    for (const p of R.layers[k]) if (pieceInTile(R, p, t)) drawPiece(doc, R, p, ox, oy, cell, opt);
    doc.restoreGraphicsState();
    // Reglas con el número de columna y fila (sirven para unir hojas).
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(clamp(cell * 1.5, 5, 8));
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    const step = cell >= 5 ? 1 : cell >= 2.5 ? 5 : 10;
    for (let c = t.c0; c < t.c1; c++) {
      if (c === t.c0 || (c + 1) % step === 0) doc.text(String(c + 1), ox + (c - t.c0 + 0.5) * cell, oy - 1.4, { align: 'center' });
    }
    for (let r = t.r0; r < t.r1; r++) {
      if (r === t.r0 || (r + 1) % step === 0) doc.text(String(r + 1), ox - 1.4, oy + (r - t.r0 + 0.5) * cell, { align: 'right', baseline: 'middle' });
    }
  }

  function heading(doc, text, x, y, size) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(size || 20);
    doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
    doc.text(text, x, y);
  }
  function para(doc, text, x, y, maxW, size, color) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(size || 10.5);
    const c = color || NAVY;
    doc.setTextColor(c[0], c[1], c[2]);
    const lines = doc.splitTextToSize(text, maxW);
    doc.text(lines, x, y);
    return y + lines.length * (size || 10.5) * 0.45;
  }
  function footer(doc, W, H, label) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text('Hecho con ' + SITE, 14, H - 8);
    if (label) doc.text(label, W - 14, H - 8, { align: 'right' });
  }

  function usedRange(R) {
    return { c0: R.minC, c1: R.minC + R.usedCols, r0: R.minR, r1: R.minR + R.usedRows };
  }

  // ------------------------------------------------------------- guía (PDF)
  function buildGuide(jsPDF, R, paperKey) {
    const P = PAPERS[paperKey];
    const doc = new jsPDF({ unit: 'mm', format: [P.w, P.h], orientation: 'portrait', compress: true });
    const W = P.w, H = P.h, M = 14;
    const noun = api.stickName();
    const n = R.layers.length;
    const buy = Math.ceil(R.sticks * 1.1);
    const enteros = R.pieza === 'enteros';
    doc.setProperties({ title: 'Palitarte · Guía de tu mosaico', creator: 'Palitarte' });

    // --- Portada
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(38);
    doc.setTextColor(ORANGE[0], ORANGE[1], ORANGE[2]);
    doc.text('PALITARTE', W / 2, M + 16, { align: 'center' });
    doc.setFontSize(16);
    doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
    doc.text(doc.splitTextToSize('Guía para armar tu mosaico de ' + noun, W - 2 * M), W / 2, M + 27, { align: 'center' });
    const img = api.renderMosaicImage(R, 1400);
    const boxW = W - 2 * M, boxH = H * 0.45, top = M + 38;
    const s = Math.min(boxW / img.width, boxH / img.height);
    doc.addImage(img.toDataURL('image/png'), 'PNG', (W - img.width * s) / 2, top + (boxH - img.height * s) / 2, img.width * s, img.height * s);
    const facts = [
      ['Tamaño final', `${cm(R.usedCols * R.ancho)} × ${cm(R.usedRows * R.ancho)} cm`],
      ['Palitos', `${fmt(R.sticks)} (compra ${fmt(buy)})`],
      ['Piezas a pegar', fmt(R.nPieces)],
      [R.colorMode === 'madera' ? 'Tonos' : 'Colores', String(R.palette.length)],
      ['Capas', `${n} (${(n * R.grosor).toLocaleString('es', { maximumFractionDigits: 1 })} mm de relieve)`],
      ['Palito', `${R.largo} × ${R.ancho} mm`],
    ];
    const fy = top + boxH + 8, gap = 4, fw = (W - 2 * M - 2 * gap) / 3, fh = 19;
    facts.forEach(([label, value], i) => {
      const x = M + (i % 3) * (fw + gap), y = fy + Math.floor(i / 3) * (fh + gap);
      doc.setFillColor(i === 0 ? SOFT[0] : 255, i === 0 ? SOFT[1] : 255, i === 0 ? SOFT[2] : 255);
      doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
      doc.setLineWidth(0.4);
      doc.roundedRect(x, y, fw, fh, 3, 3, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
      doc.text(label, x + 4, y + 6.5);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
      doc.text(doc.splitTextToSize(value, fw - 8), x + 4, y + 13);
    });
    footer(doc, W, H);

    // --- Materiales y pasos
    doc.addPage([W, H], 'portrait');
    heading(doc, 'Materiales', M, M + 8);
    const paintTool = R.colorMode === 'madera'
      ? 'Tinte para madera en varios tonos (o un quemador, siempre con un adulto)'
      : 'Témperas o acrílicos y un pincel delgado';
    const items = [
      `${fmt(buy)} ${noun} (incluye un 10 % extra por roturas)`,
      `Una base de cartón de ${cm(R.cols * R.ancho)} × ${cm(R.rows * R.ancho)} cm`,
      'Cola blanca o silicona fría',
      paintTool,
    ];
    if (!enteros || R.nPieces > R.sticks) items.push('Una tijera fuerte o un cortaúñas para cortar palitos (con ayuda de un adulto)');
    let y = M + 16;
    items.forEach((t) => { y = para(doc, '•  ' + t, M, y, W - 2 * M, 10.5) + 1.5; });

    y += 4;
    heading(doc, R.colorMode === 'madera' ? 'Tonos' : 'Colores', M, y, 14);
    y += 6;
    const cols = enteros ? ['N.º', 'Color', 'Altura', 'Cuadros a pintar'] : ['N.º', 'Color', 'Altura', 'Cuadros', 'Piezas', 'Palitos'];
    const colX = enteros ? [M, M + 14, M + 104, W - M] : [M, M + 14, M + 90, M + 128, M + 152, W - M];
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    cols.forEach((c, i) => doc.text(c, colX[i], y, { align: i >= 3 ? 'right' : 'left' }));
    y += 3;
    R.palette.forEach((p, i) => {
      if (y > H - 50) { doc.addPage([W, H], 'portrait'); y = M + 8; }
      doc.setDrawColor(LINE[0], LINE[1], LINE[2]);
      doc.setLineWidth(0.3);
      doc.line(M, y, W - M, y);
      const ry = y + 6;
      doc.setFillColor(p.rgb[0], p.rgb[1], p.rgb[2]);
      doc.setDrawColor(120, 120, 120);
      doc.roundedRect(colX[1], ry - 3.6, 6, 6, 1, 1, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
      doc.text(String(i + 1), colX[0], ry + 0.6);
      doc.setFont('helvetica', 'normal');
      doc.text(p.name + (R.colorMode === 'pintado' ? '  ' + hex(p.rgb) : ''), colX[1] + 9, ry + 0.6);
      const h = R.heights[i] || 0;
      doc.text(h === 0 ? 'Base' : `+${h} ${h === 1 ? 'capa' : 'capas'}`, colX[2], ry + 0.6);
      if (enteros) doc.text(fmt(p.cells), colX[3], ry + 0.6, { align: 'right' });
      else {
        doc.text(fmt(p.cells), colX[3], ry + 0.6, { align: 'right' });
        doc.text(fmt(p.pieces), colX[4], ry + 0.6, { align: 'right' });
        doc.text(fmt(p.sticks), colX[5], ry + 0.6, { align: 'right' });
      }
      y += 9;
    });

    y += 6;
    if (y > H - 60) { doc.addPage([W, H], 'portrait'); y = M + 8; }
    heading(doc, 'Cómo armarlo', M, y, 14);
    y += 7;
    const dir = R.orient === 'h' ? 'acostados (horizontales)' : 'parados (verticales)';
    const steps = enteros ? [
      `Pinta los palitos antes de pegarlos. En el plano, cada cuadro tiene un número: pinta ese tramo del palito con el color de ese número.`,
      `Pega la capa 1 sobre el cartón, fila por fila, empezando por arriba. Los palitos van ${dir} y desfasados como ladrillos.`,
      n > 1 ? 'Deja secar unos minutos y pega encima las capas de relieve, siguiendo el plano de cada capa (la capa anterior aparece en gris claro).' : 'Deja secar unos minutos y revisa que no quede ningún hueco.',
      'Deja secar todo una noche antes de colgarlo o moverlo.',
    ] : [
      `Corta los trozos del largo que indica el plano (cada cuadro mide ${R.ancho} mm) y píntalos del color de su número.`,
      `Pega la capa 1 sobre el cartón, fila por fila, empezando por arriba. Los trozos van ${dir}.`,
      n > 1 ? 'Deja secar unos minutos y pega encima las capas de relieve, siguiendo el plano de cada capa.' : 'Deja secar unos minutos y revisa que no quede ningún hueco.',
      'Deja secar todo una noche antes de colgarlo o moverlo.',
    ];
    steps.forEach((t, i) => { y = para(doc, `${i + 1}.  ${t}`, M, y, W - 2 * M, 10.5) + 2; });
    y += 2;
    para(doc, 'Consejo: si prefieres no medir, descarga también la «Plantilla a tamaño real», pégala sobre el cartón y coloca los palitos encima.', M, y, W - 2 * M, 9.5, MUTED);
    footer(doc, W, H);

    // --- Planos: una página (o varias partes) por capa
    const u = usedRange(R);
    const usedC = u.c1 - u.c0, usedR = u.r1 - u.r0;
    const HEAD = 30, RUL = 6;
    const availW = W - 2 * M - RUL, availH = H - M - HEAD - RUL - 14;
    const MIN_CELL = 5.5;
    const nx = Math.max(1, Math.ceil((usedC * MIN_CELL) / availW));
    const ny = Math.max(1, Math.ceil((usedR * MIN_CELL) / availH));
    const tc = Math.ceil(usedC / nx), tr = Math.ceil(usedR / ny);
    const cell = Math.min(availW / tc, availH / tr, 9);
    const parts = nx * ny, total = n * parts;
    let pageNo = 0;
    for (let k = 0; k < n; k++) {
      for (let ty = 0; ty < ny; ty++) {
        for (let tx = 0; tx < nx; tx++) {
          doc.addPage([W, H], 'portrait');
          pageNo++;
          const part = ty * nx + tx + 1;
          heading(doc, `Capa ${k + 1} de ${n}` + (parts > 1 ? `  ·  parte ${part} de ${parts}` : ''), M, M + 7, 17);
          const instr = k === 0
            ? 'Pega estos palitos sobre el cartón. El número de cada cuadro es su color.'
            : 'Pega estos palitos encima de la capa anterior (se ve en gris claro).';
          para(doc, instr, M, M + 14, W - 2 * M, 10, MUTED);
          // barra de avance
          doc.setFillColor(LINE[0], LINE[1], LINE[2]);
          doc.roundedRect(M, M + 19, W - 2 * M, 3, 1.5, 1.5, 'F');
          doc.setFillColor(ORANGE[0], ORANGE[1], ORANGE[2]);
          doc.roundedRect(M, M + 19, Math.max(3, (W - 2 * M) * pageNo / total), 3, 1.5, 1.5, 'F');
          const t = {
            c0: u.c0 + tx * tc, c1: Math.min(u.c1, u.c0 + (tx + 1) * tc),
            r0: u.r0 + ty * tr, r1: Math.min(u.r1, u.r0 + (ty + 1) * tr),
          };
          drawTile(doc, R, k, t, M + RUL, M + HEAD, cell, clamp(cell * 1.25, 5, 11));
          footer(doc, W, H, `Plano ${pageNo} de ${total}`);
        }
      }
    }
    return doc;
  }

  // --------------------------------------------- plantilla a tamaño real (PDF)
  const TPL = { M: 10, RUL: 6, HEAD: 16, FOOT: 12 };
  function templateLayout(R, P) {
    const u = usedRange(R);
    const usedC = u.c1 - u.c0, usedR = u.r1 - u.r0, a = R.ancho;
    const fit = (pw, ph) => {
      const cw = Math.max(1, Math.floor((pw - 2 * TPL.M - TPL.RUL) / a));
      const ch = Math.max(1, Math.floor((ph - 2 * TPL.M - TPL.RUL - TPL.HEAD - TPL.FOOT) / a));
      const nx = Math.ceil(usedC / cw), ny = Math.ceil(usedR / ch);
      return { pw, ph, cw, ch, nx, ny, sheets: nx * ny, orientation: pw > ph ? 'landscape' : 'portrait' };
    };
    const A = fit(P.w, P.h), B = fit(P.h, P.w);
    return { ...(B.sheets < A.sheets ? B : A), u };
  }

  function calibration(doc, x, y) {
    doc.setDrawColor(NAVY[0], NAVY[1], NAVY[2]);
    doc.setLineWidth(0.4);
    doc.line(x, y, x + 50, y);
    for (let i = 0; i <= 5; i++) doc.line(x + i * 10, y - (i % 5 === 0 ? 2.5 : 1.5), x + i * 10, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
    doc.text('Esta línea debe medir 5 cm', x + 54, y + 0.8);
  }

  function buildTemplate(jsPDF, R, paperKey) {
    const P = PAPERS[paperKey];
    const L = templateLayout(R, P);
    const doc = new jsPDF({ unit: 'mm', format: [P.w, P.h], orientation: L.orientation, compress: true });
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
    const M = TPL.M, a = R.ancho, u = L.u;
    doc.setProperties({ title: 'Palitarte · Plantilla a tamaño real', creator: 'Palitarte' });

    // --- Hoja de instrucciones y mapa
    heading(doc, 'Plantilla a tamaño real', M, M + 8, 20);
    let y = para(doc, `Tu mosaico mide ${cm((u.c1 - u.c0) * a)} × ${cm((u.r1 - u.r0) * a)} cm y ocupa ${L.sheets} ${L.sheets === 1 ? 'hoja' : 'hojas'} ${P.name}.`, M, M + 16, W - 2 * M, 11);
    y += 3;
    const steps = [
      'Imprime al 100 % («Tamaño real»). No elijas «Ajustar a la página».',
      'Comprueba con una regla que la línea de abajo mide 5 cm. Si no, revisa la escala de impresión.',
      L.sheets > 1 ? 'Recorta cada hoja por la línea punteada y únelas con cinta según el mapa. Los números de fila y columna de los bordes deben coincidir.' : 'Recorta la hoja por la línea punteada.',
      'Pega la plantilla sobre el cartón y coloca los palitos encima, siguiendo los números de color.',
    ];
    steps.forEach((t, i) => { y = para(doc, `${i + 1}.  ${t}`, M, y, W - 2 * M, 10.5) + 1.5; });
    if (R.layers.length > 1) { y += 1; y = para(doc, 'Esta plantilla es para la capa base. Las capas de relieve están en la «Guía paso a paso».', M, y, W - 2 * M, 9.5, MUTED); }
    // mapa de hojas
    y += 6;
    heading(doc, 'Mapa de hojas', M, y, 13);
    y += 4;
    const mapW = Math.min(W - 2 * M, 120), mapH = Math.min(H - y - 40, 110);
    const sw = mapW / L.nx, sh = Math.min(mapH / L.ny, sw * (L.ch / L.cw) * 1.4);
    for (let ty = 0; ty < L.ny; ty++) {
      for (let tx = 0; tx < L.nx; tx++) {
        const x = M + tx * sw, yy = y + ty * sh;
        doc.setFillColor(CREAM[0], CREAM[1], CREAM[2]);
        doc.setDrawColor(ORANGE[0], ORANGE[1], ORANGE[2]);
        doc.setLineWidth(0.4);
        doc.rect(x, yy, sw, sh, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(clamp(sh * 1.2, 6, 12));
        doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
        doc.text(`Hoja ${ty * L.nx + tx + 1}`, x + sw / 2, yy + sh / 2, { align: 'center', baseline: 'middle' });
      }
    }
    calibration(doc, M, H - M - 4);
    footer(doc, W, H);

    // --- Hojas de la plantilla (capa base, a escala 1:1)
    const ox = M + TPL.RUL, oy = M + TPL.HEAD + TPL.RUL;
    for (let ty = 0; ty < L.ny; ty++) {
      for (let tx = 0; tx < L.nx; tx++) {
        doc.addPage([P.w, P.h], L.orientation);
        const i = ty * L.nx + tx + 1;
        heading(doc, `Hoja ${i} de ${L.sheets}`, M, M + 7, 14);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(MUTED[0], MUTED[1], MUTED[2]);
        doc.text(`fila ${ty + 1}, columna ${tx + 1}  ·  imprime al 100 %`, M + 38, M + 7);
        const t = {
          c0: u.c0 + tx * L.cw, c1: Math.min(u.c1, u.c0 + (tx + 1) * L.cw),
          r0: u.r0 + ty * L.ch, r1: Math.min(u.r1, u.r0 + (ty + 1) * L.ch),
        };
        drawTile(doc, R, 0, t, ox, oy, a, clamp(a * 1.0, 6, 14));
        // línea de corte
        doc.setLineDashPattern([2, 1.5], 0);
        doc.setDrawColor(MUTED[0], MUTED[1], MUTED[2]);
        doc.setLineWidth(0.25);
        doc.rect(ox, oy, (t.c1 - t.c0) * a, (t.r1 - t.r0) * a, 'S');
        doc.setLineDashPattern([], 0);
        calibration(doc, M, H - M - 2);
        footer(doc, W, H, `Hoja ${i} de ${L.sheets}`);
      }
    }
    return doc;
  }

  // ------------------------------------------------------- ventana descargar
  const dlg = $('#dlDialog');
  const form = dlg.querySelector('form');
  const msg = $('#dlMsg');
  const go = $('#dlGo');
  const setMsg = (t) => { msg.textContent = t || ''; msg.hidden = !t; };

  function updateHint() {
    const R = api.result();
    const type = form.elements.dlType.value;
    $('#paperSet').hidden = type === 'png';
    const hint = $('#paperHint');
    if (!R || !R.nPieces) { hint.textContent = ''; return; }
    const P = PAPERS[form.elements.paper.value];
    if (type === 'plantilla') {
      const L = templateLayout(R, P);
      const others = Object.entries(PAPERS).filter(([k]) => PAPERS[k] !== P)
        .map(([, p]) => `${templateLayout(R, p).sheets} ${p.name}`).join(' o ');
      hint.textContent = `Tu mosaico mide ${cm(R.usedCols * R.ancho)} × ${cm(R.usedRows * R.ancho)} cm: ocupa ${L.sheets} ${L.sheets === 1 ? 'hoja' : 'hojas'} ${P.name} (o ${others}). Imprime al 100 %.`;
    } else if (type === 'guia') {
      hint.textContent = 'Portada, materiales y los planos. Si el mosaico es grande, cada capa se reparte en varias páginas para que los números se lean bien.';
    }
  }

  function openDownload() {
    if (!api.result() || !api.result().nPieces) { api.showToast('Primero sube una imagen o elige un ejemplo.'); return; }
    setMsg('');
    updateHint();
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }

  async function makePdf(type, paper) {
    const jsPDF = await loadJsPDF();
    const R = api.result();
    return type === 'guia' ? buildGuide(jsPDF, R, paper) : buildTemplate(jsPDF, R, paper);
  }

  async function download() {
    const type = form.elements.dlType.value;
    const paper = form.elements.paper.value;
    if (type === 'png') {
      api.exportPNG();
      dlg.close();
      return;
    }
    go.disabled = true;
    setMsg('Preparando tu PDF…');
    try {
      const doc = await makePdf(type, paper);
      saveBlob(doc.output('blob'), `palitarte-${type === 'guia' ? 'guia' : 'plantilla'}-${paper}.pdf`);
      dlg.close();
      api.showToast(type === 'guia' ? 'Guía descargada.' : 'Plantilla descargada. Imprímela al 100 % para que salga a tamaño real.');
    } catch (e) {
      console.warn('[descargas] no se pudo crear el PDF', e);
      setMsg('No se pudo crear el PDF. Revisa tu conexión e inténtalo de nuevo.');
    } finally {
      go.disabled = false;
    }
  }

  $('#export').addEventListener('click', openDownload);
  form.addEventListener('change', updateHint);
  go.addEventListener('click', download);

  // ------------------------------------------------- Premium · Próximamente
  const SOON = {
    a2: ['Hoja A2', 'Imprime tu plantilla en una sola hoja grande A2 (42 × 59,4 cm), ideal para murales. Es un servicio especial que estamos preparando.'],
    a1: ['Hoja A1', 'Plantilla en una hoja A1 (59,4 × 84,1 cm) para imprenta o fotocopiadora: perfecta para murales grandes de toda la clase.'],
    mural: ['Mural de clase', 'Divide un mosaico grande en partes iguales, una por alumno o por grupo, cada una con su propio plano y su lista de palitos. Al final se juntan como un rompecabezas.'],
  };
  const soon = $('#soonDialog');
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-soon]');
    if (!b) return;
    const [title, text] = SOON[b.dataset.soon] || ['Muy pronto', ''];
    $('#soonTitle').textContent = title;
    $('#soonText').textContent = text;
    const f = $('#soonForm');
    if (FORM_URL) {
      f.innerHTML = `<a class="btn-primary small" href="${FORM_URL}" target="_blank" rel="noopener">Avísame cuando esté listo</a>`;
    } else {
      f.textContent = 'Estamos trabajando en ello. ¡Vuelve pronto!';
    }
    f.hidden = false;
    if (soon.showModal) soon.showModal(); else soon.setAttribute('open', '');
  });

  // ------------------------------------------------------------- compartir
  async function shareImage() {
    const R = api.result();
    if (!R || !R.nPieces) return null;
    try { await Promise.all([document.fonts.load('170px Anton'), document.fonts.load('800 46px Nunito')]); } catch (_) { /* letra de respaldo */ }
    const W = 1080, H = 1350;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const x = c.getContext('2d');
    x.fillStyle = hex(CREAM);
    x.fillRect(0, 0, W, H);
    x.textAlign = 'center';
    x.fillStyle = hex(ORANGE);
    x.font = '170px Anton, Impact, sans-serif';
    x.fillText('PALITARTE', W / 2, 220);
    const img = api.renderMosaicImage(R, 900);
    const s = Math.min(880 / img.width, 800 / img.height);
    x.drawImage(img, (W - img.width * s) / 2, 270 + (800 - img.height * s) / 2, img.width * s, img.height * s);
    x.fillStyle = hex(NAVY);
    x.font = '800 46px Nunito, sans-serif';
    x.fillText('Mi mosaico de ' + api.stickName(), W / 2, 1150);
    x.fillStyle = hex(MUTED);
    x.font = '700 34px Nunito, sans-serif';
    x.fillText(`${fmt(R.sticks)} palitos · ${cm(R.usedCols * R.ancho)} × ${cm(R.usedRows * R.ancho)} cm`, W / 2, 1203);
    x.fillStyle = hex(ORANGE);
    x.beginPath();
    if (x.roundRect) x.roundRect(W / 2 - 340, 1236, 680, 72, 36); else x.rect(W / 2 - 340, 1236, 680, 72);
    x.fill();
    x.fillStyle = hex(NAVY);
    x.font = '800 32px Nunito, sans-serif';
    x.fillText('Hazlo gratis en ' + SITE, W / 2, 1283);
    return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
  }

  $('#shareBtn').addEventListener('click', async () => {
    const blob = await shareImage();
    if (!blob) { api.showToast('Primero sube una imagen o elige un ejemplo.'); return; }
    const file = new File([blob], 'mi-mosaico-palitarte.png', { type: 'image/png' });
    const text = `Mira el mosaico de ${api.stickName()} que hice con Palitarte. Hazlo gratis: https://${SITE}`;
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], text }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    saveBlob(blob, 'mi-mosaico-palitarte.png');
    api.showToast('Imagen guardada: compártela por WhatsApp o en tus redes.');
  });

  // Para pruebas: generar sin descargar.
  window.__PALITOS_DL__ = {
    pdf: async (type, paper) => (await makePdf(type, paper)).output('blob'),
    shareImage,
    layout: (paper) => templateLayout(api.result(), PAPERS[paper]),
  };
})();
