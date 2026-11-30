import { api } from './api/client';
import type { IngressoComprado } from './api/tipos';

/**
 * Cópia dos ingressos comprados no aparelho (pedido de 30/11/2026): na fila do
 * cinema a rede costuma falhar, e o código de resgate não pode depender dela.
 *
 * ⚠️ **É a ÚNICA resposta da API guardada no aparelho, e de propósito.** O
 * service worker não cacheia `/api` (ver `public/sw.js`): uma grade de sessões
 * velha servida como a de hoje mandaria a Carol ao cinema na hora errada. O
 * ingresso é outro tipo de dado — os códigos e o horário da sessão não mudam
 * depois de comprados —, e mesmo assim a tela que mostra a cópia diz que é a
 * cópia, e de quando.
 *
 * Mora no `localStorage`, e não no cache do service worker, para a regra do
 * service worker continuar sem exceção: `/api` nunca passa por ele.
 *
 * Quem grava: a home (`GET /tickets`) e o detalhe do filme, depois de
 * qualquer mudança nos ingressos. Quem apaga: "Sair".
 */

const CHAVE = 'cineon:ingressos-salvos:v1';

/** O mesmo prazo do backend (`tickets.service`, `ativos`): 3 dias depois do início. */
const VISIVEL_DEPOIS_DO_INICIO_MS = 3 * 24 * 3_600_000;

export interface IngressosSalvos {
  /** ISO: quando a lista foi lida do servidor pela última vez */
  salvoEm: string;
  itens: IngressoComprado[];
}

export function guardarIngressos(itens: IngressoComprado[]): void {
  try {
    const copia: IngressosSalvos = { salvoEm: new Date().toISOString(), itens };
    window.localStorage.setItem(CHAVE, JSON.stringify(copia));
  } catch {
    // modo privado ou armazenamento cheio: sem cópia, o app segue igual
  }
}

/**
 * A cópia, sem os ingressos cuja sessão já passou do prazo — o backend também
 * os tiraria. `null` quando não há cópia (ou ela está ilegível).
 */
export function lerIngressosSalvos(agora = Date.now()): IngressosSalvos | null {
  try {
    const bruto = window.localStorage.getItem(CHAVE);
    if (!bruto) return null;
    const copia = JSON.parse(bruto) as Partial<IngressosSalvos>;
    if (typeof copia.salvoEm !== 'string' || !Array.isArray(copia.itens)) return null;

    const itens = copia.itens.filter(
      (i) => typeof i?.inicio === 'string' && new Date(i.inicio).getTime() >= agora - VISIVEL_DEPOIS_DO_INICIO_MS,
    );
    return { salvoEm: copia.salvoEm, itens };
  } catch {
    return null;
  }
}

export function esquecerIngressos(): void {
  try {
    window.localStorage.removeItem(CHAVE);
  } catch {
    // nada a apagar
  }
}

/**
 * Relê `GET /tickets` e atualiza a cópia. Usado onde a tela só conhece os
 * ingressos de um filme (o detalhe): a cópia precisa ser a lista inteira.
 * Falhar aqui não é erro para ninguém — a cópia anterior continua.
 */
export async function atualizarIngressosSalvos(): Promise<void> {
  try {
    const { itens } = await api.get<{ itens: IngressoComprado[] }>('/tickets');
    guardarIngressos(itens);
  } catch {
    // sem rede: fica a cópia que já havia
  }
}

/** "30/11 às 18h40" — quando a cópia foi feita. */
export function quandoFoiSalvo(iso: string): string {
  const d = new Date(iso);
  const dia = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  const hora = `${String(d.getHours()).padStart(2, '0')}h${String(d.getMinutes()).padStart(2, '0')}`;
  return `${dia} às ${hora}`;
}
