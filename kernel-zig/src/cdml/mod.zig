pub const types = @import("types.zig");
pub const xml = @import("xml.zig");
pub const compact = @import("compact.zig");
pub const autofix = @import("autofix.zig");
pub const evaluator = @import("evaluator.zig");
pub const assembly = @import("assembly.zig");

pub const cdml_register_import = evaluator.cdml_register_import;
pub const cdml_eval_document = evaluator.cdml_eval_document;
pub const cdml_set_var = evaluator.cdml_set_var;
pub const cdml_get_probe_value = evaluator.cdml_get_probe_value;
pub const cdml_get_section_view_count = evaluator.cdml_get_section_view_count;
pub const cdml_get_section_view_json_ptr = evaluator.cdml_get_section_view_json_ptr;
pub const cdml_get_section_view_json_len = evaluator.cdml_get_section_view_json_len;
pub const cdml_get_materials_json_ptr = evaluator.cdml_get_materials_json_ptr;
pub const cdml_get_materials_json_len = evaluator.cdml_get_materials_json_len;
pub const cdml_get_bom_json_ptr = evaluator.cdml_get_bom_json_ptr;
pub const cdml_get_bom_json_len = evaluator.cdml_get_bom_json_len;
pub const cdml_get_assembly_json_ptr = evaluator.cdml_get_assembly_json_ptr;
pub const cdml_get_assembly_json_len = evaluator.cdml_get_assembly_json_len;
pub const cdml_assembly_set_explode = evaluator.cdml_assembly_set_explode;

test {
    _ = xml;
    _ = compact;
    _ = autofix;
}
