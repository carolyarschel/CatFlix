import { Router } from 'express';
import { asyncHandler } from '../../shared/error-handler';
import { deleteAcompanhamento, deleteTemporada, patchAcompanhamento, putTemporada } from './series.controller';

export const seriesRoutes = Router();

// O POST mora no `library`: começar a série também a tira da lista "quero
// assistir" de quem está vendo, e isso cruza módulos (como em `watches`).
seriesRoutes.patch('/series-watches/:id', asyncHandler(patchAcompanhamento));
seriesRoutes.delete('/series-watches/:id', asyncHandler(deleteAcompanhamento));
seriesRoutes.put('/series-watches/:id/temporadas/:numero', asyncHandler(putTemporada));
seriesRoutes.delete('/series-watches/:id/temporadas/:numero', asyncHandler(deleteTemporada));
