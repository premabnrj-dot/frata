import type { PolicySection } from './render'

// =============================================================================
// FILE: src/domains/policies/own.ts — THE OWNER'S OWN WORDS FOR A POLICY PAGE, AS SECTIONS (S5a·3). One parse, read by
// the store's page, Settings' preview and the API: a blank line ends a paragraph; a paragraph of one line that starts
// with "# " is a heading (up to 60 characters after the mark, else a paragraph); a single newline stays inside its
// paragraph (drawn with white-space: pre-line). Plain text, never markup: "<" stays a character. Pure.
// =============================================================================

/** The most an owner's page holds (savePolicyText refuses a longer body; the parse cuts what an older row might hold). */
export const OWN_LIMITS = { chars: 20_000, sections: 30, paragraphs: 40, heading: 60 } as const

const ZWNJ = 0x200c, ZWJ = 0x200d
const HIDDEN = /[\p{Cc}\p{Cf}]/u

/** The body as it is kept: NFC, line ends as "\n", and every control and format character removed (bidi overrides,
 *  zero-width spaces) except the newline, ZWNJ and ZWJ (Indic scripts need the two joiners). The line and paragraph
 *  separators (U+2028, U+2029) become "\n", so what the page breaks on is what the parse sees (security review nit).
 *  "<" is kept. The save (S5a·4) and the parse run this one function. */
export function cleanOwnWords(body: string): string {
  let out = ''
  for (const ch of body.normalize('NFC').replace(/\r\n?|[\u2028\u2029]/g, '\n')) {
    const c = ch.codePointAt(0)!
    if (ch !== '\n' && c !== ZWNJ && c !== ZWJ && HIDDEN.test(ch)) continue
    out += ch
  }
  return out
}

/** A paragraph that is a heading: one line, "# " and then 1–60 characters. Null when it is a paragraph. */
export function headingOf(paragraph: string): string | null {
  if (paragraph.includes('\n') || !paragraph.startsWith('# ')) return null
  const h = paragraph.slice(2).trim()
  return h && [...h].length <= OWN_LIMITS.heading ? h : null
}

/** The paragraphs of a body: split on blank lines (a line of spaces is blank), each trimmed, empty ones gone. */
export const ownParagraphs = (body: string): string[] =>
  cleanOwnWords(body).split(/\n[^\S\n]*\n/).map((p) => p.split('\n').map((l) => l.trimEnd()).join('\n').trim()).filter(Boolean)

/** The owner's words as sections of plain paragraphs (each paragraph one text run), within OWN_LIMITS. */
export function ownSections(body: string): PolicySection[] {
  const out: PolicySection[] = []
  for (const p of ownParagraphs(body.slice(0, OWN_LIMITS.chars))) {
    const heading = headingOf(p)
    if (heading !== null) { out.push({ heading, paragraphs: [] }); continue }
    if (!out.length) out.push({ heading: null, paragraphs: [] })
    const s = out[out.length - 1]!
    if (s.paragraphs.length < OWN_LIMITS.paragraphs) s.paragraphs.push([{ text: p }])
  }
  return out.slice(0, OWN_LIMITS.sections)
}

/** What a save refuses in an owner's words, in the words the field shows (S5a·4), or null. Checked on the cleaned body
 *  the save keeps: over 20,000 characters, more than 30 sections, or a "# " line too long to be a heading. */
export function ownProblem(body: string): string | null {
  const clean = cleanOwnWords(body).trim()
  if (!clean) return 'Write your words, or use your settings again.'
  if (clean.length > OWN_LIMITS.chars) return 'Too long. Keep it to 20,000 characters.'
  const paras = ownParagraphs(clean)
  if (paras.some((p) => !p.includes('\n') && p.startsWith('# ') && p.slice(2).trim() && headingOf(p) === null)) return 'That heading is too long. Keep it to 60 characters.'
  const headings = paras.filter((p) => headingOf(p) !== null).length
  const sections = headings + (paras.length && headingOf(paras[0]!) === null ? 1 : 0)
  if (sections > OWN_LIMITS.sections) return 'You have more than 30 sections. Join some under one heading.'
  return null
}
