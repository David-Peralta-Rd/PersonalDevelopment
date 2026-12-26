/**
 * Visualizador geométrico animado para tempo de movimiento o ciclos de respiración
 * cuando un ejercicio aún no cuenta con video local.
 */

export function parseTempo(tempoStr = '2-1-2-0') {
  const parts = String(tempoStr)
    .split(/[-:\s]+/)
    .map((n) => Math.max(0, Number(n) || 0));
  while (parts.length < 4) parts.push(0);
  const [p1, p2, p3, p4] = parts;
  const total = p1 + p2 + p3 + p4;
  if (total <= 0) {
    return { phases: [2, 1, 2, 0], total: 5 };
  }
  return { phases: [p1, p2, p3, p4], total };
}

/**
 * Monta un diagrama SVG animado dentro de `container` y devuelve un controlador `stop()`.
 */
export function mountTempoDiagram(container, exercise) {
  if (!container) return () => {};

  const pattern = exercise.visual?.pattern || 'wave';
  const formula = exercise.visual?.formula || 'f(t) = A·sin(ωt)';
  const { phases, total } = parseTempo(exercise.tempo);
  const isBreath = pattern === 'breath';

  const labels = isBreath
    ? ['Inhala', 'Retén', 'Exhala', 'Pausa']
    : ['Excéntrica', 'Pausa abajo', 'Concéntrica', 'Pausa arriba'];

  // Build SVG skeleton
  if (isBreath) {
    container.innerHTML = `
      <svg viewBox="0 0 420 236" role="img" aria-label="Diagrama animado de respiración ${exercise.tempo || ''}">
        <defs>
          <radialGradient id="breathGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.34" />
            <stop offset="100%" stop-color="var(--accent)" stop-opacity="0" />
          </radialGradient>
        </defs>
        <!-- Polar coordinate guide -->
        <g stroke="rgba(196,218,245,0.14)" fill="none" stroke-width="1">
          <circle cx="210" cy="118" r="88" stroke-dasharray="3 6" />
          <circle cx="210" cy="118" r="58" stroke-dasharray="2 5" />
          <line x1="94" y1="118" x2="326" y2="118" />
          <line x1="210" y1="18" x2="210" y2="218" />
        </g>
        <!-- Ambient expanding ring -->
        <circle class="td-glow" cx="210" cy="118" r="46" fill="url(#breathGlow)" />
        <circle class="td-ring" cx="210" cy="118" r="46" fill="none" stroke="var(--accent)" stroke-width="2" />
        <circle class="td-ring-outer" cx="210" cy="118" r="56" fill="none" stroke="var(--accent)" stroke-opacity="0.35" stroke-width="1" stroke-dasharray="6 6" />
        <!-- Phase text -->
        <text class="td-phase" x="210" y="114" text-anchor="middle" fill="#eef4fc" font-family="JetBrains Mono, monospace" font-size="13" font-weight="600">INHALA</text>
        <text class="td-sec" x="210" y="134" text-anchor="middle" fill="var(--accent)" font-family="JetBrains Mono, monospace" font-size="12">0.0s</text>
        <!-- Corner notation -->
        <text x="16" y="24" fill="rgba(152,170,196,0.75)" font-family="JetBrains Mono, monospace" font-size="10.5">TEMPO ${exercise.tempo || '4-2-4-2'}</text>
        <text x="404" y="24" text-anchor="end" fill="rgba(152,170,196,0.75)" font-family="JetBrains Mono, monospace" font-size="10.5">${escapeSvg(formula)}</text>
      </svg>
    `;
  } else {
    // Build precise trapezoidal + harmonic kinematic curve across x=[36..384]
    const xStart = 36;
    const xWidth = 348;
    const yTop = 58;
    const yBot = 178;

    const x0 = xStart;
    const x1 = x0 + (phases[0] / total) * xWidth;
    const x2 = x1 + (phases[1] / total) * xWidth;
    const x3 = x2 + (phases[2] / total) * xWidth;
    const x4 = xStart + xWidth;

    const pathD = `M ${x0} ${yTop} C ${(x0 + x1) / 2} ${yTop}, ${(x0 + x1) / 2} ${yBot}, ${x1} ${yBot} L ${x2} ${yBot} C ${(x2 + x3) / 2} ${yBot}, ${(x2 + x3) / 2} ${yTop}, ${x3} ${yTop} L ${x4} ${yTop}`;

    container.innerHTML = `
      <svg viewBox="0 0 420 236" role="img" aria-label="Curva de tempo ${exercise.tempo || ''}">
        <!-- Axis coordinates -->
        <g stroke="rgba(196,218,245,0.14)" stroke-width="1" fill="none">
          <line x1="36" y1="58" x2="384" y2="58" stroke-dasharray="3 6" />
          <line x1="36" y1="118" x2="384" y2="118" stroke-dasharray="2 6" />
          <line x1="36" y1="178" x2="384" y2="178" />
          <line x1="36" y1="40" x2="36" y2="196" />
          <line x1="${x1.toFixed(1)}" y1="48" x2="${x1.toFixed(1)}" y2="188" stroke-opacity="0.45" />
          <line x1="${x2.toFixed(1)}" y1="48" x2="${x2.toFixed(1)}" y2="188" stroke-opacity="0.45" />
          <line x1="${x3.toFixed(1)}" y1="48" x2="${x3.toFixed(1)}" y2="188" stroke-opacity="0.45" />
        </g>

        <!-- Kinematic tempo curve -->
        <path class="td-curve" d="${pathD}" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linecap="round" />

        <!-- Live tracking dot + vertical cursor -->
        <line class="td-cursor" x1="${x0}" y1="46" x2="${x0}" y2="188" stroke="var(--accent)" stroke-opacity="0.35" stroke-width="1" />
        <circle class="td-dot-halo" cx="${x0}" cy="${yTop}" r="10" fill="var(--accent)" fill-opacity="0.22" />
        <circle class="td-dot" cx="${x0}" cy="${yTop}" r="4.5" fill="#ffffff" stroke="var(--accent)" stroke-width="2" />

        <!-- Labels -->
        <text x="16" y="24" fill="rgba(152,170,196,0.78)" font-family="JetBrains Mono, monospace" font-size="10.5">TEMPO ${exercise.tempo || '2-1-2-0'} (${total}s/rep)</text>
        <text x="404" y="24" text-anchor="end" fill="rgba(152,170,196,0.78)" font-family="JetBrains Mono, monospace" font-size="10.5">${escapeSvg(formula)}</text>
        <text class="td-phase" x="36" y="216" fill="var(--accent)" font-family="JetBrains Mono, monospace" font-size="11.5" font-weight="600">EXCÉNTRICA</text>
        <text class="td-sec" x="384" y="216" text-anchor="end" fill="#eef4fc" font-family="JetBrains Mono, monospace" font-size="11.5">0.0s</text>
      </svg>
    `;
  }

  let rafId = null;
  const startTime = performance.now();
  const phaseEl = container.querySelector('.td-phase');
  const secEl = container.querySelector('.td-sec');

  function step(now) {
    const elapsedSec = ((now - startTime) / 1000) % total;

    // Determine active phase
    let acc = 0;
    let phaseIdx = 0;
    let inPhaseSec = 0;
    for (let i = 0; i < 4; i += 1) {
      const dur = phases[i];
      if (dur > 0 && elapsedSec < acc + dur) {
        phaseIdx = i;
        inPhaseSec = elapsedSec - acc;
        break;
      }
      acc += dur;
    }

    const dur = Math.max(0.001, phases[phaseIdx]);
    const progress = Math.min(1, Math.max(0, inPhaseSec / dur));

    if (phaseEl) phaseEl.textContent = labels[phaseIdx].toUpperCase();
    if (secEl) secEl.textContent = `${(dur - inPhaseSec).toFixed(1)}s`;

    if (isBreath) {
      // Expand on inhale (0), hold large (1), contract on exhale (2), hold small (3)
      let ratio = 0;
      if (phaseIdx === 0) ratio = easeInOut(progress);
      else if (phaseIdx === 1) ratio = 1;
      else if (phaseIdx === 2) ratio = 1 - easeInOut(progress);
      else ratio = 0;

      const r = 34 + ratio * 48;
      const ring = container.querySelector('.td-ring');
      const glow = container.querySelector('.td-glow');
      const outer = container.querySelector('.td-ring-outer');
      if (ring) ring.setAttribute('r', r.toFixed(1));
      if (glow) glow.setAttribute('r', (r + 10).toFixed(1));
      if (outer) outer.setAttribute('r', (r + 12).toFixed(1));
    } else {
      const xStart = 36;
      const xWidth = 348;
      const yTop = 58;
      const yBot = 178;
      const x = xStart + (elapsedSec / total) * xWidth;

      let y = yTop;
      if (phaseIdx === 0) y = yTop + easeInOut(progress) * (yBot - yTop);
      else if (phaseIdx === 1) y = yBot;
      else if (phaseIdx === 2) y = yBot - easeInOut(progress) * (yBot - yTop);
      else y = yTop;

      const dot = container.querySelector('.td-dot');
      const halo = container.querySelector('.td-dot-halo');
      const cursor = container.querySelector('.td-cursor');
      if (dot) {
        dot.setAttribute('cx', x.toFixed(1));
        dot.setAttribute('cy', y.toFixed(1));
      }
      if (halo) {
        halo.setAttribute('cx', x.toFixed(1));
        halo.setAttribute('cy', y.toFixed(1));
      }
      if (cursor) {
        cursor.setAttribute('x1', x.toFixed(1));
        cursor.setAttribute('x2', x.toFixed(1));
      }
    }

    rafId = requestAnimationFrame(step);
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reducedMotion) {
    rafId = requestAnimationFrame(step);
  }

  return () => {
    if (rafId) cancelAnimationFrame(rafId);
  };
}

function easeInOut(x) {
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

function escapeSvg(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
