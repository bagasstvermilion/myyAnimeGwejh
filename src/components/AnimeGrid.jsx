import { useStreamableIds } from '../lib/useStreamableIds'
import AnimeCard from './AnimeCard'

export default function AnimeGrid({ animeList, showRank = false, rankOffset = 0, rankIcon = null }) {
  const streamableIds = useStreamableIds(animeList)

  if (!animeList?.length) return null

  return (
    <div className="grid grid-cols-3 gap-2 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
      {animeList.map((anime, i) => (
        <AnimeCard
          key={anime.mal_id}
          anime={anime}
          rank={showRank ? rankOffset + i + 1 : null}
          rankIcon={rankIcon}
          streamable={streamableIds.has(anime.mal_id)}
        />
      ))}
    </div>
  )
}
