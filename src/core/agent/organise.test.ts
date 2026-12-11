import { describe, expect, it } from "vitest";
import { buildFillMultipleDocsPrompt, CORE_MEMORY_DOCS } from "./organise";

describe("organise existing project docs helpers", () => {
  it("lists the 4 core memory docs with DESIGN.md opt-in", () => {
    expect(CORE_MEMORY_DOCS.map((d) => d.path)).toEqual([
      "docs/architecture.md",
      "STATUS.md",
      "STRUCTURE.md",
      "DESIGN.md",
    ]);
    expect(CORE_MEMORY_DOCS.find((d) => d.path === "DESIGN.md")?.defaultSelected).toBe(false);
    expect(CORE_MEMORY_DOCS.find((d) => d.path === "STATUS.md")?.defaultSelected).toBe(true);
  });

  it("delegates to fillDoc for a single file and combines cleanly for multiple files", () => {
    expect(buildFillMultipleDocsPrompt([])).toBe("");
    const one = buildFillMultipleDocsPrompt(["STATUS.md"]);
    expect(one).toContain("Fill in the empty sections of `STATUS.md`");

    const many = buildFillMultipleDocsPrompt(["docs/architecture.md", "STATUS.md", "STATUS.md"]);
    expect(many).toContain("- `docs/architecture.md`");
    expect(many).toContain("- `STATUS.md`");
    expect(many.match(/STATUS\.md/g)?.length).toBe(1);
    expect(many).toContain("[Title](path.md)");
    expect(many).toContain("Doc Atlas");
    expect(many).toContain("Never invent");
  });
});
