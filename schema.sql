-- ══════════════════════════════════════════════════════════════
-- AMO COSMÉTICOS — SCHEMA DO CATÁLOGO (MySQL 8+) — v2
-- Rode este script inteiro no MySQL Workbench, em um schema vazio
-- (ou já existente: o script começa dando DROP em tudo, então é
-- seguro rodar de novo do zero).
--
-- NOVIDADES NESTA VERSÃO (em relação ao schema anterior):
--   1) product_lines      — nível acima de categoria (capilar, corporal,
--                            acessórios, combos), confirmado pela
--                            estrutura LINES do frontend (produtos.js).
--   2) categories.line_id — toda categoria agora pertence a uma linha.
--   3) needs               — catálogo de "necessidades" (cabelos
--                            ressecados, frizz, etc.), confirmado pela
--                            estrutura NEEDS do frontend.
--   4) product_needs       — associação N:N entre produto e necessidade
--                            (um produto atende várias necessidades, e
--                            uma necessidade é atendida por vários
--                            produtos — confirmado pelo array `needs`
--                            em cada produto do frontend).
--   5) product_combo_items — um combo é um PRODUCT normal que também
--                            aparece aqui como "pai", listando os
--                            produtos que o compõem (campo `items` no
--                            frontend). Auto-relacionamento em products.
--
-- Decisões de modelagem mantidas da v1 (documentadas lá, repetidas
-- aqui em resumo): products.slug é a chave legível da URL; old_price
-- é NULL (não 0) quando não há promoção; variantes têm preço/estoque
-- próprios e independentes do produto pai.
-- ══════════════════════════════════════════════════════════════

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS order_items;
DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS customers;
DROP TABLE IF EXISTS product_combo_items;
DROP TABLE IF EXISTS product_needs;
DROP TABLE IF EXISTS product_variants;
DROP TABLE IF EXISTS product_benefits;
DROP TABLE IF EXISTS product_images;
DROP TABLE IF EXISTS products;
DROP TABLE IF EXISTS needs;
DROP TABLE IF EXISTS categories;
DROP TABLE IF EXISTS product_lines;
DROP TABLE IF EXISTS users;

-- ──────────────────────────────────────────────────────────────
-- Tabela: users
-- Usuários administrativos do painel (autenticação via JWT).
-- password_hash nunca guarda a senha em texto puro — sempre o hash
-- gerado por security.py (bcrypt).
-- ──────────────────────────────────────────────────────────────
CREATE TABLE users (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    username      VARCHAR(80)   NOT NULL,
    email         VARCHAR(160)  NOT NULL,
    password_hash VARCHAR(255)  NOT NULL,
    role          ENUM('admin','customer') NOT NULL DEFAULT 'customer',
    is_active     TINYINT(1)    NOT NULL DEFAULT 1,
    created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    UNIQUE KEY uq_users_username (username),
    UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: product_lines
-- Nível acima de categoria. Ex.: 'Linha capilar', 'Linha corporal',
-- 'Acessórios', 'Combos'. Confirmado por LINES em produtos.js —
-- cada linha tem um `blurb` (frase de efeito) além do nome.
-- ──────────────────────────────────────────────────────────────
CREATE TABLE product_lines (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    slug          VARCHAR(40)  NOT NULL,              -- ex: 'capilar' (é o `id` usado no front: LINES[].id)
    name          VARCHAR(80)  NOT NULL,              -- ex: 'Linha capilar'
    blurb         VARCHAR(160) NULL,                  -- ex: 'Do banho à finalização'
    display_order SMALLINT     NOT NULL DEFAULT 0,

    UNIQUE KEY uq_product_lines_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: categories
-- Agora é a SUBCATEGORIA dentro de uma linha (ex.: 'Shampoos' dentro
-- de 'Linha capilar'). line_id é obrigatório: toda categoria pertence
-- a exatamente uma linha, conforme LINES[].subs no frontend.
-- ──────────────────────────────────────────────────────────────
CREATE TABLE categories (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    line_id       INT UNSIGNED NOT NULL,
    name          VARCHAR(80)  NOT NULL,                 -- ex: 'Óleos'
    slug          VARCHAR(80)  NOT NULL,                 -- ex: 'oleos'
    display_order SMALLINT     NOT NULL DEFAULT 0,
    created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    UNIQUE KEY uq_categories_name (name),
    UNIQUE KEY uq_categories_slug (slug),
    KEY idx_categories_line (line_id),

    CONSTRAINT fk_categories_line
        FOREIGN KEY (line_id) REFERENCES product_lines(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT          -- impede apagar linha que ainda tem categoria
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: needs
-- Catálogo de "necessidades" do cabelo/corpo (ex.: 'Cabelos
-- ressecados', 'Controle de frizz'). Confirmado por NEEDS no
-- frontend — cada necessidade tem um `tone` (cor do cronograma
-- capilar na home: h=hidratação, n=nutrição, r=reconstrução) e um
-- `hint` (texto de apoio exibido no catálogo).
-- ──────────────────────────────────────────────────────────────
CREATE TABLE needs (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    slug          VARCHAR(40)  NOT NULL,              -- ex: 'ressecados' (é o `id` usado no front: NEEDS[].id)
    name          VARCHAR(80)  NOT NULL,              -- ex: 'Cabelos ressecados'
    tone          ENUM('h','n','r') NOT NULL,         -- hidratação | nutrição | reconstrução
    hint          VARCHAR(160) NULL,                  -- ex: 'Fios ásperos, pontas secas e sem maciez'
    display_order SMALLINT     NOT NULL DEFAULT 0,

    UNIQUE KEY uq_needs_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: products
-- Mesma estrutura da v1. Um combo é um PRODUCT normal (is_active=1,
-- com seu próprio price/old_price "de vitrine") cujos componentes
-- são listados em product_combo_items — não há coluna extra aqui
-- para marcar "é combo": a presença de linhas em
-- product_combo_items é o que define isso (mesma regra do frontend:
-- isCombo(p) = Array.isArray(p.items) && p.items.length > 0).
-- ──────────────────────────────────────────────────────────────
CREATE TABLE products (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    slug            VARCHAR(140)   NOT NULL,
    name            VARCHAR(160)   NOT NULL,
    brand           VARCHAR(100)   NOT NULL,
    category_id     INT UNSIGNED   NOT NULL,

    price           DECIMAL(10,2)  NOT NULL,
    old_price       DECIMAL(10,2)  NULL,

    short_description    VARCHAR(255) NOT NULL,
    full_description     TEXT        NULL,
    how_to_use           TEXT        NULL,
    content_size         VARCHAR(120) NULL,

    -- Identificação e logística (envio pelos Correios)
    sku             VARCHAR(60)       NULL,
    barcode         VARCHAR(20)       NULL,
    weight_grams    INT UNSIGNED      NULL,             -- peso do produto já embalado, em gramas
    length_cm       DECIMAL(5,1)      NULL,
    width_cm        DECIMAL(5,1)      NULL,
    height_cm       DECIMAL(5,1)      NULL,
    handling_days   SMALLINT UNSIGNED NOT NULL DEFAULT 1, -- dias úteis para postar

    main_image_url  VARCHAR(255)   NOT NULL,

    rating          DECIMAL(2,1)   NOT NULL DEFAULT 0.0,
    popularity      INT UNSIGNED   NOT NULL DEFAULT 0,
    stock_quantity  INT UNSIGNED   NOT NULL DEFAULT 0,

    is_active       TINYINT(1)     NOT NULL DEFAULT 1,
    -- Posição de exibição na vitrine/seções da home (menor = primeiro;
    -- 0 = automático, cai no critério natural da prateleira: popularidade etc.)
    display_order   SMALLINT       NOT NULL DEFAULT 0,
    created_at      DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    UNIQUE KEY uq_products_slug (slug),
    UNIQUE KEY uq_products_sku (sku),
    KEY idx_products_category (category_id),
    KEY idx_products_price (price),
    KEY idx_products_popularity (popularity),
    KEY idx_products_display_order (display_order),
    KEY idx_products_active (is_active),
    KEY idx_products_name (name),
    KEY idx_products_brand (brand),

    CONSTRAINT fk_products_category
        FOREIGN KEY (category_id) REFERENCES categories(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: product_images  (sem mudanças em relação à v1)
-- ──────────────────────────────────────────────────────────────
CREATE TABLE product_images (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    product_id    INT UNSIGNED  NOT NULL,
    image_url     VARCHAR(255)  NOT NULL,
    display_order SMALLINT      NOT NULL DEFAULT 0,
    created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_product_images_product
        FOREIGN KEY (product_id) REFERENCES products(id)
        ON UPDATE CASCADE
        ON DELETE CASCADE,

    KEY idx_product_images_product (product_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: product_benefits  (sem mudanças em relação à v1)
-- ──────────────────────────────────────────────────────────────
CREATE TABLE product_benefits (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    product_id    INT UNSIGNED  NOT NULL,
    description   VARCHAR(255)  NOT NULL,
    display_order SMALLINT      NOT NULL DEFAULT 0,

    CONSTRAINT fk_product_benefits_product
        FOREIGN KEY (product_id) REFERENCES products(id)
        ON UPDATE CASCADE
        ON DELETE CASCADE,

    KEY idx_product_benefits_product (product_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: product_variants  (sem mudanças em relação à v1)
-- ──────────────────────────────────────────────────────────────
CREATE TABLE product_variants (
    id                    INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    product_id            INT UNSIGNED  NOT NULL,
    variant_group_label   VARCHAR(60)   NOT NULL,
    name                  VARCHAR(80)   NOT NULL,
    price                 DECIMAL(10,2) NOT NULL,
    old_price             DECIMAL(10,2) NULL,
    stock_quantity        INT UNSIGNED  NOT NULL DEFAULT 0,
    display_order         SMALLINT      NOT NULL DEFAULT 0,

    CONSTRAINT fk_product_variants_product
        FOREIGN KEY (product_id) REFERENCES products(id)
        ON UPDATE CASCADE
        ON DELETE CASCADE,

    KEY idx_product_variants_product (product_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: product_needs
-- Associação N:N entre produto e necessidade. Ex.: o
-- 'Óleo Reparador Noturno' atende 'ressecados' E 'frizz' ao mesmo
-- tempo — por isso é tabela de associação, não coluna.
-- ──────────────────────────────────────────────────────────────
CREATE TABLE product_needs (
    product_id INT UNSIGNED NOT NULL,
    need_id    INT UNSIGNED NOT NULL,

    PRIMARY KEY (product_id, need_id),   -- evita duplicar a mesma associação

    CONSTRAINT fk_product_needs_product
        FOREIGN KEY (product_id) REFERENCES products(id)
        ON UPDATE CASCADE
        ON DELETE CASCADE,

    CONSTRAINT fk_product_needs_need
        FOREIGN KEY (need_id) REFERENCES needs(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,          -- impede apagar necessidade ainda associada a produtos

    KEY idx_product_needs_need (need_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: product_combo_items
-- Auto-relacionamento em products: combo_product_id é o combo
-- (ex.: 'Combo Hidratação Essencial'), item_product_id é cada
-- produto avulso que o compõe (ex.: 'Shampoo Hidratação Intensa').
-- Confirmado pelo campo `items` no frontend (array de ids de
-- produtos). display_order controla a ordem da "tira" de fotos
-- no card do combo (comboStripHTML em produtos.js).
-- ──────────────────────────────────────────────────────────────
CREATE TABLE product_combo_items (
    combo_product_id INT UNSIGNED NOT NULL,
    item_product_id  INT UNSIGNED NOT NULL,
    display_order    SMALLINT     NOT NULL DEFAULT 0,

    PRIMARY KEY (combo_product_id, item_product_id),

    CONSTRAINT fk_combo_items_combo
        FOREIGN KEY (combo_product_id) REFERENCES products(id)
        ON UPDATE CASCADE
        ON DELETE CASCADE,           -- apagou o combo, apaga só a composição (não os produtos componentes)

    CONSTRAINT fk_combo_items_item
        FOREIGN KEY (item_product_id) REFERENCES products(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,          -- impede apagar um produto que ainda compõe algum combo

    KEY idx_combo_items_item (item_product_id),

    -- um produto não pode compor a si mesmo
    CONSTRAINT chk_combo_items_no_self_reference
        CHECK (combo_product_id <> item_product_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: customers
-- Clientes da loja (quem compra). Separada de `users`, que guarda só
-- o time administrativo do painel. created_at é a base do indicador
-- "clientes novos no mês" exibido no dashboard.
-- ──────────────────────────────────────────────────────────────
CREATE TABLE customers (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name          VARCHAR(160)  NOT NULL,
    email         VARCHAR(160)  NULL,
    phone         VARCHAR(40)   NULL,
    city          VARCHAR(120)  NULL,
    state         CHAR(2)       NULL,                 -- UF (ex.: 'SC')
    created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    UNIQUE KEY uq_customers_email (email),
    KEY idx_customers_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: orders
-- Pedido de um cliente. `total` fica materializado (soma dos itens no
-- fechamento) para o painel não recalcular a cada leitura. `status`
-- acompanha o ciclo de vida e alimenta o KPI de pedidos pendentes;
-- 'canceled' é o único status que NÃO entra no faturamento.
-- ──────────────────────────────────────────────────────────────
CREATE TABLE orders (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    code          VARCHAR(20)   NOT NULL,             -- ex.: '#1042'
    customer_id   INT UNSIGNED  NOT NULL,
    total         DECIMAL(10,2) NOT NULL DEFAULT 0,
    status        ENUM('pending','paid','shipped','delivered','canceled')
                      NOT NULL DEFAULT 'pending',
    created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    UNIQUE KEY uq_orders_code (code),
    KEY idx_orders_customer (customer_id),
    KEY idx_orders_status (status),
    KEY idx_orders_created (created_at),

    CONSTRAINT fk_orders_customer
        FOREIGN KEY (customer_id) REFERENCES customers(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: order_items
-- Linha de um pedido: produto, quantidade e preço unitário CONGELADO
-- no momento da compra (o preço do produto pode mudar depois, mas o
-- histórico do pedido não). É a base do ranking de mais vendidos.
-- ──────────────────────────────────────────────────────────────
CREATE TABLE order_items (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    order_id      INT UNSIGNED  NOT NULL,
    product_id    INT UNSIGNED  NOT NULL,
    quantity      INT UNSIGNED  NOT NULL DEFAULT 1,
    unit_price    DECIMAL(10,2) NOT NULL,

    KEY idx_order_items_order (order_id),
    KEY idx_order_items_product (product_id),

    CONSTRAINT fk_order_items_order
        FOREIGN KEY (order_id) REFERENCES orders(id)
        ON UPDATE CASCADE
        ON DELETE CASCADE,

    CONSTRAINT fk_order_items_product
        FOREIGN KEY (product_id) REFERENCES products(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;

-- ══════════════════════════════════════════════════════════════
-- SEEDS
-- ══════════════════════════════════════════════════════════════

-- Linhas (LINES do frontend)
INSERT INTO product_lines (slug, name, blurb, display_order) VALUES
    ('capilar',    'Linha capilar',  'Do banho à finalização',                              1),
    ('corporal',   'Linha corporal', 'Pele macia e perfumada',                              2),
    ('acessorios', 'Acessórios',     'Cuidado que continua fora do banho',                  3),
    ('combos',     'Combos',         'Produtos que se completam, por um preço melhor',      4);

-- Categorias (subcategorias dentro de cada linha — LINES[].subs do frontend)
INSERT INTO categories (line_id, name, slug, display_order) VALUES
    ((SELECT id FROM product_lines WHERE slug = 'capilar'), 'Kits',                 'kits',                 1),
    ((SELECT id FROM product_lines WHERE slug = 'capilar'), 'Shampoos',             'shampoos',             2),
    ((SELECT id FROM product_lines WHERE slug = 'capilar'), 'Máscaras',             'mascaras',             3),
    ((SELECT id FROM product_lines WHERE slug = 'capilar'), 'Óleos',                'oleos',                4),
    ((SELECT id FROM product_lines WHERE slug = 'capilar'), 'Protetores térmicos',  'protetores-termicos',  5),
    ((SELECT id FROM product_lines WHERE slug = 'capilar'), 'Perfumes capilares',   'perfumes-capilares',   6),
    ((SELECT id FROM product_lines WHERE slug = 'corporal'), 'Hidratantes',         'hidratantes',          1),
    ((SELECT id FROM product_lines WHERE slug = 'corporal'), 'Esfoliantes',         'esfoliantes',          2),
    ((SELECT id FROM product_lines WHERE slug = 'corporal'), 'Body splashes',       'body-splashes',        3),
    ((SELECT id FROM product_lines WHERE slug = 'acessorios'), 'Itens de cetim',    'itens-de-cetim',       1),
    ((SELECT id FROM product_lines WHERE slug = 'acessorios'), 'Escovas',           'escovas',              2),
    ((SELECT id FROM product_lines WHERE slug = 'acessorios'), 'Toucas',            'toucas',               3),
    ((SELECT id FROM product_lines WHERE slug = 'combos'), 'Combos',               'combos',               1);

-- Necessidades (NEEDS do frontend)
INSERT INTO needs (slug, name, tone, hint, display_order) VALUES
    ('ressecados',  'Cabelos ressecados',        'n', 'Fios ásperos, pontas secas e sem maciez',      1),
    ('frizz',       'Controle de frizz',         'h', 'Fios arrepiados, principalmente em dias úmidos', 2),
    ('danificados', 'Danificados e quebradiços', 'r', 'Fio elástico, que quebra ao pentear',          3),
    ('quimica',     'Quimicamente tratados',     'r', 'Progressiva, coloração ou descoloração',       4),
    ('transicao',   'Transição capilar',         'h', 'Duas texturas convivendo no mesmo fio',        5),
    ('cacheados',   'Cachos e ondas',            'h', 'Definição e movimento sem pesar',              6),
    ('liso',        'Liso alinhado',             'n', 'Menos volume e mais brilho no liso',           7),
    ('perfume',     'Fios perfumados',           'n', 'Perfume que dura o dia todo',                  8);

-- ►► Produtos, variantes, needs e combos de exemplo NÃO estão neste
-- seed — como a estrutura mudou bastante (categorias reorganizadas em
-- linhas), o ideal é recadastrar os produtos de teste depois que o
-- time validar este schema, para já nascerem com line/categoria e
-- needs corretos. Posso gerar esse INSERT de produtos de exemplo
-- assim que este schema for aprovado.