import { describe, expect, it } from "vitest";
import { buildMcpSetupEntries, type McpSetupEntry } from "./mcp-setup";

const SERVER = "C:\\Users\\dev\\App Data\\docmap\\mcp\\docmap-mcp.js";
const PROJECT = "C:\\Users\\dev\\my-repo";

function itemsOnly(entries: readonly McpSetupEntry[]) {
  return entries.filter((e): e is Extract<McpSetupEntry, { kind: "item" }> => e.kind === "item");
}

function separatorsOnly(entries: readonly McpSetupEntry[]) {
  return entries.filter((e): e is Extract<McpSetupEntry, { kind: "separator" }> => e.kind === "separator");
}

describe("buildMcpSetupEntries", () => {
  it("groups entries into three clear sections and covers all supported agents", () => {
    const entries = buildMcpSetupEntries({
      serverPath: SERVER,
      projectPath: PROJECT,
      toolsOn: false,
    });

    expect(separatorsOnly(entries).map((s) => s.label)).toEqual(["AI agents", "Other MCP", "Agent skill"]);

    expect(itemsOnly(entries).map((i) => i.id)).toEqual([
      "antigravity",
      "codex",
      "copilot",
      "claude-code",
      "cursor",
      "windsurf",
      "gemini-cli",
      "claude-desktop",
      "generic-mcp",
      "raw-command",
      "agent-skill",
    ]);
  });

  it("bubbles the current editor's agent to the top and marks it", () => {
    const inCursor = itemsOnly(
      buildMcpSetupEntries({ serverPath: SERVER, projectPath: PROJECT, toolsOn: false, appName: "Cursor" }),
    );
    expect(inCursor[0]?.id).toBe("cursor");
    expect(inCursor[0]?.description).toContain("this editor");

    const inVsCode = itemsOnly(
      buildMcpSetupEntries({
        serverPath: SERVER,
        projectPath: PROJECT,
        toolsOn: false,
        appName: "Visual Studio Code",
      }),
    );
    expect(inVsCode[0]?.id).toBe("copilot");
    expect(inVsCode[0]?.description).toContain("this editor");

    const inWindsurf = itemsOnly(
      buildMcpSetupEntries({ serverPath: SERVER, projectPath: PROJECT, toolsOn: false, appName: "Windsurf" }),
    );
    expect(inWindsurf[0]?.id).toBe("windsurf");
    expect(inWindsurf[0]?.description).toContain("this editor");

    const inAntigravity = itemsOnly(
      buildMcpSetupEntries({
        serverPath: SERVER,
        projectPath: PROJECT,
        toolsOn: false,
        appName: "Antigravity",
      }),
    );
    expect(inAntigravity[0]?.id).toBe("antigravity");
    expect(inAntigravity[0]?.description).toContain("this editor");
  });

  it("produces valid JSON configs and properly quoted CLI commands", () => {
    const items = new Map(
      itemsOnly(buildMcpSetupEntries({ serverPath: SERVER, projectPath: PROJECT, toolsOn: false })).map(
        (i) => [i.id, i],
      ),
    );

    for (const id of ["antigravity", "cursor", "windsurf", "claude-desktop", "generic-mcp"]) {
      const text = items.get(id)?.text ?? "";
      const parsed = JSON.parse(text) as {
        mcpServers: { docmap: { command: string; args: string[] } };
      };
      expect(parsed.mcpServers.docmap.command).toBe(id === "claude-desktop" ? "npx" : "node");
      expect(parsed.mcpServers.docmap.args.length).toBeGreaterThanOrEqual(2);
    }

    expect(items.get("cursor")?.text).toContain("$" + "{workspaceFolder}");
    expect(items.get("codex")?.text).toBe(`codex mcp add docmap -- node ${JSON.stringify(SERVER)}`);
    expect(items.get("claude-code")?.text).toBe(
      `claude mcp add docmap --scope user -- node ${JSON.stringify(SERVER)}`,
    );
    expect(items.get("gemini-cli")?.text).toBe(`gemini mcp add docmap node ${JSON.stringify(SERVER)}`);
    expect(items.get("raw-command")?.text).toBe(`node ${JSON.stringify(SERVER)}`);
    expect(items.get("agent-skill")?.text).toBe("npx -y docmap-mcp --print-skill");
  });

  it("reflects toolsOn state for GitHub Copilot", () => {
    const on = itemsOnly(
      buildMcpSetupEntries({ serverPath: SERVER, projectPath: PROJECT, toolsOn: true }),
    ).find((i) => i.id === "copilot");
    expect(on?.label).toContain("ON");
    expect(on?.toggleCopilot).toBe(true);
  });
});
