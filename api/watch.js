import { createWatchHandler } from '../server/watchHandler.js'

// Vercel Function. `npm run dev` serves the same handler (see vite.config.js).
export const GET = createWatchHandler({
  supabaseUrl: process.env.VITE_SUPABASE_URL,
  supabaseAnonKey: process.env.VITE_SUPABASE_ANON_KEY,
})
