import { useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { catalogQuery, readPick, titleQueryKey } from './otakudesu'
import { matchAnime } from './otakudesuMatch'

function isStreamable(anime, catalog, queryClient) {
  if (readPick(anime.mal_id)) return true
  // opening the anime's "Nonton" tab settled it for sure
  const found = queryClient.getQueryData(titleQueryKey(anime.mal_id))
  if (found) return Boolean(found.slug)
  // a remake that isn't out yet shares its title with the original
  if (anime.status === 'Not Yet Aired') return false
  return Boolean(matchAnime(anime, catalog).match)
}

// the ids of the anime in a list that can be watched in the "Nonton" tab.
// Judged by title alone, since checking each one like the tab does would take
// several requests per anime — so seasons named only by their arc may be
// missing. Empty until the catalog is in, or if it can't be loaded.
export function useStreamableIds(animeList) {
  const queryClient = useQueryClient()
  const { data: catalog } = useQuery({ ...catalogQuery, enabled: Boolean(animeList?.length) })

  return useMemo(() => {
    if (!catalog || !animeList) return new Set()
    return new Set(
      animeList.filter((a) => isStreamable(a, catalog, queryClient)).map((a) => a.mal_id),
    )
  }, [animeList, catalog, queryClient])
}
