import { z } from 'zod'
import { SHOP_PATH } from './paths'

// =============================================================================
// FILE: src/domains/content/path-schema.ts — shopPath, SHOP_PATH's one zod wrapper (S7a·2). Every save schema whose
// field is a link inside the shop uses it.
// =============================================================================

export const shopPath = z.string().regex(SHOP_PATH)
