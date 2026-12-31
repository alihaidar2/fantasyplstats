import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { CREATOR_CALLS, onDataBranch, publishContent, pullContent, RECAPS } from "../scripts/content-branch";
import { commitToDataBranch, PUSH_ATTEMPTS } from "../scripts/data-branch";

// Real git against a bare repository on disk: the data branch as two jobs share it.

const ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
  GIT_CONFIG_GLOBAL: "/dev/null",
};
Object.assign(process.env, ENV);
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", env: ENV, stdio: ["ignore", "pipe", "pipe"] }).trim();

let root: string;
let origin: string;
const clone = (name: string) => {
  const dir = path.join(root, name);
  git(root, "clone", "-q", origin, dir);
  return dir;
};
const files = () => git(origin, "ls-tree", "-r", "--name-only", "data").split("\n");
const commits = () => git(origin, "log", "--format=%s", "data").split("\n");
const put = (dir: string, file: string, text: string) => {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), text);
};

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "data-branch-test-"));
  origin = path.join(root, "origin.git");
  git(root, "init", "-q", "--bare", "-b", "master", origin);
  const seed = clone("seed");
  put(seed, "code.txt", "code\n");
  git(seed, "add", "-A");
  git(seed, "commit", "-q", "-m", "code");
  git(seed, "push", "-q", "origin", "HEAD:master");
});

/** What the real branch holds today: the deadline archive's README and a record. */
function seedData() {
  const seed = clone("seed-data");
  git(seed, "checkout", "-q", "--orphan", "data");
  git(seed, "rm", "-rfq", ".");
  put(seed, "README.md", "# old readme\n");
  put(seed, "deadlines/2026-27/gw17.json", "one\n");
  git(seed, "add", "-A");
  git(seed, "commit", "-q", "-m", "Gameweek 17: captured");
  git(seed, "push", "-q", "origin", "HEAD:data");
}

const writer = (name: string) => ({ repo: clone(name), dir: path.join(root, `${name}-data`), sleep: async () => {} });

describe("the data branch", () => {
  it("adds a commit, keeps what is there and describes the prices once", async () => {
    seedData();
    const job = writer("prices");
    expect(await commitToDataBranch(job, (dir) => (put(dir, "prices/a.json", "1\n"), "Prices: day 1"))).toMatch(/^[0-9a-f]{7,}$/);
    expect(files()).toEqual(["README.md", "deadlines/2026-27/gw17.json", "prices/a.json"]);
    expect(git(origin, "show", "data:README.md")).toContain("`prices/");
    expect(git(origin, "show", "data:README.md")).toContain("`deadlines/");
    expect(commits()).toEqual(["Prices: day 1", "Gameweek 17: captured"]);
    // Same content again: no commit.
    expect(await commitToDataBranch(job, (dir) => (put(dir, "prices/a.json", "1\n"), "again"))).toBeNull();
    expect(await commitToDataBranch(job, () => null)).toBeNull();
    expect(commits()).toHaveLength(2);
    expect(git(origin, "log", "--format=%s", "master")).toBe("code");
  });

  it("starts the branch, sharing no history with master, when there is none", async () => {
    await commitToDataBranch(writer("prices"), (dir) => (put(dir, "prices/a.json", "1\n"), "first"));
    expect(files()).toEqual(["README.md", "prices/a.json"]);
    expect(commits()).toEqual(["first"]);
  });

  it("starts again from the new tip when someone else pushed first", async () => {
    seedData();
    const other = writer("archive");
    const lines: string[] = [];
    let calls = 0;
    await commitToDataBranch({ ...writer("prices"), log: (l) => lines.push(l) }, (dir) => {
      calls++;
      if (calls === 1) {
        // Another job pushes between this one's fetch and its push.
        git(other.repo, "fetch", "-q", "origin", "data");
        git(other.repo, "worktree", "add", "-q", "--detach", other.dir, "origin/data");
        put(other.dir, "deadlines/2026-27/gw17.json", "two\n");
        git(other.dir, "commit", "-qam", "Gameweek 17: captured again");
        git(other.dir, "push", "-q", "origin", "HEAD:refs/heads/data");
      }
      // The second attempt sees the other job's file.
      if (calls === 2) expect(readFileSync(path.join(dir, "deadlines/2026-27/gw17.json"), "utf8")).toBe("two\n");
      put(dir, "prices/a.json", "1\n");
      return "Prices: day 1";
    });
    expect(calls).toBe(2);
    expect(lines).toHaveLength(1);
    expect(commits()).toEqual(["Prices: day 1", "Gameweek 17: captured again", "Gameweek 17: captured"]);
    expect(git(origin, "show", "data:deadlines/2026-27/gw17.json")).toBe("two");
  });

  it("gives up with the reason after several refusals, and throws when origin can't be reached", async () => {
    seedData();
    const hook = path.join(origin, "hooks", "pre-receive");
    writeFileSync(hook, "#!/bin/sh\necho 'protected branch' >&2\nexit 1\n");
    chmodSync(hook, 0o755);
    let calls = 0;
    await expect(commitToDataBranch(writer("prices"), (dir) => (calls++, put(dir, "p", "1"), "x"))).rejects.toThrow(/Couldn't push[\s\S]*protected branch/);
    expect(calls).toBe(PUSH_ATTEMPTS);
    const lost = writer("lost");
    git(lost.repo, "remote", "set-url", "origin", path.join(root, "nowhere"));
    await expect(commitToDataBranch(lost, () => "x")).rejects.toThrow(/Couldn't reach/);
  });

  it("shares the branch with the deadline archive's own workflow step, run as it is, which outlasts an FPL outage", { timeout: 30_000 }, async () => {
    seedData();
    // The step's script, taken from the workflow file.
    const workflow = readFileSync(path.join(__dirname, "..", ".github/workflows/deadline-archive.yml"), "utf8");
    const step = workflow.slice(workflow.indexOf("- name: 🗄️ Capture"));
    const script = step.slice(step.indexOf("run: |") + 7, step.indexOf("\n      - name: 📝")).replace(/^ {10}/gm, "");

    // Stand-ins: `npm` "captures" by writing the record, and FPL is down for the first six tries, and then a price push lands before the archive's.
    const bin = path.join(root, "bin");
    const price = clone("price-push");
    mkdirSync(bin);
    writeFileSync(
      path.join(bin, "npm"),
      `#!/bin/bash
set -e
echo try >> "${root}/tries"
if [ "$(wc -l < "${root}/tries")" -le 6 ]; then echo "FPL is down"; exit 1; fi
while [ $# -gt 0 ]; do [ "$1" = "--dir" ] && dir="$2"; shift; done
if [ ! -e "${root}/raced" ]; then
  touch "${root}/raced"
  cd "${price}"; git fetch -q origin data; git checkout -q --detach origin/data
  mkdir -p prices; echo 1 > prices/a.json; git add -A; git commit -qm "Prices: day 1"; git push -q origin HEAD:refs/heads/data
fi
echo captured > "$dir/deadlines/2026-27/gw17.json"
printf 'status=captured\\ngameweek=17\\nfile=deadlines/2026-27/gw17.json\\nagain_in_seconds=\\n' >> "$GITHUB_OUTPUT"
`,
    );
    writeFileSync(path.join(bin, "sleep"), "#!/bin/sh\nexit 0\n");
    for (const f of ["npm", "sleep"]) chmodSync(path.join(bin, f), 0o755);
    const temp = path.join(root, "runner-temp");
    mkdirSync(temp);
    const run = spawnSync("bash", ["-c", script], {
      cwd: clone("archive"),
      encoding: "utf8",
      env: { ...ENV, PATH: `${bin}:${process.env.PATH}`, RUNNER_TEMP: temp, DATA_BRANCH: "data", DRY_RUN: "false", FORCE: "false" },
    });
    expect(run.stdout + run.stderr).toContain("was refused (attempt 7 of 12)");
    expect(run.status).toBe(0);
    expect(existsSync(path.join(root, "raced"))).toBe(true);
    // Both jobs' commits are there.
    expect(commits().slice(1)).toEqual(["Prices: day 1", "Gameweek 17: captured"]);
    expect(commits()[0]).toMatch(/^Gameweek 17: captured 20/);
    expect(git(origin, "show", "data:prices/a.json")).toBe("1");
    expect(git(origin, "show", "data:deadlines/2026-27/gw17.json")).toBe("captured");
  });
});

describe("creator calls on the data branch", () => {
  const calls = (updatedAt: string, gameweek = 18, creators = ["pras"]) =>
    `${JSON.stringify({
      version: 1, season: "2026-27", gameweek, deadline: "2026-12-29T18:00:00.000Z", updatedAt, model: "m",
      calls: creators.map((creatorId) => ({
        creatorId, status: "provisional", episode: { title: "Pod", url: "https://example.com/a.mp3", published: "2026-12-28T16:00:00.000Z" },
        transfersOut: [], transfersIn: [], captain: null, viceCaptain: null, chip: "none", notes: "", evidence: [{ at: "1:00", text: "I am rolling the transfer" }],
      })),
    })}\n`;
  const EARLY = "2026-12-28T17:00:00.000Z";
  const LATE = "2026-12-28T20:00:00.000Z";

  it("publishes a gameweek beside the other jobs' files, and never an older capture", async () => {
    seedData();
    const job = writer("calls");
    put(root, "2026-27/gw18.json", calls(LATE));
    expect(await publishContent(CREATOR_CALLS, job, path.join(root, "2026-27/gw18.json"))).toMatch(/^[0-9a-f]+$/);
    expect(files()).toEqual(["README.md", "creator-calls/2026-27/gw18.json", "deadlines/2026-27/gw17.json"]);
    expect(commits()[0]).toBe("Creator calls: Gameweek 18");
    expect(git(origin, "show", "data:README.md")).toContain("`creator-calls/");
    put(root, "2026-27/gw18.json", calls(EARLY));
    expect(await publishContent(CREATOR_CALLS, job, path.join(root, "2026-27/gw18.json"))).toBeNull();
  });

  it("brings in only what is newer than master's copy", () => {
    const data = path.join(root, "d");
    const content = path.join(root, "c");
    put(data, "creator-calls/2026-27/gw17.json", calls(EARLY, 17));
    put(data, "creator-calls/2026-27/gw18.json", calls(LATE, 18, ["pras", "zophar"]));
    put(content, "2026-27/gw17.json", calls(LATE, 17));
    put(content, "2026-27/gw18.json", calls(EARLY));
    expect(pullContent(CREATOR_CALLS, data, content)).toEqual({ copied: ["2026-27/gw18.json"], skipped: [] });
    expect(readFileSync(path.join(content, "2026-27/gw18.json"), "utf8")).toContain("zophar");
    expect(pullContent(CREATOR_CALLS, data, content).copied).toEqual([]);
    expect(pullContent(CREATOR_CALLS, path.join(root, "nothing"), content)).toEqual({ copied: [], skipped: [] });
  });

  it("skips a file that isn't valid or is in the wrong place, and copies the rest", () => {
    const data = path.join(root, "d");
    const content = path.join(root, "c");
    put(data, "creator-calls/2026-27/gw16.json", "{ not json");
    put(data, "creator-calls/2026-27/gw17.json", calls(LATE, 18));
    put(data, "creator-calls/2026-27/gw18.json", calls(LATE));
    const { copied, skipped } = pullContent(CREATOR_CALLS, data, content);
    expect(copied).toEqual(["2026-27/gw18.json"]);
    expect(skipped).toHaveLength(2);
    expect(existsSync(path.join(content, "2026-27/gw17.json"))).toBe(false);
  });
});

describe("recaps on the data branch", () => {
  const published = readFileSync("content/recaps/2026-27/gw17.json", "utf8");

  it("publishes a recap and brings it back, and not one whose checks failed", async () => {
    seedData();
    put(root, "2026-27/gw17.json", published);
    const job = writer("recaps");
    expect(await publishContent(RECAPS, job, path.join(root, "2026-27/gw17.json"))).toMatch(/^[0-9a-f]+$/);
    expect(commits()[0]).toBe("Recap: Gameweek 17");
    expect(onDataBranch(RECAPS, job.dir, "2026-27", 17)).toBe(true);
    expect(onDataBranch(RECAPS, job.dir, "2026-27", 18)).toBe(false);
    const content = path.join(root, "c");
    expect(pullContent(RECAPS, job.dir, content)).toEqual({ copied: ["2026-27/gw17.json"], skipped: [] });
    expect(readFileSync(path.join(content, "2026-27/gw17.json"), "utf8")).toBe(published);

    const failed = JSON.parse(published);
    failed.checks.passed = false;
    put(root, "2026-27/gw17.json", JSON.stringify({ ...failed, generatedAt: "2027-01-01T00:00:00.000Z" }));
    await expect(publishContent(RECAPS, job, path.join(root, "2026-27/gw17.json"))).rejects.toThrow(/checks did not pass/);

    // An invalid file on the branch counts as none, and a good one replaces it.
    put(job.dir, "recaps/2026-27/gw17.json", JSON.stringify(failed));
    expect(onDataBranch(RECAPS, job.dir, "2026-27", 17)).toBe(false);
    git(job.dir, "commit", "-qam", "broken");
    git(job.dir, "push", "-q", "origin", "HEAD:data");
    put(root, "2026-27/gw17.json", published);
    expect(await publishContent(RECAPS, job, path.join(root, "2026-27/gw17.json"))).toMatch(/^[0-9a-f]+$/);
    expect(onDataBranch(RECAPS, job.dir, "2026-27", 17)).toBe(true);
  });
});
