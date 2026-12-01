import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { StringEnum } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

import { readRunnerResult, runProcess } from "./invoke-runner.mjs";

const PROJECT_DIR = fileURLToPath(new URL(".", import.meta.url));
const RUNNER_SCRIPT = path.join(PROJECT_DIR, "runner.py");

const ActionSchema = Type.Object({
	action: StringEnum(["goto", "click", "fill", "press", "wait_for", "wait", "click_xy", "set_input_files"] as const, {
		description: "Action type to execute sequentially.",
	}),
	url: Type.Optional(Type.String({ description: "URL for goto action (wait_until: domcontentloaded)." })),
	selector: Type.Optional(Type.String({ description: "CSS selector for click, fill, press, wait_for, set_input_files." })),
	text: Type.Optional(Type.String({ description: "Text string to fill into the input element or file path for set_input_files." })),
	files: Type.Optional(Type.Array(Type.String(), { description: "File paths for set_input_files action." })),
	key: Type.Optional(Type.String({ description: "Key to press on the element (e.g. 'Enter', 'Tab')." })),
	ms: Type.Optional(Type.Integer({ minimum: 0, maximum: 5000, description: "Wait duration in ms (max 5000)." })),
	x: Type.Optional(Type.Number({ description: "X coordinate for click_xy." })),
	y: Type.Optional(Type.Number({ description: "Y coordinate for click_xy." })),
});

const BrowserScreenshotParameters = Type.Object({
	actions: Type.Array(ActionSchema, {
		minItems: 1,
		maxItems: 20,
		description: "Ordered list of sequential browser actions (max 20).",
	}),
	full_page: Type.Optional(
		Type.Boolean({
			description: "Whether to capture the full scrollable page instead of fixed 1920x1080 viewport.",
		}),
	),
	include_console: Type.Optional(
		Type.Boolean({
			description: "Whether to return captured browser console logs and page errors.",
		}),
	),
	ignore_https_errors: Type.Optional(
		Type.Boolean({
			description: "Explicit opt-in to ignore HTTPS certificate errors (for local dev only). Defaults to false.",
		}),
	),
});

interface RunnerOutput {
	ok: boolean;
	failed_action_index?: number | null;
	failed_action?: string | null;
	error?: string | null;
	console_logs?: string[];
}

export default function (pi: ExtensionAPI) {
	pi.registerTool({
		name: "browser_screenshot",
		label: "Browser Screenshot",
		description:
			"Execute a batch of sequential actions in headless Chrome with a fresh browser profile and return one final screenshot inline.",
		parameters: BrowserScreenshotParameters,
		async execute(_toolCallId, params, signal, onUpdate) {
			if (signal?.aborted) throw new Error("Browser session aborted.");
			const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-browser-"));
			const screenshotPath = path.join(tmpDir, "screenshot.png");

			try {
				onUpdate?.({ content: [{ type: "text", text: "Starting headless browser session..." }] });

				const runnerPayload = {
					actions: params.actions,
					output_path: screenshotPath,
					full_page: Boolean(params.full_page),
					include_console: Boolean(params.include_console),
					ignore_https_errors: Boolean(params.ignore_https_errors),
					action_timeout_ms: 10000,
					overall_timeout_ms: 30000,
				};

				const processResult = await runProcess(
					"uv", ["run", "--project", PROJECT_DIR, "--locked", "--", "python", RUNNER_SCRIPT],
					JSON.stringify(runnerPayload), { signal },
				);
				const { result: parsedResult, imageBase64 }: { result: RunnerOutput; imageBase64: string } =
					await readRunnerResult(processResult, screenshotPath);
				if (signal?.aborted) throw new Error("Browser session aborted.");

				const content: Array<
					{ type: "text"; text: string } | { type: "image"; data: string; mimeType: string }
				> = [];

				if (!parsedResult.ok) {
					const errHeader = `Action #${parsedResult.failed_action_index} (${parsedResult.failed_action}) failed: ${parsedResult.error}`;
					content.push({ type: "text", text: errHeader });
				} else {
					content.push({ type: "text", text: "Browser actions completed successfully." });
				}

				if (params.include_console && parsedResult?.console_logs && parsedResult.console_logs.length > 0) {
					content.push({
						type: "text",
						text: `Console output:\n${parsedResult.console_logs.join("\n")}`,
					});
				}

				content.push({ type: "image", data: imageBase64, mimeType: "image/png" });

				return {
					content,
					details: {
						ok: parsedResult.ok,
						failed_action_index: parsedResult?.failed_action_index ?? null,
						failed_action: parsedResult?.failed_action ?? null,
						error: parsedResult?.error ?? null,
						console_logs: parsedResult?.console_logs ?? [],
					},
				};
			} finally {
				await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
			}
		},
	});
}
