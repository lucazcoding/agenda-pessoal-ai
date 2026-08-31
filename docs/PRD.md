# PRD — Agenda pessoal com IA

Este documento descreve o produto para qualquer pessoa ou modelo de IA que precise dar
continuidade ao desenvolvimento sem ter acompanhado as decisões anteriores.

## 1. Objetivo

Ferramenta pessoal de organização para um único usuário (o dono do projeto), usada para
planejar e acompanhar atividades recorrentes ligadas à criação de conteúdo (vídeos para
YouTube) e tarefas pessoais do dia a dia. O objetivo de longo prazo é que um assistente de
IA, integrado à agenda, consiga responder perguntas sobre o planejamento e criar novas
atividades sozinho, e que o sistema avise o usuário por e-mail sobre atividades marcadas.

Não é um produto multiusuário nem está sendo construído para venda ou distribuição — é uma
ferramenta de uso pessoal, com restrição de orçamento (o usuário prioriza serviços com
camada gratuita: Neon, Vercel, modelos `:free` do OpenRouter).

## 2. Usuário

Um único usuário, autenticado por usuário/senha fixos. Não há papéis, permissões ou
multi-tenancy. Qualquer decisão de arquitetura deve considerar esse contexto — não vale a
pena investir em auth multiusuário, isolamento de dados por conta, etc., a menos que o
usuário peça explicitamente essa mudança de escopo.

## 3. Requisitos funcionais

### 3.1 Calendário
- Visualização mensal, com navegação entre meses (anterior/próximo) e atalho para "hoje".
- Cabeçalho de dias da semana em português (D S T Q Q S S, começando no domingo).
- Cada dia mostra até 2 atividades (título truncado + indicador de cor por tipo) e um
  contador de "+N mais" quando há mais atividades do que cabem.
- O dia atual tem destaque visual (borda). O dia selecionado tem fundo destacado.

### 3.2 Atividades
Uma atividade tem: título (obrigatório), tipo (obrigatório), data (obrigatória), horário
(opcional, texto livre tipo "14:00"), notas (opcional, ainda não exposto na interface).

Tipos fixos, cada um com uma cor associada:
- `video` — Vídeo — roxo/índigo
- `tarefa` — Tarefa — ocre
- `anotacao` — Anotação — verde-sálvia
- `lembrete` — Lembrete — rosa-terroso

- **Criar**: pelo painel lateral, ao selecionar um dia ("+ Nova atividade" abre um formulário
  inline com título, seletor de tipo e horário opcional).
- **Remover**: pelo painel lateral, com um ícone de "x" em cada item da lista do dia.
- **Editar** um item existente e **marcar como concluído** (`done`) fazem parte do schema do
  banco mas ainda não têm interface — é um requisito futuro, não uma lacuna acidental.

### 3.3 Painel lateral
Ao clicar em um dia do calendário, o painel lateral mostra: data por extenso, contagem de
atividades, lista de atividades daquele dia (ordenadas por horário) e o formulário de criação.

O painel tem a mesma altura do card do calendário. A metade de baixo do painel é ocupada
pelo assistente de IA (ver seção 3.4) — os dois vivem na mesma coluna, um embaixo do outro,
não em cards separados.

### 3.4 Assistente de IA
Chat simples (histórico de mensagens + input) embutido na parte de baixo do painel lateral,
com rolagem interna própria (o input de digitação fica sempre visível, fixo embaixo).

O usuário pode configurar, via um ícone de engrenagem no cabeçalho do calendário: o nome do
modelo usado (texto livre, ex: `meta-llama/llama-3.2-3b-instruct:free`) e quais ferramentas
(tools) a IA pode usar.

A chave de API do provedor de IA **nunca** fica no navegador. Ela é uma variável de
ambiente do servidor (`OPENROUTER_API_KEY`). O front chama a rota própria `/api/chat`, que
é quem efetivamente conversa com a OpenRouter.

A IA tem acesso a duas ferramentas determinísticas (function calling, não texto livre):
- `buscar_atividades(data?, tipo?)`: consulta atividades reais no banco, por data e/ou tipo.
- `criar_atividade(data, titulo, tipo, horario?)`: cria uma atividade real no banco. Isso
  existe para evitar que a IA alucine informações sobre a agenda do usuário — qualquer
  resposta sobre "o que eu tenho essa semana" deve vir de uma consulta real, não de
  suposição do modelo.

O motivo de usar OpenRouter como provedor padrão: dá acesso a modelos com camada gratuita
(sufixo `:free`), importante porque o usuário não quer pagar por uso de IA neste estágio. A
arquitetura da rota `/api/chat` não é acoplada à OpenRouter especificamente — trocar de
provedor é só trocar a URL/headers da chamada em `src/app/api/chat/route.js`.

### 3.5 Autenticação
- Login único (usuário/senha em variáveis de ambiente), sem cadastro, sem recuperação de
  senha, sem múltiplas contas.
- Sessão via cookie HTTP-only assinado (HMAC-SHA256, chave em `AUTH_SECRET`), válido por 30
  dias.
- Todas as rotas (páginas e API) exigem sessão válida, exceto `/login` e `/api/auth/*`.

## 4. Requisitos não funcionais

- **Custo**: o usuário quer rodar isso essencialmente de graça. Toda decisão de
  infraestrutura deve priorizar camadas gratuitas (Vercel Hobby, Neon free tier, modelos
  `:free` da OpenRouter) antes de sugerir qualquer serviço pago.
- **Simplicidade de operação**: o usuário não é necessariamente um desenvolvedor
  experiente em DevOps. Preferir soluções com o mínimo de peças móveis (sem Docker em
  produção, sem filas, sem serviços adicionais) a menos que estritamente necessário.
- **Visual**: já definido e aprovado (ver seção 5). Não deve ser redesenhado sem pedido
  explícito do usuário.

## 5. Identidade visual (já definida — não alterar sem pedido explícito)

- Cores base: fundo `#EFF1EC`, superfície `#FFFFFF`, texto principal `#1F2A24`, texto
  secundário `#5B6B62`, bordas `#DDE1D8`.
- Cores por tipo de atividade: Vídeo `#4B4376`, Tarefa `#C97B2E`, Anotação `#6F8F6A`,
  Lembrete `#A94D5D`.
- Tipografia: "Petrona" (serifada) para o nome do mês/títulos de destaque, "IBM Plex Mono"
  para os números dos dias no calendário, "Inter" para o restante da interface.
- Estilo geral: minimalista, sem sombras ou gradientes, bordas finas de 1px, cantos
  levemente arredondados, densidade de informação baixa (poucos elementos por tela).

## 6. Fora de escopo (por enquanto)

Estes itens foram mencionados como visão de futuro pelo usuário, mas não fazem parte da
entrega atual — não implementar sem confirmação:

- Lembretes automáticos por e-mail (a ideia é um cron job na Vercel + Resend/SendGrid,
  verificando atividades do dia e avisando o usuário).
- Autenticação multiusuário / convite de outras pessoas.
- Edição de atividades existentes (hoje só existe criar e remover).
- Anotações de texto livre desacopladas de uma atividade com tipo.
- Histórico de conversas do assistente persistido entre sessões (hoje o chat reseta ao
  recarregar a página).
- Suporte a múltiplos provedores de IA simultâneos com seleção na interface (hoje é um
  provedor por vez, trocado via variável de ambiente).

## 7. Modelo de dados atual

Tabela única `activities` (ver `sql/schema.sql`):

| Coluna       | Tipo        | Observação                                     |
|--------------|-------------|-------------------------------------------------|
| `id`         | text (PK)   | UUID gerado em JavaScript (`crypto.randomUUID()`) |
| `date`       | date        | data da atividade                               |
| `title`      | text        | título livre                                    |
| `type`       | text        | um de: `video`, `tarefa`, `anotacao`, `lembrete` (CHECK) |
| `time`       | text        | horário livre, opcional (ex: "14:00")           |
| `notes`      | text        | notas livres, opcional — sem interface ainda    |
| `done`       | boolean     | concluído ou não — sem interface ainda          |
| `created_at` | timestamptz | preenchido automaticamente                      |

## 8. Contratos de API

- `GET /api/activities?month=AAAA-MM` → lista de atividades do mês.
- `POST /api/activities {date, title, type, time?, notes?}` → cria e retorna a atividade.
- `PATCH /api/activities/:id {title?, type?, time?, notes?, done?}` → atualiza campos
  informados.
- `DELETE /api/activities/:id` → remove.
- `POST /api/chat {messages: [...], model?, tools?: string[]}` → roda o loop de
  tool-calling contra o provedor de IA e retorna `{content}` com a resposta final já
  resolvida (o cliente não precisa lidar com `tool_calls` diretamente).
- `POST /api/auth/login {user, password}` → seta cookie de sessão.
- `POST /api/auth/logout` → limpa cookie de sessão.

## 9. Estado atual da implementação

Esta versão já está implementada como projeto Next.js completo (não é mais protótipo em
memória). Ver `README.md` para rodar local e fazer deploy na Vercel.
