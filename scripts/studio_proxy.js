'use strict'
/**
 * Template Studio LLM proxy.
 *
 * Holds the LLM API key on the server so it never reaches a browser. The
 * browser sends only the narration; the system prompt (and its workflow-only
 * rules) is applied here, so it cannot be bypassed from the client.
 *
 * Configuration (environment variables; the key is never logged or returned):
 *   STUDIO_LLM_API_KEY_FILE  path to a file containing the key (preferred), or
 *   STUDIO_LLM_API_KEY       the key itself
 *   STUDIO_LLM_PROVIDER      anthropic (default) | openai-compatible
 *   STUDIO_LLM_BASE_URL      default depends on provider
 *   STUDIO_LLM_MODEL         required for openai-compatible
 *   STUDIO_PROXY_PORT        default 8787 (binds to 127.0.0.1 only)
 *   STUDIO_ALLOWED_ORIGIN    default http://localhost:3000
 */
const fs = require('fs')
const http = require('http')
const path = require('path')

// Load STUDIO_* settings from .env / .env.local (later file wins). Real
// environment variables always take priority. Only STUDIO_ names are read.
function loadEnvFile(file) {
    let text
    try {
        text = fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
    } catch {
        return
    }
    for (const line of text.split(/\r?\n/)) {
        const m = line.match(/^\s*(STUDIO_[A-Z0-9_]+)\s*=\s*(.*)$/)
        if (!m || m[1] in process.env) continue
        // Tolerate quotes and a trailing shell line-continuation backslash.
        const value = m[2]
            .replace(/\s*\\\s*$/, '')
            .trim()
            .replace(/^(['"])(.*)\1$/, '$2')
        if (value) process.env[m[1]] = value
    }
}
;['.env.local', '.env'].forEach(loadEnvFile) // first wins, so .env.local overrides .env

const { prompt: SYSTEM_PROMPT } = require(
    path.join(__dirname, '../src/studio/system_prompt.json'),
)

const PROVIDER = process.env.STUDIO_LLM_PROVIDER || 'anthropic'
const DEFAULTS = {
    anthropic: {
        baseUrl: 'https://api.anthropic.com/v1',
        model: 'claude-sonnet-5-6',
    },
    'openai-compatible': { baseUrl: 'https://api.openai.com/v1', model: '' },
}
if (!DEFAULTS[PROVIDER]) {
    console.error('STUDIO_LLM_PROVIDER must be anthropic or openai-compatible')
    process.exit(1)
}
const BASE_URL = (
    process.env.STUDIO_LLM_BASE_URL || DEFAULTS[PROVIDER].baseUrl
).replace(/\/$/, '')
const MODEL = process.env.STUDIO_LLM_MODEL || DEFAULTS[PROVIDER].model
const PORT = Number(process.env.STUDIO_PROXY_PORT || 8787)
const ALLOWED_ORIGIN =
    process.env.STUDIO_ALLOWED_ORIGIN || 'http://localhost:3000'

// Default key file, used when no key variable is set. Git-ignored.
const DEFAULT_KEY_FILE = path.join(__dirname, '../src/studio/.studio-key')

function loadKey() {
    const file =
        process.env.STUDIO_LLM_API_KEY_FILE ||
        (!process.env.STUDIO_LLM_API_KEY && fs.existsSync(DEFAULT_KEY_FILE)
            ? DEFAULT_KEY_FILE
            : undefined)
    let key
    if (file) {
        try {
            key = fs.readFileSync(file, 'utf8')
        } catch {
            console.error(
                `Cannot read the key file "${file}". Create it first (see docs/TEMPLATE_STUDIO_POC.md), and run from the project root.`,
            )
            process.exit(1)
        }
    } else {
        key = process.env.STUDIO_LLM_API_KEY
    }
    return (key || '').trim()
}
const API_KEY = loadKey()
// Local models (e.g. Ollama) may not need a key.
if (!API_KEY && PROVIDER === 'anthropic') {
    console.error(
        'No API key found. Put it in src/studio/.studio-key, or set STUDIO_LLM_API_KEY_FILE (preferred) or STUDIO_LLM_API_KEY.',
    )
    process.exit(1)
}
if (!MODEL) {
    console.error('Set STUDIO_LLM_MODEL.')
    process.exit(1)
}
if (
    !/^https:\/\//.test(BASE_URL) &&
    !/^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(BASE_URL)
) {
    console.error('STUDIO_LLM_BASE_URL must be HTTPS (or localhost).')
    process.exit(1)
}

const MAX_BODY = 30 * 1024
const MAX_NARRATION = 4000
const MAX_SPEC = 20000
const RATE_LIMIT = 20 // requests per minute per client
const hits = new Map()

const rateLimited = ip => {
    const now = Date.now()
    const recent = (hits.get(ip) || []).filter(t => now - t < 60000)
    recent.push(now)
    hits.set(ip, recent)
    return recent.length > RATE_LIMIT
}

const redact = text =>
    API_KEY ? String(text).split(API_KEY).join('[redacted]') : String(text)

const buildUserMessage = (narration, currentSpecJson) =>
    currentSpecJson
        ? `Current template JSON:\n${currentSpecJson}\n\nRequested change:\n${narration}`
        : `Workflow narration:\n${narration}`

class UpstreamError extends Error {
    constructor(status, body) {
        super(`upstream HTTP ${status}: ${body}`)
        this.status = status
    }
}

async function upstreamError(res) {
    let body = ''
    try {
        body = (await res.text()).slice(0, 300)
    } catch {
        // ignore
    }
    return new UpstreamError(res.status, body)
}

// Safe, actionable text for the browser. Raw upstream bodies stay in the log.
function friendlyError(e) {
    if (e instanceof UpstreamError) {
        if (e.status === 401 || e.status === 403) {
            return 'The LLM provider rejected the API key. Check src/studio/.studio-key (raw key only) and that it matches the provider.'
        }
        if (e.status === 404) {
            return 'The LLM endpoint or model was not found. Check STUDIO_LLM_BASE_URL and STUDIO_LLM_MODEL.'
        }
        if (e.status === 400) {
            return 'The LLM rejected the request. The model name is probably wrong (STUDIO_LLM_MODEL).'
        }
        if (e.status === 429) return 'The LLM rate limit or quota was reached.'
        return `The LLM provider returned HTTP ${e.status}. See the proxy terminal.`
    }
    const code = (e.cause && e.cause.code) || e.name
    if (code === 'TimeoutError') return 'The LLM request timed out.'
    if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY/.test(String(code))) {
        return 'TLS certificate not trusted. For an internal CA start the proxy with NODE_EXTRA_CA_CERTS=/path/to/ca.pem.'
    }
    if (/ENOTFOUND|ECONNREFUSED|EAI_AGAIN|ETIMEDOUT/.test(String(code))) {
        return `Cannot reach the LLM endpoint (${code}). Check STUDIO_LLM_BASE_URL and your network/VPN.`
    }
    return 'The LLM request failed. See the proxy terminal for details.'
}

async function callLlm(userMessage) {
    const signal = AbortSignal.timeout(60000)
    if (PROVIDER === 'anthropic') {
        const res = await fetch(`${BASE_URL}/messages`, {
            method: 'POST',
            signal,
            headers: {
                'content-type': 'application/json',
                'x-api-key': API_KEY,
                'anthropic-version': '2023-06-01',
            },
            body: JSON.stringify({
                model: MODEL,
                max_tokens: 4096,
                system: SYSTEM_PROMPT,
                messages: [{ role: 'user', content: userMessage }],
            }),
        })
        if (!res.ok) throw await upstreamError(res)
        const json = await res.json()
        return (json.content || []).map(b => b.text || '').join('')
    }
    const res = await fetch(`${BASE_URL}/chat/completions`, {
        method: 'POST',
        signal,
        headers: {
            'content-type': 'application/json',
            ...(API_KEY ? { authorization: `Bearer ${API_KEY}` } : {}),
        },
        body: JSON.stringify({
            model: MODEL,
            messages: [
                { role: 'system', content: SYSTEM_PROMPT },
                { role: 'user', content: userMessage },
            ],
        }),
    })
    if (!res.ok) throw await upstreamError(res)
    const json = await res.json()
    return (
        (json.choices && json.choices[0] && json.choices[0].message.content) ||
        ''
    )
}

function send(res, status, body, origin) {
    res.writeHead(status, {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        ...(origin
            ? {
                  'access-control-allow-origin': origin,
                  'access-control-allow-headers': 'content-type',
                  'access-control-allow-methods': 'POST, GET, OPTIONS',
                  vary: 'Origin',
              }
            : {}),
    })
    res.end(JSON.stringify(body))
}

const server = http.createServer((req, res) => {
    const origin = req.headers.origin
    const okOrigin = origin === ALLOWED_ORIGIN ? origin : undefined

    if (req.method === 'OPTIONS')
        return send(res, okOrigin ? 204 : 403, {}, okOrigin)
    if (req.method === 'GET' && req.url === '/health') {
        return send(res, 200, { ok: true, provider: PROVIDER }, okOrigin)
    }
    if (req.method !== 'POST' || req.url !== '/generate') {
        return send(res, 404, { error: 'Not found.' }, okOrigin)
    }
    // Browsers always send Origin on cross-origin POSTs; reject anything else.
    if (!okOrigin) return send(res, 403, { error: 'Origin not allowed.' })
    if (!/^application\/json/.test(req.headers['content-type'] || '')) {
        return send(res, 415, { error: 'Expected JSON.' }, okOrigin)
    }
    if (rateLimited(req.socket.remoteAddress)) {
        return send(
            res,
            429,
            { error: 'Too many requests. Wait a minute.' },
            okOrigin,
        )
    }

    let size = 0
    const chunks = []
    req.on('data', c => {
        size += c.length
        if (size > MAX_BODY) {
            send(res, 413, { error: 'Request too large.' }, okOrigin)
            req.destroy()
            return
        }
        chunks.push(c)
    })
    req.on('end', async () => {
        if (res.writableEnded) return
        let body
        try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        } catch {
            return send(res, 400, { error: 'Invalid JSON.' }, okOrigin)
        }
        const { narration, currentSpecJson } = body || {}
        if (
            typeof narration !== 'string' ||
            !narration.trim() ||
            narration.length > MAX_NARRATION ||
            (currentSpecJson !== undefined &&
                (typeof currentSpecJson !== 'string' ||
                    currentSpecJson.length > MAX_SPEC))
        ) {
            return send(res, 400, { error: 'Invalid narration.' }, okOrigin)
        }
        try {
            const reply = await callLlm(
                buildUserMessage(narration.trim(), currentSpecJson),
            )
            // The client still validates; never log narration or replies.
            send(res, 200, { reply: redact(reply) }, okOrigin)
        } catch (e) {
            const code = e.cause && e.cause.code ? ` (${e.cause.code})` : ''
            console.error('LLM request failed:', redact(e.message) + code)
            send(res, 502, { error: friendlyError(e) }, okOrigin)
        }
    })
})

server.listen(PORT, '127.0.0.1', () => {
    console.log(
        `Studio proxy on http://127.0.0.1:${PORT} (provider: ${PROVIDER}, origin: ${ALLOWED_ORIGIN}). Key loaded: ${API_KEY ? 'yes' : 'no'}.`,
    )
})
