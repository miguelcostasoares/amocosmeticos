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

import bcrypt
from flask_jwt_extended import JWTManager, jwt_required as _jwt_required, get_jwt_identity, get_jwt


jwt_manager = JWTManager()


def jwt_required(view_func):
    """
    Decorator real de proteção JWT, usando Flask-JWT-Extended.

    Lê o header 'Authorization: Bearer <token>', valida assinatura e
    expiração, e retorna 401 automaticamente se ausente/inválido
    (comportamento padrão do @jwt_required() da extensão). Os dados
    do usuário autenticado ficam disponíveis via get_jwt_identity()
    e get_jwt() dentro da view.
    """
    return _jwt_required()(view_func)


def current_user_identity():
    """Atalho para pegar o id do usuário autenticado dentro de uma view protegida."""
    return get_jwt_identity()


def current_user_claims():
    """Atalho para pegar os claims extras do token (ex.: role) dentro de uma view protegida."""
    return get_jwt()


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