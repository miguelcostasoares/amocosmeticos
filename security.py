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
from flask import request, jsonify


def jwt_required(view_func):
    """
    Decorator placeholder para proteger rotas com JWT no futuro.

    Hoje ele NÃO bloqueia nada — apenas repassa a chamada para a view,
    para que as rotas já possam ser decoradas desde já (ex.: rotas de
    criação/edição de produto, quando existirem) sem quebrar nada
    enquanto a autenticação não é implementada.

    Quando o OAuth2/JWT for implementado, este decorator deve:
      1. Ler o header 'Authorization: Bearer <token>' de `request`.
      2. Validar o token (assinatura, expiração) usando a lib escolhida
         (ex.: Flask-JWT-Extended ou Authlib).
      3. Se inválido/ausente, retornar 401 antes de chamar a view.
      4. Se válido, disponibilizar os dados do usuário (ex.: via
         flask.g.current_user) para a view usar.
    """

    @wraps(view_func)
    def wrapper(*args, **kwargs):
        # ►► TODO (futuro): validar token JWT aqui antes de prosseguir.
        return view_func(*args, **kwargs)

    return wrapper


def hash_password(plain_password: str) -> str:
    """
    Placeholder para hashing de senha (quando houver cadastro de usuário).

    Quando implementado, deve usar um algoritmo de hash forte e lento
    por design (ex.: bcrypt ou argon2), nunca SHA-256/MD5 puro.
    Sugestão de lib: `werkzeug.security.generate_password_hash`
    (já vem com o Flask) ou `passlib`.
    """
    raise NotImplementedError("Hashing de senha ainda não implementado.")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """
    Placeholder para verificação de senha contra o hash salvo.
    Par de `hash_password`. Ver docstring acima para a lib sugerida.
    """
    raise NotImplementedError("Verificação de senha ainda não implementada.")