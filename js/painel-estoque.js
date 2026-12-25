/* ══════════════════════════════════════════════════════════════
   AMO COSMÉTICOS — PAINEL ADMIN · página de Estoque
   Tabela por produto e variante, filtros, alerta de estoque mínimo
   e histórico de movimentações. Campos novos são OPCIONAIS.
   ══════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    const $ = (sel, ctx = document) => ctx.querySelector(sel);
    const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

    /* Tipos de movimentação e como cada um aparece. */
    const MOVIMENTO = {
        entrada: { nome: 'Entrada', tag: 'ok' },
        venda: { nome: 'Venda', tag: 'info' },
        ajuste: { nome: 'Ajuste', tag: 'low' },
        avaria: { nome: 'Avaria', tag: 'out' },
        devolucao: { nome: 'Devolução', tag: 'muted' }
    };

    const DIAS_PARADO = 30;   // a partir daqui o produto é considerado sem movimentação
    let itens = [];           // lista completa, filtrada na tela

    document.addEventListener('painel:dados', (e) => iniciar(e.detail));
    // Se o dashboard.js já publicou os dados antes deste arquivo ser avaliado,
    // roda imediatamente em vez de esperar um evento que não virá de novo.
    if (window.AMO_PAINEL_DADOS) iniciar(window.AMO_PAINEL_DADOS);

    function iniciar(dados) {
        const P = window.AmoPainel;
        if (!P || !dados) return;
        renderKpisEstoque(dados, P);
        prepararTabela(dados, P);
        renderMovimentacoes(dados, P);
    }

    /* Situação do item a partir do estoque e do mínimo. */
    function situacao(item) {
        if (item.stock === 0) return { nome: 'Esgotado', tag: 'out' };
        if (item.threshold && item.stock <= item.threshold) return { nome: 'Baixo', tag: 'low' };
        return { nome: 'Normal', tag: 'ok' };
    }

    /* ── KPIs do topo ── */
    function renderKpisEstoque(d, P) {
        if (!$('[data-ekpi="produtos"]')) return;
        const s = d.stock || {};
        const lista = s.items || [];
        const parados = s.idle_products != null
            ? s.idle_products
            : lista.filter((i) => (i.idle_days || 0) >= DIAS_PARADO).length;
        const reservado = typeof s.reserved === 'number' ? s.reserved : null;
        const disponivel = typeof s.available === 'number'
            ? s.available
            : (reservado !== null ? Math.max(0, s.units - reservado) : s.units);

        const set = (chave, valor, rodape) => {
            const el = $('[data-ekpi="' + chave + '"]');
            if (el) el.textContent = valor == null ? '—' : valor;
            const pe = $('[data-ekpi-foot="' + chave + '"]');
            if (pe) pe.innerHTML = rodape ? '<span class="kpi-note">' + rodape + '</span>' : '';
        };

        set('produtos', s.total_products != null ? P.int.format(s.total_products) : null, 'produtos ativos');
        set('unidades', s.units != null ? P.int.format(s.units) : null, 'em estoque físico');
        set('investido', s.invested_value != null ? P.money.format(s.invested_value) : null,
            s.invested_value != null ? 'custo × quantidade' : 'cadastre o custo dos produtos');
        set('baixo', s.low != null ? P.int.format(s.low) : null, 'abaixo do mínimo');
        set('esgotado', s.out != null ? P.int.format(s.out) : null, 'sem nenhuma unidade');
        set('reservado', reservado !== null ? P.int.format(reservado) : null,
            reservado !== null ? 'separados para pedidos' : 'sem reserva informada');
        set('disponivel', disponivel != null ? P.int.format(disponivel) : null, 'físico − reservado');
        set('parados', P.int.format(parados), 'sem vender há ' + DIAS_PARADO + '+ dias');
    }

    /* ── Tabela de produtos e variantes ── */
    function prepararTabela(d, P) {
        const corpo = $('#tblEstoqueBody');
        if (!corpo) return;
        const secao = $('#inventario');
        itens = (d.stock && d.stock.items) || [];

        if (!itens.length) {
            // Sem a lista detalhada, o painel avisa em vez de mostrar tabela vazia.
            if (secao) secao.hidden = true;
            return;
        }
        if (secao) secao.hidden = false;

        preencherCategorias();
        $$('#inventario [data-filtro-estoque]').forEach((el) => {
            const evento = el.tagName === 'INPUT' ? 'input' : 'change';
            el.addEventListener(evento, () => desenhar(P));
        });
        desenhar(P);
    }

    /* Preenche o select de categorias com o que existe na própria lista. */
    function preencherCategorias() {
        const sel = $('#estoqueCategoria');
        if (!sel) return;
        const categorias = [...new Set(itens.map((i) => i.category).filter(Boolean))].sort();
        categorias.forEach((c) => {
            const opt = document.createElement('option');
            opt.value = c; opt.textContent = c;
            sel.append(opt);
        });
    }

    function desenhar(P) {
        const corpo = $('#tblEstoqueBody');
        const busca = ($('#estoqueBusca') ? $('#estoqueBusca').value : '').trim().toLowerCase();
        const categoria = $('#estoqueCategoria') ? $('#estoqueCategoria').value : 'all';
        const situ = $('#estoqueSituacao') ? $('#estoqueSituacao').value : 'all';

        const filtrados = itens.filter((i) => {
            const texto = (i.name + ' ' + (i.variant || '') + ' ' + (i.sku || '')).toLowerCase();
            if (busca && !texto.includes(busca)) return false;
            if (categoria !== 'all' && i.category !== categoria) return false;
            if (situ === 'parado') return (i.idle_days || 0) >= DIAS_PARADO;
            if (situ !== 'all' && situacao(i).nome.toLowerCase() !== situ) return false;
            return true;
        });

        corpo.innerHTML = '';
        if (!filtrados.length) {
            corpo.innerHTML = '<tr class="empty-row"><td colspan="6">Nenhum produto encontrado com esses filtros.</td></tr>';
        } else {
            filtrados.forEach((i) => {
                const st = situacao(i);
                const parado = (i.idle_days || 0) >= DIAS_PARADO;
                const tr = document.createElement('tr');
                tr.innerHTML =
                    '<td><span class="cell-strong">' + P.esc(i.name) + '</span>' +
                        (i.sku ? '<span class="cell-sub">' + P.esc(i.sku) + '</span>' : '') + '</td>' +
                    '<td>' + P.esc(i.category || '—') + '</td>' +
                    '<td>' + P.esc(i.variant || '—') + '</td>' +
                    '<td class="num cell-strong">' + P.int.format(i.stock) + '</td>' +
                    '<td class="num">' + (i.threshold != null ? P.int.format(i.threshold) : '—') + '</td>' +
                    '<td><span class="tag tag--' + st.tag + '">' + st.nome + '</span>' +
                        (parado ? '<span class="cell-sub">parado há ' + i.idle_days + ' dias</span>' : '') + '</td>';
                corpo.append(tr);
            });
        }
        const contador = $('#estoqueCount');
        if (contador) {
            contador.textContent = filtrados.length === itens.length
                ? P.int.format(itens.length) + ' itens'
                : P.int.format(filtrados.length) + ' de ' + P.int.format(itens.length) + ' itens';
        }
    }

    /* ── Histórico de movimentações ── */
    function renderMovimentacoes(d, P) {
        const corpo = $('#tblMovBody');
        if (!corpo) return;
        const secao = $('#movimentacoes');
        const movs = (d.stock && d.stock.movements) || [];
        if (!movs.length) { if (secao) secao.hidden = true; return; }
        if (secao) secao.hidden = false;

        corpo.innerHTML = '';
        movs.forEach((m) => {
            const tipo = MOVIMENTO[m.type] || { nome: m.type, tag: 'muted' };
            const quando = new Date(m.date);
            const positivo = m.qty > 0;
            const tr = document.createElement('tr');
            tr.innerHTML =
                '<td>' + quando.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) +
                    '<span class="cell-sub">' + quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '</span></td>' +
                '<td><span class="cell-strong">' + P.esc(m.product) + '</span>' +
                    (m.variant ? '<span class="cell-sub">' + P.esc(m.variant) + '</span>' : '') + '</td>' +
                '<td><span class="tag tag--' + tipo.tag + '">' + P.esc(tipo.nome) + '</span></td>' +
                '<td class="num cell-strong">' + (positivo ? '+' : '') + P.int.format(m.qty) + '</td>' +
                '<td>' + P.esc(m.user || '—') + '<span class="cell-sub">' + P.esc(m.note || '') + '</span></td>';
            corpo.append(tr);
        });
    }
})();