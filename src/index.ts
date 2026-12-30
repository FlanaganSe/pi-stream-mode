/**
 * /stream and /stream off: makes Pi safe to show on a live stream. Agents keep working as usual; only
 * what is drawn changes. Guide: README.md.
 *
 * - One switch for every open Pi: a file, so a new session starts protected too.
 * - Shell commands with their last lines of output, edits and new files show as Pi normally draws them,
 *   with secrets covered. Everything that could hold a secret nobody can recognise shows as one line.
 * - Everything Pi writes to the terminal is then searched once more. If that fails, nothing is written.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isSensitiveCommand, isSensitivePath, Masker } from "./mask.ts";

const SWITCH =
	process.env.PI_STREAM_SWITCH ??
	join(process.env.XDG_STATE_HOME ?? join(homedir(), ".local/state"), "pi-stream-mode", "on");

export const AGENT_NOTE =
	"The user's screen is being broadcast live. Refer to secrets by name; never put their values in replies, commands, file names or code.";

const COMMAND_LINES = 4;

function switchedOn(): boolean {
	try {
		return statSync(SWITCH, { throwIfNoEntry: false }) !== undefined;
	} catch {
		return true;
	}
}

/** One row of plain text, cut to the width. */
class Row {
	constructor(private text: string) {}
	render(width: number) {
		return [this.text.replace(/[^\x20-\x7e•·●]/g, "?").slice(0, Math.max(0, width))];
	}
	invalidate() {}
}

/** The env files of the project: this folder and those above it, up to the repository's root. */
function envFiles(cwd: string): string[] {
	const files: string[] = [];
	for (let dir = cwd; ; dir = dirname(dir)) {
		try {
			for (const name of readdirSync(dir)) {
				if (/^\.(?:env|dev\.vars)(?:\.|$)/.test(name) && !/example|sample/.test(name)) files.push(join(dir, name));
			}
		} catch {}
		if (existsSync(join(dir, ".git")) || dir === homedir() || dir === dirname(dir)) return files;
	}
}

/** What the terminal writer uses now. Kept outside the module, so /reload replaces it and doesn't stack. */
const HOOK = Symbol.for("sean.pi-stream-mode");
type Hook = { filter: (data: string) => string };

function filterTerminal(filter: Hook["filter"]) {
	const shared = globalThis as { [HOOK]?: Hook };
	if (shared[HOOK]) {
		shared[HOOK].filter = filter;
		return;
	}
	const hook: Hook = { filter };
	shared[HOOK] = hook;
	for (const stream of [process.stdout, process.stderr]) {
		const write = stream.write.bind(stream) as (...args: unknown[]) => boolean;
		stream.write = ((data: string | Uint8Array, ...rest: unknown[]) =>
			write(hook.filter(typeof data === "string" ? data : Buffer.from(data).toString()), ...rest)) as typeof stream.write;
	}
}

const pathOf = (args: any) => String(args?.path ?? args?.file_path ?? "");
const commandOf = (args: any) => String(args?.command ?? "");
const textOf = (result: any): string =>
	(result?.content ?? []).flatMap((part: any) => (part.type === "text" && part.text ? [part.text] : [])).join("\n");

export default function (pi: ExtensionAPI) {
	const masker = new Masker();
	let on = switchedOn();
	let tui: { invalidate(): void; requestRender(force?: boolean): void } | undefined;
	let timer: ReturnType<typeof setInterval> | undefined;

	/** Covers the secrets in a text, and remembers them for wherever they show up next. */
	const cover = (text: string) => {
		masker.learn(text);
		return masker.text(text);
	};

	function learnProject(cwd: string) {
		for (const file of envFiles(cwd)) {
			try {
				masker.learnEnv(readFileSync(file, "utf8"));
			} catch {}
		}
		for (const [name, value] of Object.entries(process.env)) {
			if (value && /KEY|SECRET|TOKEN|PASSWORD/.test(name)) masker.remember(value);
		}
	}

	function show(ctx: ExtensionContext) {
		if (on) learnProject(ctx.cwd);
		ctx.ui.setWidget(
			"stream-mode",
			on
				? (ui, theme) => {
						tui = ui;
						const row = new Row("● STREAM MODE · secrets are covered · /stream off");
						return { render: (width: number) => row.render(width).map((line) => theme.fg("error", line)), invalidate() {} };
					}
				: undefined,
		);
		// Draw everything again, so what was already on screen follows the switch too.
		tui?.invalidate();
		tui?.requestRender(true);
	}

	function follow(ctx: ExtensionContext) {
		const now = switchedOn();
		if (now === on) return;
		on = now;
		show(ctx);
	}

	// Straight away, because Pi draws before the session starts. Not for a subagent, whose output is data.
	if (process.stdout.isTTY) {
		filterTerminal((data) => {
			if (!on) return data;
			try {
				return masker.terminal(data);
			} catch {
				return "";
			}
		});
	}
	pi.on("session_start", (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		on = switchedOn();
		if (on) show(ctx);
		let ticks = 0;
		clearInterval(timer);
		timer = setInterval(() => {
			follow(ctx);
			if (on && ++ticks % 10 === 0) learnProject(ctx.cwd);
		}, 500);
		timer.unref?.();
	});
	pi.on("session_shutdown", () => clearInterval(timer));

	pi.on("before_agent_start", (event) => {
		if (switchedOn()) event.systemPromptOptions.sections["stream-mode"] = AGENT_NOTE;
	});

	// Runs before the result is drawn, so a secret in it is known before the agent can repeat it.
	pi.on("tool_result", (event) => {
		if (on) masker.learn(textOf(event));
	});

	pi.on("user_bash", () => {
		if (!switchedOn()) return;
		return {
			result: {
				output: "Not run: ! commands are off in stream mode. Use a window that isn't on stream.",
				exitCode: 1,
				cancelled: false,
				truncated: false,
			},
		};
	});

	pi.registerMarkdownTransformer(
		(markdown) => {
			if (!on) return markdown;
			try {
				return cover(markdown);
			} catch {
				return "(hidden)";
			}
		},
		{ messageTypes: ["user", "assistant", "assistant-thinking", "custom", "summary"] },
	);

	pi.registerToolRenderer((name, next) => {
		const base = next();
		const ours = new WeakSet<object>();
		const row = (text: string) => {
			const component = new Row(text);
			ours.add(component);
			return component;
		};
		// Pi's own renderers reuse their last component. Never hand them one of ours.
		const clean = (context: any) => (context?.lastComponent && ours.has(context.lastComponent) ? { ...context, lastComponent: undefined } : context);
		// Until the arguments are complete, the file or command may still turn out to be a sensitive one.
		const showsChange = ({ args, argsComplete }: any) =>
			(name === "edit" || name === "write") && argsComplete === true && pathOf(args) !== "" && !isSensitivePath(pathOf(args));
		const showsCommand = ({ args, argsComplete }: any) => name === "bash" && argsComplete === true && commandOf(args) !== "";

		function drawCall(args: any, theme: any, context: any) {
			if (base?.renderCall && showsChange(context)) {
				masker.learn([args.content, args.oldText, args.newText, ...(args.edits ?? []).flatMap((edit: any) => [edit.oldText, edit.newText])].filter(Boolean).join("\n"));
				return base.renderCall(args, theme, clean(context));
			}
			if (base?.renderCall && showsCommand(context)) {
				const lines = cover(commandOf(args)).split("\n");
				const more = lines.length - COMMAND_LINES;
				const command = more > 1 ? [...lines.slice(0, COMMAND_LINES), `… ${more} more lines`].join("\n") : lines.join("\n");
				return base.renderCall({ ...args, command }, theme, clean(context));
			}
			const path = context.argsComplete ? pathOf(args) : "";
			return row(path ? `${name} · ${masker.text(path)}` : name);
		}

		function drawResult(result: any, options: any, theme: any, context: any) {
			// Also when it stays hidden: after a reload this is the only place where Pi hands it over again.
			const text = textOf(result);
			masker.learn(text);
			if (base?.renderResult && showsChange(context)) return base.renderResult(result, options, theme, clean(context));
			if (base?.renderResult && showsCommand(context) && !isSensitiveCommand(commandOf(context.args))) {
				// A row that is still being printed may hold half a key.
				const whole = options.isPartial ? text.slice(0, text.lastIndexOf("\n") + 1) : text;
				return base.renderResult({ ...result, content: [{ type: "text", text: masker.text(whole) }] }, options, theme, clean(context));
			}
			if (options.isPartial) return row("running · output hidden");
			const lines = text === "" ? 0 : text.trimEnd().split("\n").length;
			return row(`${context.isError ? "failed" : "done"} · ${lines} ${lines === 1 ? "line" : "lines"} hidden`);
		}

		// Pi reads these on every draw, so a call that is already on screen follows the switch.
		return {
			...base,
			get renderCall() {
				if (!on) return base?.renderCall && ((args: any, theme: any, context: any) => base.renderCall!(args, theme, clean(context)));
				return (args: any, theme: any, context: any) => {
					try {
						return drawCall(args, theme, context);
					} catch {
						return row("tool");
					}
				};
			},
			get renderResult() {
				if (!on) return base?.renderResult && ((result: any, options: any, theme: any, context: any) => base.renderResult!(result, options, theme, clean(context)));
				return (result: any, options: any, theme: any, context: any) => {
					try {
						return drawResult(result, options, theme, context);
					} catch {
						return row("output hidden");
					}
				};
			},
		} as ReturnType<typeof next>;
	});

	pi.registerCommand("stream", {
		description: "Cover secrets in every open Pi while you stream. /stream off to stop",
		handler: async (args, ctx) => {
			if (args.trim() === "off") {
				rmSync(SWITCH, { force: true });
			} else {
				mkdirSync(dirname(SWITCH), { recursive: true });
				writeFileSync(SWITCH, "");
			}
			follow(ctx);
			ctx.ui.notify(
				on
					? "Stream mode is on, in every open Pi that shows the red label. Other panes and tabs are not covered."
					: "Stream mode is off. Turn it on with /stream.",
				"info",
			);
		},
	});
}
