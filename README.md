# DieGhost Nexus

Plataforma modular de mesa virtual e criação de RPG, construída com JavaScript ES Modules e Firebase.

## Sistemas adicionais em desenvolvimento

- Dashboard reorganizado por áreas, com busca, favoritos e histórico local de módulos.
- Espaços de trabalho com pesquisa, duplicação e importação/exportação JSON validada.
- Motor de permissões de campanha com proprietário, mestre, co-mestre, jogador e espectador, além de permissões granulares e visibilidade de conteúdo.
- Construtor de fichas dinâmicas com campos tipados, recursos, seleções, validação e atributos derivados; espaço separado para aplicar modelos e salvar os dados nos personagens.
- Mesa virtual restaura o último mapa selecionado no navegador.
- Tabuleiro interativo com tokens arrastáveis, ajuste ao grid, bloqueio de movimento e persistência local por usuário.
- Construtor e executor de tabelas aleatórias ponderadas, com sorteios com/sem reposição, histórico de resultados e exportação JSON.
- Inventários com pilhas, peso, capacidade, moedas e transferências; fabricação com receitas, materiais, estação e requisito de perícia.
- Motor de calendário de mundo com meses e semanas personalizados, anos bissextos, estações, relógio próprio e avanço de tempo. O módulo também permite salvar e ajustar o relógio da campanha.
- Motores de facções, relações sociais, viagens e ambientes com testes automatizados.

O motor de permissões é uma camada de aplicação e ainda precisa ser espelhado nas regras do Firestore antes de campanhas compartilhadas serem ativadas em produção.

## Dados de personagens

- O motor `src/characters/character-engine.js` centraliza normalização e validação de personagens, limites de campos, associação a campanhas disponíveis e proteção dos dados personalizados da ficha.
- A criação e atualização preservam o proprietário e a data original de criação; os testes cobrem dados inválidos, associação de campanha e propriedades perigosas.
- O motor é independente da interface e já está integrado ao formulário de personagens; também serve de base para futuros adaptadores de sincronização.

## Estrutura atual
- Autenticação Firebase
- Campanhas, personagens e novas áreas navegáveis para sessões, diário, calendário, tabelas aleatórias e encontros; planejamento e ciclo de vida de sessões, agenda, presença, anotações privadas, diário de campanha, capítulos, lore, pistas, segredos e pesquisa de conteúdo, receitas de fabricação, consumo de materiais, custos em moedas, requisitos de nível e perícias, missões com pré-requisitos, objetivos obrigatórios e opcionais, progresso e recompensas, calendários fictícios configuráveis, relógio do mundo, estações, dias e passagem de tempo, tabelas aleatórias ponderadas para encontros, loot, eventos, rumores e sorteios com ou sem reposição, preparação de encontros, equipes, iniciativa, rodadas, turnos e condições de vitória, facções, reputação, diplomacia, influência e membros de organizações, viagens, rotas, consumo de suprimentos, tempo estimado e progresso de jornadas, relações direcionais entre personagens, confiança, afeição, medo, respeito e reputação social, ambientes, clima, terreno, visibilidade, iluminação e perigos ambientais, convites, cargos e permissões granulares (motor de política local pronto para integração com regras do Firestore)
- Motor universal de dados e presets personalizados
- Combate, progressão, efeitos, condições e status
- Motor declarativo de regras
- Mapas e tokens
- Ferramentas de criação: sistemas, fichas, atributos, perícias, poderes, inventário, equipamentos, itens, missões, NPCs, criaturas, bestiário, exploração, eventos, mundo, linha do tempo, economia, fabricação, lojas, moedas, modelos, biblioteca, cenas, camadas, névoa de guerra, mensagens e notificações.

## Personagens e fichas personalizadas
- Cadastro de personagens com validação de dados, vínculo opcional com campanhas e preservação dos dados personalizados da ficha ao editar o perfil.
- Busca por nome, conceito, raça, classe, descrição e campanha, sem diferenciar acentos.
- Filtro de personagens por campanha.
- Modelos de ficha com campos tipados, recursos, opções e atributos derivados calculados sem execução de código arbitrário.

## Inventário e fabricação
- Inventários associados a personagens, com pilhas, itens empilháveis ou únicos, peso, capacidade e moedas.
- Transferência e remoção de itens com validação de quantidade e capacidade.
- Receitas configuráveis com ingredientes, estação e nível mínimo de perícia.
- Fabricação atômica: todos os ingredientes são conferidos e agregados antes do consumo, inclusive quando o mesmo material aparece em várias linhas da receita.

## Mesa virtual e camadas
- O tabuleiro inclui um gerenciador visual de camadas: criar, renomear, trocar tipo, ajustar opacidade, alternar visibilidade, excluir e reordenar camadas. As alterações são salvas no mapa.\n- O tabuleiro permite alternar a visibilidade das camadas salvas no mapa.
- Fog of War integrado ao tabuleiro: o mestre pode ativar/desativar a névoa, pintar áreas arrastando o ponteiro, revelar ou ocultar células, aplicar pincel circular por raio, revelar todo o mapa ou ocultá-lo novamente. O estado fica salvo nos metadados do mapa no navegador.
- As camadas de plano de fundo, terreno/grid e tokens controlam os respectivos elementos visuais do tabuleiro.
- As alterações de visibilidade são persistidas no mapa local e restauradas ao reabrir a mesa.

- Tokens também podem ser movidos pelo teclado (setas), respeitando bloqueio, grid e limites do mapa.

## Fog of War\n- Motor independente em `src/virtual-table/fog-of-war.js` para visibilidade por células, com revelação manual, por raio, ocultação de áreas e revelação total.\n- Grade dimensionada pelo tamanho do mapa, validação de coordenadas, limites de células e estatísticas de exploração.\n- Estado puro e imutável, preparado para persistência local ou sincronização posterior; a interface de revelação e ocultação está integrada ao tabuleiro virtual.\n\n## Tecnologias
- HTML, CSS e JavaScript nativo (ES Modules)
- Firebase Authentication
- Cloud Firestore
- GitHub Pages

## Segurança do Firestore
O arquivo `firestore.rules` fornece uma base de regras para coleções pessoais que armazenam `ownerId`. Revise as regras atuais no Firebase Console antes de publicar: este arquivo não é aplicado automaticamente e uma regra genérica não substitui regras específicas para campanhas compartilhadas, convites ou permissões de grupo.

## Persistência atual
- Mapas e tokens são salvos localmente por conta no navegador, com validação e limite de armazenamento.
- Essa persistência é provisória: a sincronização entre dispositivos e jogadores será feita pelo Cloud Firestore após concluir a configuração do projeto Firebase.

## Verificações
- `npm run check:js` valida a sintaxe de todos os arquivos JavaScript.
- `npm test` executa os testes automatizados de mapas, tokens, armazenamento local, automações, efeitos, condições, status, permissões de campanha, motor universal de regras, sessões, diário e fabricação.
- `npm run check` executa as duas verificações.

## Desenvolvimento
A branch `development/dieghost-nexus-expansion` contém o trabalho de expansão. A branch `main` permanece preservada até revisão e testes.


### Ferramentas avançadas do mapa
- Áreas de terreno desenhadas livremente como polígonos.
- Anotações e objetos independentes, editáveis e reposicionáveis.
- Elementos vinculados a camadas, respeitando visibilidade, opacidade e ordem.


### Fog of War avançado
- Visibilidade compartilhada ou individual por jogador no motor de Fog of War.
- Exploração individual persistida por identificador de jogador, sem misturar áreas descobertas por pessoas diferentes.
- Visualização completa para proprietário, mestre e co-mestre.
- Comandos de mestre com validação de papel para revelar, ocultar, limpar ou alterar o modo de visibilidade.
- Limites agregados para evitar crescimento excessivo dos dados de exploração.
- A integração com membros e as regras de segurança do Firestore continua pendente; a validação atual no motor não substitui autorização no servidor.


## Associação e autorização de campanhas
- `src/campaigns/membership.js` define o contrato de associação por campanha e usuário, com cargos, status ativo/suspenso e permissões personalizadas validadas.
- A camada de política verifica acesso à campanha, gestão de membros, atribuição segura de cargos, visibilidade de conteúdo, edição e acesso a segredos.
- A associação é validada contra os identificadores esperados de campanha e usuário; o modelo exige exatamente um proprietário ativo e impede duplicidade de membros.
- Os testes unitários cobrem os cinco cargos, suspensão, escalonamento de privilégios, conteúdo privado e invariantes do proprietário.
- Esta é uma camada pura de autorização para orientar a integração. A aplicação ainda não deve tratar campanhas compartilhadas como seguras até que repositórios, consultas e regras do Firestore imponham a mesma política no servidor.


### Gestão do ciclo de vida dos membros
- Operações puras para adicionar membros, suspender, reativar, remover e alterar cargos.
- Mestres podem administrar jogadores e espectadores, mas não podem conceder cargos elevados, alterar outros mestres ou conceder permissões personalizadas.
- Apenas o proprietário pode administrar cargos de mestre/co-mestre; o proprietário não pode ser suspenso, removido ou rebaixado por essas operações.
- Cargos e status desconhecidos, além de identificadores acima do limite, são rejeitados em vez de convertidos silenciosamente para valores padrão.
- As operações estão cobertas por testes de escalonamento de privilégios. Ainda falta conectar o fluxo a convites, documentos de membros e regras correspondentes do Firestore.


### Convites seguros de campanha
- `src/campaigns/invitations.js` gera tokens de convite com criptografia segura do navegador e armazena somente o hash SHA-256 no registro.
- Convites têm cargo limitado (sem transferência de propriedade), validade máxima de 90 dias, limite de utilizações e estados ativo, revogado ou esgotado.
- A validação verifica token, validade e limite de usos; o criador é o único autorizado pelo motor a revogar o convite.
- O consumo é uma operação pura para testes. Na integração Firestore, validar o token, criar a associação e incrementar usos deverá ocorrer em uma única transação para impedir uso simultâneo acima do limite.
