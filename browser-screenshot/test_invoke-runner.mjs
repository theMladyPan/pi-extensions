import assert from "node:assert/strict";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { readRunnerResult, runProcess } from "./invoke-runner.mjs";

async function scratch(t) {
	const dir = await mkdtemp(join(tmpdir(), "test-browser-runner-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	return dir;
}

const runnerOutput = (result) => ({ exitCode: 0, stdout: JSON.stringify(result), stderr: "" });

test("runner success requires a nonempty screenshot", async (t) => {
	const path = join(await scratch(t), "shot.png");
	const output = runnerOutput({ ok: true });
	await assert.rejects(readRunnerResult(output, path), /No screenshot generated/);
	await writeFile(path, "");
	await assert.rejects(readRunnerResult(output, path), /No screenshot generated/);
});

test("an action failure can still return a screenshot", async (t) => {
	const path = join(await scratch(t), "shot.png");
	const result = { ok: false, failed_action_index: 1, error: "selector not found" };
	await assert.rejects(readRunnerResult(runnerOutput(result), path), /selector not found/);
	const pixels = Buffer.from("screenshot bytes");
	await writeFile(path, pixels);
	assert.deepEqual(await readRunnerResult(runnerOutput(result), path), { result, imageBase64: pixels.toString("base64") });
});

test("a cancelled call does not spawn the runner", async () => {
	await assert.rejects(runProcess("not-an-executable", [], "", { signal: AbortSignal.abort() }), /aborted/);
});

test("a runner that ignores SIGTERM is killed after the abort grace period", { skip: process.platform === "win32" }, async (t) => {
	const ready = join(await scratch(t), "ready");
	const childScript = `
		process.on("SIGTERM", () => {});
		require("node:fs").writeFileSync(process.argv[1], "ready");
		setTimeout(() => {}, 4000);
	`;
	const parentScript = `
		process.on("SIGTERM", () => {});
		require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(childScript)}, process.argv[1]], { stdio: "inherit" });
		setTimeout(() => {}, 4000);
	`;
	const aborter = new AbortController();
	const result = runProcess(process.execPath, ["-e", parentScript, ready], "", { signal: aborter.signal, killGraceMs: 50 });
	const rejected = assert.rejects(result, /aborted/);
	try {
		for (let i = 0; i < 100; i++) {
			if (await stat(ready).catch(() => null)) break;
			await delay(20);
		}
		assert.ok(await stat(ready), "runner and descendant should be active before aborting");
	} finally {
		aborter.abort();
	}
	await Promise.race([rejected, delay(1000, null, { ref: false }).then(() => assert.fail("runner did not close after SIGKILL"))]);
});

test("the watchdog times out a running command", async () => {
	await assert.rejects(
		runProcess(process.execPath, ["-e", "setTimeout(() => {}, 4000)"], "", { timeoutMs: 100, killGraceMs: 50 }),
		/watchdog limit exceeded/,
	);
});
