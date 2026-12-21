# Alertas com limites: plano de implementação

> **For agentic workers:** use superpowers:executing-plans to run this plan task by task.

**Goal:** alertas só disparam quando importam, vêm por gravidade e levam ao problema.

**Architecture:** `buildAlerts` continua pura e passa a devolver também a regra e o destino.
O Overview mostra o destino como link e emite `openview`; `app.js` troca de página.

**Tech Stack:** JavaScript, `node --test`, Playwright para a conferência final.

**Spec:** `docs/superpowers/specs/2026-12-21-melhorias-design.md`, item 1.

## Global Constraints

- Dado ausente nunca vira número nem alerta; a única exceção é a dívida sem limite de crédito (NOTE).
- Limites incluem o valor exato. São nossos, não do jogo, e a tela diz isso.
- Textos em inglês. O brief mantém o formato atual (`sev`, `title`, `detail`).

## Review Focus

- Crédito zero com dívida: HIGH, sem `Infinity`.
- População ausente: ainda compara radicais e legalistas, sem percentual.
- Pior prédio sem estado conhecido: o link abre States sem quebrar.
- Nomes vindos do save continuam escapados no HTML.
- Clicar com Ctrl ou botão do meio não é interceptado.

### Task 1: regras

**Files:** `src/alerts.js`, `src/brief.js`, `tests/alerts.test.mjs`

**Produces:** `LIMITS = {debt:{md:.5,hi:.8}, radicals:{md:.1,hi:.2}, unemployment:{lo:.05,md:.1}, movement:.3}`;
`buildAlerts(model, names) → [{sev, title, detail, rule, view, stateId?}]`, em ordem hi, md, lo.
`view` é uma chave de `VIEW_KEYS`.

- [x] Testes nos valores exatos e logo abaixo, dados ausentes, ordem, destinos; ver falhar
- [x] Implementar; `npm test` passa; commit

### Task 2: links no Overview

**Files:** `src/views/overview.js`, `src/app.js`, `src/index.html`, `README.md`, `tests/views.test.mjs`

**Consumes:** `view`, `stateId`, `rule` da Task 1.
**Produces:** evento `openview` com `detail: {view, stateId: number|null}`.

- [x] Teste do link, da regra na tela e do evento; ver falhar
- [x] Implementar; corrigir "Keys 1–6" no README; `npm test` e `npm run build` passam
- [x] Conferir em navegador: clique leva à página e ao estado certo; commit
