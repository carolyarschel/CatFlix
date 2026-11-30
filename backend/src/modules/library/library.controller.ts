import type { Request, Response } from 'express';
import { z } from 'zod';
import { ValidationError } from '../../shared/errors';
import { lerCorpo, textoDaQuery } from '../../shared/validacao';
import { pessoaDaRequisicao } from '../users/users.pessoa';
import { removerNota } from '../ratings';
import { esquemaDaVisualizacao } from '../watches/watches.controller';
import { esquemaDoAcompanhamento } from '../series/series.controller';
import { listarAssistidos } from './library.assistidos';
import { buscarParaAdicionar, buscarSeriesParaAdicionar } from './library.busca';
import {
  adicionarPorTmdbId,
  adicionarSemTmdb,
  darNota,
  definirJustwatchUrl,
  detalheDoAcervo,
  ondeAssistir,
  registrarQueAssistimos,
  registrarQueComecamos,
  removerDoCatalogo,
  restaurarNoCatalogo,
} from './library.service';

const idDaRota = (req: Request): string => String(req.params.id);

const tipoDeTitulo = z.enum(['filme', 'serie']);

/**
 * `GET /tmdb/search?q=&tipo=filme|serie` — a busca do "+". A chave do TMDB
 * nunca vai ao navegador. Sem `tipo`, filme (o comportamento de sempre).
 */
export async function getBusca(req: Request, res: Response): Promise<void> {
  const q = textoDaQuery(req.query.q)?.trim();
  if (!q || q.length < 2) {
    throw new ValidationError('Digite pelo menos 2 letras para buscar.');
  }
  const { tipo } = lerCorpo(z.object({ tipo: tipoDeTitulo.optional() }), { tipo: textoDaQuery(req.query.tipo) });
  res.json({ itens: tipo === 'serie' ? await buscarSeriesParaAdicionar(q) : await buscarParaAdicionar(q) });
}

const filtrosDosAssistidos = z.object({
  tipo: tipoDeTitulo.optional(),
  pessoa: z.enum(['CAT', 'BEAR', 'AMBOS']).optional(),
  local: z.enum(['CASA', 'CINEMA']).optional(),
  ano: z.coerce.number().int().min(1888).max(2100).optional(),
  q: z.string().optional(),
  genero: z.string().optional(),
  diretor: z.string().optional(),
  notaMin: z.coerce.number().min(0).max(10).optional(),
  pagina: z.coerce.number().int().min(1).optional(),
});

/** `GET /assistidos` — a aba "Assistidos" (§8): um card por filme. */
export async function getAssistidos(req: Request, res: Response): Promise<void> {
  const chaves = ['tipo', 'pessoa', 'local', 'ano', 'q', 'genero', 'diretor', 'notaMin', 'pagina'] as const;
  const bruto = Object.fromEntries(chaves.map((c) => [c, textoDaQuery(req.query[c])]));
  res.json(await listarAssistidos(lerCorpo(filtrosDosAssistidos, bruto)));
}

/** `POST /library/titles { tmdbId, tipo? }` — cria ou reaproveita, nunca duplica. */
export async function postTitulo(req: Request, res: Response): Promise<void> {
  const { tmdbId, tipo } = lerCorpo(
    z.object({ tmdbId: z.number().int().positive(), tipo: tipoDeTitulo.optional() }),
    req.body,
  );
  const resultado = await adicionarPorTmdbId(tmdbId, undefined, tipo ?? 'filme');
  res.status(resultado.criado ? 201 : 200).json(resultado);
}

/** `POST /library/titles/manual { titulo, ano? }` — "Não encontrei o filme" (§3.5). */
export async function postTituloManual(req: Request, res: Response): Promise<void> {
  const { titulo, ano } = lerCorpo(
    z.object({ titulo: z.string().trim().min(1).max(200), ano: z.number().int().min(1888).max(2100).nullish() }),
    req.body,
  );
  res.status(201).json(await adicionarSemTmdb(titulo, ano ?? null));
}

/** `GET /library/titles/:id` — o detalhe do §7. */
export async function getTitulo(req: Request, res: Response): Promise<void> {
  res.json(await detalheDoAcervo(idDaRota(req), await pessoaDaRequisicao(req)));
}

/**
 * `PATCH /library/titles/:id { justwatchUrl }`.
 *
 * As tags manuais (§7.2: "De bisnaguinha", "De crédito") já têm rotas
 * próprias — `POST /titles/:id/tags` e `DELETE /titles/:id/tags/:tagId` —, com
 * a regra de que cada pessoa só remove as suas. Duplicá-las aqui abriria um
 * segundo caminho sem essa regra.
 */
export async function patchTitulo(req: Request, res: Response): Promise<void> {
  const { justwatchUrl } = lerCorpo(
    z.object({ justwatchUrl: z.string().max(500).nullable() }),
    req.body,
  );
  res.json({ justwatchUrl: await definirJustwatchUrl(idDaRota(req), justwatchUrl) });
}

/** `DELETE /library/titles/:id` — "Remover do catálogo" (§4.4). */
export async function deleteTitulo(req: Request, res: Response): Promise<void> {
  res.json(await removerDoCatalogo(idDaRota(req)));
}

/** `POST /library/titles/:id/restaurar { removidoEm }` — o desfazer do §4.4. */
export async function postRestaurarTitulo(req: Request, res: Response): Promise<void> {
  const { removidoEm } = lerCorpo(z.object({ removidoEm: z.iso.datetime() }), req.body);
  res.json(await restaurarNoCatalogo(idDaRota(req), new Date(removidoEm)));
}

/** `POST /titles/:id/watches` — "Já assistimos"; tira da lista de quem estava. */
export async function postVisualizacao(req: Request, res: Response): Promise<void> {
  const dados = lerCorpo(esquemaDaVisualizacao, req.body);
  res.status(201).json(await registrarQueAssistimos(idDaRota(req), dados));
}

/**
 * `POST /titles/:id/series-watches` — "começamos a série" (ou "já acabamos");
 * tira da lista de quem está vendo.
 */
export async function postAcompanhamento(req: Request, res: Response): Promise<void> {
  const dados = lerCorpo(esquemaDoAcompanhamento, req.body);
  res.status(201).json(await registrarQueComecamos(idDaRota(req), dados));
}

/** `GET /titles/:id/where-to-watch` — link e provedores (§6 e §9). */
export async function getOndeAssistir(req: Request, res: Response): Promise<void> {
  res.json(await ondeAssistir(idDaRota(req)));
}

/** `PUT /titles/:id/rating { nota }` — da pessoa logada, e só se ela assistiu. */
export async function putNota(req: Request, res: Response): Promise<void> {
  const { nota } = lerCorpo(z.object({ nota: z.number().min(0).max(10) }), req.body);
  res.json(await darNota(idDaRota(req), await pessoaDaRequisicao(req), nota));
}

/** `DELETE /titles/:id/rating` — tira a nota da pessoa logada. */
export async function deleteNota(req: Request, res: Response): Promise<void> {
  res.json(await removerNota(idDaRota(req), await pessoaDaRequisicao(req)));
}
