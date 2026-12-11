import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { INTERNAL_LIMITS } from "../core/config/config";
import { callTool, handle, listDocs, readDoc, scanDocs } from "./server";

const dir = mkdtempSync(path.join(tmpdir(), "docmap-mcp-"));
mkdirSync(path.join(dir, "docs"));
mkdirSync(path.join(dir, "node_modules", "x"), { recursive: true });
mkdirSync(path.join(dir, "src"));
writeFileSync(path.join(dir, "src", "app.ts"), "export {}\n");
writeFileSync(
  path.join(dir, "docs", "plan.md"),
  "# Rollout plan\n\n- [x] a\n- [ ] b\n\nShould we cache?\n\nDecision: ship offline-first.\n\nSee `src/app.ts` and `src/gone.ts`.\n",
);
writeFileSync(path.join(dir, "node_modules", "x", "README.md"), "# dep\n");

describe("MCP server", () => {
  it("speaks MCP: initialize, tools/list, unknown methods, notifications", () => {
    expect(
      handle({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }, dir),
    ).toMatchObject({
      id: 1,
      result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "docmap" } },
    });
    const list = handle({ id: 2, method: "tools/list" }, dir) as { result: { tools: { name: string }[] } };
    expect(list.result.tools.map((t) => t.name)).toContain("docmap_check_doc");
    expect(list.result.tools.map((t) => t.name)).toContain("docmap_docs_for_code");
    expect(handle({ id: 3, method: "nope" }, dir)).toMatchObject({ error: { code: -32601 } });
    expect(handle({ method: "notifications/initialized" }, dir)).toBeUndefined();
  });

  it("lists docs (skipping dependencies) and answers each tool", () => {
    expect(listDocs(dir).map((d) => d.file)).toEqual(["docs/plan.md"]);
    expect(callTool("docmap_plans", {}, dir).text).toContain("[Rollout plan](docs/plan.md) | 1/2 (50%)");
    expect(callTool("docmap_open_questions", {}, dir).text).toContain(
      "- Should we cache? _([line 6](docs/plan.md#L6))_",
    );
    expect(callTool("docmap_decisions", {}, dir).text).toContain("ship offline-first.");
    expect(callTool("docmap_search", { query: "offline-first" }, dir).text).toContain("docs/plan.md");
    expect(callTool("docmap_search", { query: "a" }, dir)).toMatchObject({ isError: true });
    expect(callTool("docmap_check_doc", { file: "docs/plan.md" }, dir).text).toContain("- `src/gone.ts`");
    expect(callTool("docmap_check_doc", { file: "docs/plan.md" }, dir).text).not.toContain("src/app.ts`\n");
    const mentions = callTool("docmap_docs_for_code", { file: "src/app.ts" }, dir);
    expect(mentions.isError).toBe(false);
    expect(mentions.text).toContain("[Rollout plan](docs/plan.md)");
    expect(mentions.text).toContain("[line 10](docs/plan.md#L10)");
    const call = handle(
      {
        id: 4,
        method: "tools/call",
        params: { name: "docmap_outline", arguments: { file: "docs/plan.md" } },
      },
      dir,
    );
    expect(call).toMatchObject({ result: { isError: false, content: [{ type: "text" }] } });
    expect(callTool("docmap_readiness", { file: "docs/plan.md" }, dir)).toMatchObject({ isError: true });
  });

  it("reads nothing outside its folder, and only Markdown", () => {
    expect(readDoc("../etc/passwd.md", dir)).toBeUndefined();
    expect(readDoc("/etc/hosts", dir)).toBeUndefined();
    expect(readDoc("src/app.ts", dir)).toBeUndefined();
    expect(callTool("docmap_outline", { file: "../x.md" }, dir)).toMatchObject({ isError: true });
    expect(callTool("docmap_docs_for_code", { file: "../outside.ts" }, dir)).toMatchObject({ isError: true });
    expect(callTool("docmap_docs_for_code", { file: "/etc/passwd" }, dir)).toMatchObject({ isError: true });
    expect(callTool("docmap_docs_for_code", { file: "src/.env" }, dir)).toMatchObject({ isError: true });
  });

  it("refuses symlinks pointing to secret .env files in docmap_check_doc and readDoc", () => {
    writeFileSync(path.join(dir, "src", ".env"), "SECRET=123\n");
    writeFileSync(
      path.join(dir, "docs", "env-ref.md"),
      "# Env\n\nSee `src/app.ts` and `src/link-to-env.txt`.\n",
    );
    let symlinkCreated = false;
    try {
      symlinkSync(path.join(dir, "src", ".env"), path.join(dir, "src", "link-to-env.txt"));
      symlinkSync(path.join(dir, "src", ".env"), path.join(dir, "docs", "link-to-env.md"));
      symlinkCreated = true;
    } catch {
      // On Windows without Developer Mode, symlink creation may fail with EPERM
    }
    const res = callTool("docmap_check_doc", { file: "docs/env-ref.md" }, dir);
    expect(res.isError).toBe(false);
    // Real code file exists; symlink pointing to .env must NOT be confirmed as existing
    expect(res.text).not.toContain("`src/app.ts`");
    if (symlinkCreated) {
      expect(res.text).toContain("`src/link-to-env.txt`");
      expect(readDoc("docs/link-to-env.md", dir)).toBeUndefined();
    }
  });

  it("bounds every tool reply on a generated large docs folder while staying useful", () => {
    const bigDir = mkdtempSync(path.join(tmpdir(), "docmap-mcp-large-"));
    mkdirSync(path.join(bigDir, "docs"), { recursive: true });
    writeFileSync(path.join(bigDir, "README.md"), "# Large Project\n\nSee [doc 0](docs/doc-000.md).\n");

    const fileCount = 120;
    for (let i = 0; i < fileCount; i++) {
      const id = String(i).padStart(3, "0");
      const db = i % 2 === 0 ? "Postgres" : "SQLite";
      const lines = [
        `# Plan ${id}`,
        "",
        `ContentId: 00000000-0000-0000-0000-000000000${id}`,
        `PageTitle: Documentation Article Number ${id} For Large Workspace`,
        `MetaSocialImage: hero-image-${id}.png`,
        `Database: ${db}`,
        "",
        `- [ ] Implement milestone ${id} for architecture rollout`,
        "",
        `- Should we migrate service ${id} before the architecture freeze?`,
        `- How should team ${id} validate latency budgets?`,
        `- Does module ${id} still depend on legacy storage?`,
        `- Can we drop the fallback path in component ${id}?`,
        "",
        `Decision: keep module ${id} backward compatible during architecture migration.`,
      ];
      writeFileSync(path.join(bigDir, "docs", `doc-${id}.md`), `${lines.join("\n")}\n`);
    }

    // One large doc with many headings, a huge section, and many missing code paths
    const bigDocLines = ["# Giant Spec", "", "## Huge Section", ""];
    for (let i = 0; i < 400; i++) {
      bigDocLines.push(
        `Paragraph ${i}: detailed specification text with \`src/missing/file-${i}.ts\` reference.`,
      );
    }
    for (let i = 0; i < 300; i++) {
      bigDocLines.push(`### Heading ${i}`, "", `Details for heading ${i}.`, "");
    }
    writeFileSync(path.join(bigDir, "docs", "giant.md"), `${bigDocLines.join("\n")}\n`);

    const cap = INTERNAL_LIMITS.aiToolMaxChars;

    const conflicts = callTool("docmap_conflicts", {}, bigDir);
    expect(conflicts.isError).toBe(false);
    expect(conflicts.text.length).toBeLessThanOrEqual(cap);
    expect(conflicts.text).toContain("**Database:**");
    expect(conflicts.text).toContain("Postgres");
    expect(conflicts.text).toContain("SQLite");

    const questions = callTool("docmap_open_questions", {}, bigDir);
    expect(questions.isError).toBe(false);
    expect(questions.text.length).toBeLessThanOrEqual(cap);
    expect(questions.text).toContain(`${fileCount * 4} questions`);
    expect(questions.text).toContain("truncated");

    const plans = callTool("docmap_plans", {}, bigDir);
    expect(plans.isError).toBe(false);
    expect(plans.text.length).toBeLessThanOrEqual(cap);

    const decisions = callTool("docmap_decisions", {}, bigDir);
    expect(decisions.isError).toBe(false);
    expect(decisions.text.length).toBeLessThanOrEqual(cap);

    const search = callTool("docmap_search", { query: "architecture" }, bigDir);
    expect(search.isError).toBe(false);
    expect(search.text.length).toBeLessThanOrEqual(cap);

    const readingOrder = callTool("docmap_reading_order", {}, bigDir);
    expect(readingOrder.isError).toBe(false);
    expect(readingOrder.text.length).toBeLessThanOrEqual(cap);

    const outline = callTool("docmap_outline", { file: "docs/giant.md" }, bigDir);
    expect(outline.isError).toBe(false);
    expect(outline.text.length).toBeLessThanOrEqual(cap);

    const section = callTool("docmap_section", { file: "docs/giant.md", heading: "Huge Section" }, bigDir);
    expect(section.isError).toBe(false);
    expect(section.text.length).toBeLessThanOrEqual(cap);

    const check = callTool("docmap_check_doc", { file: "docs/giant.md" }, bigDir);
    expect(check.isError).toBe(false);
    expect(check.text.length).toBeLessThanOrEqual(cap);
    expect(check.text).toContain("truncated");

    // Partial-scan notice when scanDocs hits file or byte cap
    const partial = scanDocs(bigDir, 10, INTERNAL_LIMITS.inboxTotalScanBytes);
    expect(partial.docs.length).toBe(10);
    expect(partial.skipped).toBeGreaterThan(100);
    const noted = callTool("docmap_reading_order", {}, bigDir, () => partial);
    expect(noted.text).toContain("workspace scan capped at 10 docs");
    expect(noted.text.length).toBeLessThanOrEqual(cap);

    const notedMentions = callTool(
      "docmap_docs_for_code",
      { file: "src/missing/file-0.ts" },
      bigDir,
      () => partial,
    );
    expect(notedMentions.isError).toBe(false);
    expect(notedMentions.text).toContain("workspace scan capped at 10 docs");
    expect(notedMentions.text.length).toBeLessThanOrEqual(cap);
  });
});
