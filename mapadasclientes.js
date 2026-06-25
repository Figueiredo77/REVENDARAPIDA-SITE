// mapadasclientes.js
import { auth, db } from './firebaseConfig.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/9.0.0/firebase-auth.js";
import { collection, getDocs } from "https://www.gstatic.com/firebasejs/9.0.0/firebase-firestore.js";

// =========================================
// CLASSE PRINCIPAL - MapManager
// =========================================
class MapManager {
    constructor() {
        this.state = {
            user: null,
            empresaId: null,
            vendedorId: null,
            praçaId: null,
            clientes: [],
            clientesFiltrados: [],
            mapInstance: null,
            userMarker: null,
            markers: new Map(), // Mapa de marcadores por ID do cliente
            isLoading: false,
            searchTimeout: null
        };

        this.elements = {
            loader: document.getElementById('loader'),
            routeList: document.getElementById('routeList'),
            contador: document.getElementById('contadorClientes'),
            searchInput: document.getElementById('searchClientes'),
            btnGps: document.getElementById('btnMinhaLocalizacao'),
            btnRotas: document.getElementById('btnTraçarRota'),
            mapContainer: document.getElementById('map')
        };

        this.params = new URLSearchParams(window.location.search);
        this.init();
    }

    // =========================================
    // MÉTODOS DE INICIALIZAÇÃO
    // =========================================
    async init() {
        this.state.vendedorId = this.params.get('vendedorId');
        this.state.praçaId = this.params.get('praçaId');
        
        this.setupEventListeners();
        await this.checkAuth();
    }

    async checkAuth() {
        this.toggleLoader(true);
        
        onAuthStateChanged(auth, async (user) => {
            if (user) {
                this.state.user = user;
                this.state.empresaId = user.uid;
                
                if (!this.state.vendedorId) {
                    this.showToast('ID do vendedor não fornecido', 'error');
                    return;
                }

                await this.carregarDados();
            } else {
                window.location.href = 'index.html';
            }
            
            this.toggleLoader(false);
        });
    }

    setupEventListeners() {
        // Botão de localização
        if (this.elements.btnGps) {
            this.elements.btnGps.addEventListener('click', () => this.centralizarNoUsuario());
        }

        // Busca em tempo real
        if (this.elements.searchInput) {
            this.elements.searchInput.addEventListener('input', (e) => {
                clearTimeout(this.state.searchTimeout);
                this.state.searchTimeout = setTimeout(() => {
                    this.filtrarClientes(e.target.value);
                }, 300);
            });
        }

        // Fechar loader com ESC
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this.state.isLoading) {
                this.toggleLoader(false);
            }
        });
    }

    // =========================================
    // MÉTODOS DE CARREGAMENTO DE DADOS
    // =========================================
    async carregarDados() {
        try {
            let clientes = [];
            
            if (this.state.praçaId) {
                clientes = await this.buscarClientesPraçaEspecifica();
            } else {
                clientes = await this.buscarTodosClientes();
            }

            // Filtrar apenas clientes com coordenadas válidas
            this.state.clientes = clientes.filter(c => 
                c.coordenadas?.latitude && 
                c.coordenadas?.longitude &&
                !isNaN(parseFloat(c.coordenadas.latitude)) &&
                !isNaN(parseFloat(c.coordenadas.longitude))
            );

            this.state.clientesFiltrados = [...this.state.clientes];
            
            this.renderizarMapa();
            this.renderizarSidebar();
            
            this.showToast(`${this.state.clientes.length} clientes carregados`, 'success');
        } catch (error) {
            console.error('Erro ao carregar dados:', error);
            this.showToast('Erro ao carregar clientes', 'error');
        }
    }

    async buscarClientesPraçaEspecifica() {
        try {
            const ref = collection(
                db, 'empresas', this.state.empresaId, 
                'vendedores', this.state.vendedorId, 
                'praçadasemana', this.state.praçaId, 
                'clientes'
            );
            const snap = await getDocs(ref);
            return snap.docs.map(doc => ({ 
                id: doc.id, 
                ...doc.data() 
            }));
        } catch (error) {
            console.error('Erro ao buscar clientes da praça:', error);
            return [];
        }
    }

    async buscarTodosClientes() {
        try {
            const pracaRef = collection(
                db, 'empresas', this.state.empresaId, 
                'vendedores', this.state.vendedorId, 
                'praçadasemana'
            );
            const pracaSnapshot = await getDocs(pracaRef);
            
            const promessas = pracaSnapshot.docs.map(pracaDoc => 
                getDocs(collection(
                    db, 'empresas', this.state.empresaId, 
                    'vendedores', this.state.vendedorId, 
                    'praçadasemana', pracaDoc.id, 
                    'clientes'
                ))
            );
            
            const snapshots = await Promise.all(promessas);
            return snapshots.flatMap(snap => 
                snap.docs.map(doc => ({ 
                    id: doc.id, 
                    ...doc.data() 
                }))
            );
        } catch (error) {
            console.error('Erro ao buscar todos os clientes:', error);
            return [];
        }
    }

    // =========================================
    // MÉTODOS DE RENDERIZAÇÃO DO MAPA
    // =========================================
    renderizarMapa() {
        if (!this.elements.mapContainer) return;

        if (!this.state.mapInstance) {
            this.inicializarMapa();
        } else {
            this.limparMarcadores();
        }

        if (this.state.clientesFiltrados.length === 0) {
            this.mostrarMensagemSemClientes();
            return;
        }

        const bounds = [];
        
        this.state.clientesFiltrados.forEach(cliente => {
            const marker = this.criarMarcador(cliente);
            this.state.markers.set(cliente.id, marker);
            
            if (marker) {
                bounds.push([
                    parseFloat(cliente.coordenadas.latitude),
                    parseFloat(cliente.coordenadas.longitude)
                ]);
            }
        });

        if (bounds.length > 0) {
            this.state.mapInstance.fitBounds(bounds, { 
                padding: [50, 50],
                maxZoom: 15
            });
        }
    }

inicializarMapa() {
    this.state.mapInstance = L.map('map').setView([-14.235, -51.925], 4);
    
    // Camada de mapa claro premium - CartoDB Voyager (claro e moderno)
    L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/">CARTO</a>',
        maxZoom: 19,
        subdomains: 'abcd'
    }).addTo(this.state.mapInstance);

    // Adicionar controle de escala
    L.control.scale({ imperial: false, metric: true }).addTo(this.state.mapInstance);
}

    limparMarcadores() {
        this.state.markers.forEach(marker => {
            if (this.state.mapInstance && marker) {
                this.state.mapInstance.removeLayer(marker);
            }
        });
        this.state.markers.clear();
    }

    criarMarcador(cliente) {
        const lat = parseFloat(cliente.coordenadas.latitude);
        const lng = parseFloat(cliente.coordenadas.longitude);
        
        if (isNaN(lat) || isNaN(lng)) return null;

        // Determinar status do cliente
        const status = cliente.atendida ? 'attended' : 'pending';
        
        // Criar ícone personalizado
        const customIcon = L.divIcon({
            className: 'custom-div-icon',
            html: `
                <div class="marker-pin ${status}">
                    <i class="ri-user-fill"></i>
                </div>
            `,
            iconSize: [40, 40],
            iconAnchor: [20, 40],
            popupAnchor: [0, -40]
        });

        const marker = L.marker([lat, lng], { 
            icon: customIcon,
            riseOnHover: true
        }).addTo(this.state.mapInstance);

        // Criar popup com informações detalhadas
        const popupContent = this.criarPopupContent(cliente);
        marker.bindPopup(popupContent);

        // Eventos do marcador
        marker.on('mouseover', () => {
            marker.openPopup();
        });

        marker.on('click', () => {
            this.destacarNaSidebar(cliente.id);
        });

        return marker;
    }

    criarPopupContent(cliente) {
        const lat = parseFloat(cliente.coordenadas.latitude);
        const lng = parseFloat(cliente.coordenadas.longitude);
        
        const wazeUrl = `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`;
        const gmapsUrl = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
        
        const statusClass = cliente.atendida ? 'status-attended' : 'status-pending';
        const statusText = cliente.atendida ? 'Atendido' : 'Pendente';
        
        return `
            <div class="popup-content">
                <div class="popup-header">
                    <strong>${this.escapeHtml(cliente.nome || 'Cliente')}</strong>
                    <small>${cliente.cpf || 'Sem CPF'}</small>
                </div>
                
                <div class="popup-detail">
                    <i class="ri-map-pin-line"></i>
                    <span>${this.escapeHtml(cliente.endereco || 'Endereço não informado')}</span>
                </div>
                
                ${cliente.telefone ? `
                    <div class="popup-detail">
                        <i class="ri-phone-line"></i>
                        <span>${cliente.telefone}</span>
                    </div>
                ` : ''}
                
                <div class="popup-detail">
                    <i class="ri-flag-line"></i>
                    <span class="${statusClass}">${statusText}</span>
                </div>
                
                <div class="popup-actions">
                    <a href="${gmapsUrl}" target="_blank" class="nav-btn google">
                        <i class="ri-google-fill"></i> Maps
                    </a>
                    <a href="${wazeUrl}" target="_blank" class="nav-btn waze">
                        <i class="ri-roadster-fill"></i> Waze
                    </a>
                </div>
            </div>
        `;
    }

    // =========================================
    // MÉTODOS DE RENDERIZAÇÃO DA SIDEBAR
    // =========================================
    renderizarSidebar() {
        if (!this.elements.routeList || !this.elements.contador) return;

        this.elements.routeList.innerHTML = '';
        this.elements.contador.innerText = this.state.clientesFiltrados.length;

        if (this.state.clientesFiltrados.length === 0) {
            this.renderizarEmptyState();
            return;
        }

        this.state.clientesFiltrados.forEach((cliente, index) => {
            const item = this.criarItemSidebar(cliente, index);
            this.elements.routeList.appendChild(item);
        });
    }

    criarItemSidebar(cliente, index) {
        const item = document.createElement('div');
        item.className = 'route-item';
        item.dataset.clientId = cliente.id;
        
        const statusClass = cliente.atendida ? 'attended' : 'pending';
        const statusIcon = cliente.atendida ? 'ri-checkbox-circle-fill' : 'ri-timer-fill';
        const statusText = cliente.atendida ? 'Atendido' : 'Pendente';

        item.innerHTML = `
            <div class="timeline-marker marker-client ${statusClass}">
                <i class="${statusIcon}"></i>
            </div>
            <div class="route-info">
                <h4>
                    ${this.escapeHtml(cliente.nome || 'Cliente')}
                    <span class="client-status status-${statusClass}">${statusText}</span>
                </h4>
                <p>
                    <i class="ri-map-pin-line"></i>
                    ${this.escapeHtml(cliente.endereco || 'Endereço não informado')}
                </p>
                ${cliente.telefone ? `
                    <p>
                        <i class="ri-phone-line"></i>
                        ${cliente.telefone}
                    </p>
                ` : ''}
                ${cliente.cpf ? `
                    <p>
                        <i class="ri-id-card-line"></i>
                        ${cliente.cpf}
                    </p>
                ` : ''}
            </div>
            <div class="route-actions">
                <button class="btn-icon" onclick="window.mapManager.focarCliente('${cliente.id}')" title="Centralizar no mapa">
                    <i class="ri-focus-3-line"></i>
                </button>
                <button class="btn-icon google" onclick="window.mapManager.abrirGoogleMaps('${cliente.id}')" title="Abrir no Google Maps">
                    <i class="ri-google-fill"></i>
                </button>
                <button class="btn-icon waze" onclick="window.mapManager.abrirWaze('${cliente.id}')" title="Abrir no Waze">
                    <i class="ri-roadster-fill"></i>
                </button>
            </div>
        `;

        // Animação de entrada
        item.style.animationDelay = `${index * 50}ms`;
        
        return item;
    }

    renderizarEmptyState() {
        this.elements.routeList.innerHTML = `
            <div class="empty-state">
                <i class="ri-map-pin-time-line"></i>
                <h4>Nenhum cliente encontrado</h4>
                <p>Nenhum cliente com localização GPS disponível nesta praça.</p>
            </div>
        `;
    }

    mostrarMensagemSemClientes() {
        const center = this.state.mapInstance.getCenter();
        L.popup()
            .setLatLng(center)
            .setContent(`
                <div style="text-align: center; padding: 10px;">
                    <i class="ri-information-line" style="font-size: 2rem; color: var(--accent);"></i>
                    <p>Nenhum cliente com localização disponível</p>
                </div>
            `)
            .openOn(this.state.mapInstance);
    }

    // =========================================
    // MÉTODOS DE FILTRAGEM
    // =========================================
    filtrarClientes(termo) {
        termo = termo.toLowerCase().trim();
        
        if (!termo) {
            this.state.clientesFiltrados = [...this.state.clientes];
        } else {
            this.state.clientesFiltrados = this.state.clientes.filter(cliente => 
                (cliente.nome && cliente.nome.toLowerCase().includes(termo)) ||
                (cliente.cpf && cliente.cpf.includes(termo)) ||
                (cliente.telefone && cliente.telefone.includes(termo)) ||
                (cliente.endereco && cliente.endereco.toLowerCase().includes(termo))
            );
        }

        this.renderizarSidebar();
        this.atualizarMarcadoresVisiveis();
    }

    atualizarMarcadoresVisiveis() {
        // Esconder marcadores de clientes não filtrados
        this.state.markers.forEach((marker, clientId) => {
            if (marker) {
                const clienteVisivel = this.state.clientesFiltrados.some(c => c.id === clientId);
                if (clienteVisivel) {
                    this.state.mapInstance.addLayer(marker);
                } else {
                    this.state.mapInstance.removeLayer(marker);
                }
            }
        });

        // Ajustar bounds para mostrar apenas clientes filtrados
        const bounds = this.state.clientesFiltrados
            .map(c => [
                parseFloat(c.coordenadas.latitude),
                parseFloat(c.coordenadas.longitude)
            ])
            .filter(coord => !isNaN(coord[0]) && !isNaN(coord[1]));

        if (bounds.length > 0) {
            this.state.mapInstance.fitBounds(bounds, { padding: [50, 50] });
        }
    }

    // =========================================
    // MÉTODOS DE INTERAÇÃO
    // =========================================
    focarCliente(clientId) {
        const cliente = this.state.clientes.find(c => c.id === clientId);
        if (!cliente || !this.state.mapInstance) return;

        const lat = parseFloat(cliente.coordenadas.latitude);
        const lng = parseFloat(cliente.coordenadas.longitude);
        
        if (isNaN(lat) || isNaN(lng)) return;

        this.state.mapInstance.flyTo([lat, lng], 17, {
            duration: 1.5,
            easeLinearity: 0.25
        });

        // Abrir popup do cliente
        setTimeout(() => {
            const marker = this.state.markers.get(clientId);
            if (marker) marker.openPopup();
        }, 1500);

        this.destacarNaSidebar(clientId);
    }

    destacarNaSidebar(clientId) {
        // Remover destaque de todos os itens
        document.querySelectorAll('.route-item').forEach(item => {
            item.style.background = '';
            item.style.borderColor = '';
        });

        // Destacar o item selecionado
        const item = document.querySelector(`.route-item[data-client-id="${clientId}"]`);
        if (item) {
            item.style.background = 'linear-gradient(135deg, #fdf8f3 0%, #faf5ef 100%)';
            item.style.borderColor = 'var(--accent)';
            item.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }

    abrirGoogleMaps(clientId) {
        const cliente = this.state.clientes.find(c => c.id === clientId);
        if (!cliente) return;

        const lat = parseFloat(cliente.coordenadas.latitude);
        const lng = parseFloat(cliente.coordenadas.longitude);
        
        if (!isNaN(lat) && !isNaN(lng)) {
            window.open(`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`, '_blank');
        } else if (cliente.endereco) {
            window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cliente.endereco)}`, '_blank');
        }
    }

    abrirWaze(clientId) {
        const cliente = this.state.clientes.find(c => c.id === clientId);
        if (!cliente) return;

        const lat = parseFloat(cliente.coordenadas.latitude);
        const lng = parseFloat(cliente.coordenadas.longitude);
        
        if (!isNaN(lat) && !isNaN(lng)) {
            window.open(`https://waze.com/ul?ll=${lat},${lng}&navigate=yes`, '_blank');
        }
    }

    centralizarNoUsuario() {
        if (!navigator.geolocation) {
            this.showToast('GPS não suportado neste navegador', 'error');
            return;
        }

        this.toggleLoader(true);
        
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                const { latitude: lat, longitude: lng } = pos.coords;

                // Remover marcador anterior
                if (this.state.userMarker) {
                    this.state.mapInstance.removeLayer(this.state.userMarker);
                }

                // Criar novo marcador
                const userIcon = L.divIcon({
                    className: 'custom-div-icon',
                    html: `
                        <div class="marker-user">
                            <i class="ri-crosshair-2-line"></i>
                        </div>
                    `,
                    iconSize: [48, 48],
                    iconAnchor: [24, 24]
                });

                this.state.userMarker = L.marker([lat, lng], { 
                    icon: userIcon,
                    zIndexOffset: 1000
                }).addTo(this.state.mapInstance);

                this.state.userMarker.bindPopup('Você está aqui').openPopup();
                
                this.state.mapInstance.flyTo([lat, lng], 16, {
                    duration: 1.5
                });

                this.showToast('Localização encontrada!', 'success');
                this.toggleLoader(false);
            },
            (error) => {
                console.error('Erro de geolocalização:', error);
                let mensagem = 'Não foi possível obter sua localização';
                
                switch(error.code) {
                    case error.PERMISSION_DENIED:
                        mensagem = 'Permissão de localização negada';
                        break;
                    case error.POSITION_UNAVAILABLE:
                        mensagem = 'Localização indisponível';
                        break;
                    case error.TIMEOUT:
                        mensagem = 'Tempo de busca excedido';
                        break;
                }
                
                this.showToast(mensagem, 'error');
                this.toggleLoader(false);
            },
            {
                enableHighAccuracy: true,
                timeout: 10000,
                maximumAge: 0
            }
        );
    }

    // =========================================
    // MÉTODOS UTILITÁRIOS
    // =========================================
    toggleLoader(show) {
        this.state.isLoading = show;
        if (this.elements.loader) {
            if (show) {
                this.elements.loader.classList.add('active');
            } else {
                this.elements.loader.classList.remove('active');
            }
        }
    }

    showToast(message, type = 'info') {
        // Criar container de toast se não existir
        let container = document.querySelector('.toast-container');
        if (!container) {
            container = document.createElement('div');
            container.className = 'toast-container';
            document.body.appendChild(container);
        }

        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        
        let icon = 'ri-information-line';
        if (type === 'success') icon = 'ri-checkbox-circle-line';
        if (type === 'error') icon = 'ri-error-warning-line';
        if (type === 'warning') icon = 'ri-alert-line';

        toast.innerHTML = `
            <i class="${icon}"></i>
            <span>${message}</span>
            <button class="toast-close" onclick="this.parentElement.remove()">
                <i class="ri-close-line"></i>
            </button>
        `;

        container.appendChild(toast);

        // Auto-remover após 3 segundos
        setTimeout(() => {
            if (toast.parentElement) {
                toast.style.animation = 'slideInRight 0.3s reverse';
                setTimeout(() => toast.remove(), 300);
            }
        }, 3000);
    }

    escapeHtml(text) {
        if (!text) return '';
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
}

// =========================================
// INICIALIZAÇÃO
// =========================================
document.addEventListener('DOMContentLoaded', () => {
    window.mapManager = new MapManager();
});