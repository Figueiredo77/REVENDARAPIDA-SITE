import { auth, db } from './firebaseConfig.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/9.0.0/firebase-auth.js";
import { 
    doc, getDoc, deleteDoc, collection, getDocs, updateDoc, addDoc, writeBatch 
} from "https://www.gstatic.com/firebasejs/9.0.0/firebase-firestore.js";

// Variáveis Globais
let currentEmpresaId = null;
let currentPraçaId = null;
let currentVendedorId = null;
let currentCollection = 'praçadasemana'; // Padrão
let produtosDaPraça = []; 
let todosProdutos = [];   
let ordemAtual = 'alpha'; 
let tempProdutoSelecionado = null; 
let filtroOrigemAtual = 'todos'; // Controle do filtro (todos ou vendedor)

// Controle de Navegação Teclado
let currentFocus = -1; 

// --- UI Helpers ---
function showToast(msg, type = 'info') {
    const container = document.getElementById('toast-container');
    if(!container) return;
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    let icon = type === 'success' ? 'fa-check-circle' : (type === 'error' ? 'fa-exclamation-triangle' : 'fa-info-circle');
    toast.innerHTML = `<i class="fas ${icon}"></i> <span>${msg}</span>`;
    container.appendChild(toast);
    requestAnimationFrame(() => toast.style.transform = 'translateX(0)');
    setTimeout(() => {
        toast.style.transform = 'translateX(120%)';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

function toggleLoading(show, msg = "Processando...") {
    const overlay = document.getElementById('loadingOverlay');
    if (!overlay) return;
    if (show) {
        const text = overlay.querySelector('.loading-text');
        if (text) text.textContent = msg;
        overlay.classList.add('active');
    } else {
        overlay.classList.remove('active');
    }
}

// --- Inicialização ---
document.addEventListener('DOMContentLoaded', () => {
    initApp();
    setupEventListeners();
});

function initApp() {
    onAuthStateChanged(auth, async (user) => {
        if (user) {
            currentEmpresaId = user.uid;
            const params = new URLSearchParams(window.location.search);
            currentPraçaId = params.get('id');
            currentVendedorId = params.get('vendedorId');

            if (currentPraçaId && currentVendedorId) {
                
                // 1. VERIFICAÇÃO INTELIGENTE DA COLEÇÃO
                const urlCollection = params.get('collection');
                
                if (urlCollection && (urlCollection === 'praçadasemana' || urlCollection === 'cobrançadasemana')) {
                    currentCollection = urlCollection;
                    console.log("Coleção definida via URL:", currentCollection);
                } else {
                    await determinarColecaoCorreta();
                }

                // 2. CONFIGURAÇÃO DOS LINKS EXTERNOS
                const btnCli = document.getElementById('btnLinkClientes');
                const btnAcer = document.getElementById('btnLinkAcerto');
                
                if(btnCli) {
                    btnCli.href = `clientespraça.html?praçaId=${currentPraçaId}&vendedorId=${currentVendedorId}&origin=${currentCollection}`;
                }
                
                if(btnAcer) {
                    btnAcer.href = `acerto.html?praçaId=${currentPraçaId}&vendedorId=${currentVendedorId}&origin=${currentCollection}`;
                }

                // Carregamentos
                await carregarDetalhesPraça();
                await carregarTodosProdutos(); 
                await carregarProdutosDaPraça();
                
                // Foco na busca
                const searchInput = document.getElementById('produtoSearchInput');
                if(searchInput) searchInput.focus();

            } else {
                showToast("Erro: Links inválidos", "error");
                setTimeout(() => window.location.href = 'praças.html', 2000);
            }
        } else {
            window.location.href = 'index.html';
        }
    });
}

// Função Fallback
async function determinarColecaoCorreta() {
    try {
        const docSemana = await getDoc(doc(db, 'empresas', currentEmpresaId, 'vendedores', currentVendedorId, 'praçadasemana', currentPraçaId));
        if (docSemana.exists()) {
            currentCollection = 'praçadasemana';
            return;
        }

        const docCobranca = await getDoc(doc(db, 'empresas', currentEmpresaId, 'vendedores', currentVendedorId, 'cobrançadasemana', currentPraçaId));
        if (docCobranca.exists()) {
            currentCollection = 'cobrançadasemana';
            return;
        }
        
        const docHistorico = await getDoc(doc(db, 'empresas', currentEmpresaId, 'vendedores', currentVendedorId, 'historico', currentPraçaId));
        if (docHistorico.exists()) {
            currentCollection = 'historico';
            return;
        }

        console.warn("Documento não encontrado nas coleções padrões.");
    } catch (e) {
        console.error("Erro ao detectar coleção:", e);
    }
}

function setupEventListeners() {
    document.getElementById('btnVoltar').addEventListener('click', () => window.location.href = 'praças.html');
    document.getElementById('btnExcluirPraca').addEventListener('click', excluirPraça);
    document.getElementById('btnExportarPDF').addEventListener('click', exportarPDF);
    document.getElementById('btnSalvarAlteracoes').addEventListener('click', salvarDatas);

    // --- PESQUISA E NAVEGAÇÃO ---
    const searchInput = document.getElementById('produtoSearchInput');
    const qtdInput = document.getElementById('qtdToAdd');

    searchInput.addEventListener('input', (e) => mostrarSugestoes(e.target.value));

    searchInput.addEventListener('keydown', function(e) {
        let lista = document.getElementById('sugestoesLista');
        let itens = lista.getElementsByTagName('li');
        
        if (lista.style.display === 'none') return;

        if (e.key === 'ArrowDown' || e.key === 'Tab') {
            e.preventDefault(); 
            currentFocus++;
            addActive(itens);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            currentFocus--;
            addActive(itens); 
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (currentFocus > -1 && itens[currentFocus]) {
                itens[currentFocus].click(); 
            } else if (itens.length > 0) {
                itens[0].click(); 
            }
        }
    });

    document.getElementById('btnAdicionarBtn').addEventListener('click', adicionarProdutoComQuantidade);
    qtdInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            adicionarProdutoComQuantidade();
        }
    });

    // Ordenação e Filtros
    document.getElementById('sortOrderSelect').addEventListener('change', (e) => {
        ordemAtual = e.target.value;
        renderizarTabela(); 
    });

    const filterSelect = document.getElementById('filterOrigemSelect');
    if (filterSelect) {
        filterSelect.addEventListener('change', (e) => {
            filtroOrigemAtual = e.target.value;
            renderizarTabela(); 
        });
    }

    // Datas
    document.getElementById('detalheDataInicio').addEventListener('change', (e) => {
        const dataStr = e.target.value;
        if (dataStr) {
            const [y, m, d] = dataStr.split('-').map(Number);
            const dataObj = new Date(y, m - 1, d);
            dataObj.setDate(dataObj.getDate() + 56);
            const dia = String(dataObj.getDate()).padStart(2, '0');
            const mes = String(dataObj.getMonth() + 1).padStart(2, '0');
            const ano = dataObj.getFullYear();
            document.getElementById('detalheDataAcerto').value = `${ano}-${mes}-${dia}`;
            showToast("Data recalculada. Clique em 'Salvar Datas'.", "info");
        }
    });

    document.addEventListener('click', (e) => {
        if (!e.target.closest('.search-container')) {
            document.getElementById('sugestoesLista').style.display = 'none';
        }
    });
}

// --- VISUAL LISTA ---
function addActive(itens) {
    if (!itens) return false;
    removeActive(itens);
    if (currentFocus >= itens.length) currentFocus = 0;
    if (currentFocus < 0) currentFocus = (itens.length - 1);
    itens[currentFocus].classList.add("active");
    itens[currentFocus].scrollIntoView({ block: 'nearest' });
}
function removeActive(itens) {
    for (let i = 0; i < itens.length; i++) itens[i].classList.remove("active");
}

// --- UTILITÁRIOS ---
function normalizarPreco(valor) {
    if (!valor) return 0;
    if (typeof valor === 'number') return valor;
    let str = String(valor).replace(/[R$\s]/g, '');
    if (str.includes(',')) str = str.replace(/\./g, '').replace(',', '.');
    return parseFloat(str) || 0;
}
function formatarMoeda(valor) {
    return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
function formatarParaInput(val) {
    if (!val) return '';
    if (val && typeof val.toDate === 'function') return val.toDate().toISOString().split('T')[0];
    if (typeof val === 'string') {
        if (val.match(/^\d{4}-\d{2}-\d{2}$/)) return val;
        if (val.includes('/')) {
            const [d, m, y] = val.split('/');
            return `${y}-${m}-${d}`;
        }
    }
    return val;
}

// --- CARREGAMENTO ---
async function carregarDetalhesPraça() {
    try {
        const docRef = doc(db, 'empresas', currentEmpresaId, 'vendedores', currentVendedorId, currentCollection, currentPraçaId);
        const snap = await getDoc(docRef);
        
        if (snap.exists()) {
            const data = snap.data();
            const tituloEl = document.getElementById('tituloPraca');
            
            if (currentCollection === 'cobrançadasemana') {
                tituloEl.innerHTML = `${data.cidade} <span class="tag-cobranca" style="background-color: #ef4444; color: white; font-size: 0.6em; padding: 4px 10px; border-radius: 6px; vertical-align: middle; margin-left: 10px; font-weight: 700; text-transform: uppercase;">COBRANÇA</span>`;
            } else {
                tituloEl.textContent = data.cidade || 'Detalhes';
            }
            
            document.getElementById('detalheCidade').value = data.cidade || '';
            document.getElementById('detalheDataInicio').value = formatarParaInput(data.dataInicio);
            document.getElementById('detalheDataAcerto').value = formatarParaInput(data.dataAcerto);
        }
    } catch (e) { console.error(e); }
}

async function carregarTodosProdutos() {
    try {
        const snap = await getDocs(collection(db, 'empresas', currentEmpresaId, 'produtos'));
        todosProdutos = [];
        snap.forEach(doc => todosProdutos.push({ id: doc.id, ...doc.data() }));
    } catch (e) { console.error(e); }
}

async function carregarProdutosDaPraça() {
    try {
        const colRef = collection(db, 'empresas', currentEmpresaId, 'vendedores', currentVendedorId, currentCollection, currentPraçaId, 'produtos');
        const snap = await getDocs(colRef);
        produtosDaPraça = [];
        snap.forEach(doc => produtosDaPraça.push({ docId: doc.id, ...doc.data() }));
        renderizarTabela(); 
    } catch (e) { console.error(e); }
}

// --- SELEÇÃO ---
function mostrarSugestoes(termo) {
    const listaEl = document.getElementById('sugestoesLista');
    listaEl.innerHTML = '';
    tempProdutoSelecionado = null; 
    currentFocus = -1; 
    
    if (termo.length < 1) { listaEl.style.display = 'none'; return; }

    const termoLower = termo.toLowerCase();
    const sugestoes = todosProdutos.filter(p => (p.nome || '').toLowerCase().includes(termoLower));

    if (sugestoes.length === 0) { listaEl.style.display = 'none'; return; }

    sugestoes.sort((a, b) => a.nome.localeCompare(b.nome));

    sugestoes.forEach(prod => {
        const li = document.createElement('li');
        li.className = 'suggestion-item';
        const precoNum = normalizarPreco(prod.preco || prod.valor);
        const badgeSemCom = prod.semComissao ? '<span class="badge-sem-comissao">S/ Comissão</span>' : '';

        li.innerHTML = `
            <div class="sug-info">
                <span class="sug-name">${prod.nome} ${badgeSemCom}</span>
                <span class="sug-cat">${prod.categoria || 'Geral'}</span>
            </div>
            <span class="sug-price">${formatarMoeda(precoNum)}</span>
        `;
        li.onclick = () => selecionarProdutoDaSugestao(prod);
        listaEl.appendChild(li);
    });
    listaEl.style.display = 'block';
}

function selecionarProdutoDaSugestao(prod) {
    document.getElementById('produtoSearchInput').value = prod.nome;
    tempProdutoSelecionado = prod;
    document.getElementById('sugestoesLista').style.display = 'none';
    
    const qtdInput = document.getElementById('qtdToAdd');
    qtdInput.focus();
    qtdInput.select(); 
}

// --- ADIÇÃO ---
async function adicionarProdutoComQuantidade() {
    if (!tempProdutoSelecionado) {
        showToast("Selecione um produto primeiro.", "error");
        document.getElementById('produtoSearchInput').focus();
        return;
    }

    const qtdInput = document.getElementById('qtdToAdd');
    const qtdInicial = parseInt(qtdInput.value) || 1;
    const existente = produtosDaPraça.find(p => p.nome === tempProdutoSelecionado.nome);

    toggleLoading(true);

    try {
        const colRef = collection(db, 'empresas', currentEmpresaId, 'vendedores', currentVendedorId, currentCollection, currentPraçaId, 'produtos');

        if (existente) {
            const novaQtd = (parseInt(existente.quantidade) || 0) + qtdInicial;
            const docRef = doc(colRef, existente.docId);
            
            await updateDoc(docRef, { 
                quantidade: novaQtd,
                _addedAt: Date.now() 
            });

            existente.quantidade = novaQtd;
            existente._addedAt = Date.now();
            showToast(`Qtd atualizada (+${qtdInicial}).`, 'success');

        } else {
            const novoItem = {
                id: tempProdutoSelecionado.id, 
                nome: tempProdutoSelecionado.nome,
                preco: tempProdutoSelecionado.preco || tempProdutoSelecionado.valor,
                quantidade: qtdInicial,
                adicional: 0,
                devolucao: 0,
                _addedAt: Date.now(),
                semComissao: tempProdutoSelecionado.semComissao === true
            };
            
            const docRef = await addDoc(colRef, novoItem);
            produtosDaPraça.push({ docId: docRef.id, ...novoItem });
            showToast('Produto adicionado!', 'success');
        }

        await recalcularSalvarTotalCarga();

        document.getElementById('produtoSearchInput').value = '';
        tempProdutoSelecionado = null;
        qtdInput.value = '1';
        document.getElementById('sugestoesLista').style.display = 'none';
        document.getElementById('produtoSearchInput').focus();
        
        renderizarTabela(); 

    } catch(e) {
        console.error(e);
        showToast("Erro ao salvar: " + e.message, "error");
    } finally {
        toggleLoading(false);
    }
}

// --- EDIÇÃO/REMOÇÃO ---
window.atualizarItem = async (docId, campo, valor) => {
    const produto = produtosDaPraça.find(p => p.docId === docId);
    if (!produto) return;

    const novoValor = parseInt(valor) || 0;
    produto[campo] = novoValor; 
    renderizarTabela(); 

    try {
        const docRef = doc(db, 'empresas', currentEmpresaId, 'vendedores', currentVendedorId, currentCollection, currentPraçaId, 'produtos', docId);
        await updateDoc(docRef, { [campo]: novoValor });
        await recalcularSalvarTotalCarga();
    } catch (e) {
        showToast("Erro ao salvar alteração!", "error");
    }
};

window.removerItem = async (docId) => {
    const produto = produtosDaPraça.find(p => p.docId === docId);
    const index = produtosDaPraça.findIndex(p => p.docId === docId);
    
    if (!produto) return;
    if(!confirm(`Remover "${produto.nome}"?`)) return;

    toggleLoading(true);
    try {
        const docRef = doc(db, 'empresas', currentEmpresaId, 'vendedores', currentVendedorId, currentCollection, currentPraçaId, 'produtos', docId);
        await deleteDoc(docRef);
        
        produtosDaPraça.splice(index, 1);
        renderizarTabela();
        await recalcularSalvarTotalCarga();
        
        showToast("Item removido.", "info");
    } catch (e) {
        showToast("Erro ao remover: " + e.message, "error");
    } finally {
        toggleLoading(false);
    }
};

async function recalcularSalvarTotalCarga() {
    let total = 0;
    produtosDaPraça.forEach(prod => {
        const qtd = parseInt(prod.quantidade) || 0;
        const adic = parseInt(prod.adicional) || 0;
        const dev = parseInt(prod.devolucao) || 0;
        const preco = normalizarPreco(prod.preco);
        total += ((qtd + adic) - dev) * preco;
    });

    const totalFormatado = formatarMoeda(total);
    
    try {
        const docRef = doc(db, 'empresas', currentEmpresaId, 'vendedores', currentVendedorId, currentCollection, currentPraçaId);
        await updateDoc(docRef, { totalCarga: totalFormatado });
    } catch(err) {
        console.error("Erro ao atualizar totalCarga:", err);
    }
}

// --- RENDERIZAÇÃO ---
function renderizarTabela() {
    const tbody = document.getElementById('produtosList');
    const emptyState = document.getElementById('emptyState');
    const badge = document.getElementById('itensCountBadge');
    
    if(!tbody) return;

    tbody.innerHTML = '';

    // --- APLICA O FILTRO ---
    let produtosExibidos = produtosDaPraça;
    if (filtroOrigemAtual === 'vendedor') {
        produtosExibidos = produtosDaPraça.filter(p => p.addpelovendedor === true);
    }

    if(badge) badge.textContent = `${produtosExibidos.length}`;

    if (produtosExibidos.length === 0) {
        if(emptyState) emptyState.style.display = 'block';
        atualizarTotalVisual();
        return;
    }
    if(emptyState) emptyState.style.display = 'none';

    // Separa e Ordena os produtos filtrados
    const normais = produtosExibidos.filter(p => !p.semComissao);
    const semComissao = produtosExibidos.filter(p => p.semComissao);

    const sortFunc = (a, b) => {
        if (ordemAtual === 'alpha') return (a.nome || '').localeCompare(b.nome || '');
        if (ordemAtual === 'recent') return (b._addedAt || 0) - (a._addedAt || 0);
        return 0;
    };
    normais.sort(sortFunc);
    semComissao.sort(sortFunc);

    normais.forEach(p => renderRow(p, tbody, false));

    if (semComissao.length > 0) {
        const separatorRow = document.createElement('tr');
        separatorRow.className = 'separator-row';
        separatorRow.innerHTML = `<td colspan="7"><i class="fas fa-exclamation-circle"></i> Produtos Sem Comissão</td>`;
        tbody.appendChild(separatorRow);

        semComissao.forEach(p => renderRow(p, tbody, true));
    }

    atualizarTotalVisual();
}

function renderRow(prod, tbody, isSemComissao) {
    const tr = document.createElement('tr');
    if (isSemComissao) tr.className = 'row-sem-comissao';

    const qtd = parseInt(prod.quantidade) || 0;
    const adic = parseInt(prod.adicional) || 0;
    const dev = parseInt(prod.devolucao) || 0;
    const preco = normalizarPreco(prod.preco);
    const totalLinha = ((qtd + adic) - dev) * preco;

    // Badges de identificação
    const badgeComissao = isSemComissao ? '<span class="badge-sem-comissao">S/ Comissão</span>' : '';
    const badgeVendedor = prod.addpelovendedor === true ? '<span class="badge-vendedor"><i class="fas fa-user-tag"></i> Vendedor</span>' : '';

    tr.innerHTML = `
        <td><div style="font-weight: 600; color: var(--text-main); font-size: 0.95rem;">${prod.nome} ${badgeComissao} ${badgeVendedor}</div></td>
        <td><input type="number" class="qtd-input" value="${qtd}" min="0" onchange="window.atualizarItem('${prod.docId}', 'quantidade', this.value)"></td>
        <td><input type="number" class="qtd-input input-add" value="${adic}" min="0" onchange="window.atualizarItem('${prod.docId}', 'adicional', this.value)"></td>
        <td><input type="number" class="qtd-input input-dev" value="${dev}" min="0" onchange="window.atualizarItem('${prod.docId}', 'devolucao', this.value)"></td>
        <td class="text-right">${formatarMoeda(preco)}</td>
        <td class="text-right" style="font-weight: 700;">${formatarMoeda(totalLinha)}</td>
        <td class="text-center"><button class="btn-icon-trash" onclick="window.removerItem('${prod.docId}')"><i class="fas fa-trash"></i></button></td>
    `;
    tbody.appendChild(tr);
}

function atualizarTotalVisual() {
    let total = 0;
    produtosDaPraça.forEach(prod => {
        const qtd = parseInt(prod.quantidade) || 0;
        const adic = parseInt(prod.adicional) || 0;
        const dev = parseInt(prod.devolucao) || 0;
        const preco = normalizarPreco(prod.preco);
        total += ((qtd + adic) - dev) * preco;
    });
    
    const display = document.getElementById('totalCargaDisplay');
    if(display) display.textContent = formatarMoeda(total);
}

// --- OUTROS ---
async function salvarDatas() {
    toggleLoading(true);
    try {
        const docRef = doc(db, 'empresas', currentEmpresaId, 'vendedores', currentVendedorId, currentCollection, currentPraçaId);
        const dataInicio = document.getElementById('detalheDataInicio').value;
        const dataAcerto = document.getElementById('detalheDataAcerto').value;
        
        await updateDoc(docRef, { dataInicio: dataInicio, dataAcerto: dataAcerto });
        showToast('Datas salvas com sucesso!', 'success');
    } catch (e) {
        showToast('Erro ao salvar datas: ' + e.message, 'error');
    } finally {
        toggleLoading(false);
    }
}

// =========================================
// EXCLUIR PRAÇA DO HISTÓRICO (COM SUBCOLEÇÕES) - PARA PRAÇADETALHES.JS
// =========================================
async function excluirPraça() {
    if(!confirm("⚠️ ATENÇÃO! Tem certeza que deseja excluir esta praça? Todos os dados dela serão perdidos.")) return;
    
    toggleLoading(true, "Excluindo praça...");
    
    try {
        // Se for praça do histórico, fazer exclusão completa
        if (currentCollection === 'historico') {
            await excluirPraçaHistoricoCompleto();
        } else {
            // Para praças ativas, exclusão simples
            await deleteDoc(doc(db, 'empresas', currentEmpresaId, 'vendedores', currentVendedorId, currentCollection, currentPraçaId));
        }
        
        showToast("Praça excluída com sucesso!", "success");
        setTimeout(() => window.location.href = 'praças.html', 1500);
        
    } catch(e) { 
        showToast("Erro: " + e.message, 'error'); 
        toggleLoading(false); 
    }
}

// =========================================
// FUNÇÃO AUXILIAR: Excluir praça do histórico com todas subcoleções
// =========================================
async function excluirPraçaHistoricoCompleto() {
    console.log(`Iniciando exclusão completa da praça do histórico: ${currentPraçaId}`);
    
    const batch = writeBatch(db);
    const vendedorPath = ['empresas', currentEmpresaId, 'vendedores', currentVendedorId];
    const praçaPath = [...vendedorPath, 'historico', currentPraçaId];
    
    // 1. EXCLUIR KITS DE TODOS OS CLIENTES
    const clientesRef = collection(db, ...praçaPath, 'clientes');
    const clientesSnap = await getDocs(clientesRef);
    
    let totalKitsExcluidos = 0;
    
    for (const clienteDoc of clientesSnap.docs) {
        const clienteId = clienteDoc.id;
        
        // Buscar kits deste cliente
        const kitsRef = collection(db, ...praçaPath, 'clientes', clienteId, 'kits');
        const kitsSnap = await getDocs(kitsRef);
        
        for (const kitDoc of kitsSnap.docs) {
            console.log(`Excluindo kit: ${kitDoc.id} do cliente: ${clienteId}`);
            batch.delete(kitDoc.ref);
            totalKitsExcluidos++;
        }
        
        // Excluir o documento do cliente
        console.log(`Excluindo cliente: ${clienteId}`);
        batch.delete(clienteDoc.ref);
    }
    
    // 2. EXCLUIR PRODUTOS
    const produtosRef = collection(db, ...praçaPath, 'produtos');
    const produtosSnap = await getDocs(produtosRef);
    
    let totalProdutosExcluidos = 0;
    
    for (const produtoDoc of produtosSnap.docs) {
        console.log(`Excluindo produto: ${produtoDoc.id}`);
        batch.delete(produtoDoc.ref);
        totalProdutosExcluidos++;
    }
    
    // 3. EXCLUIR O DOCUMENTO PRINCIPAL
    const praçaRef = doc(db, ...vendedorPath, 'historico', currentPraçaId);
    batch.delete(praçaRef);
    
    // Executar todas as operações
    await batch.commit();
    
    console.log(`Exclusão completa realizada:`);
    console.log(`- Clientes excluídos: ${clientesSnap.size}`);
    console.log(`- Kits excluídos: ${totalKitsExcluidos}`);
    console.log(`- Produtos excluídos: ${totalProdutosExcluidos}`);
}

// =========================================
// CONFIGURAR O BOTÃO EXCLUIR
// =========================================
document.getElementById('btnExcluirPraca').addEventListener('click', excluirPraça);

async function exportarPDF() {
    if (typeof toggleLoading === 'function') toggleLoading(true, "Gerando PDF...");

    let nomeVendedor = "Vendedor(a)";

    try {
        const vendedorRef = doc(db, 'empresas', currentEmpresaId, 'vendedores', currentVendedorId);
        const vendedorSnap = await getDoc(vendedorRef);
        
        if (vendedorSnap.exists()) {
            const dadosVendedor = vendedorSnap.data();
            nomeVendedor = dadosVendedor.comoserchamado || dadosVendedor.nome || "Vendedor(a)";
        }

        const { jsPDF } = window.jspdf;
        const pdfDoc = new jsPDF();
        
        const cidade = document.getElementById('detalheCidade').value || 'Não informada';
        const dataInicioStr = document.getElementById('detalheDataInicio').value;
        const dataAcertoStr = document.getElementById('detalheDataAcerto').value;
        
        const fmt = (d) => d ? d.split('-').reverse().join('/') : '--/--/----';
        const agora = new Date();
        const dataHoraGeracao = agora.toLocaleDateString('pt-BR') + ' às ' + agora.toLocaleTimeString('pt-BR');

        let y = 12;

        const drawHeader = () => {
            pdfDoc.setTextColor(40, 40, 40);
            pdfDoc.setFont("helvetica", "bold");
            pdfDoc.setFontSize(16);
            pdfDoc.text("REVENDA RÁPIDA", 105, y, { align: "center" });
            
            pdfDoc.setFontSize(9);
            pdfDoc.setFont("helvetica", "normal");
            pdfDoc.text("Controle Inteligente de Praças", 105, y + 4, { align: "center" });
            
            pdfDoc.setFillColor(250, 250, 250);
            pdfDoc.setDrawColor(220, 220, 220);
            pdfDoc.roundedRect(14, y + 8, 182, 13, 1, 1, 'FD'); 
            
            pdfDoc.setFontSize(8.5);
            pdfDoc.setFont("helvetica", "bold");
            pdfDoc.text("Vendedor(a):", 18, y + 13.5);
            pdfDoc.setFont("helvetica", "normal");
            pdfDoc.text(nomeVendedor, 40, y + 13.5); 

            pdfDoc.setFont("helvetica", "bold");
            pdfDoc.text("Praça/Cidade:", 105, y + 13.5);
            pdfDoc.setFont("helvetica", "normal");
            pdfDoc.text(cidade, 128, y + 13.5);

            pdfDoc.setFont("helvetica", "bold");
            pdfDoc.text("Período:", 18, y + 18);
            pdfDoc.setFont("helvetica", "normal");
            pdfDoc.text(`${fmt(dataInicioStr)} a ${fmt(dataAcertoStr)}`, 32, y + 18);

            pdfDoc.setFont("helvetica", "bold");
            pdfDoc.text("Gerado em:", 105, y + 18);
            pdfDoc.setFont("helvetica", "normal");
            pdfDoc.text(dataHoraGeracao, 124, y + 18);
            
            y += 26;
        };

        drawHeader();

        const drawTableHeader = () => {
            pdfDoc.setFillColor(198, 172, 143); 
            pdfDoc.rect(14, y, 182, 6.5, 'F');
            
            pdfDoc.setTextColor(255, 255, 255);
            pdfDoc.setFont("helvetica", "bold");
            pdfDoc.setFontSize(8.5);
            pdfDoc.text("Produto", 18, y + 4.5);
            pdfDoc.text("Carga", 100, y + 4.5, { align: "center" });
            pdfDoc.text("Dev.", 120, y + 4.5, { align: "center" });
            pdfDoc.text("Preço (R$)", 150, y + 4.5, { align: "right" });
            pdfDoc.text("Total (R$)", 192, y + 4.5, { align: "right" });
            
            pdfDoc.setTextColor(40, 40, 40); 
            y += 6.5;
        };

        drawTableHeader();

        const checkPageBreak = (espacoNecessario = 6) => {
            if (y + espacoNecessario > 282) {
                pdfDoc.addPage();
                y = 12;
                drawHeader();
                drawTableHeader();
            }
        };

        let rowIndex = 0;
        const addPDFRows = (lista) => {
            lista.forEach(p => {
                checkPageBreak(5.5);
                
                if (rowIndex % 2 === 0) {
                    pdfDoc.setFillColor(249, 250, 251);
                    pdfDoc.rect(14, y, 182, 5.5, 'F');
                }
                
                const totalQtd = (parseInt(p.quantidade) || 0) + (parseInt(p.adicional) || 0);
                const dev = parseInt(p.devolucao) || 0;
                const pPreco = typeof normalizarPreco === 'function' ? normalizarPreco(p.preco) : parseFloat(String(p.preco).replace(',','.')) || 0;
                const totalVal = (totalQtd - dev) * pPreco;
                
                const nomeDisplay = p.semComissao ? `${p.nome} (S/C)` : p.nome;
                const nomeTruncado = nomeDisplay.length > 50 ? nomeDisplay.substring(0, 47) + "..." : nomeDisplay;

                pdfDoc.setFont("helvetica", "normal");
                pdfDoc.setFontSize(8);
                
                pdfDoc.text(nomeTruncado, 18, y + 4);
                pdfDoc.text(String(totalQtd), 100, y + 4, { align: "center" });
                pdfDoc.text(String(dev), 120, y + 4, { align: "center" });
                pdfDoc.text(pPreco.toLocaleString('pt-BR', { minimumFractionDigits: 2 }), 150, y + 4, { align: "right" });
                pdfDoc.text(totalVal.toLocaleString('pt-BR', { minimumFractionDigits: 2 }), 192, y + 4, { align: "right" });
                
                y += 5.5;
                rowIndex++;
            });
            
            pdfDoc.setDrawColor(200, 200, 200);
            pdfDoc.line(14, y, 196, y);
        };

        const normais = produtosDaPraça.filter(p => !p.semComissao);
        const semComissao = produtosDaPraça.filter(p => p.semComissao);
        const sortFunc = (a, b) => (a.nome || '').localeCompare(b.nome || '');
        normais.sort(sortFunc);
        semComissao.sort(sortFunc);

        if (normais.length > 0) addPDFRows(normais);

        if (semComissao.length > 0) {
            checkPageBreak(12);
            y += 2;
            pdfDoc.setFillColor(235, 235, 235);
            pdfDoc.roundedRect(14, y, 182, 6, 1, 1, 'F');
            pdfDoc.setFont("helvetica", "bold");
            pdfDoc.setFontSize(8);
            pdfDoc.text("PRODUTOS SEM COMISSÃO", 105, y + 4.2, { align: "center" });
            y += 6;
            rowIndex = 0; 
            addPDFRows(semComissao);
        }
        
        checkPageBreak(18);
        y += 4;
        
        pdfDoc.setFillColor(242, 244, 246);
        pdfDoc.roundedRect(120, y, 76, 9, 1, 1, 'F'); 
        pdfDoc.setDrawColor(198, 172, 143); 
        pdfDoc.setLineWidth(0.8);
        pdfDoc.line(120, y + 9, 196, y + 9); 
        
        pdfDoc.setFontSize(10);
        pdfDoc.setFont("helvetica", "bold");
        const totalString = document.getElementById('totalCargaDisplay') ? document.getElementById('totalCargaDisplay').textContent : "R$ 0,00";
        pdfDoc.text("TOTAL LÍQUIDO:", 125, y + 6);
        pdfDoc.text(totalString, 192, y + 6, { align: "right" });
        
        checkPageBreak(30);
        y += 22; 
        
        pdfDoc.setLineWidth(0.4);
        pdfDoc.setDrawColor(30, 30, 30);
        
        pdfDoc.line(20, y, 90, y);
        pdfDoc.setFontSize(9);
        pdfDoc.setFont("helvetica", "bold");
        pdfDoc.text("Conferente", 55, y + 4, { align: "center" });
        pdfDoc.setFont("helvetica", "normal");
        pdfDoc.setFontSize(7);
        pdfDoc.setTextColor(100, 100, 100);
        pdfDoc.text("Assinatura e Data", 55, y + 7.5, { align: "center" });

        pdfDoc.setTextColor(40, 40, 40); 

        pdfDoc.line(120, y, 190, y);
        pdfDoc.setFontSize(9);
        pdfDoc.setFont("helvetica", "bold");
        
        pdfDoc.text(nomeVendedor, 155, y + 4, { align: "center" });
        
        pdfDoc.setFont("helvetica", "normal");
        pdfDoc.setFontSize(7);
        pdfDoc.setTextColor(100, 100, 100);
        pdfDoc.text("Assinatura e Data", 155, y + 7.5, { align: "center" });
        
        const pageCount = pdfDoc.internal.getNumberOfPages();
        for (let i = 1; i <= pageCount; i++) {
            pdfDoc.setPage(i);
            pdfDoc.setFont("helvetica", "italic");
            pdfDoc.setFontSize(7);
            pdfDoc.setTextColor(150, 150, 150);
            pdfDoc.text("Sistema Revenda Rápida", 14, 292);
            pdfDoc.text(`Página ${i} de ${pageCount}`, 196, 292, { align: "right" });
        }
        
        const nomeArquivoSeguro = cidade.replace(/[^a-zA-Z0-9]/g, '_') || 'Praca';
        pdfDoc.save(`Relatorio_${nomeArquivoSeguro}_${agora.getTime()}.pdf`);

    } catch (error) {
        console.error("Erro ao gerar PDF:", error);
        alert("Ocorreu um erro ao gerar o PDF. Verifique sua conexão e tente novamente.");
    } finally {
        if (typeof toggleLoading === 'function') toggleLoading(false);
    }
}