import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The app is served under /hoa on test.ledgeracuity.com, so every asset URL starts with /hoa/.
export default defineConfig({
  base: '/hoa/',
  plugins: [react()],
})
