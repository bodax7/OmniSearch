import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// base './' so the same build works on GitHub Pages (sub-folder) and inside the Android app.
export default defineConfig({
  base: './',
  plugins: [react()],
  test: { environment: 'node' },
} as never)
