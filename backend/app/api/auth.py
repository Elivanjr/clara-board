from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth.dependencies import get_current_user, get_db
from app.auth.jwt import create_access_token
from app.auth.passwords import hash_password, verify_password
from app.models.user import User

router = APIRouter(prefix="/auth", tags=["auth"])


class Credentials(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    senha: str = Field(min_length=8, max_length=128)


class Registration(Credentials):
    nome: str = Field(min_length=1, max_length=120)


class PublicUser(BaseModel):
    model_config = {"from_attributes": True}

    id: int
    nome: str
    email: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


def normalize_email(email: str) -> str:
    # Padroniza o e-mail antes de consultar ou salvar o usuário.
    return email.strip().casefold()


@router.post("/register", response_model=PublicUser, status_code=status.HTTP_201_CREATED)
def register(data: Registration, db: Annotated[Session, Depends(get_db)]):
    # Cria uma conta nova depois de validar e-mail e senha.
    user = User(nome=data.nome.strip(), email=normalize_email(data.email), senha_hash=hash_password(data.senha))
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="email already registered")
    db.refresh(user)
    return user


@router.post("/login", response_model=TokenResponse)
def login(data: Credentials, db: Annotated[Session, Depends(get_db)]):
    # Confere as credenciais e devolve um token de acesso.
    user = db.scalar(select(User).where(User.email == normalize_email(data.email)))
    if user is None or not verify_password(data.senha, user.senha_hash):
        raise HTTPException(status_code=401, detail="invalid email or password", headers={"WWW-Authenticate": "Bearer"})
    return TokenResponse(access_token=create_access_token(user.id))


@router.get("/me", response_model=PublicUser)
def me(user: Annotated[User, Depends(get_current_user)]):
    # Retorna os dados públicos do usuário autenticado.
    return user
