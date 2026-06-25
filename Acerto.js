// acerto.js
import { auth, db } from './firebaseConfig.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/9.0.0/firebase-auth.js";
import { 
    doc, getDoc, collection, getDocs, updateDoc, addDoc, writeBatch, setDoc 
} from "https://www.gstatic.com/firebasejs/9.0.0/firebase-firestore.js";

// =========================================
// CONTA CORRENTE DO VENDEDOR
// =========================================
const ContaCorrente = {
    
    // Buscar saldo atual do vendedor
    async getSaldo(empresaId, vendedorId) {
        try {
            const contaRef = doc(db, 'empresas', empresaId, 'vendedores', vendedorId, 'financeiro', 'contaCorrente');
            const contaSnap = await getDoc(contaRef);
            
            if (contaSnap.exists()) {
                return contaSnap.data().saldo || 0;
            }
            return 0;
        } catch (error) {
            console.error('Erro ao buscar saldo:', error);
            return 0;
        }
    },
    
    // Registrar uma transação (débito ou crédito)
    async registrarTransacao(empresaId, vendedorId, tipo, valor, descricao, referencia) {
        try {
            const contaRef = doc(db, 'empresas', empresaId, 'vendedores', vendedorId, 'financeiro', 'contaCorrente');
            const transacoesRef = collection(db, 'empresas', empresaId, 'vendedores', vendedorId, 'financeiro', 'contaCorrente', 'transacoes');
            
            // Buscar saldo atual
            const contaSnap = await getDoc(contaRef);
            let saldoAtual = 0;
            
            if (contaSnap.exists()) {
                saldoAtual = contaSnap.data().saldo || 0;
            }
            
            // Calcular novo saldo
            const novoSaldo = tipo === 'debito' 
                ? saldoAtual - valor 
                : saldoAtual + valor;
            
            // Registrar transação
            const transacao = {
                tipo,
                valor,
                saldoAnterior: saldoAtual,
                saldoPosterior: novoSaldo,
                descricao,
                referencia,
                data: new Date().toISOString(),
                status: 'concluido'
            };
            
            await addDoc(transacoesRef, transacao);
            
            // Atualizar saldo da conta
            await setDoc(contaRef, {
                saldo: novoSaldo,
                ultimaAtualizacao: new Date().toISOString()
            }, { merge: true });
            
            return {
                sucesso: true,
                novoSaldo,
                transacao
            };
            
        } catch (error) {
            console.error('Erro ao registrar transação:', error);
            return {
                sucesso: false,
                erro: error.message
            };
        }
    },
    
    // Buscar extrato do vendedor
    async getExtrato(empresaId, vendedorId, limite = 50) {
        try {
            const transacoesRef = collection(db, 'empresas', empresaId, 'vendedores', vendedorId, 'financeiro', 'contaCorrente', 'transacoes');
            const transacoesSnap = await getDocs(transacoesRef);
            
            const transacoes = [];
            transacoesSnap.forEach(doc => {
                transacoes.push({
                    id: doc.id,
                    ...doc.data()
                });
            });
            
            // Ordenar por data (mais recente primeiro)
            transacoes.sort((a, b) => new Date(b.data) - new Date(a.data));
            
            return transacoes.slice(0, limite);
            
        } catch (error) {
            console.error('Erro ao buscar extrato:', error);
            return [];
        }
    }
};

// =========================================
// STATE GLOBAL
// =========================================
const state = {
    empresaId: null,
    vendedorId: null,
    pracaId: null,
    collection: 'cobrançadasemana', // Padrão é cobrançadasemana para acerto
    
    // Configurações da Empresa (percentuais personalizáveis)
    configEmpresa: {
        comissaoEmpresa: 30, // % que a empresa recebe sobre o bruto
        comissaoVendedor: 40  // % que o vendedor recebe sobre o restante
    },
    
    // Dados carregados
    vendedor: null,
    praca: null,
    produtos: [], // Produtos da coleção /produtos/
    kitsVendidos: [], // Kits vendidos pelos clientes
    clientes: [],
    
    // Filtros
    filtros: {
        tipo: 'todos' // 'todos', 'vendidos', 'adicional'
    },
    
    // Cálculos
    totalCarga: 0,
    totalBrutoVendas: 0,
    totalBrutoVendasSemComissao: 0, // Produtos sem comissão (cliente não paga)
    totalComissaoEmpresa: 0,
    valorCompra: 0,
    totalComissaoVendedor: 0,
    totalLiquidoEmpresa: 0,
    totalDepositado: 0,
    
    // Conta Corrente
    saldoVendedor: 0,
    
    // Histórico
    historicoDepositos: []
};

// =========================================
// ELEMENTOS DOM
// =========================================
const DOM = {

    totalBrutoVendasEl: document.getElementById('totalBrutoVendas'),
    totalBrutoVendasSemComissaoEl: document.getElementById('totalBrutoVendasSemComissao'),
    comissaoEmpresaEl: document.getElementById('comissaoEmpresaEl'),
    valorCompraEl: document.getElementById('valorCompra'),
    comissaoVendedorEl: document.getElementById('comissaoVendedorEl'),
    totalLiquidoEl: document.getElementById('totalLiquido'),
    
    // NOVOS ELEMENTOS
    totalBaseSoma: document.getElementById('totalBaseSoma'),
    totalBaseDisplay: document.getElementById('totalBaseDisplay'),
    comissaoDisplay: document.getElementById('comissaoDisplay'),
    empresaRecebeDisplay: document.getElementById('empresaRecebeDisplay'),
    
    // Loading e Toast
    loadingOverlay: document.getElementById('loadingOverlay'),
    toastContainer: document.getElementById('toast-container'),
    
    // Informações da Praça
    pracaCidade: document.getElementById('pracaCidade'),
    pracaPeriodo: document.getElementById('pracaPeriodo'),
    pracaVendedor: document.getElementById('pracaVendedor'),
    totalCargaEl: document.getElementById('totalCarga'),
    badgeTipo: document.getElementById('badgeTipo'),
    
    // Configurações de Comissão
    comissaoEmpresaInput: document.getElementById('comissaoEmpresa'),
    comissaoVendedorInput: document.getElementById('comissaoVendedor'),
    btnAplicarComissao: document.getElementById('btnAplicarComissao'),
    
    // Conta Corrente
    saldoVendedor: document.getElementById('saldoVendedor'),
    btnVerExtrato: document.getElementById('btnVerExtrato'),
    modalExtrato: document.getElementById('modalExtrato'),
    closeExtratoModal: document.getElementById('closeExtratoModal'),
    btnFecharExtrato: document.getElementById('btnFecharExtrato'),
    extratoList: document.getElementById('extratoList'),
    
    // Filtros
    filtroTodos: document.getElementById('filtroTodos'),
    filtroVendidos: document.getElementById('filtroVendidos'),
    filtroAdicional: document.getElementById('filtroAdicional'),
    
    // Stats
    totalKits: document.getElementById('totalKits'),
    totalClientes: document.getElementById('totalClientes'),
    totalProdutos: document.getElementById('totalProdutos'),
    totalItensCarga: document.getElementById('totalItensCarga'),
    
    // Tabela de Produtos
    produtosTableBody: document.getElementById('produtosTableBody'),
    emptyState: document.getElementById('emptyState'),
    
    // Cálculos
    totalBrutoVendasEl: document.getElementById('totalBrutoVendas'),
    comissaoEmpresaEl: document.getElementById('comissaoEmpresaEl'),
    valorCompraEl: document.getElementById('valorCompra'),
    comissaoVendedorEl: document.getElementById('comissaoVendedorEl'),
    totalLiquidoEl: document.getElementById('totalLiquido'),
    
    // Distribuição
    valorEmpresa: document.getElementById('valorEmpresa'),
    valorVendedor: document.getElementById('valorVendedor'),
    empresaAReceber: document.getElementById('empresaAReceber'),
    totalDepositadoEl: document.getElementById('totalDepositado'),
    
    // Depósitos
    depositoInput: document.getElementById('depositoInput'),
    btnAddDeposito: document.getElementById('btnAddDeposito'),
    historicoList: document.getElementById('historicoList'),
    
    // Botões
    btnVoltar: document.getElementById('btnVoltar'),
    btnDevolucaoTotal: document.getElementById('btnDevolucaoTotal'),
    btnFinalizarAcerto: document.getElementById('btnFinalizarAcerto'),
    btnPDFCompleto: document.getElementById('btnPDFCompleto'),
    btnPDFVendas: document.getElementById('btnPDFVendas'),
    
    // Modal
    modalConfirm: document.getElementById('modalConfirm'),
    modalConfirmBody: document.getElementById('modalConfirmBody'),
    btnConfirmar: document.getElementById('btnConfirmar'),
    btnCancelarModal: document.getElementById('btnCancelarModal'),
    closeModal: document.getElementById('closeModal')
};

// =========================================
// FUNÇÕES AUXILIARES
// =========================================
function formatarMoeda(valor) {
    return valor.toLocaleString('pt-BR', { 
        style: 'currency', 
        currency: 'BRL' 
    });
}

function formatarData(data) {
    if (!data) return '--/--/----';
    
    if (typeof data === 'string' && data.match(/^\d{4}-\d{2}-\d{2}$/)) {
        const [ano, mes, dia] = data.split('-');
        return `${dia}/${mes}/${ano}`;
    }
    
    if (data && typeof data.toDate === 'function') {
        const d = data.toDate();
        return d.toLocaleDateString('pt-BR');
    }
    
    if (typeof data === 'string' && data.includes('T')) {
        const d = new Date(data);
        return d.toLocaleDateString('pt-BR');
    }
    
    return data;
}

function normalizarPreco(valor) {
    if (!valor) return 0;
    
    // Se já for número
    if (typeof valor === 'number') return valor;
    
    // Converter para string e limpar
    let str = String(valor).trim();
    
    // Remover "R$" e espaços
    str = str.replace(/[R$\s]/g, '');
    
    // Tratar formato brasileiro (99,99)
    if (str.includes(',') && !str.includes('.')) {
        str = str.replace(',', '.');
    }
    
    // Tratar formato com ponto e vírgula (99.99,99)
    if (str.includes('.') && str.includes(',')) {
        str = str.replace(/\./g, '').replace(',', '.');
    }
    
    // Converter para float
    const preco = parseFloat(str);
    
    return isNaN(preco) ? 0 : preco;
}

function showToast(msg, type = 'info') {
    if (!DOM.toastContainer) return;
    
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    
    const icon = {
        success: 'fa-check-circle',
        error: 'fa-exclamation-triangle',
        warning: 'fa-exclamation-circle',
        info: 'fa-info-circle'
    }[type] || 'fa-info-circle';
    
    toast.innerHTML = `<i class="fas ${icon}"></i> <span>${msg}</span>`;
    DOM.toastContainer.appendChild(toast);
    
    requestAnimationFrame(() => toast.classList.add('show'));
    
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

function toggleLoading(show, msg = "Processando...") {
    if (!DOM.loadingOverlay) return;
    
    const text = DOM.loadingOverlay.querySelector('.loading-text');
    if (text) text.textContent = msg;
    
    if (show) {
        DOM.loadingOverlay.classList.add('active');
    } else {
        DOM.loadingOverlay.classList.remove('active');
    }
}

function showModalConfirm(message, onConfirm) {
    if (!DOM.modalConfirm || !DOM.modalConfirmBody) return;
    
    DOM.modalConfirmBody.innerHTML = `<p style="white-space: pre-line;">${message}</p>`;
    DOM.modalConfirm.classList.add('active');
    
    const confirmHandler = () => {
        onConfirm();
        DOM.modalConfirm.classList.remove('active');
        DOM.btnConfirmar.removeEventListener('click', confirmHandler);
    };
    
    const cancelHandler = () => {
        DOM.modalConfirm.classList.remove('active');
        DOM.btnCancelarModal.removeEventListener('click', cancelHandler);
        DOM.closeModal.removeEventListener('click', cancelHandler);
    };
    
    DOM.btnConfirmar.addEventListener('click', confirmHandler, { once: true });
    DOM.btnCancelarModal.addEventListener('click', cancelHandler, { once: true });
    DOM.closeModal.addEventListener('click', cancelHandler, { once: true });
}

// =========================================
// SALVAR DEPÓSITOS NO FIREBASE
// =========================================
async function salvarDepositosNoFirebase() {
    try {
        const pracaRef = doc(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collection, state.pracaId);
        
        await updateDoc(pracaRef, {
            historicoDepositos: state.historicoDepositos,
            totalDepositado: state.totalDepositado
        });
        
        return true;
    } catch (error) {
        console.error('Erro ao salvar depósitos:', error);
        return false;
    }
}

// =========================================
// CARREGAR DEPÓSITOS DO FIREBASE
// =========================================
async function carregarDepositos() {
    try {
        const pracaRef = doc(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collection, state.pracaId);
        const pracaSnap = await getDoc(pracaRef);
        
        if (pracaSnap.exists()) {
            const data = pracaSnap.data();
            state.historicoDepositos = data.historicoDepositos || [];
            state.totalDepositado = data.totalDepositado || 0;
        }
    } catch (error) {
        console.error('Erro ao carregar depósitos:', error);
    }
}

// =========================================
// INICIALIZAÇÃO
// =========================================
document.addEventListener('DOMContentLoaded', () => {
    initApp();
    setupEventListeners();
});

function initApp() {
    onAuthStateChanged(auth, async (user) => {
        if (user) {
            state.empresaId = user.uid;
            
            const params = new URLSearchParams(window.location.search);
            state.pracaId = params.get('praçaId');
            state.vendedorId = params.get('vendedorId');
            state.collection = params.get('origin') || 'cobrançadasemana';
            
            if (!state.pracaId || !state.vendedorId) {
                showToast('IDs não fornecidos na URL', 'error');
                setTimeout(() => window.location.href = 'praças.html', 2000);
                return;
            }
            
            await carregarConfigEmpresa();
            await carregarDados();
            await carregarDepositos();
            await carregarSaldoVendedor();
            
            // Renderizar após carregar tudo
            renderizarTudo();
            
        } else {
            window.location.href = 'index.html';
        }
    });
}

function setupEventListeners() {
    DOM.btnVoltar?.addEventListener('click', () => {
        window.history.back();
    });
    
    DOM.btnAddDeposito?.addEventListener('click', adicionarDeposito);
    
    DOM.depositoInput?.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            adicionarDeposito();
        }
    });
    
    DOM.btnAplicarComissao?.addEventListener('click', () => {
        aplicarComissaoPersonalizada();
    });
    
    // Botão Devolução Total
    DOM.btnDevolucaoTotal?.addEventListener('click', devolucaoTotal);
    
    // Filtros
    DOM.filtroTodos?.addEventListener('click', () => aplicarFiltro('todos'));
    DOM.filtroVendidos?.addEventListener('click', () => aplicarFiltro('vendidos'));
    DOM.filtroAdicional?.addEventListener('click', () => aplicarFiltro('adicional'));
    
    // Botões de PDF
    DOM.btnPDFCompleto?.addEventListener('click', () => exportarPDF('completo'));
    DOM.btnPDFVendas?.addEventListener('click', () => exportarPDF('vendidos'));
    
    // Conta Corrente
    DOM.btnVerExtrato?.addEventListener('click', mostrarExtrato);
    DOM.closeExtratoModal?.addEventListener('click', () => DOM.modalExtrato.classList.remove('active'));
    DOM.btnFecharExtrato?.addEventListener('click', () => DOM.modalExtrato.classList.remove('active'));
    
    DOM.btnFinalizarAcerto?.addEventListener('click', () => {
        const saldoRestante = state.totalLiquidoEmpresa - state.totalDepositado;
        
        showModalConfirm(
            `📊 **RESUMO DO ACERTO**\n\n` +
            `💰 **Valores Brutos:**\n` +
            `• Total Vendas (c/ comissão): ${formatarMoeda(state.totalBrutoVendas)}\n` +
            `• Total Vendas (s/ comissão): ${formatarMoeda(state.totalBrutoVendasSemComissao)}\n` +
            `• Total Geral: ${formatarMoeda(state.totalBrutoVendas + state.totalBrutoVendasSemComissao)}\n\n` +
            `🏢 **Acerto com Empresa:**\n` +
            `• Comissão da Cliente: ${formatarMoeda(state.totalComissaoEmpresa)}\n` +
            `• Valor para Compra: ${formatarMoeda(state.valorCompra)}\n` +
            `• Comissão Vendedor: ${formatarMoeda(state.totalComissaoVendedor)}\n` +
            `• Empresa Recebe: ${formatarMoeda(state.totalLiquidoEmpresa)}\n\n` +
            `💵 **Depósitos:**\n` +
            `• Total Depositado: ${formatarMoeda(state.totalDepositado)}\n` +
            `• Saldo Restante: ${formatarMoeda(saldoRestante)}\n\n` +
            `💰 **Conta Corrente:**\n` +
            `• Saldo Atual: ${formatarMoeda(state.saldoVendedor)}\n` +
            `• Saldo após acerto: ${formatarMoeda(saldoRestante > 0 ? state.saldoVendedor - saldoRestante : state.saldoVendedor + Math.abs(saldoRestante))}\n\n` +
            `Esta ação não poderá ser desfeita!`,
            finalizarAcerto
        );
    });
}

// =========================================
// CARREGAR SALDO DO VENDEDOR
// =========================================
async function carregarSaldoVendedor() {
    state.saldoVendedor = await ContaCorrente.getSaldo(state.empresaId, state.vendedorId);
    if (DOM.saldoVendedor) {
        DOM.saldoVendedor.textContent = formatarMoeda(Math.abs(state.saldoVendedor));
        
        if (state.saldoVendedor > 0) {
            DOM.saldoVendedor.style.color = 'var(--danger)'; // Débito (deve)
            DOM.saldoVendedor.innerHTML = `- ${formatarMoeda(state.saldoVendedor)}`;
        } else if (state.saldoVendedor < 0) {
            DOM.saldoVendedor.style.color = 'var(--success)'; // Crédito (tem a receber)
            DOM.saldoVendedor.innerHTML = `+ ${formatarMoeda(Math.abs(state.saldoVendedor))}`;
        } else {
            DOM.saldoVendedor.style.color = 'var(--text-main)';
            DOM.saldoVendedor.innerHTML = formatarMoeda(0);
        }
    }
}

// =========================================
// MOSTRAR EXTRATO
// =========================================
async function mostrarExtrato() {
    const extrato = await ContaCorrente.getExtrato(state.empresaId, state.vendedorId);
    const container = DOM.extratoList;
    
    if (!container) return;
    
    if (extrato.length === 0) {
        container.innerHTML = '<p style="text-align: center; color: var(--text-muted); padding: 20px;">Nenhuma transação encontrada.</p>';
        DOM.modalExtrato?.classList.add('active');
        return;
    }
    
    let html = '';
    extrato.forEach(trans => {
        const data = new Date(trans.data).toLocaleDateString('pt-BR');
        const tipoClass = trans.tipo === 'debito' ? 'text-danger' : 'text-success';
        const sinal = trans.tipo === 'debito' ? '-' : '+';
        
        html += `
            <div class="historico-item" style="flex-direction: column; align-items: flex-start; margin-bottom: 10px;">
                <div style="display: flex; justify-content: space-between; width: 100%;">
                    <span class="historico-data">${data}</span>
                    <span class="${tipoClass}" style="font-weight: bold;">${sinal} ${formatarMoeda(trans.valor)}</span>
                </div>
                <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 4px;">
                    ${trans.descricao}
                </div>
                <div style="display: flex; justify-content: space-between; width: 100%; font-size: 0.7rem; color: var(--text-light); margin-top: 2px;">
                    <span>Saldo ant: ${formatarMoeda(trans.saldoAnterior)}</span>
                    <span>Saldo novo: ${formatarMoeda(trans.saldoPosterior)}</span>
                </div>
            </div>
        `;
    });
    
    container.innerHTML = html;
    DOM.modalExtrato?.classList.add('active');
}

// =========================================
// APLICAR FILTROS
// =========================================
function aplicarFiltro(tipo) {
    state.filtros.tipo = tipo;
    
    // Atualizar classes dos botões
    [DOM.filtroTodos, DOM.filtroVendidos, DOM.filtroAdicional].forEach(btn => {
        btn?.classList.remove('active');
    });
    
    if (tipo === 'todos') DOM.filtroTodos?.classList.add('active');
    if (tipo === 'vendidos') DOM.filtroVendidos?.classList.add('active');
    if (tipo === 'adicional') DOM.filtroAdicional?.classList.add('active');
    
    renderizarTabelaProdutos();
}

// =========================================
// CARREGAR CONFIGURAÇÕES DA EMPRESA
// =========================================
async function carregarConfigEmpresa() {
    try {
        const empresaRef = doc(db, 'empresas', state.empresaId);
        const empresaSnap = await getDoc(empresaRef);
        
        if (empresaSnap.exists()) {
            const dados = empresaSnap.data();
            
            if (dados.comissoes) {
                state.configEmpresa = {
                    comissaoEmpresa: dados.comissoes.comissaoEmpresa || 30,
                    comissaoVendedor: dados.comissoes.comissaoVendedor || 40
                };
            }
        }
        
        // Atualizar inputs
        if (DOM.comissaoEmpresaInput) {
            DOM.comissaoEmpresaInput.value = state.configEmpresa.comissaoEmpresa;
        }
        
        if (DOM.comissaoVendedorInput) {
            DOM.comissaoVendedorInput.value = state.configEmpresa.comissaoVendedor;
        }
        
    } catch (error) {
        console.error('Erro ao carregar configurações:', error);
    }
}

// =========================================
// CARREGAMENTO DE DADOS
// =========================================
async function carregarDados() {
    toggleLoading(true, "Carregando dados do acerto...");
    
    try {
        await Promise.all([
            carregarVendedor(),
            carregarPraca(),
            carregarProdutos(),
            carregarClientes(),
            carregarKitsVendidos()
        ]);
        
        // Calcular vendas baseado nas devoluções atuais
        calcularVendasPorDevolucao();
        calcularTotais();
        
    } catch (error) {
        console.error('Erro ao carregar dados:', error);
        showToast('Erro ao carregar dados: ' + error.message, 'error');
    } finally {
        toggleLoading(false);
    }
}

async function carregarVendedor() {
    const vendedorRef = doc(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId);
    const vendedorSnap = await getDoc(vendedorRef);
    
    if (vendedorSnap.exists()) {
        state.vendedor = { id: vendedorSnap.id, ...vendedorSnap.data() };
    } else {
        console.warn('Vendedor não encontrado');
    }
}

async function carregarPraca() {
    const pracaRef = doc(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collection, state.pracaId);
    const pracaSnap = await getDoc(pracaRef);
    
    if (pracaSnap.exists()) {
        state.praca = { id: pracaSnap.id, ...pracaSnap.data() };
        state.totalCarga = normalizarPreco(state.praca.totalCarga);
    } else {
        throw new Error('Praça não encontrada');
    }
}

// =========================================
// CARREGAR PRODUTOS DO CAMINHO CORRETO
// =========================================
async function carregarProdutos() {
    try {
        const produtosRef = collection(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collection, state.pracaId, 'produtos');
        const produtosSnap = await getDocs(produtosRef);
        
        state.produtos = [];
        
        produtosSnap.forEach(doc => {
            const data = doc.data();
            
            const precoNormalizado = normalizarPreco(data.preco);
            
            state.produtos.push({
                docId: doc.id,
                nome: data.nome,
                preco: precoNormalizado,
                quantidade: parseInt(data.quantidade) || 0,
                adicional: parseInt(data.adicional) || 0,
                devolucao: parseInt(data.devolucao) || 0,
                semComissao: data.semComissao === true,
            });
        });
        
        if (DOM.totalProdutos) {
            DOM.totalProdutos.textContent = state.produtos.length;
        }
        
        if (DOM.totalItensCarga) {
            const totalItens = state.produtos.reduce((acc, p) => acc + p.quantidade, 0);
            DOM.totalItensCarga.textContent = totalItens;
        }
        
        console.log('Produtos carregados com valores salvos:', state.produtos);
        
    } catch (error) {
        console.error('Erro ao carregar produtos:', error);
        showToast('Erro ao carregar produtos', 'error');
    }
}

async function carregarClientes() {
    state.clientes = [];
    
    try {
        const clientesRef = collection(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collection, state.pracaId, 'clientes');
        const clientesSnap = await getDocs(clientesRef);
        
        clientesSnap.forEach(doc => {
            const data = doc.data();
            state.clientes.push({
                id: doc.id,
                ...data
            });
        });
        
        if (DOM.totalClientes) {
            DOM.totalClientes.textContent = state.clientes.length;
        }
        
    } catch (error) {
        console.error('Erro ao carregar clientes:', error);
    }
}

async function carregarKitsVendidos() {
    state.kitsVendidos = [];
    const vendasAggregadas = {};
    
    try {
        const clientesRef = collection(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collection, state.pracaId, 'clientes');
        const clientesSnap = await getDocs(clientesRef);
        
        for (const clienteDoc of clientesSnap.docs) {
            const clienteId = clienteDoc.id;
            const kitsRef = collection(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collection, state.pracaId, 'clientes', clienteId, 'kits');
            const kitsSnap = await getDocs(kitsRef);
            
            kitsSnap.forEach(kitDoc => {
                const kitData = kitDoc.data();
                const produtosKit = kitData.produtos || [];
                
                produtosKit.forEach(produto => {
                    if (produto.venda && produto.venda > 0) {
                        const produtoNome = produto.nome;
                        
                        if (!vendasAggregadas[produtoNome]) {
                            vendasAggregadas[produtoNome] = {
                                nome: produto.nome,
                                totalVendas: 0,
                                preco: normalizarPreco(produto.preco) || 0
                            };
                        }
                        vendasAggregadas[produtoNome].totalVendas += produto.venda;
                    }
                });
            });
        }
        
        state.kitsVendidos = Object.values(vendasAggregadas);
        
        if (DOM.totalKits) {
            const totalKits = state.kitsVendidos.reduce((acc, item) => acc + item.totalVendas, 0);
            DOM.totalKits.textContent = totalKits;
        }
        
    } catch (error) {
        console.error('Erro ao carregar kits:', error);
    }
}

// =========================================
// SALVAR PRODUTO NO FIREBASE
// =========================================
async function salvarProdutoNoFirebase(produto) {
    try {
        const produtoRef = doc(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collection, state.pracaId, 'produtos', produto.docId);
        
        await updateDoc(produtoRef, {
            quantidade: produto.quantidade,
            adicional: produto.adicional,
            devolucao: produto.devolucao
        });
        
        return true;
    } catch (error) {
        console.error('Erro ao salvar produto no Firebase:', error);
        return false;
    }
}

// =========================================
// FUNÇÕES DE ATUALIZAÇÃO DOS CAMPOS
// =========================================
window.atualizarQuantidade = async function(produtoNome, valor) {
    const produto = state.produtos.find(p => p.nome === produtoNome);
    if (produto) {
        const novoValor = parseInt(valor) || 0;
        produto.quantidade = novoValor;
        
        const salvou = await salvarProdutoNoFirebase(produto);
        
        calcularVendasPorDevolucao();
        calcularTotais();
        renderizarTabelaProdutos();
        renderizarCalculos();
        renderizarDistribuicao();
        
        if (salvou) {
            showToast(`Quantidade de ${produtoNome} atualizada`, 'success');
        } else {
            showToast(`Erro ao salvar quantidade de ${produtoNome}`, 'error');
        }
    }
};

window.atualizarAdicional = async function(produtoNome, valor) {
    const produto = state.produtos.find(p => p.nome === produtoNome);
    if (produto) {
        const novoValor = parseInt(valor) || 0;
        produto.adicional = novoValor;
        
        const salvou = await salvarProdutoNoFirebase(produto);
        
        calcularVendasPorDevolucao();
        calcularTotais();
        renderizarTabelaProdutos();
        renderizarCalculos();
        renderizarDistribuicao();
        
        if (salvou) {
            showToast(`Adicional de ${produtoNome} atualizado`, 'success');
        } else {
            showToast(`Erro ao salvar adicional de ${produtoNome}`, 'error');
        }
    }
};

window.atualizarDevolucao = async function(produtoNome, valor) {
    const produto = state.produtos.find(p => p.nome === produtoNome);
    if (produto) {
        const novoValor = parseInt(valor) || 0;
        produto.devolucao = novoValor;
        
        const salvou = await salvarProdutoNoFirebase(produto);
        
        calcularVendasPorDevolucao();
        calcularTotais();
        renderizarTabelaProdutos();
        renderizarCalculos();
        renderizarDistribuicao();
        
        if (salvou) {
            showToast(`Devolução de ${produtoNome} registrada`, 'success');
        } else {
            showToast(`Erro ao salvar devolução de ${produtoNome}`, 'error');
        }
    }
};

// =========================================
// DEVOLUÇÃO TOTAL
// =========================================
async function devolucaoTotal() {
    if (!confirm('Tem certeza que deseja marcar TODOS os produtos como devolvidos? Isso irá zerar as vendas.')) {
        return;
    }
    
    toggleLoading(true, "Aplicando devolução total...");
    let sucesso = true;
    
    try {
        for (const produto of state.produtos) {
            const totalDisponivel = (produto.quantidade || 0) + (produto.adicional || 0);
            
            if (totalDisponivel > 0) {
                produto.devolucao = totalDisponivel;
                
                const salvou = await salvarProdutoNoFirebase(produto);
                if (!salvou) sucesso = false;
            }
        }
        
        if (sucesso) {
            calcularVendasPorDevolucao();
            calcularTotais();
            renderizarTabelaProdutos();
            renderizarCalculos();
            renderizarDistribuicao();
            
            showToast('Devolução total aplicada com sucesso!', 'success');
        } else {
            showToast('Alguns produtos não foram salvos corretamente', 'warning');
        }
        
    } catch (error) {
        console.error('Erro ao aplicar devolução total:', error);
        showToast('Erro ao aplicar devolução total', 'error');
    } finally {
        toggleLoading(false);
    }
}

// =========================================
// APLICAR COMISSÃO PERSONALIZADA
// =========================================
function aplicarComissaoPersonalizada() {
    const novaComissaoEmpresa = parseFloat(DOM.comissaoEmpresaInput?.value);
    const novaComissaoVendedor = parseFloat(DOM.comissaoVendedorInput?.value);
    
    if (isNaN(novaComissaoEmpresa) || isNaN(novaComissaoVendedor)) {
        showToast('Digite valores válidos para as comissões', 'error');
        return;
    }
    
    if (novaComissaoEmpresa < 0 || novaComissaoEmpresa > 100 || 
        novaComissaoVendedor < 0 || novaComissaoVendedor > 100) {
        showToast('As comissões devem estar entre 0 e 100%', 'error');
        return;
    }
    
    state.configEmpresa.comissaoEmpresa = novaComissaoEmpresa;
    state.configEmpresa.comissaoVendedor = novaComissaoVendedor;
    
    calcularTotais();
    renderizarCalculos();
    renderizarDistribuicao();
    
    showToast('Comissões aplicadas com sucesso!', 'success');
}

// =========================================
// RENDERIZAÇÃO
// =========================================
function renderizarTudo() {
    renderizarInfoPraca();
    renderizarTabelaProdutos();
    renderizarCalculos();
    renderizarDistribuicao();
    renderizarHistoricoDepositos();
}

function renderizarInfoPraca() {
    if (DOM.pracaCidade) {
        DOM.pracaCidade.textContent = state.praca?.cidade || 'Não informada';
    }
    
    if (DOM.pracaPeriodo) {
        const inicio = formatarData(state.praca?.dataInicio);
        const acerto = formatarData(state.praca?.dataAcerto);
        DOM.pracaPeriodo.textContent = `${inicio} a ${acerto}`;
    }
    
    if (DOM.pracaVendedor) {
        DOM.pracaVendedor.textContent = state.vendedor?.comoserchamado || state.vendedor?.nome || 'Vendedor não informado';
    }
    
    if (DOM.totalCargaEl) {
        DOM.totalCargaEl.textContent = formatarMoeda(state.totalCarga);
    }
    
    if (DOM.badgeTipo) {
        let texto = 'Cobrança';
        let classe = 'badge-warning';
        
        if (state.collection === 'praçadasemana') {
            texto = 'Praça da Semana';
            classe = 'badge-success';
        } else if (state.collection === 'historico') {
            texto = 'Histórico';
            classe = 'badge';
        }
        
        DOM.badgeTipo.textContent = texto;
        DOM.badgeTipo.className = `badge ${classe}`;
    }
}

// =========================================
// RENDERIZAR TABELA DE PRODUTOS COM FILTROS
// =========================================
function renderizarTabelaProdutos() {
    if (!DOM.produtosTableBody) return;
    
    DOM.produtosTableBody.innerHTML = '';
    
    if (state.produtos.length === 0) {
        if (DOM.emptyState) DOM.emptyState.style.display = 'block';
        return;
    }
    
    if (DOM.emptyState) DOM.emptyState.style.display = 'none';
    
    // Aplicar filtros
    let produtosFiltrados = [...state.produtos];
    
    switch (state.filtros.tipo) {
        case 'vendidos':
            produtosFiltrados = produtosFiltrados.filter(prod => {
                const totalDisponivel = (prod.quantidade || 0) + (prod.adicional || 0);
                const vendido = totalDisponivel - (prod.devolucao || 0);
                return vendido > 0;
            });
            break;
        case 'adicional':
            produtosFiltrados = produtosFiltrados.filter(prod => (prod.adicional || 0) > 0);
            break;
        default: // 'todos'
            break;
    }
    
    // Ordenar: produtos sem comissão por último
    produtosFiltrados.sort((a, b) => {
        if (a.semComissao && !b.semComissao) return 1;
        if (!a.semComissao && b.semComissao) return -1;
        return a.nome.localeCompare(b.nome);
    });
    
    produtosFiltrados.forEach(prod => {
        const tr = document.createElement('tr');
        
        if (prod.semComissao) {
            tr.classList.add('row-sem-comissao');
        }
        
        const totalDisponivel = (prod.quantidade || 0) + (prod.adicional || 0);
        const qtdVendida = Math.max(0, totalDisponivel - (prod.devolucao || 0));
        
        const badgeSemComissao = prod.semComissao ? 
            '<span class="badge-sem-comissao" style="margin-left: 8px;">S/ Comissão</span>' : '';
        
        tr.innerHTML = `
            <td>
                <strong>${prod.nome}</strong> ${badgeSemComissao}
            </td>
            <td class="text-center">
                <input type="number" class="qtd-input" 
                       value="${prod.quantidade || 0}" min="0" 
                       onchange="atualizarQuantidade('${prod.nome.replace(/'/g, "\\'")}', this.value)">
            </td>
            <td class="text-center">
                <input type="number" class="qtd-input input-add" 
                       value="${prod.adicional || 0}" min="0"
                       onchange="atualizarAdicional('${prod.nome.replace(/'/g, "\\'")}', this.value)">
            </td>
            <td class="text-center">
                <input type="number" class="qtd-input input-dev" 
                       value="${prod.devolucao || 0}" min="0"
                       onchange="atualizarDevolucao('${prod.nome.replace(/'/g, "\\'")}', this.value)">
            </td>
            <td class="text-center ${qtdVendida > 0 ? 'text-success' : 'text-muted'}">
                <strong>${qtdVendida}</strong>
            </td>
            <td class="text-right">${formatarMoeda(prod.preco)}</td>
            <td class="text-right"><strong>${formatarMoeda(qtdVendida * prod.preco)}</strong></td>
        `;
        
        DOM.produtosTableBody.appendChild(tr);
    });
}

// =========================================
// CALCULAR VENDAS BASEADO NAS DEVOLUÇÕES
// =========================================
function calcularVendasPorDevolucao() {
    state.kitsVendidos = [];
    
    state.produtos.forEach(prod => {
        const totalDisponivel = (prod.quantidade || 0) + (prod.adicional || 0);
        const qtdVendida = Math.max(0, totalDisponivel - (prod.devolucao || 0));
        
        if (qtdVendida > 0) {
            state.kitsVendidos.push({
                nome: prod.nome,
                totalVendas: qtdVendida,
                preco: prod.preco,
                semComissao: prod.semComissao
            });
        }
    });
    
    console.log('Vendas calculadas por devolução:', state.kitsVendidos);
}

// =========================================
// CÁLCULOS COM PERCENTUAIS PERSONALIZADOS
// =========================================
function calcularTotais() {
    const { comissaoEmpresa, comissaoVendedor } = state.configEmpresa;
    
    // Separar vendas por tipo
    const vendasComComissao = state.kitsVendidos.filter(v => !v.semComissao);
    const vendasSemComissao = state.kitsVendidos.filter(v => v.semComissao);
    
    // 1. Total Bruto de Vendas (apenas com comissão - para manter o nome "Total Bruto")
    state.totalBrutoVendas = vendasComComissao.reduce((acc, item) => {
        return acc + (item.totalVendas * item.preco);
    }, 0);
    
    // 2. Valor dos produtos SEM comissão (será exibido separadamente)
    state.totalBrutoVendasSemComissao = vendasSemComissao.reduce((acc, item) => {
        return acc + (item.totalVendas * item.preco);
    }, 0);
    
    // 3. Comissão da Empresa (sobre produtos COM comissão)
    state.totalComissaoEmpresa = state.totalBrutoVendas * (comissaoEmpresa / 100);
    
    // 4. Valor para Compra (o que sobra dos produtos COM comissão)
    state.valorCompra = state.totalBrutoVendas - state.totalComissaoEmpresa;
    
    // 5. Comissão do Vendedor (sobre TODAS as vendas - com e sem comissão)
    const totalGeralVendas = state.totalBrutoVendas + state.totalBrutoVendasSemComissao;
    state.totalComissaoVendedor = totalGeralVendas * (comissaoVendedor / 100);
    
    // 6. TOTAL EMPRESA = (valorCompra + produtos sem comissão) - comissaoVendedor
    state.totalLiquidoEmpresa = (state.valorCompra + state.totalBrutoVendasSemComissao) - state.totalComissaoVendedor;
    
    console.log('Cálculos detalhados:', {
        '1. Total Bruto (c/ comissão)': state.totalBrutoVendas,
        '2. Comissão da Cliente': state.totalComissaoEmpresa,
        '3. Valor para Compra': state.valorCompra,
        '4. Valor Produtos S/ Comissão': state.totalBrutoVendasSemComissao,
        '5. Comissão do Vendedor': state.totalComissaoVendedor,
        '6. TOTAL EMPRESA': state.totalLiquidoEmpresa
    });
}
function renderizarCalculos() {
    // 1. Total Bruto (c/ comissão)
    if (DOM.totalBrutoVendasEl) {
        DOM.totalBrutoVendasEl.textContent = formatarMoeda(state.totalBrutoVendas);
    }
    
    // 2. Comissão da Cliente
    if (DOM.comissaoEmpresaEl) {
        DOM.comissaoEmpresaEl.textContent = formatarMoeda(state.totalComissaoEmpresa);
    }
    
    // 3. Valor para Compra
    if (DOM.valorCompraEl) {
        DOM.valorCompraEl.textContent = formatarMoeda(state.valorCompra);
    }
    
    // 4. Produtos Sem Comissão
    if (DOM.totalBrutoVendasSemComissaoEl) {
        DOM.totalBrutoVendasSemComissaoEl.textContent = formatarMoeda(state.totalBrutoVendasSemComissao);
    }
    
    // 5. SOMA (Valor para Compra + Produtos S/ Comissão)
    const totalBase = state.valorCompra + state.totalBrutoVendasSemComissao;
    if (DOM.totalBaseSoma) {
        DOM.totalBaseSoma.textContent = formatarMoeda(totalBase);
    }
    
    // 6. Comissão do Vendedor
    if (DOM.comissaoVendedorEl) {
        DOM.comissaoVendedorEl.textContent = formatarMoeda(state.totalComissaoVendedor);
    }
    
    // 7. TOTAL EMPRESA
    if (DOM.totalLiquidoEl) {
        DOM.totalLiquidoEl.textContent = formatarMoeda(state.totalLiquidoEmpresa);
    }
    
    // 8. Atualizar os displays comparativos
    if (DOM.totalBaseDisplay) {
        DOM.totalBaseDisplay.textContent = formatarMoeda(totalBase);
    }
    
    if (DOM.comissaoDisplay) {
        DOM.comissaoDisplay.textContent = formatarMoeda(state.totalComissaoVendedor);
    }
    
    if (DOM.empresaRecebeDisplay) {
        DOM.empresaRecebeDisplay.textContent = formatarMoeda(state.totalLiquidoEmpresa);
    }
}
function renderizarDistribuicao() {
    if (DOM.valorEmpresa) {
        DOM.valorEmpresa.textContent = formatarMoeda(state.totalLiquidoEmpresa);
    }
    
    if (DOM.valorVendedor) {
        DOM.valorVendedor.textContent = formatarMoeda(state.totalComissaoVendedor);
    }
    
    const saldoRestante = state.totalLiquidoEmpresa - state.totalDepositado;
    
    if (DOM.empresaAReceber) {
        DOM.empresaAReceber.textContent = formatarMoeda(saldoRestante);
    }
    
    if (DOM.totalDepositadoEl) {
        DOM.totalDepositadoEl.textContent = formatarMoeda(state.totalDepositado);
    }
}

function renderizarHistoricoDepositos() {
    if (!DOM.historicoList) return;
    
    DOM.historicoList.innerHTML = '';
    
    if (state.historicoDepositos.length === 0) {
        DOM.historicoList.innerHTML = `
            <li class="historico-item" style="justify-content: center; color: var(--text-muted);">
                Nenhum depósito registrado
            </li>
        `;
        return;
    }
    
    state.historicoDepositos.forEach(deposito => {
        const li = document.createElement('li');
        li.className = 'historico-item';
        
        const data = new Date(deposito.data).toLocaleString('pt-BR', {
            day: '2-digit',
            month: '2-digit',
            hour: '2-digit',
            minute: '2-digit'
        });
        
        li.innerHTML = `
            <span class="historico-data">${data}</span>
            <span class="historico-valor">${formatarMoeda(deposito.valor)}</span>
        `;
        
        DOM.historicoList.appendChild(li);
    });
}

// =========================================
// AÇÕES
// =========================================
async function adicionarDeposito() {
    if (!DOM.depositoInput) return;
    
    const valor = parseFloat(DOM.depositoInput.value);
    
    if (isNaN(valor) || valor <= 0) {
        showToast('Digite um valor válido para depósito', 'error');
        return;
    }
    
    const deposito = {
        valor,
        data: new Date().toISOString()
    };
    
    state.historicoDepositos.push(deposito);
    state.totalDepositado += valor;
    
    state.historicoDepositos.sort((a, b) => new Date(b.data) - new Date(a.data));
    
    // Salvar no Firebase
    await salvarDepositosNoFirebase();
    
    renderizarHistoricoDepositos();
    renderizarDistribuicao();
    
    DOM.depositoInput.value = '';
    showToast('Depósito adicionado com sucesso!', 'success');
}

// =========================================
// FINALIZAR ACERTO - VERSÃO CORRIGIDA (SEM UNDEFINED)
// =========================================
async function finalizarAcerto() {
    toggleLoading(true, "Finalizando acerto...");
    
    try {
        const batch = writeBatch(db);
        const vendedorPath = ['empresas', state.empresaId, 'vendedores', state.vendedorId];
        
        // Calcular saldo restante
        const saldoRestante = state.totalLiquidoEmpresa - state.totalDepositado;
        
        // =========================================
        // 1. COPIAR TODAS AS SUBCOLEÇÕES PARA O HISTÓRICO
        // =========================================
        
        // Copiar PRODUTOS da praça original para o histórico
        const produtosRef = collection(db, ...vendedorPath, state.collection, state.pracaId, 'produtos');
        const produtosSnap = await getDocs(produtosRef);
        
        for (const produtoDoc of produtosSnap.docs) {
            const produtoId = produtoDoc.id;
            const produtoData = produtoDoc.data();
            
            // Remover undefined e garantir valores válidos
            const produtoLimpo = {};
            Object.keys(produtoData).forEach(key => {
                if (produtoData[key] !== undefined) {
                    produtoLimpo[key] = produtoData[key];
                }
            });
            
            const produtoHistoricoRef = doc(db, ...vendedorPath, 'historico', state.pracaId, 'produtos', produtoId);
            batch.set(produtoHistoricoRef, produtoLimpo);
        }
        
        // Copiar CLIENTES e seus KITS da praça original para o histórico
        const clientesRef = collection(db, ...vendedorPath, state.collection, state.pracaId, 'clientes');
        const clientesSnap = await getDocs(clientesRef);
        
        for (const clienteDoc of clientesSnap.docs) {
            const clienteId = clienteDoc.id;
            const clienteData = clienteDoc.data();
            
            // Remover undefined do cliente
            const clienteLimpo = {};
            Object.keys(clienteData).forEach(key => {
                if (clienteData[key] !== undefined) {
                    clienteLimpo[key] = clienteData[key];
                }
            });
            
            // Criar cliente no histórico
            const clienteHistoricoRef = doc(db, ...vendedorPath, 'historico', state.pracaId, 'clientes', clienteId);
            batch.set(clienteHistoricoRef, clienteLimpo);
            
            // Copiar KITS deste cliente
            const kitsRef = collection(db, ...vendedorPath, state.collection, state.pracaId, 'clientes', clienteId, 'kits');
            const kitsSnap = await getDocs(kitsRef);
            
            for (const kitDoc of kitsSnap.docs) {
                const kitId = kitDoc.id;
                const kitData = kitDoc.data();
                
                // Remover undefined do kit
                const kitLimpo = {};
                Object.keys(kitData).forEach(key => {
                    if (kitData[key] !== undefined) {
                        kitLimpo[key] = kitData[key];
                    }
                });
                
                const kitHistoricoRef = doc(db, ...vendedorPath, 'historico', state.pracaId, 'clientes', clienteId, 'kits', kitId);
                batch.set(kitHistoricoRef, kitLimpo);
            }
        }
        
        // =========================================
        // 2. CRIAR O DOCUMENTO PRINCIPAL NO HISTÓRICO (APENAS METADADOS)
        // =========================================
        const historicoRef = doc(db, ...vendedorPath, 'historico', state.pracaId);
        
        // Garantir que state.praca existe e tem valores válidos
        const pracaData = state.praca || {};
        
        // Dados básicos da praça (sem undefined)
        const dadosHistorico = {
            // Dados originais da praça
            cidade: pracaData.cidade || '',
            dataInicio: pracaData.dataInicio || '',
            dataAcerto: pracaData.dataAcerto || '',
            totalCarga: pracaData.totalCarga || 'R$ 0,00',
            criadoEm: pracaData.criadoEm || new Date().toISOString(),
            
            // Metadados do acerto
            dataAcertoRealizado: new Date().toISOString(),
            tipoAcerto: state.collection || 'cobrançadasemana',
            
            configuracoesComissao: {
                comissaoEmpresa: state.configEmpresa?.comissaoEmpresa || 30,
                comissaoVendedor: state.configEmpresa?.comissaoVendedor || 40
            },
            
            // Estatísticas
            totalClientes: state.clientes?.length || 0,
            totalKitsVendidos: state.kitsVendidos?.reduce((acc, item) => acc + (item.totalVendas || 0), 0) || 0,
            totalProdutosCarga: state.produtos?.length || 0,
            
            // Valores calculados
            totalBrutoVendas: state.totalBrutoVendas || 0,
            totalBrutoVendasSemComissao: state.totalBrutoVendasSemComissao || 0,
            totalComissaoEmpresa: state.totalComissaoEmpresa || 0,
            valorCompra: state.valorCompra || 0,
            totalComissaoVendedor: state.totalComissaoVendedor || 0,
            totalLiquidoEmpresa: state.totalLiquidoEmpresa || 0,
            
            // Depósitos
            depositos: state.historicoDepositos || [],
            totalDepositado: state.totalDepositado || 0,
            saldoRestante: saldoRestante || 0,
            
            // Status do acerto
            statusAcerto: saldoRestante === 0 ? 'quitado' : (saldoRestante > 0 ? 'pendente' : 'credito'),
            
            finalizadoEm: new Date().toISOString(),
            finalizadoPor: 'web'
        };
        
        batch.set(historicoRef, dadosHistorico);
        
        // =========================================
        // 3. REMOVER A PRAÇA DA COLEÇÃO ORIGINAL (cobrançadasemana)
        // =========================================
        const pracaRef = doc(db, ...vendedorPath, state.collection, state.pracaId);
        batch.delete(pracaRef);
        
        // Executar todas as operações
        await batch.commit();
        
        // =========================================
        // 4. REGISTRAR NA CONTA CORRENTE (se necessário)
        // =========================================
        if (saldoRestante > 0) {
            await ContaCorrente.registrarTransacao(
                state.empresaId,
                state.vendedorId,
                'debito',
                saldoRestante,
                `Débito referente ao acerto da praça ${state.praca?.cidade || ''} (${formatarData(state.praca?.dataInicio)})`,
                {
                    pracaId: state.pracaId,
                    collection: state.collection,
                    dataAcerto: state.praca?.dataAcerto
                }
            );
        }
        
        if (saldoRestante < 0) {
            await ContaCorrente.registrarTransacao(
                state.empresaId,
                state.vendedorId,
                'credito',
                Math.abs(saldoRestante),
                `Crédito referente ao acerto da praça ${state.praca?.cidade || ''} (${formatarData(state.praca?.dataInicio)})`,
                {
                    pracaId: state.pracaId,
                    collection: state.collection,
                    dataAcerto: state.praca?.dataAcerto
                }
            );
        }
        
        let mensagem = 'Acerto finalizado com sucesso!';
        if (saldoRestante > 0) {
            mensagem = `Acerto finalizado com saldo pendente de ${formatarMoeda(saldoRestante)}. Este valor foi adicionado à conta corrente do vendedor como débito.`;
        } else if (saldoRestante < 0) {
            mensagem = `Acerto finalizado com crédito de ${formatarMoeda(Math.abs(saldoRestante))} para o vendedor. Este valor será abatido de futuros débitos.`;
        }
        
        showToast(mensagem, saldoRestante === 0 ? 'success' : (saldoRestante > 0 ? 'warning' : 'info'));
        
        setTimeout(() => {
            window.location.href = `praçadetalhes.html?id=${state.pracaId}&vendedorId=${state.vendedorId}&collection=historico`;
        }, 1500);
        
    } catch (error) {
        console.error('Erro ao finalizar acerto:', error);
        showToast('Erro ao finalizar acerto: ' + error.message, 'error');
        toggleLoading(false);
    }
}
// =========================================
// FUNÇÃO AUXILIAR: Buscar dados completos da praça
// =========================================
async function buscarDadosCompletosPraça() {
    const dados = {
        clientes: [],
        produtos: [],
        kits: []
    };
    
    try {
        // Buscar todos os clientes
        const clientesRef = collection(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collection, state.pracaId, 'clientes');
        const clientesSnap = await getDocs(clientesRef);
        
        for (const clienteDoc of clientesSnap.docs) {
            const clienteData = clienteDoc.data();
            const clienteId = clienteDoc.id;
            
            // Buscar kits deste cliente
            const kitsRef = collection(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collection, state.pracaId, 'clientes', clienteId, 'kits');
            const kitsSnap = await getDocs(kitsRef);
            
            const kits = [];
            kitsSnap.forEach(kitDoc => {
                kits.push({
                    id: kitDoc.id,
                    ...kitDoc.data()
                });
            });
            
            dados.clientes.push({
                id: clienteId,
                ...clienteData,
                kits: kits
            });
        }
        
        // Buscar todos os produtos
        const produtosRef = collection(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collection, state.pracaId, 'produtos');
        const produtosSnap = await getDocs(produtosRef);
        
        produtosSnap.forEach(produtoDoc => {
            dados.produtos.push({
                id: produtoDoc.id,
                ...produtoDoc.data()
            });
        });
        
    } catch (error) {
        console.error('Erro ao buscar dados completos:', error);
    }
    
    return dados;
}

// =========================================
// EXPORTAÇÃO PDF COM OPÇÃO DE FILTRO
// =========================================
// =========================================
// EXPORTAÇÃO PDF - VERSÃO LIMPA (SEM FUNDO PARA PRODUTOS SEM COMISSÃO)
// =========================================
async function exportarPDF(tipo = 'completo') {
    toggleLoading(true, "Gerando PDF...");
    
    try {
        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF();
        
        // Dados básicos
        const vendedorNome = state.vendedor?.comoserchamado || state.vendedor?.nome || 'Vendedor';
        const cidade = state.praca?.cidade || 'Cidade não informada';
        const dataInicio = formatarData(state.praca?.dataInicio);
        const dataAcerto = formatarData(state.praca?.dataAcerto);
        const dataGeracao = new Date().toLocaleString('pt-BR');
        
        // Filtrar produtos baseado no tipo
        let produtosParaExibir = [];
        if (tipo === 'vendidos') {
            // Apenas produtos com venda > 0
            produtosParaExibir = state.produtos.filter(prod => {
                const totalDisponivel = (prod.quantidade || 0) + (prod.adicional || 0);
                const qtdVendida = Math.max(0, totalDisponivel - (prod.devolucao || 0));
                return qtdVendida > 0;
            });
        } else {
            // Todos os produtos
            produtosParaExibir = [...state.produtos];
        }
        
        const totalProdutosExibidos = produtosParaExibir.length;
        const totalItensVendidos = produtosParaExibir.reduce((acc, prod) => {
            const totalDisponivel = (prod.quantidade || 0) + (prod.adicional || 0);
            return acc + Math.max(0, totalDisponivel - (prod.devolucao || 0));
        }, 0);
        
        // Cores - Apenas dourado e tons de cinza (SEM PRETO)
        const primaryColor = [198, 172, 143]; // Dourado
        const grayColor = [100, 100, 100]; // Cinza médio para textos
        const lightGrayColor = [180, 180, 180]; // Cinza claro para detalhes
        const darkGrayColor = [70, 70, 70]; // Cinza escuro para títulos secundários
        
        let y = 15;
        
        // =========================================
        // CABEÇALHO
        // =========================================
        
        pdf.setFontSize(22);
        pdf.setFont('helvetica', 'bold');
        pdf.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
        pdf.text('REVENDA RÁPIDA', 105, y, { align: 'center' });
        
        y += 8;
        
        pdf.setFontSize(14);
        pdf.setFont('helvetica', 'normal');
        pdf.setTextColor(grayColor[0], grayColor[1], grayColor[2]);
        pdf.text(tipo === 'vendidos' ? 'Relatório de Vendas' : 'Relatório Completo de Acerto', 105, y, { align: 'center' });
        
        y += 15;
        
        // Linha decorativa
        pdf.setDrawColor(primaryColor[0], primaryColor[1], primaryColor[2]);
        pdf.setLineWidth(0.5);
        pdf.line(20, y, 190, y);
        
        y += 10;
        
        // =========================================
        // INFORMAÇÕES PRINCIPAIS
        // =========================================
        
        pdf.setFontSize(10);
        pdf.setTextColor(darkGrayColor[0], darkGrayColor[1], darkGrayColor[2]);
        
        // Linha 1: Vendedor e Total de Produtos
        pdf.setFont('helvetica', 'bold');
        pdf.text('Vendedor(a):', 20, y);
        pdf.setFont('helvetica', 'normal');
        pdf.text(String(vendedorNome), 55, y);
        
        pdf.setFont('helvetica', 'bold');
        pdf.text('Produtos:', 120, y);
        pdf.setFont('helvetica', 'normal');
        pdf.text(String(totalProdutosExibidos), 190, y, { align: 'right' });
        y += 7;
        
        // Linha 2: Praça e Itens Vendidos
        pdf.setFont('helvetica', 'bold');
        pdf.text('Praça:', 20, y);
        pdf.setFont('helvetica', 'normal');
        pdf.text(String(cidade), 55, y);
        
        pdf.setFont('helvetica', 'bold');
        pdf.text('Itens Vendidos:', 120, y);
        pdf.setFont('helvetica', 'normal');
        pdf.text(String(totalItensVendidos), 190, y, { align: 'right' });
        y += 7;
        
        // Linha 3: Período
        pdf.setFont('helvetica', 'bold');
        pdf.text('Período:', 20, y);
        pdf.setFont('helvetica', 'normal');
        pdf.text(`${String(dataInicio)} a ${String(dataAcerto)}`, 55, y);
        
        pdf.setFont('helvetica', 'bold');
        pdf.text('Gerado em:', 120, y);
        pdf.setFont('helvetica', 'normal');
        pdf.text(String(dataGeracao), 190, y, { align: 'right' });
        
        y += 15;
        
        // =========================================
        // TABELA DE PRODUTOS
        // =========================================
        
        pdf.setFontSize(12);
        pdf.setFont('helvetica', 'bold');
        pdf.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
        pdf.text('Produtos', 20, y);
        
        y += 8;
        
        // Cabeçalho da tabela
        pdf.setFillColor(primaryColor[0], primaryColor[1], primaryColor[2]);
        pdf.rect(20, y, 170, 8, 'F');
        
        pdf.setTextColor(255, 255, 255);
        pdf.setFontSize(8);
        pdf.setFont('helvetica', 'bold');
        
        pdf.text('Produto', 24, y + 5);
        pdf.text('Qtd', 70, y + 5, { align: 'center' });
        pdf.text('Adic', 88, y + 5, { align: 'center' });
        pdf.text('Dev', 106, y + 5, { align: 'center' });
        pdf.text('Venda', 124, y + 5, { align: 'center' });
        pdf.text('Preço', 150, y + 5, { align: 'right' });
        pdf.text('Total', 185, y + 5, { align: 'right' });
        
        y += 8;
        pdf.setTextColor(darkGrayColor[0], darkGrayColor[1], darkGrayColor[2]);
        
        let rowCount = 0;
        const maxRowsPerPage = 25;
        
        const checkPageBreak = () => {
            if (rowCount >= maxRowsPerPage) {
                pdf.addPage();
                y = 20;
                rowCount = 0;
                
                // Redesenhar cabeçalho na nova página
                pdf.setFillColor(primaryColor[0], primaryColor[1], primaryColor[2]);
                pdf.rect(20, y, 170, 8, 'F');
                
                pdf.setTextColor(255, 255, 255);
                pdf.setFontSize(8);
                pdf.setFont('helvetica', 'bold');
                
                pdf.text('Produto', 24, y + 5);
                pdf.text('Qtd', 70, y + 5, { align: 'center' });
                pdf.text('Adic', 88, y + 5, { align: 'center' });
                pdf.text('Dev', 106, y + 5, { align: 'center' });
                pdf.text('Venda', 124, y + 5, { align: 'center' });
                pdf.text('Preço', 150, y + 5, { align: 'right' });
                pdf.text('Total', 185, y + 5, { align: 'right' });
                
                y += 8;
                pdf.setTextColor(darkGrayColor[0], darkGrayColor[1], darkGrayColor[2]);
            }
        };
        
        // Separar produtos com e sem comissão para melhor visualização
        const comComissao = produtosParaExibir.filter(p => !p.semComissao);
        const semComissao = produtosParaExibir.filter(p => p.semComissao);
        
        // Renderizar produtos com comissão
        comComissao.forEach(prod => {
            checkPageBreak();
            
            const totalDisponivel = (prod.quantidade || 0) + (prod.adicional || 0);
            const qtdVendida = Math.max(0, totalDisponivel - (prod.devolucao || 0));
            const total = qtdVendida * prod.preco;
            
            // Linha zebrada (cinza bem clarinho)
            if (rowCount % 2 === 0) {
                pdf.setFillColor(248, 248, 248);
                pdf.rect(20, y, 170, 6, 'F');
            }
            
            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(8);
            
            let nome = String(prod.nome);
            if (nome.length > 25) nome = nome.substring(0, 22) + '...';
            pdf.text(nome, 24, y + 4);
            
            pdf.text(String(prod.quantidade), 70, y + 4, { align: 'center' });
            pdf.text(String(prod.adicional || 0), 88, y + 4, { align: 'center' });
            pdf.text(String(prod.devolucao || 0), 106, y + 4, { align: 'center' });
            pdf.text(String(qtdVendida), 124, y + 4, { align: 'center' });
            pdf.text(String(formatarMoeda(prod.preco)), 150, y + 4, { align: 'right' });
            
            pdf.setFont('helvetica', 'bold');
            pdf.text(String(formatarMoeda(total)), 185, y + 4, { align: 'right' });
            
            y += 6;
            rowCount++;
        });
        
        // Separador para produtos sem comissão - APENAS TEXTO, SEM FUNDO
        if (semComissao.length > 0) {
            checkPageBreak();
            
            // Apenas o texto em negrito, sem fundo colorido
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(9);
            pdf.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
            pdf.text('PRODUTOS SEM COMISSÃO', 105, y + 2, { align: 'center' });
            
            y += 6;
            
            semComissao.forEach(prod => {
                checkPageBreak();
                
                const totalDisponivel = (prod.quantidade || 0) + (prod.adicional || 0);
                const qtdVendida = Math.max(0, totalDisponivel - (prod.devolucao || 0));
                const total = qtdVendida * prod.preco;
                
                // Linha zebrada continua igual
                if (rowCount % 2 === 0) {
                    pdf.setFillColor(248, 248, 248);
                    pdf.rect(20, y, 170, 6, 'F');
                }
                
                pdf.setFont('helvetica', 'normal');
                pdf.setFontSize(8);
                pdf.setTextColor(darkGrayColor[0], darkGrayColor[1], darkGrayColor[2]);
                
                let nome = String(prod.nome);
                if (nome.length > 25) nome = nome.substring(0, 22) + '...';
                pdf.text(nome, 24, y + 4);
                
                pdf.text(String(prod.quantidade), 70, y + 4, { align: 'center' });
                pdf.text(String(prod.adicional || 0), 88, y + 4, { align: 'center' });
                pdf.text(String(prod.devolucao || 0), 106, y + 4, { align: 'center' });
                pdf.text(String(qtdVendida), 124, y + 4, { align: 'center' });
                pdf.text(String(formatarMoeda(prod.preco)), 150, y + 4, { align: 'right' });
                
                pdf.setFont('helvetica', 'bold');
                pdf.text(String(formatarMoeda(total)), 185, y + 4, { align: 'right' });
                
                y += 6;
                rowCount++;
            });
        }
        
        y += 10;
        
        // =========================================
        // CÁLCULOS COMPLETOS
        // =========================================
        
        // Linha separadora
        pdf.setDrawColor(primaryColor[0], primaryColor[1], primaryColor[2]);
        pdf.setLineWidth(0.3);
        pdf.line(20, y, 190, y);
        
        y += 10;
        
        pdf.setFontSize(12);
        pdf.setFont('helvetica', 'bold');
        pdf.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
        pdf.text('Cálculos do Acerto', 20, y);
        
        y += 10;
        
        // Grid de cálculos
        const calculos = [
            { label: 'Total Bruto de Vendas:', valor: state.totalBrutoVendas + state.totalBrutoVendasSemComissao },
            { label: 'Comissão da Cliente:', valor: state.totalComissaoEmpresa },
            { label: 'Valor para Compra:', valor: state.valorCompra },
            { label: 'Comissão do Vendedor:', valor: state.totalComissaoVendedor },
            { label: '', valor: null },
            { label: 'TOTAL LÍQUIDO:', valor: state.totalLiquidoEmpresa, destaque: true }
        ];
        
        calculos.forEach(calc => {
            if (calc.label === '') {
                y += 2;
                return;
            }
            
            pdf.setFont('helvetica', calc.destaque ? 'bold' : 'normal');
            pdf.setFontSize(calc.destaque ? 11 : 10);
            pdf.setTextColor(calc.destaque ? primaryColor[0] : darkGrayColor[0], 
                           calc.destaque ? primaryColor[1] : darkGrayColor[1], 
                           calc.destaque ? primaryColor[2] : darkGrayColor[2]);
            
            pdf.text(calc.label, 20, y);
            
            if (calc.valor !== null) {
                pdf.setFont('helvetica', 'bold');
                pdf.text(String(formatarMoeda(calc.valor)), 190, y, { align: 'right' });
            }
            
            y += 7;
        });
        
        y += 5;
        
        // =========================================
        // DEPÓSITOS E SALDO
        // =========================================
        
        pdf.setDrawColor(lightGrayColor[0], lightGrayColor[1], lightGrayColor[2]);
        pdf.setLineWidth(0.2);
        pdf.line(20, y, 190, y);
        
        y += 8;
        
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(10);
        pdf.setTextColor(darkGrayColor[0], darkGrayColor[1], darkGrayColor[2]);
        pdf.text('Depósitos e Saldo', 20, y);
        
        y += 7;
        
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9);
        pdf.text('Total Depositado:', 30, y);
        pdf.setFont('helvetica', 'bold');
        pdf.text(String(formatarMoeda(state.totalDepositado)), 190, y, { align: 'right' });
        y += 6;
        
        const saldoRestante = state.totalLiquidoEmpresa - state.totalDepositado;
        
        pdf.setFont('helvetica', 'normal');
        pdf.text('Saldo do Acerto:', 30, y);
        pdf.setFont('helvetica', 'bold');
        // Usar tons de cinza em vez de cores vibrantes
        pdf.setTextColor(saldoRestante > 0 ? darkGrayColor[0] : (saldoRestante < 0 ? darkGrayColor[0] : darkGrayColor[0]));
        pdf.text(String(formatarMoeda(Math.abs(saldoRestante))), 190, y, { align: 'right' });
        y += 6;
        
        pdf.setFont('helvetica', 'normal');
        pdf.setTextColor(darkGrayColor[0], darkGrayColor[1], darkGrayColor[2]);
        pdf.text('Status:', 30, y);
        pdf.setFont('helvetica', 'bold');
        let status = saldoRestante === 0 ? 'QUITADO' : (saldoRestante > 0 ? 'PENDENTE' : 'COM CRÉDITO');
        pdf.text(status, 190, y, { align: 'right' });
        
        y += 15;
        
        // =========================================
        // CONTA CORRENTE DO VENDEDOR
        // =========================================
        
        pdf.setDrawColor(lightGrayColor[0], lightGrayColor[1], lightGrayColor[2]);
        pdf.setLineWidth(0.2);
        pdf.line(20, y, 190, y);
        
        y += 8;
        
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(10);
        pdf.setTextColor(darkGrayColor[0], darkGrayColor[1], darkGrayColor[2]);
        pdf.text('Conta Corrente do Vendedor', 20, y);
        
        y += 7;
        
        const saldoAposAcerto = saldoRestante > 0 
            ? state.saldoVendedor - saldoRestante 
            : state.saldoVendedor + Math.abs(saldoRestante);
        
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9);
        pdf.text('Saldo Anterior:', 30, y);
        pdf.setFont('helvetica', 'bold');
        pdf.text(String(formatarMoeda(Math.abs(state.saldoVendedor))), 190, y, { align: 'right' });
        y += 6;
        
        pdf.setFont('helvetica', 'normal');
        pdf.text('Movimentação:', 30, y);
        pdf.setFont('helvetica', 'bold');
        pdf.setTextColor(darkGrayColor[0], darkGrayColor[1], darkGrayColor[2]);
        const sinal = saldoRestante > 0 ? '- ' : (saldoRestante < 0 ? '+ ' : '');
        pdf.text(sinal + formatarMoeda(Math.abs(saldoRestante)), 190, y, { align: 'right' });
        y += 6;
        
        pdf.setFont('helvetica', 'normal');
        pdf.setTextColor(darkGrayColor[0], darkGrayColor[1], darkGrayColor[2]);
        pdf.text('Saldo Final:', 30, y);
        pdf.setFont('helvetica', 'bold');
        pdf.setTextColor(darkGrayColor[0], darkGrayColor[1], darkGrayColor[2]);
        const sinalFinal = saldoAposAcerto > 0 ? '- ' : (saldoAposAcerto < 0 ? '+ ' : '');
        pdf.text(sinalFinal + formatarMoeda(Math.abs(saldoAposAcerto)), 190, y, { align: 'right' });
        
        y += 15;
        
        // =========================================
        // ASSINATURAS
        // =========================================
        
        if (y > 240) {
            pdf.addPage();
            y = 30;
        }
        
        pdf.setDrawColor(lightGrayColor[0], lightGrayColor[1], lightGrayColor[2]);
        pdf.setLineWidth(0.3);
        pdf.line(30, y, 90, y);
        
        pdf.setFontSize(9);
        pdf.setFont('helvetica', 'bold');
        pdf.setTextColor(darkGrayColor[0], darkGrayColor[1], darkGrayColor[2]);
        pdf.text(String(vendedorNome), 60, y + 5, { align: 'center' });
        
        pdf.setFontSize(8);
        pdf.setFont('helvetica', 'normal');
        pdf.setTextColor(lightGrayColor[0], lightGrayColor[1], lightGrayColor[2]);
        pdf.text('Vendedor(a)', 60, y + 10, { align: 'center' });
        
        pdf.line(120, y, 180, y);
        
        pdf.setFontSize(9);
        pdf.setFont('helvetica', 'bold');
        pdf.setTextColor(darkGrayColor[0], darkGrayColor[1], darkGrayColor[2]);
        pdf.text('Empresa', 150, y + 5, { align: 'center' });
        
        pdf.setFontSize(8);
        pdf.setFont('helvetica', 'normal');
        pdf.setTextColor(lightGrayColor[0], lightGrayColor[1], lightGrayColor[2]);
        pdf.text('Responsável', 150, y + 10, { align: 'center' });
        
        y += 20;
        
        pdf.setFontSize(7);
        pdf.setFont('helvetica', 'italic');
        pdf.setTextColor(lightGrayColor[0], lightGrayColor[1], lightGrayColor[2]);
        pdf.text(`Documento gerado em ${String(dataGeracao)}`, 105, y, { align: 'center' });
        
        // =========================================
        // RODAPÉ
        // =========================================
        
        const pageCount = pdf.internal.getNumberOfPages();
        for (let i = 1; i <= pageCount; i++) {
            pdf.setPage(i);
            
            pdf.setFontSize(7);
            pdf.setFont('helvetica', 'italic');
            pdf.setTextColor(lightGrayColor[0], lightGrayColor[1], lightGrayColor[2]);
            
            pdf.text('Revenda Rápida - Sistema de Gestão', 20, 285);
            pdf.text(`Página ${String(i)} de ${String(pageCount)}`, 190, 285, { align: 'right' });
            
            const codigoDoc = `${String(cidade).replace(/\s/g, '')}_${String(dataInicio).replace(/\//g, '')}`;
            pdf.text(`Doc: ${codigoDoc}`, 105, 285, { align: 'center' });
        }
        
        const nomeArquivo = tipo === 'vendidos' 
            ? `Vendas_${String(cidade).replace(/\s/g, '_')}_${String(dataInicio).replace(/\//g, '-')}.pdf`
            : `Acerto_${String(cidade).replace(/\s/g, '_')}_${String(dataInicio).replace(/\//g, '-')}.pdf`;
        
        pdf.save(nomeArquivo);
        
        showToast('PDF gerado com sucesso!', 'success');
        
    } catch (error) {
        console.error('Erro ao gerar PDF:', error);
        showToast('Erro ao gerar PDF: ' + error.message, 'error');
    } finally {
        toggleLoading(false);
    }
}