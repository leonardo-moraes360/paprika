# Suggestions: proposed issue forms

Proposal for the "Send a suggestion" entry in the app (board: `../draw-suggestions.mjs`).
After the board is approved these files move to `.github/ISSUE_TEMPLATE/` and the labels `idea` and `bug` are created.

The app opens `https://github.com/leonardo-moraes360/paprika/issues/new` with:

| Query parameter | Value | When |
| --- | --- | --- |
| `template` | `idea.yml` or `bug_report.yml` | always |
| `title` | `[Idea]: <summary>` / `[Bug]: <summary>` | when the summary is filled |
| `environment` | version, install kind (compose/image/source), browser name + major version, OS family, UI language | only when "Include version and environment" is checked (default on) |

Never sent: workspace or page names, file paths, team name or keys, profile name, hostname, IP, full user agent.
Nothing goes through the Paprika server: the browser opens the URL in a new tab and the person publishes with their own GitHub account.
