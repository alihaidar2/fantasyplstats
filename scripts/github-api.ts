// A minimal GitHub REST client for the calls the freshness and data-job
// checks need (issues, open pull requests, and workflows' runs and dispatch). Uses GITHUB_API_URL
// when Actions sets it.

import type { AlertAction, IssueSummary } from "./freshness-alert";

const TIMEOUT_MS = 15_000;

export interface WorkflowRun {
  id: number;
  /** "schedule", "workflow_dispatch", "push" ... */
  event: string;
  /** "queued", "in_progress", "completed" ... */
  status: string;
  conclusion: string | null;
  created_at: string;
  updated_at: string;
  html_url: string;
}

export function githubApi(repo: string, token: string) {
  const api = (process.env.GITHUB_API_URL || "https://api.github.com").replace(/\/+$/, "");
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${api}/repos/${repo}${path}`, {
      method,
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${token}`,
        "x-github-api-version": "2022-11-28",
        "user-agent": "fantasyplstats-freshness-check",
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`GitHub ${method} ${path}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  return {
    async listOpen(): Promise<IssueSummary[]> {
      const all: IssueSummary[] = [];
      for (let page = 1; page <= 10; page++) {
        const batch = await call<IssueSummary[]>("GET", `/issues?state=open&per_page=100&page=${page}`);
        all.push(...batch);
        if (batch.length < 100) break;
      }
      return all;
    },
    open: (title: string, body: string) => call<{ html_url: string }>("POST", "/issues", { title, body }),
    comment: (issue: number, body: string) =>
      call<{ html_url: string }>("POST", `/issues/${issue}/comments`, { body }),
    edit: (issue: number, body: string) => call<{ html_url: string }>("PATCH", `/issues/${issue}`, { body }),
    close: (issue: number) =>
      call<{ html_url: string }>("PATCH", `/issues/${issue}`, { state: "closed", state_reason: "completed" }),
    /**
     * ISO time of the first run of a workflow requested by dispatch since
     * `since`, or null. The first and not the newest, because the clock may
     * keep requesting deploys that keep failing (docs/clock.md).
     */
    async firstDispatchSince(workflowFile: string, since: Date): Promise<string | null> {
      const { workflow_runs } = await call<{ workflow_runs: { created_at: string }[] }>(
        "GET",
        `/actions/workflows/${workflowFile}/runs?event=workflow_dispatch&per_page=30`,
      );
      const times = workflow_runs.map((r) => Date.parse(r.created_at)).filter((t) => t >= since.getTime());
      return times.length ? new Date(Math.min(...times)).toISOString() : null;
    },
    /** How many runs of a workflow were requested by dispatch on a branch since `since`, by anyone. */
    async countDispatches(workflowFile: string, branch: string, since: Date): Promise<number> {
      const created = encodeURIComponent(`>=${since.toISOString().slice(0, 19)}Z`);
      const { total_count } = await call<{ total_count: number }>(
        "GET",
        `/actions/workflows/${workflowFile}/runs?event=workflow_dispatch&branch=${encodeURIComponent(branch)}&created=${created}&per_page=1`,
      );
      return total_count;
    },
    /** A workflow's newest runs on a branch, newest first. */
    async runs(workflowFile: string, branch: string): Promise<WorkflowRun[]> {
      const { workflow_runs } = await call<{ workflow_runs: WorkflowRun[] }>(
        "GET",
        `/actions/workflows/${workflowFile}/runs?branch=${encodeURIComponent(branch)}&per_page=30`,
      );
      return workflow_runs;
    },
    /** ISO time a workflow was first seen on the default branch. */
    workflowCreatedAt: async (workflowFile: string) =>
      (await call<{ created_at: string }>("GET", `/actions/workflows/${workflowFile}`)).created_at,
    /** "active", "disabled_manually", "disabled_inactivity" ... */
    workflowState: async (workflowFile: string) =>
      (await call<{ state: string }>("GET", `/actions/workflows/${workflowFile}`)).state,
    dispatch: (workflowFile: string, ref: string, inputs?: Record<string, string>) =>
      call<void>("POST", `/actions/workflows/${workflowFile}/dispatches`, { ref, ...(inputs ? { inputs } : {}) }),
  };
}

/** Carries out what decideAlert decided, and says so in the log. */
export async function applyAlertAction(github: ReturnType<typeof githubApi>, action: AlertAction): Promise<void> {
  switch (action.kind) {
    case "none":
      break;
    case "open":
      console.log(`Opened ${(await github.open(action.title, action.body)).html_url}`);
      break;
    case "update":
      console.log(`Updated ${(await github.edit(action.issue, action.body)).html_url}`);
      if (action.comment) await github.comment(action.issue, action.comment);
      break;
    case "close":
      await github.comment(action.issue, action.body);
      console.log(`Closed ${(await github.close(action.issue)).html_url}`);
      break;
  }
}
