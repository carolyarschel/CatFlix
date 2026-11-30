-- Um Title não acumula dois ids de série do TMDB: o par do
-- title_external_ids_one_tmdb_per_title (ver MIGRATIONS.md, "Séries").
--
-- Migration separada de 20261130120000_series de propósito: `tmdb_tv` nasce
-- lá, e o Postgres não deixa usar um valor de enum na mesma transação que o
-- criou ("unsafe use of new value"). Comparar como texto (`source::text`)
-- também não serve — o cast de enum não é IMMUTABLE e o índice parcial recusa
-- (foi o que derrubou o deploy #21 em 30/11/2026).
CREATE UNIQUE INDEX IF NOT EXISTS title_external_ids_one_tmdb_tv_per_title
  ON title_external_ids (title_id)
  WHERE source = 'tmdb_tv';
