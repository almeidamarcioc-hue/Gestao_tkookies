// Versão do sistema — atualizar a cada release antes do merge para main

export const APP_VERSION = "1.00.15";

// Histórico de versões
export const CHANGELOG = [
  {
    version: "1.00.15",
    data: "2026-11-28",
    descricao: "Correcao: campos de valor recusavam centavos",
    itens: [
      "Correcao: ao editar um produto, o Preco de Venda com centavos (ex.: 14,50) era recusado com a mensagem 'Insira um valor valido' — os campos numericos usavam o passo padrao de 1 e so aceitavam numeros inteiros",
      "A mesma correcao foi aplicada a todos os campos de valor, custo, margem, percentual e estoque do sistema (produtos, ingredientes, combos, financeiro, pedidos, configuracoes e estoque)",
      "Campos que contam unidades (rendimento, parcelas, quantidade de itens e de combos) seguem aceitando apenas numeros inteiros",
    ],
  },
  {
    version: "1.00.14",
    data: "2026-11-28",
    descricao: "Pedido manual passa a oferecer apenas clientes ativos",
    itens: [
      "Ao incluir um pedido manualmente, a selecao de cliente mostra somente cadastros ativos — os inativados por mesclagem nao aparecem mais como opcao",
      "Pedido antigo cujo cliente foi inativado depois continua abrindo com o cliente correto",
    ],
  },
  {
    version: "1.00.13",
    data: "2026-11-28",
    descricao: "Telefone unico por cliente e estabilidade no deploy",
    itens: [
      "Telefone passou a ser obrigatorio em todos os cadastros de cliente, inclusive no cadastro rapido do pedido manual",
      "Telefone agora e unico entre clientes ativos: tentar repetir devolve aviso claro em vez de erro generico",
      "Os 6 cadastros que compartilhavam o telefone de preenchimento 55999999999 receberam numeros sequenciais distintos",
      "Cadastros inativados por mesclagem mantem o telefone do cadastro que os absorveu, sem conflitar com a nova regra",
      "Correcao: apos um deploy que adiciona coluna, a API respondia erro por alguns minutos — agora ela so atende requisicoes depois que as migracoes terminam",
    ],
  },
  {
    version: "1.00.12",
    data: "2026-11-28",
    descricao: "Cadastro de clientes: telefone duplicado, cadastro completo e data de nascimento",
    itens: [
      "No auto-cadastro, informar um telefone que ja possui conta abre um aviso com o acesso mascarado e um atalho para recuperar a senha pelo WhatsApp da TKookies",
      "Se o cadastro encontrado nao tiver login e senha, o aviso orienta a falar com a TKookies para liberar o acesso",
      "No pedido manual, selecionar ou criar um cliente com cadastro incompleto pergunta se voce quer completar agora; escolhendo 'nao', o pedido segue normalmente",
      "Data de nascimento passou a ser obrigatoria no cadastro de cliente (o cadastro rapido do pedido continua pedindo so nome e telefone)",
      "Clientes ganharam situacao Ativo/Inativo, com indicador na listagem",
      "Financeiro ganhou filtros por tipo e por status",
      "Pedido de revenda passou a gravar a identidade em revendedor_id, com chave estrangeira no banco",
    ],
  },
  {
    version: "1.00.11",
    data: "2026-07-23",
    descricao: "Inteligência de vendas: previsão de 2 semanas e correções",
    itens: [
      "Previsão de vendas e plano de produção agora cobrem 2 semanas, separados em Semana 1 e Semana 2 — a Semana 1 já desconta o estoque atual e a Semana 2 parte da demanda cheia",
      "Correção: a análise de vendas e a prospecção de revendedores voltaram a funcionar (o modelo de IA usado havia sido descontinuado pelo fornecedor)",
      "Correção: revendedores apareciam como '(sem nome)' na análise — agora aparecem pela razão social, e cada parceiro é contabilizado separadamente",
      "As tabelas da análise não são mais cortadas na tela: ganham rolagem lateral própria e aproveitam melhor a largura disponível",
      "Números da previsão ficaram conferíveis: unidades e receitas usam o mesmo arredondamento (fim de linhas como '0un → 1 rec')",
      "Mensagens de erro da IA mais claras (ex.: limite de uso atingido, tente novamente em 1 minuto)",
    ],
  },
  {
    version: "1.00.10",
    data: "2026-07-23",
    descricao: "Aviso de 'Hoje somente retirada' na loja",
    itens: [
      "Configurações: nova opção 'Hoje somente retirada', ao lado da grade de horários",
      "Loja: quando a opção está ligada, a barra de status mostra 'Hoje somente retirada 14–17h' no lugar de 'Entregas e Retiradas 14–17h', mantendo o horário de atendimento do dia",
      "As configurações passam a ser recarregadas automaticamente, então mudanças no aviso aparecem sem precisar reabrir o navegador",
    ],
  },
  {
    version: "1.00.09",
    data: "2026-07-23",
    descricao: "Correção do pedido manual para revendedor",
    itens: [
      "Pedido manual (admin): ao selecionar um Revendedor Parceiro, o pedido agora é vinculado corretamente ao parceiro (antes vinha como 'Cliente Balcão')",
    ],
  },
  {
    version: "1.00.08",
    data: "2026-07-23",
    descricao: "Portal de revenda: catálogo de atacado, produção sob demanda e melhorias de login",
    itens: [
      "Revenda: ao entrar como Parceiro, a loja mostra só os produtos marcados para revenda, com preço de revenda e badge 'Sob encomenda'",
      "Revenda: pode fazer pedido mesmo sem estoque e com a loja fechada (produção sob demanda), com entrega prevista em até 48h",
      "Produtos: nova opção 'Disponível para Revenda' no cadastro e um interruptor rápido na lista de produtos (sem abrir a edição)",
      "Revenda: produto marcado para revenda aparece ao parceiro mesmo quando está inativo no cardápio",
      "Login: um único botão 'Entrar' com seletor Cliente/Parceiro dentro do formulário (antes eram dois botões separados)",
      "Perfil: botão 'Sair da conta' na página de perfil (facilita o logout no celular)",
      "Correções de revenda: cadastro de parceiro, dados do revendedor no pedido, carrinho sem trava de estoque e favoritos ajustados",
    ],
  },
  {
    version: "1.00.07",
    data: "2026-06-29",
    descricao: "Cupons de desconto, badge nos destaques e correções de impressão e fidelidade",
    itens: [
      "Configurações: nova seção Cupons de Desconto — criar cupons por percentual ou valor fixo, com pedido mínimo, validade e limite de usos",
      "Carrinho: cliente aplica código de cupom e vê o desconto aplicado (combinável com pontos de fidelidade)",
      "Home: badge 'X% off' agora também aparece sobre a imagem dos produtos em destaque",
      "Impressão e detalhes do pedido: distingue 'Desc. Cupom' (com o código) de 'Desc. Fidelidade', mostrando ambas quando usadas juntas",
      "Correção: desconto de cupom não debita mais pontos de fidelidade do cliente — apenas a parcela de pontos consome saldo",
      "Correção: página definida como pt-BR e sem tradução automática, evitando o travamento do app causado pelo Google Translate",
    ],
  },
  {
    version: "1.00.06",
    data: "2026-06-24",
    descricao: "Promoções em lote, prospecção via Receita Federal e correções na inteligência de vendas",
    itens: [
      "Configurações: nova seção Promoções — aplicar/remover desconto em lote com preview de preço riscado e badge X% off",
      "Desconto independente do status Destaque — badge aparece para qualquer produto com desconto_destaque > 0",
      "Inteligência de vendas: cálculo de receitas corrigido (CEIL aplicado ao total semanal, não por dia)",
      "Inteligência de vendas: coluna Domingo adicionada ao cabeçalho do Passo 1",
      "Prospecção de revendedores: fonte trocada de OpenStreetMap para Receita Federal (open.cnpja.com) — traz CNPJ, cidade e telefone reais",
      "Prospecção: cache de 6h no banco para evitar bloqueios de rate limit",
    ],
  },
  {
    version: "1.00.05",
    data: "2026-06-14",
    descricao: "Correções de UI, ordenação de pedidos e melhorias na inteligência de vendas",
    itens: [
      "Header: slim bar e navbar agrupados em wrapper sticky — logo não é mais cortada ao rolar",
      "Pedidos: ordenação por data do pedido (descendente) ao invés de ID",
      "Inteligência de vendas: navegação por blocos com sugestão de preços promocionais",
      "Inteligência de vendas: janela de análise corrigida para 90 dias",
    ],
  },
  {
    version: "1.00.04",
    data: "2026-04-18",
    descricao: "Melhorias na home e login mobile",
    itens: [
      "Home: remove opção 'Todos' da seção Presenteie com Amor",
      "Mobile: login abre diretamente ao tocar em Perfil ou Favoritos",
      "Mobile: drawer de login com z-index e largura responsiva corrigidos",
    ],
  },
  {
    version: "1.00.03",
    data: "2026-04-18",
    descricao: "Produção de combos, desconto de kit no carrinho e melhorias na tela de kit",
    itens: [
      "Combos: campo 'Quantidade a produzir' com preview de consumo de estoque",
      "Combos: criação/edição debita estoque dos produtos e define estoque do combo",
      "Kit: seção sempre visível quando há produtos com estoque disponível",
      "Kit: quantidade disponível exibida em cada card de produto",
      "Kit: desconto aplicado corretamente no carrinho (preço riscado + label 'Desconto Kit')",
    ],
  },
  {
    version: "1.00.02",
    data: "2026-04-15",
    descricao: "Redesign da home, correção de horários de atendimento e melhorias de performance",
    itens: [
      "Home: layout full-width com grid de 3 colunas (inspirado em Crumbl/Levain)",
      "Home: barra de status da loja (aberto/fechado) visível em todos os dispositivos",
      "Configurações: correção do salvamento de horários de atendimento por dia",
      "Configurações: grade de horários sempre exibe os 7 dias da semana",
      "Carrinho: correção do temporizador de 30min de reserva de estoque",
      "Performance: índices criados no banco para reduzir consumo de recursos",
      "Performance: cache de 10min na inteligência de vendas",
      "Backend: remoção do cache em memória de configurações (incompatível com serverless)",
    ],
  },
  {
    version: "1.00.01",
    data: "2026-04-12",
    descricao: "Brindes por quantidade, pontos de fidelidade corrigidos, melhorias no painel de cozinha e perfil do cliente",
    itens: [
      "Sistema de brindes por quantidade (por unidade ou por pedido)",
      "Ícone de brinde e estoque nos cards de ocasião",
      "Desconto de fidelidade exibido na impressão do pedido",
      "Painel de cozinha: visualizar e imprimir pedido",
      "Perfil do cliente: estoque visível em Comprar Novamente, brindes não repetidos",
      "Débito de pontos ao usar desconto de fidelidade no pedido",
      "Correção CORS e setup do ambiente de homologação dedicado",
    ],
  },
  {
    version: "1.00.00",
    data: "2026-04-01",
    descricao: "Versão inicial em produção",
    itens: [
      "Gestão de produtos, ingredientes e combos",
      "Pedidos com carrinho e temporizador de 30min",
      "Painel de cozinha (KDS)",
      "Clientes e revendedores",
      "Financeiro e relatórios",
      "Programa de fidelidade",
      "Analytics com GA4",
    ],
  },
];
