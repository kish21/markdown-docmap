import { describe, expect, it, vi } from "vitest";

vi.mock("vscode", () => ({
  TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  TreeItem: class {
    id?: string;
    description?: string;
    tooltip?: string;
    iconPath?: unknown;
    command?: unknown;
    constructor(
      public label: string,
      public collapsibleState: number,
    ) {}
  },
  ThemeIcon: class {
    constructor(public id: string) {}
  },
}));

import { QUICK_LAUNCH_GROUPS, QuickLaunchProvider } from "./quick-launch";

describe("QuickLaunchProvider", () => {
  const provider = new QuickLaunchProvider();

  it("shows uppercase group headings with no icon, expanded by default, in the expected order", () => {
    const groups = provider.getChildren();
    expect(groups.map((g) => g.label)).toEqual(["EXPLORE PROJECT", "AI SESSION & SETUP", "WRITE & ORGANISE"]);

    for (const group of QUICK_LAUNCH_GROUPS) {
      const treeItem = provider.getTreeItem(group);
      expect(treeItem.label).toBe(group.label.toUpperCase());
      expect(treeItem.iconPath).toBeUndefined();
      expect(treeItem.collapsibleState).toBe(2); // Expanded
      expect(treeItem.id).toBe(`docmap.quickLaunch.${group.id}`);
    }
  });

  it("omits inline description on entries while keeping each description in the hover tooltip", () => {
    for (const group of QUICK_LAUNCH_GROUPS) {
      const children = provider.getChildren(group);
      expect(children).toEqual(group.items);

      for (const entry of group.items) {
        const treeItem = provider.getTreeItem(entry);
        expect(treeItem.label).toBe(entry.label);
        expect(treeItem.description).toBeUndefined();
        expect(treeItem.tooltip).toContain(entry.description);
        expect(treeItem.iconPath).toMatchObject({ id: entry.icon });
        expect(treeItem.command).toEqual({ command: entry.command, title: entry.label });
      }
    }
  });
});
