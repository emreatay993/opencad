import { CadViewer } from '../renderer/viewer';
import { CadWorkerBridge } from '../worker/worker_bridge';

export type ExportCategory = 'raster' | 'vector' | 'model3d';
export type CaptureFormat = 'png' | 'svg' | 'dxf' | 'step' | 'stl';
export type CaptureView = 'current' | 'iso' | 'top' | 'front' | 'right';
export type SliceRenderMode = 'cutaway3d' | '2d';

export interface ActiveSectionPlane {
  origin: [number, number, number];
  normal: [number, number, number];
  hatchSpacing: number;
  hatchAngle: number;
  background: boolean;
}

export interface CaptureOptionsState {
  category: ExportCategory;
  format: CaptureFormat;
  view: CaptureView;
  shaded: boolean;
  hidden: boolean;
  sliced: boolean;
  sliceMode: SliceRenderMode;
}

const EDGE_ALL_WITH_CENTERLINES = 0x1f;
const EDGE_PART_AND_SILHOUETTE = 0x0f;

export class CaptureModal {
  private viewer: CadViewer;
  private bridge: CadWorkerBridge;
  private onDownload: (content: string | Uint8Array, filename: string, mime: string) => void;
  private getSectionPlane?: () => ActiveSectionPlane;
  private onAfterExport?: () => Promise<void>;

  private backdropEl: HTMLDivElement;
  private modalEl: HTMLDivElement;
  private previewStageEl: HTMLDivElement;
  private formatRowEl: HTMLDivElement;
  private viewSectionEl: HTMLDivElement;
  private optionsSectionEl: HTMLDivElement;
  private modelInfoEl: HTMLDivElement;
  private shadingRowEl: HTMLLabelElement;
  private hiddenRowEl: HTMLLabelElement;
  private slicedRowEl: HTMLLabelElement;
  private sliceModeRowEl: HTMLDivElement;
  private statusDotEl: HTMLSpanElement;
  private statusEl: HTMLSpanElement;
  private downloadBtn: HTMLButtonElement;
  private copyBtn: HTMLButtonElement;

  private isOpen = false;
  private previewTimer: number | null = null;
  private previewSeq = 0;
  private activeObjectUrl: string | null = null;
  private cachedPngBytes: Uint8Array | null = null;
  private cachedSvgText = '';
  private cachedDxfText = '';
  private cachedStepText = '';
  private cachedStlBytes: Uint8Array | null = null;
  private massText = '';

  private state: CaptureOptionsState = {
    category: 'raster',
    format: 'png',
    view: 'current',
    shaded: true,
    hidden: true,
    sliced: false,
    sliceMode: 'cutaway3d',
  };

  constructor(options: {
    viewer: CadViewer;
    bridge: CadWorkerBridge;
    onDownload: (content: string | Uint8Array, filename: string, mime: string) => void;
    getSectionPlane?: () => ActiveSectionPlane;
    onAfterExport?: () => Promise<void>;
  }) {
    this.viewer = options.viewer;
    this.bridge = options.bridge;
    this.onDownload = options.onDownload;
    this.getSectionPlane = options.getSectionPlane;
    this.onAfterExport = options.onAfterExport;

    this.backdropEl = document.createElement('div');
    this.backdropEl.id = 'capture-modal-backdrop';
    this.backdropEl.className = 'capture-modal-backdrop';
    this.backdropEl.setAttribute('data-testid', 'capture-modal-backdrop');

    this.modalEl = document.createElement('div');
    this.modalEl.id = 'capture-modal';
    this.modalEl.className = 'capture-modal';
    this.modalEl.setAttribute('data-testid', 'capture-modal');
    this.modalEl.setAttribute('role', 'dialog');
    this.modalEl.setAttribute('aria-modal', 'true');
    this.modalEl.setAttribute('aria-label', 'Export & Technical Drawing');

    this.modalEl.innerHTML = `
      <div class="capture-modal-header">
        <span class="capture-modal-title">Export &amp; Technical Drawing</span>
        <button id="cap-close-btn" class="panel-close-btn" type="button" aria-label="Close Export Modal">&#x2715;</button>
      </div>
      <div class="capture-body-grid">
        <div class="capture-preview-stage" id="cap-preview-stage" data-testid="capture-preview-stage">
          <span class="capture-preview-badge">PREVIEW · RASTER (PNG)</span>
          <span class="capture-zoom-badge">100%</span>
        </div>
        <div class="capture-controls-col">
          <div>
            <div class="capture-field-label">Export Type</div>
            <div class="capture-seg-track" data-group="category">
              <button type="button" class="capture-seg-btn active" data-cat="raster" data-testid="cap-type-raster">Raster</button>
              <button type="button" class="capture-seg-btn" data-cat="vector" data-testid="cap-type-vector">Vector</button>
              <button type="button" class="capture-seg-btn" data-cat="model3d" data-testid="cap-type-3d">3D Model</button>
            </div>
          </div>

          <div>
            <div class="capture-field-label">Format</div>
            <div class="capture-format-row" id="cap-format-row"></div>
            <div class="capture-helper-hint">PNG for Raster · SVG / DXF for Vector · STEP / STL for 3D</div>
          </div>

          <div id="cap-view-section">
            <div class="capture-field-label">View</div>
            <div class="capture-seg-track capture-view-track" data-group="view">
              <button type="button" class="capture-seg-btn active" data-view="current">Current</button>
              <button type="button" class="capture-seg-btn" data-view="iso">Iso</button>
              <button type="button" class="capture-seg-btn" data-view="top">Top</button>
              <button type="button" class="capture-seg-btn" data-view="front">Front</button>
              <button type="button" class="capture-seg-btn" data-view="right">Right</button>
            </div>
          </div>

          <div id="cap-options-section">
            <div class="capture-field-label">Options</div>
            <div class="capture-toggle-list">
              <label class="capture-toggle-row" id="cap-shaded-wrap">
                <span>Surface shading</span>
                <span class="mono-switch">
                  <input type="checkbox" id="cap-shaded" checked />
                  <span class="mono-switch-track"></span>
                </span>
              </label>
              <label class="capture-toggle-row" id="cap-hidden-wrap">
                <span>Hidden lines</span>
                <span class="mono-switch">
                  <input type="checkbox" id="cap-hidden" checked />
                  <span class="mono-switch-track"></span>
                </span>
              </label>
              <label class="capture-toggle-row" id="cap-sliced-wrap">
                <span>Sliced section</span>
                <span class="mono-switch">
                  <input type="checkbox" id="cap-sliced" data-testid="cap-opt-sliced" />
                  <span class="mono-switch-track"></span>
                </span>
              </label>
              <div class="capture-slice-mode-row" id="cap-slice-mode-row" style="display: none;">
                <button type="button" class="capture-mini-chip active" data-slice-mode="cutaway3d">3D Cutaway</button>
                <button type="button" class="capture-mini-chip" data-slice-mode="2d">2D ANSI31</button>
              </div>
            </div>
          </div>

          <div id="cap-model-info" class="capture-model-info" style="display: none;"></div>

          <div class="capture-footer">
            <div class="capture-status-bar">
              <span class="capture-status-dot" id="cap-status-dot"></span>
              <span id="cap-status-line">Ready</span>
            </div>
            <button type="button" id="cap-download-btn" class="capture-download-btn" data-testid="cap-download-btn">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="7 10 12 15 17 10"/>
                <line x1="12" y1="15" x2="12" y2="3"/>
              </svg>
              <span id="cap-download-label">Download PNG</span>
            </button>
            <button type="button" id="cap-copy-btn" class="capture-copy-link">Copy to clipboard</button>
          </div>
        </div>
      </div>
    `;

    this.backdropEl.appendChild(this.modalEl);
    document.body.appendChild(this.backdropEl);

    this.previewStageEl = this.modalEl.querySelector('#cap-preview-stage') as HTMLDivElement;
    this.formatRowEl = this.modalEl.querySelector('#cap-format-row') as HTMLDivElement;
    this.viewSectionEl = this.modalEl.querySelector('#cap-view-section') as HTMLDivElement;
    this.optionsSectionEl = this.modalEl.querySelector('#cap-options-section') as HTMLDivElement;
    this.modelInfoEl = this.modalEl.querySelector('#cap-model-info') as HTMLDivElement;
    this.shadingRowEl = this.modalEl.querySelector('#cap-shaded-wrap') as HTMLLabelElement;
    this.hiddenRowEl = this.modalEl.querySelector('#cap-hidden-wrap') as HTMLLabelElement;
    this.slicedRowEl = this.modalEl.querySelector('#cap-sliced-wrap') as HTMLLabelElement;
    this.sliceModeRowEl = this.modalEl.querySelector('#cap-slice-mode-row') as HTMLDivElement;
    this.statusDotEl = this.modalEl.querySelector('#cap-status-dot') as HTMLSpanElement;
    this.statusEl = this.modalEl.querySelector('#cap-status-line') as HTMLSpanElement;
    this.downloadBtn = this.modalEl.querySelector('#cap-download-btn') as HTMLButtonElement;
    this.copyBtn = this.modalEl.querySelector('#cap-copy-btn') as HTMLButtonElement;

    this.backdropEl.addEventListener('click', (e) => {
      if (e.target === this.backdropEl) this.close();
    });
    this.modalEl.querySelector('#cap-close-btn')?.addEventListener('click', () => this.close());
    window.addEventListener('keydown', (e) => {
      if (this.isOpen && e.key === 'Escape') this.close();
    });

    this.modalEl.querySelectorAll('[data-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cat = btn.getAttribute('data-cat') as ExportCategory;
        if (cat) this.setCategory(cat);
      });
    });

    this.modalEl.querySelectorAll('[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const v = btn.getAttribute('data-view') as CaptureView;
        if (v) this.setView(v);
      });
    });

    this.modalEl.querySelectorAll('[data-slice-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sm = btn.getAttribute('data-slice-mode') as SliceRenderMode;
        if (sm) {
          this.state.sliceMode = sm;
          this.syncUi();
          this.schedulePreview(true);
        }
      });
    });

    const bindCheck = (id: string, key: 'shaded' | 'hidden' | 'sliced') => {
      const el = this.modalEl.querySelector(id) as HTMLInputElement | null;
      el?.addEventListener('change', () => {
        this.state[key] = el.checked;
        this.syncUi();
        this.schedulePreview(true);
      });
    };
    bindCheck('#cap-shaded', 'shaded');
    bindCheck('#cap-hidden', 'hidden');
    bindCheck('#cap-sliced', 'sliced');

    this.copyBtn.addEventListener('click', () => {
      void this.handleCopy();
    });

    this.downloadBtn.addEventListener('click', () => {
      void this.handleDownload();
    });
  }

  public open(initialSliced = false): void {
    this.isOpen = true;
    this.cachedPngBytes = null;
    this.cachedSvgText = '';
    this.cachedDxfText = '';
    this.cachedStepText = '';
    this.cachedStlBytes = null;
    if (initialSliced) {
      this.state.sliced = true;
      const chk = this.modalEl.querySelector('#cap-sliced') as HTMLInputElement | null;
      if (chk) chk.checked = true;
    }
    this.backdropEl.classList.add('open');
    this.syncUi();
    this.schedulePreview(true);
  }

  public close(): void {
    this.isOpen = false;
    this.backdropEl.classList.remove('open');
    this.revokePreviewUrl();
  }

  public setMass(massG: number | null | undefined, materialName?: string | null): void {
    if (typeof massG === 'number' && Number.isFinite(massG)) {
      const mat = materialName ? ` (${materialName})` : '';
      this.massText = `Mass: ${massG.toFixed(1)} g${mat}`;
    } else {
      this.massText = '';
    }
    if (this.isOpen) this.syncUi();
  }

  private setCategory(cat: ExportCategory): void {
    this.state.category = cat;
    if (cat === 'raster') this.state.format = 'png';
    else if (cat === 'vector') this.state.format = this.state.format === 'dxf' ? 'dxf' : 'svg';
    else this.state.format = this.state.format === 'stl' ? 'stl' : 'step';
    this.syncUi();
    this.schedulePreview(true);
  }

  private setFormat(fmt: CaptureFormat): void {
    this.state.format = fmt;
    this.syncUi();
    this.schedulePreview(true);
  }

  private setView(view: CaptureView): void {
    this.state.view = view;
    this.syncUi();
    this.schedulePreview(true);
  }

  private renderFormatPills(): void {
    const formats: Array<{ id: CaptureFormat; label: string }> =
      this.state.category === 'raster'
        ? [{ id: 'png', label: 'PNG' }]
        : this.state.category === 'vector'
          ? [
              { id: 'svg', label: 'SVG' },
              { id: 'dxf', label: 'DXF' },
            ]
          : [
              { id: 'step', label: 'STEP' },
              { id: 'stl', label: 'STL' },
            ];

    this.formatRowEl.innerHTML = formats
      .map(
        (f) =>
          `<button type="button" class="capture-fmt-pill${this.state.format === f.id ? ' active' : ''}" data-fmt="${f.id}" data-testid="cap-fmt-${f.id}">${f.label}</button>`
      )
      .join('');

    this.formatRowEl.querySelectorAll('[data-fmt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fmt = btn.getAttribute('data-fmt') as CaptureFormat;
        if (fmt) this.setFormat(fmt);
      });
    });
  }

  private syncUi(): void {
    this.modalEl.querySelectorAll('[data-cat]').forEach((el) => {
      el.classList.toggle('active', el.getAttribute('data-cat') === this.state.category);
    });
    this.modalEl.querySelectorAll('[data-view]').forEach((el) => {
      el.classList.toggle('active', el.getAttribute('data-view') === this.state.view);
    });
    this.modalEl.querySelectorAll('[data-slice-mode]').forEach((el) => {
      el.classList.toggle('active', el.getAttribute('data-slice-mode') === this.state.sliceMode);
    });

    this.renderFormatPills();

    const is3d = this.state.category === 'model3d';
    const isRaster = this.state.category === 'raster';
    const isVector = this.state.category === 'vector';
    const hideViewFor2dSlice = this.state.sliced && (isVector || (isRaster && this.state.sliceMode === '2d'));

    this.viewSectionEl.style.display = is3d || hideViewFor2dSlice ? 'none' : 'block';
    this.optionsSectionEl.style.display = is3d ? 'none' : 'block';
    this.shadingRowEl.style.display = isRaster && !(this.state.sliced && this.state.sliceMode === '2d') ? 'flex' : 'none';
    this.hiddenRowEl.style.display = !(this.state.sliced && (isVector || this.state.sliceMode === '2d')) ? 'flex' : 'none';
    this.slicedRowEl.style.display = is3d ? 'none' : 'flex';
    this.sliceModeRowEl.style.display = isRaster && this.state.sliced ? 'flex' : 'none';

    if (is3d) {
      const desc =
        this.state.format === 'step'
          ? 'Analytical B-Rep ISO 10303-21 AP214 solid.'
          : 'Watertight binary STL triangle mesh.';
      this.modelInfoEl.innerHTML = `${desc}${this.massText ? `<br/><strong>${this.massText}</strong>` : ''}`;
      this.modelInfoEl.style.display = 'block';
    } else {
      this.modelInfoEl.style.display = 'none';
    }

    const labelEl = this.modalEl.querySelector('#cap-download-label');
    if (labelEl) labelEl.textContent = `Download ${this.state.format.toUpperCase()}`;

    this.copyBtn.style.display = this.state.format === 'png' || this.state.format === 'svg' ? 'block' : 'none';
  }

  private getPlane(): ActiveSectionPlane {
    if (this.getSectionPlane) return this.getSectionPlane();
    return {
      origin: [0, 0, 0],
      normal: [0, 0, 1],
      hatchSpacing: 2.0,
      hatchAngle: 45,
      background: true,
    };
  }

  private revokePreviewUrl(): void {
    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }
  }

  private formatBytes(bytes: number): string {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  private setStatus(text: string, ready = true): void {
    this.statusEl.textContent = text;
    this.statusDotEl.classList.toggle('is-ready', ready);
  }

  private schedulePreview(immediate = false): void {
    if (!this.isOpen) return;
    if (this.previewTimer !== null) window.clearTimeout(this.previewTimer);
    this.previewTimer = window.setTimeout(() => {
      this.previewTimer = null;
      void this.renderPreview();
    }, immediate ? 10 : 75);
  }

  private setPreviewBadge(text: string): void {
    this.previewStageEl.innerHTML = `<span class="capture-preview-badge">${text}</span><span class="capture-zoom-badge">100%</span>`;
  }

  private async renderPreview(): Promise<void> {
    if (!this.isOpen) return;
    const seq = ++this.previewSeq;
    const cameraBasis = this.state.view === 'current' ? this.viewer.getCameraBasis() : undefined;
    const viewPreset = this.state.view === 'current' ? 'iso' : this.state.view;

    this.setStatus(`Preparing ${this.state.format.toUpperCase()}…`, false);

    if (this.state.category === 'model3d') {
      const pngBytes = await this.bridge.renderCDMLImage({
        format: 'png',
        viewPreset: 'iso',
        width: 720,
        height: 540,
        edgeMask: EDGE_PART_AND_SILHOUETTE,
        hidden: false,
        shaded: true,
        centerlines: false,
      });
      if (seq !== this.previewSeq || !this.isOpen) return;
      this.revokePreviewUrl();
      this.setPreviewBadge(`PREVIEW · 3D MODEL (${this.state.format.toUpperCase()})`);
      if (pngBytes.byteLength > 0) {
        const blob = new Blob([pngBytes.buffer as ArrayBuffer], { type: 'image/png' });
        this.activeObjectUrl = URL.createObjectURL(blob);
        const img = document.createElement('img');
        img.src = this.activeObjectUrl;
        img.alt = 'OpenCAD 3D Model Preview';
        this.previewStageEl.appendChild(img);
      }
      if (this.state.format === 'step') {
        this.cachedStepText = await this.bridge.exportCDMLStep();
        if (seq !== this.previewSeq || !this.isOpen) return;
        this.setStatus(`${this.formatBytes(this.cachedStepText.length)} · Ready to download`, true);
      } else {
        this.cachedStlBytes = await this.bridge.exportCDMLStl();
        if (seq !== this.previewSeq || !this.isOpen) return;
        this.setStatus(`${this.formatBytes(this.cachedStlBytes.byteLength)} · Ready to download`, true);
      }
      await this.onAfterExport?.();
      return;
    }

    if (this.state.category === 'raster') {
      let pngBytes: Uint8Array;
      if (this.state.sliced) {
        const plane = this.getPlane();
        pngBytes = await this.bridge.renderCDMLSectionImage({
          mode: this.state.sliceMode,
          ...plane,
          width: 720,
          height: 540,
          cameraBasis: this.state.sliceMode === 'cutaway3d' ? cameraBasis : undefined,
        });
      } else {
        pngBytes = await this.bridge.renderCDMLImage({
          format: 'png',
          viewPreset,
          cameraBasis,
          width: 720,
          height: 540,
          edgeMask: EDGE_ALL_WITH_CENTERLINES,
          hidden: this.state.hidden,
          shaded: this.state.shaded,
          centerlines: true,
        });
      }
      if (seq !== this.previewSeq || !this.isOpen) return;
      this.cachedPngBytes = pngBytes;
      this.revokePreviewUrl();
      const badge = this.state.sliced
        ? `PREVIEW · ${this.state.sliceMode === '2d' ? '2D SECTION' : '3D CUTAWAY'} (PNG)`
        : 'PREVIEW · RASTER (PNG)';
      this.setPreviewBadge(badge);
      if (pngBytes.byteLength > 0) {
        const blob = new Blob([pngBytes.buffer as ArrayBuffer], { type: 'image/png' });
        this.activeObjectUrl = URL.createObjectURL(blob);
        const img = document.createElement('img');
        img.src = this.activeObjectUrl;
        img.alt = 'OpenCAD Raster Preview';
        this.previewStageEl.appendChild(img);
        this.setStatus(`${this.formatBytes(pngBytes.byteLength)} · Ready to download`, true);
      } else {
        this.setStatus('Empty mesh', false);
      }
      await this.onAfterExport?.();
      return;
    }

    // Vector (SVG / DXF — full HLR or 2D ANSI31 Section)
    let svgStr = '';
    if (this.state.sliced) {
      const plane = this.getPlane();
      svgStr = await this.bridge.exportCDMLSectionVector({
        format: 'svg',
        origin: plane.origin,
        normal: plane.normal,
        hatchSpacing: plane.hatchSpacing,
        hatchAngle: plane.hatchAngle,
        background: plane.background,
      });
      if (seq !== this.previewSeq || !this.isOpen) return;
      this.cachedSvgText = svgStr;
      if (this.state.format === 'dxf') {
        this.cachedDxfText = await this.bridge.exportCDMLSectionVector({
          format: 'dxf',
          origin: plane.origin,
          normal: plane.normal,
          hatchSpacing: plane.hatchSpacing,
          hatchAngle: plane.hatchAngle,
          background: plane.background,
        });
        if (seq !== this.previewSeq || !this.isOpen) return;
      }
    } else {
      svgStr = await this.bridge.exportCDMLSvg(viewPreset, EDGE_ALL_WITH_CENTERLINES, this.state.hidden, cameraBasis);
      if (seq !== this.previewSeq || !this.isOpen) return;
      this.cachedSvgText = svgStr;
      if (this.state.format === 'dxf') {
        this.cachedDxfText = await this.bridge.exportCDMLDxf(viewPreset, EDGE_ALL_WITH_CENTERLINES, this.state.hidden, cameraBasis);
        if (seq !== this.previewSeq || !this.isOpen) return;
      }
    }

    const sizeBytes = this.state.format === 'dxf' ? this.cachedDxfText.length : svgStr.length;
    const badge = this.state.sliced
      ? `PREVIEW · SECTION (${this.state.format.toUpperCase()})`
      : `PREVIEW · VECTOR (${this.state.format.toUpperCase()})`;
    this.setPreviewBadge(badge);

    if (svgStr.trim().startsWith('<')) {
      const doc = new DOMParser().parseFromString(svgStr, 'image/svg+xml');
      const svgEl = doc.documentElement;
      if (svgEl && svgEl.tagName.toLowerCase() === 'svg') {
        svgEl.removeAttribute('width');
        svgEl.removeAttribute('height');
        this.previewStageEl.appendChild(document.importNode(svgEl, true));
      }
    }
    this.setStatus(`${this.formatBytes(sizeBytes)} · Ready to download`, true);
    await this.onAfterExport?.();
  }

  private async handleCopy(): Promise<void> {
    try {
      if (this.state.format === 'svg' && this.cachedSvgText) {
        await navigator.clipboard.writeText(this.cachedSvgText);
        this.setStatus('SVG copied to clipboard', true);
      } else if (this.state.format === 'png' && this.cachedPngBytes && typeof ClipboardItem !== 'undefined') {
        const blob = new Blob([this.cachedPngBytes.buffer as ArrayBuffer], { type: 'image/png' });
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        this.setStatus('PNG copied to clipboard', true);
      } else {
        this.setStatus('Clipboard unavailable in this browser', false);
      }
    } catch {
      this.setStatus('Clipboard write blocked', false);
    }
  }

  private async handleDownload(): Promise<void> {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const viewPreset = this.state.view === 'current' ? 'iso' : this.state.view;
    const cameraBasis = this.state.view === 'current' ? this.viewer.getCameraBasis() : undefined;

    if (this.state.format === 'step') {
      const step = this.cachedStepText || (await this.bridge.exportCDMLStep());
      if (step) {
        this.onDownload(step, `opencad-${timestamp}.step`, 'application/step');
        this.setStatus('Downloaded STEP (AP214)', true);
      }
      await this.onAfterExport?.();
      return;
    }

    if (this.state.format === 'stl') {
      const stl = this.cachedStlBytes && this.cachedStlBytes.byteLength > 0 ? this.cachedStlBytes : await this.bridge.exportCDMLStl();
      if (stl.byteLength > 0) {
        this.onDownload(stl, `opencad-${timestamp}.stl`, 'application/octet-stream');
        this.setStatus('Downloaded binary STL', true);
      }
      await this.onAfterExport?.();
      return;
    }

    if (this.state.format === 'png') {
      let bytes: Uint8Array;
      if (this.state.sliced) {
        const plane = this.getPlane();
        bytes = await this.bridge.renderCDMLSectionImage({
          mode: this.state.sliceMode,
          ...plane,
          width: 1280,
          height: 960,
          cameraBasis: this.state.sliceMode === 'cutaway3d' ? cameraBasis : undefined,
        });
      } else {
        bytes = await this.bridge.renderCDMLImage({
          format: 'png',
          viewPreset,
          cameraBasis,
          width: 1280,
          height: 960,
          edgeMask: EDGE_ALL_WITH_CENTERLINES,
          hidden: this.state.hidden,
          shaded: this.state.shaded,
          centerlines: true,
        });
      }
      if (bytes.byteLength > 0) {
        this.onDownload(bytes, `opencad-${this.state.sliced ? this.state.sliceMode : this.state.view}-${timestamp}.png`, 'image/png');
        this.setStatus('Downloaded PNG (1280×960)', true);
      }
      await this.onAfterExport?.();
      return;
    }

    if (this.state.format === 'svg') {
      const svg = this.cachedSvgText || (await this.bridge.exportCDMLSvg(viewPreset, EDGE_ALL_WITH_CENTERLINES, this.state.hidden, cameraBasis));
      if (svg) {
        this.onDownload(svg, `opencad-${this.state.sliced ? 'section' : this.state.view}-${timestamp}.svg`, 'image/svg+xml');
        this.setStatus('Downloaded SVG', true);
      }
      await this.onAfterExport?.();
      return;
    }

    const dxf = this.cachedDxfText || (await this.bridge.exportCDMLDxf(viewPreset, EDGE_ALL_WITH_CENTERLINES, this.state.hidden, cameraBasis));
    if (dxf) {
      this.onDownload(dxf, `opencad-${this.state.sliced ? 'section' : this.state.view}-${timestamp}.dxf`, 'application/dxf');
      this.setStatus('Downloaded DXF', true);
    }
    await this.onAfterExport?.();
  }
}
