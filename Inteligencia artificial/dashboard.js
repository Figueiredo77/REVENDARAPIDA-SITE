// dashboard.js

// Importar configurações do Firebase
import { auth, db, collection, doc, getDoc, getDocs, verificarAutenticacao, fazerLogout } from './firebaseConfig.js';

// Variáveis globais
let empresaId = null;
let currentUser = null;

// Inicialização quando a página carrega
document.addEventListener('DOMContentLoaded', function() {
    // Verificar autenticação usando sua função
    verificarAutenticacao((user) => {
        if (user) {
            currentUser = user;
            console.log("Usuário autenticado:", user.uid);
            loadEmpresaData();
        } else {
            console.log("Usuário não autenticado, redirecionando...");
            window.location.href = '/login.html';
        }
    });

    // Configurar botão de logout usando sua função
    document.getElementById('logoutButton').addEventListener('click', () => {
        fazerLogout().then(() => {
            window.location.href = '/login.html';
        });
    });

    // Configurar modal
    const modal = document.getElementById('detailsModal');
    const span = document.getElementsByClassName('close')[0];
    
    if (span) {
        span.onclick = function() {
            modal.style.display = "none";
        }
    }
    
    window.onclick = function(event) {
        if (event.target == modal) {
            modal.style.display = "none";
        }
    }
});

// Carregar dados da empresa
async function loadEmpresaData() {
    try {
        
        // Atribuir o UID do usuário diretamente como o ID da empresa
        empresaId = currentUser.uid;
        console.log("Empresa ID definido como UID do usuário:", empresaId);
        
        const empresaDocRef = doc(db, 'empresas', empresaId);
        const empresaDoc = await getDoc(empresaDocRef);
        
        if (empresaDoc.exists()) {
            const empresaData = empresaDoc.data();
            document.getElementById('empresaNome').textContent = `${empresaData.nome || 'Não informado'}`;
            
            // Agora carregar as praças e cobranças
            loadPracasSemana();
            loadCobrancasSemana();
        } else {
            console.error("Empresa não encontrada para ID:", empresaId);
        }
    } catch (error) {
        console.error("Erro ao carregar dados da empresa:", error);
    }
}

// Carregar praças da semana - MODIFICADO: buscar apenas praças com praçadasemana = true
async function loadPracasSemana() {
    try {
        if (!empresaId) {
            console.error("Empresa ID não definido");
            document.getElementById('pracasList').innerHTML = '<p class="error">Erro: Empresa não configurada.</p>';
            return;
        }
        
        const pracasList = document.getElementById('pracasList');
        
        console.log("Buscando praças da semana para empresa:", empresaId);
        
        // Buscar todos os vendedores da empresa usando API modular
        const vendedoresCollectionRef = collection(db, `empresas/${empresaId}/vendedores`);
        const vendedoresSnapshot = await getDocs(vendedoresCollectionRef);
        
        if (vendedoresSnapshot.empty) {
            pracasList.innerHTML = '<p class="no-data">Nenhum vendedor encontrado.</p>';
            return;
        }
        
        let hasPracas = false;
        
        // Para cada vendedor, verificar se tem praças da semana
        for (const vendedorDoc of vendedoresSnapshot.docs) {
            const vendedorId = vendedorDoc.id;
            console.log("Verificando vendedor:", vendedorId);
            
            try {
                // Buscar todas as praças do vendedor
                const pracasCollectionRef = collection(db, `empresas/${empresaId}/vendedores/${vendedorId}/praças`);
                const pracasSnapshot = await getDocs(pracasCollectionRef);
                
                if (!pracasSnapshot.empty) {
                    console.log(`Encontradas ${pracasSnapshot.size} praças para vendedor ${vendedorId}`);
                    
                    // Buscar dados do vendedor
                    const vendedorData = vendedorDoc.data();
                    
                    // Processar cada praça - FILTRAR apenas as com praçadasemana = true
                    pracasSnapshot.forEach(pracaDoc => {
                        const pracaData = pracaDoc.data();
                        
                        // VERIFICAR se a praça tem o campo praçadasemana como true
                        if (pracaData.praçadasemana === true) {
                            hasPracas = true;
                            console.log(`Praça da semana encontrada: ${pracaData.cidade || 'Sem nome'}`, pracaData);
                            renderPracaCard(vendedorData, pracaData, pracaDoc.id, vendedorId);
                        }
                    });
                }
            } catch (error) {
                console.error(`Erro ao buscar praças para vendedor ${vendedorId}:`, error);
            }
        }
        
        if (!hasPracas) {
            pracasList.innerHTML = '<p class="no-data">Nenhuma praça da semana encontrada.</p>';
        }
    } catch (error) {
        console.error("Erro ao carregar praças da semana:", error);
        document.getElementById('pracasList').innerHTML = '<p class="error">Erro ao carregar dados.</p>';
    }
}

// Carregar cobranças da semana
async function loadCobrancasSemana() {
    try {
        if (!empresaId) {
            console.error("Empresa ID não definido");
            document.getElementById('cobrancasList').innerHTML = '<p class="error">Erro: Empresa não configurada.</p>';
            return;
        }
        
        const cobrancasList = document.getElementById('cobrancasList');
        
        console.log("Buscando cobranças da semana para empresa:", empresaId);
        
        // Buscar todos os vendedores da empresa usando API modular
        const vendedoresCollectionRef = collection(db, `empresas/${empresaId}/vendedores`);
        const vendedoresSnapshot = await getDocs(vendedoresCollectionRef);
        
        if (vendedoresSnapshot.empty) {
            cobrancasList.innerHTML = '<p class="no-data">Nenhum vendedor encontrado.</p>';
            return;
        }
        
        let hasCobrancas = false;
        
        // Para cada vendedor, verificar se tem cobranças da semana
        for (const vendedorDoc of vendedoresSnapshot.docs) {
            const vendedorId = vendedorDoc.id;
            console.log("Verificando cobranças para vendedor:", vendedorId);
            
            try {
                const cobrancasCollectionRef = collection(db, `empresas/${empresaId}/vendedores/${vendedorId}/cobrançadasemana`);
                const cobrancasSnapshot = await getDocs(cobrancasCollectionRef);
                
                if (!cobrancasSnapshot.empty) {
                    hasCobrancas = true;
                    console.log(`Encontradas ${cobrancasSnapshot.size} cobranças para vendedor ${vendedorId}`);
                    
                    // Buscar dados do vendedor
                    const vendedorData = vendedorDoc.data();
                    
                    // Processar cada cobrança
                    cobrancasSnapshot.forEach(cobrancaDoc => {
                        const cobrancaData = cobrancaDoc.data();
                        renderCobrancaCard(vendedorData, cobrancaData, cobrancaDoc.id, vendedorId);
                    });
                }
            } catch (error) {
                console.error(`Erro ao buscar cobranças para vendedor ${vendedorId}:`, error);
            }
        }
        
        if (!hasCobrancas) {
            cobrancasList.innerHTML = '<p class="no-data">Nenhuma cobrança da semana encontrada.</p>';
        }
    } catch (error) {
        console.error("Erro ao carregar cobranças da semana:", error);
        document.getElementById('cobrancasList').innerHTML = '<p class="error">Erro ao carregar dados.</p>';
    }
}

// Renderizar card de praça
function renderPracaCard(vendedorData, pracaData, praçaId, vendedorId) {
    const pracasList = document.getElementById('pracasList');
    if (pracasList.querySelector('.no-data')) {
        pracasList.innerHTML = '';
    }
    
    const card = document.createElement('div');
    card.className = 'info-card';
    card.innerHTML = `
        <h4>${pracaData.cidade || 'Cidade não informada'}</h4>
        <p>Vendedor: ${vendedorData.nome || 'Nome não informado'}</p>
        <p>Data do Acerto: ${formatDateFull(pracaData.dataAcerto) || 'Não informada'}</p>
        <p><strong>Praça da Semana: SIM</strong></p>
    `;
    
    card.addEventListener('click', () => {
        openModal('Praça da Semana', vendedorData, pracaData, praçaId, vendedorId, 'praças');
    });
    
    pracasList.appendChild(card);
}

// Renderizar card de cobrança
function renderCobrancaCard(vendedorData, cobrancaData, cobrancaId, vendedorId) {
    const cobrancasList = document.getElementById('cobrancasList');
    if (cobrancasList.querySelector('.no-data')) {
        cobrancasList.innerHTML = '';
    }
    
    const card = document.createElement('div');
    card.className = 'info-card';
    card.innerHTML = `
        <h4>${cobrancaData.cidade || 'Cidade não informada'}</h4>
        <p>Vendedor: ${vendedorData.nome || 'Nome não informado'}</p>
        <p>Data do Acerto: ${formatDateFull(cobrancaData.dataAcerto) || 'Não informada'}</p>
    `;
    
    card.addEventListener('click', () => {
        openModal('Cobrança da Semana', vendedorData, cobrancaData, cobrancaId, vendedorId, 'cobrança');
    });
    
    cobrancasList.appendChild(card);
}

// Abrir modal com detalhes
function openModal(title, vendedorData, data, itemId, vendedorId, tipo) {
    const modalTitle = document.getElementById('modalTitle');
    const modalBody = document.getElementById('modalBody');
    const verDetalhesBtn = document.getElementById('verDetalhesBtn');
    
    modalTitle.textContent = title;
    
    // Construir conteúdo do modal
    modalBody.innerHTML = `
        <p><strong>Vendedor:</strong> ${vendedorData.nome || 'Não informado'}</p>
        <p><strong>Cidade:</strong> ${data.cidade || 'Não informada'}</p>
        <p><strong>Data do Acerto:</strong> ${formatDateFull(data.dataAcerto) || 'Não informada'}</p>
        <p><strong>Data de Início:</strong> ${formatDateFull(data.dataInicio) || 'Não informada'}</p>
        <p><strong>Total da Carga:</strong> ${data.totalCarga || 'Não informado'}</p>
        ${tipo === 'praça' ? `<p><strong>Praça da Semana:</strong> SIM</p>` : ''}
    `;
    
    // Configurar botão "Ver Detalhes" para redirecionar para a mesma página de detalhes, independentemente do tipo
    verDetalhesBtn.onclick = function() {
        window.location.href = `/praçadetalhes.html?id=${itemId}&vendedorId=${vendedorId}`;
    };
    
    // Exibir modal
    document.getElementById('detailsModal').style.display = "block";
}

// Função auxiliar para formatar datas no formato "dia de MÊS de ano"
function formatDateFull(dateString) {
    if (!dateString) {
        return 'Não informada';
    }
    
    try {
        const date = new Date(dateString);
        // Adiciona um dia
        date.setDate(date.getDate() + 1);
        
        const day = date.getDate();
        const year = date.getFullYear();
        
        // Obtém o nome do mês e converte para maiúsculas
        const month = date.toLocaleDateString('pt-BR', { month: 'long' }).toUpperCase();
        
        return `${day} de ${month} de ${year}`;
    } catch (e) {
        console.error("Erro ao formatar data:", e);
        return dateString;
    }
}