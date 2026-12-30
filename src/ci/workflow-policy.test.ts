import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vite-plus/test";
import { parse } from "yaml";

const workflowsDir = join(__dirname, "../../.github/workflows");

const shaPinned = /uses: [^./][^\s@]+@[0-9a-f]{40}( #.*)?$/;

function workflows(): Map<string, string> {
  const out = new Map<string, string>();
  for (const entry of readdirSync(workflowsDir, { withFileTypes: true })) {
    if (entry.isDirectory() || !entry.name.endsWith(".yml")) {
      continue;
    }
    out.set(entry.name, readFileSync(join(workflowsDir, entry.name), "utf8"));
  }
  if (out.size === 0) {
    throw new Error("no workflows found");
  }
  return out;
}

describe("org workflow invariants", () => {
  const ws = workflows();
  for (const [name, w] of ws) {
    test(name, () => {
      expect(w.includes("\n  schedule:\n")).toBe(false);
      expect(w.includes("pull_request_target")).toBe(false);
      expect(w.includes("\npermissions:")).toBe(true);

      for (const line of w.split("\n")) {
        const trimmed = line.trim();
        if (trimmed.startsWith("uses: ") && !trimmed.startsWith("uses: ./")) {
          expect(shaPinned.test(trimmed), `action is not SHA-pinned: ${trimmed}`).toBe(true);
        }
      }

      const checkoutCount = (w.match(/actions\/checkout@/g) ?? []).length;
      const persistFalseCount = (w.match(/persist-credentials: false/g) ?? []).length;
      expect(checkoutCount).toBe(persistFalseCount);
    });
  }
});

describe("Cloudflare receiver contract", () => {
  const ws = workflows();
  const file = "cloudflare-pwa-schedule.yml";
  const target = "pwa-installability";
  const cron = "0 9 * * MON";
  const hour = "09";
  const downstream = "pwa-installability.yml";

  test(file, () => {
    const w = ws.get(file);
    expect(w, "receiver missing").toBeDefined();
    if (!w) return;

    const required = [
      "permissions: {}",
      `group: ${file.replace(/\.yml$/, "")}-receiver`,
      "queue: max",
      "cancel-in-progress: false",
      "  validate-cloudflare-dispatch:",
      "EXPECTED_ACTOR_ID: ${{ vars.CLOUDFLARE_SCHEDULER_ACTOR_ID }}",
      `[ "\${ACTOR_ID}" = "\${EXPECTED_ACTOR_ID}" ]`,
      `[ "\${ACTOR_LOGIN}" = 'chill-ci[bot]' ]`,
      `[ "\${TRIGGERING_ACTOR}" = "\${ACTOR_LOGIN}" ]`,
      `[ "\${RUN_ATTEMPT}" = 1 ]`,
      `[ "\${EVENT_NAME}" = workflow_dispatch ]`,
      `[ "\${REF_NAME}" = refs/heads/main ]`,
      `[ "\${SCHEDULE_ORIGIN}" = cloudflare ]`,
      `[ "\${TARGET}" = ${target} ]`,
      `[ "\${WORKFLOW_FILE}" = ${file} ]`,
      `[ "\${DISPATCH_REF}" = main ]`,
      `[ "\${SCHEDULE_CRON}" = "${cron}" ]`,
      `[ "\${SCHEDULED_AT:11:2}" = ${hour} ]`,
      `[ "\${SCHEDULED_AT:14:2}" = 00 ]`,
      `[ "\${SCHEDULED_AT:17:2}" = 00 ]`,
      `[ "\${SCHEDULE_ID}" = "${target}:\${SCHEDULED_AT}" ]`,
      "needs: validate-cloudflare-dispatch",
      "if: ${{ github.run_attempt == 1 }}",
      `uses: ./.github/workflows/${downstream}`,
      `[ "$(date -u --date="\${SCHEDULED_AT}" '+%u')" = 1 ]`,
      "run_android_emulator: true",
      "chill_url: http://127.0.0.1:58321/",
    ];

    for (const s of required) {
      expect(w.includes(s), `missing ${JSON.stringify(s)}`).toBe(true);
    }

    for (const s of ["environment:", "actions/checkout", "curl ", "gh ", "ssh "]) {
      expect(w.includes(s), `forbidden ${JSON.stringify(s)}`).toBe(false);
    }

    expect(
      (w.match(/\n {8}run: \|/g) ?? []).length,
      "receiver must have exactly one shell step",
    ).toBe(1);

    const validate = w.indexOf("  validate-cloudflare-dispatch:");
    const run = w.indexOf(`uses: ./.github/workflows/${downstream}`);
    expect(validate).toBeGreaterThanOrEqual(0);
    expect(run).toBeGreaterThan(validate);
  });
});

function workflowJob(
  workflow: unknown,
  name: string,
): { needs?: unknown; if?: unknown; "continue-on-error"?: unknown } {
  if (typeof workflow !== "object" || workflow === null || !("jobs" in workflow)) {
    throw new Error("workflow has no jobs");
  }
  const { jobs } = workflow;
  if (typeof jobs !== "object" || jobs === null || !(name in jobs)) {
    throw new Error(`workflow has no ${name} job`);
  }
  const job: unknown = Reflect.get(jobs, name);
  if (typeof job !== "object" || job === null) {
    throw new Error(`${name} is not a job`);
  }
  return job;
}

describe("workflow gate expressions", () => {
  test("deploy.yml gates deploy-app on the validate job", () => {
    const workflow: unknown = parse(readFileSync(join(workflowsDir, "deploy.yml"), "utf8"));
    const deployApp = workflowJob(workflow, "deploy-app");
    expect(workflowJob(workflow, "validate")["continue-on-error"] ?? false).toBe(false);
    const needs = typeof deployApp.needs === "string" ? [deployApp.needs] : deployApp.needs;
    expect(needs).toContain("workflow-security");
    expect(needs).toContain("validate");
    expect(String(deployApp.if ?? ""), "deploy-app must not use status functions").not.toMatch(
      /\b(success|always|failure|cancelled)\s*\(/i,
    );
  });

  test("verify.yml scopes concurrency by merge_group head sha", () => {
    const w = readFileSync(join(workflowsDir, "verify.yml"), "utf8");
    expect(w.includes("github.event.merge_group.head_sha")).toBe(true);
  });
});

function steps(workflow: unknown, job: string): Array<Record<string, unknown>> {
  const found: unknown = Reflect.get(workflowJob(workflow, job), "steps");
  if (!Array.isArray(found)) {
    throw new Error(`${job} has no steps`);
  }
  return found.filter(
    (step): step is Record<string, unknown> => typeof step === "object" && step !== null,
  );
}

function parsed(file: string): unknown {
  return parse(readFileSync(join(workflowsDir, file), "utf8"));
}

describe("wrangler delivery", () => {
  test("only a docs-only push skips publishing, including multi-commit pushes", () => {
    const workflow = parsed("_verify-app.yml");
    const changes = steps(workflow, "verify-app").find((step) => step.id === "changes");
    expect(changes?.env).toEqual({ BEFORE: "${{ github.event.before }}" });
    const cwd = mkdtempSync(join(tmpdir(), "web-push-"));
    try {
      // Exercise the workflow's Git pathspecs against a disposable history.
      execFileSync("bash", ["-eu"], {
        cwd,
        env: { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: "1" },
        input: `
          git init -q
          git config user.name test
          git config user.email test@example.test
          git commit -qm base --allow-empty
          BEFORE=$(git rev-parse HEAD)
          GITHUB_OUTPUT=output
          check() {
            git add -- "$2"
            git commit -qm fixture
            : >output
            ${String(changes?.run)}
            test "$(cat output)" = "$1"
          }
          mkdir docs
          touch DESIGN.md docs/deployment.md
          check docs-only=true DESIGN.md
          check docs-only=true docs/deployment.md
          for page in about help privacy; do
            BEFORE=$(git rev-parse HEAD)
            touch "docs/$page.md"
            check '' "docs/$page.md"
          done
          BEFORE=$(git rev-parse HEAD)
          touch app.ts README.md
          check '' app.ts
          check '' README.md
        `,
      });
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  test("no workflow reads SST state or the retired Cloudflare token", () => {
    for (const [name, w] of workflows()) {
      expect(w, name).not.toMatch(/\bSST_|\bsst\b|age-identity|secrets\.CLOUDFLARE_API_TOKEN/i);
    }
  });

  test("_deploy-app.yml deploys the tested artifact with wrangler and the web token", () => {
    const deploy = steps(parsed("_deploy-app.yml"), "deploy-app");
    const names = deploy.map((step) => step.name);
    const verified = names.indexOf("Verify tested app artifact");
    const deployed = deploy.findIndex(
      (step) =>
        step.run === 'vp exec wrangler deploy --tag "${DEPLOY_REF:0:12}" --message "${DEPLOY_REF}"',
    );
    expect(verified).toBeGreaterThanOrEqual(0);
    expect(deployed).toBeGreaterThan(verified);
    const install = deploy.findIndex(
      (step) => step.run === "vp exec playwright install --with-deps chromium",
    );
    expect(install).toBeGreaterThanOrEqual(0);
    expect(install).toBeLessThan(deployed);
    expect(deploy[deployed + 1]).toMatchObject({ run: "node scripts/ci/smoke.ts" });
    expect(deploy[deployed + 1]["continue-on-error"]).toBeUndefined();
    expect(deploy[deployed].env).toEqual({
      CLOUDFLARE_ACCOUNT_ID: "${{ vars.CLOUDFLARE_DEFAULT_ACCOUNT_ID }}",
      CLOUDFLARE_API_TOKEN: "${{ secrets.WEB_CLOUDFLARE_API_TOKEN }}",
      DEPLOY_REF: "${{ inputs.ref }}",
      WRANGLER_SEND_METRICS: "false",
    });
    const wranglerSteps = deploy.filter(
      (step) => typeof step.run === "string" && step.run.includes("wrangler"),
    );
    expect(wranglerSteps).toHaveLength(1);
  });

  test("verify dry-runs the wrangler deploy of the built app without credentials", () => {
    const verify = steps(parsed("_verify-app.yml"), "verify-app");
    const names = verify.map((step) => step.name);
    const verified = names.indexOf("Verify app");
    const dryRun = verify.findIndex((step) => step.run === "vp exec wrangler deploy --dry-run");
    expect(verified).toBeGreaterThanOrEqual(0);
    expect(dryRun).toBeGreaterThan(verified);
    expect(verify[dryRun].env).toEqual({ WRANGLER_SEND_METRICS: "false" });
  });

  test("_deploy-app.yml refuses every environment except production before the build", () => {
    const [guard] = steps(parsed("_deploy-app.yml"), "build-app");
    expect(guard.name).toBe("Require production environment");
    expect(guard.env).toEqual({ ENVIRONMENT_NAME: "${{ inputs.environment-name }}" });
    expect(String(guard.run)).toContain('if [ "${ENVIRONMENT_NAME}" != production ]; then');
    expect(String(guard.run)).toContain("exit 1");
  });

  test("main.yml gates auto-deploy on the web variable", () => {
    const workflow = parsed("main.yml");
    expect(String(workflowJob(workflow, "deploy-app").if)).toContain(
      "vars.WEB_PRODUCTION_AUTO_DEPLOY_ENABLED == 'true'",
    );
    expect(String(workflowJob(workflow, "deploy-app").if)).toContain(
      "needs.verify-app.outputs.docs-only != 'true'",
    );
    expect(String(workflowJob(workflow, "e2e").if)).toContain(
      "vars.WEB_PRODUCTION_AUTO_DEPLOY_ENABLED != 'true'",
    );
  });
});
