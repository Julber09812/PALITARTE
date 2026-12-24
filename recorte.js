/*
 * Recortar la imagen antes de convertirla (script clásico, IIFE).
 * Un recuadro que se mueve arrastrándolo y se cambia de tamaño con sus esquinas.
 */
(function () {
  'use strict';

  const api = window.__PALITOS__;
  const dlg = document.getElementById('cropDialog');
  const area = document.getElementById('cropArea');
  const img = document.getElementById('cropImg');
  const box = document.getElementById('cropBox');
  if (!api || !dlg || !area || !img || !box) return;

  let rect = { x: 0, y: 0, w: 1, h: 1 }; // en proporción 0..1 de la imagen original
  let W = 0, H = 0; // tamaño mostrado en pantalla (px)
  const MIN = 0.05;

  function draw() {
    box.style.left = rect.x * W + 'px';
    box.style.top = rect.y * H + 'px';
    box.style.width = rect.w * W + 'px';
    box.style.height = rect.h * H + 'px';
  }

  function open() {
    const o = api.getOriginal();
    if (!o) return;
    const maxW = Math.min(800, window.innerWidth - 80);
    const maxH = Math.max(200, window.innerHeight - 260);
    const s = Math.min(maxW / o.width, maxH / o.height, 1.5);
    W = Math.round(o.width * s);
    H = Math.round(o.height * s);
    img.width = W;
    img.height = H;
    img.getContext('2d').drawImage(o, 0, 0, W, H);
    const c = api.getCrop();
    rect = c ? { ...c } : { x: 0.05, y: 0.05, w: 0.9, h: 0.9 };
    draw();
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }

  function close() {
    if (dlg.close) dlg.close(); else dlg.removeAttribute('open');
  }

  // Arrastrar: mover el recuadro o una esquina.
  let drag = null;
  box.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const handle = e.target.dataset ? e.target.dataset.h : undefined;
    drag = { handle: handle || 'move', sx: e.clientX, sy: e.clientY, start: { ...rect } };
    try { box.setPointerCapture(e.pointerId); } catch (_) { /* sin captura */ }
  });
  box.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = (e.clientX - drag.sx) / W, dy = (e.clientY - drag.sy) / H;
    const s = drag.start;
    let { x, y, w, h } = s;
    if (drag.handle === 'move') {
      x = Math.min(Math.max(0, s.x + dx), 1 - s.w);
      y = Math.min(Math.max(0, s.y + dy), 1 - s.h);
    } else {
      if (drag.handle.includes('w')) { x = Math.min(Math.max(0, s.x + dx), s.x + s.w - MIN); w = s.x + s.w - x; }
      if (drag.handle.includes('e')) { w = Math.min(Math.max(MIN, s.w + dx), 1 - s.x); }
      if (drag.handle.includes('n')) { y = Math.min(Math.max(0, s.y + dy), s.y + s.h - MIN); h = s.y + s.h - y; }
      if (drag.handle.includes('s')) { h = Math.min(Math.max(MIN, s.h + dy), 1 - s.y); }
    }
    rect = { x, y, w, h };
    draw();
  });
  const end = () => { drag = null; };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);

  document.getElementById('cropBtn').addEventListener('click', open);
  document.getElementById('cropCancel').addEventListener('click', close);
  document.getElementById('cropAll').addEventListener('click', () => { close(); api.applyCrop(null); });
  document.getElementById('cropOk').addEventListener('click', () => {
    close();
    const full = rect.x <= 0.001 && rect.y <= 0.001 && rect.w >= 0.999 && rect.h >= 0.999;
    api.applyCrop(full ? null : { ...rect });
  });
})();
