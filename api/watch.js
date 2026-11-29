import { handleWatch } from '../server/watchHandler.js'

// Vercel Function. `npm run dev` serves the same handler (see vite.config.js).
export const GET = handleWatch
