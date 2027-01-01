import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({ command }) => {
  // The shared root .env has NODE_ENV=development, which would otherwise ship React's dev build.
  if (command === 'build') process.env.VITE_USER_NODE_ENV = 'production'
  return {
    plugins: [react(), tailwindcss()],
    envDir: '..',
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': 'http://localhost:4000',
        '/events': 'http://localhost:4000',
      },
    },
  }
})
