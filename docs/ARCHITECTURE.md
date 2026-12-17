# Arquitetura aprovada — C.L.A.R.A. (baseline)

## Responsabilidade pelas decisões
O usuário dita e aprova a arquitetura. O agente pode analisar alternativas, apontar riscos e recomendar mudanças, mas não altera decisões estruturais unilateralmente.

## Stack escolhida
- Backend: Python + FastAPI
- Persistência: PostgreSQL + SQLAlchemy
- Autenticação: JWT
- Frontend: HTML, CSS e JavaScript vanilla
- Lousa: HTML5 Canvas
- Tempo real: WebSockets com mensagens JSON
- Execução: Docker + Docker Compose
- Proxy/balanceamento: NGINX
- Implantação: AWS EC2

Não adicionar tecnologias sem justificativa e aprovação. Redis, RabbitMQ, Kafka, Kubernetes, frameworks frontend e Lua não fazem parte da baseline atual.

## Arquitetura lógica inicial
Navegador → NGINX → aplicação FastAPI → PostgreSQL.

Na implantação distribuída poderão existir múltiplas instâncias FastAPI atrás do NGINX. Todas compartilham PostgreSQL.

**Ponto ainda não resolvido:** PostgreSQL compartilhado não transmite automaticamente eventos WebSocket entre instâncias. NGINX também não faz broadcast entre processos. Antes de declarar a arquitetura distribuída concluída, implementar e testar uma estratégia explícita de propagação entre instâncias. PostgreSQL LISTEN/NOTIFY é uma alternativa a avaliar sem adicionar outro serviço; Redis Pub/Sub só deve ser considerado mediante justificativa e aprovação.

## Princípios
- Começar simples e evoluir por necessidade demonstrada.
- Separar domínio, persistência, API e interface sem criar camadas cerimoniais.
- Validar autenticação, autorização, participação e isolamento no servidor.
- Persistir operações da lousa e reconstruir seu estado.
- Persistir mensagens enquanto a sala existir.
- Isolar eventos por sala e validar a identidade/permissão de cada conexão.
- Não assumir consistência/ordenação de operações concorrentes sem definir e testar o comportamento.

## Modelo conceitual aprovado (resumo)
- Usuario: nome, email, senha.
- Sala: nome.
- Participacao: papel (administrador ou participante).
- Mensagem: conteudo, dataHora.
- Lousa: conteudo (conceito abstrato; armazenamento como conjunto de operações).

Associações:
- Usuario 1 — 0..1 Participacao.
- Sala 1 — 1..4 Participacao.
- Usuario 1 — 0..* Mensagem.
- Sala 1 — 0..* Mensagem.
- Sala 1 *— 1 Lousa.

## Regras de negócio relevantes
- Um usuário pode criar no máximo uma sala por vez.
- No MVP, cada usuário participa de no máximo uma sala por vez.
- Capacidade definida pelo criador da sala, entre um e dez participantes, incluindo o administrador.
- Entrada por código e solicitação; administrador aprova ou recusa.
- Administrador pode remover participantes.
- Qualquer participante pode desenhar, exportar PNG e enviar mensagens.
- Se o administrador sair, a sala é encerrada e apagada; não há transferência de administração.
- Lousa e histórico do chat permanecem enquanto a sala existir.
- Alterações da lousa são compartilhadas em tempo real dentro da mesma sala.
- Chat: até 255 caracteres; mensagens não são editáveis nem apagáveis.
- Exportação PNG inclui a área completa, textos e flashcards, sem identificação da sala.

Consulte os casos de uso expandidos aprovados pelo usuário para os fluxos completos. Não reabra decisões já aprovadas sem evidência de conflito ou inviabilidade.
