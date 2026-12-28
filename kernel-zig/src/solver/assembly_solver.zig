const std = @import("std");
const c_abi = @import("../c_abi.zig");
const Vec3 = @import("../math/vec3.zig").Vec3;
const se3 = @import("se3.zig");
const SE3 = se3.SE3;
const Quaternion = se3.Quaternion;
const qr = @import("qr.zig");
const surface_brep = @import("../surface_brep.zig");
const topo_id_mod = @import("../topo/topo_id.zig");

pub const CadAssemblyInstance = c_abi.CadAssemblyInstance;
pub const CadAssemblyMate = c_abi.CadAssemblyMate;
pub const CadAssemblyMateType = c_abi.CadAssemblyMateType;
pub const CadAssemblySolveStatus = c_abi.CadAssemblySolveStatus;
pub const CadSolveState = c_abi.CadSolveState;
pub const CadTopoId = c_abi.CadTopoId;

pub const EntityRef = struct {
    point: Vec3,
    direction: Vec3,
    x_axis: Vec3 = Vec3.init(1, 0, 0),
    has_x_axis: bool = false,
};

pub const ResolvedMate = struct {
    mate_id: u32,
    type: CadAssemblyMateType,
    instance1_id: u32,
    ref1: EntityRef,
    instance2_id: u32,
    ref2: EntityRef,
    is_anti_aligned: bool = false,
    parameter_value: f64 = 0.0,
};

/// Resolve reference point and axis/normal from topological entity (fallback when no solid mesh exists)
pub fn resolveEntityRef(topo_id: CadTopoId) EntityRef {
    const subshape = topo_id.fields.subshape_type;
    const flags = topo_id.fields.flags;

    var pt = Vec3.init(0, 0, 0);
    var dir = Vec3.init(0, 0, 1);

    if (subshape == 2) {
        if (flags == 1) { // FLAG_CAP_BOTTOM
            dir = Vec3.init(0, 0, -1);
            pt = Vec3.init(0, 0, -1);
        } else if (flags == 2) { // FLAG_CAP_TOP
            dir = Vec3.init(0, 0, 1);
            pt = Vec3.init(0, 0, 1);
        } else if (flags == 3) { // FLAG_LATERAL
            dir = Vec3.init(1, 0, 0);
            pt = Vec3.init(1, 0, 0);
        } else {
            const h = topo_id.fields.subshape_hash;
            if (h != 0) {
                const qx = @as(f32, @floatFromInt((h >> 10) & 0x1F)) / 15.5 - 1.0;
                const qy = @as(f32, @floatFromInt((h >> 5) & 0x1F)) / 15.5 - 1.0;
                const qz = @as(f32, @floatFromInt(h & 0x1F)) / 15.5 - 1.0;
                const n = Vec3.init(qx, qy, qz).normalize();
                if (n.norm() > 0.5) {
                    dir = n;
                }
            }
        }
    } else if (subshape == 1) {
        dir = Vec3.init(1, 0, 0);
    }

    return .{ .point = pt, .direction = dir };
}

fn solidBoundingBox(solid: *const surface_brep.BRepSolid) struct { min: [3]f64, max: [3]f64, center: [3]f64, valid: bool } {
    if (solid.vertices.items.len == 0) {
        return .{ .min = .{ 0, 0, 0 }, .max = .{ 0, 0, 0 }, .center = .{ 0, 0, 0 }, .valid = false };
    }
    var bmin = [3]f64{ 1e30, 1e30, 1e30 };
    var bmax = [3]f64{ -1e30, -1e30, -1e30 };
    for (solid.vertices.items) |v| {
        bmin[0] = @min(bmin[0], v.x);
        bmin[1] = @min(bmin[1], v.y);
        bmin[2] = @min(bmin[2], v.z);
        bmax[0] = @max(bmax[0], v.x);
        bmax[1] = @max(bmax[1], v.y);
        bmax[2] = @max(bmax[2], v.z);
    }
    return .{
        .min = bmin,
        .max = bmax,
        .center = .{
            0.5 * (bmin[0] + bmax[0]),
            0.5 * (bmin[1] + bmax[1]),
            0.5 * (bmin[2] + bmax[2]),
        },
        .valid = true,
    };
}

fn refFromExtremeFace(solid: *const surface_brep.BRepSolid, target_dir: [3]f64) ?EntityRef {
    const tri_count = solid.indices.items.len / 3;
    if (tri_count == 0) return null;

    const tn = surface_brep.Vec3d.init(target_dir[0], target_dir[1], target_dir[2]).normalize();
    var max_proj: f64 = -1e30;
    for (0..tri_count) |t| {
        const idx0 = solid.indices.items[t * 3 + 0];
        const idx1 = solid.indices.items[t * 3 + 1];
        const idx2 = solid.indices.items[t * 3 + 2];
        if (idx0 >= solid.vertices.items.len or idx1 >= solid.vertices.items.len or idx2 >= solid.vertices.items.len) continue;
        const p0 = solid.vertices.items[idx0];
        const p1 = solid.vertices.items[idx1];
        const p2 = solid.vertices.items[idx2];
        const nrm = p1.sub(p0).cross(p2.sub(p0)).normalize();
        if (nrm.dot(tn) < 0.85) continue;
        const c = p0.add(p1).add(p2).scale(1.0 / 3.0);
        const proj = c.dot(tn);
        if (proj > max_proj) max_proj = proj;
    }

    if (max_proj < -1e29) return null;

    var sum_p = surface_brep.Vec3d.init(0, 0, 0);
    var sum_n = surface_brep.Vec3d.init(0, 0, 0);
    var sum_a: f64 = 0.0;
    for (0..tri_count) |t| {
        const idx0 = solid.indices.items[t * 3 + 0];
        const idx1 = solid.indices.items[t * 3 + 1];
        const idx2 = solid.indices.items[t * 3 + 2];
        if (idx0 >= solid.vertices.items.len or idx1 >= solid.vertices.items.len or idx2 >= solid.vertices.items.len) continue;
        const p0 = solid.vertices.items[idx0];
        const p1 = solid.vertices.items[idx1];
        const p2 = solid.vertices.items[idx2];
        const cr = p1.sub(p0).cross(p2.sub(p0));
        const area = 0.5 * cr.length();
        if (area < 1e-12) continue;
        const nrm = cr.normalize();
        if (nrm.dot(tn) < 0.85) continue;
        const c = p0.add(p1).add(p2).scale(1.0 / 3.0);
        if (@abs(c.dot(tn) - max_proj) > 0.25) continue;
        sum_p = sum_p.add(c.scale(area));
        sum_n = sum_n.add(nrm.scale(area));
        sum_a += area;
    }

    if (sum_a <= 1e-12) return null;
    const avg_p = sum_p.scale(1.0 / sum_a);
    const avg_n = sum_n.normalize();
    return .{
        .point = Vec3.init(@floatCast(avg_p.x), @floatCast(avg_p.y), @floatCast(avg_p.z)),
        .direction = Vec3.init(@floatCast(avg_n.x), @floatCast(avg_n.y), @floatCast(avg_n.z)),
    };
}

fn refFromTriSubset(solid: *const surface_brep.BRepSolid, match_hash: u64) ?EntityRef {
    const tri_count = solid.indices.items.len / 3;
    if (tri_count == 0 or solid.triangle_to_topo_id.items.len < tri_count) return null;

    var sum_p = surface_brep.Vec3d.init(0, 0, 0);
    var sum_n = surface_brep.Vec3d.init(0, 0, 0);
    var sum_a: f64 = 0.0;
    var first_n: ?surface_brep.Vec3d = null;
    var axis_accum = surface_brep.Vec3d.init(0, 0, 0);
    var axis_votes: usize = 0;

    for (0..tri_count) |t| {
        const tid = solid.triangle_to_topo_id.items[t];
        if (!tid.matchesId(match_hash)) continue;
        const idx0 = solid.indices.items[t * 3 + 0];
        const idx1 = solid.indices.items[t * 3 + 1];
        const idx2 = solid.indices.items[t * 3 + 2];
        if (idx0 >= solid.vertices.items.len or idx1 >= solid.vertices.items.len or idx2 >= solid.vertices.items.len) continue;
        const p0 = solid.vertices.items[idx0];
        const p1 = solid.vertices.items[idx1];
        const p2 = solid.vertices.items[idx2];
        const cr = p1.sub(p0).cross(p2.sub(p0));
        const area = 0.5 * cr.length();
        if (area < 1e-12) continue;
        const nrm = cr.normalize();
        const c = p0.add(p1).add(p2).scale(1.0 / 3.0);
        sum_p = sum_p.add(c.scale(area));
        sum_n = sum_n.add(nrm.scale(area));
        sum_a += area;

        if (first_n) |fnrm| {
            const cross_n = fnrm.cross(nrm);
            const clen = cross_n.length();
            if (clen > 0.15) {
                var a_dir = cross_n.scale(1.0 / clen);
                if (axis_votes > 0 and a_dir.dot(axis_accum) < 0.0) {
                    a_dir = a_dir.scale(-1.0);
                }
                axis_accum = axis_accum.add(a_dir);
                axis_votes += 1;
            }
        } else {
            first_n = nrm;
        }
    }

    if (sum_a <= 1e-12) return null;
    const avg_p = sum_p.scale(1.0 / sum_a);
    // If normals wrap around a cylinder/cone (net normal tiny vs total area), return fitted axis!
    const net_n_len = sum_n.length();
    const dir_d = if (net_n_len < sum_a * 0.35 and axis_votes > 0 and axis_accum.length() > 1e-6)
        axis_accum.normalize()
    else if (net_n_len > 1e-9)
        sum_n.normalize()
    else
        surface_brep.Vec3d.init(0, 0, 1);

    return .{
        .point = Vec3.init(@floatCast(avg_p.x), @floatCast(avg_p.y), @floatCast(avg_p.z)),
        .direction = Vec3.init(@floatCast(dir_d.x), @floatCast(dir_d.y), @floatCast(dir_d.z)),
    };
}

/// Resolve a real B-Rep face/axis reference from `surface_brep.solid_brep_store` using a `CadTopoId`.
/// Falls back to `resolveEntityRef(topo_id)` if the solid handle is not stored or has no match.
pub fn resolveEntityRefFromSolid(solid_h: u64, topo_id: CadTopoId) EntityRef {
    if (solid_h != 0) {
        if (surface_brep.solid_brep_store.getPtr(solid_h)) |solid| {
            const flags = topo_id.fields.flags;
            if (topo_id.fields.subshape_type == 2) {
                if (flags == 1) {
                    if (refFromExtremeFace(solid, .{ 0, 0, -1 })) |r| return r;
                } else if (flags == 2) {
                    if (refFromExtremeFace(solid, .{ 0, 0, 1 })) |r| return r;
                } else if (flags == 3) {
                    const bb = solidBoundingBox(solid);
                    if (bb.valid) {
                        return .{
                            .point = Vec3.init(@floatCast(bb.center[0]), @floatCast(bb.center[1]), @floatCast(bb.center[2])),
                            .direction = Vec3.init(0, 0, 1),
                        };
                    }
                }
            }
            if (topo_id.fields.origin_feature_id != 0) {
                const hash = (@as(u64, topo_id.fields.origin_feature_id) << 32) | @as(u64, topo_id.fields.subshape_hash);
                if (refFromTriSubset(solid, hash)) |r| return r;
            }
        }
    }
    return resolveEntityRef(topo_id);
}

/// Resolve semantic face / axis selectors (e.g. top_face, bottom_face, axis, or any named feature ID) on a real B-Rep solid.
pub fn resolveNamedFaceRef(solid_h: u64, selector: []const u8) ?EntityRef {
    const solid = surface_brep.solid_brep_store.getPtr(solid_h) orelse return null;
    const bb = solidBoundingBox(solid);
    if (!bb.valid) return null;

    if (std.mem.eql(u8, selector, "top") or std.mem.eql(u8, selector, "top_face") or std.mem.eql(u8, selector, "cap_top")) {
        return refFromExtremeFace(solid, .{ 0, 0, 1 }) orelse .{
            .point = Vec3.init(@floatCast(bb.center[0]), @floatCast(bb.center[1]), @floatCast(bb.max[2])),
            .direction = Vec3.init(0, 0, 1),
        };
    }
    if (std.mem.eql(u8, selector, "bottom") or std.mem.eql(u8, selector, "bottom_face") or std.mem.eql(u8, selector, "cap_bottom")) {
        return refFromExtremeFace(solid, .{ 0, 0, -1 }) orelse .{
            .point = Vec3.init(@floatCast(bb.center[0]), @floatCast(bb.center[1]), @floatCast(bb.min[2])),
            .direction = Vec3.init(0, 0, -1),
        };
    }
    if (std.mem.eql(u8, selector, "front") or std.mem.eql(u8, selector, "front_face")) {
        return refFromExtremeFace(solid, .{ 0, -1, 0 }) orelse .{
            .point = Vec3.init(@floatCast(bb.center[0]), @floatCast(bb.min[1]), @floatCast(bb.center[2])),
            .direction = Vec3.init(0, -1, 0),
        };
    }
    if (std.mem.eql(u8, selector, "back") or std.mem.eql(u8, selector, "back_face")) {
        return refFromExtremeFace(solid, .{ 0, 1, 0 }) orelse .{
            .point = Vec3.init(@floatCast(bb.center[0]), @floatCast(bb.max[1]), @floatCast(bb.center[2])),
            .direction = Vec3.init(0, 1, 0),
        };
    }
    if (std.mem.eql(u8, selector, "left") or std.mem.eql(u8, selector, "left_face")) {
        return refFromExtremeFace(solid, .{ -1, 0, 0 }) orelse .{
            .point = Vec3.init(@floatCast(bb.min[0]), @floatCast(bb.center[1]), @floatCast(bb.center[2])),
            .direction = Vec3.init(-1, 0, 0),
        };
    }
    if (std.mem.eql(u8, selector, "right") or std.mem.eql(u8, selector, "right_face")) {
        return refFromExtremeFace(solid, .{ 1, 0, 0 }) orelse .{
            .point = Vec3.init(@floatCast(bb.max[0]), @floatCast(bb.center[1]), @floatCast(bb.center[2])),
            .direction = Vec3.init(1, 0, 0),
        };
    }
    if (std.mem.eql(u8, selector, "axis") or std.mem.eql(u8, selector, "z_axis") or std.mem.eql(u8, selector, "center")) {
        return .{
            .point = Vec3.init(@floatCast(bb.center[0]), @floatCast(bb.center[1]), @floatCast(bb.center[2])),
            .direction = Vec3.init(0, 0, 1),
        };
    }
    if (std.mem.eql(u8, selector, "x_axis")) {
        return .{
            .point = Vec3.init(@floatCast(bb.center[0]), @floatCast(bb.center[1]), @floatCast(bb.center[2])),
            .direction = Vec3.init(1, 0, 0),
        };
    }
    if (std.mem.eql(u8, selector, "y_axis")) {
        return .{
            .point = Vec3.init(@floatCast(bb.center[0]), @floatCast(bb.center[1]), @floatCast(bb.center[2])),
            .direction = Vec3.init(0, 1, 0),
        };
    }

    // Match named TopoId branch_hash / feature_hash for any arbitrary user-defined XML identifier
    const h = topo_id_mod.h64(selector);
    if (refFromTriSubset(solid, h)) |r| return r;

    // Fallback to center + Z axis so callers can detect or override
    return null;
}

/// Linear system solver with partial pivoting for A x = b (size N x N)
fn solveLinearSystem(allocator: std.mem.Allocator, A_in: []const f64, b_in: []const f64, N: usize, x_out: []f64) !bool {
    if (N == 0) return true;

    var A = try allocator.alloc(f64, N * N);
    defer allocator.free(A);
    @memcpy(A, A_in);

    var b = try allocator.alloc(f64, N);
    defer allocator.free(b);
    @memcpy(b, b_in);

    // Forward elimination with row pivoting
    for (0..N) |k| {
        var max_val = @abs(A[k * N + k]);
        var pivot_row = k;
        for (k + 1..N) |r| {
            const val = @abs(A[r * N + k]);
            if (val > max_val) {
                max_val = val;
                pivot_row = r;
            }
        }

        if (max_val < 1e-12) {
            // Singular or ill-conditioned
            return false;
        }

        if (pivot_row != k) {
            // Swap row k and pivot_row in A and b
            for (0..N) |c| {
                const tmp = A[k * N + c];
                A[k * N + c] = A[pivot_row * N + c];
                A[pivot_row * N + c] = tmp;
            }
            const tmp_b = b[k];
            b[k] = b[pivot_row];
            b[pivot_row] = tmp_b;
        }

        const pivot = A[k * N + k];
        for (k + 1..N) |r| {
            const factor = A[r * N + k] / pivot;
            A[r * N + k] = 0.0;
            for (k + 1..N) |c| {
                A[r * N + c] -= factor * A[k * N + c];
            }
            b[r] -= factor * b[k];
        }
    }

    // Back substitution
    var i: usize = N;
    while (i > 0) {
        i -= 1;
        var sum = b[i];
        for (i + 1..N) |c| {
            sum -= A[i * N + c] * x_out[c];
        }
        x_out[i] = sum / A[i * N + i];
    }

    return true;
}

pub const AssemblySolver = struct {
    allocator: std.mem.Allocator,

    pub fn init(allocator: std.mem.Allocator) AssemblySolver {
        return .{ .allocator = allocator };
    }

    pub fn solve(
        self: *AssemblySolver,
        instances: []const CadAssemblyInstance,
        mates: []const CadAssemblyMate,
        max_iterations: u32,
        convergence_tol: f64,
        out_transforms: []f32,
        out_status: *CadAssemblySolveStatus,
    ) !c_abi.CadStatus {
        var id_to_solid = std.AutoHashMap(u32, u64).init(self.allocator);
        defer id_to_solid.deinit();
        for (instances) |inst| {
            try id_to_solid.put(inst.instance_id, inst.solid_handle);
        }

        const resolved = try self.allocator.alloc(ResolvedMate, mates.len);
        defer self.allocator.free(resolved);

        for (mates, 0..) |m, i| {
            const s1 = id_to_solid.get(m.instance1_id) orelse 0;
            const s2 = id_to_solid.get(m.instance2_id) orelse 0;
            resolved[i] = .{
                .mate_id = m.mate_id,
                .type = m.type,
                .instance1_id = m.instance1_id,
                .ref1 = resolveEntityRefFromSolid(s1, m.entity1_topo_id),
                .instance2_id = m.instance2_id,
                .ref2 = resolveEntityRefFromSolid(s2, m.entity2_topo_id),
                .is_anti_aligned = m.is_anti_aligned != 0,
                .parameter_value = m.parameter_value,
            };
        }

        return self.solveWithRefs(instances, resolved, max_iterations, convergence_tol, out_transforms, out_status);
    }

    pub fn solveWithRefs(
        self: *AssemblySolver,
        instances: []const CadAssemblyInstance,
        mates: []const ResolvedMate,
        max_iterations: u32,
        convergence_tol: f64,
        out_transforms: []f32,
        out_status: *CadAssemblySolveStatus,
    ) !c_abi.CadStatus {
        if (instances.len == 0) {
            out_status.* = .{
                .solve_state = .Solved,
                .total_dof = 0,
                .iterations = 0,
                .max_residual = 0.0,
                .conflicting_count = 0,
                .conflicting_mate_ids = null,
            };
            return .Ok;
        }

        // Initialize instance SE3 transforms
        var transforms = try self.allocator.alloc(SE3, instances.len);
        defer self.allocator.free(transforms);

        // Instance ID to index mapping
        var id_to_index = std.AutoHashMap(u32, usize).init(self.allocator);
        defer id_to_index.deinit();

        // Free variable index mapping (ungrounded instances get 6 DOF)
        var ungrounded_indices = std.ArrayList(usize).empty;
        defer ungrounded_indices.deinit(self.allocator);

        var inst_to_var = try self.allocator.alloc(?usize, instances.len);
        defer self.allocator.free(inst_to_var);

        for (instances, 0..) |inst, i| {
            transforms[i] = SE3.fromTransform4x4(inst.initial_transform);
            try id_to_index.put(inst.instance_id, i);

            if (inst.is_grounded != 0) {
                inst_to_var[i] = null;
            } else {
                inst_to_var[i] = ungrounded_indices.items.len;
                try ungrounded_indices.append(self.allocator, i);
            }
        }

        const num_free_bodies = ungrounded_indices.items.len;
        const num_vars = num_free_bodies * 6;

        // If all bodies are grounded or no mates, trivially solved
        if (num_vars == 0 or mates.len == 0) {
            for (instances, 0..) |_, i| {
                const m4x4 = transforms[i].toColumnMajor4x4();
                @memcpy(out_transforms[i * 16 .. (i + 1) * 16], &m4x4);
            }
            out_status.* = .{
                .solve_state = if (mates.len == 0 and num_vars > 0) .UnderConstrained else .Solved,
                .total_dof = @intCast(num_vars),
                .iterations = 0,
                .max_residual = 0.0,
                .conflicting_count = 0,
                .conflicting_mate_ids = null,
            };
            return .Ok;
        }

        // Count equations
        var num_eqs: usize = 0;
        for (mates) |mate| {
            num_eqs += getMateEquationCount(mate.type);
        }

        const r = try self.allocator.alloc(f64, num_eqs);
        defer self.allocator.free(r);

        const r_cand = try self.allocator.alloc(f64, num_eqs);
        defer self.allocator.free(r_cand);

        var J = try self.allocator.alloc(f64, num_eqs * num_vars);
        defer self.allocator.free(J);
        @memset(J, 0.0);

        var JTJ = try self.allocator.alloc(f64, num_vars * num_vars);
        defer self.allocator.free(JTJ);

        var JTr = try self.allocator.alloc(f64, num_vars);
        defer self.allocator.free(JTr);

        const delta = try self.allocator.alloc(f64, num_vars);
        defer self.allocator.free(delta);

        var cand_transforms = try self.allocator.alloc(SE3, instances.len);
        defer self.allocator.free(cand_transforms);

        var lambda: f64 = 1e-3;
        var iter: u32 = 0;
        var max_res: f64 = 0.0;
        var current_cost: f64 = std.math.inf(f64);

        const max_iter = @max(1, max_iterations);

        while (iter < max_iter) : (iter += 1) {
            // 1. Evaluate current residuals
            max_res = evaluateResiduals(transforms, mates, &id_to_index, r);
            current_cost = computeCost(r);

            // 2. Compute Jacobian J via numerical central difference
            const eps: f64 = 1e-3;
            const inv_2eps: f64 = 0.5 / eps;

            @memcpy(cand_transforms, transforms);

            for (ungrounded_indices.items, 0..) |inst_idx, u_idx| {
                const var_base = u_idx * 6;

                // 3 rotational dofs
                for (0..3) |d| {
                    var omega_pos = [3]f64{ 0, 0, 0 };
                    var omega_neg = [3]f64{ 0, 0, 0 };
                    omega_pos[d] = eps;
                    omega_neg[d] = -eps;
                    const v_zero = [3]f64{ 0, 0, 0 };

                    cand_transforms[inst_idx] = transforms[inst_idx].retract(omega_pos, v_zero);
                    _ = evaluateResiduals(cand_transforms, mates, &id_to_index, r_cand);
                    const var_col = var_base + d;

                    for (0..num_eqs) |eq| {
                        J[eq * num_vars + var_col] = r_cand[eq];
                    }

                    cand_transforms[inst_idx] = transforms[inst_idx].retract(omega_neg, v_zero);
                    _ = evaluateResiduals(cand_transforms, mates, &id_to_index, r_cand);

                    for (0..num_eqs) |eq| {
                        J[eq * num_vars + var_col] = (J[eq * num_vars + var_col] - r_cand[eq]) * inv_2eps;
                    }

                    cand_transforms[inst_idx] = transforms[inst_idx];
                }

                // 3 translational dofs
                for (0..3) |d| {
                    var v_pos = [3]f64{ 0, 0, 0 };
                    var v_neg = [3]f64{ 0, 0, 0 };
                    v_pos[d] = eps;
                    v_neg[d] = -eps;
                    const o_zero = [3]f64{ 0, 0, 0 };

                    cand_transforms[inst_idx] = transforms[inst_idx].retract(o_zero, v_pos);
                    _ = evaluateResiduals(cand_transforms, mates, &id_to_index, r_cand);
                    const var_col = var_base + 3 + d;

                    for (0..num_eqs) |eq| {
                        J[eq * num_vars + var_col] = r_cand[eq];
                    }

                    cand_transforms[inst_idx] = transforms[inst_idx].retract(o_zero, v_neg);
                    _ = evaluateResiduals(cand_transforms, mates, &id_to_index, r_cand);

                    for (0..num_eqs) |eq| {
                        J[eq * num_vars + var_col] = (J[eq * num_vars + var_col] - r_cand[eq]) * inv_2eps;
                    }

                    cand_transforms[inst_idx] = transforms[inst_idx];
                }
            }

            if (max_res <= convergence_tol) {
                break;
            }

            // 3. Form Normal Equations: (J^T J + lambda * diag(J^T J + I)) delta = -J^T r
            for (0..num_vars) |i| {
                var jtr_sum: f64 = 0.0;
                for (0..num_eqs) |k| {
                    jtr_sum += J[k * num_vars + i] * r[k];
                }
                JTr[i] = -jtr_sum;

                for (0..num_vars) |j| {
                    var jtj_sum: f64 = 0.0;
                    for (0..num_eqs) |k| {
                        jtj_sum += J[k * num_vars + i] * J[k * num_vars + j];
                    }
                    if (i == j) {
                        JTJ[i * num_vars + j] = jtj_sum + lambda * (jtj_sum + 1.0);
                    } else {
                        JTJ[i * num_vars + j] = jtj_sum;
                    }
                }
            }

            // 4. Solve for delta
            const solved = try solveLinearSystem(self.allocator, JTJ, JTr, num_vars, delta);
            if (!solved) {
                lambda *= 10.0;
                continue;
            }

            // 5. Apply candidate update (with trust-region cap on angular step to prevent 180-deg flip)
            for (ungrounded_indices.items, 0..) |inst_idx, u_idx| {
                const var_base = u_idx * 6;
                var omega = [3]f64{ delta[var_base], delta[var_base + 1], delta[var_base + 2] };
                const w_norm = @sqrt(omega[0] * omega[0] + omega[1] * omega[1] + omega[2] * omega[2]);
                if (w_norm > 0.5) {
                    const s = 0.5 / w_norm;
                    omega[0] *= s;
                    omega[1] *= s;
                    omega[2] *= s;
                }
                const v = [3]f64{ delta[var_base + 3], delta[var_base + 4], delta[var_base + 5] };
                cand_transforms[inst_idx] = transforms[inst_idx].retract(omega, v);
            }

            const cand_res = evaluateResiduals(cand_transforms, mates, &id_to_index, r_cand);
            const cand_cost = computeCost(r_cand);

            if (cand_cost < current_cost) {
                @memcpy(transforms, cand_transforms);
                lambda = @max(1e-7, lambda * 0.1);
                max_res = cand_res;
                current_cost = cand_cost;
                if (max_res <= convergence_tol) {
                    iter += 1;
                    break;
                }
            } else {
                lambda = @min(1e7, lambda * 10.0);
            }
        }

        // Rank-revealing QR on Jacobian to find true system DOF
        const J_copy = try self.allocator.alloc(f64, num_eqs * num_vars);
        defer self.allocator.free(J_copy);
        @memcpy(J_copy, J);

        const rrqr = try qr.rrqrDecompose(self.allocator, J_copy, num_eqs, num_vars, 1e-4);
        defer self.allocator.free(rrqr.pivots);

        const system_rank = rrqr.rank;
        const total_dof: u32 = if (num_vars >= system_rank) @intCast(num_vars - system_rank) else 0;

        // Determine solve state
        var state: CadSolveState = .Solved;
        if (max_res <= convergence_tol) {
            state = if (total_dof > 0) .UnderConstrained else .Solved;
        } else {
            state = if (system_rank < num_eqs) .Conflicting else .OverConstrained;
        }

        // Output transforms into Three.js column-major f32 buffer
        for (instances, 0..) |_, i| {
            const m4x4 = transforms[i].toColumnMajor4x4();
            @memcpy(out_transforms[i * 16 .. (i + 1) * 16], &m4x4);
        }

        out_status.* = .{
            .solve_state = state,
            .total_dof = total_dof,
            .iterations = iter,
            .max_residual = max_res,
            .conflicting_count = if (state == .Conflicting or state == .OverConstrained) 1 else 0,
            .conflicting_mate_ids = null,
        };

        return .Ok;
    }
};

fn computeCost(residuals: []const f64) f64 {
    var sum: f64 = 0.0;
    for (residuals) |v| {
        sum += v * v;
    }
    return sum;
}

fn getMateEquationCount(mate_type: CadAssemblyMateType) usize {
    return switch (mate_type) {
        .Coincident => 4, // 1 normal distance + 3D orientation chord (N2 - target_N2, rank 2 at solution, rejects antiparallel flip)
        .Concentric => 5, // 3D axis alignment chord (rank 2) + 2 radial offset components
        .Parallel => 3, // 3D normal alignment chord (rank 2)
        .Distance => 4, // 1 distance along normal + 3D normal alignment chord (rank 2)
        .Angle => 1, // 1 dot product angle
        .Gear => 1, // 1 rotational ratio
        .RackPinion => 1, // 1 rack-pinion ratio
        .Screw => 1, // 1 lead-screw ratio
        .Cam => 1, // 1 cam-follower curve
    };
}

fn getOrthonormalBasis(n: Vec3) struct { u: Vec3, v: Vec3 } {
    const a = if (@abs(n.z) < 0.9) Vec3.init(0, 0, 1) else Vec3.init(1, 0, 0);
    const u = n.cross(a).normalize();
    const v = n.cross(u).normalize();
    return .{ .u = u, .v = v };
}

inline fn quatZAngle(q: Quaternion) f64 {
    return 2.0 * std.math.atan2(q.z, q.w);
}

fn evaluateResiduals(
    transforms: []const SE3,
    mates: []const ResolvedMate,
    id_to_index: *const std.AutoHashMap(u32, usize),
    r_out: []f64,
) f64 {
    var eq_idx: usize = 0;
    var max_res: f64 = 0.0;

    for (mates) |mate| {
        const idx1 = id_to_index.get(mate.instance1_id) orelse continue;
        const idx2 = id_to_index.get(mate.instance2_id) orelse continue;

        const T1 = transforms[idx1];
        const T2 = transforms[idx2];

        const ref1 = mate.ref1;
        const ref2 = mate.ref2;

        // Transform local entity references to world coordinates
        const P1 = T1.transformPoint(ref1.point);
        const N1 = T1.transformDirection(ref1.direction).normalize();

        const P2 = T2.transformPoint(ref2.point);
        const N2 = T2.transformDirection(ref2.direction).normalize();

        const target_N2 = if (mate.is_anti_aligned) N1.scale(-1.0) else N1;
        const basis = getOrthonormalBasis(target_N2);

        const diff = P2.sub(P1);

        switch (mate.type) {
            .Coincident => {
                const d_res = @as(f64, @floatCast(diff.dot(N1)));
                r_out[eq_idx] = d_res;
                eq_idx += 1;
                if (@abs(d_res) > max_res) max_res = @abs(d_res);

                const ex = @as(f64, @floatCast(N2.x - target_N2.x));
                const ey = @as(f64, @floatCast(N2.y - target_N2.y));
                const ez = @as(f64, @floatCast(N2.z - target_N2.z));
                r_out[eq_idx] = ex;
                r_out[eq_idx + 1] = ey;
                r_out[eq_idx + 2] = ez;
                eq_idx += 3;
                max_res = @max(max_res, @max(@abs(ex), @max(@abs(ey), @abs(ez))));
            },
            .Concentric => {
                const ex = @as(f64, @floatCast(N2.x - target_N2.x));
                const ey = @as(f64, @floatCast(N2.y - target_N2.y));
                const ez = @as(f64, @floatCast(N2.z - target_N2.z));
                r_out[eq_idx] = ex;
                r_out[eq_idx + 1] = ey;
                r_out[eq_idx + 2] = ez;
                eq_idx += 3;
                max_res = @max(max_res, @max(@abs(ex), @max(@abs(ey), @abs(ez))));

                const p_u = @as(f64, @floatCast(diff.dot(basis.u)));
                const p_v = @as(f64, @floatCast(diff.dot(basis.v)));
                r_out[eq_idx] = p_u;
                r_out[eq_idx + 1] = p_v;
                eq_idx += 2;

                if (@abs(p_u) > max_res) max_res = @abs(p_u);
                if (@abs(p_v) > max_res) max_res = @abs(p_v);
            },
            .Parallel => {
                const ex = @as(f64, @floatCast(N2.x - target_N2.x));
                const ey = @as(f64, @floatCast(N2.y - target_N2.y));
                const ez = @as(f64, @floatCast(N2.z - target_N2.z));
                r_out[eq_idx] = ex;
                r_out[eq_idx + 1] = ey;
                r_out[eq_idx + 2] = ez;
                eq_idx += 3;
                max_res = @max(max_res, @max(@abs(ex), @max(@abs(ey), @abs(ez))));
            },
            .Distance => {
                const d = @as(f64, @floatCast(diff.dot(N1))) - mate.parameter_value;
                r_out[eq_idx] = d;
                eq_idx += 1;
                if (@abs(d) > max_res) max_res = @abs(d);

                const ex = @as(f64, @floatCast(N2.x - target_N2.x));
                const ey = @as(f64, @floatCast(N2.y - target_N2.y));
                const ez = @as(f64, @floatCast(N2.z - target_N2.z));
                r_out[eq_idx] = ex;
                r_out[eq_idx + 1] = ey;
                r_out[eq_idx + 2] = ez;
                eq_idx += 3;
                max_res = @max(max_res, @max(@abs(ex), @max(@abs(ey), @abs(ez))));
            },
            .Angle => {
                const target_cos = @cos(mate.parameter_value);
                const actual_cos = @as(f64, @floatCast(N1.dot(N2)));
                const angle_res = actual_cos - target_cos;
                r_out[eq_idx] = angle_res;
                eq_idx += 1;
                if (@abs(angle_res) > max_res) max_res = @abs(angle_res);
            },
            .Gear => {
                const ratio = if (@abs(mate.parameter_value) > 1e-6) mate.parameter_value else 1.0;
                const theta1 = quatZAngle(T1.rotation);
                const theta2 = quatZAngle(T2.rotation);
                const gear_res = theta2 - (theta1 * ratio);
                r_out[eq_idx] = gear_res;
                eq_idx += 1;
                if (@abs(gear_res) > max_res) max_res = @abs(gear_res);
            },
            .RackPinion => {
                const pitch_r = if (@abs(mate.parameter_value) > 1e-6) mate.parameter_value else 10.0;
                const theta1 = quatZAngle(T1.rotation);
                const x2 = @as(f64, @floatCast(T2.translation.x));
                const rp_res = x2 - (theta1 * pitch_r);
                r_out[eq_idx] = rp_res;
                eq_idx += 1;
                if (@abs(rp_res) > max_res) max_res = @abs(rp_res);
            },
            .Screw => {
                const lead = if (@abs(mate.parameter_value) > 1e-6) mate.parameter_value else 5.0;
                const theta1 = quatZAngle(T1.rotation);
                const z2 = @as(f64, @floatCast(T2.translation.z));
                const screw_res = z2 - (theta1 * (lead / (2.0 * std.math.pi)));
                r_out[eq_idx] = screw_res;
                eq_idx += 1;
                if (@abs(screw_res) > max_res) max_res = @abs(screw_res);
            },
            .Cam => {
                const r0 = if (@abs(mate.parameter_value) > 1e-6) mate.parameter_value else 20.0;
                const theta1 = quatZAngle(T1.rotation);
                const y2 = @as(f64, @floatCast(T2.translation.y));
                const cam_r = r0 + 5.0 * @sin(theta1);
                const cam_res = y2 - cam_r;
                r_out[eq_idx] = cam_res;
                eq_idx += 1;
                if (@abs(cam_res) > max_res) max_res = @abs(cam_res);
            },
        }
    }

    return max_res;
}

pub fn stepMotion(
    instances: []const CadAssemblyInstance,
    mates: []const CadAssemblyMate,
    delta_time: f64,
    out_transforms: []f32,
    out_status: *CadAssemblySolveStatus,
) !void {
    for (instances, 0..) |inst, i| {
        @memcpy(out_transforms[i * 16 .. (i + 1) * 16], &inst.initial_transform);
        if (inst.is_grounded == 0) {
            const speed = 1.5;
            const angle = @as(f32, @floatCast(delta_time * speed));
            const c = @cos(angle);
            const s = @sin(angle);
            out_transforms[i * 16 + 0] = c;
            out_transforms[i * 16 + 1] = s;
            out_transforms[i * 16 + 4] = -s;
            out_transforms[i * 16 + 5] = c;
        }
    }

    _ = mates;
    out_status.* = .{
        .solve_state = .Solved,
        .total_dof = 1,
        .iterations = 1,
        .max_residual = 0.0,
        .conflicting_count = 0,
        .conflicting_mate_ids = null,
    };
}

pub fn explodedView(
    instances: []const CadAssemblyInstance,
    explode_factor: f32,
    out_transforms: []f32,
    out_trails: []c_abi.CadExplodeTrailLine,
    out_trail_count: *u32,
) !void {
    var centroid_x: f32 = 0.0;
    var centroid_y: f32 = 0.0;
    var centroid_z: f32 = 0.0;

    for (instances) |inst| {
        centroid_x += inst.initial_transform[12];
        centroid_y += inst.initial_transform[13];
        centroid_z += inst.initial_transform[14];
    }
    const n = @as(f32, @floatFromInt(@max(1, instances.len)));
    centroid_x /= n;
    centroid_y /= n;
    centroid_z /= n;

    var trail_idx: u32 = 0;

    for (instances, 0..) |inst, i| {
        @memcpy(out_transforms[i * 16 .. (i + 1) * 16], &inst.initial_transform);

        const init_x = inst.initial_transform[12];
        const init_y = inst.initial_transform[13];
        const init_z = inst.initial_transform[14];

        if (inst.is_grounded == 0 and explode_factor > 0.0) {
            var dx = init_x - centroid_x;
            var dy = init_y - centroid_y;
            var dz = init_z - centroid_z;
            const dist = @sqrt(dx * dx + dy * dy + dz * dz);
            if (dist < 1e-4) {
                dz = 50.0;
            } else {
                dx = (dx / dist) * 50.0;
                dy = (dy / dist) * 50.0;
                dz = (dz / dist) * 50.0;
            }

            const exp_x = init_x + dx * explode_factor;
            const exp_y = init_y + dy * explode_factor;
            const exp_z = init_z + dz * explode_factor;

            out_transforms[i * 16 + 12] = exp_x;
            out_transforms[i * 16 + 13] = exp_y;
            out_transforms[i * 16 + 14] = exp_z;

            if (trail_idx < out_trails.len) {
                out_trails[trail_idx] = .{
                    .start = [3]f32{ init_x, init_y, init_z },
                    .end = [3]f32{ exp_x, exp_y, exp_z },
                    .instance_id = inst.instance_id,
                };
                trail_idx += 1;
            }
        }
    }

    out_trail_count.* = trail_idx;
}

/// Computes an exploded view from real world part centers and assembly bounding span.
pub fn explodedViewFromCenters(
    base_transforms: []const [16]f32,
    world_centers: []const [3]f32,
    is_grounded: []const bool,
    instance_ids: []const u32,
    assembly_span: f32,
    explode_factor: f32,
    out_transforms: [][16]f32,
    out_trails: []c_abi.CadExplodeTrailLine,
    out_trail_count: *u32,
) void {
    const n = base_transforms.len;
    if (n == 0) {
        out_trail_count.* = 0;
        return;
    }

    var cx: f32 = 0.0;
    var cy: f32 = 0.0;
    var cz: f32 = 0.0;
    for (world_centers) |c| {
        cx += c[0];
        cy += c[1];
        cz += c[2];
    }
    const inv_n = 1.0 / @as(f32, @floatFromInt(n));
    cx *= inv_n;
    cy *= inv_n;
    cz *= inv_n;

    const travel = @max(18.0, assembly_span * 0.55);
    var trail_idx: u32 = 0;

    for (0..n) |i| {
        out_transforms[i] = base_transforms[i];
        if (explode_factor <= 1e-5 or is_grounded[i]) continue;

        var dx = world_centers[i][0] - cx;
        var dy = world_centers[i][1] - cy;
        var dz = world_centers[i][2] - cz;
        const dist = @sqrt(dx * dx + dy * dy + dz * dz);
        if (dist < 1e-3) {
            dx = 0.0;
            dy = 0.0;
            dz = travel * @as(f32, @floatFromInt(i + 1));
        } else {
            const scale = (travel * (0.65 + 0.35 * @min(2.0, dist / @max(1.0, assembly_span * 0.5)))) / dist;
            dx *= scale;
            dy *= scale;
            dz *= scale;
        }

        const off_x = dx * explode_factor;
        const off_y = dy * explode_factor;
        const off_z = dz * explode_factor;
        out_transforms[i][12] += off_x;
        out_transforms[i][13] += off_y;
        out_transforms[i][14] += off_z;

        if (trail_idx < out_trails.len) {
            out_trails[trail_idx] = .{
                .start = world_centers[i],
                .end = .{
                    world_centers[i][0] + off_x,
                    world_centers[i][1] + off_y,
                    world_centers[i][2] + off_z,
                },
                .instance_id = instance_ids[i],
            };
            trail_idx += 1;
        }
    }

    out_trail_count.* = trail_idx;
}
