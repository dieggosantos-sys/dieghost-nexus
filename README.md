# DieGhost Nexus

Plataforma modular de mesa virtual e criação de RPG, construída com JavaScript ES Modules e Firebase.

## Estado do plano gratuito Spark

A aplicação está configurada para Firebase Authentication, Firestore e Firebase Hosting sem ativar serviços que exigem faturamento. Arquivos pessoais ficam no IndexedDB local do navegador. Recursos que dependem de Cloud Functions — como convites seguros, alterações de cargos, resgate de recompensas e transações de economia — são informados como indisponíveis, sem simular operações concluídas.


## Visão geral do projeto

- Dashboard reorganizado por áreas, com busca, favoritos e histórico local de módulos.
- Espaços de trabalho com pesquisa, duplicação e importação/exportação JSON validada.
- Motor de permissões de campanha com proprietário, mestre, co-mestre, jogador e espectador, além de permissões granulares e visibilidade de conteúdo.
- Construtor de fichas dinâmicas com campos tipados, recursos, seleções, validação e atributos derivados; espaço separado para aplicar modelos e salvar os dados nos personagens.
- Mesa virtual restaura o último mapa selecionado e sincroniza mapas e tokens pessoais e de campanhas ativas.
- Mapas e tokens compartilhados respeitam a visibilidade e os cargos de cada membro.
- Tabuleiro interativo com tokens arrastáveis, ajuste ao grid, bloqueio de movimento e atualização em tempo real quando o Firebase está configurado.
- Construtor e executor de tabelas aleatórias ponderadas, com sorteios com/sem reposição, histórico de resultados e exportação JSON.
- Inventários com pilhas, peso, capacidade, moedas e transferências; fabricação com receitas, materiais, estação e requisito de perícia.
- Motor de calendário de mundo com meses e semanas personalizados, anos bissextos, estações, relógio próprio e avanço de tempo. O módulo também permite salvar e ajustar o relógio da campanha.
- Motores de facções, relações sociais, viagens e ambientes com testes automatizados.

O motor de permissões está integrado ao repositório de campanhas, à interface de membros e às regras explícitas do Firestore. O aceite de convites é processado por uma Cloud Function autenticada e transação atômica. As regras são testadas no emulador, mas ainda precisam ser implantadas no projeto Firebase antes de habilitar o uso em produção.

## Dados de personagens

- O motor `src/characters/character-engine.js` centraliza normalização e validação de personagens, limites de campos, associação a campanhas disponíveis e proteção dos dados personalizados da ficha.
- A criação e atualização preservam o proprietário e a data original de criação; os testes cobrem dados inválidos, associação de campanha e propriedades perigosas.
- O motor é independente da interface e já está integrado ao formulário de personagens; também serve de base para futuros adaptadores de sincronização.

## Estrutura atual
- Autenticação Firebase
- Campanhas, personagens e novas áreas navegáveis para sessões, diário, calendário, tabelas aleatórias e encontros; planejamento e ciclo de vida de sessões, agenda, presença, anotações privadas, diário de campanha, capítulos, lore, pistas, segredos e pesquisa de conteúdo, receitas de fabricação, consumo de materiais, custos em moedas, requisitos de nível e perícias, missões com pré-requisitos, objetivos obrigatórios e opcionais, progresso e recompensas, calendários fictícios configuráveis, relógio do mundo, estações, dias e passagem de tempo, tabelas aleatórias ponderadas para encontros, loot, eventos, rumores e sorteios com ou sem reposição, preparação de encontros, equipes, iniciativa, rodadas, turnos e condições de vitória, facções, reputação, diplomacia, influência e membros de organizações, viagens, rotas, consumo de suprimentos, tempo estimado e progresso de jornadas, relações direcionais entre personagens, confiança, afeição, medo, respeito e reputação social, ambientes, clima, terreno, visibilidade, iluminação e perigos ambientais, convites, cargos e permissões granulares (associação e permissões aplicadas e validadas pelas regras do Firestore no servidor)
- Motor universal de dados e presets personalizados
- Combate com criação de encontros, seleção de campanha, cadastro de aliados/inimigos/neutros, iniciativa, começo e avanço de turnos, ações de ataque/cura, gasto de energia, condições temporárias e registro de eventos; cada mutação é salva no documento da sessão.
- Progressão de personagem com XP acumulado, curva de nível configurável, ranks, recursos, atributos, marcos e histórico.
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
- A tela de Mapas permite alternar entre mapas pessoais e mapas de campanhas ativas; a visibilidade e a edição são limitadas pelo cargo e pelo criador do mapa.
- A tela de Tokens pode listar e criar tokens pessoais ou dentro de uma campanha, com controle de edição por cargo e criador.
- A sincronização usa snapshots do Firestore e mantém cópia local para recuperação durante períodos sem conexão.
- O tabuleiro integra mapas e tokens compartilhados em tempo real, com camadas, objetos e Fog of War sincronizados pela coleção de mapas da campanha. O servidor aplica autorização por cargo para alterações de mapas e metadados de visibilidade.
- O tabuleiro inclui um gerenciador visual de camadas: criar, renomear, trocar tipo, ajustar opacidade, alternar visibilidade, excluir e reordenar camadas. As alterações são salvas no mapa.
- O tabuleiro permite alternar a visibilidade das camadas salvas no mapa.
- Fog of War integrado ao tabuleiro: owner, mestre e co-mestre podem ativar/desativar a névoa, pintar células, usar pincel circular, revelar o mapa inteiro ou ocultá-lo novamente. O estado compartilhado e o estado individual por jogador ficam nos metadados sincronizados do mapa.
- As camadas de plano de fundo, terreno/grid e tokens controlam os respectivos elementos visuais do tabuleiro.
- As alterações de visibilidade são persistidas no mapa local e restauradas ao reabrir a mesa.

- Tokens também podem ser movidos pelo teclado (setas), respeitando bloqueio, grid e limites do mapa.

## Fog of War
- Motor independente em `src/virtual-table/fog-of-war.js` para visibilidade por células, com revelação manual, por raio, ocultação de áreas e revelação total.
- Grade dimensionada pelo tamanho do mapa, validação de coordenadas, limites de células e estatísticas de exploração.
- Estado puro e imutável, integrado à interface e à sincronização dos metadados de mapas pessoais e de campanhas.

## Automações e gatilhos
- Editor acessível pelo dashboard para criar, editar, pausar, ativar, simular e excluir automações.
- Gatilhos declarativos, condições com operadores validados, combinação de condições, prioridade, tempo de espera e sequências de ações.
- Regras salvas em documentos privados vinculados ao usuário autenticado.
- Simulação executada sobre uma cópia local do contexto; testar uma regra não grava alterações em personagens, campanhas ou inventários.
- Runtime iniciado automaticamente pelo dashboard e sincronizado com as automações privadas do usuário autenticado.
- Gatilhos conectados ao jogo: início/fim de combate, início/fim de turno, dano, cura, aplicação/remoção de condições, XP, subida de nível, criação de personagem, aquisição/fabricação de itens, uso de consumíveis e conclusão de missões.
- A tela de inventário permite marcar itens como consumíveis; somente esses itens exibem a ação "Usar", que consome uma unidade e emite o gatilho correspondente.
- A conclusão de missão emite um único evento de automação na transição para concluída. O quadro de missões permite selecionar o perfil de progressão associado ao personagem para aplicar e salvar XP, níveis, atributos, recursos e condições.
- Eventos de inventário e fabricação também podem alterar o perfil de progressão do personagem associado; inventário e perfil são persistidos separadamente e erros de uma das gravações são informados na interface.
- Ações de XP respeitam a curva configurada, atualizam XP acumulado, níveis e rank. Ações que exigem personagem não executam quando o evento não possui um contexto de personagem válido.
- A simulação usa uma cópia local do contexto; cooldowns e contadores das execuções reais são salvos na automação.

## Tecnologias
- HTML, CSS e JavaScript nativo (ES Modules)
- Firebase Authentication
- Cloud Firestore
- GitHub Pages

## Segurança do Firestore
`firestore.rules` define acesso a campanhas, membros, convites e documentos pessoais ou vinculados a campanhas. As regras impedem leitura por membros suspensos, escalonamento de cargo, criação de um segundo proprietário e acesso a convites por jogadores comuns. O aceite de convite ocorre pela Cloud Function `acceptCampaignInvitation`, usando Admin SDK e transação. As regras não são implantadas automaticamente; configure e publique o projeto Firebase somente depois de validar o ambiente e os identificadores do projeto.

## Chat e comunicação
- Chat de campanha em tempo real com histórico limitado para carregamento eficiente.
- Mensagens privadas em conversas individuais, com acesso restrito aos dois participantes e controles de leitura.
- Rolagens compartilhadas por comandos como `/roll 2d6+3`, processadas com gerador criptograficamente seguro e limites de dados.
- Regras do Firestore validam associação ativa, cargo, remetente e participantes antes de permitir leitura ou envio.
- O módulo usa o diretório seguro de participantes de cada campanha.

## Persistência e sincronização
- Mapas e tokens são salvos localmente por conta como camada de recuperação.
- O módulo `src/core/firestore-collection-sync.js` sincroniza mapas e tokens pessoais e de campanhas, acompanha alterações em tempo real e reconcilia mudanças locais.
- A sincronização compartilhada consulta documentos por visibilidade, respeita o cargo e diferencia registros editáveis dos registros apenas visíveis.
- As telas Mapas, Tokens e Tabuleiro usam o adaptador de sincronização; até a configuração do Firebase, os dados locais continuam disponíveis.
- A exclusão de conteúdo compartilhado e a troca de permissões são verificadas pelas regras Firestore, não apenas pela interface.

## Mapas compartilhados e sincronização
- Mapas de campanha publicados em coleções próprias, separados do cache local.
- Sincronização em tempo real de mapas e tokens por campanha.
- Validação de camadas, regiões, pontos, objetos, anotações, dimensões e limites de payload antes da publicação.
- Tokens vinculados ao mapa e à campanha; jogadores podem mover apenas os próprios tokens, enquanto mestres podem administrar todos.
- Visibilidade por campanha ou exclusiva da equipe de mestres.
- Cache local por usuário e campanha para consulta dos dados já sincronizados.
- Exportação e download de mapas e tokens em JSON para migração e edição offline.

## Ambientes sonoros
- Mixer de atmosferas de RPG geradas localmente com Web Audio API.
- Presets de chuva, floresta, vento, fogueira, oceano, espaço, masmorra e taverna.
- Controles independentes de volume, variação e silêncio.
- Sons sintéticos sem arquivos externos, com limpeza de osciladores e timers ao sair da tela.

## Aplicativo PWA
- Manifest instalável, ícone vetorial e escopo relativo para GitHub Pages.
- Service worker armazena o shell e módulos estáticos visitados.
- O cache público exclui chamadas de autenticação, Firestore, Storage e Cloud Functions.

## Catálogo comunitário
- Publicação de modelos reutilizáveis para regras, fichas, mapas, dados, tabelas aleatórias, NPCs, criaturas, itens e campanhas.
- Busca por título, descrição, autor e tags, com filtro por categoria.
- Importação de JSON com validação, sanitização de chaves e limite de 1 MB antes da publicação.
- Avaliações por usuário único, registradas por Cloud Function com agregados calculados em transação.
- Contagem de downloads atualizada no servidor e denúncias privadas para revisão.
- Modelos públicos e não listados; registros ocultos não aparecem no catálogo.
- O payload é exportado como JSON para que cada módulo possa importar conforme seu próprio esquema.

## Personalidade e comportamento de NPCs
- Personalidade com dez traços ajustáveis, temperamento, valores, medos e tabus.
- Objetivos com prioridade, progresso, estado e visibilidade secreta.
- Relacionamentos com confiança, respeito, medo, afeto, suspeita e dívida.
- Memórias com importância, peso emocional, tags, turno e decaimento de relevância.
- Motor de decisão para diálogo, ajuda, negociação, investigação, combate, defesa, fuga e recusa.
- Simulação de emoção, estresse e alerta com contexto e alternativas explicáveis.
- Memórias e objetivos secretos ficam em documentos acessíveis apenas à equipe de mestres.

## Exploração, viagens e encontros
- Planejamento de rotas com pontos de passagem, terrenos e distâncias.
- Estimativa de tempo considerando velocidade base, ritmo, clima, terreno, horas por dia, descanso e fadiga.
- Controle do progresso, suprimentos consumidos, parada atual e conclusão ou falha da jornada.
- Diário compartilhado de encontros, descobertas, clima, recursos, combates e marcos, com notas exclusivas dos mestres.
- Tabelas ponderadas para sorteio de encontros e cálculo de rendimento/qualidade em coleta de recursos.

## Linha do tempo contínua
- Registro de capítulos, histórias, batalhas, descobertas, decisões, viagens, marcos e eventos mundiais.
- Campos de capítulo, ordem, tempo do mundo, data real, local, tags e participantes.
- Vínculo opcional a sessões e missões da campanha.
- Busca textual, filtros por tipo e capítulo, agrupamento e exportação JSON.
- Eventos secretos da equipe são separados dos eventos visíveis à campanha por regras do Firestore.

## Sessões e diário de campanha
- Agendamento de sessões com data, local, capítulo e resumo.
- Estados de sessão com transições válidas entre agendada, ativa, concluída e cancelada.
- Lista de convidados, controle de presença e limite de participantes por sessão.
- Diário de acontecimentos por sessão, com categorias para combate, descoberta, decisão, recompensa e anotações.
- Eventos podem ser visíveis à campanha ou apenas à equipe de mestres.
- Exportação da sessão e do diário em JSON.
- Regras Firestore impedem jogadores de alterar o ciclo de vida da sessão e mantêm notas privadas fora das consultas públicas.

## Convites e membros de campanha
- Convites com 256 bits de entropia, token compartilhado uma única vez e armazenamento exclusivo do hash SHA-256.
- Validade configurável de 1 a 90 dias e limite de 1 a 1000 utilizações.
- Aceitação em transação: valida código, campanha, validade e limite, cria a associação e consome o convite sem janela de duplicidade.
- Revogação de convites e gerenciamento de cargos, suspensão, reativação e remoção por Cloud Functions.
- O proprietário é imutável; mestres não podem promover outros membros a cargos de mestre nem alterar outros mestres.
- Documentos de associação e convite não aceitam escrita direta do navegador; os hashes de localização são invisíveis aos clientes.

## Recompensas de missões
- Conclusão de missões pode conceder experiência, moedas, itens, rank e recompensas customizadas.
- A reivindicação é processada por Cloud Function em uma única transação com a carteira e o registro de progressão do personagem.
- O comprovante é gravado em um livro-razão imutável da campanha.
- Uma missão não pode entregar a mesma recompensa duas vezes; a operação valida participação, personagem e estado atual da missão.
- Os saldos reservados em leilões permanecem protegidos durante a aplicação de recompensas.

## Missões, objetivos e recompensas
- Quadro de missões por campanha com estados disponível, ativa, concluída e falhada.
- Objetivos do tipo checklist, contador, coleta, derrotas e metas personalizadas.
- Dependências entre objetivos com detecção de referências inválidas e ciclos.
- Progresso limitado pela meta de cada objetivo; objetivos bloqueados não podem ser avançados.
- Conclusão automática quando todos os objetivos obrigatórios terminam.
- Recompensas declarativas de XP, moeda, itens, rank e tipos customizados.
- Registro transacional de reivindicação para impedir entrega duplicada.
- Regras Firestore limitam criação e progressão a mestres e co-mestres, e ocultam missões exclusivas da equipe.

## NPCs e memória de campanha
- Estúdio dedicado para criar e editar NPCs com espécie, função, arquétipo, personalidade, objetivos, medos, estilo de fala, biografia e estado.
- Relações com personagens e outros NPCs, afinidade de -100 a 100 e confiança de 0 a 100.
- Memórias persistentes com categoria, importância e visibilidade.
- Memórias de campanha, segredos exclusivos de mestres e notas privadas são gravados em registros separados para evitar vazamento por documentos visíveis aos jogadores.
- Exportação de contexto estruturado em JSON para integração futura com um provedor de IA, sem executar código ou instruções armazenadas nos dados do NPC.

## Perfil e preferências
- Perfil individual com nome de exibição, biografia e imagem externa por HTTPS.
- Preferências de tema escuro/claro/sistema, densidade de interface, estilo de dados e idioma.
- Acessibilidade com movimento reduzido, controle de sons e preferências de notificação.
- Privacidade com opção de ocultar presença online.
- As preferências ficam disponíveis localmente e sincronizam com o documento privado da conta quando Firebase Authentication e Firestore estão configurados.

## Biblioteca e arquivos
- A biblioteca usa Firebase Storage para arquivos pessoais e de campanha: imagens, mapas, documentos, áudio e vídeo com limite de 50 MB.
- Upload com indicador de progresso, listagem, download e exclusão.
- Arquivos de campanha são armazenados em caminhos privados por remetente. O acesso de outros membros é concedido por links assinados e temporários emitidos por Cloud Functions após validar associação e visibilidade no Firestore.
- Metadados de arquivos de campanha são protegidos por regras Firestore; somente gestores ou o remetente podem excluir.

## Chat em tempo real
- Canais por campanha: geral, interpretação (em personagem) e fora do personagem.
- Mensagens atualizadas em tempo real e histórico recente limitado para manter a interface eficiente.
- Mensagens reservadas aos mestres com leitura bloqueada para jogadores.
- Cada mensagem é vinculada ao usuário autenticado e à campanha.
- Regras Firestore limitam tamanho, canal, identidade e visibilidade; mensagens não podem ser alteradas ou forjadas pelo cliente.

## Rolagens compartilhadas da campanha
- Dados customizados por campanha podem usar de 2 a 500 faces com resultados, pesos, rótulos, tipos e efeitos próprios; a rolagem ponderada também é executada no servidor.

- Rolagens geradas com fonte criptograficamente segura no servidor.
- Suporte a 1–100 dados, 2–500 faces e modificadores limitados.
- Resultados, fórmula, usuário, contexto e visibilidade registrados em histórico imutável.
- Rolagens públicas visíveis aos membros ativos; resultados secretos ficam restritos à equipe de mestres.
- O navegador não pode criar ou alterar resultados diretamente no Firestore.

## Economia de campanha, lojas e negociações
- Lojas com preços em várias moedas, controle de estoque, categorias e disponibilidade.
- Barganha com limite percentual configurado pela loja e reposição automática por intervalo.
- Carteiras por jogador com saldos e itens separados por campanha.
- Compras executadas por Cloud Functions em transação: conferência de estoque, débito e entrega do item ocorrem juntos.
- Ajustes de moeda realizados pela equipe geram um registro imutável no livro-razão.
- Trocas entre jogadores com itens e moedas dos dois lados, aceitação transacional, validade e cancelamento.
- Leilões com reserva do item anunciado, reserva do saldo do lance, liberação de lances superados e liquidação transacional.
- O navegador não pode escrever diretamente nos saldos, no histórico financeiro, nas ofertas ou nos resultados dos leilões.

## Backup e restauração de campanhas
- Exportação de dados estruturados em JSON com manifesto separado dos arquivos do Storage.
- Validação de formato, versão, IDs, limites de tamanho, profundidade, chaves inseguras e escopo de campanha.
- Restauração não destrutiva: cria novos IDs e remapeia referências entre mapas, tokens, fichas, NPCs, memórias e sessões.
- Registros restaurados recebem o proprietário da campanha de destino e identificam o usuário que executou a importação.
- Membros, convites, participantes, credenciais e propriedade da campanha nunca são restaurados a partir do arquivo.
- Escrita em lotes com limite seguro; se um lote posterior falhar, lotes anteriores podem já estar persistidos e devem ser revisados antes de repetir.
- O JSON não embute mídia binária; os metadados do Storage são exportados como manifesto.

## Aplicativo instalável e suporte offline
- Manifest PWA com nome, ícone vetorial, tema e escopo relativos para funcionar no GitHub Pages.
- Service worker com cache do shell e de módulos estáticos visitados.
- Navegação offline retorna a última versão disponível do aplicativo.
- Chamadas de autenticação, Firestore, Storage, Cloud Functions e demais endpoints privados não entram no cache público.
- Tela no dashboard para acompanhar conexão, instalação e atualizações.

## Diário, sessões e missões de campanha
- O diário dedicado organiza recaps, lore, pistas, personagens, locais, facções e segredos por campanha.
- Capítulos, tags, busca, entradas fixadas, arquivamento e revelação de segredos respeitam os cargos e a visibilidade de cada entrada.
- Proprietários, mestres e co-mestres podem curar o diário; jogadores podem criar e editar suas próprias anotações compartilhadas.
- O gerenciador de sessões controla agenda, status, participantes, presença e acontecimentos em tempo real.
- O quadro de missões usa progresso individual por participante, objetivos encadeados, visibilidade de objetivos secretos e resgate de recompensas registrado no servidor.
- Depois que um participante inicia uma missão, alterações em objetivos, dependências e recompensas são bloqueadas para preservar o histórico.
- As funções de missão e o armazenamento de sessões dependem da configuração final e publicação das Cloud Functions e regras no Firebase.

## Ativar a DieGhost Nexus sem custos de infraestrutura (plano Spark)

A configuração atual foi adaptada para permanecer no plano gratuito do Firebase, sem vincular cartão ou conta de faturamento.

### O que funciona no modo Spark
- Firebase Authentication com e-mail/senha e login Google.
- Firestore dentro das cotas gratuitas do projeto.
- Hospedagem estática pelo Firebase Hosting, dentro das cotas gratuitas.
- Campanhas, personagens, fichas, regras, mapas e módulos que usam diretamente as regras e coleções Firestore autorizadas.
- Rolagens padrão locais e resultados de rolagens da campanha apenas na sessão atual do navegador.
- Biblioteca de arquivos pessoais no IndexedDB do navegador, com limite de 20 MB por arquivo e sujeito ao espaço disponível no dispositivo.
- Publicação e leitura de modelos comunitários por Firestore quando permitidas pelas regras; download de JSON usa o payload público do próprio documento.

### Limitações deliberadas do modo Spark
O projeto não inicializa Firebase Storage nem Cloud Functions. A biblioteca de arquivos salva somente no navegador atual: os arquivos não são enviados à nuvem, não são sincronizados entre dispositivos e não são compartilhados com outros membros. Limpar os dados do navegador pode apagar esses arquivos; baixe cópias importantes e exporte seus dados regularmente.

Operações que precisam de autoridade confiável no servidor ficam desativadas com mensagens claras: criar, aceitar e revogar convites; alterar cargos e status de membros; iniciar missões com progresso individual; atualizar progresso de objetivos; resgatar recompensas; compras, ajustes de carteira, trocas e leilões; rolagens compartilhadas assinadas pelo servidor; avaliações comunitárias. Não substitua essas operações por gravações diretas do navegador, pois isso permitiria fraude ou escalonamento de permissões.

O botão de login Google está implementado e depende de o provedor Google permanecer ativado em Authentication e de o domínio do Hosting constar em Domínios autorizados.

### Publicar no Firebase Hosting e no Firestore
1. Instale Node.js e abra o terminal na pasta do repositório, na branch `development/dieghost-nexus-expansion`.
2. Execute `npm install` se o projeto tiver dependências locais instaladas.
3. Execute `npx firebase-tools login` e entre com a mesma conta que administra o projeto Firebase.
4. Execute `npm run check` para validar JavaScript e testes unitários.
5. Execute `npm run firebase:deploy`. Esse comando publica **somente** as regras/índices do Firestore e os arquivos estáticos do Hosting; não tenta criar Storage nem implantar Cloud Functions.
6. Abra `https://dieghost-nexus.web.app` e teste cadastro, login Google, login por e-mail, criação de campanha/personagem e os módulos Firestore.

Não existe comando de implantação paga neste modo. Storage e Cloud Functions permanecem apenas no código e nos emuladores para referência futura; não serão publicados. Uma eventual migração exigirá revisão explícita da configuração, das permissões e dos custos antes de qualquer ativação.


## Verificações
- `npm run check:js` valida a sintaxe de todos os arquivos JavaScript, incluindo as Cloud Functions.
- `npm test` executa os testes unitários dos motores, interfaces e sincronização local.
- `npm run test:rules` inicia os emuladores Firestore e Storage e verifica campanhas, permissões, chat, metadados e caminhos de arquivos.
- O workflow do GitHub executa as verificações de sintaxe, testes unitários, Cloud Functions e regras nos emuladores.

## Desenvolvimento
A branch `development/dieghost-nexus-expansion` contém o trabalho de expansão. A branch `main` permanece preservada até revisão e testes.


### Ferramentas avançadas do mapa
- Áreas de terreno desenhadas livremente como polígonos.
- Anotações e objetos independentes, editáveis e reposicionáveis.
- Elementos vinculados a camadas, respeitando visibilidade, opacidade e ordem.


### Fog of War avançado
- Visibilidade compartilhada ou individual por jogador. No modo individual, cada jogador recebe apenas suas células reveladas; owner, mestre e co-mestre podem inspecionar a visão de cada jogador ou a visão completa do mapa.
- Os controles de edição são exibidos apenas para owner, mestre e co-mestre. O mestre seleciona um jogador ativo e pode revelar/ocultar células ou áreas para aquele usuário.
- A lista de alvos vem dos participantes ativos da campanha. Mudanças no Fog das campanhas são sincronizadas nos metadados do mapa e protegidas por regras Firestore específicas.
- Jogadores não podem alterar metadados do Fog nem elevar a visibilidade do mapa; mapas pessoais permanecem editáveis pelo próprio dono.
- Limites agregados e por grade evitam crescimento excessivo dos dados de exploração.


## Associação e autorização de campanhas
- `src/campaigns/membership.js` define o contrato de associação por campanha e usuário, com cargos, status ativo/suspenso e permissões personalizadas validadas.
- A camada de política verifica acesso à campanha, gestão de membros, atribuição segura de cargos, visibilidade de conteúdo, edição e acesso a segredos.
- O repositório Firestore integra campanhas, membros, convites e um diretório de participantes com campos mínimos.
- A associação exige exatamente um proprietário ativo e impede duplicidade; alterações nos cargos e status atualizam a associação e o diretório na mesma transação.
- As regras do Firestore aplicam a política no servidor e são verificadas por testes do emulador antes da publicação.
- A implantação no projeto Firebase real ainda está pendente; campanhas compartilhadas só devem ser ativadas após a validação do projeto e publicação das regras.


### Gestão do ciclo de vida dos membros
- Operações transacionais Firestore para adicionar, suspender, reativar, remover e alterar cargos.
- Mestres e co-mestres podem administrar jogadores e espectadores, mas não podem conceder cargos elevados ou alterar outros gestores.
- Somente o proprietário pode administrar cargos de mestre/co-mestre; o proprietário não pode ser suspenso, removido ou rebaixado.
- O diretório de participantes expõe apenas ID, cargo e status; os documentos completos permanecem protegidos.
- Testes unitários e de emulador cobrem escalonamento, suspensão, remoção e os invariantes do proprietário.


### Convites seguros de campanha
- `src/campaigns/invitations.js` gera tokens aleatórios seguros e armazena somente o hash SHA-256 no registro.
- Convites têm cargos limitados (sem transferência de propriedade), validade máxima de 90 dias, limite de utilizações e estados ativo, revogado ou esgotado.
- A aceitação ocorre por Cloud Function autenticada, que valida o token no servidor e cria o membro, o índice de participantes e o consumo do convite em uma transação atômica.
- O criador ou o proprietário da campanha pode revogar o convite, conforme as regras de autorização do Firestore.
