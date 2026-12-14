# C.L.A.R.A. — Collaborative Learning And Remote Assistance

<p align="center">
  <img src="frontend/assets/logo.png" width="50%" alt="Logo C.L.A.R.A.">
</p>

## 1. Apresentação do projeto

A C.L.A.R.A. é uma aplicação web de estudo colaborativo. Usuários autenticados podem criar salas, convidar participantes por código, utilizar uma lousa compartilhada e conversar por um chat em tempo real.

O projeto foi desenvolvido para  tentar aplicar conceitos de sistemas distribuídos em um produto funcional, observando comunicação entre processos, concorrência, persistência, tolerância a falhas de conexão e escalabilidade horizontal.

## 2. Finalidade

Este repositório contém o trabalho final da disciplina de **Sistemas Distribuídos**.

- Repositório oficial da disciplina: **https://github.com/adrianoifnmg/SistemasDistribuidos**
- Professor orientador: **Msc. Adriano Antunes Prates**

### Conceitos da disciplina utilizados

- arquitetura cliente-servidor;
- múltiplas instâncias de uma aplicação;
- proxy reverso e balanceamento de carga com NGINX;
- comunicação bidirecional com WebSockets;
- concorrência entre participantes e operações simultâneas;
- persistência compartilhada em PostgreSQL;
- propagação de eventos entre processos com PostgreSQL `LISTEN/NOTIFY`;
- isolamento de dados por sala;
- autenticação, autorização e controle de acesso;

## 3. Principais funcionalidades da aplicação

- Lousa colaborativa para salas de estudo.
- Ferramentas de desenho e elementos visuais, como flashcards.
- Sincronização das alterações em tempo real.
- Autenticação e gerenciamento de salas e participantes.
- Chat integrado para os participantes.
- Exportação da lousa em formato PNG.

## 4. Arquitetura

### Ambiente local

```text
Navegador → NGINX → API 1 ─┐
                    API 2 ─┼→ PostgreSQL
```

### Implantação AWS

```text
Cliente HTTPS/WSS
        ↓
EC2 — NGINX
   ├──→ EC2 — API 1 ──┐
   └──→ EC2 — API 2 ──┼──→ EC2 — PostgreSQL
```

O NGINX funciona como proxy reverso, balanceador e terminador TLS. As duas APIs compartilham o PostgreSQL. Como cada processo mantém seus próprios WebSockets, eventos são propagados entre as instâncias usando PostgreSQL `LISTEN/NOTIFY`.

Essa arquitetura atende ao escopo distribuído sem adicionar um broker externo. O PostgreSQL já é necessário para persistência e também permite demonstrar comunicação entre processos.

### Organização das pastas

```text
clara-board/
├── backend/
│   ├── app/                  # FastAPI, rotas, autenticação e serviços
│   ├── migrations/           # Migrations do banco com Alembic
│   ├── tests/                # Testes automatizados do backend
│   ├── Dockerfile            # Imagem da API
│   ├── pyproject.toml        # Dependências e configuração Python
│   └── alembic.ini           # Configuração das migrations
├── frontend/
│   ├── views/                # Telas HTML da aplicação
│   ├── css/                  # Estilos
│   ├── js/                   # Bootstrap e módulos JavaScript
│   └── assets/               # Logo, favicon e imagens
├── nginx/
│   └── nginx.conf            # Proxy, balanceamento e WebSockets locais
├── docs/                     # Arquitetura, decisões, casos de uso e guias
├── docker-compose.yml        # Ambiente local completo
├── docker-compose.aws-api.yml # Compose para cada API na AWS
├── script.sh                 # Validação das etapas e smoke test AWS
├── .env.example              # Modelo de variáveis de ambiente
└── README.md                 # Documentação principal
```

Os arquivos brutos do sistema estão concentrados em `backend/`, `frontend/` e `nginx/`. Docker, scripts e documentação dão suporte à execução, validação e implantação.

## 5. Tecnologias utilizadas

- **Python:** linguagem principal do backend.
- **FastAPI:** API HTTP e endpoints WebSocket.
- **SQLAlchemy:** mapeamento objeto-relacional e acesso ao PostgreSQL.
- **Alembic:** versionamento de migrations.
- **PostgreSQL:** persistência de usuários, salas, lousa e mensagens.
- **HTML, CSS e JavaScript vanilla:** frontend modular sem framework.
- **HTML5 Canvas:** renderização da lousa e exportação visual.
- **WebSockets:** comunicação bidirecional de presença, lousa e chat.
- **JWT e pwdlib:** autenticação e armazenamento seguro de senhas.
- **Docker e Docker Compose:** empacotamento e execução reproduzível.
- **NGINX:** proxy reverso, balanceamento e encaminhamento de WebSockets.
- **AWS EC2:** implantação das instâncias distribuídas.
- **Siege:** teste de disponibilidade e carga.

Lua foi considerada como plano inicial para concentrar a lógica das ferramentas da lousa, mas não faz parte da stack atual.

## 6. Instruções para execução e deploy local

### 6.1 Execução local

Requisitos: Docker, Docker Compose e Git.

```bash
git clone https://github.com/Elivanjr/clara-board.git
cd clara-board
cp .env.example .env
docker compose up -d --build
docker compose ps
curl http://localhost:8000/health
```

Acesse `http://localhost:8000/` e execute os testes:

```bash
docker compose exec -T api1 uv run --locked pytest -q
```


## 7. Documentação complementar

- [Casos de uso](docs/USE_CASES.md)
