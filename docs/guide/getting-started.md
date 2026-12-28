# Getting Started on Every Platform

OpenCAD runs from a freestanding WebAssembly kernel (`cad_kernel.wasm` for `SharedArrayBuffer` workers and `cad_kernel_single.wasm` for standard non-COOP/COEP hosts, `~517 KiB` Brotli-11 / `2.39 MiB` raw) with zero backend dependencies. Pick the workflow that fits your environment.

## 1. Browser Studio (Zero Install)

The fastest way to learn **CDML v1.1** (XML or compact **CDML-C**) is the live browser Studio:

- **Live Studio:** <a href="/opencad/studio/" target="_self">Launch OpenCAD Studio ↗</a>
- **Load any example directly:** Pass `?cdml=/opencad/examples/<domain>/<file>.cdml` to the Studio URL, e.g. <a href="/opencad/studio/?cdml=/opencad/examples/assemblies/gear_shaft_assembly.cdml" target="_self">Gear &amp; Shaft Assembly ↗</a>.
- **Offline Single-File Studio:** Download `opencad-portable.html` from [GitHub Releases](https://github.com/hassaanmaqsood/opencad/releases) and open it directly in any modern browser — no internet connection or local server required.

## 2. JavaScript & TypeScript (`@open-cad/core`)

Every OpenCAD SDK uses the same zero-re-eval lifecycle: `initialize(config?) -> cdml(source, opts?) -> exports.* -> clear()`.

### Option A: Zero-Bundler Browser ES Module (CDN)
```html
<script type="module">
  import { OpenCad } from 'https://cdn.jsdelivr.net/gh/hassaanmaqsood/opencad@dist/opencad.mjs';

  const cad = await OpenCad.initialize({ wasm: { shared: 'auto' } });
  const model = cad.cdml(`
    cdml(version="1.1", units="mm") {
      defs {
        var(id="w", value="60", min="20", max="120", unit="mm");
        var(id="h", value="12", min="4",  max="40",  unit="mm");
        expr(id="hw", expr="w * 0.5");
      }
      body {
        sketch(id="sk", chart="XY") {
          wire(id="outer", closed="true", role="outer") {
            polyline(pts="-hw -hw; hw -hw; hw hw; -hw hw");
          }
        }
        brep(id="plate") {
          sweep(id="ext", sketch="sk", cap-ends="true") {
            trajectory { translate(x="0", y="0", z-expr="ref(h) * v"); }
          }
        }
        probe(id="vol", type="volume", target="plate");
      }
      exports { tessellate(target="plate", chord-tol="0.02", angle-tol="0.05"); }
    }
  `);

  console.log('Check:', model.check(), 'STEP bytes:', model.toStep().length);
  cad.clear();
  cad.dispose();
</script>
```

### Option B: Node.js / Vite / TypeScript via npm
```bash
npm install github:hassaanmaqsood/opencad#dist
```

Then import `{ OpenCad, cdml }` from `@open-cad/core`. See the [Polyglot API Reference](/reference/polyglot-api) for full TypeScript, Python, and Rust documentation.

## 3. Embed in Any Web Page or Docs Site

### Iframe Embed
Point an `<iframe>` at `/opencad/studio/` with `?embed=true`:

```html
<iframe
  src="https://hassaanmaqsood.github.io/opencad/studio/?embed=true&cdml=/opencad/examples/materials/tpms_metamaterial_core.cdml&gui=true"
  width="100%"
  height="460"
  style="border: 0;"
  loading="lazy"
  title="OpenCAD Interactive Viewer">
</iframe>
```

Key query parameters:
- `embed=true` — renders only the full-bleed 3D canvas (plus optional `lil-gui` sliders when `gui=true`).
- `cdml=...` or `src=...` — URL, relative `/opencad/examples/...` path, or inline XML/CDML-C.
- `gui=true|false` — show or hide parameter sliders.
- `vars=a,b`, `probes=vol`, `exports=step,stl` — filter exposed controls.

### Web Component (`<opencad-viewer>`)
Works on standard static sites and SaaS embeds with zero COOP/COEP headers via `shared: 'auto'`:

```html
<script type="module" src="https://cdn.jsdelivr.net/gh/hassaanmaqsood/opencad@dist/opencad-element.mjs"></script>

<opencad-viewer
  src="https://raw.githubusercontent.com/hassaanmaqsood/opencad/main/examples/fabrication/drill_alignment_jig.cdml"
  data-gui="true"
  style="width: 100%; height: 480px; display: block;">
</opencad-viewer>
```

## 4. Python (`wasmtime`)

Evaluate CDML v1.1 documents, sweep parameters, and export STEP/STL/PNG/SVG headlessly in Python:

```bash
pip install wasmtime
pip install "git+https://github.com/hassaanmaqsood/opencad.git#subdirectory=bindings/python"
```

```python
import opencad as cad

source = """
cdml(version="1.1", units="mm") {
  defs {
    var(id="r", value="15.0", min="5.0", max="40.0", unit="mm");
    var(id="h", value="25.0", min="5.0", max="80.0", unit="mm");
  }
  body {
    sketch(id="sk", chart="XY") {
      wire(id="outer", closed="true", role="outer") {
        param-curve(id="c_out", param="t", domain="0 1",
          u-expr="ref(r) * cos(2 * PI * t)", v-expr="ref(r) * sin(2 * PI * t)");
      }
    }
    brep(id="shaft") {
      sweep(id="ext", sketch="sk", cap-ends="true") {
        trajectory { translate(x="0", y="0", z-expr="ref(h) * v"); }
      }
    }
    probe(id="vol", type="volume", target="shaft");
  }
  exports { tessellate(target="shaft", chord-tol="0.02", angle-tol="0.05"); }
}
"""

with cad.OpenCad() as engine:
    model = engine.cdml(source)
    print("Check:", model.check(), "STEP bytes:", len(model.to_step()))
    engine.clear()
```

## 5. Microcontrollers & Embedded Systems (`opencad-edge` — Experimental)

> **Experimental build:** `opencad-edge` (`packages/edge-sdk`) is a zero-heap freestanding C99/C++17 microcontroller subset using single-precision `float` SDF tapes, Rvachev R-functions, raycasting, and fixed-grid Surface Nets without `malloc`, CDML parsing, NURBS, or STEP export. APIs may change before `v2.0`.

See the full [Embedded & Microcontroller Usage Guide](/guide/edge-sdk) for memory profiles (`TINY` / `COMPACT` / `FULL`), AVR `0 B` `.bss` streaming, and ESP32-C3 OLED deployment.

## 6. Building from Source (Zig Kernel + Studio)

Prerequisites: **Zig 0.17.0** and **Node.js 22+**.

```bash
git clone https://github.com/hassaanmaqsood/opencad.git
cd opencad
npm install

# 1. Run 231 native zero-leak Zig unit tests and compile cad_kernel.wasm + cad_kernel_single.wasm
cd kernel-zig && zig build test --summary all && zig build -Doptimize=ReleaseFast && cd ..
npm run sync:wasm

# 2. Start the local Studio dev server
npm --prefix web-app run dev

# 3. Run all verification gates (including 26-model manifoldness & 15 Playwright E2E tests)
./scripts/verify_gates.sh all
```

### Runtime & Pre-Compile Configuration (`opencad.config.json`)
Edit `opencad.config.json` at the repository root for compile-time defaults, or pass a runtime config object to `OpenCad.initialize({ kernel: { ... } })` or `--config path.json` on the CLI. All settings enforce 4-tier precedence (`comptime HardCeilings > CDML <config> > Runtime Init Config > opencad.config.json`).
