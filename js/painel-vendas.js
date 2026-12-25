/* ══════════════════════════════════════════════════════════════
   AMO COSMÉTICOS — PAINEL ADMIN · página de Vendas
   Complementa o dashboard.js: escuta o evento 'painel:dados' e
   preenche os blocos exclusivos desta página. Todos os campos novos
   são OPCIONAIS — sem eles, o bloco se oculta ou mostra "—".
   ══════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    const $ = (sel, ctx = document) => ctx.querySelector(sel);
    const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

    /* Rótulos de pagamento e canal (espelham o contrato da API). */
    const PAGAMENTO = { paid: 'Pago', awaiting: 'Aguardando', refused: 'Recusado', refunded: 'Estornado' };
    const PAGAMENTO_TAG = { paid: 'ok', awaiting: 'low', refused: 'out', refunded: 'muted' };
    const METODO = { pix: 'Pix', card: 'Cartão', cash: 'Dinheiro', transfer: 'Transferência' };
    const CANAL = { physical: 'Loja física', online: 'Loja online' };

    document.addEventListener('painel:dados', (e) => iniciar(e.detail));
    // Se o dashboard.js já publicou os dados antes deste arquivo ser avaliado,
    // roda imediatamente em vez de esperar um evento que não virá de novo.
    if (window.AMO_PAINEL_DADOS) iniciar(window.AMO_PAINEL_DADOS);

    function iniciar(dados) {
        const P = window.AmoPainel;
        if (!P || !dados) return;
        renderKpisVendas(dados, P);
        renderMeta(dados, P);
        renderComparacao(dados, P);
        renderMaisVendidos(dados, P);
        renderVendasRecentes(dados, P);
        renderCaixa(dados, P);
    }

    /* Preenche um cartão de KPI da página; aceita valor ausente. */
    function preencher(chave, valor, rodape) {
        const alvo = $('[data-vkpi="' + chave + '"]');
        if (!alvo) return;
        alvo.textContent = valor == null ? '—' : valor;
        const pe = $('[data-vkpi-foot="' + chave + '"]');
        if (pe) pe.innerHTML = rodape || '';
    }

    const nota = (txt) => '<span class="kpi-note">' + txt + '</span>';

    /* ── KPIs do topo ── */
    function renderKpisVendas(d, P) {
        if (!$('[data-vkpi="revenue"]')) return;
        const k = d.kpis || {};
        const resumo = d.sales_summary || {};
        const canais = d.channels || {};
        const pedidos = (k.avg_ticket && k.avg_ticket.orders) || null;

        preencher('revenue', k.month_revenue ? P.money.format(k.month_revenue.value) : null,
            P.deltaChip(k.month_revenue ? k.month_revenue.delta_pct : null) + nota('faturamento bruto do mês'));

        preencher('orders', pedidos != null ? P.int.format(pedidos) : null, nota('vendas no mês'));

        preencher('ticket', k.avg_ticket ? P.money.format(k.avg_ticket.value) : null, nota('por venda'));

        preencher('units', resumo.units_sold != null ? P.int.format(resumo.units_sold) : null,
            nota(resumo.units_sold != null ? 'unidades comercializadas' : 'sem dado de unidades'));

        preencher('physical', canais.physical ? P.money.format(canais.physical.revenue) : null,
            nota(canais.physical ? P.int.format(canais.physical.orders) + ' pedidos no PDV' : 'canal não informado'));

        preencher('online', canais.online ? P.money.format(canais.online.revenue) : null,
            nota(canais.online ? P.int.format(canais.online.orders) + ' pedidos pelo site' : 'canal não informado'));

        preencher('discounts', resumo.discounts != null ? P.money.format(resumo.discounts) : null,
            nota(resumo.discounts != null ? 'deixou de faturar' : 'registre descontos na venda'));

        // Faturamento ≠ recebido ≠ lucro: os três aparecem separados de propósito.
        preencher('received', resumo.received != null ? P.money.format(resumo.received) : null,
            nota(resumo.received != null ? 'dinheiro já compensado' : 'sem baixa de pagamento'));

        const lucro = d.profit;
        preencher('profit', lucro && typeof lucro.value === 'number' ? P.money.format(lucro.value) : null,
            lucro && typeof lucro.value === 'number'
                ? P.deltaChip(lucro.delta_pct) + nota(lucro.margin_pct != null ? 'margem ' + lucro.margin_pct + '%' : 'no mês')
                : nota('cadastre o custo dos produtos'));
    }

    /* ── Meta mensal ── */
    function renderMeta(d, P) {
        const bloco = $('#metaBloco');
        if (!bloco) return;
        const meta = d.goal;
        if (!meta || !meta.target) { bloco.hidden = true; return; }
        bloco.hidden = false;
        const pct = Math.min(100, Math.round((meta.current / meta.target) * 100));
        const falta = Math.max(0, meta.target - meta.current);
        $('[data-meta="valor"]').textContent = P.money.format(meta.current);
        $('[data-meta="alvo"]').textContent = 'de ' + P.money.format(meta.target);
        $('[data-meta="barra"]').style.width = pct + '%';
        $('[data-meta="pct"]').innerHTML = '<strong>' + pct + '% alcançado</strong>';
        $('[data-meta="falta"]').textContent = falta > 0
            ? 'faltam ' + P.money.format(falta)
            : 'meta batida ✓';
    }

    /* ── Comparação com o período anterior ── */
    function renderComparacao(d, P) {
        const lista = $('#cmpList');
        if (!lista) return;
        const cmp = d.period_comparison;
        const secao = $('#comparativo');
        if (!cmp || !cmp.rows || !cmp.rows.length) { if (secao) secao.hidden = true; return; }
        if (secao) secao.hidden = false;

        const sub = $('#cmpSubtitle');
        if (sub) sub.textContent = (cmp.current_label || 'Período atual') + ' × ' + (cmp.previous_label || 'anterior');

        lista.innerHTML = '';
        cmp.rows.forEach((r) => {
            const fmt = (v) => r.format === 'money' ? P.money.format(v) : P.int.format(v);
            const variacao = r.previous ? Math.round((r.current / r.previous - 1) * 100) : null;
            const li = document.createElement('li');
            li.innerHTML =
                '<div class="cmp-row">' +
                    '<span class="cmp-name">' + P.esc(r.name) +
                        '<small>antes: ' + fmt(r.previous) + '</small></span>' +
                    '<span class="cmp-value">' + fmt(r.current) + '</span>' +
                    P.deltaChip(variacao) +
                '</div>';
            lista.append(li);
        });
    }

    /* ── Tabela de mais vendidos + destaques calculados ── */
    function renderMaisVendidos(d, P) {
        const corpo = $('#tblTopBody');
        if (!corpo) return;
        const produtos = d.top_products || [];
        corpo.innerHTML = '';
        if (!produtos.length) {
            corpo.innerHTML = '<tr class="empty-row"><td colspan="4">Nenhuma venda registrada neste mês.</td></tr>';
            return;
        }
        produtos.forEach((p) => {
            const tr = document.createElement('tr');
            tr.innerHTML =
                '<td><span class="cell-strong">' + P.esc(p.name) + '</span>' +
                    (p.category ? '<span class="cell-sub">' + P.esc(p.category) + '</span>' : '') + '</td>' +
                '<td class="num">' + P.int.format(p.sold) + '</td>' +
                '<td class="num cell-strong">' + P.money.format(p.revenue) + '</td>' +
                '<td class="num">' + P.money.format(p.sold ? p.revenue / p.sold : 0) + '</td>';
            corpo.append(tr);
        });
        renderDestaques(d, P, produtos);
    }

    /* Destaques derivados dos dados que já temos (sem campo novo). */
    function renderDestaques(d, P, produtos) {
        const lista = $('#destaquesList');
        if (!lista) return;
        const porReceita = [...produtos].sort((a, b) => b.revenue - a.revenue)[0];
        const menosVendido = [...produtos].sort((a, b) => a.sold - b.sold)[0];

        // Vende bem mas está com estoque baixo: cruza o ranking com o estoque.
        const itens = (d.stock && d.stock.items) || [];
        const emRisco = produtos.find((p) => itens.some((i) =>
            i.name === p.name && i.stock <= (i.threshold || 0)));

        const linhas = [
            { rotulo: 'Maior faturamento', valor: porReceita ? porReceita.name : null, extra: porReceita ? P.money.format(porReceita.revenue) : '' },
            { rotulo: 'Menos vendido do ranking', valor: menosVendido ? menosVendido.name : null, extra: menosVendido ? P.int.format(menosVendido.sold) + ' un.' : '' },
            { rotulo: 'Vende bem e está acabando', valor: emRisco ? emRisco.name : 'Nenhum no momento', extra: emRisco ? 'repor com urgência' : '✓' }
        ];
        lista.innerHTML = '';
        linhas.forEach((l) => {
            const li = document.createElement('li');
            li.innerHTML = '<span>' + l.rotulo + '</span><strong>' + P.esc(l.valor || '—') +
                (l.extra ? ' <small class="cell-sub" style="display:inline">· ' + P.esc(l.extra) + '</small>' : '') + '</strong>';
            lista.append(li);
        });
    }

    /* ── Tabela de vendas recentes (com canal e pagamento) ── */
    function renderVendasRecentes(d, P) {
        const corpo = $('#tblVendasBody');
        if (!corpo) return;
        const pedidos = d.recent_orders || [];

        // A coluna de responsável só aparece se o backend enviar 'seller'.
        const temVendedor = pedidos.some((o) => o.seller);
        const cabecalho = $('#tblVendasHead');
        if (cabecalho && temVendedor && !$('[data-col="seller"]', cabecalho)) {
            const th = document.createElement('th');
            th.dataset.col = 'seller';
            th.textContent = 'Responsável';
            cabecalho.append(th);
        }

        corpo.innerHTML = '';
        if (!pedidos.length) {
            corpo.innerHTML = '<tr class="empty-row"><td colspan="6">Nenhuma venda registrada.</td></tr>';
            return;
        }
        pedidos.forEach((o) => {
            const quando = new Date(o.created_at);
            const pag = o.payment_status;
            const tr = document.createElement('tr');
            tr.innerHTML =
                '<td class="cell-strong">' + P.esc(o.code) + '</td>' +
                '<td>' + quando.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) +
                    '<span class="cell-sub">' + quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '</span></td>' +
                '<td>' + P.esc(o.customer) + '</td>' +
                '<td>' + (o.channel ? '<span class="tag tag--info">' + CANAL[o.channel] + '</span>' : '—') + '</td>' +
                '<td class="num cell-strong">' + P.money.format(o.total) + '</td>' +
                '<td>' + (o.payment_method ? P.esc(METODO[o.payment_method] || o.payment_method) : '—') +
                    (pag ? '<span class="cell-sub"><span class="tag tag--' + (PAGAMENTO_TAG[pag] || 'muted') + '">' +
                        (PAGAMENTO[pag] || pag) + '</span></span>' : '') + '</td>' +
                (temVendedor ? '<td>' + P.esc(o.seller || '—') + '</td>' : '');
            corpo.append(tr);
        });
    }

    /* ── Fechamento de caixa da loja física ── */
    function renderCaixa(d, P) {
        const secao = $('#caixa');
        if (!secao) return;
        const c = d.cash_register;
        if (!c) { secao.hidden = true; return; }
        secao.hidden = false;

        const dinheiro = c.sales_cash || 0;
        const cartao = c.sales_card || 0;
        const pix = c.sales_pix || 0;
        const total = dinheiro + cartao + pix;
        const esperado = c.expected_cash != null
            ? c.expected_cash
            : (c.opening_amount || 0) + dinheiro - (c.withdrawals || 0);

        const set = (chave, valor) => {
            const el = $('[data-caixa="' + chave + '"]');
            if (el) el.textContent = valor;
        };
        set('abertura', P.money.format(c.opening_amount || 0));
        set('dinheiro', P.money.format(dinheiro));
        set('cartao', P.money.format(cartao));
        set('pix', P.money.format(pix));
        set('retiradas', P.money.format(c.withdrawals || 0));
        set('total', P.money.format(total));
        set('esperado', P.money.format(esperado));

        const selo = $('[data-caixa="status"]');
        if (selo) {
            const aberto = c.status === 'aberto';
            selo.textContent = aberto ? 'Caixa aberto' : 'Caixa fechado';
            selo.className = 'tag tag--' + (aberto ? 'ok' : 'muted');
        }
        const quem = $('[data-caixa="operador"]');
        if (quem) {
            const desde = c.opened_at
                ? new Date(c.opened_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
                : null;
            quem.textContent = (c.operator || 'Operador não informado') + (desde ? ' · desde ' + desde : '');
        }
    }
})();