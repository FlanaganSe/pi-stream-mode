/** A Pi extension with a made-up model for pi.test.ts: it runs a script, then repeats what it printed. */
import { readFileSync } from "node:fs";
import { fauxAssistantMessage, fauxProvider, fauxText, fauxThinking, fauxToolCall } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
	const printed = readFileSync("printed.txt", "utf8");
	const script = fauxProvider({ provider: "scripted", models: [{ id: "scripted", reasoning: true }], tokensPerSecond: 400 });
	script.setResponses([
		fauxAssistantMessage([fauxThinking("I'll run it."), fauxToolCall("bash", { command: "sh ./print.sh" })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxToolCall("bash", { command: "cat .env" })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxToolCall("write", { path: "made.txt", content: `ordinary line\n${printed}` })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxThinking(`It printed ${printed}`), fauxText(`It printed:\n\n\`\`\`\n${printed}\n\`\`\`\n\nALL DONE`)]),
	]);
	pi.registerProvider(script.provider);
}
