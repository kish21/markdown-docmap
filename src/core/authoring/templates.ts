/**
 * 3.0 doc templates and writing rules: the shapes a product's Markdown docs take, built so every docmap feature
 * reads them — the header card, the Plans dashboard, task boxes, status labels, Open questions, decisions. Pure.
 * Hints are HTML comments: shown in the text, hidden on the page.
 *
 * The shapes follow the owner's product playbook (vision, scope, plan, architecture, runbook, feature tickets, as in
 * its worked example), Diátaxis (one purpose per doc), GitHub Spec Kit (spec → plan → tasks), MADR (decision
 * records) and AGENTS.md. Headings carry no hand-typed numbers: docmap numbers them on the page when asked.
 */

export type DocTypeId =
  | "product-brief"
  | "status"
  | "build-log"
  | "feature-record"
  | "vision"
  | "scope"
  | "plan"
  | "architecture"
  | "spec"
  | "design"
  | "ticket"
  | "decision"
  | "runbook"
  | "agents"
  | "structure"
  | "design-system"
  | "test-plan"
  | "postmortem"
  | "release-notes";

export interface DocType {
  readonly id: DocTypeId;
  readonly label: string;
  readonly detail: string;
  /** Suggested file name for a new doc (`{slug}` = the title as a file name). */
  readonly file: string;
  /** The sections, in order: heading and the hint written under it. */
  readonly sections: readonly (readonly [heading: string, hint: string])[];
}

/** The rules every doc follows (the restructure prompt hands them to the agent; Help shows them). */
export const WRITING_RULES: readonly string[] = [
  "One purpose per doc: a plan is a plan, a how-to is a how-to — do not mix them.",
  "One # title. The first section (In short) says what the doc is about and makes sense on its own.",
  "Specific headings (## Roll back the queue, not ## Step 2); no skipped levels; at most ### or ####; no hand-typed numbers in headings.",
  "Owner, status and dates at the top (front matter: owner, status, deadline); dates as YYYY-MM-DD.",
  "Tasks as - [ ] / - [x] items; statuses as one plain word in a table cell (to do, in progress, done, blocked, at risk).",
  "Decisions as lines starting with Decision: — with the reason.",
  "An ## Open questions section for anything not yet decided: the question, our suggestion, who decides and by when. Never invent an answer.",
  "Every number has a source, or is marked (proposed) or (estimate).",
  "A sentence before every code block saying what it does and where to run it.",
  "Plain words and sentences of 25 words or fewer; explain an abbreviation the first time.",
];

const QUESTIONS: readonly [string, string] = [
  "Open questions",
  "One per line: the question · our suggestion · who decides, by when.",
];

export const DOC_TYPES: readonly DocType[] = [
  {
    id: "product-brief",
    label: "Product brief",
    detail:
      "Why it exists, who it is for, what is in v1, what is later or never, and how we will know it worked",
    file: "docs/product-brief.md",
    sections: [
      ["In one line", "What the product does, for whom, and the result — one sentence."],
      ["Who and what problem", "The target users, what hurts today, and why now."],
      ["In v1 (must have)", "A table: Part | What a user can do | Done when (a concrete check)."],
      [
        "Later and never",
        "What waits for later (and what triggers it) and what we will never build (each with why).",
      ],
      [
        "How we will know it worked",
        "The goal as a number and a date, plus one guardrail that must not break.",
      ],
      QUESTIONS,
    ],
  },
  {
    id: "status",
    label: "Project status / handoff",
    detail:
      "Living memory for humans and AI: what works today, what is in progress, blockers, recent decisions, next step",
    file: "STATUS.md",
    sections: [
      ["Working today", "What is built, verified, and safe to rely on right now."],
      ["In progress", "- [ ] Active tasks, in order, with owner (@name) if applicable."],
      ["Blocked or broken", "Anything failing, half-finished, or waiting on an answer."],
      ["Recent decisions", "One line each: Decision: <choice> — because <reason> (link ADRs for big ones)."],
      ["Next session starts here", "The exact first file, command, or task to pick up next."],
    ],
  },
  {
    id: "build-log",
    label: "Build log",
    detail:
      "Running diary of AI working sessions: date, what was asked, files changed, why, and what is left to do",
    file: "docs/build-log.md",
    sections: [
      ["YYYY-MM-DD", "Add each new dated session entry (## YYYY-MM-DD) at the top so the newest is first."],
      ["### What was asked", "The goal or prompt for this session, in one or two plain lines."],
      ["### Files changed", "The `path/to/file` files added, edited, or removed."],
      ["### Why", "Key choices, trade-offs, or fixes — and why this approach was taken."],
      ["### What is left to do", "- [ ] Follow-up tasks, open questions, or checks for the next session."],
    ],
  },
  {
    id: "feature-record",
    label: "What we built (feature record)",
    detail:
      "Living record of a shipped feature: what it does, how it works, key files, gotchas, and how to verify it",
    file: "docs/features/{slug}.md",
    sections: [
      ["What it does", "What a user can do with this feature, in two or three plain lines."],
      ["How it works", "End-to-end flow from input to result (add a small mermaid diagram if helpful)."],
      [
        "Key files and entry points",
        "List the main `path/to/file` files and symbols — docmap checks these for drift.",
      ],
      ["Decisions and gotchas", "Decision: <choice> — because <reason>, plus any subtle traps to avoid."],
      ["How to verify", "The test command or manual steps that prove it still works."],
      ["Known limits", "Edge cases, trade-offs, or follow-ups left for later."],
    ],
  },
  {
    id: "vision",
    label: "Vision",
    detail: "Why the product exists: who it is for, the problem, why now, the goal, how we will know",
    file: "docs/vision.md",
    sections: [
      ["In one line", "What the product does, for whom, and the result — one sentence."],
      ["Who it is for", "The main users, others who use it, how many, and the first users to serve."],
      ["The problem", "What goes wrong for them today and why it happens, with a fact and its source."],
      ["Why now", "What changed that makes this possible or urgent now."],
      ["How it is solved today", "What people do instead, and what that costs them."],
      ["The experience", "One person's day with the product, from the need to the result, step by step."],
      ["How it works", "The main parts; where AI is used and where a person decides."],
      ["Value and business model", "What it is worth to whom, and how it pays for itself."],
      [
        "How we will know",
        "The goal as a number and a date, each measure and how it is counted, and one thing that must not happen.",
      ],
      ["Riskiest assumption", "The belief that, if wrong, sinks the product — and how we test it first."],
      ["Rules, languages and data", "Laws, languages and data it must respect, and what each means here."],
      ["Competitors", "A table: Who | What they do | Price | Where they win — include where they beat us."],
      QUESTIONS,
    ],
  },
  {
    id: "scope",
    label: "Scope",
    detail: "What gets built now, what later (and what brings it in), and what never",
    file: "docs/scope.md",
    sections: [
      [
        "The core feature",
        "The one thing the product exists for, in one sentence: who asks, what they get. Which risk it tests.",
      ],
      ["In the first version", "A table: Part | What a person can do | Done when (a check anyone can run)."],
      ["Who builds it, and when", "Who builds it and for how long; the first version must fit."],
      ["Later, and what brings each in", "A table: Part | When (the signal, with a number)."],
      ["Never", "What we will not build, each with why."],
      [
        "The basics everyone expects",
        "Sign-in, privacy, help, errors, accessibility… each: in now, later (when), or not needed (why).",
      ],
      ["Options considered", "Other ways we could have cut it, and why not."],
      QUESTIONS,
    ],
  },
  {
    id: "plan",
    label: "Plan",
    detail: "How the work gets done: goal, milestones, tasks, risks, rollout/rollback, verification",
    file: "docs/plans/{slug}.md",
    sections: [
      ["In short", "What will work by which date, who owns it (@name), and what is explicitly out of scope."],
      [
        "Milestones",
        "A table: Id | Name | Dates | Delivers | Done when | Status — each milestone something a user can do.",
      ],
      ["Tasks", "- [ ] the next tasks, in order, each small and testable."],
      ["Risks", "Each risk, how likely it is, and what we do — biggest first."],
      ["Rollout and rollback", "How it reaches users, and how to undo it cleanly if it goes wrong."],
      ["Verification", "How we prove it works: test commands and the manual check before shipping."],
      QUESTIONS,
    ],
  },
  {
    id: "architecture",
    label: "Architecture",
    detail:
      "How the system is built: overview, building blocks with files, data flow, hard rules, decisions, running it",
    file: "docs/architecture.md",
    sections: [
      ["Overview", "What the system is and what drives its design (scale, privacy, latency, constraints)."],
      ["Building blocks", "A table: Part | Job | Key files (`path/to/file`) | Technology."],
      ["Data and flow", "How data moves end-to-end, what is stored, where, and for how long."],
      [
        "Rules the code must keep",
        "The invariants that must never be broken (for humans and AI agents), each with why.",
      ],
      [
        "Key decisions",
        "One line each: Decision: <choice> — because <reason> (link a decision record for big ones).",
      ],
      ["Running and deploying", "How to run locally, deploy, and where secrets/config live (link runbooks)."],
    ],
  },
  {
    id: "spec",
    label: "Feature spec",
    detail:
      "GitHub Spec Kit (spec-template.md): prioritized user stories, edge cases, FR-001 requirements, SC-001 success criteria",
    file: "docs/specs/{slug}.md",
    // Exact GitHub Spec Kit mandatory + standard H2s (github/spec-kit spec-template.md)
    sections: [
      [
        "User Scenarios & Testing",
        "### User Story 1 - <Title> (Priority: P1) · plain description + Acceptance Scenarios (Given / When / Then).",
      ],
      ["Edge Cases", "Invalid inputs, empty states, offline/timeout, permission limits, partial failures."],
      [
        "Requirements",
        "Functional requirements as FR-001, FR-002… plus key data entities (what & why only — no tech stack yet).",
      ],
      [
        "Success Criteria",
        "Measurable, technology-agnostic outcomes as SC-001, SC-002… (numbers or observable checks).",
      ],
      [
        "Clarifications",
        "Q&A resolutions for any [NEEDS CLARIFICATION] items (and non-goals / assumptions).",
      ],
      QUESTIONS,
    ],
  },
  {
    id: "design",
    label: "Design doc",
    detail:
      "One design in the Google design-doc shape: context, goals and non-goals, the design, alternatives",
    file: "docs/design/{slug}.md",
    // section names from "Design Docs at Google" (industrialempathy.com), so the compare command recognises it
    sections: [
      ["In short", "What is being designed, and the result, in two lines."],
      ["Context and scope", "What exists today, what this covers and what it does not."],
      [
        "Goals and non-goals",
        "Goals: … Non-goals: … — each one line; non-goals are things one could want but we don't.",
      ],
      [
        "The actual design",
        "How it works: the main parts, flow, data, interfaces, security/privacy. Diagrams welcome.",
      ],
      ["Alternatives considered", "Each other way, and why not — the real trade-off, not a straw man."],
      QUESTIONS,
    ],
  },
  {
    id: "ticket",
    label: "Ticket",
    detail: "One piece of work: goal, done when, owner, files, depends on, demo, tasks, how to verify",
    file: "docs/issues/{slug}.md",
    sections: [
      ["Goal", "What works after this is merged, in one sentence."],
      ["Done when", "The exit check: an action and what is seen, a number or a command."],
      ["Owner", "Who does it (@name)."],
      ["Files", "The files it changes or adds."],
      ["Depends on", "Tickets or decisions it waits for."],
      ["Demo", "What you can show once it is merged."],
      ["Tasks", "- [ ] the steps, in order."],
      ["Definition of done", "Tests, review, security and docs that must be in place."],
      ["Verification", "The command that proves it, in a code block, with what it should print."],
    ],
  },
  {
    id: "decision",
    label: "Decision record",
    detail:
      "MADR 4.0: context, drivers, considered options, decision outcome with consequences & confirmation",
    file: "docs/decisions/{slug}.md",
    // MADR 4.0 section names (https://adr.github.io/madr/), so "Compare with a standard format" recognises it.
    sections: [
      [
        "Context and Problem Statement",
        "The background, constraints, and problem statement (often phrased as a question).",
      ],
      [
        "Decision Drivers",
        "Forces, constraints, or qualities that matter most (cost, latency, simplicity, risk…).",
      ],
      ["Considered Options", "List each option evaluated, with brief pros and cons."],
      ["Decision Outcome", "Decision: <chosen option> — because <reason>."],
      ["### Consequences", "Good, because … / Bad, because … (trade-offs and follow-ups)."],
      [
        "### Confirmation",
        "How compliance is verified (tests, lint rule, review) and affected `path/to/file` files.",
      ],
      ["More Information", "Links to related ADRs, benchmarks, or external references (optional)."],
    ],
  },
  {
    id: "runbook",
    label: "Runbook",
    // docmap's suggested shape (no single public standard): one task or alert per runbook, steps you can follow
    // half-asleep, a check after each, a way back, and who to call
    detail:
      "Suggested template: when to use it, prerequisites, steps, check it worked, roll back, who to call",
    file: "docs/runbooks/{slug}.md",
    sections: [
      ["When to use it", "The alert, symptom or task that brings you here — and when NOT to use it."],
      [
        "Before you start",
        "Access, tools, and settings you need (where secrets live, never the value), and risk level.",
      ],
      [
        "Steps",
        "Numbered steps, one action each, the command in a code block, and what you should see after it.",
      ],
      ["Check it worked", "The command or screen that proves it, and what a good result looks like."],
      ["Roll back", "How to undo each step if it went wrong."],
      ["If it goes wrong", "Who to call or which channel, dashboards/logs, and what to tell them."],
    ],
  },
  {
    id: "design-system",
    label: "Design system (DESIGN.md)",
    // Google open-source DESIGN.md standard (@google/design.md / Stitch): YAML tokens + canonical H2 order
    detail:
      "Google DESIGN.md standard: YAML design tokens + Overview, Colors, Typography, Layout, Elevation, Shapes, Motion, Voice, Components, Do's and Don'ts",
    file: "DESIGN.md",
    sections: [
      ["Overview", "Personality, target audience, and intended feel of the interface."],
      ["Colors", "Palette roles, surface hierarchy, and contrast/accessibility intent (WCAG AA 4.5:1 min)."],
      ["Typography", "Font families, type scale, weights, and tracking for headings vs body."],
      ["Layout", "Grid structures, container max widths, spacing scale, and responsive breakpoints."],
      ["Elevation & Depth", "Shadow tiers, border contrast, blur, and surface layering rules."],
      ["Shapes", "Border-radius token scale (`sm`, `md`, `lg`) and geometric constraints."],
      [
        "Motion & Micro-interactions",
        "Timing, easing curves, hover/focus feedback, and reduced-motion rules.",
      ],
      ["Voice & Content Strategy", "Brand tone, button/error microcopy guidelines, and phrasing style."],
      ["Components", "Rules and states (hover, focus, disabled, error) for buttons, inputs, cards, modals."],
      [
        "Do's and Don'ts",
        "Explicit guardrails to prevent AI UI drift (e.g. never hardcode raw hex outside tokens).",
      ],
    ],
  },
  {
    id: "test-plan",
    label: "Test plan",
    detail:
      "Suggested template: what is tested and not, how, the cases, environments, when it is done, risks",
    file: "docs/test-plans/{slug}.md",
    sections: [
      ["In short", "What is being tested, for which release, and who owns it."],
      ["In scope and out of scope", "In: … Out: … — and why each out-of-scope item is safe to skip."],
      ["Approach", "Unit, integration, end-to-end, manual, performance, security — which, and why."],
      [
        "Test cases",
        "A table: Id | What is checked | Steps | Expected result | Status (to do, done, blocked).",
      ],
      ["Environments and data", "Where the tests run, the test data, and test accounts (never real ones)."],
      ["Done when", "The exit check: what must pass, and what may stay open."],
      ["Risks", "What could hide a bug, and what we do about it."],
      QUESTIONS,
    ],
  },
  {
    id: "postmortem",
    label: "Postmortem",
    // blameless: systems and decisions, not people
    detail:
      "Suggested template (blameless): summary, impact, timeline, root cause, what went well and not, actions",
    file: "docs/postmortems/{slug}.md",
    sections: [
      ["In short", "What happened, how long, and who was affected — two lines."],
      ["Impact", "Users, data, money or promises affected, with numbers and their source."],
      ["Timeline", "A table: Time (with zone) | What happened | Who noticed or acted."],
      ["Root cause", "Why it happened — keep asking why; systems and decisions, never blame on a person."],
      ["What went well", "What helped us find and fix it."],
      ["What went badly", "What slowed us down or made it worse."],
      ["Action items", "- [ ] each fix, with an owner (@name) and a date."],
    ],
  },
  {
    id: "release-notes",
    label: "Release notes",
    detail: "Suggested template: highlights, new, changed, fixed, upgrade notes, known issues",
    file: "docs/releases/{slug}.md",
    sections: [
      ["Highlights", "The two or three changes a user will notice, in their words."],
      ["New", "One line per new feature: what a user can now do."],
      ["Changed", "What works differently now."],
      ["Fixed", "One line per fix: what was wrong, from the user's side."],
      ["Upgrade notes", "Breaking changes and what to do about each; empty if none."],
      ["Known issues", "What is still wrong, and the workaround."],
    ],
  },
  {
    id: "agents",
    label: "Agent guide (AGENTS.md)",
    detail: "What an AI coding agent needs: overview, commands, code style, testing, security",
    file: "AGENTS.md",
    sections: [
      ["Project overview", "What this project is, in two lines, and which docs to read first."],
      ["Build and test commands", "Each command, in a code block, with a sentence on what it does."],
      ["Code style", "The rules the code follows, and the tools that check them."],
      ["Testing", "How to run the tests, and what every change must be tested with."],
      ["Security", "Secrets, data and access: where they live and who may touch them."],
      [
        "Never do",
        "Hard rules for the agent, each with why. For example: never delete database migrations (production depends on them); never change the public API without a version bump.",
      ],
    ],
  },
  {
    id: "structure",
    label: "Structure",
    detail: "Where things go in the repository, and why",
    file: "STRUCTURE.md",
    sections: [
      ["Layout", "The folders as a tree, one comment each."],
      ["Where new things go", "A table: Kind of file | Folder | Why."],
      ["Rules", "The few layout rules that must not be broken, each with why."],
    ],
  },
];

/** A title as a file name: "Checkout rollout" → "checkout-rollout". */
export function slugify(title: string): string {
  return (
    title
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/[\s_]+/g, "-")
      .replace(/-+/g, "-")
      .slice(0, 60) || "untitled"
  );
}

/** A new doc of this type: standard-aligned front matter, title, and each section with its hidden hint. */
export function docTemplate(type: DocType, title: string, today: string): string {
  const cleanTitle = title.trim() || type.label;
  let head: string[];
  if (type.id === "agents") {
    head = [`# ${cleanTitle}`];
  } else if (type.id === "design-system") {
    // Google open-source DESIGN.md front matter (lintable with `npx @google/design.md lint DESIGN.md`)
    head = [
      "---",
      `name: ${JSON.stringify(cleanTitle)}`,
      'description: "Brief summary of the visual design system."',
      "colors:",
      '  primary: "#1A1C1E"',
      '  secondary: "#6C7278"',
      '  accent: "#2563EB"',
      '  neutral: "#F7F5F2"',
      '  surface: "#FFFFFF"',
      "typography:",
      "  h1:",
      '    fontFamily: "Inter"',
      '    fontSize: "2.25rem"',
      '    fontWeight: "700"',
      "  body-md:",
      '    fontFamily: "Inter"',
      '    fontSize: "1rem"',
      '    fontWeight: "400"',
      "spacing:",
      '  sm: "8px"',
      '  md: "16px"',
      '  lg: "24px"',
      "rounded:",
      '  sm: "4px"',
      '  md: "8px"',
      '  lg: "16px"',
      "---",
      "",
      `# ${cleanTitle}`,
    ];
  } else if (type.id === "decision") {
    // MADR 4.0 front matter
    head = ["---", "status: proposed", `date: ${today}`, "decision-makers:", "---", "", `# ${cleanTitle}`];
  } else {
    head = ["---", "owner:", "status: draft", `created: ${today}`, "---", "", `# ${cleanTitle}`];
  }
  const body = type.sections.flatMap(([heading, hint]) => {
    const resolved = heading === "YYYY-MM-DD" ? today : heading;
    return ["", resolved.startsWith("### ") ? resolved : `## ${resolved}`, "", `<!-- ${hint} -->`];
  });
  return `${[...head, ...body].join("\n")}\n`;
}

/** Local calendar date as `YYYY-MM-DD` (never UTC `toISOString().slice(0, 10)`, which is a day off near midnight). */
export function localDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Local date and time as `YYYY-MM-DD HH:MM` for user-facing timestamps on generated pages. */
export function localDateTime(date: Date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${localDate(date)} ${hh}:${mm}`;
}

export const docType = (id: DocTypeId): DocType =>
  DOC_TYPES.find((t) => t.id === id) ?? (DOC_TYPES[0] as DocType);
