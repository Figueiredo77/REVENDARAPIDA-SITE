// firebaseConfig.js
import { initializeApp } from "https://www.gstatic.com/firebasejs/9.0.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/9.0.0/firebase-auth.js";
import { getFirestore, collection, doc, getDoc, getDocs, writeBatch } from "https://www.gstatic.com/firebasejs/9.0.0/firebase-firestore.js";

// Configuração do Firebase
const firebaseConfig = {
    apiKey: "AIzaSyB1-AZhU123K6PLNrxoe8F8mcdR3Q6JKd4",
    authDomain: "revenda-rapida.firebaseapp.com",
    projectId: "revenda-rapida",
    storageBucket: "revenda-rapida.appspot.com",
    messagingSenderId: "737145096554",
    appId: "1:737145096554:web:25a6c2b7651f2b5eb4fd13",
    measurementId: "G-DBY0YV041Q"
};

// Inicializa o Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// Função para verificar autenticação
function verificarAutenticacao(callback) {
    onAuthStateChanged(auth, (user) => {
        callback(user);
    });
}

// Função para fazer logout
async function fazerLogout() {
    await signOut(auth);
}

// Adicione esta função para referenciar a conta corrente do vendedor
export function getContaCorrenteRef(empresaId, vendedorId) {
    return doc(db, 'empresas', empresaId, 'vendedores', vendedorId, 'financeiro', 'contaCorrente');
}

// Exportando as funções
export { auth, db, collection, doc, getDoc, getDocs, writeBatch, verificarAutenticacao, fazerLogout };