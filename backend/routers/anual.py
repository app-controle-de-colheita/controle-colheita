"""Fechamento do ano: vendas de todas as lavouras menos embalagem e gastos gerais.

O ano é o do calendário, pela data da colheita e do gasto (não o ano-safra da lavoura).
"""
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from auth import usuario_atual
from db import get_db
from models import Colheita, Gasto, Lavoura, Usuario

router = APIRouter(prefix="/controle-anual", tags=["controle-anual"])


class MesAnual(BaseModel):
    mes: int
    receita_bruta: float
    embalagem: float
    gastos: float
    resultado: float


class CategoriaAnual(BaseModel):
    categoria: str
    total: float


class LavouraAnual(BaseModel):
    id: int
    nome: str
    total_colheitas: int
    receita_bruta: float
    embalagem: float
    receita_liquida: float


class ControleAnual(BaseModel):
    ano: int
    anos: list[int]
    receita_bruta: float
    embalagem: float
    gastos: float
    custo_total: float
    resultado: float
    meses: list[MesAnual]
    por_categoria: list[CategoriaAnual]
    por_lavoura: list[LavouraAnual]


@router.get("", response_model=ControleAnual)
def controle_anual(
    db: Annotated[Session, Depends(get_db)],
    usuario: Annotated[Usuario, Depends(usuario_atual)],
    ano: Annotated[int | None, Query(ge=2000, le=2100)] = None,
):
    ano = ano or date.today().year
    lavouras = db.scalars(
        select(Lavoura).where(Lavoura.usuario_id == usuario.id).order_by(Lavoura.nome)
    ).all()
    colheitas = db.scalars(
        select(Colheita).join(Lavoura).where(Lavoura.usuario_id == usuario.id)
    ).all()
    gastos = db.scalars(select(Gasto).where(Gasto.usuario_id == usuario.id)).all()

    anos = {date.today().year, ano}
    anos.update(c.data.year for c in colheitas)
    anos.update(g.data.year for g in gastos)

    bruta_mes = [0.0] * 13
    emb_mes = [0.0] * 13
    gasto_mes = [0.0] * 13
    bruta_lav: dict[int, float] = {}
    emb_lav: dict[int, float] = {}
    qtd_lav: dict[int, int] = {}
    por_categoria: dict[str, float] = {}

    for c in colheitas:
        if c.data.year != ano:
            continue
        bruta = (
            c.qtd_caixas * c.preco_caixa
            + c.qtd_premium * c.preco_premium
            + c.doce_kg * c.preco_doce_kg
        )
        emb = (
            c.qtd_caixas * c.custo_embalagem_caixa
            + c.qtd_premium * c.custo_embalagem_premium
        )
        bruta_mes[c.data.month] += bruta
        emb_mes[c.data.month] += emb
        bruta_lav[c.lavoura_id] = bruta_lav.get(c.lavoura_id, 0) + bruta
        emb_lav[c.lavoura_id] = emb_lav.get(c.lavoura_id, 0) + emb
        qtd_lav[c.lavoura_id] = qtd_lav.get(c.lavoura_id, 0) + 1

    for g in gastos:
        if g.data.year != ano:
            continue
        gasto_mes[g.data.month] += g.valor
        por_categoria[g.categoria] = por_categoria.get(g.categoria, 0) + g.valor

    bruta_total, emb_total, gasto_total = sum(bruta_mes), sum(emb_mes), sum(gasto_mes)

    return ControleAnual(
        ano=ano,
        anos=sorted(anos, reverse=True),
        receita_bruta=round(bruta_total, 2),
        embalagem=round(emb_total, 2),
        gastos=round(gasto_total, 2),
        custo_total=round(emb_total + gasto_total, 2),
        resultado=round(bruta_total - emb_total - gasto_total, 2),
        meses=[
            MesAnual(
                mes=m,
                receita_bruta=round(bruta_mes[m], 2),
                embalagem=round(emb_mes[m], 2),
                gastos=round(gasto_mes[m], 2),
                resultado=round(bruta_mes[m] - emb_mes[m] - gasto_mes[m], 2),
            )
            for m in range(1, 13)
        ],
        por_categoria=[
            CategoriaAnual(categoria=k, total=round(v, 2))
            for k, v in sorted(por_categoria.items(), key=lambda kv: -kv[1])
        ],
        por_lavoura=[
            LavouraAnual(
                id=lav.id,
                nome=lav.nome,
                total_colheitas=qtd_lav[lav.id],
                receita_bruta=round(bruta_lav[lav.id], 2),
                embalagem=round(emb_lav[lav.id], 2),
                receita_liquida=round(bruta_lav[lav.id] - emb_lav[lav.id], 2),
            )
            for lav in lavouras
            if lav.id in qtd_lav
        ],
    )
