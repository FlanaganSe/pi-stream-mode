import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isSensitiveCommand, isSensitivePath, Masker } from "../src/mask.ts";
import { hideParts } from "../src/parts.ts";

const random = (length: number) =>
	[...crypto.getRandomValues(new Uint8Array(length))]
		.map((byte) => "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"[byte % 56])
		.join("");
/** What can be read on screen, without colours and cursor moves. */
const seen = (shown: string) => shown.replace(/\x1b\[[\d;?]*[A-Za-z]/g, "");
const dots = (length: number) => "•".repeat(length);

const labelled: [string, (secret: string) => string][] = [
	["GitHub token", (s) => `remote: ghp_${s}`],
	["Stripe key", (s) => `using sk_live_${s} now`],
	["Anthropic key", (s) => `sk-ant-api03-${s}`],
	["env line", (s) => `BETTER_AUTH_SECRET=${s}`],
	["env line with a suffix", (s) => `STRIPE_SECRET_KEY_LIVE="${s}"`],
	["JSON", (s) => `{"clientSecret": "${s}"}`],
	["code", (s) => `const password = '${s}';`],
	["database address", (s) => `postgres://owner:${s}@ep-x.neon.tech/db`],
	["address with a login", (s) => `https://me:${s}@example.com/x`],
	["bearer header", (s) => `Authorization: Bearer ${s}9`],
	["sentence", (s) => `the password is ${s}7`],
	["no label", (s) => s],
];

for (const [name, write] of labelled) {
	test(`covers a secret: ${name}`, () => {
		for (let round = 0; round < 50; round++) {
			const secret = random(36) + "a7B8c9";
			const line = write(secret);
			for (const shown of [new Masker().text(line), new Masker().terminal(line)]) {
				expect(shown).toBe(line.replace(secret, "•".repeat(secret.length)).replace(/ghp_|sk_live_|sk-ant-api03-|(?<=•)[79]$/g, (part) => "•".repeat(part.length)));
			}
		}
	});
}

test("a key is covered while it is still being written", () => {
	const key = `ghp_${random(36)}`;
	for (let length = 5; length <= key.length; length++) {
		expect(new Masker().terminal(key.slice(0, length))).toBe(dots(length));
	}
});

test("a secret is found through colours, and the colours stay", () => {
	const secret = random(36);
	const shown = new Masker().terminal(`\x1b[2mAPI_KEY=\x1b[0m\x1b[31m${secret.slice(0, 9)}\x1b[7m${secret.slice(9)}\x1b[0m ok`);
	expect(seen(shown)).toBe(`API_KEY=${dots(36)} ok`);
	expect(shown).toContain("\x1b[7m");
});

test("a known secret is covered when it wraps, and when only one of its rows is drawn again", () => {
	const masker = new Masker();
	const secret = `ghp_${random(36)}`;
	masker.learn(`token ${secret}`);
	const rows = `\x1b[4;1H\x1b[2K│ ${secret.slice(0, 15)} │\x1b[5;1H\x1b[2K│ ${secret.slice(15)} │`;
	expect(seen(masker.terminal(rows))).toBe(`│ ${dots(15)} ││ ${dots(25)} │`);
	expect(seen(masker.terminal(`\x1b[5;1H│ ${secret.slice(15)} │`))).toBe(`│ ${dots(25)} │`);
});

test("a key nobody has seen before is covered on both rows when it wraps", () => {
	const masker = new Masker();
	const secret = `ghp_${random(35)}7`;
	const rows = `\x1b[4;1H\x1b[2K my key ${secret.slice(0, 20)}  \x1b[5;1H\x1b[2K ${secret.slice(20)}`;
	expect(seen(masker.terminal(rows))).toBe(` my key ${dots(20)}   ${dots(20)}`);
	expect(seen(masker.terminal(`\x1b[5;1H ${secret.slice(20)}`))).toBe(` ${dots(20)}`);
});

test("an ordinary row below a key stays readable", () => {
	expect(new Masker().terminal(`key ghp_${random(36)}\n2 pass`)).toBe(`key ${dots(40)}\n2 pass`);
});

test("values in env files are covered anywhere, ordinary settings are not", () => {
	const masker = new Masker();
	masker.learnEnv('NODE_ENV=development\nPORT=3000\nexport ADMIN_PASSWORD="correct horse!battery"\nDATABASE_URL=postgres://u:pl4inpass@db.example.com/app\n');
	expect(masker.text("horse!battery and pl4inpass")).not.toMatch(/battery|pl4inpass/);
	expect(masker.text("development on port 3000, db.example.com")).toBe("development on port 3000, db.example.com");
});

test("passwords in env files that are a phrase or short are covered too", () => {
	const masker = new Masker();
	masker.learnEnv('ADMIN_PASSWORD="red fox hides here"\nDB_PASSWORD=Ab7!xyz\n');
	expect(masker.text("login with red fox hides here, pw Ab7!xyz")).toBe("login with ••• ••• ••••• ••••, pw •••••••");
	expect(masker.text("a red fox")).toBe("a red fox");
});

test("a private key is covered, also when its end is missing", () => {
	const row = random(64);
	expect(new Masker().text(`-----BEGIN PRIVATE KEY-----\n${row}\n`)).toBe(`-----BEGIN PRIVATE KEY-----\n${"•".repeat(64)}\n`);
});

test("pictures are dropped and titles are covered; the clipboard is left alone", () => {
	const key = `ghp_${random(36)}`;
	const masker = new Masker();
	expect(masker.terminal("a\x1b_Ga=T,f=100;AAAA\x1b\\b\x1b]1337;File=inline=1:AAAA\x07c")).toBe("abc");
	expect(masker.terminal(`\x1b]0;${key}\x07`)).not.toContain(key);
	expect(masker.terminal(`\x1b]52;c;${key}\x07`)).toContain(key);
	expect(masker.terminal(`\x1b]7501;state=error:app=pi:msg=${btoa(key)}\x1b\\`)).toBe("\x1b]7501;state=error:app=pi\x1b\\");
	const resume = "\x1b]7577;v=1;sig=9a8b7c6d5e4f30219a8b7c6d5e4f30219a8b7c6d5e4f30219a8b7c6d5e4f3021\x07";
	expect(masker.terminal(resume)).toBe(resume);
});

test("ordinary code and output stay readable", () => {
	const text = `import { tokenize } from "./token";
const apiKey = process.env.API_KEY;
type Login = { password: string; token: string };
API_KEY=$API_KEY bun run dev
commit fd6318a merged feat/issue-123-fix-login into main
claude-sonnet-5-6 gpt-6.3-astra 2026-12-30T17:23:50Z pi-coding-agent@1.12.0 git@github.com:me/app.git
/Users/me/worktrees/my-app/design/round-5/b http://localhost:4173/a?b=1 x86_64-apple-darwin27.3.0
redis://localhost:6379 http://localhost:3000/sign-in
src/application/a-long-file-name-for-the-results-page.test.ts
const updateMarkdownTransformerRegistration = 1;
input tokens: 2100, key: value, Basic usage of the API
sk-learn, npm_config_cache, re_render
--- a//var/folders/zz/a1b2c3d4e5f6g7h8j9k0m1n2p3q4r5/T/x.ts
error code 1234, VS Code 2026, port 3000 ok, exp: 3600, 10.0.0.4, pi-coding-agent@1.12.0, 2026-12-30, ES2022, 100 200 300 ms
password: z.string().min(8), SENTRY_AUTH_TOKEN is not set, OAuth2PasswordBearer, arn:aws:lambda:us-east-1:123456789012:function:my-api`.replace("--- a/", "");
	expect(new Masker().text(text)).toBe(text);
	expect(new Masker().terminal(text)).toBe(text);
});

test("files that hold secrets are recognised", () => {
	for (const path of [".env", "app/.env.local", ".dev.vars", "/x/.ssh/config", "server.pem", "auth.json", "client_secret.json", ".npmrc"])
		expect(isSensitivePath(path)).toBe(true);
	for (const path of ["src/env.ts", "app/routes/sign-in.tsx", "docs/environment.md", "keys.ts"]) expect(isSensitivePath(path)).toBe(false);
});

const LETTERS = "abcdefghijklmnopqrstuvwxyz";
const unlabelled: [string, string, number, number][] = [
	["32 hex characters", "0123456789abcdef", 32, 0.99],
	["24 small letters and digits", LETTERS + "0123456789", 24, 0.95],
	["24 mixed", LETTERS + LETTERS.toUpperCase() + "0123456789", 24, 0.9],
	["40 mixed", LETTERS + LETTERS.toUpperCase() + "0123456789", 40, 0.97],
];
for (const [name, alphabet, length, wanted] of unlabelled) {
	test(`covers nearly every new key with no label: ${name}`, () => {
		let covered = 0;
		for (let round = 0; round < 2000; round++) {
			const key = [...crypto.getRandomValues(new Uint32Array(length))].map((n) => alphabet[n % alphabet.length]).join("");
			if (!new Masker().text(`primary ${key} ok`).includes(key)) covered++;
		}
		expect(covered / 2000).toBeGreaterThan(wanted);
	});
}

test("a key after a written-out line break is covered", () => {
	const key = random(12) + "a7";
	expect(new Masker().text(`{"log":"start\\nADMIN_PASSWORD=${key}\\nend"}`)).not.toContain(key);
});

const inPlace: [string, () => [string, string]][] = [
	["escaped JSON", () => { const key = random(14); return [`{"b":"{\\"password\\":\\"${key}\\"}"}`, key]; }],
	["command-line option", () => { const key = random(12); return [`deploy --token ${key} --yes`, key]; }],
	["web address", () => { const key = random(14); return [`GET /callback?code=${key}&state=1`, key]; }],
	["YAML password made of words", () => ["  password: correct-horse-battery\n  user: sam", "correct-horse-battery"]],
	["login option", () => ["curl -u alice:CrimsonFalcon https://x.example", "CrimsonFalcon"]],
	["basic header", () => ["Authorization: Basic dXNlcjpwYXNz", "dXNlcjpwYXNz"]],
	["Slack webhook", () => { const key = random(24); return [`https://hooks.slack.com/services/T00000000/B00000000/${key}`, key]; }],
	["SendGrid", () => { const key = `SG.${random(22)}.${random(43)}`; return [`using ${key}`, key]; }],
	["Google refresh token", () => { const key = `1//0f${random(90)}`; return [`got ${key}`, key]; }],
	["Azure", () => { const key = `${random(40)}/${random(20)}+${random(24)}==`; return [`AccountKey=${key};EndpointSuffix=core`, key]; }],
];
for (const [name, write] of inPlace) {
	test(`covers a secret in place: ${name}`, () => {
		for (let round = 0; round < 50; round++) {
			const [line, key] = write();
			const shown = new Masker().text(line);
			for (let at = 0; at + 8 <= key.length; at++) expect(shown).not.toContain(key.slice(at, at + 8));
		}
	});
}

test("email addresses are covered, and their parts stay readable elsewhere", () => {
	const masker = new Masker();
	masker.learn("Author: Sam <sam@example.com>");
	expect(masker.text("Author: Sam <sam.p+x@mail.example.com>, see example.com")).toBe(`Author: Sam <${dots(24)}>, see example.com`);
});

test("ordinary words inside a known secret stay readable; its start and end do not", () => {
	const masker = new Masker();
	masker.remember("x9-my-password-is-long-7q");
	expect(masker.text("the password is long")).toBe("the password is long");
	expect(masker.text("x9-my-p")).toBe(dots(7));
	masker.remember("/Users/sam/.config/token");
	expect(masker.text("/Users/sam/dev")).toBe("/Users/sam/dev");
});

test("the start of a key at the end of a reply that is still being written is covered", () => {
	expect(new Masker().text("Your new key is k7f2q")).toBe("Your new key is k7f2q");
	expect(new Masker().text("Your new key is k7f2qx")).toBe(`Your new key is ${dots(6)}`);
});

test("long rows don't stall the terminal", () => {
	const started = performance.now();
	for (const row of ["_", "A", "a1", "password", "a.", "x@", "a-", "://a", "1/", "\\", "--a", "?a.", "-u a"]) new Masker().text(row.repeat(20000));
	expect(performance.now() - started).toBeLessThan(1500);
});

test("commands that carry a password or a query are known, and others are shown", () => {
	for (const command of ["mysql -pTulip shop", "psql -c \"select * from users\"", "sshpass -p x ssh a", "docker login -p x", "DB_PW=x ./run", "gh secret set NAME --body x", "curl -u me:x https://a.example", "bunx wrangler d1 execute shop"]) expect([command, isSensitiveCommand(command)]).toEqual([command, true]);
	for (const command of ["bun test src/password-reset.test.ts", "git commit -m 'Add password reset'", "cat .env", "ls ~/Documents", "fnox list", "curl https://a.example"]) expect([command, isSensitiveCommand(command)]).toEqual([command, false]);
});

test("card, bank, phone, social security and code numbers are covered, also while they are being written", () => {
	const digits = (length: number) => [...crypto.getRandomValues(new Uint8Array(length))].map((n) => n % 10).join("");
	for (let round = 0; round < 50; round++) {
		const start = `4${digits(14)}`;
		// The last digit is the one that makes the Luhn sum end in 0.
		const sum = [...start].reduce((total, char, i) => total + (i % 2 ? +char : +char > 4 ? +char * 2 - 9 : +char * 2), 0);
		const card = `${start}${(10 - (sum % 10)) % 10}`.replace(/(\d{4})(?=\d)/g, "$1 ");
		expect(new Masker().text(`card ${card} ok`)).toBe(`card ${card.replace(/\d/g, "•")} ok`);
		for (let length = 11; length <= card.length; length++) expect(new Masker().text(card.slice(0, length).trim())).not.toMatch(/\d/);
	}
	const seen = (text: string) => new Masker().text(text);
	expect(seen("IBAN GB82 WEST 1234 5698 7654 32 ok")).toBe("IBAN •••• •••• •••• •••• •••• •• ok");
	expect(seen("call (415) 555-0134 or +44 20 7946 0958 now")).not.toMatch(/\d/);
	expect(seen("SSN 219-09-9999, sign-in code 482913, your PIN is 4821 today")).not.toMatch(/\d/);
	expect(seen("from 203.0.113.9 to 192.168.1.4")).toBe("from ••••••••••• to 192.168.1.4");
	expect(seen("mail jane.doe@acme")).toBe("mail •••••••••••••");
});

// The extension itself, with Pi's side made up.
const folder = mkdtempSync(join(tmpdir(), "stream-mode-"));
const file = join(folder, "on");
process.env.PI_STREAM_SWITCH = file;
afterEach(() => rmSync(file, { force: true }));

async function load() {
	const { default: extension } = await import("../src/index.ts");
	const handlers: Record<string, (event: any, ctx?: any) => any> = {};
	let resolver: any;
	let markdown: any;
	extension({
		on: (name: string, handler: any) => (handlers[name] = handler),
		registerMarkdownTransformer: (transform: any) => (markdown = (text: string, messageType = "assistant") => transform(text, { messageType })),
		registerToolRenderer: (r: any) => (resolver = r),
		registerCommand() {},
	} as any);
	return { handlers, resolver, markdown };
}
const base = { renderCall: (args: any) => ({ render: () => [JSON.stringify(args)] }), renderResult: (r: any) => ({ render: () => [r.content[0].text] }) };
const draw = (component: any) => component.render(200).join("\n");
const result = { content: [{ type: "text", text: "plain words nobody could recognise as private" }] };

test("on: commands and edits show with secrets covered; output, sensitive commands and env files stay hidden", async () => {
	writeFileSync(file, "");
	const { resolver, handlers } = await load();
	const bash = resolver("bash", () => base);
	const key = `ghp_${random(36)}`;
	const call = (command: string, argsComplete = true) => draw(bash.renderCall({ command }, {}, { args: { command }, argsComplete }));
	expect(call(`curl -H ${key} x`)).toBe(JSON.stringify({ command: `curl -H ${dots(40)} x` }));
	expect(call("bun te", false)).toBe("bash");
	expect(JSON.parse(call(["cat <<E", ..."abcdefgh"].join("\n"))).command.split("\n")).toEqual(["cat <<E", "a", "b", "c", "… 5 more lines"]);

	const output = (text: string, command = "./run", isPartial = false) =>
		draw(bash.renderResult({ content: [{ type: "text", text }] }, { isPartial }, {}, { args: { command }, argsComplete: true }));
	expect(output(`2 pass\nkey ${key}`)).toBe("done · 2 lines hidden");
	expect(output("2 pass\nTulip-Har", "./run", true)).toBe("running · output hidden");
	expect(call("mysql -pTulip shop")).toBe("$ command hidden");

	// Reopened after /reload: nothing was learned from the event, only drawn.
	const reopened = await load();
	const secret = "Tulip-Harbor-42";
	expect(draw(reopened.resolver("read", () => base).renderResult({ content: [{ type: "text", text: `PASSWORD=${secret}` }] }, {}, {}, { args: { path: "notes.txt" } }))).toBe("done · 1 line hidden");
	expect(reopened.markdown(`login with ${secret} today`)).toBe(`login with ${dots(15)} today`);

	expect(reopened.markdown("the password is tulip", "assistant-thinking")).toBe("thinking · hidden");

	const edit = resolver("edit", () => base);
	const drawn = (path: string, argsComplete = true) => draw(edit.renderCall({ path, newText: "visible" }, {}, { args: { path }, argsComplete }));
	expect(drawn("src/a.ts")).toContain("visible");
	expect(drawn(".env.local")).toBe("edit · .env.local");
	expect(drawn("src/a.ts", false)).toBe("edit");
	// The diff has rows from the file, and Pi wraps them after this.
	const card = "4111 1111 1111 1111";
	const line = { text: `+ card ${card}`, setText: (text: string) => (line.text = text) };
	resolver("edit", () => ({ renderCall: () => ({ children: [line], render: () => [] }) })).renderCall({ path: "a.ts" }, {}, { args: { path: "a.ts" }, argsComplete: true });
	expect(line.text).toBe(`+ card ${card.replace(/\d/g, "•")}`);
	// A tool Pi has no renderer for would otherwise be drawn in full.
	expect(draw(resolver("mcp__x__y", () => undefined).renderResult(result, {}, {}, { args: {} }))).toBe("done · 1 line hidden");

	const event = { systemPromptOptions: { sections: {} as Record<string, string> } };
	handlers.before_agent_start!(event);
	expect(event.systemPromptOptions.sections["stream-mode"]).toContain("broadcast live");
	expect(handlers.user_bash!({}).result.output).toContain("Not run");
});

test("Pi has every part that is hidden, and a hidden list only takes the keys that close it", async () => {
	const Pi = await import("@earendil-works/pi-coding-agent");
	const { SessionSelectorComponent, UserMessageSelectorComponent, initTheme } = Pi;
	let on = true;
	expect(hideParts(() => on)).toEqual([]);
	// A second time, as after /reload.
	expect(hideParts(() => on)).toEqual([]);
	for (const name of ["TreeSelectorComponent", "SessionSelectorComponent", "UserMessageSelectorComponent", "LoginDialogComponent", "BashExecutionComponent", "CustomMessageComponent", "FooterComponent"]) {
		expect((Pi as any)[name].prototype.render.call(null, 80).join("")).toMatch(/hidden|^$/);
	}
	initTheme();
	let picked = 0;
	const messages = new UserMessageSelectorComponent([{ id: "1", text: "first" }], () => picked++, () => {}).getMessageList();
	messages.handleInput("\r");
	expect(picked).toBe(0);
	// Without a list to act on, a key that gets through throws.
	const press = (key: string) => () => SessionSelectorComponent.prototype.handleInput.call(null as any, key);
	for (const key of ["\x04", "\r", "a", "\x1b[100;5u", "\x1b[27;5;100~"]) expect(press(key)).not.toThrow();
	for (const key of ["\x1b", "\x03", "\x1b[27u", "\x1b[99;5u"]) expect(press(key)).toThrow();
	on = false;
	expect(press("a")).toThrow();
	messages.handleInput("\r");
	expect(picked).toBe(1);
});

test("off: everything is Pi's own", async () => {
	const { resolver, handlers } = await load();
	const bash = resolver("bash", () => base);
	expect(draw(bash.renderResult(result, {}, {}, {}))).toBe(result.content[0]!.text);
	expect(resolver("x", () => undefined).renderCall).toBeUndefined();
	expect(handlers.user_bash!({})).toBeUndefined();
	const event = { systemPromptOptions: { sections: {} } };
	handlers.before_agent_start!(event);
	expect(event.systemPromptOptions.sections).toEqual({});
});

test("values that are ordinary words, such as a default password, stay readable, and env values are never forgotten", () => {
	const masker = new Masker();
	masker.learnEnv("DB_PASSWORD=postgres\nADMIN_PASSWORD=tulip-harbor\n");
	for (let i = 0; i < 2500; i++) masker.remember(random(24));
	expect(masker.text("postgres, login with tulip-harbor")).toBe(`postgres, login with ${dots(12)}`);
});
