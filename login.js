// login.js
import { auth, db, doc, getDoc } from './firebaseConfig.js';
// ATUALIZADO: Adicionada a importação do signOut
import { signInWithEmailAndPassword, signOut, setPersistence, browserLocalPersistence } from "https://www.gstatic.com/firebasejs/9.0.0/firebase-auth.js";

const UI = {
    form: document.getElementById("loginForm"),
    email: document.getElementById("email"),
    password: document.getElementById("password"),
    toggleBtn: document.getElementById("togglePassword"),
    toggleIcon: document.getElementById("toggleIcon"),
    errorMsg: document.getElementById("error-message"),
    overlay: document.getElementById("loadingOverlay")
};

document.addEventListener('DOMContentLoaded', () => {
    initLogin();
});

function initLogin() {
    // Configura persistência para manter o usuário logado
    setPersistence(auth, browserLocalPersistence)
        .then(() => {
            UI.form.addEventListener("submit", handleLogin);
        })
        .catch(err => console.error("Erro persistência:", err));

    // Botão de mostrar/ocultar senha
    UI.toggleBtn.addEventListener("click", togglePasswordVisibility);
}

async function handleLogin(event) {
    event.preventDefault();
    showLoading(true);
    UI.errorMsg.textContent = '';

    const email = UI.email.value;
    const pass = UI.password.value;

    try {
        // 1. Autenticar no Firebase Auth
        const userCredential = await signInWithEmailAndPassword(auth, email, pass);
        const user = userCredential.user;

        // 2. Verificar o status da conta da empresa (Firestore)
        await verificarLicenca(user.uid);
        
    } catch (error) {
        handleError(error);
        showLoading(false);
    }
}

// ATUALIZADO: Lógica de verificação de bloqueio completa
async function verificarLicenca(userId) {
    try {
        const docRef = doc(db, "empresas", userId);
        const docSnap = await getDoc(docRef);

        if (docSnap.exists()) {
            const dados = docSnap.data();
            
            // 1. Verifica se o status é bloqueado
            const isBloqueado = dados.statusPagamento === "bloqueado";
            
            // 2. Verifica se a licença está inativa explicitamente
            const isLicencaInativa = dados.licencaAtiva === false;
            
            // 3. Verifica se a data de expiração já passou
            let isExpirado = false;
            if (dados.dataDeExpiracao) {
                const dataExpiracao = new Date(dados.dataDeExpiracao);
                const dataAtual = new Date();
                
                if (dataExpiracao < dataAtual) {
                    isExpirado = true;
                }
            }

            // Se cair em qualquer restrição, desloga e redireciona para a tela de bloqueio
            if (isBloqueado || isLicencaInativa || isExpirado) {
                await signOut(auth); // Força a remoção da sessão
                window.location.href = "bloqueado.html";
                return; // Interrompe a execução
            }

            // Sucesso: Pagamento e licença em dia. Redireciona para o dashboard
            window.location.href = "dashboard.html";
            
        } else {
            // Se o usuário existe no Auth mas não tem documento no Firestore
            await signOut(auth);
            throw new Error("CONTA_SEM_DADOS");
        }
    } catch (e) {
        throw e; // Repassa o erro para o catch principal
    }
}

function handleError(error) {
    let msg = "Ocorreu um erro ao entrar.";

    // Erros do Firebase Auth
    if (error.code === 'auth/wrong-password') msg = "Senha incorreta.";
    else if (error.code === 'auth/user-not-found') msg = "Usuário não encontrado.";
    else if (error.code === 'auth/invalid-email') msg = "E-mail inválido.";
    else if (error.code === 'auth/too-many-requests') msg = "Muitas tentativas. Tente novamente mais tarde.";
    
    // Erros Personalizados de Licença
    else if (error.message === "LICENCA_EXPIRADA") msg = "Sua licença expirou. Contate o suporte.";
    else if (error.message === "CONTA_SEM_DADOS") msg = "Conta não configurada corretamente.";

    UI.errorMsg.textContent = msg;
}

function togglePasswordVisibility() {
    const isPass = UI.password.type === "password";
    UI.password.type = isPass ? "text" : "password";
    
    // Alterna ícone (opcional: SVG simples de olho aberto/fechado pode ser trocado aqui)
    // Para simplificar, mudamos apenas a opacidade ou cor
    UI.toggleBtn.style.color = isPass ? "var(--primary-color)" : "var(--text-muted)";
}

function showLoading(show) {
    if (show) {
        UI.overlay.classList.remove('hidden');
    } else {
        UI.overlay.classList.add('hidden');
    }
}