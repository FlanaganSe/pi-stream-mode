/**
 * Finds secrets in text and covers them with dots of the same width, so the layout doesn't move.
 * No Pi imports, so the tests can run it directly.
 */

const DOT = "•";
/** Shortest start or end of a known secret that is still covered, for one that wraps onto another row. */
const FRAGMENT = 6;
/** A piece from the middle has to be longer: a short one is often an ordinary word. */
const MIDDLE = 16;
const MAX_KNOWN = 2000;

type Range = [start: number, end: number];

/** Each pattern covers its named group `s`, or the whole match. A key is covered from its first letters. */
const PATTERNS: RegExp[] = [
	// Prefixes that always mean a key.
	/(?<![A-Za-z0-9])(?:gh[oprsu]_|github_pat_|glpat-|sk-(?:proj|svcacct|admin|ant|or)-|[rs]k_(?:live|test)_|whsec_|xox[a-z]-|xapp-|AIza|GOCSPX-|ya29\.|npg_|napi_|re_(?=\w*\d)|cf(?:k|ut|at)_|SG\.(?=[\w-]{16})|1\/\/0(?=[\w-]{16})|npm_(?=\w*\d)|hf_(?=\w*\d))[A-Za-z0-9_+/=.~-]+/g,
	/(?<![A-Za-z0-9])sk-(?=[A-Za-z_-]*\d)[A-Za-z0-9_-]{8,}/g,
	/(?<![A-Za-z0-9])(?:AKIA|ASIA)[A-Z0-9]{4,}/g,
	/(?<![A-Za-z0-9])eyJ[A-Za-z0-9_-]{6,}(?:\.[A-Za-z0-9_-]*)*/g,
	// UPPER_CASE names, as in env files. References to a variable are not values.
	/(?<![A-Za-z0-9])[A-Z0-9_]{0,64}(?:KEY|SECRET|TOKEN|PASSWORD|PASSWD|PASS|PWD|CREDENTIALS?|DSN|SALT)(?:_[A-Z0-9]+)?[ \t]*["']?[ \t]*[:=][ \t]*["'`]?(?!\$|<|\{|process\.|import\.|env\.|string\b|undefined\b|null\b)(?<s>[^\s"'`,;•]+)/g,
	// Lower-case and camelCase names: a quoted value, a long one, or one with a digit in it.
	/(?:password|passwd|passphrase|secret|token|api[_-]?key|(?:access|account|private)[_-]?key)[ \t]*["']?[ \t]*(?:[:=]|\bis\b)[ \t]*(?:["'`](?!\$|<)(?<s>[^\s"'`•]+)|(?<t>(?=[^\s"'`,;()]*\d)[^\s"'`,;()•]{6,}|[^\s"'`,;()•]{30,}))/gi,
	// A password made of words, when it ends the row, as in YAML.
	/pass(?:word|wd|phrase)["']?[ \t]*:[ \t]+(?!string\b)(?<s>[^\s"'`,;(){}<>•]{6,})[ \t]*$/gim,
	// Command-line options and addresses.
	/--[\w-]{0,40}(?:password|passwd|token|secret|api-key)(?:=|[ \t]+)["']?(?![-$<])(?<s>[^\s"'`•]{6,})/gi,
	/[?&][\w.-]{0,40}(?:code|key|sig|signature|token|secret|auth)=(?![$<{])(?<s>[^\s&"'`•]{8,})/gi,
	/\bhooks\.slack\.com\/services\/(?<s>[\w/]+)/g,
	/(?:^|\s)(?:-u|--user)[ \t=]+["']?[^\s:"']+:(?<s>[^\s"'`•]+)/g,
	/\bAuthorization["']?[ \t]*:[ \t]*["']?(?:Bearer|Basic|token)[ \t]+(?![$<{])(?<s>[^\s"'`,;•]{6,})/gi,
	/\b(?:Bearer|Basic)[ \t]+(?!\$|<)(?<s>(?=[A-Za-z0-9_+/=.~-]*[\d=])[A-Za-z0-9_+/=.~-]{6,})/g,
	// Passwords inside addresses.
	/\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?):\/\/[^\s:/@]*:(?!\d{1,5}(?:[/\s"']|$))(?<s>[^\s@"'`]+)/g,
	/\bhttps?:\/\/[^\s:/@]+:(?<s>[^\s@/"'`]+)@/g,
	// Private keys, also when the end is missing.
	/-----BEGIN [A-Z ]*PRIVATE KEY-----(?<s>[\s\S]*?)(?=-----END|$)/g,
];

const LONG_WORD = /(?<![A-Za-z0-9_+/-])[A-Za-z0-9_+/-]{16,}/g;

/**
 * Whether a long word with no label looks like a key: letters and digits keep taking turns, or capitals,
 * small letters and digits do. Commit hashes and ids look the same and are covered too, which costs a
 * viewer nothing. Names in code and paths have longer runs of small letters.
 */
export function looksRandom(word: string): boolean {
	const count = (pattern: RegExp) => word.match(pattern)?.length ?? 0;
	const mixed = /\d/.test(word) && count(/[A-Z]/g) >= 2 && count(/[a-z]/g) >= 2;
	const turns = count(/[a-z](?=[A-Z\d])|[A-Z](?=[a-z\d])|\d(?=[A-Za-z])/g) / word.length;
	if (mixed && (!/[a-z]{5}/.test(word) || (word.length >= 24 && turns > 0.4))) return true;
	// The slash in a path is not part of a key.
	return !/[/+]/.test(word) && count(/\d[_-]*(?=[A-Za-z])|[A-Za-z][_-]*(?=\d)/g) >= 4;
}

/** Covered, but not remembered: these are not secrets, and their parts are ordinary words. */
const ONLY_COVERED: RegExp[] = [
	// Email addresses, but not the login in a web address.
	/(?<![\w.+-]|:\/\/\S{0,200})(?!git@)[\w.+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.){1,8}[A-Za-z]{2,}(?![\w-])/g,
	// The last word of a reply that is still being written may be the start of a key.
	/(?<![A-Za-z0-9_-])(?=[A-Za-z_-]*\d)(?=[\d_-]*[A-Za-z])[A-Za-z0-9_-]{6,}$/g,
];

/** Names in env files whose value is worth remembering. */
const SECRET_NAME = /KEY|SECRET|TOKEN|PASS|PWD|CREDENTIAL|DSN|SALT|AUTH|PRIVATE/i;

/** Files whose contents are never shown, not even as a diff. */
const SENSITIVE_PATH =
	/(?:^|\/)(?:\.env(?:[.-][^/]*)?|\.dev\.vars[^/]*|\.neon|\.npmrc|\.netrc|\.pgpass|auth\.json|mcp-auth\.json|id_[a-z0-9]+|[^/]*(?:credential|secret)[^/]*|[^/]*\.(?:pem|key|p8|p12|pfx|jks|keystore|tfvars|tfstate))$|(?:^|\/)\.(?:ssh|aws|gnupg|kube)\//i;

export const isSensitivePath = (path: string) => SENSITIVE_PATH.test(path);

/**
 * Commands whose output stays hidden. They print passwords that look like ordinary words, other people's
 * data, or private files, and nothing can recognise those.
 */
const SENSITIVE_COMMAND =
	/(?:^|[\s/'"=(])\.env\b|\.dev\.vars|\bprintenv\b|(?:^|[;&|(]\s*)(?:env|set|export)\s*(?:$|[;&|)])|\bfnox\b|\bbw(?:-agents)?\b|\bop\s+(?:read|item|run|inject)|\bsops\b|\bvault\b|\bsecurity\s|keychain|secret|passw|credential|\bauth\s+token\b|print-(?:api-key|bearer-token)|with-decryption|\bconfig\s+view\b|\bterraform\s+output\b|\.(?:ssh|aws|gnupg|kube|netrc|npmrc|pgpass|pem|p8|p12)\b|auth\.json|\b(?:psql|sqlite3|mysql|redis-cli)\b|\bd1\s+execute|(?:~|\/(?:Users|home)\/[^/\s]+|\$HOME)\/(?:Library|Documents|Desktop|Downloads)/i;

export const isSensitiveCommand = (command: string) => SENSITIVE_COMMAND.test(command);

export class Masker {
	private known = new Set<string>();
	/** All known secrets in one string, each between two NULs, so a piece of any of them is a single search. */
	private haystack = "";

	/** Remember a value, so that it is covered wherever it shows up, whole or wrapped. */
	remember(value: string, shortest = 8) {
		// A password may be a phrase: its words alone are ordinary, all of them together are not.
		const phrase = /[^\S\n]/.test(value) && !value.includes("\n") ? [value.trim()] : [];
		for (const part of [...phrase, ...value.split(/\s+/)]) {
			if (part.length < shortest || part.includes(DOT) || this.known.has(part)) continue;
			// A setting such as TOKEN_FILE=/Users/me/token is a path, not a secret.
			if (/^(?:~|\.{0,2})\/[\w.-]+\//.test(part) && !looksRandom(part)) continue;
			if (this.known.size >= MAX_KNOWN) this.known.delete(this.known.values().next().value as string);
			this.known.add(part);
			this.haystack = `\0${[...this.known].join("\0")}\0`;
		}
	}

	/** Remember every secret in this text. */
	learn(text: string) {
		for (const [start, end] of this.byPattern(text)) {
			const value = text.slice(start, end);
			// An ordinary word after "password:" is covered there, but not everywhere else.
			if (/\d/.test(value) || value.length >= 16) this.remember(value);
		}
	}

	/** Remember the secrets in an env file. */
	learnEnv(source: string) {
		for (const line of source.split(/\r?\n/)) {
			const match = /^\s*(?:export\s+)?([\w.]+)\s*=\s*(.*)$/.exec(line);
			if (!match) continue;
			const value = match[2]!.trim().replace(/^(["'`])(.*)\1.*$/, "$2");
			// Short ones only with a digit or a sign in them, or an ordinary word would be covered everywhere.
			if (SECRET_NAME.test(match[1]!)) this.remember(value, /[^A-Za-z]/.test(value) ? 6 : 8);
			else this.learn(value);
		}
	}

	private byPattern(source: string): Range[] {
		// Text inside JSON or code: the n of a written-out \n would hide where a key starts, and \" where it ends.
		const text = source.replace(/\\{1,8}([nrt"'])/g, (escape, char) => (/["']/.test(char) ? char : " ").padStart(escape.length));
		const ranges: Range[] = [];
		for (const pattern of PATTERNS) {
			for (const match of text.matchAll(pattern)) {
				const value = match.groups?.s ?? match.groups?.t;
				const offset = value === undefined ? 0 : match[0].lastIndexOf(value);
				const start = match.index + offset;
				ranges.push([start, start + (value ?? match[0]).length]);
			}
		}
		for (const word of text.matchAll(LONG_WORD)) {
			if (word[0][0] !== "/" && looksRandom(word[0])) {
				ranges.push([word.index, word.index + word[0].length]);
				continue;
			}
			// In a path or an address, such as a webhook, only the parts that look like a key. The Mac's folder for
			// temporary files has a random name too, and shows up everywhere.
			const path = word[0].replace(/^(?:\/private)?\/var\/folders\/\w+\/\w+/, (folder) => "/".repeat(folder.length));
			for (const part of path.matchAll(/[^/+]{16,}/g)) {
				if (looksRandom(part[0])) ranges.push([word.index + part.index, word.index + part.index + part[0].length]);
			}
		}
		return ranges;
	}

	private find(text: string): Range[] {
		const ranges = this.byPattern(text);
		for (const pattern of ONLY_COVERED) {
			for (const match of text.matchAll(pattern)) ranges.push([match.index, match.index + match[0].length]);
		}
		if (!this.haystack) return ranges;
		for (const secret of this.known) {
			for (let at = text.indexOf(secret); at !== -1; at = text.indexOf(secret, at + secret.length)) {
				ranges.push([at, at + secret.length]);
			}
		}
		for (const piece of text.matchAll(/[A-Za-z0-9_+/.~-]+/g)) {
			if (piece[0].length >= FRAGMENT && this.isPiece(piece[0])) {
				ranges.push([piece.index, piece.index + piece[0].length]);
			}
		}
		return ranges;
	}

	private isPiece(text: string): boolean {
		if (text.length >= MIDDLE) return this.haystack.includes(text);
		return this.haystack.includes(`\0${text}`) || this.haystack.includes(`${text}\0`);
	}

	/** A secret at the end of a row may go on in the next one, as when a key is pasted in the prompt. */
	private withNextRow(rows: string, ranges: Range[]): Range[] {
		const more: Range[] = [];
		for (const [start, end] of ranges) {
			const next = /^[ │|]*\n[\s│|]*(?=[A-Za-z_+/=.~-]*\d)([A-Za-z0-9_+/=.~-]{6,})/.exec(rows.slice(end, end + 1024));
			if (!next) continue;
			const from = end + next[0].length - next[1]!.length;
			more.push([from, from + next[1]!.length]);
			// The next row may later be drawn on its own.
			if (end - start >= 8) this.remember(rows.slice(start, end) + next[1]);
		}
		return [...ranges, ...more];
	}

	/** Plain text or Markdown. */
	text(text: string): string {
		const chars = text.split("");
		for (const [start, end] of this.find(text)) {
			for (let i = start; i < end; i++) if (!/\s/.test(chars[i]!)) chars[i] = DOT;
		}
		return chars.join("");
	}

	/**
	 * What is about to be written to the terminal. Colours inside a secret don't hide it from the
	 * search; moving the cursor ends a row. Pictures are dropped, because text in them can't be checked.
	 */
	terminal(data: string): string {
		const escape = /\x1b(?:\[[0-?]*[ -/]*[@-~]|[\]_P^X][\s\S]*?(?:\x07|\x1b\\)|[ -/]*[0-Z\\-~])/g;
		const out: string[] = [];
		/** For each character of `plain`, its place in `out`; -1 where a row was ended. */
		const places: number[] = [];
		let plain = "";
		const add = (chunk: string) => {
			for (const char of chunk.split("")) {
				places.push(out.length);
				out.push(char);
				plain += char;
			}
		};
		let from = 0;
		for (const match of data.matchAll(escape)) {
			add(data.slice(from, match.index));
			from = match.index + match[0].length;
			const sequence = match[0];
			if (/^\x1b\[[\d;:]*m$/.test(sequence) || sequence.startsWith("\x1b]8;")) {
				out.push(sequence);
				continue;
			}
			if (sequence.startsWith("\x1b_G") && !/^\x1b_G[^;]*a=d/.test(sequence)) continue;
			if (sequence.startsWith("\x1b]1337;")) continue;
			if (/^\x1b\](?:0|1|2|9|99|777);/.test(sequence)) out.push(this.text(sequence)); // titles and notifications
			// The status Rex shows. Its message is encoded, so it is left out. Other sequences are not for reading,
			// such as the signed one Rex uses to resume a session.
			else out.push(sequence.startsWith("\x1b]7501;") ? sequence.replace(/[:;]msg=[^:;\x07\x1b]*/, "") : sequence);
			places.push(-1);
			plain += "\n";
		}
		add(data.slice(from));
		for (const [start, end] of this.withNextRow(plain, this.find(plain))) {
			for (let i = start; i < end; i++) {
				const place = places[i]!;
				if (place !== -1 && !/\s/.test(plain[i]!)) out[place] = DOT;
			}
		}
		return out.join("");
	}
}
