import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { handleWatch } from './server/watchHandler.js'

// Vercel runs api/watch.js in production; `npm run dev` has no functions, so
// this serves the same handler at the same address
function watchApi() {
  return {
    name: 'watch-api',
    configureServer(server) {
      server.middlewares.use('/api/watch', async (req, res, next) => {
        if (req.method !== 'GET') return next()
        try {
          const response = await handleWatch(
            new Request(new URL(req.originalUrl, 'http://localhost'), {
              // as Vercel does, for the rate limit
              headers: { 'x-forwarded-for': req.socket.remoteAddress ?? '' },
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
export default defineConfig({
  plugins: [react(), tailwindcss(), watchApi()],
  server: {
    host: true,
  },
})
