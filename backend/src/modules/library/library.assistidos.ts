import type { DatePrecision, Pessoa, Prisma, SeriesStatus, WatchLocation } from '@prisma/client';
import { prisma } from '../../shared/prisma';
import { comentariosDosTitulos } from '../comments/comments.service';
import { formatarNotaImdb, formatarNotaRt } from '../catalog/catalog.format';
import type { CardDeTitulo, MarcaDeUsuario } from '../catalog/catalog.types';
import type { TipoDeTitulo } from './library.types';

/**
 * A aba "Assistidos" (cineon-expansao §8): um card por TÍTULO — rever não
 * duplica o pôster —, do assistido mais recentemente para o mais antigo.
 *
 * Desde 30/11/2026 entram as séries, na mesma grade: o card de série é a
 * série acompanhada (começada ou finalizada), e a data dela é a da última
 * novidade — a última temporada que acabou, o fim da série ou, sem nenhuma
 * das duas, o dia em que a marcaram como começada.
 *
 * Mora no orquestrador, e não em `watches`, porque os filtros cruzam tabelas
 * que `watches` não conhece: gênero e diretor (catálogo), nota (`ratings`) e
 * o acompanhamento de série (`series`).
 *
 * O card é o mesmo `CardDeTitulo` das trilhas (§8: "todos os cards de pôster
 * continuam idênticos"); muda o conteúdo — a faixa do rodapé é a data em que
 * assistiram, e os rostos no canto são quem assistiu.
 */

export interface FiltrosDosAssistidos {
  /** sem tipo, filmes e séries juntos */
  tipo?: TipoDeTitulo;
  /** `AMBOS` = títulos que os dois viram juntos */
  pessoa?: Pessoa | 'AMBOS';
  /** casa ou cinema: só filme tem local, então este filtro deixa as séries de fora */
  local?: WatchLocation;
  /** ano em que ASSISTIRAM, não o do título */
  ano?: number;
  q?: string;
  /** nome do gênero, como o TMDB devolve em pt-BR */
  genero?: string;
  /** trecho do nome do diretor (ou de quem criou a série) */
  diretor?: string;
  /** algum dos dois deu nota maior ou igual a esta */
  notaMin?: number;
  pagina?: number;
}

export interface CardDoAssistido extends CardDeTitulo {
  tipo: TipoDeTitulo;
  /**
   * A visualização mais recente, como foi dita. Em série, a última novidade
   * com data (temporada acabada ou fim da série); `null` quando a série só
   * foi marcada como começada.
   */
  ultimaVez: { data: string; precisao: DatePrecision } | null;
  /** quantas visualizações (filme); quantos acompanhamentos (série) */
  vezes: number;
  /** só em série */
  serie: ProgressoDaSerie | null;
  /**
   * A nota e o comentário de cada pessoa, CAT antes de BEAR. Só entra quem tem
   * ao menos um dos dois; o card mostra o que houver.
   */
  opinioes: OpiniaoDaPessoa[];
}

export interface ProgressoDaSerie {
  /** `FINALIZADA` se algum acompanhamento acabou a série */
  status: SeriesStatus;
  /** temporadas que já acabaram (em qualquer acompanhamento) */
  temporadasAcabadas: number;
  /** quantas o TMDB conhece; `null` sem metadata */
  temporadas: number | null;
}

export interface OpiniaoDaPessoa {
  pessoa: Pessoa;
  nota: number | null;
  comentario: string | null;
}

const POR_PAGINA = 60;
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

function dataDita(data: Date, precisao: DatePrecision): string {
  const iso = data.toISOString().slice(0, 10);
  if (precisao === 'ANO') return iso.slice(0, 4);
  if (precisao === 'MES') return iso.slice(0, 7);
  return iso;
}

/** A faixa do pôster: "14/11/2026", "jul 2019" ou "2019". */
function faixaDaData(data: Date, precisao: DatePrecision): string {
  const [ano, mes, dia] = data.toISOString().slice(0, 10).split('-');
  if (precisao === 'ANO') return ano!;
  if (precisao === 'MES') return `${MESES[Number(mes) - 1]} ${ano}`;
  return `${dia}/${mes}/${ano}`;
}

/** O dia (meia-noite UTC) de um instante — para comparar com as datas `@db.Date`. */
function soODia(instante: Date): Date {
  return new Date(Date.UTC(instante.getUTCFullYear(), instante.getUTCMonth(), instante.getUTCDate()));
}

const SELECAO_DO_TITULO = {
  id: true,
  title: true,
  posterUrl: true,
  year: true,
  status: true,
  imdbRating: true,
  rtRating: true,
} as const;

type TituloDoCard = Prisma.TitleGetPayload<{ select: typeof SELECAO_DO_TITULO }>;

/** Um título já agrupado, antes de virar card: o que ordena e o que mostra. */
interface Grupo {
  titulo: TituloDoCard;
  tipo: TipoDeTitulo;
  /** a data que ordena a grade e que o filtro de ano usa */
  ordem: Date;
  /** desempate no mesmo dia: o registrado por último primeiro */
  criado: Date;
  ultima: { data: Date; precisao: DatePrecision } | null;
  vezes: number;
  quem: Set<Pessoa>;
  linha: string | null;
  serie: ProgressoDaSerie | null;
}

export async function listarAssistidos(filtros: FiltrosDosAssistidos): Promise<{
  itens: CardDoAssistido[];
  total: number;
  proximaPagina: number | null;
  facetas: { anos: number[]; generos: string[] };
}> {
  const pagina = Math.max(filtros.pagina ?? 1, 1);

  const quemFiltra: { participants?: Prisma.EnumPessoaNullableListFilter } =
    filtros.pessoa === 'AMBOS'
      ? { participants: { hasEvery: ['CAT', 'BEAR'] } }
      : filtros.pessoa
        ? { participants: { has: filtros.pessoa } }
        : {};

  // os filtros do título valem igual para filme e série
  const doTitulo: Prisma.TitleWhereInput = {
    status: { not: 'merged' },
    ...(filtros.q
      ? {
          OR: [
            { title: { contains: filtros.q, mode: 'insensitive' } },
            { originalTitle: { contains: filtros.q, mode: 'insensitive' } },
          ],
        }
      : {}),
    ...(filtros.genero ? { genres: { some: { genre: { name: filtros.genero } } } } : {}),
    ...(filtros.diretor
      ? {
          credits: {
            some: {
              role: { in: ['director', 'creator'] },
              person: { name: { contains: filtros.diretor, mode: 'insensitive' } },
            },
          },
        }
      : {}),
    ...(filtros.notaMin !== undefined
      ? { ratings: { some: { removedAt: null, score: { gte: filtros.notaMin } } } }
      : {}),
  };

  const querFilmes = filtros.tipo !== 'serie';
  // local é casa/cinema, que série não tem
  const querSeries = filtros.tipo !== 'filme' && !filtros.local;

  const [filmes, series, usuarios, facetas] = await Promise.all([
    querFilmes ? gruposDeFilmes(filtros, quemFiltra, doTitulo) : Promise.resolve([]),
    querSeries ? gruposDeSeries(quemFiltra, doTitulo) : Promise.resolve([]),
    prisma.user.findMany({
      where: { papel: { not: null } },
      select: { id: true, papel: true, initial: true, accent: true, displayName: true },
    }),
    facetasDosAssistidos(filtros.tipo),
  ]);

  // o ano das séries é filtrado aqui: a data delas é calculada, não uma coluna
  const seriesDoAno = filtros.ano
    ? series.filter((g) => g.ordem.getUTCFullYear() === filtros.ano)
    : series;

  const todos = [...filmes, ...seriesDoAno].sort(
    (a, b) => b.ordem.getTime() - a.ordem.getTime() || b.criado.getTime() - a.criado.getTime(),
  );

  const total = todos.length;
  const daPagina = todos.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);

  const idsDaPagina = daPagina.map((g) => g.titulo.id);
  const [notas, comentarios] = await Promise.all([
    prisma.rating.findMany({
      where: { titleId: { in: idsDaPagina }, removedAt: null },
      select: { titleId: true, pessoa: true, score: true },
    }),
    comentariosDosTitulos(idsDaPagina),
  ]);

  const marcaDe = new Map<Pessoa, MarcaDeUsuario>(
    usuarios.map((u) => [
      u.papel as Pessoa,
      { userId: u.id, inicial: u.initial, acento: u.accent, nome: u.displayName },
    ]),
  );

  const itens: CardDoAssistido[] = daPagina.map((g) => {
    const t = g.titulo;
    return {
      id: t.id,
      titulo: t.title,
      posterUrl: t.posterUrl,
      ano: t.year,
      orfao: t.status === 'orphan',
      imdb: formatarNotaImdb(t.imdbRating === null ? null : Number(t.imdbRating)),
      rt: formatarNotaRt(t.rtRating),
      linha: g.linha,
      // CAT antes de BEAR, como em todo card
      marcadoPor: (['CAT', 'BEAR'] as const)
        .filter((p) => g.quem.has(p))
        .map((p) => marcaDe.get(p))
        .filter((m): m is MarcaDeUsuario => Boolean(m)),
      faixa: g.ultima ? faixaDaData(g.ultima.data, g.ultima.precisao) : null,
      tipo: g.tipo,
      ultimaVez: g.ultima ? { data: dataDita(g.ultima.data, g.ultima.precisao), precisao: g.ultima.precisao } : null,
      vezes: g.vezes,
      serie: g.serie,
      opinioes: (['CAT', 'BEAR'] as const)
        .map((pessoa) => {
          const nota = notas.find((n) => n.titleId === t.id && n.pessoa === pessoa);
          const comentario = comentarios.get(t.id)?.find((c) => c.pessoa === pessoa);
          return { pessoa, nota: nota ? Number(nota.score) : null, comentario: comentario?.texto ?? null };
        })
        .filter((o) => o.nota !== null || o.comentario !== null),
    };
  });

  return {
    itens,
    total,
    proximaPagina: pagina * POR_PAGINA < total ? pagina + 1 : null,
    facetas,
  };
}

// ── filmes ──────────────────────────────────────────────────

async function gruposDeFilmes(
  filtros: FiltrosDosAssistidos,
  quemFiltra: Prisma.WatchWhereInput,
  doTitulo: Prisma.TitleWhereInput,
): Promise<Grupo[]> {
  const visualizacoes = await prisma.watch.findMany({
    where: {
      removedAt: null,
      ...quemFiltra,
      ...(filtros.local ? { location: filtros.local } : {}),
      ...(filtros.ano
        ? {
            watchedOn: {
              gte: new Date(Date.UTC(filtros.ano, 0, 1)),
              lt: new Date(Date.UTC(filtros.ano + 1, 0, 1)),
            },
          }
        : {}),
      title: doTitulo,
    },
    orderBy: [{ watchedOn: 'desc' }, { createdAt: 'desc' }],
    select: {
      watchedOn: true,
      datePrecision: true,
      participants: true,
      location: true,
      createdAt: true,
      cinemaFreeName: true,
      cinema: { select: { name: true } },
      title: { select: SELECAO_DO_TITULO },
    },
  });

  // agrupa por filme; a primeira linha de cada um é a mais recente (orderBy)
  type Linha = (typeof visualizacoes)[number];
  const porTitulo = new Map<string, { ultima: Linha; vezes: number; quem: Set<Pessoa> }>();
  for (const v of visualizacoes) {
    const atual = porTitulo.get(v.title.id);
    if (atual) {
      atual.vezes += 1;
      v.participants.forEach((p) => atual.quem.add(p));
    } else {
      porTitulo.set(v.title.id, { ultima: v, vezes: 1, quem: new Set(v.participants) });
    }
  }

  return [...porTitulo.values()].map(({ ultima, vezes, quem }) => {
    const onde =
      ultima.location === 'CASA' ? 'Em casa' : (ultima.cinema?.name ?? ultima.cinemaFreeName ?? 'No cinema');
    return {
      titulo: ultima.title,
      tipo: 'filme',
      ordem: ultima.watchedOn,
      criado: ultima.createdAt,
      ultima: { data: ultima.watchedOn, precisao: ultima.datePrecision },
      vezes,
      quem,
      linha: vezes > 1 ? `${onde} · ${vezes} vezes` : onde,
      serie: null,
    };
  });
}

// ── séries ──────────────────────────────────────────────────

async function gruposDeSeries(
  quemFiltra: Prisma.SeriesWatchWhereInput,
  doTitulo: Prisma.TitleWhereInput,
): Promise<Grupo[]> {
  const acompanhamentos = await prisma.seriesWatch.findMany({
    where: { removedAt: null, ...quemFiltra, title: doTitulo },
    select: {
      participants: true,
      status: true,
      finishedOn: true,
      finishedPrecision: true,
      createdAt: true,
      seasons: { select: { seasonNumber: true, finishedOn: true, datePrecision: true } },
      title: { select: { ...SELECAO_DO_TITULO, _count: { select: { seasons: true } } } },
    },
  });

  const porTitulo = new Map<string, Grupo & { acabadas: Set<number> }>();

  for (const a of acompanhamentos) {
    // a última novidade com data deste acompanhamento
    const datas: Array<{ data: Date; precisao: DatePrecision }> = a.seasons.map((t) => ({
      data: t.finishedOn,
      precisao: t.datePrecision,
    }));
    if (a.finishedOn && a.finishedPrecision) datas.push({ data: a.finishedOn, precisao: a.finishedPrecision });
    const ultima = datas.sort((x, y) => y.data.getTime() - x.data.getTime())[0] ?? null;

    const { _count, ...titulo } = a.title;
    const grupo =
      porTitulo.get(titulo.id) ??
      ({
        titulo,
        tipo: 'serie',
        ordem: new Date(0),
        criado: new Date(0),
        ultima: null,
        vezes: 0,
        quem: new Set<Pessoa>(),
        linha: null,
        serie: { status: 'COMECADA', temporadasAcabadas: 0, temporadas: _count.seasons || null },
        acabadas: new Set<number>(),
      } satisfies Grupo & { acabadas: Set<number> });

    grupo.vezes += 1;
    a.participants.forEach((p) => grupo.quem.add(p));
    a.seasons.forEach((t) => grupo.acabadas.add(t.seasonNumber));
    if (a.status === 'FINALIZADA') grupo.serie!.status = 'FINALIZADA';
    if (ultima && (!grupo.ultima || ultima.data > grupo.ultima.data)) grupo.ultima = ultima;
    // sem data nenhuma, a série ordena pelo dia em que a marcaram
    const ordem = ultima?.data ?? soODia(a.createdAt);
    if (ordem > grupo.ordem) grupo.ordem = ordem;
    if (a.createdAt > grupo.criado) grupo.criado = a.createdAt;

    porTitulo.set(titulo.id, grupo);
  }

  return [...porTitulo.values()].map(({ acabadas, ...grupo }) => {
    const serie = { ...grupo.serie!, temporadasAcabadas: acabadas.size };
    return { ...grupo, serie, linha: linhaDaSerie(serie) };
  });
}

/** "Finalizada · 5 temporadas", "Começada · 2 de 11 temporadas", "Começada". */
function linhaDaSerie(s: ProgressoDaSerie): string {
  const status = s.status === 'FINALIZADA' ? 'Finalizada' : 'Começada';
  if (s.status === 'FINALIZADA') {
    return s.temporadas ? `${status} · ${s.temporadas} ${s.temporadas === 1 ? 'temporada' : 'temporadas'}` : status;
  }
  if (s.temporadasAcabadas === 0) return status;
  return s.temporadas
    ? `${status} · ${s.temporadasAcabadas} de ${s.temporadas} temporadas`
    : `${status} · ${s.temporadasAcabadas} ${s.temporadasAcabadas === 1 ? 'temporada' : 'temporadas'}`;
}

// ── facetas ─────────────────────────────────────────────────

/**
 * Os valores que os filtros oferecem: só anos em que vocês assistiram a algo
 * e só gêneros de títulos que vocês viram — um filtro que só sabe devolver
 * vazio não ajuda. Com o filtro de tipo, só os do tipo.
 */
async function facetasDosAssistidos(tipo?: TipoDeTitulo): Promise<{ anos: number[]; generos: string[] }> {
  const comFilmes = tipo !== 'serie';
  const comSeries = tipo !== 'filme';

  const [anosDosFilmes, acompanhamentos, generos] = await Promise.all([
    comFilmes
      ? prisma.$queryRaw<Array<{ ano: number }>>`
          SELECT DISTINCT extract(year FROM watched_on)::int AS ano
          FROM watches WHERE removed_at IS NULL
        `
      : Promise.resolve([]),
    // o ano da série é o da última novidade — o mesmo cálculo da listagem
    comSeries
      ? prisma.seriesWatch.findMany({
          where: { removedAt: null },
          select: { createdAt: true, finishedOn: true, seasons: { select: { finishedOn: true } } },
        })
      : Promise.resolve([]),
    prisma.genre.findMany({
      where: {
        titles: {
          some: {
            title: {
              OR: [
                ...(comFilmes ? [{ watches: { some: { removedAt: null } } }] : []),
                ...(comSeries ? [{ seriesWatches: { some: { removedAt: null } } }] : []),
              ],
            },
          },
        },
      },
      orderBy: { name: 'asc' },
      select: { name: true },
    }),
  ]);

  const anos = new Set(anosDosFilmes.map((a) => a.ano));
  for (const a of acompanhamentos) {
    const datas = [...a.seasons.map((t) => t.finishedOn), ...(a.finishedOn ? [a.finishedOn] : [])];
    const ultima = datas.sort((x, y) => y.getTime() - x.getTime())[0] ?? a.createdAt;
    anos.add(ultima.getUTCFullYear());
  }

  return { anos: [...anos].sort((a, b) => b - a), generos: generos.map((g) => g.name) };
}
