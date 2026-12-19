import { Link } from 'react-router-dom'

function PlayBadge() {
  return (
    <span
      role="img"
      aria-label="Bisa streaming"
      title="Bisa streaming"
      className="ml-auto shrink-0 text-violet-600"
    >
      <svg viewBox="0 0 24 24" fill="none" className="block h-4 w-4 sm:h-5 sm:w-5" aria-hidden>
        <circle cx="12" cy="12" r="10.75" stroke="currentColor" strokeWidth="1.75" />
        {/* a bit right of center, where a triangle looks centered */}
        <path
          d="M10 8v8l6-4z"
          fill="currentColor"
          stroke="currentColor"
          strokeWidth="1.25"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  )
}

export default function AnimeCard({ anime, rank, rankIcon, streamable = false }) {
  const title = anime.title_english || anime.title
  const image = anime.images?.webp?.image_url || anime.images?.jpg?.image_url

  return (
    <div className="group relative">
      <Link
        to={`/anime/${anime.mal_id}`}
        draggable={false}
        className="flex flex-col overflow-hidden rounded-2xl bg-white ring-1 ring-zinc-100 transition hover:-translate-y-1 hover:shadow-lg hover:ring-violet-200"
      >
        <div className="aspect-[2/3] overflow-hidden bg-zinc-100">
          <img
            src={image}
            alt={title}
            loading="lazy"
            draggable={false}
            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
          />
        </div>
        <div className="flex flex-1 flex-col gap-1 p-2 sm:gap-1.5 sm:p-4">
          <h3 className="line-clamp-2 min-h-[2rem] text-xs font-medium leading-snug text-zinc-900 sm:min-h-[2.5rem] sm:text-sm">
            {title}
          </h3>
          {/* as tall as the play badge, so cards without one don't end up shorter */}
          <div className="mt-auto flex min-h-4 items-center gap-2 text-[10px] text-zinc-400 sm:min-h-5 sm:text-xs">
            {anime.score && (
              <span className="flex shrink-0 items-center gap-1 font-medium text-amber-500">
                ★ {anime.score}
              </span>
            )}
            {anime.type && <span className="min-w-0 truncate">{anime.type}</span>}
            {streamable && <PlayBadge />}
          </div>
        </div>
      </Link>

      {rank && (
        <span className="pointer-events-none absolute right-2 top-2 z-10 rounded-full bg-black/70 px-2 py-0.5 text-xs font-semibold text-white">
          #{rank} {rankIcon}
        </span>
      )}
    </div>
  )
}
