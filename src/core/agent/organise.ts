import type { DocTypeId } from "../authoring/templates";
import { buildPrompt } from "./prompts";

/**
 * Pure data & prompt builders for "Organise Existing Project Docs…" (rescuing an already-built
 * repo into a clean, AI-readable structure without overwriting any existing files).
 */

export interface MemoryDocSpec {
  readonly docType: DocTypeId;
  /** Default workspace-relative path. */
  readonly path: string;
  readonly label: string;
  readonly detail: string;
  /** Pre-selected when missing? (DESIGN.md is opt-in since backend/CLI repos have no UI.) */
  readonly defaultSelected: boolean;
}

export const CORE_MEMORY_DOCS: readonly MemoryDocSpec[] = [
  {
    docType: "architecture",
    path: "docs/architecture.md",
    label: "Architecture overview",
    detail: "Maps building blocks with file paths, data flow, hard rules & how to run it",
    defaultSelected: true,
  },
  {
    docType: "status",
    path: "STATUS.md",
    label: "Session status / handoff",
    detail: "Captures what works today, in progress, blockers, recent decisions & next step",
    defaultSelected: true,
  },
  {
    docType: "structure",
    path: "STRUCTURE.md",
    label: "Repo structure map",
    detail: "Documents folder roles & layout rules so humans and AI put files in the right place",
    defaultSelected: true,
  },
  {
    docType: "design-system",
    path: "DESIGN.md",
    label: "UI design system (DESIGN.md)",
    detail: "Google DESIGN.md YAML tokens & UI rules (tick this if the repo has a UI)",
    defaultSelected: false,
  },
];

/** Builds one prompt to fill 1 or more newly created template files from the existing codebase. */
export function buildFillMultipleDocsPrompt(files: readonly string[]): string {
  const unique = [...new Set(files.filter((f) => f.trim().length > 0))];
  if (unique.length === 0) return "";
  if (unique.length === 1 && unique[0]) {
    return buildPrompt("fillDoc", { file: unique[0] });
  }
  const list = unique.map((f) => `- \`${f}\``).join("\n");
  return [
    "Fill in these newly created project docs by reading the existing codebase and docs:",
    list,
    "",
    "Rules:",
    "- Keep every heading in each file in the same order; remove each hint comment (`<!-- … -->`) once its section is filled.",
    "- Ground every claim in real files, symbols, and commands from this repository.",
    "- Link related docs with relative Markdown links (`[Title](path.md)`) and wrap file paths, commands, and symbol names in `backticks` so Doc Atlas wires up doc links and clickable code references automatically.",
    "- Never invent facts or guess intent: put anything unclear under `## Open questions` (or a brief note) so I can answer it.",
    "- Edit each file in place, then list in a few bullets what you filled and any open questions that need my input.",
  ].join("\n");
}
