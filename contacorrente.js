// contacorrente.js
import { db } from './firebaseConfig.js';
import { doc, getDoc, setDoc, updateDoc, collection, addDoc } from "https://www.gstatic.com/firebasejs/9.0.0/firebase-firestore.js";

export const ContaCorrente = {
    
    // Buscar saldo atual do vendedor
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
    
    // Registrar uma transação (débito ou crédito)
    async registrarTransacao(empresaId, vendedorId, tipo, valor, descricao, referencia) {
        try {
            const contaRef = doc(db, 'empresas', empresaId, 'vendedores', vendedorId, 'financeiro', 'contaCorrente');
            const transacoesRef = collection(db, 'empresas', empresaId, 'vendedores', vendedorId, 'financeiro', 'contaCorrente', 'transacoes');
            
            // Buscar saldo atual
            const contaSnap = await getDoc(contaRef);
            let saldoAtual = 0;
            
            if (contaSnap.exists()) {
                saldoAtual = contaSnap.data().saldo || 0;
            }
            
            // Calcular novo saldo
            const novoSaldo = tipo === 'debito' 
                ? saldoAtual - valor 
                : saldoAtual + valor;
            
            // Registrar transação
            const transacao = {
                tipo,
                valor,
                saldoAnterior: saldoAtual,
                saldoPosterior: novoSaldo,
                descricao,
                referencia,
                data: new Date().toISOString(),
                status: 'concluido'
            };
            
            await addDoc(transacoesRef, transacao);
            
            // Atualizar saldo da conta
            await setDoc(contaRef, {
                saldo: novoSaldo,
                ultimaAtualizacao: new Date().toISOString()
            }, { merge: true });
            
            return {
                sucesso: true,
                novoSaldo,
                transacao
            };
            
        } catch (error) {
            console.error('Erro ao registrar transação:', error);
            return {
                sucesso: false,
                erro: error.message
            };
        }
    },
    
    // Buscar extrato do vendedor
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
            
            // Ordenar por data (mais recente primeiro)
            transacoes.sort((a, b) => new Date(b.data) - new Date(a.data));
            
            return transacoes.slice(0, limite);
            
        } catch (error) {
            console.error('Erro ao buscar extrato:', error);
            return [];
        }
    }
};