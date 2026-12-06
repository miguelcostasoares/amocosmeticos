-- ══════════════════════════════════════════════════════════════
-- AMO COSMÉTICOS — SCHEMA DO CATÁLOGO (MySQL 8+)
-- Rode este script inteiro no MySQL Workbench, em um schema vazio.
--
-- Cobre: categorias, produtos, imagens extras, benefícios e
-- variantes (ex.: tamanhos de perfume, com preço/estoque próprios).
--
-- Decisões de modelagem importantes (documentadas aqui para que
-- o time todo entenda o "porquê"):
--
-- 1) `products.id` é um INT autoincrement (chave técnica), e
--    `products.slug` é a string legível usada na URL do frontend
--    (ex.: 'kit-newhair'). Separamos os dois porque PK numérica é
--    mais eficiente para índices/FKs, e o slug pode mudar de regra
--    no futuro (ex.: virar slug + idioma) sem afetar relações.
--
-- 2) `old_price` é NULL quando não há promoção (não usamos 0 como
--    "sem desconto", diferente do frontend atual, que usa `old: 0`).
--    NULL é semanticamente mais correto no banco. A camada de API
--    decide como devolver isso ao frontend.
--
-- 3) Produtos com variantes (ex.: perfume 60ml/120ml) têm cada
--    variante com seu PRÓPRIO preço, preço promocional e estoque,
--    independentes dos campos do produto "pai". O produto pai
--    sempre mantém price/old_price/stock_quantity "de vitrine"
--    (os valores mostrados no card quando nenhuma variante foi
--    escolhida ainda), espelhando o comportamento do catalogo.js.
-- ══════════════════════════════════════════════════════════════

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ──────────────────────────────────────────────────────────────
-- Tabela: categories
-- Conjunto fechado hoje (Shampoos, Condicionadores, Óleos,
-- Perfumes, Máscaras, Kits), mas fica como tabela (não ENUM)
-- para permitir adicionar categorias sem alterar o schema.
-- ──────────────────────────────────────────────────────────────
DROP TABLE IF EXISTS product_variants;
DROP TABLE IF EXISTS product_benefits;
DROP TABLE IF EXISTS product_images;
DROP TABLE IF EXISTS products;
DROP TABLE IF EXISTS categories;

CREATE TABLE categories (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name          VARCHAR(80)  NOT NULL,                 -- ex: 'Óleos'
    slug          VARCHAR(80)  NOT NULL,                 -- ex: 'oleos' (usado em ?cat= amigável, se adotado)
    display_order SMALLINT     NOT NULL DEFAULT 0,        -- ordem de exibição nos filtros/menus
    created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    UNIQUE KEY uq_categories_name (name),
    UNIQUE KEY uq_categories_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: products
-- Núcleo do catálogo. Cobre todos os campos lidos por
-- produtos.js / catalogo.js / produto.js no frontend atual.
-- ──────────────────────────────────────────────────────────────
CREATE TABLE products (
    id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    slug            VARCHAR(140)   NOT NULL,              -- ex: 'kit-newhair' (vira produto.html?id=)
    name            VARCHAR(160)   NOT NULL,
    brand           VARCHAR(100)   NOT NULL,
    category_id     INT UNSIGNED   NOT NULL,

    -- preço "de vitrine": usado no card quando o produto não tem
    -- variante selecionada, ou quando o produto é simples (sem variantes)
    price           DECIMAL(10,2)  NOT NULL,
    old_price       DECIMAL(10,2)  NULL,                  -- NULL = sem promoção

    -- textos (card e página de produto)
    short_description   VARCHAR(255) NOT NULL,            -- campo `desc` do frontend (frase curta do card)
    full_description     TEXT        NULL,                -- campo `about` (texto completo da página)
    how_to_use           TEXT        NULL,                -- campo `howTo`
    content_size          VARCHAR(120) NULL,               -- campo `size` (texto livre, ex: '300 ml')

    -- imagem principal (capa do card). Galeria extra vai em product_images.
    main_image_url  VARCHAR(255)   NOT NULL,

    -- métricas usadas em ordenação/exibição
    rating          DECIMAL(2,1)   NOT NULL DEFAULT 0.0,  -- 0.0 a 5.0
    popularity      INT UNSIGNED   NOT NULL DEFAULT 0,    -- campo `pop`, usado em "mais vendidos"

    -- estoque "de vitrine": usado quando o produto NÃO tem variantes.
    -- Quando o produto tem variantes, o estoque exibido é a soma das
    -- variantes (calculado pela API, não armazenado aqui).
    stock_quantity  INT UNSIGNED   NOT NULL DEFAULT 0,

    is_active       TINYINT(1)     NOT NULL DEFAULT 1,    -- permite "ocultar" produto sem apagar
    created_at      DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    UNIQUE KEY uq_products_slug (slug),
    KEY idx_products_category (category_id),
    KEY idx_products_price (price),
    KEY idx_products_popularity (popularity),
    KEY idx_products_active (is_active),

    CONSTRAINT fk_products_category
        FOREIGN KEY (category_id) REFERENCES categories(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT          -- impede apagar categoria que ainda tem produtos
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: product_images
-- Galeria extra do produto (campo `imgs` do frontend).
-- A imagem principal NÃO fica aqui — fica em products.main_image_url.
-- ──────────────────────────────────────────────────────────────
CREATE TABLE product_images (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    product_id    INT UNSIGNED  NOT NULL,
    image_url     VARCHAR(255)  NOT NULL,
    display_order SMALLINT      NOT NULL DEFAULT 0,       -- ordem na galeria/thumbs

    CONSTRAINT fk_product_images_product
        FOREIGN KEY (product_id) REFERENCES products(id)
        ON UPDATE CASCADE
        ON DELETE CASCADE,          -- apagou o produto, apaga as fotos extras dele

    KEY idx_product_images_product (product_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ──────────────────────────────────────────────────────────────
-- Tabela: product_benefits
-- Lista de benefícios (campo `benefits`, array de strings no JS).
-- Vira tabela própria em vez de JSON para permitir consultas e
-- manter a mesma granularidade relacional do resto do schema.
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
-- Tabela: product_variants
-- Variações do produto (ex.: 'Tamanho' → 60 ml / 120 ml), cada
-- uma com preço, preço promocional e estoque PRÓPRIOS, conforme
-- confirmado pela lógica de produto.js (cur() lê do variant
-- quando há um selecionado).
--
-- `variant_group_label` repete em todas as linhas do mesmo
-- produto (ex.: 'Tamanho') — é redundante por design, mas evita
-- uma tabela extra só para o rótulo do grupo, que não tem
-- utilidade própria fora do produto.
-- ──────────────────────────────────────────────────────────────
CREATE TABLE product_variants (
    id                    INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    product_id            INT UNSIGNED  NOT NULL,
    variant_group_label   VARCHAR(60)   NOT NULL,        -- ex: 'Tamanho'
    name                  VARCHAR(80)   NOT NULL,        -- ex: '120 ml'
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

SET FOREIGN_KEY_CHECKS = 1;

-- ──────────────────────────────────────────────────────────────
-- SEED: categorias fixas já conhecidas (conforme comentário no
-- topo do produtos.js do frontend). Rode uma vez após criar as
-- tabelas; são as 6 categorias que o catálogo já usa hoje.
-- ──────────────────────────────────────────────────────────────
INSERT INTO categories (name, slug, display_order) VALUES
    ('Shampoos',        'shampoos',        1),
    ('Condicionadores', 'condicionadores', 2),
    ('Óleos',           'oleos',           3),
    ('Perfumes',        'perfumes',        4),
    ('Máscaras',        'mascaras',        5),
    ('Kits',            'kits',            6);
