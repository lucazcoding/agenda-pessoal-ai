import { NextResponse } from "next/server";
import { sql } from "@/lib/db";

const VALID_TYPES = ["video", "tarefa", "anotacao", "lembrete"];

// GET /api/activities?month=AAAA-MM -> lista de atividades daquele mes
export async function GET(req) {
  const month = req.nextUrl.searchParams.get("month");
  if (!month || !/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: "Parametro 'month' obrigatorio, formato AAAA-MM." }, { status: 400 });
  }

  try {
    // Garantir auto-migração da coluna notify no banco Neon
    await sql`ALTER TABLE activities ADD COLUMN IF NOT EXISTS notify boolean DEFAULT true;`.catch(() => {});
    const rows = await sql`
      SELECT id, date, title, type, time, notes, done, COALESCE(notify, true) as notify
      FROM activities
      WHERE to_char(date, 'YYYY-MM') = ${month}
      ORDER BY date ASC, time ASC NULLS LAST
    `;
    return NextResponse.json({ activities: rows });
  } catch (err) {
    console.error("[GET /api/activities]", err);
    return NextResponse.json({ error: "Falha ao consultar atividades." }, { status: 500 });
  }
}

// POST /api/activities {date, title, type, time?, notes?, notify?} -> cria e retorna a atividade
export async function POST(req) {
  const body = await req.json().catch(() => null);
  const { date, title, type, time, notes, notify } = body || {};

  if (!date || !title || !type) {
    return NextResponse.json({ error: "Campos 'date', 'title' e 'type' sao obrigatorios." }, { status: 400 });
  }
  if (!VALID_TYPES.includes(type)) {
    return NextResponse.json({ error: `Tipo invalido. Use um de: ${VALID_TYPES.join(", ")}.` }, { status: 400 });
  }

  // Validação de regra de negócio: não permitir criação no passado
  const now = new Date();
  const todayStr = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  if (date < todayStr) {
    return NextResponse.json({ error: "Não é possível criar atividades em datas passadas." }, { status: 400 });
  }
  if (date === todayStr && time) {
    const currentHHMM = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
    if (time < currentHHMM) {
      return NextResponse.json({ error: "Não é possível criar atividades em horários passados." }, { status: 400 });
    }
  }

  try {
    await sql`ALTER TABLE activities ADD COLUMN IF NOT EXISTS notify boolean DEFAULT true;`.catch(() => {});
    const id = crypto.randomUUID();
    const shouldNotify = notify !== false;
    const rows = await sql`
      INSERT INTO activities (id, date, title, type, time, notes, notify)
      VALUES (${id}, ${date}, ${title}, ${type}, ${time || null}, ${notes || null}, ${shouldNotify})
      RETURNING id, date, title, type, time, notes, done, notify
    `;
    return NextResponse.json({ activity: rows[0] }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/activities]", err);
    return NextResponse.json({ error: "Falha ao criar atividade." }, { status: 500 });
  }
}
