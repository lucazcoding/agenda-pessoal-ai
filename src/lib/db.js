import { neon } from "@neondatabase/serverless";

// Conexao serverless com o Neon. O driver HTTP do @neondatabase/serverless
// e o recomendado para rotas serverless da Vercel (nao mantem socket aberto
// entre requests, o que evita esgotar conexoes do banco).
//
// `sql` e uma tagged template function: sql`SELECT * FROM activities WHERE id = ${id}`
// Os valores interpolados sao automaticamente parametrizados (protegido contra SQL injection).

if (!process.env.DATABASE_URL) {
  // Nao lanca erro no import (quebraria o build), mas qualquer query vai falhar
  // com uma mensagem clara se a variavel nao estiver configurada.
  console.warn(
    "[db] DATABASE_URL nao configurada. Defina essa variavel de ambiente (veja .env.example)."
  );
}

export const sql = neon(process.env.DATABASE_URL || "");
