import * as vscode from "vscode";

/** One labeled quick-launch row in the docmap Activity Bar sidebar. */
export interface QuickLaunchEntry {
  readonly kind: "item";
  readonly label: string;
  readonly description: string;
  readonly command: string;
  readonly icon: string;
}

/** A collapsible section header in Quick Launch (expanded by default). */
export interface QuickLaunchGroup {
  readonly kind: "group";
  readonly id: string;
  readonly label: string;
  readonly items: readonly QuickLaunchEntry[];
}

export type QuickLaunchNode = QuickLaunchGroup | QuickLaunchEntry;

export const QUICK_LAUNCH_GROUPS: readonly QuickLaunchGroup[] = [
  {
    kind: "group",
    id: "explore",
    label: "EXPLORE PROJECT",
    items: [
      {
        kind: "item",
        label: "Home",
        description: "What's going on in this project",
        command: "docmap.home",
        icon: "home",
      },
      {
        kind: "item",
        label: "Plans Dashboard",
        description: "Progress, owners, dates & risks",
        command: "docmap.plansDashboard",
        icon: "dashboard",
      },
      {
        kind: "item",
        label: "Doc Atlas",
        description: "Feature map & code links",
        command: "docmap.docAtlas",
        icon: "type-hierarchy",
      },
      {
        kind: "item",
        label: "Open Questions",
        description: "Unanswered questions across docs",
        command: "docmap.openQuestions",
        icon: "question",
      },
      {
        kind: "item",
        label: "Decision Log",
        description: "Every recorded decision, newest first",
        command: "docmap.decisionLog",
        icon: "law",
      },
      {
        kind: "item",
        label: "Search All Docs",
        description: "Find text across Markdown files",
        command: "docmap.searchDocs",
        icon: "search",
      },
    ],
  },
  {
    kind: "group",
    id: "ai",
    label: "AI SESSION & SETUP",
    items: [
      {
        kind: "item",
        label: "Catch Me Up",
        description: "AI briefing since a date",
        command: "docmap.catchMeUp",
        icon: "history",
      },
      {
        kind: "item",
        label: "Record This Session",
        description: "Update build log, STATUS & features",
        command: "docmap.recordSession",
        icon: "notebook",
      },
      {
        kind: "item",
        label: "AI Agent Setup",
        description: "AGENTS.md, Doc Map, pointers & MCP",
        command: "docmap.setupAgents",
        icon: "hubot",
      },
    ],
  },
  {
    kind: "group",
    id: "write",
    label: "WRITE & ORGANISE",
    items: [
      {
        kind: "item",
        label: "New Doc from Template",
        description: "Spec, plan, ADR, build log, handover",
        command: "docmap.newDocFromTemplate",
        icon: "new-file",
      },
      {
        kind: "item",
        label: "Organise Existing Docs",
        description: "Audit, generate from code & restructure",
        command: "docmap.organiseDocs",
        icon: "checklist",
      },
    ],
  },
];

export const QUICK_LAUNCH_ITEMS: readonly QuickLaunchEntry[] = QUICK_LAUNCH_GROUPS.flatMap((g) => g.items);

/**
 * 3.3.0: one calm, grouped home for docmap's workspace views in the Activity Bar — zero startup scan cost.
 */
export class QuickLaunchProvider implements vscode.TreeDataProvider<QuickLaunchNode> {
  getTreeItem(node: QuickLaunchNode): vscode.TreeItem {
    if (node.kind === "group") {
      const group = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.Expanded);
      group.id = `docmap.quickLaunch.${node.id}`;
      return group;
    }
    const item = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.None);
    item.tooltip = `${node.label} — ${node.description}`;
    item.iconPath = new vscode.ThemeIcon(node.icon);
    item.command = { command: node.command, title: node.label };
    return item;
  }

  getChildren(element?: QuickLaunchNode): QuickLaunchNode[] {
    if (!element) return [...QUICK_LAUNCH_GROUPS];
    return element.kind === "group" ? [...element.items] : [];
  }
}
