import { NextResponse } from "next/server";
import { sql } from "@/lib/db";

const RESEND_API_URL = "https://api.resend.com/emails";

const TYPE_CONFIG = {
  video: { label: "Vídeo", color: "#4B4376" },
  tarefa: { label: "Tarefa", color: "#C97B2E" },
  anotacao: { label: "Anotação", color: "#6F8F6A" },
  lembrete: { label: "Lembrete", color: "#A94D5D" },
};

export async function GET(req) {
  // Verificação de segurança para o Vercel Cron
  const authHeader = req.headers.get("authorization");
  const expectedSecret = process.env.CRON_SECRET;
  if (expectedSecret && authHeader !== `Bearer ${expectedSecret}`) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  const resendApiKey = process.env.RESEND_API_KEY;
  const notifyEmail = process.env.NOTIFY_EMAIL;

  if (!resendApiKey) {
    return NextResponse.json(
      { error: "RESEND_API_KEY não configurada no servidor." },
      { status: 500 }
    );
  }

  if (!notifyEmail) {
    return NextResponse.json(
      { error: "NOTIFY_EMAIL não configurada no servidor." },
      { status: 500 }
    );
  }

  try {
    const now = new Date();
    // Data de hoje e data de daqui a 2 dias no fuso horário do Brasil
    const todayISO = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    
    const in2Days = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
    const date2DaysISO = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(in2Days);

    const dateFormattedToday = now.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Sao_Paulo" });
    const dateFormatted2Days = in2Days.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Sao_Paulo" });

    // Consultar atividades de HOJE e de DAQUI A 2 DIAS que não estejam silenciadas (notify IS NOT FALSE)
    await sql`ALTER TABLE activities ADD COLUMN IF NOT EXISTS notify boolean DEFAULT true;`.catch(() => {});
    const rows = await sql`
      SELECT id, date, title, type, time
      FROM activities
      WHERE (date = ${todayISO}::date OR date = ${date2DaysISO}::date)
        AND (notify IS NULL OR notify = true)
      ORDER BY date ASC, time ASC NULLS LAST
    `;

    const todayItems = [];
    const upcomingItems = [];

    for (const r of rows) {
      const itemDateStr = typeof r.date === "string" ? r.date.slice(0, 10) : r.date?.toISOString?.().slice(0, 10);
      if (itemDateStr === todayISO) {
        todayItems.push(r);
      } else {
        upcomingItems.push(r);
      }
    }

    if (todayItems.length === 0 && upcomingItems.length === 0) {
      return NextResponse.json({ message: "Nenhuma atividade agendada para notificar hoje ou para daqui a 2 dias.", todayISO, date2DaysISO });
    }

    const renderItemHtml = (a, isUpcoming = false) => {
      const conf = TYPE_CONFIG[a.type] || { label: a.type, color: "#1F2A24" };
      return `
        <div style="margin-bottom: 12px; padding: 14px; background-color: #F8F9F6; border-radius: 8px; border-left: 4px solid ${conf.color}; border: 1px solid #E2E6DF; border-left-width: 4px;">
          <div style="display: flex; align-items: center; justify-content: space-between;">
            <strong style="color: #1F2A24; font-size: 15px;">${a.title}</strong>
            <span style="display: inline-block; font-size: 11px; font-weight: bold; color: ${conf.color}; background-color: ${conf.color}15; padding: 3px 8px; border-radius: 12px;">${conf.label}</span>
          </div>
          <p style="margin: 6px 0 0 0; color: #5B6B62; font-size: 13px;">
            ${isUpcoming ? `📅 <strong>${dateFormatted2Days}</strong>` : "📌 <strong>Hoje</strong>"}
            ${a.time ? ` · ⏰ Horário: <strong>${a.time}</strong>` : ""}
          </p>
        </div>
      `;
    };

    const avatarUrl = process.env.AVATAR_URL || "https://ui-avatars.com/api/?name=Agenda+Pessoal&background=1F2A24&color=ffffff&size=128";

    const emailHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1">
        </head>
        <body style="font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #EFF1EC; margin: 0; padding: 24px; color: #1F2A24;">
          <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; padding: 28px; border-radius: 12px; border: 1px solid #DDE1D8; box-shadow: 0 4px 12px rgba(0,0,0,0.03);">
            
            <!-- Header com Foto de Perfil / Avatar -->
            <div style="display: flex; align-items: center; gap: 14px; border-bottom: 1px solid #E5E9E1; padding-bottom: 16px; margin-bottom: 24px;">
              <img src="${avatarUrl}" alt="Foto de Perfil" style="width: 48px; height: 48px; border-radius: 50%; object-fit: cover; border: 2px solid #1F2A24; flex-shrink: 0;" />
              <div>
                <h1 style="color: #1F2A24; margin: 0; font-size: 20px; font-weight: 600;">📅 Lembretes da Sua Agenda</h1>
                <p style="color: #5B6B62; margin: 2px 0 0 0; font-size: 13px; text-transform: capitalize;">${dateFormattedToday}</p>
              </div>
            </div>

            <!-- Hoje -->
            ${todayItems.length > 0 ? `
              <div style="margin-bottom: 24px;">
                <h3 style="color: #1F2A24; font-size: 16px; margin: 0 0 12px 0;">📌 Compromissos de Hoje (${todayItems.length})</h3>
                ${todayItems.map((a) => renderItemHtml(a, false)).join("")}
              </div>
            ` : `
              <div style="margin-bottom: 24px; padding: 12px; background-color: #F8F9F6; border-radius: 8px; color: #5B6B62; font-size: 13px;">
                Você não tem atividades agendadas para hoje.
              </div>
            `}

            <!-- Daqui a 2 dias (Aviso prévio) -->
            ${upcomingItems.length > 0 ? `
              <div style="margin-bottom: 24px;">
                <h3 style="color: #1F2A24; font-size: 16px; margin: 0 0 12px 0;">⚠️ Lembrete Antecipado - Daqui a 2 dias (${upcomingItems.length})</h3>
                <p style="color: #5B6B62; font-size: 13px; margin: -6px 0 12px 0;">Prepare-se para os próximos compromissos da sua semana:</p>
                ${upcomingItems.map((a) => renderItemHtml(a, true)).join("")}
              </div>
            ` : ""}

            <!-- Footer -->
            <hr style="border: none; border-top: 1px solid #E5E9E1; margin: 28px 0 16px 0;" />
            <p style="font-size: 12px; color: #7B8B82; text-align: center; margin: 0; line-height: 1.5;">
              Enviado automaticamente pela sua Agenda Pessoal.<br/>
              <em>Dica: Para desativar o e-mail de uma tarefa específica, clique no ícone de sino 🔔 no painel lateral do app.</em>
            </p>
          </div>
        </body>
      </html>
    `;

    const totalCount = todayItems.length + upcomingItems.length;

    // Disparar e-mail via Resend API REST
    const emailRes = await fetch(RESEND_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "Agenda Pessoal <onboarding@resend.dev>",
        to: [notifyEmail],
        subject: todayItems.length > 0 
          ? `📅 Agenda de Hoje (${todayItems.length}) ${upcomingItems.length > 0 ? `+ ${upcomingItems.length} aviso em 2 dias` : ""}`
          : `⚠️ Lembrete Antecipado: ${upcomingItems.length} ${upcomingItems.length === 1 ? "compromisso" : "compromissos"} em 2 dias`,
        html: emailHtml,
      }),
    });

    const emailData = await emailRes.json();
    if (!emailRes.ok) {
      throw new Error(emailData.message || "Falha ao disparar e-mail pelo Resend.");
    }

    return NextResponse.json({
      ok: true,
      sentTo: notifyEmail,
      todayCount: todayItems.length,
      upcomingCount: upcomingItems.length,
      resendId: emailData.id,
    });
  } catch (err) {
    console.error("[GET /api/cron/reminders]", err);
    return NextResponse.json({ error: err.message || "Falha ao processar lembretes." }, { status: 500 });
  }
}
