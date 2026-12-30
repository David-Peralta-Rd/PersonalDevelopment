/**
 * Centro de Ayuda, Guía paso a paso (Modo Local, Personalización y Google Drive) y FAQ.
 */

export function renderHelpModal({ isOpen, activeTab = 'guide', driveConfig = {} }) {
  if (!isOpen) {
    return `<div class="modal-backdrop" id="help-modal-backdrop" aria-hidden="true"></div>`;
  }

  const folderName = driveConfig.folderName || 'PersonalDevelopment_Rutinas';
  const csvName = driveConfig.csvFilename || 'progreso_rutinas.csv';
  const cfgName = driveConfig.configFilename || 'config_personal.json';
  const originHint = typeof window !== 'undefined' ? window.location.origin : 'https://david-peralta-rd.github.io';

  return `
    <div class="modal-backdrop is-open" id="help-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="help-modal-title" data-backdrop="help">
      <div class="modal-window math-panel" style="width:min(820px,100%);">
        <span class="math-vertex math-vertex--tl">DOCS · GUÍA DE USO & FAQ</span>
        <span class="math-vertex math-vertex--tr">CSV · CONFIG · VIDEOS · DRIVE</span>

        <div class="modal-scroll">
          <div class="modal-header">
            <div>
              <h2 class="modal-title" id="help-modal-title">Centro de Ayuda y Guías</h2>
              <p class="card-subtitle">
                Aprende a personalizar tus bloques (Mañana / Tarde / Noche), vincular videos por ID desde tu dispositivo y conectar Google Drive de forma opcional.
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
            >1. Guía paso a paso (Personalizar, Videos y Drive)</button>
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
              ? renderStepByStepGuide({ folderName, csvName, cfgName, originHint })
              : renderFaqSection({ folderName, csvName, cfgName })
          }
        </div>
      </div>
    </div>
  `;
}

function renderStepByStepGuide({ folderName, csvName, cfgName, originHint }) {
  return `
    <div class="help-body">
      <div class="help-callout">
        <strong>Dos formas gratuitas de usar esta página</strong>
        <span>
          <strong>Modo local inmediato (sin cuentas):</strong> personaliza tus bloques en <strong>⚙ Configurar</strong>, exporta/importa tu <code>${escapeHtml(csvName)}</code> y <code>${escapeHtml(cfgName)}</code>, y vincula tu carpeta local de videos por <code>id</code>.
          <br />
          <strong>Modo Google Drive (opcional):</strong> conecta tu propio OAuth Client ID para sincronizar automáticamente CSV, configuración personal y videos en tu Drive (subidos desde la página con <code>drive.file</code>).
        </span>
      </div>

      <div class="help-steps">
        <article class="help-step-card">
          <div class="help-step-num">01</div>
          <div>
            <h3>Personaliza Mañana, Tarde/Fuerza, Noche y tus propios ejercicios</h3>
            <p class="help-text">
              Pulsa <strong>⚙ Configurar</strong> en la barra superior para adaptar la página a tu propia rutina sin tocar código:
            </p>
            <ol class="guide-list">
              <li>En <strong>Bloques y Horarios</strong> cambia nombres, títulos y horas de inicio/fin de cada bloque.</li>
              <li>En <strong>Ejercicios y Tiempos</strong> ajusta series, repeticiones, segundos, descansos, tempo, días o oculta ejercicios que no hagas.</li>
              <li>En <strong>+ Crear Ejercicio</strong> añade tus propios ejercicios en Mañana, Tarde/Fuerza o Noche con su <code>id</code> y video vinculado.</li>
            </ol>
          </div>
        </article>

        <article class="help-step-card">
          <div class="help-step-num">02</div>
          <div>
            <h3>Vincula tus videos con ID único por bloque y nombre</h3>
            <p class="help-text">
              Al crear un ejercicio, la app genera automáticamente su ID único y el nombre del video con el formato <code>&lt;bloque&gt;_&lt;numero&gt;_&lt;nombre_formateado&gt;.mp4</code> (por ejemplo: <code>tarde_01_pesas_en_mancuerna.mp4</code>) e impide nombres duplicados en la misma carpeta:
            </p>
            <ul class="guide-list">
              <li><strong>Google Drive (subido desde la app):</strong> al subir un video desde <strong>+ Crear Ejercicio</strong> o <strong>Detalles</strong>, se guarda con ese nombre formateado dentro de <code>videos/morning/</code>, <code>strength/</code> o <code>night/</code>.</li>
              <li><strong>Carpeta local (sin subir nada):</strong> en <strong>Datos / CSV → 📂 Vincular carpeta local</strong>, elige tu carpeta con videos nombrados con el mismo <code>id</code> y se emparejan solos para la sesión.</li>
              <li><strong>Videos en el repositorio:</strong> si usas archivos fijos en GitHub, colócalos en <code>src/media/videos/&lt;bloque&gt;/&lt;id&gt;.mp4</code>.</li>
            </ul>
          </div>
        </article>

        <article class="help-step-card">
          <div class="help-step-num">03</div>
          <div>
            <h3>Opcional: conecta tu propio Google Drive (sesión temporal)</h3>
            <ol class="guide-list">
              <li>En <strong>Google Cloud Console</strong> crea un proyecto gratis y habilita <strong>Google Drive API</strong>.</li>
              <li>En <em>Pantalla de consentimiento OAuth</em> elige <strong>Externo</strong> y añade tu correo en <em>Usuarios de prueba</em>.</li>
              <li>Crea un <strong>ID de cliente OAuth → Aplicación web</strong> y agrega en <em>Orígenes de JavaScript autorizados</em>: <code>${escapeHtml(originHint)}</code> y <code>https://david-peralta-rd.github.io</code>.</li>
              <li>Pega el Client ID en <strong>Datos / CSV → Google Drive Opcional</strong> y pulsa <strong>Conectar</strong>.</li>
            </ol>
            <p class="help-text" style="margin-top:8px;">La app crea y sincroniza automáticamente esta estructura en tu Drive:</p>
            <pre class="help-tree mono">${escapeHtml(folderName)}/
├── ${escapeHtml(csvName)}
├── ${escapeHtml(cfgName)}
└── videos/
    ├── morning/
    ├── strength/
    └── night/</pre>
          </div>
        </article>
      </div>

      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:18px;">
        <button type="button" class="btn btn--primary" data-action="open-config">⚙ Abrir Configurar Rutina</button>
        <button type="button" class="btn btn--ghost" data-action="open-data">Abrir Datos / CSV y Drive</button>
        <button type="button" class="btn btn--ghost" data-action="select-help-tab" data-tab="faq">Ver FAQ →</button>
      </div>
    </div>
  `;
}

function renderFaqSection({ folderName, csvName, cfgName }) {
  const faqs = [
    {
      q: '¿Cómo guardo mis títulos, horarios y ejercicios propios si no uso Google Drive?',
      a: `En <strong>⚙ Configurar</strong> o en <strong>Datos / CSV</strong> pulsa <strong>↓ Exportar JSON</strong> para guardar tu archivo <code>${escapeHtml(cfgName)}</code>. Cuando vuelvas a entrar desde cualquier dispositivo, impórtalo con <strong>↑ Importar JSON</strong> y se restaurarán todos tus horarios, bloques y ejercicios personalizados.`,
      open: true
    },
    {
      q: '¿Cómo puedo ver los videos que subí a Google Drive?',
      a: `Al conectar tu sesión en <strong>Datos / CSV → Google Drive Opcional</strong>, la página lee automáticamente <code>${escapeHtml(cfgName)}</code>, <code>${escapeHtml(csvName)}</code> y escanea <code>${escapeHtml(folderName)}/videos/{morning,strength,night}/</code>. Los ejercicios con video mostrarán <strong>☁ Video en Drive</strong> y se reproducirán en bucle al abrir <strong>Detalles</strong>.`,
      open: true
    },
    {
      q: '¿Por qué debo subir mis videos de Drive desde la página y no arrastrándolos en Drive?',
      a: `Por privacidad usamos el permiso mínimo <code>drive.file</code>: Google solo permite que la página vea los archivos creados o subidos por la propia página, impidiendo que acceda al resto de tu Drive. Sube tus videos desde el botón <strong>☁ Subir a Drive</strong> dentro de <strong>Detalles</strong> o al crear un ejercicio en <strong>⚙ Configurar</strong>.`
    },
    {
      q: '¿Cómo funciona la carpeta local de videos sin Google Drive?',
      a: `En <strong>Datos / CSV</strong> pulsa <strong>📂 Vincular carpeta local</strong> y selecciona la carpeta de tu dispositivo donde guardas tus clips nombrados con el <code>id</code> del ejercicio (ej. <code>gato-camello.mp4</code> o dentro de subcarpetas <code>morning/</code>, <code>strength/</code>, <code>night/</code>). No se sube nada a internet y la reproducción es instantánea durante la sesión.`
    },
    {
      q: '¿Cuál es el orden de prioridad si un ejercicio tiene varias fuentes de video?',
      a: `<strong>1) Video local cargado en esta sesión</strong> → <strong>2) Video en Google Drive</strong> (si la sesión está conectada) → <strong>3) Video incluido en el repositorio</strong> (<code>src/media/videos/</code>) → <strong>4) Diagrama matemático animado de tempo/respiración</strong>.`
    },
    {
      q: '¿Qué formato y tamaño de video recomiendan?',
      a: `<strong>MP4 (H.264)</strong> o <strong>WebM</strong> en clips cortos sin audio (5 a 20 segundos, idealmente menores a <strong>25 MB</strong>; límite de subida a Drive: 100 MB).`
    },
    {
      q: '¿Por qué se cierra la sesión de Google Drive al recargar la página?',
      a: `Al no tener backend ni base de datos, el token de acceso y la caché de reproducción viven únicamente en la memoria RAM de la pestaña. Recargar libera todo por seguridad; reconectar vuelve a cargar tu CSV, configuración y videos en segundos.`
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
        <button type="button" class="btn btn--primary" data-action="open-data">Ir a Datos / CSV y Drive</button>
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
