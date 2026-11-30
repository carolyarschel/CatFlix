import { describe, expect, it } from 'vitest';
import { normalizarMetadataDaSerie, normalizarTemporadas, precisaAtualizarSerie } from './tmdb.parse';
import { tmdbTvSchema } from './tmdb.schemas';

/**
 * Séries (30/11/2026): `/tv/{id}` no mesmo formato de metadata do filme, para
 * o catálogo gravar pelo mesmo caminho. O payload segue a forma da resposta
 * do TMDB, enxuta para o que o parse lê.
 */

const walkingDead = tmdbTvSchema.parse({
  id: 1402,
  name: 'The Walking Dead',
  original_name: 'The Walking Dead',
  overview: 'Rick Grimes acorda de um coma.',
  first_air_date: '2010-10-31',
  status: 'Ended',
  episode_run_time: [0, 42],
  poster_path: '/poster.jpg',
  genres: [
    { id: 10759, name: 'Action & Adventure' },
    { id: 18, name: 'Drama' },
  ],
  created_by: [{ id: 4027, name: 'Frank Darabont', profile_path: null }],
  seasons: [
    { season_number: 2, episode_count: 13, name: 'Temporada 2', air_date: '2011-10-16' },
    { season_number: 0, episode_count: 40, name: 'Especiais', air_date: null },
    { season_number: 1, episode_count: 6, name: 'Temporada 1', air_date: '2010-10-31' },
  ],
  credits: {
    cast: [{ id: 1, name: 'Andrew Lincoln', character: 'Rick Grimes', order: 0 }],
    crew: [{ id: 9, name: 'Diretor de um episódio', job: 'Director' }],
  },
  external_ids: { imdb_id: 'tt1520211', tvdb_id: 153021 },
  'watch/providers': {
    results: {
      BR: { flatrate: [{ provider_id: 8, provider_name: 'Netflix', logo_path: '/n.png', display_priority: 1 }] },
    },
  },
});

describe('normalizarMetadataDaSerie', () => {
  const metadata = normalizarMetadataDaSerie(walkingDead);

  it('marca como série, com o id de /tv', () => {
    expect(metadata.mediaType).toBe('series');
    expect(metadata.tmdbId).toBe(1402);
    expect(metadata.title).toBe('The Walking Dead');
    expect(metadata.imdbId).toBe('tt1520211');
  });

  it('temporadas em ordem, sem a 0 (especiais)', () => {
    expect(metadata.temporadas?.map((t) => [t.numero, t.episodios])).toEqual([
      [1, 6],
      [2, 13],
    ]);
  });

  it('criação vira crédito `creator`; diretor de episódio fica de fora', () => {
    expect(metadata.credits.map((c) => `${c.role}:${c.name}`)).toEqual([
      'creator:Frank Darabont',
      'cast:Andrew Lincoln',
    ]);
  });

  it('duração é a de um episódio, ignorando o 0; estreia é a do primeiro episódio', () => {
    expect(metadata.runtimeMinutes).toBe(42);
    expect(metadata.year).toBe(2010);
    expect(metadata.releaseDateBr).toBeNull();
  });

  it('lê os provedores do país configurado, como no filme', () => {
    expect(metadata.provedores).toHaveLength(1);
  });
});

describe('normalizarTemporadas', () => {
  it('sem `seasons`, nenhuma temporada', () => {
    expect(normalizarTemporadas({ seasons: null })).toEqual([]);
  });
});

describe('precisaAtualizarSerie', () => {
  const agora = new Date('2026-11-30T12:00:00Z');
  const diasAtras = (n: number) => new Date(agora.getTime() - n * 86_400_000);
  const config = { lancamentoDias: 7, acervoDias: 90 };

  it('série em exibição vence em 7 dias: ganha temporada e episódio', () => {
    expect(precisaAtualizarSerie({ productionStatus: 'Returning Series', metadataUpdatedAt: diasAtras(8) }, config, agora)).toBe(true);
  });

  it('série encerrada vence em 90', () => {
    expect(precisaAtualizarSerie({ productionStatus: 'Ended', metadataUpdatedAt: diasAtras(8) }, config, agora)).toBe(false);
    expect(precisaAtualizarSerie({ productionStatus: 'Ended', metadataUpdatedAt: diasAtras(91) }, config, agora)).toBe(true);
  });

  it('nunca lida vence sempre', () => {
    expect(precisaAtualizarSerie({ productionStatus: 'Ended', metadataUpdatedAt: null }, config, agora)).toBe(true);
  });
});
