import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getCatalog,
  getEpisode,
  getWatchDetail,
  resolveBestMirror,
  resolveMirror,
  watchErrorMessage,
} from "../lib/otakudesu";
import { findTitle, matchAnime } from "../lib/otakudesuMatch";
import { fuzzyFilter } from "../lib/fuzzySearch";
import { gradientBorderStyle } from "../lib/gradientBorder";
import Spinner from "./Spinner";

// the catalog barely changes within a visit and is the biggest response
const CATALOG_STALE_MS = 1000 * 60 * 60 * 6;

const DETAIL_STALE_MS = 1000 * 60 * 5;

const MAX_SEARCH_RESULTS = 12;

function detailQuery(slug) {
  return {
    queryKey: ["otakudesuDetail", slug],
    queryFn: () => getWatchDetail(slug),
    staleTime: DETAIL_STALE_MS,
  };
}

// players load third-party pages full of ads: scripts may run, but without
// allow-popups / allow-top-navigation they can't open tabs or drag this
// site's own tab somewhere else
const PLAYER_SANDBOX =
  "allow-scripts allow-same-origin allow-forms allow-presentation";

// which Otakudesu title the user picked for an anime, when the automatic
// match was wrong or missing
function pickKey(animeId) {
  return `otakudesuPick:${animeId}`;
}

function readPick(animeId) {
  try {
    return localStorage.getItem(pickKey(animeId));
  } catch {
    return null;
  }
}

function savePick(animeId, slug) {
  try {
    if (slug) localStorage.setItem(pickKey(animeId), slug);
    else localStorage.removeItem(pickKey(animeId));
  } catch {
    // private mode — the choice just won't be remembered
  }
}

function ErrorNote({ message, onRetry }) {
  return (
    <div className="py-10 text-center text-sm text-zinc-500">
      <p>{message}</p>
      <button
        type="button"
        onClick={onRetry}
        style={gradientBorderStyle()}
        className="mt-3 cursor-pointer rounded-full px-4 py-1.5 text-sm font-medium text-zinc-900 transition hover:opacity-80"
      >
        Coba lagi
      </button>
    </div>
  );
}

function OfficialLinks({ links }) {
  if (!links?.length) return null;

  return (
    <div className="mt-6">
      <h3 className="text-sm font-semibold text-zinc-900">
        Nonton di platform resmi
      </h3>
      <div className="mt-2 flex flex-wrap gap-2">
        {links.map((link) => (
          <a
            key={link.url}
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            style={gradientBorderStyle()}
            className="rounded-full px-4 py-1.5 text-sm font-medium text-zinc-900 transition hover:opacity-80"
          >
            {link.site}
          </a>
        ))}
      </div>
      <p className="mt-2 text-xs text-zinc-400">
        Tergantung negara, dan ada yang perlu langganan.
      </p>
    </div>
  );
}

function TitlePicker({
  catalog,
  candidates,
  currentSlug,
  officialLinks,
  onPick,
  onCancel,
  onReset,
}) {
  const [query, setQuery] = useState("");
  // with nothing similar in the catalog, searching it rarely helps — so the
  // search box stays out of the way until asked for
  const [searching, setSearching] = useState(candidates.length > 0);
  const text = query.trim();

  const results = useMemo(() => {
    if (!text) return candidates;
    const needle = text.toLowerCase();
    const exact = catalog.filter((a) => a.title.toLowerCase().includes(needle));
    return (
      exact.length ? exact : fuzzyFilter(text, catalog, (a) => a.title)
    ).slice(0, MAX_SEARCH_RESULTS);
  }, [text, catalog, candidates]);

  return (
    <div className="max-w-xl">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-base font-semibold text-zinc-900 sm:text-lg">
          {candidates.length
            ? "Pilih judul yang sesuai"
            : "Anime ini belum tersedia"}
        </h2>
        <div className="flex shrink-0 gap-4">
          {onReset && (
            <button
              type="button"
              onClick={onReset}
              className="cursor-pointer text-xs text-violet-600 transition hover:opacity-70 sm:text-sm"
            >
              Hapus pilihan
            </button>
          )}
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="cursor-pointer text-xs text-zinc-400 transition hover:text-zinc-700 sm:text-sm"
            >
              Batal
            </button>
          )}
        </div>
      </div>
      <p className="mt-1 text-xs text-zinc-500 sm:text-sm">
        {candidates.length
          ? "Penulisan judulnya bisa beda dari halaman ini. Cek season-nya juga ya. Kalau gak ada yang pas, berarti belum tersedia."
          : "Gak ada judul yang mirip di katalog streaming."}
      </p>

      {searching ? (
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari judul lain..."
          aria-label="Cari judul"
          // text-base on mobile stops iOS Safari zooming in on focus
          className="mt-4 w-full rounded-full border border-zinc-200 bg-white px-4 py-2 text-base text-zinc-900 placeholder-zinc-400 outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100 sm:text-sm"
        />
      ) : (
        <button
          type="button"
          onClick={() => setSearching(true)}
          className="mt-2 cursor-pointer text-xs text-violet-600 transition hover:opacity-70 sm:text-sm"
        >
          Cari manual di katalog
        </button>
      )}

      {results.length ? (
        <ul className="mt-3 space-y-2">
          {results.map((a) => (
            <li key={a.slug}>
              <button
                type="button"
                onClick={() => onPick(a.slug)}
                className={`w-full cursor-pointer rounded-xl bg-white px-4 py-2.5 text-left text-sm font-medium text-zinc-900 ring-1 transition hover:ring-violet-300 ${
                  a.slug === currentSlug ? "ring-violet-400" : "ring-zinc-100"
                }`}
              >
                {a.title}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        text && (
          <p className="py-8 text-center text-sm text-zinc-400">
            Gak ada judul yang cocok dengan "{text}".
          </p>
        )
      )}

      <OfficialLinks links={officialLinks} />
    </div>
  );
}

function Player({ episodeSlug }) {
  // null = pick the first server that works
  const [chosen, setChosen] = useState(null);

  const episode = useQuery({
    queryKey: ["otakudesuEpisode", episodeSlug],
    queryFn: () => getEpisode(episodeSlug),
  });
  const mirrors = episode.data?.mirrors ?? [];

  const player = useQuery({
    queryKey: ["otakudesuPlayer", episodeSlug, chosen?.content ?? "auto"],
    queryFn: () =>
      chosen ? resolveMirror(chosen) : resolveBestMirror(mirrors),
    enabled: mirrors.length > 0,
    // a new iframe URL would restart the video
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const active = chosen ?? player.data?.mirror;

  let screen;
  if (episode.isError) {
    screen = (
      <ErrorNote
        message={watchErrorMessage(episode.error, "Gagal memuat episode.")}
        onRetry={episode.refetch}
      />
    );
  } else if (episode.isSuccess && !mirrors.length) {
    screen = (
      <p className="py-10 text-center text-sm text-zinc-500">
        Episode ini belum punya server streaming.
      </p>
    );
  } else if (player.isError) {
    screen = (
      <ErrorNote
        message={watchErrorMessage(
          player.error,
          "Server ini gagal dimuat. Coba lagi atau pilih server lain.",
        )}
        onRetry={player.refetch}
      />
    );
  } else if (!player.data) {
    screen = <Spinner label="Menyiapkan player..." />;
  } else if (!player.data.embeddable) {
    screen = (
      <div className="px-6 py-10 text-center text-sm text-zinc-500">
        <p>Server ini gak bisa diputar langsung di sini.</p>
        <a
          href={player.data.url}
          target="_blank"
          rel="noopener noreferrer"
          style={gradientBorderStyle()}
          className="mt-3 inline-block rounded-full px-4 py-1.5 font-medium text-zinc-900 transition hover:opacity-80"
        >
          Buka di tab baru
        </a>
      </div>
    );
  } else {
    screen = (
      <iframe
        key={player.data.url}
        src={player.data.url}
        title={episode.data.title}
        sandbox={PLAYER_SANDBOX}
        allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
        allowFullScreen
        referrerPolicy="no-referrer"
        className="h-full w-full border-0"
      />
    );
  }

  const playing = Boolean(player.data?.embeddable) && !player.isError;

  return (
    <div>
      <div
        className={`flex aspect-video w-full items-center justify-center overflow-hidden rounded-2xl ring-1 ring-zinc-100 ${
          playing ? "bg-black" : "bg-white"
        }`}
      >
        {screen}
      </div>

      {episode.data && (
        <p className="mt-3 font-display text-sm font-semibold text-zinc-900 sm:text-base">
          {episode.data.title}
        </p>
      )}

      {mirrors.length > 0 && (
        <div className="mt-3">
          <p className="text-xs text-zinc-400">Server</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {mirrors.map((m) => (
              <button
                key={m.content}
                type="button"
                onClick={() => setChosen(m)}
                aria-pressed={active?.content === m.content}
                className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium ring-1 transition hover:ring-violet-300 ${
                  active?.content === m.content
                    ? "bg-violet-50 text-violet-700 ring-violet-400"
                    : "bg-white text-zinc-600 ring-zinc-200"
                }`}
              >
                {m.provider} {m.quality}
              </button>
            ))}
          </div>
          {playing && (
            <p className="mt-3 text-xs text-zinc-400">
              Videonya gak muncul? Ganti server atau{" "}
              <a
                href={player.data.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-violet-600 transition hover:opacity-70"
              >
                buka di tab baru
              </a>
              .
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// `episodeSlug` / `onSelectEpisode` are owned by the page, which keeps the
// chosen episode in the URL
export default function WatchAnime({ anime, episodeSlug, onSelectEpisode }) {
  const [picked, setPicked] = useState(() => readPick(anime.mal_id));
  const [picking, setPicking] = useState(false);

  const catalog = useQuery({
    queryKey: ["otakudesuCatalog"],
    queryFn: getCatalog,
    staleTime: CATALOG_STALE_MS,
    gcTime: CATALOG_STALE_MS,
  });

  const matches = useMemo(
    () => catalog.data && matchAnime(anime, catalog.data),
    [anime, catalog.data],
  );

  // the user's own pick is final; otherwise work out which title this is
  const queryClient = useQueryClient();
  const found = useQuery({
    queryKey: ["otakudesuTitle", anime.mal_id],
    queryFn: () =>
      findTitle(anime, matches, (s) => queryClient.fetchQuery(detailQuery(s))),
    enabled: Boolean(matches) && !picked,
    staleTime: CATALOG_STALE_MS,
    gcTime: CATALOG_STALE_MS,
  });

  const slug = picked ?? found.data?.slug ?? null;
  const detail = useQuery({ ...detailQuery(slug), enabled: Boolean(slug) });

  function choose(newSlug) {
    savePick(anime.mal_id, newSlug);
    setPicked(newSlug);
    setPicking(false);
    onSelectEpisode(null);
  }

  if (catalog.isError) {
    return (
      <ErrorNote
        message={watchErrorMessage(
          catalog.error,
          "Server streaming lagi gak bisa dihubungi.",
        )}
        onRetry={catalog.refetch}
      />
    );
  }
  if (
    catalog.isPending ||
    (!picked && found.isPending) ||
    (slug && detail.isPending)
  ) {
    return <Spinner label="Mencari episode..." />;
  }

  if (picking || (!slug && !found.isError)) {
    // asking to change the title shows everything; being asked to choose
    // leaves out what's already known to be wrong
    const candidates = picking
      ? matches.candidates
      : matches.candidates.filter(
          (a) => !found.data?.ruledOut.includes(a.slug),
        );

    return (
      <TitlePicker
        key={picking ? "change" : "choose"}
        catalog={catalog.data}
        candidates={candidates}
        currentSlug={slug}
        officialLinks={anime.streamingLinks}
        onPick={choose}
        onCancel={picking ? () => setPicking(false) : null}
        onReset={picked ? () => choose(null) : null}
      />
    );
  }

  const changeTitle = (
    <button
      type="button"
      onClick={() => setPicking(true)}
      className="shrink-0 cursor-pointer text-xs text-violet-600 transition hover:opacity-70 sm:text-sm"
    >
      Judul salah? Ganti
    </button>
  );

  if (!detail.data) {
    return (
      <div>
        <ErrorNote
          message={watchErrorMessage(
            detail.error ?? found.error,
            "Gagal memuat daftar episode.",
          )}
          onRetry={slug ? detail.refetch : found.refetch}
        />
        <div className="text-center">{changeTitle}</div>
      </div>
    );
  }

  const { episodes } = detail.data;
  // an episode left in the URL from another title is ignored
  const current = episodes.find((e) => e.slug === episodeSlug) ?? null;

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-xs text-zinc-500 sm:text-sm">
          {detail.data.title}
        </p>
        {changeTitle}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        {current ? (
          <Player key={current.slug} episodeSlug={current.slug} />
        ) : (
          <div className="flex aspect-video w-full items-center justify-center rounded-2xl bg-white px-6 text-center text-sm text-zinc-400 ring-1 ring-zinc-100">
            {episodes.length
              ? "Pilih episode buat mulai nonton."
              : "Belum ada episode yang rilis."}
          </div>
        )}

        {episodes.length > 0 && (
          <div>
            <h3 className="mb-3 text-sm font-semibold text-zinc-900">
              Episode ({episodes.length})
            </h3>
            <ul className="grid max-h-[420px] grid-cols-[repeat(auto-fill,minmax(3.25rem,1fr))] gap-2 overflow-y-auto overscroll-contain p-1 [scrollbar-color:#ddd6fe_transparent] [scrollbar-width:thin]">
              {episodes.map((e) => {
                const active = e.slug === current?.slug;
                return (
                  <li
                    key={e.slug}
                    // numbers fit a cell; titles (movies, specials) need a row
                    className={e.label.length > 5 ? "col-span-full" : ""}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectEpisode(e.slug)}
                      title={e.title}
                      aria-current={active ? "true" : undefined}
                      className={`w-full cursor-pointer rounded-xl px-2 py-2 text-sm font-medium ring-1 transition hover:ring-violet-300 ${
                        active
                          ? "bg-violet-50 text-violet-700 ring-violet-400"
                          : "bg-white text-zinc-700 ring-zinc-100"
                      }`}
                    >
                      {e.label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
