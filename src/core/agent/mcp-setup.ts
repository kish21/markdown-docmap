/**
 * Pure item definitions for the "Set Up docmap Tools for My Agent (MCP)" QuickPick.
 * Kept in `src/core/` (zero `vscode` imports, ADR-0001) so every agent snippet, quoting rule,
 * and section ordering is unit-tested directly.
 */

export type McpSetupEntry =
  | {
      readonly kind: "separator";
      readonly label: string;
    }
  | {
      readonly kind: "item";
      readonly id: string;
      readonly label: string;
      readonly description: string;
      readonly detail: string;
      readonly text: string;
      readonly note: string;
      readonly toggleCopilot?: boolean;
    };

export interface McpSetupOptions {
  /** Absolute path to the installed local MCP server script (`docmap-mcp.js`). */
  readonly serverPath: string;
  /** Workspace folder path (or fallback placeholder when no folder is open). */
  readonly projectPath: string;
  /** Whether `docmap.ai.tools` is currently enabled for VS Code Copilot. */
  readonly toolsOn: boolean;
  /** `vscode.env.appName` — used to bubble the current editor's agent to the top. */
  readonly appName?: string;
}

type AgentItem = Extract<McpSetupEntry, { readonly kind: "item" }>;

function mcpJson(command: string, args: readonly string[]): string {
  return JSON.stringify({ mcpServers: { docmap: { command, args } } }, null, 2);
}

function detectCurrentAgentId(appName: string | undefined): string | undefined {
  if (!appName) return undefined;
  const lower = appName.toLowerCase();
  if (lower.includes("antigravity")) return "antigravity";
  if (lower.includes("cursor")) return "cursor";
  if (lower.includes("windsurf")) return "windsurf";
  if (/^visual studio code\b/.test(lower) || appName === "Code - OSS Dev") return "copilot";
  return undefined;
}

/** Builds the grouped, ordered QuickPick entries for `setupAgentTools`. */
export function buildMcpSetupEntries(opts: McpSetupOptions): readonly McpSetupEntry[] {
  const quotedServer = JSON.stringify(opts.serverPath);
  const currentId = detectCurrentAgentId(opts.appName);

  const agents: AgentItem[] = [
    {
      kind: "item",
      id: "antigravity",
      label: "$(plug) Antigravity",
      description: "mcp_config.json · copies JSON",
      detail: "Paste into Antigravity's mcp_config.json (MCP Servers → Manage → View raw config)",
      text: mcpJson("node", [opts.serverPath, opts.projectPath]),
      note: "JSON copied — add the docmap entry to Antigravity's mcp_config.json.",
    },
    {
      kind: "item",
      id: "codex",
      label: "$(terminal) OpenAI Codex",
      description: "codex mcp add · copies command",
      detail: "Run once in a terminal — registers docmap's 10 tools in Codex (~/.codex/config.toml)",
      text: `codex mcp add docmap -- node ${quotedServer}`,
      note: "Command copied — run it once in a terminal to add docmap's 10 tools to OpenAI Codex.",
    },
    {
      kind: "item",
      id: "copilot",
      label: opts.toolsOn ? "$(check) GitHub Copilot (VS Code) — ON" : "$(plug) GitHub Copilot (VS Code)",
      description: opts.toolsOn
        ? "docmap.ai.tools is already enabled"
        : "enables #docmap… tools · no MCP needed",
      detail: "Turns on all 10 #docmap… tools directly in VS Code Copilot agent mode",
      toggleCopilot: true,
      text: "",
      note: "Enabled docmap.ai.tools — Copilot agent mode now has docmap's 10 #docmap… tools.",
    },
    {
      kind: "item",
      id: "claude-code",
      label: "$(terminal) Claude Code",
      description: "claude mcp add · copies command",
      detail: "Run once in a terminal — adds docmap's 10 tools to Claude Code in every project",
      text: `claude mcp add docmap --scope user -- node ${quotedServer}`,
      note: "Command copied — run it once in a terminal. Claude Code then has docmap's 10 tools in every project.",
    },
    {
      kind: "item",
      id: "cursor",
      label: "$(plug) Cursor",
      description: ".cursor/mcp.json · copies JSON",
      detail: "Paste into .cursor/mcp.json or Cursor Settings → MCP",
      text: mcpJson("node", [opts.serverPath, "${workspaceFolder}"]),
      note: "JSON copied — add the docmap entry to .cursor/mcp.json (or Cursor Settings → MCP).",
    },
    {
      kind: "item",
      id: "windsurf",
      label: "$(plug) Windsurf",
      description: "mcp_config.json · copies JSON",
      detail: "Paste into ~/.codeium/windsurf/mcp_config.json (Cascade → MCP Servers)",
      text: mcpJson("node", [opts.serverPath, opts.projectPath]),
      note: "JSON copied — add the docmap entry to Windsurf's mcp_config.json.",
    },
    {
      kind: "item",
      id: "gemini-cli",
      label: "$(terminal) Gemini CLI",
      description: "gemini mcp add · copies command",
      detail: "Run once in a terminal — adds docmap's 10 tools to Gemini CLI (.gemini/settings.json)",
      text: `gemini mcp add docmap node ${quotedServer}`,
      note: "Command copied — run it once in a terminal to add docmap's 10 tools to Gemini CLI.",
    },
  ];

  // Bubble the current editor's agent to the top and mark it so the user spots it immediately.
  if (currentId) {
    const idx = agents.findIndex((a) => a.id === currentId);
    if (idx >= 0) {
      const [match] = agents.splice(idx, 1);
      if (match) {
        agents.unshift({
          ...match,
          description: `${match.description} · this editor`,
        });
      }
    }
  }

  const otherClients: AgentItem[] = [
    {
      kind: "item",
      id: "claude-desktop",
      label: "$(package) Claude Desktop / standalone npx",
      description: "claude_desktop_config.json · copies JSON",
      detail: "Uses npx -y docmap-mcp — works even without VS Code installed",
      text: mcpJson("npx", ["-y", "docmap-mcp", opts.projectPath]),
      note: "JSON copied — add to claude_desktop_config.json or any standalone MCP config.",
    },
    {
      kind: "item",
      id: "generic-mcp",
      label: "$(json) Other MCP client (mcp.json)",
      description: "mcpServers JSON · copies JSON",
      detail: "Standard mcpServers entry for any MCP-compatible client using docmap's local server",
      text: mcpJson("node", [opts.serverPath, opts.projectPath]),
      note: "JSON copied — add the docmap entry to your MCP client's config file.",
    },
    {
      kind: "item",
      id: "raw-command",
      label: "$(code) Raw server command",
      description: "node <server> [project folder] · copies command",
      detail: "Bare stdio server command for custom setups or scripts",
      text: `node ${quotedServer}`,
      note: "Command copied. The server reads the Markdown under the folder it is started in (or the one given).",
    },
  ];

  const skillItems: AgentItem[] = [
    {
      kind: "item",
      id: "agent-skill",
      label: "$(book) Print Agent Skill (SKILL.md)",
      description: "npx -y docmap-mcp --print-skill · copies command",
      detail:
        "Teaches agents when to call docmap's 10 tools — save to .agents/skills/docmap/SKILL.md or .claude/skills/docmap/SKILL.md",
      text: "npx -y docmap-mcp --print-skill",
      note: "Command copied — prints SKILL.md to stdout so you can save it to .agents/skills/docmap/SKILL.md or .claude/skills/docmap/SKILL.md.",
    },
  ];

  return [
    { kind: "separator", label: "AI agents" },
    ...agents,
    { kind: "separator", label: "Other MCP" },
    ...otherClients,
    { kind: "separator", label: "Agent skill" },
    ...skillItems,
  ];
}
