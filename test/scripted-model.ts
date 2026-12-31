/**
 * A Pi extension with a made-up model for pi.test.ts: it runs a script, then repeats what it printed. What is in
 * private.txt nobody could recognise. It is only in a command, in output, in a background message and in the footer.
 */
import { readFileSync } from "node:fs";
import { fauxAssistantMessage, fauxProvider, fauxText, fauxThinking, fauxToolCall } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
	const printed = readFileSync("printed.txt", "utf8");
	const words = readFileSync("private.txt", "utf8").trim();
	const script = fauxProvider({ provider: "scripted", models: [{ id: "scripted", reasoning: true }], tokensPerSecond: 400 });
	script.setResponses([
		fauxAssistantMessage([fauxThinking("I'll run it."), fauxToolCall("bash", { command: `PW=${words} sh ./print.sh` })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxToolCall("bash", { command: "cat .env" })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxToolCall("write", { path: "made.txt", content: `ordinary line\n${printed}` })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxThinking(`It printed ${printed}`), fauxText(`It printed:\n\n\`\`\`\n${printed}\n\`\`\`\n\nALL DONE`)]),
	]);
	pi.registerProvider(script.provider);
	// Slow, like some extensions: after /reload Pi draws the conversation while it waits.
	pi.on("session_start", async (_event, ctx) => {
		ctx.ui.setFooter(() => ({ render: () => [`~/${words} (main)`], invalidate() {} }));
		await new Promise((done) => setTimeout(done, 400));
		await pi.sendMessage({ customType: "background", content: `login ${words}`, display: true });
	});
}
