import React, { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Col, Form, Row, Tab, Tabs } from 'react-bootstrap'

import { generateMdx, registrySnippet } from './generate_mdx'
import {
    DEFAULT_LLM_SETTINGS,
    PROVIDERS,
    type LlmSettings,
    checkProxy,
    extractJson,
    generateSpecJson,
    manualPrompt,
} from './llm'
import Preview from './preview'
import { type TemplateSpec, normalizeSpec, validateSpec } from './spec'
import { useSpeech } from './use_speech'

const SUBMIT_EMAIL = 'QItool@pnnl.gov'

// Starting text so authors see what a good description looks like. Editable.
const DEFAULT_NARRATION =
    'Attic hatch sealing: record install date and crew lead, photograph the hatch before and after, choose the hatch type, enter its width and length in inches, and answer yes or no for weatherstripping and moisture.'

const StudioView: React.FC = () => {
    const [narration, setNarration] = useState(DEFAULT_NARRATION)
    const [inputMode, setInputMode] = useState('type')
    const [llm, setLlm] = useState<LlmSettings>(DEFAULT_LLM_SETTINGS)
    const [busy, setBusy] = useState(false)
    const [message, setMessage] = useState<string | undefined>()
    const [specJson, setSpecJson] = useState('')
    const [mdxText, setMdxText] = useState('')
    const [mdxDirty, setMdxDirty] = useState(false)
    const [rightTab, setRightTab] = useState('spec')
    const [pasted, setPasted] = useState('')
    const [copied, setCopied] = useState(false)
    const [usedModel, setUsedModel] = useState<string | undefined>()
    const [proxyOk, setProxyOk] = useState<boolean | undefined>()

    const speech = useSpeech(text =>
        setNarration(prev => (prev ? `${prev} ${text}` : text)),
    )

    const { spec, problems } = useMemo<{
        spec?: TemplateSpec
        problems: string[]
    }>(() => {
        if (!specJson.trim()) return { problems: [] }
        try {
            const s = normalizeSpec(JSON.parse(specJson))
            return { spec: s, problems: validateSpec(s) }
        } catch (e) {
            return {
                problems: [`Spec is not valid JSON: ${(e as Error).message}`],
            }
        }
    }, [specJson])

    const valid = !!spec && problems.length === 0

    // Keep the MDX in sync with the spec unless the author hand-edited it.
    useEffect(() => {
        if (valid && spec && !mdxDirty) setMdxText(generateMdx(spec))
    }, [valid, spec, mdxDirty])

    const applySpec = (raw: unknown) => {
        const s = normalizeSpec(raw)
        setSpecJson(JSON.stringify(s, null, 2))
        setMdxDirty(false)
        setRightTab('preview')
    }

    const onGenerate = async () => {
        setMessage(undefined)
        setBusy(true)
        try {
            applySpec(
                await generateSpecJson(
                    llm,
                    narration,
                    valid ? specJson : undefined,
                    setUsedModel,
                ),
            )
        } catch (e) {
            setMessage((e as Error).message)
        } finally {
            setBusy(false)
        }
    }

    const download = () => {
        if (!spec) return
        const url = URL.createObjectURL(
            new Blob([mdxText], { type: 'text/markdown' }),
        )
        const a = document.createElement('a')
        a.href = url
        a.download = `${spec.key}.mdx`
        a.click()
        URL.revokeObjectURL(url)
    }

    const mailto = spec
        ? `mailto:${SUBMIT_EMAIL}?subject=${encodeURIComponent(
              `New workflow template: ${spec.title}`,
          )}&body=${encodeURIComponent(
              `Please find the template ${spec.key}.mdx attached.\n\n${registrySnippet(spec)}`,
          )}`
        : '#'

    const canGenerate = narration.trim().length > 0 && !busy

    return (
        <div className="container py-4">
            <h1 className="h3">Template Studio (POC)</h1>
            <p className="text-muted">
                Describe a workflow, preview it exactly as installers will see
                it, download it, then submit it.
            </p>
            <Row>
                <Col lg={5}>
                    <h2 className="h5">1. Describe the workflow</h2>
                    <Tabs
                        activeKey={inputMode}
                        onSelect={k => setInputMode(k ?? 'type')}
                        className="mb-2"
                    >
                        <Tab eventKey="type" title="Type">
                            <Form.Control
                                as="textarea"
                                rows={6}
                                value={narration}
                                onChange={e => setNarration(e.target.value)}
                                placeholder="e.g. The installer records the install date, photographs the old water heater nameplate, chooses the fuel type, enters the tank size, then photographs the new unit."
                            />
                        </Tab>
                        <Tab eventKey="speak" title="Speak">
                            {speech.supported ? (
                                <div className="mb-2">
                                    <Button
                                        variant={
                                            speech.listening
                                                ? 'danger'
                                                : 'primary'
                                        }
                                        onClick={
                                            speech.listening
                                                ? speech.stop
                                                : speech.start
                                        }
                                    >
                                        {speech.listening
                                            ? '■ Stop'
                                            : '🎤 Start speaking'}
                                    </Button>
                                    {speech.interim && (
                                        <em className="ms-2 text-muted">
                                            {speech.interim}
                                        </em>
                                    )}
                                    {speech.error && (
                                        <Alert
                                            variant="warning"
                                            className="mt-2"
                                        >
                                            Microphone error: {speech.error}
                                        </Alert>
                                    )}
                                </div>
                            ) : (
                                <Alert variant="warning">
                                    Voice input isn&apos;t supported in this
                                    browser. Use the Type tab, or try
                                    Chrome/Edge/Safari.
                                </Alert>
                            )}
                            <Form.Control
                                as="textarea"
                                rows={6}
                                value={narration}
                                onChange={e => setNarration(e.target.value)}
                                placeholder="Your spoken words appear here. You can correct them before generating."
                            />
                        </Tab>
                    </Tabs>

                    <h2 className="h5 mt-3">2. LLM</h2>
                    {llm.mode === 'direct' ? (
                        <>
                            <Form.Select
                                className="mb-2"
                                aria-label="LLM provider"
                                value={llm.provider}
                                onChange={e =>
                                    setLlm({
                                        ...llm,
                                        provider: e.target
                                            .value as LlmSettings['provider'],
                                    })
                                }
                            >
                                {(
                                    Object.keys(PROVIDERS) as Array<
                                        keyof typeof PROVIDERS
                                    >
                                ).map(id => (
                                    <option key={id} value={id}>
                                        {PROVIDERS[id].label}
                                    </option>
                                ))}
                            </Form.Select>
                            {llm.provider === 'custom' && (
                                <>
                                    <Form.Control
                                        className="mb-2"
                                        value={llm.baseUrl}
                                        onChange={e =>
                                            setLlm({
                                                ...llm,
                                                baseUrl: e.target.value,
                                            })
                                        }
                                        placeholder="Endpoint URL, e.g. https://my-gateway.example.com/v1"
                                        aria-label="LLM endpoint URL"
                                    />
                                    <Form.Control
                                        className="mb-2"
                                        value={llm.model}
                                        onChange={e =>
                                            setLlm({
                                                ...llm,
                                                model: e.target.value,
                                            })
                                        }
                                        placeholder="Model name"
                                        aria-label="Model name"
                                    />
                                </>
                            )}
                            <Form.Control
                                className="mb-1"
                                type="password"
                                autoComplete="new-password"
                                data-lpignore="true"
                                data-1p-ignore="true"
                                spellCheck={false}
                                value={llm.apiKey}
                                onChange={e =>
                                    setLlm({ ...llm, apiKey: e.target.value })
                                }
                                placeholder="API key"
                                aria-label="API key"
                            />
                            <Form.Text className="d-block mb-1">
                                The model is chosen automatically. Your key
                                stays in memory only, is never saved in the
                                browser, and is sent only to the provider. It is
                                gone when you reload.
                            </Form.Text>
                            {llm.apiKey && (
                                <Button
                                    size="sm"
                                    variant="link"
                                    className="p-0"
                                    onClick={() =>
                                        setLlm({ ...llm, apiKey: '' })
                                    }
                                >
                                    Clear key now
                                </Button>
                            )}
                            {usedModel && (
                                <small className="d-block text-muted">
                                    Last used model: {usedModel}
                                </small>
                            )}
                        </>
                    ) : (
                        <div className="mb-2">
                            <Form.Control
                                value={llm.proxyUrl}
                                onChange={e =>
                                    setLlm({ ...llm, proxyUrl: e.target.value })
                                }
                                aria-label="Proxy URL"
                            />
                            <Form.Text className="d-block">
                                The API key and model are configured on the
                                server; nothing to enter here.
                            </Form.Text>
                            <Button
                                size="sm"
                                variant="link"
                                className="p-0"
                                onClick={async () =>
                                    setProxyOk(await checkProxy(llm.proxyUrl))
                                }
                            >
                                Check connection
                            </Button>{' '}
                            {proxyOk !== undefined && (
                                <small
                                    className={
                                        proxyOk ? 'text-success' : 'text-danger'
                                    }
                                >
                                    {proxyOk
                                        ? 'Proxy reachable.'
                                        : 'Cannot reach the proxy.'}
                                </small>
                            )}
                        </div>
                    )}
                    <Form.Check
                        type="switch"
                        id="use-proxy"
                        className="mb-2"
                        label="Use a server proxy instead (advanced: key stays on the server)"
                        checked={llm.mode === 'proxy'}
                        onChange={e =>
                            setLlm({
                                ...llm,
                                mode: e.target.checked ? 'proxy' : 'direct',
                            })
                        }
                    />
                    <Button
                        disabled={
                            !canGenerate ||
                            (llm.mode === 'proxy'
                                ? !llm.proxyUrl.trim()
                                : !llm.model.trim() ||
                                  !llm.baseUrl.trim() ||
                                  (!llm.apiKey && llm.provider === 'anthropic'))
                        }
                        onClick={onGenerate}
                    >
                        {busy
                            ? 'Generating…'
                            : valid
                              ? 'Update template'
                              : 'Generate template'}
                    </Button>
                    {message && (
                        <Alert variant="danger" className="mt-2">
                            {message}
                        </Alert>
                    )}

                    <details className="mt-3">
                        <summary>No API key? Use any chat LLM manually</summary>
                        <Button
                            size="sm"
                            className="my-2"
                            variant="outline-secondary"
                            disabled={!narration.trim()}
                            onClick={async () => {
                                await navigator.clipboard.writeText(
                                    manualPrompt(
                                        narration,
                                        valid ? specJson : undefined,
                                    ),
                                )
                                setCopied(true)
                                setTimeout(() => setCopied(false), 2500)
                            }}
                        >
                            {copied
                                ? 'Copied! Paste it into your LLM'
                                : 'Copy prompt (asks the LLM for JSON)'}
                        </Button>
                        <Form.Control
                            as="textarea"
                            rows={4}
                            value={pasted}
                            onChange={e => setPasted(e.target.value)}
                            placeholder="Paste the JSON the LLM returned"
                        />
                        <Button
                            size="sm"
                            className="mt-2"
                            disabled={!pasted.trim()}
                            onClick={() => {
                                try {
                                    applySpec(extractJson(pasted))
                                    setMessage(undefined)
                                } catch (e) {
                                    setMessage((e as Error).message)
                                }
                            }}
                        >
                            Apply
                        </Button>
                    </details>
                </Col>

                <Col lg={7}>
                    <div className="d-flex justify-content-between align-items-center">
                        <h2 className="h5 mb-0">
                            3. Review, preview, download
                        </h2>
                        <Button
                            variant="success"
                            disabled={!valid}
                            onClick={() => setRightTab('preview')}
                        >
                            Preview
                        </Button>
                    </div>
                    {problems.length > 0 && (
                        <Alert variant="warning" className="mt-2">
                            <ul className="mb-0">
                                {problems.map(p => (
                                    <li key={p}>{p}</li>
                                ))}
                            </ul>
                        </Alert>
                    )}
                    <Tabs
                        activeKey={rightTab}
                        onSelect={k => setRightTab(k ?? 'spec')}
                        className="my-2"
                        mountOnEnter
                        unmountOnExit
                    >
                        <Tab eventKey="preview" title="Preview">
                            {valid ? (
                                <Preview mdx={mdxText} />
                            ) : (
                                <p className="text-muted">
                                    Generate a valid template to preview it.
                                </p>
                            )}
                        </Tab>
                        <Tab eventKey="spec" title="Fields (JSON)">
                            <Form.Control
                                as="textarea"
                                rows={22}
                                className="font-monospace"
                                value={specJson}
                                onChange={e => {
                                    setSpecJson(e.target.value)
                                    setMdxDirty(false)
                                }}
                            />
                        </Tab>
                        <Tab eventKey="mdx" title="MDX">
                            <Form.Control
                                as="textarea"
                                rows={22}
                                className="font-monospace"
                                value={mdxText}
                                onChange={e => {
                                    setMdxText(e.target.value)
                                    setMdxDirty(true)
                                }}
                            />
                            {mdxDirty && (
                                <Button
                                    size="sm"
                                    variant="link"
                                    onClick={() => setMdxDirty(false)}
                                >
                                    Discard manual edits (regenerate from
                                    fields)
                                </Button>
                            )}
                        </Tab>
                    </Tabs>
                    <h2 className="h5 mt-3">4. Submit</h2>
                    <Button disabled={!valid} onClick={download}>
                        Download {spec ? `${spec.key}.mdx` : 'template'}
                    </Button>{' '}
                    <a
                        className={`btn btn-outline-primary ${valid ? '' : 'disabled'}`}
                        href={mailto}
                    >
                        Email to {SUBMIT_EMAIL}
                    </a>
                    <Form.Text className="d-block mt-2">
                        Email: download the file first, then attach it (it
                        can&apos;t be attached automatically). PR: add the file
                        and the registry entry below.
                    </Form.Text>
                    {valid && spec && (
                        <pre className="mt-2 p-2 bg-light border small">
                            {registrySnippet(spec)}
                        </pre>
                    )}
                </Col>
            </Row>
        </div>
    )
}

export default StudioView
