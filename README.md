# DieGhost Nexus

Plataforma modular para criação e gerenciamento de campanhas de RPG, personagens, sistemas, dados personalizados, mapas, tokens, regras e automações.

## Estrutura

- `index.html`: página inicial, autenticação e ponto de entrada.
- `src/auth`: cadastro, login, Google, recuperação de senha e perfil.
- `src/dashboard`: navegação e carregamento modular das ferramentas.
- `src/campaigns` e `src/characters`: campanhas e fichas.
- `src/dice`: dados tradicionais, dados personalizados e histórico de rolagens.
- `src/maps` e `src/tokens`: criação de mapas, camadas, regiões, pontos e tokens.
- `src/rules`: motor de regras personalizadas.
- `src/automation`: motor e interface de automações.
- `src/conditions`, `src/effects`, `src/status`: sistemas reutilizáveis de estados e efeitos.
- `src/progression`: níveis, XP, ranks e recompensas.
- `src/systems` e `src/library`: sistemas e biblioteca pessoal.
- `src/community`: publicação e importação de conteúdo compartilhado.
- `src/data`: persistência por usuário e compartilhamento.
- `firestore.rules`: regras de segurança do Firestore.
- `firestore.indexes.json`: índices compostos.
- `firebase.json`: configuração do Hosting e Firestore.

## Desenvolvimento local

O projeto usa módulos ES e imports do SDK Firebase por CDN. Abra a pasta com um servidor HTTP local; não abra o HTML diretamente via `file://`.

Exemplo com Python:

```bash
python -m http.server 8000
```

Depois acesse `http://localhost:8000`.

A autenticação e as operações Firestore exigem uma configuração Firebase válida. Os campos `messagingSenderId` e `appId` ainda precisam ser preenchidos com os valores do aplicativo Firebase correto antes da ativação.

## Validação automatizada

O workflow em `.github/workflows/validate.yml` verifica a sintaxe dos arquivos JavaScript e a validade dos arquivos JSON de configuração a cada push e pull request na branch principal.

## Segurança e dados

Os dados privados criados pelos módulos genéricos ficam em caminhos isolados por UID em `users/{uid}`. Campanhas, personagens, progressões e sessões de combate mantêm suas coleções próprias com validação de propriedade nas regras do Firestore. Conteúdo da comunidade só pode ser lido publicamente quando sua visibilidade é `public`; o criador pode consultar suas próprias publicações privadas.

As regras precisam ser publicadas no projeto Firebase antes de usar os módulos conectados ao Firestore. Não habilite regras abertas em produção.

## Etapa final de ativação Firebase

A etapa Firebase deve ser concluída no projeto correto antes de considerar o deploy pronto:

1. Confirmar o projeto Firebase associado ao domínio.
2. Completar os campos de configuração do SDK em `src/firebase/config.js`.
3. Ativar Email/Senha e Google em Authentication.
4. Registrar os domínios de desenvolvimento e produção em Authorized domains.
5. Criar o banco Firestore na região escolhida.
6. Publicar `firestore.rules` e `firestore.indexes.json`.
7. Configurar Hosting e fazer o deploy.
8. Testar cadastro, login, recuperação, isolamento entre contas, CRUD, compartilhamento e importação com duas contas distintas.

Nunca substitua as regras de segurança por permissões públicas de leitura e escrita para contornar erros de permissão.
