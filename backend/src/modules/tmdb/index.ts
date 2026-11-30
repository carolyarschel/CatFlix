export { TmdbClient } from './tmdb.client';
export type { TmdbClientOptions, RespostaTmdb } from './tmdb.client';
export {
  anoDeLancamento,
  dataDeLancamento,
  nomesParaMatching,
  normalizarCandidato,
  normalizarCandidatoSerie,
  normalizarCreditos,
  normalizarMetadata,
  normalizarMetadataDaSerie,
  normalizarProvedores,
  precisaAtualizarMetadata,
  precisaAtualizarSerie,
} from './tmdb.parse';
export type {
  CandidatoSerie,
  CandidatoTmdb,
  CreditoNormalizado,
  MetadataNormalizada,
  ProvedorNormalizado,
  TemporadaNormalizada,
} from './tmdb.types';
export type { TmdbMovie, TmdbSearchResponse, TmdbSearchResult } from './tmdb.schemas';
