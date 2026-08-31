import { NextResponse } from "next/server";
import { sql } from "@/lib/db";

const VALID_TYPES = ["video", "tarefa", "anotacao", "lembrete"];
const EDITABLE_FIELDS = ["title", "type", "time", "notes", "done", "notify"];

// PATCH /api/activities/:id {title?, type?, time?, notes?, done?, notify?} -> atualiza campos informados
export async function PATCH(req, { params }) {
  const { id } = params;
  const body = await req.json().catch(() => null);
  if (!body) {
    return NextResponse.json({ error: "Corpo da requisicao invalido." }, { status: 400 });
  }
  if (body.type && !VALID_TYPES.includes(body.type)) {
    return NextResponse.json({ error: `Tipo invalido. Use um de: ${VALID_TYPES.join(", ")}.` }, { status: 400 });
  }

  const fieldsToUpdate = Object.keys(body).filter((k) => EDITABLE_FIELDS.includes(k));
  if (fieldsToUpdate.length === 0) {
    return NextResponse.json({ error: "Nenhum campo valido para atualizar." }, { status: 400 });
  }

  try {
    await sql`ALTER TABLE activities ADD COLUMN IF NOT EXISTS notify boolean DEFAULT true;`.catch(() => {});
    // Buscar atividade atual para validar data/horario em relação ao fuso local
    const existingRows = await sql`SELECT id, date, time FROM activities WHERE id = ${id}`;
    if (existingRows.length === 0) {
      return NextResponse.json({ error: "Atividade nao encontrada." }, { status: 404 });
    }
    const currentActivity = existingRows[0];
    const targetDate = body.date || (typeof currentActivity.date === "string" ? currentActivity.date.slice(0, 10) : currentActivity.date?.toISOString?.().slice(0, 10) || "");
    const targetTime = body.time !== undefined ? body.time : currentActivity.time;

    const now = new Date();
    const todayStr = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    if (targetDate < todayStr) {
      return NextResponse.json({ error: "Não é possível alterar uma atividade para uma data passada." }, { status: 400 });
    }
    if (targetDate === todayStr && targetTime) {
      const currentHHMM = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
      if (targetTime < currentHHMM) {
        return NextResponse.json({ error: "Não é possível alterar uma atividade para um horário passado." }, { status: 400 });
      }
    }

    // sql.query aceita SQL parametrizado com placeholders posicionais ($1, $2...),
    // necessario aqui porque a lista de colunas a atualizar e dinamica.
    const setClauses = fieldsToUpdate.map((field, i) => `${field} = $${i + 1}`).join(", ");
    const values = fieldsToUpdate.map((field) => body[field]);
    const rows = await sql.query(
      `UPDATE activities SET ${setClauses} WHERE id = $${fieldsToUpdate.length + 1}
       RETURNING id, date, title, type, time, notes, done, notify`,
      [...values, id]
    );
    return NextResponse.json({ activity: rows[0] });
  } catch (err) {
    console.error("[PATCH /api/activities/:id]", err);
    return NextResponse.json({ error: "Falha ao atualizar atividade." }, { status: 500 });
  }
}

// DELETE /api/activities/:id -> remove
export async function DELETE(_req, { params }) {
  const { id } = params;
  try {
    const rows = await sql`DELETE FROM activities WHERE id = ${id} RETURNING id`;
    if (rows.length === 0) {
      return NextResponse.json({ error: "Atividade nao encontrada." }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[DELETE /api/activities/:id]", err);
    return NextResponse.json({ error: "Falha ao remover atividade." }, { status: 500 });
  }
}
