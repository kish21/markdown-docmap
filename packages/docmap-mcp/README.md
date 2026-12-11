# docmap-mcp

Local stdio [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) server for [docmap](https://github.com/kish21/markdown-docmap) — gives Claude Desktop, Claude Code, Cursor, Antigravity, and other MCP-compatible agents fast, structured access to a project's Markdown docs without installing VS Code.

- **Zero runtime dependencies** — single standalone Node.js bundle (`node >= 22`)
- **Zero network access & zero telemetry** — runs 100% locally over stdio
- **Read-only & sandboxed** — confined strictly to the target folder (`process.argv[2]` or `process.cwd()`); path traversal outside the folder is rejected

## Tools

- `docmap_plans` — Every plan in the folder's Markdown docs as one table (progress, status, owners, dates/overdue, open questions, risks, decisions, what needs attention).
- `docmap_open_questions` — Every open question across all Markdown docs, grouped by file with line numbers and named owners.
- `docmap_decisions` — Every recorded decision (`Decision:`, `We decided:`, `We chose:`…) across all Markdown docs, grouped by file with line numbers.
- `docmap_search` — Case-insensitive plain-text search across all Markdown docs, returning matching files, heading trails, line numbers, and snippets.
- `docmap_outline` — A Markdown file's headings with levels, line ranges, and approximate word counts, plus open tasks and questions (call before reading a long doc).
- `docmap_section` — Extract a single section of a Markdown file by heading text (with its line range), so you do not have to read an entire long document.
- `docmap_check_doc` — File and folder paths a Markdown doc names in `` `code` `` that no longer exist in the repository.
- `docmap_docs_for_code` — Markdown docs that mention a workspace code file, with line numbers and snippets (call before or after editing code).
- `docmap_conflicts` — Contradicting `key: value` facts stated differently across the folder's Markdown docs.
- `docmap_reading_order` — Recommended reading order for a fresh session in this repository (README, architecture, design docs, specs, recent decisions, active plans, runbooks).

## Quick Start

```bash
npx -y docmap-mcp /path/to/your/project
```

If no folder argument is passed, `docmap-mcp` uses the current working directory.

### CLI Helpers

```bash
npx -y docmap-mcp --help                     # Usage and tool summary
npx -y docmap-mcp --version                  # Print version
npx -y docmap-mcp --print-skill              # Print SKILL.md to stdout (strictly read-only)
```

## Agent Configuration

### Claude Desktop (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "docmap": {
      "command": "npx",
      "args": ["-y", "docmap-mcp", "/absolute/path/to/your/project"]
    }
  }
}
```

### Claude Code

Using the CLI:

```bash
claude mcp add docmap -- npx -y docmap-mcp /absolute/path/to/your/project
```

Or in your project's `.mcp.json`:

```json
{
  "mcpServers": {
    "docmap": {
      "command": "npx",
      "args": ["-y", "docmap-mcp", "."]
    }
  }
}
```

### Cursor (`.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "docmap": {
      "command": "npx",
      "args": ["-y", "docmap-mcp", "${workspaceFolder}"]
    }
  }
}
```

### Antigravity (`mcp_config.json`)

```json
{
  "mcpServers": {
    "docmap": {
      "command": "npx",
      "args": ["-y", "docmap-mcp", "/absolute/path/to/your/project"]
    }
  }
}
```

## Agent Skill (`SKILL.md`)

`docmap-mcp` itself is strictly read-only and never writes to disk. To give your agent the ready-to-use [`SKILL.md`](./SKILL.md) so it knows when to call `docmap_outline`, `docmap_search`, `docmap_plans`, `docmap_open_questions`, `docmap_decisions`, `docmap_docs_for_code`, and `docmap_check_doc`, print and save it wherever your agent expects skills:

```bash
npx -y docmap-mcp --print-skill > .claude/skills/docmap/SKILL.md
```

## License

MIT — see [LICENSE](./LICENSE).
