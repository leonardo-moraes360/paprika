# Agent MCP study: Paper Desktop 0.5.19

This study examines the agent surface of a closed design tool as input for Paprika's MCP server and the drawing loop in [design boards](../design-boards.md). A [Brazilian Portuguese](../../pt-BR/research/paper-mcp-0.5.19.md) mirror is also available. The maintainer keeps a separate 61 KB operator runbook for Paper (`paper-mcp-runbook-guia.md`, in Brazilian Portuguese) with call-by-call details.

## What was studied

The target binary was `paper-desktop-0.5.19x86_64.AppImage` (sha256 `60a65462…`, Electron 44.9.3, `app.asar` sha256 `ceadcb0d…`), unsigned.

Testing combined static unpacking of the bundle with a live session on 2026-11-24 using a logged-in account. Driving Paper's local MCP server (`http://127.0.0.1:29979/mcp`) produced a design-system sheet, a landing page, and a login screen totaling 604 nodes and 27 tokens. All counts and quotes come directly from that session, except for the quota limit noted in the limits section.

## What they do well, and Paprika should copy

| # | Observation in Paper | Why it matters | Paprika today |
|---|----------------------|----------------|---------------|
| 1 | All 41 MCP tools carry annotations: 20 have `destructiveHint`, and the rest have `readOnlyHint` or `consequentialHint`. | Clients use these flags to decide when to ask for approval. Without them, an agent has to guess which calls are safe. | 21 of 63 tools are annotated (16 `readOnlyHint`, 2 `destructiveHint`, 1 `idempotentHint`). 42 have no annotations, including `create_nodes`, `update_nodes`, `import_document`, and `undo`. |
| 2 | Server instructions in `initialize` embed the full workflow: read the guide, outline the document, ask for the brief, look up fonts, write one visual group per call, and take a screenshot after every section. | The workflow travels with the server, so every MCP client behaves the same. | `get_design_guide` exists, while the drawing loop lives in `AGENTS.md` and human docs and is not sent in server instructions. |
| 3 | Tool descriptions say "write incrementally, the user sees you write in real time" and list six review criteria: spacing, typography, contrast, alignment, artboard fit, and repetition. | Turns a general "review your work" request into concrete checks a model can act on. | `lint_design` and visual checks cover the mechanical side; the six-criterion review pass is not written down yet. |
| 4 | Every mutating tool returns a per-domain `contentHash` (tokens, nodes, and so on) so clients can skip resending unchanged blocks. | Keeps long sessions inside the context budget. | `get_document_outline` returns a document version, without per-domain change tokens. |
| 5 | Responses split metadata and payload into two content blocks, and Paper's docs state this explicitly. | Paper's clients get the two-block format wrong frequently; documenting the response shape avoids that mistake. | Paprika returns a single content block. Keep that simpler format and document it. |
| 6 | Quota limits appear as an in-band error (`Weekly MCP limit reached. It resets in 3 days.`) and count screenshots, exports, and code reads in addition to writes. | An agent that does not budget its calls can run out mid-screen. | Paprika has no quota today. If a quota is ever added, document which tools count against it. |
| 7 | Async nodes expose state (`imageGeneration.status`: `processing` to `ready` or `error`) along with an explicit warning that screenshot and export do not wait for completion. | Prevents "the render is blank" bug reports. | `import_image` and `place_reference` are synchronous today. Keep them synchronous and state that in the docs. |
| 8 | Token creation follows ordering rules: semantic tokens before palettes, and smaller values first for numeric types. | Produces consistent design systems and avoids one-off colors. | `set_tokens` accepts tokens in any order. The design guide can recommend the same ordering. |

## Where Paprika is already ahead

The same session ran into limits in Paper that Paprika does not have:

| Capability | Paper Desktop 0.5.19 | Paprika |
|------------|----------------------|---------|
| Components and instances | None of its 41 MCP tools cover symbols, variants, or libraries. Reuse relies on tokens and cloning (`duplicate_nodes`, `<x-paper-clone>`), and states such as hover require separate frames. | Has `create_component`, `create_instance`, `detach_instance`, and `detach_tokens` with per-instance overrides, covered in `docs/en-US/mcp.md`. |
| Undo and redo | No undo or redo tools in MCP. | Exposes `undo`, `redo`, and `get_history`, recording each mutating tool as one undo step. |
| Document import | Accepts only HTML as an inbound format. | Has `import_html`, `import_document` (`.paprika.json`), `import_svg`, and `import_image`. |
| Vector and layout control | No equivalent path editing or layout alignment tools in this comparison. | Has `path_info`, `edit_path`, `combine_paths`, `convert_to_path`, `round_path_corners`, `create_shape_path`, `align_nodes`, `distribute_nodes`, `wrap_nodes`, and `layout.wrap`. |
| Canvas handoff between humans and agents | No pin or canvas review workflow. | Has canvas pins via `claim_pin`, `reply_pin`, `resolve_pin`, and `wait_for_pins`. |
| Usage quotas | Enforces a weekly MCP quota covering writes, screenshots, exports, and code reads. | No usage quota on a self-hosted server; screenshots and exports are free. |

## Backlog-worthy proposals

1. Annotate the remaining 42 tools in `server/contract/mcp.json`, and add an annotation column to both MCP tool tables. Mark `delete_*`, `archive_workspace`, `move_workspace`, and `import_document` with `destructiveHint`, and mark `show_all`, `unlock_all`, and `open_workspace` with `idempotentHint` (`readOnlyHint` is already accurate on the getter tools).
2. Ship the drawing loop in the server instructions returned by `initialize` (or inside `get_design_guide`) so it does not live only in `AGENTS.md`: one visual group per `create_nodes` call, a screenshot after each screen, the six named review criteria, and the narrowest read first.
3. Return a per-domain change token (`tokens`, `nodes`, `pages`) alongside the document version so an agent can see what changed since its last call.
4. Document the "narrow read first" ladder in `docs/en-US/mcp.md` (`get_document_outline`, then `find_nodes`, then `get_nodes` for only the needed IDs, then `get_bounds`), which kept Paper sessions within context limits.

## Limits of this study

This study documents one version of a third-party binary tested from a single authenticated account. The account's weekly MCP quota ran out before the final screens were built, so the numbers for those screens are planned design budgets and were not measured directly. None of these findings have been re-verified against later Paper releases.
