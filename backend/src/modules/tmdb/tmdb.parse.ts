import { tmdbConfig, urlDeImagemTmdb } from '../../config/metadata';
import type {
  CandidatoSerie,
  CandidatoTmdb,
  CreditoNormalizado,
  MetadataNormalizada,
  ProvedorNormalizado,
  TemporadaNormalizada,
} from './tmdb.types';
import type { TmdbMovie, TmdbSearchResult, TmdbTv, TmdbTvSearchResult } from './tmdb.schemas';

/** "2024-02-27" → Date. Vazio, "" ou lixo → null. */
export function dataDeLancamento(valor: string | null | undefined): Date | null {
  if (!valor) return null;
  const data = new Date(`${valor}T00:00:00Z`);
  return Number.isNaN(data.getTime()) ? null : data;
}

export function anoDeLancamento(valor: string | null | undefined): number | null {
  const data = dataDeLancamento(valor);
  return data ? data.getUTCFullYear() : null;
}

/**
 * A metadata deste filme já venceu? (cineon-expansao §5.3)
 *
 * Lançamento — ainda não estreou, ou estreou há até 90 dias — vence em 7 dias:
 * elenco, sinopse e data mudam muito nessa fase. O resto, em 90.
 *
 * Sem data, o status de produção decide: filme anunciado ("Planned", "In
 * Production"…) costuma vir sem data e é lançamento; um "Released" sem data é
 * filme antigo que o TMDB nunca datou, e reconsultá-lo toda semana não traria
 * nada.
 */
export function precisaAtualizarMetadata(
  filme: {
    releaseDate: Date | null;
    productionStatus: string | null;
    metadataUpdatedAt: Date | null;
  },
  config: { janelaDeLancamentoDias: number; lancamentoDias: number; acervoDias: number },
  agora = new Date(),
): boolean {
  if (!filme.metadataUpdatedAt) return true;

  const dia = 86_400_000;
  const diasDesdeORefresh = (agora.getTime() - filme.metadataUpdatedAt.getTime()) / dia;

  const lancamento = filme.releaseDate
    ? (agora.getTime() - filme.releaseDate.getTime()) / dia <= config.janelaDeLancamentoDias
    : filme.productionStatus !== 'Released';

  return diasDesdeORefresh >= (lancamento ? config.lancamentoDias : config.acervoDias);
}

/** `runtime` vem 0 em filme não lançado; 0 minuto não é duração. */
function minutos(runtime: number | null | undefined): number | null {
  return typeof runtime === 'number' && runtime > 0 ? runtime : null;
}

export function normalizarCandidato(bruto: TmdbSearchResult): CandidatoTmdb {
  return {
    tmdbId: bruto.id,
    title: bruto.title,
    originalTitle: bruto.original_title ?? null,
    year: anoDeLancamento(bruto.release_date),
    releaseDate: dataDeLancamento(bruto.release_date),
    overview: bruto.overview ?? null,
    posterUrl: urlDeImagemTmdb(bruto.poster_path, 'poster'),
    popularity: bruto.popularity ?? null,
  };
}

/**
 * Diretor sai do crew com `job === 'Director'`; elenco principal são os
 * primeiros N do cast, na ordem que o TMDB já entrega (§5.2).
 */
export function normalizarCreditos(filme: Pick<TmdbMovie, 'credits'>): CreditoNormalizado[] {
  const creditos: CreditoNormalizado[] = [];
  const jaVistos = new Set<string>();

  for (const pessoa of filme.credits?.crew ?? []) {
    if (pessoa.job !== 'Director') continue;
    const chave = `director:${pessoa.id}`;
    if (jaVistos.has(chave)) continue;
    jaVistos.add(chave);

    creditos.push({
      tmdbId: pessoa.id,
      name: pessoa.name,
      profileUrl: urlDeImagemTmdb(pessoa.profile_path, 'perfil'),
      role: 'director',
      character: null,
      order: null,
    });
  }

  const elenco = [...(filme.credits?.cast ?? [])]
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
    .slice(0, tmdbConfig.castLimit);

  for (const pessoa of elenco) {
    const chave = `cast:${pessoa.id}`;
    if (jaVistos.has(chave)) continue;
    jaVistos.add(chave);

    creditos.push({
      tmdbId: pessoa.id,
      name: pessoa.name,
      profileUrl: urlDeImagemTmdb(pessoa.profile_path, 'perfil'),
      role: 'cast',
      character: pessoa.character ?? null,
      order: pessoa.order ?? null,
    });
  }

  return creditos;
}

/** Códigos de `release_dates[].type` (documentação do TMDB, conferida em 18/11/2026). */
const LANCAMENTO_EM_CINEMA = 3;
const LANCAMENTO_LIMITADO = 2;

/**
 * Estreia nos cinemas do país configurado (`TMDB_REGION`, Brasil), do bloco
 * `release_dates`.
 *
 * Regra (cineon-expansao §5.1): a data de cinema (`type` 3) **mais antiga**; só
 * sem nenhuma, a de cinema limitado (2). Ignoramos 1 (festival), 4 (digital),
 * 5 (físico) e 6 (TV).
 *
 * As duas metades da regra importam, e há caso real para cada uma: *Duna: Parte
 * Dois* tem, no Brasil, tipo 3 em 29/02/2024 e tipo 2 em 03/12/2026 — a
 * reexibição. "Qualquer data de cinema" ou "a mais recente" dariam a da
 * reexibição como estreia.
 */
export function estreiaNoBrasil(filme: TmdbMovie): Date | null {
  const pais = filme.release_dates?.results?.find((r) => r.iso_3166_1 === tmdbConfig.region);
  if (!pais?.release_dates?.length) return null;

  const maisAntigaDoTipo = (tipo: number): Date | null =>
    pais
      .release_dates!.filter((d) => d.type === tipo)
      .map((d) => new Date(d.release_date))
      .filter((d) => !Number.isNaN(d.getTime()))
      .sort((a, b) => a.getTime() - b.getTime())[0] ?? null;

  return maisAntigaDoTipo(LANCAMENTO_EM_CINEMA) ?? maisAntigaDoTipo(LANCAMENTO_LIMITADO);
}

const TIPOS_DE_PROVEDOR = ['flatrate', 'free', 'ads', 'rent', 'buy'] as const;

/**
 * Onde assistir no país configurado (`TMDB_REGION`), do bloco
 * `watch/providers` (cineon-expansao §6). É dado do JustWatch.
 *
 * `null` quando o bloco nem veio — o pedido não tinha o append, e não dá para
 * dizer nada; `[]` quando veio e o país não tem serviço nenhum.
 */
export function normalizarProvedores(
  filme: Pick<TmdbMovie, 'watch/providers'>,
): ProvedorNormalizado[] | null {
  const bloco = filme['watch/providers'];
  if (!bloco) return null;

  const pais = bloco.results?.[tmdbConfig.region];
  if (!pais) return [];

  return TIPOS_DE_PROVEDOR.flatMap((tipo) =>
    (pais[tipo] ?? []).map((p) => ({
      tmdbId: p.provider_id,
      nome: p.provider_name,
      logoUrl: urlDeImagemTmdb(p.logo_path, 'logo'),
      tipo,
      prioridade: p.display_priority ?? null,
    })),
  );
}

export function normalizarMetadata(filme: TmdbMovie): MetadataNormalizada {
  const estreiaBr = estreiaNoBrasil(filme);

  return {
    tmdbId: filme.id,
    imdbId: filme.external_ids?.imdb_id || null,
    tvdbId: filme.external_ids?.tvdb_id ?? null,

    title: filme.title,
    originalTitle: filme.original_title ?? null,
    overview: filme.overview || null,
    // o pedido sai no idioma principal; `obterMetadata` troca isto quando
    // precisa buscar a sinopse no idioma de reserva
    overviewLanguage: filme.overview ? tmdbConfig.language : null,
    productionStatus: filme.status || null,
    runtimeMinutes: minutos(filme.runtime),
    releaseDate: dataDeLancamento(filme.release_date),
    year: anoDeLancamento(filme.release_date),
    releaseDateBr: estreiaBr,
    yearBr: estreiaBr ? estreiaBr.getUTCFullYear() : null,

    posterUrl: urlDeImagemTmdb(filme.poster_path, 'poster'),
    backdropUrl: urlDeImagemTmdb(filme.backdrop_path, 'backdrop'),

    genres: (filme.genres ?? []).map((g) => ({ tmdbId: g.id, name: g.name })),
    provedores: normalizarProvedores(filme),
    companies: (filme.production_companies ?? []).map((c) => ({
      tmdbId: c.id,
      name: c.name,
      logoUrl: urlDeImagemTmdb(c.logo_path, 'logo'),
      originCountry: c.origin_country ?? null,
    })),
    credits: normalizarCreditos(filme),
  };
}

// ── séries (30/11/2026) ─────────────────────────────────────

/** Status do TMDB de série que ainda muda: temporada nova, episódio novo. */
const SERIE_EM_ANDAMENTO = new Set(['Returning Series', 'In Production', 'Planned', 'Pilot']);

/**
 * A metadata desta série já venceu? Série em exibição ganha temporada e
 * episódio — e é isso que a tela de temporadas mostra —, então vence na
 * cadência de lançamento; série encerrada ou cancelada, na do acervo.
 *
 * Não reaproveita `precisaAtualizarMetadata`: lá a data decide, e a data de
 * série é a do primeiro episódio — *The Walking Dead* "estreou" em 2010.
 */
export function precisaAtualizarSerie(
  serie: { productionStatus: string | null; metadataUpdatedAt: Date | null },
  config: { lancamentoDias: number; acervoDias: number },
  agora = new Date(),
): boolean {
  if (!serie.metadataUpdatedAt) return true;
  const dias = (agora.getTime() - serie.metadataUpdatedAt.getTime()) / 86_400_000;
  const emAndamento = !serie.productionStatus || SERIE_EM_ANDAMENTO.has(serie.productionStatus);
  return dias >= (emAndamento ? config.lancamentoDias : config.acervoDias);
}

export function normalizarCandidatoSerie(bruto: TmdbTvSearchResult): CandidatoSerie {
  return {
    tmdbId: bruto.id,
    title: bruto.name,
    originalTitle: bruto.original_name ?? null,
    year: anoDeLancamento(bruto.first_air_date),
    posterUrl: urlDeImagemTmdb(bruto.poster_path, 'poster'),
  };
}

/** As temporadas numeradas, em ordem; a 0 ("Especiais") fica de fora. */
export function normalizarTemporadas(serie: Pick<TmdbTv, 'seasons'>): TemporadaNormalizada[] {
  return (serie.seasons ?? [])
    .filter((t) => t.season_number >= 1)
    .sort((a, b) => a.season_number - b.season_number)
    .map((t) => ({
      numero: t.season_number,
      nome: t.name?.trim() || null,
      episodios: typeof t.episode_count === 'number' ? t.episode_count : null,
      estreia: dataDeLancamento(t.air_date),
      posterUrl: urlDeImagemTmdb(t.poster_path, 'poster'),
    }));
}

/**
 * Série no mesmo formato do filme, para o catálogo gravar pelo mesmo caminho.
 *
 * - **criação** (`created_by`) entra como crédito `creator`: é o que o
 *   detalhe mostra no lugar do "Dir.";
 * - **duração** é a de um episódio (a primeira de `episode_run_time`);
 * - **estreia** é a do primeiro episódio, sem a data do Brasil (o TMDB não tem
 *   o equivalente de `release_dates` para série), então sai como "mundial".
 */
export function normalizarMetadataDaSerie(serie: TmdbTv): MetadataNormalizada {
  const criadores: CreditoNormalizado[] = [];
  const vistos = new Set<number>();
  for (const pessoa of serie.created_by ?? []) {
    if (vistos.has(pessoa.id)) continue;
    vistos.add(pessoa.id);
    criadores.push({
      tmdbId: pessoa.id,
      name: pessoa.name,
      profileUrl: urlDeImagemTmdb(pessoa.profile_path, 'perfil'),
      role: 'creator',
      character: null,
      order: null,
    });
  }

  // `credits` de série não tem diretor de verdade (cada episódio tem o seu):
  // fica só o elenco
  const elenco = normalizarCreditos(serie).filter((c) => c.role === 'cast');

  return {
    mediaType: 'series',
    temporadas: normalizarTemporadas(serie),
    tmdbId: serie.id,
    imdbId: serie.external_ids?.imdb_id || null,
    tvdbId: serie.external_ids?.tvdb_id ?? null,

    title: serie.name,
    originalTitle: serie.original_name ?? null,
    overview: serie.overview || null,
    overviewLanguage: serie.overview ? tmdbConfig.language : null,
    productionStatus: serie.status || null,
    runtimeMinutes: minutos(serie.episode_run_time?.find((m) => m > 0)),
    releaseDate: dataDeLancamento(serie.first_air_date),
    year: anoDeLancamento(serie.first_air_date),
    releaseDateBr: null,
    yearBr: null,

    posterUrl: urlDeImagemTmdb(serie.poster_path, 'poster'),
    backdropUrl: urlDeImagemTmdb(serie.backdrop_path, 'backdrop'),

    genres: (serie.genres ?? []).map((g) => ({ tmdbId: g.id, name: g.name })),
    provedores: normalizarProvedores(serie),
    companies: (serie.production_companies ?? []).map((c) => ({
      tmdbId: c.id,
      name: c.name,
      logoUrl: urlDeImagemTmdb(c.logo_path, 'logo'),
      originCountry: c.origin_country ?? null,
    })),
    credits: [...criadores, ...elenco],
  };
}

/** Nomes de diretor e elenco, para o componente de crédito do score (§7.2). */
export function nomesParaMatching(metadata: MetadataNormalizada): {
  diretores: string[];
  elenco: string[];
} {
  return {
    diretores: metadata.credits.filter((c) => c.role === 'director').map((c) => c.name),
    elenco: metadata.credits.filter((c) => c.role === 'cast').map((c) => c.name),
  };
}
