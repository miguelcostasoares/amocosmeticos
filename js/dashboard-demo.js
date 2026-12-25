/* ══════════════════════════════════════════════════════════════
   AMO COSMÉTICOS — PAINEL ADMIN · dados de demonstração
   Usados só quando o backend (GET /api/admin/dashboard) não responde.
   Com o backend ligado, este objeto é ignorado pelo dashboard.js.

   Os campos marcados como OPCIONAIS espelham o contrato documentado em
   claude/dashboard-contrato-api.md. Quando o backend não os envia, o
   painel oculta a seção ou mostra "—" — nunca quebra.
   ══════════════════════════════════════════════════════════════ */
window.AMO_ADMIN_DEMO = (function () {
    const hoje = new Date();
    const iso = (d) => d.toISOString().slice(0, 10);
    const diasAtras = (n) => new Date(Date.now() - n * 864e5).toISOString();

    // 30 dias de vendas (padrão realista com fins de semana mais fortes).
    const base = [410, 520, 760, 540, 610, 980, 870, 430, 560, 720, 640, 590,
        1020, 910, 480, 530, 690, 770, 650, 1080, 940, 510, 600, 820, 700,
        660, 1140, 990, 720, 1486];
    const daily = base.map((total, i) => {
        const d = new Date(hoje); d.setDate(hoje.getDate() - (29 - i));
        return { date: iso(d), total, count: Math.max(1, Math.round(total / 135)) };
    });

    const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    const mesesVal = [28900, 31200, 34800, 33100, 37600, 41200, 39800, 43100, 40500, 44800, 43200, 48730];
    const monthly = mesesVal.map((total, i) => {
        const d = new Date(hoje.getFullYear(), hoje.getMonth() - (11 - i), 1);
        return { date: iso(d), label: MES[d.getMonth()], total, count: Math.round(total / 128) };
    });

    return {
        generated_at: new Date().toISOString(),
        period_label: hoje.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }),
        kpis: {
            month_revenue: { value: 48730.5, delta_pct: 12 },
            sales_today: { value: 1486.7, orders: 11, delta_pct: 8 },
            avg_ticket: { value: 128.4, orders: 380 },
            pending_orders: { value: 3, oldest_days: 2 }
        },
        // Quebra por canal — loja física × loja online.
        channels: {
            physical: { revenue: 27890.3, orders: 214 },
            online: { revenue: 20840.2, orders: 166 }
        },
        // Lucro estimado (receita − custos/despesas).
        profit: { value: 18320.6, margin_pct: 38, delta_pct: 6 },
        // Desempenho das quatro categorias.
        category_performance: [
            { name: 'Capilares', revenue: 23410.8, sold: 268, margin_pct: 41 },
            { name: 'Skincare', revenue: 12980.4, sold: 141, margin_pct: 36 },
            { name: 'Corpo e banho', revenue: 7920.1, sold: 103, margin_pct: 33 },
            { name: 'Maquiagem', revenue: 4419.2, sold: 61, margin_pct: 29 }
        ],
        sales_daily: daily,
        sales_monthly: monthly,

        /* ───── OPCIONAL: resumo de vendas (KPIs da página de Vendas) ───── */
        sales_summary: {
            units_sold: 573,        // unidades comercializadas
            discounts: 1840.5,      // descontos concedidos no período
            received: 44120.8       // dinheiro efetivamente recebido (≠ faturamento)
        },

        /* ───── OPCIONAL: meta mensal de faturamento ───── */
        goal: { target: 55000, current: 48730.5 },

        /* ───── OPCIONAL: comparação com o período anterior ───── */
        period_comparison: {
            current_label: 'Este mês',
            previous_label: 'Mês anterior',
            rows: [
                { name: 'Faturamento', current: 48730.5, previous: 43200, format: 'money' },
                { name: 'Vendas realizadas', current: 380, previous: 342, format: 'int' },
                { name: 'Ticket médio', current: 128.24, previous: 126.31, format: 'money' },
                { name: 'Unidades vendidas', current: 573, previous: 511, format: 'int' }
            ]
        },

        /* Campos OPCIONAIS de detalhe (price, sku, stock, variant, description)
           alimentam o pop-up de produto. Sem eles, o pop-up mostra "—". */
        top_products: [
            { name: 'Kit Cachos Perfeitos', brand: 'Amo Cosméticos', category: 'Capilares', image_url: '/assets/produtos/kit-cachos.webp', sold: 42, revenue: 5875.8, price: 139.9, sku: 'AMO-KIT-CAC', stock: 9, variant: 'Kit completo', description: 'Kit completo para cachos definidos: shampoo, condicionador e ativador de cachos. O carro-chefe da linha capilar.' },
            { name: 'Shampoo Nutritivo Amo', brand: 'Amo Cosméticos', category: 'Capilares', image_url: '/assets/produtos/shampoo-nutritivo.webp', sold: 38, revenue: 1630.2, price: 42.9, sku: 'AMO-SHP-300', stock: 18, variant: '300 ml', description: 'Shampoo de limpeza suave com óleos nutritivos, para cabelos secos e ressecados.' },
            { name: 'Leave-in Multifuncional 10 em 1', brand: 'Amo Cosméticos', category: 'Capilares', image_url: '/assets/produtos/leave-in.webp', sold: 31, revenue: 1488.0, price: 48.0, sku: 'AMO-LVI-150', stock: 12, variant: '150 ml', description: 'Creme leave-in com 10 benefícios: proteção térmica, brilho, controle de frizz e mais.' },
            { name: 'Body Splash Floral', brand: 'Amo Cosméticos', category: 'Corpo e banho', image_url: '/assets/produtos/body-splash.webp', sold: 27, revenue: 1482.3, price: 54.9, sku: 'AMO-BSP-200', stock: 16, variant: '200 ml', description: 'Body splash de fragrância floral e marcante, fixação prolongada para o dia a dia.' },
            { name: 'Óleo Reparador Noturno', brand: 'Amo Cosméticos', category: 'Skincare', image_url: '/assets/produtos/oleo-reparador.webp', sold: 19, revenue: 1328.1, price: 69.9, sku: 'AMO-OLE-060', stock: 3, variant: '60 ml', description: 'Óleo facial de uso noturno que repara e nutre a pele enquanto você dorme.' }
        ],

        customers: {
            total: 312, new_this_month: 23, returning_pct: 41,
            /* ───── OPCIONAL: KPIs extras de clientes ───── */
            inactive: 47,           // sem comprar há mais de 90 dias
            active_period: 118,     // compraram no período
            avg_ticket: 142.3,      // ticket médio por cliente
            repurchase_pct: 37,     // taxa de recompra
            /* ───── OPCIONAL: segmentos configuráveis ───── */
            segments: [
                { key: 'novos', name: 'Novos', criterion: 'Primeira compra', count: 23 },
                { key: 'recorrentes', name: 'Recorrentes', criterion: 'Compram com frequência', count: 128 },
                { key: 'vip', name: 'VIP', criterion: 'Alto valor de compras', count: 26 },
                { key: 'inativos', name: 'Inativos', criterion: 'Sem comprar há 90 dias', count: 47 }
            ],
            top: [
                { name: 'Mariana Souza', orders: 7, spent: 1289.5 },
                { name: 'Camila Oliveira', orders: 5, spent: 942.0 },
                { name: 'Larissa Costa', orders: 4, spent: 760.4 },
                { name: 'Patrícia Lima', orders: 4, spent: 688.9 },
                { name: 'Aline Pereira', orders: 3, spent: 512.3 }
            ],
            /* ───── OPCIONAL: lista completa para a tabela de clientes ───── */
            list: [
                { name: 'Mariana Souza', phone: '(84) 99612-4471', email: 'mariana.souza@email.com', city: 'Santa Cruz', state: 'RN', orders: 7, spent: 1289.5, last_order: diasAtras(3), since: '2025-04-18', segment: 'vip', origin: 'Loja física', categories: ['Capilares', 'Skincare'] },
                { name: 'Camila Oliveira', phone: '(84) 99845-2210', email: 'camila.oliveira@email.com', city: 'Currais Novos', state: 'RN', orders: 5, spent: 942.0, last_order: diasAtras(2), since: '2025-06-02', segment: 'vip', origin: 'Loja online', categories: ['Maquiagem'] },
                { name: 'Larissa Costa', phone: '(84) 99730-8855', email: 'larissa.costa@email.com', city: 'Santa Cruz', state: 'RN', orders: 4, spent: 760.4, last_order: diasAtras(0), since: '2025-08-11', segment: 'recorrentes', origin: 'Loja física', categories: ['Capilares'] },
                { name: 'Patrícia Lima', phone: '(84) 99218-6093', email: 'patricia.lima@email.com', city: 'São Tomé', state: 'RN', orders: 4, spent: 688.9, last_order: diasAtras(1), since: '2025-09-05', segment: 'recorrentes', origin: 'Loja online', categories: ['Corpo e banho'] },
                { name: 'Aline Pereira', phone: '(84) 99404-1172', email: 'aline.pereira@email.com', city: 'Lajes', state: 'RN', orders: 3, spent: 512.3, last_order: diasAtras(9), since: '2025-10-21', segment: 'recorrentes', origin: 'Loja física', categories: ['Skincare'] },
                { name: 'Renata Alves', phone: '(84) 99515-7788', email: 'renata.alves@email.com', city: 'Santa Cruz', state: 'RN', orders: 2, spent: 214.8, last_order: diasAtras(2), since: '2026-11-30', segment: 'novos', origin: 'Loja online', categories: ['Maquiagem'] },
                { name: 'Juliana Freitas', phone: '(84) 99322-5410', email: 'juliana.freitas@email.com', city: 'Natal', state: 'RN', orders: 1, spent: 89.9, last_order: diasAtras(5), since: '2026-12-14', segment: 'novos', origin: 'Loja online', categories: ['Capilares'] },
                { name: 'Beatriz Nunes', phone: '(84) 99187-3326', email: 'beatriz.nunes@email.com', city: 'Caicó', state: 'RN', orders: 6, spent: 1024.6, last_order: diasAtras(118), since: '2025-02-09', segment: 'inativos', origin: 'Loja física', categories: ['Capilares', 'Corpo e banho'] },
                { name: 'Tatiane Rocha', phone: '(84) 99660-9041', email: 'tatiane.rocha@email.com', city: 'Santa Cruz', state: 'RN', orders: 3, spent: 398.2, last_order: diasAtras(102), since: '2025-05-27', segment: 'inativos', origin: 'Loja física', categories: ['Skincare'] },
                { name: 'Fernanda Dias', phone: '(84) 99071-6634', email: 'fernanda.dias@email.com', city: 'Currais Novos', state: 'RN', orders: 5, spent: 871.4, last_order: diasAtras(6), since: '2025-07-15', segment: 'recorrentes', origin: 'Loja online', categories: ['Maquiagem', 'Skincare'] }
            ]
        },

        stock: {
            total_products: 48, units: 1234, healthy: 39, low: 6, out: 3,
            reserved: 86, available: 1148,
            /* ───── OPCIONAL: valor investido em estoque (exige custo no cadastro) ───── */
            invested_value: null,
            /* ───── OPCIONAL: produtos sem movimentação no período ───── */
            idle_products: 7,
            reposicao: [
                { name: 'Máscara de Hidratação Intensa', variant: '500 g', stock: 0, threshold: 5 },
                { name: 'Touca de Cetim Antifrizz', variant: 'Tamanho único', stock: 0, threshold: 5 },
                { name: 'Perfume Capilar Doce', variant: '120 ml', stock: 2, threshold: 5 },
                { name: 'Óleo Reparador Noturno', variant: '60 ml', stock: 3, threshold: 5 },
                { name: 'Hidratante Corporal Karité', variant: '250 ml', stock: 5, threshold: 5 }
            ],
            /* ───── OPCIONAL: estoque por produto e variante (tabela principal) ───── */
            items: [
                { name: 'Shampoo Nutritivo Amo', category: 'Capilares', variant: '300 ml', sku: 'AMO-SHP-300', stock: 18, threshold: 5, idle_days: 1 },
                { name: 'Leave-in Multifuncional 10 em 1', category: 'Capilares', variant: '150 ml', sku: 'AMO-LVI-150', stock: 12, threshold: 5, idle_days: 0 },
                { name: 'Kit Cachos Perfeitos', category: 'Capilares', variant: 'Kit completo', sku: 'AMO-KIT-CAC', stock: 9, threshold: 4, idle_days: 0 },
                { name: 'Máscara de Hidratação Intensa', category: 'Capilares', variant: '500 g', sku: 'AMO-MSC-500', stock: 0, threshold: 5, idle_days: 4 },
                { name: 'Perfume Capilar Doce', category: 'Capilares', variant: '120 ml', sku: 'AMO-PRF-120', stock: 2, threshold: 5, idle_days: 2 },
                { name: 'Touca de Cetim Antifrizz', category: 'Capilares', variant: 'Tamanho único', sku: 'AMO-TOU-UNI', stock: 0, threshold: 5, idle_days: 11 },
                { name: 'Óleo Reparador Noturno', category: 'Skincare', variant: '60 ml', sku: 'AMO-OLE-060', stock: 3, threshold: 5, idle_days: 1 },
                { name: 'Sérum Antioxidante', category: 'Skincare', variant: '30 ml', sku: 'AMO-SER-030', stock: 14, threshold: 4, idle_days: 38 },
                { name: 'Protetor Solar Facial FPS 50', category: 'Skincare', variant: '50 g', sku: 'AMO-PSL-050', stock: 21, threshold: 6, idle_days: 3 },
                { name: 'Hidratante Corporal Karité', category: 'Corpo e banho', variant: '250 ml', sku: 'AMO-HID-250', stock: 5, threshold: 5, idle_days: 2 },
                { name: 'Body Splash Floral', category: 'Corpo e banho', variant: '200 ml', sku: 'AMO-BSP-200', stock: 16, threshold: 5, idle_days: 0 },
                { name: 'Sabonete Esfoliante', category: 'Corpo e banho', variant: '90 g', sku: 'AMO-SAB-090', stock: 27, threshold: 8, idle_days: 64 },
                { name: 'Base Cobertura Natural', category: 'Maquiagem', variant: 'Tom 01', sku: 'AMO-BAS-T01', stock: 7, threshold: 3, idle_days: 2 },
                { name: 'Base Cobertura Natural', category: 'Maquiagem', variant: 'Tom 02', sku: 'AMO-BAS-T02', stock: 4, threshold: 3, idle_days: 5 },
                { name: 'Base Cobertura Natural', category: 'Maquiagem', variant: 'Tom 03', sku: 'AMO-BAS-T03', stock: 2, threshold: 3, idle_days: 1 },
                { name: 'Base Cobertura Natural', category: 'Maquiagem', variant: 'Tom 04', sku: 'AMO-BAS-T04', stock: 11, threshold: 3, idle_days: 47 },
                { name: 'Batom Matte Longa Duração', category: 'Maquiagem', variant: 'Rosé', sku: 'AMO-BAT-ROS', stock: 13, threshold: 4, idle_days: 1 },
                { name: 'Máscara de Cílios Volume', category: 'Maquiagem', variant: 'Preto', sku: 'AMO-CIL-PRE', stock: 8, threshold: 4, idle_days: 6 }
            ],
            /* ───── OPCIONAL: histórico de movimentações ───── */
            movements: [
                { date: diasAtras(0), product: 'Kit Cachos Perfeitos', variant: 'Kit completo', type: 'venda', qty: -2, user: 'Equipe Amo', note: 'Pedido #1016' },
                { date: diasAtras(0), product: 'Shampoo Nutritivo Amo', variant: '300 ml', type: 'entrada', qty: 24, user: 'Equipe Amo', note: 'Compra NF 8841' },
                { date: diasAtras(1), product: 'Base Cobertura Natural', variant: 'Tom 03', type: 'venda', qty: -1, user: 'Equipe Amo', note: 'Pedido #1015' },
                { date: diasAtras(1), product: 'Perfume Capilar Doce', variant: '120 ml', type: 'avaria', qty: -1, user: 'Equipe Amo', note: 'Frasco danificado' },
                { date: diasAtras(2), product: 'Óleo Reparador Noturno', variant: '60 ml', type: 'devolucao', qty: 1, user: 'Equipe Amo', note: 'Troca pedido #1009' },
                { date: diasAtras(3), product: 'Máscara de Hidratação Intensa', variant: '500 g', type: 'venda', qty: -3, user: 'Equipe Amo', note: 'Venda balcão' },
                { date: diasAtras(4), product: 'Touca de Cetim Antifrizz', variant: 'Tamanho único', type: 'ajuste', qty: -2, user: 'Equipe Amo', note: 'Inventário: diferença de contagem' },
                { date: diasAtras(5), product: 'Protetor Solar Facial FPS 50', variant: '50 g', type: 'entrada', qty: 12, user: 'Equipe Amo', note: 'Compra NF 8835' }
            ]
        },

        /* Campos OPCIONAIS de detalhe (lines, subtotal, discount, coupon, shipping)
           alimentam o pop-up de pedido. Sem eles, o pop-up oculta essas partes.
           Em todos os casos: total = subtotal − desconto + frete. */
        recent_orders: [
            { code: '#1016', customer: 'Larissa Costa', total: 42.9, status: 'pending', payment_status: 'awaiting', payment_method: 'pix', channel: 'online', items: 1, created_at: new Date().toISOString(),
              subtotal: 42.9, discount: 0, shipping: 0, coupon: null,
              lines: [ { name: 'Shampoo Nutritivo Amo', variant: '300 ml', qty: 1, unit_price: 42.9 } ] },
            { code: '#1015', customer: 'Mariana Souza', total: 139.8, status: 'paid', payment_status: 'paid', payment_method: 'card', channel: 'physical', items: 3, created_at: diasAtras(1),
              subtotal: 139.8, discount: 0, shipping: 0, coupon: null,
              lines: [ { name: 'Leave-in Multifuncional 10 em 1', variant: '150 ml', qty: 1, unit_price: 48.0 }, { name: 'Body Splash Floral', variant: '200 ml', qty: 1, unit_price: 54.9 }, { name: 'Batom Matte Longa Duração', variant: 'Rosé', qty: 1, unit_price: 36.9 } ] },
            { code: '#1014', customer: 'Patrícia Lima', total: 69.9, status: 'pending', payment_status: 'awaiting', payment_method: 'pix', channel: 'online', items: 1, created_at: diasAtras(1),
              subtotal: 69.9, discount: 0, shipping: 0, coupon: null,
              lines: [ { name: 'Perfume Capilar Doce', variant: '120 ml', qty: 1, unit_price: 69.9 } ] },
            { code: '#1013', customer: 'Camila Oliveira', total: 225.7, status: 'paid', payment_status: 'paid', payment_method: 'pix', channel: 'online', items: 3, created_at: diasAtras(2),
              subtotal: 236.7, discount: 11.0, shipping: 0, coupon: 'BEMVINDA',
              lines: [ { name: 'Kit Cachos Perfeitos', variant: 'Kit completo', qty: 1, unit_price: 139.9 }, { name: 'Protetor Solar Facial FPS 50', variant: '50 g', qty: 1, unit_price: 59.9 }, { name: 'Batom Matte Longa Duração', variant: 'Rosé', qty: 1, unit_price: 36.9 } ] },
            { code: '#1012', customer: 'Renata Alves', total: 44.9, status: 'pending', payment_status: 'refused', payment_method: 'card', channel: 'online', items: 1, created_at: diasAtras(2),
              subtotal: 44.9, discount: 0, shipping: 0, coupon: null,
              lines: [ { name: 'Máscara de Cílios Volume', variant: 'Preto', qty: 1, unit_price: 44.9 } ] },
            { code: '#1011', customer: 'Larissa Costa', total: 169.7, status: 'shipped', payment_status: 'paid', payment_method: 'card', channel: 'online', items: 2, created_at: diasAtras(3),
              subtotal: 182.8, discount: 13.1, shipping: 0, coupon: 'VOLTEI10',
              lines: [ { name: 'Kit Cachos Perfeitos', variant: 'Kit completo', qty: 1, unit_price: 139.9 }, { name: 'Shampoo Nutritivo Amo', variant: '300 ml', qty: 1, unit_price: 42.9 } ] },
            { code: '#1010', customer: 'Fernanda Dias', total: 312.4, status: 'delivered', payment_status: 'paid', payment_method: 'cash', channel: 'physical', items: 5, created_at: diasAtras(6),
              subtotal: 339.6, discount: 27.2, shipping: 0, coupon: 'AMO15',
              lines: [ { name: 'Kit Cachos Perfeitos', variant: 'Kit completo', qty: 1, unit_price: 139.9 }, { name: 'Protetor Solar Facial FPS 50', variant: '50 g', qty: 1, unit_price: 59.9 }, { name: 'Body Splash Floral', variant: '200 ml', qty: 1, unit_price: 54.9 }, { name: 'Leave-in Multifuncional 10 em 1', variant: '150 ml', qty: 1, unit_price: 48.0 }, { name: 'Batom Matte Longa Duração', variant: 'Rosé', qty: 1, unit_price: 36.9 } ] },
            { code: '#1009', customer: 'Aline Pereira', total: 98.5, status: 'canceled', payment_status: 'refunded', payment_method: 'pix', channel: 'online', items: 2, created_at: diasAtras(9),
              subtotal: 89.8, discount: 0, shipping: 8.7, coupon: null,
              lines: [ { name: 'Óleo Reparador Noturno', variant: '60 ml', qty: 1, unit_price: 69.9 }, { name: 'Sabonete Esfoliante', variant: '90 g', qty: 1, unit_price: 19.9 } ] }
        ],

        /* ───── OPCIONAL: fechamento de caixa da loja física ───── */
        cash_register: {
            status: 'aberto',
            opened_at: new Date(new Date().setHours(8, 30, 0, 0)).toISOString(),
            operator: 'Equipe Amo',
            opening_amount: 150,
            sales_cash: 620.5,
            sales_card: 1840.2,
            sales_pix: 1310.9,
            withdrawals: 300,
            expected_cash: 470.5
        }
    };
})();