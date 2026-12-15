/* AMO COSMÉTICOS — PAINEL ADMIN (depende de api.js e Chart.js) */
(function () {
    'use strict';

    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => Array.from(document.querySelectorAll(sel));
    const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

    /* Estado do gráfico de vendas */
    const chartState = { type: 'bar', period: '7d', chart: null, donut: null, lastData: null };

    const PERIOD_LABELS = {
        today: 'Vendas de hoje',
        '7d': 'Vendas dos últimos 7 dias',
        week: 'Vendas da semana',
        month: 'Vendas do mês',
        year: 'Vendas do ano'
    };

    /* ── Dados: mock (se existir) ou API ── */
    function fetchDashboard() {
        if (window.AMO_ADMIN_MOCK) return Promise.resolve(window.AMO_ADMIN_MOCK);
        // O token será gravado pela futura tela de login
        return window.AmoAPI.getAdminDashboard(sessionStorage.getItem('amo_admin_token'));
    }

    /* ── Renderização ── */
    function renderKpis(data) {
        const yesterday = data.sales_7d[data.sales_7d.length - 2];
        const change = yesterday && yesterday.total
            ? Math.round((data.sales_today.total / yesterday.total - 1) * 100)
            : null;
        const values = {
            salesToday: money.format(data.sales_today.total),
            ordersToday: data.sales_today.count + ' pedidos' +
                (change === null ? '' : ', ' + (change > 0 ? '+' : '') + change + '% vs. ontem'),
            ticket: data.month_orders ? 'Ticket médio: ' + money.format(data.month_revenue / data.month_orders) : '',
            monthRevenue: money.format(data.month_revenue),
            pendingOrders: data.pending_orders,
            lowStockCount: data.low_stock_count
        };
        Object.entries(values).forEach(([key, value]) => {
            $('[data-kpi="' + key + '"]').textContent = value;
        });
    }

        /* Tooltip externo: cria/atualiza uma div posicionada sobre o canvas */
    function externalTooltipHandler(context) {
        const { chart, tooltip } = context;
        let el = chart.canvas.parentNode.querySelector('.chart-tooltip');
        if (!el) {
            el = document.createElement('div');
            el.className = 'chart-tooltip';
            chart.canvas.parentNode.appendChild(el);
        }

        if (tooltip.opacity === 0) {
            el.classList.remove('is-visible');
            return;
        }

        const point = tooltip.dataPoints[0];
        const value = point.parsed.y;
        const label = point.label;
        const idx = point.dataIndex;
        const series = chartState.lastData || [];
        const prev = series[idx - 1];
        const diff = prev && prev.total ? Math.round((value / prev.total - 1) * 100) : null;
        const avg = series.length ? series.reduce((s, d) => s + d.total, 0) / series.length : 0;
        const vsAvg = avg ? Math.round((value / avg - 1) * 100) : null;

        el.innerHTML =
            '<span class="chart-tooltip__date">' + label + '</span>' +
            '<div class="chart-tooltip__row">' +
                '<span><span class="chart-tooltip__dot"></span>Vendas</span>' +
                '<strong>' + money.format(value) + '</strong>' +
            '</div>' +
            '<div class="chart-tooltip__row">' +
                '<span><span class="chart-tooltip__dot"></span>Média do período</span>' +
                '<strong>' + money.format(avg) + '</strong>' +
            '</div>' +
            (diff !== null
                ? '<div class="chart-tooltip__foot">' +
                    '<span>vs. dia anterior</span>' +
                    '<strong class="' + (diff >= 0 ? 'is-up' : 'is-down') + '">' + (diff > 0 ? '+' : '') + diff + '%</strong>' +
                  '</div>'
                : '') +
            (vsAvg !== null
                ? '<div class="chart-tooltip__foot">' +
                    '<span>vs. média</span>' +
                    '<strong class="' + (vsAvg >= 0 ? 'is-up' : 'is-down') + '">' + (vsAvg > 0 ? '+' : '') + vsAvg + '%</strong>' +
                  '</div>'
                : '');

        const { offsetLeft, offsetTop } = chart.canvas;
        el.style.left = offsetLeft + tooltip.caretX + 'px';
        el.style.top = offsetTop + tooltip.caretY - 10 + 'px';
        el.classList.add('is-visible');
    }

    function buildDataset(type, days) {
        const base = { data: days.map((d) => d.total) };
        if (type === 'line') {
            return Object.assign(base, {
                borderColor: '#966f9a',
                backgroundColor: 'rgba(180,142,183,.18)',
                pointBackgroundColor: '#966f9a',
                pointRadius: 4,
                pointHoverRadius: 6,
                tension: .35,
                fill: true,
                borderWidth: 2
            });
        }
        return Object.assign(base, {
            backgroundColor: '#b48eb7',
            hoverBackgroundColor: '#966f9a',
            borderRadius: 6,
            maxBarThickness: 44
        });
    }

    function renderChart(days) {
        if (!window.Chart) return;
        chartState.lastData = days;

        const labels = days.map((d) => new Date(d.date + 'T00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }));
        const config = {
            type: chartState.type,
            data: { labels, datasets: [buildDataset(chartState.type, days)] },
            options: {
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: { enabled: false, external: externalTooltipHandler }
                },
                scales: {
                    x: { grid: { display: false } },
                    y: { beginAtZero: true, ticks: { callback: (v) => money.format(v) } }
                }
            }
        };

        if (chartState.chart) {
            chartState.chart.destroy();
        }
        chartState.chart = new window.Chart($('#salesChart'), config);

        const total = days.reduce((sum, d) => sum + d.total, 0);
        $('#chartSubtitle').textContent = 'Total no período: ' + money.format(total);
    }

    /* Filtra o mock de 7 dias para simular os outros períodos (troque pela API real depois) */
    function getDaysForPeriod(data, period) {
        const all = data.sales_7d;
        switch (period) {
            case 'today': return all.slice(-1);
            case 'week': return all.slice(-7);
            case 'month': return all; // placeholder até existir endpoint mensal
            case 'year': return all;  // placeholder até existir endpoint anual
            default: return all;
        }
    }

    function initChartFilters(data) {
        $('#periodFilters').addEventListener('click', (e) => {
            const btn = e.target.closest('[data-period]');
            if (!btn) return;
            chartState.period = btn.dataset.period;
            $$('#periodFilters .chip').forEach((c) => c.classList.toggle('is-active', c === btn));
            $('#chartTitle').textContent = PERIOD_LABELS[chartState.period] || PERIOD_LABELS['7d'];
            renderChart(getDaysForPeriod(data, chartState.period));
        });

        $('#typeFilters').addEventListener('click', (e) => {
            const btn = e.target.closest('[data-chart-type]');
            if (!btn) return;
            chartState.type = btn.dataset.chartType;
            $$('#typeFilters .chip-icon').forEach((c) => c.classList.toggle('is-active', c === btn));
            renderChart(getDaysForPeriod(data, chartState.period));
        });
    }

        const DONUT_COLORS = ['#b48eb7', '#966f9a', '#d4b8d6', '#6b5570', '#f0e4f1'];

    function renderDonut(topProducts) {
        const canvas = $('#topDonut');
        if (!window.Chart || !canvas || !topProducts || !topProducts.length) return;
        if (chartState.donut) chartState.donut.destroy();

        chartState.donut = new window.Chart(canvas, {
            type: 'doughnut',
            data: {
                labels: topProducts.map((p) => p.name),
                datasets: [{
                    data: topProducts.map((p) => p.sold),
                    backgroundColor: topProducts.map((_, i) => DONUT_COLORS[i % DONUT_COLORS.length]),
                    borderWidth: 2,
                    borderColor: '#fff'
                }]
            },
            options: {
                maintainAspectRatio: false,
                cutout: '68%',
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: { boxWidth: 10, font: { family: 'DM Sans', size: 11 }, color: '#6b5570' }
                    },
                    tooltip: { callbacks: { label: (ctx) => ctx.label + ': ' + ctx.parsed + ' un.' } }
                }
            }
        });
    }

    const STATUS = { pending: 'Pendente', paid: 'Pago', shipped: 'Enviado' };

    /* Lista genérica: cada linha tem título, detalhe, valor e (opcional) ações extras */
    function renderList(selector, rows, emptyText, renderExtra) {
        const list = $(selector);
        list.innerHTML = '';
        if (!rows.length) {
            list.textContent = emptyText;
            return;
        }
        rows.forEach((row, i) => {
            const [title, detail, value] = row;
            const li = document.createElement('li');
            const text = document.createElement('span');
            const small = document.createElement('small');
            text.textContent = title;
            small.textContent = detail;
            text.append(small);

            const strong = document.createElement('strong');
            strong.textContent = value;

            if (renderExtra) {
                const wrap = document.createElement('div');
                wrap.className = 'row-actions';
                wrap.append(strong, renderExtra(row, i));
                li.append(text, wrap);
            } else {
                li.append(text, strong);
            }
            list.append(li);
        });
    }

    function renderLists(data) {
        renderList('#stockList', data.low_stock.map((p) =>
            [p.name, p.variant || '', p.stock_quantity ? p.stock_quantity + ' un.' : 'Esgotado']
        ), 'Nenhum produto precisa de reposição.');

        renderList('#ordersList', (data.recent_orders || []).map((o) => [o.customer, o.code, money.format(o.total), o]),
            'Nenhum pedido ainda.',
            (row) => {
                const order = row[3];
                const badge = document.createElement('span');
                badge.className = 'status-badge status-badge--' + order.status;
                badge.textContent = STATUS[order.status] || order.status;

                const btn = document.createElement('button');
                btn.className = 'icon-btn';
                btn.type = 'button';
                btn.title = 'Ver pedido ' + order.code;
                btn.setAttribute('aria-label', 'Ver pedido ' + order.code);
                btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M3 12s3.5-7 9-7 9 7 9 7-3.5 7-9 7-9-7-9-7z"/><circle cx="12" cy="12" r="3"/></svg>';
                btn.addEventListener('click', () => { location.hash = '#pedidos'; });

                const wrap = document.createDocumentFragment();
                wrap.append(badge, btn);
                return wrap;
            });
        // ajusta o "detail" dos pedidos para incluir o código junto da badge
        $$('#ordersList li').forEach((li, i) => {
            const order = (data.recent_orders || [])[i];
            if (order) li.querySelector('small').textContent = order.code;
        });

        const maxSold = Math.max(1, ...((data.top_products || []).map((p) => p.sold)));
        renderList('#topList', (data.top_products || []).map((p, i) => [p.name, '', p.sold + ' un.', p, i]),
            'Nenhuma venda neste mês.',
            null);
        renderTopList(data.top_products || [], maxSold);

        renderDonut(data.top_products);
    }

    /* Mais vendidos: layout especial com rank + barra de proporção */
    function renderTopList(products, maxSold) {
        const list = $('#topList');
        list.innerHTML = '';
        if (!products.length) {
            list.textContent = 'Nenhuma venda neste mês.';
            return;
        }
        products.forEach((p, i) => {
            const li = document.createElement('li');
            const pct = Math.round((p.sold / maxSold) * 100);
            li.innerHTML =
                '<div class="top-row">' +
                    '<span><span class="top-rank">' + (i + 1) + '</span>' + p.name + '</span>' +
                    '<strong>' + p.sold + ' un.</strong>' +
                '</div>' +
                '<div class="top-bar"><div class="top-bar__fill" style="width:' + pct + '%"></div></div>';
            list.append(li);
        });
    }

    async function loadDashboard() {
        const status = $('#status');
        try {
            const data = await fetchDashboard();
            renderKpis(data);
            renderLists(data);
            renderChart(getDaysForPeriod(data, chartState.period));
            initChartFilters(data);
            status.hidden = true;
        } catch (err) {
            console.error(err);
            status.textContent = err.status === 401
                ? 'Sua sessão expirou. Entre novamente.'
                : 'Não foi possível carregar o dashboard. Recarregue a página.';
        }
    }

    /* ── Sidebar ── */
    function initSidebar() {
        const mobile = window.matchMedia('(max-width: 900px)');
        const body = document.body;
        const toggle = $('#toggle'); // hambúrguer (mobile)
        const arrow = $('#arrow');   // seta (desktop)
        const sync = () => {
            toggle.setAttribute('aria-expanded', String(body.classList.contains('menu-open')));
            arrow.setAttribute('aria-expanded', String(!body.classList.contains('collapsed')));
        };
        const close = () => { body.classList.remove('menu-open'); sync(); };

        try { body.classList.toggle('collapsed', localStorage.getItem('amo_admin_collapsed') === '1'); } catch (e) { }

        toggle.addEventListener('click', () => {
            body.classList.toggle('menu-open');
            sync();
        });
        arrow.addEventListener('click', () => {
            const collapsed = body.classList.toggle('collapsed');
            try { localStorage.setItem('amo_admin_collapsed', collapsed ? '1' : '0'); } catch (e) { }
            sync();
        });
        $('#overlay').addEventListener('click', close);
        $('.menu').addEventListener('click', close);
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
        mobile.addEventListener('change', close);
        sync();
    }

    /* ── Navegação por hash ── */
    function route() {
        const links = Array.from(document.querySelectorAll('.menu a'));
        const active = links.find((a) => a.hash === location.hash) || links[0];
        links.forEach((a) => a.removeAttribute('aria-current'));
        active.setAttribute('aria-current', 'page');
        $('#title').textContent = active.title;
        const isDashboard = active.dataset.view === 'dashboard';
        // a seção usa o id "dashboard"
        $('#dashboard').hidden = !isDashboard;
        $('#soon').hidden = isDashboard;
        window.scrollTo(0, 0);
    }

    window.addEventListener('hashchange', route);
    initSidebar();
    route();
    loadDashboard();
})();