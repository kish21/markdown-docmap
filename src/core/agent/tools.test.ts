import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { INTERNAL_LIMITS } from "../config/config";
import { createMarkdownItEngine } from "../markdown/markdown-it-engine";
import {
  checkDocTool,
  conflictsTool,
  decisionsTool,
  docsForCodeTool,
  outlineTool,
  plansTool,
  questionsTool,
  readingOrderTool,
  searchTool,
  sectionTool,
  TOOLS,
} from "./tools";

const NOW = Date.parse("2026-11-16T12:00:00Z");
const plan = {
  file: "docs/plan.md",
  text: "# Search plan\n\n**Goal:** fast.\n\n## Steps\n\n- [x] a\n- [ ] b\n\nDo we keep v1?\n\nDecision: keep zero runtime dependencies.\n\nSee `src/gone.ts` and `src/app.ts`.\n",
  modified: NOW,
};

describe("agent tools", () => {
  it("plans, questions, decisions, search, outline, section, conflicts, reading order and check answer in Markdown", () => {
    const engine = createMarkdownItEngine();
    expect(plansTool([plan, { file: "notes.md", text: "# Notes\n", modified: NOW }], NOW, 90, 100)).toContain(
      "[Search plan](docs/plan.md) | 1/2\u00a0(50%) | in progress",
    );
    expect(questionsTool([plan], NOW)).toContain("- Do we keep v1? _([line 10](docs/plan.md#L10))_");
    expect(decisionsTool([plan])).toContain(
      "- keep zero runtime dependencies. _([line 12](docs/plan.md#L12))_",
    );
    const found = searchTool([plan], "runtime");
    expect(found).toContain('Search results for "runtime"');
    expect(found).toContain("**Search plan › Steps**");
    expect(found).toContain("[line 12](docs/plan.md#L12)");
    expect(searchTool([plan], "x")).toContain("at least 2 characters");
    const outline = outlineTool(plan, engine);
    expect(outline).toContain("- Search plan (lines 1–15, ~27 words)\n  - Steps (lines 5–15, ~22 words)");
    expect(outline).toContain("## Open tasks (1)\n- b (line 8)");
    expect(checkDocTool(plan, (p) => p === "src/app.ts")).toContain("- `src/gone.ts`");

    // docmap_section
    const sec = sectionTool(plan, "steps", engine);
    expect(sec).toContain("# docs/plan.md — Steps (lines 5–15)");
    expect(sec).toContain("- [ ] b");
    expect(sectionTool(plan, "nonexistent", engine)).toContain("Available headings:");

    // docmap_conflicts
    const conflicts = conflictsTool([
      { file: "docs/a.md", text: "Database: Postgres\n", modified: NOW },
      { file: "docs/b.md", text: "Database: SQLite\n", modified: NOW },
    ]);
    expect(conflicts).toContain("# Conflicting facts (1)");
    expect(conflicts).toContain("Postgres");
    expect(conflicts).toContain("SQLite");

    // docmap_reading_order
    const order = readingOrderTool(
      [
        { file: "README.md", text: "# My App\n\nSee [plan](docs/plan.md).\n", modified: NOW },
        { file: "AGENTS.md", text: "# Agent rules\n", modified: NOW },
        plan,
      ],
      NOW,
      90,
    );
    expect(order).toContain("README.md");
    expect(order).not.toContain("AGENTS.md");

    // truncation notices
    expect(plansTool([plan, { ...plan, file: "docs/plan2.md" }], NOW, 90, 1)).toContain(
      "Showing 1 of 2 plans (truncated)",
    );
    expect(decisionsTool([plan, { ...plan, file: "docs/plan2.md" }], 1)).toContain(
      "Showing first 1 decisions (truncated)",
    );
    expect(searchTool([plan], "keep", 1, 1)).toContain("truncated");
  });

  it("caps open questions and conflicts on large workspaces while preserving small-project output", () => {
    // Small project: exact output, no truncation
    const smallQ = questionsTool([plan], NOW);
    expect(smallQ).not.toContain("truncated");
    expect(smallQ).toContain("_1 question in 1 file");

    // Large question set: caps total and per-file questions, preserves total count in header
    const manyQDocs = Array.from({ length: 20 }, (_, i) => ({
      file: `docs/q-${i}.md`,
      text: `# Doc ${i}\n\n${Array.from({ length: 10 }, (__, j) => `Should doc ${i} handle case ${j}?`).join("\n\n")}\n`,
      modified: NOW,
    }));
    const cappedQ = questionsTool(manyQDocs, NOW);
    expect(cappedQ.length).toBeLessThanOrEqual(INTERNAL_LIMITS.aiToolMaxChars);
    expect(cappedQ).toContain("_200 questions in 20 files");
    expect(cappedQ).toContain(`Showing ${INTERNAL_LIMITS.aiToolQuestions} of 200 questions`);
    expect(cappedQ).toContain("more in this file");

    // High-cardinality conflicts: prioritizes 2-way disagreements and caps values & files per value
    const conflictDocs = Array.from({ length: 30 }, (_, i) => ({
      file: `docs/c-${i}.md`,
      text: `ContentId: id-${i}\nTimeout: ${i < 15 ? "30s" : "60s"}\n`,
      modified: NOW,
    }));
    const cappedC = conflictsTool(conflictDocs);
    expect(cappedC.length).toBeLessThanOrEqual(INTERNAL_LIMITS.aiToolMaxChars);
    expect(cappedC.indexOf("**Timeout:**")).toBeLessThan(cappedC.indexOf("**ContentId:**"));
    expect(cappedC).toContain("+12 more");
    expect(cappedC).toContain("and 26 more values");
  });

  it("resolves nested relative links in readingOrderTool and URL-encodes links in decisions/search", () => {
    const order = readingOrderTool(
      [
        { file: "docs/design/alpha.md", text: "# Alpha design\n", modified: NOW },
        { file: "docs/design/beta.md", text: "# Beta design\n", modified: NOW },
        { file: "docs/design/gamma.md", text: "# Gamma design\n", modified: NOW },
        { file: "docs/design/zeta.md", text: "# Zeta design\n", modified: NOW },
        { file: "docs/guides/one.md", text: "# One\n\nSee [zeta](../design/zeta.md).\n", modified: NOW },
        { file: "docs/design/two.md", text: "# Two\n\nSee [zeta](zeta.md).\n", modified: NOW },
      ],
      NOW,
      90,
    );
    expect(order.indexOf("Zeta design")).toBeGreaterThan(-1);
    expect(order.indexOf("Zeta design")).toBeLessThan(order.indexOf("Alpha design"));

    const spaced = {
      file: "docs/my plan (v2).md",
      text: "# Spaced\n\nDecision: keep it simple.\n",
      modified: NOW,
    };
    expect(decisionsTool([spaced])).toContain("docs/my%20plan%20%28v2%29.md#L3");
    expect(searchTool([spaced], "simple")).toContain("docs/my%20plan%20%28v2%29.md#L3");
  });

  it("docsForCodeTool finds direct and relative mentions, ignores fenced code blocks, rejects traversal, and caps large results", () => {
    const docs = [
      {
        file: "docs/plan.md",
        text: "# Rollout Plan\n\nPrimary entry is `src/core/app.ts`.\n\n```ts\n// `src/core/app.ts` inside a fenced block must be ignored\n```\n\nAlso update `./src/core/app.ts` when changing routes.\n",
        modified: NOW,
      },
      {
        file: "docs/design/arch.md",
        text: "# Architecture\n\nSee `../../src/core/app.ts` for startup wiring.\n",
        modified: NOW,
      },
      {
        file: "src/core/README.md",
        text: "# Core\n\nMain module: `./app.ts`.\n",
        modified: NOW,
      },
      {
        file: "docs/only-fenced.md",
        text: "# Fenced Only\n\n```md\nMentions `src/core/app.ts` only in a code block.\n```\n",
        modified: NOW,
      },
      {
        file: "docs/my spec (v2).md",
        text: "# My Spec\n\nCovers `src/core/app.ts` behavior.\n",
        modified: NOW,
      },
    ];

    const res = docsForCodeTool(docs, "src/core/app.ts");
    expect(res).toContain("# Docs mentioning `src/core/app.ts` (4 docs)");
    expect(res).toContain("[Rollout Plan](docs/plan.md)");
    expect(res).toContain("[line 3](docs/plan.md#L3)");
    expect(res).toContain("[line 9](docs/plan.md#L9)");
    expect(res).not.toContain("#L6");
    expect(res).toContain("[Architecture](docs/design/arch.md)");
    expect(res).toContain("[line 3](docs/design/arch.md#L3)");
    expect(res).toContain("[Core](src/core/README.md)");
    expect(res).toContain("[line 3](src/core/README.md#L3)");
    expect(res).toContain("docs/my%20spec%20%28v2%29.md#L3");
    expect(res).not.toContain("docs/only-fenced.md");

    // Accepts leading ./ on the queried path too
    expect(docsForCodeTool(docs, "./src/core/app.ts")).toBe(res);

    // Rejects paths outside the workspace
    expect(docsForCodeTool(docs, "../outside.ts")).toContain("inside the workspace");
    expect(docsForCodeTool(docs, "src/../../outside.ts")).toContain("inside the workspace");
    expect(docsForCodeTool(docs, "/etc/passwd")).toContain("inside the workspace");

    // Caps large results (many docs and many lines per doc)
    const manyDocs = Array.from({ length: 80 }, (_, i) => ({
      file: `docs/d-${String(i).padStart(2, "0")}.md`,
      text: `# Doc ${i}\n\n${Array.from({ length: 12 }, (__, j) => `Line ${j} references \`src/hot.ts\` with extra context.`).join("\n")}\n`,
      modified: NOW,
    }));
    const capped = docsForCodeTool(manyDocs, "src/hot.ts");
    expect(capped.length).toBeLessThanOrEqual(INTERNAL_LIMITS.aiToolMaxChars);
    expect(capped).toContain("more mentions in this file");
    expect(capped).toContain("truncated");
  });

  it("package.json declares exactly these tools for Copilot (names, schemas), behind the level-2 setting", () => {
    const declared = JSON.parse(readFileSync("package.json", "utf8")).contributes.languageModelTools as {
      name: string;
      inputSchema: unknown;
      when: string;
    }[];
    expect(declared.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name));
    expect(TOOLS.map((t) => t.name)).toEqual([
      "docmap_plans",
      "docmap_open_questions",
      "docmap_outline",
      "docmap_section",
      "docmap_check_doc",
      "docmap_docs_for_code",
      "docmap_decisions",
      "docmap_search",
      "docmap_conflicts",
      "docmap_reading_order",
    ]);
    for (const t of declared) {
      expect(t.inputSchema).toEqual(TOOLS.find((d) => d.name === t.name)?.inputSchema);
      expect(t.when).toBe("config.docmap.ai.tools");
    }
  });
});
