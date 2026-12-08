package server

import (
	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

type toolAlias struct {
	target string
	mapArg func(args *jsonv.Object) *jsonv.Object
	mapRes func(res ToolResult) ToolResult
}

func aliasWithField(target, key string, val any) toolAlias {
	return toolAlias{
		target: target,
		mapArg: func(a *jsonv.Object) *jsonv.Object {
			out := a.Spread()
			if !out.Has(key) {
				out.Set(key, val)
			}
			return out
		},
	}
}

func (m *MCP) hasTool(name string) bool {
	if _, ok := m.tools[name]; ok {
		return true
	}
	_, ok := m.aliases[name]
	return ok
}

func (m *MCP) registerLegacyAliases() {
	m.aliases = map[string]toolAlias{
		// reveal_nodes
		"show_all":   aliasWithField("reveal_nodes", "kind", "hidden"),
		"unlock_all": aliasWithField("reveal_nodes", "kind", "locked"),

		// arrange_nodes
		"align_nodes":      aliasWithField("arrange_nodes", "action", "align"),
		"distribute_nodes": aliasWithField("arrange_nodes", "action", "distribute"),

		// group_nodes
		"wrap_nodes":    aliasWithField("group_nodes", "action", "wrap"),
		"ungroup_nodes": aliasWithField("group_nodes", "action", "ungroup"),

		// step_history
		"undo": aliasWithField("step_history", "direction", "undo"),
		"redo": aliasWithField("step_history", "direction", "redo"),

		// manage_folder
		"create_folder": aliasWithField("manage_folder", "action", "create"),
		"rename_folder": aliasWithField("manage_folder", "action", "rename"),

		// manage_workspace
		"open_workspace":      aliasWithField("manage_workspace", "action", "open"),
		"rename_workspace":    aliasWithField("manage_workspace", "action", "rename"),
		"move_workspace":      aliasWithField("manage_workspace", "action", "move"),
		"archive_workspace":   aliasWithField("manage_workspace", "action", "archive"),
		"unarchive_workspace": aliasWithField("manage_workspace", "action", "unarchive"),

		// act_on_pin
		"claim_pin": aliasWithField("act_on_pin", "action", "claim"),
		"reply_pin": aliasWithField("act_on_pin", "action", "reply"),
		"resolve_pin": {
			target: "act_on_pin",
			mapArg: func(a *jsonv.Object) *jsonv.Object {
				out := a.Spread()
				if !out.Has("action") {
					out.Set("action", "resolve")
				}
				if v, ok := out.Get("reply"); ok && !out.Has("text") {
					out.Set("text", v)
					out.Delete("reply")
				}
				return out
			},
		},
		"update_pin": aliasWithField("act_on_pin", "action", "reanchor"),

		// detach
		"detach_instance": aliasWithField("detach", "target", "instances"),
		"detach_tokens":   aliasWithField("detach", "target", "tokens"),

		// import_image (absorbs place_reference)
		"place_reference": aliasWithField("import_image", "asReference", true),

		// export_sprite (absorbs preview_animation)
		"preview_animation": {
			target: "export_sprite",
			mapArg: func(a *jsonv.Object) *jsonv.Object {
				out := a.Spread()
				if !out.Has("format") {
					out.Set("format", "filmstrip")
				}
				if !out.Has("audit") {
					out.Set("audit", true)
				}
				return out
			},
		},

		// list_libraries (absorbs get_library_updates)
		"get_library_updates": {
			target: "list_libraries",
			mapArg: func(a *jsonv.Object) *jsonv.Object {
				out := a.Spread()
				out.Set("includeUpdates", true)
				return out
			},
			mapRes: func(res ToolResult) ToolResult {
				if res == nil || res.Bool("isError") {
					return res
				}
				sc := res.Obj("structuredContent")
				if sc == nil {
					return res
				}
				updates := sc.Arr("updates")
				if updates == nil {
					updates = []any{}
				}
				return jsonResult(jsonv.NewObject("libraries", updates))
			},
		},
	}
}
