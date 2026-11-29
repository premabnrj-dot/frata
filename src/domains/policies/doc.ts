import { renderPolicy, type PolicyFacts, type PolicyPage, type PolicySection } from './render'
import { ownSections } from './own'

// =============================================================================
// FILE: src/domains/policies/doc.ts — ONE POLICY PAGE AS ONE VALUE (S5a·3): the store's page, Settings' preview and the
// API (S5a·6) all map this, never their own pick between the owner's words and the settings'. Pure.
// =============================================================================

export type PolicyDoc = {
  /** settings: written from the store's facts; own: the owner's own words. */
  words: 'settings' | 'own'
  sections: PolicySection[]
  /** When the owner last changed their own words (shop_policies.updated_at, ISO). Null when the page follows the settings:
   *  a page written from settings has no honest single date (a cost save moves shop_settings.updated_at, a zone edit
   *  doesn't; api-contract review 2). */
  updatedAt: string | null
}

/** The page: the owner's words when they wrote some (blank is not), else the settings'. */
export function policyDoc(page: PolicyPage, f: PolicyFacts, override: string | null | undefined, inr: (paise: number) => string, overrideUpdatedAt: string | null = null): PolicyDoc {
  return override?.trim()
    ? { words: 'own', sections: ownSections(override), updatedAt: overrideUpdatedAt }
    : { words: 'settings', sections: renderPolicy(page, f, inr), updatedAt: null }
}
