import { useEffect, useState } from 'react';
import { quandoFoiSalvo, type IngressosSalvos } from '../../shared/ingressosSalvos';
import { CarrosselDeIngressos } from './CarrosselDeIngressos';
import styles from './IngressosSemRede.module.scss';

/** Com a home ainda carregando, quanto esperar antes de mostrar a cópia. */
const ESPERA_ANTES_DA_COPIA_MS = 2_500;

/**
 * Os ingressos salvos no aparelho, para quando o servidor não responde
 * (30/11/2026). Diz que é a cópia e de quando — a mesma regra do modo
 * degradado do §8: dado velho só aparece com a idade à vista.
 *
 * Sem ingresso salvo, não mostra nada: um "nenhum ingresso" aqui poderia ser
 * mentira (o ingresso pode ter sido comprado depois da última cópia).
 *
 * `lenta` é o caso da home ainda carregando: o servidor não falhou, só
 * demora. O bloco espera um pouco antes de aparecer — com a rede boa a home
 * chega antes, e a cópia não pisca a cada abertura do app.
 */
export function IngressosSemRede({
  salvos,
  aoTentarDeNovo,
  lenta = false,
}: {
  salvos: IngressosSalvos | null;
  /** sem esta função, o bloco não oferece o botão (quem chama já oferece) */
  aoTentarDeNovo?: () => void | Promise<void>;
  /** o servidor ainda pode responder: espera um pouco e diz "conexão lenta" */
  lenta?: boolean;
}) {
  const [tentando, setTentando] = useState(false);
  const [esperou, setEsperou] = useState(!lenta);

  useEffect(() => {
    if (!lenta) return;
    const espera = window.setTimeout(() => setEsperou(true), ESPERA_ANTES_DA_COPIA_MS);
    return () => window.clearTimeout(espera);
  }, [lenta]);

  if (!salvos || salvos.itens.length === 0 || !esperou) return null;

  async function tentar() {
    if (!aoTentarDeNovo) return;
    setTentando(true);
    try {
      await aoTentarDeNovo();
    } finally {
      setTentando(false);
    }
  }

  return (
    <section className={styles.bloco} aria-label="Ingressos salvos no aparelho">
      <p className={styles.aviso} role="status">
        <span>
          <strong>{lenta ? 'Conexão lenta.' : 'Sem conexão.'}</strong> Ingressos salvos neste aparelho em{' '}
          {quandoFoiSalvo(salvos.salvoEm)}.
        </span>
        {aoTentarDeNovo ? (
          <button type="button" className={styles.tentar} disabled={tentando} onClick={() => void tentar()}>
            {tentando ? 'Tentando…' : 'Tentar de novo'}
          </button>
        ) : null}
      </p>

      <CarrosselDeIngressos
        ingressos={salvos.itens}
        somenteLeitura
        // sem rede não há o que abrir nem o que recarregar
        aoAbrirFilme={() => {}}
        aoMudar={() => {}}
      />
    </section>
  );
}
