/**
 * 3.0 AI level 2, for any agent: docmap's tools as a local MCP server (stdio, JSON-RPC 2.0, one message per line).
 * Claude Code, Cursor and other agents start it themselves (`node docmap-mcp.js [folder]`); it reads the Markdown
 * files under that folder (default: the current directory) and answers with the same pure tools as Copilot's. It
 * never writes, never opens a network connection, and reads nothing outside the folder. No `vscode` here.
 */

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import * as path from "node:path";
import {
  checkDocTool,
  conflictsTool,
  decisionsTool,
  docsForCodeTool,
  normalizeRelativeWorkspacePath,
  outlineTool,
  plansTool,
  questionsTool,
  readingOrderTool,
  searchTool,
  sectionTool,
  TOOLS,
  type ToolDoc,
  type ToolName,
} from "../core/agent/tools";
import { DEFAULT_CONFIG, INTERNAL_LIMITS, INTERNAL_TIMINGS } from "../core/config/config";
import { createMarkdownItEngine } from "../core/markdown/markdown-it-engine";

const root = path.resolve(process.argv[2] ?? process.cwd());
const engine = createMarkdownItEngine();
const SKIP = new Set(["node_modules", ".git", ".venv", "venv", "dist", "out", "build", "target", "vendor"]);
const INCLUDE_DOT_DIRS = new Set([".github"]);
const SAFE_ENV_FILE = /^\.env\.(?:example|sample|template)$/i;
declare const __DOCMAP_VERSION__: string | undefined;
export const VERSION: string = typeof __DOCMAP_VERSION__ === "string" ? __DOCMAP_VERSION__ : "3.4.4";

function isSecretEnvPath(filePath: string): boolean {
  const base = path.basename(filePath);
  return /^\.env(?:\.|$)/i.test(base) && !SAFE_ENV_FILE.test(base);
}

function realRootOf(dir: string): string {
  try {
    return realpathSync(dir);
  } catch {
    return path.resolve(dir);
  }
}

function isWithinRoot(rootReal: string, targetPath: string): boolean {
  const rel = path.relative(rootReal, targetPath);
  return !rel.startsWith("..") && !path.isAbsolute(rel);
}

export interface ScanResult {
  readonly docs: ToolDoc[];
  /** Number of Markdown files skipped because the file count or total byte budget was reached. */
  readonly skipped: number;
}

/** Markdown files under the root (dependency, dot, and build folders skipped), capped by file count and total bytes. */
export function scanDocs(
  dir = root,
  maxFiles: number = INTERNAL_LIMITS.folderMapFiles,
  maxBytes: number = INTERNAL_LIMITS.inboxTotalScanBytes,
): ScanResult {
  const out: ToolDoc[] = [];
  const rootReal = realRootOf(dir);
  let totalBytes = 0;
  let skipped = 0;
  const walk = (d: string) => {
    let entries: import("node:fs").Dirent[];
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const abs = path.join(d, e.name);
      if (e.isDirectory()) {
        if (SKIP.has(e.name)) continue;
        if (e.name.startsWith(".") && !INCLUDE_DOT_DIRS.has(e.name)) continue;
        walk(abs);
      } else if (e.isFile() && /\.(md|markdown|mdc)$/i.test(e.name)) {
        if (out.length >= maxFiles || totalBytes >= maxBytes) {
          skipped++;
          continue;
        }
        const doc = readDoc(path.relative(dir, abs), dir, rootReal);
        if (doc) {
          const bytes = Buffer.byteLength(doc.text, "utf8");
          if (totalBytes + bytes > maxBytes) {
            skipped++;
            continue;
          }
          totalBytes += bytes;
          out.push(doc);
        }
      }
    }
  };
  walk(dir);
  return { docs: out, skipped };
}

/** Markdown files under the root (dependency, dot, and build folders skipped), capped by file count and total bytes. */
export function listDocs(dir = root): ToolDoc[] {
  return scanDocs(dir).docs;
}

function withScanNotice(text: string, scan: ScanResult): string {
  if (scan.skipped <= 0) return text;
  const note = `\n\n_Note: workspace scan capped at ${scan.docs.length} docs (${scan.skipped} more Markdown file${scan.skipped === 1 ? "" : "s"} skipped by scan limit)._`;
  const maxChars = INTERNAL_LIMITS.aiToolMaxChars;
  if (text.length + note.length <= maxChars) return `${text.trimEnd()}${note}`;
  const budget = Math.max(0, maxChars - note.length);
  let cut = text.slice(0, budget);
  const lastNl = cut.lastIndexOf("\n");
  if (lastNl > budget * 0.5) cut = cut.slice(0, lastNl);
  return `${cut.trimEnd()}${note}`;
}

/** One Markdown file under the root, by relative path — undefined outside it, symlink escape, secret .env, too big, or not Markdown. */
export function readDoc(file: string, dir = root, cachedRootReal?: string): ToolDoc | undefined {
  const abs = path.resolve(dir, file);
  const rel = path.relative(dir, abs);
  if (rel.startsWith("..") || path.isAbsolute(rel) || !/\.(md|markdown|mdc)$/i.test(rel)) return undefined;
  try {
    const rootReal = cachedRootReal ?? realRootOf(dir);
    const absReal = realpathSync(abs);
    if (!isWithinRoot(rootReal, absReal) || isSecretEnvPath(absReal)) return undefined;
    const stat = statSync(absReal);
    if (!stat.isFile() || stat.size > DEFAULT_CONFIG.largeFileBytes) return undefined;
    return {
      file: rel.split(path.sep).join("/"),
      text: readFileSync(absReal, "utf8"),
      modified: stat.mtimeMs,
    };
  } catch {
    return undefined;
  }
}

export function callTool(
  name: string,
  args: { file?: unknown; query?: unknown; heading?: unknown },
  dir = root,
  getScan?: () => ScanResult,
): { text: string; isError: boolean } {
  const now = Date.now();
  const tool = TOOLS.find((t) => t.name === name)?.name as ToolName | undefined;
  if (!tool) return { text: `Unknown tool: ${name}`, isError: true };
  const loadScan = () => (getScan ? getScan() : scanDocs(dir));
  if (tool === "docmap_plans") {
    const scan = loadScan();
    return {
      text: withScanNotice(
        plansTool(scan.docs, now, DEFAULT_CONFIG.staleDays, INTERNAL_LIMITS.aiToolItems),
        scan,
      ),
      isError: false,
    };
  }
  if (tool === "docmap_open_questions") {
    const scan = loadScan();
    return { text: withScanNotice(questionsTool(scan.docs, now), scan), isError: false };
  }
  if (tool === "docmap_decisions") {
    const scan = loadScan();
    return { text: withScanNotice(decisionsTool(scan.docs), scan), isError: false };
  }
  if (tool === "docmap_conflicts") {
    const scan = loadScan();
    return { text: withScanNotice(conflictsTool(scan.docs), scan), isError: false };
  }
  if (tool === "docmap_reading_order") {
    const scan = loadScan();
    return {
      text: withScanNotice(readingOrderTool(scan.docs, now, DEFAULT_CONFIG.staleDays), scan),
      isError: false,
    };
  }
  if (tool === "docmap_search") {
    const query = typeof args.query === "string" ? args.query : "";
    if (query.trim().length < 2) {
      return { text: "Search query must be at least 2 characters.", isError: true };
    }
    const scan = loadScan();
    return { text: withScanNotice(searchTool(scan.docs, query), scan), isError: false };
  }
  if (tool === "docmap_docs_for_code") {
    const rawFile = typeof args.file === "string" ? args.file : "";
    const normalized = normalizeRelativeWorkspacePath(rawFile);
    if (!normalized) {
      return { text: `Invalid path "${rawFile}": pass a relative path inside the workspace.`, isError: true };
    }
    const abs = path.resolve(dir, normalized);
    const lexicalRoot = path.resolve(dir);
    const rootReal = realRootOf(dir);
    if (!isWithinRoot(lexicalRoot, abs) || isSecretEnvPath(abs)) {
      return { text: `Path "${rawFile}" is outside the workspace or refused.`, isError: true };
    }
    if (existsSync(abs)) {
      try {
        const real = realpathSync(abs);
        if (!isWithinRoot(rootReal, real) || isSecretEnvPath(real)) {
          return { text: `Path "${rawFile}" is outside the workspace or refused.`, isError: true };
        }
      } catch {
        return { text: `Path "${rawFile}" is outside the workspace or refused.`, isError: true };
      }
    }
    const scan = loadScan();
    return { text: withScanNotice(docsForCodeTool(scan.docs, normalized), scan), isError: false };
  }
  const file = typeof args.file === "string" ? args.file : "";
  const doc = readDoc(file, dir);
  if (!doc) return { text: `No Markdown file "${file}" under ${dir}.`, isError: true };
  if (tool === "docmap_outline") return { text: outlineTool(doc, engine), isError: false };
  if (tool === "docmap_section") {
    const heading = typeof args.heading === "string" ? args.heading : "";
    if (!heading.trim()) return { text: "Heading must not be empty.", isError: true };
    return { text: sectionTool(doc, heading, engine), isError: false };
  }
  const docDir = path.dirname(path.resolve(dir, doc.file));
  const lexicalRoot = path.resolve(dir);
  const rootReal = realRootOf(dir);
  const existsInRoot = (candidate: string): boolean => {
    if (!isWithinRoot(lexicalRoot, candidate) || isSecretEnvPath(candidate) || !existsSync(candidate))
      return false;
    try {
      const real = realpathSync(candidate);
      if (isSecretEnvPath(real)) return false;
      return isWithinRoot(rootReal, real);
    } catch {
      return false;
    }
  };
  return {
    text: checkDocTool(doc, (p) => [path.resolve(dir, p), path.resolve(docDir, p)].some(existsInRoot)),
    isError: false,
  };
}

type Message = {
  jsonrpc?: string;
  id?: number | string | null;
  method?: string;
  params?: Record<string, unknown>;
};

/** Answers one JSON-RPC message (undefined for a notification). */
export function handle(msg: unknown, dir = root, getScan?: () => ScanResult): object | undefined {
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
    return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } };
  }
  const m = msg as Message;
  const reply = (result: object) => ({ jsonrpc: "2.0", id: m.id ?? null, result });
  const fail = (code: number, message: string) => ({
    jsonrpc: "2.0",
    id: m.id ?? null,
    error: { code, message },
  });
  if (m.id === undefined) return undefined; // notifications (initialized, cancelled) need no answer
  switch (m.method) {
    case "initialize":
      return reply({
        protocolVersion:
          typeof m.params?.protocolVersion === "string" ? m.params.protocolVersion : "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "docmap", version: VERSION },
        instructions:
          "docmap reads this project's Markdown docs: plans, open questions, decisions, full-text search, outlines, single-section extraction, cross-doc conflicts, reading order, docs mentioning a code file, and paths a doc names that no longer exist.",
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({
        tools: TOOLS.map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
        })),
      });
    case "tools/call": {
      const name = typeof m.params?.name === "string" ? m.params.name : "";
      const args = (m.params?.arguments ?? {}) as { file?: unknown; query?: unknown; heading?: unknown };
      const { text, isError } = callTool(name, args, dir, getScan);
      return reply({ content: [{ type: "text", text }], isError });
    }
    default:
      return fail(-32601, `Method not found: ${m.method ?? ""}`);
  }
}

/** Starts the stdio JSON-RPC 2.0 loop (one message per line, bounded per-line buffer). */
export function startStdio(dir = root): void {
  const maxBytes = INTERNAL_LIMITS.mcpMaxLineBytes;
  let chunks: Buffer[] = [];
  let bufferedBytes = 0;
  let oversized = false;
  let scanCache: { result: ScanResult; at: number } | undefined;
  const getScan = (): ScanResult => {
    const now = Date.now();
    if (scanCache && now - scanCache.at < INTERNAL_TIMINGS.mcpScanCacheMs) return scanCache.result;
    const result = scanDocs(dir);
    scanCache = { result, at: now };
    return result;
  };

  const processLine = (raw: Buffer) => {
    const line = raw.toString("utf8").replace(/\r$/, "");
    if (!line.trim()) return;
    let msg: Message;
    try {
      msg = JSON.parse(line) as Message;
    } catch {
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })}\n`,
      );
      return;
    }
    const out = handle(msg, dir, getScan);
    if (out) process.stdout.write(`${JSON.stringify(out)}\n`);
  };

  const emitTooLarge = () => {
    process.stdout.write(
      `${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request too large" } })}\n`,
    );
  };

  process.stdin.on("data", (chunk: Buffer | string) => {
    const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
    let start = 0;
    while (start < buf.length) {
      const nl = buf.indexOf(0x0a, start);
      const end = nl === -1 ? buf.length : nl;
      const slice = buf.subarray(start, end);
      if (!oversized) {
        if (bufferedBytes + slice.length > maxBytes) {
          oversized = true;
          chunks = [];
          bufferedBytes = 0;
        } else if (slice.length > 0) {
          chunks.push(Buffer.from(slice));
          bufferedBytes += slice.length;
        }
      }
      if (nl !== -1) {
        if (oversized) {
          emitTooLarge();
          oversized = false;
        } else if (bufferedBytes > 0) {
          processLine(Buffer.concat(chunks, bufferedBytes));
          chunks = [];
          bufferedBytes = 0;
        }
        start = nl + 1;
      } else {
        break;
      }
    }
  });

  process.stdin.on("end", () => {
    if (oversized) {
      emitTooLarge();
      oversized = false;
    } else if (bufferedBytes > 0) {
      processLine(Buffer.concat(chunks, bufferedBytes));
      chunks = [];
      bufferedBytes = 0;
    }
  });
}

if (typeof require !== "undefined" && typeof module !== "undefined" && require.main === module) {
  startStdio();
}
