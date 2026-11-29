import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { createWatchHandler } from './server/watchHandler.js'

// Vercel runs api/watch.js in production; `npm run dev` has no functions, so
// this serves the same handler at the same address
function watchApi(env) {
  return {
    name: 'watch-api',
    configureServer(server) {
      const handle = createWatchHandler({
        supabaseUrl: env.VITE_SUPABASE_URL,
        supabaseAnonKey: env.VITE_SUPABASE_ANON_KEY,
      })

      server.middlewares.use('/api/watch', async (req, res, next) => {
        if (req.method !== 'GET') return next()
        try {
          const response = await handle(
            new Request(new URL(req.originalUrl, 'http://localhost'), {
              headers: { authorization: req.headers.authorization ?? '' },
            }),
          )
          res.statusCode = response.status
          response.headers.forEach((value, name) => res.setHeader(name, value))
          res.end(await response.text())
        } catch (error) {
          next(error)
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), watchApi(loadEnv(mode, process.cwd()))],
  server: {
    host: true,
  },
}))
