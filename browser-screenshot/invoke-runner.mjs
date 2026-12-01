import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";

export async function runProcess(command, args, input, { signal, timeoutMs = 35_000, killGraceMs = 2_000 } = {}) {
	const aborted = () => new Error("Browser session aborted.");
	if (signal?.aborted) throw aborted();

	const useGroup = process.platform !== "win32";
	const runner = spawn(command, args, { detached: useGroup, stdio: ["pipe", "pipe", "pipe"] });
	let stdout = "";
	let stderr = "";
	let terminationError;
	let spawnError;
	let escalation;
	const closed = new Promise((resolve) => runner.once("close", resolve));
	runner.on("error", (error) => { spawnError = error; });
	runner.stdout.setEncoding("utf8").on("data", (text) => { stdout += text; });
	runner.stderr.setEncoding("utf8").on("data", (text) => { stderr += text; });
	// The child can exit before it reads the payload.
	runner.stdin.on("error", () => {});

	function send(signalName) {
		if (runner.pid === undefined) return;
		try {
			if (useGroup) process.kill(-runner.pid, signalName);
			else runner.kill(signalName);
		} catch (error) {
			if (error.code !== "ESRCH") throw error;
		}
	}

	function terminate(error) {
		if (terminationError) return;
		terminationError = error;
		// Use close, not ChildProcess.killed (which only means a signal was sent).
		escalation = setTimeout(() => send("SIGKILL"), killGraceMs);
		send("SIGTERM");
	}

	const onAbort = () => terminate(aborted());
	const watchdog = setTimeout(() => {
		terminate(new Error(`Browser session timed out after ${timeoutMs / 1000} seconds (watchdog limit exceeded).`));
	}, timeoutMs);
	signal?.addEventListener("abort", onAbort, { once: true });
	try {
		if (signal?.aborted) onAbort();
		runner.stdin.end(input);
		const exitCode = await closed;
		if (terminationError) throw terminationError;
		if (spawnError) throw spawnError;
		return { exitCode, stdout, stderr };
	} finally {
		clearTimeout(watchdog);
		clearTimeout(escalation);
		signal?.removeEventListener("abort", onAbort);
	}
}

export async function readRunnerResult({ exitCode, stdout, stderr }, screenshotPath) {
	let result;
	try {
		result = JSON.parse(stdout);
	} catch {
		// Runner crashed before emitting a result.
	}
	if (typeof result?.ok !== "boolean" || (result.ok && exitCode !== 0)) {
		throw new Error(`Browser runner failed: ${stderr || stdout || "No valid runner result"}`);
	}

	let image;
	try {
		image = await readFile(screenshotPath);
	} catch {
		// For a pre-capture failure, the runner's error is more useful than ENOENT.
	}
	if (!image?.length) {
		throw new Error(`Browser execution failed before capturing screenshot: ${result.error || stderr || "No screenshot generated"}`);
	}
	return { result, imageBase64: image.toString("base64") };
}
