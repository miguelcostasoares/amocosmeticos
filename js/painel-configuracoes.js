/**
 * painel-configuracoes.js — Amo Cosméticos · Painel
 * ----------------------------------------------------------------------------
 * Tela de Configurações do administrador: interface, vendas, estoque,
 * notificações e financeiro. As preferências são salvas em localStorage
 * (chave "amo_painel_config"), a mesma lida por tema.js e pelo painel.
 *
 * Arquitetura pensada para o backend: toda gravação passa por persistir(),
 * o único ponto onde, no futuro, entra um PUT /api/admin/settings. Enquanto
 * não existe esse endpoint, as preferências valem no navegador do admin.
 *
 * Ligações ao vivo já ativas: tema, tamanho de fonte (via AmoTema) e os
 * indicadores da visão geral (lidos pelo dashboard.js). As demais regras
 * ficam salvas e disponíveis em window.AmoConfig para o painel consumir.
 */
(function () {
  'use strict';

  var CHAVE = 'amo_painel_config';
  var $ = function (sel, ctx) { return (ctx || document).querySelector(sel); };
  var $$ = function (sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); };

  /* ════════════════ Padrões (ponto de partida de uma loja nova) ════════════════ */
  var PADROES = {
    interface: {
      tema: 'sistema',
      fonte: 'padrao',
      moeda: 'simbolo',           // R$ 1.234,56
      data: 'dd/mm/aaaa',
      paginaInicial: 'dashboard',
      itensPorTabela: 10,
      densidade: 'confortavel',
      indicadores: ['monthRevenue', 'salesToday', 'avgTicket', 'pendingOrders', 'profit', 'stockAlerts']
    },
    vendas: {
      formasPagamento: ['Pix', 'Cartão de crédito', 'Cartão de débito', 'Dinheiro', 'Boleto'],
      descontoMaximo: 15,
      exigirAutorizacao: true,
      autorizarAcimaDe: 10,
      numeracaoAutomatica: true,
      prefixoVenda: 'AMO-',
      proximoNumero: 1001,
      emitirComprovante: true,
      formatoComprovante: 'ambos',
      prazoCancelamento: 2,
      cancelamentoCliente: false,
      prazoTroca: 7,
      aceitarDevolucao: true,
      fechamentoCaixa: 'diario',
      conferenciaCega: true,
      metasAtivas: true,
      metaMensal: 45000,
      venderSemEstoque: false
    },
    estoque: {
      minimoPadrao: 5,
      alertaBaixo: true,
      diasParado: 60,
      controleValidade: true,
      alertaValidadeDias: 30,
      controleLote: false,
      estoqueNegativo: false,
      reservaProdutos: true,
      reservaExpiraHoras: 24,
      locais: ['Loja física', 'Estoque central'],
      motivosAjuste: ['Quebra', 'Perda', 'Vencimento', 'Inventário', 'Devolução'],
      inventarioFrequencia: 'trimestral',
      bloquearDuranteInventario: true
    },
    notificacoes: {
      estoqueBaixo:            { dashboard: true,  email: true,  whatsapp: false },
      estoqueEsgotado:         { dashboard: true,  email: true,  whatsapp: false },
      proximoVencimento:       { dashboard: true,  email: false, whatsapp: false },
      novoPedidoOnline:        { dashboard: true,  email: true,  whatsapp: true  },
      aguardandoPagamento:     { dashboard: true,  email: false, whatsapp: false },
      pedidoAtrasado:          { dashboard: true,  email: true,  whatsapp: false },
      metaAtingida:            { dashboard: true,  email: true,  whatsapp: false },
      quedaVendas:             { dashboard: true,  email: false, whatsapp: false },
      novoCliente:             { dashboard: true,  email: false, whatsapp: false },
      clienteImportanteInativo:{ dashboard: true,  email: true,  whatsapp: false }
    },
    financeiro: {
      moedaPadrao: 'BRL',
      taxasCartao: [
        { rotulo: 'Crédito à vista', taxa: 3.19 },
        { rotulo: 'Crédito parcelado', taxa: 4.49 },
        { rotulo: 'Débito', taxa: 1.99 }
      ],
      taxasPlataforma: [
        { rotulo: 'Mercado Pago', taxa: 4.99 },
        { rotulo: 'PagSeguro', taxa: 4.50 }
      ],
      categoriasDespesa: ['Fornecedores', 'Aluguel', 'Marketing', 'Folha', 'Embalagens', 'Impostos'],
      contas: [
        { nome: 'Caixa da loja', tipo: 'Dinheiro' },
        { nome: 'Conta corrente', tipo: 'Banco' },
        { nome: 'Pix', tipo: 'Digital' }
      ],
      metasFinanceiras: true,
      metaLucroMensal: 18000,
      regimeFluxo: 'caixa',
      projecaoFluxo: true,
      verCustos: true,
      verLucros: true,
      alertaDespesa: true,
      alertaDespesaValor: 20000
    }
  };

  /* Catálogo da matriz de notificações (rótulos legíveis, agrupados). */
  var NOTIF_GRUPOS = [
    { titulo: 'Estoque', itens: [
      ['estoqueBaixo', 'Produto com estoque baixo'],
      ['estoqueEsgotado', 'Produto esgotado'],
      ['proximoVencimento', 'Produto próximo do vencimento']
    ]},
    { titulo: 'Pedidos', itens: [
      ['novoPedidoOnline', 'Novo pedido online'],
      ['aguardandoPagamento', 'Pedido aguardando pagamento'],
      ['pedidoAtrasado', 'Pedido atrasado']
    ]},
    { titulo: 'Vendas', itens: [
      ['metaAtingida', 'Meta de vendas atingida'],
      ['quedaVendas', 'Queda nas vendas']
    ]},
    { titulo: 'Clientes', itens: [
      ['novoCliente', 'Novo cliente cadastrado'],
      ['clienteImportanteInativo', 'Cliente importante sem comprar há muito tempo']
    ]}
  ];
  var NOTIF_CANAIS = [['dashboard', 'Dashboard'], ['email', 'E-mail'], ['whatsapp', 'WhatsApp']];

  var ICONE_X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  var ICONE_MAIS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  var ICONE_CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>';

  /* ════════════════ Estado (padrões + o que estiver salvo) ════════════════ */
  function clonar(obj) { return JSON.parse(JSON.stringify(obj)); }
  function lerSalvo() {
    try { return JSON.parse(localStorage.getItem(CHAVE)) || {}; } catch (e) { return {}; }
  }
  /* Mescla raso por grupo: mantém chaves novas dos padrões e respeita o salvo. */
  function mesclar(base, extra) {
    var saida = clonar(base);
    Object.keys(extra || {}).forEach(function (grupo) {
      if (saida[grupo] && typeof saida[grupo] === 'object' && !Array.isArray(saida[grupo])) {
        Object.keys(extra[grupo]).forEach(function (k) { saida[grupo][k] = extra[grupo][k]; });
      } else {
        saida[grupo] = extra[grupo];
      }
    });
    return saida;
  }

  var estado = mesclar(PADROES, lerSalvo());

  function obter(caminho) {
    var partes = caminho.split('.');
    var ref = estado;
    for (var i = 0; i < partes.length; i++) {
      if (ref == null) return undefined;
      ref = ref[partes[i]];
    }
    return ref;
  }
  function definir(caminho, valor) {
    var partes = caminho.split('.');
    var ref = estado;
    for (var i = 0; i < partes.length - 1; i++) {
      if (ref[partes[i]] == null) ref[partes[i]] = {};
      ref = ref[partes[i]];
    }
    ref[partes[partes.length - 1]] = valor;
  }

  /* ════════════════ Persistência + status de salvamento ════════════════ */
  var timerSalvar = null;
  function definirStatus(estadoPill, texto) {
    var pill = $('#saveState');
    if (!pill) return;
    pill.dataset.state = estadoPill;
    pill.textContent = texto;
  }
  function gravarAgora() {
    try {
      localStorage.setItem(CHAVE, JSON.stringify(estado));
      definirStatus('saved', 'Alterações salvas');
      window.setTimeout(function () {
        var pill = $('#saveState');
        if (pill && pill.dataset.state === 'saved') definirStatus('idle', 'Tudo salvo');
      }, 1800);
    } catch (e) {
      definirStatus('saving', 'Não foi possível salvar');
    }
  }
  /* Único ponto de gravação — aqui entraria o PUT /api/admin/settings no futuro. */
  function persistir() {
    definirStatus('saving', 'Salvando…');
    window.clearTimeout(timerSalvar);
    timerSalvar = window.setTimeout(gravarAgora, 400);
  }

  /* Aplica ao vivo o que depende de preferência imediata.
     Tema e fonte gravam já (síncrono), porque o AmoTema lê do localStorage —
     não dá para esperar o persistir() com debounce. */
  function aplicarAoVivo(caminho) {
    if (caminho === 'interface.tema' || caminho === 'interface.fonte') {
      try { localStorage.setItem(CHAVE, JSON.stringify(estado)); } catch (e) { /* ignore */ }
      if (window.AmoTema && window.AmoTema.aplicar) window.AmoTema.aplicar();
    }
  }

  /* ════════════════ Ligação genérica de [data-cfg] ════════════════ */
  function hidratarCampo(el) {
    var caminho = el.getAttribute('data-cfg');
    var valor = obter(caminho);
    var tipo = (el.type || '').toLowerCase();

    if (tipo === 'checkbox') {
      el.checked = !!valor;
    } else if (tipo === 'radio') {
      el.checked = (el.value === String(valor));
    } else {
      if (valor != null) el.value = valor;
    }
  }
  function ligarCampo(el) {
    var caminho = el.getAttribute('data-cfg');
    var tipo = (el.type || '').toLowerCase();

    el.addEventListener('change', function () {
      var valor;
      if (tipo === 'checkbox') valor = el.checked;
      else if (tipo === 'radio') { if (!el.checked) return; valor = el.value; }
      else if (tipo === 'number') valor = el.hasAttribute('data-int') ? parseInt(el.value || '0', 10) : parseFloat(el.value || '0');
      else valor = el.value;

      definir(caminho, valor);
      persistir();
      aplicarAoVivo(caminho);
    });
  }

  function hidratarELigarCampos() {
    $$('[data-cfg]').forEach(function (el) {
      // Widgets dinâmicos têm data-cfg mas são tratados à parte.
      if (el.hasAttribute('data-widget')) return;
      hidratarCampo(el);
      ligarCampo(el);
    });
  }

  /* ════════════════ Widget: campo de etiquetas (listas simples) ════════════════ */
  function montarTags(container) {
    var caminho = container.getAttribute('data-cfg');
    var placeholder = container.getAttribute('data-placeholder') || 'Adicionar…';

    function render() {
      var lista = obter(caminho) || [];
      container.innerHTML = '';
      lista.forEach(function (texto, idx) {
        var tag = document.createElement('span');
        tag.className = 'tag';
        tag.appendChild(document.createTextNode(texto));
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('aria-label', 'Remover ' + texto);
        btn.innerHTML = ICONE_X;
        btn.addEventListener('click', function () {
          var atual = obter(caminho) || [];
          atual.splice(idx, 1);
          definir(caminho, atual);
          persistir();
          render();
        });
        tag.appendChild(btn);
        container.appendChild(tag);
      });
      var input = document.createElement('input');
      input.type = 'text';
      input.placeholder = placeholder;
      input.setAttribute('aria-label', placeholder);
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ',') {
          e.preventDefault();
          var v = input.value.trim().replace(/,$/, '').trim();
          if (!v) return;
          var atual = obter(caminho) || [];
          if (atual.indexOf(v) === -1) { atual.push(v); definir(caminho, atual); persistir(); render(); }
          else input.value = '';
        } else if (e.key === 'Backspace' && !input.value) {
          var l = obter(caminho) || [];
          if (l.length) { l.pop(); definir(caminho, l); persistir(); render(); }
        }
      });
      container.appendChild(input);
    }
    container.addEventListener('click', function (e) {
      if (e.target === container) { var inp = container.querySelector('input'); if (inp) inp.focus(); }
    });
    render();
  }

  /* ════════════════ Widget: linhas de taxa (rótulo + %) ════════════════ */
  function montarTaxas(container) {
    var caminho = container.getAttribute('data-cfg');
    var rotuloPh = container.getAttribute('data-label') || 'Descrição';

    function render() {
      var lista = obter(caminho) || [];
      container.innerHTML = '';
      var wrap = document.createElement('div');
      wrap.className = 'rows';

      lista.forEach(function (item, idx) {
        var linha = document.createElement('div');
        linha.className = 'rows-item';

        var nome = document.createElement('input');
        nome.type = 'text';
        nome.className = 'cfg-input grow';
        nome.value = item.rotulo || '';
        nome.placeholder = rotuloPh;
        nome.setAttribute('aria-label', rotuloPh);
        nome.addEventListener('change', function () {
          var l = obter(caminho); l[idx].rotulo = nome.value.trim(); definir(caminho, l); persistir();
        });

        var affix = document.createElement('div');
        affix.className = 'cfg-affix';
        var num = document.createElement('input');
        num.type = 'number'; num.min = '0'; num.step = '0.01';
        num.value = item.taxa;
        num.setAttribute('aria-label', 'Taxa em porcentagem');
        num.addEventListener('change', function () {
          var l = obter(caminho); l[idx].taxa = parseFloat(num.value || '0'); definir(caminho, l); persistir();
        });
        var suf = document.createElement('span');
        suf.className = 'affix affix--suf';
        suf.textContent = '%';
        affix.appendChild(num); affix.appendChild(suf);

        var del = document.createElement('button');
        del.type = 'button'; del.className = 'row-del';
        del.setAttribute('aria-label', 'Remover linha');
        del.innerHTML = ICONE_X;
        del.addEventListener('click', function () {
          var l = obter(caminho); l.splice(idx, 1); definir(caminho, l); persistir(); render();
        });

        linha.appendChild(nome); linha.appendChild(affix); linha.appendChild(del);
        wrap.appendChild(linha);
      });

      container.appendChild(wrap);
      var add = document.createElement('button');
      add.type = 'button'; add.className = 'row-add';
      add.innerHTML = ICONE_MAIS + '<span>Adicionar taxa</span>';
      add.addEventListener('click', function () {
        var l = obter(caminho) || []; l.push({ rotulo: '', taxa: 0 }); definir(caminho, l); persistir(); render();
        var inputs = container.querySelectorAll('.rows-item .cfg-input');
        if (inputs.length) inputs[inputs.length - 1].focus();
      });
      container.appendChild(add);
    }
    render();
  }

  /* ════════════════ Widget: contas e caixas (nome + tipo) ════════════════ */
  function montarContas(container) {
    var caminho = container.getAttribute('data-cfg');
    var TIPOS = ['Dinheiro', 'Banco', 'Digital', 'Carteira'];

    function render() {
      var lista = obter(caminho) || [];
      container.innerHTML = '';
      var wrap = document.createElement('div');
      wrap.className = 'rows';

      lista.forEach(function (item, idx) {
        var linha = document.createElement('div');
        linha.className = 'rows-item';

        var nome = document.createElement('input');
        nome.type = 'text'; nome.className = 'cfg-input grow';
        nome.value = item.nome || ''; nome.placeholder = 'Nome da conta';
        nome.setAttribute('aria-label', 'Nome da conta');
        nome.addEventListener('change', function () {
          var l = obter(caminho); l[idx].nome = nome.value.trim(); definir(caminho, l); persistir();
        });

        var sel = document.createElement('select');
        sel.className = 'cfg-select';
        sel.setAttribute('aria-label', 'Tipo da conta');
        TIPOS.forEach(function (t) {
          var o = document.createElement('option'); o.value = t; o.textContent = t;
          if (t === item.tipo) o.selected = true; sel.appendChild(o);
        });
        sel.addEventListener('change', function () {
          var l = obter(caminho); l[idx].tipo = sel.value; definir(caminho, l); persistir();
        });

        var del = document.createElement('button');
        del.type = 'button'; del.className = 'row-del';
        del.setAttribute('aria-label', 'Remover conta');
        del.innerHTML = ICONE_X;
        del.addEventListener('click', function () {
          var l = obter(caminho); l.splice(idx, 1); definir(caminho, l); persistir(); render();
        });

        linha.appendChild(nome); linha.appendChild(sel); linha.appendChild(del);
        wrap.appendChild(linha);
      });

      container.appendChild(wrap);
      var add = document.createElement('button');
      add.type = 'button'; add.className = 'row-add';
      add.innerHTML = ICONE_MAIS + '<span>Adicionar conta</span>';
      add.addEventListener('click', function () {
        var l = obter(caminho) || []; l.push({ nome: '', tipo: 'Dinheiro' }); definir(caminho, l); persistir(); render();
      });
      container.appendChild(add);
    }
    render();
  }

  /* ════════════════ Widget: indicadores da visão geral ════════════════ */
  function montarIndicadores(container) {
    var caminho = container.getAttribute('data-cfg');
    var OPCOES = [
      ['monthRevenue', 'Faturamento do mês'],
      ['salesToday', 'Vendas de hoje'],
      ['avgTicket', 'Ticket médio'],
      ['pendingOrders', 'Pedidos pendentes'],
      ['profit', 'Lucro estimado'],
      ['stockAlerts', 'Alertas de estoque']
    ];
    container.innerHTML = '';
    var grid = document.createElement('div');
    grid.className = 'pick-grid';
    OPCOES.forEach(function (op) {
      var sel = obter(caminho) || [];
      var label = document.createElement('label');
      label.className = 'pick';
      var inp = document.createElement('input');
      inp.type = 'checkbox'; inp.value = op[0];
      inp.checked = sel.indexOf(op[0]) !== -1;
      inp.setAttribute('aria-label', op[1]);
      var box = document.createElement('span');
      box.className = 'pick-box'; box.innerHTML = ICONE_CHECK;
      var txt = document.createElement('span');
      txt.textContent = op[1];
      inp.addEventListener('change', function () {
        var atual = obter(caminho) || [];
        var i = atual.indexOf(op[0]);
        if (inp.checked && i === -1) atual.push(op[0]);
        else if (!inp.checked && i !== -1) atual.splice(i, 1);
        definir(caminho, atual); persistir();
      });
      label.appendChild(inp); label.appendChild(box); label.appendChild(txt);
      grid.appendChild(label);
    });
    container.appendChild(grid);
  }

  /* ════════════════ Widget: matriz de notificações ════════════════ */
  function montarNotificacoes(container) {
    container.innerHTML = '';
    var matriz = document.createElement('div');
    matriz.className = 'notif';

    var head = document.createElement('div');
    head.className = 'notif-head';
    var h0 = document.createElement('span'); h0.textContent = 'Evento'; head.appendChild(h0);
    NOTIF_CANAIS.forEach(function (c) {
      var s = document.createElement('span'); s.className = 'notif-ch'; s.textContent = c[1]; head.appendChild(s);
    });
    matriz.appendChild(head);

    NOTIF_GRUPOS.forEach(function (grupo) {
      var titulo = document.createElement('div');
      titulo.className = 'notif-group'; titulo.textContent = grupo.titulo;
      matriz.appendChild(titulo);

      grupo.itens.forEach(function (item) {
        var chave = item[0], rotulo = item[1];
        var linha = document.createElement('div');
        linha.className = 'notif-row';
        var nome = document.createElement('span'); nome.textContent = rotulo;
        linha.appendChild(nome);

        NOTIF_CANAIS.forEach(function (c) {
          var canal = c[0];
          var sw = document.createElement('label');
          sw.className = 'sw';
          var inp = document.createElement('input');
          inp.type = 'checkbox';
          inp.checked = !!(estado.notificacoes[chave] && estado.notificacoes[chave][canal]);
          inp.setAttribute('aria-label', rotulo + ' — ' + c[1]);
          inp.addEventListener('change', function () {
            if (!estado.notificacoes[chave]) estado.notificacoes[chave] = {};
            estado.notificacoes[chave][canal] = inp.checked;
            persistir();
          });
          var track = document.createElement('span'); track.className = 'sw-track';
          var knob = document.createElement('span'); knob.className = 'sw-knob';
          track.appendChild(knob);
          sw.appendChild(inp); sw.appendChild(track);
          linha.appendChild(sw);
        });
        matriz.appendChild(linha);
      });
    });

    container.appendChild(matriz);
  }

  function montarWidgets() {
    $$('[data-widget]').forEach(function (el) {
      switch (el.getAttribute('data-widget')) {
        case 'tags': montarTags(el); break;
        case 'taxas': montarTaxas(el); break;
        case 'contas': montarContas(el); break;
        case 'indicadores': montarIndicadores(el); break;
        case 'notif': montarNotificacoes(el); break;
      }
    });
  }

  /* ════════════════ Abas ════════════════ */
  function initAbas() {
    var botoes = $$('.config-rail button');
    var abas = $$('.config-tab');
    botoes.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var alvo = btn.getAttribute('data-tab');
        botoes.forEach(function (b) {
          var ativo = b === btn;
          b.classList.toggle('is-active', ativo);
          b.setAttribute('aria-selected', String(ativo));
        });
        abas.forEach(function (aba) {
          aba.classList.toggle('is-active', aba.id === 'tab-' + alvo);
        });
        // Leva o foco ao topo da aba para quem navega por teclado.
        var painel = $('#tab-' + alvo);
        if (painel) painel.focus({ preventScroll: true });
      });
    });
  }

  /* ════════════════ Restaurar padrões ════════════════ */
  function initRestaurar() {
    var btn = $('#btnRestaurar');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var ok = window.confirm('Restaurar todas as configurações para os valores padrão? Esta ação não pode ser desfeita.');
      if (!ok) return;
      estado = clonar(PADROES);
      try { localStorage.setItem(CHAVE, JSON.stringify(estado)); } catch (e) { /* ignore */ }
      // Rehidrata os campos simples sem religar (os listeners de change continuam válidos).
      $$('[data-cfg]').forEach(function (el) { if (!el.hasAttribute('data-widget')) hidratarCampo(el); });
      montarWidgets();  // widgets são recriados do zero a partir do estado
      if (window.AmoTema && window.AmoTema.aplicar) window.AmoTema.aplicar();
      definirStatus('saved', 'Padrões restaurados');
      window.setTimeout(function () { definirStatus('idle', 'Tudo salvo'); }, 1800);
    });
  }

  /* ════════════════ API pública para o painel consumir ════════════════ */
  var fmtMoeda = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  window.AmoConfig = {
    obter: function (caminho) { return caminho ? obter(caminho) : clonar(estado); },
    indicadores: function () { return (obter('interface.indicadores') || []).slice(); },
    itensPorTabela: function () { return obter('interface.itensPorTabela') || 10; },
    podeVerCustos: function () { return !!obter('financeiro.verCustos'); },
    podeVerLucros: function () { return !!obter('financeiro.verLucros'); },
    moeda: function (valor) {
      var n = Number(valor) || 0;
      var formato = obter('interface.moeda');
      if (formato === 'codigo') return 'BRL ' + fmtMoeda.format(n);
      if (formato === 'sufixo') return fmtMoeda.format(n) + ' R$';
      return 'R$ ' + fmtMoeda.format(n);
    },
    data: function (iso) {
      var d = (iso instanceof Date) ? iso : new Date(iso);
      if (isNaN(d.getTime())) return '—';
      var formato = obter('interface.data');
      if (formato === 'aaaa-mm-dd') return d.toISOString().slice(0, 10);
      if (formato === 'dd mmm aaaa') return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
      return d.toLocaleDateString('pt-BR');
    }
  };

  /* ════════════════ Início ════════════════ */
  function init() {
    if (!$('.config-shell')) return; // só roda na página de Configurações
    hidratarELigarCampos();
    montarWidgets();
    initAbas();
    initRestaurar();
    definirStatus('idle', 'Tudo salvo');

    // Mantém o controle segmentado de tema em sincronia com o botão da navbar.
    // O botão grava direto no localStorage, então atualizamos o estado antes de rehidratar.
    document.addEventListener('tema:mudou', function (e) {
      if (e.detail && e.detail.tema) definir('interface.tema', e.detail.tema);
      $$('input[data-cfg="interface.tema"]').forEach(hidratarCampo);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();