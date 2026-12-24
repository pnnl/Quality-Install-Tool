import { SYSTEM_PROMPT, buildUserMessage } from './catalog'

export type LlmProvider = 'anthropic' | 'openai' | 'gemini' | 'custom'

export type LlmMode = 'proxy' | 'direct'

export interface LlmSettings {
    /** direct: key typed in the browser. proxy: key stays on a server. */
    mode: LlmMode
    proxyUrl: string
    provider: LlmProvider
    apiKey: string
    /** Only used by the "custom" provider; other providers pick a model automatically. */
    model: string
    /** Only used by the "custom" provider. */
    baseUrl: string
}

interface ProviderInfo {
    label: string
    baseUrl: string
    protocol: 'anthropic' | 'openai'
    /** Tried in order; the first pattern that matches an available model wins. */
    preferred: RegExp[]
    /** Used only if the provider's model list cannot be read. Unverified names. */
    fallbackModel: string
}

// Not chat/text models: never pick these.
const NON_CHAT =
    /(audio|realtime|image|tts|transcribe|embed|moderation|search|whisper|dall|vision|live|lite)/

export const PROVIDERS: Record<LlmProvider, ProviderInfo> = {
    anthropic: {
        label: 'Anthropic (Claude)',
        baseUrl: 'https://api.anthropic.com/v1',
        protocol: 'anthropic',
        // Structured JSON from a short description is an easy task: prefer small/fast.
        preferred: [/haiku/, /sonnet/],
        fallbackModel: 'claude-haiku-5-5',
    },
    openai: {
        label: 'OpenAI (ChatGPT)',
        baseUrl: 'https://api.openai.com/v1',
        protocol: 'openai',
        preferred: [/^gpt-[\d.]+-mini$/, /^gpt-[\d.]+-mini-/, /^gpt-[\d.]+$/],
        fallbackModel: 'gpt-4o-mini',
    },
    gemini: {
        label: 'Google (Gemini)',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        protocol: 'openai',
        preferred: [/flash/, /pro/],
        fallbackModel: 'gemini-2.0-flash',
    },
    custom: {
        label: 'Other (OpenAI-compatible URL)',
        baseUrl: '',
        protocol: 'openai',
        preferred: [],
        fallbackModel: '',
    },
}

export const DEFAULT_LLM_SETTINGS: LlmSettings = {
    // A hosted build sets the proxy URL, so the key never reaches the browser.
    mode: process.env.REACT_APP_STUDIO_PROXY_URL ? 'proxy' : 'direct',
    // Build-time setting. Not a secret: the API key lives only on the proxy.
    proxyUrl: process.env.REACT_APP_STUDIO_PROXY_URL || 'http://localhost:8787',
    provider: 'anthropic',
    apiKey: '',
    model: '',
    baseUrl: '',
}

const modelCache = new Map<string, string>()

/**
 * Choose a suitable model automatically: list what this key can use and take
 * the newest match from the provider's preference list. Falls back to a
 * default name if the list can't be read.
 */
export async function pickModel(s: LlmSettings): Promise<string> {
    if (s.provider === 'custom') return s.model
    const info = PROVIDERS[s.provider]
    const cached = modelCache.get(s.provider)
    if (cached) return cached
    try {
        const res = await fetch(
            `${info.baseUrl}/models${info.protocol === 'anthropic' ? '?limit=100' : ''}`,
            {
                headers:
                    info.protocol === 'anthropic'
                        ? {
                              'x-api-key': s.apiKey,
                              'anthropic-version': '2023-06-01',
                              'anthropic-dangerous-direct-browser-access':
                                  'true',
                          }
                        : { authorization: `Bearer ${s.apiKey}` },
            },
        )
        if (!res.ok) throw new Error(String(res.status))
        const json = await res.json()
        const ids: string[] = (json.data ?? [])
            .map((m: { id?: string }) => (m.id ?? '').replace(/^models\//, ''))
            .filter((id: string) => id && !NON_CHAT.test(id))
        for (const pattern of info.preferred) {
            const match = ids
                .filter(id => pattern.test(id))
                .sort()
                .reverse()[0]
            if (match) {
                modelCache.set(s.provider, match)
                return match
            }
        }
    } catch {
        // fall through to the default
    }
    return info.fallbackModel
}

export const OFF_TOPIC_MESSAGE =
    'Template Studio only builds workflow templates. Describe an inspection or installation workflow (steps, questions, photos) and try again.'

/** Pull the first JSON object out of a model reply (tolerates code fences). */
export function extractJson(text: string): unknown {
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/)
    const candidate = fenced ? fenced[1] : text
    const start = candidate.indexOf('{')
    const end = candidate.lastIndexOf('}')
    if (start < 0 || end < start) {
        // Never surface free-form model text: it may be an off-topic answer.
        throw new Error(OFF_TOPIC_MESSAGE)
    }
    let parsed: unknown
    try {
        parsed = JSON.parse(candidate.slice(start, end + 1))
    } catch {
        throw new Error(OFF_TOPIC_MESSAGE)
    }
    if (
        parsed &&
        typeof parsed === 'object' &&
        (parsed as Record<string, unknown>).refusal === true
    ) {
        throw new Error(OFF_TOPIC_MESSAGE)
    }
    return parsed
}

function failure(status: number): Error {
    // Never echo the provider's response body; show an actionable summary.
    if (status === 401 || status === 403) {
        return new Error(
            'The provider rejected the API key (check the key and that it has access).',
        )
    }
    if (status === 429) {
        return new Error('The provider rate limit or quota was reached.')
    }
    return new Error(`The LLM request failed (HTTP ${status}).`)
}

async function callAnthropic(
    s: LlmSettings,
    model: string,
    user: string,
): Promise<string> {
    const res = await fetch(`${PROVIDERS.anthropic.baseUrl}/messages`, {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            'x-api-key': s.apiKey,
            'anthropic-version': '2023-06-01',
            // Required for direct browser calls; the key stays on this device.
            'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({
            model,
            max_tokens: 4096,
            system: SYSTEM_PROMPT,
            messages: [{ role: 'user', content: user }],
        }),
    })
    if (!res.ok) throw failure(res.status)
    const json = await res.json()
    return (json.content ?? [])
        .map((b: { text?: string }) => b.text ?? '')
        .join('')
}

async function callOpenAiCompatible(
    s: LlmSettings,
    model: string,
    user: string,
): Promise<string> {
    const base = (
        s.provider === 'custom' ? s.baseUrl : PROVIDERS[s.provider].baseUrl
    ).replace(/\/$/, '')
    const res = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            ...(s.apiKey ? { authorization: `Bearer ${s.apiKey}` } : {}),
        },
        body: JSON.stringify({
            model,
            messages: [
                { role: 'system', content: SYSTEM_PROMPT },
                { role: 'user', content: user },
            ],
        }),
    })
    if (!res.ok) throw failure(res.status)
    const json = await res.json()
    return json.choices?.[0]?.message?.content ?? ''
}

async function callProxy(
    s: LlmSettings,
    narration: string,
    currentSpecJson?: string,
): Promise<string> {
    const res = await fetch(`${s.proxyUrl.replace(/\/$/, '')}/generate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ narration, currentSpecJson }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
        throw new Error(
            typeof json.error === 'string'
                ? json.error
                : `Proxy request failed (${res.status}).`,
        )
    }
    return typeof json.reply === 'string' ? json.reply : ''
}

export async function checkProxy(proxyUrl: string): Promise<boolean> {
    try {
        const res = await fetch(`${proxyUrl.replace(/\/$/, '')}/health`)
        return res.ok
    } catch {
        return false
    }
}

/** Ask the LLM (via the key-holding proxy, or directly) for a template spec. */
export async function generateSpecJson(
    settings: LlmSettings,
    narration: string,
    currentSpecJson?: string,
    onModel?: (model: string) => void,
): Promise<unknown> {
    if (settings.mode === 'proxy') {
        return extractJson(
            await callProxy(settings, narration, currentSpecJson),
        )
    }
    const user = buildUserMessage(narration, currentSpecJson)
    const model = await pickModel(settings)
    onModel?.(model)
    const reply =
        settings.provider === 'anthropic'
            ? await callAnthropic(settings, model, user)
            : await callOpenAiCompatible(settings, model, user)
    return extractJson(reply)
}

/** For authors without an API key: text to paste into any chat LLM. */
export function manualPrompt(
    narration: string,
    currentSpecJson?: string,
): string {
    // Chat assistants like to explain; state the output format at both ends.
    return `TASK: Generate a JSON workflow template. Reply with ONLY one JSON object inside a single \`\`\`json code block. No explanation, no text before or after the code block.

${SYSTEM_PROMPT}

---

${buildUserMessage(narration, currentSpecJson)}

---

REMINDER: Output ONLY the JSON object in one \`\`\`json code block. No other text.`
}
