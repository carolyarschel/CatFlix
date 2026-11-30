import type { IngressosSalvos } from '../../shared/ingressosSalvos';
import { IngressosSemRede } from './IngressosSemRede';
import styles from './SemConexaoPage.module.scss';

/**
 * O app aberto sem conseguir falar com o servidor, com ingresso salvo no
 * aparelho (30/11/2026). É o caso da fila do cinema: o app instalado abre do
 * cache do service worker, a pergunta "quem está logado?" não volta, e antes
 * disso a pessoa caía na tela de login — sem o código do ingresso.
 *
 * Só aparece com ingresso salvo; sem ele, continua a tela de login, que já
 * sabe dizer que não conseguiu falar com o servidor.
 */
export function SemConexaoPage({
  salvos,
  aoTentarDeNovo,
}: {
  salvos: IngressosSalvos;
  aoTentarDeNovo: () => Promise<void>;
}) {
  return (
    <div className={styles.tela}>
      <h1 className={styles.titulo}>Seus ingressos</h1>
      <IngressosSemRede salvos={salvos} aoTentarDeNovo={aoTentarDeNovo} />
      <p className={styles.dica}>
        O resto do app volta quando a conexão voltar. Os códigos acima estão guardados neste aparelho.
      </p>
    </div>
  );
}
