import { useState } from 'react';
import { ApiError, api } from '../../shared/api/client';
import { SeloDePessoa } from '../../shared/components/SeloDePessoa';
import { PERFIL_DA_PESSOA } from '../../shared/pessoas';
import type {
  AcompanhamentoDaSerie,
  DadosDoAcompanhamento,
  PerfilDoApp,
  Pessoa,
  PrecisaoDaData,
  RespostaDoAcompanhamento,
  StatusDaSerie,
  TemporadaDaSerie,
} from '../../shared/api/tipos';
import { CampoDeData, FormularioDeSerie, hojeLocal, problemaDaData } from '../acervo/FormularioDeSerie';
import styles from './SerieNoDetalhe.module.scss';

/**
 * O que o detalhe mostra de uma série (30/11/2026), no lugar do "Assistimos"
 * do filme:
 *
 * - **Temporadas** — quantas, e quantos episódios cada uma, como o TMDB diz;
 * - **Acompanhamento** — quem está vendo, começada ou finalizada, e a data em
 *   que cada temporada acabou ("acabamos a 2ª temporada hoje").
 *
 * Como o resto do detalhe, não adivinha estado: depois de cada ação pede o
 * detalhe de novo (`aoMudar`).
 */

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** A data como foi dita: "30/11/2026", "jul 2019" ou "2019". */
function formatarData(data: string, precisao: PrecisaoDaData): string {
  if (precisao === 'ANO') return data.slice(0, 4);
  if (precisao === 'MES') return `${MESES[Number(data.slice(5, 7)) - 1]} ${data.slice(0, 4)}`;
  const [ano, mes, dia] = data.split('-');
  return `${dia}/${mes}/${ano}`;
}

function plural(n: number, um: string, varios: string): string {
  return `${n} ${n === 1 ? um : varios}`;
}

/** "6 temporadas · 83 episódios" — o resumo do topo da seção. */
function resumoDasTemporadas(temporadas: TemporadaDaSerie[]): string | null {
  if (temporadas.length === 0) return null;
  const episodios = temporadas.reduce((soma, t) => soma + (t.episodios ?? 0), 0);
  return [plural(temporadas.length, 'temporada', 'temporadas'), episodios ? plural(episodios, 'episódio', 'episódios') : null]
    .filter(Boolean)
    .join(' · ');
}

export function TemporadasDaSerie({ temporadas }: { temporadas: TemporadaDaSerie[] }) {
  if (temporadas.length === 0) {
    return <p className={styles.vazio}>O TMDB ainda não listou as temporadas desta série.</p>;
  }
  return (
    <>
      <p className={styles.resumo}>{resumoDasTemporadas(temporadas)}</p>
      <ul className={styles.temporadas}>
        {temporadas.map((t) => (
          <li key={t.numero} className={styles.temporada}>
            <span className={styles.numero}>T{t.numero}</span>
            <span className={styles.nome}>{t.nome ?? `Temporada ${t.numero}`}</span>
            <span className={styles.meta}>
              {[t.episodios !== null ? plural(t.episodios, 'episódio', 'episódios') : null, t.estreia?.slice(0, 4)]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

export function AcompanhamentoDaSerieNoDetalhe({
  titleId,
  eu,
  temporadas,
  acompanhamentos,
  corDe,
  aoMudar,
}: {
  titleId: string;
  eu: Pessoa;
  temporadas: TemporadaDaSerie[];
  acompanhamentos: AcompanhamentoDaSerie[];
  corDe: (pessoa: Pessoa) => PerfilDoApp | undefined;
  aoMudar: () => void;
}) {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [comecando, setComecando] = useState(false);
  /** linhas que saíram da lista ao começar — o "Desfazer" do §3.3 */
  const [saiuDaLista, setSaiuDaLista] = useState<string[] | null>(null);

  async function agir(acao: () => Promise<void>) {
    setEnviando(true);
    setErro(null);
    try {
      await acao();
      aoMudar();
    } catch (problema) {
      setErro(problema instanceof ApiError ? problema.message : 'Não consegui falar com o servidor.');
    } finally {
      setEnviando(false);
    }
  }

  const comecar = (dados: DadosDoAcompanhamento) =>
    agir(async () => {
      const r = await api.post<RespostaDoAcompanhamento>(`/titles/${titleId}/series-watches`, dados);
      setComecando(false);
      setSaiuDaLista(r.removidosDaLista.length > 0 ? r.removidosDaLista.map((x) => x.id) : null);
    });

  const desfazerSaidaDaLista = (ids: string[]) =>
    agir(async () => {
      await api.post('/watchlist/restaurar', { ids });
      setSaiuDaLista(null);
    });

  return (
    <>
      {saiuDaLista ? (
        <div className={styles.faixa} role="status">
          <span>Removida da lista de quem está vendo.</span>
          <button
            type="button"
            className={styles.desfazer}
            disabled={enviando}
            onClick={() => void desfazerSaidaDaLista(saiuDaLista)}
          >
            Desfazer
          </button>
        </div>
      ) : null}

      {acompanhamentos.length > 0 ? (
        <ul className={styles.acompanhamentos}>
          {acompanhamentos.map((a) => (
            <Acompanhamento
              key={a.id}
              acompanhamento={a}
              temporadas={temporadas}
              corDe={corDe}
              enviando={enviando}
              agir={agir}
            />
          ))}
        </ul>
      ) : !comecando ? (
        <p className={styles.vazio}>Vocês ainda não começaram esta série.</p>
      ) : null}

      {erro && !comecando ? (
        <p className={styles.erro} role="alert">
          {erro}
        </p>
      ) : null}

      {comecando ? (
        <FormularioDeSerie
          eu={eu}
          enviando={enviando}
          erro={erro}
          aoEnviar={(dados) => void comecar(dados)}
          aoCancelar={() => setComecando(false)}
        />
      ) : (
        <button
          type="button"
          className={acompanhamentos.length > 0 ? styles.secundario : styles.primario}
          onClick={() => {
            setErro(null);
            setComecando(true);
          }}
        >
          {/* um segundo acompanhamento é rever do começo, ou um de vocês sozinho */}
          {acompanhamentos.length > 0 ? 'Outro acompanhamento' : 'Começamos a ver'}
        </button>
      )}
    </>
  );
}

/** Um acompanhamento: quem, começada/finalizada e as temporadas. */
function Acompanhamento({
  acompanhamento: a,
  temporadas,
  corDe,
  enviando,
  agir,
}: {
  acompanhamento: AcompanhamentoDaSerie;
  temporadas: TemporadaDaSerie[];
  corDe: (pessoa: Pessoa) => PerfilDoApp | undefined;
  enviando: boolean;
  agir: (acao: () => Promise<void>) => Promise<void>;
}) {
  /** a temporada com o campo de data aberto */
  const [marcando, setMarcando] = useState<number | null>(null);
  const [data, setData] = useState(hojeLocal());
  const [precisao, setPrecisao] = useState<PrecisaoDaData>('DIA');
  /** sem temporadas do TMDB, o número é digitado */
  const [numeroLivre, setNumeroLivre] = useState('');

  const acabadas = new Map(a.temporadas.map((t) => [t.numero, t]));
  // as do TMDB; sem elas, as que já foram marcadas (série sem metadata ainda)
  const linhas: Array<{ numero: number; episodios: number | null }> =
    temporadas.length > 0
      ? temporadas.map((t) => ({ numero: t.numero, episodios: t.episodios }))
      : a.temporadas.map((t) => ({ numero: t.numero, episodios: null }));
  const todasAcabadas = temporadas.length > 0 && temporadas.every((t) => acabadas.has(t.numero));

  const mudarStatus = (status: StatusDaSerie) =>
    agir(async () => void (await api.patch(`/series-watches/${a.id}`, { status })));

  const remover = () => {
    if (!window.confirm('Remover este acompanhamento? As temporadas marcadas nele saem junto.')) return;
    void agir(async () => void (await api.delete(`/series-watches/${a.id}`)));
  };

  const abrirMarcacao = (numero: number) => {
    setMarcando(numero);
    setData(hojeLocal());
    setPrecisao('DIA');
  };

  const salvarTemporada = (numero: number) =>
    agir(async () => {
      await api.put(`/series-watches/${a.id}/temporadas/${numero}`, { data });
      setMarcando(null);
      setNumeroLivre('');
    });

  const desmarcar = (numero: number) =>
    agir(async () => void (await api.delete(`/series-watches/${a.id}/temporadas/${numero}`)));

  const problema = marcando !== null ? problemaDaData(data, precisao) : null;

  /** "Quando acabaram a temporada N?" — data com precisão, como as visualizações */
  const formularioDeMarcacao = (numero: number) => (
    <div className={styles.marcacao}>
      <CampoDeData
        valor={data}
        precisao={precisao}
        rotulo={`Quando acabaram a temporada ${numero}`}
        aoMudar={(v, p) => {
          setData(v);
          setPrecisao(p);
        }}
      />
      {problema ? <p className={styles.erro}>{problema}</p> : null}
      <div className={styles.acoes}>
        <button
          type="button"
          className={styles.salvar}
          disabled={enviando || Boolean(problema)}
          onClick={() => void salvarTemporada(numero)}
        >
          Acabamos a T{numero}
        </button>
        <button type="button" className={styles.cancelar} onClick={() => setMarcando(null)}>
          Cancelar
        </button>
      </div>
    </div>
  );
  const numeroDigitado = Number(numeroLivre);
  const numeroValido = Number.isInteger(numeroDigitado) && numeroDigitado >= 1;

  return (
    <li className={styles.acompanhamento}>
      <div className={styles.cabeca}>
        <span className={styles.quem}>
          {a.participantes.map((pessoa) => (
            <SeloDePessoa
              key={pessoa}
              perfilId={PERFIL_DA_PESSOA[pessoa]}
              acento={corDe(pessoa)?.acento ?? '#A79FB5'}
              tamanho={24}
              rotulo={corDe(pessoa)?.nome}
            />
          ))}
        </span>

        <div className={styles.status} role="group" aria-label="Situação da série">
          {(
            [
              ['COMECADA', 'Começada'],
              ['FINALIZADA', 'Finalizada'],
            ] as const
          ).map(([valor, rotulo]) => (
            <button
              key={valor}
              type="button"
              className={a.status === valor ? `${styles.pill} ${styles.pillAtiva}` : styles.pill}
              aria-pressed={a.status === valor}
              disabled={enviando || a.status === valor}
              onClick={() => void mudarStatus(valor)}
            >
              {rotulo}
            </button>
          ))}
        </div>

        <button
          type="button"
          className={styles.remover}
          aria-label="Remover este acompanhamento"
          disabled={enviando}
          onClick={remover}
        >
          ×
        </button>
      </div>

      {a.fim ? <p className={styles.fim}>Terminaram em {formatarData(a.fim.data, a.fim.precisao)}</p> : null}
      {a.observacao ? <p className={styles.observacao}>{a.observacao}</p> : null}

      {linhas.length > 0 ? (
        <ul className={styles.progresso} aria-label="Temporadas">
          {linhas.map(({ numero, episodios }) => {
            const acabada = acabadas.get(numero);
            return (
              <li key={numero} className={styles.linha}>
                <span className={styles.numero}>T{numero}</span>
                <span className={styles.meta}>
                  {episodios !== null ? plural(episodios, 'episódio', 'episódios') : null}
                </span>

                {acabada ? (
                  <span className={styles.acabada}>
                    ✓ {formatarData(acabada.data, acabada.precisao)}
                    <button
                      type="button"
                      className={styles.desmarcar}
                      aria-label={`Desmarcar o fim da temporada ${numero}`}
                      disabled={enviando}
                      onClick={() => void desmarcar(numero)}
                    >
                      ×
                    </button>
                  </span>
                ) : marcando === numero ? null : (
                  <button
                    type="button"
                    className={styles.marcar}
                    disabled={enviando}
                    onClick={() => abrirMarcacao(numero)}
                  >
                    Acabamos
                  </button>
                )}

                {marcando === numero ? formularioDeMarcacao(numero) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {/* série sem temporadas do TMDB (metadata ainda não veio): número à mão */}
      {temporadas.length === 0 ? (
        <div className={styles.livre}>
          <input
            className={styles.campoNumero}
            value={numeroLivre}
            onChange={(e) => setNumeroLivre(e.target.value.replace(/\D/g, '').slice(0, 3))}
            inputMode="numeric"
            placeholder="Nº"
            aria-label="Número da temporada que acabaram"
          />
          <button
            type="button"
            className={styles.marcar}
            disabled={enviando || !numeroValido}
            onClick={() => abrirMarcacao(numeroDigitado)}
          >
            Acabamos esta temporada
          </button>
        </div>
      ) : null}
      {marcando !== null && !linhas.some((l) => l.numero === marcando) ? formularioDeMarcacao(marcando) : null}

      {todasAcabadas && a.status === 'COMECADA' ? (
        <button
          type="button"
          className={styles.sugestao}
          disabled={enviando}
          onClick={() => void mudarStatus('FINALIZADA')}
        >
          Todas as temporadas acabaram — marcar a série como finalizada
        </button>
      ) : null}
    </li>
  );
}
