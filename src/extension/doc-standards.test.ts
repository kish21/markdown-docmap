import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
  const files = new Map<string, string>();
  const dirs = new Set<string>();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const norm = (p: string) => p.replace(/\\/g, "/").replace(/^\/+/, "");
  const makeUri = (rel: string) => ({
    fsPath: `/repo/${norm(rel)}`,
    path: `/repo/${norm(rel)}`,
    toString: () => `file:///repo/${norm(rel)}`,
  });
  const relOf = (uri: { path?: string; fsPath?: string }) =>
    (uri.path ?? uri.fsPath ?? "").replace(/^\/repo\/?/, "");

  const showInformationMessage = vi.fn();
  const showWarningMessage = vi.fn();
  const showTextDocument = vi.fn(async () => undefined);
  const applyEdit = vi.fn(async (edit: { ops: Array<{ rel: string; text: string }> }) => {
    for (const op of edit.ops) files.set(op.rel, op.text);
    return true;
  });

  class MockWorkspaceEdit {
    readonly ops: Array<{ rel: string; text: string }> = [];
    replace(uri: { path: string }, _range: unknown, text: string) {
      this.ops.push({ rel: relOf(uri), text });
    }
    createFile(uri: { path: string }) {
      const rel = relOf(uri);
      if (!files.has(rel)) this.ops.push({ rel, text: "" });
    }
    insert(uri: { path: string }, _pos: unknown, text: string) {
      this.ops.push({ rel: relOf(uri), text });
    }
  }

  return {
    files,
    dirs,
    decoder,
    encoder,
    norm,
    makeUri,
    relOf,
    showInformationMessage,
    showWarningMessage,
    showTextDocument,
    applyEdit,
    MockWorkspaceEdit,
  };
});

vi.mock("vscode", () => ({
  FileType: { File: 1, Directory: 2 },
  Uri: {
    joinPath: (root: { path: string }, ...parts: string[]) =>
      state.makeUri([state.relOf(root), ...parts].filter(Boolean).join("/")),
  },
  Position: class {
    constructor(
      public line: number,
      public character: number,
    ) {}
  },
  Range: class {
    constructor(
      public start: unknown,
      public end: unknown,
    ) {}
  },
  RelativePattern: class {
    constructor(
      public base: unknown,
      public pattern: string,
    ) {}
  },
  WorkspaceEdit: state.MockWorkspaceEdit,
  window: {
    activeTextEditor: undefined,
    showInformationMessage: state.showInformationMessage,
    showWarningMessage: state.showWarningMessage,
    showTextDocument: state.showTextDocument,
  },
  workspace: {
    workspaceFolders: [{ uri: state.makeUri("") }],
    asRelativePath: (uri: { path: string }) => state.relOf(uri),
    findFiles: vi.fn(async () => [...state.files.keys()].map((rel) => state.makeUri(rel))),
    openTextDocument: vi.fn(async (uri: { path: string }) => {
      const rel = state.relOf(uri);
      const text = state.files.get(rel) ?? "";
      return {
        uri,
        isDirty: false,
        getText: () => text,
        positionAt: (offset: number) => ({ line: 0, character: offset }),
      };
    }),
    applyEdit: state.applyEdit,
    fs: {
      stat: vi.fn(async (uri: { path: string }) => {
        const rel = state.relOf(uri);
        if (state.files.has(rel)) return { type: 1, size: state.files.get(rel)?.length ?? 0 };
        if (state.dirs.has(rel)) return { type: 2, size: 0 };
        throw new Error("ENOENT");
      }),
      readFile: vi.fn(async (uri: { path: string }) => {
        const text = state.files.get(state.relOf(uri));
        if (text === undefined) throw new Error("ENOENT");
        return state.encoder.encode(text);
      }),
      writeFile: vi.fn(async (uri: { path: string }, bytes: Uint8Array) => {
        state.files.set(state.relOf(uri), state.decoder.decode(bytes));
      }),
      createDirectory: vi.fn(async (uri: { path: string }) => {
        state.dirs.add(state.relOf(uri));
      }),
      readDirectory: vi.fn(async (uri: { path: string }) => {
        const prefix = state.relOf(uri);
        const out: [string, number][] = [];
        for (const rel of state.files.keys()) {
          if (prefix && rel.startsWith(`${prefix}/`)) {
            const rest = rel.slice(prefix.length + 1);
            if (!rest.includes("/")) out.push([rest, 1]);
          }
        }
        return out;
      }),
    },
  },
}));

vi.mock("./settings", () => ({
  readConfig: () => ({ skipFolders: [], includeFolders: [".github"] }),
  leftOut: () => false,
}));

import { docMapSection, withDocMap } from "../core/insights/doc-map";
import { writeDocMap } from "./doc-standards";

describe("writeDocMap with template files", () => {
  const customPostmortem = "# Team Postmortem\n\n## Impact\n\n## Timeline\n";

  beforeEach(() => {
    state.files.clear();
    state.dirs.clear();
    state.showInformationMessage.mockReset();
    state.showWarningMessage.mockReset();
    state.showTextDocument.mockReset();
    state.applyEdit.mockClear();

    // Seed a realistic repo with an existing AGENTS.md (using the old inline Doc map) and one custom team template
    state.dirs.add("docs");
    state.dirs.add("docs/templates");
    state.files.set("docs/runbook.md", "# Deploy runbook\n\n## Steps\n");
    state.files.set("docs/templates/postmortem.md", customPostmortem);
    const oldSection = docMapSection([
      { kind: "decision", count: 0 },
      { kind: "design", count: 0 },
      { kind: "spec", count: 0 },
      { kind: "runbook", folder: "docs", count: 1 },
      { kind: "architecture", count: 0 },
      { kind: "design-system", count: 0 },
      { kind: "test-plan", count: 0 },
      {
        kind: "postmortem",
        count: 0,
        team: { from: "docs/templates/postmortem.md", headings: ["Impact", "Timeline"] },
      },
      { kind: "release-notes", count: 0 },
    ]);
    state.files.set("AGENTS.md", withDocMap("# Agents\n", oldSection));
  });

  it("writes nothing when the user cancels the confirmation dialog", async () => {
    state.showInformationMessage.mockResolvedValueOnce(undefined);
    const beforeAgents = state.files.get("AGENTS.md");

    const res = await writeDocMap();

    expect(res).toBeUndefined();
    expect(state.applyEdit).not.toHaveBeenCalled();
    expect(state.files.has("docs/templates/runbook.md")).toBe(false);
    expect(state.files.get("AGENTS.md")).toBe(beforeAgents);
    expect(state.files.get("docs/templates/postmortem.md")).toBe(customPostmortem);
  });

  it("creates template files with hints, leaves existing ones untouched, shrinks AGENTS.md, and is idempotent on rerun", async () => {
    const beforeLen = (state.files.get("AGENTS.md") ?? "").length;
    state.showInformationMessage.mockResolvedValueOnce("Write");

    const run1 = await writeDocMap();

    expect(run1?.files).toEqual(["AGENTS.md"]);
    expect(run1?.templates).toEqual([
      "docs/templates/decision.md",
      "docs/templates/design.md",
      "docs/templates/spec.md",
      "docs/templates/runbook.md",
      "docs/templates/architecture.md",
      "docs/templates/design-system.md",
      "docs/templates/test-plan.md",
      "docs/templates/release-notes.md",
    ]);

    // A named standard (MADR) still gets the hint file, and its row keeps the standard's name
    expect(state.files.get("docs/templates/decision.md") ?? "").toMatch(/<!-- .+ -->/);
    const decisionRow = (state.files.get("AGENTS.md") ?? "")
      .split("\n")
      .find((l) => l.startsWith("| Decision"));
    expect(decisionRow).toContain("MADR");
    expect(decisionRow).toContain("`docs/templates/decision.md`");

    // Created template has headings + section hints
    const runbookTpl = state.files.get("docs/templates/runbook.md") ?? "";
    expect(runbookTpl).toContain("## When to use it");
    expect(runbookTpl).toContain(
      "<!-- The alert, symptom or task that brings you here — and when NOT to use it. -->",
    );

    // Existing team template was never overwritten
    expect(state.files.get("docs/templates/postmortem.md")).toBe(customPostmortem);

    // AGENTS.md points to the template files and got smaller
    const afterRun1 = state.files.get("AGENTS.md") ?? "";
    expect(afterRun1).toContain("see `docs/templates/runbook.md`");
    expect(afterRun1.length).toBeLessThan(beforeLen);

    // Second run changes nothing and does not prompt for confirmation
    state.showInformationMessage.mockReset();
    state.applyEdit.mockClear();
    const run2 = await writeDocMap();
    expect(run2?.files).toEqual([]);
    expect(run2?.templates).toEqual([]);
    expect(state.applyEdit).not.toHaveBeenCalled();
    expect(state.files.get("AGENTS.md")).toBe(afterRun1);
    expect(state.showInformationMessage).toHaveBeenCalledWith(expect.stringContaining("already up to date"));
  });
});
