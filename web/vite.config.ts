import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const api = 'http://127.0.0.1:8080'

export default defineConfig({
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'prosemirror', test: /node_modules\/prosemirror-/ },
            { name: 'tiptap', test: /node_modules\/@tiptap\// },
            { name: 'katex', test: /node_modules\/katex\// },
          ],
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': api, '/healthz': api },
  },
})
