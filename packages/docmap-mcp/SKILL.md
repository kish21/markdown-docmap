---
name: docmap
description: Navigate, search, and audit a repository's Markdown docs via docmap's local stdio MCP tools (docmap_outline, docmap_section, docmap_plans, docmap_open_questions, docmap_decisions, docmap_search, docmap_conflicts, docmap_reading_order, docmap_docs_for_code, docmap_check_doc) before reading long files.
---

# docmap — Markdown Navigation & Audit Skill

Use docmap's local MCP tools to inspect Markdown documentation quickly without loading entire long files into context.

All tools are **read-only**, run locally over stdio, make **zero network requests**, collect **zero telemetry**, and are strictly confined to the configured workspace directory.

## Available Tools

| Tool | Input | When to use |
|---|---|---|
| `docmap_outline` | `{ "file": "relative/path.md" }` | **Before reading any long Markdown file.** Returns headings with levels, line ranges, and approximate word counts, plus open tasks and open questions. |
| `docmap_section` | `{ "file": "relative/path.md", "heading": "Section" }` | **When you only need one section of a long doc.** Extracts just that section's Markdown and line range without loading the whole file. |
| `docmap_search` | `{ "query": "phrase" }` | **When looking for where a topic, setting, or term is documented.** Case-insensitive plain-text search across all Markdown docs with heading trails and 1-based line numbers. |
| `docmap_reading_order` | `{}` | **At the start of a fresh session.** Returns the recommended reading order: README, architecture, design docs, specs, recent decisions, active plans, and runbooks. |
| `docmap_plans` | `{}` | **When asked about project status, roadmap, or plans.** Scans Markdown docs and returns one consolidated table: progress, status, owners, dates/overdue items, open questions, risks, decisions, and what needs attention. |
| `docmap_open_questions` | `{}` | **When looking for blockers, decisions needed, or unresolved items.** Lists every open question across all Markdown docs with file paths, line numbers, and named people. |
| `docmap_decisions` | `{}` | **When checking past architecture or product decisions.** Extracts every `Decision:`, `We decided:`, or `We chose:` line across all Markdown docs with file paths and line numbers. |
| `docmap_conflicts` | `{}` | **When checking for contradictions across docs.** Finds `key: value` facts stated differently in two or more Markdown docs. |
| `docmap_check_doc` | `{ "file": "relative/path.md" }` | **When verifying whether a doc is up to date with the codebase.** Checks every file, folder, and path named in backticks against the repository and lists the ones that no longer exist. |
| `docmap_docs_for_code` | `{ "file": "src/foo/bar.ts" }` | **Before or after editing a code file.** Lists every Markdown doc that mentions that workspace path, with line numbers and snippets. |

## Recommended Workflow

1. **Before reading a long Markdown file (> ~100 lines):**
   - Call `docmap_outline` with the workspace-relative path (e.g. `docs/architecture.md`).
   - Use the returned heading line numbers to read only the section(s) you need.
2. **To find where a topic is covered across many docs:**
   - Call `docmap_search` with a short phrase (at least 2 characters) to get exact file paths, heading trails, and line numbers.
3. **To get oriented in a repository with many docs:**
   - Call `docmap_plans` to see active plans, completion status, and overdue or stale items.
   - Call `docmap_open_questions` and `docmap_decisions` to surface unresolved blockers and locked choices.
4. **Before trusting or updating a design doc or spec:**
   - Call `docmap_check_doc` on the file to find broken or moved code paths it still references.
5. **Before or after editing a code file:**
   - Call `docmap_docs_for_code` with its workspace-relative path to see which design docs, specs, decisions, or runbooks mention it.

## Constraints

- Always pass **workspace-relative** paths (e.g. `docs/plan.md`, not absolute paths or `../` traversals — paths outside the target folder are rejected).
- Only Markdown files (`.md`, `.markdown`, `.mdc`) are inspected; dependency and build directories (`node_modules`, `.git`, `dist`, `build`, etc.) are skipped automatically.
