import * as vscode from "vscode";
import { buildFillMultipleDocsPrompt, CORE_MEMORY_DOCS } from "../core/agent/organise";
import {
  buildPrompt,
  isSlashPrompt,
  latestBuildLogDate,
  PROMPTS,
  type PromptContext,
  type PromptId,
  type PromptTarget,
  promptFile,
  promptSlug,
  promptsFor,
  type Scope,
} from "../core/agent/prompts";
import { POINTER_TARGETS, pointerSteps } from "../core/authoring/rule-pointers";
import { docTemplate, docType, localDate } from "../core/authoring/templates";
import { MAP_START } from "../core/insights/doc-map";
import { answerHere, directOn } from "./ai";
import { writeDocMap } from "./doc-standards";
import { newDocFromTemplate, pickDocType } from "./doc-templates";
import { log } from "./log";
import { setupAgentTools } from "./mcp-setup";
import { addRulePointers } from "./rule-pointers";
import { readConfig } from "./settings";

/**
 * Hands a prompt to the reader's own AI agent (2.0). docmap runs no model and sends nothing: with Copilot Chat in
 * this editor, the prompt opens there; otherwise (Claude Code, Cursor, Antigravity, …) it is copied to the clipboard
 * with a note to paste it. Setting `docmap.agentTarget`: "clipboard" (default since 2026-11-16) or "auto" (Copilot Chat when present).
 */
export async function deliverPrompt(
  text: string,
  via?: { readonly id: PromptId; readonly ctx: PromptContext },
): Promise<void> {
  // 3.0 level 1 (off by default): a prompt that only asks for an answer is answered by the reader's own model
  if (via && (await answerHere(via.id, text, via.ctx))) return;
  if (readConfig().agentTarget === "auto" && hasCopilotChat()) {
    const commands = await vscode.commands.getCommands(true);
    if (commands.includes("workbench.action.chat.open")) {
      try {
        await vscode.commands.executeCommand("workbench.action.chat.open", {
          query: text,
          isPartialQuery: true,
        });
        log().info("agent prompt opened in the editor's chat");
        return;
      } catch (error) {
        log().info(`chat could not be opened (${String(error)}) — copying instead`);
      }
    }
  }
  await vscode.env.clipboard.writeText(text);
  void vscode.window.showInformationMessage(
    "Prompt copied — paste it into your AI agent (Claude Code, Codex, Copilot, Cursor, …).",
  );
}

/**
 * The editor's chat is the reader's agent only in VS Code itself with Copilot Chat installed. Cursor, Antigravity,
 * Windsurf, VSCodium and other editors built on VS Code may have the same chat command but route it to an empty or
 * different panel — there the prompt is copied, to paste into the agent the reader actually uses (2.0.1).
 */
export function hasCopilotChat(): boolean {
  return isVsCode() && vscode.extensions.getExtension("GitHub.copilot-chat") !== undefined;
}

/** Microsoft's VS Code (Stable, Insiders, Exploration, or VS Code in a browser) — not an editor built on it. */
export function isVsCode(): boolean {
  return /^Visual Studio Code\b/.test(vscode.env.appName) || vscode.env.appName === "Code - OSS Dev";
}

/** A quick pick of the prompts for this scope; builds and delivers the chosen one. */
export async function pickAndDeliver(
  scopes: readonly Scope[],
  ctx: PromptContext,
  title: string,
): Promise<void> {
  const level1 = directOn();
  const chatReady = readConfig().agentTarget === "auto" && hasCopilotChat();
  const items = promptsFor(scopes, ctx).map((p) => ({
    label: p.label,
    ...(level1
      ? {
          description: p.answers
            ? "$(sparkle) answers here"
            : chatReady
              ? "$(comment-discussion) opens chat"
              : "$(clippy) copies prompt",
        }
      : {}),
    detail: p.detail,
    id: p.id,
  }));
  const pick = await vscode.window.showQuickPick(items, {
    title,
    placeHolder: "Ask my AI agent to…",
  });
  if (!pick) return;
  let full = ctx;
  if (pick.id === "restructure") {
    // which shape: the agent gets that type's sections (or all of them, to pick the best fit)
    const type = await pickDocType("Pick the kind of doc, or let your agent choose");
    if (!type) return;
    if (type !== "auto") full = { ...ctx, docType: type };
  } else if (pick.id === "catchMeUp") {
    const since = await askCatchMeUpDate();
    if (since === undefined) return;
    if (since) full = { ...ctx, since };
  }
  await deliverPrompt(buildPrompt(pick.id as PromptId, full), { id: pick.id as PromptId, ctx: full });
}

/** Asks "Since when?" defaulting to the latest dated entry in `docs/build-log.md` if present. undefined = cancelled. */
export async function askCatchMeUpDate(): Promise<string | undefined> {
  const folder =
    (vscode.window.activeTextEditor &&
      vscode.workspace.getWorkspaceFolder(vscode.window.activeTextEditor.document.uri)) ??
    vscode.workspace.workspaceFolders?.[0];
  let defaultDate = "";
  if (folder) {
    try {
      const raw = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(folder.uri, "docs", "build-log.md"));
      defaultDate = latestBuildLogDate(new TextDecoder().decode(raw)) ?? "";
    } catch {
      // no docs/build-log.md yet — leave blank
    }
  }
  const answer = await vscode.window.showInputBox({
    title: "Catch me up",
    prompt: "Since when? (YYYY-MM-DD — leave blank for the last recorded session)",
    value: defaultDate,
    placeHolder: "YYYY-MM-DD",
    validateInput: (v) =>
      !v.trim() || /^\d{4}-\d{2}-\d{2}$/.test(v.trim())
        ? undefined
        : "Use YYYY-MM-DD (for example 2026-11-01) or leave blank",
  });
  return answer === undefined ? undefined : answer.trim();
}

/** Command Palette entry for "Catch Me Up": asks for a date, then hands the prompt to the user's AI agent. */
export async function catchMeUp(): Promise<void> {
  const since = await askCatchMeUpDate();
  if (since === undefined) return;
  const ctx: PromptContext = since ? { since } : {};
  await deliverPrompt(buildPrompt("catchMeUp", ctx), { id: "catchMeUp", ctx });
}

const ESSENTIAL_PROMPTS: ReadonlySet<PromptId> = new Set([
  "summary",
  "readable",
  "checkDesign",
  "continuePlan",
  "updateDrift",
]);

/** Writes selected file prompts into the workspace where each agent finds them (Copilot prompt files, Claude commands). */
export async function addPromptsToProject(): Promise<void> {
  const folder =
    (vscode.window.activeTextEditor &&
      vscode.workspace.getWorkspaceFolder(vscode.window.activeTextEditor.document.uri)) ??
    vscode.workspace.workspaceFolders?.[0];
  const root = folder?.uri;
  if (!root) {
    void vscode.window.showInformationMessage("Open a folder first: the prompts are saved inside it.");
    return;
  }
  const app = vscode.env.appName.toLowerCase();
  const isCursor = app.includes("cursor");
  const isAntigravity = app.includes("antigravity");
  const pickedTargets = await vscode.window.showQuickPick(
    [
      {
        label: "Antigravity",
        description: ".agents/skills/<name>/SKILL.md",
        detail: "Auto-discovered as skills in Antigravity (start a new chat to use)",
        target: "agents" as PromptTarget,
        picked: isAntigravity || (!isVsCode() && !isCursor),
      },
      {
        label: "OpenAI Codex",
        description: ".agents/skills/<name>/SKILL.md",
        detail: "Auto-discovered as skills in Codex (same .agents/skills/ folder)",
        target: "agents" as PromptTarget,
        picked: false,
      },
      {
        label: "GitHub Copilot (VS Code)",
        description: ".github/prompts/*.prompt.md",
        detail: "Type /summary, /readable, … in VS Code Copilot Chat while a Markdown file is open",
        target: "copilot" as PromptTarget,
        picked: isVsCode(),
      },
      {
        label: "Claude Code",
        description: ".claude/commands/*.md",
        detail: "Type /summary <file>, /readable <file>, … in Claude Code (start a new session)",
        target: "claude" as PromptTarget,
        picked: false,
      },
      {
        label: "Cursor",
        description: ".cursor/commands/*.md",
        detail: "Type /summary, /readable, … directly in Cursor Chat",
        target: "cursor" as PromptTarget,
        picked: isCursor,
      },
    ],
    {
      canPickMany: true,
      title: "Add Markdown prompts as slash commands / skills",
      placeHolder: "Pick the AI tool(s) you use in this project, then press Enter",
    },
  );
  if (!pickedTargets || pickedTargets.length === 0) return;
  // Deduplicate if both Antigravity and Codex were ticked (both use .agents/skills/)
  const uniqueTargets = [...new Set(pickedTargets.map((t) => t.target))];
  const allSlashPrompts = PROMPTS.filter(isSlashPrompt);
  const chosenPrompts = await vscode.window.showQuickPick(
    allSlashPrompts.map((p) => ({
      label: p.label,
      description: `/${promptSlug(p.id)}${ESSENTIAL_PROMPTS.has(p.id) ? " · recommended" : ""}`,
      detail: p.detail,
      picked: ESSENTIAL_PROMPTS.has(p.id),
      def: p,
    })),
    {
      canPickMany: true,
      title: "Which prompts to add? (5 essentials pre-selected; existing files are never overwritten)",
      placeHolder: "Tick the prompts to install, then press Enter",
    },
  );
  if (!chosenPrompts || chosenPrompts.length === 0) return;
  let written = 0;
  let skipped = 0;
  const writtenDirs: string[] = [];
  for (const target of uniqueTargets) {
    const parts =
      target === "copilot"
        ? [".github", "prompts"]
        : target === "claude"
          ? [".claude", "commands"]
          : target === "cursor"
            ? [".cursor", "commands"]
            : [".agents", "skills"];
    writtenDirs.push(`${parts.join("/")}/`);
    const dir = vscode.Uri.joinPath(root, ...parts);
    for (const { def } of chosenPrompts) {
      const { name, content } = promptFile(def, target);
      const file = vscode.Uri.joinPath(dir, ...name.split("/"));
      const exists = await vscode.workspace.fs.stat(file).then(
        () => true,
        () => false,
      );
      if (exists) {
        skipped++;
        continue; // never overwrite a prompt the user may have edited
      }
      await vscode.workspace.fs.writeFile(file, new TextEncoder().encode(content));
      written++;
    }
  }
  const exampleCmd = chosenPrompts[0] ? `/${promptSlug(chosenPrompts[0].def.id)}` : "/summary";
  const where = writtenDirs.join(", ");
  void vscode.window.showInformationMessage(
    `Saved ${written} prompt file${written === 1 ? "" : "s"} in ${where}${skipped ? ` (${skipped} already there, left untouched)` : ""}. Start a new chat and use ${exampleCmd}.`,
  );
}

/** Unified "Set Up Project for AI Agents…" hub chaining AGENTS.md, Doc Map, Rule Pointers, Prompts & MCP. */
export async function setupAgentsForProject(context: vscode.ExtensionContext): Promise<void> {
  // Let a sidebar TreeView click finish focusing before opening the QuickPick,
  // so it stays open without needing ignoreFocusOut (clicking outside still dismisses it).
  await new Promise((r) => setTimeout(r, 80));
  const folder =
    (vscode.window.activeTextEditor &&
      vscode.workspace.getWorkspaceFolder(vscode.window.activeTextEditor.document.uri)) ??
    vscode.workspace.workspaceFolders?.[0];
  const root = folder?.uri;
  const agentsUri = root ? vscode.Uri.joinPath(root, "AGENTS.md") : undefined;
  let hasAgents = false;
  let hasDocMap = false;
  if (agentsUri) {
    try {
      const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === agentsUri.toString());
      const agentsText = open
        ? open.getText()
        : new TextDecoder().decode(await vscode.workspace.fs.readFile(agentsUri));
      hasAgents = true;
      hasDocMap = agentsText.includes(MAP_START);
    } catch {
      hasAgents = false;
    }
  }
  let pointedCount = 0;
  const totalPointers = POINTER_TARGETS.length;
  if (root && hasAgents) {
    const texts = new Map<string, string | undefined>();
    for (const target of POINTER_TARGETS) {
      const uri = vscode.Uri.joinPath(root, ...target.path.split("/"));
      const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
      if (open) {
        texts.set(target.path, open.getText());
      } else {
        try {
          texts.set(target.path, new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)));
        } catch {
          texts.set(target.path, undefined);
        }
      }
    }
    pointedCount = pointerSteps((p) => texts.get(p)).filter((s) => s.kind === "skip").length;
  }
  const allPointed = hasAgents && pointedCount === totalPointers;
  const pick = await vscode.window.showQuickPick(
    [
      {
        label: hasAgents ? "$(check) 1. Open AGENTS.md" : "$(new-file) 1. Create AGENTS.md",
        description: hasAgents
          ? "already in this project"
          : "Agent guide template (overview, commands, style, testing, never do)",
        run: async () => {
          if (hasAgents && agentsUri) {
            await vscode.window.showTextDocument(agentsUri, { preview: false });
          } else {
            await newDocFromTemplate("agents");
          }
        },
      },
      {
        label: hasDocMap
          ? "$(check) 2. Refresh Doc Map in AGENTS.md"
          : "$(list-tree) 2. Write Doc Map into AGENTS.md",
        description: hasDocMap
          ? "already in AGENTS.md — run to refresh if you added doc folders"
          : "Tell agents where each kind of doc lives and which design docs to read first",
        run: async () => {
          await writeDocMap();
        },
      },
      {
        label: allPointed
          ? "$(check) 3. Point other AI tools to AGENTS.md"
          : "$(references) 3. Point other AI tools to AGENTS.md",
        description: allPointed
          ? `all ${totalPointers} tools already point to AGENTS.md`
          : pointedCount > 0
            ? `${pointedCount}/${totalPointers} done — CLAUDE.md, Copilot, GEMINI.md, Cursor, Windsurf`
            : "CLAUDE.md, Copilot instructions, GEMINI.md, Cursor (.cursor/rules/agents.mdc), Windsurf",
        run: async () => {
          await addRulePointers();
        },
      },
      {
        label: "$(sparkle) 4. Add Markdown prompts as slash commands / skills",
        description: "Antigravity, Codex (.agents/skills), Copilot, Claude Code & Cursor",
        run: async () => {
          await addPromptsToProject();
        },
      },
      {
        label: "$(plug) 5. Set up docmap MCP tools & Agent Skill (optional)",
        description: "Optional · 10 read-only local tools (copies config snippet; never auto-installed)",
        run: async () => {
          await setupAgentTools(context);
        },
      },
    ],
    {
      title: "Set up this project for AI agents",
      placeHolder: "Pick a step — docmap never overwrites your existing files",
    },
  );
  if (pick) await pick.run();
}

/**
 * Guided 4-step hub for rescuing an already-built, messy repository into a clean, AI-readable doc structure.
 * Never deletes, moves, or overwrites existing files: proposes changes via the user's own AI agent.
 */
export async function organiseProjectDocs(context: vscode.ExtensionContext): Promise<void> {
  await new Promise((r) => setTimeout(r, 80));
  const folder =
    (vscode.window.activeTextEditor &&
      vscode.workspace.getWorkspaceFolder(vscode.window.activeTextEditor.document.uri)) ??
    vscode.workspace.workspaceFolders?.[0];
  const root = folder?.uri;
  if (!root) {
    void vscode.window.showInformationMessage("Open a folder first to organise its Markdown docs.");
    return;
  }

  const mdUris = await vscode.workspace.findFiles(
    new vscode.RelativePattern(folder, "**/*.md"),
    "{**/node_modules/**,**/.git/**,**/dist/**,**/build/**,**/out/**,**/.next/**}",
    200,
  );
  const mdFiles = mdUris
    .map((u) => vscode.workspace.asRelativePath(u, false).replace(/\\/g, "/"))
    .sort((a, b) => a.localeCompare(b));

  const existsMap = new Map<string, boolean>();
  await Promise.all(
    CORE_MEMORY_DOCS.map(async (doc) => {
      const uri = vscode.Uri.joinPath(root, ...doc.path.split("/"));
      const ok = await vscode.workspace.fs.stat(uri).then(
        () => true,
        () => false,
      );
      existsMap.set(doc.path, ok);
    }),
  );
  const missingDocs = CORE_MEMORY_DOCS.filter((d) => !existsMap.get(d.path));
  const presentCount = CORE_MEMORY_DOCS.length - missingDocs.length;
  const allMemoryPresent = missingDocs.length === 0;

  const hasAgents = await vscode.workspace.fs.stat(vscode.Uri.joinPath(root, "AGENTS.md")).then(
    () => true,
    () => false,
  );

  const pick = await vscode.window.showQuickPick(
    [
      {
        label: "$(search) 1. Audit & triage existing docs (propose only)",
        description:
          mdFiles.length > 0
            ? `${mdFiles.length} Markdown file${mdFiles.length === 1 ? "" : "s"} found · changes nothing`
            : "No Markdown files found yet",
        detail:
          "AI classifies every doc as Current, Out of date, Duplicate, or Misplaced and proposes a cleanup plan",
        run: async () => {
          if (mdFiles.length === 0) {
            void vscode.window.showInformationMessage(
              "No Markdown files found in this folder yet — try Step 2 to generate core docs from the code.",
            );
            return;
          }
          await deliverPrompt(buildPrompt("tidyFolder", { files: mdFiles }), {
            id: "tidyFolder",
            ctx: { files: mdFiles },
          });
        },
      },
      {
        label: allMemoryPresent
          ? "$(check) 2. Generate missing memory docs from code"
          : "$(layers) 2. Generate missing memory docs from code",
        description: allMemoryPresent
          ? `all ${CORE_MEMORY_DOCS.length} core docs already exist`
          : `${presentCount}/${CORE_MEMORY_DOCS.length} present · missing ${missingDocs.map((d) => d.path).join(", ")}`,
        detail:
          "Creates selected templates (Architecture, STATUS.md, STRUCTURE.md, DESIGN.md) and copies one AI prompt to fill them from code",
        run: async () => {
          const candidates = allMemoryPresent ? CORE_MEMORY_DOCS : missingDocs;
          const chosen = await vscode.window.showQuickPick(
            candidates.map((d) => ({
              label: d.label,
              description: existsMap.get(d.path) ? `${d.path} · already exists (fill empty)` : d.path,
              detail: d.detail,
              picked: allMemoryPresent ? false : d.defaultSelected,
              doc: d,
            })),
            {
              canPickMany: true,
              title: "Which core memory docs should AI fill from this codebase?",
              placeHolder:
                "Tick the docs to create/fill, then press Enter (existing files are never overwritten)",
            },
          );
          if (!chosen || chosen.length === 0) return;
          const today = localDate();
          const createdUris: vscode.Uri[] = [];
          const pathsToFill: string[] = [];
          for (const { doc } of chosen) {
            const uri = vscode.Uri.joinPath(root, ...doc.path.split("/"));
            const exists = await vscode.workspace.fs.stat(uri).then(
              () => true,
              () => false,
            );
            if (!exists) {
              const t = docType(doc.docType);
              const content = docTemplate(t, t.label, today);
              await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(content));
              createdUris.push(uri);
            }
            pathsToFill.push(doc.path);
          }
          if (createdUris[0]) {
            await vscode.window.showTextDocument(createdUris[0], { preview: false });
          }
          const prompt = buildFillMultipleDocsPrompt(pathsToFill);
          if (prompt) {
            await deliverPrompt(prompt);
          }
        },
      },
      {
        label: "$(wand) 3. Restructure a messy doc into a clean template",
        description: "Pick any .md file · keeps every fact, deletes nothing",
        detail:
          "Reshapes an unstructured doc into a clean standard template and puts missing info under Open questions",
        run: async () => {
          if (mdFiles.length === 0) {
            void vscode.window.showInformationMessage(
              "No Markdown files found in this folder to restructure.",
            );
            return;
          }
          const activeRel =
            vscode.window.activeTextEditor?.document.languageId === "markdown"
              ? relativePath(vscode.window.activeTextEditor.document.uri).replace(/\\/g, "/")
              : undefined;
          const ordered =
            activeRel && mdFiles.includes(activeRel)
              ? [activeRel, ...mdFiles.filter((f) => f !== activeRel)]
              : mdFiles;
          const pickedFile = await vscode.window.showQuickPick(
            ordered.map((f) => ({
              label: f,
              ...(f === activeRel ? { description: "currently open" } : {}),
            })),
            {
              title: "Which Markdown file should be restructured?",
              placeHolder: "Pick a doc to reshape into a clean template",
            },
          );
          if (!pickedFile) return;
          const chosenType = await pickDocType("Pick the target doc template, or let your agent choose");
          if (!chosenType) return;
          const ctx: PromptContext =
            chosenType === "auto"
              ? { file: pickedFile.label }
              : { file: pickedFile.label, docType: chosenType };
          await deliverPrompt(buildPrompt("restructure", ctx), { id: "restructure", ctx });
        },
      },
      {
        label: hasAgents ? "$(check) 4. Lock in AI Agent Setup" : "$(hubot) 4. Lock in AI Agent Setup",
        description: hasAgents
          ? "AGENTS.md present · refresh Doc Map, tool pointers, prompts & MCP"
          : "Create AGENTS.md, Doc Map, tool pointers, slash commands & MCP",
        detail:
          "Ensures every future AI session (Claude, Antigravity, Cursor, Codex, Copilot) keeps docs structured",
        run: async () => {
          await setupAgentsForProject(context);
        },
      },
    ],
    {
      title: "Organise existing project docs",
      placeHolder: "Pick a step — docmap never deletes or overwrites your existing files",
    },
  );
  if (pick) await pick.run();
}

/** A workspace-relative path for prompts (the agent opens files by it); an absolute path outside the workspace. */
export function relativePath(uri: vscode.Uri): string {
  return vscode.workspace.asRelativePath(uri, false);
}
