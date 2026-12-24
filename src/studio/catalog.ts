import promptFile from './system_prompt.json'

/** Single source of truth for the prompt: shared with scripts/studio_proxy.js. */
export const SYSTEM_PROMPT: string = promptFile.prompt

export function buildUserMessage(
    narration: string,
    currentSpecJson?: string,
): string {
    return currentSpecJson
        ? `Current template JSON:\n${currentSpecJson}\n\nRequested change:\n${narration}`
        : `Workflow narration:\n${narration}`
}
