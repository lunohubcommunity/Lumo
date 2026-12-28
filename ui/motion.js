'use strict';
// Recalculate from the session start on every tick, including after sleep.
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let lastTime = '',
  tickTimer;
function tick() {
  const active = st === 'on',
    delta = active ? Math.max(0, Date.now() - since) : 0;
  const n = Math.floor(delta / 1000);
  const value = [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60]
    .map((x) => String(x).padStart(2, '0'))
    .join(':');
  const row = $('elapsed');
  if (value !== lastTime || !row.firstElementChild) {
    if (row.children.length !== value.length) {
      row.textContent = '';
      for (const c of value) {
        const digit = document.createElement('span');
        digit.className = c === ':' ? 'colon' : 'digit';
        row.appendChild(digit);
      }
    }
    [...value].forEach((ch, i) => {
      const place = row.children[i],
        before = place.lastElementChild;
      if (before && before.textContent === ch) return;
      const next = document.createElement('span');
      next.textContent = ch;
      place.textContent='';
      place.appendChild(next);
      if (active && before && db.opts.motion && !reduced.matches && next.animate) {
        place.prepend(before);
        const opt = { duration: 390, easing: 'cubic-bezier(.2,.72,.2,1)' };
        before.animate(
          [
            { transform: 'translateY(0)', opacity: 1 },
            { transform: 'translateY(-76%)', opacity: 0 },
          ],
          opt,
        ).onfinish = () => before.remove();
        next.animate(
          [
            { transform: 'translateY(76%)', opacity: 0 },
            { transform: 'translateY(0)', opacity: 1 },
          ],
          opt,
        );
      }
    });
    lastTime = value;
    row.setAttribute('aria-label', value);
  }
  clearTimeout(tickTimer);
  if (active) tickTimer = setTimeout(tick, 1004 - (delta % 1000));
}
document.addEventListener('DOMContentLoaded', () => {
  const canvas = $('aurora'),
    ctx = canvas.getContext('2d'),
    arc = $('arc');
  let w = 0,
    h = 0,
    lastPaint = -1,
    frame = 0,
    lastProgress = -1;
  function resize() {
    let scale = Math.min(1.65, devicePixelRatio || 1);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    lastPaint = -1;
    request();
  }
  function paint(t) {
    if (!w || !h) return;
    ctx.clearRect(0, 0, w, h);
    const mid = $('power').getBoundingClientRect(),
      base = mid.top + mid.height / 2 - canvas.getBoundingClientRect().top;
    const light = db.opts.theme === 'light';
    const amt = st === 'on' ? 1.17 : 0.86;
    const theme = db.opts.theme;
    if (theme === 'blue') {
      ctx.fillStyle = '#56d8ff';
      for (let j = 0; j < 21; j++)
        for (let i = 0; i < 57; i++) {
          const x = (i + 0.45 * (j % 2)) / 56,
            z = j / 20;
          const y =
            base +
            (z - 0.5) * Math.min(h * 0.45, 190) +
            25 * Math.sin(x * 5 + 0.68 * t + z * 4) +
            13 * Math.cos(x * 7 - 0.33 * t + z);
          ctx.globalAlpha =
            amt *
            (0.1 + 0.56 * Math.pow(Math.sin(Math.PI * z), 2)) *
            (0.72 + 0.28 * Math.sin(10 * x + z * 3 + t));
          ctx.beginPath();
          ctx.arc(w * x, y, 0.55 + Math.sin(z * 3.14) * 0.8, 0, Math.PI * 2);
          ctx.fill();
        }
      ctx.globalAlpha = 1;
      return;
    }
    if (theme === 'violet') {
      ctx.save();
      ctx.translate(w / 2, base);
      ctx.rotate(-0.27 + 0.06 * Math.sin(t * 0.25));
      const r = Math.min(w * 0.49, h * 0.46);
      for (let j = 0; j < 5; j++) {
        let a = r * (0.69 + 0.086 * j),
          b = r * (0.24 + 0.043 * j),
          phase = t * (0.22 + 0.031 * j) + j * 2.37;
        ctx.strokeStyle = 'rgba(185,138,255,' + (0.31 - j * 0.04) + ')';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.ellipse(0, 0, a, b, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#e7c8ff';
        ctx.shadowBlur = 10;
        ctx.shadowColor = '#bc62ff';
        ctx.beginPath();
        ctx.arc(Math.cos(phase) * a, Math.sin(phase) * b, 2.4 + (j % 2), 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      for (let j = 1; j <= 56; j++) {
        let x = w * ((Math.sin(j * 541) * 4341) % 1),
          y = h * ((Math.cos(j * 714) * 531) % 1) * 0.52;
        ctx.globalAlpha = 0.4 + 0.35 * Math.sin(j + t * 0.82);
        ctx.fillRect(x, y, 1.5, 1.5);
      }
      ctx.restore();
      return;
    }
    if (theme === 'amber') {
      const y = base + 22;
      const g = ctx.createLinearGradient(0, y - 105, 0, y + 100);
      g.addColorStop(0, '#ffb04e00');
      g.addColorStop(0.51, '#ff983944');
      g.addColorStop(0.52, '#ffbb6a44');
      g.addColorStop(1, '#ff813400');
      ctx.fillStyle = g;
      ctx.fillRect(0, y - 105, w, 205);
      ctx.strokeStyle = g;
      ctx.lineWidth = 1;
      for (let j = 0; j < 10; j++) {
        let p = ((j + t * 0.78) % 10) / 10;
        ctx.beginPath();
        ctx.moveTo(0, y + 100 * p * p);
        ctx.lineTo(w, y + 100 * p * p);
        ctx.stroke();
      }
      for (let j = -13; j <= 13; j++) {
        ctx.beginPath();
        ctx.moveTo(w / 2 + (j * w) / 25, y);
        ctx.lineTo(w / 2 + (j * w) / 10, y + 105);
        ctx.stroke();
      }
      for (let j = 1; j < 12; j++) {
        ctx.beginPath();
        ctx.moveTo(0, y - 8 * j);
        ctx.lineTo(w, y - 8 * j);
        ctx.stroke();
      }
      return;
    }
    if (light) {
      for (let i = 0; i < 3; i++) {
        const x = w * (0.5 + 0.43 * Math.cos(0.26 * t + i * 2.1)),
          y = base + Math.sin(t * 0.32 + i * 2) * h * 0.18,
          r = Math.min(w * 0.48, h * 0.53);
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, ['#98ead086', '#88d9fb66', '#d2f199aa'][i]);
        g.addColorStop(1, '#b2efd600');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      return;
    }
    for (let k = 0; k < 2; k++) {
      let c = ctx.createLinearGradient(0, 0, w, 0);
      const color = light ? '0,142,84' : k ? '40,220,168' : '109,255,124';
      for (const [x, a] of [
        [0, 0.02],
        [0.13, 0.32],
        [0.36, 0.18],
        [0.5, 0.04],
        [0.7, 0.28],
        [0.9, 0.37],
        [1, 0.09],
      ])
        c.addColorStop(x, 'rgba(' + color + ',' + a * amt + ')');
      ctx.strokeStyle = c;
      const amp = Math.min(w * 0.116, 59);
      for (let j = 0; j < 24; j++) {
        ctx.beginPath();
        const f = j / 23;
        ctx.globalAlpha = (1 - f * 0.84) * (k ? 0.72 : 0.98);
        ctx.lineWidth = j === 0 ? 1.35 : 0.68;
        for (let i = 0; i <= 80; i++) {
          const x = i / 80;
          const y =
            base +
            amp *
              (Math.sin(x * 5.7 + t * 0.42 + 0.37 * f + k * 1.1) * 0.86 +
                Math.cos(x * 7.7 - t * 0.45 + f * 1.45 + k * 0.9) * 0.58 +
                Math.sin(x * 3.3 + t * 0.19 + k * 2) * f * 0.66 +
                (f - 0.5) * 0.8);
          i ? ctx.lineTo(w * x, y) : ctx.moveTo(w * x, y);
        }
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }
  function request() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(loop);
  }
  function loop(t) {
    frame = 0;
    if (document.hidden) return;
    const motion = db.opts.motion && !reduced.matches;
    if (lastPaint < 0 || (motion && t - lastPaint >= 40)) {
      paint(motion ? t / 1000 : 3);
      lastPaint = t;
    }
    if (st === 'on' && t - lastProgress >= 16) {
      arc.style.strokeDashoffset = String(60 - (((Date.now() - since) / 1000) % 60));
      lastProgress = t;
    }
    if (motion) request();
  }
  if(window.ResizeObserver)new ResizeObserver(resize).observe(canvas);
  else window.addEventListener('resize',resize);
  new MutationObserver(() => {
    lastPaint = -1;
    request();
  }).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-theme'] });
  document.addEventListener('visibilitychange', () => {
    lastPaint = -1;
    tick();
    request();
  });
  if(reduced.addEventListener)reduced.addEventListener('change', resize);
  else reduced.addListener(resize);
  resize();
});
