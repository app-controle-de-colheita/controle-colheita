from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from auth import usuario_atual
from db import get_db
from models import Gasto, Usuario
from schemas import GastoCriar, GastoOut

router = APIRouter(prefix="/gastos", tags=["gastos"])


def _buscar_gasto(gasto_id: int, db: Session, usuario: Usuario) -> Gasto:
    gasto = db.get(Gasto, gasto_id)
    if gasto is None or gasto.usuario_id != usuario.id:
        raise HTTPException(status_code=404, detail="Gasto não encontrado")
    return gasto


def _campos(dados: GastoCriar) -> dict:
    campos = dados.model_dump()
    campos["valor"] = round(campos["valor"], 2)
    if campos["valor"] <= 0:
        raise HTTPException(status_code=422, detail="Valor precisa ser maior que zero")
    return campos


@router.post("", response_model=GastoOut, status_code=status.HTTP_201_CREATED)
def criar(
    dados: GastoCriar,
    db: Annotated[Session, Depends(get_db)],
    usuario: Annotated[Usuario, Depends(usuario_atual)],
):
    gasto = Gasto(usuario_id=usuario.id, **_campos(dados))
    db.add(gasto)
    db.commit()
    db.refresh(gasto)
    return gasto


@router.get("", response_model=list[GastoOut])
def listar(
    db: Annotated[Session, Depends(get_db)],
    usuario: Annotated[Usuario, Depends(usuario_atual)],
    ano: Annotated[int | None, Query(ge=2000, le=2100)] = None,
):
    stmt = select(Gasto).where(Gasto.usuario_id == usuario.id)
    if ano is not None:
        stmt = stmt.where(Gasto.data >= date(ano, 1, 1), Gasto.data <= date(ano, 12, 31))
    return db.scalars(stmt.order_by(Gasto.data.desc(), Gasto.id.desc())).all()


@router.put("/{gasto_id}", response_model=GastoOut)
def substituir(
    gasto_id: int,
    dados: GastoCriar,
    db: Annotated[Session, Depends(get_db)],
    usuario: Annotated[Usuario, Depends(usuario_atual)],
):
    gasto = _buscar_gasto(gasto_id, db, usuario)
    for campo, valor in _campos(dados).items():
        setattr(gasto, campo, valor)
    db.commit()
    db.refresh(gasto)
    return gasto


@router.delete("/{gasto_id}", status_code=status.HTTP_204_NO_CONTENT)
def remover(
    gasto_id: int,
    db: Annotated[Session, Depends(get_db)],
    usuario: Annotated[Usuario, Depends(usuario_atual)],
):
    db.delete(_buscar_gasto(gasto_id, db, usuario))
    db.commit()
