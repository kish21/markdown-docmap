import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INTERNAL_TIMINGS } from "../core/config/config";

const mocks = vi.hoisted(() => {
  const reports: { title: string; body: string }[] = [];
  const writeReport = vi.fn(async (title: string, body: string) => {
    reports.push({ title, body });
    return { uri: { toString: () => "file:///report.md" } } as unknown as import("vscode").TextDocument;
  });
  const selectChatModels = vi.fn();
  const showWarningMessage = vi.fn();
  const showInformationMessage = vi.fn();
  let triggerUserCancel: (() => void) | undefined;
  const withProgress = vi.fn(
    async (
      _opts: unknown,
      task: (
        progress: { report: () => void },
        token: { isCancellationRequested: boolean; onCancellationRequested: (fn: () => void) => void },
      ) => Promise<unknown>,
    ) => {
      const listeners: (() => void)[] = [];
      const token = {
        isCancellationRequested: false,
        onCancellationRequested: (fn: () => void) => {
          listeners.push(fn);
        },
      };
      triggerUserCancel = () => {
        token.isCancellationRequested = true;
        for (const fn of listeners) fn();
      };
      return task({ report: () => {} }, token);
    },
  );
  const cancelSpies: { cancelled: boolean }[] = [];
  class MockCancellationTokenSource {
    private readonly listeners: (() => void)[] = [];
    readonly record = { cancelled: false };
    readonly token = {
      isCancellationRequested: false,
      onCancellationRequested: (fn: () => void) => {
        this.listeners.push(fn);
        return { dispose: () => {} };
      },
    };
    constructor() {
      cancelSpies.push(this.record);
    }
    cancel() {
      this.record.cancelled = true;
      this.token.isCancellationRequested = true;
      for (const fn of this.listeners) fn();
    }
    dispose() {}
  }
  return {
    reports,
    writeReport,
    selectChatModels,
    showWarningMessage,
    showInformationMessage,
    withProgress,
    getTriggerUserCancel: () => triggerUserCancel,
    cancelSpies,
    MockCancellationTokenSource,
  };
});

vi.mock("./reports", () => ({
  writeReport: mocks.writeReport,
}));

vi.mock("./log", () => ({
  log: () => ({ info: () => {}, warn: () => {} }),
}));

vi.mock("./settings", () => ({
  readConfig: () => ({
    aiAnswer: true,
    aiModel: "",
  }),
}));

vi.mock("vscode", () => ({
  CancellationTokenSource: mocks.MockCancellationTokenSource,
  ProgressLocation: { Notification: 15 },
  LanguageModelChatMessage: {
    User: (text: string) => ({ text }),
  },
  LanguageModelError: class LanguageModelError extends Error {
    code = "unknown";
  },
  lm: {
    selectChatModels: mocks.selectChatModels,
  },
  window: {
    withProgress: mocks.withProgress,
    showWarningMessage: mocks.showWarningMessage,
    showInformationMessage: mocks.showInformationMessage,
  },
  workspace: {
    workspaceFolders: [],
    textDocuments: [],
  },
}));

import { answerHere, initAi } from "./ai";

describe("answerHere (AI level 1 stop and time-limit behaviour)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.reports.length = 0;
    mocks.cancelSpies.length = 0;
    mocks.writeReport.mockClear();
    mocks.selectChatModels.mockReset();
    mocks.withProgress.mockClear();
    const state = {
      get: (key: string) => (key === "docmap.ai.consent" ? true : undefined),
      update: vi.fn(async () => {}),
    } as unknown as import("vscode").Memento;
    initAi(state, () => {});
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("1. model never sends anything: times out on its own and says it timed out", async () => {
    mocks.selectChatModels.mockResolvedValue([
      {
        name: "Silent Model",
        sendRequest: vi.fn(async () => ({
          text: {
            [Symbol.asyncIterator]() {
              return {
                next: () => new Promise<IteratorResult<string>>(() => {}),
              };
            },
          },
        })),
      },
    ]);

    let settled = false;
    const promise = answerHere("summary", "Summarise this.", {}).then((ok) => {
      settled = true;
      return ok;
    });

    await vi.advanceTimersByTimeAsync(INTERNAL_TIMINGS.aiStallTimeoutMs + 10);

    expect(settled).toBe(true);
    expect(await promise).toBe(true);
    expect(mocks.cancelSpies.some((c) => c.cancelled)).toBe(true);
    const lastReport = mocks.reports.at(-1)?.body ?? "";
    expect(lastReport).not.toContain("_…writing_");
    expect(lastReport).toMatch(/timed out/i);
  });

  it("2. model sends some text then goes silent: times out and keeps the partial text", async () => {
    mocks.selectChatModels.mockResolvedValue([
      {
        name: "Stalling Model",
        sendRequest: vi.fn(async () => ({
          text: {
            [Symbol.asyncIterator]() {
              let sent = false;
              return {
                next: () => {
                  if (!sent) {
                    sent = true;
                    return Promise.resolve({ value: "First paragraph received.", done: false });
                  }
                  return new Promise<IteratorResult<string>>(() => {});
                },
              };
            },
          },
        })),
      },
    ]);

    let settled = false;
    const promise = answerHere("summary", "Summarise this.", {}).then((ok) => {
      settled = true;
      return ok;
    });

    // Advance past the stall timeout after the first chunk
    await vi.advanceTimersByTimeAsync(INTERNAL_TIMINGS.aiStallTimeoutMs + 10);

    expect(settled).toBe(true);
    expect(await promise).toBe(true);
    expect(mocks.cancelSpies.some((c) => c.cancelled)).toBe(true);
    const lastReport = mocks.reports.at(-1)?.body ?? "";
    expect(lastReport).toContain("First paragraph received.");
    expect(lastReport).not.toContain("_…writing_");
    expect(lastReport).toMatch(/timed out/i);
  });

  it("3. model keeps trickling text past the total time limit: stops and says it timed out", async () => {
    const trickleMs = Math.floor(INTERNAL_TIMINGS.aiStallTimeoutMs / 3);
    mocks.selectChatModels.mockResolvedValue([
      {
        name: "Endless Model",
        sendRequest: vi.fn(async () => ({
          text: {
            [Symbol.asyncIterator]() {
              let count = 0;
              return {
                next: () =>
                  new Promise<IteratorResult<string>>((resolve) => {
                    setTimeout(() => {
                      count += 1;
                      resolve({ value: `chunk-${count} `, done: false });
                    }, trickleMs);
                  }),
              };
            },
          },
        })),
      },
    ]);

    let settled = false;
    const promise = answerHere("summary", "Summarise this.", {}).then((ok) => {
      settled = true;
      return ok;
    });

    // Advance in steps smaller than the stall timeout so only the total timeout can fire
    for (let elapsed = 0; elapsed <= INTERNAL_TIMINGS.aiTotalTimeoutMs + trickleMs; elapsed += trickleMs) {
      await vi.advanceTimersByTimeAsync(trickleMs);
      if (settled) break;
    }

    expect(settled).toBe(true);
    expect(await promise).toBe(true);
    expect(mocks.cancelSpies.some((c) => c.cancelled)).toBe(true);
    const lastReport = mocks.reports.at(-1)?.body ?? "";
    expect(lastReport).toContain("chunk-1 ");
    expect(lastReport).not.toContain("_…writing_");
    expect(lastReport).toMatch(/timed out/i);
  });

  it("4. user presses Stop: ends immediately, keeps partial text, and says it was stopped", async () => {
    mocks.selectChatModels.mockResolvedValue([
      {
        name: "Slow Model",
        sendRequest: vi.fn(async () => ({
          text: {
            [Symbol.asyncIterator]() {
              let sent = false;
              return {
                next: () => {
                  if (!sent) {
                    sent = true;
                    return Promise.resolve({ value: "Partial answer.", done: false });
                  }
                  return new Promise<IteratorResult<string>>(() => {});
                },
              };
            },
          },
        })),
      },
    ]);

    let settled = false;
    const promise = answerHere("summary", "Summarise this.", {}).then((ok) => {
      settled = true;
      return ok;
    });

    await vi.advanceTimersByTimeAsync(500);
    mocks.getTriggerUserCancel()?.();
    await vi.advanceTimersByTimeAsync(10);

    expect(settled).toBe(true);
    expect(await promise).toBe(true);
    expect(mocks.cancelSpies.some((c) => c.cancelled)).toBe(true);
    const lastReport = mocks.reports.at(-1)?.body ?? "";
    expect(lastReport).toContain("Partial answer.");
    expect(lastReport).not.toContain("_…writing_");
    expect(lastReport).toMatch(/stopped/i);
    expect(lastReport).not.toMatch(/timed out/i);
  });

  it("5. normal answer that finishes on its own: shows full text with no timeout or stop message", async () => {
    mocks.selectChatModels.mockResolvedValue([
      {
        name: "Healthy Model",
        sendRequest: vi.fn(async () => ({
          text: {
            [Symbol.asyncIterator]() {
              const parts = ["Hello ", "from ", "your model."];
              let i = 0;
              return {
                next: async () =>
                  i < parts.length
                    ? { value: parts[i++] as string, done: false }
                    : { value: undefined, done: true },
              };
            },
          },
        })),
      },
    ]);

    const ok = await answerHere("summary", "Summarise this.", {});

    expect(ok).toBe(true);
    expect(mocks.cancelSpies.every((c) => !c.cancelled)).toBe(true);
    const lastReport = mocks.reports.at(-1)?.body ?? "";
    expect(lastReport).toContain("Hello from your model.");
    expect(lastReport).not.toContain("_…writing_");
    expect(lastReport).not.toMatch(/timed out/i);
    expect(lastReport).not.toMatch(/stopped/i);
  });
});
