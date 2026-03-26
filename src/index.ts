import type { Plugin } from "@opencode-ai/plugin";
import type { Part } from "@opencode-ai/sdk";
import { COMMAND_MARKER } from "./shared.js";

type State = {
  active: boolean;
  rounds: number;
  text: string[];
};

const sessions = new Map<string, State>();
const lastAgentBySession = new Map<string, string>();
const QUESTION_APPENDIX = `
Idea-shaping question guidelines:
- Help the user discover what they actually want, not just restate their first message.
- Ask one decision at a time.
- Prefer 2-3 concrete options with short tradeoffs.
- Focus on goals, priorities, tradeoffs, constraints, and success criteria before implementation details.
`.trim();

function state(sessionID: string) {
  const existing = sessions.get(sessionID);
  if (existing) return existing;
  const created = {
    active: false,
    rounds: 0,
    text: [],
  } satisfies State;
  sessions.set(sessionID, created);
  return created;
}

function isTextPart(part: Part): part is Extract<Part, { type: "text" }> {
  return part.type === "text";
}

function isToolPart(part: Part): part is Extract<Part, { type: "tool" }> {
  return part.type === "tool";
}

function hasMarker(parts: Part[]) {
  return parts.some(
    (part) =>
      isTextPart(part) && !part.synthetic && part.text.includes(COMMAND_MARKER),
  );
}

function stripMarker(parts: Part[]): Part[] {
  return parts.flatMap((part) => {
    if (!isTextPart(part) || part.synthetic) return [part];
    const text = part.text
      .replace(COMMAND_MARKER, "")
      .replace(/^\s+/, "")
      .replace(/\n{3,}/g, "\n\n");
    if (!text.trim()) return [];
    return [{ ...part, text }];
  });
}

function visibleText(parts: Part[]) {
  return parts
    .filter(isTextPart)
    .filter((part) => !part.synthetic)
    .map((part) => part.text.trim())
    .filter(Boolean)
    .join("\n")
    .trim();
}

function prompt(sessionID: string) {
  const snapshot = state(sessionID);
  const rounds = snapshot.rounds === 0 ? "0" : String(snapshot.rounds);
  return `
Clarify-idea mode is active for this session.

Purpose:
- The user may only have a rough idea, not a final requirement.
- Your job is to help them work out what they actually want before implementation starts.

Behavior:
- Stay in discovery and requirement-shaping mode.
- Do not jump into coding, file exploration, or implementation planning too early.
- Use the question tool to guide the user through goals, options, priorities, tradeoffs, constraints, and success criteria.
- Ask only the highest-value questions.
- If the requirement is clear enough, summarize it plainly and ask whether the user wants to continue into a normal implementation plan.

Session state:
- Clarification rounds used so far: ${rounds}
- Recent user idea context: ${snapshot.text.length ? snapshot.text.join(" | ") : "none"}
`.trim();
}

function append(base: string, appendix: string) {
  if (!appendix.trim()) return base;
  if (!base.trim()) return appendix;
  if (base.includes(appendix)) return base;
  return `${base.trim()}\n\n${appendix}`;
}

export const ClarifyIdeaPlugin: Plugin = async () => {
  return {
    event: async ({ event }) => {
      if (event.type !== "session.deleted") return;
      const sessionID = (event.properties as { sessionID?: string } | undefined)
        ?.sessionID;
      if (!sessionID) return;
      sessions.delete(sessionID);
      lastAgentBySession.delete(sessionID);
    },

    "chat.message": async (input, output) => {
      const sessionID = input.sessionID;
      const snapshot = state(sessionID);
      const wasPlan = lastAgentBySession.get(sessionID) === "plan";

      if (hasMarker(output.parts)) {
        output.parts = stripMarker(output.parts);
        output.message.agent = "plan";
        snapshot.active = true;
        snapshot.rounds = 0;
        snapshot.text = [];
      }

      const text = visibleText(output.parts);
      if (snapshot.active && text) {
        snapshot.text = [...snapshot.text, text].slice(-4);
      }

      if (
        snapshot.active &&
        output.message.agent === "plan" &&
        output.parts.some(
          (part) => isToolPart(part) && part.tool === "question",
        )
      ) {
        snapshot.rounds += 1;
      }

      if (snapshot.active && wasPlan && output.message.agent !== "plan") {
        snapshot.active = false;
        snapshot.rounds = 0;
        snapshot.text = [];
      }

      lastAgentBySession.set(sessionID, output.message.agent);
    },

    "experimental.chat.system.transform": async (input, output) => {
      if (!input.sessionID) return;
      const snapshot = sessions.get(input.sessionID);
      if (!snapshot?.active) return;
      if (lastAgentBySession.get(input.sessionID) !== "plan") return;
      output.system.push(prompt(input.sessionID));
    },

    "tool.definition": async (input, output) => {
      if (input.toolID !== "question") return;
      output.description = append(output.description, QUESTION_APPENDIX);
    },
  };
};

export default ClarifyIdeaPlugin;
