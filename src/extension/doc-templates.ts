import * as path from "node:path";
import * as vscode from "vscode";
import { buildPrompt } from "../core/agent/prompts";
import {
  buildMoreNewDocPickerEntries,
  buildNewDocPickerEntries,
  checkNewDocPath,
  headingsOnly,
  type NewDocAudience,
  type NewDocPickerEntry,
  STARTERS,
  type Starter,
} from "../core/authoring/starters";
import {
  DOC_TYPES,
  type DocType,
  type DocTypeId,
  docTemplate,
  docType,
  localDate,
  slugify,
} from "../core/authoring/templates";
import { KINDS, kindInfo } from "../core/insights/standards";
import { deliverPrompt } from "./agent";
import { teamDoc, teamTemplates } from "./doc-standards";
import { readConfig } from "./settings";

/**
 * 3.0 doc templates: "New Doc from Template…" creates a vision, scope, plan, architecture, spec, ticket, decision,
 * runbook, agent guide or structure doc in the shapes docmap reads best, and "Restructure into a clear doc" asks
 * which shape. The new file is only created where nothing exists yet — an existing file is opened, never replaced.
 */

/** Which shape to restructure into; "auto" = the agent picks the best fit. undefined = cancelled. */
export async function pickDocType(placeHolder: string): Promise<DocTypeId | "auto" | undefined> {
  const pick = await vscode.window.showQuickPick(
    [
      { label: "$(sparkle) Let my agent pick the best fit", id: "auto" as const },
      ...DOC_TYPES.map((t) => ({ label: t.label, detail: t.detail, id: t.id })),
    ],
    { title: "Restructure into…", placeHolder },
  );
  return pick?.id;
}

/**
 * The command: pick a type, give it a title, see (and change) where it goes, get the file, opened. `here`: the folder
 * right-clicked in the Explorer ("New Doc from Template Here…"): the doc goes in it. A test passing `titleArg` skips
 * the questions.
 */
export async function newDocFromTemplate(
  typeArg?: string,
  titleArg?: string,
  here?: vscode.Uri,
): Promise<vscode.Uri | undefined> {
  const folder = here ? vscode.workspace.getWorkspaceFolder(here) : vscode.workspace.workspaceFolders?.[0];
  const root = folder?.uri;
  if (!root) {
    void vscode.window.showInformationMessage("Open a folder first: the new doc is saved inside it.");
    return undefined;
  }
  // the right-clicked folder, relative to the workspace folder ("" = its top)
  // (path.relative: Windows paths differ only by the drive letter's case — "c:" from VS Code, "C:" elsewhere)
  const fromRoot = here ? path.relative(root.fsPath, here.fsPath).replace(/\\/g, "/") : "";
  const hereRel = fromRoot.startsWith("..") || path.isAbsolute(fromRoot) ? "" : fromRoot;
  const place = (rel: string) => (hereRel ? `${hereRel}/${rel.split("/").pop() ?? rel}` : rel);
  const starterArg = STARTERS.find((s) => s.id === typeArg);
  const picked: DocType | Starter | undefined =
    DOC_TYPES.find((t) => t.id === typeArg) ?? starterArg ?? (await pickNewDoc(root));
  if (!picked) return undefined;
  // MADR and Spec Kit: docmap's full template in the same format (one entry per format)
  const viaType = "headings" in picked && picked.docType ? docType(picked.docType) : undefined;
  const chosen = viaType ?? picked;
  if ("headings" in chosen) return newFromStarter(root, chosen, titleArg, place);
  const type = chosen;
  const title =
    titleArg ??
    (await vscode.window.showInputBox({
      title: `New ${type.label.toLowerCase()}`,
      prompt: "Its title (for example: Checkout rollout)",
      value: type.file.includes("{slug}") ? "" : type.label,
      validateInput: (v) => (v.trim() ? undefined : "Give it a title"),
    }));
  if (!title?.trim()) return undefined;
  // a decision record, design doc, spec, runbook or architecture doc follows the team: its folder, numbering and
  // template win over docmap's shape
  const kind = KINDS.find((k) => k.docType === type.id)?.kind;
  const team = kind ? await teamDoc(root, kind, title.trim(), slugify(title)) : undefined;
  const rel = await confirmPath(place(team?.rel || type.file.replace("{slug}", slugify(title))), !!titleArg);
  if (!rel) return undefined;
  const today = localDate();
  return writeNew(root, rel, team?.text ?? docTemplate(docType(type.id), title, today), !titleArg);
}

/** The reader sees where the doc goes and may change it (2026-11-22 review: no silent folders). */
async function confirmPath(rel: string, skip: boolean): Promise<string | undefined> {
  if (skip) return rel;
  const name = rel.split("/").pop() ?? rel;
  const answer = await vscode.window.showInputBox({
    title: "Save the new doc as",
    prompt:
      "Where it goes, inside the open folder. Change the folder or the name if you like, then press Enter.",
    value: rel,
    valueSelection: [rel.length - name.length, rel.length - 3],
    validateInput: (v) => checkNewDocPath(v),
  });
  return answer?.trim().replace(/\\/g, "/");
}

/** Ask once who this project is for when `docmap.projectAudience` is still `"ask"`, then save the answer. */
async function resolveProjectAudience(): Promise<NewDocAudience | undefined> {
  const configured = readConfig().projectAudience;
  if (configured === "solo" || configured === "team") return configured;
  const pick = await vscode.window.showQuickPick(
    [
      {
        label: "$(person) Just me",
        description: "5 memory templates + More…",
        detail: "Status handoff, feature handover, decisions, runbook & build log",
        value: "solo" as const,
      },
      {
        label: "$(organization) My team",
        description: "All 15 templates",
        detail: "Full Setup, Define, Build & Handover templates",
        value: "team" as const,
      },
    ],
    {
      title: "Who is this project for?",
      placeHolder: "Pick once to tailor New doc from template (change anytime in docmap.projectAudience)",
    },
  );
  if (!pick) return undefined;
  const target = vscode.workspace.workspaceFolders?.length
    ? vscode.ConfigurationTarget.Workspace
    : vscode.ConfigurationTarget.Global;
  await vscode.workspace.getConfiguration("docmap").update("projectAudience", pick.value, target);
  return pick.value;
}

/**
 * New Doc picker: asks once whether the project is solo or team, then shows team templates (if any)
 * plus the tailored built-in list (solo's "More…" opens all remaining templates). undefined = cancelled.
 */
async function pickNewDoc(root: vscode.Uri): Promise<DocType | Starter | undefined> {
  const audience = await resolveProjectAudience();
  if (!audience) return undefined;

  type Item = vscode.QuickPickItem & { pick?: DocType | Starter; more?: true; source?: string };
  const readMore: vscode.QuickInputButton = {
    iconPath: new vscode.ThemeIcon("link-external"),
    tooltip: "Read more about this format",
  };
  const toItems = (entries: readonly NewDocPickerEntry[]): Item[] =>
    entries.map((entry) =>
      entry.kind === "separator"
        ? { label: entry.label, kind: vscode.QuickPickItemKind.Separator }
        : entry.kind === "more"
          ? { label: entry.label, description: entry.description, detail: entry.detail, more: true }
          : {
              label: entry.label,
              description: entry.description,
              detail: entry.detail,
              ...(entry.source ? { buttons: [readMore], source: entry.source } : {}),
              pick: entry.pick,
            },
    );

  const showPicker = (items: Item[], title: string, placeholder: string): Promise<Item | undefined> =>
    new Promise<Item | undefined>((resolve) => {
      const qp = vscode.window.createQuickPick<Item>();
      qp.title = title;
      qp.placeholder = placeholder;
      qp.matchOnDescription = true;
      qp.matchOnDetail = true;
      qp.items = items;
      qp.onDidTriggerItemButton((e) => {
        if (e.item.source) void vscode.env.openExternal(vscode.Uri.parse(e.item.source));
      });
      qp.onDidAccept(() => {
        resolve(qp.selectedItems[0]);
        qp.hide();
      });
      qp.onDidHide(() => {
        resolve(undefined);
        qp.dispose();
      });
      qp.show();
    });

  const team: Item[] = [];
  for (const t of await teamTemplates(root)) {
    const type = DOC_TYPES.find((d) => d.id === kindInfo(t.kind).docType);
    if (type)
      team.push({
        label: `$(organization) ${kindInfo(t.kind).label}: your team's template`,
        description: t.rel,
        detail: "Uses your repository's own template and folder convention",
        pick: type,
      });
  }
  const items: Item[] = [
    ...(team.length ? [{ label: "Your team", kind: vscode.QuickPickItemKind.Separator }, ...team] : []),
    ...toItems(buildNewDocPickerEntries(audience)),
  ];
  const chosen = await showPicker(
    items,
    "New doc from template",
    "What are you writing? Pick a doc type (or type to filter by name or format)",
  );
  if (chosen?.more) {
    const moreChosen = await showPicker(
      toItems(buildMoreNewDocPickerEntries()),
      "More doc templates",
      "Pick any other template (or type to filter by name or format)",
    );
    return moreChosen?.pick;
  }
  return chosen?.pick;
}

/** A known format: its headings only, in the team's folder for that kind when it has one. */
async function newFromStarter(
  root: vscode.Uri,
  starter: Starter,
  titleArg: string | undefined,
  place: (rel: string) => string,
): Promise<vscode.Uri | undefined> {
  const title =
    titleArg ??
    (await vscode.window.showInputBox({
      title: `New doc: ${starter.name}`,
      prompt: "Its title (for example: Checkout rollout)",
      value: starter.file.includes("{slug}") ? "" : "Changelog",
      validateInput: (v) => (v.trim() ? undefined : "Give it a title"),
    }));
  if (!title?.trim()) return undefined;
  const team = starter.kind ? await teamDoc(root, starter.kind, title.trim(), slugify(title)) : undefined;
  const rel = await confirmPath(
    place(team?.rel || starter.file.replace("{slug}", slugify(title))),
    !!titleArg,
  );
  if (!rel) return undefined;
  return writeNew(root, rel, headingsOnly(starter, title.trim()), !titleArg);
}

/** Creates the file only where nothing exists yet (an existing file is opened, never replaced), then opens it. */
async function writeNew(
  root: vscode.Uri,
  rel: string,
  text: string,
  offerAiFill = false,
): Promise<vscode.Uri> {
  const uri = vscode.Uri.joinPath(root, ...rel.split("/"));
  const exists = await vscode.workspace.fs.stat(uri).then(
    () => true,
    () => false,
  );
  if (exists) {
    void vscode.window.showInformationMessage(`${rel} already exists — opened it, nothing replaced.`);
  } else {
    await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(text));
  }
  await vscode.window.showTextDocument(uri);
  if (!exists && offerAiFill) {
    const fillFromCode = "Fill from code with AI";
    const interviewDraft = "Draft with AI (interview)";
    void vscode.window
      .showInformationMessage(
        `Created ${rel} — let your AI agent fill it in, or edit it directly.`,
        fillFromCode,
        interviewDraft,
      )
      .then((choice) => {
        if (choice === fillFromCode) {
          void deliverPrompt(buildPrompt("fillDoc", { file: rel }), {
            id: "fillDoc",
            ctx: { file: rel },
          });
        } else if (choice === interviewDraft) {
          void deliverPrompt(buildPrompt("interviewDraft", { file: rel }), {
            id: "interviewDraft",
            ctx: { file: rel },
          });
        }
      });
  }
  return uri;
}
