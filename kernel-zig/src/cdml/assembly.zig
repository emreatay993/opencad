const std = @import("std");
const c_abi = @import("../c_abi.zig");
const config = @import("../config.zig");
const memory = @import("../memory.zig");
const surface_brep = @import("../surface_brep.zig");
const tess_export = @import("../tess_export.zig");
const autodiff = @import("../autodiff.zig");
const assembly_solver = @import("../solver/assembly_solver.zig");
const Vec3 = @import("../math/vec3.zig").Vec3;
const Vec3d = surface_brep.Vec3d;
const xml = @import("xml.zig");
const types = @import("types.zig");
const evaluator = @import("evaluator.zig");

pub const XmlNode = xml.XmlNode;
pub const DocumentEvaluator = evaluator.DocumentEvaluator;

// ============================================================================
// 4x4 Column-Major Affine Transform Math
// ============================================================================

pub fn mat4Identity() [16]f32 {
    return .{
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1,
    };
}

pub fn isMat4Identity(m: [16]f32) bool {
    const id = mat4Identity();
    for (0..16) |k| {
        if (@abs(m[k] - id[k]) > 1e-6) return false;
    }
    return true;
}

pub fn mat4Translate(tx: f64, ty: f64, tz: f64) [16]f32 {
    return .{
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        @floatCast(tx), @floatCast(ty), @floatCast(tz), 1,
    };
}

pub fn mat4Scale(sx: f64, sy: f64, sz: f64) [16]f32 {
    return .{
        @floatCast(sx), 0, 0, 0,
        0, @floatCast(sy), 0, 0,
        0, 0, @floatCast(sz), 0,
        0, 0, 0, 1,
    };
}

pub fn mat4RotateAxisAngle(ax_in: f64, ay_in: f64, az_in: f64, rad: f64) [16]f32 {
    const len = @sqrt(ax_in * ax_in + ay_in * ay_in + az_in * az_in);
    if (len < 1e-12 or @abs(rad) < 1e-12) return mat4Identity();
    const x = ax_in / len;
    const y = ay_in / len;
    const z = az_in / len;
    const c = @cos(rad);
    const s = @sin(rad);
    const t = 1.0 - c;

    return .{
        // col 0
        @floatCast(t * x * x + c),
        @floatCast(t * x * y + s * z),
        @floatCast(t * x * z - s * y),
        0,
        // col 1
        @floatCast(t * x * y - s * z),
        @floatCast(t * y * y + c),
        @floatCast(t * y * z + s * x),
        0,
        // col 2
        @floatCast(t * x * z + s * y),
        @floatCast(t * y * z - s * x),
        @floatCast(t * z * z + c),
        0,
        // col 3
        0, 0, 0, 1,
    };
}

pub fn mat4Mul(a: [16]f32, b: [16]f32) [16]f32 {
    var out: [16]f32 = undefined;
    for (0..4) |col| {
        for (0..4) |row| {
            var sum: f64 = 0.0;
            for (0..4) |k| {
                sum += @as(f64, a[k * 4 + row]) * @as(f64, b[col * 4 + k]);
            }
            out[col * 4 + row] = @floatCast(sum);
        }
    }
    return out;
}

// ============================================================================
// Data Structures
// ============================================================================

pub const RepeatPattern = struct {
    id: []u8,
    ref_id: []u8,
    ref_solid_h: u64,
    transforms: std.ArrayList([16]f32),

    pub fn deinit(self: *RepeatPattern, alloc: std.mem.Allocator) void {
        alloc.free(self.id);
        alloc.free(self.ref_id);
        self.transforms.deinit(alloc);
    }
};

pub const AssemblyInstanceRecord = struct {
    instance_id: u32,
    part_index: u16,
    proto_index: u32,
    id: []u8,
    group_id: []u8,
    ref_id: []u8,
    solid_handle: u64,
    material_id: []u8,
    color: []u8,
    grounded: bool,
    base_transform: [16]f32,
    active_transform: [16]f32,
    volume_mm3: f64,
    mass_g: ?f64,
    bbox_min: [3]f64,
    bbox_max: [3]f64,

    pub fn deinit(self: *AssemblyInstanceRecord, alloc: std.mem.Allocator) void {
        alloc.free(self.id);
        alloc.free(self.group_id);
        alloc.free(self.ref_id);
        alloc.free(self.material_id);
        alloc.free(self.color);
    }
};

pub const AssemblyMateRecord = struct {
    id: []u8,
    mate_type: []u8,
    a: []u8,
    b: []u8,
    value: f64,
    anti_aligned: bool,

    pub fn deinit(self: *AssemblyMateRecord, alloc: std.mem.Allocator) void {
        alloc.free(self.id);
        alloc.free(self.mate_type);
        alloc.free(self.a);
        alloc.free(self.b);
    }
};

pub const AssemblyState = struct {
    active: bool = false,
    assembly_id: ?[]u8 = null,
    compound_solid_h: u64 = 0,
    solve_state: c_abi.CadSolveState = .Solved,
    total_dof: u32 = 0,
    iterations: u32 = 0,
    max_residual: f64 = 0.0,
    explode_factor: f32 = 0.0,
    instances: std.ArrayList(AssemblyInstanceRecord) = .empty,
    mates: std.ArrayList(AssemblyMateRecord) = .empty,
    trails: std.ArrayList(c_abi.CadExplodeTrailLine) = .empty,
    bom_json_buf: ?[]u8 = null,
    assembly_json_buf: ?[]u8 = null,

    pub fn reset(self: *AssemblyState, alloc: std.mem.Allocator) void {
        self.active = false;
        if (self.assembly_id) |aid| {
            alloc.free(aid);
            self.assembly_id = null;
        }
        self.compound_solid_h = 0;
        self.solve_state = .Solved;
        self.total_dof = 0;
        self.iterations = 0;
        self.max_residual = 0.0;
        self.explode_factor = 0.0;
        for (self.instances.items) |*inst| inst.deinit(alloc);
        self.instances.clearRetainingCapacity();
        for (self.mates.items) |*m| m.deinit(alloc);
        self.mates.clearRetainingCapacity();
        self.trails.clearRetainingCapacity();
        if (self.bom_json_buf) |b| {
            alloc.free(b);
            self.bom_json_buf = null;
        }
        if (self.assembly_json_buf) |b| {
            alloc.free(b);
            self.assembly_json_buf = null;
        }
    }

    pub fn deinit(self: *AssemblyState, alloc: std.mem.Allocator) void {
        self.reset(alloc);
        self.instances.deinit(alloc);
        self.mates.deinit(alloc);
        self.trails.deinit(alloc);
    }
};

// ============================================================================
// XML Transform & Attribute Helpers
// ============================================================================

fn parseVec3Attr(ev: *DocumentEvaluator, raw: []const u8, default_v: [3]f64) [3]f64 {
    var out = default_v;
    var it = std.mem.tokenizeAny(u8, raw, " \t\r\n,");
    var idx: usize = 0;
    while (it.next()) |tok| : (idx += 1) {
        if (idx >= 3) break;
        out[idx] = ev.evaluateExpression(tok, .residual) catch default_v[idx];
    }
    return out;
}

fn evalTransformStep(ev: *DocumentEvaluator, node: *const XmlNode) [16]f32 {
    if (std.mem.eql(u8, node.tag, "translate")) {
        const tx = if (node.getAttr("x-expr") orelse node.getAttr("x")) |s| (ev.evaluateExpression(s, .residual) catch 0.0) else 0.0;
        const ty = if (node.getAttr("y-expr") orelse node.getAttr("y")) |s| (ev.evaluateExpression(s, .residual) catch 0.0) else 0.0;
        const tz = if (node.getAttr("z-expr") orelse node.getAttr("z")) |s| (ev.evaluateExpression(s, .residual) catch 0.0) else 0.0;
        return mat4Translate(tx, ty, tz);
    }
    if (std.mem.eql(u8, node.tag, "rotate")) {
        const axis = if (node.getAttr("axis")) |s| parseVec3Attr(ev, s, .{ 0, 0, 1 }) else [3]f64{ 0, 0, 1 };
        var rad: f64 = 0.0;
        if (node.getAttr("angle-deg") orelse node.getAttr("deg")) |s| {
            rad = (ev.evaluateExpression(s, .residual) catch 0.0) * (std.math.pi / 180.0);
        } else if (node.getAttr("angle-rad") orelse node.getAttr("angle-expr") orelse node.getAttr("angle")) |s| {
            const val = ev.evaluateExpression(s, .residual) catch 0.0;
            const unit = node.getAttr("unit") orelse "";
            rad = if (std.ascii.eqlIgnoreCase(unit, "deg")) val * (std.math.pi / 180.0) else val;
        }
        return mat4RotateAxisAngle(axis[0], axis[1], axis[2], rad);
    }
    if (std.mem.eql(u8, node.tag, "scale")) {
        if (node.getAttr("factor") orelse node.getAttr("s")) |s| {
            const f = ev.evaluateExpression(s, .residual) catch 1.0;
            return mat4Scale(f, f, f);
        }
        const sx = if (node.getAttr("x-expr") orelse node.getAttr("x")) |s| (ev.evaluateExpression(s, .residual) catch 1.0) else 1.0;
        const sy = if (node.getAttr("y-expr") orelse node.getAttr("y")) |s| (ev.evaluateExpression(s, .residual) catch 1.0) else 1.0;
        const sz = if (node.getAttr("z-expr") orelse node.getAttr("z")) |s| (ev.evaluateExpression(s, .residual) catch 1.0) else 1.0;
        return mat4Scale(sx, sy, sz);
    }
    if (std.mem.eql(u8, node.tag, "transform")) {
        return evalNodeTransform(ev, node);
    }
    return mat4Identity();
}

pub fn evalNodeTransform(ev: *DocumentEvaluator, node: *const XmlNode) [16]f32 {
    var m = mat4Identity();

    // 1. Attribute shorthands on the node itself (applied in T * R * S order)
    if (node.getAttr("translate")) |s| {
        const v = parseVec3Attr(ev, s, .{ 0, 0, 0 });
        m = mat4Mul(m, mat4Translate(v[0], v[1], v[2]));
    }
    if (node.getAttr("rotate")) |s| {
        const deg = parseVec3Attr(ev, s, .{ 0, 0, 0 });
        const d2r = std.math.pi / 180.0;
        if (@abs(deg[2]) > 1e-9) m = mat4Mul(m, mat4RotateAxisAngle(0, 0, 1, deg[2] * d2r));
        if (@abs(deg[1]) > 1e-9) m = mat4Mul(m, mat4RotateAxisAngle(0, 1, 0, deg[1] * d2r));
        if (@abs(deg[0]) > 1e-9) m = mat4Mul(m, mat4RotateAxisAngle(1, 0, 0, deg[0] * d2r));
    }
    if (node.getAttr("scale")) |s| {
        var it = std.mem.tokenizeAny(u8, s, " \t\r\n,");
        const first = if (it.next()) |t| (ev.evaluateExpression(t, .residual) catch 1.0) else 1.0;
        const second = if (it.next()) |t| (ev.evaluateExpression(t, .residual) catch first) else first;
        const third = if (it.next()) |t| (ev.evaluateExpression(t, .residual) catch first) else first;
        m = mat4Mul(m, mat4Scale(first, second, third));
    }

    // 2. Child transform tags (<transform>, <translate>, <rotate>, <scale>)
    // Applied left-to-right so `<rotate .../><translate .../>` puts a bolt at radius R then orbits it!
    for (node.children.items) |ch| {
        if (std.mem.eql(u8, ch.tag, "translate") or
            std.mem.eql(u8, ch.tag, "rotate") or
            std.mem.eql(u8, ch.tag, "scale") or
            std.mem.eql(u8, ch.tag, "transform"))
        {
            const step = evalTransformStep(ev, ch);
            m = mat4Mul(m, step);
        }
    }
    return m;
}

const BBox3 = struct { min: [3]f64, max: [3]f64 };

fn computeTransformedBBox(solid: *const surface_brep.BRepSolid, mat: [16]f32) BBox3 {
    if (solid.vertices.items.len == 0) {
        return .{ .min = .{ 0, 0, 0 }, .max = .{ 0, 0, 0 } };
    }
    var bmin = [3]f64{ 1e30, 1e30, 1e30 };
    var bmax = [3]f64{ -1e30, -1e30, -1e30 };
    for (solid.vertices.items) |v| {
        const w = surface_brep.BRepSolid.transformPointMat4(mat, v);
        bmin[0] = @min(bmin[0], w.x);
        bmin[1] = @min(bmin[1], w.y);
        bmin[2] = @min(bmin[2], w.z);
        bmax[0] = @max(bmax[0], w.x);
        bmax[1] = @max(bmax[1], w.y);
        bmax[2] = @max(bmax[2], w.z);
    }
    return .{ .min = bmin, .max = bmax };
}

fn lookupMaterialMassG(ev: *const DocumentEvaluator, mat_id: []const u8, vol_mm3: f64) ?f64 {
    if (mat_id.len == 0) return null;
    for (ev.materials.items) |*m| {
        if (std.mem.eql(u8, m.id, mat_id)) {
            if (m.getDensityGCm3()) |rho| {
                return (vol_mm3 / 1000.0) * rho;
            }
        }
    }
    return null;
}

fn lookupMaterialColor(ev: *const DocumentEvaluator, mat_id: []const u8) []const u8 {
    if (mat_id.len == 0) return "";
    for (ev.materials.items) |*m| {
        if (std.mem.eql(u8, m.id, mat_id)) return m.color;
    }
    return "";
}

fn replaceSolidHandle(ev: *DocumentEvaluator, key: []const u8, new_h: u64) void {
    if (ev.solids.get(key)) |old_h| {
        if (old_h != 0 and old_h != new_h) {
            var referenced_elsewhere = false;
            var it = ev.solids.iterator();
            while (it.next()) |entry| {
                if (!std.mem.eql(u8, entry.key_ptr.*, key) and entry.value_ptr.* == old_h) {
                    referenced_elsewhere = true;
                    break;
                }
            }
            if (!referenced_elsewhere) {
                surface_brep.solid_free(old_h);
            }
        }
    }
    ev.solids.put(key, new_h) catch {};
}

fn buildCompoundFromInstances(instances: []const AssemblyInstanceRecord) !u64 {
    const p_alloc = memory.persistent_allocator;
    var compound = surface_brep.BRepSolid.init(p_alloc, 0);
    errdefer compound.deinit();

    var total_shells: usize = 0;
    for (instances) |inst| {
        const src = tess_export.getSolidMesh(inst.solid_handle) orelse continue;
        try compound.appendTransformedMesh(src, inst.active_transform, inst.part_index);
        total_shells += @max(@as(usize, 1), src.shells);
    }
    compound.shells = @max(@as(usize, 1), total_shells);
    return try surface_brep.registerImportedBrep(compound);
}

fn rebuildCompoundInPlace(solid_h: u64, instances: []const AssemblyInstanceRecord) !void {
    const dst = surface_brep.solid_brep_store.getPtr(solid_h) orelse return;
    dst.invalidateBvh();
    dst.vertices.clearRetainingCapacity();
    dst.normals.clearRetainingCapacity();
    dst.indices.clearRetainingCapacity();
    dst.triangle_to_topo_id.clearRetainingCapacity();
    dst.triangle_curvatures.clearRetainingCapacity();
    dst.triangle_part_ids.clearRetainingCapacity();

    var total_shells: usize = 0;
    for (instances) |inst| {
        const src = tess_export.getSolidMesh(inst.solid_handle) orelse continue;
        try dst.appendTransformedMesh(src, inst.active_transform, inst.part_index);
        total_shells += @max(@as(usize, 1), src.shells);
    }
    dst.shells = @max(@as(usize, 1), total_shells);
}

// ============================================================================
// <repeat> Evaluation
// ============================================================================

pub fn evaluateRepeatNode(ev: *DocumentEvaluator, node: *const XmlNode) u32 {
    const alloc = ev.allocator;
    const rep_id = node.getAttr("id") orelse "repeat";
    const ref_id = node.getAttr("ref") orelse "";
    const ref_h = ev.solids.get(ref_id) orelse {
        evaluator.setDiagnostic(types.ERR_UNDEFINED_REF, rep_id, "Repeat references undefined solid ID", node.line);
        return types.ERR_UNDEFINED_REF;
    };
    const src_mesh = tess_export.getSolidMesh(ref_h) orelse {
        evaluator.setDiagnostic(types.ERR_UNDEFINED_REF, rep_id, "Repeat target solid has no mesh", node.line);
        return types.ERR_UNDEFINED_REF;
    };

    const count_raw = if (node.getAttr("count")) |cs|
        (ev.evaluateExpression(cs, .residual) catch 1.0)
    else
        1.0;
    const count: usize = @intCast(std.math.clamp(@as(i64, @intFromFloat(@round(count_raw))), 1, 256));
    const loop_var = node.getAttr("var") orelse "i";

    const had_prev_var = ev.vars.get(loop_var);
    const had_prev_const = ev.const_values.get(loop_var);
    const temp_slot: u32 = @intCast(ev.vars.count() + ev.exprs.count());

    var pattern = RepeatPattern{
        .id = alloc.dupe(u8, rep_id) catch return types.ERR_XML_SYNTAX,
        .ref_id = alloc.dupe(u8, ref_id) catch return types.ERR_XML_SYNTAX,
        .ref_solid_h = ref_h,
        .transforms = .empty,
    };
    errdefer pattern.deinit(alloc);

    const p_alloc = memory.persistent_allocator;
    var compound = surface_brep.BRepSolid.init(p_alloc, 0);
    errdefer compound.deinit();

    for (0..count) |iter_idx| {
        if (!config.consumeFuel(1)) {
            evaluator.setDiagnostic(types.ERR_FUEL_EXCEEDED, rep_id, "Fuel limit exceeded during <repeat>", node.line);
            return types.ERR_FUEL_EXCEEDED;
        }
        const f_i: f64 = @floatFromInt(iter_idx);
        ev.vars.put(loop_var, .{ .id = loop_var, .value = f_i, .slot = if (had_prev_var) |pv| pv.slot else temp_slot }) catch {};
        ev.const_values.put(loop_var, f_i) catch {};

        const mat = evalNodeTransform(ev, node);
        pattern.transforms.append(alloc, mat) catch return types.ERR_XML_SYNTAX;
        compound.appendTransformedMesh(src_mesh, mat, @intCast(iter_idx)) catch return types.ERR_XML_SYNTAX;
    }

    // Restore loop variable cleanly
    if (had_prev_var) |pv| {
        ev.vars.put(loop_var, pv) catch {};
    } else {
        _ = ev.vars.remove(loop_var);
    }
    if (had_prev_const) |pc| {
        ev.const_values.put(loop_var, pc) catch {};
    } else {
        _ = ev.const_values.remove(loop_var);
    }

    compound.shells = @max(@as(usize, 1), count * @max(@as(usize, 1), src_mesh.shells));
    const compound_h = surface_brep.registerImportedBrep(compound) catch return types.ERR_XML_SYNTAX;

    // Replace existing repeat pattern with same id if present
    for (ev.repeat_patterns.items, 0..) |*existing, idx| {
        if (std.mem.eql(u8, existing.id, rep_id)) {
            existing.deinit(alloc);
            ev.repeat_patterns.items[idx] = pattern;
            replaceSolidHandle(ev, rep_id, compound_h);
            ev.active_solid_h = compound_h;
            return types.CDML_OK;
        }
    }
    ev.repeat_patterns.append(alloc, pattern) catch return types.ERR_XML_SYNTAX;
    replaceSolidHandle(ev, rep_id, compound_h);
    if (ev.solid_materials.get(ref_id)) |mid| {
        ev.solid_materials.put(rep_id, mid) catch {};
    }
    ev.active_solid_h = compound_h;
    return types.CDML_OK;
}

// ============================================================================
// <compose> Evaluation (Multi-Layer Preservation)
// ============================================================================

pub fn evaluateComposeNode(ev: *DocumentEvaluator, node: *const XmlNode) u32 {
    const alloc = ev.allocator;
    const comp_id = node.getAttr("id") orelse "compose";

    ev.assembly_state.reset(alloc);
    ev.assembly_state.assembly_id = alloc.dupe(u8, comp_id) catch return types.ERR_XML_SYNTAX;

    var proto_handles: std.ArrayList(u64) = .empty;
    defer proto_handles.deinit(alloc);

    var part_idx: u16 = 0;
    for (node.children.items) |layer| {
        if (!std.mem.eql(u8, layer.tag, "layer")) continue;
        const role = layer.getAttr("role") orelse "shell";
        const ref_id = layer.getAttr("ref") orelse "";
        if (std.mem.eql(u8, role, "void")) continue;
        const sh = ev.solids.get(ref_id) orelse continue;
        const src = tess_export.getSolidMesh(sh) orelse continue;

        const mat = evalNodeTransform(ev, layer);
        const mat_id = layer.getAttr("material") orelse (ev.solid_materials.get(ref_id) orelse "");
        const col = layer.getAttr("color") orelse lookupMaterialColor(ev, mat_id);
        const vol = src.computeEnclosedVolume();
        const mass = lookupMaterialMassG(ev, mat_id, vol);
        const bb = computeTransformedBBox(src, mat);

        const proto_idx: u32 = blk: {
            for (proto_handles.items, 0..) |ph, pi| {
                if (ph == sh) break :blk @intCast(pi);
            }
            const next: u32 = @intCast(proto_handles.items.len);
            proto_handles.append(alloc, sh) catch {};
            break :blk next;
        };

        const lid = layer.getAttr("id") orelse ref_id;
        ev.assembly_state.instances.append(alloc, .{
            .instance_id = @as(u32, part_idx) + 1,
            .part_index = part_idx,
            .proto_index = proto_idx,
            .id = alloc.dupe(u8, lid) catch return types.ERR_XML_SYNTAX,
            .group_id = alloc.dupe(u8, lid) catch return types.ERR_XML_SYNTAX,
            .ref_id = alloc.dupe(u8, ref_id) catch return types.ERR_XML_SYNTAX,
            .solid_handle = sh,
            .material_id = alloc.dupe(u8, mat_id) catch return types.ERR_XML_SYNTAX,
            .color = alloc.dupe(u8, col) catch return types.ERR_XML_SYNTAX,
            .grounded = part_idx == 0,
            .base_transform = mat,
            .active_transform = mat,
            .volume_mm3 = vol,
            .mass_g = mass,
            .bbox_min = bb.min,
            .bbox_max = bb.max,
        }) catch return types.ERR_XML_SYNTAX;
        part_idx += 1;
    }

    if (ev.assembly_state.instances.items.len == 0) {
        return types.CDML_OK;
    }

    // Fast zero-copy path: single non-void layer at identity transform (e.g. CDML §14 <compose> shell+void)
    // avoids duplicating huge hybrid B-Rep/TPMS meshes in constrained WASM linear memory.
    if (ev.assembly_state.instances.items.len == 1 and isMat4Identity(ev.assembly_state.instances.items[0].active_transform)) {
        const only_h = ev.assembly_state.instances.items[0].solid_handle;
        ev.assembly_state.reset(alloc);
        ev.solids.put(comp_id, only_h) catch {};
        ev.active_solid_h = only_h;
        return types.CDML_OK;
    }

    const compound_h = buildCompoundFromInstances(ev.assembly_state.instances.items) catch {
        evaluator.setDiagnostic(types.ERR_FUEL_EXCEEDED, comp_id, "Out of memory building multi-layer <compose> solid", node.line);
        return types.ERR_FUEL_EXCEEDED;
    };
    ev.assembly_state.active = true;
    ev.assembly_state.compound_solid_h = compound_h;
    replaceSolidHandle(ev, comp_id, compound_h);
    ev.active_solid_h = compound_h;

    rebuildAssemblyJsonBuffers(ev);
    return types.CDML_OK;
}

// ============================================================================
// <assembly> Evaluation (Parts, Mate Connectors, Mates, Solver, Probes, BOM)
// ============================================================================

const MateConnectorDef = struct {
    id: []const u8,
    instance_id: u32,
    ref: assembly_solver.EntityRef,
};

fn parseMateType(s: []const u8) ?c_abi.CadAssemblyMateType {
    if (std.ascii.eqlIgnoreCase(s, "coincident")) return .Coincident;
    if (std.ascii.eqlIgnoreCase(s, "concentric")) return .Concentric;
    if (std.ascii.eqlIgnoreCase(s, "parallel")) return .Parallel;
    if (std.ascii.eqlIgnoreCase(s, "distance")) return .Distance;
    if (std.ascii.eqlIgnoreCase(s, "angle")) return .Angle;
    if (std.ascii.eqlIgnoreCase(s, "gear")) return .Gear;
    if (std.ascii.eqlIgnoreCase(s, "rack-pinion") or std.ascii.eqlIgnoreCase(s, "rackpinion")) return .RackPinion;
    if (std.ascii.eqlIgnoreCase(s, "screw")) return .Screw;
    if (std.ascii.eqlIgnoreCase(s, "cam")) return .Cam;
    return null;
}

fn resolveFacePredicateRef(ev: *DocumentEvaluator, solid_h: u64, pred_str: []const u8) ?assembly_solver.EntityRef {
    const mesh = tess_export.getSolidMesh(solid_h) orelse return null;
    var pred = autodiff.compileExpressionFull(ev.allocator, pred_str, .predicate, null, &ev.const_values, null) catch return null;
    defer pred.deinit();

    const tri_count = mesh.indices.items.len / 3;
    var sum_p = Vec3d.init(0, 0, 0);
    var sum_n = Vec3d.init(0, 0, 0);
    var sum_a: f64 = 0.0;

    for (0..tri_count) |t| {
        const idx0 = mesh.indices.items[t * 3 + 0];
        const idx1 = mesh.indices.items[t * 3 + 1];
        const idx2 = mesh.indices.items[t * 3 + 2];
        const p0 = mesh.vertices.items[idx0];
        const p1 = mesh.vertices.items[idx1];
        const p2 = mesh.vertices.items[idx2];
        const e1 = p1.sub(p0);
        const e2 = p2.sub(p0);
        const cr = e1.cross(e2);
        const area = 0.5 * cr.length();
        if (area < 1e-12) continue;
        const nrm = cr.normalize();
        const c = p0.add(p1).add(p2).scale(1.0 / 3.0);
        const tang = e1.normalize();
        const curv = mesh.getCurvature(t);
        if (t < mesh.triangle_to_topo_id.items.len) {
            autodiff.setCurrentTopoId(mesh.triangle_to_topo_id.items[t]);
        }
        const vars = [15]f64{
            c.x, c.y, c.z, nrm.x, nrm.y, nrm.z, tang.x, tang.y, tang.z,
            curv.k_min, curv.k_max, curv.k_gauss, curv.k_mean, area, e1.length(),
        };
        if (pred.evalScalar(&vars) != 0.0) {
            sum_p = sum_p.add(c.scale(area));
            sum_n = sum_n.add(nrm.scale(area));
            sum_a += area;
        }
    }
    if (sum_a <= 1e-12) return null;
    const avg_p = sum_p.scale(1.0 / sum_a);
    const avg_n = if (sum_n.length() > 1e-9) sum_n.normalize() else Vec3d.init(0, 0, 1);
    return .{
        .point = Vec3.init(@floatCast(avg_p.x), @floatCast(avg_p.y), @floatCast(avg_p.z)),
        .direction = Vec3.init(@floatCast(avg_n.x), @floatCast(avg_n.y), @floatCast(avg_n.z)),
    };
}

fn findPartInstanceByName(instances: []const AssemblyInstanceRecord, name: []const u8) ?usize {
    for (instances, 0..) |inst, idx| {
        if (std.mem.eql(u8, inst.id, name)) return idx;
    }
    for (instances, 0..) |inst, idx| {
        if (std.mem.eql(u8, inst.group_id, name)) return idx;
    }
    return null;
}

fn resolveMateEndpoint(
    endpoint: []const u8,
    connectors: *const std.StringHashMap(MateConnectorDef),
    instances: []const AssemblyInstanceRecord,
) ?struct { instance_id: u32, ref: assembly_solver.EntityRef } {
    if (connectors.get(endpoint)) |mc| {
        return .{ .instance_id = mc.instance_id, .ref = mc.ref };
    }
    // Check "part:selector" form
    if (std.mem.indexOfScalar(u8, endpoint, ':')) |colon| {
        const part_name = std.mem.trim(u8, endpoint[0..colon], " \t");
        const sel = std.mem.trim(u8, endpoint[colon + 1 ..], " \t");
        const idx = findPartInstanceByName(instances, part_name) orelse return null;
        const inst = instances[idx];
        const r = assembly_solver.resolveNamedFaceRef(inst.solid_handle, sel) orelse
            assembly_solver.EntityRef{ .point = Vec3.init(0, 0, 0), .direction = Vec3.init(0, 0, 1) };
        return .{ .instance_id = inst.instance_id, .ref = r };
    }
    if (findPartInstanceByName(instances, endpoint)) |idx| {
        const inst = instances[idx];
        const r = assembly_solver.resolveNamedFaceRef(inst.solid_handle, "axis") orelse
            assembly_solver.EntityRef{ .point = Vec3.init(0, 0, 0), .direction = Vec3.init(0, 0, 1) };
        return .{ .instance_id = inst.instance_id, .ref = r };
    }
    return null;
}

pub fn evaluateAssemblyNode(ev: *DocumentEvaluator, node: *const XmlNode) u32 {
    const alloc = ev.allocator;
    const asm_id = node.getAttr("id") orelse "assembly";

    ev.assembly_state.reset(alloc);
    ev.assembly_state.assembly_id = alloc.dupe(u8, asm_id) catch return types.ERR_XML_SYNTAX;

    var proto_handles: std.ArrayList(u64) = .empty;
    defer proto_handles.deinit(alloc);

    var part_idx: u16 = 0;

    // 1. Collect <part> instances (including pattern="<repeat_id>" expansion)
    for (node.children.items) |child| {
        if (!std.mem.eql(u8, child.tag, "part")) continue;
        const pid = child.getAttr("id") orelse "part";
        const ref_id = child.getAttr("ref") orelse "";
        const grounded = if (child.getAttr("grounded")) |g|
            (std.mem.eql(u8, g, "true") or std.mem.eql(u8, g, "1"))
        else
            false;
        const part_mat_id = child.getAttr("material") orelse (ev.solid_materials.get(ref_id) orelse "");
        const part_color = child.getAttr("color") orelse lookupMaterialColor(ev, part_mat_id);
        const part_xfm = evalNodeTransform(ev, child);

        if (child.getAttr("pattern")) |pat_id| {
            var found_pat: ?*const RepeatPattern = null;
            for (ev.repeat_patterns.items) |*rp| {
                if (std.mem.eql(u8, rp.id, pat_id)) {
                    found_pat = rp;
                    break;
                }
            }
            const rp = found_pat orelse {
                evaluator.setDiagnostic(types.ERR_UNDEFINED_REF, pid, "Assembly part pattern references undefined <repeat> ID", child.line);
                return types.ERR_UNDEFINED_REF;
            };
            const target_ref = if (ref_id.len > 0) ref_id else rp.ref_id;
            const sh = ev.solids.get(target_ref) orelse rp.ref_solid_h;
            const src = tess_export.getSolidMesh(sh) orelse {
                evaluator.setDiagnostic(types.ERR_UNDEFINED_REF, pid, "Assembly part ref solid has no mesh", child.line);
                return types.ERR_UNDEFINED_REF;
            };

            const proto_idx: u32 = blk: {
                for (proto_handles.items, 0..) |ph, pi| {
                    if (ph == sh) break :blk @intCast(pi);
                }
                const next: u32 = @intCast(proto_handles.items.len);
                proto_handles.append(alloc, sh) catch {};
                break :blk next;
            };

            const vol = src.computeEnclosedVolume();
            const mass = lookupMaterialMassG(ev, part_mat_id, vol);

            for (rp.transforms.items, 0..) |t_mat, ti| {
                const world_m = mat4Mul(part_xfm, t_mat);
                const bb = computeTransformedBBox(src, world_m);
                const inst_name = std.fmt.allocPrint(alloc, "{s}_{d}", .{ pid, ti }) catch return types.ERR_XML_SYNTAX;
                ev.assembly_state.instances.append(alloc, .{
                    .instance_id = @as(u32, part_idx) + 1,
                    .part_index = part_idx,
                    .proto_index = proto_idx,
                    .id = inst_name,
                    .group_id = alloc.dupe(u8, pid) catch return types.ERR_XML_SYNTAX,
                    .ref_id = alloc.dupe(u8, target_ref) catch return types.ERR_XML_SYNTAX,
                    .solid_handle = sh,
                    .material_id = alloc.dupe(u8, part_mat_id) catch return types.ERR_XML_SYNTAX,
                    .color = alloc.dupe(u8, part_color) catch return types.ERR_XML_SYNTAX,
                    .grounded = grounded,
                    .base_transform = world_m,
                    .active_transform = world_m,
                    .volume_mm3 = vol,
                    .mass_g = mass,
                    .bbox_min = bb.min,
                    .bbox_max = bb.max,
                }) catch return types.ERR_XML_SYNTAX;
                part_idx += 1;
            }
            continue;
        }

        const sh = ev.solids.get(ref_id) orelse {
            evaluator.setDiagnostic(types.ERR_UNDEFINED_REF, pid, "Assembly <part> references undefined solid ID", child.line);
            return types.ERR_UNDEFINED_REF;
        };
        const src = tess_export.getSolidMesh(sh) orelse {
            evaluator.setDiagnostic(types.ERR_UNDEFINED_REF, pid, "Assembly <part> solid has no mesh", child.line);
            return types.ERR_UNDEFINED_REF;
        };

        const proto_idx: u32 = blk: {
            for (proto_handles.items, 0..) |ph, pi| {
                if (ph == sh) break :blk @intCast(pi);
            }
            const next: u32 = @intCast(proto_handles.items.len);
            proto_handles.append(alloc, sh) catch {};
            break :blk next;
        };

        const qty_raw = if (child.getAttr("qty")) |qs| (ev.evaluateExpression(qs, .residual) catch 1.0) else 1.0;
        const qty: usize = @intCast(std.math.clamp(@as(i64, @intFromFloat(@round(qty_raw))), 1, 64));
        const vol = src.computeEnclosedVolume();
        const mass = lookupMaterialMassG(ev, part_mat_id, vol);

        for (0..qty) |qi| {
            const inst_name = if (qty == 1)
                (alloc.dupe(u8, pid) catch return types.ERR_XML_SYNTAX)
            else
                (std.fmt.allocPrint(alloc, "{s}_{d}", .{ pid, qi }) catch return types.ERR_XML_SYNTAX);
            const bb = computeTransformedBBox(src, part_xfm);
            ev.assembly_state.instances.append(alloc, .{
                .instance_id = @as(u32, part_idx) + 1,
                .part_index = part_idx,
                .proto_index = proto_idx,
                .id = inst_name,
                .group_id = alloc.dupe(u8, pid) catch return types.ERR_XML_SYNTAX,
                .ref_id = alloc.dupe(u8, ref_id) catch return types.ERR_XML_SYNTAX,
                .solid_handle = sh,
                .material_id = alloc.dupe(u8, part_mat_id) catch return types.ERR_XML_SYNTAX,
                .color = alloc.dupe(u8, part_color) catch return types.ERR_XML_SYNTAX,
                .grounded = grounded,
                .base_transform = part_xfm,
                .active_transform = part_xfm,
                .volume_mm3 = vol,
                .mass_g = mass,
                .bbox_min = bb.min,
                .bbox_max = bb.max,
            }) catch return types.ERR_XML_SYNTAX;
            part_idx += 1;
        }
    }

    if (ev.assembly_state.instances.items.len == 0) {
        evaluator.setDiagnostic(types.ERR_XML_SYNTAX, asm_id, "Assembly contains zero <part> instances", node.line);
        return types.ERR_XML_SYNTAX;
    }

    // 2. Parse <mate-connector> definitions
    var connectors = std.StringHashMap(MateConnectorDef).init(alloc);
    defer connectors.deinit();

    for (node.children.items) |child| {
        if (!std.mem.eql(u8, child.tag, "mate-connector")) continue;
        const mc_id = child.getAttr("id") orelse continue;
        const part_name = child.getAttr("part") orelse continue;
        const p_idx = findPartInstanceByName(ev.assembly_state.instances.items, part_name) orelse {
            evaluator.setDiagnostic(types.ERR_UNDEFINED_REF, mc_id, "Mate connector references undefined assembly part", child.line);
            return types.ERR_UNDEFINED_REF;
        };
        const inst = ev.assembly_state.instances.items[p_idx];

        var eref = assembly_solver.EntityRef{
            .point = Vec3.init(0, 0, 0),
            .direction = Vec3.init(0, 0, 1),
        };
        if (child.getAttr("face-id")) |fid| {
            if (assembly_solver.resolveNamedFaceRef(inst.solid_handle, fid)) |r| eref = r;
        } else if (child.getAttr("face-predicate")) |fp| {
            if (resolveFacePredicateRef(ev, inst.solid_handle, fp)) |r| eref = r;
        }
        if (child.getAttr("origin")) |o_str| {
            const ov = parseVec3Attr(ev, o_str, .{ 0, 0, 0 });
            eref.point = Vec3.init(@floatCast(ov[0]), @floatCast(ov[1]), @floatCast(ov[2]));
        }
        if (child.getAttr("z-axis") orelse child.getAttr("normal") orelse child.getAttr("axis")) |z_str| {
            const zv = parseVec3Attr(ev, z_str, .{ 0, 0, 1 });
            eref.direction = Vec3.init(@floatCast(zv[0]), @floatCast(zv[1]), @floatCast(zv[2])).normalize();
        }
        if (child.getAttr("x-axis")) |x_str| {
            const xv = parseVec3Attr(ev, x_str, .{ 1, 0, 0 });
            eref.x_axis = Vec3.init(@floatCast(xv[0]), @floatCast(xv[1]), @floatCast(xv[2])).normalize();
            eref.has_x_axis = true;
        }

        connectors.put(mc_id, .{
            .id = mc_id,
            .instance_id = inst.instance_id,
            .ref = eref,
        }) catch {};
    }

    // 3. Parse <mate> constraints
    var resolved_mates: std.ArrayList(assembly_solver.ResolvedMate) = .empty;
    defer resolved_mates.deinit(alloc);

    var mate_seq: u32 = 1;
    for (node.children.items) |child| {
        if (!std.mem.eql(u8, child.tag, "mate")) continue;
        const m_id = child.getAttr("id") orelse "mate";
        const m_type_str = child.getAttr("type") orelse "coincident";
        const m_type = parseMateType(m_type_str) orelse {
            evaluator.setDiagnostic(types.ERR_XML_SYNTAX, m_id, "Unknown assembly mate type", child.line);
            return types.ERR_XML_SYNTAX;
        };
        const a_str = child.getAttr("a") orelse "";
        const b_str = child.getAttr("b") orelse "";

        const ep_a = resolveMateEndpoint(a_str, &connectors, ev.assembly_state.instances.items) orelse {
            evaluator.setDiagnostic(types.ERR_UNDEFINED_REF, m_id, "Assembly mate endpoint 'a' could not be resolved", child.line);
            return types.ERR_UNDEFINED_REF;
        };
        const ep_b = resolveMateEndpoint(b_str, &connectors, ev.assembly_state.instances.items) orelse {
            evaluator.setDiagnostic(types.ERR_UNDEFINED_REF, m_id, "Assembly mate endpoint 'b' could not be resolved", child.line);
            return types.ERR_UNDEFINED_REF;
        };

        var param_val: f64 = 0.0;
        if (child.getAttr("value") orelse child.getAttr("ratio") orelse child.getAttr("offset") orelse child.getAttr("lead")) |vs| {
            param_val = ev.evaluateExpression(vs, .residual) catch 0.0;
        } else if (child.getAttr("angle-deg")) |as| {
            param_val = (ev.evaluateExpression(as, .residual) catch 0.0) * (std.math.pi / 180.0);
        } else if (child.getAttr("angle-rad")) |as| {
            param_val = ev.evaluateExpression(as, .residual) catch 0.0;
        }
        const anti = if (child.getAttr("anti-aligned") orelse child.getAttr("flip")) |fl|
            (std.mem.eql(u8, fl, "true") or std.mem.eql(u8, fl, "1"))
        else
            false;

        resolved_mates.append(alloc, .{
            .mate_id = mate_seq,
            .type = m_type,
            .instance1_id = ep_a.instance_id,
            .ref1 = ep_a.ref,
            .instance2_id = ep_b.instance_id,
            .ref2 = ep_b.ref,
            .is_anti_aligned = anti,
            .parameter_value = param_val,
        }) catch return types.ERR_XML_SYNTAX;

        ev.assembly_state.mates.append(alloc, .{
            .id = alloc.dupe(u8, m_id) catch return types.ERR_XML_SYNTAX,
            .mate_type = alloc.dupe(u8, m_type_str) catch return types.ERR_XML_SYNTAX,
            .a = alloc.dupe(u8, a_str) catch return types.ERR_XML_SYNTAX,
            .b = alloc.dupe(u8, b_str) catch return types.ERR_XML_SYNTAX,
            .value = param_val,
            .anti_aligned = anti,
        }) catch return types.ERR_XML_SYNTAX;

        mate_seq += 1;
    }

    // 4. Solve SE(3) rigid-body transforms via AssemblySolver
    const n_inst = ev.assembly_state.instances.items.len;
    const c_instances = alloc.alloc(c_abi.CadAssemblyInstance, n_inst) catch return types.ERR_XML_SYNTAX;
    defer alloc.free(c_instances);
    for (ev.assembly_state.instances.items, 0..) |inst, i| {
        var name_buf: [32]u8 = std.mem.zeroes([32]u8);
        const copy_len = @min(inst.id.len, 31);
        @memcpy(name_buf[0..copy_len], inst.id[0..copy_len]);
        c_instances[i] = .{
            .instance_id = inst.instance_id,
            .solid_handle = inst.solid_handle,
            .is_grounded = if (inst.grounded) 1 else 0,
            .initial_transform = inst.base_transform,
            .name = name_buf,
        };
    }

    const solved_mats = alloc.alloc(f32, n_inst * 16) catch return types.ERR_XML_SYNTAX;
    defer alloc.free(solved_mats);
    var solve_status: c_abi.CadAssemblySolveStatus = std.mem.zeroes(c_abi.CadAssemblySolveStatus);

    var solver_inst = assembly_solver.AssemblySolver.init(alloc);
    const max_iters = @min(@as(u32, 60), config.runtime.max_solver_iterations);
    _ = solver_inst.solveWithRefs(
        c_instances,
        resolved_mates.items,
        max_iters,
        1e-5,
        solved_mats,
        &solve_status,
    ) catch return types.ERR_SKETCH_DIVERGED;

    ev.assembly_state.solve_state = solve_status.solve_state;
    ev.assembly_state.total_dof = solve_status.total_dof;
    ev.assembly_state.iterations = solve_status.iterations;
    ev.assembly_state.max_residual = solve_status.max_residual;

    // Store solved transforms & recompute world bounding boxes
    for (ev.assembly_state.instances.items, 0..) |*inst, i| {
        @memcpy(&inst.base_transform, solved_mats[i * 16 .. (i + 1) * 16]);
        inst.active_transform = inst.base_transform;
        if (tess_export.getSolidMesh(inst.solid_handle)) |src| {
            const bb = computeTransformedBBox(src, inst.active_transform);
            inst.bbox_min = bb.min;
            inst.bbox_max = bb.max;
        }
    }

    // Surface solver metrics in eval telemetry
    ev.last_solver_params = @intCast(n_inst * 6);
    ev.last_solver_residuals = @intCast(resolved_mates.items.len);
    ev.last_solver_dof = @intCast(solve_status.total_dof);
    ev.last_solver_iters = solve_status.iterations;

    if (solve_status.solve_state == .Conflicting or solve_status.solve_state == .OverConstrained) {
        evaluator.setDiagnostic(
            types.WARN_ASSEMBLY_CONFLICT,
            asm_id,
            "Assembly mates are over-constrained or conflicting; using best-fit SE(3) pose",
            node.line,
        );
    }

    // 5. Build world-transformed compound BRepSolid (with triangle_part_ids)
    const compound_h = buildCompoundFromInstances(ev.assembly_state.instances.items) catch return types.ERR_XML_SYNTAX;
    ev.assembly_state.active = true;
    ev.assembly_state.compound_solid_h = compound_h;
    replaceSolidHandle(ev, asm_id, compound_h);
    ev.active_solid_h = compound_h;

    // 6. Optional initial explode attribute
    if (node.getAttr("explode")) |ex_str| {
        const ef = ev.evaluateExpression(ex_str, .residual) catch 0.0;
        if (ef > 0.0) {
            _ = setAssemblyExplode(ev, @floatCast(ef), false);
        }
    }

    // 7. Evaluate nested <probe> nodes inside <assembly> (e.g. min-distance, interference, volume)
    for (node.children.items) |child| {
        if (std.mem.eql(u8, child.tag, "probe")) {
            const st = evaluateAssemblyProbeNode(ev, child);
            if (st != types.CDML_OK) return st;
        }
    }

    rebuildAssemblyJsonBuffers(ev);
    return types.CDML_OK;
}

// ============================================================================
// Assembly Proximity Probes (min-distance & interference)
// ============================================================================

pub fn evaluateAssemblyProbeNode(ev: *DocumentEvaluator, node: *const XmlNode) u32 {
    const id = node.getAttr("id") orelse return types.CDML_OK;
    const p_type = node.getAttr("type") orelse "volume";

    if (std.mem.eql(u8, p_type, "min-distance") or std.mem.eql(u8, p_type, "interference")) {
        const a_name = node.getAttr("a") orelse "";
        const b_name = node.getAttr("b") orelse "";
        const idx_a = findPartInstanceByName(ev.assembly_state.instances.items, a_name) orelse {
            evaluator.setDiagnostic(types.ERR_PROBE_INVALID_TARGET, id, "Assembly probe 'a' part not found", node.line);
            return types.ERR_PROBE_INVALID_TARGET;
        };
        const idx_b = findPartInstanceByName(ev.assembly_state.instances.items, b_name) orelse {
            evaluator.setDiagnostic(types.ERR_PROBE_INVALID_TARGET, id, "Assembly probe 'b' part not found", node.line);
            return types.ERR_PROBE_INVALID_TARGET;
        };
        const inst_a = ev.assembly_state.instances.items[idx_a];
        const inst_b = ev.assembly_state.instances.items[idx_b];
        const solid_a = tess_export.getSolidMesh(inst_a.solid_handle) orelse return types.ERR_PROBE_NO_MATCH;
        const solid_b = tess_export.getSolidMesh(inst_b.solid_handle) orelse return types.ERR_PROBE_NO_MATCH;

        const prox = surface_brep.computeTransformedPairProximity(
            ev.allocator,
            solid_a,
            inst_a.active_transform,
            solid_b,
            inst_b.active_transform,
        ) catch return types.ERR_PROBE_NO_MATCH;

        const val: f64 = if (std.mem.eql(u8, p_type, "interference"))
            (if (prox.interfering) 1.0 else 0.0)
        else
            prox.min_distance;

        ev.probes.put(id, .{
            .id = id,
            .probe_type = p_type,
            .target = a_name,
            .value = val,
        }) catch {};
        autodiff.setProbeValue(id, val) catch {};
        return types.CDML_OK;
    }

    // Fall back to standard solid probe (volume, face-mean, etc.)
    return evaluator.evaluateProbeNodePublic(ev, node);
}

// ============================================================================
// Zero-Re-Eval Assembly Explode
// ============================================================================

pub fn setAssemblyExplode(ev: *DocumentEvaluator, explode_factor_in: f32, retessellate: bool) u32 {
    if (!ev.assembly_state.active or ev.assembly_state.instances.items.len == 0) {
        return types.CDML_OK;
    }
    const alloc = ev.allocator;
    const factor = std.math.clamp(explode_factor_in, 0.0, 4.0);
    ev.assembly_state.explode_factor = factor;

    const n = ev.assembly_state.instances.items.len;
    const base_mats = alloc.alloc([16]f32, n) catch return types.ERR_XML_SYNTAX;
    defer alloc.free(base_mats);
    const centers = alloc.alloc([3]f32, n) catch return types.ERR_XML_SYNTAX;
    defer alloc.free(centers);
    const grounded = alloc.alloc(bool, n) catch return types.ERR_XML_SYNTAX;
    defer alloc.free(grounded);
    const ids = alloc.alloc(u32, n) catch return types.ERR_XML_SYNTAX;
    defer alloc.free(ids);
    const out_mats = alloc.alloc([16]f32, n) catch return types.ERR_XML_SYNTAX;
    defer alloc.free(out_mats);
    const trails_tmp = alloc.alloc(c_abi.CadExplodeTrailLine, n) catch return types.ERR_XML_SYNTAX;
    defer alloc.free(trails_tmp);

    var amin = [3]f64{ 1e30, 1e30, 1e30 };
    var amax = [3]f64{ -1e30, -1e30, -1e30 };
    for (ev.assembly_state.instances.items, 0..) |inst, i| {
        base_mats[i] = inst.base_transform;
        grounded[i] = inst.grounded;
        ids[i] = inst.instance_id;
        const src = tess_export.getSolidMesh(inst.solid_handle);
        const bb: BBox3 = if (src) |s| computeTransformedBBox(s, inst.base_transform) else .{ .min = inst.bbox_min, .max = inst.bbox_max };
        centers[i] = .{
            @floatCast(0.5 * (bb.min[0] + bb.max[0])),
            @floatCast(0.5 * (bb.min[1] + bb.max[1])),
            @floatCast(0.5 * (bb.min[2] + bb.max[2])),
        };
        for (0..3) |k| {
            amin[k] = @min(amin[k], bb.min[k]);
            amax[k] = @max(amax[k], bb.max[k]);
        }
    }
    const span_f64 = @max(amax[0] - amin[0], @max(amax[1] - amin[1], amax[2] - amin[2]));
    var trail_cnt: u32 = 0;

    assembly_solver.explodedViewFromCenters(
        base_mats,
        centers,
        grounded,
        ids,
        @floatCast(@max(10.0, span_f64)),
        factor,
        out_mats,
        trails_tmp,
        &trail_cnt,
    );

    ev.assembly_state.trails.clearRetainingCapacity();
    if (trail_cnt > 0) {
        ev.assembly_state.trails.appendSlice(alloc, trails_tmp[0..trail_cnt]) catch {};
    }

    for (ev.assembly_state.instances.items, 0..) |*inst, i| {
        inst.active_transform = out_mats[i];
        if (tess_export.getSolidMesh(inst.solid_handle)) |src| {
            const bb = computeTransformedBBox(src, inst.active_transform);
            inst.bbox_min = bb.min;
            inst.bbox_max = bb.max;
        }
    }

    if (ev.assembly_state.compound_solid_h != 0) {
        rebuildCompoundInPlace(ev.assembly_state.compound_solid_h, ev.assembly_state.instances.items) catch {};
        if (retessellate) {
            tess_export.solid_tessellate(
                ev.assembly_state.compound_solid_h,
                tess_export.last_chord_tol,
                tess_export.last_angle_tol,
            );
        }
    }
    rebuildAssemblyJsonBuffers(ev);
    return types.CDML_OK;
}

// ============================================================================
// JSON Serialization: BOM & Full Assembly State
// ============================================================================

fn appendJsonStr(out: *std.ArrayList(u8), alloc: std.mem.Allocator, s: []const u8) !void {
    try out.append(alloc, '"');
    for (s) |ch| {
        switch (ch) {
            '"' => try out.appendSlice(alloc, "\\\""),
            '\\' => try out.appendSlice(alloc, "\\\\"),
            '\n' => try out.appendSlice(alloc, "\\n"),
            '\r' => try out.appendSlice(alloc, "\\r"),
            '\t' => try out.appendSlice(alloc, "\\t"),
            else => try out.append(alloc, ch),
        }
    }
    try out.append(alloc, '"');
}

fn solveStateName(st: c_abi.CadSolveState) []const u8 {
    return switch (st) {
        .Solved => "solved",
        .UnderConstrained => "under_constrained",
        .OverConstrained => "over_constrained",
        .Conflicting => "conflicting",
    };
}

pub fn rebuildAssemblyJsonBuffers(ev: *DocumentEvaluator) void {
    const alloc = ev.allocator;
    const st = &ev.assembly_state;

    if (st.bom_json_buf) |b| {
        alloc.free(b);
        st.bom_json_buf = null;
    }
    if (st.assembly_json_buf) |b| {
        alloc.free(b);
        st.assembly_json_buf = null;
    }
    if (!st.active or st.instances.items.len == 0) return;

    const asm_id = st.assembly_id orelse "assembly";

    // 1. BOM JSON (grouped by group_id so repeated bolts roll up with exact qty)
    const BomGroup = struct {
        id: []const u8,
        ref_id: []const u8,
        material: []const u8,
        color: []const u8,
        qty: u32,
        unit_volume_mm3: f64,
        total_volume_mm3: f64,
        unit_mass_g: ?f64,
        total_mass_g: ?f64,
        grounded: bool,
        bbox_min: [3]f64,
        bbox_max: [3]f64,
    };

    var groups: std.ArrayList(BomGroup) = .empty;
    defer groups.deinit(alloc);

    var grand_vol: f64 = 0.0;
    var grand_mass: f64 = 0.0;
    var has_any_mass = false;

    for (st.instances.items) |inst| {
        grand_vol += inst.volume_mm3;
        if (inst.mass_g) |mg| {
            grand_mass += mg;
            has_any_mass = true;
        }
        var merged = false;
        for (groups.items) |*g| {
            if (std.mem.eql(u8, g.id, inst.group_id)) {
                g.qty += 1;
                g.total_volume_mm3 += inst.volume_mm3;
                if (inst.mass_g) |mg| {
                    g.total_mass_g = (g.total_mass_g orelse 0.0) + mg;
                }
                for (0..3) |k| {
                    g.bbox_min[k] = @min(g.bbox_min[k], inst.bbox_min[k]);
                    g.bbox_max[k] = @max(g.bbox_max[k], inst.bbox_max[k]);
                }
                merged = true;
                break;
            }
        }
        if (!merged) {
            groups.append(alloc, .{
                .id = inst.group_id,
                .ref_id = inst.ref_id,
                .material = inst.material_id,
                .color = inst.color,
                .qty = 1,
                .unit_volume_mm3 = inst.volume_mm3,
                .total_volume_mm3 = inst.volume_mm3,
                .unit_mass_g = inst.mass_g,
                .total_mass_g = inst.mass_g,
                .grounded = inst.grounded,
                .bbox_min = inst.bbox_min,
                .bbox_max = inst.bbox_max,
            }) catch {};
        }
    }

    var bom: std.ArrayList(u8) = .empty;
    bom.appendSlice(alloc, "{\"assembly_id\":") catch return;
    appendJsonStr(&bom, alloc, asm_id) catch return;
    bom.print(alloc, ",\"solve_state\":\"{s}\",\"total_dof\":{d},\"iterations\":{d},\"max_residual\":{d:.8},\"total_parts\":{d},\"total_instances\":{d},\"total_volume_mm3\":{d:.4},\"total_mass_g\":", .{
        solveStateName(st.solve_state),
        st.total_dof,
        st.iterations,
        st.max_residual,
        groups.items.len,
        st.instances.items.len,
        grand_vol,
    }) catch return;
    if (has_any_mass) {
        bom.print(alloc, "{d:.4}", .{grand_mass}) catch return;
    } else {
        bom.appendSlice(alloc, "null") catch return;
    }
    bom.appendSlice(alloc, ",\"parts\":[") catch return;

    for (groups.items, 0..) |g, gi| {
        if (gi > 0) bom.append(alloc, ',') catch return;
        bom.appendSlice(alloc, "{\"id\":") catch return;
        appendJsonStr(&bom, alloc, g.id) catch return;
        bom.appendSlice(alloc, ",\"ref\":") catch return;
        appendJsonStr(&bom, alloc, g.ref_id) catch return;
        bom.appendSlice(alloc, ",\"material\":") catch return;
        if (g.material.len > 0) {
            appendJsonStr(&bom, alloc, g.material) catch return;
        } else {
            bom.appendSlice(alloc, "null") catch return;
        }
        bom.appendSlice(alloc, ",\"color\":") catch return;
        if (g.color.len > 0) {
            appendJsonStr(&bom, alloc, g.color) catch return;
        } else {
            bom.appendSlice(alloc, "null") catch return;
        }
        bom.print(alloc, ",\"qty\":{d},\"grounded\":{s},\"unit_volume_mm3\":{d:.4},\"volume_mm3\":{d:.4},\"mass_g\":", .{
            g.qty,
            if (g.grounded) "true" else "false",
            g.unit_volume_mm3,
            g.total_volume_mm3,
        }) catch return;
        if (g.total_mass_g) |mg| {
            bom.print(alloc, "{d:.4}", .{mg}) catch return;
        } else {
            bom.appendSlice(alloc, "null") catch return;
        }
        bom.print(alloc, ",\"bbox_min\":[{d:.3},{d:.3},{d:.3}],\"bbox_max\":[{d:.3},{d:.3},{d:.3}]}}", .{
            g.bbox_min[0], g.bbox_min[1], g.bbox_min[2],
            g.bbox_max[0], g.bbox_max[1], g.bbox_max[2],
        }) catch return;
    }
    bom.appendSlice(alloc, "]}") catch return;
    st.bom_json_buf = bom.toOwnedSlice(alloc) catch null;

    // 2. Full Assembly JSON (instances + transforms + mates + explode trails)
    var aj: std.ArrayList(u8) = .empty;
    aj.appendSlice(alloc, "{\"assembly_id\":") catch return;
    appendJsonStr(&aj, alloc, asm_id) catch return;
    aj.print(alloc, ",\"solve_state\":\"{s}\",\"total_dof\":{d},\"iterations\":{d},\"max_residual\":{d:.8},\"explode_factor\":{d:.4},\"instances\":[", .{
        solveStateName(st.solve_state),
        st.total_dof,
        st.iterations,
        st.max_residual,
        st.explode_factor,
    }) catch return;

    for (st.instances.items, 0..) |inst, ii| {
        if (ii > 0) aj.append(alloc, ',') catch return;
        aj.print(alloc, "{{\"index\":{d},\"instance_id\":{d},\"part_index\":{d},\"proto_index\":{d},\"id\":", .{
            ii,
            inst.instance_id,
            inst.part_index,
            inst.proto_index,
        }) catch return;
        appendJsonStr(&aj, alloc, inst.id) catch return;
        aj.appendSlice(alloc, ",\"group_id\":") catch return;
        appendJsonStr(&aj, alloc, inst.group_id) catch return;
        aj.appendSlice(alloc, ",\"ref\":") catch return;
        appendJsonStr(&aj, alloc, inst.ref_id) catch return;
        aj.appendSlice(alloc, ",\"material\":") catch return;
        if (inst.material_id.len > 0) {
            appendJsonStr(&aj, alloc, inst.material_id) catch return;
        } else {
            aj.appendSlice(alloc, "null") catch return;
        }
        aj.appendSlice(alloc, ",\"color\":") catch return;
        if (inst.color.len > 0) {
            appendJsonStr(&aj, alloc, inst.color) catch return;
        } else {
            aj.appendSlice(alloc, "null") catch return;
        }
        aj.print(alloc, ",\"grounded\":{s},\"volume_mm3\":{d:.4},\"mass_g\":", .{
            if (inst.grounded) "true" else "false",
            inst.volume_mm3,
        }) catch return;
        if (inst.mass_g) |mg| {
            aj.print(alloc, "{d:.4}", .{mg}) catch return;
        } else {
            aj.appendSlice(alloc, "null") catch return;
        }
        aj.appendSlice(alloc, ",\"transform\":[") catch return;
        for (inst.active_transform, 0..) |mv, mi| {
            if (mi > 0) aj.append(alloc, ',') catch return;
            aj.print(alloc, "{d:.6}", .{mv}) catch return;
        }
        aj.print(alloc, "],\"bbox_min\":[{d:.3},{d:.3},{d:.3}],\"bbox_max\":[{d:.3},{d:.3},{d:.3}]}}", .{
            inst.bbox_min[0], inst.bbox_min[1], inst.bbox_min[2],
            inst.bbox_max[0], inst.bbox_max[1], inst.bbox_max[2],
        }) catch return;
    }

    aj.appendSlice(alloc, "],\"mates\":[") catch return;
    for (st.mates.items, 0..) |m, mi| {
        if (mi > 0) aj.append(alloc, ',') catch return;
        aj.appendSlice(alloc, "{\"id\":") catch return;
        appendJsonStr(&aj, alloc, m.id) catch return;
        aj.appendSlice(alloc, ",\"type\":") catch return;
        appendJsonStr(&aj, alloc, m.mate_type) catch return;
        aj.appendSlice(alloc, ",\"a\":") catch return;
        appendJsonStr(&aj, alloc, m.a) catch return;
        aj.appendSlice(alloc, ",\"b\":") catch return;
        appendJsonStr(&aj, alloc, m.b) catch return;
        aj.print(alloc, ",\"value\":{d:.6},\"anti_aligned\":{s}}}", .{
            m.value,
            if (m.anti_aligned) "true" else "false",
        }) catch return;
    }

    aj.appendSlice(alloc, "],\"trails\":[") catch return;
    for (st.trails.items, 0..) |tr, ti| {
        if (ti > 0) aj.append(alloc, ',') catch return;
        aj.print(alloc, "{{\"instance_id\":{d},\"start\":[{d:.3},{d:.3},{d:.3}],\"end\":[{d:.3},{d:.3},{d:.3}]}}", .{
            tr.instance_id,
            tr.start[0], tr.start[1], tr.start[2],
            tr.end[0],   tr.end[1],   tr.end[2],
        }) catch return;
    }
    aj.appendSlice(alloc, "]}") catch return;
    st.assembly_json_buf = aj.toOwnedSlice(alloc) catch null;
}
