import type { Request, Response } from 'express';
import { z } from 'zod';
import { ValidationError } from '../../shared/errors';
import { lerCorpo } from '../../shared/validacao';
import {
  desmarcarTemporada,
  editarAcompanhamento,
  marcarTemporada,
  removerAcompanhamento,
} from './series.service';

/**
 * O formato de entrada de um acompanhamento. Exportado porque o orquestrador
 * `library` começa o acompanhamento com o mesmo corpo
 * (`POST /titles/:id/series-watches`).
 */
export const esquemaDoAcompanhamento = z.object({
  participantes: z.array(z.enum(['CAT', 'BEAR'])).min(1, 'Diga quem está assistindo.'),
  status: z.enum(['COMECADA', 'FINALIZADA']),
  dataDeFim: z.string().min(4).nullish(),
  observacao: z.string().max(1000).nullish(),
});

const idDaRota = (req: Request): string => String(req.params.id);

function temporadaDaRota(req: Request): number {
  const numero = Number(req.params.numero);
  if (!Number.isInteger(numero) || numero < 1) throw new ValidationError('A temporada começa em 1.');
  return numero;
}

/** `PATCH /series-watches/:id` — status, quem, data de fim, observação. */
export async function patchAcompanhamento(req: Request, res: Response): Promise<void> {
  const parcial = lerCorpo(esquemaDoAcompanhamento.partial(), req.body);
  res.json(await editarAcompanhamento(idDaRota(req), parcial));
}

/** `DELETE /series-watches/:id` — marca como removido. */
export async function deleteAcompanhamento(req: Request, res: Response): Promise<void> {
  res.json(await removerAcompanhamento(idDaRota(req)));
}

/** `PUT /series-watches/:id/temporadas/:numero { data }` — "acabamos a temporada". */
export async function putTemporada(req: Request, res: Response): Promise<void> {
  const { data } = lerCorpo(z.object({ data: z.string().min(4) }), req.body);
  res.json(await marcarTemporada(idDaRota(req), temporadaDaRota(req), data));
}

/** `DELETE /series-watches/:id/temporadas/:numero` — desmarca. */
export async function deleteTemporada(req: Request, res: Response): Promise<void> {
  res.json(await desmarcarTemporada(idDaRota(req), temporadaDaRota(req)));
}
