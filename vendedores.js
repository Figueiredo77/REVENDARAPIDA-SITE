// vendedores.js
import { auth, db, collection, addDoc, deleteDoc, doc, getDocs, query, orderBy, verificarAutenticacao, fazerLogout } from './firebaseConfig.js';

const state = {
    empresaId: null,
    vendedores: []
};

const UI = {
    form: document.getElementById('addVendedorForm'),
    list: document.getElementById('vendedoresList'),
    count: document.getElementById('countVendedores'),
    search: document.getElementById('searchInput'),
    message: document.getElementById('message'),
    logoutBtn: document.getElementById('logoutButton')
};

document.addEventListener('DOMContentLoaded', () => {
    initAuth();
    UI.form.addEventListener('submit', handleAddVendedor);
    UI.search.addEventListener('input', handleSearch);
    
    if(UI.logoutBtn) {
        UI.logoutBtn.addEventListener('click', () => {
            fazerLogout().then(() => window.location.href = '/login.html');
        });
    }
});

function initAuth() {
    verificarAutenticacao((user) => {
        if (user) {
            state.empresaId = user.uid;
            carregarVendedores();
        } else {
            window.location.href = '/login.html';
        }
    });
}

// --- Carregar Vendedores ---
async function carregarVendedores() {
    try {
        UI.list.innerHTML = '<div class="loader"></div>';
        
        const q = query(collection(db, `empresas/${state.empresaId}/vendedores`), orderBy('nome'));
        const querySnapshot = await getDocs(q);
        
        state.vendedores = [];
        querySnapshot.forEach((doc) => {
            state.vendedores.push({ id: doc.id, ...doc.data() });
        });

        renderList(state.vendedores);
    } catch (error) {
        console.error("Erro ao carregar:", error);
        UI.list.innerHTML = '<p style="text-align:center; color:#ef4444">Erro ao carregar lista.</p>';
    }
}

// --- Renderizar Lista ---
function renderList(lista) {
    UI.list.innerHTML = '';
    UI.count.textContent = lista.length;

    if (lista.length === 0) {
        UI.list.innerHTML = `
            <div style="grid-column: 1/-1; text-align: center; color: var(--text-muted); padding: 2rem;">
                <i class="ri-user-search-line" style="font-size: 3rem; opacity: 0.5;"></i>
                <p>Nenhum vendedor encontrado.</p>
            </div>`;
        return;
    }

    lista.forEach((v, index) => {
        const card = document.createElement('div');
        card.className = 'vendedor-card';
        card.style.animationDelay = `${index * 0.1}s`; // Efeito cascata
        
        // Iniciais para o Avatar
        const iniciais = v.nome ? v.nome.substring(0,2).toUpperCase() : 'VN';

        card.innerHTML = `
            <div class="card-avatar">${iniciais}</div>
            <div class="card-info">
                <h4>${v.nome}</h4>
                <p><i class="ri-map-pin-line"></i> ${v.cidade || 'Sem cidade'}</p>
                <p><i class="ri-phone-line"></i> ${v.contato || '--'}</p>
                <p><i class="ri-barcode-line"></i> CPF: ${v.cpf || '--'}</p>
            </div>
            <div class="card-actions">
                <button class="btn-delete" title="Remover Vendedor">
                    <i class="ri-delete-bin-line"></i>
                </button>
            </div>
        `;

        // Evento de Delete
        const deleteBtn = card.querySelector('.btn-delete');
        deleteBtn.onclick = () => handleDelete(v.id, v.nome);

        UI.list.appendChild(card);
    });
}

// --- Adicionar Vendedor ---
async function handleAddVendedor(e) {
    e.preventDefault();
    UI.message.textContent = "Salvando...";
    UI.message.style.color = "#94a3b8";

    const formData = {
        nome: document.getElementById('nome').value.trim(),
        contato: document.getElementById('contato').value.replace(/\D/g, ''), // Limpa máscara se tiver
        cidade: document.getElementById('cidade').value.trim(),
        cpf: document.getElementById('cpf').value.trim(),
        rg: document.getElementById('rg').value.trim(),
        endereco: document.getElementById('endereco').value.trim(),
        cep: document.getElementById('cep').value.trim(),
        email: document.getElementById('email').value.trim(),
        codigo: String(Math.floor(10000000 + Math.random() * 90000000)) // Código aleatório
    };

    if (!formData.nome || !formData.contato || !formData.cpf) {
        UI.message.textContent = "Preencha os campos obrigatórios (*)";
        UI.message.style.color = "#ef4444";
        return;
    }

    try {
        await addDoc(collection(db, `empresas/${state.empresaId}/vendedores`), formData);
        
        UI.message.textContent = "Vendedor cadastrado com sucesso!";
        UI.message.style.color = "#10b981";
        UI.form.reset();
        
        // Recarrega a lista
        carregarVendedores();
        
        // Limpa mensagem após 3s
        setTimeout(() => UI.message.textContent = '', 3000);

    } catch (error) {
        console.error("Erro ao salvar:", error);
        UI.message.textContent = "Erro ao salvar no banco de dados.";
        UI.message.style.color = "#ef4444";
    }
}

// --- Deletar Vendedor ---
async function handleDelete(id, nome) {
    if (confirm(`Tem certeza que deseja remover ${nome}?`)) {
        try {
            await deleteDoc(doc(db, `empresas/${state.empresaId}/vendedores`, id));
            carregarVendedores();
        } catch (error) {
            alert("Erro ao remover: " + error.message);
        }
    }
}

// --- Busca em Tempo Real ---
function handleSearch(e) {
    const termo = e.target.value.toLowerCase();
    const filtrados = state.vendedores.filter(v => 
        (v.nome && v.nome.toLowerCase().includes(termo)) || 
        (v.cidade && v.cidade.toLowerCase().includes(termo))
    );
    renderList(filtrados);
}