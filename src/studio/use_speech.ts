import { useCallback, useEffect, useRef, useState } from 'react'

// Minimal typing for the (still vendor-prefixed) Web Speech API.
interface SpeechRecognitionLike {
    continuous: boolean
    interimResults: boolean
    lang: string
    onresult: ((e: any) => void) | null
    onerror: ((e: { error: string }) => void) | null
    onend: (() => void) | null
    start: () => void
    stop: () => void
}

const getCtor = (): (new () => SpeechRecognitionLike) | undefined =>
    (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition

/**
 * Dictation hook. Final phrases are passed to `onFinal`; the in-progress
 * phrase is exposed as `interim` so the UI can show it live.
 */
export function useSpeech(onFinal: (text: string) => void) {
    const supported = typeof window !== 'undefined' && !!getCtor()
    const [listening, setListening] = useState(false)
    const [interim, setInterim] = useState('')
    const [error, setError] = useState<string | undefined>()
    const recRef = useRef<SpeechRecognitionLike | null>(null)
    const onFinalRef = useRef(onFinal)
    onFinalRef.current = onFinal

    const stop = useCallback(() => recRef.current?.stop(), [])

    const start = useCallback(() => {
        const Ctor = getCtor()
        if (!Ctor) return
        const rec = new Ctor()
        rec.continuous = true
        rec.interimResults = true
        rec.lang = navigator.language || 'en-US'
        rec.onresult = e => {
            let live = ''
            for (let i = e.resultIndex; i < e.results.length; i++) {
                const r = e.results[i]
                if (r.isFinal) onFinalRef.current(r[0].transcript.trim())
                else live += r[0].transcript
            }
            setInterim(live)
        }
        rec.onerror = e => setError(e.error)
        rec.onend = () => {
            setListening(false)
            setInterim('')
        }
        setError(undefined)
        recRef.current = rec
        rec.start()
        setListening(true)
    }, [])

    useEffect(() => () => recRef.current?.stop(), [])

    return { supported, listening, interim, error, start, stop }
}
