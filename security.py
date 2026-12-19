"""
security.py

Módulo isolado para tudo relacionado a autenticação e criptografia.
Fica separado do app.py porque:
  1) Segredos e lógica sensível ficam concentrados num só lugar, mais
     fácil de auditar.
  2) Quando OAuth2/JWT for implementado de verdade, este arquivo cresce
     sozinho sem inchar as rotas do catálogo.

NADA aqui está implementado ainda — são apenas os pontos de extensão
que o restante da API já referencia, para que ligar a autenticação
no futuro seja "preencher a função", não "redesenhar a API".
"""

from functools import wraps

import bcrypt
from flask import jsonify
from flask_jwt_extended import (
    JWTManager,
    jwt_required as _jwt_required,
    get_jwt_identity,
    get_jwt,
    verify_jwt_in_request,
)


jwt_manager = JWTManager()


def jwt_required(view_func):
    """
    Decorator real de proteção JWT, usando Flask-JWT-Extended.

    Lê o header 'Authorization: Bearer <token>', valida assinatura e
    expiração, e retorna 401 automaticamente se ausente/inválido
    (comportamento padrão do @jwt_required() da extensão). Os dados
    do usuário autenticado ficam disponíveis via get_jwt_identity()
    e get_jwt() dentro da view.

    Só confirma QUEM é o usuário (autenticação). Não confirma O QUE
    ele pode fazer — para isso, ver admin_required abaixo.
    """
    return _jwt_required()(view_func)


def admin_required(view_func):
    """
    Decorator de AUTORIZAÇÃO: exige um token válido (como jwt_required)
    e, além disso, exige que a claim "role" do token seja "admin".

    Por que isso é necessário além de @jwt_required: um token válido
    só prova que a pessoa fez login com sucesso — não diz se ela é a
    Sara (admin) ou uma cliente comum (customer). Toda rota que mexe
    em catálogo (criar/editar/excluir produto, upload de imagem,
    resumo administrativo) precisa deste decorator, nunca só do
    jwt_required sozinho, senão qualquer cliente autenticado consegue
    chamar rotas de admin.

    Uso: aplicar @admin_required no lugar de @jwt_required (não os
    dois empilhados — admin_required já inclui a checagem de token).
    """
    @wraps(view_func)
    def wrapper(*args, **kwargs):
        return _jwt_required()(_check_admin_then_call(view_func))(*args, **kwargs)
    return wrapper


def _check_admin_then_call(view_func):
    """
    Função auxiliar de admin_required: roda DEPOIS que o
    @jwt_required() interno já validou o token (então get_jwt() aqui
    dentro é seguro de chamar). Se a role não for "admin", devolve 403
    (Forbidden) — token válido, mas sem permissão — em vez de deixar a
    view rodar.
    """
    @wraps(view_func)
    def inner(*args, **kwargs):
        claims = get_jwt()
        if claims.get("role") != "admin":
            return jsonify({"error": "admin_required"}), 403
        return view_func(*args, **kwargs)
    return inner


def current_user_identity():
    """Atalho para pegar o id do usuário autenticado dentro de uma view protegida."""
    return get_jwt_identity()


def current_user_claims():
    """Atalho para pegar os claims extras do token (ex.: role) dentro de uma view protegida."""
    return get_jwt()


def is_admin_request() -> bool:
    """
    Checagem de admin "opcional", para rotas PÚBLICAS que também
    precisam se comportar diferente quando quem chama é a Sara (admin)
    — por exemplo, GET /api/products, que o catálogo público e a tela
    admin de Produtos compartilham.

    Diferente de admin_required, NUNCA retorna 401/403 sozinha: se não
    houver token, ou o token for inválido/expirado, ou a role não for
    "admin", simplesmente devolve False e a rota segue como pública.
    """
    try:
        verify_jwt_in_request(optional=True)
    except Exception:
        return False
    claims = get_jwt()
    return bool(claims) and claims.get("role") == "admin"


def hash_password(plain_password: str) -> str:
    """
    Gera o hash bcrypt da senha em texto puro, pronto para ser salvo
    em users.password_hash. Nunca salvar plain_password diretamente.
    """
    salt = bcrypt.gensalt()
    hashed = bcrypt.hashpw(plain_password.encode("utf-8"), salt)
    return hashed.decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """
    Compara a senha em texto puro informada no login com o hash salvo
    em users.password_hash. Retorna True se baterem.
    """
    return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))