import { readFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { startStdio, VERSION } from "./server";

const args = process.argv.slice(2);

function readSkill(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const skillPath = path.resolve(here, "..", "SKILL.md");
  return readFileSync(skillPath, "utf8");
}

function printHelp(): void {
  process.stdout.write(
    [
      `docmap-mcp ${VERSION} — local stdio MCP server for Markdown docs`,
      "",
      "Usage:",
      "  npx -y docmap-mcp [folder]      Start stdio MCP server (default: current directory)",
      "  npx -y docmap-mcp --print-skill Print SKILL.md to stdout",
      "  npx -y docmap-mcp --version     Show version",
      "  npx -y docmap-mcp --help        Show this help",
      "",
      "Tools: docmap_plans, docmap_open_questions, docmap_decisions, docmap_search, docmap_outline, docmap_section, docmap_check_doc, docmap_docs_for_code, docmap_conflicts, docmap_reading_order",
      "Zero runtime dependencies · Zero network · Zero telemetry · 100% read-only & sandboxed",
      "",
    ].join("\n"),
  );
}

if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

if (args.includes("--version") || args.includes("-v")) {
  process.stdout.write(`docmap-mcp ${VERSION}\n`);
  process.exit(0);
}

if (args.includes("--print-skill")) {
  process.stdout.write(readSkill());
  process.exit(0);
}

if (process.stdin.isTTY) {
  process.stderr.write(
    [
      `docmap-mcp ${VERSION} is a local stdio MCP server (waiting for JSON-RPC from an MCP client).`,
      "Configure it in Claude Desktop, Claude Code, Cursor, Windsurf, or Antigravity, or run:",
      "  npx -y docmap-mcp --help",
      "  npx -y docmap-mcp --print-skill",
      "",
    ].join("\n"),
  );
  process.exit(0);
}

startStdio();
