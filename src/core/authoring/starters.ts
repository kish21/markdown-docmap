import { type DocKind, FORMATS } from "../insights/formats";
import { DOC_TYPES, type DocType, type DocTypeId } from "./templates";

/**
 * #37 New Doc's short list: a few known formats, each with one line on what it is for and a "read more" link.
 * Picking one writes its section headings only, no text. Only formats whose licence lets us credit them are offered
 * (see docs/doc-formats.md, #38); the others stay link-only and are used just to compare a doc's headings.
 */
export interface Starter {
  readonly id: string;
  readonly name: string;
  /** One line: what this format is for. */
  readonly purpose: string;
  /** The "read more" page (also the credit). */
  readonly source: string;
  /** The kind of doc it makes (decides the folder and numbering), if any. */
  readonly kind?: DocKind;
  /** Where the file goes when the kind gives no folder (`{slug}` = the title as a file name). */
  readonly file: string;
  /** Headings in order; "### " marks a sub-heading, anything else is a "## " section. */
  readonly headings: readonly string[];
  /**
   * docmap's own template in this same format (front matter and writing hints): picking the starter makes that one,
   * and "More doc types…" leaves it out, so each format is offered once (2026-11-22 review).
   */
  readonly docType?: DocTypeId;
}

const fromFormat = (id: string, purpose: string, file: string, docType?: DocTypeId): Starter | undefined => {
  const f = FORMATS.find((x) => x.id === id);
  return f
    ? {
        id,
        name: f.name,
        purpose,
        source: f.source,
        kind: f.kind,
        file,
        headings: f.parts.map((p) => p.heading),
        ...(docType ? { docType } : {}),
      }
    : undefined;
};

/** "More doc types…": docmap's templates that the short list does not already offer. */
export function moreDocTypes(): DocType[] {
  const covered = new Set(STARTERS.map((s) => s.docType));
  return DOC_TYPES.filter((t) => !covered.has(t.id));
}

/** Why a new doc cannot go at `rel` (workspace-relative), or undefined when it can. */
export function checkNewDocPath(rel: string): string | undefined {
  const p = rel.trim().replace(/\\/g, "/");
  if (!p) return "Give the file a name, for example docs/plans/checkout.md";
  if (!/\.md$/i.test(p)) return "The name must end in .md";
  if (/^[a-z]:/i.test(p) || p.startsWith("/"))
    return "Keep it inside the open folder: write a path like docs/x.md";
  const depth = p.split("/").reduce((d, part) => (d < 0 ? d : part === ".." ? d - 1 : d + 1), 0);
  if (depth < 0 || p.split("/").includes("..")) return "Keep it inside the open folder: no ../ in the path";
  return undefined;
}

export const STARTERS: readonly Starter[] = [
  fromFormat(
    "madr",
    "Record one decision: the options weighed and why one won",
    "docs/decisions/{slug}.md",
    "decision",
  ),
  fromFormat(
    "nygard",
    "A short decision record: context, decision, consequences",
    "docs/decisions/{slug}.md",
  ),
  fromFormat("rust-rfc", "Propose a change in detail before building it", "docs/rfcs/{slug}.md"),
  fromFormat(
    "spec-kit",
    "Describe a feature by what users do and how you know it works",
    "docs/specs/{slug}.md",
    "spec",
  ),
  {
    id: "keep-a-changelog",
    name: "Keep a Changelog",
    purpose: "List what changed in each release, newest first",
    source: "https://keepachangelog.com/",
    file: "CHANGELOG.md",
    headings: [
      "Unreleased",
      "### Added",
      "### Changed",
      "### Deprecated",
      "### Removed",
      "### Fixed",
      "### Security",
    ],
  },
].filter((s): s is Starter => s !== undefined);

/** A new doc of this format: the title and its section headings, nothing else. */
export function headingsOnly(starter: Starter, title: string): string {
  const lines = [`# ${title}`, ""];
  for (const h of starter.headings) lines.push(h.startsWith("### ") ? h : `## ${h}`, "");
  return `${lines.join("\n").trimEnd()}\n`;
}

export type NewDocAudience = "solo" | "team";

export type NewDocPickerEntry =
  | { readonly kind: "separator"; readonly label: string }
  | {
      readonly kind: "item";
      readonly label: string;
      readonly description: string;
      readonly detail: string;
      readonly pick: DocType | Starter;
      /** External "read more" link when the format comes from a known standard. */
      readonly source?: string;
    }
  | {
      readonly kind: "more";
      readonly label: string;
      readonly description: string;
      readonly detail: string;
    };

type NewDocPickerItem = Extract<NewDocPickerEntry, { kind: "item" }>;

const SOLO_IDS = new Set(["status", "feature-record", "madr", "runbook", "build-log"]);

/**
 * Plain-English, task-grouped entries for "New Doc from Template…".
 * Leads with *what the user is trying to write* (not acronym jargon), shows the standard/folder
 * in `description`, and explains *when to use it* in `detail`.
 *
 * - `"team"` (default): all 14 SDLC templates grouped Setup / Define / Build / Handover.
 * - `"solo"`: 5 memory templates under "Remember what I built" + a "More…" entry opening the rest.
 */
export function buildNewDocPickerEntries(audience: NewDocAudience = "team"): readonly NewDocPickerEntry[] {
  const starter = (id: string): Starter => {
    const found = STARTERS.find((s) => s.id === id);
    if (!found) throw new Error(`Unknown starter: ${id}`);
    return found;
  };
  const type = (id: DocTypeId): DocType => {
    const found = DOC_TYPES.find((t) => t.id === id);
    if (!found) throw new Error(`Unknown doc type: ${id}`);
    return found;
  };

  const fromStarter = (id: string, label: string, description: string, detail: string): NewDocPickerItem => {
    const s = starter(id);
    return { kind: "item", label, description, detail, pick: s, source: s.source };
  };

  const fromType = (id: DocTypeId, label: string, description: string, detail: string): NewDocPickerItem => ({
    kind: "item",
    label,
    description,
    detail,
    pick: type(id),
  });

  const statusItem = fromType(
    "status",
    "$(pulse) Session status / handoff",
    "STATUS.md · AI handoff",
    "Between sessions: working today, in progress, blockers & next step",
  );
  const featureItem = fromType(
    "feature-record",
    "$(file-text) Product / feature handover",
    "docs/features/ · AI-fillable",
    "What we built: flow, key files (drift-checked), gotchas & how to verify",
  );
  const madrItem = fromStarter(
    "madr",
    "$(law) Decision record (ADR)",
    "MADR 4.0 · docs/decisions/",
    "Record why: context, drivers, options, Decision: outcome & consequences",
  );
  const runbookItem = fromType(
    "runbook",
    "$(book) Runbook (ops & deploy)",
    "docs/runbooks/",
    "Repeatable ops: when to use, prerequisites, steps, verify & roll back",
  );
  const buildLogItem = fromType(
    "build-log",
    "$(notebook) Build log",
    "docs/build-log.md · AI session diary",
    "Running diary of AI sessions: date, what was asked, files changed, why & next",
  );

  if (audience === "solo") {
    return [
      { kind: "separator", label: "Remember what I built" },
      statusItem,
      featureItem,
      madrItem,
      runbookItem,
      buildLogItem,
      {
        kind: "more",
        label: "$(ellipsis) More…",
        description: "10 more templates",
        detail: "Open Setup, Define, Build & Handover templates for teams and full projects",
      },
    ];
  }

  return [
    { kind: "separator", label: "Setup" },
    fromType(
      "agents",
      "$(hubot) AI agent guide (AGENTS.md)",
      "AGENTS.md · Linux Foundation AAIF",
      "Project rules for AI: overview, commands, code style, testing & never-dos",
    ),
    fromType(
      "design-system",
      "$(paintcan) UI design system (DESIGN.md)",
      "DESIGN.md · Google DESIGN.md",
      "YAML design tokens + visual rules so AI generates consistent UI",
    ),
    fromType(
      "structure",
      "$(folder-library) Repo structure map",
      "STRUCTURE.md",
      "Folder map so humans & AI put every new file in the right place",
    ),

    { kind: "separator", label: "Define" },
    fromType(
      "product-brief",
      "$(compass) Product brief (intent & scope)",
      "docs/product-brief.md",
      "Kickoff: problem, target user, v1 scope, later/never & success metric",
    ),
    fromStarter(
      "spec-kit",
      "$(checklist) Feature spec",
      "GitHub Spec Kit · docs/specs/",
      "What & why: prioritized stories (Given/When/Then), FR-001 & SC-001",
    ),
    fromType(
      "design",
      "$(file-code) Technical design doc",
      "Google design doc · docs/design/",
      "How it works: context, goals & non-goals, architecture & alternatives",
    ),

    { kind: "separator", label: "Build" },
    fromType(
      "plan",
      "$(calendar) Implementation plan & tasks",
      "docs/plans/ · Plans Dashboard",
      "Delivery steps: milestones, - [ ] tasks, risks, rollout & verification",
    ),
    madrItem,
    statusItem,
    buildLogItem,

    { kind: "separator", label: "Handover" },
    fromType(
      "architecture",
      "$(layers) Architecture overview",
      "docs/architecture.md · AI-fillable",
      "Living system map: building blocks with files, data flow & hard rules",
    ),
    featureItem,
    runbookItem,
    fromType(
      "postmortem",
      "$(flame) Incident postmortem",
      "docs/postmortems/",
      "After an outage: impact, timeline, blameless root cause & action items",
    ),
    fromStarter(
      "keep-a-changelog",
      "$(history) Changelog",
      "Keep a Changelog 1.1 · CHANGELOG.md",
      "Release history: Unreleased, Added, Changed, Fixed, Removed & Security",
    ),
  ];
}

/** Remaining templates opened by "More…" in solo mode (all team templates not already in the solo top 5). */
export function buildMoreNewDocPickerEntries(): readonly NewDocPickerEntry[] {
  const out: NewDocPickerEntry[] = [];
  let pendingSeparator: Extract<NewDocPickerEntry, { kind: "separator" }> | undefined;
  for (const entry of buildNewDocPickerEntries("team")) {
    if (entry.kind === "separator") {
      pendingSeparator = entry;
    } else if (entry.kind === "item" && !SOLO_IDS.has(entry.pick.id)) {
      if (pendingSeparator) {
        out.push(pendingSeparator);
        pendingSeparator = undefined;
      }
      out.push(entry);
    }
  }
  return out;
}
