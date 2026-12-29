-- ══════════════════════════════════════════════════════════════
-- AMO COSMÉTICOS — SCHEMA DO BANCO (MySQL 8+) — v3
-- Espelha a estrutura ATUAL do banco de desenvolvimento na VPS
-- (amo_cosmeticos_dev), obtida via `mysqldump --no-data`.
-- Rode este script inteiro em um schema vazio (ou já existente: o
-- script começa dando DROP em tudo, então é seguro rodar de novo).
--
-- MUDANÇAS EM RELAÇÃO À v2 (sincronização com a VPS):
--   + addresses      — endereços de entrega do cliente.
--   + favorites      — produtos favoritados por usuário.
--   + weekly_picks   — curadoria "Queridinhos da semana".
--   + cart_items     — sacola (carrinho) persistida por usuário logado.
--   + store_settings — configurações da loja (desconto do Pix e formas
--                      de pagamento) em chave/valor JSON.
--   + products.tags / products.is_featured / products.display_order.
--   - customers / orders / order_items — NÃO existem na VPS hoje; foram
--     removidos do schema para refletir o banco real. (Há models para
--     eles em app.py, mas as tabelas ainda não foram criadas no dev.)
--
-- Decisões de modelagem: products.slug é a chave legível da URL;
-- old_price é NULL (não 0) quando não há promoção; variantes têm
-- preço/estoque próprios; um combo é um products normal que lista os
-- itens que o compõem em product_combo_items.
-- ══════════════════════════════════════════════════════════════

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS weekly_picks;
DROP TABLE IF EXISTS store_settings;
DROP TABLE IF EXISTS cart_items;
DROP TABLE IF EXISTS addresses;
DROP TABLE IF EXISTS favorites;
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
-- Usuários do site e do painel (role 'admin' ou 'customer').
-- password_hash guarda sempre o hash (bcrypt, via security.py).
-- ──────────────────────────────────────────────────────────────
CREATE TABLE users (
    id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    username       VARCHAR(80)  NOT NULL,
    full_name      VARCHAR(160) DEFAULT NULL,
    email          VARCHAR(160) NOT NULL,
    phone          VARCHAR(40)  DEFAULT NULL,
    cpf            VARCHAR(14)  DEFAULT NULL,
    password_hash  VARCHAR(255) NOT NULL,
    role           ENUM('admin','customer') NOT NULL DEFAULT 'customer',
    is_active      TINYINT(1)   NOT NULL DEFAULT 1,
    created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    UNIQUE KEY uq_users_username (username),
    UNIQUE KEY uq_users_email (email),
    UNIQUE KEY uq_users_cpf (cpf)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: product_lines
-- Linha de produto (capilar, corporal, acessórios, combos) — nível
-- acima de categoria, confirmado pela estrutura LINES do frontend.
-- ──────────────────────────────────────────────────────────────
CREATE TABLE product_lines (
    id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    slug           VARCHAR(40)  NOT NULL,
    name           VARCHAR(80)  NOT NULL,
    blurb          VARCHAR(160) DEFAULT NULL,
    display_order  SMALLINT     NOT NULL DEFAULT 0,

    UNIQUE KEY uq_product_lines_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: categories
-- Subcategoria dentro de uma linha (ex.: 'Shampoos' na linha capilar).
-- ──────────────────────────────────────────────────────────────
CREATE TABLE categories (
    id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    line_id        INT UNSIGNED NOT NULL,
    name           VARCHAR(80)  NOT NULL,
    slug           VARCHAR(80)  NOT NULL,
    display_order  SMALLINT     NOT NULL DEFAULT 0,
    created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    UNIQUE KEY uq_categories_name (name),
    UNIQUE KEY uq_categories_slug (slug),
    KEY idx_categories_line (line_id),

    CONSTRAINT fk_categories_line
        FOREIGN KEY (line_id) REFERENCES product_lines (id)
        ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: needs
-- Catálogo de "necessidades" (ressecados, frizz, etc.). tone é o
-- acento visual no frontend (h = hidratação, n = nutrição, r = reconstrução).
-- ──────────────────────────────────────────────────────────────
CREATE TABLE needs (
    id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    slug           VARCHAR(40)  NOT NULL,
    name           VARCHAR(80)  NOT NULL,
    tone           ENUM('h','n','r') NOT NULL,
    hint           VARCHAR(160) DEFAULT NULL,
    display_order  SMALLINT     NOT NULL DEFAULT 0,

    UNIQUE KEY uq_needs_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: products
-- Produto do catálogo. Um combo é um products normal cujos itens
-- componentes vivem em product_combo_items. display_order controla a
-- posição na vitrine (menor = primeiro; 0 = automático). is_featured
-- marca destaque na loja.
-- ──────────────────────────────────────────────────────────────
CREATE TABLE products (
    id                 INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    slug               VARCHAR(140)  NOT NULL,
    name               VARCHAR(160)  NOT NULL,
    brand              VARCHAR(100)  NOT NULL,
    category_id        INT UNSIGNED  NOT NULL,
    price              DECIMAL(10,2) NOT NULL,
    old_price          DECIMAL(10,2) DEFAULT NULL,
    short_description  VARCHAR(255)  NOT NULL,
    full_description   TEXT,
    how_to_use         TEXT,
    content_size       VARCHAR(120)  DEFAULT NULL,
    tags               VARCHAR(500)  DEFAULT NULL,
    sku                VARCHAR(60)   DEFAULT NULL,
    barcode            VARCHAR(20)   DEFAULT NULL,
    weight_grams       INT UNSIGNED  DEFAULT NULL,
    length_cm          DECIMAL(5,1)  DEFAULT NULL,
    width_cm           DECIMAL(5,1)  DEFAULT NULL,
    height_cm          DECIMAL(5,1)  DEFAULT NULL,
    handling_days      SMALLINT UNSIGNED NOT NULL DEFAULT 1,
    main_image_url     VARCHAR(255)  NOT NULL,
    rating             DECIMAL(2,1)  NOT NULL DEFAULT 0.0,
    popularity         INT UNSIGNED  NOT NULL DEFAULT 0,
    stock_quantity     INT UNSIGNED  NOT NULL DEFAULT 0,
    is_active          TINYINT(1)    NOT NULL DEFAULT 1,
    display_order      SMALLINT      NOT NULL DEFAULT 0,
    is_featured        TINYINT(1)    NOT NULL DEFAULT 0,
    created_at         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    UNIQUE KEY uq_products_slug (slug),
    UNIQUE KEY uq_products_sku (sku),
    KEY idx_products_category (category_id),
    KEY idx_products_price (price),
    KEY idx_products_popularity (popularity),
    KEY idx_products_active (is_active),
    KEY idx_products_name (name),
    KEY idx_products_brand (brand),
    KEY idx_products_display_order (display_order),

    CONSTRAINT fk_products_category
        FOREIGN KEY (category_id) REFERENCES categories (id)
        ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: product_images  (galeria extra, além da main_image_url)
-- ──────────────────────────────────────────────────────────────
CREATE TABLE product_images (
    id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    product_id     INT UNSIGNED NOT NULL,
    image_url      VARCHAR(255) NOT NULL,
    display_order  SMALLINT     NOT NULL DEFAULT 0,
    created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,

    KEY idx_product_images_product (product_id),

    CONSTRAINT fk_product_images_product
        FOREIGN KEY (product_id) REFERENCES products (id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: product_benefits  (bullets de benefício do produto)
-- ──────────────────────────────────────────────────────────────
CREATE TABLE product_benefits (
    id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    product_id     INT UNSIGNED NOT NULL,
    description    VARCHAR(255) NOT NULL,
    display_order  SMALLINT     NOT NULL DEFAULT 0,

    KEY idx_product_benefits_product (product_id),

    CONSTRAINT fk_product_benefits_product
        FOREIGN KEY (product_id) REFERENCES products (id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: product_variants  (opções com preço/estoque próprios)
-- ──────────────────────────────────────────────────────────────
CREATE TABLE product_variants (
    id                   INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    product_id           INT UNSIGNED  NOT NULL,
    variant_group_label  VARCHAR(60)   NOT NULL,
    name                 VARCHAR(80)   NOT NULL,
    price                DECIMAL(10,2) NOT NULL,
    old_price            DECIMAL(10,2) DEFAULT NULL,
    stock_quantity       INT UNSIGNED  NOT NULL DEFAULT 0,
    display_order        SMALLINT      NOT NULL DEFAULT 0,

    KEY idx_product_variants_product (product_id),

    CONSTRAINT fk_product_variants_product
        FOREIGN KEY (product_id) REFERENCES products (id)
        ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: product_needs  (N:N produto ↔ necessidade)
-- ──────────────────────────────────────────────────────────────
CREATE TABLE product_needs (
    product_id  INT UNSIGNED NOT NULL,
    need_id     INT UNSIGNED NOT NULL,

    PRIMARY KEY (product_id, need_id),
    KEY idx_product_needs_need (need_id),

    CONSTRAINT fk_product_needs_product
        FOREIGN KEY (product_id) REFERENCES products (id)
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_product_needs_need
        FOREIGN KEY (need_id) REFERENCES needs (id)
        ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: product_combo_items
-- Auto-relacionamento em products: combo_product_id é o combo e
-- item_product_id cada produto que o compõe. Apagar o combo apaga só
-- a composição; não dá para apagar um produto que ainda compõe combo.
-- ──────────────────────────────────────────────────────────────
CREATE TABLE product_combo_items (
    combo_product_id  INT UNSIGNED NOT NULL,
    item_product_id   INT UNSIGNED NOT NULL,
    display_order     INT          NOT NULL DEFAULT 0,

    PRIMARY KEY (combo_product_id, item_product_id),
    KEY idx_product_combo_items_item (item_product_id),

    CONSTRAINT fk_product_combo_items_combo
        FOREIGN KEY (combo_product_id) REFERENCES products (id)
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_product_combo_items_item
        FOREIGN KEY (item_product_id) REFERENCES products (id)
        ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: favorites  (produtos favoritados por usuário)
-- ──────────────────────────────────────────────────────────────
CREATE TABLE favorites (
    id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id     INT UNSIGNED NOT NULL,
    product_id  INT UNSIGNED NOT NULL,
    created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,

    UNIQUE KEY uq_favorite_user_product (user_id, product_id),
    KEY ix_favorites_user_id (user_id),
    KEY fk_favorites_product (product_id),

    CONSTRAINT fk_favorites_user
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT fk_favorites_product
        FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: addresses  (endereços de entrega do cliente)
-- ──────────────────────────────────────────────────────────────
CREATE TABLE addresses (
    id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id     INT UNSIGNED NOT NULL,
    label       VARCHAR(40)  NOT NULL DEFAULT 'Endereço',
    cep         VARCHAR(9)   NOT NULL,
    street      VARCHAR(160) NOT NULL,
    number      VARCHAR(20)  NOT NULL,
    complement  VARCHAR(80)  DEFAULT NULL,
    district    VARCHAR(80)  NOT NULL,
    city        VARCHAR(120) NOT NULL,
    uf          CHAR(2)      NOT NULL,
    is_default  TINYINT(1)   NOT NULL DEFAULT 0,
    created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    KEY idx_addresses_user (user_id),

    CONSTRAINT fk_addresses_user
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: cart_items
-- Sacola (carrinho) persistida por usuário logado. variant_id fica
-- NULL quando o produto não tem variante; a deduplicação por
-- (usuário, produto, variante) sem variante é feita na aplicação
-- (_find_cart_item), pois NULL nunca colide numa UNIQUE KEY no MySQL.
-- ──────────────────────────────────────────────────────────────
CREATE TABLE cart_items (
    id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id     INT UNSIGNED NOT NULL,
    product_id  INT UNSIGNED NOT NULL,
    variant_id  INT UNSIGNED DEFAULT NULL,
    quantity    INT          NOT NULL DEFAULT 1,
    created_at  DATETIME     DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME     DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    UNIQUE KEY uq_cart_items_user_product_variant (user_id, product_id, variant_id),
    KEY fk_cart_items_product (product_id),
    KEY fk_cart_items_variant (variant_id),
    KEY idx_cart_items_user (user_id),

    CONSTRAINT fk_cart_items_user
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT fk_cart_items_product
        FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE,
    CONSTRAINT fk_cart_items_variant
        FOREIGN KEY (variant_id) REFERENCES product_variants (id) ON DELETE CASCADE,
    CONSTRAINT chk_cart_items_quantity CHECK (quantity > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: store_settings
-- Configurações da loja em chave/valor (JSON). Hoje guarda o desconto
-- do Pix (setting_key = 'pix_discount') e as formas de pagamento
-- aceitas (setting_key = 'payment_methods'). Nasce vazia: sem linha,
-- GET /api/settings/payment devolve null/[], nunca mock.
-- ──────────────────────────────────────────────────────────────
CREATE TABLE store_settings (
    id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    setting_key  VARCHAR(60) NOT NULL,
    value        JSON        NOT NULL,
    updated_at   DATETIME    DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    UNIQUE KEY setting_key (setting_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: weekly_picks
-- Curadoria "Queridinhos da semana" da home. A seleção vigente é a do
-- week_start mais recente; display_order define a ordem (rank) no palco.
-- ──────────────────────────────────────────────────────────────
CREATE TABLE weekly_picks (
    id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    product_id     INT UNSIGNED NOT NULL,
    week_start     DATE         NOT NULL,
    display_order  SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,

    UNIQUE KEY uq_weekly_pick_week_product (week_start, product_id),
    KEY ix_weekly_picks_week_start (week_start),
    KEY fk_weekly_picks_product (product_id),

    CONSTRAINT fk_weekly_picks_product
        FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

SET FOREIGN_KEY_CHECKS = 1;

-- ══════════════════════════════════════════════════════════════
-- SEEDS (dados de referência para uma instalação nova)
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
-- seed. Recadastrar pelo painel admin para já nascerem com linha,
-- categoria e necessidades corretas.