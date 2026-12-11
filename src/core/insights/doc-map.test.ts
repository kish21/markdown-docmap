import { describe, expect, it } from "vitest";
import {
  type DocMapEntry,
  docMapSection,
  importsAgents,
  isDocmapTemplate,
  MAP_END,
  MAP_START,
  planDocMap,
  withDocMap,
} from "./doc-map";

describe("doc map", () => {
  const section = docMapSection([
    {
      kind: "decision",
      folder: "doc/adr",
      count: 12,
      team: { from: "doc/adr/template.md", headings: ["why", "choice"] },
    },
    { kind: "design", count: 0 },
    { kind: "runbook", folder: "docs/runbooks", count: 1 },
  ]);

  it("the team's format wins; else the named format with its required parts; a missing folder is a suggestion", () => {
    expect(section).toContain(
      "| Decision record | `doc/adr/` (12 docs) | The team's format, from `doc/adr/template.md`: why · choice |",
    );
    expect(section).toContain(
      "| Design doc | `docs/design/` (suggested; none yet) | [Google design doc](https://www.industrialempathy.com/posts/design-docs-at-google/): Context and scope · Goals and non-goals · The actual design · Alternatives considered |",
    );
    // no single standard for runbooks: docmap's own template, said plainly to be a suggestion
    expect(section).toContain(
      "| Runbook | `docs/runbooks/` (1 doc) | docmap's suggested template (no single standard exists): When to use it · Before you start · Steps · Check it worked · Roll back · If it goes wrong |",
    );
    expect(section).toContain("suggestions, not rules");
    expect(section).toContain("After each session");
    expect(section).toContain("docs/build-log.md");
    expect(section).toContain("STATUS.md");
    const ds = docMapSection([{ kind: "design-system", count: 0 }]);
    expect(ds).toContain(
      "| Design system (DESIGN.md) | `DESIGN.md` (suggested; none yet) | docmap's suggested template",
    );
    expect(docMapSection([{ kind: "design-system", count: 1 }])).toContain("| `DESIGN.md` |");
    expect(section.startsWith(MAP_START) && section.endsWith(MAP_END)).toBe(true);
  });

  it("is added at the end once, then replaced in place — the rest of the file untouched", () => {
    const first = withDocMap("# Agents\n\nRules.\n", section);
    expect(first).toBe(`# Agents\n\nRules.\n\n${section}\n`);
    const again = withDocMap(`${first}\n## After\n`, docMapSection([{ kind: "spec", count: 0 }]));
    expect(again.split(MAP_START).length).toBe(2);
    expect(again).toContain("Feature spec");
    expect(again).not.toContain("Decision record");
    expect(again.startsWith("# Agents\n\nRules.\n\n")).toBe(true);
    expect(again.endsWith("\n## After\n")).toBe(true);
    expect(withDocMap("", section)).toBe(`${section}\n`);
  });

  it("a table cell cannot be broken by a heading with a pipe", () => {
    const s = docMapSection([{ kind: "decision", count: 0, team: { from: "t.md", headings: ["a|b"] } }]);
    expect(s).toContain("a\\|b");
  });

  it("#34: a project with design docs gets a 'read them before building' line; none, no line", () => {
    const withDesign = docMapSection([
      { kind: "design", folder: "docs/design", count: 2 },
      { kind: "design-system", count: 1 },
      { kind: "architecture", count: 0 },
    ]);
    expect(withDesign).toContain(
      "**Before building:** read the design doc(s) in `docs/design/`, `DESIGN.md` first and build to them.",
    );
    expect(withDesign.indexOf("Before building")).toBeLessThan(withDesign.indexOf("| Kind |"));
    expect(withDesign.endsWith(MAP_END)).toBe(true);
    expect(section).not.toContain("Before building");
  });

  it("knows a CLAUDE.md that already imports AGENTS.md", () => {
    expect(importsAgents("@AGENTS.md\n")).toBe(true);
    expect(importsAgents("# Notes\nSee AGENTS.md")).toBe(false);
  });

  it("planDocMap writes template files with hints, shrinks AGENTS.md, leaves existing files alone, and is idempotent", () => {
    const entries: DocMapEntry[] = [
      {
        kind: "decision",
        folder: "docs/adr",
        count: 5,
        team: { from: "5 docs in docs/adr", headings: ["decision", "why"] },
      },
      { kind: "design", count: 0 },
      { kind: "spec", count: 0 },
      { kind: "runbook", folder: "docs", count: 1 },
      { kind: "architecture", folder: "docs", count: 1 },
      { kind: "design-system", count: 1 },
      { kind: "test-plan", count: 0 },
      {
        kind: "postmortem",
        count: 0,
        team: { from: "docs/templates/postmortem.md", headings: ["Impact", "Timeline"] },
      },
      { kind: "release-notes", folder: "status/releases", count: 2 },
    ];

    // Baseline (before template files): inline section lists
    const inlineSection = docMapSection(entries);

    // Run 1: creates templates for every kind without a team format or an existing file — named public
    // standards (design doc, spec, architecture) included, so agents get the hints for the docs they write most
    const run1 = planDocMap(entries, new Set());
    expect(run1.templatesToCreate.map((t) => t.path)).toEqual([
      "docs/templates/design.md",
      "docs/templates/spec.md",
      "docs/templates/runbook.md",
      "docs/templates/architecture.md",
      "docs/templates/design-system.md",
      "docs/templates/test-plan.md",
      "docs/templates/release-notes.md",
    ]);

    // A named standard keeps its name and link in AGENTS.md, and points to the hint file instead of listing parts
    const specRow = run1.section.split("\n").find((l) => l.startsWith("| Feature spec"));
    expect(specRow).toContain("Spec Kit](");
    expect(specRow).toContain("`docs/templates/spec.md`");
    const spec = run1.templatesToCreate.find((t) => t.kind === "spec");
    expect(spec?.content).toMatch(/<!-- .+ -->/);

    // Created template files include both headings and section hints, plus the docmap marker
    const runbook = run1.templatesToCreate.find((t) => t.kind === "runbook");
    expect(runbook?.content).toContain("## When to use it");
    expect(runbook?.content).toContain(
      "<!-- The alert, symptom or task that brings you here — and when NOT to use it. -->",
    );
    expect(isDocmapTemplate(runbook?.content ?? "")).toBe(true);

    // Existing team template (postmortem) is never overwritten and keeps its row as before
    expect(run1.templatesToCreate.some((t) => t.kind === "postmortem")).toBe(false);
    expect(run1.section).toContain(
      "The team's format, from `docs/templates/postmortem.md`: Impact · Timeline",
    );

    // AGENTS.md rows point to docs/templates/<kind>.md and AGENTS.md does not grow (actually shrinks)
    expect(run1.section).toContain("see `docs/templates/runbook.md`");
    expect(run1.section).not.toContain("When to use it · Before you start");
    expect(run1.section.length).toBeLessThan(inlineSection.length);

    // Even if a file already exists on disk without team metadata, never overwrite it
    const existingOnDisk = new Set(run1.templatesToCreate.map((t) => t.path));
    const run2 = planDocMap(entries, existingOnDisk);
    expect(run2.templatesToCreate).toEqual([]);
    expect(run2.section).toBe(run1.section);

    // Applying to AGENTS.md twice changes nothing the second time
    const agentsAfterRun1 = withDocMap("# Agents\n", run1.section);
    const agentsAfterRun2 = withDocMap(agentsAfterRun1, run2.section);
    expect(agentsAfterRun2).toBe(agentsAfterRun1);
  });
});
