# Plano: barra lateral e "Organizar partida"

**Spec:** `docs/superpowers/specs/2026-12-21-organizar-partida-design.md`

**Regras gerais:** nada é enviado; um só HTML; textos em inglês por `t()`/`msg()`/`data-i18n` com
português em `src/i18n/pt.js`; todo texto do usuário ou do link passa por `esc`.

**Casos que mais podem falhar:** link cortado ou adulterado; HTML em nomes; data ou hora vazia;
"França" e "franca" repetidas; save recarregado enquanto a pessoa edita. Cada um tem teste.

- [x] **1. `src/match.js` (sem tela)**, testes em `tests/match.test.mjs`: `newMatch()`,
  `cleanMatch(x)`, `isBlank(m)`, `startOf(m) → Date|null`, `repeated(m) → nomes`, `counts(m)`,
  `encodeMatch(m) → base64url`, `decodeMatch(s) → m|null`, `inviteText(m)`, `whenText(m)`.
- [x] **2. `src/route.js`:** `matchFromHash(hash) → null | {shared: string|null}`; `#match` não vira página de save.
- [x] **3. `src/views/match.js`:** `renderEditor`, `renderShared`, `bindEditor`.
- [x] **4. Barra lateral** em `src/index.html` e `src/app.js`: `showPage("save"|"match"|"shared")`.
- [x] **5. Português, README, `tests/e2e.py`** e conferência no navegador em 1280, 1000 e 390 px.
