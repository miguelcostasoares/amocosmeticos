/* ══════════════════════════════════════════════════════════════
   AMO COSMÉTICOS — PAINEL ADMIN · página de Pedidos
   Centraliza pedidos dos dois canais, separa status do pedido do
   status do pagamento e mostra o fluxo de separação/conclusão.
   Campos novos (channel, payment_status, items) são OPCIONAIS.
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
    const ETAPA_ATUAL = { pending: 1, paid: 2, shipped: 3, delivered: 5, canceled: -1 };

    let pedidos = [];
    let filtroStatus = 'all';
    let filtroCanal = 'all';
    let selecionado = null;

    document.addEventListener('painel:dados', (e) => iniciar(e.detail));
    // Se o dashboard.js já publicou os dados antes deste arquivo ser avaliado,
    // roda imediatamente em vez de esperar um evento que não virá de novo.
    if (window.AMO_PAINEL_DADOS) iniciar(window.AMO_PAINEL_DADOS);

    function iniciar(dados) {
        const P = window.AmoPainel;
        if (!P || !dados) return;
        pedidos = dados.recent_orders || [];
        renderResumo(P);
        ligarFiltros(P);
        desenhar(P);
    }

    /* ── Tiles de resumo (por status e por canal) ── */
    function renderResumo(P) {
        if (!$('[data-ped]')) return;
        const contar = (fn) => pedidos.filter(fn).length;
        const somar = (fn) => pedidos.filter(fn).reduce((s, o) => s + (o.total || 0), 0);

        const set = (chave, valor) => {
            const el = $('[data-ped="' + chave + '"]');
            if (el) el.textContent = valor;
        };
        set('total', P.int.format(pedidos.length));
        Object.keys(P.STATUS).forEach((st) => set(st, P.int.format(contar((o) => o.status === st))));
        set('physical', P.int.format(contar((o) => o.channel === 'physical')));
        set('online', P.int.format(contar((o) => o.channel === 'online')));
        // Cancelados não entram no valor total — mesma regra do faturamento.
        set('value', P.money.format(somar((o) => o.status !== 'canceled')));
        set('awaiting', P.int.format(contar((o) => o.payment_status === 'awaiting')));
    }

    /* ── Filtros de status, canal e busca ── */
    function ligarFiltros(P) {
        const porStatus = $('#pedStatus');
        if (porStatus) {
            porStatus.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-order-status]');
                if (!btn) return;
                filtroStatus = btn.dataset.orderStatus;
                marcar(porStatus, btn);
                desenhar(P);
            });
        }
        const porCanal = $('#pedCanal');
        if (porCanal) {
            porCanal.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-order-channel]');
                if (!btn) return;
                filtroCanal = btn.dataset.orderChannel;
                marcar(porCanal, btn);
                desenhar(P);
            });
        }
        const busca = $('#pedBusca');
        if (busca) busca.addEventListener('input', () => desenhar(P));
    }

    function marcar(grupo, ativo) {
        $$('button', grupo).forEach((b) => {
            const on = b === ativo;
            b.classList.toggle('is-active', on);
            b.setAttribute('aria-selected', String(on));
        });
    }

    /* ── Tabela de pedidos ── */
    function desenhar(P) {
        const corpo = $('#tblPedidosBody');
        if (!corpo) return;
        const termo = ($('#pedBusca') ? $('#pedBusca').value : '').trim().toLowerCase();

        const filtrados = pedidos.filter((o) => {
            if (filtroStatus !== 'all' && o.status !== filtroStatus) return false;
            if (filtroCanal !== 'all' && o.channel !== filtroCanal) return false;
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
                    '<td class="cell-strong">' + P.esc(o.code) + '</td>' +
                    '<td>' + quando.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) +
                        '<span class="cell-sub">' + quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '</span></td>' +
                    '<td>' + P.esc(o.customer) + '</td>' +
                    '<td>' + (o.channel ? '<span class="tag tag--info">' + CANAL[o.channel] + '</span>' : '—') + '</td>' +
                    '<td class="num cell-strong">' + P.money.format(o.total) +
                        (o.items ? '<span class="cell-sub">' + P.int.format(o.items) + ' item(ns)</span>' : '') + '</td>' +
                    '<td>' + (pag ? '<span class="tag tag--' + (PAGAMENTO_TAG[pag] || 'muted') + '">' + (PAGAMENTO[pag] || pag) + '</span>' : '—') +
                        (o.payment_method ? '<span class="cell-sub">' + P.esc(METODO[o.payment_method] || o.payment_method) + '</span>' : '') + '</td>' +
                    '<td><span class="tag tag--' + (STATUS_TAG[o.status] || 'muted') + '">' + P.esc(P.STATUS[o.status] || o.status) + '</span></td>';
                tr.addEventListener('click', () => {
                    selecionado = o;
                    renderDetalhe(o, P);
                    $$('#tblPedidosBody tr').forEach((l) => l.classList.toggle('is-selected', l === tr));
                });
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

    /* ── Detalhe do pedido, com fluxo de status ── */
    function renderDetalhe(o, P) {
        const caixa = $('#pedDetalhe');
        if (!caixa) return;
        const quando = new Date(o.created_at);
        const pag = o.payment_status;

        caixa.innerHTML =
            '<div class="detail-head">' +
                '<span class="detail-title">Pedido ' + P.esc(o.code) +
                    '<small>' + P.esc(o.customer) + ' · ' +
                    quando.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + '</small></span>' +
            '</div>' +
            fluxo(o) +
            '<div class="detail-grid" style="margin-top:16px">' +
                '<div class="detail-cell"><span>Valor total</span><strong>' + P.money.format(o.total) + '</strong></div>' +
                '<div class="detail-cell"><span>Itens</span><strong>' + (o.items != null ? P.int.format(o.items) : '—') + '</strong></div>' +
            '</div>' +
            '<ul class="detail-lines">' +
                '<li><span>Origem</span><strong>' + (o.channel ? CANAL[o.channel] : '—') + '</strong></li>' +
                '<li><span>Forma de pagamento</span><strong>' + (o.payment_method ? P.esc(METODO[o.payment_method] || o.payment_method) : '—') + '</strong></li>' +
                '<li><span>Status do pagamento</span><strong>' + (pag ? (PAGAMENTO[pag] || pag) : '—') + '</strong></li>' +
                '<li><span>Status do pedido</span><strong>' + P.esc(P.STATUS[o.status] || o.status) + '</strong></li>' +
            '</ul>' +
            '<p class="needs-data" style="margin-top:14px">' +
                '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/></svg>' +
                '<span>Os <strong>itens do pedido</strong> e o <strong>checklist de embalagem</strong> aparecem aqui ' +
                'assim que a API expuser as linhas de <strong>order_items</strong> por pedido.</span></p>';
    }

    /* Monta a trilha de etapas do pedido. */
    function fluxo(o) {
        if (o.status === 'canceled') {
            return '<div class="flow"><span class="flow-step is-current" style="background:var(--danger-soft);color:var(--danger)">' +
                '<i>!</i>Pedido cancelado</span></div>';
        }
        const atual = ETAPA_ATUAL[o.status] != null ? ETAPA_ATUAL[o.status] : 0;
        return '<div class="flow">' + ETAPAS.map((nome, i) => {
            const classe = i < atual ? ' is-done' : (i === atual ? ' is-current' : '');
            const marca = i < atual ? '✓' : String(i + 1);
            return '<span class="flow-step' + classe + '"><i>' + marca + '</i>' + nome + '</span>' +
                (i < ETAPAS.length - 1 ? '<span class="flow-sep"></span>' : '');
        }).join('') + '</div>';
    }
})();