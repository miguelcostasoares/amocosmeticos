/* ══════════════════════════════════════════════
   AMO COSMÉTICOS — BASE ÚNICA DE PRODUTOS
   Este arquivo é a fonte de tudo que mostra produto:
   landing (vitrines), catálogo, página de produto e busca.

   ►► EDITE OS PRODUTOS SÓ AQUI, no array PRODUCTS. ◄◄

   Campos de cada produto:
     id        identificador único (vira o endereço: produto.html?id=...)
     name      nome           brand   marca
     line      linha (id em LINES: capilar | corporal | acessorios | combos)
     cat       subcategoria (um dos nomes em LINES[].subs)
     needs     necessidades atendidas (ids em NEEDS)
     price     preço atual    old     preço antigo (0 = sem oferta)
     img       foto principal imgs    [opcional] fotos extras da galeria
     desc      frase curta do card
     about     descrição completa (página do produto)
     benefits  lista de benefícios
     howTo     modo de uso    size    conteúdo (ex: 300 ml)
     rating    nota (0–5)     pop     popularidade (ordena "Mais vendidos")
     stock     estoque (0 = esgotado, bloqueia a compra)
     variants  [opcional] { label: 'Tamanho', options: [{ name, price, old, stock }] }
     items     [só combos] ids dos produtos que compõem o combo.
               A presença de `items` é o que define um combo: o card passa a
               mostrar a tira com a foto de cada item e o selo de economia.

   Deve ser carregado ANTES de cart.js, search.js e catalogo.js.
   ══════════════════════════════════════════════ */
(function () {
  'use strict';

  /* ►► TAXONOMIA DO CATÁLOGO ◄◄
     LINES e NEEDS agora vêm do backend (GET /api/lines e GET /api/needs
     — ver fetchRemoteLines/fetchRemoteNeeds, mais abaixo) e são
     preenchidas em loadTaxonomy(), chamada no boot deste arquivo.
     Começam vazias; ficam como `let` porque são reatribuídas depois
     do fetch, e o resto do arquivo (renderLines, filterList etc.)
     continua lendo LINES/NEEDS normalmente, sem saber que a origem
     mudou de estático para API. */
  let LINES = [];
  let NEEDS = [];

  /* ►► REDE DE SEGURANÇA — só entra em uso se a API estiver fora do ar
     ou devolver vazio em /api/lines (ver loadTaxonomy). Mantém a home
     funcional (menu de linhas, filtros do catálogo) mesmo sem backend,
     ainda que sem a lista completa de necessidades. NÃO é a fonte de
     verdade: é só o mínimo para a página não quebrar. */
  const LINES_FALLBACK = [
    { id: 'capilar', name: 'Linha capilar', blurb: 'Do banho à finalização',
      subs: ['Kits', 'Shampoos', 'Máscaras', 'Óleos', 'Protetores térmicos', 'Perfumes capilares'] },
    { id: 'corporal', name: 'Linha corporal', blurb: 'Pele macia e perfumada',
      subs: ['Hidratantes', 'Esfoliantes', 'Body splashes'] },
    { id: 'acessorios', name: 'Acessórios', blurb: 'Cuidado que continua fora do banho',
      subs: ['Itens de cetim', 'Escovas', 'Toucas'] },
    { id: 'combos', name: 'Combos', blurb: 'Produtos que se completam, por um preço melhor',
      subs: [] }
  ];
  const NEEDS_FALLBACK = [];  // sem API, é preferível não mostrar necessidades erradas a inventar uma lista

  /* ►► PRODUTOS ESTÁTICOS (temporários) ◄◄
     Mantidos só enquanto o upload de imagem não existe no backend/admin.
     Independentes do fetch da API (ver fetchRemoteProducts, mais abaixo):
     quando a tela de admin estiver pronta com upload de foto, apague
     este array inteiro e troque STATIC_PRODUCTS.concat(remoteProducts)
     por remoteProducts puro em catalogo.js. Nada mais precisa mudar.

     Campos novos: line (id em LINES) e needs (ids em NEEDS).
     ►► CONFIRMAR COM A LOJA: preço e estoque dos itens marcados com
        "CONFIRMAR" foram estimados a partir de produtos equivalentes. */
  const PRODUCTS = [
    /* ── KITS ── */
    {
      id: 'kit-newhair', name: 'Kit Completo New Hair', brand: 'New Hair', line: 'capilar', cat: 'Kits',
      needs: ['danificados', 'quimica'],
      price: 129.90, old: 189.90, img: 'assets/produtos/kit-newhair.jpeg',
      imgs: ['assets/modelos/modelo-produtos-02.jpeg'],
      desc: 'O ritual completo: shampoo, máscara e óleo em um só kit.',
      about: 'O ritual completo para fios macios, brilhantes e perfumados. Shampoo, máscara nutritiva e óleo finalizador trabalham juntos do banho ao finalizar — e saem mais em conta do que comprar cada um separado.',
      benefits: ['Rotina completa em um só kit', 'Brilho, maciez e perfume que duram', 'Mais econômico que comprar separado'],
      howTo: 'Lave com o shampoo, aplique a máscara mecha a mecha e deixe agir de 3 a 5 minutos. Enxágue e finalize com 2 a 3 gotas do óleo nas pontas.',
      size: 'Shampoo 300 ml · Máscara 300 g · Óleo 60 ml', rating: 4.9, pop: 98, stock: 14
    },
    {
      // CONFIRMAR preço e estoque
      id: 'kit-nutricao-newhair', name: 'Kit Nutrição Óleo Extraordinário', brand: 'New Hair', line: 'capilar', cat: 'Kits',
      needs: ['ressecados', 'frizz'],
      price: 119.90, old: 139.90, img: 'assets/produtos/kit-nutricao-newhair.webp',
      desc: 'Shampoo, condicionador e máscara para cabelos secos.',
      about: 'Linha Tratamento Sublime com óleo de flores preciosas e manteiga de murumuru. Nutre na hora, sem pesar, e devolve o brilho aos cabelos secos. Shampoo sem sulfato.',
      benefits: ['Nutrição instantânea, sem pesar', 'Shampoo sem sulfato', 'Brilho extraordinário'],
      howTo: 'Lave com o shampoo, aplique o condicionador e enxágue. Uma ou duas vezes por semana, troque o condicionador pela máscara e deixe agir de 3 a 5 minutos.',
      size: 'Shampoo 300 ml · Condicionador 300 ml · Máscara 300 g', rating: 4.8, pop: 86, stock: 8
    },
    {
      // CONFIRMAR preço e estoque
      id: 'kit-liso-obrigatorio', name: 'Kit Liso Obrigatório', brand: 'Belkit', line: 'capilar', cat: 'Kits',
      needs: ['liso', 'quimica', 'frizz'],
      price: 139.90, old: 0, img: 'assets/produtos/kit-liso-obrigatorio.webp',
      desc: 'Manutenção do liso com controle de volume e brilho intenso.',
      about: 'Shampoo, condicionador, leave-in e máscara com efeito memória para manter o liso por mais tempo, controlar o volume e alinhar os fios. Ideal depois da progressiva.',
      benefits: ['Prolonga o efeito do alisamento', 'Controle de volume e frizz', 'Brilho intenso e fios alinhados'],
      howTo: 'Lave com o shampoo e aplique o condicionador. Uma vez por semana, use a máscara. Finalize com o leave-in nos fios úmidos, do meio às pontas.',
      size: 'Shampoo · Condicionador · Leave-in 200 ml · Máscara 300 g', rating: 4.8, pop: 84, stock: 6
    },
    {
      // CONFIRMAR preço e estoque
      id: 'kit-se-liberte-bonita', name: 'Kit Se Liberte Bonita', brand: 'Belkit', line: 'capilar', cat: 'Kits',
      needs: ['transicao', 'cacheados', 'ressecados'],
      price: 109.90, old: 0, img: 'assets/produtos/kit-se-liberte-bonita.webp',
      desc: 'Shampoo, condicionador e máscara para a transição capilar.',
      about: 'Linha ativadora de cachos pensada para a transição capilar: limpa com suavidade, renova as curvas e hidrata as duas texturas do fio ao mesmo tempo.',
      benefits: ['Ativa e define os cachos', 'Hidrata e dá maciez', 'Cuida das duas texturas na transição'],
      howTo: 'Lave com o shampoo, aplique o condicionador e enxágue. Use a máscara de 1 a 2 vezes por semana, deixando agir de 5 a 10 minutos.',
      size: 'Shampoo 300 ml · Condicionador 300 ml · Máscara 300 g', rating: 4.9, pop: 82, stock: 7
    },

    /* ── SHAMPOOS ── */
    {
      id: 'shampoo-hidra', name: 'Shampoo Hidratação Intensa', brand: 'Belkit', line: 'capilar', cat: 'Shampoos',
      needs: ['ressecados', 'frizz'],
      price: 32.90, old: 0, img: 'assets/produtos/shampoo-belkit.jpeg',
      desc: 'Limpa com suavidade e hidrata a cada lavagem.',
      about: 'Limpa com suavidade e repõe a hidratação a cada lavagem, deixando os fios leves e fáceis de pentear.',
      benefits: ['Limpeza suave, sem agredir', 'Hidratação a cada lavagem', 'Ideal para o uso diário'],
      howTo: 'Aplique no couro cabeludo molhado, massageie até formar espuma e enxágue. Repita se necessário.',
      size: '500 ml', rating: 4.8, pop: 88, stock: 12
    },

    /* ── MÁSCARAS ── */
    {
      id: 'mascara-reconstrutora', name: 'Máscara Reconstrução New Hair', brand: 'New Hair', line: 'capilar', cat: 'Máscaras',
      needs: ['danificados', 'quimica'],
      price: 49.90, old: 59.90, img: 'assets/produtos/mascara-reconstrucao-newhair.webp',
      desc: 'Repõe massa e força nos fios fragilizados.',
      about: 'Complexo de aminoácidos e ativos especiais que repõem a massa do fio, devolvendo força, brilho e resistência aos cabelos danificados ou quimicamente tratados.',
      benefits: ['Repõe massa capilar', 'Força e resistência à quebra', 'Brilho desde a primeira aplicação'],
      howTo: 'Após o shampoo, retire o excesso de água e aplique mecha a mecha. Deixe agir de 5 a 10 minutos e enxágue. Use no máximo uma vez por semana.',
      size: '300 g', rating: 4.9, pop: 80, stock: 9
    },
    {
      // CONFIRMAR preço e estoque
      id: 'mascara-nutricao-newhair', name: 'Máscara Nutrição Óleo Extraordinário', brand: 'New Hair', line: 'capilar', cat: 'Máscaras',
      needs: ['ressecados', 'frizz'],
      price: 44.90, old: 0, img: 'assets/produtos/mascara-nutricao-newhair.webp',
      desc: 'Nutrição sem pesar para cabelos secos.',
      about: 'Com óleo de flores preciosas e manteiga de murumuru, nutre instantaneamente sem pesar e devolve o brilho aos cabelos secos.',
      benefits: ['Nutrição instantânea', 'Não pesa nos fios', 'Brilho extraordinário'],
      howTo: 'Após o shampoo, aplique do comprimento às pontas, deixe agir de 3 a 5 minutos e enxágue.',
      size: '300 g', rating: 4.8, pop: 76, stock: 10
    },
    {
      // CONFIRMAR preço e estoque
      id: 'mascara-liso-obrigatorio', name: 'Máscara Liso Obrigatório', brand: 'Belkit', line: 'capilar', cat: 'Máscaras',
      needs: ['liso', 'quimica'],
      price: 46.90, old: 0, img: 'assets/produtos/mascara-liso-obrigatorio.webp',
      desc: 'Efeito memória para um liso de longa duração.',
      about: 'Máscara com ativos inteligentes e efeito memória: mantém o liso por mais tempo e deixa os fios mais alinhados e brilhantes.',
      benefits: ['Efeito memória no liso', 'Fios mais alinhados', 'Ajuda a reparar após a química'],
      howTo: 'Após o shampoo, aplique mecha a mecha, deixe agir de 5 minutos e enxágue.',
      size: '300 g', rating: 4.7, pop: 72, stock: 8
    },
    {
      // CONFIRMAR preço e estoque
      id: 'mascara-se-liberte-bonita', name: 'Máscara Se Liberte Bonita', brand: 'Belkit', line: 'capilar', cat: 'Máscaras',
      needs: ['transicao', 'cacheados', 'ressecados'],
      price: 39.90, old: 0, img: 'assets/produtos/mascara-se-liberte-bonita.webp',
      desc: 'Hidratação e maciez para cachos em transição.',
      about: 'Máscara de hidratação e maciez da linha ativadora de cachos, feita para a transição capilar: deixa as duas texturas macias e mais fáceis de definir.',
      benefits: ['Hidratação e maciez', 'Ajuda a definir os cachos', 'Para todas as curvaturas'],
      howTo: 'Após o shampoo, aplique mecha a mecha, deixe agir de 5 a 10 minutos e enxágue.',
      size: '300 g', rating: 4.8, pop: 70, stock: 11
    },

    /* ── ÓLEOS ── */
    {
      id: 'oleo-noturno', name: 'Óleo Reparador Noturno', brand: 'New Hair', line: 'capilar', cat: 'Óleos',
      needs: ['ressecados', 'frizz'],
      price: 44.90, old: 54.90, img: 'assets/produtos/oleos-newhair.jpeg',
      desc: 'Nutre enquanto você dorme e controla o frizz.',
      about: 'Tratamento noturno que nutre enquanto você dorme, controla o frizz e devolve o brilho natural dos fios. Textura leve, de rápida absorção.',
      benefits: ['Nutrição intensa durante a noite', 'Controle de frizz e pontas ressecadas', 'Textura leve, não mancha o travesseiro'],
      howTo: 'À noite, espalhe 3 a 4 gotas nas palmas e aplique do meio às pontas. Pela manhã, finalize normalmente.',
      size: '60 ml', rating: 5.0, pop: 90, stock: 4
    },

    /* ── PERFUMES CAPILARES ── */
    {
      id: 'perfume-encanto', name: 'Perfume Capilar Encanto', brand: 'New Hair', line: 'capilar', cat: 'Perfumes capilares',
      needs: ['perfume'],
      price: 39.90, old: 0, img: 'assets/produtos/perfume-capilar.jpeg',
      desc: 'Cheirinho irresistível que perfuma e fixa por horas.',
      about: 'Um cheirinho irresistível que perfuma os fios e fixa por horas, sem pesar e sem deixar oleosidade. Cabe na bolsa para retocar ao longo do dia.',
      benefits: ['Fragrância marcante e delicada', 'Toque leve, sem pesar nos fios', 'Perfeito para retocar durante o dia'],
      howTo: 'Borrife a cerca de 20 cm dos cabelos secos ou úmidos, das mechas às pontas.',
      size: '120 ml', rating: 4.9, pop: 95, stock: 22,
      variants: { label: 'Tamanho', options: [
        { name: '60 ml', price: 24.90, old: 0, stock: 10 },
        { name: '120 ml', price: 39.90, old: 0, stock: 22 }
      ] }
    },

    /* ── COMBOS ──
       Montados com produtos que já existem no catálogo: `items` guarda os
       ids e o card mostra a foto de cada um. `old` é a soma dos itens
       avulsos, então o selo de economia sai do próprio cálculo.

       ►► CONFIRMAR COM A LOJA: o preço de cada combo foi definido como
          ~10% de desconto sobre a soma dos itens, e o estoque foi estimado
          pelo item mais escasso de cada dupla. Ajustar os dois conforme a
          margem real antes de publicar. */
    {
      // CONFIRMAR preço e estoque
      id: 'combo-hidratacao', name: 'Combo Hidratação Essencial', brand: 'Amo Cosméticos',
      line: 'combos', cat: 'Combos',
      needs: ['ressecados', 'frizz'],
      items: ['shampoo-hidra', 'mascara-nutricao-newhair'],
      price: 69.90, old: 77.80, img: 'assets/produtos/shampoo-belkit.jpeg',
      desc: 'Shampoo e máscara: a dupla da hidratação do banho.',
      about: 'A dupla que resolve o básico bem feito: o shampoo limpa com suavidade e repõe hidratação a cada lavagem, e a máscara de óleo extraordinário nutre sem pesar. Juntos saem mais em conta do que comprar cada um separado.',
      benefits: ['Limpeza suave e nutrição na mesma rotina', 'Fios macios e fáceis de pentear', 'Mais econômico que comprar separado'],
      howTo: 'Lave com o shampoo massageando o couro cabeludo. Retire o excesso de água e aplique a máscara do comprimento às pontas. Deixe agir de 3 a 5 minutos e enxágue.',
      size: 'Shampoo 500 ml · Máscara 300 g', rating: 4.8, pop: 94, stock: 10
    },
    {
      // CONFIRMAR preço e estoque
      id: 'combo-reconstrucao', name: 'Combo Reconstrução Profunda', brand: 'Amo Cosméticos',
      line: 'combos', cat: 'Combos',
      needs: ['danificados', 'quimica'],
      items: ['mascara-reconstrutora', 'oleo-noturno'],
      price: 84.90, old: 94.80, img: 'assets/produtos/mascara-reconstrucao-newhair.webp',
      desc: 'Repõe massa no fio e sela o tratamento à noite.',
      about: 'Para fios que quebram ao pentear: a máscara repõe a massa capilar com aminoácidos e o óleo noturno sela o tratamento enquanto você dorme. A combinação cuida do fio nos dois momentos — no banho e fora dele.',
      benefits: ['Repõe massa e força nos fios fragilizados', 'Tratamento que continua durante a noite', 'Indicado depois de química ou descoloração'],
      howTo: 'Uma vez por semana, aplique a máscara mecha a mecha após o shampoo e deixe agir de 5 a 10 minutos. Nas outras noites, espalhe 3 gotas do óleo do meio às pontas.',
      size: 'Máscara 300 g · Óleo 60 ml', rating: 4.9, pop: 91, stock: 4
    },
    {
      // CONFIRMAR preço e estoque
      id: 'combo-cachos', name: 'Combo Cachos Definidos', brand: 'Amo Cosméticos',
      line: 'combos', cat: 'Combos',
      needs: ['cacheados', 'transicao', 'ressecados'],
      items: ['mascara-se-liberte-bonita', 'oleo-noturno'],
      price: 75.90, old: 84.80, img: 'assets/produtos/mascara-se-liberte-bonita.webp',
      desc: 'Hidrata, define as curvas e controla o frizz.',
      about: 'A máscara da linha ativadora de cachos hidrata e renova as curvas; o óleo noturno nutre e controla o frizz entre as lavagens. Funciona bem também para quem está em transição capilar, cuidando das duas texturas.',
      benefits: ['Curvas definidas e com movimento', 'Menos frizz entre as lavagens', 'Cuida das duas texturas na transição'],
      howTo: 'Após o shampoo, aplique a máscara mecha a mecha e deixe agir de 5 a 10 minutos. Finalize com 2 ou 3 gotas do óleo nos fios úmidos, do meio às pontas.',
      size: 'Máscara 300 g · Óleo 60 ml', rating: 4.8, pop: 87, stock: 4
    },
    {
      // CONFIRMAR preço e estoque
      id: 'combo-liso', name: 'Combo Liso Perfumado', brand: 'Amo Cosméticos',
      line: 'combos', cat: 'Combos',
      needs: ['liso', 'quimica', 'perfume'],
      items: ['mascara-liso-obrigatorio', 'perfume-encanto'],
      price: 77.90, old: 86.80, img: 'assets/produtos/mascara-liso-obrigatorio.webp',
      desc: 'Mantém o liso alinhado e o cheirinho o dia todo.',
      about: 'A máscara com efeito memória prolonga o liso e alinha os fios; o perfume capilar fecha o ritual com um cheirinho que fixa por horas, sem pesar. A dupla que mantém o resultado da progressiva por mais tempo.',
      benefits: ['Prolonga o efeito do alisamento', 'Fios alinhados e brilhantes', 'Perfume que dura o dia todo'],
      howTo: 'Use a máscara uma vez por semana após o shampoo, deixando agir 5 minutos. Borrife o perfume a 20 cm dos fios secos ou úmidos sempre que quiser retocar.',
      size: 'Máscara 300 g · Perfume 120 ml', rating: 4.8, pop: 83, stock: 8
    }
  ];

  /* linha a que uma subcategoria pertence (útil para produtos da API,
     que só trazem a categoria) */
  function lineOfCat(cat) {
    const line = LINES.find((l) => l.subs.includes(cat) || l.name === cat);
    return line ? line.id : '';
  }

  /* ══════════════════════════════════════════════
     INTEGRAÇÃO COM A API (backend Flask)
     Busca produtos reais do banco de dados.
     Não depende de PRODUCTS (estáticos) em nenhum
     momento — são funções isoladas de propósito,
     para que os estáticos possam ser apagados no
     futuro sem exigir nenhuma mudança aqui.

     O transporte (onde fica a URL, como a requisição é feita) está
     todo em js/api.js (window.AmoAPI). Aqui só traduzimos o JSON cru
     da API para o shape que as telas já usam (id/cat/img/desc/...).
     ══════════════════════════════════════════════ */

  /**
   * Converte um produto da LISTAGEM (GET /api/products) para o formato
   * que o frontend já usa em todo lugar (cardHTML, filtros do catálogo
   * etc.). A API usa `slug`/`category`/`main_image_url`/`short_description`;
   * o frontend usa `id`/`cat`/`img`/`desc`.
   */
  function adaptApiProduct(apiProduct) {
    return {
      id: apiProduct.slug,
      name: apiProduct.name,
      brand: apiProduct.brand,
      cat: apiProduct.category,
      // a API agora devolve a linha pronta (slug de product_lines); lineOfCat()
      // vira só um fallback para o raro caso de vir vazio/desconhecido.
      line: apiProduct.line || lineOfCat(apiProduct.category),
      needs: Array.isArray(apiProduct.needs) ? apiProduct.needs : [],
      price: Number(apiProduct.price),
      old: apiProduct.old_price != null ? Number(apiProduct.old_price) : 0,
      img: apiProduct.main_image_url,
      desc: apiProduct.short_description,
      rating: Number(apiProduct.rating),
      pop: apiProduct.popularity,
      stock: apiProduct.stock_quantity,
      // o catálogo público nunca recebe inativo do backend (filtro já cuida disso),
      // mas o admin (produtos-dashboard.js) reaproveita esta mesma função e precisa do campo
      active: apiProduct.is_active !== false
    };
  }

  /**
   * Converte o DETALHE (GET /api/products/<slug>) para o shape completo
   * que a página de produto espera — inclui galeria, benefícios, modo de
   * uso, conteúdo e variantes (achatando o formato da API).
   */
  function adaptApiProductDetail(d) {
    const variants = Array.isArray(d.variants) && d.variants.length
      ? {
          label: d.variants[0].variant_group_label,
          options: d.variants.map((v) => ({
            name: v.name,
            price: Number(v.price),
            old: v.old_price != null ? Number(v.old_price) : 0,
            stock: v.stock_quantity
          }))
        }
      : undefined;

    // Combo: a API devolve os produtos componentes já resolvidos (slug,
    // nome, preço, imagem). O resto do frontend (isCombo/comboItems em
    // Amo) só entende `items` como uma lista de ids — então aqui a gente
    // reduz ao id (slug) de cada componente, do jeito que o front espera.
    const items = Array.isArray(d.items) && d.items.length
      ? d.items.map((i) => i.slug)
      : undefined;

    return {
      id: d.slug,
      name: d.name,
      brand: d.brand,
      cat: d.category,
      line: d.line || lineOfCat(d.category),
      needs: Array.isArray(d.needs) ? d.needs : [],
      price: Number(d.price),
      old: d.old_price != null ? Number(d.old_price) : 0,
      img: d.main_image_url,
      imgs: Array.isArray(d.gallery) ? d.gallery : [],
      desc: d.short_description,
      about: d.full_description || d.short_description,
      benefits: Array.isArray(d.benefits) ? d.benefits : [],
      howTo: d.how_to_use || '',
      size: d.content_size || '',
      rating: Number(d.rating),
      pop: d.popularity,
      stock: d.stock_quantity,
      variants,
      items
    };
  }

  /**
   * Busca a listagem de produtos direto do backend (GET /api/products).
   * Aceita os mesmos filtros do catálogo (cat, q, price_max, sale_only,
   * sort); ignora `page`/`page_size` em `params` porque esta função
   * sempre busca TODAS as páginas e devolve a lista inteira já
   * concatenada — quem decide como paginar na tela (ex.: catalogo.js,
   * que pagina no client com "Mostrar mais") faz isso em cima do
   * array completo, não da paginação da API.
   * Devolve SEMPRE um array (vazio em caso de erro), já adaptado para o
   * shape usado pelo restante do frontend.
   */
  async function fetchRemoteProducts(params, token) {
    if (!window.AmoAPI) { console.error('[Amo] api.js não carregou antes de produtos.js'); return []; }
    const MAX_PAGE_SIZE = 60; // mesmo teto de Config.MAX_PAGE_SIZE no backend (ProductListQuery)
    try {
      const baseParams = Object.assign({}, params, { page_size: MAX_PAGE_SIZE });
      let page = 1;
      let totalPages = 1;
      const all = [];
      do {
        const data = await window.AmoAPI.listProducts(
          Object.assign({}, baseParams, { page }),
          token
        );
        const items = data && Array.isArray(data.items) ? data.items : [];
        all.push(...items);
        totalPages = (data && data.pagination && data.pagination.total_pages) || 1;
        page += 1;
      } while (page <= totalPages);
      return all.map(adaptApiProduct);
    } catch (err) {
      console.error('[Amo] Falha ao buscar produtos da API:', err);
      return [];
    }
  }

  /**
   * Busca o detalhe de UM produto no backend (GET /api/products/<slug>).
   * Devolve o produto adaptado, ou null se não existir / der erro —
   * assim a página de produto pode cair no estático ou no "não encontrado".
   */
  async function fetchRemoteProduct(slug) {
    if (!window.AmoAPI) { console.error('[Amo] api.js não carregou antes de produtos.js'); return null; }
    try {
      const detail = await window.AmoAPI.getProduct(slug);
      return detail ? adaptApiProductDetail(detail) : null;
    } catch (err) {
      if (err.status !== 404) console.error('[Amo] Falha ao buscar produto da API:', err);
      return null;
    }
  }

  /**
   * Converte uma linha da API (GET /api/lines) para o shape que o
   * frontend já usa em LINES: { id, name, blurb, subs: [nomes] }.
   */
  function adaptApiLine(apiLine) {
    return {
      id: apiLine.slug,
      name: apiLine.name,
      blurb: apiLine.blurb || '',
      subs: Array.isArray(apiLine.categories) ? apiLine.categories.map((c) => c.name) : []
    };
  }

  /**
   * Converte uma necessidade da API (GET /api/needs) para o shape que
   * o frontend já usa em NEEDS: { id, name, tone, hint }.
   */
  function adaptApiNeed(apiNeed) {
    return {
      id: apiNeed.slug,
      name: apiNeed.name,
      tone: apiNeed.tone,
      hint: apiNeed.hint || ''
    };
  }

  /**
   * Busca as linhas de produto direto do backend (GET /api/lines).
   * Devolve SEMPRE um array (vazio em caso de erro), já no shape de LINES.
   */
  async function fetchRemoteLines() {
    if (!window.AmoAPI) { console.error('[Amo] api.js não carregou antes de produtos.js'); return []; }
    try {
      const data = await window.AmoAPI.listLines();
      return Array.isArray(data) ? data.map(adaptApiLine) : [];
    } catch (err) {
      console.error('[Amo] Falha ao buscar linhas da API:', err);
      return [];
    }
  }

  /**
   * Busca as necessidades em uso direto do backend (GET /api/needs).
   * Devolve SEMPRE um array (vazio em caso de erro), já no shape de NEEDS.
   */
  async function fetchRemoteNeeds() {
    if (!window.AmoAPI) { console.error('[Amo] api.js não carregou antes de produtos.js'); return []; }
    try {
      const data = await window.AmoAPI.listNeeds();
      return Array.isArray(data) ? data.map(adaptApiNeed) : [];
    } catch (err) {
      console.error('[Amo] Falha ao buscar necessidades da API:', err);
      return [];
    }
  }

  /* ──────────────── helpers ──────────────── */
  const BRL = (n) => 'R$' + (Math.round(n * 100) / 100).toFixed(2).replace('.', ',');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
  const LIKES_KEY = 'amo_likes_v1';           // mesmo do account.js
  const LOW_STOCK = 5;                         // "últimas unidades" a partir daqui
  const WHATSAPP = '5599999999999';            // ►► TROQUE pelo número real (o mesmo do cart.js)

  const find = (id) => PRODUCTS.find((p) => p.id === id) || null;
  const url = (p) => 'produto.html?id=' + encodeURIComponent(p.id);
  const onSale = (p) => !!(p.old && p.old > p.price);
  const off = (p) => (onSale(p) ? Math.round((1 - p.price / p.old) * 100) : 0);
  const stockOf = (p) => (p.variants ? p.variants.options.reduce((s, o) => s + (o.stock || 0), 0) : (p.stock == null ? 99 : p.stock));

  /* ──────────────── combos ────────────────
     Um produto é combo quando tem `items`. O preço cheio de referência é
     `old` (informado) ou, na falta dele, a soma dos itens avulsos. */
  const isCombo = (p) => Array.isArray(p.items) && p.items.length > 0;
  const comboItems = (p) => (isCombo(p) ? p.items.map(find).filter(Boolean) : []);
  const comboFull = (p) => (p.old > 0 ? p.old : comboItems(p).reduce((s, i) => s + i.price, 0));
  const comboSave = (p) => Math.max(0, comboFull(p) - p.price);

  /* produto atende a uma necessidade (ids em NEEDS) */
  const matchesNeed = (p, need) => !need || (Array.isArray(p.needs) && p.needs.includes(need));

  function likedNames() {
    try { const a = JSON.parse(localStorage.getItem(LIKES_KEY)); return Array.isArray(a) ? a.map((x) => x.name) : []; }
    catch (e) { return []; }
  }

  /* ──────────────── O CARD (moldura simples) ────────────────
     Mantém as classes .pcard-* porque cart.js e account.js
     leem nome, marca, preço e foto por elas. */
  /* tira com a foto e o nome de cada item do combo (só para combos) */
  function comboStripHTML(p) {
    const items = comboItems(p);
    if (!items.length) return '';
    return `
      <ul class="pcard-combo" aria-label="Itens deste combo">
        ${items.map((i) => `
          <li class="pcard-combo-item">
            <span class="pcard-combo-thumb"><img src="${esc(i.img)}" alt="" loading="lazy" draggable="false"></span>
            <span class="pcard-combo-name">${esc(i.name)}</span>
          </li>`).join('')}
      </ul>`;
  }

  function cardHTML(p, opts) {
    opts = opts || {};
    const sale = onSale(p);
    const out = stockOf(p) <= 0;
    const combo = isCombo(p);
    const fav = (opts.liked || likedNames()).includes(p.name);
    /* Selos empilhados no canto. Posição no ranking e desconto podem
       aparecer juntos — antes um escondia o outro e a numeração do
       "mais vendidos" saía furada (Nº 2, Nº 4…). */
    const selos = [];
    if (out) {
      selos.push('<span class="pcard-tag pcard-tag--out">Esgotado</span>');
    } else {
      if (opts.rank) selos.push(`<span class="pcard-tag">Nº ${opts.rank}</span>`);
      if (combo && comboSave(p) > 0) selos.push(`<span class="pcard-tag pcard-tag--combo">Economize ${BRL(comboSave(p))}</span>`);
      else if (sale) selos.push(`<span class="pcard-tag pcard-tag--sale">-${off(p)}%</span>`);
    }
    const tag = selos.length ? `<div class="pcard-tags">${selos.join('')}</div>` : '';

    /* no combo, a tira de itens ocupa o lugar da descrição: diz mais com o
       mesmo espaço e mantém a altura do card igual à das outras vitrines */
    const middle = combo
      ? comboStripHTML(p)
      : (opts.noDesc ? '' : `<p class="pcard-desc">${esc(p.desc)}</p>`);

    return `
      <article class="pcard${sale ? ' pcard--sale' : ''}${out ? ' pcard--out' : ''}${combo ? ' pcard--combo' : ''}" data-id="${esc(p.id)}" data-cat="${esc(p.cat)}">
        <div class="pcard-media">
          <img src="${esc(p.img)}" alt="${esc(p.name)}" loading="lazy" draggable="false">
          ${tag}
          <button class="pcard-fav${fav ? ' is-fav' : ''}" type="button" aria-label="Favoritar ${esc(p.name)}" aria-pressed="${fav}"><svg class="ico" viewBox="0 0 24 24"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg></button>
        </div>
        <div class="pcard-body">
          <span class="pcard-brand">${esc(p.brand)}</span>
          <h3 class="pcard-name"><a class="pcard-link" href="${url(p)}">${esc(p.name)}</a></h3>
          ${middle}
          <div class="pcard-foot">
            <span class="pcard-price"><span class="now">${BRL(p.price)}</span>${sale ? `<span class="old">${BRL(p.old)}</span>` : ''}</span>
            <button class="pcard-add" type="button" aria-label="Adicionar ${esc(p.name)} à sacola"${out ? ' disabled' : ''}><svg class="ico" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>
          </div>
        </div>
      </article>`;
  }

  /* ══════════════════════════════════════════════
     PRATELEIRA DE COMBOS (landing)
     Marcação própria, diferente do card comum. Cada combo tem:
       · uma bandeja com os produtos lado a lado, em molduras simples;
       · entre eles, o botão "+" de comparação;
       · o nome, os itens e o bloco de preço, que tem DOIS estados
         empilhados na mesma célula do grid (a altura do card não muda):
           - combo:     preço do combo, preço cheio riscado e a economia;
           - separados: a notinha com o preço de cada produto e a soma,
                        sem desconto nenhum — é o que o "+" mostra.
     Estilos em css/combos.css; o clique do "+" é tratado em
     alternarComparacao(), mais abaixo.
     ══════════════════════════════════════════════ */

  /* um produto do combo dentro da bandeja */
  function comboProdHTML(i) {
    return `
            <figure class="combo-prod">
              <img src="${esc(i.img)}" alt="${esc(i.name)}" loading="lazy" decoding="async" draggable="false">
            </figure>`;
  }

  /* a linha que interliga os dois produtos — vive atrás do botão central.
     São duas metades: ao comparar, cada uma recua para o seu produto e o
     traço vertical "corta" a ligação no meio. Só entra quando há comparação. */
  function comboWireHTML() {
    return `
            <span class="combo-wire" aria-hidden="true">
              <i class="combo-wire-half combo-wire-half--left"></i>
              <i class="combo-wire-half combo-wire-half--right"></i>
              <i class="combo-cut"></i>
            </span>`;
  }

  /* o nó central sobre a linha: botão de comparação quando há o que comparar,
     senão só o sinal "+", decorativo. A tesoura convida a "cortar" a ligação;
     ao comparar vira o elo de "voltar a juntar". */
  function comboPlusHTML(p, comparavel) {
    if (!comparavel) return '<span class="combo-plus" aria-hidden="true">+</span>';
    return `
            <button class="combo-plus" type="button" data-combo-compare aria-pressed="false"
                    aria-controls="combo-precos-${esc(p.id)}"
                    aria-label="Comparar com o preço dos produtos separados">
              <span class="combo-plus-ico" aria-hidden="true">
                <svg class="combo-plus-glyph combo-plus-glyph--cut" viewBox="0 0 24 24">
                  <circle cx="6" cy="6" r="2.6"/><circle cx="6" cy="18" r="2.6"/>
                  <path d="M20 4 8.4 15.6M14.6 14.4 20 20M8.4 8.4 12 12"/>
                </svg>
                <svg class="combo-plus-glyph combo-plus-glyph--join" viewBox="0 0 24 24">
                  <path d="M9.5 13.5a4 4 0 0 0 6 .4l2.6-2.6a4 4 0 0 0-5.6-5.6l-1.3 1.2"/>
                  <path d="M14.5 10.5a4 4 0 0 0-6-.4L5.9 12.7a4 4 0 0 0 5.6 5.6l1.3-1.2"/>
                </svg>
              </span>
              <span class="combo-plus-txt" aria-hidden="true">comparar</span>
            </button>`;
  }

  /* avaliação compacta (estrela + nota) ao lado do nome do combo */
  function comboRatingHTML(p) {
    if (!p.rating) return '';
    const nota = p.rating.toFixed(1).replace('.', ',');
    return `
          <span class="combo-rating" aria-label="Avaliação ${nota} de 5">
            <svg class="ico ico-fill" aria-hidden="true"><use href="#i-star"/></svg>${nota}
          </span>`;
  }

  /* "o que vem no combo": marca, nome e tamanho de cada item. A coluna de
     preço fica reservada e só é revelada (fade) quando a cliente compara,
     então o layout não salta. */
  function comboContentsHTML(itens) {
    const linhas = itens.map((i) => `
            <li class="combo-content">
              <span class="combo-content-txt">
                <span class="combo-content-name">${esc(i.name)}</span>
                <span class="combo-content-meta">${esc(i.brand)}${i.size ? ' · ' + esc(i.size) : ''}</span>
              </span>
              <span class="combo-content-price">${BRL(i.price)}</span>
            </li>`).join('');
    return `
          <ul class="combo-contents" aria-label="Produtos do combo">${linhas}
          </ul>`;
  }

  function comboShelfHTML(p) {
    const itens = comboItems(p);
    const out = stockOf(p) <= 0;
    const save = comboSave(p);
    const cheio = comboFull(p);
    /* a soma usa os mesmos preços que a lista mostra, para a conta fechar
       aos olhos da cliente; só compara quando todos os itens foram achados */
    const soma = itens.reduce((s, i) => s + i.price, 0);
    const comparavel = save > 0 && itens.length > 1 && itens.length === p.items.length;
    const pct = cheio > 0 ? Math.round((save / cheio) * 100) : 0;

    const wire = comparavel ? comboWireHTML() : '';
    const bandeja = itens.map((i, n) => (n ? comboPlusHTML(p, comparavel) : '') + comboProdHTML(i)).join('');

    return `
      <article class="combo-item${out ? ' is-out' : ''}${comparavel ? ' is-comparable' : ''}" data-id="${esc(p.id)}">
        <div class="combo-tray">
          <div class="combo-stage">${wire}${bandeja}</div>
        </div>

        <div class="combo-info">
          <div class="combo-head">
            <h3 class="combo-name"><a class="combo-link" href="${url(p)}">${esc(p.name)}</a></h3>
            ${comboRatingHTML(p)}
          </div>
          ${p.desc ? `<p class="combo-desc">${esc(p.desc)}</p>` : ''}

          ${comboContentsHTML(itens)}

          <div class="combo-prices" id="combo-precos-${esc(p.id)}" aria-live="polite">
            <div class="combo-state combo-state--pack">
              <p class="combo-price">
                <span class="combo-price-label">No combo</span>
                <span class="now">${BRL(p.price)}</span>
                ${save > 0 ? `<s class="old">${BRL(cheio)} separados</s>` : ''}
              </p>
              ${save > 0 ? `<span class="combo-save">Economize ${BRL(save)}${pct ? ` <b>· ${pct}%</b>` : ''}</span>` : ''}
            </div>
            ${comparavel ? `
            <div class="combo-state combo-state--split">
              <p class="combo-price">
                <span class="combo-price-label">Comprando separado</span>
                <span class="now">${BRL(soma)}</span>
              </p>
              <span class="combo-split-hint">Preço de cada produto acima</span>
            </div>` : ''}
          </div>

          <button class="combo-add" type="button"${out ? ' disabled' : ''}
                  data-cart-add data-id="${esc(p.id)}" data-name="${esc(p.name)}"
                  data-brand="${esc(p.brand)}" data-price="${BRL(p.price)}"
                  data-old="${save > 0 ? BRL(cheio) : ''}" data-img="${esc(p.img)}">
            <span class="combo-add-txt">${out ? 'Esgotado' : 'Levar o combo'}</span>
            ${out ? '' : '<svg class="ico"><use href="#i-arrow"/></svg>'}
          </button>
        </div>
      </article>`;
  }

  /* desenha a prateleira em [data-combos] e devolve quantos combos entraram */
  function renderCombos() {
    const alvo = document.querySelector('[data-combos]');
    if (!alvo) return 0;
    const lista = lists.combos();
    alvo.innerHTML = lista.map(comboShelfHTML).join('');
    alvo.dataset.total = String(lista.length);
    if (window.AmoCart && window.AmoCart.wire) window.AmoCart.wire();
    return lista.length;
  }

  function renderInto(el, list, opts) {
    if (!el) return;
    const liked = likedNames();
    el.innerHTML = list.map((p, i) => cardHTML(p, Object.assign({ liked }, opts, opts && opts.ranked ? { rank: i + 1 } : {}))).join('');
    if (window.AmoCart && window.AmoCart.wire) window.AmoCart.wire();
  }

  /* listas prontas.
     Combos ficam de fora de "mais vendidos" e "em oferta": eles têm vitrine
     própria, e repetir o mesmo item em duas faixas seguidas só polui a home. */
  const avulso = (p) => !isCombo(p) && stockOf(p) > 0;
  const lists = {
    'mais-vendidos': () => PRODUCTS.filter(avulso).sort((a, b) => b.pop - a.pop),
    'ofertas': () => PRODUCTS.filter((p) => avulso(p) && onSale(p)).sort((a, b) => off(b) - off(a)),
    'combos': () => PRODUCTS.filter((p) => isCombo(p) && stockOf(p) > 0).sort((a, b) => b.pop - a.pop),
    'lancamentos': () => PRODUCTS.slice().reverse()
  };

  /* <div class="prod-grid" data-vitrine="mais-vendidos" data-limit="15"></div>
     em qualquer página vira uma vitrine automática.

     `need` (opcional) é o id de uma necessidade em NEEDS: passando um valor,
     todas as vitrines da página são refiltradas. Cada vitrine guarda em
     data-total quantos produtos sobraram, para o vitrines.js decidir se
     mostra o card "ver mais" e se esconde a faixa vazia. */
  function renderVitrines(need) {
    document.querySelectorAll('[data-vitrine]').forEach((el) => {
      const kind = el.dataset.vitrine;
      if (!lists[kind]) return;
      const limit = parseInt(el.dataset.limit, 10) || 4;
      const list = lists[kind]().filter((p) => matchesNeed(p, need));
      /* a numeração "Nº 1, Nº 2…" só faz sentido no ranking completo */
      renderInto(el, list.slice(0, limit), { ranked: kind === 'mais-vendidos' && !need });
      el.dataset.rendered = '1';
      el.dataset.total = String(list.length);
    });
  }

  /* coração: se nenhum outro script tratou o clique (script.js
     liga só os cards que já existiam), alterna aqui */
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.pcard-fav');
    if (!btn) return;
    e.preventDefault();
    btn.classList.toggle('is-fav');
  });
  // mantém aria-pressed em dia, venha o clique de onde vier
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.pcard-fav');
    if (btn) setTimeout(() => btn.setAttribute('aria-pressed', btn.classList.contains('is-fav')), 0);
  }, true);

  /* Botão "+" da prateleira de combos: liga e desliga a comparação.
     Ligado, o combo troca o preço com desconto pela notinha dos produtos
     separados (preço cheio, sem economia); desligado, volta ao combo.
     Os dois estados já estão no HTML — aqui só se marca qual aparece. */
  const CORTE_MS = 560;

  /* dispara o "corte" uma única vez, em qualquer sentido: reinicia a animação
     forçando reflow e tira a classe quando ela termina */
  function dispararCorte(item) {
    item.classList.remove('is-cutting');
    void item.offsetWidth;
    item.classList.add('is-cutting');
    clearTimeout(item._corteTimer);
    item._corteTimer = setTimeout(() => item.classList.remove('is-cutting'), CORTE_MS);
  }

  function alternarComparacao(btn) {
    const item = btn.closest('.combo-item');
    if (!item) return;
    const comparando = item.classList.toggle('is-comparing');
    btn.setAttribute('aria-pressed', String(comparando));
    btn.setAttribute('aria-label', comparando
      ? 'Voltar ao preço do combo'
      : 'Comparar com o preço dos produtos separados');
    const txt = btn.querySelector('.combo-plus-txt');
    if (txt) txt.textContent = comparando ? 'voltar' : 'comparar';
    dispararCorte(item);
  }

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-combo-compare]');
    if (btn) alternarComparacao(btn);
  });

  /* ══════════════════════════════════════════════
     JANELA DE DESTAQUE DA FOTO (LIGHTBOX)
     Clicar numa foto de produto da prateleira abre uma janela central com a
     imagem em destaque e as fotos do combo num carrossel de miniaturas.
     Estilos em css/combos.css.
     ══════════════════════════════════════════════ */

  let lbEl = null;        // o elemento da janela (criado uma vez, sob demanda)
  let lbItens = [];       // os produtos do combo aberto, na ordem da bandeja
  let lbRetorno = null;   // para quem devolver o foco ao fechar

  /* cria a janela uma única vez e devolve o elemento */
  function garantirLightbox() {
    if (lbEl) return lbEl;
    lbEl = document.createElement('div');
    lbEl.className = 'combo-lightbox';
    lbEl.setAttribute('aria-hidden', 'true');
    lbEl.innerHTML = `
      <div class="combo-lb-backdrop" data-lb-close></div>
      <div class="combo-lb-dialog" role="dialog" aria-modal="true" aria-label="Fotos do combo">
        <button class="combo-lb-close" type="button" data-lb-close aria-label="Fechar janela">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
        <figure class="combo-lb-stage">
          <img class="combo-lb-img" alt="" draggable="false">
          <figcaption class="combo-lb-caption"></figcaption>
        </figure>
        <div class="combo-lb-thumbs" role="group" aria-label="Imagens do combo"></div>
      </div>`;
    document.body.appendChild(lbEl);

    lbEl.addEventListener('click', (e) => {
      if (e.target.closest('[data-lb-close]')) { fecharLightbox(); return; }
      const t = e.target.closest('[data-lb-idx]');
      if (t) selecionarFoto(parseInt(t.dataset.lbIdx, 10));
    });
    return lbEl;
  }

  /* troca a foto em destaque e marca a miniatura ativa */
  function selecionarFoto(idx) {
    const item = lbItens[idx];
    if (!lbEl || !item) return;
    const img = lbEl.querySelector('.combo-lb-img');
    img.src = item.img;
    img.alt = item.name;
    lbEl.querySelector('.combo-lb-caption').textContent = item.name;
    lbEl.querySelectorAll('.combo-lb-thumb').forEach((b, n) => {
      const ativo = n === idx;
      b.classList.toggle('is-active', ativo);
      b.setAttribute('aria-current', ativo ? 'true' : 'false');
    });
  }

  function abrirLightbox(itens, idx) {
    if (!itens || !itens.length) return;
    lbItens = itens;
    lbRetorno = document.activeElement;
    const el = garantirLightbox();
    el.querySelector('.combo-lb-thumbs').innerHTML = itens.map((i, n) => `
      <button class="combo-lb-thumb" type="button" data-lb-idx="${n}" aria-label="Ver ${esc(i.name)}">
        <img src="${esc(i.img)}" alt="" loading="lazy" draggable="false">
      </button>`).join('');
    selecionarFoto(idx || 0);
    el.classList.add('is-open');
    el.setAttribute('aria-hidden', 'false');
    document.documentElement.classList.add('lb-lock');
    el.querySelector('.combo-lb-close').focus();
  }

  function fecharLightbox() {
    if (!lbEl) return;
    lbEl.classList.remove('is-open');
    lbEl.setAttribute('aria-hidden', 'true');
    document.documentElement.classList.remove('lb-lock');
    if (lbRetorno && lbRetorno.focus) lbRetorno.focus();
  }

  /* abre a janela ao clicar numa foto da prateleira de combos */
  document.addEventListener('click', (e) => {
    const fig = e.target.closest('.combo-stage .combo-prod');
    if (!fig) return;
    const item = fig.closest('.combo-item');
    const p = item && find(item.dataset.id);
    const itens = p ? comboItems(p) : [];
    if (!itens.length) return;
    e.preventDefault();
    /* a posição da foto clicada define qual abre em destaque */
    const figs = Array.from(item.querySelectorAll('.combo-stage .combo-prod'));
    abrirLightbox(itens, Math.max(0, figs.indexOf(fig)));
  });

  /* Esc fecha a janela */
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && lbEl && lbEl.classList.contains('is-open')) fecharLightbox();
  });

  /* ══════════════════════════════════════════════
     QUERIDINHOS DA SEMANA (landing)
     Palco e seletor são montados aqui, a partir da base única — o HTML
     guarda só a estrutura vazia. Assim o preço, a nota, os benefícios e o
     estoque nunca saem do lugar em relação ao resto do site.
     ══════════════════════════════════════════════ */

  /* ►► A CURADORIA DA SEMANA: troque os ids abaixo, na ordem de exibição. ◄◄ */
  const QUERIDINHOS = ['kit-newhair', 'perfume-encanto', 'oleo-noturno', 'shampoo-hidra'];

  const favList = () => QUERIDINHOS.map(find).filter(Boolean);

  /* estrelas cheias até a nota, vazias no resto */
  function starsHTML(rating) {
    const full = Math.round(Math.max(0, Math.min(5, rating || 0)));
    let out = '';
    for (let i = 0; i < 5; i++) {
      out += `<svg class="ico ico-fill${i < full ? '' : ' is-empty'}"><use href="#i-star"/></svg>`;
    }
    return out;
  }

  /* Rótulo de urgência tirado do estoque real — nada de porcentagem
     inventada. Abaixo de LOW_STOCK mostra quantas unidades sobraram. */
  function urgencyLabel(p) {
    const s = stockOf(p);
    if (s <= LOW_STOCK) return 'Últimas ' + s + (s === 1 ? ' unidade' : ' unidades');
    if (p.pop >= 90) return 'Queridinho das clientes';
    if (p.pop >= 80) return 'Muito procurado';
    return 'Em alta esta semana';
  }

  /* botões do seletor: só o id viaja no HTML, o resto é lido da base */
  function favPickHTML(p, i) {
    const on = i === 0;
    return `
      <button class="fav-pick${on ? ' is-active' : ''}" type="button" role="tab"
              id="favTab${i}" data-id="${esc(p.id)}"
              aria-selected="${on}" aria-current="${on}"
              aria-controls="favMain" tabindex="${on ? '0' : '-1'}">
        <span class="fav-pick-thumb"><img src="${esc(p.img)}" alt="" loading="lazy" draggable="false"></span>
        <span class="fav-pick-txt"><b>${esc(p.name)}</b><i>${BRL(p.price)}</i></span>
        <span class="fav-pick-bar"><span></span></span>
      </button>`;
  }

  /* preenche o palco com um produto. `rank` é a posição na curadoria. */
  function renderFavStage(p, rank) {
    if (!p) return;
    const byId = (id) => document.getElementById(id);
    const setText = (id, v) => { const el = byId(id); if (el) el.textContent = v; };
    const setOpt = (id, v) => { const el = byId(id); if (el) { el.textContent = v; el.hidden = !v; } };

    const img = byId('favImg');
    if (img) { img.src = p.img; img.alt = p.name; }

    setText('favRank', 'Nº ' + rank);
    setText('favBrand', p.brand);
    setText('favName', p.name);
    setText('favDesc', p.about || p.desc);
    setText('favNow', BRL(p.price));
    setOpt('favOld', onSale(p) ? BRL(p.old) : '');
    setOpt('favSave', onSale(p) ? '-' + off(p) + '%' : '');

    const nota = String(p.rating).replace('.', ',');
    const stars = byId('favStars');
    if (stars) {
      stars.innerHTML = starsHTML(p.rating);
      stars.setAttribute('aria-label', `Nota ${nota} de 5`);
    }
    setText('favNota', nota);

    const perks = byId('favPerks');
    if (perks) {
      perks.innerHTML = (p.benefits || []).map((b) =>
        `<li><span class="perk-ico"><svg class="ico"><use href="#i-check"/></svg></span><span>${esc(b)}</span></li>`
      ).join('');
    }

    /* barra de procura: usa a popularidade, que é dado real da base */
    const pop = Math.max(0, Math.min(100, p.pop || 0));
    setText('favSoldLabel', urgencyLabel(p));
    setText('favSoldPct', pop + '%');
    const fill = byId('favSoldFill');
    if (fill) {
      fill.dataset.fill = String(pop);
      fill.style.width = '0%';
      requestAnimationFrame(() => { fill.style.width = pop + '%'; });
    }

    const link = byId('favLink');
    if (link) link.href = url(p);
  }

  /* monta o seletor e já deixa o palco com o primeiro produto */
  function renderQueridinhos() {
    const picks = document.getElementById('favPicks');
    if (!picks) return;
    const list = favList();
    if (!list.length) return;
    picks.innerHTML = list.map(favPickHTML).join('');
    renderFavStage(list[0], 1);
  }

  /* ──────────────── API PÚBLICA ──────────────── */
  window.AMO_PRODUCTS = PRODUCTS; // ainda só os estáticos — script.js e produto.js seguem lendo isto sem mudança
  window.Amo = {
    BRL, esc, find, url, onSale, off, stockOf, LOW_STOCK, WHATSAPP, cardHTML, renderInto, lists, likedNames,
    get LINES() { return LINES; }, // getters: LINES/NEEDS são reatribuídas após o fetch (ver loadTaxonomy)
    get NEEDS() { return NEEDS; }, // um objeto espalhado congelaria o array vazio inicial
    lineOfCat,
    isCombo, comboItems, comboFull, comboSave,        // combos
    comboShelfHTML, renderCombos,                     // prateleira de combos
    matchesNeed,                                      // usado por renderVitrines
    renderVitrines,
    favList, renderFavStage, urgencyLabel, starsHTML, // Queridinhos
    fetchRemoteProducts, // ►► catalogo.js: puxa a lista real do banco (GET /api/products)
    fetchRemoteProduct,  // ►► produto.js: puxa o detalhe real do banco (GET /api/products/<slug>)
    fetchRemoteLines,    // ►► puxa as linhas do banco (GET /api/lines)
    fetchRemoteNeeds,    // ►► puxa as necessidades do banco (GET /api/needs)
    whenReady: () => boot()   // ►► aguarda LINES/NEEDS estarem prontas (reais ou fallback), sem duplicar fetch
  };

  /**
   * Busca LINES e NEEDS no backend antes do primeiro desenho da página.
   * Precisa rodar antes de qualquer render que dependa delas (lineOfCat,
   * renderLines, renderNeeds em catalogo.js etc.).
   *
   * Se a API falhar ou devolver lista vazia, cai no fallback estático
   * mínimo (LINES_FALLBACK/NEEDS_FALLBACK) em vez de deixar a home sem
   * nenhuma linha/categoria para navegar.
   */
  async function loadTaxonomy() {
    const [lines, needs] = await Promise.all([fetchRemoteLines(), fetchRemoteNeeds()]);
    LINES = lines.length ? lines : LINES_FALLBACK;
    NEEDS = needs.length ? needs : NEEDS_FALLBACK;
    if (!lines.length) console.warn('[Amo] /api/lines indisponível ou vazio — usando fallback estático de linhas.');
  }

  // vitrines já presentes no HTML acima deste <script> renderizam na hora,
  // antes do script.js/account.js, para que eles enxerguem os cards.
  function desenharTudo() {
    renderVitrines();
    renderQueridinhos();
    renderCombos();
    /* avisa o vitrines.js que os cards já estão no DOM: ele reavalia quais
       faixas esconder (as realmente vazias) e remede a rolagem. Sem este
       aviso, como o desenho é assíncrono, as faixas eram escondidas antes
       de os produtos chegarem e nunca voltavam. */
    document.dispatchEvent(new CustomEvent('amo:vitrines'));
  }

  /* Promise única do boot: qualquer arquivo que precise que LINES/NEEDS
     já estejam resolvidas (reais ou fallback) pode usar Amo.whenReady()
     em vez de repetir fetchRemoteLines/fetchRemoteNeeds por conta própria. */
  let bootPromise = null;

  function boot() {
    if (bootPromise) return bootPromise;   // evita rodar o boot duas vezes
    bootPromise = loadTaxonomy().then(desenharTudo);
    return bootPromise;
  }

  boot();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
})();