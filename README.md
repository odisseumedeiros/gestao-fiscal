# Gestão Fiscal — Grupo GBS

Painel de acompanhamento fiscal mensal (faturamento, tributos, IRPJ/CSLL, conciliação e reforma tributária), publicado no GitHub Pages e com os dados sincronizados automaticamente num repositório privado.

## Como funciona

| Repositório | Visibilidade | Conteúdo |
| :--- | :--- | :--- |
| `gestao-fiscal` | público (Pages) | só o código do app — **nenhum dado** |
| `gestao-fiscal-dados` | **privado** | `dados.json` com empresas, serviços, lançamentos e configurações |

- O app continua funcionando no navegador (localStorage), inclusive offline.
- Toda alteração é enviada para o `dados.json` do repositório privado ~1,5 s depois.
- Ao abrir o app (ou voltar para a aba), ele busca a versão da nuvem e, se for mais nova, atualiza a tela.
- Se dois computadores alterarem ao mesmo tempo, o app pergunta qual versão manter.
- Cada sincronização vira um commit no repositório de dados: dá para ver e voltar qualquer versão pelo histórico do GitHub.
- O `dados.json` tem o mesmo formato do backup do app; pode ser restaurado manualmente na aba **Backup**.

## Configuração (uma vez por computador/navegador)

1. Crie um token em **GitHub → Settings → Developer settings → Fine-grained tokens**
   - Repository access: *Only select repositories* → `gestao-fiscal-dados`
   - Permissions → Repository → **Contents: Read and write**
2. Abra o app e clique no rodapé da barra lateral (**Somente neste navegador**).
3. Confira usuário/repositório, cole o token e clique em **Salvar e conectar**.

No computador onde os dados já existem, a primeira conexão cria o `dados.json`. Nos demais, a primeira conexão baixa os dados.

O token fica salvo apenas no navegador e nunca é enviado para nenhum repositório.

## Arquivos

- `index.html` — o painel (Chart.js e SheetJS embutidos)
- `github-sync.js` — sincronização com o GitHub (Contents API)
- `simples-nacional.js` — motor do Simples Nacional: Anexos I a V (LC 155/2016 até 2026; LC 214/2025 para 2027–2028), RBT12, Fator R, teto de 5% do ISS, comunicação (§ 5º-E) e sublimite
