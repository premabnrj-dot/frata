'use client'

import dynamic from 'next/dynamic'

// The Video card loads when the editor draws it (speed plan 1·10): the page imports this thin file, the card itself is
// video-panel-body.tsx.
export const VideoPanel = dynamic(() => import('./video-panel-body').then((m) => m.VideoPanel))
