'use client'

import { KeySheet } from '@/components/ui/key-sheet'
import { KEY_LIST } from '@/domains/studio/layout'
import { SCREEN_KEYS } from '@/domains/studio/screen-keys'

// `?`: the workbench's keys (one table, src/domains/studio/layout.ts) in the console's key sheet, with its one switch
// for single keys on this device (WCAG 2.1.4; the orders queue's switch, so one choice holds across the console). The
// Studio screen asks for its own list (`screen`: src/domains/studio/screen-keys.ts, no Code tab).

const KEYS = KEY_LIST.map((k) => ({ key: k.shows, label: k.label }))

export function KeyList({ open, onClose, enabled, onEnabled, screen = false }: { open: boolean; onClose: () => void; enabled: boolean; onEnabled: (on: boolean) => void; screen?: boolean }) {
  return <KeySheet open={open} onClose={onClose} enabled={enabled} onEnabled={onEnabled} keys={screen ? SCREEN_KEYS : KEYS} description={null} close="Close shortcuts" />
}
