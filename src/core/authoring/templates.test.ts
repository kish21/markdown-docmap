import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { planRow } from "../insights/plans";
import { createMarkdownItEngine } from "../markdown/markdown-it-engine";
import { DOC_TYPES, docTemplate, docType, localDate, localDateTime, slugify } from "./templates";

describe("doc templates", () => {
  it("a fresh plan shows on the Plans dashboard, even under a name that does not say plan", () => {
    const text = docTemplate(docType("plan"), "Checkout rollout", "2026-11-16");
    const now = Date.parse("2026-11-16T12:00:00Z");
    expect(planRow(text, "checkout.md", now, now, 90)).toBeDefined();
  });

  it("every template parses with one title, its sections as ## headings, and no visible hint text", () => {
    const engine = createMarkdownItEngine();
    for (const t of DOC_TYPES) {
      const text = docTemplate(t, `My ${t.label}`, "2026-11-16");
      const r = engine.parse(text, 1, { readingTools: true });
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      expect(r.document.headings.map((h) => h.text)).toEqual([
        `My ${t.label}`,
        ...t.sections.map((s) => (s[0] === "YYYY-MM-DD" ? "2026-11-16" : s[0].replace(/^###\s+/, ""))),
      ]);
      expect(r.document.html).not.toContain("&lt;!--");
      if (t.id === "agents") {
        expect(text.startsWith(`# My ${t.label}\n`)).toBe(true);
      } else if (t.id === "design-system") {
        expect(text).toContain('name: "My Design system (DESIGN.md)"');
        expect(text).toContain("colors:");
        expect(text).toContain("typography:");
      } else if (t.id === "decision") {
        expect(text.startsWith("---\nstatus: proposed\ndate: 2026-11-16\ndecision-makers:\n---\n")).toBe(
          true,
        );
      } else {
        expect(text.startsWith("---\nowner:\nstatus: draft\ncreated: 2026-11-16\n---\n")).toBe(true);
      }
    }
  });

  it("the agent guide ends with a 'Never do' section after Security", () => {
    const names = docType("agents").sections.map((s) => s[0]);
    expect(names.slice(-2)).toEqual(["Security", "Never do"]);
    expect(docTemplate(docType("agents"), "Agents", "2026-11-18")).toContain("## Never do");
  });

  it("includes the 2026+ AI-era memory templates (product-brief, status, feature-record)", () => {
    expect(docType("product-brief").sections.length).toBe(6);
    expect(docType("status").file).toBe("STATUS.md");
    expect(docType("status").sections.map((s) => s[0])).toContain("Next session starts here");
    expect(docType("feature-record").file).toBe("docs/features/{slug}.md");
    expect(docType("feature-record").sections.map((s) => s[0])).toContain("Key files and entry points");
  });

  it("includes the Build log template with docs/build-log.md and dated session sections", () => {
    const t = docType("build-log");
    expect(t.label).toBe("Build log");
    expect(t.file).toBe("docs/build-log.md");
    expect(t.sections.map((s) => s[0])).toEqual([
      "YYYY-MM-DD",
      "### What was asked",
      "### Files changed",
      "### Why",
      "### What is left to do",
    ]);
    const text = docTemplate(t, "Build log", "2026-12-11");
    expect(text).toContain("## 2026-12-11");
    expect(text).not.toMatch(/^## YYYY-MM-DD$/m);
    expect(text).toContain("newest is first");
    expect(text).toContain("### What was asked");
    expect(text).toContain("### Files changed");
    expect(text).toContain("### Why");
    expect(text).toContain("### What is left to do");
  });

  it("titles become safe file names", () => {
    expect(slugify("Checkout Rollout: Phase 2!")).toBe("checkout-rollout-phase-2");
    expect(slugify("   ")).toBe("untitled");
    expect(slugify("../../etc/passwd")).toBe("etcpasswd");
  });

  it("doc-writing commands use the user's local calendar date rather than UTC toISOString().slice(0, 10)", () => {
    expect(localDate(new Date(2026, 11, 12, 0, 30, 0))).toBe("2026-12-12");
    expect(localDate(new Date(2026, 0, 1, 23, 59, 59))).toBe("2026-01-01");
    expect(localDateTime(new Date(2026, 11, 12, 0, 30, 0))).toBe("2026-12-12 00:30");
    for (const file of [
      "src/extension/doc-templates.ts",
      "src/extension/agent.ts",
      "src/extension/doc-standards.ts",
      "src/extension/map-panel.ts",
      "src/extension/inbox.ts",
    ]) {
      const src = readFileSync(file, "utf8");
      expect(src, `${file} uses UTC toISOString().slice(0, 10) for today's date`).not.toMatch(
        /new Date\(\)\.toISOString\(\)\.slice\(0,\s*10\)/,
      );
    }
  });
});
