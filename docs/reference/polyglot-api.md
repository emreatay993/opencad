# OpenCAD Polyglot API Reference

OpenCAD provides one canonical, zero-re-eval geometric modeling lifecycle across TypeScript, JavaScript, Python, Rust, and C:

```text
initialize(config?) ──▶ cdml(source, opts?) ──▶ exports.* ──▶ clear()
```

All geometry is defined mathematically in **CDML v1.1** (XML or compact **CDML-C**) using datum charts, `<polyline>` / `<line>` / `<curve>` / `<param-curve>` wires, `SE(3)` sweeps, lofts, revolves, rolling-ball fillets, implicit SDF/TPMS fields, exact CSG Booleans, and `<assembly>` mates — zero hardcoded primitives.

## 1. Distribution and Release Artifacts

OpenCAD distributes prebuilt artifacts through GitHub Releases and the `dist` branch:

- **GitHub Releases:** Download `opencad-wasm-sdk.zip`, `opencad-portable.html`, `cad_kernel.wasm`, `cad_kernel_single.wasm`, and `opencad-examples.zip` from [GitHub Releases](https://github.com/hassaanmaqsood/opencad/releases).
- **GitHub Distribution Branch (`dist`):** Import prebuilt ES modules and Web Components from `https://cdn.jsdelivr.net/gh/hassaanmaqsood/opencad@dist/`.
- **GitHub Pages CDN (`/opencad/cdn/`):** Access `opencad.mjs`, `opencad-element.mjs`, `opencad.d.ts`, `cad_kernel.wasm`, and `cad_kernel_single.wasm` from `https://hassaanmaqsood.github.io/opencad/cdn/`.

## 2. TypeScript and JavaScript SDK (`@open-cad/core`)

### 2.1 Installation and Imports

#### Option A: Import from CDN
```javascript
import { OpenCad, cdml } from 'https://cdn.jsdelivr.net/gh/hassaanmaqsood/opencad@dist/opencad.mjs';
```

#### Option B: Install from GitHub via npm
```bash
npm install github:hassaanmaqsood/opencad#dist
```

### 2.2 Canonical `OpenCad` Session Lifecycle (Zero Re-Eval)

`shared: 'auto'` selects `cad_kernel.wasm` (`SharedArrayBuffer`) when `crossOriginIsolated` is true and falls back cleanly to `cad_kernel_single.wasm` (`shared: false`) on standard hosts without COOP/COEP headers.

```typescript
import { OpenCad } from '@open-cad/core';

const cad = await OpenCad.initialize({
  wasm: { shared: 'auto' },
  kernel: { evalFuelLimit: 50_000_000 },
});

const source = `
cdml(version="1.1", units="mm") {
  defs {
    var(id="L", value="100.0", min="50", max="200", unit="mm");
    var(id="W", value="60.0",  min="30", max="120", unit="mm");
    var(id="T", value="12.0",  min="4",  max="40",  unit="mm");
    expr(id="hl", expr="L * 0.5");
    expr(id="hw", expr="W * 0.5");
  }
  body {
    sketch(id="sk_plate", chart="XY") {
      wire(id="w_outer", closed="true", role="outer") {
        polyline(pts="-hl -hw; hl -hw; hl hw; -hl hw");
      }
      wire(id="w_bore", closed="true", role="hole") {
        param-curve(id="c_bore", param="t", domain="0 1",
          u-expr="10 * cos(2 * PI * t)", v-expr="10 * sin(2 * PI * t)");
      }
    }
    brep(id="solid_plate") {
      sweep(id="sw_base", sketch="sk_plate", cap-ends="true") {
        trajectory { translate(x="0", y="0", z-expr="ref(T) * v"); }
      }
    }
    probe(id="plate_vol", type="volume", target="solid_plate");
  }
  exports {
    tessellate(target="solid_plate", chord-tol="0.02", angle-tol="0.05");
  }
}
`;

try {
  const model = cad.cdml(source);
  const check = model.check();          // { openE: 0, nmE: 0, degen: 0, ... }
  const mesh = model.toThreeData();     // Float32Array positions/normals, Uint32Array indices
  const stepText = model.toStep();      // Multi-body ISO 10303-21 AP214 STEP
  const stlBytes = model.toStl({ binary: true });
  const pngBytes = model.toImage({ view: 'iso', format: 'png' });
  const svgText = model.toVector({ view: 'iso', format: 'svg' });
  const cutPng = model.toSection({ mode: 'cutaway3d', format: 'png' });
  const sec2d = model.toSection({ mode: '2d', format: 'png' });
  console.log({ openE: check.openE, tris: mesh.triangleCount, stepLen: stepText.length, stlBytes: stlBytes.byteLength, pngBytes: pngBytes.byteLength, svgLen: svgText.length, cutBytes: cutPng.byteLength, secBytes: sec2d.byteLength });
  cad.clear();
} finally {
  cad.dispose();
}
```

#### Declarative `cdml()` Builder Coverage (`@open-cad/core`)

Both JS/TS (`camelCase` and `snake_case` aliases) and Python expose full CDML v1.1 coverage in declaration order:

- **Header, Imports & Definitions:** `importDoc`, `var` (`min`, `max`, `step`, `unit`, `visibility`, `public`, `private`), `expr`, `assertRule` (`<assert>`), `material` (`.prop()`), `fieldSlot`.
- **Charts & Sketches:** `chart` (`.vec3()`, `.residual()`, `.plane()`), `chartXY`, `sketch` (`.point2d()`, `.scalar()`, `.wire()`, `.polyline()`, `.nurbsCurve()`, `.paramCurve()`, `.line()`, `.residual()`).
- **Equation Objects & Regions:** `surface`, `curve` (`curve3d`), `point`, `region` (`.andGroup()`, `.orGroup()`, `.ineq()`).
- **B-Rep, Implicit, CSG & Assemblies:**
  - `brep(id, { material, region })`: `.sweep()` (`.translate()`, `.rotate()`, `.scale()`, `.twist()`, `.section()`), `.sweepExtrude()`, `.loft()` (`.section()`), `.solidExtrude()`, `.solidRevolve()`, `.fillet()`.
  - `implicit(id, { region })`: `.domain()`, `.define()`, `.field()`.
  - `csg(id)`: `.boolean()`, `.union()`, `.subtract()`, `.intersect()`.
  - `repeat`, `compose`, `assembly` (`<part>`, `<instance>`, `<mate-connector>`, `<mate>`), `sectionView`, `probe`, `exportTessellate`, `exportStep`, `exportStl`.

## 3. Python SDK (`wasmtime`)

### 3.1 Installation

```bash
pip install "git+https://github.com/hassaanmaqsood/opencad.git#subdirectory=bindings/python"
```

### 3.2 Canonical Python Session Lifecycle

```python
import opencad as cad

source = """
cdml(version="1.1", units="mm") {
  defs {
    var(id="width", value="80.0", min="40.0", max="120.0");
    var(id="height", value="20.0");
    var(id="radius", value="10.0");
    expr(id="hw", expr="width * 0.5");
  }
  body {
    sketch(id="sk1", chart="XY") {
      wire(id="w_out", closed="true", role="outer") {
        polyline(pts="-hw -25; hw -25; hw 25; -hw 25");
      }
      wire(id="w_hole", closed="true", role="hole") {
        param-curve(id="c_hole", param="t", domain="0 1",
          u-expr="radius * cos(2 * PI * t)", v-expr="radius * sin(2 * PI * t)");
      }
    }
    brep(id="b1") {
      sweep(id="sw1", sketch="sk1", cap-ends="true") {
        trajectory { translate(x="0", y="0", z-expr="height * v"); }
      }
    }
    probe(id="vol", type="volume", target="b1");
  }
  exports { tessellate(target="b1", chord-tol="0.02", angle-tol="0.05"); }
}
"""

with cad.OpenCad(config={"eval_fuel_limit": 50_000_000}) as engine:
    model = engine.cdml(source)
    check = model.check()
    assert check["openE"] == 0 and check["nmE"] == 0
    step_string = model.to_step()
    stl_bytes = model.to_stl(binary=True)
    cutaway_png = model.to_section(mode="cutaway3d", format="png")
    engine.clear()
```

## 4. Rust Crate (`bindings/rust`)

Install from the `dist` branch with `--features wasmtime`:

```bash
cargo add opencad --git https://github.com/hassaanmaqsood/opencad --branch dist --features wasmtime
```

```rust
use opencad::{OpenCad, CAD_CORE_WASM};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    println!("Embedded WASM size: {} bytes", CAD_CORE_WASM.len());
    let mut cad = OpenCad::initialize(Some(r#"{"eval_fuel_limit":50000000}"#))?;
    cad.cdml(cdml_source)?;
    let step_ap214 = cad.export_step()?;
    let stl_binary = cad.export_stl(true)?;
    println!("STEP bytes: {}, STL bytes: {}", step_ap214.len(), stl_binary.len());
    cad.clear();
    Ok(())
}
```

## 5. Web Component (`<opencad-viewer>`) and Iframe Embed

### 5.1 Iframe Studio Embed
```html
<iframe
  src="https://hassaanmaqsood.github.io/opencad/studio/?embed=true&src=/opencad/examples/aerospace/tpms_rib_bracket.cdml&gui=true"
  width="100%"
  height="500"
  style="border: 0;"
  loading="lazy"
  title="OpenCAD 3D Viewer">
</iframe>
```

### 5.2 Custom Web Component
```html
<script type="module" src="https://cdn.jsdelivr.net/gh/hassaanmaqsood/opencad@dist/opencad-element.mjs"></script>
<opencad-viewer
  src="https://raw.githubusercontent.com/hassaanmaqsood/opencad/main/examples/aerospace/tpms_rib_bracket.cdml"
  data-gui="true"
  data-gui-vars="flange_w,flange_h,bore_r"
  data-gui-exports="step,stl"
  style="width: 100%; height: 480px; display: block;">
</opencad-viewer>
```
