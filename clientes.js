// clientes.js
import { auth, db } from './firebaseConfig.js';
import { 
    onAuthStateChanged 
} from "https://www.gstatic.com/firebasejs/9.0.0/firebase-auth.js";
import { 
    collection, getDocs, doc, addDoc, updateDoc, deleteDoc, query, where 
} from "https://www.gstatic.com/firebasejs/9.0.0/firebase-firestore.js";

// =========================================
// STATE GLOBAL
// =========================================
const state = {
    empresaId: null,
    todosClientes: [],
    bairrosGroups: {},
    filtroVendedor: "",
    filtroBairroKey: "",
    clienteSelecionado: null,
    vendedores: []
};

// =========================================
// ELEMENTOS DOM
// =========================================
const DOM = {
    // Sidebar
    inputBusca: document.getElementById('inputBusca'),
    selVendedores: document.getElementById('selVendedores'),
    selBairros: document.getElementById('selBairros'),
    txtContador: document.getElementById('txtContador'),
    btnLimparBusca: document.getElementById('btnLimparBusca'),
    listaClientes: document.getElementById('listaClientes'),
    statusLoading: document.getElementById('statusLoading'),
    statusEmpty: document.getElementById('statusEmpty'),
    
    // Painéis
    emptyPanel: document.getElementById('emptyPanel'),
    detailPanel: document.getElementById('detailPanel'),
    
    // View Mode
    viewAvatar: document.getElementById('viewAvatar'),
    viewNome: document.getElementById('viewNome'),
    viewCpf: document.getElementById('viewCpf'),
    viewTagBairro: document.getElementById('viewTagBairro'),
    viewNasc: document.getElementById('viewNasc'),
    viewRua: document.getElementById('viewRua'),
    viewBairro: document.getElementById('viewBairro'),
    viewCidade: document.getElementById('viewCidade'),
    viewCoords: document.getElementById('viewCoords'),
    linkZap1: document.getElementById('linkZap1'),
    btnMap: document.getElementById('btnMap'),
    viewTel2: document.getElementById('viewTel2'),
    
    // Edit Mode
    modeView: document.getElementById('modeView'),
    modeEdit: document.getElementById('modeEdit'),
    formEdit: document.getElementById('formEdit'),
    btnEditar: document.getElementById('btnEditar'),
    btnExcluir: document.getElementById('btnExcluir'),
    btnCancelarEdit: document.getElementById('btnCancelarEdit'),
    btnFecharMobile: document.getElementById('btnFecharMobile'),
    
    // Modal Novo Cliente
    modalNovo: document.getElementById('modalNovo'),
    btnAdd: document.getElementById('btnAdd'),
    btnCloseModal: document.querySelector('.btn-close-modal'),
    formNovo: document.getElementById('formNovo'),
    
    // Selects Customizados
    selVendedoresTrigger: document.querySelector('#selVendedores .select-trigger'),
    selVendedoresVal: document.querySelector('#selVendedores .val'),
    selVendedoresOptions: document.querySelector('#selVendedores .select-options'),
    
    selBairrosTrigger: document.querySelector('#selBairros .select-trigger'),
    selBairrosVal: document.querySelector('#selBairros .val'),
    selBairrosOptions: document.querySelector('#selBairros .select-options'),
};

// =========================================
// FUNÇÕES AUXILIARES
// =========================================
function formatarData(data) {
    if (!data) return '--/--/----';
    if (data.includes('-')) {
        const [ano, mes, dia] = data.split('-');
        return `${dia}/${mes}/${ano}`;
    }
    return data;
}

function formatarTelefone(tel) {
    if (!tel) return '--';
    const numeros = tel.replace(/\D/g, '');
    if (numeros.length === 11) {
        return `(${numeros.substr(0,2)}) ${numeros.substr(2,5)}-${numeros.substr(7,4)}`;
    }
    if (numeros.length === 10) {
        return `(${numeros.substr(0,2)}) ${numeros.substr(2,4)}-${numeros.substr(6,4)}`;
    }
    return tel;
}

function mostrarToast(mensagem, tipo = 'success') {
    // Implementação simples - pode ser melhorada depois
    alert(mensagem);
}

// =========================================
// DROPDOWN CUSTOMIZADO
// =========================================
function setupSelect(containerId, onChange) {
    const container = document.getElementById(containerId);
    const trigger = container.querySelector('.select-trigger');
    const valSpan = trigger.querySelector('.val');
    const optionsContainer = container.querySelector('.select-options');
    
    // Fechar todos os selects ao clicar fora
    document.addEventListener('click', (e) => {
        if (!container.contains(e.target)) {
            container.classList.remove('open');
        }
    });
    
    // Abrir/fechar ao clicar no trigger
    trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        if (trigger.classList.contains('disabled')) return;
        
        // Fecha outros selects
        document.querySelectorAll('.custom-select').forEach(s => {
            if (s.id !== containerId) s.classList.remove('open');
        });
        
        container.classList.toggle('open');
    });
    
    return {
        setOptions: (options) => {
            optionsContainer.innerHTML = '';
            options.forEach(opt => {
                const div = document.createElement('div');
                div.className = 'select-option';
                if (opt.selected) div.classList.add('selected');
                div.textContent = opt.label;
                div.dataset.value = opt.value;
                
                div.addEventListener('click', (e) => {
                    e.stopPropagation();
                    valSpan.textContent = opt.label;
                    optionsContainer.querySelectorAll('.select-option').forEach(o => o.classList.remove('selected'));
                    div.classList.add('selected');
                    container.classList.remove('open');
                    onChange(opt.value);
                });
                
                optionsContainer.appendChild(div);
            });
        },
        setDisabled: (disabled) => {
            trigger.classList.toggle('disabled', disabled);
        },
        reset: (text) => {
            valSpan.textContent = text;
        },
        getValue: () => {
            const selected = optionsContainer.querySelector('.select-option.selected');
            return selected ? selected.dataset.value : '';
        }
    };
}

// =========================================
// INICIALIZAÇÃO
// =========================================
document.addEventListener('DOMContentLoaded', () => {
    onAuthStateChanged(auth, async (user) => {
        if (user) {
            state.empresaId = user.uid;
            await carregarVendedores();
            await carregarClientes();
            setupEventListeners();
        } else {
            window.location.href = 'index.html';
        }
    });
});

// =========================================
// CONFIGURAÇÃO DOS EVENT LISTENERS
// =========================================
function setupEventListeners() {
    // Busca
    DOM.inputBusca.addEventListener('input', () => {
        DOM.btnLimparBusca.style.display = DOM.inputBusca.value ? 'block' : 'none';
        renderizarLista();
    });
    
    DOM.btnLimparBusca.addEventListener('click', () => {
        DOM.inputBusca.value = '';
        DOM.btnLimparBusca.style.display = 'none';
        renderizarLista();
    });
    
    // Botão Adicionar
    DOM.btnAdd.addEventListener('click', () => {
        DOM.modalNovo.classList.add('open');
    });
    
    // Fechar Modal
    DOM.btnCloseModal.addEventListener('click', () => {
        DOM.modalNovo.classList.remove('open');
        DOM.formNovo.reset();
    });
    
    // Fechar Mobile
    DOM.btnFecharMobile.addEventListener('click', () => {
        DOM.detailPanel.style.display = 'none';
        DOM.emptyPanel.style.display = 'flex';
    });
    
    // Botões de Ação
    DOM.btnEditar.addEventListener('click', () => toggleEditMode(true));
    DOM.btnCancelarEdit.addEventListener('click', () => toggleEditMode(false));
    DOM.btnExcluir.addEventListener('click', excluirCliente);
    
    // Forms
    DOM.formEdit.addEventListener('submit', salvarEdicao);
    DOM.formNovo.addEventListener('submit', criarCliente);
}

// =========================================
// CARREGAR VENDEDORES
// =========================================
async function carregarVendedores() {
    try {
        const snap = await getDocs(collection(db, 'empresas', state.empresaId, 'vendedores'));
        state.vendedores = [];
        
        const options = [{ label: 'Todos os Vendedores', value: '', selected: true }];
        
        snap.forEach(doc => {
            const vendedor = { id: doc.id, ...doc.data() };
            state.vendedores.push(vendedor);
            options.push({ label: vendedor.nome || 'Sem Nome', value: doc.id });
        });
        
        const selVendedores = setupSelect('selVendedores', (val) => {
            state.filtroVendedor = val;
            carregarClientes();
        });
        
        selVendedores.setOptions(options);
        
    } catch (error) {
        console.error('Erro ao carregar vendedores:', error);
    }
}

// =========================================
// CARREGAR CLIENTES
// =========================================
async function carregarClientes() {
    DOM.statusLoading.style.display = 'flex';
    DOM.listaClientes.innerHTML = '';
    
    try {
        let q;
        if (state.filtroVendedor) {
            q = collection(db, 'empresas', state.empresaId, 'vendedores', state.filtroVendedor, 'todasclientes');
        } else {
            q = query(collection(db, 'todasclientes'), where("empresaId", "==", state.empresaId));
        }
        
        const snap = await getDocs(q);
        state.todosClientes = [];
        
        snap.forEach(doc => {
            state.todosClientes.push({ id: doc.id, ...doc.data() });
        });
        
        // Ordenar por nome
        state.todosClientes.sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
        
        // Processar bairros
        processarBairros();
        
        renderizarLista();
        
    } catch (error) {
        console.error('Erro ao carregar clientes:', error);
        DOM.listaClientes.innerHTML = '<div class="status-msg"><i class="ri-error-warning-line"></i><p>Erro ao carregar dados</p></div>';
    } finally {
        DOM.statusLoading.style.display = 'none';
    }
}

// =========================================
// PROCESSAR BAIRROS (AGRUPAMENTO INTELIGENTE)
// =========================================
function levenshtein(a, b) {
    if (a.length === 0) return b.length;
    if (b.length === 0) return a.length;
    
    const matrix = [];
    for (let i = 0; i <= b.length; i++) matrix[i] = [i];
    for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
    
    for (let i = 1; i <= b.length; i++) {
        for (let j = 1; j <= a.length; j++) {
            if (b.charAt(i - 1) === a.charAt(j - 1)) {
                matrix[i][j] = matrix[i - 1][j - 1];
            } else {
                matrix[i][j] = Math.min(
                    matrix[i - 1][j - 1] + 1,
                    matrix[i][j - 1] + 1,
                    matrix[i - 1][j] + 1
                );
            }
        }
    }
    return matrix[b.length][a.length];
}

function getSimilaridade(s1, s2) {
    const longer = s1.length > s2.length ? s1 : s2;
    if (longer.length === 0) return 1.0;
    return (longer.length - levenshtein(s1, s2)) / longer.length;
}

function normalizarTexto(texto) {
    if (!texto) return '';
    return texto.normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .trim();
}

function formatarTitulo(texto) {
    if (!texto) return '';
    return texto.toLowerCase()
        .replace(/(^\w|\s\w)/g, m => m.toUpperCase());
}

function processarBairros() {
    state.bairrosGroups = {};
    
    state.todosClientes.forEach(cliente => {
        const bairro = cliente.endereço?.bairro;
        if (!bairro) return;
        
        const bairroNorm = normalizarTexto(bairro);
        
        // Busca grupo existente por similaridade
        let grupoEncontrado = null;
        for (const key in state.bairrosGroups) {
            if (getSimilaridade(bairroNorm, key) > 0.85) {
                grupoEncontrado = key;
                break;
            }
        }
        
        if (!grupoEncontrado) {
            grupoEncontrado = bairroNorm;
            state.bairrosGroups[grupoEncontrado] = {
                label: formatarTitulo(bairro),
                variacoes: new Set()
            };
        }
        
        state.bairrosGroups[grupoEncontrado].variacoes.add(bairro);
    });
    
    // Atualizar dropdown de bairros
    const options = [{ label: 'Todos os Bairros', value: '', selected: true }];
    const keys = Object.keys(state.bairrosGroups).sort();
    
    keys.forEach(key => {
        options.push({
            label: state.bairrosGroups[key].label,
            value: key
        });
    });
    
    const selBairros = setupSelect('selBairros', (val) => {
        state.filtroBairroKey = val;
        renderizarLista();
    });
    
    selBairros.setOptions(options);
    selBairros.setDisabled(keys.length === 0);
}

// =========================================
// RENDERIZAR LISTA DE CLIENTES
// =========================================
function renderizarLista() {
    const termo = DOM.inputBusca.value.toLowerCase();
    DOM.listaClientes.innerHTML = '';
    
    const filtrados = state.todosClientes.filter(cliente => {
        const matchTexto = (cliente.nome || '').toLowerCase().includes(termo) ||
                          (cliente.cpf || '').includes(termo);
        
        let matchBairro = true;
        if (state.filtroBairroKey && state.bairrosGroups[state.filtroBairroKey]) {
            const bairroCliente = cliente.endereço?.bairro;
            matchBairro = bairroCliente && 
                state.bairrosGroups[state.filtroBairroKey].variacoes.has(bairroCliente);
        }
        
        return matchTexto && matchBairro;
    });
    
    DOM.txtContador.textContent = `${filtrados.length} cliente${filtrados.length !== 1 ? 's' : ''}`;
    
    if (filtrados.length === 0) {
        DOM.statusEmpty.style.display = 'flex';
        return;
    }
    
    DOM.statusEmpty.style.display = 'none';
    
    filtrados.forEach(cliente => {
        const item = document.createElement('li');
        item.className = 'client-item';
        if (state.clienteSelecionado?.id === cliente.id) {
            item.classList.add('active');
        }
        
        const iniciais = cliente.nome ? cliente.nome.substring(0, 2).toUpperCase() : '??';
        const bairro = cliente.endereço?.bairro || 'Sem bairro';
        const contato = formatarTelefone(cliente.contato1);
        
        item.innerHTML = `
            <div class="ci-avatar">${iniciais}</div>
            <div class="ci-info">
                <strong>${cliente.nome || 'Sem nome'}</strong>
                <span><i class="ri-map-pin-line"></i> ${bairro}</span>
                <span><i class="ri-phone-line"></i> ${contato}</span>
            </div>
        `;
        
        item.addEventListener('click', () => selecionarCliente(cliente, item));
        DOM.listaClientes.appendChild(item);
    });
}

// =========================================
// SELECIONAR CLIENTE
// =========================================
function selecionarCliente(cliente, elemento) {
    state.clienteSelecionado = cliente;
    
    // Atualizar active states
    document.querySelectorAll('.client-item').forEach(item => {
        item.classList.remove('active');
    });
    elemento.classList.add('active');
    
    // Mostrar painel de detalhes
    DOM.emptyPanel.style.display = 'none';
    DOM.detailPanel.style.display = 'flex';
    
    toggleEditMode(false);
    
    // Preencher dados
    DOM.viewAvatar.textContent = cliente.nome ? cliente.nome.charAt(0).toUpperCase() : '?';
    DOM.viewNome.textContent = cliente.nome || 'Nome não informado';
    DOM.viewCpf.textContent = cliente.cpf ? `CPF: ${cliente.cpf}` : 'Sem CPF';
    DOM.viewTagBairro.textContent = cliente.endereço?.bairro || 'Sem bairro';
    
    // Contatos
    DOM.viewNasc.textContent = formatarData(cliente.datadenasc);
    DOM.viewTel2.textContent = formatarTelefone(cliente.contato2);
    
    const zapLink = DOM.linkZap1;
    if (cliente.contato1) {
        const numero = cliente.contato1.replace(/\D/g, '');
        zapLink.textContent = formatarTelefone(cliente.contato1);
        zapLink.href = `https://wa.me/55${numero}`;
        zapLink.style.opacity = '1';
    } else {
        zapLink.textContent = '--';
        zapLink.href = '#';
        zapLink.style.opacity = '0.5';
    }
    
    // Endereço
    DOM.viewRua.textContent = cliente.endereço?.rua || 'Rua não informada';
    DOM.viewBairro.textContent = cliente.endereço?.bairro || 'Bairro não informado';
    DOM.viewCidade.textContent = cliente.endereço?.cidade || 'Cidade não informada';
    
    // Coordenadas
    const lat = cliente.coordenadas?.latitude;
    const lng = cliente.coordenadas?.longitude;
    
    if (lat && lng) {
        DOM.viewCoords.textContent = `${lat}, ${lng}`;
        DOM.btnMap.href = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
        DOM.btnMap.classList.remove('disabled');
    } else {
        DOM.viewCoords.textContent = 'Sem coordenadas';
        DOM.btnMap.href = '#';
        DOM.btnMap.classList.add('disabled');
    }
    
    // Preencher formulário de edição
    preencherFormEdicao(cliente);
}

// =========================================
// PREENCHER FORMULÁRIO DE EDIÇÃO
// =========================================
function preencherFormEdicao(cliente) {
    document.getElementById('editNome').value = cliente.nome || '';
    document.getElementById('editCpf').value = cliente.cpf || '';
    document.getElementById('editNasc').value = cliente.datadenasc || '';
    document.getElementById('editTel1').value = cliente.contato1 || '';
    document.getElementById('editTel2').value = cliente.contato2 || '';
    document.getElementById('editRua').value = cliente.endereço?.rua || '';
    document.getElementById('editBairro').value = cliente.endereço?.bairro || '';
    document.getElementById('editCidade').value = cliente.endereço?.cidade || '';
    document.getElementById('editEstado').value = cliente.endereço?.estado || '';
    document.getElementById('editLat').value = cliente.coordenadas?.latitude || '';
    document.getElementById('editLng').value = cliente.coordenadas?.longitude || '';
}

// =========================================
// TOGGLE MODO EDIÇÃO
// =========================================
function toggleEditMode(show) {
    DOM.modeView.style.display = show ? 'none' : 'block';
    DOM.modeEdit.style.display = show ? 'block' : 'none';
}

// =========================================
// SALVAR EDIÇÃO
// =========================================
async function salvarEdicao(e) {
    e.preventDefault();
    
    if (!state.clienteSelecionado) return;
    
    const dados = {
        nome: document.getElementById('editNome').value.trim(),
        cpf: document.getElementById('editCpf').value.trim(),
        datadenasc: document.getElementById('editNasc').value,
        contato1: document.getElementById('editTel1').value.trim(),
        contato2: document.getElementById('editTel2').value.trim(),
        endereço: {
            rua: document.getElementById('editRua').value.trim(),
            bairro: document.getElementById('editBairro').value.trim(),
            cidade: document.getElementById('editCidade').value.trim(),
            estado: document.getElementById('editEstado').value.trim()
        },
        coordenadas: {
            latitude: document.getElementById('editLat').value.trim(),
            longitude: document.getElementById('editLng').value.trim()
        }
    };
    
    try {
        let ref;
        if (state.filtroVendedor) {
            ref = doc(db, 'empresas', state.empresaId, 'vendedores', state.filtroVendedor, 'todasclientes', state.clienteSelecionado.id);
        } else {
            ref = doc(db, 'todasclientes', state.clienteSelecionado.id);
        }
        
        await updateDoc(ref, dados);
        
        // Atualizar dados no state
        Object.assign(state.clienteSelecionado, dados);
        
        toggleEditMode(false);
        mostrarToast('Cliente atualizado com sucesso!');
        
        // Recarregar para atualizar agrupamentos se necessário
        carregarClientes();
        
    } catch (error) {
        console.error('Erro ao salvar:', error);
        mostrarToast('Erro ao salvar alterações', 'error');
    }
}

// =========================================
// CRIAR NOVO CLIENTE
// =========================================
async function criarCliente(e) {
    e.preventDefault();
    
    const dados = {
        empresaId: state.empresaId,
        nome: document.getElementById('newNome').value.trim(),
        cpf: document.getElementById('newCpf').value.trim(),
        datadenasc: document.getElementById('newNasc').value,
        contato1: document.getElementById('newTel1').value.trim(),
        contato2: document.getElementById('newTel2').value.trim(),
        endereço: {
            rua: document.getElementById('newRua').value.trim(),
            bairro: document.getElementById('newBairro').value.trim(),
            cidade: document.getElementById('newCidade').value.trim()
        }
    };
    
    if (!dados.nome || !dados.contato1) {
        mostrarToast('Nome e Celular são obrigatórios', 'error');
        return;
    }
    
    try {
        await addDoc(collection(db, 'todasclientes'), dados);
        
        DOM.modalNovo.classList.remove('open');
        DOM.formNovo.reset();
        
        mostrarToast('Cliente cadastrado com sucesso!');
        carregarClientes();
        
    } catch (error) {
        console.error('Erro ao cadastrar:', error);
        mostrarToast('Erro ao cadastrar cliente', 'error');
    }
}

// =========================================
// EXCLUIR CLIENTE
// =========================================
async function excluirCliente() {
    if (!state.clienteSelecionado) return;
    
    if (!confirm(`Tem certeza que deseja excluir ${state.clienteSelecionado.nome}?`)) return;
    
    try {
        let ref;
        if (state.filtroVendedor) {
            ref = doc(db, 'empresas', state.empresaId, 'vendedores', state.filtroVendedor, 'todasclientes', state.clienteSelecionado.id);
        } else {
            ref = doc(db, 'todasclientes', state.clienteSelecionado.id);
        }
        
        await deleteDoc(ref);
        
        // Remover do state
        state.todosClientes = state.todosClientes.filter(c => c.id !== state.clienteSelecionado.id);
        
        // Fechar painel de detalhes
        DOM.detailPanel.style.display = 'none';
        DOM.emptyPanel.style.display = 'flex';
        
        mostrarToast('Cliente excluído com sucesso!');
        
        // Recarregar lista
        renderizarLista();
        
    } catch (error) {
        console.error('Erro ao excluir:', error);
        mostrarToast('Erro ao excluir cliente', 'error');
    }
}