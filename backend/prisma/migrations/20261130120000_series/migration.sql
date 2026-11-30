-- CreateEnum
CREATE TYPE "SeriesStatus" AS ENUM ('COMECADA', 'FINALIZADA');

-- AlterEnum
ALTER TYPE "ExternalSource" ADD VALUE 'tmdb_tv';

-- AlterEnum
ALTER TYPE "CreditRole" ADD VALUE 'creator';

-- CreateTable
CREATE TABLE "title_seasons" (
    "id" TEXT NOT NULL,
    "title_id" TEXT NOT NULL,
    "season_number" INTEGER NOT NULL,
    "name" TEXT,
    "episode_count" INTEGER,
    "air_date" DATE,
    "poster_url" TEXT,

    CONSTRAINT "title_seasons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "series_watches" (
    "id" TEXT NOT NULL,
    "title_id" TEXT NOT NULL,
    "participants" "Pessoa"[],
    "status" "SeriesStatus" NOT NULL DEFAULT 'COMECADA',
    "finished_on" DATE,
    "finished_precision" "DatePrecision",
    "note" TEXT,
    "removed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "series_watches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "series_season_watches" (
    "id" TEXT NOT NULL,
    "series_watch_id" TEXT NOT NULL,
    "season_number" INTEGER NOT NULL,
    "finished_on" DATE NOT NULL,
    "date_precision" "DatePrecision" NOT NULL DEFAULT 'DIA',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "series_season_watches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "title_seasons_title_id_season_number_key" ON "title_seasons"("title_id", "season_number");

-- CreateIndex
CREATE INDEX "series_watches_title_id_idx" ON "series_watches"("title_id");

-- CreateIndex
CREATE INDEX "series_watches_updated_at_idx" ON "series_watches"("updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "series_season_watches_series_watch_id_season_number_key" ON "series_season_watches"("series_watch_id", "season_number");

-- AddForeignKey
ALTER TABLE "title_seasons" ADD CONSTRAINT "title_seasons_title_id_fkey" FOREIGN KEY ("title_id") REFERENCES "titles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "series_watches" ADD CONSTRAINT "series_watches_title_id_fkey" FOREIGN KEY ("title_id") REFERENCES "titles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "series_season_watches" ADD CONSTRAINT "series_season_watches_series_watch_id_fkey" FOREIGN KEY ("series_watch_id") REFERENCES "series_watches"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- ─────────────────────────────────────────────────────────────
-- Regras que o Prisma não declara (ver MIGRATIONS.md, "Séries")
-- ─────────────────────────────────────────────────────────────

-- O índice "um tmdb_tv por Title" está na migration seguinte
-- (20261130120100_series_indice_tmdb_tv): ele usa o valor novo do enum, e o
-- Postgres não deixa usar um valor de enum na mesma transação que o criou.

-- quem acompanha nunca é vazio (mesmo motivo do NOT NULL explícito de watches)
ALTER TABLE "series_watches" ADD CONSTRAINT "series_watches_participants_not_empty"
  CHECK ("participants" IS NOT NULL AND cardinality("participants") >= 1);

-- data de término só em série finalizada, e data e precisão andam juntas
ALTER TABLE "series_watches" ADD CONSTRAINT "series_watches_finished_only_when_finalizada"
  CHECK ("finished_on" IS NULL OR "status" = 'FINALIZADA');
ALTER TABLE "series_watches" ADD CONSTRAINT "series_watches_finished_with_precision"
  CHECK (("finished_on" IS NULL) = ("finished_precision" IS NULL));

-- temporada 0 são os especiais, que ficam de fora
ALTER TABLE "title_seasons" ADD CONSTRAINT "title_seasons_number_positive"
  CHECK ("season_number" >= 1);
ALTER TABLE "series_season_watches" ADD CONSTRAINT "series_season_watches_number_positive"
  CHECK ("season_number" >= 1);
