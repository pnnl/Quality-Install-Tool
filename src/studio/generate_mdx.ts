import { type TemplateField, type TemplateSpec } from './spec'

// Escape characters that MDX would interpret as JSX/expressions in prose.
const prose = (text: string): string => text.replace(/[{}<]/g, c => `\\${c}`)
const attr = (value: string): string => `{${JSON.stringify(value)}}`

function inputElement(f: TemplateField): string {
    const label = attr(f.label)
    const path = JSON.stringify(f.path)
    switch (f.type) {
        case 'string':
            return `<StringInput label=${label} path=${path} />`
        case 'text':
            return `<TextInput label=${label} path=${path} />`
        case 'number':
            return `<NumberInput label=${label} path=${path} />`
        case 'date':
            return `<DateInput label=${label} path=${path} />`
        case 'select':
            return `<Select label=${label} path=${path} options={${JSON.stringify(f.options ?? [])}} />`
        case 'radio':
            return `<Radio label=${label} path=${path} options={${JSON.stringify(f.options ?? [])}} />`
        case 'checkbox':
            return `<Checkbox label=${label} path=${path} options={${JSON.stringify(f.options ?? [])}} />`
        case 'photo':
            return `<PhotoInput id=${path} label=${label}>\n        ${prose(f.instructions || `Take a photo: ${f.label}.`)}\n    </PhotoInput>`
    }
}

function reportElement(f: TemplateField): string {
    if (f.type === 'photo') {
        return `<Photo id=${JSON.stringify(f.path)} label=${attr(f.label)} required>\n        ${prose(f.label)}\n    </Photo>`
    }
    return `<p>${prose(f.label)} <strong>{ props.data.${f.path} ? String(props.data.${f.path}) : null }</strong></p>`
}

/**
 * Turn a validated spec into MDX using the same layout as the existing
 * workflows: an input tab (Installation) and a printable Report tab.
 */
export function generateMdx(spec: TemplateSpec): string {
    const inputs = spec.sections
        .map(s => {
            const body = s.fields.map(f => `    ${inputElement(f)}`).join('\n')
            return `    ## ${prose(s.title)}\n${s.intro ? `    ${prose(s.intro)}\n` : ''}\n${body}\n`
        })
        .join('\n')

    const report = spec.sections
        .map(
            s =>
                `    ## ${prose(s.title)}\n\n${s.fields.map(f => `    ${reportElement(f)}`).join('\n')}\n`,
        )
        .join('\n')

    return `<Tabs>
  <Tab eventKey="installation" title="Installation">

${spec.intro ? `    ${prose(spec.intro)}\n\n` : ''}${inputs}
  </Tab>
  <Tab eventKey="report" title="Report">
    <PrintSection label="Print Report">
    ---
    <ReportHeader
      title=${attr(spec.title)}
      docName={props.metadata.doc_name}
      subtitle="Photo Report"
    />

${report}
    </PrintSection>
  </Tab>
</Tabs>
`
}

/** Developer-facing snippet for registering the downloaded file. */
export function registrySnippet(spec: TemplateSpec): string {
    const id = spec.key
        .split('_')
        .map(p => p.charAt(0).toUpperCase() + p.slice(1))
        .join('')
    return `// 1. Save the downloaded file as src/templates/${spec.key}.mdx
// 2. Add to src/templates/index.ts:
import ${id} from './${spec.key}.mdx'

    ${spec.key}: {
        title: ${JSON.stringify(spec.title)},
        subtitle: INSTALLATION_SUB_TITLE,
        template: ${id},
    },
`
}
