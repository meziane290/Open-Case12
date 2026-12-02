(() => {
  const $ = id => document.getElementById(id);
  const src = $('src'), out = $('out');
  const sctx = src.getContext('2d', { willReadFrequently: true });
  const octx = out.getContext('2d');
  const MAX = 900;
  let img = null, raf = 0;

  const ctrl = ['mode','size','angle','thr','ink','paper','invert','transparent'];
  const defaults = { mode:'dots', size:8, angle:45, thr:128, ink:'#111111', paper:'#f4f0e6', invert:false, transparent:false };

  function load(file) {
    if (!file || !file.type.startsWith('image/')) return;
    const im = new Image();
    im.onload = () => {
      img = im;
      const k = Math.min(1, MAX / Math.max(im.width, im.height));
      const w = Math.round(im.width * k), h = Math.round(im.height * k);
      src.width = out.width = w; src.height = out.height = h;
      sctx.drawImage(im, 0, 0, w, h);
      $('hint').textContent = `Image chargée : ${w} × ${h} px`;
      render();
      URL.revokeObjectURL(im.src);
    };
    im.src = URL.createObjectURL(file);
  }

  const hex = h => [1,3,5].map(i => parseInt(h.slice(i, i + 2), 16));
  const lumAt = (d, i) => (0.299 * d[i] + 0.587 * d[i+1] + 0.114 * d[i+2]) * (d[i+3] / 255) + 255 * (1 - d[i+3] / 255);

  // Luminance → "densité d'encre" 0..1, avec contraste autour du seuil
  function density(l, thr, invert) {
    const t = thr / 255;
    let v = (l / 255 - t) * 2 + 0.5;          // recentre sur le seuil
    v = Math.max(0, Math.min(1, v));
    v = 1 - v;                                 // sombre = beaucoup d'encre
    return invert ? 1 - v : v;
  }

  function render() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(draw);
  }

  function draw() {
    if (!img) return;
    const w = out.width, h = out.height;
    const mode = $('mode').value, size = +$('size').value, angle = +$('angle').value * Math.PI / 180;
    const thr = +$('thr').value, invert = $('invert').checked;
    const ink = $('ink').value, paper = $('paper').value;
    const data = sctx.getImageData(0, 0, w, h).data;

    octx.fillStyle = paper; octx.fillRect(0, 0, w, h);
    octx.fillStyle = ink; octx.strokeStyle = ink;

    if (mode === 'threshold' || mode === 'dither') {
      const [ir, ig, ib] = hex(ink);
      const im = octx.getImageData(0, 0, w, h), o = im.data;
      const [pr, pg, pb] = hex(paper);
      if (mode === 'threshold') {
        for (let i = 0; i < data.length; i += 4) {
          const on = density(lumAt(data, i), thr, invert) > 0.5;
          o[i] = on ? ir : pr; o[i+1] = on ? ig : pg; o[i+2] = on ? ib : pb; o[i+3] = 255;
        }
      } else {
        const g = new Float32Array(w * h);
        for (let p = 0; p < g.length; p++) g[p] = density(lumAt(data, p * 4), thr, invert);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const p = y * w + x, old = g[p], nw = old > 0.5 ? 1 : 0, e = old - nw;
          g[p] = nw;
          if (x + 1 < w) g[p + 1] += e * 7 / 16;
          if (y + 1 < h) {
            if (x > 0) g[p + w - 1] += e * 3 / 16;
            g[p + w] += e * 5 / 16;
            if (x + 1 < w) g[p + w + 1] += e * 1 / 16;
          }
        }
        for (let p = 0; p < g.length; p++) {
          const on = g[p] > 0.5, i = p * 4;
          o[i] = on ? ir : pr; o[i+1] = on ? ig : pg; o[i+2] = on ? ib : pb; o[i+3] = 255;
        }
      }
      octx.putImageData(im, 0, 0);
      return;
    }

    // Trames géométriques (points / lignes) sur grille pivotée
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const diag = Math.ceil(Math.hypot(w, h));
    const sample = (x, y) => {
      x = Math.max(0, Math.min(w - 1, x | 0)); y = Math.max(0, Math.min(h - 1, y | 0));
      return density(lumAt(data, (y * w + x) * 4), thr, invert);
    };

    octx.save();
    octx.translate(w / 2, h / 2);
    octx.rotate(angle);
    for (let gy = -diag / 2; gy < diag / 2; gy += size) {
      for (let gx = -diag / 2; gx < diag / 2; gx += size) {
        const cx = gx + size / 2, cy = gy + size / 2;
        const sx = w / 2 + cx * cos - cy * sin;
        const sy = h / 2 + cx * sin + cy * cos;
        if (sx < -size || sy < -size || sx > w + size || sy > h + size) continue;
        const d = sample(sx, sy);
        if (d <= 0.02) continue;
        if (mode === 'dots') {
          const r = Math.sqrt(d) * size * 0.72;
          octx.beginPath(); octx.arc(cx, cy, r, 0, Math.PI * 2); octx.fill();
        } else {
          const th = d * size;
          octx.fillRect(gx, cy - th / 2, size, th);
        }
      }
    }
    octx.restore();
  }

  function exportPNG() {
    if (!img) return;
    let canvas = out;
    if ($('transparent').checked) {
      canvas = document.createElement('canvas');
      canvas.width = out.width; canvas.height = out.height;
      const c = canvas.getContext('2d');
      c.drawImage(out, 0, 0);
      const im = c.getImageData(0, 0, canvas.width, canvas.height), d = im.data;
      const [pr, pg, pb] = hex($('paper').value);
      for (let i = 0; i < d.length; i += 4)
        if (Math.abs(d[i]-pr) < 4 && Math.abs(d[i+1]-pg) < 4 && Math.abs(d[i+2]-pb) < 4) d[i+3] = 0;
      c.putImageData(im, 0, 0);
    }
    const a = document.createElement('a');
    a.download = 'silkscreen.png';
    a.href = canvas.toDataURL('image/png');
    a.click();
  }

  function reset() {
    ctrl.forEach(id => {
      const el = $(id);
      if (el.type === 'checkbox') el.checked = defaults[id]; else el.value = defaults[id];
    });
    ['size','angle','thr'].forEach(id => $('o-' + id).textContent = $(id).value);
    render();
  }

  // Événements
  ctrl.forEach(id => $(id).addEventListener('input', () => {
    const o = $('o-' + id); if (o) o.textContent = $(id).value;
    render();
  }));
  $('file').addEventListener('change', e => load(e.target.files[0]));
  const drop = $('drop');
  drop.addEventListener('click', e => { if (e.target.tagName !== 'INPUT') $('file').click(); });
  drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('file').click(); } });
  ['dragenter','dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave','drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => load(e.dataTransfer.files[0]));
  window.addEventListener('paste', e => {
    const f = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/'));
    if (f) load(f);
  });
  $('png').addEventListener('click', exportPNG);
  $('reset').addEventListener('click', reset);
})();
