// clientespraça.js
import { auth, db } from './firebaseConfig.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/9.0.0/firebase-auth.js";
import { 
    collection, getDocs, updateDoc, doc, getDoc, addDoc, deleteDoc, writeBatch, query, where 
} from "https://www.gstatic.com/firebasejs/9.0.0/firebase-firestore.js";

// --- CONFIGURAÇÕES ---
const DEFAULT_COMISSAO = 30; 

// --- ESTADO GLOBAL ---
const state = {
    user: null,
    empresaId: null,
    vendedorId: null,
    praçaId: null,
    collectionOrigin: 'praçadasemana', 
    isPracaDaSemana: false,
    
    clientes: [],
    produtos: [],       
    clienteAtual: null, 
    
    itemsAtual: [],    
    kitDocId: null,    
    kitData: null,
    
    praçaDataAcertoDefault: null,
    
    filterStatus: 'pending', 
    filterOnlySold: false,
    
    praçaNome: '',
    
    // Controle de clientes incompletos e base
    clientesIncompletosIds: new Set(),
    todosClientesBase: [], // Cache de todos os clientes da base
    clientesBaseFiltrados: [] // Resultados da busca
};

// Elementos DOM
const el = {
    loading: document.getElementById('loadingOverlay'),
    toastBox: document.getElementById('toastContainer'),
    headerBackBtn: document.getElementById('backToPracaBtn'),
    btnMap: document.getElementById('btnMapaClientes'),
    btnReports: document.getElementById('btnReports'),
    btnVerificarIncompletos: document.getElementById('btnVerificarIncompletos'),
    
    sidebar: document.getElementById('sidebarLista'),
    listaContainer: document.getElementById('clientesList'),
    filterInput: document.getElementById('filterClientInput'),
    filterClientStatus: document.getElementById('filterClientStatus'), 
    badgeCount: document.getElementById('totalClientesBadge'),
    btnAddClient: document.getElementById('addClientBtn'),
    
    emptyState: document.getElementById('emptyState'),
    detailsPanel: document.getElementById('clientDetailsPanel'),
    workspace: document.getElementById('workspace'),
    
    clientNameDisplay: document.getElementById('clientNameDisplay'),
    kitStartDate: document.getElementById('kitStartDate'), 
    clientDataAcerto: document.getElementById('clientDataAcerto'), 
    btnReceipt: document.getElementById('btnReceipt'),
    btnDeleteClient: document.getElementById('btnDeleteClient'),

    totalKit: document.getElementById('totalKitValue'),
    totalSold: document.getElementById('totalSoldValue'),
    totalPay: document.getElementById('totalToPay'),
    commissionInput: document.getElementById('commissionInput'), 
    commissionValueDisplay: document.getElementById('commissionValueDisplay'),
    
    kitsContainer: document.getElementById('kitsContainer'),
    filterSoldProducts: document.getElementById('filterSoldProducts'), 
    
    prodSearchInput: document.getElementById('productSearch'),
    prodResults: document.getElementById('productsResults'),

    modal: document.getElementById('addClientModal'),
    modalInput: document.getElementById('newClientName'),
    modalSaveBtn: document.getElementById('saveNewClient'),
    modalCloseBtn: document.querySelector('.modal-close'),
    
    receiptModal: document.getElementById('receiptModal'),
    receiptContent: document.getElementById('receiptContent'),
    printReceipt: document.getElementById('printReceipt'),
    
    editModal: document.getElementById('editClientModal'),
    btnEditClient: document.getElementById('btnEditClient'),
    closeEditModal: document.getElementById('closeEditModal'),
    saveEditClient: document.getElementById('saveEditClient'),
    incompleteClientInfo: document.getElementById('incompleteClientInfo'),
    
    // Novos elementos para busca de clientes
    buscaClienteBase: document.getElementById('buscaClienteBase'),
    btnBuscarCliente: document.getElementById('btnBuscarCliente'),
    resultadosBuscaCliente: document.getElementById('resultadosBuscaCliente')
};

// --- HELPERS ---
function normalizePrice(value) {
    if (value === null || value === undefined) return 0;
    if (typeof value === 'number') return value;
    let str = value.toString().replace(/[R$\s]/g, '').trim();
    if (str.includes(',')) str = str.replace(/\./g, '').replace(',', '.');
    return parseFloat(str) || 0;
}

function formatMoney(val) {
    return (val || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatDateTime(isoString) {
    if (!isoString) return '--/--/---- --:--';
    
    try {
        const date = new Date(isoString);
        if (isNaN(date.getTime())) {
            return isoString;
        }
        
        const dia = String(date.getDate()).padStart(2, '0');
        const mes = String(date.getMonth() + 1).padStart(2, '0');
        const ano = date.getFullYear();
        const horas = String(date.getHours()).padStart(2, '0');
        const mins = String(date.getMinutes()).padStart(2, '0');
        return `${dia}/${mes}/${ano} às ${horas}:${mins}`;
    } catch (e) {
        return isoString;
    }
}

function formatDateOnly(isoString) {
    if (!isoString) return '--/--/----';
    
    try {
        const date = new Date(isoString);
        if (isNaN(date.getTime())) return isoString;
        
        const dia = String(date.getDate()).padStart(2, '0');
        const mes = String(date.getMonth() + 1).padStart(2, '0');
        const ano = date.getFullYear();
        return `${dia}/${mes}/${ano}`;
    } catch (e) {
        return isoString;
    }
}

function showToast(msg, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    let icon = type === 'success' ? 'fa-check-circle' : 'fa-info-circle';
    if (type === 'error') icon = 'fa-exclamation-triangle';
    if (type === 'warning') icon = 'fa-exclamation-circle';
    
    toast.innerHTML = `<i class="fas ${icon}"></i> <span>${msg}</span>`;
    
    if(el.toastBox) {
        el.toastBox.appendChild(toast);
        requestAnimationFrame(() => toast.style.transform = 'translateX(0)');
        setTimeout(() => {
            toast.style.transform = 'translateX(120%)';
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    } else {
        alert(msg);
    }
}

function toggleLoading(show) {
    if(el.loading) el.loading.style.display = show ? 'flex' : 'none';
}

// =========================================
// CARREGAR TODOS OS CLIENTES DA BASE (todasclientes)
// =========================================
async function carregarTodosClientesBase() {
    if (!state.empresaId || !state.vendedorId) {
        return;
    }

    try {
        const clientesRef = collection(
            db, 
            'empresas', 
            state.empresaId, 
            'vendedores', 
            state.vendedorId, 
            'todasclientes'
        );
        
        const snapshot = await getDocs(clientesRef);
        
        state.todosClientesBase = [];
        snapshot.forEach(doc => {
            state.todosClientesBase.push({
                id: doc.id,
                ...doc.data()
            });
        });
        
        console.log(`Carregados ${state.todosClientesBase.length} clientes da base`);
        
    } catch (error) {
        console.error('Erro ao carregar clientes da base:', error);
    }
}

// =========================================
// BUSCAR CLIENTES NA BASE
// =========================================
function buscarClientesNaBase(termo) {
    if (!termo || termo.length < 2) {
        return [];
    }
    
    termo = termo.toLowerCase();
    
    return state.todosClientesBase.filter(cliente => {
        const nome = (cliente.nome || '').toLowerCase();
        const cpf = (cliente.cpf || '').toLowerCase();
        const contato1 = (cliente.contato1 || '').toLowerCase();
        const contato2 = (cliente.contato2 || '').toLowerCase();
        
        return nome.includes(termo) || 
               cpf.includes(termo) || 
               contato1.includes(termo) || 
               contato2.includes(termo);
    }).slice(0, 10); // Limitar a 10 resultados
}

// =========================================
// RENDERIZAR RESULTADOS DA BUSCA
// =========================================
function renderizarResultadosBusca(resultados) {
    if (!el.resultadosBuscaCliente) return;
    
    el.resultadosBuscaCliente.innerHTML = '';
    
    if (resultados.length === 0) {
        el.resultadosBuscaCliente.innerHTML = `
            <div style="padding: 15px; text-align: center; color: #999;">
                <i class="fas fa-search" style="font-size: 1.5rem; margin-bottom: 8px; display: block;"></i>
                Nenhum cliente encontrado
            </div>
        `;
        el.resultadosBuscaCliente.style.display = 'block';
        return;
    }
    
    resultados.forEach(cliente => {
        const div = document.createElement('div');
        div.className = 'resultado-item';
        
        const contato = cliente.contato1 || cliente.contato2 || 'Sem contato';
        const cpf = cliente.cpf || '---';
        
        div.innerHTML = `
            <div class="resultado-info">
                <div class="resultado-nome">${cliente.nome || 'Sem nome'}</div>
                <div class="resultado-detalhes">
                    <span><i class="fas fa-id-card"></i> ${cpf}</span>
                    <span><i class="fas fa-phone"></i> ${contato}</span>
                </div>
            </div>
            <div class="resultado-selecionar">
                <i class="fas fa-arrow-right"></i> Selecionar
            </div>
        `;
        
        div.addEventListener('click', () => {
            preencherFormularioComCliente(cliente);
            el.resultadosBuscaCliente.style.display = 'none';
            if (el.buscaClienteBase) el.buscaClienteBase.value = '';
        });
        
        el.resultadosBuscaCliente.appendChild(div);
    });
    
    el.resultadosBuscaCliente.style.display = 'block';
}

// =========================================
// PREENCHER FORMULÁRIO COM DADOS DO CLIENTE SELECIONADO
// =========================================
function preencherFormularioComCliente(cliente) {
    document.getElementById('editNome').value = cliente.nome || '';
    document.getElementById('editCpf').value = cliente.cpf || '';
    document.getElementById('editRg').value = cliente.rg || '000000';
    document.getElementById('editDataNasc').value = cliente.datadenasc || '';
    document.getElementById('editContato1').value = cliente.contato1 || '';
    document.getElementById('editContato2').value = cliente.contato2 || '';
    
    const endereco = cliente.endereço || {};
    document.getElementById('editRua').value = endereco.rua || '';
    document.getElementById('editNCasa').value = endereco.n_casa || '';
    document.getElementById('editBairro').value = endereco.bairro || '';
    document.getElementById('editCidade').value = endereco.cidade || cliente.cidade || 'Não informada';
    document.getElementById('editCep').value = endereco.cep || '';
    document.getElementById('editPontoRef').value = endereco.pontodereferencia || '';
    
    const coordenadas = cliente.coordenadas || {};
    document.getElementById('editLat').value = coordenadas.latitude || '';
    document.getElementById('editLng').value = coordenadas.longitude || '';
    
    showToast(`Dados de "${cliente.nome}" carregados!`, 'success');
}

// =========================================
// VERIFICAR CLIENTES INCOMPLETOS (APENAS hasKit: true)
// =========================================
async function verificarClientesIncompletos() {
    if (!state.empresaId || !state.vendedorId || !state.praçaId) {
        console.log('Dados insuficientes para verificar clientes incompletos');
        return;
    }

    toggleLoading(true);
    try {
        const clientesRef = collection(
            db, 
            'empresas', 
            state.empresaId, 
            'vendedores', 
            state.vendedorId, 
            'cobrançadasemana', 
            state.praçaId, 
            'clientes'
        );
        
        const snapshot = await getDocs(clientesRef);
        
        const clientesIncompletos = [];
        state.clientesIncompletosIds.clear();
        
        snapshot.forEach(doc => {
            const data = doc.data();
            const campos = Object.keys(data);
            
            // Verifica se o documento tem apenas 'hasKit' (e opcionalmente 'id')
            const temApenasHasKit = campos.length === 1 && campos[0] === 'hasKit' && data.hasKit === true;
            const temHasKitEId = campos.length === 2 && 
                                 campos.includes('hasKit') && 
                                 campos.includes('id') && 
                                 data.hasKit === true;
            
            if (temApenasHasKit || temHasKitEId) {
                clientesIncompletos.push({
                    id: doc.id,
                    ...data
                });
                state.clientesIncompletosIds.add(doc.id);
            }
        });
        
        if (clientesIncompletos.length > 0) {
            console.log(`Encontrados ${clientesIncompletos.length} clientes com cadastro incompleto`);
            mostrarNotificacaoClientesIncompletos(clientesIncompletos.length);
            adicionarBadgeClientesIncompletos(clientesIncompletos.length);
            
            // Atualizar a lista para destacar os incompletos
            renderClientsList();
        } else {
            console.log('Nenhum cliente com cadastro incompleto encontrado');
        }
        
    } catch (error) {
        console.error('Erro ao verificar clientes incompletos:', error);
    } finally {
        toggleLoading(false);
    }
}

// =========================================
// MOSTRAR NOTIFICAÇÃO DE CLIENTES INCOMPLETOS
// =========================================
function mostrarNotificacaoClientesIncompletos(quantidade) {
    const notificacao = document.createElement('div');
    notificacao.className = 'toast toast-warning';
    notificacao.style.cssText = `
        background: #ffedd5;
        border-left: 4px solid #f97316;
        padding: 15px;
        margin-bottom: 10px;
        cursor: pointer;
    `;
    
    notificacao.innerHTML = `
        <div style="display: flex; align-items: center; gap: 10px;">
            <i class="fas fa-exclamation-triangle" style="color: #f97316; font-size: 1.2rem;"></i>
            <div>
                <strong style="color: #7c2d12;">${quantidade} cliente(s) com cadastro incompleto</strong>
                <p style="color: #9a3412; font-size: 0.85rem; margin-top: 5px;">
                    Clique aqui para ver
                </p>
            </div>
        </div>
    `;
    
    notificacao.addEventListener('click', () => {
        notificacao.remove();
        // Rolar para o primeiro cliente incompleto
        const primeiroIncompleto = document.querySelector('.client-item.pending-incomplete');
        if (primeiroIncompleto) {
            primeiroIncompleto.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    });
    
    el.toastBox.prepend(notificacao);
    
    setTimeout(() => {
        if (notificacao.parentNode) {
            notificacao.remove();
        }
    }, 10000);
}

// =========================================
// ADICIONAR BADGE DE CLIENTES INCOMPLETOS
// =========================================
function adicionarBadgeClientesIncompletos(quantidade) {
    const headerRow = document.querySelector('.header-row h2');
    
    if (headerRow && !document.getElementById('badgeClientesIncompletos')) {
        const badge = document.createElement('span');
        badge.id = 'badgeClientesIncompletos';
        badge.style.cssText = `
            background: #f97316;
            color: white;
            padding: 2px 8px;
            border-radius: 12px;
            font-size: 0.7rem;
            font-weight: bold;
            margin-left: 5px;
            cursor: pointer;
            animation: pulse-warning 2s infinite;
        `;
        badge.innerHTML = `${quantidade} pendente(s) <i class="fas fa-arrow-right"></i>`;
        
        badge.addEventListener('click', () => {
            // Rolar para o primeiro cliente incompleto
            const primeiroIncompleto = document.querySelector('.client-item.pending-incomplete');
            if (primeiroIncompleto) {
                primeiroIncompleto.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        });
        
        headerRow.appendChild(badge);
    }
}

// =========================================
// ABRIR MODAL PARA COMPLETAR CADASTRO (chamado pelo ícone de edição)
// =========================================
async function abrirModalCompletarCadastro() {
    if (!state.clienteAtual) {
        showToast("Nenhum cliente selecionado.", "warning");
        return;
    }
    
    const cliente = state.clienteAtual;
    
    if (el.editModal) {
        toggleLoading(true);
        
        // Limpar campos
        document.getElementById('editNome').value = '';
        document.getElementById('editCpf').value = '';
        document.getElementById('editRg').value = '000000';
        document.getElementById('editDataNasc').value = '';
        document.getElementById('editContato1').value = '';
        document.getElementById('editContato2').value = '';
        document.getElementById('editRua').value = '';
        document.getElementById('editNCasa').value = '';
        document.getElementById('editBairro').value = '';
        document.getElementById('editCidade').value = 'Não informada';
        document.getElementById('editCep').value = '';
        document.getElementById('editPontoRef').value = '';
        document.getElementById('editLat').value = '';
        document.getElementById('editLng').value = '';
        
        // Se for cliente incompleto, mostrar informação e busca
        if (state.clientesIncompletosIds.has(cliente.id)) {
            if (el.incompleteClientInfo) {
                el.incompleteClientInfo.style.display = 'flex';
            }
            
            const modalTitle = el.editModal.querySelector('h3');
            if (modalTitle) {
                modalTitle.innerHTML = '<i class="fas fa-exclamation-triangle" style="color: #f97316;"></i> Completar Cadastro do Cliente (Pendente)';
            }
            
            // Garantir que os campos de busca estejam visíveis
            if (el.buscaClienteBase) {
                el.buscaClienteBase.value = '';
                el.buscaClienteBase.focus();
            }
        } else {
            // Se for cliente já com dados, preencher com dados atuais
            if (el.incompleteClientInfo) {
                el.incompleteClientInfo.style.display = 'none';
            }
            
            document.getElementById('editNome').value = cliente.nome || '';
            document.getElementById('editCpf').value = cliente.cpf || '';
            document.getElementById('editRg').value = cliente.rg || '000000';
            document.getElementById('editDataNasc').value = cliente.datadenasc || '';
            document.getElementById('editContato1').value = cliente.contato1 || '';
            document.getElementById('editContato2').value = cliente.contato2 || '';
            
            const end = cliente.endereço || {};
            document.getElementById('editRua').value = end.rua || '';
            document.getElementById('editNCasa').value = end.n_casa || '';
            document.getElementById('editBairro').value = end.bairro || '';
            document.getElementById('editCidade').value = end.cidade || cliente.cidade || 'Não informada';
            document.getElementById('editCep').value = end.cep || '';
            document.getElementById('editPontoRef').value = end.pontodereferencia || '';
            
            const coord = cliente.coordenadas || {};
            document.getElementById('editLat').value = coord.latitude || '';
            document.getElementById('editLng').value = coord.longitude || '';
            
            const modalTitle = el.editModal.querySelector('h3');
            if (modalTitle) {
                modalTitle.innerHTML = 'Editar Dados do Cliente';
            }
        }
        
        el.editModal.style.display = 'flex';
        toggleLoading(false);
    }
}

// =========================================
// SALVAR DADOS DO CLIENTE
// =========================================
async function salvarDadosCliente() {
    if (!state.clienteAtual) return;

    const novoNome = document.getElementById('editNome').value.trim();
    
    if (!novoNome) {
        showToast("O nome do cliente é obrigatório", "warning");
        return;
    }
    
    const novosDados = {
        nome: novoNome,
        cpf: document.getElementById('editCpf').value.trim(),
        datadenasc: document.getElementById('editDataNasc').value.trim(),
        contato1: document.getElementById('editContato1').value.trim(),
        contato2: document.getElementById('editContato2').value.trim(),
        cidade: document.getElementById('editCidade').value.trim() || "Não informada",
        rg: document.getElementById('editRg')?.value?.trim() || "000000",
        endereço: {
            rua: document.getElementById('editRua').value.trim(),
            n_casa: document.getElementById('editNCasa').value.trim(),
            bairro: document.getElementById('editBairro').value.trim(),
            cidade: document.getElementById('editCidade').value.trim() || "NÃO INFORMADA",
            cep: document.getElementById('editCep').value.trim(),
            pontodereferencia: document.getElementById('editPontoRef').value.trim(),
            uf: ""
        },
        coordenadas: {
            latitude: parseFloat(document.getElementById('editLat').value) || 0,
            longitude: parseFloat(document.getElementById('editLng').value) || 0
        }
    };

    try {
        toggleLoading(true);
        
        const docRef = doc(
            db, 
            'empresas', 
            state.empresaId, 
            'vendedores', 
            state.vendedorId, 
            'cobrançadasemana', 
            state.praçaId, 
            'clientes', 
            state.clienteAtual.id
        );
        
        await updateDoc(docRef, novosDados);

        showToast("Dados salvos com sucesso!", "success");
        
        // Se era um cliente incompleto, remover da lista de incompletos
        if (state.clientesIncompletosIds.has(state.clienteAtual.id)) {
            state.clientesIncompletosIds.delete(state.clienteAtual.id);
            
            // Atualizar badge
            const badge = document.getElementById('badgeClientesIncompletos');
            if (badge) {
                const novoTotal = state.clientesIncompletosIds.size;
                if (novoTotal > 0) {
                    badge.innerHTML = `${novoTotal} pendente(s) <i class="fas fa-arrow-right"></i>`;
                } else {
                    badge.remove();
                }
            }
        }
        
        // Atualizar dados do cliente no estado
        Object.assign(state.clienteAtual, novosDados);
        
        // Atualizar nome na tela se o kit estiver aberto
        if (el.clientNameDisplay && state.clienteAtual.id === state.clienteAtual.id) {
            el.clientNameDisplay.textContent = state.clienteAtual.nome;
        }
        
        // Fechar modal
        el.editModal.style.display = 'none';
        
        // Recarregar lista de clientes
        await refreshClientsList();
        
    } catch (error) {
        console.error("Erro ao salvar dados:", error);
        showToast("Erro ao salvar dados: " + error.message, "error");
    } finally {
        toggleLoading(false);
    }
}

// =========================================
// CALCULAR TOTAIS
// =========================================
function calculateTotals() {
    if (!state.clienteAtual) return;

    let totalCarga = 0;
    let totalVendaComComissao = 0;
    let totalVendaSemComissao = 0;
    
    const comissaoPercent = parseFloat(el.commissionInput.value) || 0;

    state.itemsAtual.forEach(item => {
        const preco = normalizePrice(item.preco || item.valor);
        const qtdCarga = parseInt(item.quantidade) || 0;
        
        totalCarga += (qtdCarga * preco);
        
        if (state.clienteAtual.atendida) {
            const qtdVendida = item.venda !== undefined ? parseInt(item.venda) : qtdCarga;
            
            if (item.semComissao) {
                totalVendaSemComissao += (qtdVendida * preco);
            } else {
                totalVendaComComissao += (qtdVendida * preco);
            }
        }
    });

    const valorComissao = totalVendaComComissao * (comissaoPercent / 100);
    const aPagar = (totalVendaComComissao - valorComissao) + totalVendaSemComissao;

    el.totalKit.textContent = formatMoney(totalCarga);
    el.totalSold.textContent = formatMoney(totalVendaComComissao + totalVendaSemComissao);
    el.totalPay.textContent = formatMoney(aPagar);
    
    if(el.commissionValueDisplay) {
        el.commissionValueDisplay.textContent = formatMoney(valorComissao);
    }

    renderItemsGrid();
}

// =========================================
// RENDERIZAR ITENS DO KIT
// =========================================
function renderItemsGrid() {
    const container = el.kitsContainer;
    container.innerHTML = '';
    
    const showOnlySold = state.filterOnlySold;

    const itensFiltrados = state.itemsAtual.filter(item => {
        if (!showOnlySold) return true;
        const vendido = parseInt(item.venda) || 0;
        return vendido > 0;
    });

    if (itensFiltrados.length === 0) {
        container.innerHTML = `<div style="text-align:center; padding:30px; color:#999;">
            <i class="fas fa-box-open" style="font-size:2rem; margin-bottom:10px; display:block;"></i>
            Nenhum produto no kit. Use a barra de busca acima para adicionar produtos.
        </div>`;
        return;
    }

    itensFiltrados.forEach((item) => {
        const catalogoProd = state.produtos.find(p => p.id === item.produtoId || p.nome === item.nome) || {};

        const preco = normalizePrice(item.preco || item.valor);
        const qtdCarga = parseInt(item.quantidade) || 0;
        const qtdVenda = item.venda !== undefined ? parseInt(item.venda) : 0;
        const qtdDevolvida = Math.max(0, qtdCarga - qtdVenda);
        const totalItem = (preco * qtdVenda);

        const row = document.createElement('div');
        row.className = 'product-item'; 
        
        let icon = 'fa-tshirt';
        if (catalogoProd.categoria) {
            const cat = catalogoProd.categoria.toLowerCase();
            if (cat.includes('calc')) icon = 'fa-shoe-prints';
            else if (cat.includes('acess')) icon = 'fa-glasses';
            else if (cat.includes('casa')) icon = 'fa-home';
            else if (cat.includes('elec')) icon = 'fa-plug';
        }
        
        const semComissaoBadge = item.semComissao ? 
            '<span style="background:#fef3c7; color:#92400e; font-size:0.65rem; padding:2px 6px; border-radius:4px; margin-left:8px;">S/ Comissão</span>' : '';
        
        row.innerHTML = `
            <div class="prod-thumb" style="display:flex; align-items:center; justify-content:center; font-size:1.4rem; color:#9ca3af; background:#f3f4f6;">
                <i class="fas ${icon}"></i>
            </div>
            
            <div class="prod-details">
                <div class="prod-name">
                    ${item.nome} ${semComissaoBadge}
                </div>
                <div class="prod-price">Unit: ${formatMoney(preco)}</div>
                ${catalogoProd.codigo ? `<small style="color:#999;">Cód: ${catalogoProd.codigo}</small>` : ''}
            </div>
            
            <div class="prod-controls">
                <div class="control-group">
                    <label>Entregue</label>
                    <input type="number" class="qty-input input-entregue" value="${qtdCarga}" readonly>
                </div>
                <div class="control-group">
                    <label>Devolvido</label>
                    <input type="number" class="qty-input input-devolvido" 
                           min="0" max="${qtdCarga}" value="${qtdDevolvida}">
                </div>
            </div>
            
            <div class="prod-subtotal">
                <small>Total</small>
                <div>${formatMoney(totalItem)}</div>
            </div>

            <button class="btn-icon-soft danger btn-delete-item" title="Remover item">
                <i class="fas fa-trash"></i>
            </button>
        `;

        const inputDev = row.querySelector('.input-devolvido');
        inputDev.addEventListener('change', (e) => updateItemQuantity(item, parseInt(e.target.value)));
        
        const btnDel = row.querySelector('.btn-delete-item');
        btnDel.addEventListener('click', () => deleteItemFromKit(item));

        container.appendChild(row);
    });
}

// =========================================
// GERAR COMPROVANTE PDF
// =========================================
async function gerarComprovante() {
    if (!state.clienteAtual || !state.itemsAtual.length) {
        showToast('Nenhum item para gerar comprovante', 'warning');
        return;
    }

    toggleLoading(true);

    try {
        const { jsPDF } = window.jspdf;
        const pdfDoc = new jsPDF();
        
        const cliente = state.clienteAtual;
        const isAtendida = cliente.atendida === true; 
        
        const chkSomenteVendidos = document.getElementById('filtroSomenteVendidos');
        const mostrarSomenteVendidos = chkSomenteVendidos ? chkSomenteVendidos.checked : false;
        
        let nomeVendedor = "Vendedor(a)";
        if (state.empresaId && state.vendedorId) {
            const vendedorRef = doc(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId);
            const vendedorSnap = await getDoc(vendedorRef);
            if (vendedorSnap.exists()) {
                const vData = vendedorSnap.data();
                nomeVendedor = vData.comoserchamado || vData.nome || "Vendedor(a)";
            }
        }

        const formatarNomeCliente = (nomeCompleto) => {
            if (!nomeCompleto) return "Cliente";
            const partes = nomeCompleto.trim().split(' ');
            if (partes.length === 1) return partes[0];
            return `${partes[0]} ${partes[partes.length - 1]}`;
        };
        const nomeClienteAssinatura = formatarNomeCliente(cliente.nome);

        let itensParaMostrar = state.itemsAtual.filter(item => parseInt(item.quantidade) > 0);
        
        if (isAtendida && mostrarSomenteVendidos) {
            itensParaMostrar = itensParaMostrar.filter(item => parseInt(item.venda) > 0);
        }
        
        if (itensParaMostrar.length === 0) {
            showToast('Nenhum produto foi vendido para gerar este comprovante.', 'warning');
            return;
        }

        const comissaoPercent = parseFloat(el.commissionInput ? el.commissionInput.value : 0) || 0;
        
        let totalVendaComComissao = 0;
        let totalVendaSemComissao = 0;
        let totalPecasUnitarias = 0;
        const totalTiposProduto = itensParaMostrar.length; 

        itensParaMostrar.forEach(item => {
            const qtdDeixada = parseInt(item.quantidade) || 0;
            const qtdVendida = parseInt(item.venda) || 0;
            
            const preco = normalizePrice(item.preco || item.valor);

            if (isAtendida) {
                if (item.semComissao) {
                    totalVendaSemComissao += (qtdVendida * preco);
                } else {
                    totalVendaComComissao += (qtdVendida * preco);
                }
                totalPecasUnitarias += qtdVendida;
            } else {
                totalPecasUnitarias += qtdDeixada;
            }
        });

        const totalVendaGeral = totalVendaComComissao + totalVendaSemComissao;
        const valorComissao = totalVendaComComissao * (comissaoPercent / 100);
        const aPagar = (totalVendaComComissao - valorComissao) + totalVendaSemComissao;

        const agora = new Date();
        const dataAtual = agora.toLocaleDateString('pt-BR') + ' às ' + agora.toLocaleTimeString('pt-BR');
        
        // Cabeçalho
        pdfDoc.setFont("helvetica", "bold");
        pdfDoc.setFontSize(16);
        pdfDoc.text("REVENDA RÁPIDA", 105, 15, { align: "center" });
        
        pdfDoc.setFontSize(11);
        if (isAtendida) {
            pdfDoc.text(mostrarSomenteVendidos ? "RECIBO DE COMPRA" : "COMPROVANTE DE VENDAS E ACERTO", 105, 21, { align: "center" });
        } else {
            pdfDoc.text("COMPROVANTE DE ENTREGA DE KIT", 105, 21, { align: "center" });
        }
        
        pdfDoc.setFillColor(248, 249, 250);
        pdfDoc.setDrawColor(220, 220, 220);
        pdfDoc.roundedRect(14, 25, 182, 26, 2, 2, 'FD');
        
        pdfDoc.setFontSize(8.5);
        pdfDoc.setFont("helvetica", "bold");
        pdfDoc.text("Cliente:", 18, 31);
        pdfDoc.setFont("helvetica", "normal");
        pdfDoc.text(cliente.nome || "Não informado", 33, 31);

        pdfDoc.setFont("helvetica", "bold");
        pdfDoc.text("Vendedor(a):", 105, 31);
        pdfDoc.setFont("helvetica", "normal");
        pdfDoc.text(nomeVendedor, 128, 31); 
        
        pdfDoc.setFont("helvetica", "bold");
        pdfDoc.text("Data do Kit:", 18, 38);
        pdfDoc.setFont("helvetica", "normal");
        pdfDoc.text(el.kitStartDate ? el.kitStartDate.textContent : "--/--/----", 38, 38);
        
        pdfDoc.setFont("helvetica", "bold");
        pdfDoc.text("Emissão:", 105, 38);
        pdfDoc.setFont("helvetica", "normal");
        pdfDoc.text(dataAtual, 122, 38);

        pdfDoc.setFont("helvetica", "bold");
        pdfDoc.text("Tipos de Produto (Kit):", 18, 45);
        pdfDoc.setFont("helvetica", "normal");
        pdfDoc.text(String(totalTiposProduto), 54, 45);

        pdfDoc.setFont("helvetica", "bold");
        pdfDoc.text(isAtendida ? "Total de Peças Vendidas:" : "Total de Peças Entregues:", 105, 45);
        pdfDoc.setFont("helvetica", "normal");
        pdfDoc.text(String(totalPecasUnitarias), isAtendida ? 146 : 149, 45);
        
        // Tabela
        let y = 56;
        pdfDoc.setFillColor(198, 172, 143); 
        pdfDoc.rect(14, y, 182, 8, 'F');
        
        pdfDoc.setTextColor(255, 255, 255);
        pdfDoc.setFont("helvetica", "bold");
        pdfDoc.setFontSize(8);
        pdfDoc.text("Produto", 18, y + 5.5);
        
        if (isAtendida) {
            if (mostrarSomenteVendidos) {
                pdfDoc.text("Qtd Vendida", 115, y + 5.5, { align: "center" });
            } else {
                pdfDoc.text("Carga", 95, y + 5.5, { align: "center" });
                pdfDoc.text("Dev.", 115, y + 5.5, { align: "center" });
                pdfDoc.text("Vend.", 135, y + 5.5, { align: "center" });
            }
        } else {
            pdfDoc.text("Qtd Entregue", 115, y + 5.5, { align: "center" });
        }
        
        pdfDoc.text("Preço (R$)", 160, y + 5.5, { align: "right" });
        pdfDoc.text("Total (R$)", 192, y + 5.5, { align: "right" });
        
        pdfDoc.setTextColor(40, 40, 40);
        y += 8;
        
        // Listagem de produtos
        let rowIndex = 0;
        
        itensParaMostrar.forEach(item => {
            if (y > 270) {
                pdfDoc.addPage();
                y = 15;
            }
            
            if (rowIndex % 2 === 0) {
                pdfDoc.setFillColor(249, 250, 251);
                pdfDoc.rect(14, y, 182, 7, 'F');
            }
            
            const qtdDeixada = parseInt(item.quantidade) || 0;
            const qtdDevolvida = parseInt(item.devolucao) || 0;
            const qtdVendida = parseInt(item.venda) || 0;
            
            const preco = normalizePrice(item.preco || item.valor);
            const totalLinha = isAtendida ? (qtdVendida * preco) : (qtdDeixada * preco);
            
            const nomeDisplay = item.semComissao ? `${item.nome} (S/C)` : item.nome;
            const nomeTruncado = nomeDisplay.length > 40 ? nomeDisplay.substring(0, 37) + "..." : nomeDisplay;
            
            pdfDoc.setFont("helvetica", "normal");
            pdfDoc.setFontSize(8);
            pdfDoc.text(nomeTruncado, 18, y + 5);
            
            if (isAtendida) {
                if (mostrarSomenteVendidos) {
                    pdfDoc.text(String(qtdVendida), 115, y + 5, { align: "center" });
                } else {
                    pdfDoc.text(String(qtdDeixada), 95, y + 5, { align: "center" });
                    pdfDoc.text(String(qtdDevolvida), 115, y + 5, { align: "center" });
                    pdfDoc.text(String(qtdVendida), 135, y + 5, { align: "center" });
                }
            } else {
                pdfDoc.text(String(qtdDeixada), 115, y + 5, { align: "center" });
            }
            
            pdfDoc.text(preco.toLocaleString('pt-BR', { minimumFractionDigits: 2 }), 160, y + 5, { align: "right" });
            pdfDoc.text(totalLinha.toLocaleString('pt-BR', { minimumFractionDigits: 2 }), 192, y + 5, { align: "right" });
            
            y += 7;
            rowIndex++;
        });
        
        pdfDoc.setDrawColor(200, 200, 200);
        pdfDoc.line(14, y, 196, y); 
        
        // Totais
        y += 8;
        
        if (isAtendida) {
            pdfDoc.setFontSize(9);
            pdfDoc.setFont("helvetica", "normal");
            
            pdfDoc.text("Total c/ Comissão:", 140, y, { align: "right" });
            pdfDoc.text(totalVendaComComissao.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }), 192, y, { align: "right" });
            
            y += 6;
            
            pdfDoc.text("Total s/ Comissão:", 140, y, { align: "right" });
            pdfDoc.text(totalVendaSemComissao.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }), 192, y, { align: "right" });
            
            y += 6;
            
            pdfDoc.text(`Comissão (${comissaoPercent}%):`, 140, y, { align: "right" });
            pdfDoc.text(valorComissao.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }), 192, y, { align: "right" });
            
            y += 6;
            
            pdfDoc.setFillColor(242, 244, 246);
            pdfDoc.roundedRect(120, y - 5, 76, 8, 1, 1, 'F');
            pdfDoc.setFontSize(10);
            pdfDoc.setFont("helvetica", "bold");
            pdfDoc.text("A PAGAR (LÍQUIDO):", 140, y + 1, { align: "right" });
            pdfDoc.text(aPagar.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }), 192, y + 1, { align: "right" });
        } else {
            pdfDoc.setFillColor(242, 244, 246);
            pdfDoc.roundedRect(120, y - 5, 76, 8, 1, 1, 'F');
            pdfDoc.setFontSize(10);
            pdfDoc.setFont("helvetica", "bold");
            pdfDoc.text("TOTAL EM MERCADORIA:", 145, y + 1, { align: "right" });
            pdfDoc.text(totalVendaGeral.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }), 192, y + 1, { align: "right" });
        }
        
        // Assinaturas
        y += 30;
        if (y > 275) {
            pdfDoc.addPage();
            y = 30;
        }
        
        pdfDoc.setLineWidth(0.4);
        pdfDoc.setDrawColor(30, 30, 30);
        
        pdfDoc.line(20, y, 90, y);
        pdfDoc.setFontSize(9);
        pdfDoc.setFont("helvetica", "bold");
        pdfDoc.text(nomeClienteAssinatura, 55, y + 4, { align: "center" }); 
        pdfDoc.setFontSize(7);
        pdfDoc.setFont("helvetica", "normal");
        pdfDoc.setTextColor(100, 100, 100);
        pdfDoc.text("Assinatura da Cliente", 55, y + 7.5, { align: "center" });
        
        pdfDoc.setTextColor(40, 40, 40);
        pdfDoc.line(120, y, 190, y);
        pdfDoc.setFontSize(9);
        pdfDoc.setFont("helvetica", "bold");
        pdfDoc.text(nomeVendedor, 155, y + 4, { align: "center" }); 
        pdfDoc.setFontSize(7);
        pdfDoc.setFont("helvetica", "normal");
        pdfDoc.setTextColor(100, 100, 100);
        pdfDoc.text("Assinatura do Vendedor", 155, y + 7.5, { align: "center" });
        
        let tipoRelatorio = isAtendida ? "Acerto" : "Kit_Entregue";
        if (isAtendida && mostrarSomenteVendidos) tipoRelatorio = "Recibo_Compra";
        const nomeArquivoSeguro = (cliente.nome || 'Cliente').replace(/[^a-zA-Z0-9]/g, '_');
        
        pdfDoc.save(`${tipoRelatorio}_${nomeArquivoSeguro}.pdf`);
        
        showToast('Comprovante gerado com sucesso!', 'success');

    } catch (error) {
        console.error("Erro ao gerar PDF:", error);
        showToast("Erro ao gerar o PDF.", "error");
    } finally {
        toggleLoading(false);
    }
}

// --- CARREGAMENTO ---
async function carregarDadosIniciais() {
    toggleLoading(true);
    try {
        const prodsSnap = await getDocs(collection(db, 'empresas', state.empresaId, 'produtos'));
        state.produtos = [];
        prodsSnap.forEach(d => state.produtos.push({ id: d.id, ...d.data() }));

        const docRef = doc(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collectionOrigin, state.praçaId);
        const snap = await getDoc(docRef);
        if (snap.exists()) {
            state.praçaDataAcertoDefault = snap.data().dataAcerto;
            if (!state.praçaNome || state.praçaNome === 'Praça') {
                state.praçaNome = snap.data().nome || snap.data().titulo || 'Praça';
            }
        }

        await refreshClientsList();
        
        // Carregar todos os clientes da base
        await carregarTodosClientesBase();
        
        // Verificar clientes incompletos após carregar dados
        setTimeout(() => {
            verificarClientesIncompletos();
        }, 1000);
        
    } catch (e) {
        console.error(e);
        showToast('Erro ao carregar dados.', 'error');
    } finally {
        toggleLoading(false);
    }
}

async function refreshClientsList() {
    const colRef = collection(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collectionOrigin, state.praçaId, 'clientes');
    const snap = await getDocs(colRef);
    
    state.clientes = [];
    snap.forEach(d => {
        const data = d.data();
        state.clientes.push({
            id: d.id,
            ...data,
            atendida: data.atendida || data.jaAtendido || false, 
            comissao: data.comissao !== undefined ? data.comissao : DEFAULT_COMISSAO,
            dataAcerto: data.dataAcerto || '',
            cobranca: data.cobranca || false,
            telefone: data.telefone || '',
            endereco: data.endereco || ''
        });
    });

    renderClientsList();
}

// --- RENDERIZAÇÃO CLIENTES ---
function renderClientsList() {
    el.listaContainer.innerHTML = '';
    const termo = el.filterInput.value.toLowerCase();
    const statusFilter = state.filterStatus;

    const filtrados = state.clientes.filter(c => {
        const matchesName = (c.nome || '').toLowerCase().includes(termo) ||
                           (c.telefone || '').includes(termo);
        let matchesStatus = true;
        if (statusFilter === 'pending') matchesStatus = !c.atendida;
        if (statusFilter === 'attended') matchesStatus = c.atendida;
        return matchesName && matchesStatus;
    });

    el.badgeCount.textContent = filtrados.length;
    
    filtrados.sort((a, b) => {
        if (a.atendida === b.atendida) return (a.nome || '').localeCompare(b.nome || '');
        return a.atendida ? 1 : -1;
    });

    filtrados.forEach(c => {
        const item = document.createElement('div');
        const isActive = state.clienteAtual && state.clienteAtual.id === c.id;
        let itemClass = `client-item ${isActive ? 'active' : ''} ${c.atendida ? 'attended' : ''}`;
        
        // Adicionar classe especial se for cliente incompleto
        if (state.clientesIncompletosIds.has(c.id)) {
            itemClass += ' pending-incomplete';
        }
        
        item.className = itemClass;
        
        const icon = c.atendida 
            ? '<i class="fas fa-check-circle" style="color:var(--success-text)"></i>' 
            : '<i class="far fa-circle"></i>';

        const tagCobranca = c.cobranca 
            ? `<span style="background:#fee2e2; color:#b91c1c; padding:2px 6px; border-radius:4px; font-size:0.65rem; font-weight:700; border:1px solid #fecaca; margin-right:6px; text-transform:uppercase;">COBRANÇA</span>` 
            : '';

        const contatoIcon = c.telefone ? 
            `<i class="fab fa-whatsapp" style="color:#25D366; font-size:0.8rem; margin-left:5px;" title="${c.telefone}"></i>` : '';

        // Badge de incompleto
        const incompleteBadge = state.clientesIncompletosIds.has(c.id) ? 
            '<span class="badge-incomplete"><i class="fas fa-exclamation-triangle"></i> Incompleto</span>' : '';

        // Mostrar nome ou ID se não tiver nome
        const nomeExibicao = c.nome || `Cliente #${c.id.substring(0, 6)}`;

        item.innerHTML = `
            <div class="client-avatar">${(c.nome || '?').charAt(0).toUpperCase()}</div>
            <div class="client-info">
                <div class="client-name" style="display:flex; align-items:center; flex-wrap:wrap;">
                    ${tagCobranca}
                    ${nomeExibicao}
                    ${contatoIcon}
                    ${incompleteBadge}
                </div>
                <div class="client-meta">
                    ${icon} ${c.atendida ? 'Atendido' : 'Pendente'}
                    ${c.dataAcerto ? ` | Acerto: ${formatDateOnly(c.dataAcerto)}` : ''}
                </div>
            </div>
            <i class="fas fa-chevron-right" style="font-size:0.8rem; color:#ccc"></i>
        `;
        
        // Ao clicar no cliente, abre o kit (para ver os valores)
        item.addEventListener('click', (e) => {
            // Se clicou no ícone de edição, não abrir o kit
            if (e.target.closest('.btn-edit-client')) {
                return;
            }
            selectClient(c);
        });
        
        el.listaContainer.appendChild(item);
    });
}

// --- SELEÇÃO DE CLIENTE (para visualizar o kit) ---
async function selectClient(cliente) {
    state.clienteAtual = cliente;
    state.itemsAtual = [];
    state.kitDocId = null;
    state.kitData = null;

    renderClientsList(); 

    el.emptyState.style.display = 'none';
    el.detailsPanel.style.display = 'flex';
    if(window.innerWidth <= 768 && el.workspace) el.workspace.classList.add('active');

    el.clientNameDisplay.textContent = cliente.nome || `Cliente #${cliente.id.substring(0, 6)}`;
    
    if(el.kitStartDate) {
        el.kitStartDate.textContent = "Carregando...";
    }
    
    if(el.clientDataAcerto) {
        el.clientDataAcerto.value = cliente.dataAcerto || state.praçaDataAcertoDefault || '';
    }

    if(el.commissionInput) {
        el.commissionInput.value = cliente.comissao || DEFAULT_COMISSAO;
    }

    await loadKitsFromSubcollection(cliente.id);
}

async function loadKitsFromSubcollection(cid) {
    toggleLoading(true);
    el.kitsContainer.innerHTML = ''; 
    
    try {
        const kitsRef = collection(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collectionOrigin, state.praçaId, 'clientes', cid, 'kits');
        const snap = await getDocs(kitsRef);
        
        state.itemsAtual = [];
        state.kitData = null;
        
        if (!snap.empty) {
            const docKit = snap.docs[0];
            state.kitDocId = docKit.id; 
            state.kitData = docKit.data();
            
            const produtosRaw = state.kitData.produtos || [];
            state.itemsAtual = Array.isArray(produtosRaw) ? produtosRaw : Object.values(produtosRaw);

            if(el.kitStartDate) {
                const dataInicio = state.kitData.dataInicio || state.kitData.criadoEm;
                
                if (dataInicio) {
                    el.kitStartDate.textContent = formatDateTime(dataInicio);
                } else {
                    el.kitStartDate.textContent = 'Data não disponível';
                }
            }
            
            // Calcular totais mesmo para cliente incompleto
            calculateTotals();
            
        } else {
            const dataAtual = new Date().toISOString();
            const novoKit = {
                dataInicio: dataAtual,
                nome: "Pedido Principal",
                produtos: []
            };
            
            const docRef = await addDoc(kitsRef, novoKit);
            state.kitDocId = docRef.id;
            state.kitData = novoKit;
            state.itemsAtual = [];
            
            if(el.kitStartDate) {
                el.kitStartDate.textContent = formatDateTime(dataAtual);
            }
            
            calculateTotals();
        }

    } catch(e) {
        console.error('Erro detalhado ao carregar produtos:', e);
        showToast("Erro ao carregar produtos.", "error");
        if(el.kitStartDate) {
            el.kitStartDate.textContent = "Erro ao carregar";
        }
    } finally {
        toggleLoading(false);
    }
}

// --- SALVAMENTO E ATUALIZAÇÃO DO KIT ---
async function updateItemQuantity(item, novaQtdDevolvida) {
    const qtdCarga = parseInt(item.quantidade) || 0;
    if (isNaN(novaQtdDevolvida) || novaQtdDevolvida < 0) novaQtdDevolvida = 0;
    if (novaQtdDevolvida > qtdCarga) novaQtdDevolvida = qtdCarga;

    item.venda = qtdCarga - novaQtdDevolvida;
    
    if(!state.clienteAtual.atendida) {
        state.clienteAtual.atendida = true;
    }

    calculateTotals(); 
    await saveKitChanges();
}

async function saveKitChanges() {
    if (!state.kitDocId || !state.clienteAtual) return;
    try {
        const batch = writeBatch(db);
        
        const kitRef = doc(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collectionOrigin, state.praçaId, 'clientes', state.clienteAtual.id, 'kits', state.kitDocId);
        
        const kitUpdateData = { 
            produtos: state.itemsAtual 
        };
        
        if (el.clientDataAcerto && el.clientDataAcerto.value) {
            kitUpdateData.dataAcerto = el.clientDataAcerto.value;
        }
        
        batch.update(kitRef, kitUpdateData);

        const clientRef = doc(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collectionOrigin, state.praçaId, 'clientes', state.clienteAtual.id);
        const updateData = { 
            atendida: true, 
            jaAtendido: true,
            comissao: parseFloat(el.commissionInput.value)
        };

        batch.update(clientRef, updateData);

        await batch.commit();
        
        if (state.kitData) {
            state.kitData.dataAcerto = el.clientDataAcerto.value;
        }
        
        renderClientsList(); 
    } catch (err) {
        console.error(err);
        showToast("Erro ao salvar.", "error");
    }
}

async function deleteItemFromKit(itemParaRemover) {
    if(!confirm(`Remover "${itemParaRemover.nome}" do kit?`)) return;
    state.itemsAtual = state.itemsAtual.filter(i => i !== itemParaRemover);
    calculateTotals();
    await saveKitChanges();
    showToast("Item removido.", "success");
}

async function addItemToKit(produtoCatalogo) {
    if (!state.clienteAtual) return;

    const qtdStr = prompt(`Quantas unidades de "${produtoCatalogo.nome}" deseja adicionar?`, "1");
    if(qtdStr === null) return;
    
    let qtd = parseInt(qtdStr);
    if(isNaN(qtd) || qtd <= 0) {
        showToast("Quantidade inválida.", "error");
        return;
    }

    const novoItem = {
        produtoId: produtoCatalogo.id,
        nome: produtoCatalogo.nome,
        preco: normalizePrice(produtoCatalogo.preco || produtoCatalogo.valor),
        quantidade: qtd,
        venda: 0,
        semComissao: produtoCatalogo.semComissao || false
    };
    
    state.itemsAtual.push(novoItem);
    
    if (!state.kitDocId) {
        try {
            const kitsRef = collection(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collectionOrigin, state.praçaId, 'clientes', state.clienteAtual.id, 'kits');
            const docRef = await addDoc(kitsRef, {
                dataInicio: new Date().toISOString(),
                nome: "Pedido Principal",
                produtos: state.itemsAtual
            });
            state.kitDocId = docRef.id;
        } catch(e) { 
            console.error(e);
            showToast("Erro ao criar kit.", "error");
        }
    } else {
        await saveKitChanges();
    }

    calculateTotals();
    el.prodSearchInput.value = '';
    el.prodResults.style.display = 'none';
    showToast("Item adicionado!", "success");
}

async function saveCommission() {
    if(!state.clienteAtual) return;
    const newVal = parseFloat(el.commissionInput.value);
    state.clienteAtual.comissao = newVal;
    calculateTotals();
    
    try {
        const clientRef = doc(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collectionOrigin, state.praçaId, 'clientes', state.clienteAtual.id);
        await updateDoc(clientRef, { comissao: newVal });
        showToast("Comissão salva.", "success");
    } catch(e) {
        showToast("Erro ao salvar comissão.", "error");
    }
}

async function saveDateAcerto() {
    if(!state.clienteAtual) {
        showToast("Nenhum cliente selecionado.", "warning");
        return;
    }
    
    if (!state.kitDocId) {
        showToast("Nenhum kit encontrado para este cliente.", "warning");
        return;
    }
    
    const novaData = el.clientDataAcerto.value;
    const dataAntiga = state.kitData?.dataAcerto || '';
    
    if (dataAntiga === novaData) {
        return;
    }
    
    toggleLoading(true);
    
    try {
        const kitRef = doc(
            db, 
            'empresas', 
            state.empresaId, 
            'vendedores', 
            state.vendedorId, 
            state.collectionOrigin, 
            state.praçaId, 
            'clientes', 
            state.clienteAtual.id, 
            'kits', 
            state.kitDocId
        );
        
        const kitSnap = await getDoc(kitRef);
        if (!kitSnap.exists()) {
            throw new Error('Documento do kit não encontrado');
        }
        
        await updateDoc(kitRef, { 
            dataAcerto: novaData 
        });
        
        if (!state.kitData) {
            state.kitData = {};
        }
        state.kitData.dataAcerto = novaData;
        
        showToast("Data de acerto salva.", "success");
        
        renderClientsList();
        
    } catch(e) {
        console.error("Erro detalhado ao salvar data:", e);
        showToast("Erro ao salvar data: " + e.message, "error");
        el.clientDataAcerto.value = dataAntiga;
    } finally {
        toggleLoading(false);
    }
}

// --- BUSCA DE PRODUTOS ---
function setupProductSearch() {
    let searchTimeout;
    
    el.prodSearchInput.addEventListener('input', (e) => {
        clearTimeout(searchTimeout);
        const val = e.target.value.toLowerCase();
        
        if(val.length < 2) {
            el.prodResults.style.display = 'none';
            return;
        }
        
        searchTimeout = setTimeout(() => {
            const matches = state.produtos.filter(p => 
                p.nome.toLowerCase().includes(val) || 
                (p.codigo && p.codigo.toLowerCase().includes(val))
            ).slice(0, 8);
            
            el.prodResults.innerHTML = '';
            
            if (matches.length === 0) {
                const div = document.createElement('div');
                div.className = 'search-item';
                div.textContent = 'Nenhum produto encontrado';
                div.style.color = '#999';
                div.style.cursor = 'default';
                el.prodResults.appendChild(div);
            } else {
                matches.forEach(p => {
                    const div = document.createElement('div');
                    div.className = 'search-item';
                    
                    const semComissaoTag = p.semComissao ? 
                        '<span style="background:#fef3c7; color:#92400e; font-size:0.65rem; padding:2px 6px; border-radius:4px; margin-left:8px;">S/ Comissão</span>' : '';
                    
                    div.innerHTML = `
                        <div style="display:flex; justify-content:space-between; align-items:center;">
                            <span><strong>${p.nome}</strong>${semComissaoTag}</span>
                            <span style="color:var(--primary);">${formatMoney(p.preco || p.valor)}</span>
                        </div>
                        ${p.codigo ? `<small style="color:#999;">Cód: ${p.codigo}</small>` : ''}
                    `;
                    div.onclick = () => addItemToKit(p);
                    el.prodResults.appendChild(div);
                });
            }
            
            el.prodResults.style.display = 'block';
        }, 300);
    });
    
    document.addEventListener('click', (e) => {
        if(!el.prodSearchInput.contains(e.target) && !el.prodResults.contains(e.target)) {
            el.prodResults.style.display = 'none';
        }
    });
}

// --- SETUP BUSCA DE CLIENTES ---
function setupBuscaClientes() {
    if (!el.buscaClienteBase || !el.btnBuscarCliente) return;
    
    // Busca ao clicar no botão
    el.btnBuscarCliente.addEventListener('click', () => {
        const termo = el.buscaClienteBase.value.trim();
        if (termo.length < 2) {
            showToast("Digite pelo menos 2 caracteres para buscar", "warning");
            return;
        }
        
        const resultados = buscarClientesNaBase(termo);
        renderizarResultadosBusca(resultados);
    });
    
    // Busca ao pressionar Enter
    el.buscaClienteBase.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            el.btnBuscarCliente.click();
        }
    });
    
    // Fechar resultados ao clicar fora
    document.addEventListener('click', (e) => {
        if (el.resultadosBuscaCliente && 
            !el.buscaClienteBase.contains(e.target) && 
            !el.btnBuscarCliente.contains(e.target) && 
            !el.resultadosBuscaCliente.contains(e.target)) {
            el.resultadosBuscaCliente.style.display = 'none';
        }
    });
}

// --- INIT ---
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
            state.praçaId = params.get('praçaId') || params.get('id');
            state.praçaNome = params.get('nome') || 'Praça';
            const originParam = params.get('origin');
            
            if(originParam) state.collectionOrigin = originParam;
            
            state.isPracaDaSemana = state.collectionOrigin === 'praçadasemana';

            if(!state.vendedorId || !state.praçaId) {
                alert("Link inválido");
                return;
            }
            
            if (el.btnReports) {
                if (!state.isPracaDaSemana) {
                    el.btnReports.style.display = 'flex';
                    el.btnReports.classList.add('pulse-animation');
                    setTimeout(() => {
                        el.btnReports.classList.remove('pulse-animation');
                    }, 3000);
                } else {
                    el.btnReports.style.display = 'none';
                }
            }
            
            carregarDadosIniciais();
        } else {
            window.location.href = 'index.html';
        }
    });
}

// --- LISTENERS ---
function setupEventListeners() {
    if(el.headerBackBtn) el.headerBackBtn.addEventListener('click', () => {
        if(window.innerWidth <= 768 && el.workspace.classList.contains('active')) {
            el.workspace.classList.remove('active');
        } else {
            window.location.href = `praças.html?vendedorId=${state.vendedorId}`;
        }
    });

    if(el.btnVerificarIncompletos) {
        el.btnVerificarIncompletos.addEventListener('click', verificarClientesIncompletos);
    }

    if(el.btnReports) {
        el.btnReports.addEventListener('click', () => {
            if (state.isPracaDaSemana) {
                showToast('Relatórios não disponíveis para Praça da Semana', 'warning');
                return;
            }
            
            const params = new URLSearchParams({
                vendedorId: state.vendedorId,
                praçaId: state.praçaId,
                origin: state.collectionOrigin,
                nome: state.praçaNome
            });
            window.location.href = `relatorios-praca.html?${params.toString()}`;
        });
    }

    if(el.filterInput) el.filterInput.addEventListener('input', renderClientsList);
    
    if(el.filterClientStatus) el.filterClientStatus.addEventListener('change', (e) => {
        state.filterStatus = e.target.value;
        renderClientsList();
    });
    
    if(el.filterSoldProducts) el.filterSoldProducts.addEventListener('change', (e) => {
        state.filterOnlySold = e.target.checked;
        renderItemsGrid();
    });

    if(el.commissionInput) {
        el.commissionInput.addEventListener('change', saveCommission);
        let timeout;
        el.commissionInput.addEventListener('input', () => {
            clearTimeout(timeout);
            timeout = setTimeout(() => {
                calculateTotals();
            }, 500);
        });
    }
    
    if(el.clientDataAcerto) el.clientDataAcerto.addEventListener('change', saveDateAcerto);

    if(el.btnReceipt) {
        el.btnReceipt.addEventListener('click', gerarComprovante);
    }

    if(el.receiptModal) {
        const closeBtns = el.receiptModal.querySelectorAll('.modal-close');
        closeBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                el.receiptModal.style.display = 'none';
            });
        });
        
        el.receiptModal.addEventListener('click', (e) => {
            if (e.target === el.receiptModal) {
                el.receiptModal.style.display = 'none';
            }
        });
    }

    if(el.printReceipt) {
        el.printReceipt.addEventListener('click', () => {
            const printContent = el.receiptContent.innerHTML;
            const printWindow = window.open('', '_blank');
            printWindow.document.write(`
                <html>
                    <head>
                        <title>Comprovante de Venda</title>
                        <style>
                            body { font-family: 'Inter', sans-serif; padding: 20px; }
                            @media print {
                                body { padding: 0; }
                            }
                        </style>
                    </head>
                    <body>${printContent}</body>
                </html>
            `);
            printWindow.document.close();
            printWindow.focus();
            printWindow.print();
        });
    }

    if(el.btnAddClient) {
        const modal = document.getElementById('addClientModal');
        if (modal) el.btnAddClient.addEventListener('click', () => modal.style.display = 'flex');
    }
    
    if(el.modalCloseBtn) {
        el.modalCloseBtn.addEventListener('click', () => {
            const modal = document.getElementById('addClientModal');
            if (modal) {
                modal.style.display = 'none';
                if (el.modalInput) el.modalInput.value = '';
            }
        });
    }
    
    if(el.modal) {
        el.modal.addEventListener('click', (e) => {
            if (e.target === el.modal) {
                el.modal.style.display = 'none';
                if (el.modalInput) el.modalInput.value = '';
            }
        });
    }
    
    if(el.modalSaveBtn) {
        el.modalSaveBtn.addEventListener('click', async () => {
            const nome = el.modalInput.value.trim().toUpperCase();
            if(!nome) {
                showToast('Digite um nome para o cliente', 'warning');
                return;
            }
            
            toggleLoading(true);
            try {
                const novo = { 
                    nome, 
                    atendida: false, 
                    jaAtendido: false, 
                    criadoEm: new Date().toISOString(),
                    comissao: DEFAULT_COMISSAO,
                    dataAcerto: state.praçaDataAcertoDefault || '',
                    cobranca: false
                };
                
                const colRef = collection(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collectionOrigin, state.praçaId, 'clientes');
                const ref = await addDoc(colRef, novo);
                novo.id = ref.id;
                state.clientes.push(novo);
                
                const modal = document.getElementById('addClientModal');
                if (modal) modal.style.display = 'none';
                if (el.modalInput) el.modalInput.value = '';
                
                renderClientsList();
                selectClient(novo);
                showToast('Cliente criado com sucesso!', 'success');
            } catch(e) { 
                console.error(e);
                showToast('Erro ao criar cliente.', 'error'); 
            } finally { 
                toggleLoading(false); 
            }
        });
    }

    if(el.btnDeleteClient) {
        el.btnDeleteClient.addEventListener('click', async () => {
            if (!state.clienteAtual || !confirm(`Tem certeza que deseja excluir o cliente "${state.clienteAtual.nome}"?`)) return;
            
            toggleLoading(true);
            try {
                if (state.kitDocId) {
                    const kitRef = doc(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collectionOrigin, state.praçaId, 'clientes', state.clienteAtual.id, 'kits', state.kitDocId);
                    await deleteDoc(kitRef);
                }
                
                const clientRef = doc(db, 'empresas', state.empresaId, 'vendedores', state.vendedorId, state.collectionOrigin, state.praçaId, 'clientes', state.clienteAtual.id);
                await deleteDoc(clientRef);
                
                state.clientes = state.clientes.filter(c => c.id !== state.clienteAtual.id);
                state.clienteAtual = null;
                state.itemsAtual = [];
                state.kitDocId = null;
                state.kitData = null;
                
                el.detailsPanel.style.display = 'none';
                el.emptyState.style.display = 'flex';
                if(window.innerWidth <= 768) {
                    el.workspace.classList.remove('active');
                }
                
                renderClientsList();
                showToast('Cliente excluído com sucesso.', 'success');
            } catch(e) { 
                console.error(e);
                showToast('Erro ao excluir cliente.', 'error'); 
            } finally { 
                toggleLoading(false); 
            }
        });
    }

    if(el.btnMap) {
        el.btnMap.addEventListener('click', () => {
            if (state.vendedorId && state.praçaId) {
                const params = new URLSearchParams({
                    vendedorId: state.vendedorId,
                    praçaId: state.praçaId,
                    origin: state.collectionOrigin,
                    nome: state.praçaNome
                });
                window.location.href = `mapadasclientes.html?${params.toString()}`;
            } else {
                showToast('Dados da praça não disponíveis', 'warning');
            }
        });
    }

    if(el.btnEditClient) {
        el.btnEditClient.addEventListener('click', abrirModalCompletarCadastro);
    }

    if(el.closeEditModal) {
        el.closeEditModal.addEventListener('click', () => {
            el.editModal.style.display = 'none';
            if (el.incompleteClientInfo) {
                el.incompleteClientInfo.style.display = 'none';
            }
            if (el.resultadosBuscaCliente) {
                el.resultadosBuscaCliente.style.display = 'none';
            }
        });
    }

    if(el.saveEditClient) {
        el.saveEditClient.addEventListener('click', salvarDadosCliente);
    }

    // Setup da busca de clientes
    setupBuscaClientes();

    setupProductSearch();
}

// Evento para fechar modal ao clicar fora
window.addEventListener('click', (e) => {
    if (e.target === el.editModal) {
        el.editModal.style.display = 'none';
        if (el.incompleteClientInfo) {
            el.incompleteClientInfo.style.display = 'none';
        }
        if (el.resultadosBuscaCliente) {
            el.resultadosBuscaCliente.style.display = 'none';
        }
    }
});

// Atalho Ctrl+F para busca
document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault();
        if (el.prodSearchInput) {
            el.prodSearchInput.focus();
            el.prodSearchInput.select();
        }
    }
});

window.state = state;
window.refreshClientsList = refreshClientsList;