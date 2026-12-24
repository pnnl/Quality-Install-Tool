import * as runtime from 'react/jsx-runtime'
import React, { useEffect, useMemo, useState } from 'react'
import { evaluate } from '@mdx-js/mdx'
import { useMDXComponents } from '@mdx-js/react'
import { MDXProps } from 'mdx/types'
import remarkGfm from 'remark-gfm'

import MdxWrapper from '../components/mdx_wrapper'
import StoreProvider from '../providers/store_provider'
import { type TemplateProps } from '../templates'
import { type Base } from '../types/database.types'

type PreviewDoc = PouchDB.Core.Document<Base> & PouchDB.Core.GetMeta

const sampleDoc = (): PreviewDoc =>
    ({
        _id: 'studio-preview',
        _rev: '1-studio',
        type: 'installation',
        data_: {},
        metadata_: {
            created_at: new Date().toISOString(),
            last_modified_at: new Date().toISOString(),
            attachments: {},
            doc_name: 'Sample Installation',
        },
    }) as unknown as PreviewDoc

interface PreviewProps {
    mdx: string
}

/**
 * Renders MDX with the app's real component registry (MdxWrapper) against an
 * in-memory document, so the preview matches what installers see. No
 * database is touched.
 */
const Preview: React.FC<PreviewProps> = ({ mdx }) => {
    const [Component, setComponent] = useState<
        React.FC<MDXProps & TemplateProps> | undefined
    >()
    const [error, setError] = useState<string | undefined>()
    const [doc, setDoc] = useState<PreviewDoc>(sampleDoc)

    useEffect(() => {
        let cancelled = false
        const id = setTimeout(() => {
            evaluate(mdx, {
                ...(runtime as any),
                useMDXComponents,
                remarkPlugins: [remarkGfm],
            })
                .then(mod => {
                    if (cancelled) return
                    setComponent(() => mod.default as any)
                    setError(undefined)
                })
                .catch(e => !cancelled && setError(String(e?.message ?? e)))
        }, 400)
        return () => {
            cancelled = true
            clearTimeout(id)
        }
    }, [mdx])

    const onChange = useMemo(
        () => async (next: PreviewDoc) => {
            setDoc({ ...next, _rev: `${Date.now()}-studio` })
        },
        [],
    )

    return (
        <div>
            <div className="d-flex justify-content-between mb-2">
                <small className="text-muted">
                    Live preview with sample data (nothing is saved).
                </small>
                <button
                    className="btn btn-sm btn-outline-secondary"
                    onClick={() => setDoc(sampleDoc())}
                >
                    Reset sample data
                </button>
            </div>
            {error && <div className="alert alert-danger">{error}</div>}
            {Component && (
                <StoreProvider doc={doc} onChange={onChange}>
                    <MdxWrapper Component={Component} />
                </StoreProvider>
            )}
        </div>
    )
}

export default Preview
