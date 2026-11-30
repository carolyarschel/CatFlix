import type { DatePrecision, Pessoa, SeriesStatus } from '@prisma/client';

/** O que chega para começar (ou editar) o acompanhamento de uma série. */
export interface DadosDoAcompanhamento {
  participantes: Pessoa[];
  status: SeriesStatus;
  /**
   * Quando acabaram a série: `AAAA-MM-DD`, `AAAA-MM` ou `AAAA`, como nas
   * visualizações. Só com `FINALIZADA`, e opcional mesmo assim.
   */
  dataDeFim?: string | null;
  observacao?: string | null;
}

/** "Acabamos a 2ª temporada em 30/11/2026". */
export interface TemporadaAcabada {
  numero: number;
  /** `AAAA-MM-DD`, `AAAA-MM` ou `AAAA`, conforme a precisão */
  data: string;
  precisao: DatePrecision;
}

export interface AcompanhamentoDaSerie {
  id: string;
  titleId: string;
  participantes: Pessoa[];
  status: SeriesStatus;
  fim: { data: string; precisao: DatePrecision } | null;
  observacao: string | null;
  /** as temporadas que este acompanhamento já acabou, em ordem */
  temporadas: TemporadaAcabada[];
  criadoEm: Date;
  atualizadoEm: Date;
}
