'use client'

import dynamic from 'next/dynamic'

// The Share button's sheet loads when its page draws it (speed plan 1·10: the product editor's first load was over its
// budget); the sheet itself is share-sheet-body.tsx. Its HTML is still rendered on the server.
export const ShareSheet = dynamic(() => import('./share-sheet-body').then((m) => m.ShareSheet))
