export const COMMAND_NAME = "clarify-idea";
export const COMMAND_MARKER = "[[opencode-clarify-idea-plugin:start]]";
export const COMMAND_DESCRIPTION = "Turn a rough idea into a clear requirement";
export const COMMAND_TEMPLATE = `${COMMAND_MARKER}
I have a rough idea, not a fully defined requirement yet.
Help me figure out what I actually need before implementation starts.
Guide me through the key goals, options, priorities, tradeoffs, constraints, and success criteria one decision at a time.
Do not start building yet.
If the idea is still too vague, start by helping me define the outcome I actually want.

My rough idea:
$ARGUMENTS`;
