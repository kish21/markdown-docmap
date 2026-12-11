import { promises as fs } from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { buildMcpSetupEntries, type McpSetupEntry } from "../core/agent/mcp-setup";
import { readConfig } from "./settings";

type McpQuickPickItem = vscode.QuickPickItem & {
  readonly entry?: Extract<McpSetupEntry, { readonly kind: "item" }>;
};

/**
 * 3.0 AI level 2, for agents outside VS Code's chat: "Set Up docmap Tools for My Agent". The MCP server ships inside
 * the extension (dist/mcp.js); it is copied to the extension's storage folder, whose path stays the same across
 * updates, and the reader gets the exact line to give their agent (copied to the clipboard — docmap never edits an
 * agent's own config files). The agent then starts the server itself, on this computer, for its own project.
 */
export async function setupAgentTools(context: vscode.ExtensionContext): Promise<void> {
  const server = await installServer(context);
  if (!server) {
    void vscode.window.showErrorMessage("docmap could not copy its MCP server into its storage folder.");
    return;
  }
  const folder =
    (vscode.window.activeTextEditor &&
      vscode.workspace.getWorkspaceFolder(vscode.window.activeTextEditor.document.uri)) ??
    vscode.workspace.workspaceFolders?.[0];
  const projectPath = folder?.uri.fsPath ?? "/path/to/your/project";
  const toolsOn = readConfig().aiTools;
  const items: McpQuickPickItem[] = buildMcpSetupEntries({
    serverPath: server,
    projectPath,
    toolsOn,
    appName: vscode.env.appName,
  }).map((entry) =>
    entry.kind === "separator"
      ? { label: entry.label, kind: vscode.QuickPickItemKind.Separator }
      : {
          label: entry.label,
          description: entry.description,
          detail: entry.detail,
          entry,
        },
  );
  const pick = await vscode.window.showQuickPick(items, {
    title: "Set up docmap's 10 read-only MCP tools (runs locally)",
    placeHolder: "Pick your AI agent — copies the setup command or JSON (docmap never edits agent configs)",
  });
  if (!pick?.entry) return;
  if (pick.entry.toggleCopilot) {
    if (!toolsOn) {
      await vscode.workspace
        .getConfiguration("docmap")
        .update("ai.tools", true, vscode.ConfigurationTarget.Global);
    }
    void vscode.window.showInformationMessage(pick.entry.note);
    return;
  }
  await vscode.env.clipboard.writeText(pick.entry.text);
  void vscode.window.showInformationMessage(pick.entry.note);
}

/** Copies dist/mcp.js to <global storage>/mcp/docmap-mcp.js (refreshed on each call) and returns that path. */
export async function installServer(context: vscode.ExtensionContext): Promise<string | undefined> {
  try {
    const from = path.join(context.extensionPath, "dist", "mcp.js");
    const dir = path.join(context.globalStorageUri.fsPath, "mcp");
    const to = path.join(dir, "docmap-mcp.js");
    await fs.mkdir(dir, { recursive: true });
    await fs.copyFile(from, to);
    return to;
  } catch {
    return undefined;
  }
}
