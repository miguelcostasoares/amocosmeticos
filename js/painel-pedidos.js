/* ══════════════════════════════════════════════════════════════
   AMO COSMÉTICOS — PAINEL ADMIN · página de Pedidos
   Centraliza pedidos dos dois canais, separa status do pedido do
   status do pagamento e mostra o fluxo de separação/conclusão.

   Recursos desta tela:
   · KPIs de resumo + tiles por etapa (clicáveis, filtram a lista)
   · Botão de filtro (canal · etapa · pagamento) com pills ativas
   · Drawer de detalhamento completo do pedido e de cada produto
   · Contato com o cliente por WhatsApp ou e-mail
   · Criação de pedido manual, com passagem de etapas 100% manual

   Todos os campos extras (channel, payment_status, lines, etc.) são
   OPCIONAIS: quando o backend não os envia, a tela mostra "—" ou
   oculta a parte. Os pedidos manuais ficam no navegador (localStorage)
   enquanto não existir endpoint de criação — ver o bloco "Persistência"
   para o ponto de integração com a API.
   ══════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    const $ = (sel, ctx = document) => ctx.querySelector(sel);
    const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

    const STATUS_TAG = { pending: 'low', paid: 'ok', shipped: 'info', delivered: 'ok', canceled: 'out' };
    const PAGAMENTO = { paid: 'Pago', awaiting: 'Aguardando', refused: 'Recusado', refunded: 'Estornado' };
    const PAGAMENTO_TAG = { paid: 'ok', awaiting: 'low', refused: 'out', refunded: 'muted' };
    const METODO = { pix: 'Pix', card: 'Cartão', cash: 'Dinheiro', transfer: 'Transferência' };
    const CANAL = { physical: 'Loja física', online: 'Loja online' };

    /* Fluxo do pedido. O banco guarda 4 estados; "Separação" é a etapa
       operacional entre o pagamento e o envio. */
    const ETAPAS = ['Recebido', 'Pagamento', 'Separação', 'Envio', 'Concluído'];
    const ETAPA_HINT = [
        'Pedido registrado',
        'Confirmação do pagamento',
        'Separando e embalando os itens',
        'Saiu para entrega / retirada',
        'Pedido finalizado'
    ];
    /* Para pedidos da loja, a etapa atual vem do status. */
    const ETAPA_ATUAL = { pending: 1, paid: 2, shipped: 3, delivered: 5, canceled: -1 };
    /* Para pedidos manuais, a etapa é controlada à mão; cada índice de
       etapa espelha um status para manter filtros e selos coerentes. */
    const STAGE_STATUS = ['pending', 'pending', 'paid', 'shipped', 'delivered'];

    const STORAGE_KEY = 'amo_pedidos_manuais';

    let dados = null;
    let pedidos = [];
    let catalogo = {};            // índice de produtos por nome|variante
    let filtros = { channel: 'all', status: 'all', payment: 'all' };
    let selecionado = null;
    let iniciado = false;

    document.addEventListener('painel:dados', (e) => iniciar(e.detail));
    // Se o dashboard.js já publicou os dados antes deste arquivo ser avaliado,
    // roda imediatamente em vez de esperar um evento que não virá de novo.
    if (window.AMO_PAINEL_DADOS) iniciar(window.AMO_PAINEL_DADOS);

    function iniciar(d) {
        const P = window.AmoPainel;
        if (!P || !d) return;
        dados = d;
        catalogo = montarCatalogo(d);
        pedidos = combinarPedidos(d);
        if (!iniciado) {
            injetarDrawer();
            injetarModalManual();
            ligarFiltros(P);
            ligarEtapas(P);
            ligarPedidoManual(P);
            iniciado = true;
        }
        renderResumo(P);
        desenhar(P);
    }

    /* ════════════ Catálogo de produtos (para detalhar os itens) ════════════
       Cruza top_products e stock.items para enriquecer cada linha do pedido
       com SKU, categoria, estoque, descrição, imagem e preço de tabela. */
    function montarCatalogo(d) {
        const idx = {};
        const guardar = (p) => {
            if (!p || !p.name) return;
            const base = norm(p.name);
            const comVar = base + '|' + norm(p.variant || '');
            // mescla sem perder campos já preenchidos por uma fonte melhor
            idx[comVar] = Object.assign({}, idx[comVar], p);
            if (!idx[base]) idx[base] = Object.assign({}, p);
        };
        (d.top_products || []).forEach(guardar);
        if (d.stock && Array.isArray(d.stock.items)) d.stock.items.forEach(guardar);
        return idx;
    }

    function acharProduto(linha) {
        if (!linha || !linha.name) return null;
        const comVar = norm(linha.name) + '|' + norm(linha.variant || '');
        return catalogo[comVar] || catalogo[norm(linha.name)] || null;
    }

    function norm(s) {
        return String(s || '').trim().toLowerCase();
    }

    /* ════════════ Persistência dos pedidos manuais (modo demo) ════════════
       TODO(API): quando existir POST /api/admin/orders, trocar estas funções
       por chamadas ao backend; o resto da tela não muda. */
    function lerManuais() {
        try {
            const bruto = window.localStorage.getItem(STORAGE_KEY);
            const lista = bruto ? JSON.parse(bruto) : [];
            return Array.isArray(lista) ? lista : [];
        } catch (e) {
            return [];
        }
    }
    function salvarManuais(lista) {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(lista));
        } catch (e) {
            console.warn('Não foi possível salvar os pedidos manuais localmente.', e);
        }
    }
    function atualizarManual(pedido) {
        const lista = lerManuais();
        const i = lista.findIndex((o) => o.code === pedido.code);
        if (i >= 0) { lista[i] = pedido; salvarManuais(lista); }
    }

    function combinarPedidos(d) {
        const manuais = lerManuais();
        return manuais.concat(d.recent_orders || []);
    }

    /* ════════════════════════ Resumo (KPIs + etapas) ════════════════════════ */
    function renderResumo(P) {
        if (!$('[data-ped]')) return;
        const contar = (fn) => pedidos.filter(fn).length;
        const set = (chave, valor) => {
            const el = $('[data-ped="' + chave + '"]');
            if (el) el.textContent = valor;
        };

        const validos = pedidos.filter((o) => o.status !== 'canceled');
        const valorTotal = validos.reduce((s, o) => s + (o.total || 0), 0);

        set('total', P.int.format(pedidos.length));
        set('value', P.money.format(valorTotal));
        set('ticket', P.money.format(validos.length ? valorTotal / validos.length : 0));
        set('awaiting', P.int.format(contar((o) => o.payment_status === 'awaiting')));
        set('refused', P.int.format(contar((o) => o.payment_status === 'refused')));

        const fisica = contar((o) => o.channel === 'physical');
        const online = contar((o) => o.channel === 'online');
        set('canais', P.int.format(fisica) + ' física · ' + P.int.format(online) + ' online');

        // Contadores por etapa (tiles)
        ['pending', 'paid', 'shipped', 'delivered', 'canceled'].forEach((st) =>
            set(st, P.int.format(contar((o) => o.status === st))));

        sincronizarEtapasAtivas();
    }

    /* ════════════════════════ Filtros ════════════════════════ */
    function ligarFiltros(P) {
        const botao = $('#btnFiltro');
        const pop = $('#filtroPop');
        if (!botao || !pop) return;

        const abrir = (abre) => {
            pop.hidden = !abre;
            botao.setAttribute('aria-expanded', String(abre));
        };
        botao.addEventListener('click', (e) => {
            e.stopPropagation();
            abrir(pop.hidden);
        });
        const fechar = $('#filtroFechar');
        if (fechar) fechar.addEventListener('click', () => abrir(false));
        // Clicar fora fecha o popover
        document.addEventListener('click', (e) => {
            if (!pop.hidden && !pop.contains(e.target) && e.target !== botao && !botao.contains(e.target)) abrir(false);
        });

        // Seleção de opção (um valor por campo)
        pop.addEventListener('click', (e) => {
            const opt = e.target.closest('.filter-opt');
            if (!opt) return;
            const campo = opt.closest('[data-filter-field]').dataset.filterField;
            filtros[campo] = opt.dataset.value;
            marcarOpcoes(campo);
            atualizarFiltros(P);
        });

        $('#filtroLimpar').addEventListener('click', () => {
            filtros = { channel: 'all', status: 'all', payment: 'all' };
            ['channel', 'status', 'payment'].forEach(marcarOpcoes);
            atualizarFiltros(P);
        });
        $('#filtroAplicar').addEventListener('click', () => abrir(false));

        const busca = $('#pedBusca');
        if (busca) busca.addEventListener('input', () => desenhar(P));
    }

    function marcarOpcoes(campo) {
        const grupo = $('[data-filter-field="' + campo + '"]');
        if (!grupo) return;
        $$('.filter-opt', grupo).forEach((b) => {
            b.classList.toggle('is-active', b.dataset.value === filtros[campo]);
        });
    }

    function atualizarFiltros(P) {
        const ativos = ['channel', 'status', 'payment'].filter((k) => filtros[k] !== 'all');
        const count = $('#filtroCount');
        if (count) {
            count.textContent = String(ativos.length);
            count.hidden = ativos.length === 0;
        }
        renderPills();
        sincronizarEtapasAtivas();
        desenhar(P);
    }

    const ROTULO_FILTRO = {
        channel: { label: 'Canal', valores: CANAL },
        status: { label: 'Etapa', valores: { pending: 'Aguardando pag.', paid: 'Pagos', shipped: 'Enviados', delivered: 'Concluídos', canceled: 'Cancelados' } },
        payment: { label: 'Pagamento', valores: PAGAMENTO }
    };

    function renderPills() {
        const caixa = $('#pedActiveFilters');
        if (!caixa) return;
        const ativos = ['channel', 'status', 'payment'].filter((k) => filtros[k] !== 'all');
        if (!ativos.length) { caixa.hidden = true; caixa.innerHTML = ''; return; }
        caixa.hidden = false;
        caixa.innerHTML = ativos.map((k) => {
            const r = ROTULO_FILTRO[k];
            const txt = (r.valores[filtros[k]] || filtros[k]);
            return '<span class="filter-pill">' + r.label + ': ' + escHtml(txt) +
                '<button type="button" data-remove-filter="' + k + '" aria-label="Remover filtro ' + r.label + '">' +
                '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></span>';
        }).join('');
    }

    function sincronizarEtapasAtivas() {
        $$('.ped-step').forEach((b) => {
            const on = filtros.status === b.dataset.stepFilter;
            b.classList.toggle('is-active', on);
            b.setAttribute('aria-pressed', String(on));
        });
    }

    /* Tiles de etapa também filtram a lista. */
    function ligarEtapas(P) {
        const strip = $('.ped-steps');
        if (strip) strip.addEventListener('click', (e) => {
            const btn = e.target.closest('.ped-step');
            if (!btn) return;
            const valor = btn.dataset.stepFilter;
            filtros.status = (filtros.status === valor) ? 'all' : valor; // clicar de novo limpa
            marcarOpcoes('status');
            atualizarFiltros(P);
        });
        const pills = $('#pedActiveFilters');
        if (pills) pills.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-remove-filter]');
            if (!btn) return;
            filtros[btn.dataset.removeFilter] = 'all';
            ['channel', 'status', 'payment'].forEach(marcarOpcoes);
            atualizarFiltros(P);
        });
    }

    /* ════════════════════════ Tabela ════════════════════════ */
    function desenhar(P) {
        const corpo = $('#tblPedidosBody');
        if (!corpo) return;
        const termo = ($('#pedBusca') ? $('#pedBusca').value : '').trim().toLowerCase();

        const filtrados = pedidos.filter((o) => {
            if (filtros.status !== 'all' && o.status !== filtros.status) return false;
            if (filtros.channel !== 'all' && o.channel !== filtros.channel) return false;
            if (filtros.payment !== 'all' && o.payment_status !== filtros.payment) return false;
            if (termo && !((o.code + ' ' + o.customer).toLowerCase().includes(termo))) return false;
            return true;
        });

        corpo.innerHTML = '';
        if (!filtrados.length) {
            corpo.innerHTML = '<tr class="empty-row"><td colspan="7">Nenhum pedido encontrado com esses filtros.</td></tr>';
        } else {
            filtrados.forEach((o) => {
                const quando = new Date(o.created_at);
                const pag = o.payment_status;
                const tr = document.createElement('tr');
                tr.className = 'is-click' + (selecionado && selecionado.code === o.code ? ' is-selected' : '');
                tr.innerHTML =
                    '<td class="cell-strong">' + P.esc(o.code) + (o.manual ? '<span class="row-flag">Manual</span>' : '') + '</td>' +
                    '<td>' + quando.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) +
                        '<span class="cell-sub">' + quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '</span></td>' +
                    '<td>' + P.esc(o.customer) + '</td>' +
                    '<td>' + (o.channel ? '<span class="tag tag--info">' + CANAL[o.channel] + '</span>' : '—') + '</td>' +
                    '<td class="num cell-strong">' + P.money.format(o.total) +
                        (o.items ? '<span class="cell-sub">' + P.int.format(o.items) + ' item(ns)</span>' : '') + '</td>' +
                    '<td>' + (pag ? '<span class="tag tag--' + (PAGAMENTO_TAG[pag] || 'muted') + '">' + (PAGAMENTO[pag] || pag) + '</span>' : '—') +
                        (o.payment_method ? '<span class="cell-sub">' + P.esc(METODO[o.payment_method] || o.payment_method) + '</span>' : '') + '</td>' +
                    '<td><span class="tag tag--' + (STATUS_TAG[o.status] || 'muted') + '">' + P.esc(P.STATUS[o.status] || o.status) + '</span></td>';
                tr.addEventListener('click', () => abrirDrawer(o, P));
                corpo.append(tr);
            });
        }
        const contador = $('#pedCount');
        if (contador) {
            contador.textContent = filtrados.length === pedidos.length
                ? P.int.format(pedidos.length) + ' pedidos'
                : P.int.format(filtrados.length) + ' de ' + P.int.format(pedidos.length) + ' pedidos';
        }
    }

    /* ════════════════════════ Drawer de detalhe ════════════════════════ */
    function injetarDrawer() {
        if ($('#pedDrawer')) return;
        const dw = document.createElement('div');
        dw.className = 'ped-drawer';
        dw.id = 'pedDrawer';
        dw.hidden = true;
        dw.innerHTML =
            '<div class="ped-drawer__backdrop" data-drawer-close></div>' +
            '<div class="ped-drawer__panel" role="dialog" aria-modal="true" aria-label="Detalhe do pedido" tabindex="-1">' +
                '<button class="ped-drawer__close" type="button" aria-label="Fechar" data-drawer-close>' +
                    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>' +
                '<div id="pedDrawerConteudo"></div>' +
            '</div>';
        document.body.appendChild(dw);
        dw.addEventListener('click', (e) => { if (e.target.closest('[data-drawer-close]')) fecharDrawer(); });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !dw.hidden) fecharDrawer();
        });
    }

    function abrirDrawer(o, P) {
        selecionado = o;
        const dw = $('#pedDrawer');
        $('#pedDrawerConteudo').innerHTML = drawerHTML(o, P);
        dw.hidden = false;
        document.body.classList.add('modal-aberto');
        requestAnimationFrame(() => dw.classList.add('is-open'));
        const painel = $('.ped-drawer__panel', dw);
        if (painel) painel.focus();
        ligarAcoesDrawer(o, P);
        desenhar(P); // realça a linha aberta na tabela
    }

    function fecharDrawer() {
        const dw = $('#pedDrawer');
        if (!dw || dw.hidden) return;
        dw.classList.remove('is-open');
        selecionado = null;
        window.setTimeout(() => { dw.hidden = true; }, 220);
        document.body.classList.remove('modal-aberto');
        const P = window.AmoPainel;
        if (P) desenhar(P);
    }

    function drawerHTML(o, P) {
        const quando = o.created_at
            ? new Date(o.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
            : '—';
        const cli = P.acharCliente ? P.acharCliente(o.customer) : null;
        const statusTxt = P.STATUS[o.status] || o.status;

        return '' +
            '<div class="dw-head">' +
                '<span class="dw-eyebrow">' +
                    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><path d="M5 8h14l-1 12H6zM9 10V6a3 3 0 0 1 6 0v4"/></svg>' +
                    'Pedido ' + P.esc(o.code) + (o.manual ? ' · Manual' : '') + '</span>' +
                '<h2>' + P.esc(o.customer) + '</h2>' +
                '<p class="dw-meta">' + quando + ' · ' + P.esc(CANAL[o.channel] || '—') + '</p>' +
                '<div class="dw-badges">' +
                    '<span class="status-badge status-badge--' + P.esc(o.status) + ' status-badge--lg">' + P.esc(statusTxt) + '</span>' +
                    (o.manual ? '<span class="tag tag--manual">Manual</span>' : '') +
                '</div>' +
            '</div>' +
            '<div class="dw-body">' +
                secaoFluxo(o) +
                secaoItens(o, P) +
                secaoTotais(o, P) +
                secaoPagamento(o, P) +
                secaoCliente(o, cli, P) +
            '</div>';
    }

    /* ── Seção: fluxo de etapas (vertical) ── */
    function secaoFluxo(o) {
        const cancelado = o.status === 'canceled';
        const atual = o.manual
            ? (cancelado ? -1 : (typeof o.stageIndex === 'number' ? o.stageIndex : 0))
            : (ETAPA_ATUAL[o.status] != null ? ETAPA_ATUAL[o.status] : 0);

        const passos = ETAPAS.map((nome, i) => {
            let classe = '';
            let marca = String(i + 1);
            if (!cancelado) {
                if (i < atual) { classe = ' is-done'; marca = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>'; }
                else if (i === atual) { classe = ' is-current'; }
            }
            return '<div class="dw-flow-step' + classe + '">' +
                '<span class="dw-flow-step__mark">' + marca + '</span>' +
                '<span class="dw-flow-step__text">' +
                    '<span class="dw-flow-step__name">' + nome + '</span>' +
                    '<span class="dw-flow-step__hint">' + ETAPA_HINT[i] + '</span>' +
                '</span></div>';
        }).join('');

        let corpo;
        if (cancelado) {
            corpo = '<div class="dw-flow dw-flow--canceled">' +
                '<div class="dw-flow-step is-current"><span class="dw-flow-step__mark">!</span>' +
                '<span class="dw-flow-step__text"><span class="dw-flow-step__name">Pedido cancelado</span>' +
                '<span class="dw-flow-step__hint">Fluxo interrompido</span></span></div></div>';
        } else {
            corpo = '<div class="dw-flow">' + passos + '</div>';
        }

        const controles = cancelado
            ? (o.manual ? controlesEtapa(o) : '')
            : (o.manual ? controlesEtapa(o) : controlesEtapaLoja(o));
        return '<section class="dw-section"><h3 class="dw-section__title">Fluxo do pedido</h3>' + corpo + controles + '</section>';
    }

    /* Controles das etapas que a EQUIPE precisa confirmar à mão em pedidos da
       loja. Hoje só a "Separação" é manual; "Envio" e "Conclusão" virão da
       integração com a transportadora (Correios). */
    function controlesEtapaLoja(o) {
        const notaCorreios =
            '<span class="dw-flow-auto">' +
                '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7l9-4 9 4-9 4-9-4zM3 7v10l9 4 9-4V7"/></svg>' +
                'Envio e conclusão são atualizados automaticamente pela transportadora (Correios).</span>';

        // Separação (pedido pago, aguardando a equipe separar/despachar)
        if (o.status === 'paid') {
            return '<div class="dw-flow-controls">' +
                '<p>Etapa manual — confirme quando o pedido estiver separado e despachado.</p>' +
                '<button type="button" class="btn btn--primary" data-stage="store-ship">' +
                    'Confirmar separação e envio' +
                    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>' +
                notaCorreios +
            '</div>';
        }
        // Em transporte — acompanhamento pela transportadora
        if (o.status === 'shipped') {
            return '<div class="dw-flow-controls dw-flow-controls--auto">' +
                '<p>Pedido despachado.</p>' + notaCorreios +
            '</div>';
        }
        return '';
    }

    function controlesEtapa(o) {
        if (o.status === 'canceled') {
            return '<div class="dw-flow-controls">' +
                '<p>Pedido manual — este pedido foi cancelado.</p>' +
                '<button type="button" class="btn" data-stage="reopen">' +
                    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7M3 4v4h4"/></svg>Reabrir pedido</button>' +
                '</div>';
        }
        const idx = typeof o.stageIndex === 'number' ? o.stageIndex : 0;
        const noFim = idx >= ETAPAS.length - 1;
        return '<div class="dw-flow-controls">' +
            '<p>Pedido manual — avance as etapas conforme a operação.</p>' +
            '<button type="button" class="btn" data-stage="back"' + (idx <= 0 ? ' disabled' : '') + '>' +
                '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>Voltar</button>' +
            '<button type="button" class="btn btn--primary" data-stage="next"' + (noFim ? ' disabled' : '') + '>' +
                'Avançar etapa<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>' +
            '<button type="button" class="btn btn--danger-ghost" data-stage="cancel">' +
                '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>Cancelar</button>' +
        '</div>';
    }

    /* ── Seção: itens, com TODO o detalhe do produto ── */
    function secaoItens(o, P) {
        const linhas = o.lines || [];
        if (!linhas.length) {
            return '<section class="dw-section"><h3 class="dw-section__title">Itens do pedido</h3>' +
                '<p class="dw-note"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/></svg>' +
                '<span>Este pedido não traz as linhas de itens. Elas aparecem aqui assim que a API expõe <strong>order_items</strong> por pedido.</span></p></section>';
        }
        const itens = linhas.map((l) => {
            const prod = acharProduto(l);
            const qtd = l.qty || 1;
            const preco = l.unit_price != null ? l.unit_price : (prod && prod.price) || 0;
            const subtotal = qtd * preco;
            const nome = l.name || (prod && prod.name) || 'Produto';
            const variante = l.variant || (prod && prod.variant) || '';

            const ini = P.esc(inicial(nome));
            const thumb = prod && prod.image_url
                ? '<span class="dw-item__thumb"><img src="' + P.esc(prod.image_url) + '" alt="' + P.esc(nome) + '" loading="lazy" width="58" height="58" onerror="this.parentNode.textContent=\'' + ini + '\'"></span>'
                : '<span class="dw-item__thumb">' + ini + '</span>';

            const chips = [];
            if (prod && prod.category) chips.push('<span class="dw-chip">' + P.esc(prod.category) + '</span>');
            if (variante) chips.push('<span class="dw-chip">' + P.esc(variante) + '</span>');
            if (prod && prod.sku) chips.push('<span class="dw-chip dw-chip--sku">' + P.esc(prod.sku) + '</span>');
            if (prod && prod.brand) chips.push('<span class="dw-chip">' + P.esc(prod.brand) + '</span>');
            if (prod && typeof prod.stock === 'number') {
                const classe = prod.stock <= 0 ? 'out' : (prod.stock <= (prod.threshold || 5) ? 'low' : 'ok');
                const txt = prod.stock <= 0 ? 'Sem estoque' : (P.int.format(prod.stock) + ' em estoque');
                chips.push('<span class="dw-chip dw-chip--stock-' + classe + '">' + txt + '</span>');
            }

            const desc = prod && prod.description ? '<p class="dw-item__desc">' + P.esc(prod.description) + '</p>' : '';

            return '<div class="dw-item">' +
                thumb +
                '<div class="dw-item__body">' +
                    '<div class="dw-item__row">' +
                        '<span class="dw-item__name">' + P.esc(nome) + '</span>' +
                        '<span class="dw-item__price">' + P.money.format(subtotal) + '</span>' +
                    '</div>' +
                    (chips.length ? '<div class="dw-item__meta">' + chips.join('') + '</div>' : '') +
                    desc +
                    '<p class="dw-item__calc">' + P.int.format(qtd) + ' × ' + P.money.format(preco) +
                        (prod && prod.price && prod.price !== preco ? ' · tabela ' + P.money.format(prod.price) : '') + '</p>' +
                '</div></div>';
        }).join('');

        return '<section class="dw-section"><h3 class="dw-section__title">Itens do pedido (' + P.int.format(linhas.length) + ')</h3>' +
            '<div class="dw-items">' + itens + '</div></section>';
    }

    /* ── Seção: totais ── */
    function secaoTotais(o, P) {
        const temResumo = typeof o.subtotal === 'number';
        const linhas = temResumo
            ? '<li><span>Subtotal</span><strong>' + P.money.format(o.subtotal) + '</strong></li>' +
              '<li class="' + (o.coupon ? 'is-coupon' : 'is-muted') + '"><span>Cupom de desconto</span><strong>' +
                  (o.coupon ? P.esc(o.coupon) : 'Não utilizado') + '</strong></li>' +
              (o.discount ? '<li class="is-neg"><span>Desconto</span><strong>− ' + P.money.format(o.discount) + '</strong></li>' : '') +
              '<li><span>Frete</span><strong>' + (o.shipping ? P.money.format(o.shipping) : 'Grátis') + '</strong></li>' +
              '<li class="is-total"><span>Total</span><strong>' + P.money.format(o.total) + '</strong></li>'
            : '<li class="is-total"><span>Total</span><strong>' + P.money.format(o.total) + '</strong></li>';
        return '<section class="dw-section"><h3 class="dw-section__title">Resumo financeiro</h3>' +
            '<ul class="dw-totais">' + linhas + '</ul></section>';
    }

    /* ── Seção: forma de pagamento (separada do topo e dos totais) ── */
    function secaoPagamento(o, P) {
        const metodo = o.payment_method ? (METODO[o.payment_method] || o.payment_method) : '—';
        const pag = o.payment_status;
        const pagTxt = pag ? (PAGAMENTO[pag] || pag) : '—';
        const cor = PAGAMENTO_TAG[pag] || 'muted';
        return '<section class="dw-section"><h3 class="dw-section__title">Pagamento</h3>' +
            '<div class="dw-pay">' +
                '<div class="dw-pay__cell"><span>Método</span><strong>' + P.esc(metodo) + '</strong></div>' +
                '<div class="dw-pay__cell"><span>Situação</span>' +
                    '<strong class="dw-pay__status dw-pay__status--' + cor + '">' + P.esc(pagTxt) + '</strong></div>' +
            '</div></section>';
    }

    /* ── Seção: cliente + contato ── */
    function secaoCliente(o, cli, P) {
        const nome = o.customer || (cli && cli.name) || '—';
        const fone = (o.customer_phone) || (cli && cli.phone) || '';
        const email = (o.customer_email) || (cli && cli.email) || '';
        const cidade = cli && cli.city ? cli.city + (cli.state ? '/' + cli.state : '') : '';

        const linhas = [];
        linhas.push('<li><span>Telefone</span><strong>' + (fone ? P.esc(fone) : '—') + '</strong></li>');
        linhas.push('<li><span>E-mail</span><strong>' + (email ? P.esc(email) : '—') + '</strong></li>');
        if (cidade) linhas.push('<li><span>Cidade</span><strong>' + P.esc(cidade) + '</strong></li>');
        if (cli && cli.orders != null) linhas.push('<li><span>Pedidos do cliente</span><strong>' + P.int.format(cli.orders) + '</strong></li>');
        if (cli && cli.segment) linhas.push('<li><span>Segmento</span><strong>' + P.esc(cli.segment) + '</strong></li>');
        if (o.note) linhas.push('<li><span>Observação</span><strong>' + P.esc(o.note) + '</strong></li>');

        const whats = fone
            ? '<a class="btn btn--whats" href="' + linkWhatsapp(fone, o) + '" target="_blank" rel="noopener">' +
                '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 0 1-11.9 7L4 20l1-4.1A8 8 0 1 1 20 12z"/><path d="M8.5 9.5c0 3 2 5 5 5 .8 0 1.2-.6 1.2-1.2l-1.7-.8-.8.8c-1-.4-1.8-1.2-2.2-2.2l.8-.8-.8-1.7c-.6 0-1.5.3-1.5 1.9z"/></svg>WhatsApp</a>'
            : '<button class="btn" type="button" disabled title="Sem telefone cadastrado">WhatsApp</button>';
        const mail = email
            ? '<a class="btn btn--mail" href="' + linkEmail(email, o) + '">' +
                '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18v12H3z"/><path d="m3 7 9 6 9-6"/></svg>E-mail</a>'
            : '<button class="btn" type="button" disabled title="Sem e-mail cadastrado">E-mail</button>';

        // Rota para a ficha do cliente (página de Clientes ainda não implementada;
        // a rota já fica pronta — "no esquema" — para quando existir).
        const rota = rotaCliente(o, cli);

        return '<section class="dw-section"><h3 class="dw-section__title">Cliente</h3>' +
            '<div class="dw-customer">' +
                '<div class="dw-customer__head">' +
                    '<span class="dw-customer__av">' + P.esc(inicial(nome)) + '</span>' +
                    '<a class="dw-customer__name" href="' + rota + '">' + P.esc(nome) +
                        (cli && cli.origin ? '<small>' + P.esc(cli.origin) + '</small>' : '') + '</a>' +
                    '<a class="dw-customer__open" href="' + rota + '" aria-label="Abrir ' + P.esc(nome) + ' na página de clientes" title="Ver na página de clientes">' +
                        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg></a>' +
                '</div>' +
                '<ul class="dw-customer__lines">' + linhas.join('') + '</ul>' +
                '<div class="dw-contact">' + whats + mail + '</div>' +
            '</div></section>';
    }

    /* Monta a rota da ficha do cliente na página de Clientes. Usa o id do
       cliente quando existir; senão, o nome (a página lê ?cliente=...). */
    function rotaCliente(o, cli) {
        const chave = (cli && (cli.id || cli.customer_id)) || o.customer || '';
        return '/clientes.html?cliente=' + encodeURIComponent(chave);
    }

    function linkWhatsapp(fone, o) {
        const num = String(fone).replace(/\D/g, '');
        // Número já com DDI fica como está; senão assume Brasil (55).
        const completo = num.length > 11 ? num : '55' + num;
        const msg = 'Olá ' + (o.customer || '') + '! Sobre o seu pedido ' + o.code + ' na Amo Cosméticos 😊';
        return 'https://wa.me/' + completo + '?text=' + encodeURIComponent(msg);
    }
    function linkEmail(email, o) {
        const assunto = 'Seu pedido ' + o.code + ' — Amo Cosméticos';
        const corpo = 'Olá ' + (o.customer || '') + ',\n\nEstamos entrando em contato sobre o seu pedido ' + o.code + '.\n\nAtenciosamente,\nEquipe Amo Cosméticos';
        return 'mailto:' + email + '?subject=' + encodeURIComponent(assunto) + '&body=' + encodeURIComponent(corpo);
    }

    /* ── Ações dentro do drawer (etapas manuais) ── */
    function ligarAcoesDrawer(o, P) {
        const painel = $('.ped-drawer__panel');
        if (!painel) return;
        $$('[data-stage]', painel).forEach((btn) => {
            btn.addEventListener('click', () => {
                const acao = btn.dataset.stage;
                if (acao === 'store-ship') {
                    // Pedido da loja: a equipe confirma que foi separado e despachado.
                    // TODO(API): PATCH /api/admin/orders/:code { status: 'shipped' }
                    o.status = 'shipped';
                } else if (o.manual) {
                    const idx = o.stageIndex || 0;
                    if (acao === 'next' && idx < ETAPAS.length - 1) {
                        o.stageIndex = idx + 1;
                        o.status = STAGE_STATUS[o.stageIndex];
                    } else if (acao === 'back' && idx > 0) {
                        o.stageIndex = idx - 1;
                        o.status = STAGE_STATUS[o.stageIndex];
                    } else if (acao === 'cancel') {
                        o.status = 'canceled';
                    } else if (acao === 'reopen') {
                        o.status = STAGE_STATUS[o.stageIndex || 0];
                    } else {
                        return;
                    }
                    atualizarManual(o);
                } else {
                    return;
                }
                $('#pedDrawerConteudo').innerHTML = drawerHTML(o, P);
                ligarAcoesDrawer(o, P);
                renderResumo(P);
                desenhar(P);
            });
        });
    }

    /* ════════════════════════ Pedido manual ════════════════════════ */
    function injetarModalManual() {
        if ($('#pedManualModal')) return;
        const m = document.createElement('div');
        m.className = 'modal';
        m.id = 'pedManualModal';
        m.hidden = true;
        m.innerHTML =
            '<div class="modal__backdrop" data-manual-close></div>' +
            '<div class="modal__dialog" role="dialog" aria-modal="true" aria-labelledby="moTitulo" tabindex="-1">' +
                '<button class="modal__close" type="button" aria-label="Fechar" data-manual-close>' +
                    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>' +
                '<div class="modal__content">' +
                    '<div class="modal-head"><div class="modal-head__text">' +
                        '<span class="modal-eyebrow">Novo pedido manual</span>' +
                        '<h2 id="moTitulo">Registrar pedido</h2>' +
                    '</div></div>' +
                    formularioManualHTML() +
                '</div>' +
            '</div>';
        document.body.appendChild(m);
        m.addEventListener('click', (e) => { if (e.target.closest('[data-manual-close]')) fecharManual(); });
        m.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharManual(); });
    }

    function formularioManualHTML() {
        return '<form class="mo-form" id="moForm" novalidate>' +
            '<div class="mo-grid">' +
                '<label class="mo-field is-full"><span>Nome do cliente *</span>' +
                    '<input type="text" name="customer" maxlength="80" autocomplete="off" placeholder="Ex: Maria Silva" required></label>' +
                '<label class="mo-field"><span>Telefone (WhatsApp)</span>' +
                    '<input type="tel" name="phone" maxlength="20" autocomplete="off" placeholder="(47) 99999-9999"></label>' +
                '<label class="mo-field"><span>E-mail</span>' +
                    '<input type="email" name="email" maxlength="120" autocomplete="off" placeholder="cliente@email.com"></label>' +
                '<label class="mo-field"><span>Canal</span>' +
                    '<select name="channel"><option value="physical">Loja física</option><option value="online">Loja online</option></select></label>' +
                '<label class="mo-field"><span>Forma de pagamento</span>' +
                    '<select name="payment_method"><option value="pix">Pix</option><option value="card">Cartão</option><option value="cash">Dinheiro</option><option value="transfer">Transferência</option></select></label>' +
                '<label class="mo-field"><span>Status do pagamento</span>' +
                    '<select name="payment_status"><option value="awaiting">Aguardando</option><option value="paid">Pago</option></select></label>' +
                '<label class="mo-field"><span>Desconto (R$)</span>' +
                    '<input type="number" name="discount" min="0" step="0.01" value="0"></label>' +
            '</div>' +
            '<div>' +
                '<span class="mo-lines-title">Itens do pedido *</span>' +
                '<div class="mo-lines" id="moLines"></div>' +
                '<button type="button" class="mo-add" id="moAddLine">' +
                    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Adicionar item</button>' +
            '</div>' +
            '<label class="mo-field is-full"><span>Observação (opcional)</span>' +
                '<textarea name="note" maxlength="240" placeholder="Anotações internas sobre o pedido"></textarea></label>' +
            '<div class="mo-summary"><span>Total do pedido</span><strong id="moTotal">R$ 0,00</strong></div>' +
            '<p class="mo-error" id="moErro" hidden></p>' +
            '<div class="mo-actions">' +
                '<button type="button" class="btn" data-manual-close>Cancelar</button>' +
                '<button type="submit" class="btn btn--primary">Criar pedido</button>' +
            '</div>' +
        '</form>';
    }

    function linhaManualHTML() {
        return '<div class="mo-line">' +
            '<label class="mo-field"><span>Produto</span><input type="text" name="ln-name" placeholder="Nome do produto" autocomplete="off"></label>' +
            '<label class="mo-field"><span>Qtd</span><input type="number" name="ln-qty" min="1" step="1" value="1"></label>' +
            '<label class="mo-field"><span>Preço un.</span><input type="number" name="ln-price" min="0" step="0.01" value="0"></label>' +
            '<button type="button" class="mo-line-del" aria-label="Remover item"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M7 7l1 13h8l1-13"/></svg></button>' +
        '</div>';
    }

    function ligarPedidoManual(P) {
        const botao = $('#btnNovoPedido');
        if (botao) botao.addEventListener('click', () => abrirManual(P));
    }

    function abrirManual(P) {
        const m = $('#pedManualModal');
        const lines = $('#moLines');
        const form = $('#moForm');
        form.reset();
        lines.innerHTML = linhaManualHTML(); // começa com uma linha
        $('#moErro').hidden = true;

        const recalc = () => {
            let soma = 0;
            $$('.mo-line', lines).forEach((ln) => {
                const q = parseFloat($('[name="ln-qty"]', ln).value) || 0;
                const p = parseFloat($('[name="ln-price"]', ln).value) || 0;
                soma += q * p;
            });
            const desc = parseFloat(form.discount.value) || 0;
            $('#moTotal').textContent = P.money.format(Math.max(0, soma - desc));
        };

        // onclick/oninput (não addEventListener) evita empilhar handlers a cada abertura
        $('#moAddLine').onclick = () => { lines.insertAdjacentHTML('beforeend', linhaManualHTML()); recalc(); };
        lines.onclick = (e) => {
            const del = e.target.closest('.mo-line-del');
            if (del) { if ($$('.mo-line', lines).length > 1) del.closest('.mo-line').remove(); recalc(); }
        };
        form.oninput = recalc;
        form.onsubmit = (e) => { e.preventDefault(); salvarPedidoManual(form, lines, P); };
        recalc();

        m.hidden = false;
        document.body.classList.add('modal-aberto');
        requestAnimationFrame(() => m.classList.add('is-open'));
        const dlg = $('.modal__dialog', m);
        if (dlg) dlg.focus();
    }

    function fecharManual() {
        const m = $('#pedManualModal');
        if (!m || m.hidden) return;
        m.classList.remove('is-open');
        window.setTimeout(() => { m.hidden = true; }, 180);
        if (!$('#pedDrawer') || $('#pedDrawer').hidden) document.body.classList.remove('modal-aberto');
    }

    function salvarPedidoManual(form, lines, P) {
        const erro = $('#moErro');
        const nome = form.customer.value.trim();
        if (!nome) return mostrarErro(erro, 'Informe o nome do cliente.');

        const linhas = [];
        $$('.mo-line', lines).forEach((ln) => {
            const n = $('[name="ln-name"]', ln).value.trim();
            const q = parseInt($('[name="ln-qty"]', ln).value, 10) || 0;
            const pr = parseFloat($('[name="ln-price"]', ln).value) || 0;
            if (n && q > 0) linhas.push({ name: n, variant: '', qty: q, unit_price: pr });
        });
        if (!linhas.length) return mostrarErro(erro, 'Adicione ao menos um item com nome e quantidade.');

        const subtotal = linhas.reduce((s, l) => s + l.qty * l.unit_price, 0);
        const desconto = Math.max(0, parseFloat(form.discount.value) || 0);
        const total = Math.max(0, subtotal - desconto);
        const itens = linhas.reduce((s, l) => s + l.qty, 0);

        const pedido = {
            code: proximoCodigoManual(),
            customer: nome,
            customer_phone: form.phone.value.trim(),
            customer_email: form.email.value.trim(),
            channel: form.channel.value,
            payment_method: form.payment_method.value,
            payment_status: form.payment_status.value,
            status: 'pending',
            manual: true,
            stageIndex: 0,
            items: itens,
            subtotal: subtotal,
            discount: desconto,
            shipping: 0,
            coupon: null,
            lines: linhas,
            note: form.note.value.trim(),
            total: total,
            created_at: new Date().toISOString()
        };

        // Persiste (modo demo) e recarrega a lista combinada
        const manuais = lerManuais();
        manuais.unshift(pedido);
        salvarManuais(manuais);
        pedidos = combinarPedidos(dados);

        fecharManual();
        renderResumo(P);
        desenhar(P);
        abrirDrawer(pedido, P); // abre já no pedido criado, pronto para passar etapas
    }

    function mostrarErro(el, msg) {
        if (!el) return;
        el.textContent = msg;
        el.hidden = false;
    }

    function proximoCodigoManual() {
        const manuais = lerManuais();
        let maior = 0;
        manuais.forEach((o) => {
            const m = /^#M(\d+)$/.exec(o.code || '');
            if (m) maior = Math.max(maior, parseInt(m[1], 10));
        });
        return '#M' + String(maior + 1).padStart(3, '0');
    }

    /* ════════════════════════ Utilitários ════════════════════════ */
    function inicial(nome) {
        const p = String(nome || '').trim().split(/\s+/);
        return (((p[0] || '')[0] || '') + ((p[1] || '')[0] || '')) || '?';
    }
    // Escape para os poucos pontos onde P.esc não está no escopo (pills).
    function escHtml(s) {
        return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
})();