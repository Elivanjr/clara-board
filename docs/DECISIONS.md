# Registro de decisões — C.L.A.R.A.

Registre aqui decisões arquiteturais duradouras. Não use este arquivo como diário de cada alteração.

| ID | Decisão | Estado |
|---|---|---|
| D-001 | Backend Python com FastAPI | Aprovada |
| D-002 | PostgreSQL com SQLAlchemy | Aprovada |
| D-003 | Frontend HTML/CSS/JavaScript vanilla | Aprovada |
| D-004 | Canvas HTML5 para lousa | Aprovada |
| D-005 | WebSockets com JSON para tempo real | Aprovada |
| D-006 | JWT para autenticação | Aprovada |
| D-007 | Docker Compose, NGINX e AWS EC2 | Aprovada |
| D-008 | Persistir lousa como conjunto de operações | Aprovada |
| D-009 | Máximo de 4 participantes por sala | Substituída por D-016 |
| D-010 | No MVP, usuário participa de uma sala por vez | Aprovada |
| D-011 | Administrador que sai encerra e apaga a sala | Aprovada |
| D-012 | Propagação de eventos WebSocket entre instâncias com PostgreSQL LISTEN/NOTIFY | Aprovada |
| D-013 | Undo/redo da lousa altera somente operações do próprio participante, em ordem LIFO | Aprovada pelo usuário em 2026-12-12 |
| D-014 | Topologia AWS com NGINX, duas APIs e PostgreSQL separado | Aprovada e validada em 2026-12-14 |
| D-015 | Lua fica como plano futuro, fora da stack atual | Proposta futura |
| D-016 | Capacidade da sala definida pelo criador, limitada a 10 participantes | Aprovada pelo usuário em 2026-12-16 |

### D-012 — Propagação de eventos entre instâncias
- **Estado:** aprovada
- **Contexto:** em uma implantação com NGINX distribuindo clientes entre múltiplas instâncias FastAPI, cada processo mantém suas conexões WebSocket em memória própria. PostgreSQL compartilhado e NGINX não propagam automaticamente eventos entre esses processos.
- **Decisão:** usar PostgreSQL `LISTEN/NOTIFY` como mecanismo de comunicação entre as instâncias. A instância que receber uma ação persiste o estado, publica um evento no PostgreSQL e cada instância conectada ao canal retransmite o evento aos seus WebSockets locais.
- **Alternativas:** manter somente o registro em memória, o que funciona apenas em uma instância; usar Redis Pub/Sub, que adicionaria outro serviço à arquitetura; usar RabbitMQ ou Kafka, considerados excessivos para o escopo atual.
- **Consequências:** mantém a infraestrutura atual e permite testar duas ou mais APIs com um PostgreSQL compartilhado. Exige um listener ativo em cada instância, definição de eventos idempotentes e tratamento de reconexão do listener. O PostgreSQL passa a ser também o barramento de eventos do MVP distribuído.
- **Escopo inicial:** chat, operações da lousa, presença, remoção de participantes e encerramento de salas.
- **Aprovado por:** usuário.
- **Data:** 2026-12-13

### D-014 — Topologia AWS da entrega
- **Estado:** aprovada e validada
- **Contexto:** a aplicação precisava demonstrar execução distribuída com mais de uma instância da API, banco compartilhado e acesso externo seguro.
- **Decisão:** usar quatro instâncias EC2: uma com NGINX, duas com a API FastAPI e uma com PostgreSQL. O NGINX termina TLS, distribui HTTP/HTTPS e encaminha WebSockets para as APIs.
- **Rede:** NGINX expõe 80/443; APIs aceitam 8000 somente do Security Group do NGINX; PostgreSQL aceita 5432 somente dos Security Groups das APIs; SSH fica restrito ao IP administrativo.
- **Consequências:** permite validar balanceamento, comunicação entre instâncias e colaboração remota. Exige configuração de DNS, certificado TLS, Security Groups e manutenção das quatro instâncias.
- **Validação:** `/health` confirmou aplicação e banco; usuários em Minas Gerais e no Rio de Janeiro utilizaram lousa, chat, login e colaboração pelo domínio.
- **Aprovado por:** usuário.
- **Data:** 2026-12-14

### D-015 — Lua como evolução futura das ferramentas
- **Estado:** proposta futura; não implementada
- **Contexto:** o projeto original considerou concentrar a lógica das ferramentas da lousa em Lua.
- **Decisão:** manter a implementação atual em JavaScript no frontend e registrar Lua apenas como possibilidade futura. Nenhuma dependência ou serviço Lua deve ser adicionado sem nova decisão arquitetural.
- **Consequências:** preserva a stack validada e evita introduzir uma camada de execução adicional antes de definir integração, segurança, testes e comunicação com o Canvas.
- **Aprovado por:** usuário.
- **Data:** 2026-12-14

### D-016 — Capacidade da sala definida pelo criador
- **Estado:** aprovada
- **Contexto:** o limite fixo de quatro participantes não permitia ao criador da sala ajustar a lotação conforme o grupo de estudo.
- **Decisão:** o criador define, na criação da sala, um limite de participantes entre 1 e 10, incluindo o administrador. O backend valida esse intervalo e aplica o limite persistido da sala a novas solicitações e aprovações.
- **Alternativas:** manter o limite fixo de quatro participantes; adotar limite único de dez sem escolha do criador.
- **Consequências:** exige persistir a capacidade em `salas.max_participantes` (migration 0005), expor o campo nos contratos de sala e exigir a escolha no formulário de criação. Substitui D-009.
- **Aprovado por:** usuário.
- **Data:** 2026-12-16

## Modelo para novas decisões

### D-XXX — Título
- **Estado:** proposta / aprovada / rejeitada / substituída
- **Contexto:** qual problema exige a decisão?
- **Decisão:** o que foi escolhido?
- **Alternativas:** quais opções relevantes foram consideradas?
- **Consequências:** benefícios, custos e limitações.
- **Aprovado por:** usuário.
- **Data:** AAAA-MM-DD
