import { useMemo, useState } from 'react';
import { useApi } from '../../shared/hooks/useApi';
import { perfilDaPessoa } from '../../shared/pessoas';
import type {
  DadosDoAcompanhamento,
  PerfilDoApp,
  Pessoa,
  PrecisaoDaData,
  StatusDaSerie,
} from '../../shared/api/tipos';
// o mesmo visual do "Já assistimos": é o par dele para série
import styles from './FormularioDeVisualizacao.module.scss';

/**
 * "Começamos a série" / "Já terminamos" (30/11/2026).
 *
 * Série é só começada ou finalizada — não há episódio. A data de fim da
 * série é opcional, e tem precisão como a das visualizações: "acabamos em
 * 2019" vale. As temporadas são marcadas depois, no detalhe da série.
 */

export function hojeLocal(): string {
  const agora = new Date();
  const mes = String(agora.getMonth() + 1).padStart(2, '0');
  const dia = String(agora.getDate()).padStart(2, '0');
  return `${agora.getFullYear()}-${mes}-${dia}`;
}

/** O valor do campo, convertido quando a precisão muda — sem perder o que dá. */
function ajustarData(valor: string, precisao: PrecisaoDaData): string {
  const ano = valor.slice(0, 4) || String(new Date().getFullYear());
  const mes = valor.slice(5, 7) || '01';
  if (precisao === 'ANO') return ano;
  if (precisao === 'MES') return `${ano}-${mes}`;
  return valor.length === 10 ? valor : `${ano}-${mes}-01`;
}

/** O problema da data, ou `null`: vazia, ano incompleto ou no futuro. */
export function problemaDaData(data: string, precisao: PrecisaoDaData): string | null {
  if (!data) return 'Diga quando foi.';
  if (precisao === 'ANO' && !/^\d{4}$/.test(data)) return 'O ano tem 4 dígitos.';
  if (data > hojeLocal().slice(0, data.length)) return 'A data está no futuro.';
  return null;
}

/**
 * Data com precisão (dia, mês ou só o ano). O backend lê a precisão pelo
 * formato (`2026-11-30`, `2019-07`, `2019`).
 */
export function CampoDeData({
  valor,
  precisao,
  aoMudar,
  rotulo,
}: {
  valor: string;
  precisao: PrecisaoDaData;
  aoMudar: (valor: string, precisao: PrecisaoDaData) => void;
  rotulo: string;
}) {
  const hoje = hojeLocal();

  return (
    <>
      <div className={styles.segmentos} role="group" aria-label={`Precisão: ${rotulo}`}>
        {(
          [
            ['DIA', 'Dia'],
            ['MES', 'Mês'],
            ['ANO', 'Só o ano'],
          ] as const
        ).map(([p, texto]) => (
          <button
            key={p}
            type="button"
            className={precisao === p ? `${styles.segmento} ${styles.ativo}` : styles.segmento}
            aria-pressed={precisao === p}
            onClick={() => aoMudar(ajustarData(valor, p), p)}
          >
            {texto}
          </button>
        ))}
      </div>

      {precisao === 'DIA' ? (
        <input
          className={styles.campo}
          type="date"
          value={valor}
          max={hoje}
          onChange={(e) => aoMudar(e.target.value, precisao)}
          aria-label={rotulo}
        />
      ) : precisao === 'MES' ? (
        <input
          className={styles.campo}
          type="month"
          value={valor}
          max={hoje.slice(0, 7)}
          onChange={(e) => aoMudar(e.target.value, precisao)}
          aria-label={rotulo}
        />
      ) : (
        <input
          className={styles.campo}
          type="number"
          inputMode="numeric"
          min={1900}
          max={Number(hoje.slice(0, 4))}
          value={valor}
          onChange={(e) => aoMudar(e.target.value.slice(0, 4), precisao)}
          aria-label={rotulo}
        />
      )}
    </>
  );
}

export function FormularioDeSerie({
  eu,
  statusInicial = 'COMECADA',
  enviando,
  erro,
  aoEnviar,
  aoCancelar,
}: {
  /** a pessoa logada: começa marcada em "quem está vendo" */
  eu: Pessoa;
  statusInicial?: StatusDaSerie;
  enviando: boolean;
  erro: string | null;
  aoEnviar: (dados: DadosDoAcompanhamento) => void;
  aoCancelar: () => void;
}) {
  const perfis = useApi<{ itens: PerfilDoApp[] }>('/users');

  const [status, setStatus] = useState<StatusDaSerie>(statusInicial);
  // como no "Já assistimos": começa com os dois, e quem vê sozinho desmarca o outro
  const [quem, setQuem] = useState<Pessoa[]>(['CAT', 'BEAR']);
  const [comData, setComData] = useState(false);
  const [data, setData] = useState(hojeLocal());
  const [precisao, setPrecisao] = useState<PrecisaoDaData>('DIA');
  const [observacao, setObservacao] = useState('');

  const ordemDasPessoas: Pessoa[] = eu === 'CAT' ? ['CAT', 'BEAR'] : ['BEAR', 'CAT'];
  const finalizada = status === 'FINALIZADA';

  const problema = useMemo(() => {
    if (quem.length === 0) return 'Marque quem está vendo.';
    if (finalizada && comData) return problemaDaData(data, precisao);
    return null;
  }, [quem, finalizada, comData, data, precisao]);

  function alternar(pessoa: Pessoa) {
    setQuem((atual) => (atual.includes(pessoa) ? atual.filter((p) => p !== pessoa) : [...atual, pessoa]));
  }

  function enviar(evento: React.FormEvent) {
    evento.preventDefault();
    if (problema || enviando) return;
    aoEnviar({
      participantes: quem,
      status,
      dataDeFim: finalizada && comData ? data : null,
      observacao: observacao.trim() || null,
    });
  }

  return (
    <form className={styles.formulario} onSubmit={enviar} noValidate>
      <fieldset className={styles.grupo}>
        <legend className={styles.rotulo}>Onde vocês estão</legend>
        <div className={styles.segmentos} role="group" aria-label="Situação da série">
          {(
            [
              ['COMECADA', 'Começamos'],
              ['FINALIZADA', 'Já terminamos'],
            ] as const
          ).map(([valor, rotulo]) => (
            <button
              key={valor}
              type="button"
              className={status === valor ? `${styles.segmento} ${styles.ativo}` : styles.segmento}
              aria-pressed={status === valor}
              onClick={() => setStatus(valor)}
            >
              {rotulo}
            </button>
          ))}
        </div>
      </fieldset>

      {finalizada ? (
        <fieldset className={styles.grupo}>
          <legend className={styles.rotulo}>Quando terminaram</legend>
          <div className={styles.segmentos} role="group" aria-label="Data de fim da série">
            <button
              type="button"
              className={!comData ? `${styles.segmento} ${styles.ativo}` : styles.segmento}
              aria-pressed={!comData}
              onClick={() => setComData(false)}
            >
              Não lembro
            </button>
            <button
              type="button"
              className={comData ? `${styles.segmento} ${styles.ativo}` : styles.segmento}
              aria-pressed={comData}
              onClick={() => setComData(true)}
            >
              Dizer a data
            </button>
          </div>
          {comData ? (
            <CampoDeData
              valor={data}
              precisao={precisao}
              rotulo="Data de fim da série"
              aoMudar={(v, p) => {
                setData(v);
                setPrecisao(p);
              }}
            />
          ) : null}
        </fieldset>
      ) : null}

      <fieldset className={styles.grupo}>
        <legend className={styles.rotulo}>Quem está vendo</legend>
        <div className={styles.pessoas}>
          {ordemDasPessoas.map((pessoa) => {
            const perfil = perfis.dados ? perfilDaPessoa(perfis.dados.itens, pessoa) : undefined;
            const marcada = quem.includes(pessoa);
            return (
              <button
                key={pessoa}
                type="button"
                className={marcada ? `${styles.pessoa} ${styles.pessoaMarcada}` : styles.pessoa}
                aria-pressed={marcada}
                onClick={() => alternar(pessoa)}
                style={marcada && perfil ? { borderColor: perfil.acento } : undefined}
              >
                <span
                  className={styles.inicial}
                  style={perfil ? { background: perfil.acento } : undefined}
                  aria-hidden="true"
                >
                  {perfil?.inicial ?? (pessoa === 'CAT' ? 'C' : 'H')}
                </span>
                {perfil?.nome ?? pessoa}
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset className={styles.grupo}>
        <legend className={styles.rotulo}>Observação</legend>
        <textarea
          className={`${styles.campo} ${styles.texto}`}
          value={observacao}
          onChange={(e) => setObservacao(e.target.value)}
          placeholder="Opcional"
          maxLength={1000}
          rows={2}
        />
      </fieldset>

      {erro || problema ? (
        <p className={styles.problema} role={erro ? 'alert' : undefined}>
          {erro ?? problema}
        </p>
      ) : null}

      <div className={styles.acoes}>
        <button type="submit" className={styles.primario} disabled={Boolean(problema) || enviando}>
          {enviando ? 'Salvando…' : finalizada ? 'Marcar como finalizada' : 'Marcar como começada'}
        </button>
        <button type="button" className={styles.secundario} onClick={aoCancelar} disabled={enviando}>
          Voltar
        </button>
      </div>
    </form>
  );
}
