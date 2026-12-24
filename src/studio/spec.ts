/**
 * Declarative template spec. This is what the LLM (or the author) produces;
 * it is validated and then deterministically turned into MDX, so a model
 * never writes executable template code directly.
 */
export const FIELD_TYPES = [
    'string',
    'text',
    'number',
    'date',
    'select',
    'radio',
    'checkbox',
    'photo',
] as const

export type FieldType = (typeof FIELD_TYPES)[number]

export interface TemplateField {
    type: FieldType
    label: string
    /** Data path (snake_case). For photo fields this is the photo id. */
    path: string
    /** Required for select, radio and checkbox. */
    options?: string[]
    /** Helper text; for photo fields, the instructions for the installer. */
    instructions?: string
}

export interface TemplateSection {
    title: string
    intro?: string
    fields: TemplateField[]
}

export interface TemplateSpec {
    /** snake_case key used in the TEMPLATES registry. */
    key: string
    title: string
    intro?: string
    sections: TemplateSection[]
}

export function slug(value: string): string {
    const s = value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
    return /^[0-9]/.test(s) ? `f_${s}` : s
}

const asString = (v: unknown): string =>
    typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim()

/** Coerce loosely-shaped (LLM / pasted) JSON into a TemplateSpec. */
export function normalizeSpec(raw: unknown): TemplateSpec {
    if (!raw || typeof raw !== 'object') {
        throw new Error('Spec must be a JSON object.')
    }
    const r = raw as Record<string, unknown>
    if (!Array.isArray(r.sections)) {
        throw new Error('Spec must contain a "sections" array.')
    }
    const title = asString(r.title) || 'Untitled Workflow'
    return {
        key: slug(asString(r.key) || title),
        title,
        intro: asString(r.intro) || undefined,
        sections: r.sections.map((s, i) => {
            const sec = (s ?? {}) as Record<string, unknown>
            const fields = Array.isArray(sec.fields) ? sec.fields : []
            return {
                title: asString(sec.title) || `Section ${i + 1}`,
                intro: asString(sec.intro) || undefined,
                fields: fields.map(f => {
                    const fld = (f ?? {}) as Record<string, unknown>
                    const type = asString(fld.type) as FieldType
                    const label = asString(fld.label)
                    let path = slug(asString(fld.path ?? fld.id) || label)
                    if (type === 'photo' && !path.endsWith('_photo')) {
                        path = `${path}_photo`
                    }
                    return {
                        type,
                        label,
                        path,
                        options: Array.isArray(fld.options)
                            ? fld.options.map(asString).filter(Boolean)
                            : undefined,
                        instructions: asString(fld.instructions) || undefined,
                    }
                }),
            }
        }),
    }
}

/** Returns a list of human-readable problems; empty means valid. */
export function validateSpec(spec: TemplateSpec): string[] {
    const errors: string[] = []
    // Size limits keep generated content to a form, not free-form prose.
    if (spec.title.length > 120) errors.push('Title is too long (max 120).')
    if ((spec.intro?.length ?? 0) > 600)
        errors.push('Intro is too long (max 600).')
    if (spec.sections.length > 15) errors.push('Too many sections (max 15).')
    if (!spec.title) errors.push('Template needs a title.')
    if (!/^[a-z][a-z0-9_]*$/.test(spec.key)) {
        errors.push('Template key must be snake_case.')
    }
    if (spec.sections.length === 0) errors.push('Add at least one section.')
    const seen = new Set<string>()
    spec.sections.forEach(section => {
        if (section.fields.length === 0) {
            errors.push(`Section "${section.title}" has no fields.`)
        }
        if (section.fields.length > 40) {
            errors.push(
                `Section "${section.title}" has too many fields (max 40).`,
            )
        }
        if (section.title.length > 120 || (section.intro?.length ?? 0) > 600) {
            errors.push(
                `Section "${section.title.slice(0, 40)}" text is too long.`,
            )
        }
        section.fields.forEach(f => {
            const where = `"${f.label || f.path}" in "${section.title}"`
            if (!FIELD_TYPES.includes(f.type)) {
                errors.push(`Unknown field type "${f.type}" for ${where}.`)
            }
            if (!f.label)
                errors.push(`A field in "${section.title}" has no label.`)
            if (
                f.label.length > 200 ||
                (f.instructions?.length ?? 0) > 400 ||
                (f.options?.length ?? 0) > 10 ||
                (f.options ?? []).some(o => o.length > 80)
            ) {
                errors.push(
                    `Field ${where} has text that is too long or too many options.`,
                )
            }
            if (!f.path) errors.push(`Field ${where} has no path.`)
            if (seen.has(f.path)) {
                errors.push(`Duplicate path/id "${f.path}" (${where}).`)
            }
            seen.add(f.path)
            if (
                ['select', 'radio', 'checkbox'].includes(f.type) &&
                (!f.options || f.options.length === 0)
            ) {
                errors.push(`Field ${where} needs at least one option.`)
            }
        })
    })
    return errors
}
