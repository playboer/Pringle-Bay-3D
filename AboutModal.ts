// ---------------------------------------------------------------------------
// Editable About Modal Metadata — update your personal details here
// ---------------------------------------------------------------------------
export const ABOUT_METADATA = {
  version: 'v1.0',
  lastUpdated: 'December 23, 2026',
  contactEmail: '[your-email@example.com]',
} as const

const TECH_STACK: readonly string[] = [
  'Three.js',
  'WebGL2',
  'GLSL Shaders',
  'TypeScript',
  'Vite',
  'PMREM IBL',
  'EffectComposer (Bloom + SMAA)',
  'Web Audio API',
  'Playwright',
  'Python / Pillow',
  'OpenAI Codex',
  'Gemini Antigravity',
]

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

const BLOCKED_NAV_CODES = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyE',
  'KeyQ',
  'KeyG',
  'KeyC',
  'KeyM',
  'Space',
  'Digit1',
  'Digit2',
  'Digit3',
  'Digit4',
  'Digit5',
  'Digit6',
])

export type AboutModalController = {
  open: () => void
  close: () => void
  toggle: () => void
  isOpen: () => boolean
  dispose: () => void
}

export function initAboutModal(triggerBtn: HTMLButtonElement | null): AboutModalController {
  const emailRaw = ABOUT_METADATA.contactEmail
  const mailtoHref = `mailto:${encodeURIComponent(emailRaw)}?subject=${encodeURIComponent('Pringle Bay 3D Model — Photo / Data Contribution')}`

  const backdrop = document.createElement('div')
  backdrop.id = 'about-backdrop'
  backdrop.className = 'about-backdrop'
  backdrop.hidden = true
  backdrop.setAttribute('aria-hidden', 'true')

  backdrop.innerHTML = `
    <div
      id="about-dialog"
      class="about-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-modal-title"
      tabindex="-1"
    >
      <div class="about-header">
        <div class="about-heading">
          <span class="about-eyebrow">Pringle Bay · Western Cape</span>
          <h2 id="about-modal-title">About the Pringle Bay 3D Model</h2>
        </div>
        <button
          type="button"
          class="about-close"
          aria-label="Close About dialog"
          title="Close (Esc)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>

      <div class="about-body">
        <div class="about-meta-strip" aria-label="Model metadata">
          <div class="about-meta-item">
            <span class="about-meta-label">Version</span>
            <strong class="about-meta-value">${escapeHtml(ABOUT_METADATA.version)}</strong>
          </div>
          <div class="about-meta-item">
            <span class="about-meta-label">Updated</span>
            <strong class="about-meta-value">${escapeHtml(ABOUT_METADATA.lastUpdated)}</strong>
          </div>
        </div>

        <p class="about-author-note">
          Built and maintained <strong>part-time as a personal hobby project</strong>.
        </p>

        <section class="about-section">
          <h3>What This Model Covers</h3>
          <p>
            An interactive 3D web view of <strong>Pringle Bay, Western Cape, South Africa</strong>, framed inland by the
            <strong>R44 (Clarence Drive)</strong> mountain pass backdrop and spanning the village street grid, the
            Buffels River dark-fynbos wetland valley, Cape Hangklip's silhouette, the sandy main bay beach, and the
            rocky western coastline starting past the Beach Road / False Bay Road junction.
          </p>
          <p>
            The village is intentionally kept peaceful with <strong>no cars or vehicles</strong>. Look closely on each
            visit and you may spot <strong>local wildlife</strong> placed fresh on every reload:
            <strong>chacma baboon troops</strong> resting or moving across mountain slopes or residential rooftops, and
            <strong>solitary Cape tortoises</strong> (angulate tortoises and the occasional common padloper) crawling
            slowly along sandy road verges and fynbos edges.
          </p>
        </section>

        <section class="about-section">
          <h3>Real Data vs. Software-Generated</h3>
          <div class="about-compare">
            <div class="about-card">
              <div class="about-card-title">Based on Real Data</div>
              <ul>
                <li>Terrain elevations &amp; mountain relief (<code>pringle_bay_dem.tif</code> via OpenTopography)</li>
                <li>Road alignments, Buffels River path &amp; building footprints (<code>pringle_bay_osm.geojson</code> via OpenStreetMap)</li>
                <li>Coastline sand-to-rock transition &amp; inland wetland zoning from satellite map reference</li>
                <li>Street-View-guided streetscapes &amp; houses along covered corridors (including Hangklip Rd, Buffels Rd, Anne Rd, and Vivian Rd foliage cues)</li>
              </ul>
            </div>
            <div class="about-card">
              <div class="about-card-title">Created by Software (Procedural)</div>
              <ul>
                <li>Most houses, rooflines, windows &amp; architectural details</li>
                <li>Procedural PBR materials (plaster, stone, corrugated roofs, asphalt, sand, bark)</li>
                <li>Ocean surface, Gerstner swells, breaking surf &amp; wet shoreline reflections</li>
                <li>Dynamic sky dome, live South African sun/night cycle, multi-tier fynbos &amp; coastal trees, and animated wildlife</li>
              </ul>
            </div>
          </div>

          <div class="about-disclaimer" role="note">
            <strong>Honest Note on Village Houses:</strong> Due to limited Google Street View coverage in Pringle Bay,
            <strong>most of the houses in this model are software-generated</strong> from mapped building footprints
            rather than exact replicas of real homes.
          </div>
        </section>

        <section class="about-section">
          <h3>Publicly Available Data &amp; Attributions</h3>
          <ul class="about-list">
            <li>
              <strong>OpenStreetMap</strong> — Roads, Buffels River corridor, and building footprints
              (<em>© OpenStreetMap contributors</em>, licensed under the Open Database License / ODbL —
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">openstreetmap.org/copyright</a>).
            </li>
            <li>
              <strong>OpenTopography</strong> — Digital Elevation Model (DEM) height data
              (<code>pringle_bay_dem.tif</code>, WGS84 / EPSG:4326 elevation grid spanning 5.21 &times; 4.44 km up to
              439.16 m relief —
              <a href="https://opentopography.org/" target="_blank" rel="noopener noreferrer">opentopography.org</a>).
            </li>
            <li>
              <strong>Google Maps / Street View</strong> — Public satellite and Street View reference imagery where
              available for coastal boundaries, wetland ground cover, and selected street corridors.
            </li>
            <li>
              <strong>Poly Haven (CC0)</strong> — Public-domain sky and surface reference textures
              (<em>Kloppenheim 06 Pure Sky</em>, <em>Aerial Grass Rock</em>, <em>Rock Face 03</em>,
              <em>Sandy Gravel</em>, and <em>Gravelly Sand</em> —
              <a href="https://polyhaven.com/" target="_blank" rel="noopener noreferrer">polyhaven.com</a>).
            </li>
            <li>
              <strong>Local Ecology Notes</strong> — Public Western Cape &amp; Kogelberg Biosphere conservation
              references for native coastal fynbos, milkwoods, chacma baboons, angulate tortoises, and common padlopers.
            </li>
          </ul>
        </section>

        <section class="about-section">
          <h3>Tools &amp; Technologies Used</h3>
          <div class="about-chips" role="list">
            ${TECH_STACK.map((item) => `<span class="about-chip" role="listitem">${escapeHtml(item)}</span>`).join('')}
          </div>
        </section>

        <section class="about-section about-contribute">
          <h3>Contribute Photos or Data</h3>
          <p>
            Live in, visit, or know Pringle Bay well? If you'd like to share <strong>house or street photos,
            corrections, local landmarks, or reference data</strong>—such as street-level angles, roof and wall
            colors, or lanes outside Street View coverage—your help in improving the model's accuracy is warmly welcome.
          </p>
          <a class="about-contact-btn" href="${mailtoHref}">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="m3 7 9 6 9-6" />
            </svg>
            <span>Send photos or notes to ${escapeHtml(emailRaw)}</span>
          </a>
        </section>
      </div>
    </div>
  `

  document.body.appendChild(backdrop)

  const dialog = backdrop.querySelector<HTMLElement>('#about-dialog')!
  const closeBtn = backdrop.querySelector<HTMLButtonElement>('.about-close')!

  let openState = false
  let hideTimer: number | null = null

  function stopCanvasEvent(e: Event) {
    e.stopPropagation()
  }

  // Strictly prevent any pointer, touch, wheel, or double-tap event inside the modal/trigger from bleeding to the canvas.
  const isolatedEvents = [
    'pointerdown',
    'pointermove',
    'pointerup',
    'mousedown',
    'mousemove',
    'mouseup',
    'touchstart',
    'touchmove',
    'touchend',
    'wheel',
    'dblclick',
  ] as const

  for (const evt of isolatedEvents) {
    backdrop.addEventListener(evt, stopCanvasEvent, { passive: true })
    if (triggerBtn) triggerBtn.addEventListener(evt, stopCanvasEvent, { passive: true })
  }

  function open() {
    if (openState) return
    openState = true
    if (hideTimer !== null) {
      window.clearTimeout(hideTimer)
      hideTimer = null
    }
    backdrop.hidden = false
    backdrop.setAttribute('aria-hidden', 'false')
    triggerBtn?.setAttribute('aria-expanded', 'true')
    // Trigger CSS fade + subtle scale on next frame
    requestAnimationFrame(() => {
      if (openState) backdrop.classList.add('open')
    })
    closeBtn.focus({ preventScroll: true })
  }

  function close() {
    if (!openState) return
    openState = false
    backdrop.classList.remove('open')
    backdrop.setAttribute('aria-hidden', 'true')
    triggerBtn?.setAttribute('aria-expanded', 'false')
    hideTimer = window.setTimeout(() => {
      if (!openState) backdrop.hidden = true
      hideTimer = null
    }, 230)
    triggerBtn?.focus({ preventScroll: true })
  }

  function toggle() {
    if (openState) close()
    else open()
  }

  const onTriggerClick = (e: MouseEvent) => {
    e.stopPropagation()
    toggle()
  }

  const onCloseClick = (e: MouseEvent) => {
    e.stopPropagation()
    close()
  }

  const onBackdropClick = (e: MouseEvent) => {
    e.stopPropagation()
    if (e.target === backdrop) close()
  }

  const onDialogClick = (e: MouseEvent) => {
    e.stopPropagation()
  }

  // Capture-phase keyboard handler: Escape closes cleanly, and camera hotkeys never fire while modal is open.
  const onKeyDownCapture = (e: KeyboardEvent) => {
    if (!openState) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopImmediatePropagation()
      close()
      return
    }
    if (BLOCKED_NAV_CODES.has(e.code)) {
      e.stopPropagation()
    }
  }

  if (triggerBtn) {
    triggerBtn.addEventListener('click', onTriggerClick)
  }
  closeBtn.addEventListener('click', onCloseClick)
  backdrop.addEventListener('click', onBackdropClick)
  dialog.addEventListener('click', onDialogClick)
  window.addEventListener('keydown', onKeyDownCapture, true)

  return {
    open,
    close,
    toggle,
    isOpen: () => openState,
    dispose: () => {
      if (hideTimer !== null) window.clearTimeout(hideTimer)
      for (const evt of isolatedEvents) {
        backdrop.removeEventListener(evt, stopCanvasEvent)
        if (triggerBtn) triggerBtn.removeEventListener(evt, stopCanvasEvent)
      }
      if (triggerBtn) triggerBtn.removeEventListener('click', onTriggerClick)
      closeBtn.removeEventListener('click', onCloseClick)
      backdrop.removeEventListener('click', onBackdropClick)
      dialog.removeEventListener('click', onDialogClick)
      window.removeEventListener('keydown', onKeyDownCapture, true)
      backdrop.remove()
    },
  }
}
