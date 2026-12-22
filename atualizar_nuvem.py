# -*- coding: utf-8 -*-
"""
Atualizador em nuvem (GitHub Actions) para o App Minha Carteira.
Roda gratuitamente nos servidores do GitHub (mesmo com o notebook desligado):
  1. Descriptografa dados.enc.json com o secret CARTEIRA_PIN
  2. Busca cotações atuais, variações (hoje/30d/12m) e Ibovespa no Yahoo Finance
  3. Recalcula totais, DY, resultado, ganho do dia e patrimônio total
  4. Re-criptografa dados.enc.json (AES-256-GCM) e salva
"""

import base64
import hashlib
import json
import os
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import yfinance as yf
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

ARQ = Path("dados.enc.json")


def descriptografar(env: dict, pin: str) -> dict:
    salt = base64.b64decode(env["salt"])
    iv = base64.b64decode(env["iv"])
    ct = base64.b64decode(env["ct"])
    key = hashlib.pbkdf2_hmac("sha256", pin.encode("utf-8"), salt, 100_000, dklen=32)
    plain = AESGCM(key).decrypt(iv, ct, None)
    return json.loads(plain.decode("utf-8"))


def criptografar(dados: dict, pin: str) -> bytes:
    raw = json.dumps(dados, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    salt = os.urandom(16)
    iv = os.urandom(12)
    key = hashlib.pbkdf2_hmac("sha256", pin.encode("utf-8"), salt, 100_000, dklen=32)
    ct = AESGCM(key).encrypt(iv, raw, None)
    env = {
        "v": 1,
        "salt": base64.b64encode(salt).decode("ascii"),
        "iv": base64.b64encode(iv).decode("ascii"),
        "ct": base64.b64encode(ct).decode("ascii"),
    }
    return json.dumps(env, separators=(",", ":")).encode("utf-8")


def main():
    pin = os.environ.get("CARTEIRA_PIN", "").strip()
    if not pin:
        raise RuntimeError("Secret CARTEIRA_PIN não configurado.")
    if not ARQ.exists():
        raise FileNotFoundError("dados.enc.json não encontrado.")

    env = json.loads(ARQ.read_text(encoding="utf-8"))
    dados = descriptografar(env, pin)

    ativos = dados.get("ativos", [])
    tickers_unicos = sorted({a["t"] for a in ativos if a.get("t")})
    cotacoes = {}

    for t in tickers_unicos:
        try:
            hist = yf.Ticker(f"{t}.SA").history(period="1y", auto_adjust=False)
            close = hist["Close"].dropna()
            if len(close) == 0:
                continue
            preco = float(close.iloc[-1])
            fech_ant = float(close.iloc[-2]) if len(close) > 1 else None
            var_dia = (preco / fech_ant - 1) if fech_ant else None
            var_1m = (preco / float(close.iloc[-22]) - 1) if len(close) > 22 else None
            var_12m = (preco / float(close.iloc[0]) - 1) if len(close) > 200 else None
            cotacoes[t] = {
                "preco": round(preco, 2),
                "fech_ant": fech_ant,
                "var_dia": round(var_dia, 5) if var_dia is not None else None,
                "var_1m": round(var_1m, 5) if var_1m is not None else None,
                "var_12m": round(var_12m, 5) if var_12m is not None else None,
            }
        except Exception as e:
            print(f"Aviso {t}: {e}")

    rv_total = 0.0
    custo_total = 0.0
    ganho_dia_total = 0.0
    renda_mes_total = 0.0

    for a in ativos:
        t = a.get("t")
        c = cotacoes.get(t)
        if c:
            a["preco"] = c["preco"]
            if c["var_dia"] is not None:
                a["var_dia"] = c["var_dia"]
            if c["var_1m"] is not None:
                a["var_1m"] = c["var_1m"]
            if c["var_12m"] is not None:
                a["var_12m"] = c["var_12m"]

        qtd = float(a.get("qtd") or 0)
        pm = float(a.get("pm") or 0)
        preco = float(a.get("preco") or 0)
        rend_cota = float(a.get("rend_cota") or 0)

        if preco > 0 and rend_cota >= 0:
            a["dy"] = round((rend_cota * 12) / preco, 5)

        if qtd > 0:
            total = round(qtd * preco, 2)
            a["total"] = total
            a["renda_mes"] = round(qtd * rend_cota, 2)
            rv_total += total
            custo_total += qtd * pm
            renda_mes_total += a["renda_mes"]
            if c and c.get("fech_ant"):
                ganho_dia_total += qtd * (preco - c["fech_ant"])

    # Ibovespa
    ibov_nivel = dados.get("resumo", {}).get("ibov")
    try:
        h_ibov = yf.Ticker("^BVSP").history(period="5d")["Close"].dropna()
        if len(h_ibov):
            ibov_nivel = round(float(h_ibov.iloc[-1]), 2)
    except Exception:
        pass

    rf_atual = float(dados.get("resumo", {}).get("rf") or 0)
    patrimonio_total = round(rv_total + rf_atual, 2)
    resultado = round(rv_total - custo_total, 2)

    dados["resumo"] = {
        "rv": round(rv_total, 2),
        "custo": round(custo_total, 2),
        "resultado": resultado,
        "resultado_pct": round((rv_total / custo_total - 1), 4) if custo_total else 0,
        "ganho_dia": round(ganho_dia_total, 2),
        "renda_mes": round(renda_mes_total, 2),
        "dy": round((renda_mes_total * 12 / rv_total), 4) if rv_total else 0,
        "rf": round(rf_atual, 2),
        "patrimonio_total": patrimonio_total,
        "ibov": ibov_nivel,
    }

    agora_sp = datetime.now(ZoneInfo("America/Sao_Paulo"))
    dados["gerado_em"] = agora_sp.strftime("%Y-%m-%dT%H:%M")

    # Atualiza ponto de hoje na série histórica
    hoje_iso = agora_sp.strftime("%Y-%m-%d")
    serie = dados.get("serie") or []
    ponto = {"d": hoje_iso, "rf": round(rf_atual, 0), "total": round(patrimonio_total, 0)}
    if serie and serie[-1].get("d") == hoje_iso:
        serie[-1] = ponto
    else:
        serie.append(ponto)
    dados["serie"] = serie[-120:]

    ARQ.write_bytes(criptografar(dados, pin))
    print(f"Atualizado em nuvem ({dados['gerado_em']}): {len(cotacoes)}/{len(tickers_unicos)} ativos | Patrimônio R$ {patrimonio_total:,.2f}")


if __name__ == "__main__":
    main()
