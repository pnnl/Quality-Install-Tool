import { DEFAULT_LLM_SETTINGS, extractJson, pickModel } from './llm'

const mockModels = (ids: string[], ok = true) => {
    global.fetch = jest.fn().mockResolvedValue({
        ok,
        status: ok ? 200 : 401,
        json: async () => ({ data: ids.map(id => ({ id })) }),
    }) as unknown as typeof fetch
}

const settings = (provider: 'anthropic' | 'openai' | 'gemini') => ({
    ...DEFAULT_LLM_SETTINGS,
    mode: 'direct' as const,
    provider,
    apiKey: 'k',
})

describe('pickModel', () => {
    it('prefers the newest small Claude model', async () => {
        mockModels([
            'claude-sonnet-5-6',
            'claude-haiku-5-5',
            'claude-haiku-4-5',
            'claude-opus-5-6',
        ])
        expect(await pickModel(settings('anthropic'))).toBe('claude-haiku-5-5')
    })

    it('skips non-chat OpenAI models and prefers mini', async () => {
        mockModels([
            'gpt-4o',
            'gpt-4o-mini',
            'gpt-4o-mini-tts',
            'text-embedding-3-small',
            'gpt-4o-realtime-preview',
        ])
        expect(await pickModel(settings('openai'))).toBe('gpt-4o-mini')
    })

    it('strips the models/ prefix and prefers flash for Gemini', async () => {
        mockModels(['models/gemini-2.0-pro', 'models/gemini-2.0-flash'])
        expect(await pickModel(settings('gemini'))).toBe('gemini-2.0-flash')
    })

    it('falls back to a default when the list cannot be read', async () => {
        global.fetch = jest.fn().mockRejectedValue(new Error('network'))
        expect(await pickModel(settings('gemini'))).toBe('gemini-2.0-flash')
    })
})

describe('extractJson guard', () => {
    it('rejects free-form text and refusals with the fixed message', () => {
        expect(() => extractJson('The capital of France is Paris.')).toThrow(
            /only builds workflow templates/,
        )
        expect(() => extractJson('{"refusal": true}')).toThrow(
            /only builds workflow templates/,
        )
    })
    it('accepts a fenced spec', () => {
        expect(extractJson('```json\n{"title":"T"}\n```')).toEqual({
            title: 'T',
        })
    })
})
