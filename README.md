# Agenda Pessoal com IA

Agenda pessoal com calendário, atividades e um assistente de IA capaz de consultar, criar, editar e desfazer atividades por conta própria (function calling / tools). Construída com Next.js 14, TailwindCSS e banco Postgres serverless no Neon, pronta para publicação na Vercel.

---

## Recursos e Regras de Negócio

- **Regras de Validação Temporal**: Bloqueio estrito de agendamentos no passado (tanto pelo formulário, pelas APIs quanto pelo assistente de IA).
- **Dias Anteriores Bloqueados**: Dias passados no calendário aparecem desativados (com opacidade reduzida, texto riscado e ícone de cadeado 🔒).
- **Comando `/desfazer` na IA**: Digite `/desfazer`, *"desfazer"* ou *"cancela a última"* no chat para a IA excluir a atividade recém-criada.
- **Edição de Atividades (UI & IA)**: Botão de edição ✏️ no painel lateral para alterar horário, título e tipoGraficamente ou via comandos para a IA.
- **Design Responsivo (Mobile & Android)**: Layout adaptável para smartphones (viewport ajustado, células de dia flexíveis e modais responsivas).
- **Lembretes Diários por E-mail**: Cron job automatizado via Vercel Cron + Resend que envia um resumo das suas tarefas do dia todas as manhãs.

---

## Stack

- **Next.js 14** (App Router) — frontend + API routes no mesmo projeto
- **Neon** (Postgres serverless) — banco de dados
- **OpenRouter** — provedor de IA, com suporte a modelos gratuitos
- **Resend** — disparo gratuito de e-mails de lembrete
- **Vercel Cron** — agendador de tarefas diárias
- Login simples (usuário/senha fixos, cookie assinado)

---

## Passo a passo para rodar localmente

1. Instale as dependências:
   ```bash
   npm install
   ```
2. Copie `.env.example` para `.env.local` e preencha:
   - `DATABASE_URL`: crie uma conta grátis em https://neon.tech, crie um projeto, e copie a "connection string" (`postgres://usuario:senha@host/banco?sslmode=require`).
   - `AUTH_USER` / `AUTH_PASSWORD`: usuário e senha para entrar no app.
   - `AUTH_SECRET`: string aleatória longa (`openssl rand -hex 32`).
   - `OPENROUTER_API_KEY`: crie uma chave em https://openrouter.ai/keys.
   - `RESEND_API_KEY` *(opcional para lembretes)*: chave gratuita do https://resend.com.
   - `NOTIFY_EMAIL` *(opcional para lembretes)*: seu e-mail pessoal para receber o resumo diário.
3. Rode o schema do banco uma vez no SQL Editor do Neon ou via CLI:
   ```bash
   psql "$DATABASE_URL" -f sql/schema.sql
   ```
4. Inicie o servidor local:
   ```bash
   npm run dev
   ```
5. Acesse `http://localhost:3000` e faça login.

---

## Como configurar o envio de Lembretes Diários por E-mail (Vercel Cron + Resend)

### 1. Criar conta no Resend (Gratuito)
1. Acesse https://resend.com e crie uma conta gratuita (inclui 3.000 e-mails/mês ou 100 e-mails/dia sem custos).
2. No painel do Resend, vá em **API Keys** → clique em **Create API Key**.
3. Copie a chave gerada (inicia com `re_...`).

### 2. Onde o código está programado?
- **Rota da API (`src/app/api/cron/reminders/route.js`)**: Esta rota realiza a consulta no banco Neon buscando as atividades do dia atual (`America/Sao_Paulo`), gera um template HTML moderno e envia o e-mail via API do Resend.
- **Configuração do Vercel Cron (`vercel.json`)**: O arquivo na raiz do projeto indica para a Vercel que o endpoint `/api/cron/reminders` deve ser chamado automaticamente todos os dias às 11:00 UTC (correspondente às **08:00 BRT** no horário de Brasília).

```json
{
  "crons": [
    {
      "path": "/api/cron/reminders",
      "schedule": "0 11 * * *"
    }
  ]
}
```

### 3. Configurar as Variáveis de Ambiente na Vercel
Ao publicar o projeto na Vercel (em *Project Settings → Environment Variables*), adicione:
- `RESEND_API_KEY`: A chave criada no Resend (`re_...`).
- `NOTIFY_EMAIL`: Seu endereço de e-mail (ex: `seuemail@gmail.com`) que receberá a mensagem.
- `CRON_SECRET` *(opcional)*: Um token de segurança aleatório para garantir que apenas o Vercel Cron possa chamar o endpoint.

---

## Estrutura do projeto

```
vercel.json                      -> Agendador Vercel Cron para envio de e-mails
src/
  app/
    page.js                      -> tela principal (protegida por login)
    login/page.js                 -> tela de login
    layout.js                     -> layout raiz + fontes + viewport móvel
    globals.css                   -> Tailwind CSS
    api/
      auth/login/route.js          -> valida usuário/senha, cria cookie de sessão
      auth/logout/route.js         -> limpa o cookie de sessão
      activities/route.js          -> GET (lista por mês) e POST (cria com validação temporal)
      activities/[id]/route.js     -> PATCH (edita com validação) e DELETE (remove)
      chat/route.js                 -> conversa com a IA, ferramentas (criar, desfazer, editar, deletar)
      cron/reminders/route.js      -> rota do Vercel Cron que envia e-mails via Resend
  components/
    AgendaCalendar.js             -> componente principal (calendário + painel + chat + edição UI)
  lib/
    db.js                          -> conexão com o Neon Postgres
    auth.js                        -> geração/verificação do cookie de sessão
  middleware.js                    -> protege rotas exceto /login, /api/auth e /api/cron
sql/
  schema.sql                       -> schema da tabela activities
docs/
  PRD.md                           -> requisitos funcionais e contexto do produto
```

---

## Segurança

- A chave da OpenRouter e a chave do Resend **existem apenas no servidor** (variáveis de ambiente), nunca expostas no navegador.
- O endpoint de cron aceita autenticação via cabeçalho `Authorization: Bearer <CRON_SECRET>` para proteção de execuções externas.
