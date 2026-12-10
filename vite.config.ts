import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, type Plugin } from 'vite'
import { publicSupabaseEnvNames, validatePublicSupabaseEnv } from './config/supabase-public-env.ts'

const publicSupabaseConfigGuard: Plugin = {
  name: 'relief-public-supabase-config',
  configResolved({ env }) {
    validatePublicSupabaseEnv(env)
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [publicSupabaseConfigGuard, react(), tailwindcss()],
  envPrefix: [...publicSupabaseEnvNames],
  build: {
    rolldownOptions: {
      output: { codeSplitting: { groups: [{ name: 'leaflet', test: /[\\/]node_modules[\\/]leaflet[\\/]/ }] } },
    },
  },
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
})
