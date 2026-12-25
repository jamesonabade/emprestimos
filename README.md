# Empréstimos

Sistema pessoal de controle de empréstimos para amigos, otimizado para
celular:

- **Página** estática (HTML/CSS/JS, sem build) hospedada no GitHub Pages.
- **Servicinho** em Google Apps Script rodando na conta do dono.
- **Dados** na planilha mestre privada e comprovantes nas pastas
  privadas do Google Drive do dono. Nada de dados neste repositório.

Funcionalidades: resumo rápido por cliente com expansão ao tocar,
vários empréstimos por pessoa (cada um expansível), taxa mensal por
empréstimo, juros simples por meses completos + proporcional aos dias
do mês atual, congelamento de juros, data planejada de pagamento com
alerta visual, edição de empréstimo, pagamento parcial (abatendo juros
primeiro) com exclusão, comprovantes foto/PDF no Drive (anexar, listar,
abrir e excluir), link atual de cada cliente acessível na área do
admin com botão de copiar, timeline simplificada e relatório
individual por link fixo que atualiza sozinho.

Leia `SEGURANCA.md` (modelo de segurança) e `IMPLANTACAO.md`
(passo a passo). Testes de cálculo: `node tests/test-calculo.js`.
