-- Schema da Agenda pessoal com IA
-- Rode isso uma vez no seu banco Neon (SQL Editor do painel, ou via psql).

CREATE TABLE IF NOT EXISTS activities (
  id          text PRIMARY KEY,
  date        date NOT NULL,
  title       text NOT NULL,
  type        text NOT NULL CHECK (type IN ('video', 'tarefa', 'anotacao', 'lembrete')),
  time        text,
  notes       text,
  done        boolean NOT NULL DEFAULT false,
  notify      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Garantir coluna notify se a tabela já existir
ALTER TABLE activities ADD COLUMN IF NOT EXISTS notify boolean DEFAULT true;

-- Acelera a consulta mais comum: listar atividades de um mes.
CREATE INDEX IF NOT EXISTS idx_activities_date ON activities (date);
