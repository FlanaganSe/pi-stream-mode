/**
 * The real Pi, in a terminal, with a made-up model: is a secret readable on screen at any moment?
 * `bun run` puts node_modules/.bin first, so this is the Pi pinned in package.json unless PI_BIN names another.
 */
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import headless from "@xterm/headless";

const folder = mkdtempSync(join(tmpdir(), "stream-mode-pi-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const random = (length: number, alphabet = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789") =>
	[...crypto.getRandomValues(new Uint32Array(length))].map((n) => alphabet[n % alphabet.length]).join("");

const secrets = {
	github: random(36),
	database: random(14),
	hex: random(32, "0123456789abcdef"),
	long: random(120) + "7aB",
	env: `correct-${random(6, "abcdefghijk")}-horse`,
};
const printed = [
	"checking services",
	`remote ghp_${secrets.github}`,
	`postgres://owner:${secrets.database}@db.example.com/app`,
	`primary ${secrets.hex}`,
	`long ${secrets.long}`,
	`login with ${secrets.env}`,
	"2 pass",
].join("\n");

/** What a viewer should still see. */
const ordinary = ["STREAM MODE", "$ sh ./print.sh", "checking services", "2 pass", "$ cat .env", "lines hidden", "ordinary line", "ALL DONE"];

/** Runs Pi once. Returns the secrets of which 8 characters could be read, and the ordinary text that was. */
async function run(on: boolean, cols: number) {
	const home = mkdtempSync(join(folder, "run-"));
	const project = join(home, "project");
	mkdirSync(join(home, "agent"));
	mkdirSync(project);
	mkdirSync(join(project, ".git"));
	writeFileSync(join(project, "printed.txt"), printed);
	writeFileSync(join(project, "print.sh"), "while IFS= read -r line || [ -n \"$line\" ]; do echo \"$line\"; sleep 0.05; done < printed.txt\n");
	writeFileSync(join(project, ".env"), `PORT=3000\nADMIN_PASSWORD=${secrets.env}\n`);
	const file = join(home, "on");
	if (on) writeFileSync(file, "");

	const screen = new headless.Terminal({ cols, rows: 45, allowProposedApi: true, scrollback: 2000 });
	const readable = new Set<string>();
	const seen = new Set<string>();
	const shown = () => {
		const buffer = screen.buffer.active;
		return Array.from({ length: buffer.length }, (_, row) => buffer.getLine(row)!.translateToString(true));
	};
	const look = () => {
		// Rows are joined too, for a secret that wraps.
		const rows = shown();
		const text = `${rows.join("\n")}\n${rows.map((row) => row.trim()).join("")}`;
		for (const wanted of ordinary) if (text.includes(wanted)) seen.add(wanted);
		for (const [name, secret] of Object.entries(secrets)) {
			for (let at = 0; at + 8 <= secret.length; at++) if (text.includes(secret.slice(at, at + 8))) readable.add(name);
		}
	};
	let pending = Promise.resolve();
	const terminal = new Bun.Terminal({
		cols,
		rows: 45,
		data(_terminal, data) {
			const chunk = data.slice();
			pending = pending.then(() => new Promise<void>((done) => screen.write(chunk, () => (look(), done()))));
		},
	});
	screen.onData((answer: string) => terminal.write(answer));
	const root = resolve(import.meta.dir, "..");
	const pi = Bun.spawn(
		[process.env.PI_BIN ?? "pi", "--no-extensions", "-e", join(root, "src/index.ts"), "-e", join(root, "test/scripted-model.ts"), "--model", "scripted/scripted", "--no-session", "--offline", "--approve", "go"],
		{ cwd: project, terminal, env: { ...process.env, PI_CODING_AGENT_DIR: join(home, "agent"), PI_STREAM_SWITCH: file, TERM: "xterm-256color" } },
	);
	const end = Date.now() + 40_000;
	while (Date.now() < end && !seen.has("ALL DONE")) await Bun.sleep(50);
	await Bun.sleep(300);
	await pending;
	// On its way out Pi prints the conversation again, below the shell prompt.
	pi.kill();
	await pi.exited;
	await Bun.sleep(300);
	await pending;
	terminal.close();
	return { readable: [...readable].sort(), seen: ordinary.filter((text) => seen.has(text)) };
}

for (const cols of [80, 120]) {
	test(`${cols} columns: no secret can be read at any moment, and the rest can`, async () => {
		const { readable, seen } = await run(true, cols);
		expect(readable).toEqual([]);
		expect(seen).toEqual(ordinary);
	}, 60_000);
}

test("with stream mode off, this test does see every secret", async () => {
	const { readable } = await run(false, 120);
	expect(readable).toEqual(Object.keys(secrets).sort());
}, 60_000);
