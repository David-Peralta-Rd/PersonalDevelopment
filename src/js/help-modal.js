/**
 * Centro de Ayuda, Guía paso a paso para Google Drive y Preguntas Frecuentes (FAQ).
 */

export function renderHelpModal({ isOpen, activeTab = 'guide', driveConfig = {} }) {
  if (!isOpen) {
    return `<div class="modal-backdrop" id="help-modal-backdrop" aria-hidden="true"></div>`;
  }

  const folderName = driveConfig.folderName || 'PersonalDevelopment_Rutinas';
  const csvName = driveConfig.csvFilename || 'progreso_rutinas.csv';
  const originHint = typeof window !== 'undefined' ? window.location.origin : 'https://david-peralta-rd.github.io';

  return `
    <div class="modal-backdrop is-open" id="help-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="help-modal-title" data-backdrop="help">
      <div class="modal-window math-panel" style="width:min(820px,100%);">
        <span class="math-vertex math-vertex--tl">DOCS · GUÍA DE USO & FAQ</span>
        <span class="math-vertex math-vertex--tr">DRIVE · VIDEOS · TOML</span>

        <div class="modal-scroll">
          <div class="modal-header">
            <div>
              <h2 class="modal-title" id="help-modal-title">Centro de Ayuda y Guías</h2>
              <p class="card-subtitle">
                Todo lo que necesitas para conectar Google Drive, subir tus propios videos de ejercicios y aprovechar la rutina sin servidor.
              </p>
            </div>
            <button type="button" class="btn btn--sm btn--ghost" data-action="close-modals" id="btn-close-help">Cerrar ✕</button>
          </div>

          <div class="help-tabs" role="tablist" aria-label="Secciones de ayuda">
            <button
              type="button"
              role="tab"
              id="help-tab-guide"
              aria-selected="${activeTab === 'guide'}"
              class="help-tab-btn ${activeTab === 'guide' ? 'is-active' : ''}"
              data-action="select-help-tab"
              data-tab="guide"
            >1. Guía paso a paso (Drive y Videos)</button>
            <button
              type="button"
              role="tab"
              id="help-tab-faq"
              aria-selected="${activeTab === 'faq'}"
              class="help-tab-btn ${activeTab === 'faq' ? 'is-active' : ''}"
              data-action="select-help-tab"
              data-tab="faq"
            >2. Preguntas Frecuentes (FAQ)</button>
          </div>

          ${
            activeTab === 'guide'
              ? renderStepByStepGuide({ folderName, csvName, originHint })
              : renderFaqSection({ folderName, csvName })
          }
        </div>
      </div>
    </div>
  `;
}

function renderStepByStepGuide({ folderName, csvName, originHint }) {
  return `
    <div class="help-body">
      <div class="help-callout">
        <strong>Regla de oro para tus videos en Google Drive:</strong>
        <span>
          Por privacidad y seguridad de Google (<code>drive.file</code>), esta página solo puede reproducir videos que hayan sido
          <strong>subidos desde el botón "Subir mi video a Drive" dentro de cada ejercicio</strong>.
          Si arrastras un archivo manualmente desde la web de Drive, Google lo oculta a esta página.
        </span>
      </div>

      <div class="help-steps">
        <article class="help-step-card">
          <div class="help-step-num">01</div>
          <div>
            <h3>Prepara tu Google OAuth Client ID (una sola vez, gratis)</h3>
            <ol class="guide-list">
              <li>Entra a <strong>Google Cloud Console</strong>, crea un proyecto gratuito y habilita la <strong>Google Drive API</strong>.</li>
              <li>En <em>Pantalla de consentimiento OAuth</em> selecciona <strong>Externo</strong> y agrega tu correo en <em>Usuarios de prueba</em> (no requiere tarjeta).</li>
              <li>En <em>Credenciales → Crear credenciales → ID de cliente OAuth → Aplicación web</em>, añade en <strong>Orígenes de JavaScript autorizados</strong>: <code>${escapeHtml(originHint)}</code> y <code>https://david-peralta-rd.github.io</code>.</li>
              <li>Copia el <strong>Client ID</strong> (sin Client Secret) y pégalo en <code>src/config/app.toml</code> o en el panel <strong>Drive · Conectar</strong>.</li>
            </ol>
          </div>
        </article>

        <article class="help-step-card">
          <div class="help-step-num">02</div>
          <div>
            <h3>Conecta tu sesión temporal al empezar a entrenar</h3>
            <p class="help-text">
              Pulsa <strong>Drive · Conectar</strong> en la barra superior y autoriza tu cuenta de Google.
              La página creará automáticamente esta estructura en tu Drive (sin que tengas que crear ninguna carpeta a mano):
            </p>
            <pre class="help-tree mono">${escapeHtml(folderName)}/
├── ${escapeHtml(csvName)}
└── videos/
    ├── morning/
    ├── strength/
    └── night/</pre>
            <p class="help-text">
              Al conectar, tu historial CSV y el índice de tus videos subidos se cargan al instante para toda la sesión.
            </p>
          </div>
        </article>

        <article class="help-step-card">
          <div class="help-step-num">03</div>
          <div>
            <h3>Sube y reproduce tus propios videos desde cada ejercicio</h3>
            <ol class="guide-list">
              <li>Abre cualquier ejercicio tocando el botón <strong>Detalles</strong>.</li>
              <li>En la barra inferior del visor pulsa <strong>☁ Subir mi video a Drive</strong> y elige un clip corto (<code>.mp4</code> o <code>.webm</code>, idealmente de 5–20s y menor a 25 MB).</li>
              <li>La página lo guarda automáticamente en <code>${escapeHtml(folderName)}/videos/&lt;bloque&gt;/&lt;id&gt;.mp4</code> y lo reproduce al instante en bucle silencioso con pausa, velocidades (<code>0.5×–1.25×</code>) y modo espejo.</li>
              <li>Cuando quieras cambiarlo o quitarlo, usa <strong>↻ Reemplazar</strong> o <strong>Quitar de Drive</strong> desde ese mismo ejercicio.</li>
            </ol>
          </div>
        </article>

        <article class="help-step-card">
          <div class="help-step-num">04</div>
          <div>
            <h3>Entrena y guarda tu progreso</h3>
            <p class="help-text">
              Cada serie registrada con <strong>+1</strong> o desde el modo <strong>▶ Entrenar</strong> se sincroniza automáticamente con tu archivo <code>${escapeHtml(csvName)}</code> en Drive (compatible con Excel y Google Sheets). Cuando termines o recargues la página, la sesión se cierra de forma segura.
            </p>
          </div>
        </article>
      </div>

      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:18px;">
        <button type="button" class="btn btn--primary" data-action="open-drive">Abrir panel de Google Drive</button>
        <button type="button" class="btn btn--ghost" data-action="select-help-tab" data-tab="faq">Ver Preguntas Frecuentes →</button>
      </div>
    </div>
  `;
}

function renderFaqSection({ folderName, csvName }) {
  const faqs = [
    {
      q: '¿Cómo puedo ver los videos que ya subí a Google Drive?',
      a: `Solo pulsa <strong>Drive · Conectar</strong> al abrir la página. Automáticamente se escanean las subcarpetas <code>${escapeHtml(folderName)}/videos/morning</code>, <code>strength</code> y <code>night</code>. Los ejercicios que tengan un video guardado mostrarán la etiqueta verde <strong>☁ Video en Drive</strong>; al tocar <strong>Detalles</strong> el video se descarga en memoria y empieza a reproducirse en bucle silencioso.`,
      open: true
    },
    {
      q: '¿Por qué no aparece un video si lo subí manualmente desde la web o app de Google Drive?',
      a: `Esta app utiliza el permiso mínimo de privacidad <code>drive.file</code>. Con este permiso, Google solo permite que la página lea los archivos que fueron <strong>creados o subidos desde la propia página</strong>, garantizando que nunca pueda espiar el resto de tus archivos personales en Drive. Si ya tienes un video en tu computadora o celular, súbelo usando el botón <strong>☁ Subir mi video a Drive</strong> dentro de <strong>Detalles</strong> del ejercicio.`,
      open: true
    },
    {
      q: '¿Por qué debo volver a conectar Google Drive si recargo la página?',
      a: `Al ser una página 100% estática en GitHub Pages sin servidor ni base de datos, el token de acceso de Google vive <strong>exclusivamente en la memoria RAM de tu pestaña</strong> (nunca se guarda en cookies ni en <code>localStorage</code>). Si recargas o cierras la pestaña, la sesión se destruye por seguridad; reconectar toma solo un clic.`
    },
    {
      q: '¿Qué formato y peso de video recomiendan para que cargue rápido?',
      a: `El formato más compatible en celular y PC es <strong>MP4 (H.264)</strong> o <strong>WebM</strong>. Como los videos privados de Drive se descargan en memoria para reproducirse sin hacerlos públicos, lo ideal son clips cortos en bucle de <strong>5 a 20 segundos</strong> y menos de <strong>25 MB</strong> (límite máximo: 100 MB).`
    },
    {
      q: '¿Qué pasa si elimino un video desde la página?',
      a: `Por seguridad no se borra de forma irreversible: la página lo envía a la <strong>Papelera de Google Drive</strong>, así que podrías restaurarlo desde Drive si cambias de opinión. Inmediatamente después, el ejercicio volverá a mostrar el video local (si existe) o el diagrama matemático animado de tempo.`
    },
    {
      q: '¿Puedo usar la página sin Google Drive o sin internet?',
      a: `Sí. La app es una <strong>PWA instalable</strong> que funciona offline con tus rutinas <code>.toml</code> y diagramas animados de tempo. Además, en el panel de <strong>Drive</strong> o en <strong>Registro</strong> siempre puedes descargar e importar manualmente tu archivo <code>${escapeHtml(csvName)}</code> para abrirlo en Excel o Google Sheets.`
    },
    {
      q: '¿Cuál es la prioridad si existen videos en Drive y también videos locales en el proyecto?',
      a: `El orden de prioridad es: <strong>1) Tu video personal en Google Drive</strong> (si la sesión está conectada), <strong>2) Video local del repositorio</strong> en <code>src/media/videos/&lt;bloque&gt;/</code>, y <strong>3) Diagrama geométrico animado de tempo/respiración</strong>.`
    },
    {
      q: '¿Cómo edito los ejercicios o cambio los días de cada rutina?',
      a: `Cada ejercicio es un archivo individual en <code>src/routines/01-morning/</code>, <code>02-strength/</code> o <code>03-night/</code>. Puedes modificar <code>order</code>, <code>enabled</code>, <code>days</code>, <code>sets</code>, <code>reps</code> o <code>tempo</code> directamente en su archivo <code>.toml</code> y al hacer <code>git push</code> GitHub Actions actualiza el sitio automáticamente.`
    }
  ];

  return `
    <div class="help-body">
      <div class="faq-list">
        ${faqs
          .map(
            (item) => `
              <details class="faq-item" ${item.open ? 'open' : ''}>
                <summary class="faq-question">${escapeHtml(item.q)}</summary>
                <div class="faq-answer">${item.a}</div>
              </details>
            `
          )
          .join('')}
      </div>

      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:18px;">
        <button type="button" class="btn btn--primary" data-action="open-drive">Ir a conectar Google Drive</button>
        <button type="button" class="btn btn--ghost" data-action="select-help-tab" data-tab="guide">← Volver a la guía paso a paso</button>
      </div>
    </div>
  `;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
