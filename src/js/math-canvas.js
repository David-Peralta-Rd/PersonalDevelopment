/**
 * Lienzo ambiental de curvas paramétricas sutiles (Lissajous, ondas armónicas,
 * arcos polares y marcas de ejes flotantes) adaptado al bloque horario activo.
 */

const THEME_RGB = {
  morning: [240, 178, 84],
  strength: [56, 214, 240],
  night: [115, 162, 255]
};

export function initMathCanvas(canvas) {
  if (!canvas) return { setTheme() {} };
  const ctx = canvas.getContext('2d');
  if (!ctx) return { setTheme() {} };

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let width = 0;
  let height = 0;
  let rafId = null;
  let t = 0;
  let currentRgb = [...THEME_RGB.strength];
  let targetRgb = [...THEME_RGB.strength];

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function lerpColor() {
    for (let i = 0; i < 3; i += 1) {
      currentRgb[i] += (targetRgb[i] - currentRgb[i]) * 0.04;
    }
  }

  function rgba(alpha) {
    return `rgba(${Math.round(currentRgb[0])}, ${Math.round(currentRgb[1])}, ${Math.round(currentRgb[2])}, ${alpha})`;
  }

  function drawFrame() {
    lerpColor();
    ctx.clearRect(0, 0, width, height);

    // 1. Subtle floating polar protractor arcs in upper-right quadrant
    const cx = width * 0.86;
    const cy = height * 0.22;
    const baseR = Math.min(width, height) * 0.24;

    ctx.save();
    ctx.strokeStyle = rgba(0.085);
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 8]);
    ctx.beginPath();
    ctx.arc(cx, cy, baseR, t * 0.12, t * 0.12 + Math.PI * 1.4);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.strokeStyle = rgba(0.06);
    ctx.beginPath();
    ctx.arc(cx, cy, baseR * 0.72, -t * 0.09, -t * 0.09 + Math.PI * 1.15);
    ctx.stroke();

    // Radial tick marks around outer arc
    ctx.strokeStyle = rgba(0.11);
    for (let deg = 0; deg < 360; deg += 15) {
      const rad = ((deg + t * 4) * Math.PI) / 180;
      const r1 = baseR + 4;
      const r2 = baseR + (deg % 45 === 0 ? 12 : 7);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(rad) * r1, cy + Math.sin(rad) * r1);
      ctx.lineTo(cx + Math.cos(rad) * r2, cy + Math.sin(rad) * r2);
      ctx.stroke();
    }
    ctx.restore();

    // 2. Smooth harmonic wave drifting near lower horizon
    ctx.save();
    const waveY = height * 0.84;
    ctx.strokeStyle = rgba(0.09);
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    const step = 12;
    for (let x = 0; x <= width + step; x += step) {
      const nx = x / Math.max(width, 640);
      const y =
        waveY +
        Math.sin(nx * Math.PI * 3.2 + t * 0.45) * 26 +
        Math.cos(nx * Math.PI * 6.4 - t * 0.3) * 10;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Conjugate harmonic shadow wave
    ctx.strokeStyle = rgba(0.045);
    ctx.beginPath();
    for (let x = 0; x <= width + step; x += step) {
      const nx = x / Math.max(width, 640);
      const y =
        waveY +
        14 +
        Math.sin(nx * Math.PI * 3.2 + t * 0.45 + 0.9) * 22;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();

    // 3. Delicate Lissajous figure floating left-mid
    ctx.save();
    const lx = width * 0.1;
    const ly = height * 0.56;
    const lAmp = Math.min(width, height) * 0.085;
    ctx.strokeStyle = rgba(0.075);
    ctx.lineWidth = 1;
    ctx.beginPath();
    const points = 120;
    for (let i = 0; i <= points; i += 1) {
      const a = (i / points) * Math.PI * 2;
      const px = lx + Math.sin(2 * a + t * 0.25) * lAmp;
      const py = ly + Math.sin(3 * a) * lAmp * 0.85;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  function loop() {
    if (!document.hidden) {
      t += 0.012;
      drawFrame();
    }
    rafId = requestAnimationFrame(loop);
  }

  resize();
  window.addEventListener('resize', resize);

  if (reducedMotion) {
    drawFrame();
  } else {
    loop();
  }

  return {
    setTheme(themeId) {
      targetRgb = [...(THEME_RGB[themeId] || THEME_RGB.strength)];
      if (reducedMotion) drawFrame();
    },
    destroy() {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    }
  };
}
