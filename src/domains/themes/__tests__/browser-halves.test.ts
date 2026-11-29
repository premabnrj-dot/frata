import { describe, expect, it } from 'vitest'
import * as sections from '../sections'
import * as sectionsFacts from '../sections-facts'
import * as site from '../site'
import * as siteFacts from '../site-facts'
import * as layer from '../layer'
import * as layerFacts from '../layer-facts'

// Page weight (2026-11-23, docs/plans/2026-11-23-page-weight.md): a browser imports a domain file's zod-free half, the
// server its original, which re-exports the half. They must be ONE value, never a copy that drifts: each name a half
// exports is the very same object in the original. (check:layers keeps each half zod-free.) The theme pairs, moved out of
// src/domains/__tests__/browser-halves.test.ts by S7a·18 so that test imports no theme code; the other pairs stay there.
const pairs: [string, Record<string, unknown>, Record<string, unknown>][] = [
  ['themes/sections', sections, sectionsFacts], ['themes/site', site, siteFacts], ['themes/layer', layer, layerFacts],
]

describe('a browser half and its original are one value', () => {
  for (const [name, original, half] of pairs) {
    it(`${name} re-exports its half, never a copy`, () => {
      const names = Object.keys(half)
      expect(names.length).toBeGreaterThan(0)
      for (const k of names) expect(original[k], `${name}.${k}`).toBe(half[k])
    })
  }
})
