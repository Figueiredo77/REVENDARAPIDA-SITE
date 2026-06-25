import { auth, db } from './firebaseConfig.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/9.0.0/firebase-auth.js";
import { 
    collection, getDocs, doc, getDoc, query, orderBy, limit 
} from "https://www.gstatic.com/firebasejs/9.0.0/firebase-firestore.js";

// Estado global
const state = {
    user: null,
    empresaId: null,
    vendedorId: null,
    praçaId: null,
    collectionOrigin: null,
    praçaNome: '',
    
    revendedoras: [], // clientes = revendedoras
    produtos: [],
    vendas: [], // itens vendidos
    kits: [], // todos os kits (consignações)
    periodo: 7, // dias
    
    // Estatísticas calculadas
    estatisticas: {
        totalConsignado: 0,
        totalVendido: 0,
        totalComissao: 0,
        totalAReceber: 0,
        produtosConsignados: 0,
        produtosVendidos: 0,
        revendedorasAtivas: 0,
        acertosPendentes: 0,
        acertosConcluidos: 0,
        acertosAtraso: 0
    }
};

// Elementos DOM
const el = {
    loading: document.getElementById('loading'),
    content: document.getElementById('content'),
    pracaInfo: document.getElementById('pracaInfo'),
    periodBtns: document.querySelectorAll('.period-btn'),
    exportBtn: document.getElementById('exportPDF'),
    
    // KPI elements
    totalConsignado: document.getElementById('totalConsignado'),
    totalProdutosConsignados: document.getElementById('totalProdutosConsignados'),
    totalVendidoRevendedoras: document.getElementById('totalVendidoRevendedoras'),
    totalProdutosVendidos: document.getElementById('totalProdutosVendidos'),
    totalRevendedorasAtivas: document.getElementById('totalRevendedorasAtivas'),
    totalRevendedoras: document.getElementById('totalRevendedoras'),
    totalAReceber: document.getElementById('totalAReceber'),
    totalComissaoRevendedoras: document.getElementById('totalComissaoRevendedoras'),
    
    // Summary cards
    taxaConversao: document.getElementById('taxaConversao'),
    variacaoConversao: document.getElementById('variacaoConversao'),
    taxaConversaoDetalhe: document.getElementById('taxaConversaoDetalhe'),
    ticketMedioRevendedora: document.getElementById('ticketMedioRevendedora'),
    totalComissao: document.getElementById('totalComissao'),
    percentualComissaoMedio: document.getElementById('percentualComissaoMedio'),
    comissaoRevendedoras: document.getElementById('comissaoRevendedoras'),
    valorAReceberVendedor: document.getElementById('valorAReceberVendedor'),
    acertosPendentes: document.getElementById('acertosPendentes'),
    acertosConcluidos: document.getElementById('acertosConcluidos'),
    proximosAcertos: document.getElementById('proximosAcertos'),
    acertosAtraso: document.getElementById('acertosAtraso'),
    
    // Tables
    tabelaProdutos: document.querySelector('#tabelaProdutos tbody'),
    tabelaRevendedoras: document.querySelector('#tabelaRevendedoras tbody'),
    tabelaUltimasVendas: document.querySelector('#tabelaUltimasVendas tbody'),
};

// Charts instances
let charts = {};

// Helpers
function formatMoney(val) {
    return (val || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatDate(isoString) {
    if (!isoString) return '--/--/----';
    try {
        const date = new Date(isoString);
        if (isNaN(date.getTime())) return isoString;
        return date.toLocaleDateString('pt-BR');
    } catch {
        return isoString;
    }
}

function normalizePrice(value) {
    if (value === null || value === undefined) return 0;
    if (typeof value === 'number') return value;
    let str = value.toString().replace(/[R$\s]/g, '').trim();
    if (str.includes(',')) str = str.replace(/\./g, '').replace(',', '.');
    return parseFloat(str) || 0;
}

function calcularComissao(valor, percentual, semComissao = false) {
    if (semComissao) return 0;
    return valor * (percentual / 100);
}

// Inicialização
document.addEventListener('DOMContentLoaded', () => {
    initAuth();
    setupEventListeners();
});

function initAuth() {
    onAuthStateChanged(auth, (user) => {
        if (user) {
            state.user = user;
            state.empresaId = user.uid;
            
            const params = new URLSearchParams(window.location.search);
            state.vendedorId = params.get('vendedorId');
            state.praçaId = params.get('praçaId');
            state.collectionOrigin = params.get('origin') || 'praças';
            state.praçaNome = params.get('nome') || 'Praça';

            if (!state.vendedorId || !state.praçaId) {
                alert('Parâmetros inválidos');
                window.location.href = 'praças.html';
                return;
            }

            el.pracaInfo.innerHTML = `Analisando dados de: <strong>${state.praçaNome}</strong> (${state.collectionOrigin === 'praçadasemana' ? 'Praça da Semana' : 'Praça'})`;
            carregarDados();
        } else {
            window.location.href = 'index.html';
        }
    });
}

function setupEventListeners() {
    el.periodBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            el.periodBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            state.periodo = btn.dataset.period === 'all' ? 9999 : parseInt(btn.dataset.period);
            processarDados();
        });
    });

    if (el.exportBtn) {
        el.exportBtn.addEventListener('click', exportarPDF);
    }
}

async function carregarDados() {
    try {
        el.loading.style.display = 'flex';
        
        // Carregar produtos do catálogo
        const prodsSnap = await getDocs(collection(db, 'empresas', state.empresaId, 'produtos'));
        state.produtos = [];
        prodsSnap.forEach(d => state.produtos.push({ id: d.id, ...d.data() }));
        console.log(`Produtos carregados: ${state.produtos.length}`);

        // Carregar revendedoras (clientes)
        const revendedorasRef = collection(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collectionOrigin, state.praçaId, 'clientes');
        const revendedorasSnap = await getDocs(revendedorasRef);
        
        state.revendedoras = [];
        state.vendas = [];
        state.kits = [];

        console.log(`Revendedoras encontradas: ${revendedorasSnap.size}`);

        for (const revendedoraDoc of revendedorasSnap.docs) {
            const revendedoraData = revendedoraDoc.data();
            const revendedora = {
                id: revendedoraDoc.id,
                ...revendedoraData,
                atendida: revendedoraData.atendida || revendedoraData.jaAtendido || false,
                comissao: revendedoraData.comissao || 30, // Percentual padrão 30%
                dataAcerto: revendedoraData.dataAcerto || null,
                telefone: revendedoraData.telefone || ''
            };
            state.revendedoras.push(revendedora);

            // Carregar kits da revendedora (produtos em consignação)
            const kitsRef = collection(
                db, 
                'empresas', 
                state.empresaId, 
                'vendedores', 
                state.vendedorId, 
                state.collectionOrigin, 
                state.praçaId, 
                'clientes', 
                revendedora.id, 
                'kits'
            );
            
            const kitsSnap = await getDocs(kitsRef);
            
            kitsSnap.forEach(kitDoc => {
                const kitData = kitDoc.data();
                const produtos = kitData.produtos || [];
                
                // Guardar kit para estatísticas
                state.kits.push({
                    id: kitDoc.id,
                    revendedoraId: revendedora.id,
                    revendedoraNome: revendedora.nome,
                    dataInicio: kitData.dataInicio || kitData.criadoEm || new Date().toISOString(),
                    produtos: produtos
                });
                
                produtos.forEach(prod => {
                    const preco = normalizePrice(prod.preco || prod.valor);
                    const qtdCarga = parseInt(prod.quantidade) || 0;
                    const qtdVendida = prod.venda !== undefined ? parseInt(prod.venda) : 0;
                    
                    // Estatísticas de consignação
                    if (qtdCarga > 0) {
                        state.estatisticas.produtosConsignados += qtdCarga;
                        state.estatisticas.totalConsignado += (qtdCarga * preco);
                    }
                    
                    // Registrar vendas (itens vendidos)
                    if (qtdVendida > 0) {
                        const totalItem = preco * qtdVendida;
                        const comissaoItem = calcularComissao(
                            totalItem, 
                            revendedora.comissao, 
                            prod.semComissao
                        );
                        
                        const venda = {
                            revendedoraId: revendedora.id,
                            revendedoraNome: revendedora.nome,
                            revendedoraTelefone: revendedora.telefone,
                            produtoId: prod.produtoId,
                            produtoNome: prod.nome,
                            quantidade: qtdVendida,
                            precoUnit: preco,
                            total: totalItem,
                            comissao: comissaoItem,
                            semComissao: prod.semComissao || false,
                            data: kitData.dataInicio || kitData.criadoEm || new Date().toISOString(),
                            kitId: kitDoc.id,
                            dataAcerto: revendedora.dataAcerto,
                            revendedoraComissao: revendedora.comissao
                        };
                        
                        state.vendas.push(venda);
                        
                        // Atualizar estatísticas
                        state.estatisticas.produtosVendidos += qtdVendida;
                        state.estatisticas.totalVendido += totalItem;
                        state.estatisticas.totalComissao += comissaoItem;
                    }
                });
            });
        }

        // Calcular total a receber (vendedor)
        state.estatisticas.totalAReceber = state.estatisticas.totalVendido - state.estatisticas.totalComissao;
        
        // Contar revendedoras ativas (que venderam algo)
        const revendedorasComVenda = new Set(state.vendas.map(v => v.revendedoraId));
        state.estatisticas.revendedorasAtivas = revendedorasComVenda.size;
        
        // Calcular acertos
        calcularStatusAcertos();

        console.log('Resumo de consignação:', state.estatisticas);
        console.log(`Vendas registradas: ${state.vendas.length}`);

        el.loading.style.display = 'none';
        el.content.style.display = 'block';
        
        if (state.vendas.length === 0 && state.estatisticas.produtosConsignados === 0) {
            mostrarMensagemSemDados();
        } else {
            processarDados();
        }

    } catch (error) {
        console.error('Erro detalhado ao carregar dados:', error);
        el.loading.innerHTML = `
            <div style="text-align: center; color: red;">
                <i class="fas fa-exclamation-triangle" style="font-size: 2rem; margin-bottom: 10px;"></i>
                <p>Erro ao carregar dados: ${error.message}</p>
                <button onclick="location.reload()" style="margin-top: 15px; padding: 8px 16px; background: var(--primary); color: white; border: none; border-radius: 6px; cursor: pointer;">
                    Tentar novamente
                </button>
            </div>
        `;
    }
}

function calcularStatusAcertos() {
    const hoje = new Date();
    const seteDias = new Date();
    seteDias.setDate(hoje.getDate() + 7);
    
    state.estatisticas.acertosPendentes = 0;
    state.estatisticas.acertosConcluidos = 0;
    state.estatisticas.acertosAtraso = 0;
    state.estatisticas.proximosAcertos = 0;
    
    state.revendedoras.forEach(rev => {
        if (rev.dataAcerto) {
            const dataAcerto = new Date(rev.dataAcerto);
            
            if (rev.atendida) {
                state.estatisticas.acertosConcluidos++;
            } else {
                state.estatisticas.acertosPendentes++;
                
                if (dataAcerto < hoje) {
                    state.estatisticas.acertosAtraso++;
                } else if (dataAcerto <= seteDias) {
                    state.estatisticas.proximosAcertos++;
                }
            }
        }
    });
}

function mostrarMensagemSemDados() {
    el.content.innerHTML = `
        <div style="text-align: center; padding: 50px; background: white; border-radius: var(--radius);">
            <i class="fas fa-box-open" style="font-size: 3rem; color: #ccc; margin-bottom: 20px;"></i>
            <h2 style="color: #666; margin-bottom: 10px;">Nenhum dado de consignação encontrado</h2>
            <p style="color: #999; margin-bottom: 20px;">
                Não foram encontrados produtos em consignação para esta praça.
            </p>
            <button onclick="window.location.href = document.referrer" style="margin-top: 20px; padding: 10px 24px; background: var(--primary); color: white; border: none; border-radius: 6px; cursor: pointer;">
                <i class="fas fa-arrow-left"></i> Voltar
            </button>
        </div>
    `;
}

function processarDados() {
    console.log('Processando dados de consignação...');
    
    // Filtrar vendas por período
    const dataLimite = new Date();
    dataLimite.setDate(dataLimite.getDate() - state.periodo);
    
    const vendasFiltradas = state.vendas.filter(v => {
        if (state.periodo === 9999) return true;
        const dataVenda = new Date(v.data);
        return dataVenda >= dataLimite;
    });

    // Atualizar KPIs
    el.totalConsignado.textContent = formatMoney(state.estatisticas.totalConsignado);
    el.totalProdutosConsignados.textContent = `${state.estatisticas.produtosConsignados} produtos`;
    
    el.totalVendidoRevendedoras.textContent = formatMoney(state.estatisticas.totalVendido);
    el.totalProdutosVendidos.textContent = `${state.estatisticas.produtosVendidos} produtos`;
    
    el.totalRevendedorasAtivas.textContent = state.estatisticas.revendedorasAtivas;
    el.totalRevendedoras.textContent = `Total: ${state.revendedoras.length}`;
    
    el.totalAReceber.textContent = formatMoney(state.estatisticas.totalAReceber);
    el.totalComissaoRevendedoras.textContent = `Comissões: ${formatMoney(state.estatisticas.totalComissao)}`;

    // Calcular taxa de conversão
    const taxaConversao = state.estatisticas.produtosConsignados > 0 
        ? (state.estatisticas.produtosVendidos / state.estatisticas.produtosConsignados * 100).toFixed(1)
        : 0;
    
    el.taxaConversao.textContent = `${taxaConversao}%`;
    el.taxaConversaoDetalhe.textContent = `${state.estatisticas.produtosVendidos} vendidos / ${state.estatisticas.produtosConsignados} consignados`;
    
    // Ticket médio por revendedora
    const ticketMedio = state.estatisticas.revendedorasAtivas > 0
        ? state.estatisticas.totalVendido / state.estatisticas.revendedorasAtivas
        : 0;
    el.ticketMedioRevendedora.textContent = formatMoney(ticketMedio);
    
    // Comissões
    el.totalComissao.textContent = formatMoney(state.estatisticas.totalComissao);
    el.percentualComissaoMedio.textContent = '30% médio';
    el.comissaoRevendedoras.textContent = formatMoney(state.estatisticas.totalComissao);
    el.valorAReceberVendedor.textContent = formatMoney(state.estatisticas.totalAReceber);
    
    // Acertos
    el.acertosPendentes.textContent = state.estatisticas.acertosPendentes;
    el.acertosConcluidos.textContent = `${state.estatisticas.acertosConcluidos} concluídos`;
    el.proximosAcertos.textContent = state.estatisticas.proximosAcertos;
    el.acertosAtraso.textContent = state.estatisticas.acertosAtraso;

    // Agrupar dados para gráficos
    const dadosVendasComissoes = agruparVendasPorPeriodo(vendasFiltradas);
    const topProdutos = agruparTopProdutos(vendasFiltradas);
    const rankingRevendedoras = agruparRankingRevendedoras(vendasFiltradas);

    // Renderizar gráficos
    renderizarGraficos(dadosVendasComissoes, topProdutos, rankingRevendedoras);

    // Renderizar tabelas
    renderizarTabelaProdutos();
    renderizarTabelaRevendedoras();
    renderizarUltimasVendas(vendasFiltradas);
}

function agruparVendasPorPeriodo(vendas) {
    const grupos = {};
    const hoje = new Date();
    const dias = {};
    
    // Criar últimos 7 dias
    for (let i = 6; i >= 0; i--) {
        const data = new Date();
        data.setDate(hoje.getDate() - i);
        const chave = data.toLocaleDateString('pt-BR');
        dias[chave] = { vendas: 0, comissoes: 0 };
    }
    
    vendas.forEach(v => {
        const data = formatDate(v.data);
        if (!dias[data]) {
            dias[data] = { vendas: 0, comissoes: 0 };
        }
        dias[data].vendas += v.total;
        dias[data].comissoes += v.comissao;
    });
    
    return {
        labels: Object.keys(dias),
        vendas: Object.values(dias).map(d => d.vendas),
        comissoes: Object.values(dias).map(d => d.comissoes)
    };
}

function agruparTopProdutos(vendas, limite = 5) {
    const grupos = {};
    vendas.forEach(v => {
        if (!grupos[v.produtoNome]) {
            grupos[v.produtoNome] = { 
                quantidade: 0, 
                total: 0,
                comissao: 0
            };
        }
        grupos[v.produtoNome].quantidade += v.quantidade;
        grupos[v.produtoNome].total += v.total;
        grupos[v.produtoNome].comissao += v.comissao;
    });
    
    return Object.entries(grupos)
        .sort((a, b) => b[1].total - a[1].total)
        .slice(0, limite)
        .map(([nome, dados]) => ({ nome, ...dados }));
}

function agruparRankingRevendedoras(vendas) {
    const grupos = {};
    vendas.forEach(v => {
        if (!grupos[v.revendedoraNome]) {
            grupos[v.revendedoraNome] = { 
                totalVendido: 0,
                comissao: 0,
                quantidade: 0,
                ultimaVenda: v.data
            };
        }
        grupos[v.revendedoraNome].totalVendido += v.total;
        grupos[v.revendedoraNome].comissao += v.comissao;
        grupos[v.revendedoraNome].quantidade += v.quantidade;
        if (new Date(v.data) > new Date(grupos[v.revendedoraNome].ultimaVenda)) {
            grupos[v.revendedoraNome].ultimaVenda = v.data;
        }
    });
    
    return Object.entries(grupos)
        .sort((a, b) => b[1].totalVendido - a[1].totalVendido)
        .slice(0, 10)
        .map(([nome, dados]) => ({ 
            nome, 
            totalVendido: dados.totalVendido,
            comissao: dados.comissao,
            aReceberVendedor: dados.totalVendido - dados.comissao,
            quantidade: dados.quantidade,
            ultimaVenda: dados.ultimaVenda
        }));
}

function renderizarGraficos(dadosVendas, topProdutos, rankingRevendedoras) {
    // Destruir gráficos antigos
    Object.values(charts).forEach(chart => {
        if (chart) chart.destroy();
    });
    
    try {
        // Gráfico de Vendas vs Comissões
        const ctx1 = document.getElementById('vendasComissoesChart').getContext('2d');
        charts.vendasComissoes = new Chart(ctx1, {
            type: 'bar',
            data: {
                labels: dadosVendas.labels,
                datasets: [
                    {
                        label: 'Vendas (Revendedoras)',
                        data: dadosVendas.vendas,
                        backgroundColor: '#c6ac8f',
                        borderRadius: 6
                    },
                    {
                        label: 'Comissão (Revendedoras)',
                        data: dadosVendas.comissoes,
                        backgroundColor: '#d4b69b',
                        borderRadius: 6
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    tooltip: {
                        callbacks: {
                            label: (context) => {
                                const label = context.dataset.label || '';
                                return `${label}: ${formatMoney(context.raw)}`;
                            }
                        }
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        ticks: {
                            callback: (value) => formatMoney(value)
                        }
                    }
                }
            }
        });

        // Gráfico de Top Produtos
        if (topProdutos.length > 0) {
            const ctx2 = document.getElementById('topProdutosChart').getContext('2d');
            charts.topProdutos = new Chart(ctx2, {
                type: 'doughnut',
                data: {
                    labels: topProdutos.map(p => `${p.nome} (${p.quantidade} un)`),
                    datasets: [{
                        data: topProdutos.map(p => p.total),
                        backgroundColor: ['#c6ac8f', '#d4b69b', '#e2c6a7', '#f0d6b3', '#fde6bf'],
                        borderWidth: 0
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { 
                            position: 'bottom',
                            labels: { boxWidth: 12 }
                        },
                        tooltip: {
                            callbacks: {
                                label: (context) => {
                                    const label = context.label || '';
                                    const value = context.raw;
                                    return `${label}: ${formatMoney(value)}`;
                                }
                            }
                        }
                    }
                }
            });
        }

        // Gráfico de Ranking de Revendedoras
        if (rankingRevendedoras.length > 0) {
            const ctx3 = document.getElementById('rankingRevendedorasChart').getContext('2d');
            charts.rankingRevendedoras = new Chart(ctx3, {
                type: 'bar',
                data: {
                    labels: rankingRevendedoras.map(r => 
                        r.nome.length > 20 ? r.nome.substring(0, 20) + '...' : r.nome
                    ),
                    datasets: [
                        {
                            label: 'Vendido',
                            data: rankingRevendedoras.map(r => r.totalVendido),
                            backgroundColor: '#c6ac8f',
                            borderRadius: 6
                        },
                        {
                            label: 'Comissão',
                            data: rankingRevendedoras.map(r => r.comissao),
                            backgroundColor: '#d4b69b',
                            borderRadius: 6
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    indexAxis: 'y',
                    plugins: {
                        tooltip: {
                            callbacks: {
                                label: (context) => {
                                    const label = context.dataset.label || '';
                                    return `${label}: ${formatMoney(context.raw)}`;
                                }
                            }
                        }
                    }
                }
            });
        }
    } catch (error) {
        console.error('Erro ao renderizar gráficos:', error);
    }
}

function renderizarTabelaProdutos() {
    // Agrupar produtos de todos os kits
    const produtosMap = new Map();
    
    state.kits.forEach(kit => {
        kit.produtos.forEach(prod => {
            const nome = prod.nome;
            if (!produtosMap.has(nome)) {
                produtosMap.set(nome, {
                    nome: nome,
                    consignado: 0,
                    vendido: 0,
                    totalConsignado: 0,
                    totalVendido: 0,
                    comissao: 0
                });
            }
            
            const dados = produtosMap.get(nome);
            const preco = normalizePrice(prod.preco || prod.valor);
            const qtdCarga = parseInt(prod.quantidade) || 0;
            const qtdVenda = prod.venda || 0;
            
            dados.consignado += qtdCarga;
            dados.vendido += qtdVenda;
            dados.totalConsignado += qtdCarga * preco;
            dados.totalVendido += qtdVenda * preco;
            
            // Encontrar a revendedora para calcular comissão
            const revendedora = state.revendedoras.find(r => r.id === kit.revendedoraId);
            if (revendedora && qtdVenda > 0 && !prod.semComissao) {
                dados.comissao += (qtdVenda * preco) * (revendedora.comissao / 100);
            }
        });
    });
    
    const produtosArray = Array.from(produtosMap.values())
        .sort((a, b) => b.totalVendido - a.totalVendido);
    
    if (produtosArray.length === 0) {
        el.tabelaProdutos.innerHTML = '<tr><td colspan="7" style="text-align: center; padding: 20px;">Nenhum produto em consignação</td></tr>';
        return;
    }
    
    el.tabelaProdutos.innerHTML = produtosArray.map(p => {
        const disponivel = p.consignado - p.vendido;
        const receitaVendedor = p.totalVendido - p.comissao;
        const performance = p.consignado > 0 ? (p.vendido / p.consignado * 100).toFixed(1) : 0;
        
        return `
            <tr>
                <td><strong>${p.nome}</strong></td>
                <td>${p.consignado} un (${formatMoney(p.totalConsignado)})</td>
                <td>${p.vendido} un (${formatMoney(p.totalVendido)})</td>
                <td>${disponivel} un</td>
                <td>${formatMoney(receitaVendedor)}</td>
                <td>${formatMoney(p.comissao)}</td>
                <td style="width: 150px;">
                    <div class="progress-bar">
                        <div class="progress-fill" style="width: ${performance}%;"></div>
                    </div>
                    <small style="font-size: 0.7rem;">${performance}% vendido</small>
                </td>
            </tr>
        `;
    }).join('');
}

function renderizarTabelaRevendedoras() {
    if (state.revendedoras.length === 0) {
        el.tabelaRevendedoras.innerHTML = '<tr><td colspan="8" style="text-align: center; padding: 20px;">Nenhuma revendedora cadastrada</td></tr>';
        return;
    }
    
    const linhas = state.revendedoras.map(rev => {
        // Calcular totais da revendedora
        const vendasRev = state.vendas.filter(v => v.revendedoraId === rev.id);
        const totalVendido = vendasRev.reduce((acc, v) => acc + v.total, 0);
        const totalComissao = vendasRev.reduce((acc, v) => acc + v.comissao, 0);
        const aPagarVendedor = totalVendido - totalComissao;
        
        // Calcular produtos em consignação
        const kitsRev = state.kits.filter(k => k.revendedoraId === rev.id);
        const produtosConsignados = kitsRev.reduce((acc, k) => {
            return acc + k.produtos.reduce((sum, p) => sum + (parseInt(p.quantidade) || 0), 0);
        }, 0);
        
        // Status do acerto
        let statusClass = 'status-pendente';
        let statusText = 'Pendente';
        
        if (rev.atendida) {
            statusClass = 'status-acertado';
            statusText = 'Acertado';
        } else if (rev.dataAcerto) {
            const dataAcerto = new Date(rev.dataAcerto);
            if (dataAcerto < new Date()) {
                statusClass = 'status-atrasado';
                statusText = 'Em atraso';
            }
        }
        
        return `
            <tr>
                <td><strong>${rev.nome}</strong></td>
                <td>${rev.telefone || '—'}</td>
                <td>${produtosConsignados} un</td>
                <td>${formatMoney(totalVendido)} (${vendasRev.length} itens)</td>
                <td>${formatMoney(totalComissao)}</td>
                <td><strong>${formatMoney(aPagarVendedor)}</strong></td>
                <td>${rev.dataAcerto ? formatDate(rev.dataAcerto) : '—'}</td>
                <td><span class="status-badge ${statusClass}">${statusText}</span></td>
            </tr>
        `;
    }).join('');
    
    el.tabelaRevendedoras.innerHTML = linhas;
}

function renderizarUltimasVendas(vendas) {
    if (!vendas.length) {
        el.tabelaUltimasVendas.innerHTML = '<tr><td colspan="7" style="text-align: center; padding: 20px;">Nenhuma venda registrada</td></tr>';
        return;
    }
    
    const ultimasVendas = vendas
        .sort((a, b) => new Date(b.data) - new Date(a.data))
        .slice(0, 15);
    
    el.tabelaUltimasVendas.innerHTML = ultimasVendas.map(v => `
        <tr>
            <td><strong>${v.revendedoraNome}</strong></td>
            <td>${v.produtoNome} ${v.semComissao ? '<span class="no-commission">S/C</span>' : ''}</td>
            <td>${v.quantidade}x</td>
            <td>${formatMoney(v.precoUnit)}</td>
            <td>${formatMoney(v.total)}</td>
            <td>${formatMoney(v.comissao)}</td>
            <td>${formatDate(v.data)}</td>
        </tr>
    `).join('');
}

function exportarPDF() {
    try {
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF();
        
        doc.setFontSize(20);
        doc.text('Relatório de Consignação', 20, 20);
        
        doc.setFontSize(12);
        doc.text(`Praça: ${state.praçaNome}`, 20, 30);
        doc.text(`Período: ${state.periodo === 9999 ? 'Todo período' : `Últimos ${state.periodo} dias`}`, 20, 37);
        
        doc.setFontSize(14);
        doc.text('Resumo Financeiro:', 20, 47);
        
        doc.setFontSize(12);
        doc.text(`Total em Consignação: ${formatMoney(state.estatisticas.totalConsignado)}`, 25, 54);
        doc.text(`Total Vendido: ${formatMoney(state.estatisticas.totalVendido)}`, 25, 61);
        doc.text(`Comissão Revendedoras: ${formatMoney(state.estatisticas.totalComissao)}`, 25, 68);
        doc.text(`A Receber (Vendedor): ${formatMoney(state.estatisticas.totalAReceber)}`, 25, 75);
        
        doc.save(`relatorio-consignacao-${state.praçaNome.toLowerCase().replace(/\s/g, '-')}.pdf`);
        
    } catch (error) {
        console.error('Erro ao exportar PDF:', error);
        alert('Erro ao gerar PDF. Tente novamente.');
    }
}

// Função de debug
window.debugConsignacao = function() {
    console.log('=== DEBUG CONSIGNAÇÃO ===');
    console.log('Estado:', state);
    console.log('Revendedoras:', state.revendedoras);
    console.log('Vendas:', state.vendas);
    console.log('Kits:', state.kits);
    console.log('Estatísticas:', state.estatisticas);
};