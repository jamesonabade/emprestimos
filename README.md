# Empréstimos

Sistema pessoal de controle de empréstimos para amigos, otimizado para
celular:

- **Página** estática (HTML/CSS/JS, sem build) hospedada no GitHub Pages.
- **Servicinho** em Google Apps Script rodando na conta do dono.
- **Dados** na planilha mestre privada e comprovantes nas pastas
  privadas do Google Drive do dono. Nada de dados neste repositório.

Funcionalidades: vários empréstimos por pessoa, taxa mensal por
empréstimo, juros simples por meses completos, pagamento parcial
(abatendo juros primeiro), comprovante foto/PDF no Drive, timeline
simplificada e relatório individual por link fixo que atualiza sozinho.

Leia `SEGURANCA.md` (modelo de segurança) e `IMPLANTACAO.md`
(passo a passo). Testes de cálculo: `node tests/test-calculo.js`.
