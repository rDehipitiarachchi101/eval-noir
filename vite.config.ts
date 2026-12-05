import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// base './' so the static build works from any path (file server, artifact host, subfolder).
export default defineConfig({
  base: './',
  plugins: [react()],
})
