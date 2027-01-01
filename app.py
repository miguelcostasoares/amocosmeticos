"""
app.py

API REST do catálogo — Amo Cosméticos.

Tudo concentrado neste arquivo por decisão do time (projeto em fase
inicial, poucos arquivos). Conforme o projeto crescer (novas telas:
carrinho, pedidos, usuários), isso deve ser quebrado em módulos —
o próprio código já está organizado em seções pensando nessa divisão
futura (CONFIG / MODELS / SCHEMAS / SERVIÇOS / ROTAS / FACTORY).

Stack: Flask + SQLAlchemy 2.0 (Flask-SQLAlchemy) + Flask-Migrate +
PyMySQL + Pydantic v2. Tudo síncrono — sem async/await em lugar nenhum.

Como rodar (desenvolvimento):
    export FLASK_APP=app.py
    export DATABASE_URL="mysql+pymysql://usuario:senha@localhost:3306/amo_cosmeticos?charset=utf8mb4"
    flask run

Autenticação (OAuth2/JWT): ainda NÃO implementada. Os pontos onde ela
vai entrar estão marcados com "►► JWT" ao longo do arquivo, e os
placeholders de criptografia/token ficam em security.py (módulo à parte).
"""

import os
import re
import unicodedata
import uuid
from decimal import Decimal
from datetime import datetime, date, timedelta
from typing import Optional, List

from flask import Flask, Blueprint, request, jsonify, current_app, send_from_directory
from werkzeug.utils import secure_filename
from flask_sqlalchemy import SQLAlchemy
from flask_migrate import Migrate
from sqlalchemy import select, func, Table, Column, Integer, ForeignKey
from pydantic import BaseModel, Field, ConfigDict, model_validator

from security import jwt_required, admin_required, jwt_manager, hash_password, verify_password, current_user_claims, is_admin_request
from flask_jwt_extended import create_access_token
import json


# ══════════════════════════════════════════════════════════════
# CONFIG
# ══════════════════════════════════════════════════════════════

class Config:
    """
    Configuração da aplicação. Em projeto maior isto viraria
    Dev/Test/Prod separados; por ora, uma classe só, com os valores
    sensíveis sempre vindos de variável de ambiente (nunca hardcoded).
    """

    SECRET_KEY = os.environ.get("SECRET_KEY", "dev-secret-change-me")
    JSON_SORT_KEYS = False

    # ►► JWT: chave usada para assinar os tokens. Troque via variável de
    # ambiente JWT_SECRET_KEY em cada ambiente (nunca usar o fallback em produção).
    JWT_SECRET_KEY = os.environ.get("JWT_SECRET_KEY", "jwt-dev-secret-change-me")
    JWT_ACCESS_TOKEN_EXPIRES = 3600  # 1 hora

    # Formato esperado: mysql+pymysql://usuario:senha@host:porta/banco?charset=utf8mb4
    SQLALCHEMY_DATABASE_URI = os.environ.get(
        "DATABASE_URL",
        "mysql+pymysql://root:root@localhost:3306/amo_cosmeticos?charset=utf8mb4",
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {
        "pool_pre_ping": True,  # evita erro "MySQL server has gone away" em conexões ociosas
        "pool_recycle": 280,
    }

    # Paginação padrão da listagem de produtos (mesmo PER_PAGE do catalogo.js)
    DEFAULT_PAGE_SIZE = 12
    MAX_PAGE_SIZE = 60

    # Upload de imagens de produto. UPLOAD_FOLDER é um caminho ABSOLUTO no
    # disco da VPS; UPLOAD_URL_PREFIX é o prefixo público servido pelo Flask
    # (ou pelo Nginx, se um dia passar a servir estático na frente do Flask —
    # nesse caso só aponte UPLOAD_URL_PREFIX para onde o Nginx expõe a pasta).
    UPLOAD_FOLDER = os.environ.get(
        "UPLOAD_FOLDER",
        os.path.join(os.path.dirname(os.path.abspath(__file__)), "static", "uploads", "products"),
    )
    UPLOAD_URL_PREFIX = os.environ.get("UPLOAD_URL_PREFIX", "/static/uploads/products")
    ALLOWED_UPLOAD_EXTENSIONS = {"png", "jpg", "jpeg", "webp", "gif"}
    MAX_CONTENT_LENGTH = 15 * 1024 * 1024  # 15 MB por arquivo

    # ►► JWT: configs futuras do token ficam aqui quando implementarmos
    # (ex.: JWT_SECRET_KEY, JWT_ACCESS_TOKEN_EXPIRES). Ver security.py.


# ══════════════════════════════════════════════════════════════
# EXTENSÕES (instâncias únicas)
# ══════════════════════════════════════════════════════════════

db = SQLAlchemy()
migrate = Migrate()


# ══════════════════════════════════════════════════════════════
# MODELS (SQLAlchemy 2.0) — espelham database/schema.sql
# ══════════════════════════════════════════════════════════════

class ProductLine(db.Model):
    """
    Linha de produto (Linha capilar, Linha corporal, Acessórios, Combos).
    Fica um nível acima de Category — cada categoria pertence a uma
    linha, conforme a estrutura LINES do frontend (produtos.js), onde
    cada linha tem um id, um nome e uma lista de subcategorias (`subs`).
    """

    __tablename__ = "product_lines"

    id = db.Column(db.Integer, primary_key=True)
    slug = db.Column(db.String(40), nullable=False, unique=True)  # ex: 'capilar'
    name = db.Column(db.String(80), nullable=False)  # ex: 'Linha capilar'
    blurb = db.Column(db.String(160), nullable=True)  # ex: 'Do banho à finalização'
    display_order = db.Column(db.SmallInteger, nullable=False, default=0)

    categories = db.relationship("Category", back_populates="line", order_by="Category.display_order")


class User(db.Model):
    """
    Usuário administrativo do painel. A senha NUNCA é guardada em
    texto puro — password_hash é sempre gerado por security.hash_password
    (bcrypt). Autenticação feita via JWT (Flask-JWT-Extended), ver
    rotas /api/auth/register e /api/auth/login.
    """

    __tablename__ = "users"

    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(80), nullable=False, unique=True)
    email = db.Column(db.String(160), nullable=False, unique=True)
    full_name = db.Column(db.String(160), nullable=True)
    phone = db.Column(db.String(40), nullable=True)
    cpf = db.Column(db.String(14), nullable=True, unique=True)
    password_hash = db.Column(db.String(255), nullable=False)
    role = db.Column(db.Enum("admin", "customer", name="user_role"), nullable=False, default="customer")
    is_active = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(db.DateTime, server_default=func.now())
    updated_at = db.Column(db.DateTime, server_default=func.now(), onupdate=func.now())

    addresses = db.relationship(
        "Address", back_populates="user",
        order_by="Address.id", cascade="all, delete-orphan",
    )

class Address(db.Model):
    """Endereço de entrega do usuário. Um usuário pode ter vários; um é is_default."""

    __tablename__ = "addresses"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    label = db.Column(db.String(40), nullable=False, default="Endereço")
    cep = db.Column(db.String(9), nullable=False)
    street = db.Column(db.String(160), nullable=False)
    number = db.Column(db.String(20), nullable=False)
    complement = db.Column(db.String(80), nullable=True)
    district = db.Column(db.String(80), nullable=False)
    city = db.Column(db.String(120), nullable=False)
    uf = db.Column(db.String(2), nullable=False)
    is_default = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime, server_default=func.now())
    updated_at = db.Column(db.DateTime, server_default=func.now(), onupdate=func.now())

    user = db.relationship("User", back_populates="addresses")

class Category(db.Model):
    """
    Categoria do produto (Shampoos, Óleos, Perfumes, etc.) — hoje é a
    SUBCATEGORIA dentro de uma linha (ex.: 'Shampoos' pertence à
    'Linha capilar'), por isso tem a FK obrigatória para ProductLine.
    """

    __tablename__ = "categories"

    id = db.Column(db.Integer, primary_key=True)
    line_id = db.Column(db.Integer, db.ForeignKey("product_lines.id"), nullable=False)
    name = db.Column(db.String(80), nullable=False, unique=True)
    slug = db.Column(db.String(80), nullable=False, unique=True)
    display_order = db.Column(db.SmallInteger, nullable=False, default=0)
    created_at = db.Column(db.DateTime, server_default=func.now())
    updated_at = db.Column(db.DateTime, server_default=func.now(), onupdate=func.now())

    line = db.relationship("ProductLine", back_populates="categories")
    products = db.relationship("Product", back_populates="category")


class Need(db.Model):
    """
    Necessidade do catálogo (ex.: 'Cabelos ressecados', 'Controle de
    frizz'). Confirmado pela estrutura NEEDS do frontend (produtos.js):
    cada necessidade tem um `tone` (cor usada no cronograma capilar da
    home) e um `hint` (texto de apoio exibido no catálogo).
    """

    __tablename__ = "needs"

    id = db.Column(db.Integer, primary_key=True)
    slug = db.Column(db.String(40), nullable=False, unique=True)  # ex: 'ressecados'
    name = db.Column(db.String(80), nullable=False)  # ex: 'Cabelos ressecados'
    tone = db.Column(db.Enum("h", "n", "r", name="need_tone"), nullable=False)
    hint = db.Column(db.String(160), nullable=True)
    display_order = db.Column(db.SmallInteger, nullable=False, default=0)


# Tabela de associação N:N entre Product e Need (um produto atende várias
# necessidades, e uma necessidade é atendida por vários produtos).
# Não precisa de model própria: é só a tabela de ligação.
product_needs = Table(
    "product_needs",
    db.metadata,
    Column("product_id", Integer, ForeignKey("products.id"), primary_key=True),
    Column("need_id", Integer, ForeignKey("needs.id"), primary_key=True),
)

# Tabela de associação N:N "auto-relacionada" em Product, para os combos:
# combo_product_id é o combo, item_product_id é cada produto que o compõe.
product_combo_items = Table(
    "product_combo_items",
    db.metadata,
    Column("combo_product_id", Integer, ForeignKey("products.id"), primary_key=True),
    Column("item_product_id", Integer, ForeignKey("products.id"), primary_key=True),
    Column("display_order", Integer, nullable=False, default=0),
)


class Product(db.Model):
    """
    Produto do catálogo. price/old_price/stock_quantity aqui são os
    valores "de vitrine" — usados diretamente quando o produto não
    tem variantes, e como fallback/exibição de card quando tem.
    """

    __tablename__ = "products"

    id = db.Column(db.Integer, primary_key=True)
    slug = db.Column(db.String(140), nullable=False, unique=True)
    name = db.Column(db.String(160), nullable=False)
    brand = db.Column(db.String(100), nullable=False)
    category_id = db.Column(db.Integer, db.ForeignKey("categories.id"), nullable=False)

    price = db.Column(db.Numeric(10, 2), nullable=False)
    old_price = db.Column(db.Numeric(10, 2), nullable=True)  # NULL = sem promoção

    short_description = db.Column(db.String(255), nullable=False)
    full_description = db.Column(db.Text, nullable=True)
    how_to_use = db.Column(db.Text, nullable=True)
    content_size = db.Column(db.String(120), nullable=True)
    tags = db.Column(db.String(500), nullable=True)

    # Identificação e logística (envio pelos Correios)
    sku = db.Column(db.String(60), nullable=True, unique=True)
    barcode = db.Column(db.String(20), nullable=True)
    weight_grams = db.Column(db.Integer, nullable=True)
    length_cm = db.Column(db.Numeric(5, 1), nullable=True)
    width_cm = db.Column(db.Numeric(5, 1), nullable=True)
    height_cm = db.Column(db.Numeric(5, 1), nullable=True)
    handling_days = db.Column(db.SmallInteger, nullable=False, default=1)

    main_image_url = db.Column(db.String(255), nullable=False)

    rating = db.Column(db.Numeric(2, 1), nullable=False, default=0)
    popularity = db.Column(db.Integer, nullable=False, default=0)
    stock_quantity = db.Column(db.Integer, nullable=False, default=0)

    is_active = db.Column(db.Boolean, nullable=False, default=True)
    is_featured = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime, server_default=func.now())
    updated_at = db.Column(db.DateTime, server_default=func.now(), onupdate=func.now())

    category = db.relationship("Category", back_populates="products")
    images = db.relationship(
        "ProductImage", back_populates="product",
        order_by="ProductImage.display_order", cascade="all, delete-orphan",
    )
    benefits = db.relationship(
        "ProductBenefit", back_populates="product",
        order_by="ProductBenefit.display_order", cascade="all, delete-orphan",
    )
    variants = db.relationship(
        "ProductVariant", back_populates="product",
        order_by="ProductVariant.display_order", cascade="all, delete-orphan",
    )
    needs = db.relationship("Need", secondary=product_needs, order_by="Need.display_order")

    # Produtos que este produto compõe quando ele próprio é um combo
    # (ex.: no 'Combo Hidratação', combo_items traz Shampoo + Máscara).
    combo_items = db.relationship(
        "Product",
        secondary=product_combo_items,
        primaryjoin=(product_combo_items.c.combo_product_id == id),
        secondaryjoin=(product_combo_items.c.item_product_id == id),
        order_by=product_combo_items.c.display_order,
    )

    @property
    def is_combo(self) -> bool:
        """Replica isCombo(p) do frontend: é combo se tiver itens compondo-o."""
        return len(self.combo_items) > 0

    @property
    def effective_stock(self) -> int:
        """
        Estoque "efetivo" do produto, replicando a regra do stockOf()
        do frontend (produtos.js): se há variantes, soma o estoque de
        todas elas; senão, usa o stock_quantity do próprio produto.
        """
        if self.variants:
            return sum(v.stock_quantity for v in self.variants)
        return self.stock_quantity

    @property
    def is_on_sale(self) -> bool:
        """Replica onSale(p) do frontend: só é oferta se old_price > price."""
        return self.old_price is not None and self.old_price > self.price


class ProductImage(db.Model):
    """Fotos extras da galeria do produto (campo `imgs` no frontend)."""

    __tablename__ = "product_images"

    id = db.Column(db.Integer, primary_key=True)
    product_id = db.Column(db.Integer, db.ForeignKey("products.id"), nullable=False)
    image_url = db.Column(db.String(255), nullable=False)
    display_order = db.Column(db.SmallInteger, nullable=False, default=0)

    product = db.relationship("Product", back_populates="images")


class ProductBenefit(db.Model):
    """Itens da lista de benefícios (campo `benefits` no frontend)."""

    __tablename__ = "product_benefits"

    id = db.Column(db.Integer, primary_key=True)
    product_id = db.Column(db.Integer, db.ForeignKey("products.id"), nullable=False)
    description = db.Column(db.String(255), nullable=False)
    display_order = db.Column(db.SmallInteger, nullable=False, default=0)

    product = db.relationship("Product", back_populates="benefits")


class ProductVariant(db.Model):
    """
    Variante do produto (ex.: 'Tamanho' → 60 ml / 120 ml), cada uma
    com price/old_price/stock_quantity próprios e independentes do
    produto "pai" — confirmado pelo comportamento de produto.js.
    """

    __tablename__ = "product_variants"

    id = db.Column(db.Integer, primary_key=True)
    product_id = db.Column(db.Integer, db.ForeignKey("products.id"), nullable=False)
    variant_group_label = db.Column(db.String(60), nullable=False)  # ex: 'Tamanho'
    name = db.Column(db.String(80), nullable=False)  # ex: '120 ml'
    price = db.Column(db.Numeric(10, 2), nullable=False)
    old_price = db.Column(db.Numeric(10, 2), nullable=True)
    stock_quantity = db.Column(db.Integer, nullable=False, default=0)
    display_order = db.Column(db.SmallInteger, nullable=False, default=0)

    product = db.relationship("Product", back_populates="variants")

    @property
    def is_on_sale(self) -> bool:
        return self.old_price is not None and self.old_price > self.price


# ──────────────────────────────────────────────────────────────
# Tabela: customers
# Clientes da loja (quem compra). Separado de `users`, que é só o
# time administrativo do painel. Um cliente nasce no primeiro pedido
# ou cadastro; created_at serve de base para "clientes novos no mês".
# ──────────────────────────────────────────────────────────────
class Customer(db.Model):
    __tablename__ = "customers"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(160), nullable=False)
    email = db.Column(db.String(160), nullable=True, unique=True)
    phone = db.Column(db.String(40), nullable=True)
    city = db.Column(db.String(120), nullable=True)
    state = db.Column(db.String(2), nullable=True)  # UF (ex.: 'SC')
    created_at = db.Column(db.DateTime, server_default=func.now())

    orders = db.relationship("Order", back_populates="customer")


# ──────────────────────────────────────────────────────────────
# Tabela: orders
# Pedido feito por um cliente. O valor total fica materializado em
# `total` (soma dos itens no momento do fechamento) para o painel não
# precisar recalcular a cada leitura. status acompanha o ciclo de
# vida do pedido e alimenta o KPI de "pedidos pendentes".
# ──────────────────────────────────────────────────────────────
class Order(db.Model):
    __tablename__ = "orders"

    id = db.Column(db.Integer, primary_key=True)
    code = db.Column(db.String(20), nullable=False, unique=True)  # ex.: '#1042'
    customer_id = db.Column(db.Integer, db.ForeignKey("customers.id"), nullable=False)
    total = db.Column(db.Numeric(10, 2), nullable=False, default=0)
    status = db.Column(
        db.Enum("pending", "paid", "shipped", "delivered", "canceled"),
        nullable=False, default="pending",
    )
    created_at = db.Column(db.DateTime, server_default=func.now())

    customer = db.relationship("Customer", back_populates="orders")
    items = db.relationship(
        "OrderItem", back_populates="order", cascade="all, delete-orphan"
    )


# ──────────────────────────────────────────────────────────────
# Tabela: order_items
# Cada linha de um pedido: qual produto, quantas unidades e por qual
# preço unitário (congelado no momento da compra — o preço do produto
# pode mudar depois, mas o histórico do pedido não). É a base do
# ranking de "mais vendidos do mês".
# ──────────────────────────────────────────────────────────────
class OrderItem(db.Model):
    __tablename__ = "order_items"

    id = db.Column(db.Integer, primary_key=True)
    order_id = db.Column(db.Integer, db.ForeignKey("orders.id"), nullable=False)
    product_id = db.Column(db.Integer, db.ForeignKey("products.id"), nullable=False)
    quantity = db.Column(db.Integer, nullable=False, default=1)
    unit_price = db.Column(db.Numeric(10, 2), nullable=False)

    order = db.relationship("Order", back_populates="items")
    product = db.relationship("Product")

    @property
    def line_total(self) -> Decimal:
        return (self.unit_price or Decimal(0)) * self.quantity


# ──────────────────────────────────────────────────────────────
# Tabela: favorites
# Produto favoritado por um cliente (aba "Favoritos" do perfil).
# UNIQUE(user_id, product_id) no banco evita duplicar o mesmo
# produto na lista — favoritar de novo um item já salvo é no-op,
# nunca erro, tratado na própria rota (ver toggle_favorite).
# ──────────────────────────────────────────────────────────────
class Favorite(db.Model):
    __tablename__ = "favorites"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    product_id = db.Column(db.Integer, db.ForeignKey("products.id"), nullable=False)
    created_at = db.Column(db.DateTime, server_default=func.now())

    user = db.relationship("User")
    product = db.relationship("Product")


# ──────────────────────────────────────────────────────────────
# Tabela: cart_items
# Sacola persistida por usuário logado. variant_id fica None quando
# o produto não tem variantes. UNIQUE(user_id, product_id, variant_id)
# no banco evita duplicar a linha quando variant_id é informado — mas
# como NULL não colide em UNIQUE KEY (MySQL/InnoDB), a checagem de
# duplicata para produtos SEM variante é feita manualmente na rota
# (ver _find_cart_item), nunca só confiando na constraint.
# ──────────────────────────────────────────────────────────────
class CartItem(db.Model):
    __tablename__ = "cart_items"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    product_id = db.Column(db.Integer, db.ForeignKey("products.id"), nullable=False)
    variant_id = db.Column(db.Integer, db.ForeignKey("product_variants.id"), nullable=True)
    quantity = db.Column(db.Integer, nullable=False, default=1)
    created_at = db.Column(db.DateTime, server_default=func.now())
    updated_at = db.Column(db.DateTime, server_default=func.now(), onupdate=func.now())

    user = db.relationship("User")
    product = db.relationship("Product")
    variant = db.relationship("ProductVariant")


# ──────────────────────────────────────────────────────────────
# Tabela: store_settings
# Chave/valor genérico (JSON) para configurações da loja — hoje só
# o desconto do Pix e as formas de pagamento aceitas, pensado para
# a futura tela admin de Configurações preencher via PUT/POST. Nasce
# vazia: sem nenhuma linha cadastrada, os GETs abaixo devolvem null,
# nunca um valor mockado.
# ──────────────────────────────────────────────────────────────
class StoreSetting(db.Model):
    __tablename__ = "store_settings"

    id = db.Column(db.Integer, primary_key=True)
    setting_key = db.Column(db.String(60), nullable=False, unique=True)
    value = db.Column(db.JSON, nullable=False)
    updated_at = db.Column(db.DateTime, server_default=func.now(), onupdate=func.now())


# ──────────────────────────────────────────────────────────────
# Tabela: weekly_picks
# Curadoria "Queridinhos da semana" da home. NÃO expira sozinha por
# data: a seleção vigente é sempre a do `week_start` mais recente
# cadastrado, e continua valendo até o admin criar uma seleção nova
# ou editar/apagar itens da atual — nunca some por passar uma semana
# no calendário (ver _current_week_start / list_weekly_picks).
# ──────────────────────────────────────────────────────────────
class WeeklyPick(db.Model):
    __tablename__ = "weekly_picks"

    id = db.Column(db.Integer, primary_key=True)
    product_id = db.Column(db.Integer, db.ForeignKey("products.id"), nullable=False)
    week_start = db.Column(db.Date, nullable=False)
    display_order = db.Column(db.SmallInteger, nullable=False, default=0)
    created_at = db.Column(db.DateTime, server_default=func.now())

    product = db.relationship("Product")


# ══════════════════════════════════════════════════════════════
# SCHEMAS (Pydantic v2) — validação de saída da API
# Mantidos separados dos models: o ORM nunca é serializado direto.
# ══════════════════════════════════════════════════════════════

class ProductLineOut(BaseModel):
    """Representação de uma linha de produto devolvida pela API."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    slug: str
    name: str
    blurb: Optional[str] = None


class NeedOut(BaseModel):
    """Representação de uma necessidade devolvida pela API."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    slug: str
    name: str
    tone: str
    hint: Optional[str] = None


class CategoryOut(BaseModel):
    """Representação de categoria devolvida pela API, com a linha a que pertence."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    slug: str
    line_slug: str   # achatado para o frontend não precisar de outra chamada
    line_name: str


class ProductVariantOut(BaseModel):
    """Representação de uma variante dentro do detalhe do produto."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    variant_group_label: str
    name: str
    price: Decimal
    old_price: Optional[Decimal] = None
    stock_quantity: int


class ProductCardOut(BaseModel):
    """
    Shape enxuto usado na LISTAGEM (grid do catálogo) — só o que o
    card (.pcard) realmente precisa, evitando payload desnecessário.
    """

    model_config = ConfigDict(from_attributes=True)

    id: int
    slug: str
    name: str
    brand: str
    category: str  # nome da categoria, já "achatado" (ver serialização no service)
    line: str       # slug da linha (capilar/corporal/acessorios/combos), para os filtros do catalogo.js
    needs: List[str] = Field(default_factory=list)  # slugs das necessidades atendidas
    price: Decimal
    old_price: Optional[Decimal] = None
    short_description: str
    main_image_url: str
    rating: Decimal
    popularity: int
    stock_quantity: int  # já é o effective_stock (considera variantes)
    is_active: bool = True  # ►► necessário para a tela admin de Produtos (lista + toggle) e para o catálogo saber filtrar
    is_featured: bool = False
    is_combo: bool = False  # ►► usado pelo front para excluir combos de "Mais vendidos" e "Em oferta"
    # Slugs dos produtos que compõem o combo, na ordem certa (combo_items já
    # vem ordenado por display_order). produtos.js (adaptApiProduct) lê este
    # campo para reconhecer o combo (isCombo) e montar a prateleira de
    # Combos (comboItems) — sem isto a listagem nunca informava quais
    # produtos eram combo, então a prateleira ficava sempre vazia e os
    # combos "passavam" disfarçados de produto avulso em Mais vendidos/Ofertas.
    combo_item_slugs: List[str] = Field(default_factory=list)


class ProductComboItemOut(BaseModel):
    """Produto componente de um combo, no formato enxuto (mesmo shape de card)."""

    model_config = ConfigDict(from_attributes=True)

    slug: str
    name: str
    brand: str
    price: Decimal
    main_image_url: str


class ProductDetailOut(BaseModel):
    """Shape completo usado na página de produto (produto.html)."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    slug: str
    name: str
    brand: str
    category: str
    line: str
    needs: List[str] = Field(default_factory=list)
    price: Decimal
    old_price: Optional[Decimal] = None
    short_description: str
    full_description: Optional[str] = None
    how_to_use: Optional[str] = None
    content_size: Optional[str] = None
    tags: Optional[str] = None
    sku: Optional[str] = None
    barcode: Optional[str] = None
    weight_grams: Optional[int] = None
    length_cm: Optional[Decimal] = None
    width_cm: Optional[Decimal] = None
    height_cm: Optional[Decimal] = None
    handling_days: int = 1
    is_active: bool = True
    is_featured: bool = False
    main_image_url: str
    gallery: List[str] = Field(default_factory=list)
    benefits: List[str] = Field(default_factory=list)
    rating: Decimal
    popularity: int
    stock_quantity: int
    variants: List[ProductVariantOut] = Field(default_factory=list)
    items: List[ProductComboItemOut] = Field(default_factory=list)  # só populado quando o produto é um combo


class ProductListQuery(BaseModel):
    """
    Valida os query params de GET /api/products, espelhando os
    filtros já existentes no catalogo.js (linha, cat, necessidade,
    marca, q, preço, ofertas, ordenação e paginação).
    """

    model_config = ConfigDict(str_strip_whitespace=True)

    line: Optional[str] = None         # slug da linha (ex.: 'capilar')
    cat: Optional[str] = None          # nome da categoria (ex.: 'Óleos') ou slug
    need: Optional[str] = None         # slug da necessidade (ex.: 'ressecados')
    brand: Optional[str] = None        # nome exato da marca (ex.: 'New Hair')
    q: Optional[str] = None            # busca livre (nome, marca, categoria, descrição)
    price_max: Optional[Decimal] = Field(default=None, ge=0)
    sale_only: bool = False
    featured_only: bool = False
    # Usado por "Mais vendidos" e "Em oferta" na home: essas vitrines devem
    # mostrar só produtos individuais, nunca combos (product_combo_items).
    exclude_combos: bool = False
    # ►► só tem efeito se quem chamou a rota for admin autenticado (ver list_products);
    # cliente anônimo que mandar include_inactive=1 continua vendo só produtos ativos.
    include_inactive: bool = False
    sort: str = Field(default="relevance")  # relevance | rating | price-asc | price-desc | name
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=12, ge=1, le=60)


class UserRegisterIn(BaseModel):
    """
    Payload de entrada para POST /api/auth/register.

    Propositalmente SEM campo `role`: este endpoint é o cadastro público
    usado pela tela "Criar conta" do site (auth.js), então todo usuário
    criado por aqui é sempre `customer` — a rota decide isso sozinha,
    nunca a partir do que o cliente envia. Criar um admin é sempre um
    passo manual direto no banco (ver orientação em register_user).
    """

    model_config = ConfigDict(str_strip_whitespace=True)

    username: str = Field(min_length=3, max_length=80)
    email: str = Field(min_length=5, max_length=160)
    password: str = Field(min_length=8, max_length=128)


class UserLoginIn(BaseModel):
    """Payload de entrada para POST /api/auth/login."""

    model_config = ConfigDict(str_strip_whitespace=True)

    username: str
    password: str


class UserOut(BaseModel):
    """Representação pública de um usuário (nunca inclui password_hash)."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    email: str
    role: str

class AccountIn(BaseModel):
    """Payload de entrada para PUT /api/account/me."""

    model_config = ConfigDict(str_strip_whitespace=True)

    full_name: str = Field(min_length=2, max_length=160)
    phone: Optional[str] = Field(default=None, max_length=40)
    cpf: Optional[str] = Field(default=None, max_length=14)


class AccountOut(BaseModel):
    """Dados de perfil devolvidos por GET/PUT /api/account/me."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    email: str
    full_name: Optional[str] = None
    phone: Optional[str] = None
    cpf: Optional[str] = None


class ChangePasswordIn(BaseModel):
    """Payload de entrada para POST /api/account/password."""

    model_config = ConfigDict(str_strip_whitespace=True)

    current_password: str = Field(min_length=1)
    new_password: str = Field(min_length=8, max_length=128)

    @model_validator(mode="after")
    def check_different(self):
        if self.current_password == self.new_password:
            raise ValueError("a nova senha deve ser diferente da atual")
        return self


class AddressIn(BaseModel):
    """Payload de entrada para criar/editar um endereço."""

    model_config = ConfigDict(str_strip_whitespace=True)

    label: str = Field(default="Endereço", max_length=40)
    cep: str = Field(min_length=8, max_length=9)
    street: str = Field(min_length=1, max_length=160)
    number: str = Field(min_length=1, max_length=20)
    complement: Optional[str] = Field(default=None, max_length=80)
    district: str = Field(min_length=1, max_length=80)
    city: str = Field(min_length=1, max_length=120)
    uf: str = Field(min_length=2, max_length=2)
    is_default: bool = False


class AddressOut(BaseModel):
    """Representação de um endereço devolvida pela API."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    label: str
    cep: str
    street: str
    number: str
    complement: Optional[str] = None
    district: str
    city: str
    uf: str
    is_default: bool


class FavoriteOut(BaseModel):
    """
    Item da lista de favoritos: o produto no mesmo shape enxuto do
    card de catálogo (ProductCardOut), para o front reaproveitar o
    mesmo código de card de produto na aba Favoritos.
    """

    product: ProductCardOut
    favorited_at: Optional[datetime] = None


class CartItemIn(BaseModel):
    """Payload de entrada para POST /api/cart (adicionar item) e PUT /api/cart/<id> (atualizar quantidade)."""

    model_config = ConfigDict(str_strip_whitespace=True)

    product_id: int
    variant_id: Optional[int] = None
    quantity: int = Field(default=1, ge=1, le=99)


class CartItemOut(BaseModel):
    """
    Item da sacola devolvido pela API. Carrega o produto no shape de
    card (ProductCardOut) — o mesmo formato que o front já sabe
    desenhar — mais os dados específicos da linha do carrinho
    (variante escolhida, quantidade, id da linha em si para
    atualizar/remover depois).
    """

    id: int  # id da linha em cart_items (usado em PUT/DELETE /api/cart/<id>)
    product: ProductCardOut
    variant: Optional[ProductVariantOut] = None
    quantity: int


class WeeklyPickOut(BaseModel):
    """
    Item da curadoria "Queridinhos da semana", já no shape de card
    (ProductCardOut) — o front usa os mesmos campos (brand, price,
    rating, popularity etc.) que já lê para montar o palco do favStage.
    """

    product: ProductCardOut
    rank: int           # posição 1-based dentro da seleção vigente (display_order + 1)
    week_start: date


class WeeklyPickSetIn(BaseModel):
    """
    Payload de entrada para PUT /api/admin/weekly-picks — substitui a
    seleção vigente inteira (lista de product_id, na ordem desejada).
    ►► INTEGRAÇÃO FUTURA: usado pelo painel admin de Queridinhos.
    """

    model_config = ConfigDict(str_strip_whitespace=True)

    product_ids: List[int] = Field(min_length=1, max_length=8)

    @model_validator(mode="after")
    def check_unique(self):
        if len(set(self.product_ids)) != len(self.product_ids):
            raise ValueError("produtos repetidos na seleção")
        return self

class ProductVariantIn(BaseModel):
    """Uma variante dentro do payload de criação/edição de produto."""

    model_config = ConfigDict(str_strip_whitespace=True)

    id: Optional[int] = None  # presente = editar variante existente; ausente = criar nova
    variant_group_label: str = Field(min_length=1, max_length=60)
    name: str = Field(min_length=1, max_length=80)
    price: Decimal = Field(ge=0)
    old_price: Optional[Decimal] = Field(default=None, ge=0)
    stock_quantity: int = Field(default=0, ge=0)
    display_order: int = Field(default=0)


class ProductSummaryOut(BaseModel):
    """
    Agregados para os cards de resumo no topo da tela de Produtos:
    total cadastrado, ativos, inativos e com estoque baixo.
    """

    total_products: int
    active_products: int
    inactive_products: int
    low_stock_products: int
    out_of_stock_products: int


class ProductCreateIn(BaseModel):
    """Payload de entrada para POST/PUT /api/products (criação e edição de produto)."""

    model_config = ConfigDict(str_strip_whitespace=True)

    slug: str = Field(min_length=1, max_length=140)
    name: str = Field(min_length=1, max_length=160)
    brand: str = Field(min_length=1, max_length=100)
    category_id: int
    price: Decimal = Field(ge=0)
    old_price: Optional[Decimal] = Field(default=None, ge=0)
    short_description: str = Field(min_length=1, max_length=255)
    full_description: Optional[str] = None
    how_to_use: Optional[str] = None
    content_size: Optional[str] = None
    tags: Optional[str] = Field(default=None, max_length=500)
    main_image_url: str = Field(min_length=1, max_length=255)
    stock_quantity: int = Field(default=0, ge=0)
    is_active: bool = Field(default=True)
    is_featured: bool = Field(default=False)

    # Identificação e logística. Opcionais na API (não quebram produtos antigos);
    # o formulário do painel é que torna peso e medidas obrigatórios.
    sku: Optional[str] = Field(default=None, max_length=60)
    barcode: Optional[str] = Field(default=None, pattern=r"^\d{8,14}$")  # EAN-8 até GTIN-14
    weight_grams: Optional[int] = Field(default=None, ge=1, le=30000)    # limite PAC/Sedex: 30 kg
    length_cm: Optional[Decimal] = Field(default=None, gt=0, le=100)
    width_cm: Optional[Decimal] = Field(default=None, gt=0, le=100)
    height_cm: Optional[Decimal] = Field(default=None, gt=0, le=100)
    handling_days: int = Field(default=1, ge=0, le=30)

    # Novos campos para o CRUD completo do painel admin
    need_slugs: List[str] = Field(default_factory=list)       # slugs de needs já cadastradas
    benefits: List[str] = Field(default_factory=list)          # descrições, substituem a lista inteira
    gallery: List[str] = Field(default_factory=list)           # URLs das imagens extras, substituem a galeria inteira
    variants: List[ProductVariantIn] = Field(default_factory=list)  # substitui as variantes inteiras
    combo_item_slugs: List[str] = Field(default_factory=list)  # slugs dos produtos que compõem o combo (se houver)

    @model_validator(mode="after")
    def check_package_size(self):
        """Correios (PAC/Sedex): a soma de comprimento + largura + altura não passa de 200 cm."""
        dims = [self.length_cm, self.width_cm, self.height_cm]
        if all(d is not None for d in dims) and sum(dims) > 200:
            raise ValueError("a soma de comprimento + largura + altura não pode passar de 200 cm")
        return self


# ══════════════════════════════════════════════════════════════
# SERVIÇOS — regra de negócio da listagem (fica fora da rota para
# ser testável sem precisar simular um request HTTP)
# ══════════════════════════════════════════════════════════════

def _apply_product_filters(stmt, params: ProductListQuery):
    """Aplica, em cadeia, os filtros vindos de ProductListQuery."""
    # Catálogo público (padrão): só produtos ativos.
    # Admin (include_inactive=True, já validado como admin na rota): vê tudo.
    if not params.include_inactive:
        stmt = stmt.where(Product.is_active.is_(True))

    # cat e line podem vir juntos ou separados; o JOIN com Category só
    # precisa acontecer uma vez mesmo que os dois filtros estejam presentes.
    needs_category_join = bool(
        (params.cat and params.cat.lower() != "todos") or params.line
    )
    if needs_category_join:
        stmt = stmt.join(Category, Product.category_id == Category.id)

    if params.cat and params.cat.lower() != "todos":
        stmt = stmt.where((Category.name == params.cat) | (Category.slug == params.cat.lower()))

    if params.line:
        stmt = stmt.join(ProductLine, Category.line_id == ProductLine.id).where(
            ProductLine.slug == params.line.lower()
        )

    if params.need:
        stmt = (
            stmt.join(product_needs, Product.id == product_needs.c.product_id)
            .join(Need, product_needs.c.need_id == Need.id)
            .where(Need.slug == params.need.lower())
        )

    if params.brand:
        stmt = stmt.where(Product.brand == params.brand)

    if params.price_max is not None:
        stmt = stmt.where(Product.price <= params.price_max)

    if params.sale_only:
        stmt = stmt.where(Product.old_price.isnot(None)).where(Product.old_price > Product.price)

    if params.featured_only:
        stmt = stmt.where(Product.is_featured.is_(True))

    if params.exclude_combos:
        # "is_combo" é property Python (não coluna) — o equivalente em SQL é
        # "não aparece como combo_product_id em product_combo_items".
        stmt = stmt.where(
            ~Product.id.in_(select(product_combo_items.c.combo_product_id))
        )

    if params.q:
        like = f"%{params.q}%"
        stmt = stmt.where(
            Product.name.ilike(like)
            | Product.brand.ilike(like)
            | Product.short_description.ilike(like)
        )

    sort_map = {
        "price-asc": Product.price.asc(),
        "price-desc": Product.price.desc(),
        "name": Product.name.asc(),
        "rating": Product.rating.desc(),
        "relevance": Product.popularity.desc(),
    }
    stmt = stmt.order_by(sort_map.get(params.sort, Product.popularity.desc()))

    return stmt


def _current_weekly_picks() -> List[WeeklyPick]:
    """
    Seleção vigente de Queridinhos: todas as linhas do `week_start`
    mais recente cadastrado em weekly_picks, ordenadas por
    display_order. Não expira por data — só muda quando o admin cria
    um `week_start` mais novo ou mexe na seleção atual. Lista vazia
    quando não há nenhuma seleção cadastrada ainda (a home trata
    esse estado vazio escondendo a seção).
    """
    latest = db.session.scalar(select(func.max(WeeklyPick.week_start)))
    if latest is None:
        return []
    return db.session.scalars(
        select(WeeklyPick)
        .where(WeeklyPick.week_start == latest)
        .order_by(WeeklyPick.display_order)
    ).all()


def _product_to_card(product: Product) -> ProductCardOut:
    """Achata os relacionamentos `category`/`line`/`needs`, como o frontend espera."""
    return ProductCardOut(
        id=product.id,
        slug=product.slug,
        name=product.name,
        brand=product.brand,
        category=product.category.name,
        line=product.category.line.slug,
        needs=[n.slug for n in product.needs],
        price=product.price,
        old_price=product.old_price,
        short_description=product.short_description,
        main_image_url=product.main_image_url,
        rating=product.rating,
        popularity=product.popularity,
        stock_quantity=product.effective_stock,
        is_active=product.is_active,
        is_featured=product.is_featured,
        is_combo=product.is_combo,
        combo_item_slugs=[i.slug for i in product.combo_items],
    )


def _cart_item_to_out(item: "CartItem") -> CartItemOut:
    """Monta o shape de linha da sacola, reaproveitando o card de produto já existente."""
    return CartItemOut(
        id=item.id,
        product=_product_to_card(item.product),
        variant=ProductVariantOut.model_validate(item.variant) if item.variant else None,
        quantity=item.quantity,
    )


def _find_cart_item(user_id: int, product_id: int, variant_id: Optional[int]) -> Optional["CartItem"]:
    """
    Procura uma linha existente da sacola para o mesmo produto/variante.
    Feito manualmente (em vez de confiar só na UNIQUE KEY do banco)
    porque variant_id pode ser NULL, e no MySQL/InnoDB NULL nunca
    colide com NULL numa UNIQUE KEY — duas chamadas seguidas para o
    mesmo produto sem variante criariam duas linhas se dependêssemos
    só da constraint.
    """
    stmt = select(CartItem).where(CartItem.user_id == user_id, CartItem.product_id == product_id)
    stmt = stmt.where(CartItem.variant_id == variant_id) if variant_id is not None else stmt.where(CartItem.variant_id.is_(None))
    return db.session.scalar(stmt)


def _sync_product_relations(product: Product, payload: "ProductCreateIn"):
    """
    Aplica needs, benefits, galeria, variantes e itens de combo vindos do
    payload do modal de produto. Usa substituição total de cada coleção
    (o modal sempre manda a lista completa e atualizada), o que é mais
    simples e seguro do que tentar fazer diff incremental aqui.
    """
    # needs: troca a associação inteira pelas needs recebidas
    if payload.need_slugs:
        needs = db.session.scalars(
            select(Need).where(Need.slug.in_(payload.need_slugs))
        ).all()
        found_slugs = {n.slug for n in needs}
        missing = set(payload.need_slugs) - found_slugs
        if missing:
            raise ValueError(f"needs inexistentes: {', '.join(sorted(missing))}")
        product.needs = needs
    else:
        product.needs = []

    # benefits: apaga os antigos e recria na ordem recebida
    product.benefits = [
        ProductBenefit(description=desc, display_order=i)
        for i, desc in enumerate(payload.benefits)
    ]

    # galeria: mesma lógica de substituição total
    product.images = [
        ProductImage(image_url=url, display_order=i)
        for i, url in enumerate(payload.gallery)
    ]

    # variantes: substitui todas; variantes com `id` existente são recriadas
    # com o mesmo preço/estoque informado (não preservamos o id antigo de
    # propósito — cascade="all, delete-orphan" já cuida da limpeza).
    product.variants = [
        ProductVariant(
            variant_group_label=v.variant_group_label,
            name=v.name,
            price=v.price,
            old_price=v.old_price,
            stock_quantity=v.stock_quantity,
            display_order=v.display_order,
        )
        for v in payload.variants
    ]

    # itens de combo: associa pelos slugs informados
    if payload.combo_item_slugs:
        items = db.session.scalars(
            select(Product).where(Product.slug.in_(payload.combo_item_slugs))
        ).all()
        found_slugs = {p.slug for p in items}
        missing = set(payload.combo_item_slugs) - found_slugs
        if missing:
            raise ValueError(f"produtos de combo inexistentes: {', '.join(sorted(missing))}")
        product.combo_items = items
    else:
        product.combo_items = []


def _product_to_detail(product: Product) -> ProductDetailOut:
    """Monta o shape completo da página de produto a partir do model."""
    return ProductDetailOut(
        id=product.id,
        slug=product.slug,
        name=product.name,
        brand=product.brand,
        category=product.category.name,
        line=product.category.line.slug,
        needs=[n.slug for n in product.needs],
        price=product.price,
        old_price=product.old_price,
        short_description=product.short_description,
        full_description=product.full_description,
        how_to_use=product.how_to_use,
        content_size=product.content_size,
        tags=product.tags,
        sku=product.sku,
        barcode=product.barcode,
        weight_grams=product.weight_grams,
        length_cm=product.length_cm,
        width_cm=product.width_cm,
        height_cm=product.height_cm,
        handling_days=product.handling_days,
        is_active=product.is_active,
        is_featured=product.is_featured,
        main_image_url=product.main_image_url,
        gallery=[img.image_url for img in product.images],
        benefits=[b.description for b in product.benefits],
        rating=product.rating,
        popularity=product.popularity,
        stock_quantity=product.effective_stock,
        variants=[ProductVariantOut.model_validate(v) for v in product.variants],
        items=[ProductComboItemOut.model_validate(i) for i in product.combo_items],
    )


# ══════════════════════════════════════════════════════════════
# ROTAS — Blueprints
# ══════════════════════════════════════════════════════════════

auth_bp = Blueprint("auth", __name__)
account_bp = Blueprint("account", __name__)
catalog_bp = Blueprint("catalog", __name__)
categories_bp = Blueprint("categories", __name__)
cart_bp = Blueprint("cart", __name__)
settings_bp = Blueprint("settings", __name__)


@auth_bp.post("/register")
def register_user():
    """
    POST /api/auth/register

    Cadastro PÚBLICO de cliente — é o endpoint que a tela "Criar conta"
    do site (auth.js) chama. Todo usuário criado aqui recebe
    role="customer" fixo no código, nunca a partir do payload: mesmo que
    alguém monte a requisição manualmente (fora do front) e tente mandar
    um campo "role": "admin", ele é ignorado, porque UserRegisterIn nem
    aceita esse campo e o valor abaixo é hardcoded.

    ►► A conta de admin (Sara) é criada manualmente direto no banco
    (INSERT com password_hash gerado por security.hash_password), nunca
    por este endpoint. Não existe e não deve existir rota pública que
    crie admin.
    """
    try:
        payload = UserRegisterIn(**(request.get_json(silent=True) or {}))
    except Exception as exc:
        return jsonify({"error": "invalid_payload", "details": str(exc)}), 400

    exists = db.session.scalar(
        select(User).where((User.username == payload.username) | (User.email == payload.email))
    )
    if exists is not None:
        return jsonify({"error": "user_already_exists"}), 409

    user = User(
        username=payload.username,
        email=payload.email,
        password_hash=hash_password(payload.password),
        role="customer",
    )
    db.session.add(user)
    db.session.commit()

    return jsonify(UserOut.model_validate(user).model_dump(mode="json")), 201


@auth_bp.post("/login")
def login_user():
    """
    POST /api/auth/login

    Valida usuário/senha e devolve um access token JWT (Flask-JWT-Extended).
    O token carrega o id do usuário como identity e a role como claim extra.
    """
    try:
        payload = UserLoginIn(**(request.get_json(silent=True) or {}))
    except Exception as exc:
        return jsonify({"error": "invalid_payload", "details": str(exc)}), 400

    # auth.js manda o e-mail digitado no campo "username" do payload (a
    # tela só pede e-mail, não tem campo de username) — então aceitamos
    # login tanto por username quanto por email para não depender dos
    # dois serem iguais no banco.
    user = db.session.scalar(
        select(User).where(
            (User.username == payload.username) | (User.email == payload.username)
        )
    )
    if user is None or not user.is_active or not verify_password(payload.password, user.password_hash):
        return jsonify({"error": "invalid_credentials"}), 401

    token = create_access_token(identity=str(user.id), additional_claims={"role": user.role, "username": user.username})

    return jsonify({"access_token": token, "user": UserOut.model_validate(user).model_dump(mode="json")})

def _current_user() -> User:
    """Carrega o User logado a partir do JWT (current_user_claims é do security.py)."""
    claims = current_user_claims()
    return db.session.get(User, int(claims["sub"]))


@account_bp.get("/me")
@jwt_required
def get_account():
    """GET /api/account/me — dados de perfil do usuário logado."""
    user = _current_user()
    if user is None:
        return jsonify({"error": "not_found"}), 404
    return jsonify(AccountOut.model_validate(user).model_dump(mode="json"))


@account_bp.put("/me")
@jwt_required
def update_account():
    """
    PUT /api/account/me

    Salva nome completo, telefone e CPF de verdade no banco (users).
    Antes disso o front só gravava em localStorage — este é o fix.
    """
    try:
        payload = AccountIn(**(request.get_json(silent=True) or {}))
    except Exception as exc:
        return jsonify({"error": "invalid_payload", "details": str(exc)}), 400

    user = _current_user()
    if user is None:
        return jsonify({"error": "not_found"}), 404

    if payload.cpf:
        dono_do_cpf = db.session.scalar(
            select(User).where(User.cpf == payload.cpf, User.id != user.id)
        )
        if dono_do_cpf is not None:
            return jsonify({"error": "cpf_already_in_use"}), 409

    user.full_name = payload.full_name
    user.phone = payload.phone
    user.cpf = payload.cpf
    db.session.commit()

    return jsonify(AccountOut.model_validate(user).model_dump(mode="json"))


@account_bp.get("/addresses")
@jwt_required
def list_addresses():
    """GET /api/account/addresses — endereços do usuário logado."""
    user = _current_user()
    addrs = db.session.scalars(
        select(Address).where(Address.user_id == user.id).order_by(Address.id)
    ).all()
    return jsonify([AddressOut.model_validate(a).model_dump(mode="json") for a in addrs])


@account_bp.post("/addresses")
@jwt_required
def create_address():
    """POST /api/account/addresses — cria um endereço novo."""
    try:
        payload = AddressIn(**(request.get_json(silent=True) or {}))
    except Exception as exc:
        return jsonify({"error": "invalid_payload", "details": str(exc)}), 400

    user = _current_user()

    if payload.is_default:
        db.session.execute(
            Address.__table__.update().where(Address.user_id == user.id).values(is_default=False)
        )

    addr = Address(user_id=user.id, **payload.model_dump())
    db.session.add(addr)
    db.session.flush()

    # o primeiro endereço do usuário sempre nasce principal
    existentes = db.session.scalar(select(func.count()).where(Address.user_id == user.id))
    if existentes == 1:
        addr.is_default = True

    db.session.commit()
    return jsonify(AddressOut.model_validate(addr).model_dump(mode="json")), 201


@account_bp.put("/addresses/<int:addr_id>")
@jwt_required
def update_address(addr_id):
    """PUT /api/account/addresses/<id> — edita um endereço existente do usuário logado."""
    try:
        payload = AddressIn(**(request.get_json(silent=True) or {}))
    except Exception as exc:
        return jsonify({"error": "invalid_payload", "details": str(exc)}), 400

    user = _current_user()
    addr = db.session.get(Address, addr_id)
    if addr is None or addr.user_id != user.id:
        return jsonify({"error": "not_found"}), 404

    if payload.is_default:
        db.session.execute(
            Address.__table__.update().where(Address.user_id == user.id).values(is_default=False)
        )

    for field, value in payload.model_dump().items():
        setattr(addr, field, value)
    db.session.commit()

    return jsonify(AddressOut.model_validate(addr).model_dump(mode="json"))


@account_bp.delete("/addresses/<int:addr_id>")
@jwt_required
def delete_address(addr_id):
    """DELETE /api/account/addresses/<id>."""
    user = _current_user()
    addr = db.session.get(Address, addr_id)
    if addr is None or addr.user_id != user.id:
        return jsonify({"error": "not_found"}), 404

    db.session.delete(addr)
    db.session.commit()
    return "", 204


@account_bp.patch("/addresses/<int:addr_id>/default")
@jwt_required
def set_default_address(addr_id):
    """PATCH /api/account/addresses/<id>/default — marca como principal."""
    user = _current_user()
    addr = db.session.get(Address, addr_id)
    if addr is None or addr.user_id != user.id:
        return jsonify({"error": "not_found"}), 404

    db.session.execute(
        Address.__table__.update().where(Address.user_id == user.id).values(is_default=False)
    )
    addr.is_default = True
    db.session.commit()
    return jsonify(AddressOut.model_validate(addr).model_dump(mode="json"))


@account_bp.post("/password")
@jwt_required
def change_password():
    """
    POST /api/account/password

    Troca a senha do usuário logado. Exige a senha atual correta
    (confere com bcrypt via verify_password) antes de gravar o novo
    hash — nunca troca só porque o token é válido.
    """
    try:
        payload = ChangePasswordIn(**(request.get_json(silent=True) or {}))
    except Exception as exc:
        return jsonify({"error": "invalid_payload", "details": str(exc)}), 400

    user = _current_user()
    if user is None:
        return jsonify({"error": "not_found"}), 404

    if not verify_password(payload.current_password, user.password_hash):
        return jsonify({"error": "invalid_current_password"}), 401

    user.password_hash = hash_password(payload.new_password)
    db.session.commit()

    return jsonify({"status": "ok"})


@account_bp.get("/favorites")
@jwt_required
def list_favorites():
    """
    GET /api/account/favorites

    Lista os produtos favoritados pelo usuário logado, mais recentes
    primeiro. Cada item vem no shape de card (ProductCardOut), igual
    ao catálogo, para a aba Favoritos reaproveitar o componente de
    card do frontend sem traduzir formato.
    """
    user = _current_user()
    rows = db.session.execute(
        select(Favorite)
        .where(Favorite.user_id == user.id)
        .order_by(Favorite.created_at.desc())
    ).scalars().all()

    items = [
        FavoriteOut(product=_product_to_card(f.product), favorited_at=f.created_at)
        for f in rows
        if f.product is not None
    ]
    return jsonify([i.model_dump(mode="json") for i in items])


@account_bp.post("/favorites/<int:product_id>")
@jwt_required
def add_favorite(product_id):
    """
    POST /api/account/favorites/<product_id>

    Favorita um produto. Idempotente: favoritar de novo um produto já
    salvo não gera erro nem duplicata (UNIQUE(user_id, product_id) no
    banco), apenas devolve o estado atual.
    """
    user = _current_user()
    product = db.session.get(Product, product_id)
    if product is None:
        return jsonify({"error": "product_not_found"}), 404

    existing = db.session.scalar(
        select(Favorite).where(Favorite.user_id == user.id, Favorite.product_id == product_id)
    )
    if existing is None:
        db.session.add(Favorite(user_id=user.id, product_id=product_id))
        db.session.commit()

    return jsonify({"status": "ok", "product_id": product_id}), 201


@account_bp.delete("/favorites/<int:product_id>")
@jwt_required
def remove_favorite(product_id):
    """DELETE /api/account/favorites/<product_id> — remove dos favoritos."""
    user = _current_user()
    fav = db.session.scalar(
        select(Favorite).where(Favorite.user_id == user.id, Favorite.product_id == product_id)
    )
    if fav is None:
        return jsonify({"error": "not_found"}), 404

    db.session.delete(fav)
    db.session.commit()
    return "", 204


@cart_bp.get("")
@jwt_required
def list_cart():
    """
    GET /api/cart

    Lista os itens da sacola do usuário logado, já no shape de card
    (mesmo formato de favoritos/catálogo). Sacola vazia devolve lista
    vazia (200), nunca 404.
    """
    user = _current_user()
    rows = db.session.scalars(
        select(CartItem).where(CartItem.user_id == user.id).order_by(CartItem.created_at.asc())
    ).all()
    items = [_cart_item_to_out(i) for i in rows if i.product is not None]
    return jsonify([i.model_dump(mode="json") for i in items])


@cart_bp.post("")
@jwt_required
def add_cart_item():
    """
    POST /api/cart
    Body: { "product_id": int, "variant_id": int|null, "quantity": int }

    Adiciona um item à sacola. Se já existir uma linha para o mesmo
    produto/variante, SOMA a quantidade em vez de criar linha
    duplicada (replica o comportamento antigo do cart.js local, agora
    persistido no banco).
    """
    try:
        payload = CartItemIn(**(request.get_json(silent=True) or {}))
    except Exception as exc:
        return jsonify({"error": "invalid_payload", "details": str(exc)}), 400

    user = _current_user()

    product = db.session.get(Product, payload.product_id)
    if product is None or not product.is_active:
        return jsonify({"error": "product_not_found"}), 404

    if payload.variant_id is not None:
        variant = db.session.get(ProductVariant, payload.variant_id)
        if variant is None or variant.product_id != product.id:
            return jsonify({"error": "variant_not_found"}), 404

    existing = _find_cart_item(user.id, payload.product_id, payload.variant_id)
    if existing is not None:
        existing.quantity = min(99, existing.quantity + payload.quantity)
        db.session.commit()
        return jsonify(_cart_item_to_out(existing).model_dump(mode="json")), 200

    item = CartItem(
        user_id=user.id,
        product_id=payload.product_id,
        variant_id=payload.variant_id,
        quantity=payload.quantity,
    )
    db.session.add(item)
    db.session.commit()

    return jsonify(_cart_item_to_out(item).model_dump(mode="json")), 201


@cart_bp.put("/<int:item_id>")
@jwt_required
def update_cart_item(item_id):
    """
    PUT /api/cart/<item_id>
    Body: { "quantity": int }

    Atualiza a quantidade de uma linha da sacola. Usa o id da LINHA
    (cart_items.id), não o id do produto — evita ambiguidade quando o
    mesmo produto aparece com variantes diferentes.
    """
    user = _current_user()
    item = db.session.get(CartItem, item_id)
    if item is None or item.user_id != user.id:
        return jsonify({"error": "not_found"}), 404

    body = request.get_json(silent=True) or {}
    quantity = body.get("quantity")
    if not isinstance(quantity, int) or quantity < 1 or quantity > 99:
        return jsonify({"error": "invalid_payload", "details": "quantity (1–99) é obrigatório"}), 400

    item.quantity = quantity
    db.session.commit()

    return jsonify(_cart_item_to_out(item).model_dump(mode="json"))


@cart_bp.delete("/<int:item_id>")
@jwt_required
def remove_cart_item(item_id):
    """DELETE /api/cart/<item_id> — remove uma linha da sacola do usuário logado."""
    user = _current_user()
    item = db.session.get(CartItem, item_id)
    if item is None or item.user_id != user.id:
        return jsonify({"error": "not_found"}), 404

    db.session.delete(item)
    db.session.commit()
    return "", 204


@cart_bp.delete("")
@jwt_required
def clear_cart():
    """DELETE /api/cart — esvazia a sacola inteira do usuário logado (ex.: após finalizar a compra)."""
    user = _current_user()
    db.session.execute(CartItem.__table__.delete().where(CartItem.user_id == user.id))
    db.session.commit()
    return "", 204


@settings_bp.get("/payment")
def get_payment_settings():
    """
    GET /api/settings/payment

    Devolve as configurações públicas de pagamento (desconto do Pix e
    formas de pagamento aceitas), lidas de store_settings. Rota
    PÚBLICA (sem login) — a sacola e o checkout precisam ler isso sem
    o usuário estar logado.

    ►► Ainda não há rota de escrita: a tela admin de Configurações vai
    ganhar seu próprio POST/PUT quando for construída. Até lá, sem
    nenhuma linha cadastrada no banco, os campos vêm null/vazios —
    nunca um valor mockado no código.
    """
    pix_row = db.session.scalar(select(StoreSetting).where(StoreSetting.setting_key == "pix_discount"))
    methods_row = db.session.scalar(select(StoreSetting).where(StoreSetting.setting_key == "payment_methods"))

    return jsonify({
        "pix_discount": pix_row.value if pix_row else None,
        "payment_methods": methods_row.value if methods_row else [],
    })


@catalog_bp.get("")
def list_products():
    """
    GET /api/products

    Listagem com filtros, busca, ordenação e paginação — cobre tudo
    que catalogo.js hoje faz client-side com o array estático, e também
    alimenta a tela admin de Produtos.

    Query params aceitos: cat, q, price_max, sale_only, destaque, sort,
    page, page_size, include_inactive.
    Rota pública (sem @admin_required) para não quebrar o catálogo, mas
    include_inactive só é respeitado se o token enviado for de um admin
    válido — caso contrário o parâmetro é ignorado e a listagem volta a
    mostrar só produtos ativos, como no catálogo público.
    """
    # is_admin_request() nunca levanta 401 sozinha: sem token, com token
    # inválido/expirado, ou com role diferente de "admin", devolve False
    # e a rota segue pública — só quando True o include_inactive é aceito.
    is_admin = is_admin_request()

    try:
        params = ProductListQuery(
            line=request.args.get("line"),
            cat=request.args.get("cat"),
            need=request.args.get("need") or request.args.get("necessidade"),
            brand=request.args.get("brand") or request.args.get("marca"),
            q=request.args.get("q"),
            price_max=request.args.get("price_max"),
            sale_only=request.args.get("ofertas") == "1" or request.args.get("sale_only") == "true",
            featured_only=request.args.get("destaque") == "1" or request.args.get("featured") == "true",
            exclude_combos=request.args.get("exclude_combos") == "1",
            include_inactive=is_admin and request.args.get("include_inactive") == "1",
            sort=request.args.get("sort", "relevance"),
            page=request.args.get("page", 1),
            page_size=request.args.get("page_size", Config.DEFAULT_PAGE_SIZE),
        )
    except Exception as exc:
        return jsonify({"error": "invalid_query_params", "details": str(exc)}), 400

    base_stmt = select(Product)
    filtered_stmt = _apply_product_filters(base_stmt, params)

    total = db.session.scalar(
        select(func.count()).select_from(filtered_stmt.subquery())
    )

    paginated_stmt = filtered_stmt.offset((params.page - 1) * params.page_size).limit(params.page_size)
    products = db.session.scalars(paginated_stmt).all()

    return jsonify({
        "items": [_product_to_card(p).model_dump(mode="json") for p in products],
        "pagination": {
            "page": params.page,
            "page_size": params.page_size,
            "total_items": total,
            "total_pages": (total + params.page_size - 1) // params.page_size if total else 0,
        },
    })


@catalog_bp.get("/<string:slug>")
def get_product_detail(slug: str):
    """
    GET /api/products/<slug>

    Detalhe completo de um produto (página produto.html), incluindo
    galeria, benefícios e variantes. Rota pública.
    """
    product = db.session.scalar(
        select(Product).where(Product.slug == slug, Product.is_active.is_(True))
    )
    if product is None:
        return jsonify({"error": "product_not_found"}), 404

    return jsonify(_product_to_detail(product).model_dump(mode="json"))


@catalog_bp.post("")
@admin_required  # só admin pode criar produto — cliente autenticado não passa.
def create_product():
    """
    POST /api/products

    Criação de produto. Rota de ESCRITA protegida por JWT — exige um
    token válido obtido em /api/auth/login. Valida o payload, confere
    se a categoria existe e se o slug já não está em uso antes de
    gravar. Já aplica needs, benefits, galeria, variantes e itens de
    combo recebidos no mesmo payload (ver _sync_product_relations).
    """
    try:
        payload = ProductCreateIn(**(request.get_json(silent=True) or {}))
    except Exception as exc:
        return jsonify({"error": "invalid_payload", "details": str(exc)}), 400

    category = db.session.get(Category, payload.category_id)
    if category is None:
        return jsonify({"error": "category_not_found"}), 404

    exists = db.session.scalar(select(Product).where(Product.slug == payload.slug))
    if exists is not None:
        return jsonify({"error": "product_slug_already_exists"}), 409

    if payload.sku and db.session.scalar(select(Product.id).where(Product.sku == payload.sku)) is not None:
        return jsonify({"error": "product_sku_already_exists"}), 409

    product = Product(
        slug=payload.slug,
        name=payload.name,
        brand=payload.brand,
        category_id=payload.category_id,
        price=payload.price,
        old_price=payload.old_price,
        short_description=payload.short_description,
        full_description=payload.full_description,
        how_to_use=payload.how_to_use,
        content_size=payload.content_size,
        tags=payload.tags,
        main_image_url=payload.main_image_url,
        stock_quantity=payload.stock_quantity,
        is_active=payload.is_active,
        is_featured=payload.is_featured,
        sku=payload.sku,
        barcode=payload.barcode,
        weight_grams=payload.weight_grams,
        length_cm=payload.length_cm,
        width_cm=payload.width_cm,
        height_cm=payload.height_cm,
        handling_days=payload.handling_days,
    )

    try:
        _sync_product_relations(product, payload)
    except ValueError as exc:
        return jsonify({"error": "invalid_relations", "details": str(exc)}), 400

    db.session.add(product)
    db.session.commit()

    return jsonify(_product_to_detail(product).model_dump(mode="json")), 201


@catalog_bp.put("/<string:slug>")
@admin_required  # só admin pode editar produto.
def update_product(slug: str):
    """
    PUT /api/products/<slug>

    Edição completa de um produto existente — usado pelo modal de
    edição do painel admin. Aceita o mesmo payload de criação; troca
    o slug só se um novo slug (ainda livre) for enviado.
    """
    product = db.session.scalar(select(Product).where(Product.slug == slug))
    if product is None:
        return jsonify({"error": "product_not_found"}), 404

    try:
        payload = ProductCreateIn(**(request.get_json(silent=True) or {}))
    except Exception as exc:
        return jsonify({"error": "invalid_payload", "details": str(exc)}), 400

    category = db.session.get(Category, payload.category_id)
    if category is None:
        return jsonify({"error": "category_not_found"}), 404

    if payload.slug != product.slug:
        slug_taken = db.session.scalar(
            select(Product).where(Product.slug == payload.slug, Product.id != product.id)
        )
        if slug_taken is not None:
            return jsonify({"error": "product_slug_already_exists"}), 409
        product.slug = payload.slug

    if payload.sku and db.session.scalar(
        select(Product.id).where(Product.sku == payload.sku, Product.id != product.id)
    ) is not None:
        return jsonify({"error": "product_sku_already_exists"}), 409

    product.name = payload.name
    product.brand = payload.brand
    product.category_id = payload.category_id
    product.price = payload.price
    product.old_price = payload.old_price
    product.short_description = payload.short_description
    product.full_description = payload.full_description
    product.how_to_use = payload.how_to_use
    product.content_size = payload.content_size
    product.tags = payload.tags
    product.main_image_url = payload.main_image_url
    product.stock_quantity = payload.stock_quantity
    product.is_active = payload.is_active
    product.is_featured = payload.is_featured
    product.sku = payload.sku
    product.barcode = payload.barcode
    product.weight_grams = payload.weight_grams
    product.length_cm = payload.length_cm
    product.width_cm = payload.width_cm
    product.height_cm = payload.height_cm
    product.handling_days = payload.handling_days

    try:
        _sync_product_relations(product, payload)
    except ValueError as exc:
        return jsonify({"error": "invalid_relations", "details": str(exc)}), 400

    db.session.commit()

    return jsonify(_product_to_detail(product).model_dump(mode="json"))


@catalog_bp.delete("/<string:slug>")
@admin_required  # só admin pode excluir produto.
def delete_product(slug: str):
    """
    DELETE /api/products/<slug>

    Exclusão definitiva. Se o produto compuser algum combo (é item de
    outro produto), o banco bloqueia via ON DELETE RESTRICT em
    product_combo_items — devolvemos 409 nesse caso, em vez de deixar
    o erro de integridade do banco estourar como 500.
    """
    product = db.session.scalar(select(Product).where(Product.slug == slug))
    if product is None:
        return jsonify({"error": "product_not_found"}), 404

    is_combo_component = db.session.scalar(
        select(func.count()).select_from(product_combo_items).where(
            product_combo_items.c.item_product_id == product.id
        )
    )
    if is_combo_component:
        return jsonify({"error": "product_is_combo_component"}), 409

    db.session.delete(product)
    db.session.commit()

    return "", 204


@catalog_bp.patch("/<string:slug>/status")
@admin_required  # só admin pode ativar/desativar produto.
def toggle_product_status(slug: str):
    """
    PATCH /api/products/<slug>/status
    Body: { "is_active": true|false }

    Ativa/desativa o produto sem precisar reenviar o payload inteiro
    de edição — usado pelo toggle rápido na listagem.
    """
    product = db.session.scalar(select(Product).where(Product.slug == slug))
    if product is None:
        return jsonify({"error": "product_not_found"}), 404

    body = request.get_json(silent=True) or {}
    if "is_active" not in body or not isinstance(body["is_active"], bool):
        return jsonify({"error": "invalid_payload", "details": "is_active (bool) é obrigatório"}), 400

    product.is_active = body["is_active"]
    db.session.commit()

    return jsonify(_product_to_detail(product).model_dump(mode="json"))


@catalog_bp.get("/admin/summary")
@admin_required  # dado administrativo — não pode vazar para customer.
def product_summary():
    """
    GET /api/products/admin/summary

    Agregados para os cards de resumo no topo da tela de Produtos do
    painel. "Estoque baixo" usa o mesmo corte usado no dashboard (≤ 5
    unidades no estoque efetivo); ajuste LOW_STOCK_THRESHOLD se o
    critério do negócio for outro.
    """
    LOW_STOCK_THRESHOLD = 5

    total = db.session.scalar(select(func.count()).select_from(Product))
    active = db.session.scalar(
        select(func.count()).select_from(Product).where(Product.is_active.is_(True))
    )
    inactive = total - active

    # effective_stock soma variantes quando existem; como isso é uma @property
    # em Python (não uma coluna), o filtro de baixo estoque é feito em memória
    # sobre os produtos ativos — aceitável para o volume atual do catálogo.
    # ►► Se o catálogo crescer muito, vale materializar o estoque efetivo
    # numa coluna/trigger para filtrar isso direto no banco.
    active_products = db.session.scalars(
        select(Product).where(Product.is_active.is_(True))
    ).all()
    low_stock = sum(1 for p in active_products if 0 < p.effective_stock <= LOW_STOCK_THRESHOLD)
    out_of_stock = sum(1 for p in active_products if p.effective_stock == 0)

    summary = ProductSummaryOut(
        total_products=total or 0,
        active_products=active or 0,
        inactive_products=inactive or 0,
        low_stock_products=low_stock,
        out_of_stock_products=out_of_stock,
    )
    return jsonify(summary.model_dump(mode="json"))


@categories_bp.get("")
def list_categories():
    """
    GET /api/categories

    Lista as categorias com a contagem de produtos ativos em cada
    uma e a linha a que pertencem — mesma informação que o filtro
    lateral do catálogo mostra (ex.: "Óleos (3)", dentro de "Linha
    capilar"), hoje calculada no catalogo.js no frontend.
    """
    stmt = (
        select(Category, func.count(Product.id).label("product_count"))
        .join(ProductLine, Category.line_id == ProductLine.id)
        .outerjoin(Product, (Product.category_id == Category.id) & (Product.is_active.is_(True)))
        .group_by(Category.id)
        .order_by(Category.display_order.asc())
    )
    rows = db.session.execute(stmt).all()

    return jsonify([
        {
            "id": category.id,
            "name": category.name,
            "slug": category.slug,
            "line_slug": category.line.slug,
            "line_name": category.line.name,
            "product_count": product_count,
        }
        for category, product_count in rows
    ])


def _slugify(text: str, max_len: int) -> str:
    """'Máscaras & Cremes' → 'mascaras-cremes' (sem acento, minúsculo, só letras/números/hífen)."""
    ascii_text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^a-z0-9]+", "-", ascii_text.lower()).strip("-")[:max_len].strip("-")


@categories_bp.post("")
@admin_required  # só admin cria subcategoria.
def create_category():
    """
    POST /api/categories
    Body: { "name": "Condicionadores", "line_slug": "capilar" }

    Criação rápida de subcategoria dentro de uma linha existente (usada pelo
    formulário de produto). Se já existir uma com o mesmo nome na mesma linha,
    devolve a existente (200), então um clique duplo não duplica.
    """
    body = request.get_json(silent=True) or {}
    name = str(body.get("name") or "").strip()
    slug = _slugify(name, 80)
    if not slug or len(name) > 80:
        return jsonify({"error": "invalid_payload", "details": "name (1–80 caracteres) é obrigatório"}), 400

    line = db.session.scalar(select(ProductLine).where(ProductLine.slug == body.get("line_slug")))
    if line is None:
        return jsonify({"error": "line_not_found"}), 404

    # categories.name e categories.slug são únicos no banco inteiro
    category = db.session.scalar(
        select(Category).where((Category.slug == slug) | (func.lower(Category.name) == name.lower()))
    )
    if category is not None and category.line_id != line.id:
        return jsonify({"error": "category_name_taken"}), 409

    status = 200
    if category is None:
        next_order = (db.session.scalar(
            select(func.coalesce(func.max(Category.display_order), 0)).where(Category.line_id == line.id)
        ) or 0) + 1
        category = Category(line_id=line.id, name=name, slug=slug, display_order=next_order)
        db.session.add(category)
        db.session.commit()
        status = 201

    return jsonify({
        "id": category.id,
        "name": category.name,
        "slug": category.slug,
        "line_slug": line.slug,
        "line_name": line.name,
    }), status


lines_bp = Blueprint("lines", __name__)
needs_bp = Blueprint("needs", __name__)
uploads_bp = Blueprint("uploads", __name__)


def _allowed_upload(filename: str) -> bool:
    return (
        "." in filename
        and filename.rsplit(".", 1)[1].lower() in current_app.config["ALLOWED_UPLOAD_EXTENSIONS"]
    )


@uploads_bp.post("")
@admin_required  # só admin sobe imagem de produto no servidor — não qualquer autenticado.
def upload_product_image():
    """
    POST /api/uploads  (multipart/form-data, campo "file")

    Salva a imagem em disco na VPS, dentro de UPLOAD_FOLDER, com um
    nome gerado (uuid4 + extensão original) para nunca colidir ou
    permitir path traversal — o nome original do arquivo é só validado
    quanto à extensão, nunca usado como caminho.

    Devolve { "url": "/static/uploads/products/<nome>.jpg" }, pronto
    para popular main_image_url ou um item de gallery no payload do
    produto.
    """
    if "file" not in request.files:
        return jsonify({"error": "no_file_sent"}), 400

    file = request.files["file"]
    if file.filename == "":
        return jsonify({"error": "empty_filename"}), 400

    if not _allowed_upload(file.filename):
        allowed = ", ".join(sorted(current_app.config["ALLOWED_UPLOAD_EXTENSIONS"]))
        return jsonify({"error": "invalid_file_type", "details": f"extensões aceitas: {allowed}"}), 400

    original_name = secure_filename(file.filename)
    extension = original_name.rsplit(".", 1)[1].lower()
    stored_name = f"{uuid.uuid4().hex}.{extension}"

    upload_folder = current_app.config["UPLOAD_FOLDER"]
    os.makedirs(upload_folder, exist_ok=True)
    file.save(os.path.join(upload_folder, stored_name))

    public_url = f"{current_app.config['UPLOAD_URL_PREFIX']}/{stored_name}"
    return jsonify({"url": public_url}), 201


@uploads_bp.get("/products/<string:filename>")
def serve_product_upload(filename: str):
    """
    GET /api/uploads/products/<filename>

    Serve o arquivo salvo. Existe só para o Flask dev server/produção
    simples sem Nginx na frente; se um Nginx passar a servir a pasta
    /static diretamente, esta rota fica redundante (mas inofensiva).
    """
    return send_from_directory(current_app.config["UPLOAD_FOLDER"], secure_filename(filename))


@lines_bp.get("")
def list_lines():
    """
    GET /api/lines

    Lista as linhas de produto (Linha capilar, Linha corporal,
    Acessórios, Combos) com suas categorias filhas e a contagem de
    produtos ativos em cada categoria. Substitui, no backend, a
    constante LINES hoje hardcoded em produtos.js.
    """
    lines = db.session.scalars(
        select(ProductLine).order_by(ProductLine.display_order.asc())
    ).all()

    count_stmt = (
        select(Category.id, func.count(Product.id).label("product_count"))
        .outerjoin(Product, (Product.category_id == Category.id) & (Product.is_active.is_(True)))
        .group_by(Category.id)
    )
    counts_by_category = dict(db.session.execute(count_stmt).all())

    return jsonify([
        {
            **ProductLineOut.model_validate(line).model_dump(mode="json"),
            "categories": [
                {
                    "id": cat.id,
                    "name": cat.name,
                    "slug": cat.slug,
                    "product_count": counts_by_category.get(cat.id, 0),
                }
                for cat in line.categories
            ],
        }
        for line in lines
    ])


@lines_bp.post("")
@admin_required  # só admin cria categoria (linha).
def create_line():
    """
    POST /api/lines
    Body: { "name": "Maquiagem" }

    Criação rápida de categoria (linha) pelo formulário de produto.
    Se o nome já existir, devolve a existente (200).
    """
    body = request.get_json(silent=True) or {}
    name = str(body.get("name") or "").strip()
    slug = _slugify(name, 40)
    if not slug or len(name) > 80:
        return jsonify({"error": "invalid_payload", "details": "name (1–80 caracteres) é obrigatório"}), 400

    line = db.session.scalar(
        select(ProductLine).where((ProductLine.slug == slug) | (func.lower(ProductLine.name) == name.lower()))
    )
    status = 200
    if line is None:
        next_order = (db.session.scalar(select(func.coalesce(func.max(ProductLine.display_order), 0))) or 0) + 1
        line = ProductLine(slug=slug, name=name, display_order=next_order)
        db.session.add(line)
        db.session.commit()
        status = 201

    return jsonify(ProductLineOut.model_validate(line).model_dump(mode="json")), status


@needs_bp.get("")
def list_needs():
    """
    GET /api/needs

    Lista as necessidades (Cabelos ressecados, Controle de frizz...)
    que têm pelo menos um produto ativo associado — mesmo critério de
    needsInUse() hoje usado em catalogo.js. Substitui, no backend, a
    constante NEEDS hoje hardcoded em produtos.js.
    """
    stmt = (
        select(Need, func.count(product_needs.c.product_id).label("product_count"))
        .join(product_needs, Need.id == product_needs.c.need_id)
        .join(Product, (Product.id == product_needs.c.product_id) & (Product.is_active.is_(True)))
        .group_by(Need.id)
        .having(func.count(product_needs.c.product_id) > 0)
        .order_by(Need.display_order.asc())
    )
    rows = db.session.execute(stmt).all()

    return jsonify([
        {
            **NeedOut.model_validate(need).model_dump(mode="json"),
            "product_count": product_count,
        }
        for need, product_count in rows
    ])


@needs_bp.post("")
@admin_required  # só admin cria necessidade nova — pelo modal de cadastro de produto.
def create_need():
    """
    POST /api/needs
    Body: { "name": "Pontas duplas" }

    Criação rápida de necessidade pelo formulário de produto — mesmo
    padrão de create_line()/create_category(): se o nome (ou slug
    gerado) já existir, devolve a existente (200) em vez de duplicar.

    ►► "tone" não vem do formulário (o modal de produto não pede essa
    cor do cronograma capilar da home) — toda necessidade criada por
    aqui nasce com tone="n" (Nutrição). Se precisar de h/r, ajuste
    depois direto no banco ou crie uma tela de edição própria.
    """
    body = request.get_json(silent=True) or {}
    name = str(body.get("name") or "").strip()
    slug = _slugify(name, 40)
    if not slug or len(name) > 80:
        return jsonify({"error": "invalid_payload", "details": "name (1–80 caracteres) é obrigatório"}), 400

    need = db.session.scalar(
        select(Need).where((Need.slug == slug) | (func.lower(Need.name) == name.lower()))
    )
    status = 200
    if need is None:
        next_order = (db.session.scalar(select(func.coalesce(func.max(Need.display_order), 0))) or 0) + 1
        need = Need(slug=slug, name=name, tone="n", display_order=next_order)
        db.session.add(need)
        db.session.commit()
        status = 201

    return jsonify({**NeedOut.model_validate(need).model_dump(mode="json"), "product_count": 0}), status


# ══════════════════════════════════════════════════════════════
# PAINEL ADMIN — DASHBOARD
# Agrega, numa única chamada, tudo que a tela inicial do painel
# precisa: KPIs do mês, série de vendas para o gráfico, ranking de
# mais vendidos, visão de clientes e saúde do estoque. Tudo vem de
# consultas reais (orders / order_items / customers / products).
# ══════════════════════════════════════════════════════════════

admin_bp = Blueprint("admin", __name__)
weekly_picks_bp = Blueprint("weekly_picks", __name__)


@weekly_picks_bp.get("")
def list_weekly_picks():
    """
    GET /api/weekly-picks

    Devolve a seleção vigente de "Queridinhos da semana", já no shape
    de card e com o rank (posição) de cada um. Lista vazia (200, não
    404) quando ainda não há nenhuma seleção cadastrada — a home
    esconde a seção "Queridinhos" nesse caso, sem quebrar.
    """
    picks = _current_weekly_picks()
    items = [
        WeeklyPickOut(product=_product_to_card(p.product), rank=i + 1, week_start=p.week_start)
        for i, p in enumerate(picks)
        if p.product is not None
    ]
    return jsonify([i.model_dump(mode="json") for i in items])


@admin_bp.put("/weekly-picks")
@admin_required  # curadoria da home é decisão administrativa, não pública
def set_weekly_picks():
    """
    PUT /api/admin/weekly-picks

    Substitui a seleção vigente inteira. Sempre grava num `week_start`
    novo (hoje) por cima da seleção anterior — o GET público passa a
    enxergar só esta, automaticamente (ver _current_weekly_picks).
    As linhas antigas ficam no banco como histórico, não são apagadas.
    ►► INTEGRAÇÃO FUTURA: rota consumida pelo painel admin de Queridinhos.
    """
    try:
        payload = WeeklyPickSetIn(**(request.get_json(silent=True) or {}))
    except Exception as exc:
        return jsonify({"error": "invalid_payload", "details": str(exc)}), 400

    found = db.session.scalars(
        select(Product).where(Product.id.in_(payload.product_ids))
    ).all()
    found_ids = {p.id for p in found}
    missing = set(payload.product_ids) - found_ids
    if missing:
        return jsonify({"error": "products_not_found", "ids": sorted(missing)}), 404

    today = date.today()
    # Substitui de fato a seleção do dia: sem isto, salvar duas vezes no
    # mesmo dia apenas ACUMULA linhas (mesmo product_id duas vezes, ou o
    # "antigo" ficando junto do "novo"), e _current_weekly_picks() devolve
    # tudo isso junto — é o que fazia parecer que só dava pra ter 1 produto.
    db.session.execute(
        db.delete(WeeklyPick).where(WeeklyPick.week_start == today)
    )
    for order, product_id in enumerate(payload.product_ids):
        db.session.add(WeeklyPick(product_id=product_id, week_start=today, display_order=order))
    db.session.commit()

    picks = _current_weekly_picks()
    items = [
        WeeklyPickOut(product=_product_to_card(p.product), rank=i + 1, week_start=p.week_start)
        for i, p in enumerate(picks)
    ]
    return jsonify([i.model_dump(mode="json") for i in items]), 201


@admin_bp.delete("/weekly-picks/<int:product_id>")
@admin_required
def remove_weekly_pick(product_id):
    """
    DELETE /api/admin/weekly-picks/<product_id>

    Remove um produto da seleção vigente (mesmo week_start). Some da
    home imediatamente — não precisa esperar uma seleção nova.
    ►► INTEGRAÇÃO FUTURA: botão "remover" de cada card no painel admin.
    """
    latest = db.session.scalar(select(func.max(WeeklyPick.week_start)))
    if latest is None:
        return jsonify({"error": "not_found"}), 404

    pick = db.session.scalar(
        select(WeeklyPick).where(WeeklyPick.week_start == latest, WeeklyPick.product_id == product_id)
    )
    if pick is None:
        return jsonify({"error": "not_found"}), 404

    db.session.delete(pick)
    db.session.commit()
    return "", 204

# Corte de estoque baixo: mesmo critério do resumo de Produtos.
LOW_STOCK_THRESHOLD = 5
# Status que NÃO contam como receita (pedido cancelado não fatura).
REVENUE_STATUSES = ("pending", "paid", "shipped", "delivered")


def _f(value) -> float:
    """Converte Decimal/None em float arredondado — jsonify não serializa Decimal."""
    return round(float(value or 0), 2)


def _month_start(reference: date) -> datetime:
    """Primeiro instante do mês da data informada."""
    return datetime(reference.year, reference.month, 1)


def _pct_change(current, previous) -> Optional[int]:
    """Variação percentual arredondada de `previous` para `current` (None se não há base)."""
    if not previous:
        return None
    return round((float(current) / float(previous) - 1) * 100)


def _revenue_between(start: datetime, end: datetime) -> float:
    """Soma o total dos pedidos faturáveis criados no intervalo [start, end)."""
    total = db.session.scalar(
        select(func.coalesce(func.sum(Order.total), 0))
        .where(Order.status.in_(REVENUE_STATUSES))
        .where(Order.created_at >= start, Order.created_at < end)
    )
    return _f(total)


def _orders_count_between(start: datetime, end: datetime) -> int:
    return db.session.scalar(
        select(func.count()).select_from(Order)
        .where(Order.status.in_(REVENUE_STATUSES))
        .where(Order.created_at >= start, Order.created_at < end)
    ) or 0


def _build_kpis(today: date, month_start: datetime) -> dict:
    """Cards do topo: faturamento do mês, vendas de hoje, ticket médio e pendentes."""
    now = datetime.now()
    next_month = _month_start((month_start + timedelta(days=32)).date())
    prev_month_start = _month_start((month_start - timedelta(days=1)).date())

    month_revenue = _revenue_between(month_start, next_month)
    prev_revenue = _revenue_between(prev_month_start, month_start)
    month_orders = _orders_count_between(month_start, next_month)

    day_start = datetime(today.year, today.month, today.day)
    yesterday_start = day_start - timedelta(days=1)
    sales_today = _revenue_between(day_start, day_start + timedelta(days=1))
    orders_today = _orders_count_between(day_start, day_start + timedelta(days=1))
    sales_yesterday = _revenue_between(yesterday_start, day_start)

    # Pedidos pendentes e há quantos dias está o mais antigo (urgência).
    pending = db.session.scalar(
        select(func.count()).select_from(Order).where(Order.status == "pending")
    ) or 0
    oldest_pending = db.session.scalar(
        select(func.min(Order.created_at)).where(Order.status == "pending")
    )
    oldest_days = (now - oldest_pending).days if oldest_pending else 0

    avg_ticket = _f(month_revenue / month_orders) if month_orders else 0.0

    return {
        "month_revenue": {"value": month_revenue, "delta_pct": _pct_change(month_revenue, prev_revenue)},
        "sales_today": {"value": sales_today, "orders": orders_today,
                        "delta_pct": _pct_change(sales_today, sales_yesterday)},
        "avg_ticket": {"value": avg_ticket, "orders": month_orders},
        "pending_orders": {"value": pending, "oldest_days": oldest_days},
    }


def _build_sales_series(today: date):
    """Série diária (últimos 30 dias) e mensal (últimos 12 meses) para o gráfico."""
    start = today - timedelta(days=29)
    day_start = datetime(start.year, start.month, start.day)
    rows = db.session.execute(
        select(
            func.date(Order.created_at).label("d"),
            func.coalesce(func.sum(Order.total), 0).label("total"),
            func.count(Order.id).label("count"),
        )
        .where(Order.status.in_(REVENUE_STATUSES))
        .where(Order.created_at >= day_start)
        .group_by(func.date(Order.created_at))
    ).all()
    by_day = {str(r.d): (_f(r.total), int(r.count)) for r in rows}

    daily = []
    for i in range(30):
        d = (start + timedelta(days=i)).isoformat()
        total, count = by_day.get(d, (0.0, 0))
        daily.append({"date": d, "total": total, "count": count})

    # Mensal: 12 meses até o atual.
    monthly = []
    ref = date(today.year, today.month, 1)
    months = []
    for _ in range(12):
        months.append(ref)
        ref = _month_start((ref - timedelta(days=1)).date()).date()
    MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]
    for m in reversed(months):
        m_start = datetime(m.year, m.month, 1)
        m_end = _month_start((m_start + timedelta(days=32)).date())
        monthly.append({
            "date": m.isoformat(),
            "label": MES[m.month - 1],
            "total": _revenue_between(m_start, m_end),
            "count": _orders_count_between(m_start, m_end),
        })
    return daily, monthly


def _build_top_products(month_start: datetime, next_month: datetime, limit: int = 6):
    """Mais vendidos no mês: soma de unidades em order_items dos pedidos faturáveis."""
    rows = db.session.execute(
        select(
            Product.name,
            Product.brand,
            Product.main_image_url,
            func.sum(OrderItem.quantity).label("sold"),
            func.sum(OrderItem.unit_price * OrderItem.quantity).label("revenue"),
        )
        .join(Order, OrderItem.order_id == Order.id)
        .join(Product, OrderItem.product_id == Product.id)
        .where(Order.status.in_(REVENUE_STATUSES))
        .where(Order.created_at >= month_start, Order.created_at < next_month)
        .group_by(Product.id)
        .order_by(func.sum(OrderItem.quantity).desc())
        .limit(limit)
    ).all()
    return [
        {"name": r.name, "brand": r.brand, "image_url": r.main_image_url,
         "sold": int(r.sold or 0), "revenue": _f(r.revenue)}
        for r in rows
    ]


def _build_customers(month_start: datetime, next_month: datetime):
    """Visão de clientes: total, novos no mês, taxa de recorrência e top por gasto."""
    total = db.session.scalar(select(func.count()).select_from(Customer)) or 0
    new_month = db.session.scalar(
        select(func.count()).select_from(Customer)
        .where(Customer.created_at >= month_start, Customer.created_at < next_month)
    ) or 0

    # Clientes com mais de um pedido faturável = recorrentes.
    order_counts = db.session.execute(
        select(Order.customer_id, func.count(Order.id).label("n"))
        .where(Order.status.in_(REVENUE_STATUSES))
        .group_by(Order.customer_id)
    ).all()
    with_orders = len(order_counts)
    returning = sum(1 for _, n in order_counts if n > 1)
    returning_pct = round(returning / with_orders * 100) if with_orders else 0

    top_rows = db.session.execute(
        select(
            Customer.name,
            func.count(Order.id).label("orders"),
            func.coalesce(func.sum(Order.total), 0).label("spent"),
        )
        .join(Order, Order.customer_id == Customer.id)
        .where(Order.status.in_(REVENUE_STATUSES))
        .group_by(Customer.id)
        .order_by(func.sum(Order.total).desc())
        .limit(5)
    ).all()
    top = [
        {"name": r.name, "orders": int(r.orders), "spent": _f(r.spent)}
        for r in top_rows
    ]
    return {
        "total": total, "new_this_month": new_month,
        "returning_pct": returning_pct, "top": top,
    }


def _build_stock():
    """Saúde do estoque: contagem saudável/baixo/esgotado + fila de reposição."""
    active = db.session.scalars(
        select(Product).where(Product.is_active.is_(True))
    ).all()

    healthy = low = out = 0
    units = 0
    fila = []
    for p in active:
        stock = p.effective_stock
        units += stock
        if stock == 0:
            out += 1
        elif stock <= LOW_STOCK_THRESHOLD:
            low += 1
        else:
            healthy += 1
        if stock <= LOW_STOCK_THRESHOLD:
            fila.append({
                "name": p.name,
                "variant": p.content_size or "",
                "stock": stock,
                "threshold": LOW_STOCK_THRESHOLD,
            })

    # Esgotados primeiro, depois menor estoque — ordem de urgência.
    fila.sort(key=lambda it: it["stock"])
    return {
        "total_products": len(active),
        "units": units,
        "healthy": healthy,
        "low": low,
        "out": out,
        "reposicao": fila[:8],
    }


def _build_recent_orders(limit: int = 6):
    rows = db.session.execute(
        select(Order, Customer.name)
        .join(Customer, Order.customer_id == Customer.id)
        .order_by(Order.created_at.desc())
        .limit(limit)
    ).all()
    return [
        {
            "code": order.code,
            "customer": customer_name,
            "total": _f(order.total),
            "status": order.status,
            "created_at": order.created_at.isoformat() if order.created_at else None,
        }
        for order, customer_name in rows
    ]


@admin_bp.get("/dashboard")
@admin_required  # dado administrativo — nunca customer.
def admin_dashboard():
    """
    GET /api/admin/dashboard

    Devolve, de uma vez, o estado completo do painel inicial. Se ainda
    não houver pedidos/clientes cadastrados, cada bloco volta zerado ou
    vazio (a tela trata estados vazios) — nunca quebra por falta de dado.
    """
    today = date.today()
    month_start = _month_start(today)
    next_month = _month_start((month_start + timedelta(days=32)).date())

    daily, monthly = _build_sales_series(today)

    payload = {
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "period_label": today.strftime("%m/%Y"),
        "kpis": _build_kpis(today, month_start),
        "sales_daily": daily,
        "sales_monthly": monthly,
        "top_products": _build_top_products(month_start, next_month),
        "customers": _build_customers(month_start, next_month),
        "stock": _build_stock(),
        "recent_orders": _build_recent_orders(),
    }
    return jsonify(payload)


# ══════════════════════════════════════════════════════════════
# APPLICATION FACTORY
# ══════════════════════════════════════════════════════════════

def create_app(config_object: type = Config) -> Flask:
    """Cria e configura a instância do Flask (padrão application factory)."""
    app = Flask(__name__)
    app.config.from_object(config_object)

    db.init_app(app)
    migrate.init_app(app, db)
    jwt_manager.init_app(app)

    app.register_blueprint(auth_bp, url_prefix="/api/auth")
    app.register_blueprint(account_bp, url_prefix="/api/account")
    app.register_blueprint(catalog_bp, url_prefix="/api/products")
    app.register_blueprint(categories_bp, url_prefix="/api/categories")
    app.register_blueprint(lines_bp, url_prefix="/api/lines")
    app.register_blueprint(needs_bp, url_prefix="/api/needs")
    app.register_blueprint(uploads_bp, url_prefix="/api/uploads")
    app.register_blueprint(admin_bp, url_prefix="/api/admin")
    app.register_blueprint(weekly_picks_bp, url_prefix="/api/weekly-picks")
    app.register_blueprint(cart_bp, url_prefix="/api/cart")
    app.register_blueprint(settings_bp, url_prefix="/api/settings")

    @app.get("/api/health")
    def health_check():
        """Healthcheck simples, útil para monitoramento/deploy."""
        return {"status": "ok", "service": "amo-cosmeticos-api"}, 200

    @app.errorhandler(404)
    def handle_404(_err):
        return jsonify({"error": "not_found"}), 404

    @app.errorhandler(413)
    def handle_413(_err):
        max_mb = config_object.MAX_CONTENT_LENGTH // (1024 * 1024)
        return jsonify({"error": "file_too_large", "details": f"limite de {max_mb} MB por arquivo"}), 413

    @app.errorhandler(500)
    def handle_500(_err):
        return jsonify({"error": "internal_server_error"}), 500

    return app


app = create_app()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)