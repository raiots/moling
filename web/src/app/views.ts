import type { View } from '../data/writingState'

export const views = {
  search: { label: '搜索', path: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6' },
  timeline: { label: '随记', path: 'M13 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-8M9 15l1-4L19 2l3 3-9 9-4 1Z' },
  ai: { label: '审稿箱', path: 'M10 4c1 6 2 7 8 8-6 1-7 2-8 8-1-6-2-7-8-8 6-1 7-2 8-8ZM19 2v6m-3-3h6m-3 11v5m-2.5-2.5h5' },
  settings: { label: '设置', path: 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm6 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z' },
} satisfies Record<Exclude<View, 'doc'>, { label: string; path: string }>
