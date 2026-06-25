// Dados de exemplo (substituir com chamadas à API real)
const empresaId = "sua-empresa-id";

// Dados mock para praças da semana
const pracasSemana = [
    {
        cidade: "MANAUS - S36",
        dataAcerto: "2025-11-03",
        dataInicio: "2025-09-08T16:30:13.290Z",
        praçaId: "1IT7EtUih2aHarCnA8AB",
        totalCarga: "R$ 36995.50",
        vendedorId: "ur0MNREN71m1K0iyQOme",
        vendedorNome: "João Silva"
    },
    {
        cidade: "SÃO PAULO - S12",
        dataAcerto: "2025-11-05",
        dataInicio: "2025-09-09T10:15:22.120Z",
        praçaId: "2AB3CdEf4gHiJkL5MNOP",
        totalCarga: "R$ 28500.00",
        vendedorId: "vw1XNYFO82n2L1jzRPnf",
        vendedorNome: "Maria Santos"
    }
];

// Dados mock para cobranças da semana
const cobrancasSemana = [
    {
        cidade: "MANAUS - S36",
        dataAcerto: "2025-11-03",
        dataInicio: "2025-09-08T16:30:13.290Z",
        praçaId: "1IT7EtUih2aHarCnA8AB",
        totalCarga: "R$ 36995.50",
        vendedorId: "ur0MNREN71m1K0iyQOme",
        vendedorNome: "João Silva",
        valorCobranca: "R$ 12000.00",
        status: "Pendente"
    },
    {
        cidade: "RIO DE JANEIRO - S25",
        dataAcerto: "2025-11-07",
        dataInicio: "2025-09-10T14:20:45.670Z",
        praçaId: "3QR4StUv5wXyZ6ABCDEF",
        totalCarga: "R$ 42000.00",
        vendedorId: "xz2YOGQP93o3M2kaSQog",
        vendedorNome: "Carlos Oliveira",
        valorCobranca: "R$ 15000.00",
        status: "Paga"
    }
];

// Elementos DOM
const pracasSemanaList = document.getElementById('pracasSemanaList');
const cobrancasSemanaList = document.getElementById('cobrancasSemanaList');
const pracaModal = document.getElementById('pracaModal');
const cobrancaModal = document.getElementById('cobrancaModal');
const closePracaModal = document.getElementById('closePracaModal');
const closeCobrancaModal = document.getElementById('closeCobrancaModal');
const pracaModalContent = document.getElementById('pracaModalContent');
const cobrancaModalContent = document.getElementById('cobrancaModalContent');
const pracaDetalhesButton = document.getElementById('pracaDetalhesButton');
const cobrancaDetalhesButton = document.getElementById('cobrancaDetalhesButton');

// Variáveis para armazenar o item selecionado
let selectedPraca = null;
let selectedCobranca = null;

// Função para formatar data
function formatarData(dataString) {
    const data = new Date(dataString);
    return data.toLocaleDateString('pt-BR');
}

// Renderizar praças da semana
function renderizarPracasSemana() {
    pracasSemanaList.innerHTML = '';
    
    pracasSemana.forEach(praca => {
        const li = document.createElement('li');
        li.classList.add('praca-item');
        li.innerHTML = `
            <strong>${praca.cidade}</strong> - ${formatarData(praca.dataAcerto)}
        `;
        
        li.addEventListener('click', () => {
            selectedPraca = praca;
            abrirModalPraca(praca);
        });
        
        pracasSemanaList.appendChild(li);
    });
}

// Renderizar cobranças da semana
function renderizarCobrancasSemana() {
    cobrancasSemanaList.innerHTML = '';
    
    cobrancasSemana.forEach(cobranca => {
        const li = document.createElement('li');
        li.classList.add('cobranca-item');
        li.innerHTML = `
            <strong>${cobranca.cidade}</strong> - ${formatarData(cobranca.dataAcerto)}
        `;
        
        li.addEventListener('click', () => {
            selectedCobranca = cobranca;
            abrirModalCobranca(cobranca);
        });
        
        cobrancasSemanaList.appendChild(li);
    });
}

// Abrir modal de praça
function abrirModalPraca(praca) {
    pracaModalContent.innerHTML = `
        <p><strong>Cidade:</strong> ${praca.cidade}</p>
        <p><strong>Data de Acerto:</strong> ${formatarData(praca.dataAcerto)}</p>
        <p><strong>Data de Início:</strong> ${formatarData(praca.dataInicio)}</p>
        <p><strong>Vendedor:</strong> ${praca.vendedorNome}</p>
        <p><strong>Total da Carga:</strong> ${praca.totalCarga}</p>
    `;
    
    pracaModal.style.display = 'flex';
}

// Abrir modal de cobrança
function abrirModalCobranca(cobranca) {
    cobrancaModalContent.innerHTML = `
        <p><strong>Cidade:</strong> ${cobranca.cidade}</p>
        <p><strong>Data de Acerto:</strong> ${formatarData(cobranca.dataAcerto)}</p>
        <p><strong>Data de Início:</strong> ${formatarData(cobranca.dataInicio)}</p>
        <p><strong>Vendedor:</strong> ${cobranca.vendedorNome}</p>
        <p><strong>Total da Carga:</strong> ${cobranca.totalCarga}</p>
        <p><strong>Valor da Cobrança:</strong> ${cobranca.valorCobranca}</p>
        <p><strong>Status:</strong> ${cobranca.status}</p>
    `;
    
    cobrancaModal.style.display = 'flex';
}

// Fechar modais
closePracaModal.addEventListener('click', () => {
    pracaModal.style.display = 'none';
});

closeCobrancaModal.addEventListener('click', () => {
    cobrancaModal.style.display = 'none';
});

// Fechar modais ao clicar fora deles
window.addEventListener('click', (event) => {
    if (event.target === pracaModal) {
        pracaModal.style.display = 'none';
    }
    if (event.target === cobrancaModal) {
        cobrancaModal.style.display = 'none';
    }
});

// Botão "Ver Detalhes" para praça
pracaDetalhesButton.addEventListener('click', () => {
    if (selectedPraca) {
        // Redirecionar para página de detalhes da praça
        window.location.href = `/empresas/${empresaId}/vendedores/${selectedPraca.vendedorId}/pracadasemana/${selectedPraca.praçaId}`;
    }
});

// Botão "Ver Detalhes" para cobrança
cobrancaDetalhesButton.addEventListener('click', () => {
    if (selectedCobranca) {
        // Redirecionar para página de detalhes da cobrança
        window.location.href = `/empresas/${empresaId}/vendedores/${selectedCobranca.vendedorId}/cobrancadasemana/${selectedCobranca.praçaId}`;
    }
});

// Logout
document.getElementById('logoutButton').addEventListener('click', () => {
    // Implementar lógica de logout
    alert('Logout realizado com sucesso!');
    window.location.href = '/login.html';
});

// Inicializar a página
document.addEventListener('DOMContentLoaded', () => {
    renderizarPracasSemana();
    renderizarCobrancasSemana();
});