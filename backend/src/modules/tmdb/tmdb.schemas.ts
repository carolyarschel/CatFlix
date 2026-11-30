import { z } from 'zod';

/**
 * Schemas do TMDB (§5.2). Mesmo princípio do módulo ingresso: estrito no que
 * alimenta o catálogo, permissivo no resto.
 *
 * O TMDB é bem mais estável e documentado que o ingresso, mas a regra de ouro
 * do projeto não muda: payload que não bate com o schema não atualiza nada.
 */

// ── busca ────────────────────────────────────────────────────

export const tmdbSearchResultSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  original_title: z.string().nullish(),
  original_language: z.string().nullish(),
  release_date: z.string().nullish(),
  overview: z.string().nullish(),
  poster_path: z.string().nullish(),
  backdrop_path: z.string().nullish(),
  popularity: z.number().nullish(),
  vote_average: z.number().nullish(),
  vote_count: z.number().int().nullish(),
  genre_ids: z.array(z.number().int()).nullish(),
  adult: z.boolean().nullish(),
});

export const tmdbSearchResponseSchema = z.object({
  page: z.number().int(),
  /** 0 quando não há resultado — não é erro, é ausência */
  total_results: z.number().int(),
  total_pages: z.number().int(),
  results: z.array(tmdbSearchResultSchema),
});

// ── detalhe ──────────────────────────────────────────────────

const personSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  profile_path: z.string().nullish(),
});

export const tmdbCastSchema = personSchema.extend({
  character: z.string().nullish(),
  order: z.number().int().nullish(),
});

export const tmdbCrewSchema = personSchema.extend({
  /** "Director" é o que interessa (§5.2) */
  job: z.string().nullish(),
  department: z.string().nullish(),
});

/** Um serviço dentro de `watch/providers`. */
export const tmdbProviderSchema = z.object({
  provider_id: z.number().int(),
  provider_name: z.string(),
  logo_path: z.string().nullish(),
  display_priority: z.number().int().nullish(),
});

export const tmdbMovieSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  original_title: z.string().nullish(),
  original_language: z.string().nullish(),
  overview: z.string().nullish(),
  /** minutos; pode vir 0 ou null em filme não lançado */
  runtime: z.number().int().nullish(),
  release_date: z.string().nullish(),
  status: z.string().nullish(),
  poster_path: z.string().nullish(),
  backdrop_path: z.string().nullish(),
  vote_average: z.number().nullish(),
  vote_count: z.number().int().nullish(),
  genres: z.array(z.object({ id: z.number().int(), name: z.string() })).nullish(),
  production_companies: z
    .array(
      z.object({
        id: z.number().int(),
        name: z.string(),
        logo_path: z.string().nullish(),
        origin_country: z.string().nullish(),
      }),
    )
    .nullish(),

  // vindos do append_to_response
  credits: z
    .object({
      cast: z.array(tmdbCastSchema).nullish(),
      crew: z.array(tmdbCrewSchema).nullish(),
    })
    .nullish(),
  /**
   * Datas de lançamento por país (do `append_to_response`).
   * `type`: 1 estreia, 2 cinema limitado, 3 CINEMA, 4 digital, 5 físico, 6 TV.
   */
  release_dates: z
    .object({
      results: z
        .array(
          z.object({
            iso_3166_1: z.string(),
            release_dates: z
              .array(z.object({ release_date: z.string(), type: z.number().int().nullish() }))
              .nullish(),
          }),
        )
        .nullish(),
    })
    .nullish(),
  /**
   * Onde assistir, por país (do `append_to_response`, chave `watch/providers`;
   * conferido na API real em 18/11/2026). Dado do JustWatch: quem mostra
   * precisa atribuir (cineon-expansao §5.4).
   */
  'watch/providers': z
    .object({
      results: z
        .record(
          z.string(),
          z.object({
            link: z.string().nullish(),
            flatrate: z.array(tmdbProviderSchema).nullish(),
            free: z.array(tmdbProviderSchema).nullish(),
            ads: z.array(tmdbProviderSchema).nullish(),
            rent: z.array(tmdbProviderSchema).nullish(),
            buy: z.array(tmdbProviderSchema).nullish(),
          }),
        )
        .nullish(),
    })
    .nullish(),
  external_ids: z
    .object({
      /** ponte para o OMDb (§5.3: busca SEMPRE por imdb_id) */
      imdb_id: z.string().nullish(),
      /** previsto para o Sonarr (§13) */
      tvdb_id: z.number().int().nullish(),
    })
    .nullish(),
});

/** `/movie/{id}/credits` sozinho — a busca do "+" só quer o diretor. */
export const tmdbCreditsSchema = z.object({
  id: z.number().int(),
  cast: z.array(tmdbCastSchema).nullish(),
  crew: z.array(tmdbCrewSchema).nullish(),
});

// ── séries (30/11/2026) ─────────────────────────────────────

/** Um resultado de `search/tv`: `name` no lugar de `title`, `first_air_date` no de `release_date`. */
export const tmdbTvSearchResultSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  original_name: z.string().nullish(),
  first_air_date: z.string().nullish(),
  overview: z.string().nullish(),
  poster_path: z.string().nullish(),
  popularity: z.number().nullish(),
});

export const tmdbTvSearchResponseSchema = z.object({
  page: z.number().int(),
  total_results: z.number().int(),
  total_pages: z.number().int(),
  results: z.array(tmdbTvSearchResultSchema),
});

/**
 * `/tv/{id}` com `credits,external_ids,watch/providers`. Os blocos que a
 * série divide com o filme (gêneros, estúdios, créditos, provedores, ids
 * externos) têm o mesmo formato, e reaproveitam os schemas de cima.
 */
export const tmdbTvSchema = tmdbMovieSchema
  .pick({
    id: true,
    original_language: true,
    overview: true,
    status: true,
    poster_path: true,
    backdrop_path: true,
    vote_average: true,
    vote_count: true,
    genres: true,
    production_companies: true,
    credits: true,
    'watch/providers': true,
    external_ids: true,
  })
  .extend({
    name: z.string(),
    original_name: z.string().nullish(),
    first_air_date: z.string().nullish(),
    last_air_date: z.string().nullish(),
    /** minutos por episódio; o TMDB costuma devolver vazio em série nova */
    episode_run_time: z.array(z.number().int()).nullish(),
    number_of_seasons: z.number().int().nullish(),
    number_of_episodes: z.number().int().nullish(),
    created_by: z
      .array(z.object({ id: z.number().int(), name: z.string(), profile_path: z.string().nullish() }))
      .nullish(),
    seasons: z
      .array(
        z.object({
          season_number: z.number().int(),
          name: z.string().nullish(),
          episode_count: z.number().int().nullish(),
          air_date: z.string().nullish(),
          poster_path: z.string().nullish(),
        }),
      )
      .nullish(),
  });

/** Corpo de erro do TMDB: chega com 401 ou 404, sempre com este formato. */
export const tmdbErrorSchema = z.object({
  status_code: z.number().int(),
  status_message: z.string(),
  success: z.boolean().nullish(),
});

export type TmdbSearchResult = z.infer<typeof tmdbSearchResultSchema>;
export type TmdbSearchResponse = z.infer<typeof tmdbSearchResponseSchema>;
export type TmdbMovie = z.infer<typeof tmdbMovieSchema>;
export type TmdbCast = z.infer<typeof tmdbCastSchema>;
export type TmdbCrew = z.infer<typeof tmdbCrewSchema>;
export type TmdbTvSearchResult = z.infer<typeof tmdbTvSearchResultSchema>;
export type TmdbTvSearchResponse = z.infer<typeof tmdbTvSearchResponseSchema>;
export type TmdbTv = z.infer<typeof tmdbTvSchema>;
