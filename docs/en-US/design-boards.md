# Design boards

Under rule 6 of `AGENTS.md`, every change that touches an interface is drawn before it is coded. The agent creates one frame per state in a Paprika document over MCP, checks it with `lint_design`, and attaches the `render_screenshot` PNGs to the PR.

This workflow produces two artifacts:

- PNGs under `docs/en-US/assets/boards/<TICKET>/`, committed with the change for reviewers and maintainers to inspect in the PR.
- The Paprika document, which holds the editable frames, tokens, and mode overrides inside the Paprika server's database. Because server databases can move or be reset, the document is also exported to git.

## The drawing loop

Drawing sessions follow six steps so the board stays reviewable while it is being built:

1. Inspect the current state first: call `get_document_outline`, use `find_nodes` to locate existing elements, and fetch only the IDs you need with `get_nodes`. Never dump the entire tree.
2. Define the design system before drawing: set theme tokens, the spacing scale, and the type ramp with `set_tokens`.
3. Add one visual group per `create_nodes` call (such as a header, a row, or a card). A human can watch the screen come together, and any mistake is confined to that group.
4. Verify each group right away: run `render_screenshot`, then `lint_design`, and record a one-line check on spacing, typography, contrast, alignment, frame fit, and repetition. Fix problems before moving on.
5. Reuse existing structures: use `duplicate_nodes` for repeated elements, components and instances for states, and `align_nodes`/`distribute_nodes` instead of placing coordinates by hand.
6. Wrap up: name the frames, export the document (below), and save the PNGs under `docs/en-US/assets/boards/<TICKET>/` whenever the change touches an interface users will judge.

These steps come from operating a competing agent MCP end to end. See [the agent MCP study](research/paper-mcp-0.5.19.md) for the comparison and what Paprika should adopt.

## Keep the document in the repository

Export the board document to `docs/en-US/design/boards.paprika.json`, matching how the landing page stores `apps/site/design/landing.paprika.json`:

```bash
# after drawing the sheets (the server holds them in <db>)
server/bin/paprika export --db <db> -o docs/en-US/design/boards.paprika.json

# after a reset: bring them back into a fresh server, then screenshot again from it
server/bin/paprika import docs/en-US/design/boards.paprika.json --db <db> --replace
```

Commit the exported file in the change that drew the sheets, or in a follow-up `chore:` commit. Use one commit per refresh so `git log` records how each screen evolved, much like an undo stack.

## Why this exists

On 2026-11-22, the server at `127.0.0.1:4777` moved from a host-run `paprika serve` to the compose stack with a fresh volume. The document holding the `Interfaces` page (which contained the PAP-B-030 component sheet, the PAP-B-034 team-panel sheet, and a PAP-B-026 sheet drawn minutes earlier) disappeared from `list_workspaces`, and the sheets had to be redrawn from the drawing scripts. The PNGs survived, while the editable source was lost.

The committed JSON is a recovery copy; agents still draw in whichever Paprika server the ticket points to. Exporting means losing that server takes a reload instead of a redraw. Right now, the repository holds the PAP-B-026 destructive-actions sheet, which was the only one still available. The lost sheets are recorded as PNGs and in the ADRs written from them.
