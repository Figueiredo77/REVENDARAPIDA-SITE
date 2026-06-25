// dashboard.js
import { auth, db } from './firebaseConfig.js';
import { 
    onAuthStateChanged,
    signOut 
} from "https://www.gstatic.com/firebasejs/9.0.0/firebase-auth.js";
import { 
    collection, 
    doc, 
    getDoc, 
    getDocs 
} from "https://www.gstatic.com/firebasejs/9.0.0/firebase-firestore.js";

// =========================================
// STATE GLOBAL
// =========================================
const state = {
    empresaId: null,
    currentUser: null,
    currentDate: new Date(),
    eventsData: [], // Eventos para o calendário
    monthNames: ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
};

// =========================================
// ELEMENTOS DA UI
// =========================================
const UI = {
    empresaNome: document.getElementById('empresaNome'),
    pracasList: document.getElementById('pracasList'),
    cobrancasList: document.getElementById('cobrancasList'),
    modal: document.getElementById('detailsModal'),
    modalTitle: document.getElementById('modalTitle'),
    modalBody: document.getElementById('modalBody'),
    verDetalhesBtn: document.getElementById('verDetalhesBtn'),
    logoutBtn: document.getElementById('logoutButton'),
    monthYear: document.getElementById('monthYear'),
    calendarDays: document.getElementById('calendarDays'),
    prevMonthBtn: document.getElementById('prevMonth'),
    nextMonthBtn: document.getElementById('nextMonth'),
    totalPracas: document.getElementById('totalPracas'),
    totalCobrancas: document.getElementById('totalCobrancas'),
    totalFinalizadas: document.getElementById('totalFinalizadas')
};

// =========================================
// INICIALIZAÇÃO
// =========================================
document.addEventListener('DOMContentLoaded', () => {
    console.log("DOM carregado, iniciando dashboard...");
    initAuth();
    initModalEvents();
    initCalendarControls();
});

// =========================================
// AUTENTICAÇÃO
// =========================================
// ATUALIZADO: Verificação de bloqueio embutida na checagem de sessão ativa
function initAuth() {
    onAuthStateChanged(auth, async (user) => {
        if (user) {
            try {
                // Busca os dados da empresa na hora de abrir o dashboard
                const docRef = doc(db, 'empresas', user.uid);
                const docSnap = await getDoc(docRef);
                
                if (docSnap.exists()) {
                    const data = docSnap.data();
                    
                    const isBloqueado = data.statusPagamento === "bloqueado";
                    const isLicencaInativa = data.licencaAtiva === false;
                    
                    let isExpirado = false;
                    if (data.dataDeExpiracao) {
                        const dataExpiracao = new Date(data.dataDeExpiracao);
                        if (dataExpiracao < new Date()) {
                            isExpirado = true;
                        }
                    }

                    // Se estiver bloqueado, desloga e expulsa para a tela de bloqueado imediatamente
                    if (isBloqueado || isLicencaInativa || isExpirado) {
                        await signOut(auth);
                        window.location.href = 'bloqueado.html';
                        return; // Interrompe o carregamento
                    }
                } else {
                    // Documento não existe
                    await signOut(auth);
                    window.location.href = 'index.html';
                    return;
                }

                // Se passou nas verificações, carrega o app normalmente
                console.log("Usuário autenticado e ativo:", user.uid);
                state.currentUser = user;
                state.empresaId = user.uid;
                initializeApp();

            } catch (error) {
                console.error("Erro ao checar status da conta:", error);
                await signOut(auth);
                window.location.href = 'index.html';
            }
        } else {
            console.log("Usuário não autenticado, redirecionando...");
            window.location.href = 'index.html';
        }
    });

    if (UI.logoutBtn) {
        UI.logoutBtn.addEventListener('click', async () => {
            try {
                await signOut(auth);
                window.location.href = 'index.html';
            } catch (error) {
                console.error('Erro ao fazer logout:', error);
            }
        });
    }
}

// =========================================
// INICIALIZAÇÃO DA APLICAÇÃO
// =========================================
async function initializeApp() {
    try {
        await loadEmpresaInfo();
        await loadDashboardData();
    } catch (error) {
        console.error("Erro fatal:", error);
        showError("Erro ao carregar dashboard");
    }
}

// =========================================
// CARREGAR INFORMAÇÕES DA EMPRESA
// =========================================
async function loadEmpresaInfo() {
    try {
        const docRef = doc(db, 'empresas', state.empresaId);
        const snapshot = await getDoc(docRef);
        
        if (snapshot.exists()) {
            const dados = snapshot.data();
            const nomeEmpresa = dados.nome || dados.razaoSocial || 'Empresa';
            if (UI.empresaNome) UI.empresaNome.textContent = nomeEmpresa;
        } else {
            if (UI.empresaNome) UI.empresaNome.textContent = "Empresa";
        }
    } catch (e) {
        console.error("Erro ao buscar empresa:", e);
        if (UI.empresaNome) UI.empresaNome.textContent = "Empresa";
    }
}

// =========================================
// CARREGAR DADOS DO DASHBOARD
// =========================================
async function loadDashboardData() {
    try {
        console.log("Carregando dados do dashboard...");
        
        // Mostrar loading
        if (UI.pracasList) UI.pracasList.innerHTML = '<div class="loading-spinner"></div>';
        if (UI.cobrancasList) UI.cobrancasList.innerHTML = '<div class="loading-spinner"></div>';

        // Buscar vendedores
        const vendedoresRef = collection(db, 'empresas', state.empresaId, 'vendedores');
        const vendedoresSnap = await getDocs(vendedoresRef);

        if (vendedoresSnap.empty) {
            console.log("Nenhum vendedor encontrado");
            renderNoData(UI.pracasList, 'Nenhum vendedor cadastrado');
            renderNoData(UI.cobrancasList, 'Nenhum vendedor cadastrado');
            atualizarKPIs(0, 0);
            renderCalendar();
            return;
        }

        let todasPracas = [];
        let todasCobrancas = [];
        state.eventsData = []; // Limpar eventos antigos

        // Processar cada vendedor
        for (const vendedorDoc of vendedoresSnap.docs) {
            const vendedorData = vendedorDoc.data();
            const vendedorId = vendedorDoc.id;
            const vendedorNome = vendedorData.nome || 'Vendedor';

            console.log(`Processando vendedor: ${vendedorNome} (${vendedorId})`);

            // Buscar praças da semana
            try {
                const pracasRef = collection(db, 'empresas', state.empresaId, 'vendedores', vendedorId, 'praçadasemana');
                const pracasSnap = await getDocs(pracasRef);

                pracasSnap.forEach(doc => {
                    const data = doc.data();
                    console.log("Praça encontrada:", data);
                    
                    const item = { 
                        id: doc.id, 
                        ...data, 
                        _vendedorNome: vendedorNome, 
                        _vendedorId: vendedorId,
                        _tipoOriginal: 'praçadasemana',
                        _tipo: 'praça'
                    };
                    
                    // Adicionar à lista se for praça da semana
                    if (data.praçadasemana === true) {
                        todasPracas.push(item);
                    }
                    
                    // Adicionar ao calendário pela DATA DE INÍCIO (quando começa)
                    if (data.dataInicio) {
                        state.eventsData.push({ 
                            date: data.dataInicio, 
                            type: 'praca', 
                            subType: 'inicio',
                            data: item,
                            displayName: '🟡 Início Praça'
                        });
                        console.log(`Evento de PRAÇA (INÍCIO) adicionado: ${data.dataInicio} - ${data.cidade}`);
                    }
                    
                    // Adicionar ao calendário pela DATA DE ACERTO (quando vence)
                    if (data.dataAcerto) {
                        state.eventsData.push({ 
                            date: data.dataAcerto, 
                            type: 'praca', 
                            subType: 'acerto',
                            data: item,
                            displayName: '📅 Acerto Praça'
                        });
                        console.log(`Evento de PRAÇA (ACERTO) adicionado: ${data.dataAcerto} - ${data.cidade}`);
                    }
                });
            } catch (e) {
                console.error(`Erro ao buscar praças do vendedor ${vendedorId}:`, e);
            }

            // Buscar cobranças da semana
            try {
                const cobrancasRef = collection(db, 'empresas', state.empresaId, 'vendedores', vendedorId, 'cobrançadasemana');
                const cobrancasSnap = await getDocs(cobrancasRef);

                cobrancasSnap.forEach(doc => {
                    const data = doc.data();
                    console.log("Cobrança encontrada:", data);
                    
                    const item = { 
                        id: doc.id, 
                        ...data, 
                        _vendedorNome: vendedorNome, 
                        _vendedorId: vendedorId,
                        _tipoOriginal: 'cobrançadasemana',
                        _tipo: 'cobrança'
                    };
                    
                    todasCobrancas.push(item);
                    
                    // Adicionar ao calendário pela DATA DE INÍCIO (quando começa a cobrança)
                    if (data.dataInicio) {
                        state.eventsData.push({ 
                            date: data.dataInicio, 
                            type: 'cobranca', 
                            subType: 'inicio',
                            data: item,
                            displayName: '🔴 Início Cobrança'
                        });
                        console.log(`Evento de COBRANÇA (INÍCIO) adicionado: ${data.dataInicio} - ${data.cidade}`);
                    }
                    
                    // Adicionar ao calendário pela DATA DE ACERTO (quando vence a cobrança)
                    if (data.dataAcerto) {
                        state.eventsData.push({ 
                            date: data.dataAcerto, 
                            type: 'cobranca', 
                            subType: 'acerto',
                            data: item,
                            displayName: '⚠️ Vencimento Cobrança'
                        });
                        console.log(`Evento de COBRANÇA (ACERTO) adicionado: ${data.dataAcerto} - ${data.cidade}`);
                    }
                });
            } catch (e) {
                console.error(`Erro ao buscar cobranças do vendedor ${vendedorId}:`, e);
            }
        }

        console.log("Total de praças:", todasPracas.length);
        console.log("Total de cobranças:", todasCobrancas.length);
        console.log("Total de eventos:", state.eventsData.length);
        
        // Log para verificar eventos no mesmo dia
        const eventosPorData = {};
        state.eventsData.forEach(e => {
            if (!eventosPorData[e.date]) {
                eventosPorData[e.date] = [];
            }
            eventosPorData[e.date].push(e);
        });
        
        // Mostrar datas com múltiplos eventos
        Object.keys(eventosPorData).forEach(data => {
            if (eventosPorData[data].length > 1) {
                console.log(`Data ${data} tem ${eventosPorData[data].length} eventos:`, 
                    eventosPorData[data].map(e => `${e.type} (${e.subType}) - ${e.data.cidade}`));
            }
        });

        // Atualizar KPIs
        atualizarKPIs(todasPracas.length, todasCobrancas.length);

        // Ordenar listas
        todasPracas.sort((a, b) => (b.dataInicio || '').localeCompare(a.dataInicio || ''));
        todasCobrancas.sort((a, b) => (b.dataInicio || '').localeCompare(a.dataInicio || ''));

        // Renderizar listas
        renderPracasList(todasPracas);
        renderCobrancasList(todasCobrancas);
        
        // Renderizar calendário
        renderCalendar();

    } catch (error) {
        console.error("Erro loadDashboardData:", error);
        if (UI.pracasList) UI.pracasList.innerHTML = '<p class="error">Erro ao carregar dados</p>';
        if (UI.cobrancasList) UI.cobrancasList.innerHTML = '<p class="error">Erro ao carregar dados</p>';
    }
}


// =========================================
// ATUALIZAR KPIs
// =========================================
function atualizarKPIs(totalPracas, totalCobrancas) {
    if (UI.totalPracas) UI.totalPracas.textContent = totalPracas;
    if (UI.totalCobrancas) UI.totalCobrancas.textContent = totalCobrancas;
    
    const totalGeral = totalPracas + totalCobrancas;
    if (UI.totalFinalizadas) UI.totalFinalizadas.textContent = totalGeral;
}

// =========================================
// RENDERIZAR LISTA DE PRAÇAS
// =========================================
function renderPracasList(pracas) {
    if (!UI.pracasList) return;
    
    UI.pracasList.innerHTML = '';
    
    if (!pracas.length) {
        UI.pracasList.innerHTML = '<p class="no-data">Nenhuma praça da semana</p>';
        return;
    }

    pracas.slice(0, 5).forEach((praca, index) => {
        const card = document.createElement('div');
        card.className = 'list-item fade-in';
        card.style.animationDelay = `${index * 0.05}s`;
        
        card.innerHTML = `
            <div class="item-info">
                <h4>${praca.cidade || 'Cidade não informada'}</h4>
                <p><i class="fas fa-user"></i> ${praca._vendedorNome}</p>
            </div>
            <div class="item-date">
                ${formatDate(praca.dataAcerto)}
            </div>
        `;
        
        card.addEventListener('click', () => openDetailsModal(praca, 'praça'));
        UI.pracasList.appendChild(card);
    });
}

// =========================================
// RENDERIZAR LISTA DE COBRANÇAS
// =========================================
function renderCobrancasList(cobrancas) {
    if (!UI.cobrancasList) return;
    
    UI.cobrancasList.innerHTML = '';
    
    if (!cobrancas.length) {
        UI.cobrancasList.innerHTML = '<p class="no-data">Nenhuma cobrança ativa</p>';
        return;
    }

    cobrancas.slice(0, 5).forEach((cobranca, index) => {
        const card = document.createElement('div');
        card.className = 'list-item fade-in';
        card.style.animationDelay = `${index * 0.05}s`;
        
        card.innerHTML = `
            <div class="item-info">
                <h4>${cobranca.cidade || 'Cidade não informada'}</h4>
                <p><i class="fas fa-user"></i> ${cobranca._vendedorNome}</p>
            </div>
            <div class="item-date" style="color: var(--danger); border-color: var(--danger);">
                ${formatDate(cobranca.dataAcerto)}
            </div>
        `;
        
        card.addEventListener('click', () => openDetailsModal(cobranca, 'cobrança'));
        UI.cobrancasList.appendChild(card);
    });
}

// =========================================
// CONTROLES DO CALENDÁRIO - CORRIGIDO
// =========================================
function initCalendarControls() {
    if (UI.prevMonthBtn) {
        UI.prevMonthBtn.addEventListener('click', () => {
            console.log("Mês anterior");
            state.currentDate.setMonth(state.currentDate.getMonth() - 1);
            renderCalendar();
        });
    }
    
    if (UI.nextMonthBtn) {
        UI.nextMonthBtn.addEventListener('click', () => {
            console.log("Próximo mês");
            state.currentDate.setMonth(state.currentDate.getMonth() + 1);
            renderCalendar();
        });
    }
}

// =========================================
// RENDERIZAR CALENDÁRIO - VERSÃO MELHORADA
// =========================================
function renderCalendar() {
    if (!UI.calendarDays || !UI.monthYear) {
        console.error("Elementos do calendário não encontrados");
        return;
    }
    
    const date = state.currentDate;
    const year = date.getFullYear();
    const month = date.getMonth();
    
    UI.monthYear.textContent = `${state.monthNames[month]} ${year}`;
    UI.calendarDays.innerHTML = '';

    const firstDay = new Date(year, month, 1).getDay();
    const lastDay = new Date(year, month + 1, 0).getDate();
    const today = new Date();
    const isCurrentMonth = today.getMonth() === month && today.getFullYear() === year;

    // Dias vazios
    for (let i = 0; i < firstDay; i++) {
        UI.calendarDays.appendChild(createEmptyDay());
    }

    // Dias do mês
    for (let day = 1; day <= lastDay; day++) {
        const dateString = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const eventsToday = state.eventsData.filter(e => e.date === dateString);
        
        const dayDiv = createDay(day, dateString, eventsToday, isCurrentMonth && day === today.getDate());
        UI.calendarDays.appendChild(dayDiv);
    }
}

function createEmptyDay() {
    const div = document.createElement('div');
    div.className = 'calendar-day empty';
    return div;
}

function createDay(day, dateString, events, isToday) {
    const dayDiv = document.createElement('div');
    dayDiv.className = 'calendar-day';
    dayDiv.textContent = day;

    if (isToday) {
        dayDiv.classList.add('today');
    }

    if (events.length > 0) {
        dayDiv.classList.add('has-event');
        
        // Separar eventos por tipo e subtipo
        const pracasInicio = events.filter(e => e.type === 'praca' && e.subType === 'inicio');
        const pracasAcerto = events.filter(e => e.type === 'praca' && e.subType === 'acerto');
        const cobrancasInicio = events.filter(e => e.type === 'cobranca' && e.subType === 'inicio');
        const cobrancasAcerto = events.filter(e => e.type === 'cobranca' && e.subType === 'acerto');
        
        // Criar tooltip detalhado
        const tooltipLines = [];
        if (pracasInicio.length) tooltipLines.push(`🏁 Início Praça: ${pracasInicio.length}`);
        if (pracasAcerto.length) tooltipLines.push(`📅 Acerto Praça: ${pracasAcerto.length}`);
        if (cobrancasInicio.length) tooltipLines.push(`🔴 Início Cobrança: ${cobrancasInicio.length}`);
        if (cobrancasAcerto.length) tooltipLines.push(`⚠️ Vencimento Cobrança: ${cobrancasAcerto.length}`);
        dayDiv.title = tooltipLines.join(' • ');
        
        // Container para os indicadores
        const indicatorsDiv = document.createElement('div');
        indicatorsDiv.className = 'event-indicators';
        
        // Adicionar indicadores na ordem: Início Praça, Início Cobrança, Acertos
        if (pracasInicio.length > 0) {
            indicatorsDiv.appendChild(createEventDot('gold', 'inicio', pracasInicio.length));
        }
        
        if (cobrancasInicio.length > 0) {
            indicatorsDiv.appendChild(createEventDot('red', 'inicio', cobrancasInicio.length));
        }
        
        if (pracasAcerto.length > 0) {
            indicatorsDiv.appendChild(createEventDot('gold-light', 'acerto', pracasAcerto.length));
        }
        
        if (cobrancasAcerto.length > 0) {
            indicatorsDiv.appendChild(createEventDot('red-light', 'acerto', cobrancasAcerto.length));
        }
        
        // Se houver mais de 4 tipos de eventos, mostrar indicador de "mais"
        const totalTipos = [pracasInicio, pracasAcerto, cobrancasInicio, cobrancasAcerto].filter(t => t.length > 0).length;
        if (totalTipos > 4) {
            indicatorsDiv.appendChild(createMoreDot(events.length));
        }
        
        dayDiv.appendChild(indicatorsDiv);

        // Evento de clique
        dayDiv.addEventListener('click', (e) => {
            e.stopPropagation();
            openDayModal(dateString, events);
        });
    }

    return dayDiv;
}

function createEventDot(color, type, count) {
    const dot = document.createElement('span');
    dot.className = `event-dot ${color}`;
    if (count > 1) {
        dot.setAttribute('data-count', count);
        dot.title = `${count} evento(s)`;
    }
    return dot;
}

function createMoreDot(total) {
    const dot = document.createElement('span');
    dot.className = 'event-dot more';
    dot.textContent = '+';
    dot.title = `${total} eventos no total`;
    return dot;
}


// =========================================
// MODAL DE LISTA DO DIA - VERSÃO MELHORADA
// =========================================
function openDayModal(dateString, events) {
    if (!UI.modal || !UI.modalTitle || !UI.modalBody) return;
    
    const [year, month, day] = dateString.split('-');
    const date = new Date(year, month - 1, day);
    const formattedDate = date.toLocaleDateString('pt-BR', { 
        day: 'numeric', 
        month: 'long', 
        year: 'numeric' 
    });
    
    // Separar eventos por tipo
    const pracasInicio = events.filter(e => e.type === 'praca' && e.subType === 'inicio');
    const pracasAcerto = events.filter(e => e.type === 'praca' && e.subType === 'acerto');
    const cobrancasInicio = events.filter(e => e.type === 'cobranca' && e.subType === 'inicio');
    const cobrancasAcerto = events.filter(e => e.type === 'cobranca' && e.subType === 'acerto');
    
    UI.modalTitle.textContent = `Eventos: ${formattedDate}`;
    
    if (UI.verDetalhesBtn) {
        UI.verDetalhesBtn.style.display = 'none';
    }

    let html = '<div class="modal-list-container">';
    
    // Resumo do dia
    html += `<div class="modal-day-summary">`;
    if (pracasInicio.length) html += `<span class="summary-badge praca-inicio"><i class="fas fa-play"></i> ${pracasInicio.length} Início Praça</span>`;
    if (pracasAcerto.length) html += `<span class="summary-badge praca-acerto"><i class="fas fa-calendar-check"></i> ${pracasAcerto.length} Acerto Praça</span>`;
    if (cobrancasInicio.length) html += `<span class="summary-badge cobranca-inicio"><i class="fas fa-exclamation-circle"></i> ${cobrancasInicio.length} Início Cobrança</span>`;
    if (cobrancasAcerto.length) html += `<span class="summary-badge cobranca-acerto"><i class="fas fa-alert"></i> ${cobrancasAcerto.length} Vencimento Cobrança</span>`;
    html += `</div>`;
    
    // Agrupar por vendedor
    const eventsByVendedor = {};
    events.forEach(evt => {
        const vendedorNome = evt.data._vendedorNome || 'Vendedor';
        if (!eventsByVendedor[vendedorNome]) {
            eventsByVendedor[vendedorNome] = [];
        }
        eventsByVendedor[vendedorNome].push(evt);
    });
    
    // Listar eventos por vendedor
    Object.keys(eventsByVendedor).sort().forEach(vendedor => {
        const vendedorEvents = eventsByVendedor[vendedor];
        
        html += `<div class="modal-vendedor-section">`;
        html += `<h4 class="modal-vendedor-title"><i class="fas fa-user"></i> ${vendedor}</h4>`;
        
        // Ordenar eventos: Início Praça > Início Cobrança > Acertos
        vendedorEvents.sort((a, b) => {
            const order = { 'praca-inicio': 1, 'cobranca-inicio': 2, 'praca-acerto': 3, 'cobranca-acerto': 4 };
            const aKey = `${a.type}-${a.subType}`;
            const bKey = `${b.type}-${b.subType}`;
            return (order[aKey] || 99) - (order[bKey] || 99);
        });
        
        vendedorEvents.forEach(evt => {
            const cidade = evt.data.cidade || 'Cidade não informada';
            const totalCarga = evt.data.totalCarga || 'R$ 0,00';
            
            let tipoDisplay = '';
            let corClasse = '';
            
            if (evt.type === 'praca' && evt.subType === 'inicio') {
                tipoDisplay = '🏁 INÍCIO PRAÇA';
                corClasse = 'praca-inicio';
            } else if (evt.type === 'praca' && evt.subType === 'acerto') {
                tipoDisplay = '📅 ACERTO PRAÇA';
                corClasse = 'praca-acerto';
            } else if (evt.type === 'cobranca' && evt.subType === 'inicio') {
                tipoDisplay = '🔴 INÍCIO COBRANÇA';
                corClasse = 'cobranca-inicio';
            } else if (evt.type === 'cobranca' && evt.subType === 'acerto') {
                tipoDisplay = '⚠️ VENCIMENTO COBRANÇA';
                corClasse = 'cobranca-acerto';
            }
            
            html += `
                <div class="modal-event-item ${corClasse}" data-id="${evt.data.id}" data-vendedor="${evt.data._vendedorId}" data-tipo="${evt.type}" data-subtype="${evt.subType}">
                    <div class="event-info">
                        <strong>${cidade}</strong>
                        <span class="event-type-badge ${corClasse}">${tipoDisplay}</span>
                        <span class="event-value">${totalCarga}</span>
                    </div>
                    <div class="event-arrow">➔</div>
                </div>
            `;
        });
        
        html += `</div>`;
    });
    
    html += '</div>';
    UI.modalBody.innerHTML = html;

    // Adicionar eventos de clique
    document.querySelectorAll('.modal-event-item').forEach(item => {
        item.addEventListener('click', () => {
            const id = item.dataset.id;
            const vendedorId = item.dataset.vendedor;
            const tipo = item.dataset.tipo;
            const evento = events.find(e => e.data.id === id);
            if (evento) {
                openDetailsModal(evento.data, tipo);
            }
        });
    });

    UI.modal.style.display = "flex";
}


// =========================================
// MODAL DE DETALHES - CORRIGIDO
// =========================================
function openDetailsModal(data, tipo) {
    if (!UI.modal || !UI.modalTitle || !UI.modalBody || !UI.verDetalhesBtn) return;
    
    UI.modalTitle.textContent = tipo === 'praça' ? 'Detalhes da Praça' : 'Detalhes da Cobrança';
    UI.verDetalhesBtn.style.display = 'block';

    const totalCarga = data.totalCarga || 'R$ 0,00';
    const dataInicio = formatDate(data.dataInicio);
    const dataAcerto = formatDate(data.dataAcerto);
    
    UI.modalBody.innerHTML = `
        <div class="detail-row">
            <span>Vendedor:</span> 
            <strong>${data._vendedorNome || 'Não informado'}</strong>
        </div>
        <div class="detail-row">
            <span>Cidade:</span> 
            <strong>${data.cidade || '--'}</strong>
        </div>
        <div class="detail-row">
            <span>Data Início:</span> 
            <strong>${dataInicio}</strong>
        </div>
        <div class="detail-row">
            <span>Data Acerto:</span> 
            <strong>${dataAcerto}</strong>
        </div>
        <div class="detail-row">
            <span>Total Carga:</span> 
            <strong>${totalCarga}</strong>
        </div>
    `;

    // Configurar botão de ver detalhes
    UI.verDetalhesBtn.onclick = () => {
        const collection = tipo === 'praça' ? 'praçadasemana' : 'cobrançadasemana';
        window.location.href = `praçadetalhes.html?id=${data.id}&vendedorId=${data._vendedorId}&collection=${collection}`;
    };
    
    UI.modal.style.display = "flex";
}

// =========================================
// UTILITÁRIOS
// =========================================
function formatDate(dateString) {
    if (!dateString) return '--/--/----';
    
    try {
        if (typeof dateString === 'string' && dateString.match(/^\d{4}-\d{2}-\d{2}$/)) {
            const [year, month, day] = dateString.split('-');
            return `${day}/${month}/${year}`;
        }
        
        const date = new Date(dateString);
        if (!isNaN(date.getTime())) {
            return date.toLocaleDateString('pt-BR');
        }
        
        return dateString;
    } catch (e) {
        return dateString;
    }
}

function renderNoData(container, message) {
    if (container) {
        container.innerHTML = `<p class="no-data">${message}</p>`;
    }
}

function showError(message) {
    console.error(message);
}

// =========================================
// EVENTOS DO MODAL
// =========================================
function initModalEvents() {
    const closeBtn = document.querySelector('.close-modal');
    if (closeBtn) {
        closeBtn.addEventListener('click', () => {
            if (UI.modal) UI.modal.style.display = 'none';
        });
    }

    window.addEventListener('click', (e) => {
        if (e.target === UI.modal) {
            UI.modal.style.display = 'none';
        }
    });
}

// =========================================
// ATUALIZAÇÃO AUTOMÁTICA (opcional)
// =========================================
let refreshInterval;

function startAutoRefresh() {
    refreshInterval = setInterval(() => {
        if (state.empresaId) {
            console.log("Atualizando dados automaticamente...");
            loadDashboardData();
        }
    }, 300000); // 5 minutos
}

// Iniciar atualização automática
startAutoRefresh();

// Exportar funções se necessário
export {
    loadDashboardData,
    formatDate
};