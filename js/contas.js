import { api, auth, mostrarMensagem, limparMensagem, exigirLogin } from './api.js';

if (!exigirLogin()) { /* redirecionou */ }

const usuario = auth.usuario();
if (usuario) document.getElementById('nome-usuario').textContent = `Olá, ${usuario.nome}`;
document.getElementById('btn-sair').addEventListener('click', () => auth.sair());

// Mesmas chaves aceitas pelo backend (CategoriaGasto em schemas.py)
const CATEGORIAS = {
  adubo: 'Adubo e fertilizante',
  mudas: 'Mudas',
  defensivos: 'Defensivos',
  substrato: 'Substrato e slab',
  mao_de_obra: 'Mão de obra',
  energia_agua: 'Energia e água',
  frete_combustivel: 'Frete e combustível',
  equipamentos: 'Equipamentos e manutenção',
  estrutura: 'Estrutura (estufa, plástico)',
  arrendamento: 'Arrendamento',
  impostos: 'Impostos e taxas',
  outros: 'Outros',
};
const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const $ = (id) => document.getElementById(id);
const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBr = (iso) => iso.split('-').reverse().join('/');
const nomeCategoria = (c) => CATEGORIAS[c] || c;
const escaparHtml = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Data local, não UTC: à noite no Brasil o UTC já virou o dia.
const hoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

let anoAtual = new Date().getFullYear();
let gastos = [];
let editandoId = null;
let grafico = null;
let pedido = 0;

const opcoesCategoria = Object.entries(CATEGORIAS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
$('g-categoria').innerHTML = `<option value="">Escolha...</option>${opcoesCategoria}`;
$('filtro-categoria').innerHTML = `<option value="">Todas</option>${opcoesCategoria}`;
$('g-data').value = hoje();

// ========================= Abas
const botoesAba = document.querySelectorAll('.tabs button');
function abrirAba(alvo) {
  botoesAba.forEach(b => b.classList.toggle('ativa', b.dataset.aba === alvo));
  document.querySelectorAll('.aba-conteudo').forEach(c => c.classList.toggle('escondido', c.dataset.aba !== alvo));
}
botoesAba.forEach(b => b.addEventListener('click', () => abrirAba(b.dataset.aba)));

// ========================= Carregar
async function carregar() {
  const meu = ++pedido;
  try {
    const [r, lista] = await Promise.all([
      api.get(`/controle-anual?ano=${anoAtual}`),
      api.get(`/gastos?ano=${anoAtual}`),
    ]);
    if (meu !== pedido) return; // trocou de ano antes da resposta chegar
    gastos = lista;
    $('ano').innerHTML = r.anos.map(a => `<option value="${a}"${a === r.ano ? ' selected' : ''}>${a}</option>`).join('');
    renderResumo(r);
    renderGastos();
  } catch (err) {
    if (meu === pedido) mostrarMensagem('#msg', 'erro', err.message || 'Erro ao carregar as contas.');
  }
}

$('ano').addEventListener('change', (e) => {
  anoAtual = parseInt(e.target.value, 10);
  limparMensagem('#msg');
  carregar();
});

// ========================= Resumo
const valorSemMoeda = (v) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const celula = (v) => `<td class="num${v < 0 ? ' negativo' : ''}">${valorSemMoeda(v)}</td>`;

function renderResumo(r) {
  const prejuizo = r.resultado < 0;
  $('card-resultado').classList.toggle('prejuizo', prejuizo);
  $('card-resultado').classList.toggle('destaque', !prejuizo);
  $('r-rotulo').textContent = `${prejuizo ? 'Prejuízo' : 'Lucro'} em ${r.ano}`;
  $('r-resultado').textContent = moeda(Math.abs(r.resultado));
  $('r-vendas').textContent = moeda(r.receita_bruta);
  $('r-gastos').textContent = moeda(r.gastos);
  $('r-embalagem').textContent = moeda(r.embalagem);
  $('aviso-sem-gastos').classList.toggle('escondido', r.gastos > 0);

  $('corpo-meses').innerHTML = r.meses.map(m => `
    <tr><td>${MESES[m.mes - 1]}</td>${celula(m.receita_bruta)}${celula(m.embalagem)}${celula(m.gastos)}${celula(m.resultado)}</tr>`).join('');

  const maior = Math.max(...r.por_categoria.map(c => c.total), 0);
  $('lista-categorias').innerHTML = r.por_categoria.map(c => `
    <div class="linha-categoria">
      <div class="topo-linha"><span>${escaparHtml(nomeCategoria(c.categoria))}</span><span>${moeda(c.total)} (${Math.round(c.total / r.gastos * 100)}%)</span></div>
      <div class="trilho"><div class="barra" style="width:${c.total / maior * 100}%"></div></div>
    </div>`).join('') || '<p style="color:var(--cor-texto-fraco);">Nenhum gasto lançado neste ano.</p>';

  $('corpo-lavouras').innerHTML = r.por_lavoura.map(l => `
    <tr><td><a href="lavoura.html?id=${l.id}">${escaparHtml(l.nome)}</a></td><td class="num">${l.total_colheitas}</td>${celula(l.receita_bruta)}${celula(l.embalagem)}${celula(l.receita_liquida)}</tr>`).join('')
    || '<tr><td colspan="5">Nenhuma colheita neste ano.</td></tr>';

  renderGrafico(r);
}

function renderGrafico(r) {
  if (typeof Chart === 'undefined') return; // CDN fora do ar: a tabela tem os mesmos números
  if (grafico) grafico.destroy();
  const barra = { borderRadius: 4, maxBarThickness: 24, borderColor: '#ffffff', borderWidth: { left: 1, right: 1 } };
  grafico = new Chart($('grafico-meses'), {
    type: 'bar',
    data: {
      labels: MESES,
      datasets: [
        { ...barra, label: 'Vendas', data: r.meses.map(m => m.receita_bruta), backgroundColor: '#2e7d32' },
        { ...barra, label: 'Custos (gastos + embalagem)', data: r.meses.map(m => m.gastos + m.embalagem), backgroundColor: '#d62828' },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'bottom' },
        tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${moeda(c.parsed.y)}` } },
      },
      scales: {
        x: { grid: { display: false } },
        y: { beginAtZero: true, ticks: { callback: (v) => `R$ ${Number(v).toLocaleString('pt-BR')}` } },
      },
    },
  });
}

// ========================= Lista de gastos
function gastosFiltrados() {
  const cat = $('filtro-categoria').value;
  return cat ? gastos.filter(g => g.categoria === cat) : gastos;
}

function renderGastos() {
  const lista = gastosFiltrados();
  $('tabela-gastos').classList.toggle('escondido', !lista.length);
  $('gastos-vazio').classList.toggle('escondido', !!lista.length);
  $('btn-csv').disabled = !lista.length;
  $('total-gastos').textContent = moeda(lista.reduce((s, g) => s + g.valor, 0));
  $('corpo-gastos').innerHTML = lista.map(g => `
    <tr>
      <td>${dataBr(g.data)}</td>
      <td>${escaparHtml(g.descricao)}<br><small>${escaparHtml(nomeCategoria(g.categoria))}</small>${g.fornecedor ? `<br><small>${escaparHtml(g.fornecedor)}</small>` : ''}${g.observacao ? `<br><small>${escaparHtml(g.observacao)}</small>` : ''}</td>
      ${celula(g.valor)}
      <td class="acoes">
        <button class="btn-icone" data-acao="editar" data-id="${g.id}" title="Editar" aria-label="Editar">✏️</button>
        <button class="btn-icone excluir" data-acao="excluir" data-id="${g.id}" title="Excluir" aria-label="Excluir">🗑️</button>
      </td>
    </tr>`).join('');
}
$('filtro-categoria').addEventListener('change', renderGastos);

$('corpo-gastos').addEventListener('click', async (ev) => {
  const botao = ev.target.closest('button[data-acao]');
  if (!botao) return;
  const gasto = gastos.find(g => g.id === Number(botao.dataset.id));
  if (!gasto) return;
  if (botao.dataset.acao === 'editar') return editar(gasto);
  if (!confirm(`Excluir "${gasto.descricao}" de ${moeda(gasto.valor)}? Esta ação não pode ser desfeita.`)) return;
  try {
    await api.delete(`/gastos/${gasto.id}`);
    if (editandoId === gasto.id) limparForm();
    mostrarMensagem('#msg', 'sucesso', 'Gasto excluído.');
    await carregar();
  } catch (err) {
    mostrarMensagem('#msg', 'erro', err.message || 'Erro ao excluir.');
  }
});

// ========================= Formulario
function editar(g) {
  editandoId = g.id;
  $('g-data').value = g.data;
  $('g-valor').value = g.valor;
  $('g-descricao').value = g.descricao;
  $('g-categoria').value = g.categoria;
  $('g-fornecedor').value = g.fornecedor || '';
  $('g-obs').value = g.observacao || '';
  $('titulo-form').textContent = 'Editar gasto';
  $('btn-salvar').textContent = 'Salvar alterações';
  $('btn-cancelar-edicao').classList.remove('escondido');
  limparMensagem('#msg-form');
  abrirAba('lancar');
}

function limparForm() {
  const data = editandoId ? hoje() : $('g-data').value; // mantém a data ao lançar vários em seguida
  editandoId = null;
  $('form-gasto').reset();
  $('g-data').value = data || hoje();
  $('titulo-form').textContent = 'Lançar gasto';
  $('btn-salvar').textContent = 'Salvar gasto';
  $('btn-cancelar-edicao').classList.add('escondido');
}
$('btn-cancelar-edicao').addEventListener('click', () => { limparForm(); abrirAba('gastos'); });

$('form-gasto').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  limparMensagem('#msg-form');
  const dados = {
    data: $('g-data').value,
    categoria: $('g-categoria').value,
    descricao: $('g-descricao').value.trim(),
    fornecedor: $('g-fornecedor').value.trim() || null,
    valor: parseFloat($('g-valor').value),
    observacao: $('g-obs').value.trim() || null,
  };
  if (!dados.descricao) return mostrarMensagem('#msg-form', 'erro', 'Escreva o que foi comprado ou pago.');
  if (/embalag|cumbuca|caixinha/i.test(dados.descricao)
    && !confirm('Parece ser embalagem, que já é descontada em cada colheita. Lançar aqui desconta duas vezes. Lançar mesmo assim?')) return;

  const botao = $('btn-salvar');
  botao.disabled = true;
  try {
    const editou = editandoId !== null;
    if (editou) await api.put(`/gastos/${editandoId}`, dados);
    else await api.post('/gastos', dados);
    limparForm();
    anoAtual = parseInt(dados.data.slice(0, 4), 10);
    await carregar();
    mostrarMensagem('#msg-form', 'sucesso', `${editou ? 'Alterado' : 'Lançado'}: ${dados.descricao}, ${moeda(dados.valor)}.`);
  } catch (err) {
    mostrarMensagem('#msg-form', 'erro', err.message || 'Erro ao salvar.');
  } finally {
    botao.disabled = false;
  }
});

// ========================= CSV
$('btn-csv').addEventListener('click', () => {
  const n = (v) => v.toFixed(2).replace('.', ',');
  const linhas = [
    ['Data', 'Descrição', 'Categoria', 'Fornecedor', 'Valor (R$)', 'Observação'],
    ...gastosFiltrados().map(g => [dataBr(g.data), g.descricao, nomeCategoria(g.categoria), g.fornecedor || '', n(g.valor), g.observacao || '']),
  ];
  const csv = linhas.map(l => l.map(v => `"${String(v).replace(/"/g, '""').replace(/[\r\n]+/g, ' ')}"`).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `gastos_${anoAtual}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

carregar();
