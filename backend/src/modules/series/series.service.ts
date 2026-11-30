import type { Pessoa, Prisma, PrismaClient } from '@prisma/client';
import { NotFoundError, ValidationError } from '../../shared/errors';
import { prisma } from '../../shared/prisma';
// arquivos dos serviços, não os barris: os barris exportam rotas
import { diaNoFuso } from '../cinemas/cinemas.queries';
import { fusoDaCidade } from '../cinemas/cinemas.service';
import { escreverDataComPrecisao, lerDataComPrecisao } from '../watches/watches.service';
import type { AcompanhamentoDaSerie, DadosDoAcompanhamento, TemporadaAcabada } from './series.types';

/**
 * Acompanhamento de série (30/11/2026): o par da `Watch` para séries.
 *
 * Uma série é só "começada" ou "finalizada" — não há progresso por episódio.
 * O que dá para dizer além disso é quando cada temporada acabou ("acabamos a
 * 2ª temporada de *The Walking Dead* hoje").
 *
 * Como em `watches`, este módulo não conhece a lista "quero assistir" nem as
 * notas: tirar da lista ao começar e deixar dar nota quem acompanha são
 * regras do orquestrador `library`.
 */

type ClientePrisma = PrismaClient | Prisma.TransactionClient;

const SELECAO = {
  id: true,
  titleId: true,
  participants: true,
  status: true,
  finishedOn: true,
  finishedPrecision: true,
  note: true,
  createdAt: true,
  updatedAt: true,
  seasons: {
    orderBy: { seasonNumber: 'asc' },
    select: { seasonNumber: true, finishedOn: true, datePrecision: true },
  },
} as const satisfies Prisma.SeriesWatchSelect;

type AcompanhamentoCru = Prisma.SeriesWatchGetPayload<{ select: typeof SELECAO }>;

function paraResposta(a: AcompanhamentoCru): AcompanhamentoDaSerie {
  return {
    id: a.id,
    titleId: a.titleId,
    participantes: ordenarPessoas(a.participants),
    status: a.status,
    fim:
      a.finishedOn && a.finishedPrecision
        ? { data: escreverDataComPrecisao(a.finishedOn, a.finishedPrecision), precisao: a.finishedPrecision }
        : null,
    observacao: a.note,
    temporadas: a.seasons.map(
      (t): TemporadaAcabada => ({
        numero: t.seasonNumber,
        data: escreverDataComPrecisao(t.finishedOn, t.datePrecision),
        precisao: t.datePrecision,
      }),
    ),
    criadoEm: a.createdAt,
    atualizadoEm: a.updatedAt,
  };
}

/** CAT antes de BEAR, como em todo o app. */
function ordenarPessoas(pessoas: Pessoa[]): Pessoa[] {
  return (['CAT', 'BEAR'] as const).filter((p) => pessoas.includes(p));
}

/** A data dita, que não pode estar no futuro — "hoje" é o da cidade. */
async function lerDataPassada(texto: string, oQue: string) {
  const lida = lerDataComPrecisao(texto);
  const hoje = diaNoFuso(new Date(), await fusoDaCidade());
  if (lida.data.toISOString().slice(0, 10) > hoje) {
    throw new ValidationError(`A data ${oQue} está no futuro.`);
  }
  return lida;
}

async function garantirSerie(db: ClientePrisma, titleId: string): Promise<void> {
  const titulo = await db.title.findUnique({ where: { id: titleId }, select: { mediaType: true, status: true } });
  if (!titulo) throw new NotFoundError(`Título "${titleId}" não existe.`);
  if (titulo.status === 'merged') {
    throw new ValidationError('Este título foi unido a outro; use o que ficou.');
  }
  if (titulo.mediaType !== 'series') {
    throw new ValidationError('Isto é um filme: registre uma visualização em vez de acompanhamento.');
  }
}

async function acharAtivo(db: ClientePrisma, id: string): Promise<AcompanhamentoCru & { removedAt: Date | null }> {
  const achado = await db.seriesWatch.findUnique({ where: { id }, select: { ...SELECAO, removedAt: true } });
  if (!achado || achado.removedAt) throw new NotFoundError('Este acompanhamento não existe (ou foi removido).');
  return achado;
}

// ── começar, editar, remover ────────────────────────────────

export async function registrarAcompanhamento(
  titleId: string,
  dados: DadosDoAcompanhamento,
  db: ClientePrisma = prisma,
): Promise<AcompanhamentoDaSerie> {
  await garantirSerie(db, titleId);

  const participantes = [...new Set(dados.participantes)];
  if (participantes.length === 0) throw new ValidationError('Diga quem está assistindo: pelo menos uma pessoa.');

  const fim = await fimDaSerie(dados.status, dados.dataDeFim);

  const criado = await db.seriesWatch.create({
    data: {
      titleId,
      participants: participantes,
      status: dados.status,
      finishedOn: fim?.data ?? null,
      finishedPrecision: fim?.precisao ?? null,
      note: dados.observacao?.trim() || null,
    },
    select: SELECAO,
  });
  return paraResposta(criado);
}

/** Data de fim só existe em série finalizada; sem data é válido. */
async function fimDaSerie(status: DadosDoAcompanhamento['status'], dataDeFim: string | null | undefined) {
  if (!dataDeFim) return null;
  if (status !== 'FINALIZADA') {
    throw new ValidationError('Data de fim só vale para série finalizada.');
  }
  return lerDataPassada(dataDeFim, 'de fim da série');
}

/**
 * Edição parcial. Voltar para `COMECADA` apaga a data de fim — "começada" com
 * data de término seria as duas coisas ao mesmo tempo (o CHECK do banco
 * também barra).
 */
export async function editarAcompanhamento(
  id: string,
  parcial: Partial<DadosDoAcompanhamento>,
): Promise<AcompanhamentoDaSerie> {
  const atual = await acharAtivo(prisma, id);
  const status = parcial.status ?? atual.status;

  const dados: Prisma.SeriesWatchUpdateInput = {};

  if (parcial.participantes !== undefined) {
    const participantes = [...new Set(parcial.participantes)];
    if (participantes.length === 0) throw new ValidationError('Diga quem está assistindo: pelo menos uma pessoa.');
    dados.participants = participantes;
  }
  if (parcial.status !== undefined) dados.status = parcial.status;
  if (parcial.observacao !== undefined) dados.note = parcial.observacao?.trim() || null;

  if (status === 'COMECADA') {
    if (parcial.dataDeFim) throw new ValidationError('Data de fim só vale para série finalizada.');
    dados.finishedOn = null;
    dados.finishedPrecision = null;
  } else if (parcial.dataDeFim !== undefined) {
    const fim = await fimDaSerie(status, parcial.dataDeFim);
    dados.finishedOn = fim?.data ?? null;
    dados.finishedPrecision = fim?.precisao ?? null;
  }

  return paraResposta(await prisma.seriesWatch.update({ where: { id }, data: dados, select: SELECAO }));
}

export async function removerAcompanhamento(id: string): Promise<{ removidoEm: Date }> {
  const removidoEm = new Date();
  const { count } = await prisma.seriesWatch.updateMany({
    where: { id, removedAt: null },
    data: { removedAt: removidoEm },
  });
  if (count === 0) throw new NotFoundError('Este acompanhamento não existe (ou já foi removido).');
  return { removidoEm };
}

// ── temporadas ──────────────────────────────────────────────

/**
 * "Acabamos a temporada N" — ou corrige a data, se já estava marcada.
 *
 * A temporada precisa existir no TMDB quando o TMDB conhece alguma: um 12 em
 * série de 11 temporadas é dedo escorregando. Série sem temporadas
 * conhecidas (metadata ainda não chegou) aceita qualquer número.
 */
export async function marcarTemporada(
  id: string,
  numero: number,
  data: string,
): Promise<AcompanhamentoDaSerie> {
  const atual = await acharAtivo(prisma, id);
  if (!Number.isInteger(numero) || numero < 1) throw new ValidationError('A temporada começa em 1.');

  const conhecidas = await prisma.titleSeason.findMany({ where: { titleId: atual.titleId }, select: { number: true } });
  if (conhecidas.length > 0 && !conhecidas.some((t) => t.number === numero)) {
    throw new ValidationError(`Segundo o TMDB, a série não tem a temporada ${numero}.`);
  }

  const lida = await lerDataPassada(data, 'do fim da temporada');
  await prisma.seriesSeasonWatch.upsert({
    where: { seriesWatchId_seasonNumber: { seriesWatchId: id, seasonNumber: numero } },
    update: { finishedOn: lida.data, datePrecision: lida.precisao },
    create: { seriesWatchId: id, seasonNumber: numero, finishedOn: lida.data, datePrecision: lida.precisao },
  });

  // a série "mexeu": é o `updatedAt` dela que diz quando foi a última novidade
  return paraResposta(
    await prisma.seriesWatch.update({ where: { id }, data: { updatedAt: new Date() }, select: SELECAO }),
  );
}

export async function desmarcarTemporada(id: string, numero: number): Promise<AcompanhamentoDaSerie> {
  await acharAtivo(prisma, id);
  const { count } = await prisma.seriesSeasonWatch.deleteMany({ where: { seriesWatchId: id, seasonNumber: numero } });
  if (count === 0) throw new NotFoundError(`A temporada ${numero} não estava marcada.`);
  return paraResposta(
    await prisma.seriesWatch.update({ where: { id }, data: { updatedAt: new Date() }, select: SELECAO }),
  );
}

// ── consultas que o orquestrador usa ────────────────────────

export async function acompanhamentosDoTitulo(titleId: string): Promise<AcompanhamentoDaSerie[]> {
  const linhas = await prisma.seriesWatch.findMany({
    where: { titleId, removedAt: null },
    orderBy: { createdAt: 'desc' },
    select: SELECAO,
  });
  return linhas.map(paraResposta);
}

/** Acompanhar a série conta como "assistiu" para poder dar nota. */
export async function acompanhaASerie(
  titleId: string,
  pessoa: Pessoa,
  db: ClientePrisma = prisma,
): Promise<boolean> {
  const achado = await db.seriesWatch.findFirst({
    where: { titleId, removedAt: null, participants: { has: pessoa } },
    select: { id: true },
  });
  return achado !== null;
}

/** "Remover do catálogo": todos os acompanhamentos do título, com um carimbo só. */
export async function removerAcompanhamentosDoTitulo(
  titleId: string,
  removidoEm: Date,
  db: ClientePrisma = prisma,
): Promise<number> {
  return (
    await db.seriesWatch.updateMany({ where: { titleId, removedAt: null }, data: { removedAt: removidoEm } })
  ).count;
}

/** Desfaz exatamente o que aquele carimbo removeu. */
export async function restaurarAcompanhamentosDoTitulo(
  titleId: string,
  removidoEm: Date,
  db: ClientePrisma = prisma,
): Promise<number> {
  return (
    await db.seriesWatch.updateMany({ where: { titleId, removedAt: removidoEm }, data: { removedAt: null } })
  ).count;
}
