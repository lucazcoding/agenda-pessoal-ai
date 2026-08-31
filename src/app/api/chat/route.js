import { NextResponse } from "next/server";
import { sql } from "@/lib/db";

// A chave da OpenRouter NUNCA sai do servidor. O front chama esta rota, que
// e quem de fato conversa com a OpenRouter usando OPENROUTER_API_KEY.
//
// Trocar de provedor no futuro = trocar a URL/headers abaixo. O resto do
// fluxo (loop de tool-calling) e generico o suficiente pra qualquer API
// compativel com o formato de chat completions da OpenAI.

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const VALID_TYPES = ["video", "tarefa", "anotacao", "lembrete"];
const MAX_TOOL_LOOPS = 3;

const TOOL_SCHEMAS = {
  buscar_atividades: {
    type: "function",
    function: {
      name: "buscar_atividades",
      description: "Busca atividades salvas na agenda por data (formato AAAA-MM-DD) ou por tipo (video, tarefa, anotacao, lembrete).",
      parameters: {
        type: "object",
        properties: {
          data: { type: "string", description: "Data no formato AAAA-MM-DD, opcional" },
          tipo: { type: "string", enum: VALID_TYPES, description: "Tipo de atividade, opcional" },
        },
      },
    },
  },
  criar_atividade: {
    type: "function",
    function: {
      name: "criar_atividade",
      description: "Cria uma nova atividade real na agenda. ATENCAO: So chame esta funcao quando o usuario ja tiver fornecido o titulo/assunto especifico da atividade. Se faltarem informacoes como o titulo ou horario, pergunte primeiro ao usuario antes de chamar esta ferramenta.",
      parameters: {
        type: "object",
        properties: {
          data: { type: "string", description: "Data no formato AAAA-MM-DD" },
          titulo: { type: "string", description: "Titulo claro e descritivo fornecido pelo usuario (ex: Reuniao com cliente, Gravacao do video)" },
          tipo: { type: "string", enum: VALID_TYPES, description: "Tipo da atividade: video, tarefa, anotacao ou lembrete" },
          horario: { type: "string", description: "Horario opcional no formato HH:MM (ex: 14:30)" },
        },
        required: ["data", "titulo", "tipo"],
      },
    },
  },
  desfazer_ultima_atividade: {
    type: "function",
    function: {
      name: "desfazer_ultima_atividade",
      description: "Desfaz ou exclui a última atividade recém-criada na agenda. Invoque esta ferramenta sempre que o usuário digitar '/desfazer', 'desfazer', 'cancela a última', 'criei errado' ou pedir para cancelar a ação recente.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  editar_atividade: {
    type: "function",
    function: {
      name: "editar_atividade",
      description: "Edita uma atividade existente na agenda (altera título, tipo, horário, data ou se notifica por e-mail). Respeita a regra de não permitir horários no passado.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string", description: "ID opcional da atividade" },
          data: { type: "string", description: "Data da atividade a ser editada no formato AAAA-MM-DD" },
          titulo_atual: { type: "string", description: "Título atual da atividade para localizar" },
          novo_titulo: { type: "string", description: "Novo título (opcional)" },
          novo_tipo: { type: "string", enum: VALID_TYPES, description: "Novo tipo de atividade (opcional)" },
          novo_horario: { type: "string", description: "Novo horário no formato HH:MM (opcional)" },
          nova_data: { type: "string", description: "Nova data no formato AAAA-MM-DD (opcional)" },
          notificar: { type: "boolean", description: "Define se envia ou não lembrete por e-mail (true/false) (opcional)" },
        },
      },
    },
  },
  deletar_atividade: {
    type: "function",
    function: {
      name: "deletar_atividade",
      description: "Remove uma atividade específica da agenda pelo ID ou por data e título.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string", description: "ID da atividade" },
          data: { type: "string", description: "Data da atividade no formato AAAA-MM-DD" },
          titulo: { type: "string", description: "Título da atividade" },
        },
      },
    },
  },
  enviar_email_resumo: {
    type: "function",
    function: {
      name: "enviar_email_resumo",
      description: "Envia um e-mail instantâneo para o usuário contendo o resumo das atividades. Use quando o usuário pedir no chat 'envie o resumo por e-mail', 'me mande o resumo da semana por e-mail' ou 'envie por e-mail as tarefas de hoje'.",
      parameters: {
        type: "object",
        properties: {
          periodo: { type: "string", enum: ["hoje", "semana", "proximos_dias"], description: "Período do resumo de atividades a enviar por e-mail (padrão: semana)" },
          titulo_personalizado: { type: "string", description: "Assunto/título opcional do e-mail" },
        },
      },
    },
  },
};

// --- Ferramentas deterministicas: mexem direto no banco real, nunca no que o modelo "acha" ---
async function runTool(name, args) {
  if (name === "buscar_atividades") {
    const data = args?.data || null;
    const tipo = args?.tipo && VALID_TYPES.includes(args.tipo) ? args.tipo : null;
    const rows = await sql`
      SELECT id, date, title, type, time, COALESCE(notify, true) as notify
      FROM activities
      WHERE (${data}::date IS NULL OR date = ${data}::date)
        AND (${tipo}::text IS NULL OR type = ${tipo}::text)
      ORDER BY date ASC, time ASC NULLS LAST
      LIMIT 50
    `;
    return { encontrados: rows.length, atividades: rows };
  }

  if (name === "criar_atividade") {
    const { data, titulo, tipo, horario } = args || {};
    if (!data || !titulo || !tipo) return { erro: "data, titulo e tipo sao obrigatorios" };
    if (!VALID_TYPES.includes(tipo)) return { erro: "tipo invalido. Tipos permitidos: video, tarefa, anotacao, lembrete" };

    // Validação de regra de negócio: não permitir criação no passado
    const now = new Date();
    const todayStr = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    if (data < todayStr) {
      return { erro: "Não é possível criar atividades em datas passadas. Escolha uma data de hoje em diante." };
    }
    if (data === todayStr && horario) {
      const currentHHMM = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
      if (horario < currentHHMM) {
        return { erro: "Não é possível criar atividades em horários passados. Escolha um horário futuro." };
      }
    }
    
    // Trava de seguranca caso o modelo tente inventar um titulo generico
    const tituloTrimmed = titulo.trim().toLowerCase();
    const titulosGenericos = ["atividade", "sem titulo", "nova atividade", "item", "compromisso", "teste"];
    if (titulosGenericos.includes(tituloTrimmed)) {
      return { erro: "O titulo fornecido e muito generico. Por favor, pergunte ao usuario qual e o titulo ou assunto especifico da atividade antes de criar." };
    }

    const id = crypto.randomUUID();
    const rows = await sql`
      INSERT INTO activities (id, date, title, type, time, notify)
      VALUES (${id}, ${data}, ${titulo.trim()}, ${tipo}, ${horario || null}, true)
      RETURNING id, date, title, type, time, notify
    `;
    return { criado: true, atividade: rows[0] };
  }

  if (name === "desfazer_ultima_atividade") {
    const rows = await sql`
      SELECT id, date, title, type, time
      FROM activities
      ORDER BY created_at DESC
      LIMIT 1
    `;
    if (rows.length === 0) return { erro: "Nenhuma atividade encontrada para desfazer." };
    const last = rows[0];
    await sql`DELETE FROM activities WHERE id = ${last.id}`;
    return { desfeito: true, atividadeRemovida: last };
  }

  if (name === "editar_atividade") {
    const { id, data, titulo_atual, novo_titulo, novo_tipo, novo_horario, nova_data, notificar } = args || {};
    let targetId = id;
    let targetActivity = null;

    if (!targetId && data && titulo_atual) {
      const rows = await sql`
        SELECT id, date, title, type, time, COALESCE(notify, true) as notify FROM activities
        WHERE date = ${data}::date AND LOWER(title) LIKE ${'%' + titulo_atual.trim().toLowerCase() + '%'}
        LIMIT 1
      `;
      if (rows.length > 0) {
        targetId = rows[0].id;
        targetActivity = rows[0];
      }
    } else if (targetId) {
      const rows = await sql`SELECT id, date, title, type, time, COALESCE(notify, true) as notify FROM activities WHERE id = ${targetId}`;
      if (rows.length > 0) targetActivity = rows[0];
    }

    if (!targetId || !targetActivity) {
      return { erro: "Não foi possível localizar a atividade para editar. Informe a data e o título da atividade." };
    }

    const finalDate = nova_data || (typeof targetActivity.date === "string" ? targetActivity.date.slice(0, 10) : targetActivity.date?.toISOString?.().slice(0, 10) || "");
    const finalTime = novo_horario !== undefined ? novo_horario : targetActivity.time;

    // Regra de negócio: não permitir alterar para o passado
    const now = new Date();
    const todayStr = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    if (finalDate < todayStr) {
      return { erro: "Não é possível alterar uma atividade para uma data passada." };
    }
    if (finalDate === todayStr && finalTime) {
      const currentHHMM = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
      if (finalTime < currentHHMM) {
        return { erro: "Não é possível alterar uma atividade para um horário passado." };
      }
    }

    const titleToUse = (novo_titulo && novo_titulo.trim()) || targetActivity.title;
    const typeToUse = (novo_tipo && VALID_TYPES.includes(novo_tipo)) ? novo_tipo : targetActivity.type;
    const notifyToUse = notificar !== undefined ? notificar : targetActivity.notify;

    const updatedRows = await sql`
      UPDATE activities
      SET title = ${titleToUse}, type = ${typeToUse}, time = ${finalTime || null}, date = ${finalDate}::date, notify = ${notifyToUse}
      WHERE id = ${targetId}
      RETURNING id, date, title, type, time, notify
    `;
    return { editado: true, atividade: updatedRows[0] };
  }

  if (name === "deletar_atividade") {
    const { id, data, titulo } = args || {};
    let targetId = id;
    if (!targetId && data && titulo) {
      const rows = await sql`
        SELECT id FROM activities
        WHERE date = ${data}::date AND LOWER(title) LIKE ${'%' + titulo.trim().toLowerCase() + '%'}
        LIMIT 1
      `;
      if (rows.length > 0) targetId = rows[0].id;
    }

    if (!targetId) {
      return { erro: "Não foi possível identificar a atividade para deletar." };
    }

    const rows = await sql`DELETE FROM activities WHERE id = ${targetId} RETURNING id, title`;
    if (rows.length === 0) return { erro: "Atividade não encontrada." };
    return { deletado: true, atividadeRemovida: rows[0] };
  }

  if (name === "enviar_email_resumo") {
    const resendApiKey = process.env.RESEND_API_KEY;
    const notifyEmail = process.env.NOTIFY_EMAIL;

    if (!resendApiKey || !notifyEmail) {
      return { erro: "Serviço de e-mail não configurado. Adicione RESEND_API_KEY e NOTIFY_EMAIL no servidor." };
    }

    const { periodo, titulo_personalizado } = args || {};
    const now = new Date();
    const todayISO = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

    let startDate = todayISO;
    let endDate = todayISO;
    let tituloExtenso = "Resumo de Hoje";

    if (periodo === "semana") {
      const endWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
      endDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(endWeek);
      tituloExtenso = "Resumo das Atividades da Semana (7 Dias)";
    } else if (periodo === "proximos_dias") {
      const endDays = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
      endDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(endDays);
      tituloExtenso = "Resumo dos Próximos Dias";
    }

    await sql`ALTER TABLE activities ADD COLUMN IF NOT EXISTS notify boolean DEFAULT true;`.catch(() => {});
    const rows = await sql`
      SELECT id, date, title, type, time
      FROM activities
      WHERE date >= ${startDate}::date AND date <= ${endDate}::date
      ORDER BY date ASC, time ASC NULLS LAST
    `;

    if (rows.length === 0) {
      return { enviado: false, mensagem: `Nenhuma atividade encontrada para o período selecionado (${periodo || "hoje"}).` };
    }

    const TYPE_CONFIG = {
      video: { label: "Vídeo", color: "#4B4376" },
      tarefa: { label: "Tarefa", color: "#C97B2E" },
      anotacao: { label: "Anotação", color: "#6F8F6A" },
      lembrete: { label: "Lembrete", color: "#A94D5D" },
    };

    const itemsHtml = rows.map((a) => {
      const conf = TYPE_CONFIG[a.type] || { label: a.type, color: "#1F2A24" };
      const itemDateStr = typeof a.date === "string" ? a.date.slice(0, 10) : a.date?.toISOString?.().slice(0, 10) || "";
      const dateFmt = new Date(itemDateStr + "T00:00:00").toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
      return `
        <div style="margin-bottom: 10px; padding: 12px; background-color: #F8F9F6; border-radius: 8px; border-left: 4px solid ${conf.color}; border: 1px solid #E2E6DF; border-left-width: 4px;">
          <div style="display: flex; align-items: center; justify-content: space-between;">
            <strong style="color: #1F2A24; font-size: 14px;">${a.title}</strong>
            <span style="font-size: 11px; font-weight: bold; color: ${conf.color}; background-color: ${conf.color}15; padding: 2px 8px; border-radius: 10px;">${conf.label}</span>
          </div>
          <p style="margin: 4px 0 0 0; color: #5B6B62; font-size: 12px;">📅 ${dateFmt}${a.time ? ` · ⏰ Horário: <strong>${a.time}</strong>` : ""}</p>
        </div>
      `;
    }).join("");

    const emailSubject = titulo_personalizado || `📅 Agenda: ${tituloExtenso} (${rows.length} ${rows.length === 1 ? "atividade" : "atividades"})`;
    const avatarUrl = process.env.AVATAR_URL || "https://ui-avatars.com/api/?name=Agenda+Pessoal&background=1F2A24&color=ffffff&size=128";

    const emailHtml = `
      <!DOCTYPE html>
      <html>
        <body style="font-family: Arial, sans-serif; background-color: #EFF1EC; padding: 20px; color: #1F2A24;">
          <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; padding: 24px; border-radius: 10px; border: 1px solid #DDE1D8;">
            <div style="display: flex; align-items: center; gap: 12px; border-bottom: 1px solid #DDE1D8; padding-bottom: 14px; margin-bottom: 18px;">
              <img src="${avatarUrl}" alt="Foto de Perfil" style="width: 44px; height: 44px; border-radius: 50%; object-fit: cover; border: 2px solid #1F2A24;" />
              <div>
                <h2 style="color: #1F2A24; margin: 0; font-size: 18px;">📅 ${tituloExtenso}</h2>
                <p style="color: #5B6B62; font-size: 12px; margin: 2px 0 0 0;">Solicitado pelo assistente de IA</p>
              </div>
            </div>
            <p style="color: #5B6B62; font-size: 14px;">Você tem <strong>${rows.length}</strong> ${rows.length === 1 ? "atividade" : "atividades"} no período:</p>
            <div>${itemsHtml}</div>
            <hr style="border: none; border-top: 1px solid #DDE1D8; margin-top: 20px;" />
            <p style="font-size: 12px; color: #5B6B62; text-align: center;">Enviado a pedido do assistente de IA da sua Agenda Pessoal.</p>
          </div>
        </body>
      </html>
    `;

    const emailRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "Agenda Pessoal <onboarding@resend.dev>",
        to: [notifyEmail],
        subject: emailSubject,
        html: emailHtml,
      }),
    });

    const emailData = await emailRes.json();
    if (!emailRes.ok) {
      return { erro: emailData.message || "Falha ao disparar e-mail pelo Resend." };
    }

    return { enviado: true, enviadoPara: notifyEmail, totalAtividades: rows.length, periodo };
  }

  return { erro: "ferramenta desconhecida" };
}

async function callOpenRouter({ apiKey, model, messages, tools }) {
  const effectiveApiKey = apiKey || process.env.OPENROUTER_API_KEY;
  const res = await fetch(OPENROUTER_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${effectiveApiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      ...(tools.length ? { tools } : {}),
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`OpenRouter respondeu ${res.status}: ${text.slice(0, 300)}`);
  }
  return res.json();
}

// POST /api/chat {messages: [...], model?, apiKey?, tools?: string[]} -> {content}
export async function POST(req) {
  const body = await req.json().catch(() => null);
  const customApiKey = body?.apiKey?.trim();
  const apiKey = customApiKey || process.env.OPENROUTER_API_KEY;

  if (!apiKey) {
    return NextResponse.json(
      { error: "OPENROUTER_API_KEY nao configurada no servidor nem informada nas configuracoes." },
      { status: 500 }
    );
  }

  const userMessages = body?.messages;
  const model = body?.model || process.env.OPENROUTER_MODEL || "minimax/minimax-m3:free";
  const enabledTools = Array.isArray(body?.tools) ? body.tools : Object.keys(TOOL_SCHEMAS);

  if (!Array.isArray(userMessages) || userMessages.length === 0) {
    return NextResponse.json({ error: "Campo 'messages' obrigatorio." }, { status: 400 });
  }

  const tools = enabledTools
    .filter((name) => TOOL_SCHEMAS[name])
    .map((name) => TOOL_SCHEMAS[name]);

  const now = new Date();
  const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'America/Sao_Paulo' };
  const dataHojeExtenso = now.toLocaleDateString('pt-BR', options);
  const dataHojeISO = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const horaAtual = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false }).format(now);

  const systemMsg = {
    role: "system",
    content:
      `Voce e o assistente de IA oficial da agenda pessoal do usuario.\n\n` +
      `CONTEXTO TEMPORAL DA SESSAO:\n` +
      `- Hoje e ${dataHojeExtenso} (Data ISO: ${dataHojeISO}). Horario atual: ${horaAtual}.\n` +
      `- Use a data e horario de hoje como referencia EXATA para calcular datas relativas como "hoje", "amanha", "proximo sabado", "terca-feira que vem", etc.\n` +
      `- REGRA DE NEGOCIO IMPRESCINDIVEL: Não é permitido agendar atividades em datas ou horários passados. Se o usuário pedir algo no passado, informe educadamente que não é possível agendar no passado.\n\n` +
      `COMANDOS E FERRAMENTAS ESPECIAIS:\n` +
      `- Se o usuário enviar o comando '/desfazer', disser 'desfazer', 'cancela a última', 'criei errado', ou pedir para desfechar a ação recente, DEVE chamar a ferramenta 'desfazer_ultima_atividade'.\n` +
      `- Se o usuário pedir para alterar o horário, título, tipo ou data de um compromisso existente, DEVE chamar a ferramenta 'editar_atividade'.\n` +
      `- Se o usuário pedir para apagar ou deletar uma atividade específica, DEVE chamar a ferramenta 'deletar_atividade'.\n\n` +
      `FLUXO OBRIGATORIO DE ELICITACAO E VALIDACAO PARA CRIAR ATIVIDADES:\n` +
      `1. NUNCA chame a ferramenta 'criar_atividade' se o usuario apenas pediu para criar uma atividade sem dizer O QUE E (ex: "crie uma atividade pro proximo sabado" ou "agende algo pra amanha").\n` +
      `2. Quando faltar o titulo/assunto ou horario, voce DEVE REALIZAR A ELICITACAO: pergunte ao usuario educadamente:\n` +
      `   - Qual e o titulo ou assunto da atividade?\n` +
      `   - Qual o horario pretendido?\n` +
      `   - (Opcional) Se ele tem preferencia de tipo (video, tarefa, anotacao ou lembrete).\n` +
      `3. So invoque a ferramenta 'criar_atividade' apos obter do usuario o assunto da atividade. Se o tipo nao for especificado pelo usuario, infira o mais adequado entre: video, tarefa, anotacao, lembrete.\n` +
      `4. Ao confirmar a criacao de uma atividade ja criada com a ferramenta, informe claramente a data calculada (ex: sabado, 05/09/2026), o titulo, horario e tipo cadastrado.\n` +
      `5. Responda sempre em portugues do Brasil de forma prestativa e direta.`,
  };

  try {
    let history = [systemMsg, ...userMessages];
    let data = await callOpenRouter({ apiKey, model, messages: history, tools });
    let choice = data.choices?.[0]?.message;

    let loops = 0;
    while (choice?.tool_calls?.length && loops < MAX_TOOL_LOOPS) {
      history = [...history, choice];
      for (const call of choice.tool_calls) {
        let args = {};
        try {
          args = JSON.parse(call.function.arguments || "{}");
        } catch {
          // argumentos malformados: segue com objeto vazio, a tool trata como faltando
        }
        const result = await runTool(call.function.name, args);
        history.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(result),
        });
      }
      data = await callOpenRouter({ apiKey, model, messages: history, tools });
      choice = data.choices?.[0]?.message;
      loops += 1;
    }

    const content = choice?.content || "Nao recebi uma resposta do modelo.";
    return NextResponse.json({ content });
  } catch (err) {
    console.error("[POST /api/chat]", err);
    return NextResponse.json({ error: err.message || "Falha ao conversar com a IA." }, { status: 500 });
  }
}
