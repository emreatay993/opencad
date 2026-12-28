/**
 * @file build_dist_publish.js
 * Assembles and packages the zero-account GitHub distribution bundle (dist-publish/).
 * Stages:
 * 1. CDN ESM Bundle (opencad.mjs, opencad.d.ts, cad_core.wasm)
 * 2. Web Component Bundle (opencad-element.mjs)
 * 3. Pure-WASM Python distribution package (dist-publish/python/)
 * 4. Pure-WASM Rust distribution crate (dist-publish/rust/)
 * 5. Single-File Offline Portable HTML (dist-publish/opencad-portable.html)
 * 6. Root package.json for `npm install github:hassaanmaqsood/opencad#dist`
 */

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distPublishDir = path.resolve(rootDir, 'dist-publish');
const rootEsbuild = path.resolve(rootDir, 'node_modules/.bin/esbuild');
const webAppEsbuild = path.resolve(rootDir, 'web-app/node_modules/.bin/esbuild');
const esbuildBin = fs.existsSync(rootEsbuild) ? rootEsbuild : webAppEsbuild;

console.log('[dist-publish] Starting OpenCAD GitHub-only distribution assembly...');

// 1. Clean & recreate staging directory
if (fs.existsSync(distPublishDir)) {
  fs.rmSync(distPublishDir, { recursive: true, force: true });
}
fs.mkdirSync(distPublishDir, { recursive: true });

// 2. Ensure core-sdk is compiled
console.log('[dist-publish] Compiling packages/core-sdk...');
execSync('npm --prefix packages/core-sdk run build', { cwd: rootDir, stdio: 'inherit' });

// 3. Bundle opencad.mjs (ESM CDN bundle)
console.log('[dist-publish] Bundling opencad.mjs...');
execSync(
  `"${esbuildBin}" packages/core-sdk/src/index.ts --bundle --format=esm --target=es2022 --outfile=dist-publish/opencad.mjs --minify`,
  { cwd: rootDir, stdio: 'inherit' }
);

// 4. Bundle opencad-element.mjs (<opencad-viewer> Web Component)
console.log('[dist-publish] Bundling opencad-element.mjs...');
execSync(
  `"${esbuildBin}" packages/core-sdk/src/element.ts --bundle --format=esm --target=es2022 --outfile=dist-publish/opencad-element.mjs --minify`,
  { cwd: rootDir, stdio: 'inherit' }
);

// 4b. Bundle opencad-mcp.mjs (Zero-dependency stdio MCP server for npx opencad-mcp)
console.log('[dist-publish] Bundling opencad-mcp.mjs...');
execSync(
  `"${esbuildBin}" packages/core-sdk/src/mcp.ts --bundle --platform=node --format=esm --target=es2022 --outfile=dist-publish/opencad-mcp.mjs --minify`,
  { cwd: rootDir, stdio: 'inherit' }
);
fs.chmodSync(path.resolve(distPublishDir, 'opencad-mcp.mjs'), 0o755);

// 5. Generate consolidated opencad.d.ts
console.log('[dist-publish] Generating opencad.d.ts...');
const dtsTypes = fs.readFileSync(path.resolve(rootDir, 'packages/core-sdk/dist/types.d.ts'), 'utf8');
const dtsLoader = fs.readFileSync(path.resolve(rootDir, 'packages/core-sdk/dist/loader.d.ts'), 'utf8');
const dtsSession = fs.readFileSync(path.resolve(rootDir, 'packages/core-sdk/dist/session.d.ts'), 'utf8');
const dtsKernel = fs.readFileSync(path.resolve(rootDir, 'packages/core-sdk/dist/kernel.d.ts'), 'utf8');
const dtsFluent = fs.readFileSync(path.resolve(rootDir, 'packages/core-sdk/dist/fluent.d.ts'), 'utf8');
const dtsElement = fs.readFileSync(path.resolve(rootDir, 'packages/core-sdk/dist/element.d.ts'), 'utf8');

const combinedDts = `// OpenCAD TypeScript Definitions Bundle
${dtsTypes.replace(/import\s+.*?;/g, '').replace(/export\s+\*.*?;/g, '')}
${dtsLoader.replace(/import\s+.*?;/g, '').replace(/export\s+\*.*?;/g, '')}
${dtsSession.replace(/import\s+.*?;/g, '').replace(/export\s+\*.*?;/g, '')}
${dtsKernel.replace(/import\s+.*?;/g, '').replace(/export\s+\*.*?;/g, '')}
${dtsFluent.replace(/import\s+.*?;/g, '').replace(/export\s+\*.*?;/g, '')}
${dtsElement.replace(/import\s+.*?;/g, '').replace(/export\s+\*.*?;/g, '')}
`;
fs.writeFileSync(path.resolve(distPublishDir, 'opencad.d.ts'), combinedDts, 'utf8');

// 6. Copy stripped cad_core.wasm / cad_kernel.wasm / cad_kernel_single.wasm (with optional wasm-opt -Oz)
console.log('[dist-publish] Copying WASM binaries (checking for optional wasm-opt -Oz)...');
const wasmSrc = path.resolve(rootDir, 'web-app/public/cad_kernel.wasm');
const wasmSingleSrc = path.resolve(rootDir, 'web-app/public/cad_kernel_single.wasm');
if (!fs.existsSync(wasmSrc)) {
  throw new Error(`cad_kernel.wasm not found at ${wasmSrc}`);
}

let hasWasmOpt = false;
try {
  execSync('wasm-opt --version', { stdio: 'ignore' });
  hasWasmOpt = true;
} catch {
  hasWasmOpt = false;
}

function stageWasmBinary(srcPath, destPath, isShared) {
  if (hasWasmOpt) {
    const flags = isShared
      ? '-Oz --enable-simd --enable-bulk-memory --enable-threads --enable-sign-ext --enable-nontrapping-float-to-int'
      : '-Oz --enable-simd --enable-bulk-memory --enable-sign-ext --enable-nontrapping-float-to-int';
    try {
      execSync(`wasm-opt ${flags} "${srcPath}" -o "${destPath}"`, { stdio: 'inherit' });
      const raw = fs.readFileSync(destPath);
      const mod = new WebAssembly.Module(raw);
      const memImports = WebAssembly.Module.imports(mod).filter((i) => i.kind === 'memory');
      if (isShared && memImports.length === 0) {
        throw new Error('Shared WASM binary lost imported memory section after wasm-opt');
      }
      return;
    } catch (err) {
      console.warn(`[dist-publish] wasm-opt failed on ${path.basename(srcPath)}, falling back to raw binary:`, err.message);
    }
  }
  fs.copyFileSync(srcPath, destPath);
}

stageWasmBinary(wasmSrc, path.resolve(distPublishDir, 'cad_kernel.wasm'), true);
fs.copyFileSync(path.resolve(distPublishDir, 'cad_kernel.wasm'), path.resolve(distPublishDir, 'cad_core.wasm'));
if (fs.existsSync(wasmSingleSrc)) {
  stageWasmBinary(wasmSingleSrc, path.resolve(distPublishDir, 'cad_kernel_single.wasm'), false);
}

// 7. Write root package.json for `npm install github:...`
console.log('[dist-publish] Writing package.json...');
const pkgJson = {
  name: "opencad",
  version: "0.1.0",
  description: "Zero-account GitHub-distributed OpenCAD WebAssembly Core & Web Component",
  type: "module",
  main: "./opencad.mjs",
  module: "./opencad.mjs",
  types: "./opencad.d.ts",
  bin: {
    "opencad-mcp": "./opencad-mcp.mjs"
  },
  exports: {
    ".": {
      "import": "./opencad.mjs",
      "types": "./opencad.d.ts"
    },
    "./element": {
      "import": "./opencad-element.mjs"
    },
    "./mcp": {
      "import": "./opencad-mcp.mjs"
    }
  },
  files: [
    "opencad.mjs",
    "opencad.d.ts",
    "opencad-element.mjs",
    "opencad-mcp.mjs",
    "cad_core.wasm",
    "cad_kernel.wasm",
    "cad_kernel_single.wasm",
    "README.md",
    "skill.md",
    "examples",
    "python",
    "rust"
  ],
  keywords: ["cad", "b-rep", "wasm", "parametric", "web-component"],
  author: "OpenCAD Contributors",
  license: "Apache-2.0"
};
fs.writeFileSync(path.resolve(distPublishDir, 'package.json'), JSON.stringify(pkgJson, null, 2), 'utf8');

// 8. Write dist-publish README.md
console.log('[dist-publish] Writing README.md...');
const distReadme = `# OpenCAD Distribution Branch (\`dist\`)

This branch contains zero-account, production-ready distribution artifacts for OpenCAD.

## 1. Web Component (Zero-Code HTML Embedding)
\`\`\`html
<script type="module" src="https://cdn.jsdelivr.net/gh/hassaanmaqsood/opencad@dist/opencad-element.mjs"></script>
<opencad-viewer template="cnc-bracket" sliders="true" height="500px"></opencad-viewer>
\`\`\`

## 2. ESM CDN Import
\`\`\`javascript
import { OpenCadCore } from 'https://cdn.jsdelivr.net/gh/hassaanmaqsood/opencad@dist/opencad.mjs';
const cad = await OpenCadCore.create();
const box = cad.createBox(50, 30, 10);
\`\`\`

## 3. Node.js / Bun Git Install
\`\`\`bash
npm install github:hassaanmaqsood/opencad#dist
\`\`\`

## 4. Python Git Install
\`\`\`bash
pip install "git+https://github.com/hassaanmaqsood/opencad.git@dist#subdirectory=python"
\`\`\`

## 5. Rust Git Dependency
\`\`\`bash
cargo add opencad --git https://github.com/hassaanmaqsood/opencad --branch dist
\`\`\`
`;
fs.writeFileSync(path.resolve(distPublishDir, 'README.md'), distReadme, 'utf8');

// Shared filter to keep build artifacts, caches, and VCS junk out of dist-publish/
const EXCLUDED_NAMES = new Set([
  'target',
  'node_modules',
  '__pycache__',
  '.pytest_cache',
  '.mypy_cache',
  '.venv',
  '.pio',
  'build',
  'dist',
  '.git',
  '.DS_Store',
  'Cargo.lock',
]);
function copyFilter(src) {
  const base = path.basename(src);
  if (EXCLUDED_NAMES.has(base)) return false;
  if (base.endsWith('.pyc') || base.endsWith('.pyo') || base.endsWith('.egg-info')) return false;
  return true;
}

// 9. Stage Python distribution
console.log('[dist-publish] Staging Python wrapper in dist-publish/python/...');
const pythonSrc = path.resolve(rootDir, 'bindings/python');
const pythonDest = path.resolve(distPublishDir, 'python');
fs.cpSync(pythonSrc, pythonDest, { recursive: true, filter: copyFilter });
fs.copyFileSync(wasmSrc, path.resolve(pythonDest, 'opencad/cad_core.wasm'));
const kernelWasmSrc = path.resolve(rootDir, 'web-app/public/cad_kernel.wasm');
if (fs.existsSync(kernelWasmSrc)) {
  fs.copyFileSync(kernelWasmSrc, path.resolve(pythonDest, 'opencad/cad_kernel.wasm'));
}

// 10. Stage Rust distribution
console.log('[dist-publish] Staging Rust wrapper in dist-publish/rust/...');
const rustSrc = path.resolve(rootDir, 'bindings/rust');
const rustDest = path.resolve(distPublishDir, 'rust');
fs.cpSync(rustSrc, rustDest, { recursive: true, filter: copyFilter });
fs.copyFileSync(wasmSrc, path.resolve(rustDest, 'cad_core.wasm'));

// 10a. Stage Edge SDK distribution
console.log('[dist-publish] Staging Edge SDK in dist-publish/edge-sdk/...');
const edgeSrc = path.resolve(rootDir, 'packages/edge-sdk');
const edgeDest = path.resolve(distPublishDir, 'edge-sdk');
if (fs.existsSync(edgeSrc)) {
  fs.cpSync(edgeSrc, edgeDest, { recursive: true, filter: copyFilter });
}

// 10b. Stage Examples distribution & create opencad-examples.zip
console.log('[dist-publish] Staging examples in dist-publish/examples/...');
const examplesSrc = path.resolve(rootDir, 'examples');
const examplesDest = path.resolve(distPublishDir, 'examples');
fs.cpSync(examplesSrc, examplesDest, { recursive: true, filter: copyFilter });

console.log('[dist-publish] Creating opencad-examples.zip...');
try {
  execSync(`cd "${distPublishDir}" && zip -r opencad-examples.zip examples`, { stdio: 'inherit' });
} catch (e) {
  console.warn('Could not create opencad-examples.zip:', e);
}

// 11. Generate Single-File Offline Portable HTML (opencad-portable.html)
// Embeds cad_kernel_single.wasm (shared=false) so file:// and non-COOP/COEP browsers work with zero LinkError.
console.log('[dist-publish] Generating opencad-portable.html...');
const portableWasmPath = fs.existsSync(path.resolve(distPublishDir, 'cad_kernel_single.wasm'))
  ? path.resolve(distPublishDir, 'cad_kernel_single.wasm')
  : (fs.existsSync(wasmSingleSrc) ? wasmSingleSrc : wasmSrc);
const wasmBuffer = fs.readFileSync(portableWasmPath);
const wasmBase64 = wasmBuffer.toString('base64');

const portableHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>OpenCAD Portable (Offline)</title>
  <style>
    :root {
      --paper: #FFFFFF;
      --surface: #F7F7F8;
      --ink: #18181B;
      --ink-2: #52525B;
      --ink-3: #71717A;
      --line: #E4E4E7;
      --accent: #0C71E4;
      --accent-deep: #0A50A8;
      --mono: 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }
    * { box-sizing: border-box; }
    body, html {
      margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;
      background: var(--paper); color: var(--ink); font-family: var(--mono);
    }
    #canvas-container { width: 100%; height: 100%; position: relative; background: var(--paper); cursor: grab; }
    #canvas-container:active { cursor: grabbing; }
    #viewport-canvas { width: 100%; height: 100%; display: block; }
    .hud {
      position: absolute; top: 18px; left: 18px; z-index: 10;
      padding: 10px 14px; border-radius: 8px;
      background: rgba(247, 247, 248, 0.92); backdrop-filter: blur(10px);
      border: 1px solid var(--line); pointer-events: none;
    }
    .hud h1 { margin: 0; font-size: 13px; font-weight: 700; letter-spacing: -0.01em; color: var(--ink); }
    .hud p { margin: 3px 0 0 0; font-size: 10.5px; color: var(--ink-2); }
    .sliders-panel {
      position: absolute; top: 18px; right: 18px; width: 244px; z-index: 10;
      padding: 14px; border-radius: 8px;
      background: rgba(247, 247, 248, 0.94); backdrop-filter: blur(10px);
      border: 1px solid var(--line);
    }
    .slider-title {
      font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em;
      color: var(--ink); padding-bottom: 8px; margin-bottom: 10px;
      border-bottom: 1px solid var(--line); display: flex; justify-content: space-between; align-items: center;
    }
    .slider-badge { font-size: 9.5px; color: var(--accent); font-weight: 600; }
    .slider-group { margin-bottom: 10px; }
    .slider-label { font-size: 11px; color: var(--ink-2); display: flex; justify-content: space-between; margin-bottom: 4px; }
    .slider-label span:last-child { color: var(--ink); font-variant-numeric: tabular-nums; }
    .slider-input { width: 100%; accent-color: var(--accent); cursor: pointer; }
    .btn-row { display: flex; gap: 6px; margin-top: 10px; }
    .btn-export {
      flex: 1; padding: 8px 10px; border-radius: 6px; font-family: var(--mono);
      font-size: 11px; font-weight: 600; cursor: pointer; border: 1px solid transparent;
    }
    .btn-primary { background: var(--accent); color: #FFFFFF; }
    .btn-primary:hover { background: var(--accent-deep); }
    .btn-secondary { background: var(--paper); color: var(--ink); border-color: var(--line); }
    .btn-secondary:hover { border-color: var(--accent); color: var(--accent-deep); }
    .telemetry {
      position: absolute; bottom: 18px; right: 18px; z-index: 10;
      text-align: right; font-size: 10.5px; color: var(--ink-2);
      font-variant-numeric: tabular-nums; pointer-events: none; line-height: 1.5;
    }
    .instructions {
      position: absolute; bottom: 18px; left: 18px; z-index: 10;
      font-size: 10.5px; color: var(--ink-3); pointer-events: none;
    }
  </style>
</head>
<body>
  <div class="hud">
    <h1>OpenCAD Portable</h1>
    <p>Embedded Zig/WASM kernel · Pure-CPU render · Zero network</p>
  </div>

  <div class="sliders-panel">
    <div class="slider-title">
      <span>Parameters (mm)</span>
      <span class="slider-badge" id="status-badge">BOOTING</span>
    </div>
    <div class="slider-group">
      <div class="slider-label"><span>Width (X)</span><span id="val-width">28</span></div>
      <input type="range" id="slider-width" class="slider-input" min="8" max="60" step="1" value="28">
    </div>
    <div class="slider-group">
      <div class="slider-label"><span>Depth (Y)</span><span id="val-height">20</span></div>
      <input type="range" id="slider-height" class="slider-input" min="8" max="60" step="1" value="20">
    </div>
    <div class="slider-group">
      <div class="slider-label"><span>Height (Z)</span><span id="val-depth">14</span></div>
      <input type="range" id="slider-depth" class="slider-input" min="4" max="40" step="1" value="14">
    </div>
    <div class="btn-row">
      <button class="btn-export btn-primary" id="btn-export-step">STEP</button>
      <button class="btn-export btn-secondary" id="btn-export-stl">STL</button>
      <button class="btn-export btn-secondary" id="btn-export-png">PNG</button>
    </div>
  </div>

  <div class="instructions">Drag canvas to orbit · Release to refresh</div>
  <div class="telemetry" id="telemetry">Loading WASM…</div>

  <div id="canvas-container">
    <canvas id="viewport-canvas"></canvas>
  </div>

  <script>
    const WASM_B64 = "${wasmBase64}";
    const wasmBinary = Uint8Array.from(atob(WASM_B64), c => c.charCodeAt(0));

    let wasmInstance = null;
    let wasmMemory = null;
    let activeSolid = 0n;
    let canvas, ctx;
    let yaw = 0.785;
    let pitch = 0.615;
    let dragging = false;
    let lastX = 0, lastY = 0;
    let lastPngBytes = null;
    let renderPending = false;

    function buildActiveSolid() {
      const api = wasmInstance.exports;
      const w = parseFloat(document.getElementById('slider-width').value);
      const h = parseFloat(document.getElementById('slider-height').value);
      const d = parseFloat(document.getElementById('slider-depth').value);
      const hx = (w * 0.5).toFixed(2);
      const hy = (h * 0.5).toFixed(2);
      const xml = '<?xml version="1.0"?><cdml version="1.0" units="mm"><body>'
        + '<chart id="c"><vars><vec3 id="p0" x="0" y="0" z="0" fixed="true"/><vec3 id="e1" x="1" y="0" z="0" fixed="true"/><vec3 id="e2" x="0" y="1" z="0" fixed="true"/></vars></chart>'
        + '<sketch id="s" chart="c"><vars>'
        + '<point2d id="q0" u="-' + hx + '" v="-' + hy + '" fixed="true"/>'
        + '<point2d id="q1" u="' + hx + '" v="-' + hy + '" fixed="true"/>'
        + '<point2d id="q2" u="' + hx + '" v="' + hy + '" fixed="true"/>'
        + '<point2d id="q3" u="-' + hx + '" v="' + hy + '" fixed="true"/>'
        + '</vars><wire id="wo" closed="true" role="outer">'
        + '<line p0="q0" p1="q1"/><line p0="q1" p1="q2"/><line p0="q2" p1="q3"/><line p0="q3" p1="q0"/>'
        + '</wire></sketch>'
        + '<brep id="b"><sweep id="sw" sketch="s" cap-ends="true"><trajectory><translate x="0" y="0" z-expr="' + d + ' * v"/></trajectory></sweep></brep>'
        + '</body><exports><tessellate target="b" chord-tol="0.05" angle-tol="0.1"/></exports></cdml>';
      const raw = new TextEncoder().encode(xml);
      const ptr = 0x300000;
      new Uint8Array(wasmMemory.buffer, ptr, raw.length).set(raw);
      if (typeof api.cad_kernel_clear === 'function') api.cad_kernel_clear();
      const st = api.cdml_eval_document(ptr, raw.length);
      if (st !== 0) throw new Error('WASM eval error: ' + st);
      activeSolid = BigInt(api.cdml_get_active_solid());
      if (activeSolid !== 0n && api.get_positions_len() === 0) {
        api.solid_tessellate(activeSolid, 0.05, 0.1);
      }
      return { w, h, d };
    }

    async function paintPreview(dims) {
      if (!wasmInstance || activeSolid === 0n || !canvas || !ctx) return;
      const t0 = performance.now();
      const api = wasmInstance.exports;
      const cssW = Math.max(320, Math.min(960, Math.floor(window.innerWidth * 0.8)));
      const cssH = Math.max(240, Math.min(720, Math.floor(window.innerHeight * 0.8)));
      const dx = Math.cos(pitch) * Math.cos(yaw);
      const dy = Math.cos(pitch) * Math.sin(yaw);
      const dz = Math.sin(pitch);
      const rc = api.hlr_render_active_custom_image(dx, dy, dz, 0, 0, 1, cssW, cssH, 2, 0x1F, 0x07);
      if (rc !== 0) return;
      const ptr = api.get_render_ptr();
      const len = api.get_render_len();
      if (!ptr || len <= 0) return;
      lastPngBytes = new Uint8Array(wasmMemory.buffer, ptr, len).slice();
      const blob = new Blob([lastPngBytes], { type: 'image/png' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.floor(window.innerWidth * dpr);
        canvas.height = Math.floor(window.innerHeight * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);
        const scale = Math.min((window.innerWidth * 0.72) / img.width, (window.innerHeight * 0.72) / img.height);
        const dw = img.width * scale;
        const dh = img.height * scale;
        ctx.drawImage(img, (window.innerWidth - dw) * 0.5, (window.innerHeight - dh) * 0.5, dw, dh);
        URL.revokeObjectURL(url);
        const ms = (performance.now() - t0).toFixed(0);
        const tris = Math.floor(api.get_indices_len() / 3);
        const w = dims ? dims.w : document.getElementById('slider-width').value;
        const h = dims ? dims.h : document.getElementById('slider-height').value;
        const d = dims ? dims.d : document.getElementById('slider-depth').value;
        document.getElementById('telemetry').innerHTML = w + ' × ' + h + ' × ' + d + ' mm<br/>' + tris + ' Tri · ' + ms + ' ms CPU PNG';
        document.getElementById('status-badge').textContent = 'READY';
        window.__portableRendered = true;
      };
      img.src = url;
    }

    function scheduleRender(rebuildSolid) {
      if (renderPending) return;
      renderPending = true;
      requestAnimationFrame(() => {
        renderPending = false;
        const dims = rebuildSolid ? buildActiveSolid() : null;
        void paintPreview(dims);
      });
    }

    function triggerDownload(bytes, filename, mime) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([bytes], { type: mime }));
      a.download = filename;
      a.click();
    }

    async function init() {
      const mod = await WebAssembly.compile(wasmBinary);
      wasmMemory = new WebAssembly.Memory({ initial: 128, maximum: 8192 });
      const res = await WebAssembly.instantiate(mod, {
        env: { memory: wasmMemory },
        opencad: { field_alloc: () => 0, field_eval_scalar: () => 0, field_eval_vec3: () => {}, cmd_write: () => {} }
      });
      wasmInstance = res;
      wasmInstance.exports.kernel_init();

      canvas = document.getElementById('viewport-canvas');
      ctx = canvas.getContext('2d');

      const sWidth = document.getElementById('slider-width');
      const sHeight = document.getElementById('slider-height');
      const sDepth = document.getElementById('slider-depth');

      function updateDims() {
        document.getElementById('val-width').textContent = sWidth.value;
        document.getElementById('val-height').textContent = sHeight.value;
        document.getElementById('val-depth').textContent = sDepth.value;
        scheduleRender(true);
      }
      sWidth.addEventListener('input', updateDims);
      sHeight.addEventListener('input', updateDims);
      sDepth.addEventListener('input', updateDims);

      canvas.addEventListener('pointerdown', (e) => {
        dragging = true;
        lastX = e.clientX;
        lastY = e.clientY;
        canvas.setPointerCapture(e.pointerId);
      });
      canvas.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        yaw -= (e.clientX - lastX) * 0.01;
        pitch = Math.max(-1.4, Math.min(1.4, pitch + (e.clientY - lastY) * 0.01));
        lastX = e.clientX;
        lastY = e.clientY;
        scheduleRender(false);
      });
      canvas.addEventListener('pointerup', () => { dragging = false; });

      document.getElementById('btn-export-step').addEventListener('click', () => {
        if (activeSolid === 0n) return;
        const api = wasmInstance.exports;
        api.solid_export_step(activeSolid);
        const bytes = new Uint8Array(wasmMemory.buffer, api.get_step_ptr(), api.get_step_len()).slice();
        triggerDownload(bytes, 'box_' + sWidth.value + 'x' + sHeight.value + 'x' + sDepth.value + '.step', 'application/step');
      });

      document.getElementById('btn-export-stl').addEventListener('click', () => {
        if (activeSolid === 0n) return;
        const api = wasmInstance.exports;
        api.solid_export_stl(activeSolid, 1);
        const bytes = new Uint8Array(wasmMemory.buffer, api.get_stl_ptr(), api.get_stl_len()).slice();
        triggerDownload(bytes, 'box_' + sWidth.value + 'x' + sHeight.value + 'x' + sDepth.value + '.stl', 'model/stl');
      });

      document.getElementById('btn-export-png').addEventListener('click', () => {
        if (lastPngBytes) {
          triggerDownload(lastPngBytes, 'box_' + sWidth.value + 'x' + sHeight.value + 'x' + sDepth.value + '.png', 'image/png');
        }
      });

      const dims = buildActiveSolid();
      await paintPreview(dims);
    }

    window.addEventListener('DOMContentLoaded', init);
    window.addEventListener('resize', () => { scheduleRender(false); });
  </script>
</body>
</html>`;
fs.writeFileSync(path.resolve(distPublishDir, 'opencad-portable.html'), portableHtml, 'utf8');

// Also place a copy in web-app/dist/cdn/ for GitHub Pages
const cdnDir = path.resolve(rootDir, 'web-app/dist/cdn');
fs.mkdirSync(cdnDir, { recursive: true });
fs.copyFileSync(path.resolve(distPublishDir, 'opencad.mjs'), path.resolve(cdnDir, 'opencad.mjs'));
fs.copyFileSync(path.resolve(distPublishDir, 'opencad.d.ts'), path.resolve(cdnDir, 'opencad.d.ts'));
fs.copyFileSync(path.resolve(distPublishDir, 'opencad-element.mjs'), path.resolve(cdnDir, 'opencad-element.mjs'));
fs.copyFileSync(path.resolve(distPublishDir, 'cad_core.wasm'), path.resolve(cdnDir, 'cad_core.wasm'));
fs.copyFileSync(path.resolve(distPublishDir, 'cad_kernel.wasm'), path.resolve(cdnDir, 'cad_kernel.wasm'));
if (fs.existsSync(path.resolve(distPublishDir, 'cad_kernel_single.wasm'))) {
  fs.copyFileSync(path.resolve(distPublishDir, 'cad_kernel_single.wasm'), path.resolve(cdnDir, 'cad_kernel_single.wasm'));
}
fs.copyFileSync(path.resolve(distPublishDir, 'opencad-portable.html'), path.resolve(rootDir, 'web-app/dist/opencad-portable.html'));

const skillSrc = path.resolve(rootDir, 'docs/reference/skill.md');
if (fs.existsSync(skillSrc)) {
  fs.copyFileSync(skillSrc, path.resolve(distPublishDir, 'skill.md'));
  fs.copyFileSync(skillSrc, path.resolve(rootDir, 'web-app/dist/skill.md'));
}

// 12. Guard against accidentally staging large build artifacts (GitHub hard limit is 100 MiB)
const MAX_STAGED_FILE_BYTES = 25 * 1024 * 1024;
const oversizedFiles = [];
function checkStagedSizes(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      checkStagedSizes(full);
    } else if (entry.isFile()) {
      const size = fs.statSync(full).size;
      if (size > MAX_STAGED_FILE_BYTES) {
        oversizedFiles.push({ file: path.relative(distPublishDir, full), size });
      }
    }
  }
}
checkStagedSizes(distPublishDir);
if (oversizedFiles.length > 0) {
  const details = oversizedFiles
    .map(o => `  - ${o.file} (${(o.size / (1024 * 1024)).toFixed(2)} MiB)`)
    .join('\n');
  throw new Error(`[dist-publish] Staged file(s) exceed 25 MiB limit:\n${details}`);
}

console.log('[dist-publish] Assembly complete! Staged artifacts:');
fs.readdirSync(distPublishDir).forEach(f => {
  const stat = fs.statSync(path.resolve(distPublishDir, f));
  console.log(`  - ${f} (${(stat.size / 1024).toFixed(1)} KiB)`);
});
