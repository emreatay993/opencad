import * as THREE from 'three';
import { CadViewer } from '../renderer/viewer';

export interface SectionViewPreset {
  id: string;
  label: string;
  axisTag: string;
  origin: [number, number, number];
  normal: [number, number, number];
  hatchSpacing: number;
  hatchAngle: number;
  includeBackground: boolean;
}

/**
 * Minimal, persistent 3D Section Slice controller.
 * - `sliceEnabled` controls whether the 3D clipping plane is active.
 * - `controlsOpen` controls whether the compact plane/offset floating card is shown.
 * Closing the card (`✕`) keeps the 3D sectioned view active; turning off Section Slice disables the cut.
 */
export class SectionInspector {
  private container: HTMLElement;
  private viewer: CadViewer;
  private onSliceStateChange?: (sliceEnabled: boolean, controlsOpen: boolean) => void;

  private rootEl: HTMLDivElement;
  private chipGroupEl: HTMLDivElement;
  private offsetSlider: HTMLInputElement;
  private offsetLabel: HTMLSpanElement;

  private sliceEnabled = false;
  private controlsOpen = false;
  private normalSign = 1;
  private activePresetId = '__XY';
  private baseNormal = new THREE.Vector3(0, 0, 1);
  private activeNormal = new THREE.Vector3(0, 0, 1);
  private activeOrigin = new THREE.Vector3(0, 0, 0);
  private minOffset = -50;
  private maxOffset = 50;
  private hatchSpacing = 2.0;
  private hatchAngle = 45.0;
  private includeBg = true;
  private presets: SectionViewPreset[] = [];

  constructor(options: {
    container: HTMLElement;
    viewer: CadViewer;
    onSliceStateChange?: (sliceEnabled: boolean, controlsOpen: boolean) => void;
  }) {
    this.container = options.container;
    this.viewer = options.viewer;
    this.onSliceStateChange = options.onSliceStateChange;

    this.rootEl = document.createElement('div');
    this.rootEl.id = 'section-inspector-panel';
    this.rootEl.className = 'section-inspector-panel';
    this.rootEl.setAttribute('data-testid', 'section-inspector-panel');

    this.rootEl.innerHTML = `
      <div class="section-panel-header">
        <span class="section-panel-title">Section</span>
        <button id="sec-close-btn" class="panel-close-btn" type="button" title="Hide controls (keeps slice active)" aria-label="Hide Section Controls">&#x2715;</button>
      </div>
      <div id="sec-chip-group" class="section-chip-group" role="radiogroup" aria-label="Section Plane"></div>
      <div class="section-controls-row">
        <span>Offset</span>
        <strong id="sec-offset-val">0.0 mm</strong>
      </div>
      <input id="sec-offset-slider" class="lil-slider" type="range" min="-50" max="50" step="0.1" value="0" />
      <button id="sec-disable-btn" class="sec-disable-btn" data-testid="sec-disable-btn" type="button">Turn off slice</button>
    `;

    this.container.appendChild(this.rootEl);

    this.chipGroupEl = this.rootEl.querySelector('#sec-chip-group') as HTMLDivElement;
    this.offsetSlider = this.rootEl.querySelector('#sec-offset-slider') as HTMLInputElement;
    this.offsetLabel = this.rootEl.querySelector('#sec-offset-val') as HTMLSpanElement;

    // Closing the card hides controls ONLY — holds on to the active 3D sectioned view!
    this.rootEl.querySelector('#sec-close-btn')?.addEventListener('click', () => {
      this.setControlsOpen(false);
    });

    // Explicit button to disable the 3D section cut completely
    this.rootEl.querySelector('#sec-disable-btn')?.addEventListener('click', () => {
      this.setSliceEnabled(false);
    });

    this.offsetSlider.addEventListener('input', () => {
      const off = Number(this.offsetSlider.value);
      this.activeOrigin.copy(this.baseNormal).multiplyScalar(off);
      this.offsetLabel.textContent = `${off.toFixed(1)} mm`;
      this.applyClip();
    });

    this.setSectionPresets([]);
  }

  public isSliceEnabled(): boolean {
    return this.sliceEnabled;
  }

  public isOpened(): boolean {
    return this.controlsOpen;
  }

  public setControlsOpen(open: boolean): void {
    this.controlsOpen = open;
    this.rootEl.classList.toggle('open', open);
    if (this.sliceEnabled) {
      // Show subtle plane gizmo while adjusting, hide gizmo once card is tucked away so the cut model stays clean
      this.viewer.setSectionPlane(true, this.activeOrigin, this.activeNormal, open);
    }
    this.onSliceStateChange?.(this.sliceEnabled, this.controlsOpen);
  }

  public setSliceEnabled(enabled: boolean): void {
    const wasEnabled = this.sliceEnabled;
    this.sliceEnabled = enabled;
    if (enabled) {
      this.recomputeBoundsForActivePlane(!wasEnabled && this.activePresetId.startsWith('__'));
      this.controlsOpen = true;
      this.rootEl.classList.add('open');
      this.applyClip();
    } else {
      this.controlsOpen = false;
      this.rootEl.classList.remove('open');
      this.viewer.setSectionPlane(false, this.activeOrigin, this.activeNormal, false);
    }
    this.onSliceStateChange?.(this.sliceEnabled, this.controlsOpen);
  }

  public getActivePlane(): {
    origin: [number, number, number];
    normal: [number, number, number];
    hatchSpacing: number;
    hatchAngle: number;
    background: boolean;
  } {
    return {
      origin: [this.activeOrigin.x, this.activeOrigin.y, this.activeOrigin.z],
      normal: [this.activeNormal.x, this.activeNormal.y, this.activeNormal.z],
      hatchSpacing: this.hatchSpacing,
      hatchAngle: this.hatchAngle,
      background: this.includeBg,
    };
  }

  public setSectionPresets(
    cdmlViews: Array<{
      id: string;
      origin: [number, number, number];
      normal: [number, number, number];
      hatch_spacing: number;
      hatch_angle: number;
      include_background: boolean;
    }>
  ): void {
    const builtins: SectionViewPreset[] = [
      { id: '__XY', label: 'XY', axisTag: 'Z', origin: [0, 0, 0], normal: [0, 0, 1], hatchSpacing: 2.0, hatchAngle: 45, includeBackground: true },
      { id: '__XZ', label: 'XZ', axisTag: 'Y', origin: [0, 0, 0], normal: [0, 1, 0], hatchSpacing: 2.0, hatchAngle: 45, includeBackground: true },
      { id: '__YZ', label: 'YZ', axisTag: 'X', origin: [0, 0, 0], normal: [1, 0, 0], hatchSpacing: 2.0, hatchAngle: 45, includeBackground: true },
    ];
    const custom: SectionViewPreset[] = cdmlViews.map((v) => ({
      id: v.id,
      label: v.id,
      axisTag: 'N',
      origin: v.origin,
      normal: v.normal,
      hatchSpacing: v.hatch_spacing,
      hatchAngle: v.hatch_angle,
      includeBackground: v.include_background,
    }));

    const hadPreset = this.presets.length > 0 && this.presets.some((p) => p.id === this.activePresetId);
    this.presets = [...custom, ...builtins];
    if (!hadPreset) {
      this.activePresetId = custom.length > 0 ? custom[0].id : '__XY';
      this.selectPresetById(this.activePresetId, false);
    } else {
      // Preserve user's active plane, normal sign, and offset across model updates!
      this.renderChips();
      this.recomputeBoundsForActivePlane();
      if (this.sliceEnabled) this.applyClip();
    }
  }

  public refreshForUpdatedModel(): void {
    if (!this.sliceEnabled) return;
    this.recomputeBoundsForActivePlane();
    this.applyClip();
  }

  private handleChipClick(id: string): void {
    if (this.activePresetId === id) {
      this.normalSign *= -1;
      this.activeNormal.copy(this.baseNormal).multiplyScalar(this.normalSign);
      this.renderChips();
      this.applyClip();
      return;
    }
    this.selectPresetById(id, true);
  }

  private renderChips(): void {
    this.chipGroupEl.innerHTML = '';
    for (const p of this.presets) {
      const isActive = p.id === this.activePresetId;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = isActive ? 'studio-chip active' : 'studio-chip';
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
      btn.setAttribute('data-sec-chip', p.id);
      const signStr = isActive ? ` ${this.normalSign >= 0 ? '+' : '−'}${p.axisTag}` : '';
      btn.textContent = `${p.label}${signStr}`;
      btn.title = isActive ? `Click again to flip ${p.label} normal` : `Select ${p.label} section plane`;
      btn.addEventListener('click', () => this.handleChipClick(p.id));
      this.chipGroupEl.appendChild(btn);
    }
  }

  private selectPresetById(id: string, applyNow: boolean): void {
    const preset = this.presets.find((p) => p.id === id) ?? this.presets[0];
    if (!preset) return;
    this.activePresetId = preset.id;
    this.normalSign = 1;
    this.baseNormal.set(preset.normal[0], preset.normal[1], preset.normal[2]).normalize();
    this.activeNormal.copy(this.baseNormal);
    this.activeOrigin.set(preset.origin[0], preset.origin[1], preset.origin[2]);
    this.hatchSpacing = preset.hatchSpacing;
    this.hatchAngle = preset.hatchAngle;
    this.includeBg = preset.includeBackground;
    this.renderChips();
    const isBuiltin = preset.id.startsWith('__');
    this.recomputeBoundsForActivePlane(isBuiltin);
    if (applyNow && this.sliceEnabled) {
      this.applyClip();
    }
  }

  private recomputeBoundsForActivePlane(centerToMid = false): void {
    const bbox = this.viewer.getActiveMeshBBox();
    if (!bbox) {
      this.minOffset = -50;
      this.maxOffset = 50;
    } else {
      const corners = [
        new THREE.Vector3(bbox.min.x, bbox.min.y, bbox.min.z),
        new THREE.Vector3(bbox.max.x, bbox.min.y, bbox.min.z),
        new THREE.Vector3(bbox.min.x, bbox.max.y, bbox.min.z),
        new THREE.Vector3(bbox.max.x, bbox.max.y, bbox.min.z),
        new THREE.Vector3(bbox.min.x, bbox.min.y, bbox.max.z),
        new THREE.Vector3(bbox.max.x, bbox.min.y, bbox.max.z),
        new THREE.Vector3(bbox.min.x, bbox.max.y, bbox.max.z),
        new THREE.Vector3(bbox.max.x, bbox.max.y, bbox.max.z),
      ];
      let mn = Infinity;
      let mx = -Infinity;
      for (const c of corners) {
        const d = c.dot(this.baseNormal);
        if (d < mn) mn = d;
        if (d > mx) mx = d;
      }
      const pad = Math.max(1.0, (mx - mn) * 0.08);
      this.minOffset = mn - pad;
      this.maxOffset = mx + pad;

      const currentOff = this.activeOrigin.dot(this.baseNormal);
      if (centerToMid || currentOff < this.minOffset || currentOff > this.maxOffset) {
        const mid = 0.5 * (mn + mx);
        this.activeOrigin.copy(this.baseNormal).multiplyScalar(mid);
      }
    }

    const currOff = this.activeOrigin.dot(this.baseNormal);
    this.offsetSlider.min = this.minOffset.toFixed(2);
    this.offsetSlider.max = this.maxOffset.toFixed(2);
    this.offsetSlider.step = Math.max(0.05, (this.maxOffset - this.minOffset) / 160).toFixed(3);
    this.offsetSlider.value = currOff.toFixed(2);
    this.offsetLabel.textContent = `${currOff.toFixed(1)} mm`;
  }

  private applyClip(): void {
    if (!this.sliceEnabled) return;
    this.viewer.setSectionPlane(true, this.activeOrigin, this.activeNormal, this.controlsOpen);
  }
}
