/**
 * Hides the parts of Pi that extensions have no setting for. Each shows text that nobody can recognise as private:
 * other sessions, whole commands, what extensions print, and folder and branch names. They are hidden where Pi draws
 * them, because there are many ways to open them.
 */
import * as Pi from "@earendil-works/pi-coding-agent";

const HIDDEN: Record<string, string[]> = {
	TreeSelectorComponent: ["Session tree · hidden while streaming · Esc to close"],
	SessionSelectorComponent: ["Sessions · hidden while streaming · Esc to close"],
	UserMessageSelectorComponent: ["Messages · hidden while streaming · Esc to close"],
	LoginDialogComponent: ["Login · hidden while streaming · Esc to close"],
	BashExecutionComponent: ["! command · hidden"],
	CustomMessageComponent: ["background message · hidden"],
	FooterComponent: [],
};

/** Escape and Ctrl+C, also as newer terminals send them. */
const CLOSES = /^(?:\x1b|\x03|\x1b\[27(?:;[\d:]+)?u|\x1b\[99;5(?::\d)?u|\x1b\[27;5;99~)$/;

const ORIGINALS = Symbol.for("sean.pi-stream-mode.originals");
type Method = (this: unknown, ...args: any[]) => unknown;

/** Replaces a method. The original stays on the object, so /reload replaces it again and doesn't stack. */
function replace(target: any, method: string, make: (original: Method) => Method): boolean {
	if (typeof target?.[method] !== "function") return false;
	if (!Object.hasOwn(target, ORIGINALS)) target[ORIGINALS] = {};
	target[method] = make((target[ORIGINALS][method] ??= target[method]));
	return true;
}

/** Returns the names this version of Pi doesn't have, which are then not hidden. */
export function hideParts(isOn: () => boolean): string[] {
	const parts = Pi as unknown as Record<string, { prototype: any } | undefined>;
	const missing = new Set<string>();
	const change = (name: string, method: string, make: (original: Method) => Method) => {
		if (!replace(parts[name]?.prototype, method, make)) missing.add(name);
	};
	for (const [name, rows] of Object.entries(HIDDEN)) {
		change(name, "render", (original) => function (...args) {
			return isOn() ? rows : original.apply(this, args);
		});
	}

	// A list nobody can see takes no other keys: in the list of sessions, Ctrl+D and Enter delete one.
	const onlyCloses = (original: Method): Method => function (key: string) {
		if (!isOn() || CLOSES.test(key)) original.call(this, key);
	};
	change("TreeSelectorComponent", "handleInput", onlyCloses);
	change("SessionSelectorComponent", "handleInput", onlyCloses);
	// Pi gives the keys for this one to a list inside it.
	change("UserMessageSelectorComponent", "getMessageList", (original) => function () {
		const list = original.call(this) as object;
		replace(Object.getPrototypeOf(list), "handleInput", onlyCloses);
		return list;
	});

	// The external editor draws straight to the terminal. `true` is a command that does nothing; without one, a dialog
	// would open $EDITOR.
	change("SettingsManager", "getExternalEditorCommand", (original) => function () {
		return isOn() ? "true" : original.call(this);
	});

	// A footer from another extension, which usually has the folder and branch too.
	change("InteractiveMode", "setExtensionFooter", (original) => function (factory?: (...args: unknown[]) => any) {
		return original.call(this, factory && ((...args: unknown[]) => {
			const footer = factory(...args);
			const render = footer.render;
			footer.render = (width: number) => (isOn() ? [] : render.call(footer, width));
			return footer;
		}));
	});
	return [...missing];
}
