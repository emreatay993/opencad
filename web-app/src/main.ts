import './style.css';
import { EditorView, basicSetup } from 'codemirror';
import { xml } from '@codemirror/lang-xml';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { CadViewer } from './renderer/viewer';
import { CadWorkerBridge } from './worker/worker_bridge';
import { LilController } from './ui/lil_controller';
import { CaptureModal } from './ui/capture_modal';
import { SectionInspector } from './ui/section_inspector';
import { getAssetUrl } from './utils/assets';
import { autoFixCdml, createCdmlEditorExtensions } from './cdml_editor';
import { resolveStudioSdkConfig } from './sdk/sdk_resolver';
import { SurfaceProbePanel } from './ui/surface_probe';

declare global {
  interface Window {
    __cadViewer?: CadViewer;
    __cadBridge?: CadWorkerBridge;
    __cadLilController?: LilController | null;
    __evaluateCdml?: (xml: string) => Promise<any>;
    __exportStep?: () => Promise<string>;
    __exportStl?: (binary?: boolean) => Promise<Uint8Array | string>;
    LilController?: typeof LilController;
    __cadEditorView?: EditorView | null;
  }
}

// Expose LilController globally for SDK & Web Components
window.LilController = LilController;

/**
 * OpenCAD Official Identity Mark: Canonical 4-Lobe Twisted Toroidal Ring (DESIGN.md §4.3 & §10)
 * - Exact C4-symmetric orthographic projection of OpenCAD's B-Rep SE(3) twisted square-section sweep
 * - Rendered in var(--ink) so it adapts automatically between Light Paper and Dark Graphite
 * - Central constraint solver origin node reactive to kernel state (--state-*)
 */
export function renderOpenCadLogoSvg(
  size: number,
  statusState: 'nominal' | 'caution' | 'fault' | 'offline' | 'linked' | 'neutral' = 'neutral'
): string {
  let originColor = 'var(--ink, #18181B)';
  if (statusState === 'caution') originColor = 'var(--accent-soft, #5AA9FF)';
  else if (statusState === 'fault') originColor = 'var(--accent-deep, #0A50A8)';
  else if (statusState === 'offline') originColor = 'var(--ink-3, #71717A)';
  else if (statusState === 'linked') originColor = 'var(--accent, #0C71E4)';
  else if (statusState === 'neutral') originColor = 'var(--ink, #18181B)';

  return `<svg width="${size}" height="${size}" viewBox="200 272 440 440" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block;">
    <path d="M563.007 619.631C600.066 592.791 623.926 549.741 627.141 503.606C630.591 458.728 613.885 411.863 580.951 379.622C549.216 347.738 501.76 330.45 456.395 336.919C411.31 342.488 369.573 372.525 351.254 414.45C381.957 403.697 414.826 402.872 447.17 405.497C479.045 408.319 510.948 419.831 535.154 442.041C558.976 463.435 575.045 493.706 579.657 525.966C584.429 557.569 578.335 591.291 563.007 619.631Z" fill="var(--ink, #111111)"/>
    <path d="M292.368 635.006C319.209 672.065 362.259 695.925 408.393 699.14C453.271 702.59 500.137 685.884 532.378 652.95C564.262 621.215 581.549 573.759 575.081 528.394C569.512 483.309 539.474 441.572 497.549 423.253C508.303 453.956 509.128 486.825 506.503 519.169C503.681 551.044 492.168 582.947 469.959 607.153C448.565 630.975 418.293 647.044 386.034 651.656C354.431 656.428 320.709 650.334 292.368 635.006Z" fill="var(--ink, #111111)"/>
    <path d="M276.993 364.369C239.934 391.209 216.074 434.259 212.859 480.394C209.409 525.272 226.115 572.137 259.049 604.378C290.784 636.262 338.24 653.55 383.605 647.081C428.69 641.512 470.427 611.475 488.746 569.55C458.043 580.303 425.174 581.128 392.83 578.503C360.955 575.681 329.052 564.169 304.846 541.959C281.024 520.565 264.955 490.294 260.343 458.034C255.571 426.431 261.665 392.709 276.993 364.369Z" fill="var(--ink, #111111)"/>
    <path d="M547.632 348.994C520.791 311.935 477.741 288.075 431.607 284.86C386.729 281.41 339.863 298.116 307.622 331.05C275.738 362.785 258.451 410.241 264.919 455.606C270.488 500.691 300.526 542.428 342.451 560.747C331.697 530.044 330.872 497.175 333.497 464.831C336.319 432.956 347.832 401.053 370.041 376.847C391.435 353.025 421.707 336.956 453.966 332.344C485.569 327.572 519.291 333.666 547.632 348.994Z" fill="var(--ink, #111111)"/>
    <circle cx="420" cy="492" r="22" fill="${originColor}"/>
  </svg>`;
}

export const renderControlMarkSvg = renderOpenCadLogoSvg;

const BUILTIN_IMPORTS: Record<string, string> = {
  'lib/materials.cdml': `<?xml version="1.0" encoding="UTF-8"?>
<cdml version="1.0" units="mm">
  <defs>
    <material id="al6061" name="Aluminum 6061-T6" youngs-modulus="68.9e9" poisson="0.33" density="2700"/>
  </defs>
</cdml>`,
  'lib/fasteners.cdml': `<?xml version="1.0" encoding="UTF-8"?>
<cdml version="1.0" units="mm">
  <defs>
    <var id="bolt_d" value="6.0" unit="mm"/>
    <var id="bolt_pcd" value="35.0" unit="mm"/>
  </defs>
</cdml>`,
};

/**
 * OpenCAD Default Toroidal Prism Model:
 * Twisted Toroidal Ring with Support-Free Flat Base for 3D Printing.
 */
export const DEFAULT_TORUS_CDML = `<?xml version="1.0" encoding="UTF-8"?>
<cdml version="1.0" units="mm" linear_tol="1e-7" angular_tol="1e-11">

  <defs>
    <!-- Major radius R, tube half-width a, and vertical center offset z_c -->
    <var id="R"   value="24.0" unit="mm" min="15.0" max="50.0" public="true"/>
    <var id="a"   value="7.5"  unit="mm" min="3.0"  max="14.0" public="true"/>
    <var id="z_c" value="8.5"  unit="mm" min="5.0"  max="20.0" public="true"/>

    <assert id="hole_open"
      expr="R - 1.4142 * a - 4.0"
      error="Tube width is too large and closes the center hole"/>
  </defs>

  <body>
    <!-- Twisted Toroidal Prism with Flat z >= 0 Bed Base for Support-Free 3D Printing -->
    <implicit id="logo_torus">
      <domain
        xmin="-38.0" xmax="38.0"
        ymin="-38.0" ymax="38.0"
        zmin="0.0"   zmax="22.0"
        octree-depth="5"
        qef-reg="1e-4"/>

      <!-- Smooth radial distance in XY plane (1e-4 prevents division by zero at origin) -->
      <def name="r_xy" expr="sqrt(x^2 + y^2 + 1e-4)"/>

      <!-- Local radial offset (u) and vertical offset (w) from torus centerline -->
      <def name="u" expr="r_xy - ref(R)"/>
      <def name="w" expr="z - ref(z_c)"/>

      <!-- 180-degree continuous Mobius/toroidal twist around azimuth (cos(theta)=x/r_xy, sin(theta)=y/r_xy) -->
      <def name="q1" expr="(u * x + w * y) / r_xy"/>
      <def name="q2" expr="(w * x - u * y) / r_xy"/>

      <!-- C1 R-function intersection of twisted square cross-section (r_xy >= 4.0 excludes the (0,0,z) polar axis) -->
      <def name="d_tube"
        expr="r_intersect(
                r_intersect(
                  abs_smooth(q1, 1e-3) - ref(a),
                  abs_smooth(q2, 1e-3) - ref(a)),
                4.0 - r_xy)"/>

      <!-- Intersect with z >= 0 (-z <= 0) so the bottom sits flat on the 3D printer build plate -->
      <field expr="r_intersect(d_tube, 0.0 - z)"/>
    </implicit>

    <probe id="logo_volume" type="volume" target="logo_torus"/>
  </body>

  <exports>
    <tessellate target="logo_torus" chord-tol="0.03" angle-tol="0.05"/>
    <stl        target="logo_torus" binary="true"/>
  </exports>

</cdml>`;

export function getStarterCdml(): string {
  return DEFAULT_TORUS_CDML;
}

const STORAGE_KEY = 'opencad_saved_cdml';

async function resolveImports(baseUrl: string, xml: string): Promise<Record<string, string>> {
  const imports: Record<string, string> = {};
  const matches = xml.matchAll(/<import\s+[^>]*src="([^"]+)"/g);
  for (const m of matches) {
    const src = m[1];
    const cleanKey = src.replace(/^\.\//, '').replace(/^\//, '');
    let content: string | null = null;
    try {
      const fullUrl = new URL(src, baseUrl).toString();
      const res = await fetch(fullUrl);
      if (res.ok) {
        content = await res.text();
      }
    } catch (err) {
      console.warn('Network import fetch failed for:', src, err);
    }

    // Seamless offline/embedded fallback for standard engineering imports
    if (!content && BUILTIN_IMPORTS[cleanKey]) {
      content = BUILTIN_IMPORTS[cleanKey];
    }

    if (content) {
      imports[src] = content;
    }
  }
  return imports;
}

function downloadFile(content: string | Uint8Array, filename: string, mimeType: string) {
  if (typeof content === 'string' && content.startsWith('data:')) {
    const a = document.createElement('a');
    a.href = content;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return;
  }
  const parts: any[] = content instanceof Uint8Array ? [content.slice()] : [content];
  const blob = new Blob(parts, { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function initApp() {
  const canvas = document.getElementById('cad-canvas') as HTMLCanvasElement;
  if (!canvas) {
    console.warn('No #cad-canvas element found');
    return;
  }

  // URL Query Parameters
  const urlParams = new URLSearchParams(window.location.search);
  const parseBoolParam = (val: string | null): boolean | null => {
    if (val === null) return null;
    const v = val.trim().toLowerCase();
    if (v === 'false' || v === '0' || v === 'no' || v === 'off') return false;
    if (v === 'true' || v === '1' || v === 'yes' || v === 'on') return true;
    return null;
  };

  const isFigure = urlParams.get('figure') === 'true' || urlParams.get('figure') === '1';
  const isEmbed = isFigure || urlParams.get('embed') === 'true' || urlParams.get('embed') === '1';
  if (isFigure) {
    document.documentElement.setAttribute('data-theme', 'light');
    document.body.classList.add('figure-mode');
  }
  const cdmlParam = urlParams.get('cdml') || urlParams.get('src');
  const guiParam = urlParams.get('gui') ?? urlParams.get('data-gui');
  const paramsRaw = urlParams.get('params') ?? urlParams.get('parameters');
  const paramsToggleRaw = urlParams.get('params-toggle') ?? urlParams.get('paramsToggle');
  const codeParamRaw =
    urlParams.get('code') ??
    urlParams.get('code-toggle') ??
    urlParams.get('codeToggle') ??
    urlParams.get('editor');

  const guiFlag = parseBoolParam(guiParam);
  const paramsFlag = parseBoolParam(paramsRaw);
  const paramsToggleFlag = parseBoolParam(paramsToggleRaw);
  const codeToggleFlag = parseBoolParam(codeParamRaw);

  const disableCodeToggle = codeToggleFlag === false || (isEmbed && codeToggleFlag !== true);
  // Studio default: showGui=true unless gui=false or params=false.
  // Embed default: showGui=false unless gui=true or params=true (and neither is explicitly false).
  const shouldShowGui = isEmbed
    ? ((guiFlag === true || paramsFlag === true) && guiFlag !== false && paramsFlag !== false)
    : (guiFlag !== false && paramsFlag !== false);
  const disableParamsToggle = !shouldShowGui || (paramsToggleFlag === false);

  const varsParam = urlParams.get('vars') || urlParams.get('data-gui-vars');
  const probesParam = urlParams.get('probes') || urlParams.get('data-gui-probes');
  const exportsParam = urlParams.get('exports') || urlParams.get('data-gui-exports');
  const canaryParam = urlParams.get('canary') || urlParams.get('data-canary-ext');
  const runCanary = canaryParam === 'true' || canaryParam === '1';

  // Resolve URL-loaded SDK & WASM config (same-origin default + external-origin confirmation)
  const resolvedSdk = await resolveStudioSdkConfig(window.location.search);

  // Instantiate Worker Bridge & Viewer
  const bridge = new CadWorkerBridge();
  window.__cadBridge = bridge;

  const viewer = new CadViewer({ canvas, bridge });
  window.__cadViewer = viewer;
  viewer.start();

  // DOM Elements
  const codePane = document.getElementById('code-pane');
  const paneSplitter = document.getElementById('pane-splitter');
  const viewportContainer = document.getElementById('viewport-container') as HTMLElement;
  const cdmlEditor = document.getElementById('cdml-editor') as HTMLTextAreaElement | null;
  const codemirrorMount = document.getElementById('codemirror-mount');
  const statusIndicator = document.getElementById('status-indicator');
  const statusMessage = document.getElementById('status-message');
  const statusTiming = document.getElementById('status-timing');
  const btnExpand = document.getElementById('btn-expand-pane');
  const btnFix = document.getElementById('btn-fix-code');
  const btnReset = document.getElementById('btn-reset-code');
  const btnRunCode = document.getElementById('btn-run-code');
  const btnCancelCode = document.getElementById('btn-cancel-code');
  const btnMobileTools = document.getElementById('btn-mobile-tools');
  const viewportDock = document.getElementById('viewport-dock');
  const btnViewMenu = document.getElementById('btn-view-menu');
  const viewPopover = document.getElementById('view-popover');
  const chkViewSection = document.getElementById('chk-view-section') as HTMLInputElement | null;
  const btnAdjustSection = document.getElementById('btn-adjust-section');
  const viewExplodeSection = document.getElementById('view-explode-section');
  const inputAssemblyExplode = document.getElementById('input-assembly-explode') as HTMLInputElement | null;
  const viewExplodeVal = document.getElementById('view-explode-val');
  const btnScreenshot = document.getElementById('btn-screenshot');
  const btnCameraFit = document.getElementById('btn-camera-fit');
  const btnToggleGui = document.getElementById('btn-toggle-gui');
  const btnToggleTheme = document.getElementById('btn-toggle-theme');
  const telemetryDims = document.getElementById('telemetry-dims');
  const telemetryVol = document.getElementById('telemetry-vol');
  const telemetryBuild = document.getElementById('telemetry-build');
  const telemetryBuildLabel = document.getElementById('telemetry-build-label');
  const telemetryBuildTime = document.getElementById('telemetry-build-time');
  const pipeMemMode = document.getElementById('pipe-mem-mode');
  const pipeEvalCount = document.getElementById('pipe-eval-count');
  const pipeBudget = document.getElementById('pipe-budget');
  const telemetryMass = document.getElementById('telemetry-mass');
  const statTriangles = document.getElementById('stat-triangles');
  const statVertices = document.getElementById('stat-vertices');
  const fpsVal = document.getElementById('fps-val');

  // Diagnostics Drawer Elements
  const diagnosticDrawer = document.getElementById('diagnostic-drawer');
  const btnToggleDiag = document.getElementById('btn-toggle-diagnostics');
  const btnCopyDiag = document.getElementById('btn-copy-diagnostic');
  const btnCloseDiag = document.getElementById('btn-close-diagnostic');
  const diagBadge = document.getElementById('diag-badge');
  const diagSummaryTitle = document.getElementById('diag-summary-title');
  const diagLocRow = document.getElementById('diag-loc-row');
  const diagLocVal = document.getElementById('diag-loc-val');
  const diagMsgVal = document.getElementById('diag-msg-val');
  const diagCodeRow = document.getElementById('diag-code-row');
  const diagCodeVal = document.getElementById('diag-code-val');
  const diagRawContent = document.getElementById('diag-raw-content');

  let lastDiagnosticPayload: string = '';

  // Embed & URL Toggle Mode handling
  if (isEmbed) {
    document.body.classList.add('embed-mode');
  }
  if (disableCodeToggle) {
    document.body.classList.add('hide-code-toggle');
    if (codePane) codePane.style.display = 'none';
    if (paneSplitter) paneSplitter.style.display = 'none';
    if (btnExpand) btnExpand.style.display = 'none';
    if (viewportContainer) {
      viewportContainer.style.width = '100vw';
      viewportContainer.style.height = '100dvh';
    }
  }
  if (disableParamsToggle) {
    document.body.classList.add('hide-params-toggle');
    if (btnToggleGui) btnToggleGui.style.display = 'none';
  }

  let sectionInspector: SectionInspector | null = null;
  let surfaceProbe: SurfaceProbePanel | null = null;
  let captureModal: CaptureModal | null = null;
  let activeCanaryState = runCanary;
  let activeMemoryMode: 'SAB' | 'Single' = window.crossOriginIsolated ? 'SAB' : 'Single';

  const updateRuntimeTelemetry = (opts: {
    stage?: 'INIT' | 'CDML' | 'EXPORTS' | 'CLEAR';
    memoryMode?: 'SAB' | 'Single';
    evalCount?: number;
    fuelUsed?: number;
    fuelLimit?: number;
    budgetClamped?: boolean;
  }) => {
    if (opts.memoryMode) {
      activeMemoryMode = opts.memoryMode;
      if (pipeMemMode) {
        pipeMemMode.textContent = opts.memoryMode;
        pipeMemMode.classList.toggle('is-sab', opts.memoryMode === 'SAB');
      }
    }
    if (opts.evalCount !== undefined && pipeEvalCount) {
      pipeEvalCount.textContent = `evals: ${opts.evalCount}`;
    }
    if (pipeBudget && opts.fuelLimit !== undefined && opts.fuelLimit > 0) {
      const pct = Math.min(100, Math.round(((opts.fuelUsed ?? 0) / opts.fuelLimit) * 100));
      pipeBudget.textContent = `${opts.budgetClamped ? 'Clamped · ' : ''}Fuel ${pct}%`;
      pipeBudget.classList.toggle('is-warn', Boolean(opts.budgetClamped || pct >= 85));
    }
    if (telemetryBuild && opts.stage) {
      telemetryBuild.title = `Pipeline stage: ${opts.stage} · INIT → CDML → EXPORTS → CLEAR`;
    }
  };

  updateRuntimeTelemetry({ stage: 'INIT', memoryMode: activeMemoryMode, evalCount: 0 });

  // Boot URL-loaded SDK in Worker asynchronously so viewport controls, orbit, pan, zoom, and theme stay 100% live immediately!
  const sdkInitPromise = bridge.initSdk({
    sdkUrl: resolvedSdk.sdkUrl,
    wasmUrl: resolvedSdk.wasmUrl,
    wasmSingleUrl: resolvedSdk.wasmSingleUrl,
    canaryUrl: getAssetUrl('ext_field_canary.wasm'),
  }).then((initInfo) => {
    updateRuntimeTelemetry({
      stage: 'INIT',
      memoryMode: initInfo.memoryMode,
      evalCount: initInfo.evalCount,
    });
    return initInfo;
  });

  // Setup ResizeObserver on viewportContainer to keep 60 FPS and 0 aspect distortion
  if (viewportContainer) {
    const ro = new ResizeObserver(() => {
      viewer.handleResize();
    });
    ro.observe(viewportContainer);
  }

  // FPS ticker
  setInterval(() => {
    if (fpsVal && viewer) {
      fpsVal.textContent = viewer.getFps().toFixed(1);
    }
  }, 500);

  // Filter definitions
  const varsFilter = varsParam ? varsParam.split(',').map(s => s.trim()).filter(Boolean) : undefined;
  const probesFilter = probesParam ? probesParam.split(',').map(s => s.trim()).filter(Boolean) : undefined;
  const exportsFilter = exportsParam ? exportsParam.split(',').map(s => s.trim()).filter(Boolean) : undefined;

  // Live Build Heartbeat & Elapsed Timer Helpers (shared by Code Editor & lil-gui sliders)
  const formatBuildDuration = (ms: number): string => {
    if (ms < 1000) return `${Math.round(ms)} ms`;
    return `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1)} s`;
  };

  let buildStartTime = 0;
  let buildTickerId: number | null = null;

  const beginBuildFeedback = (label: string) => {
    buildStartTime = performance.now();
    (window as any).__cadBusy = true;
    if (statusIndicator) statusIndicator.className = 'status-dot status-busy';
    if (statusMessage) statusMessage.textContent = label;
    if (telemetryBuild) {
      telemetryBuild.classList.remove('is-error');
      telemetryBuild.classList.add('is-building');
    }
    if (telemetryBuildLabel) telemetryBuildLabel.textContent = label;
    if (telemetryBuildTime) telemetryBuildTime.textContent = '0.0 s';
    document.querySelector('.lil-controller.root')?.classList.add('is-building');

    if (buildTickerId !== null) window.clearInterval(buildTickerId);
    buildTickerId = window.setInterval(() => {
      const elapsed = performance.now() - buildStartTime;
      const txt = `${(elapsed / 1000).toFixed(1)} s`;
      if (telemetryBuildTime) telemetryBuildTime.textContent = txt;
      if (statusTiming) statusTiming.textContent = txt;
    }, 100);
  };

  const endBuildFeedback = (ok: boolean, elapsedMs: number, label?: string) => {
    if (buildTickerId !== null) {
      window.clearInterval(buildTickerId);
      buildTickerId = null;
    }
    (window as any).__cadBusy = false;
    const formatted = formatBuildDuration(elapsedMs);
    if (statusTiming) statusTiming.textContent = formatted;
    if (telemetryBuildTime) telemetryBuildTime.textContent = formatted;
    if (telemetryBuildLabel) telemetryBuildLabel.textContent = label ?? (ok ? 'Built' : 'Error');
    if (telemetryBuild) {
      telemetryBuild.classList.remove('is-building');
      telemetryBuild.classList.toggle('is-error', !ok);
    }
    document.querySelector('.lil-controller.root')?.classList.remove('is-building');
  };

  // Setup LilController if GUI enabled (with coalesced latest-value slider queue)
  let lilController: LilController | null = null;
  let paramBuildInFlight = false;
  let paramDebounceTimer: number | null = null;
  const pendingParamUpdates = new Map<string, number>();

  const flushParamUpdates = async () => {
    if (paramBuildInFlight || pendingParamUpdates.size === 0) return;
    paramBuildInFlight = true;
    try {
      while (pendingParamUpdates.size > 0) {
        // Snapshot & clear so any new drag events arriving during WASM evaluation coalesce cleanly
        const entries = Array.from(pendingParamUpdates.entries());
        pendingParamUpdates.clear();
        const lastEntry = entries[entries.length - 1];
        const t0 = performance.now();
        beginBuildFeedback(`Building (${lastEntry[0]})…`);

        let res: any = null;
        for (const [varId, val] of entries) {
          res = await bridge.setCDMLVar(varId, val, probesFilter ?? activeProbeIds);
        }
        const elapsed = performance.now() - t0;

        if (res && res.status === 0) {
          if (statusIndicator) statusIndicator.className = 'status-dot status-ok';
          if (statusMessage) statusMessage.textContent = 'Ready (CDML Valid)';
          if (res.mesh) {
            viewer.meshManager.updateFromCdmlMesh(res.mesh);
            updateTelemetry(res.probes);
            if (statTriangles) statTriangles.textContent = String(res.mesh.triangleCount);
            if (statVertices) statVertices.textContent = String(res.mesh.vertexCount);
            sectionInspector?.refreshForUpdatedModel();
          }
          if (res.probes && lilController) {
            lilController.updateProbes(res.probes);
          }
          applyPipelineTelemetry(res, 'CDML', elapsed);
          endBuildFeedback(true, elapsed, 'Built');
        } else {
          renderDiagnosticError(res?.status ?? -1, res?.diagnostic || 'Parameter evaluation error');
          endBuildFeedback(false, elapsed, 'Error');
        }
      }
    } catch (err: any) {
      console.error('Error changing param:', err);
      endBuildFeedback(false, performance.now() - buildStartTime, 'Error');
    } finally {
      paramBuildInFlight = false;
      if (pendingParamUpdates.size > 0) {
        void flushParamUpdates();
      }
    }
  };

  const isOnlyVarsStudio = !isEmbed && !probesFilter && !exportsFilter;
  // In Studio mode, start with the tiny top-right square closed (`on click data -> only vars`),
  // unless params-toggle=false (no toggle button) or ?embed=true&gui=true.
  const shouldOpenGuiInitially = (isEmbed && shouldShowGui) || (shouldShowGui && disableParamsToggle);
  let isGuiOpen = shouldOpenGuiInitially;

  if (shouldShowGui) {
    lilController = new LilController(viewportContainer || document.body, {
      title: isOnlyVarsStudio ? 'Variables' : 'Model Parameters',
      onlyVars: isOnlyVarsStudio,
      vars: varsFilter,
      probes: probesFilter,
      exports: exportsFilter,
      onParamChange: (varId: string, val: number) => {
        pendingParamUpdates.set(varId, val);
        if (paramBuildInFlight) {
          if (telemetryBuildLabel) telemetryBuildLabel.textContent = `Queued (${varId})…`;
          return;
        }
        if (paramDebounceTimer !== null) window.clearTimeout(paramDebounceTimer);
        paramDebounceTimer = window.setTimeout(() => {
          paramDebounceTimer = null;
          void flushParamUpdates();
        }, 60);
      },
      onAction: async (actionId: string) => {
        try {
          if (actionId === 'step') {
            const stepStr = await bridge.exportCDMLStep();
            downloadFile(stepStr, 'model.step', 'text/plain');
          } else if (actionId === 'stl') {
            const stlData = await bridge.exportCDMLStl();
            downloadFile(stlData, 'model.stl', 'application/octet-stream');
          }
        } catch (err) {
          console.error('Export failed:', actionId, err);
        }
      },
    });
    if (!isGuiOpen) {
      lilController.hide();
    }
    if (btnToggleGui) {
      btnToggleGui.classList.toggle('active', isGuiOpen);
      btnToggleGui.setAttribute('aria-expanded', isGuiOpen ? 'true' : 'false');
    }
    window.__cadLilController = lilController;
  } else {
    window.__cadLilController = null;
  }

  // Live evaluation state
  let currentDocUrl = window.location.href;
  let activeProbeIds: string[] = [];
  let activeVolumeProbeId: string | null = null;

  const renderDiagnosticError = (statusCode: number, diagnostic: string) => {
    // Fault tolerant: display structured element_id + fix_hint without disturbing previous Three.js mesh
    if (statusIndicator) statusIndicator.className = 'status-dot status-err';

    lastDiagnosticPayload = diagnostic;
    let parsed: any = {};
    try {
      parsed = JSON.parse(diagnostic);
    } catch {
      parsed = { message: diagnostic };
    }

    const codeNum = statusCode >= 0 ? statusCode : 0;
    const errCodeName = parsed.name || parsed.code || `ERR_0x${codeNum.toString(16).toUpperCase()}`;
    const hexStatus = `0x${codeNum.toString(16).padStart(4, '0')}`;
    const errElem = parsed.element_id || parsed.id || '';
    const errMsg = parsed.message || diagnostic || 'Unknown error';
    const fixHint = parsed.fix_hint ? ` · Hint: ${parsed.fix_hint}` : '';

    const verboseSummary = `[${errCodeName}] (${hexStatus})${errElem ? ` <${errElem}>` : ''} ${errMsg}${fixHint}`;
    if (statusMessage) {
      statusMessage.textContent = verboseSummary;
      statusMessage.title = verboseSummary;
    }

    if (diagBadge) {
      diagBadge.textContent = 'ERROR';
      diagBadge.className = 'diag-badge diag-badge-err';
    }
    if (diagSummaryTitle) {
      diagSummaryTitle.textContent = `${errCodeName} (${hexStatus})`;
    }
    if (diagMsgVal) {
      diagMsgVal.textContent = `${errMsg}${fixHint}`;
    }
    if (diagCodeVal && diagCodeRow) {
      diagCodeRow.style.display = 'flex';
      diagCodeVal.textContent = `${errCodeName} (${hexStatus})${errElem ? ` · element_id=${errElem}` : ''}`;
    }
    if (parsed.line !== undefined && diagLocVal && diagLocRow) {
      diagLocRow.style.display = 'flex';
      diagLocVal.textContent = `Line ${parsed.line}${parsed.col ? `, Col ${parsed.col}` : ''}${parsed.tag ? ` (<${parsed.tag}>)` : ''}`;
    } else if (diagLocRow) {
      diagLocRow.style.display = 'none';
    }
    if (diagRawContent) {
      diagRawContent.textContent = typeof diagnostic === 'string'
        ? diagnostic
        : JSON.stringify(diagnostic, null, 2);
    }
    if (btnToggleDiag) {
      btnToggleDiag.style.display = 'inline-block';
    }

    console.error('[OpenCAD Diagnostic Error]', {
      status: statusCode,
      code: errCodeName,
      message: errMsg,
      details: parsed,
      raw: diagnostic,
    });
  };

  const computeMeshVolumeMm3 = (): number | null => {
    const geom = viewer.meshManager.solidMesh?.geometry;
    if (!geom) return null;
    const posAttr = geom.getAttribute('position');
    if (!posAttr || posAttr.count < 3) return null;
    const pos = posAttr.array as ArrayLike<number>;
    const idxAttr = geom.getIndex();
    let signedVol6 = 0.0;
    if (idxAttr && idxAttr.count >= 3) {
      const idx = idxAttr.array as ArrayLike<number>;
      for (let i = 0; i < idxAttr.count; i += 3) {
        const i0 = idx[i] * 3, i1 = idx[i + 1] * 3, i2 = idx[i + 2] * 3;
        const ax = pos[i0], ay = pos[i0 + 1], az = pos[i0 + 2];
        const bx = pos[i1], by = pos[i1 + 1], bz = pos[i1 + 2];
        const cx = pos[i2], cy = pos[i2 + 1], cz = pos[i2 + 2];
        signedVol6 += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
      }
    } else {
      for (let i = 0; i < posAttr.count; i += 3) {
        const i0 = i * 3, i1 = (i + 1) * 3, i2 = (i + 2) * 3;
        const ax = pos[i0], ay = pos[i0 + 1], az = pos[i0 + 2];
        const bx = pos[i1], by = pos[i1 + 1], bz = pos[i1 + 2];
        const cx = pos[i2], cy = pos[i2 + 1], cz = pos[i2 + 2];
        signedVol6 += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
      }
    }
    const vol = Math.abs(signedVol6) / 6.0;
    return Number.isFinite(vol) && vol > 0 ? vol : null;
  };

  const updateTelemetry = (probes?: Record<string, number | string>) => {
    if (viewer.meshManager.solidMesh?.geometry) {
      const geom = viewer.meshManager.solidMesh.geometry;
      if (!geom.boundingBox) geom.computeBoundingBox();
      if (geom.boundingBox) {
        const dx = Math.round(Math.abs(geom.boundingBox.max.x - geom.boundingBox.min.x));
        const dy = Math.round(Math.abs(geom.boundingBox.max.y - geom.boundingBox.min.y));
        const dz = Math.round(Math.abs(geom.boundingBox.max.z - geom.boundingBox.min.z));
        if (telemetryDims) telemetryDims.textContent = `${dx}mm × ${dy}mm × ${dz}mm`;
      }
    }
    if (telemetryVol) {
      let vol: number | string | undefined;
      if (probes) {
        if (activeVolumeProbeId && probes[activeVolumeProbeId] !== undefined) {
          vol = probes[activeVolumeProbeId];
        } else {
          const volKey = Object.keys(probes).find((k) => /vol/i.test(k));
          if (volKey !== undefined) vol = probes[volKey];
        }
      }
      if (vol === undefined || (typeof vol === 'number' && !Number.isFinite(vol))) {
        const meshVol = computeMeshVolumeMm3();
        if (meshVol !== null) vol = meshVol;
      }
      if (vol !== undefined) {
        const formatted = typeof vol === 'number' ? Math.round(vol).toLocaleString() : String(vol);
        telemetryVol.textContent = `${formatted} mm³`;
      }
    }
  };

  const formatConstraintsSummary = (telemetry: any): { assertsText: string; solverText: string; hasWarning: boolean } | undefined => {
    if (!telemetry) return undefined;
    const asserts: Array<{ id: string; ok: boolean }> = Array.isArray(telemetry.asserts) ? telemetry.asserts : [];
    const passed = asserts.filter((a) => a.ok).length;
    const failed = asserts.length - passed;
    const assertsText = asserts.length > 0 ? `${passed}/${asserts.length} OK` : 'None';
    const sv = telemetry.solver;
    const solverText = sv && sv.params > 0 ? `DOF ${sv.dof} · rank ${sv.rank}` : 'Idle';
    return { assertsText, solverText, hasWarning: failed > 0 || Boolean(telemetry.budget_clamped) };
  };

  const applyPipelineTelemetry = (res: any, stage: 'CDML' | 'EXPORTS' | 'CLEAR', _elapsedMs?: number) => {
    const tel = res?.telemetry;
    updateRuntimeTelemetry({
      stage,
      memoryMode: res?.memoryMode ?? activeMemoryMode,
      evalCount: res?.evalCount,
      fuelUsed: tel?.fuel_used,
      fuelLimit: tel?.fuel_limit,
      budgetClamped: tel?.budget_clamped,
    });
    if (res?.bom && res.bom.total_parts > 0) {
      const b = res.bom;
      captureModal?.setMass(b.total_mass_g, `${b.total_parts} parts (${b.total_instances} inst)`);
      if (telemetryMass) {
        const massPart = typeof b.total_mass_g === 'number' && Number.isFinite(b.total_mass_g)
          ? ` · ${b.total_mass_g.toFixed(1)} g`
          : '';
        telemetryMass.textContent = `${b.total_parts} parts${massPart}`;
        telemetryMass.style.display = '';
      }
    } else if (res?.materials) {
      const m = res.materials;
      captureModal?.setMass(m.mass_g, m.active_material);
      if (telemetryMass) {
        if (typeof m.mass_g === 'number' && Number.isFinite(m.mass_g)) {
          const mat = m.active_material ? ` (${m.active_material})` : '';
          telemetryMass.textContent = `${m.mass_g.toFixed(1)} g${mat}`;
          telemetryMass.style.display = '';
        } else {
          telemetryMass.textContent = '';
          telemetryMass.style.display = 'none';
        }
      }
    }
    if (viewExplodeSection) {
      const isAsm = Boolean(res?.mesh?.assembly?.instances?.length > 1 || (res?.bom && res.bom.total_instances > 1));
      viewExplodeSection.style.display = isAsm ? 'flex' : 'none';
      if (!isAsm && inputAssemblyExplode && viewExplodeVal) {
        inputAssemblyExplode.value = '0';
        viewExplodeVal.textContent = '0%';
      }
    }
  };

  const evaluateCode = async (xml: string) => {
    const t0 = performance.now();
    beginBuildFeedback('Building…');

    try {
      const imports = await resolveImports(currentDocUrl, xml);
      const volProbeMatch = xml.match(/<probe\s+[^>]*type="volume"[^>]*id="([^"]+)"|<probe\s+[^>]*id="([^"]+)"[^>]*type="volume"/);
      activeVolumeProbeId = volProbeMatch ? (volProbeMatch[1] || volProbeMatch[2] || null) : null;
      const res = await bridge.evalCDML(xml, imports, activeCanaryState);
      if (res.probes) {
        activeProbeIds = Object.keys(res.probes);
      }
      const elapsed = performance.now() - t0;
      endBuildFeedback(res.status === 0, elapsed, res.status === 0 ? 'Built' : 'Error');
      applyPipelineTelemetry(res, 'CDML', elapsed);

      if (res.status === 0) {
        if (statusIndicator) statusIndicator.className = 'status-dot status-ok';
        let noticeSuffix = '';
        if (res.diagnostic && res.diagnostic.includes('Notice')) {
          try {
            const parsedNotice = JSON.parse(res.diagnostic);
            if (parsedNotice.message) {
              noticeSuffix = ` · ${parsedNotice.message}`;
              console.info(`[OpenCAD Diagnostic] ${parsedNotice.message}`);
            }
          } catch {}
        }
        if (statusMessage) statusMessage.textContent = `Ready (CDML Valid)${noticeSuffix}`;
        if (btnToggleDiag) btnToggleDiag.style.display = 'none';
        if (diagnosticDrawer) diagnosticDrawer.style.display = 'none';

        if (res.mesh) {
          viewer.meshManager.updateFromCdmlMesh(res.mesh);
          viewer.fitCameraToMesh(false);
          if (activeCanaryState && activeMemoryMode === 'SAB') {
            viewer.setFieldScalarOverlay(true);
          } else {
            viewer.setFieldScalarOverlay(false);
          }
          updateTelemetry(res.probes);
          if (statTriangles) statTriangles.textContent = String(res.mesh.triangleCount);
          if (statVertices) statVertices.textContent = String(res.mesh.vertexCount);
          if (sectionInspector) {
            void bridge.getCDMLSectionViews().then((views) => {
              sectionInspector?.setSectionPresets(views);
              sectionInspector?.refreshForUpdatedModel();
            });
          }
        }

        // Update LilController controls (Excluding private variables!)
        if (lilController) {
          const paramsMap: Record<string, any> = {};
          for (const v of res.vars) {
            if (v.isPublic === false || v.id.startsWith('_')) continue;
            paramsMap[v.id] = {
              value: v.value,
              min: v.min ?? 0,
              max: v.max ?? (v.value === 0 ? 100 : Math.abs(v.value) * 2),
              unit: v.unit,
              isPublic: true,
            };
          }
          const baseExports = res.exports.length > 0 ? res.exports : ['step', 'stl'];
          const exportsToSet = exportsFilter ? exportsFilter : baseExports;
          const probesToSet = probesFilter ? probesFilter : Object.keys(res.probes);

          lilController.setConfig({
            onlyVars: isOnlyVarsStudio,
            vars: varsFilter,
            probes: isOnlyVarsStudio ? undefined : probesToSet,
            exports: isOnlyVarsStudio ? undefined : exportsToSet,
            params: paramsMap,
            probeValues: res.probes,
            constraintsSummary: isOnlyVarsStudio ? undefined : formatConstraintsSummary(res.telemetry),
          });
          if (!isGuiOpen) {
            lilController.hide();
          }
          if (btnToggleGui) {
            const hasVars = Object.keys(paramsMap).length > 0;
            if (!disableParamsToggle && !isEmbed) {
              btnToggleGui.style.display = hasVars ? '' : 'none';
            }
          }
        }
      } else {
        renderDiagnosticError(res.status, res.diagnostic);
      }

      return res;
    } catch (err: any) {
      endBuildFeedback(false, performance.now() - t0, 'Error');
      if (statusIndicator) statusIndicator.className = 'status-dot status-err';
      if (statusMessage) statusMessage.textContent = err.message || 'Evaluation error';
      if (btnToggleDiag) btnToggleDiag.style.display = 'inline-block';
      return { status: -1, diagnostic: err.message, mesh: null, vars: [], probes: {}, exports: [] };
    }
  };

  window.__evaluateCdml = evaluateCode;
  window.__exportStep = () => bridge.exportCDMLStep();
  window.__exportStl = () => bridge.exportCDMLStl();
  (window as any).__clearCdml = () => bridge.clearModel();
  (window as any).__reconfigureKernel = async (kernelCfg: Record<string, any>) => {
    const res = await bridge.reconfigureKernel(kernelCfg);
    if (res.status === 0 && res.mesh) {
      viewer.meshManager.updateFromCdmlMesh(res.mesh);
      updateTelemetry(res.probes);
      if (statTriangles) statTriangles.textContent = String(res.mesh.triangleCount);
      if (statVertices) statVertices.textContent = String(res.mesh.vertexCount);
    }
    return res;
  };

  // Diagnostics Drawer Toggle and Handlers
  if (btnToggleDiag && diagnosticDrawer) {
    btnToggleDiag.addEventListener('click', () => {
      const isHidden = diagnosticDrawer.style.display === 'none';
      diagnosticDrawer.style.display = isHidden ? 'block' : 'none';
      btnToggleDiag.textContent = isHidden ? 'Details ▴' : 'Details ▾';
    });
  }

  if (statusMessage && diagnosticDrawer && btnToggleDiag) {
    statusMessage.style.cursor = 'pointer';
    statusMessage.addEventListener('click', () => {
      if (btnToggleDiag.style.display !== 'none') {
        const isHidden = diagnosticDrawer.style.display === 'none';
        diagnosticDrawer.style.display = isHidden ? 'block' : 'none';
        btnToggleDiag.textContent = isHidden ? 'Details ▴' : 'Details ▾';
      }
    });
  }

  if (btnCloseDiag && diagnosticDrawer && btnToggleDiag) {
    btnCloseDiag.addEventListener('click', () => {
      diagnosticDrawer.style.display = 'none';
      btnToggleDiag.textContent = 'Details ▾';
    });
  }

  if (btnCopyDiag) {
    btnCopyDiag.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(lastDiagnosticPayload);
        const originalText = btnCopyDiag.textContent;
        btnCopyDiag.textContent = 'Copied!';
        setTimeout(() => {
          btnCopyDiag.textContent = originalText;
        }, 1500);
      } catch (err) {
        console.warn('Clipboard write failed:', err);
      }
    });
  }

  captureModal = new CaptureModal({
    viewer,
    bridge,
    onDownload: (content, filename, mime) => downloadFile(content, filename, mime),
    getSectionPlane: () =>
      sectionInspector?.getActivePlane() ?? {
        origin: [0, 0, 0] as [number, number, number],
        normal: [0, 0, 1] as [number, number, number],
        hatchSpacing: 2.0,
        hatchAngle: 45,
        background: true,
      },
    onAfterExport: async () => {
      const ec = await bridge.getEvalCount();
      updateRuntimeTelemetry({
        stage: 'EXPORTS',
        memoryMode: ec.memoryMode,
        evalCount: ec.evalCount,
      });
    },
  });

  const closeFloatingMenus = () => {
    if (viewPopover) viewPopover.style.display = 'none';
    if (btnViewMenu) {
      btnViewMenu.classList.remove('active');
      btnViewMenu.setAttribute('aria-expanded', 'false');
    }
    if (viewportDock) viewportDock.classList.remove('mobile-open');
    if (btnMobileTools) {
      btnMobileTools.classList.remove('active');
      btnMobileTools.setAttribute('aria-expanded', 'false');
    }
  };

  // Unified Export Modal (Raster PNG · Vector SVG/DXF · 3D STEP/STL · Sliced)
  if (btnScreenshot) {
    btnScreenshot.addEventListener('click', () => {
      const sliceActive = Boolean(sectionInspector?.isSliceEnabled());
      closeFloatingMenus();
      captureModal?.open(sliceActive);
    });
  }

  // Fit Camera
  if (btnCameraFit) {
    btnCameraFit.addEventListener('click', () => {
      viewer.fitCameraToMesh(true);
      closeFloatingMenus();
    });
  }

  // Mobile Top-Left Tools Popover List (Compact floating list, NOT full-screen)
  if (btnMobileTools && viewportDock) {
    btnMobileTools.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !viewportDock.classList.contains('mobile-open');
      if (!willOpen) {
        closeFloatingMenus();
      } else {
        viewportDock.classList.add('mobile-open');
        btnMobileTools.classList.add('active');
        btnMobileTools.setAttribute('aria-expanded', 'true');
      }
    });
  }

  // View Display Popover (Normal / Shaded / Wireframe + Section Slice)
  if (btnViewMenu && viewPopover) {
    btnViewMenu.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = viewPopover.style.display === 'none';
      viewPopover.style.display = willOpen ? 'flex' : 'none';
      btnViewMenu.classList.toggle('active', willOpen);
      btnViewMenu.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });

    viewPopover.addEventListener('click', (e) => e.stopPropagation());

    viewPopover.querySelectorAll('[data-shading]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-shading') as 'normal' | 'shaded' | 'wireframe';
        if (!mode) return;
        viewer.meshManager.setShadingMode(mode);
        viewPopover.querySelectorAll('[data-shading]').forEach((b) => {
          b.classList.toggle('active', b.getAttribute('data-shading') === mode);
        });
      });
    });

    if (inputAssemblyExplode) {
      let explodeInFlight = false;
      let pendingExplode: number | null = null;
      const runExplode = async (pct: number) => {
        if (viewExplodeVal) viewExplodeVal.textContent = `${Math.round(pct)}%`;
        if (explodeInFlight) {
          pendingExplode = pct;
          return;
        }
        explodeInFlight = true;
        try {
          const res = await bridge.setAssemblyExplode(pct / 100);
          if (res.status === 0 && res.mesh) {
            viewer.meshManager.updateFromCdmlMesh(res.mesh);
          }
        } finally {
          explodeInFlight = false;
          if (pendingExplode !== null) {
            const next = pendingExplode;
            pendingExplode = null;
            void runExplode(next);
          }
        }
      };
      inputAssemblyExplode.addEventListener('input', () => {
        void runExplode(parseFloat(inputAssemblyExplode.value) || 0);
      });
    }
  }

  document.addEventListener('click', (e) => {
    const target = e.target as Node | null;
    if (viewPopover && viewPopover.style.display !== 'none') {
      if (!viewPopover.contains(target) && target !== btnViewMenu && !btnViewMenu?.contains(target)) {
        viewPopover.style.display = 'none';
        btnViewMenu?.classList.remove('active');
        btnViewMenu?.setAttribute('aria-expanded', 'false');
      }
    }
    if (viewportDock && viewportDock.classList.contains('mobile-open')) {
      if (
        !viewportDock.contains(target) &&
        target !== btnMobileTools &&
        !btnMobileTools?.contains(target) &&
        (!viewPopover || !viewPopover.contains(target))
      ) {
        viewportDock.classList.remove('mobile-open');
        btnMobileTools?.classList.remove('active');
        btnMobileTools?.setAttribute('aria-expanded', 'false');
      }
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeFloatingMenus();
  });

  if (viewportContainer) {
    sectionInspector = new SectionInspector({
      container: viewportContainer,
      viewer,
      onSliceStateChange: (sliceEnabled, controlsOpen) => {
        if (chkViewSection) chkViewSection.checked = sliceEnabled;
        btnViewMenu?.classList.toggle('has-slice', sliceEnabled);
        if (btnAdjustSection) {
          btnAdjustSection.style.display = sliceEnabled && !controlsOpen ? 'inline-block' : 'none';
        }
      },
    });

    if (!isEmbed) {
      surfaceProbe = new SurfaceProbePanel(viewportContainer, (snippet) => {
        if (editorView) {
          const pos = editorView.state.selection.main.head;
          const insertText = snippet;
          isInternalSync = true;
          editorView.dispatch({
            changes: { from: pos, to: pos, insert: insertText },
            selection: { anchor: pos + insertText.length },
          });
          isInternalSync = false;
          if (cdmlEditor) {
            isInternalSync = true;
            cdmlEditor.value = editorView.state.doc.toString();
            isInternalSync = false;
          }
        } else if (cdmlEditor) {
          cdmlEditor.value += `\n<!-- ${snippet} -->`;
        }
      });
    }

    // Differential Surface & Topology Probe (strictly on click, never mousemove)
    (viewer as any).onSelectionChange = async (selection: any) => {
      if (isEmbed || !surfaceProbe) return;
      if (!selection || selection.type === 'none') {
        surfaceProbe.hide();
        return;
      }
      if (selection.type === 'face' && typeof selection.faceIndex === 'number') {
        const tri = await bridge.probeTriangle(selection.faceIndex);
        if (tri) {
          surfaceProbe.show({ kind: 'face', ...tri });
          return;
        }
      }
      const hex = selection.topoId ? BigInt(selection.topoId).toString(16).padStart(48, '0') : '0'.repeat(48);
      const w0 = `0x${hex.slice(0, 16)}`;
      surfaceProbe.show({
        kind: selection.type === 'edge' ? 'edge' : 'face',
        point: selection.point || [0, 0, 0],
        normal: selection.normal || [0, 0, 1],
        k_min: 0,
        k_max: 0,
        k_gauss: 0,
        k_mean: 0,
        word0: w0,
        word1: `0x${hex.slice(16, 32)}`,
        word2: `0x${hex.slice(32, 48)}`,
        hex192: hex,
        from_id: `from_id('${w0}')`,
      });
    };
  }

  if (chkViewSection) {
    chkViewSection.addEventListener('change', () => {
      if (!sectionInspector) return;
      sectionInspector.setSliceEnabled(chkViewSection.checked);
    });
  }

  if (btnAdjustSection) {
    btnAdjustSection.addEventListener('click', () => {
      sectionInspector?.setControlsOpen(true);
      closeFloatingMenus();
    });
  }

  if (btnToggleGui && !disableParamsToggle) {
    btnToggleGui.addEventListener('click', () => {
      if (lilController) {
        isGuiOpen = !isGuiOpen;
        if (isGuiOpen) {
          lilController.show();
          lilController.expand();
          btnToggleGui.classList.add('active');
          btnToggleGui.setAttribute('aria-expanded', 'true');
        } else {
          lilController.hide();
          btnToggleGui.classList.remove('active');
          btnToggleGui.setAttribute('aria-expanded', 'false');
        }
      }
    });
  }

  // Dark / Light Studio Theme Toggle (Persisted in localStorage, overridden by ?theme=light|dark or ?figure=true)
  const THEME_STORAGE_KEY = 'opencad_theme';
  const themeParam = urlParams.get('theme')?.toLowerCase();
  let currentTheme: 'light' | 'dark' = 'light';
  if (isFigure) {
    currentTheme = 'light';
  } else if (themeParam === 'dark' || themeParam === 'light') {
    currentTheme = themeParam;
  } else {
    try {
      const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
      if (savedTheme === 'dark' || savedTheme === 'light') {
        currentTheme = savedTheme;
      }
    } catch {}
  }

  const applyTheme = (theme: 'light' | 'dark', persist = false) => {
    currentTheme = theme;
    // Pure CSS custom property theming — transparent WebGL canvas inherits parent background
    document.documentElement.setAttribute('data-theme', theme);
    if (btnToggleTheme) {
      const isDark = theme === 'dark';
      btnToggleTheme.classList.toggle('active', isDark);
      btnToggleTheme.setAttribute('aria-pressed', isDark ? 'true' : 'false');
      btnToggleTheme.title = isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme';
      const moonIcon = btnToggleTheme.querySelector('.theme-icon-moon') as HTMLElement | null;
      const sunIcon = btnToggleTheme.querySelector('.theme-icon-sun') as HTMLElement | null;
      if (moonIcon) moonIcon.style.display = isDark ? 'none' : 'block';
      if (sunIcon) sunIcon.style.display = isDark ? 'block' : 'none';
    }
    if (persist) {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, theme);
      } catch {}
    }
  };

  applyTheme(currentTheme, false);

  if (btnToggleTheme) {
    btnToggleTheme.addEventListener('click', () => {
      applyTheme(currentTheme === 'dark' ? 'light' : 'dark', true);
    });
  }

  // Splitter Dragging
  if (paneSplitter && codePane) {
    let isDragging = false;

    paneSplitter.addEventListener('mousedown', (e) => {
      isDragging = true;
      paneSplitter.classList.add('dragging');
      document.body.style.cursor = window.innerWidth >= 768 ? 'col-resize' : 'row-resize';
      e.preventDefault();
    });

    window.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      if (window.innerWidth >= 768) {
        // Desktop horizontal row
        const newWidth = Math.max(220, Math.min(window.innerWidth - 200, e.clientX));
        codePane.style.width = `${newWidth}px`;
      } else {
        // Mobile vertical column
        const newHeight = Math.max(120, Math.min(window.innerHeight - 150, window.innerHeight - e.clientY));
        codePane.style.height = `${newHeight}px`;
      }
      viewer.handleResize();
    });

    window.addEventListener('mouseup', () => {
      if (isDragging) {
        isDragging = false;
        paneSplitter.classList.remove('dragging');
        document.body.style.cursor = '';
        viewer.handleResize();
      }
    });
  }

  // Code Pane Toggle (Closed by default for 100% model focus; opens left split on desktop, full-screen on mobile)
  let lastCommittedCode = '';

  const setEditorContent = (code: string) => {
    isInternalSync = true;
    if (cdmlEditor) cdmlEditor.value = code;
    if (editorView && editorView.state.doc.toString() !== code) {
      editorView.dispatch({
        changes: { from: 0, to: editorView.state.doc.length, insert: code },
      });
    }
    isInternalSync = false;
  };

  const setCodeDirty = (dirty: boolean) => {
    if (btnRunCode) btnRunCode.classList.toggle('is-dirty', dirty);
    if (dirty && statusMessage) {
      statusMessage.textContent = 'Modified · Click Run';
    }
  };

  const setCodePaneCollapsed = (collapsed: boolean) => {
    if (!codePane) return;
    if (collapsed) {
      codePane.classList.add('collapsed');
      if (paneSplitter) paneSplitter.classList.add('collapsed');
      if (btnExpand) {
        btnExpand.classList.remove('active');
        btnExpand.title = 'Code Editor (CDML)';
      }
    } else {
      closeFloatingMenus();
      codePane.classList.remove('collapsed');
      if (paneSplitter) paneSplitter.classList.remove('collapsed');
      if (btnExpand) {
        btnExpand.classList.add('active');
        btnExpand.title = 'Hide Code Editor';
      }
    }
    viewer.handleResize();
  };

  if (btnExpand && codePane && !disableCodeToggle) {
    btnExpand.addEventListener('click', () => {
      const isCurrentlyCollapsed = codePane.classList.contains('collapsed');
      setCodePaneCollapsed(!isCurrentlyCollapsed);
    });
  }

  // Open Code Pane initially ONLY if explicitly requested via ?code=true or ?editor=true
  if (!disableCodeToggle && codeToggleFlag === true) {
    setCodePaneCollapsed(false);
  } else {
    setCodePaneCollapsed(true);
  }

  // Determine Initial Code (URL > localStorage > DEFAULT_TORUS_CDML)
  let initialCode = DEFAULT_TORUS_CDML;
  let hasExplicitUrl = Boolean(cdmlParam);

  if (!hasExplicitUrl) {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && saved.trim().length > 0) {
        initialCode = saved;
      }
    } catch {}
  }

  // Synchronize CodeMirror & #cdml-editor
  let isInternalSync = false;
  let debounceTimer: any = null;

  const runCurrentCode = async (closeMobileOnSuccess = false) => {
    const code = editorView ? editorView.state.doc.toString() : cdmlEditor?.value ?? '';
    const trimmed = code.trim();
    if (trimmed.length === 0) {
      if (statusMessage) statusMessage.textContent = 'Ready (Enter CDML)';
      if (statusIndicator) statusIndicator.className = 'status-dot';
      return;
    }
    const res = await evaluateCode(code);
    if (res && res.status === 0) {
      lastCommittedCode = code;
      setCodeDirty(false);
      try {
        localStorage.setItem(STORAGE_KEY, code);
      } catch {}
      if (closeMobileOnSuccess && window.innerWidth < 768) {
        setCodePaneCollapsed(true);
      }
    }
  };

  const handleCodeChange = (newCode: string) => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      const trimmed = newCode.trim();
      if (trimmed.length > 0) {
        void runCurrentCode(false);
      } else {
        if (statusMessage) statusMessage.textContent = 'Ready (Enter CDML)';
        if (statusIndicator) statusIndicator.className = 'status-dot';
      }
    }, 180);
  };

  // Monograph & Executable Document Surface Theme for CodeMirror 6 matching OpenCAD Design System
  const openCadLightTheme = EditorView.theme({
    '&': {
      backgroundColor: 'var(--surface, #F7F7F8)',
      color: 'var(--ink, #18181B)',
      fontFamily: "'IBM Plex Mono', 'JetBrains Mono', ui-monospace, monospace",
    },
    '.cm-content': {
      caretColor: 'var(--accent, #0C71E4)',
    },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: 'var(--accent, #0C71E4)',
    },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: 'rgba(12, 113, 228, 0.16)',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(12, 113, 228, 0.06)',
    },
    '.cm-gutters': {
      backgroundColor: 'transparent',
      color: 'var(--ink-3, #71717A)',
      borderRight: 'none',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'transparent',
      color: 'var(--accent, #0C71E4)',
    },
  });

  const openCadLightHighlight = HighlightStyle.define([
    { tag: tags.tagName, color: 'var(--ink, #18181B)', fontWeight: '600' },
    { tag: tags.angleBracket, color: 'var(--ink-3, #71717A)' },
    { tag: tags.attributeName, color: 'var(--ink-2, #52525B)', fontWeight: '400' },
    { tag: tags.attributeValue, color: 'var(--accent, #0C71E4)' },
    { tag: tags.string, color: 'var(--accent, #0C71E4)' },
    { tag: tags.number, color: 'var(--accent, #0C71E4)', fontWeight: '500' },
    { tag: tags.comment, color: 'var(--ink-3, #71717A)', fontStyle: 'italic' },
    { tag: tags.processingInstruction, color: 'var(--ink-3, #71717A)' },
  ]);

  // Mount CodeMirror 6 in #codemirror-mount (horizontal scroll enabled, no line wrapping)
  let editorView: EditorView | null = null;

  const runAutoFix = async (view: EditorView | null) => {
    const current = view ? view.state.doc.toString() : cdmlEditor?.value ?? '';
    let fixed = current;
    let label = 'Auto-fixed CDML';
    try {
      const kRes = await bridge.autofix(current);
      if (kRes.changed && kRes.fixed) {
        fixed = kRes.fixed;
      } else {
        const local = autoFixCdml(current);
        fixed = local.fixed;
        label = local.fixCount > 0 ? `Auto-fixed ${local.fixCount} issue${local.fixCount === 1 ? '' : 's'}` : 'Formatted CDML';
      }
    } catch {
      const local = autoFixCdml(current);
      fixed = local.fixed;
      label = local.fixCount > 0 ? `Auto-fixed ${local.fixCount} issue${local.fixCount === 1 ? '' : 's'}` : 'Formatted CDML';
    }
    if (fixed !== current) {
      if (view) {
        const cursor = Math.min(view.state.selection.main.head, fixed.length);
        isInternalSync = true;
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: fixed },
          selection: { anchor: cursor },
        });
        isInternalSync = false;
      }
      if (cdmlEditor) {
        isInternalSync = true;
        cdmlEditor.value = fixed;
        isInternalSync = false;
      }
      if (statusMessage) statusMessage.textContent = label;
      handleCodeChange(fixed);
    } else if (statusMessage) {
      statusMessage.textContent = 'CDML is clean';
    }
  };

  if (codemirrorMount) {
    editorView = new EditorView({
      doc: initialCode,
      extensions: [
        basicSetup,
        xml(),
        openCadLightTheme,
        syntaxHighlighting(openCadLightHighlight),
        ...createCdmlEditorExtensions((view) => runAutoFix(view)),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !isInternalSync) {
            const docStr = update.state.doc.toString();
            if (cdmlEditor && cdmlEditor.value !== docStr) {
              isInternalSync = true;
              cdmlEditor.value = docStr;
              isInternalSync = false;
            }
            setCodeDirty(docStr !== lastCommittedCode);
          }
        }),
      ],
      parent: codemirrorMount,
    });
    window.__cadEditorView = editorView;
    codemirrorMount.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        void runCurrentCode(true);
      }
    });
  }

  // Run & Cancel buttons (explicit Code + Run / Cancel workflow)
  if (btnRunCode) {
    btnRunCode.addEventListener('click', () => {
      void runCurrentCode(true);
    });
  }

  if (btnCancelCode) {
    btnCancelCode.addEventListener('click', () => {
      if (lastCommittedCode) {
        setEditorContent(lastCommittedCode);
      }
      setCodeDirty(false);
      if (statusMessage) statusMessage.textContent = 'Ready';
      if (statusIndicator) statusIndicator.className = 'status-dot status-ok';
      setCodePaneCollapsed(true);
    });
  }

  // Auto-Fix & Format Button (also bound to Ctrl/Cmd+Shift+F inside CodeMirror)
  if (btnFix) {
    btnFix.addEventListener('click', () => {
      runAutoFix(editorView);
    });
  }

  if (cdmlEditor) {
    cdmlEditor.value = initialCode;
    cdmlEditor.addEventListener('input', () => {
      if (isInternalSync) return;
      const code = cdmlEditor.value;
      if (editorView && editorView.state.doc.toString() !== code) {
        isInternalSync = true;
        editorView.dispatch({
          changes: { from: 0, to: editorView.state.doc.length, insert: code },
        });
        isInternalSync = false;
      }
      handleCodeChange(code);
    });
  }

  // Reset Button: Restores Default Twisted Torus Ring
  if (btnReset) {
    btnReset.addEventListener('click', () => {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {}
      setEditorContent(DEFAULT_TORUS_CDML);
      void runCurrentCode(false);
    });
  }

  // Wait for worker SDK initialization only right before first model evaluation
  await sdkInitPromise;

  // Initial Load from URL if provided, otherwise evaluate initialCode
  if (hasExplicitUrl && cdmlParam) {
    const trimmedParam = cdmlParam.trim();
    if (trimmedParam.startsWith('<')) {
      setEditorContent(trimmedParam);
      lastCommittedCode = trimmedParam;
      await evaluateCode(trimmedParam);
    } else {
      const targetUrl = getAssetUrl(cdmlParam);
      try {
        const resp = await fetch(targetUrl);
        if (resp.ok) {
          const text = await resp.text();
          setEditorContent(text);
          lastCommittedCode = text;
          currentDocUrl = new URL(targetUrl, window.location.href).toString();
          await evaluateCode(text);
        } else {
          console.warn('Initial CDML fetch returned status:', resp.status);
          lastCommittedCode = initialCode;
          await evaluateCode(initialCode);
        }
      } catch (err) {
        console.warn('Network error fetching initial CDML:', err);
        lastCommittedCode = initialCode;
        await evaluateCode(initialCode);
      }
    }
  } else {
    lastCommittedCode = initialCode;
    await evaluateCode(initialCode);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => initApp());
} else {
  initApp();
}
