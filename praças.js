import { auth, db } from './firebaseConfig.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/9.0.0/firebase-auth.js";
import { 
    collection, getDocs, addDoc, doc, 
    updateDoc, deleteDoc, writeBatch, setDoc, query, where 
} from "https://www.gstatic.com/firebasejs/9.0.0/firebase-firestore.js";

let currentEmpresaId = null;
let currentVendedorId = null; 
let allPraçasCache = []; 
let saldoVendedor = 0;

// =========================================
// CONTA CORRENTE DO VENDEDOR
// =========================================
const ContaCorrente = {
    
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
            
            transacoes.sort((a, b) => new Date(b.data) - new Date(a.data));
            return transacoes.slice(0, limite);
            
        } catch (error) {
            console.error('Erro ao buscar extrato:', error);
            return [];
        }
    },
    
    async pagarDebito(empresaId, vendedorId, valor, praçaId) {
        try {
            const contaRef = doc(db, 'empresas', empresaId, 'vendedores', vendedorId, 'financeiro', 'contaCorrente');
            const transacoesRef = collection(db, 'empresas', empresaId, 'vendedores', vendedorId, 'financeiro', 'contaCorrente', 'transacoes');
            
            const contaSnap = await getDoc(contaRef);
            let saldoAtual = contaSnap.exists() ? contaSnap.data().saldo || 0 : 0;
            
            const novoSaldo = saldoAtual - valor;
            
            const transacao = {
                tipo: 'pagamento',
                valor,
                saldoAnterior: saldoAtual,
                saldoPosterior: novoSaldo,
                descricao: `Pagamento de débito referente à praça`,
                referencia: { praçaId },
                data: new Date().toISOString(),
                status: 'concluido'
            };
            
            await addDoc(transacoesRef, transacao);
            
            await setDoc(contaRef, {
                saldo: novoSaldo,
                ultimaAtualizacao: new Date().toISOString()
            }, { merge: true });
            
            return { sucesso: true, novoSaldo };
            
        } catch (error) {
            console.error('Erro ao pagar débito:', error);
            return { sucesso: false, erro: error.message };
        }
    }
};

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
    if(overlay) {
        overlay.style.display = show ? 'flex' : 'none';
        const txt = overlay.querySelector('.loading-text');
        if(txt) txt.textContent = msg;
    }
}

function formatDate(value) {
    if (!value) return '--/--/----';
    if (typeof value === 'string' && value.match(/^\d{4}-\d{2}-\d{2}$/)) {
        const [y, m, d] = value.split('-');
        return `${d}/${m}/${y}`;
    }
    const date = (value && typeof value.toDate === 'function') ? value.toDate() : new Date(value);
    if (!isNaN(date.getTime())) return date.toLocaleDateString('pt-BR');
    return value;
}

function toUpperCaseInput(value) {
    return value ? value.toUpperCase() : value;
}

function formatarMoeda(valor) {
    return valor.toLocaleString('pt-BR', { 
        style: 'currency', 
        currency: 'BRL' 
    });
}

// --- Funções de Verificação ---
async function verificarPraçaDaSemanaExistente() {
    if (!currentVendedorId) return null;
    
    try {
        const praçasRef = collection(db, 'empresas', currentEmpresaId, 'vendedores', currentVendedorId, 'praçadasemana');
        const q = query(praçasRef, where("praçadasemana", "==", true));
        const snapshot = await getDocs(q);
        
        if (!snapshot.empty) {
            const doc = snapshot.docs[0];
            return { id: doc.id, ...doc.data() };
        }
        return null;
    } catch (error) {
        console.error("Erro ao verificar praça da semana:", error);
        return null;
    }
}

async function verificarCobrancaDaSemanaExistente() {
    if (!currentVendedorId) return null;
    
    try {
        const cobrancasRef = collection(db, 'empresas', currentEmpresaId, 'vendedores', currentVendedorId, 'cobrançadasemana');
        const snapshot = await getDocs(cobrancasRef);
        
        if (!snapshot.empty) {
            const doc = snapshot.docs[0];
            return { id: doc.id, ...doc.data() };
        }
        return null;
    } catch (error) {
        console.error("Erro ao verificar cobrança da semana:", error);
        return null;
    }
}

// --- Funções Principais ---
async function carregarVendedores() {
    try {
        const snap = await getDocs(collection(db, 'empresas', currentEmpresaId, 'vendedores'));
        const select = document.getElementById('vendedorSelect');
        select.innerHTML = '<option value="" disabled selected>Selecione o Vendedor</option>';
        
        let vendedores = [];
        snap.forEach(doc => vendedores.push({ id: doc.id, ...doc.data() }));
        vendedores.sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));

        vendedores.forEach(v => {
            const op = document.createElement('option');
            op.value = v.id;
            op.textContent = v.nome || "Vendedor sem nome";
            select.appendChild(op);
        });

        select.addEventListener('change', async (e) => {
            currentVendedorId = e.target.value; 
            await carregarSaldoVendedor();
            await carregarPraças(currentVendedorId);
            atualizarEstadoDosBotoes();
        });
    } catch (error) {
        console.error(error);
        showToast("Erro ao buscar vendedores.", "error");
    }
}

async function carregarSaldoVendedor() {
    if (!currentVendedorId) return;
    saldoVendedor = await ContaCorrente.getSaldo(currentEmpresaId, currentVendedorId);
    
    // Atualizar ou criar indicador de saldo no header
    let saldoIndicator = document.getElementById('saldoVendedorIndicator');
    if (!saldoIndicator) {
        const header = document.querySelector('.page-title-section');
        if (header) {
            saldoIndicator = document.createElement('div');
            saldoIndicator.id = 'saldoVendedorIndicator';
            saldoIndicator.className = 'saldo-indicator';
            header.appendChild(saldoIndicator);
        }
    }
    
    if (saldoIndicator) {
        if (saldoVendedor > 0) {
            saldoIndicator.innerHTML = `<span class="badge" style="background: #fee2e2; color: #ef4444; padding: 4px 12px; border-radius: 20px;">
                <i class="fas fa-exclamation-triangle"></i> Débito: ${formatarMoeda(saldoVendedor)}
            </span>`;
        } else if (saldoVendedor < 0) {
            saldoIndicator.innerHTML = `<span class="badge" style="background: #d1fae5; color: #10b981; padding: 4px 12px; border-radius: 20px;">
                <i class="fas fa-check-circle"></i> Crédito: ${formatarMoeda(Math.abs(saldoVendedor))}
            </span>`;
        } else {
            saldoIndicator.innerHTML = '';
        }
    }
}

async function atualizarEstadoDosBotoes() {
    const praçaSelect = document.getElementById('praçaSelect');
    const addSemanaBtn = document.getElementById('addSemanaBtn');
    const cobrancaSelect = document.getElementById('cobrançaSelect');
    const gerarCobrancaBtn = document.getElementById('gerarCobrancaFakeBtn');
    
    const praçaSemana = await verificarPraçaDaSemanaExistente();
    const cobrancaSemana = await verificarCobrancaDaSemanaExistente();
    
    document.querySelectorAll('.warning-message, .warning-message-cobranca').forEach(el => el.remove());
    
    if (praçaSemana) {
        praçaSelect.disabled = true;
        addSemanaBtn.disabled = true;
        addSemanaBtn.title = "Já existe uma praça da semana ativa";
        
        const actionItem = praçaSelect.closest('.action-item');
        if (actionItem) {
            const warning = document.createElement('small');
            warning.className = 'warning-message';
            warning.innerHTML = `<i class="fas fa-info-circle"></i> Praça da semana ativa: "${praçaSemana.cidade}"`;
            actionItem.appendChild(warning);
        }
    } else {
        praçaSelect.disabled = false;
        addSemanaBtn.disabled = false;
        addSemanaBtn.title = "Adicionar à Lista da Semana";
    }
    
    if (cobrancaSemana) {
        cobrancaSelect.disabled = true;
        gerarCobrancaBtn.disabled = true;
        gerarCobrancaBtn.title = "Já existe uma cobrança ativa";
        
        const actionItem = cobrancaSelect.closest('.action-item');
        if (actionItem) {
            const warning = document.createElement('small');
            warning.className = 'warning-message-cobranca';
            warning.innerHTML = `<i class="fas fa-info-circle"></i> Cobrança ativa: "${cobrancaSemana.cidade}"`;
            actionItem.appendChild(warning);
        }
    } else {
        cobrancaSelect.disabled = false;
        gerarCobrancaBtn.disabled = false;
        gerarCobrancaBtn.title = "Gerar Cobrança";
    }
}

async function carregarPraças(vendedorId) {
    if (!vendedorId) return;
    const grid = document.getElementById('praçasGrid');
    const actionSelect = document.getElementById('praçaSelect');
    const cobrancaSelect = document.getElementById('cobrançaSelect');

    grid.innerHTML = `<div class="empty-state"><div class="spinner"></div><p style="margin-top:15px">Carregando...</p></div>`;
    
    try {
        allPraçasCache = []; 

        // Busca 'praçadasemana' (ativas)
        const refPracaSemana = collection(db, 'empresas', currentEmpresaId, 'vendedores', vendedorId, 'praçadasemana');
        const snapSemana = await getDocs(refPracaSemana);
        
        snapSemana.forEach(doc => {
            const d = doc.data();
            allPraçasCache.push({ 
                ...d, 
                id: doc.id, 
                origem: 'praçadasemana', 
                ehCobranca: false,
                ehSemana: d.praçadasemana === true, 
                ehProx: d.proxcobranca === true,
                status: 'ativa'
            });
        });

        // Busca 'cobrançadasemana' (ativas)
        const refCobrancaSemana = collection(db, 'empresas', currentEmpresaId, 'vendedores', vendedorId, 'cobrançadasemana');
        const snapCobranca = await getDocs(refCobrancaSemana);

        snapCobranca.forEach(doc => {
            allPraçasCache.push({ 
                ...doc.data(), 
                id: doc.id, 
                origem: 'cobrançadasemana', 
                ehCobranca: true,
                ehSemana: false,
                ehProx: false,
                status: 'ativa'
            });
        });

        // Busca 'historico' (finalizadas)
        const refHistorico = collection(db, 'empresas', currentEmpresaId, 'vendedores', vendedorId, 'historico');
        const snapHistorico = await getDocs(refHistorico);

        snapHistorico.forEach(doc => {
            const data = doc.data();
            allPraçasCache.push({ 
                ...data,
                id: doc.id,
                origem: 'historico',
                ehCobranca: data.tipoAcerto === 'cobrançadasemana',
                ehSemana: data.tipoAcerto === 'praçadasemana',
                ehProx: false,
                status: 'finalizada',
                dataAcertoRealizado: data.dataAcertoRealizado,
                saldoRestante: data.saldoRestante,
                statusAcerto: data.statusAcerto
            });
        });

        // Limpa selects
        if(actionSelect) {
            actionSelect.innerHTML = '<option value="" disabled selected>Selecione...</option>';
            
            allPraçasCache.forEach(data => {
                if(data.status === 'ativa' && !data.ehCobranca && !data.ehSemana && data.origem === 'praçadasemana') {
                    const option = document.createElement('option');
                    option.value = data.id;
                    option.textContent = data.cidade;
                    actionSelect.appendChild(option);
                }
            });
        }
        
        if(cobrancaSelect) {
            cobrancaSelect.innerHTML = '<option value="" disabled selected>Selecione...</option>';
            
            allPraçasCache.forEach(data => {
                if(data.status === 'ativa' && data.proxcobranca === true && !data.ehCobranca && data.origem === 'praçadasemana') {
                    const option = document.createElement('option');
                    option.value = data.id;
                    option.textContent = `${data.cidade} (${data.dataAcerto || 'Sem data'})`;
                    cobrancaSelect.appendChild(option);
                }
            });
        }

        if (allPraçasCache.length === 0) {
            grid.innerHTML = `<div class="empty-state"><p>Nenhuma praça encontrada.</p></div>`;
            return;
        }

        // Ordenação
        allPraçasCache.sort((a, b) => {
            // Primeiro as ativas, depois as finalizadas
            if (a.status === 'ativa' && b.status !== 'ativa') return -1;
            if (a.status !== 'ativa' && b.status === 'ativa') return 1;
            
            // Dentro das ativas, manter ordem anterior
            if (a.status === 'ativa') {
                if (a.ehCobranca && !b.ehCobranca) return -1;
                if (!a.ehCobranca && b.ehCobranca) return 1;
                if (a.ehProx && !b.ehProx) return -1;
                if (!a.ehProx && b.ehProx) return 1;
                if (a.ehSemana && !b.ehSemana) return -1;
                if (!a.ehSemana && b.ehSemana) return 1;
            }
            
            // Dentro das finalizadas, ordenar por data de acerto (mais recente primeiro)
            if (a.status === 'finalizada' && b.status === 'finalizada') {
                const dA = a.dataAcertoRealizado || '';
                const dB = b.dataAcertoRealizado || '';
                return dB.localeCompare(dA);
            }
            
            const dA = a.criadoEm || a.dataInicio || '';
            const dB = b.criadoEm || b.dataInicio || '';
            return dB.localeCompare(dA);
        });

        await atualizarEstadoDosBotoes();
        aplicarFiltros(); 

    } catch (error) {
        console.error(error);
        grid.innerHTML = `<div class="empty-state" style="color:var(--danger)">Erro: ${error.message}</div>`;
    }
}

// =========================================
// RENDERIZAR GRID - CORRIGIDO (REMOVER BOTÃO FINALIZAR)
// =========================================
function renderizarGrid(lista) {
    const grid = document.getElementById('praçasGrid');
    grid.innerHTML = '';

    if (lista.length === 0) {
        grid.innerHTML = '<div class="empty-state"><p>Nenhuma praça encontrada com os filtros atuais.</p></div>';
        return;
    }

    const fragment = document.createDocumentFragment();

    lista.forEach(p => {
        const card = document.createElement('div');
        
        if (p.origem === 'cobrançadasemana') p.ehCobranca = true;

        let statusClass = 'status-active';
        let badgesHtml = '';
        let botoesEspeciais = '';

        // Se for praça finalizada
        if (p.status === 'finalizada') {
            statusClass = 'status-finished';
            
            // Badge de status do acerto
            let statusAcertoBadge = '';
            if (p.statusAcerto === 'pendente') {
                statusAcertoBadge = `<span class="status-badge" style="background:#fee2e2; color:#ef4444;"><i class="fas fa-exclamation-triangle"></i> Débito: ${formatarMoeda(p.saldoRestante)}</span>`;
            } else if (p.statusAcerto === 'credito') {
                statusAcertoBadge = `<span class="status-badge" style="background:#d1fae5; color:#10b981;"><i class="fas fa-check-circle"></i> Crédito: ${formatarMoeda(Math.abs(p.saldoRestante))}</span>`;
            } else {
                statusAcertoBadge = `<span class="status-badge" style="background:#f3f4f6; color:#636e72;"><i class="fas fa-check"></i> Quitado</span>`;
            }
            
            badgesHtml = `
                <span class="status-badge" style="background:#f3f4f6; color:#636e72;"><i class="fas fa-history"></i> Finalizada</span>
                ${statusAcertoBadge}
            `;
            
            // Botões especiais para praças finalizadas (APENAS QUITAR DÉBITO)
            if (p.statusAcerto === 'pendente' && p.saldoRestante > 0) {
                botoesEspeciais = `
                    <button class="btn-card btn-pagar-debito" style="color:#10b981; border-color:#10b981;" title="Quitar Débito">
                        <i class="fas fa-check-double"></i> Quitar Débito
                    </button>
                `;
            }
        } 
        // Se for praça ativa
        else {
            if (p.ehCobranca) {
                statusClass = 'status-destaque';
                badgesHtml = '<span class="status-badge badge-destaque" style="background:#ef4444; color:white;"><i class="fas fa-file-invoice-dollar"></i> Cobrança</span>';
                
                // REMOVIDO: Botão de finalizar cobrança
                // Agora só tem botões de ação quando necessário
                if (p.ehSemana) {
                    botoesEspeciais = `
                        <button class="btn-card btn-remover-semana" title="Remover da lista da Semana">
                            <i class="fas fa-minus-circle"></i> Remover da Semana
                        </button>
                    `;
                }
            } 
            else if (p.ehProx) {
                statusClass = 'status-proxcobranca'; 
                badgesHtml = '<span class="status-badge badge-proxcobranca"><i class="fas fa-exclamation-triangle"></i> Prox. Cobrança</span>';
                
                if (p.ehSemana) {
                     badgesHtml += '<span class="status-badge badge-semana" style="margin-left:4px;"><i class="fas fa-star"></i> Da Semana</span>';
                     botoesEspeciais = `
                        <button class="btn-card btn-remover-semana" title="Remover da lista da Semana">
                            <i class="fas fa-minus-circle"></i> Remover da Semana
                        </button>
                    `;
                }
            }
            else if (p.ehSemana) {
                statusClass = 'status-semana'; 
                badgesHtml = '<span class="status-badge badge-semana"><i class="fas fa-star"></i> Da Semana</span>';
                
                botoesEspeciais = `
                    <button class="btn-card btn-remover-semana" title="Remover da lista da Semana">
                        <i class="fas fa-minus-circle"></i> Remover da Semana
                    </button>
                `;
            }
        }

        card.className = `praça-card ${statusClass}`;
        
        const dataInicioFmt = formatDate(p.dataInicio);
        const dataAcertoFmt = formatDate(p.dataAcerto);
        const totalCarga = p.totalCarga || 'R$ 0,00';
        
        // Adicionar data de finalização se for histórica
        let dataFinalizacaoHtml = '';
        if (p.status === 'finalizada' && p.dataAcertoRealizado) {
            dataFinalizacaoHtml = `
                <div class="info-item" style="grid-column: 1/-1;">
                    <span>Finalizado em</span>
                    <span>${formatDate(p.dataAcertoRealizado)}</span>
                </div>
            `;
        }

        card.innerHTML = `
            <div class="praça-content">
                <div class="praça-top">
                    <div class="city-name" style="display:flex; align-items:center; gap:8px;">
                        ${p.cidade || 'Sem Cidade'}
                        <div class="badges-container">${badgesHtml}</div>
                    </div>
                </div>
                
                <div class="info-grid">
                    <div class="info-item">
                        <span>Início</span>
                        <span>${dataInicioFmt}</span>
                    </div>
                    <div class="info-item">
                        <span>Acerto</span>
                        <span>${dataAcertoFmt}</span>
                    </div>
                    ${dataFinalizacaoHtml}
                    <div class="info-item" style="grid-column: 1/-1; border-top:1px solid #eee; padding-top:5px; margin-top:5px;">
                        <span>Total Carga</span>
                        <span>${totalCarga}</span>
                    </div>
                </div>

                <div class="praça-footer">
                    ${p.status === 'finalizada' ? '' : `
                        <button class="btn-card btn-editar" title="Alterar Datas">
                            <i class="fas fa-calendar-alt"></i> Datas
                        </button>
                    `}
                    <button class="btn-card btn-ver">
                        <i class="fas fa-eye"></i> Detalhes
                    </button>
                    ${botoesEspeciais}
                </div>
            </div>
        `;
        
        const btnEdit = card.querySelector('.btn-editar');
        if(btnEdit && p.status !== 'finalizada') {
            btnEdit.addEventListener('click', () => abrirModalEdicao(p));
        }

        const btnVer = card.querySelector('.btn-ver');
        btnVer.addEventListener('click', () => {
            let collectionParam;
            
            if (p.status === 'finalizada') {
                collectionParam = 'historico';
            } else {
                collectionParam = p.origem || (p.ehCobranca ? 'cobrançadasemana' : 'praçadasemana');
            }
            
            window.location.href = `praçadetalhes.html?id=${p.id}&vendedorId=${currentVendedorId}&collection=${collectionParam}`;
        });

        const btnRemSemana = card.querySelector('.btn-remover-semana');
        if(btnRemSemana) {
            btnRemSemana.addEventListener('click', () => {
                if(confirm(`Remover "${p.cidade}" da lista Da Semana?`)) {
                    removerDaSemana(p);
                }
            });
        }

        // REMOVIDO: Event listener do btnFinalizarCobranca

        const btnPagarDebito = card.querySelector('.btn-pagar-debito');
        if(btnPagarDebito) {
            btnPagarDebito.addEventListener('click', () => {
                abrirModalPagamento(p);
            });
        }

        fragment.appendChild(card);
    });

    grid.appendChild(fragment);
}

// =========================================
// MODAL DE PAGAMENTO DE DÉBITO
// =========================================
function abrirModalPagamento(praca) {
    // Criar modal se não existir
    let modal = document.getElementById('modalPagamento');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'modalPagamento';
        modal.className = 'modal-overlay';
        modal.innerHTML = `
            <div class="modal-content" style="max-width: 400px;">
                <div class="modal-header">
                    <h3><i class="fas fa-money-bill-wave"></i> Quitar Débito</h3>
                    <button class="modal-close" id="closePagamentoModal">&times;</button>
                </div>
                <div class="modal-body">
                    <p id="pracaDebitoInfo">Carregando...</p>
                    <div class="form-group" style="margin-top: 20px;">
                        <label>Valor do Pagamento</label>
                        <input type="number" id="valorPagamento" class="form-control" step="0.01" min="0.01" style="width:100%; padding:10px; border:1px solid var(--border-color); border-radius:8px;">
                    </div>
                    <p class="hint-text" style="margin-top:10px; color:var(--text-light);">
                        <i class="fas fa-info-circle"></i> O valor será abatido do saldo devedor.
                    </p>
                </div>
                <div class="modal-actions" style="padding:20px; border-top:1px solid var(--border-color);">
                    <button class="btn btn-white" id="cancelarPagamento">Cancelar</button>
                    <button class="btn btn-primary" id="confirmarPagamento">Confirmar Pagamento</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        
        // Event listeners
        document.getElementById('closePagamentoModal').addEventListener('click', () => {
            modal.style.display = 'none';
        });
        document.getElementById('cancelarPagamento').addEventListener('click', () => {
            modal.style.display = 'none';
        });
        document.getElementById('confirmarPagamento').addEventListener('click', async () => {
            const valor = parseFloat(document.getElementById('valorPagamento').value);
            if (isNaN(valor) || valor <= 0) {
                showToast('Digite um valor válido', 'error');
                return;
            }
            if (valor > praca.saldoRestante) {
                showToast('Valor não pode ser maior que o débito', 'error');
                return;
            }
            await pagarDebito(praca, valor);
            modal.style.display = 'none';
        });
    }
    
    document.getElementById('pracaDebitoInfo').innerHTML = `
        <strong>Praça:</strong> ${praca.cidade}<br>
        <strong>Débito:</strong> ${formatarMoeda(praca.saldoRestante)}
    `;
    document.getElementById('valorPagamento').value = praca.saldoRestante;
    modal.style.display = 'flex';
}

async function pagarDebito(praca, valor) {
    toggleLoading(true, "Processando pagamento...");
    
    try {
        // Registrar pagamento na conta corrente
        const resultado = await ContaCorrente.pagarDebito(
            currentEmpresaId,
            currentVendedorId,
            valor,
            praca.id
        );
        
        if (!resultado.sucesso) {
            throw new Error(resultado.erro);
        }
        
        // Atualizar o saldo restante da praça no histórico
        const novoSaldoRestante = praca.saldoRestante - valor;
        const praçaRef = doc(db, 'empresas', currentEmpresaId, 'vendedores', currentVendedorId, 'historico', praca.id);
        
        await updateDoc(praçaRef, {
            saldoRestante: novoSaldoRestante,
            statusAcerto: novoSaldoRestante === 0 ? 'quitado' : 'pendente'
        });
        
        // Atualizar saldo do vendedor na interface
        await carregarSaldoVendedor();
        
        // Recarregar praças para mostrar novo status
        await carregarPraças(currentVendedorId);
        
        showToast(`Pagamento de ${formatarMoeda(valor)} realizado com sucesso!`, 'success');
        
    } catch (error) {
        console.error('Erro ao pagar débito:', error);
        showToast('Erro ao processar pagamento', 'error');
    } finally {
        toggleLoading(false);
    }
}

function aplicarFiltros() {
    const termo = document.getElementById('searchPraça')?.value.toLowerCase() || '';
    const filtroStatus = document.getElementById('filterStatus')?.value || 'all';
    const filterMonth = document.getElementById('filterMonth')?.value || '';

    const filtrados = allPraçasCache.filter(p => {
        const matchTexto = (p.cidade || '').toLowerCase().includes(termo);
        
        let matchStatus = true;
        if (filtroStatus === 'semana') matchStatus = (p.ehSemana || p.ehCobranca || p.ehProx) && p.status === 'ativa';
        if (filtroStatus === 'active') matchStatus = p.status === 'ativa';
        if (filtroStatus === 'finished') matchStatus = p.status === 'finalizada';
        
        let matchMonth = true;
        if (filterMonth && p.dataAcerto) {
            const dataAcerto = p.dataAcerto.substring(0, 7); // YYYY-MM
            matchMonth = dataAcerto === filterMonth;
        }
        
        return matchTexto && matchStatus && matchMonth;
    });

    renderizarGrid(filtrados);
}

// --- Ações (mantidas iguais) ---
async function adicionarNaSemana() {
    const praçaId = document.getElementById('praçaSelect').value;
    if(!praçaId || !currentVendedorId) return showToast("Selecione uma praça!", "error");

    const praçaExistente = await verificarPraçaDaSemanaExistente();
    if (praçaExistente) {
        showToast(`Já existe uma praça da semana: "${praçaExistente.cidade}"`, "error");
        await atualizarEstadoDosBotoes();
        return;
    }

    toggleLoading(true);
    try {
        const docRef = doc(db, 'empresas', currentEmpresaId, 'vendedores', currentVendedorId, 'praçadasemana', praçaId);
        await updateDoc(docRef, { 
            praçadasemana: true,
            dataAtivacaoSemana: new Date().toISOString()
        });
        
        showToast("Adicionada à lista Da Semana!", "success");
        await carregarPraças(currentVendedorId);
    } catch(err) {
        showToast("Erro: " + err.message, "error");
    } finally {
        toggleLoading(false);
    }
}

async function removerDaSemana(praça) {
    toggleLoading(true);
    try {
        const idDaPraca = typeof praça === 'string' ? praça : praça.id;
        
        const praçaRef = doc(db, 'empresas', currentEmpresaId, 'vendedores', currentVendedorId, 'praçadasemana', idDaPraca);

        await updateDoc(praçaRef, {
            praçadasemana: false,
            proxcobranca: true
        });    

        showToast("Removida da lista Da Semana.", "success");
        await carregarPraças(currentVendedorId);
    } catch(err) {
        console.error(err);
        showToast("Erro: " + err.message, "error");
    } finally {
        toggleLoading(false);
    }
}

// =========================================
// GERAR COBRANÇA - CORRIGIDO (REMOVE DA PRAÇADASEMANA)
// =========================================
async function gerarCobranca() {
    const praçaId = document.getElementById('cobrançaSelect').value;
    if(!praçaId || !currentVendedorId) return showToast("Selecione uma praça!", "error");
    
    // Verificar novamente antes de gerar
    const cobrancaExistente = await verificarCobrancaDaSemanaExistente();
    if (cobrancaExistente) {
        showToast(`Já existe uma cobrança ativa: "${cobrancaExistente.cidade}"`, "error");
        await atualizarEstadoDosBotoes();
        return;
    }
    
    const praçaOrigemData = allPraçasCache.find(p => p.id === praçaId);
    if(!praçaOrigemData) return;

    toggleLoading(true, "Movendo praça para cobrança...");
    
    try {
        const batch = writeBatch(db);
        const pathBase = ['empresas', currentEmpresaId, 'vendedores', currentVendedorId];
        
        // Referências
        const docOrigemRef = doc(db, ...pathBase, 'praçadasemana', praçaId);
        const docDestinoRef = doc(db, ...pathBase, 'cobrançadasemana', praçaId);
        
        // =========================================
        // 1. COPIAR TODAS AS SUBCOLEÇÕES
        // =========================================
        
        // Clientes e seus kits
        const clientesRef = collection(docOrigemRef, 'clientes');
        const clientesSnap = await getDocs(clientesRef);
        
        for (const clienteDoc of clientesSnap.docs) {
            const clienteId = clienteDoc.id;
            const clienteData = clienteDoc.data();
            
            // Criar cliente no destino
            const clienteDestinoRef = doc(docDestinoRef, 'clientes', clienteId);
            batch.set(clienteDestinoRef, clienteData);
            
            // Copiar kits deste cliente
            const kitsRef = collection(db, ...pathBase, 'praçadasemana', praçaId, 'clientes', clienteId, 'kits');
            const kitsSnap = await getDocs(kitsRef);
            
            for (const kitDoc of kitsSnap.docs) {
                const kitId = kitDoc.id;
                const kitData = kitDoc.data();
                
                const kitDestinoRef = doc(docDestinoRef, 'clientes', clienteId, 'kits', kitId);
                batch.set(kitDestinoRef, kitData);
            }
        }
        
        // Produtos
        const produtosRef = collection(docOrigemRef, 'produtos');
        const produtosSnap = await getDocs(produtosRef);
        
        for (const produtoDoc of produtosSnap.docs) {
            const produtoId = produtoDoc.id;
            const produtoData = produtoDoc.data();
            
            const produtoDestinoRef = doc(docDestinoRef, 'produtos', produtoId);
            batch.set(produtoDestinoRef, produtoData);
        }
        
        // =========================================
        // 2. CRIAR DOCUMENTO DA COBRANÇA
        // =========================================
        const novaCobrancaData = {
            ativa: true,
            cidade: toUpperCaseInput(praçaOrigemData.cidade || ""),
            copiadoEm: new Date().toISOString(),
            dataAcerto: praçaOrigemData.dataAcerto || "",
            dataInicio: praçaOrigemData.dataInicio || "",
            origemDosKits: "Movido de Praça da Semana",
            praçaId: praçaId,
            praçadasemana: false,
            tipo: "cobranca",
            totalCarga: praçaOrigemData.totalCarga || "R$ 0,00",
            vendedorId: currentVendedorId
        };
        
        batch.set(docDestinoRef, novaCobrancaData);
        
        // =========================================
        // 3. DELETAR A PRAÇA ORIGINAL (PRAÇADASEMANA)
        // =========================================
        batch.delete(docOrigemRef);
        
        // Executar todas as operações
        await batch.commit();
        
        showToast("Praça movida para cobrança com sucesso!", "success");
        
        // Recarregar lista
        await carregarPraças(currentVendedorId);
        
    } catch(err) {
        console.error('Erro detalhado:', err);
        showToast("Erro ao gerar cobrança: " + err.message, "error");
    } finally {
        toggleLoading(false);
    }
}

async function finalizarCobranca(praça) {
    toggleLoading(true, "Movendo para histórico...");
    try {
        const batch = writeBatch(db);
        const vendedorPath = ['empresas', currentEmpresaId, 'vendedores', currentVendedorId];
        
        const cobrancaRef = doc(db, ...vendedorPath, 'cobrançadasemana', praça.id);
        const historicoRef = doc(collection(db, ...vendedorPath, 'historico'));
        
        const dadosHistorico = {
            ...praça,
            dataFinalizacao: new Date().toISOString(),
            tipo: 'Cobrança Finalizada'
        };
        delete dadosHistorico.id; 

        batch.set(historicoRef, dadosHistorico);
        batch.delete(cobrancaRef);

        await batch.commit();

        showToast("Cobrança finalizada e arquivada.", "success");
        await carregarPraças(currentVendedorId);
    } catch (err) {
        console.error(err);
        showToast("Erro: " + err.message, "error");
    } finally {
        toggleLoading(false);
    }
}

// --- Modal Edição ---
function abrirModalEdicao(praça) {
    const modal = document.getElementById('editModal');
    document.getElementById('editPraçaId').value = praça.id;
    document.getElementById('editPraçaId').dataset.origem = praça.origem; 
    document.getElementById('editDataInicio').value = praça.dataInicio ? praça.dataInicio.split('T')[0] : '';
    document.getElementById('editDataAcerto').value = praça.dataAcerto || '';
    modal.style.display = 'flex';
}

function fecharModalEdicao() { 
    document.getElementById('editModal').style.display = 'none'; 
}

async function salvarEdicao(e) {
    e.preventDefault();
    const inputId = document.getElementById('editPraçaId');
    const praçaId = inputId.value;
    const origem = inputId.dataset.origem || 'praçadasemana';

    const nInicio = document.getElementById('editDataInicio').value;
    const nAcerto = document.getElementById('editDataAcerto').value;

    toggleLoading(true);
    try {
        const docRef = doc(db, 'empresas', currentEmpresaId, 'vendedores', currentVendedorId, origem, praçaId);
        await updateDoc(docRef, { dataInicio: nInicio, dataAcerto: nAcerto });
        
        showToast('Datas atualizadas!', 'success');
        fecharModalEdicao();
        await carregarPraças(currentVendedorId);
    } catch (err) { 
        showToast(err.message, 'error'); 
    } finally { 
        toggleLoading(false); 
    }
}

// --- Init ---
document.addEventListener('DOMContentLoaded', () => {
    onAuthStateChanged(auth, (user) => {
        if (user) {
            currentEmpresaId = user.uid;
            carregarVendedores();
        } else { 
            window.location.href = 'index.html'; 
        }
    });

    document.getElementById('searchPraça')?.addEventListener('input', aplicarFiltros);
    document.getElementById('filterStatus')?.addEventListener('change', aplicarFiltros);
    document.getElementById('filterMonth')?.addEventListener('change', aplicarFiltros);
    document.getElementById('refreshBtn')?.addEventListener('click', () => currentVendedorId && carregarPraças(currentVendedorId));
    
    document.getElementById('addSemanaBtn')?.addEventListener('click', adicionarNaSemana);
    document.getElementById('gerarCobrancaFakeBtn')?.addEventListener('click', gerarCobranca);

    document.getElementById('closeEditModal')?.addEventListener('click', fecharModalEdicao);
    document.getElementById('cancelEditBtn')?.addEventListener('click', fecharModalEdicao);
    document.getElementById('editForm')?.addEventListener('submit', salvarEdicao);

    const inputInicio = document.getElementById('dataInicio');
    if(inputInicio) {
        inputInicio.addEventListener('change', (e) => {
            if(e.target.value) {
                const parts = e.target.value.split('-');
                const d = new Date(parts[0], parts[1]-1, parts[2]);
                d.setDate(d.getDate() + 56);
                const dia = String(d.getDate()).padStart(2, '0');
                const mes = String(d.getMonth() + 1).padStart(2, '0');
                const ano = d.getFullYear();
                document.getElementById('dataAcerto').value = `${ano}-${mes}-${dia}`;
            }
        });
    }

    const cidadeInput = document.getElementById('cidadePraça');
    if (cidadeInput) {
        cidadeInput.addEventListener('input', function(e) {
            e.target.value = e.target.value.toUpperCase();
        });
    }

    const formAdd = document.getElementById('addPraçaForm');
    if(formAdd) {
        formAdd.addEventListener('submit', async (e) => {
            e.preventDefault();
            if(!currentVendedorId) return showToast('Selecione um vendedor!', 'error');

            toggleLoading(true);
            try {
                const novaPraça = {
                    cidade: toUpperCaseInput(document.getElementById('cidadePraça').value),
                    dataInicio: document.getElementById('dataInicio').value,
                    dataAcerto: document.getElementById('dataAcerto').value,
                    criadoEm: new Date().toISOString(),
                    finalizada: false,
                    totalCarga: "R$ 0,00"
                };

                await addDoc(collection(db, 'empresas', currentEmpresaId, 'vendedores', currentVendedorId, 'praçadasemana'), novaPraça);

                showToast('Praça criada com sucesso!', 'success');
                formAdd.reset();
                await carregarPraças(currentVendedorId);
            } catch (err) { 
                console.error(err);
                showToast(err.message, 'error'); 
            } finally { 
                toggleLoading(false); 
            }
        });
    }
});