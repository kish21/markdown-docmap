/**
 * 3.0 AI level 2: docmap's tools for agents — the same four in Copilot agent mode (VS Code language model tools) and
 * in the local MCP server (Claude Code, Cursor, …). Pure: the caller lists and reads the files; these answer in
 * Markdown an agent can read. Nothing here calls a model.
 */

import { localDate } from "../authoring/templates";
import { INTERNAL_LIMITS } from "../config/config";
import { analyze } from "../insights/analyze";
import { isInstructionFile } from "../insights/inbox";
import { docItems, lineLink, pathMentions, questionsReport } from "../insights/items";
import { type PlanRow, planRow } from "../insights/plans";
import { dashboardMarkdown } from "../insights/plans-dashboard";
import { readingOrder, readingOrderMarkdown, type StartDoc } from "../insights/reading-order";
import { searchDoc } from "../insights/search";
import { kindFromPath } from "../insights/standards";
import type { MarkdownEngine } from "../markdown/engine";
import { pathCandidates } from "../trust/check";
import { claimsIn } from "../trust/claims";
import { keyFacts } from "../trust/conflicts";

export type ToolName =
  | "docmap_plans"
  | "docmap_open_questions"
  | "docmap_outline"
  | "docmap_section"
  | "docmap_check_doc"
  | "docmap_docs_for_code"
  | "docmap_decisions"
  | "docmap_search"
  | "docmap_conflicts"
  | "docmap_reading_order";

export interface ToolDef {
  readonly name: ToolName;
  readonly title: string;
  readonly description: string;
  /** JSON Schema of the input (MCP `inputSchema`, VS Code `inputSchema`). */
  readonly inputSchema: {
    readonly type: "object";
    readonly properties: Record<string, { readonly type: "string"; readonly description: string }>;
    readonly required?: readonly string[];
  };
}

const FILE = {
  type: "object",
  properties: { file: { type: "string", description: "Workspace-relative path of the Markdown file" } },
  required: ["file"],
} as const;
const CODE_FILE = {
  type: "object",
  properties: {
    file: { type: "string", description: "Workspace-relative path of the code file (e.g. src/foo/bar.ts)" },
  },
  required: ["file"],
} as const;
const SECTION = {
  type: "object",
  properties: {
    file: { type: "string", description: "Workspace-relative path of the Markdown file" },
    heading: {
      type: "string",
      description: "Heading text to extract (case-insensitive exact or partial match)",
    },
  },
  required: ["file", "heading"],
} as const;
const QUERY = {
  type: "object",
  properties: {
    query: {
      type: "string",
      description: "Plain-text search phrase (at least 2 characters, case-insensitive)",
    },
  },
  required: ["query"],
} as const;
const NONE = { type: "object", properties: {} } as const;

export const TOOLS: readonly ToolDef[] = [
  {
    name: "docmap_plans",
    title: "Plans dashboard",
    description:
      "Every plan in the workspace's Markdown docs as one table: progress, status, owners, next date or overdue, open questions, risks, decisions, last changed; plus what needs attention.",
    inputSchema: NONE,
  },
  {
    name: "docmap_open_questions",
    title: "Open questions",
    description:
      "Every open question in the workspace's Markdown docs, by file, with line numbers and who they name.",
    inputSchema: NONE,
  },
  {
    name: "docmap_outline",
    title: "Doc outline",
    description:
      "A Markdown file's headings with levels, line ranges, and approximate word counts, plus its open tasks and questions — read this before reading a long doc.",
    inputSchema: FILE,
  },
  {
    name: "docmap_section",
    title: "Read one section",
    description:
      "Extract a single section of a Markdown file by heading text (with its line range), so you do not have to read an entire long document.",
    inputSchema: SECTION,
  },
  {
    name: "docmap_check_doc",
    title: "Check a doc against the repo",
    description:
      "Files, folders and paths a Markdown doc names in `code` that do not exist in the repository — places where the doc no longer matches the code.",
    inputSchema: FILE,
  },
  {
    name: "docmap_docs_for_code",
    title: "Docs that mention a file",
    description:
      "Markdown docs that mention a workspace code file, with line numbers and snippets — call before or after editing code.",
    inputSchema: CODE_FILE,
  },
  {
    name: "docmap_decisions",
    title: "Decision log",
    description:
      "Every decision ('Decision:', 'We decided:', 'We chose:'…) recorded across the workspace's Markdown docs, grouped by file with line numbers.",
    inputSchema: NONE,
  },
  {
    name: "docmap_search",
    title: "Search all docs",
    description:
      "Search every Markdown doc in the workspace for a plain-text phrase, returning matching files, heading trails, line numbers, and snippets.",
    inputSchema: QUERY,
  },
  {
    name: "docmap_conflicts",
    title: "Conflicting facts across docs",
    description:
      "Find contradicting `key: value` facts stated differently across the workspace's Markdown docs.",
    inputSchema: NONE,
  },
  {
    name: "docmap_reading_order",
    title: "Where to start (reading order)",
    description:
      "Recommended reading order for a fresh session in this repository: README, architecture, design docs, specs, recent decisions, active plans, and runbooks.",
    inputSchema: NONE,
  },
];

export interface ToolDoc {
  /** Workspace-relative path. */
  readonly file: string;
  readonly text: string;
  /** Last change (ms). */
  readonly modified: number;
}

const encodeLink = (file: string) => encodeURI(file).replace(/\(/g, "%28").replace(/\)/g, "%29");

/** Hard ceiling for any agent tool reply: leaves small replies untouched and cuts oversized ones on a line break. */
function capToolOutput(
  text: string,
  maxChars: number = INTERNAL_LIMITS.aiToolMaxChars,
  hint?: string,
): string {
  if (text.length <= maxChars) return text;
  const footer = `\n\n_Output truncated at ${maxChars} chars${hint ? ` — ${hint}` : ""}._`;
  const budget = Math.max(0, maxChars - footer.length);
  let cut = text.slice(0, budget);
  const lastNl = cut.lastIndexOf("\n");
  if (lastNl > budget * 0.5) cut = cut.slice(0, lastNl);
  return `${cut.trimEnd()}${footer}`;
}

export function plansTool(
  docs: readonly ToolDoc[],
  now: number,
  staleDays: number,
  max: number = INTERNAL_LIMITS.aiToolItems,
): string {
  const allRows = docs
    .map((d) => planRow(d.text, d.file, d.modified, now, staleDays))
    .filter((r): r is PlanRow => r !== undefined);
  const rows = allRows.slice(0, max);
  const body = dashboardMarkdown(rows, now, "attention");
  const full =
    allRows.length > max ? `${body}\n\n_Showing ${max} of ${allRows.length} plans (truncated)._` : body;
  return capToolOutput(full, INTERNAL_LIMITS.aiToolMaxChars, "use docmap_outline on a specific plan");
}

export function questionsTool(
  docs: readonly ToolDoc[],
  now: number,
  max: number = INTERNAL_LIMITS.aiToolQuestions,
  maxPerFile: number = INTERNAL_LIMITS.aiToolQuestionsPerFile,
): string {
  const built = localDate(new Date(now));
  const files = docs.map((d) => ({
    file: d.file,
    title: analyze(d.text).title ?? d.file,
    items: docItems(d.text),
  }));
  const withQ = files
    .map((f) => ({ ...f, items: f.items.filter((i) => i.kind === "question") }))
    .filter((f) => f.items.length > 0);
  const total = withQ.reduce((n, f) => n + f.items.length, 0);
  if (total <= max) {
    return capToolOutput(
      questionsReport(files, built),
      INTERNAL_LIMITS.aiToolMaxChars,
      "use docmap_outline or docmap_search on a specific doc",
    );
  }
  const out = [
    "# Open questions",
    "",
    `_${total} question${total === 1 ? "" : "s"} in ${withQ.length} file${withQ.length === 1 ? "" : "s"} · built ${built}. Text ending in "?" and lines marked "Question:". Click a line number to open the doc at that line. Re-run to refresh._`,
    "",
  ];
  let shown = 0;
  let shownFiles = 0;
  for (const f of withQ) {
    const remaining = max - shown;
    if (remaining <= 0) break;
    const take = f.items.slice(0, Math.min(maxPerFile, remaining));
    shown += take.length;
    shownFiles++;
    out.push(`## [${f.title}](${encodeLink(f.file)})`, "");
    for (const q of take)
      out.push(`- ${q.text} _(${lineLink(f.file, q.line)}${q.who.length ? ` · ${q.who.join(", ")}` : ""})_`);
    if (f.items.length > take.length) out.push(`- _… (+${f.items.length - take.length} more in this file)_`);
    out.push("");
  }
  out.push(
    `_Showing ${shown} of ${total} questions across ${shownFiles} of ${withQ.length} files (truncated) — use docmap_outline or docmap_search to inspect a specific doc._`,
  );
  return capToolOutput(
    `${out.join("\n").trimEnd()}\n`,
    INTERNAL_LIMITS.aiToolMaxChars,
    "use docmap_outline or docmap_search on a specific doc",
  );
}

/** 0-based inclusive end line for heading `index` (the line before the next heading of same or higher level). */
function sectionEndLine(
  headings: readonly { readonly level: number; readonly line: number }[],
  index: number,
  totalLines: number,
): number {
  const cur = headings[index];
  if (!cur) return Math.max(0, totalLines - 1);
  for (let j = index + 1; j < headings.length; j++) {
    const next = headings[j];
    if (next && next.level <= cur.level) return Math.max(cur.line, next.line - 1);
  }
  return Math.max(cur.line, totalLines - 1);
}

export function outlineTool(doc: ToolDoc, engine: MarkdownEngine): string {
  const parsed = engine.parse(doc.text, 0, {});
  const headings = parsed.ok ? parsed.document.headings : [];
  const lines = doc.text.split(/\r?\n/);
  const items = docItems(doc.text);
  const out = [`# Outline of ${doc.file}`, ""];
  for (let i = 0; i < headings.length; i++) {
    const h = headings[i];
    if (!h) continue;
    const end = sectionEndLine(headings, i, lines.length);
    const slice = lines.slice(h.line, end + 1).join("\n");
    const words = slice.match(/\S+/g)?.length ?? 0;
    const range = end > h.line ? `lines ${h.line + 1}–${end + 1}` : `line ${h.line + 1}`;
    out.push(`${"  ".repeat(h.level - 1)}- ${h.text} (${range}, ~${words} words)`);
  }
  if (headings.length === 0) out.push("(no headings)");
  const tasks = items.filter((i) => i.kind === "task");
  const questions = items.filter((i) => i.kind === "question");
  if (tasks.length)
    out.push("", `## Open tasks (${tasks.length})`, ...tasks.map((t) => `- ${t.text} (line ${t.line + 1})`));
  if (questions.length)
    out.push(
      "",
      `## Open questions (${questions.length})`,
      ...questions.map((q) => `- ${q.text} (line ${q.line + 1})`),
    );
  return capToolOutput(
    out.join("\n"),
    INTERNAL_LIMITS.aiToolMaxChars,
    "use docmap_section on a specific heading",
  );
}

/** Extracts one section of a Markdown file by heading text (case-insensitive exact match first, then substring). */
export function sectionTool(doc: ToolDoc, heading: string, engine: MarkdownEngine): string {
  const query = heading.trim().toLowerCase();
  if (!query) return "Heading must not be empty.";
  const parsed = engine.parse(doc.text, 0, {});
  const headings = parsed.ok ? parsed.document.headings : [];
  if (headings.length === 0) return `${doc.file} has no headings.`;
  let idx = headings.findIndex((h) => h.text.trim().toLowerCase() === query);
  if (idx === -1) idx = headings.findIndex((h) => h.text.toLowerCase().includes(query));
  if (idx === -1) {
    return capToolOutput(
      [
        `No heading matching "${heading.trim()}" in ${doc.file}.`,
        "",
        "Available headings:",
        ...headings.map((h) => `- ${h.text} (line ${h.line + 1})`),
      ].join("\n"),
      INTERNAL_LIMITS.aiToolMaxChars,
      "use docmap_outline to inspect the file",
    );
  }
  const lines = doc.text.split(/\r?\n/);
  const h = headings[idx];
  if (!h) return `No heading matching "${heading.trim()}" in ${doc.file}.`;
  const end = sectionEndLine(headings, idx, lines.length);
  const body = lines
    .slice(h.line, end + 1)
    .join("\n")
    .trimEnd();
  return capToolOutput(
    `# ${doc.file} — ${h.text} (lines ${h.line + 1}–${end + 1})\n\n${body}`,
    INTERNAL_LIMITS.aiToolMaxChars,
    "use docmap_outline and request a narrower sub-heading",
  );
}

/** `exists` answers for a path relative to the repository root or to the doc's folder. */
export function checkDocTool(
  doc: ToolDoc,
  exists: (path: string) => boolean,
  max: number = INTERNAL_LIMITS.aiToolCheckPaths,
): string {
  const paths = [
    ...new Set(
      claimsIn(doc.text)
        .filter((c) => c.kind === "path")
        .map((c) => c.value),
    ),
  ];
  const missing = paths.filter((p) => !exists(p));
  if (missing.length === 0) {
    return `${doc.file}: every path it names (${paths.length}) exists in the repository.`;
  }
  const shown = missing.slice(0, max);
  const footer =
    missing.length > max
      ? ["", `_Showing first ${max} of ${missing.length} missing paths (truncated)._`]
      : [];
  return capToolOutput(
    [
      `${doc.file} names ${missing.length} path${missing.length === 1 ? " that does" : "s that do"} not exist:`,
      ...shown.map((p) => `- \`${p}\``),
      ...footer,
      "",
      "Find where each went (renamed, moved, removed) and update the doc, or ask the owner.",
    ].join("\n"),
    INTERNAL_LIMITS.aiToolMaxChars,
  );
}

/** Normalizes a workspace-relative path (POSIX-style) and rejects empty, absolute, or escaping (`../`) paths. */
export function normalizeRelativeWorkspacePath(file: string): string | undefined {
  const raw = file.trim().replace(/\\/g, "/");
  if (!raw || raw.startsWith("/") || raw.startsWith("~") || /^[A-Za-z]:/.test(raw)) return undefined;
  const out: string[] = [];
  for (const part of raw.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (out.length === 0) return undefined;
      out.pop();
    } else {
      out.push(part);
    }
  }
  return out.length > 0 ? out.join("/") : undefined;
}

/**
 * Markdown docs that mention a workspace code file (same matcher as "Docs That Mention This File":
 * `pathMentions` + `pathCandidates`, skipping fenced code blocks).
 */
export function docsForCodeTool(
  docs: readonly ToolDoc[],
  file: string,
  maxDocs: number = INTERNAL_LIMITS.aiToolMentionDocs,
  maxPerDoc: number = INTERNAL_LIMITS.aiToolMentionsPerDoc,
): string {
  const target = normalizeRelativeWorkspacePath(file);
  if (!target) return `Invalid path "${file}": pass a relative path inside the workspace.`;
  const snippetCap = INTERNAL_LIMITS.aiToolMentionSnippetChars;
  const matches: { file: string; title: string; lines: { line: number; snippet: string }[] }[] = [];
  for (const d of docs) {
    const mentions = pathMentions(d.text);
    if (mentions.length === 0) continue;
    const docDir = d.file.includes("/") ? d.file.slice(0, d.file.lastIndexOf("/")) : "";
    const seenLines = new Set<number>();
    const hitLines: number[] = [];
    for (const m of mentions) {
      if (seenLines.has(m.line)) continue;
      if (pathCandidates(docDir, m.path).includes(target)) {
        seenLines.add(m.line);
        hitLines.push(m.line);
      }
    }
    if (hitLines.length === 0) continue;
    const rawLines = d.text.split(/\r?\n/);
    const title = analyze(d.text).title ?? d.file;
    const lines = hitLines.map((line) => {
      const trimmed = (rawLines[line] ?? "")
        .trim()
        .replace(/^(?:[-*+]|\d+[.)])\s+/, "")
        .replace(/\s+/g, " ");
      const snippet =
        trimmed.length > snippetCap ? `${trimmed.slice(0, Math.max(0, snippetCap - 1)).trimEnd()}…` : trimmed;
      return { line, snippet };
    });
    matches.push({ file: d.file, title, lines });
  }
  if (matches.length === 0) {
    return `No Markdown docs mention \`${target}\` (searched ${docs.length} docs).`;
  }
  const shownDocs = matches.slice(0, maxDocs);
  const truncatedDocs = matches.length > maxDocs;
  const sections: string[] = [];
  for (const m of shownDocs) {
    const label =
      m.title === m.file
        ? `[${m.file}](${encodeLink(m.file)})`
        : `[${m.title}](${encodeLink(m.file)}) (\`${m.file}\`)`;
    const shownLines = m.lines.slice(0, maxPerDoc);
    sections.push(
      `## ${label}`,
      "",
      ...shownLines.map((h) => `- ${h.snippet} _(${lineLink(m.file, h.line)})_`),
    );
    if (m.lines.length > shownLines.length) {
      sections.push(`- _… (+${m.lines.length - shownLines.length} more mentions in this file)_`);
    }
    sections.push("");
  }
  const footer = truncatedDocs
    ? ["", `_Showing ${shownDocs.length} of ${matches.length} docs (truncated)._`]
    : [];
  return capToolOutput(
    [
      `# Docs mentioning \`${target}\` (${matches.length} doc${matches.length === 1 ? "" : "s"})`,
      "",
      ...sections,
      ...footer,
    ]
      .join("\n")
      .trimEnd(),
    INTERNAL_LIMITS.aiToolMaxChars,
    "use docmap_outline or docmap_section on a specific doc",
  );
}

/** Every recorded decision across workspace Markdown docs, grouped by file with 1-based line links. */
export function decisionsTool(
  docs: readonly ToolDoc[],
  max: number = INTERNAL_LIMITS.aiToolDecisions,
): string {
  const sections: string[] = [];
  let total = 0;
  let truncated = false;
  for (const d of docs) {
    const facts = analyze(d.text);
    if (facts.decisions.length === 0) continue;
    if (total >= max) {
      truncated = true;
      break;
    }
    const take = facts.decisions.slice(0, max - total);
    if (facts.decisions.length > take.length) truncated = true;
    total += take.length;
    const label = facts.title ? `${facts.title} (\`${d.file}\`)` : `\`${d.file}\``;
    sections.push(
      `## ${label}`,
      "",
      ...take.map((dec) => `- ${dec.text} _(${lineLink(d.file, dec.line)})_`),
      "",
    );
  }
  if (total === 0) return "No decisions found across the workspace's Markdown docs.";
  const footer = truncated ? ["", `_Showing first ${max} decisions (truncated)._`] : [];
  return capToolOutput(
    [`# Decisions (${total}${truncated ? "+" : ""})`, "", ...sections, ...footer].join("\n").trimEnd(),
    INTERNAL_LIMITS.aiToolMaxChars,
    "use docmap_search to filter decisions",
  );
}

/** Case-insensitive plain-text search across workspace Markdown docs with heading trails and line numbers. */
export function searchTool(
  docs: readonly ToolDoc[],
  query: string,
  maxPerDoc: number = INTERNAL_LIMITS.aiToolSearchPerDoc,
  maxTotal: number = INTERNAL_LIMITS.aiToolSearchTotal,
): string {
  const q = query.trim();
  if (q.length < 2) return "Search query must be at least 2 characters.";
  const sections: string[] = [];
  let total = 0;
  let matchingFiles = 0;
  let truncated = false;
  for (const d of docs) {
    const remaining = maxTotal - total;
    if (remaining <= 0) {
      if (searchDoc(d.text, q, 1).length > 0) truncated = true;
      break;
    }
    const limit = Math.min(maxPerDoc, remaining);
    const hits = searchDoc(d.text, q, limit + 1);
    if (hits.length === 0) continue;
    if (hits.length > limit) truncated = true;
    const shown = hits.slice(0, limit);
    matchingFiles++;
    total += shown.length;
    sections.push(
      `## \`${d.file}\``,
      "",
      ...shown.map((h) => {
        const trail = h.trail.length > 0 ? `**${h.trail.join(" › ")}** — ` : "";
        return `- ${trail}${h.snippet} _(${lineLink(d.file, h.line)})_`;
      }),
      "",
    );
  }
  if (total === 0) return `No matches for "${q}" across ${docs.length} Markdown docs.`;
  const footer = truncated
    ? ["", `_Showing first ${total} matches (truncated) — narrow your query for more specific results._`]
    : [];
  return capToolOutput(
    [
      `# Search results for "${q}" (${total}${truncated ? "+" : ""} match${total === 1 ? "" : "es"} in ${matchingFiles} file${matchingFiles === 1 ? "" : "s"})`,
      "",
      ...sections,
      ...footer,
    ]
      .join("\n")
      .trimEnd(),
    INTERNAL_LIMITS.aiToolMaxChars,
    "narrow your query for more specific results",
  );
}

/** Contradicting `key: value` facts stated differently across workspace Markdown docs. */
export function conflictsTool(
  docs: readonly ToolDoc[],
  max: number = INTERNAL_LIMITS.aiToolConflicts,
  maxValues: number = INTERNAL_LIMITS.aiToolConflictValues,
  maxFilesPerValue: number = INTERNAL_LIMITS.aiToolConflictFilesPerValue,
): string {
  const byDoc = docs
    .map((d) => ({ file: d.file, facts: keyFacts(d.text) }))
    .filter((d) => d.facts.length > 0);
  // Group distinct normalized values per key across files
  const byKey = new Map<
    string,
    { label: string; values: Map<string, { shown: string; files: Set<string> }> }
  >();
  for (const doc of byDoc) {
    for (const f of doc.facts) {
      let entry = byKey.get(f.key);
      if (!entry) {
        entry = { label: f.label, values: new Map() };
        byKey.set(f.key, entry);
      }
      let val = entry.values.get(f.value);
      if (!val) {
        val = { shown: f.shown, files: new Set() };
        entry.values.set(f.value, val);
      }
      val.files.add(doc.file);
    }
  }
  const conflicts: { label: string; values: { shown: string; files: string[] }[] }[] = [];
  for (const entry of byKey.values()) {
    if (entry.values.size < 2) continue;
    const distinctFiles = new Set<string>();
    for (const v of entry.values.values()) for (const f of v.files) distinctFiles.add(f);
    if (distinctFiles.size < 2) continue;
    const values = [...entry.values.values()]
      .map((v) => ({ shown: v.shown, files: [...v.files] }))
      .sort((a, b) => b.files.length - a.files.length);
    conflicts.push({ label: entry.label, values });
  }
  if (conflicts.length === 0) return `No conflicting facts found across ${docs.length} Markdown docs.`;
  // Genuine 2-way / few-way disagreements surface before high-cardinality per-doc keys (e.g. unique IDs or titles).
  conflicts.sort((a, b) => a.values.length - b.values.length);
  const shown = conflicts.slice(0, max);
  const truncated = conflicts.length > max;
  const lines = shown.map((c) => {
    const parts = c.values.slice(0, maxValues).map((v) => {
      const fileList = v.files.slice(0, maxFilesPerValue).map((f) => `\`${f}\``);
      const extraFiles = v.files.length - fileList.length;
      const where = extraFiles > 0 ? `${fileList.join(", ")}, +${extraFiles} more` : fileList.join(", ");
      return `**${v.shown}** (${where})`;
    });
    const extraVals = c.values.length - maxValues;
    const more = extraVals > 0 ? ` _(and ${extraVals} more values)_` : "";
    return `- **${c.label}:** ${parts.join(" vs. ")}${more}`;
  });
  const footer = truncated
    ? [
        "",
        `_Showing ${shown.length} of ${conflicts.length} conflicts (truncated) — use docmap_search to check a specific key._`,
      ]
    : [];
  return capToolOutput(
    [`# Conflicting facts (${conflicts.length})`, "", ...lines, ...footer].join("\n"),
    INTERNAL_LIMITS.aiToolMaxChars,
    "use docmap_search to check a specific key",
  );
}

/** Resolves a relative Markdown link from `fromFile` (POSIX-style) to a workspace-relative path. */
function resolveRelativeMdLink(fromFile: string, href: string): string {
  const clean = href.replace(/\\/g, "/");
  if (clean.startsWith("/")) return clean.replace(/^\/+/, "");
  const baseParts = fromFile.replace(/\\/g, "/").split("/");
  baseParts.pop();
  const out = [...baseParts];
  for (const part of clean.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
}

/** Recommended reading order for a fresh session in this repository. */
export function readingOrderTool(docs: readonly ToolDoc[], now: number, staleDays: number): string {
  const analyzed = docs.map((d) => ({ doc: d, facts: analyze(d.text) }));
  const inbound = new Map<string, number>();
  for (const { doc, facts } of analyzed) {
    for (const link of facts.mdLinks) {
      const target = resolveRelativeMdLink(doc.file, link);
      inbound.set(target, (inbound.get(target) ?? 0) + 1);
    }
  }
  const startDocs: StartDoc[] = analyzed
    .filter(({ doc }) => !isInstructionFile(doc.file))
    .map(({ doc, facts }) => {
      const row = planRow(doc.text, doc.file, doc.modified, now, staleDays, facts);
      return {
        rel: doc.file,
        title: facts.title,
        kind: kindFromPath(doc.file),
        openPlanItems: row && row.status !== "done" ? row.total - row.done : undefined,
        inbound: inbound.get(doc.file) ?? 0,
        modified: doc.modified,
      };
    });
  return capToolOutput(readingOrderMarkdown(readingOrder(startDocs)), INTERNAL_LIMITS.aiToolMaxChars);
}
