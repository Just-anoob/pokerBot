/**
 * Poker Bot Application Logic (Hybrid Worker/Main Thread)
 * V3: Total vs Active Players, Reset Button, Fixed Card Labels
 */

const App = {
    state: {
        totalPlayers: 5,
        activePlayers: 5,
        communityCards: [null, null, null, null, null],
        heroCards: [null, null],
        selectedSlot: null,
        simWorker: null,
        useWorker: true,
        isSimulating: false
    },

    init() {
        this.cacheDOM();
        this.bindEvents();
        this.tryInitWorker();
        this.renderPlayerCounts();
        this.buildCardSelector();
        this.updateStats();
    },

    cacheDOM() {
        this.dom = {
            btnIncTotal: document.getElementById('btn-inc-total'),
            btnDecTotal: document.getElementById('btn-dec-total'),
            displayTotal: document.getElementById('display-total'),

            btnIncActive: document.getElementById('btn-inc-active'),
            btnDecActive: document.getElementById('btn-dec-active'),
            displayActive: document.getElementById('display-active'),

            btnReset: document.getElementById('btn-reset'),

            gameStage: document.getElementById('game-stage'),
            communitySlots: document.querySelectorAll('#community-slots .card-slot'),
            heroSlots: document.querySelectorAll('#hero-slots .card-slot'),
            modal: document.getElementById('card-selector'),
            closeModal: document.getElementById('close-modal'),
            modalContent: document.querySelector('.modal-content .rank-rows'),

            winRate: document.getElementById('win-rate'),
            tieRate: document.getElementById('tie-rate'),
            handStrength: document.getElementById('hand-strength'), // Note: Element might differ if I didn't update HTML ID? HTML has it? 
            // Checking stats dashboard in HTML: it doesn't have hand-strength ID anymore? 
            // In step 61 (index.html) it had hand-strength.
            // In step 133 (index.html) I can see stats dashboard has win-rate and tie-rate. 
            // Let's check if I accidentally removed hand-strength. 
            // The step 133 diff shows stats-dashboard only has win-rate and tie-rate. 
            // So handStrength might be null. I should handle that safe check.

            status: document.getElementById('simulation-status'),
            handDistContainer: document.getElementById('hand-distribution')
        };
    },

    tryInitWorker() {
        this.state.useWorker = false;
        if (window.Worker) {
            try {
                const worker = new Worker('poker_worker.js');
                worker.onmessage = (e) => {
                    const data = e.data;
                    if (data.type === 'progress') {
                        if (this.dom.status) this.dom.status.textContent = `Simulating... ${Math.round((data.done / data.total) * 100)}%`;
                    } else if (data.type === 'result') {
                        this.updateStatsUI(data);
                    }
                };
                worker.onerror = (e) => {
                    console.warn("Worker error (likely file:// restriction). Switching to main thread.", e);
                    this.state.useWorker = false;
                    this.state.simWorker = null;
                };
                this.state.simWorker = worker;
                this.state.useWorker = true;
                console.log("Worker initialized successfully.");
            } catch (e) {
                console.warn("Could not create Worker (likely file:// restriction). Using main thread.", e);
                this.state.useWorker = false;
            }
        }
    },

    bindEvents() {
        if (this.dom.btnIncTotal) this.dom.btnIncTotal.addEventListener('click', () => this.changeTotalPlayers(1));
        if (this.dom.btnDecTotal) this.dom.btnDecTotal.addEventListener('click', () => this.changeTotalPlayers(-1));

        if (this.dom.btnIncActive) this.dom.btnIncActive.addEventListener('click', () => this.changeActivePlayers(1));
        if (this.dom.btnDecActive) this.dom.btnDecActive.addEventListener('click', () => this.changeActivePlayers(-1));

        if (this.dom.btnReset) this.dom.btnReset.addEventListener('click', () => this.resetAllCards());

        this.dom.communitySlots.forEach(slot => {
            slot.addEventListener('click', (e) => this.openCardSelector('community', parseInt(e.currentTarget.dataset.index)));
            slot.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                this.clearCard('community', parseInt(e.currentTarget.dataset.index));
            });
        });

        this.dom.heroSlots.forEach(slot => {
            slot.addEventListener('click', (e) => this.openCardSelector('hero', parseInt(e.currentTarget.dataset.index)));
            slot.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                this.clearCard('hero', parseInt(e.currentTarget.dataset.index));
            });
        });

        if (this.dom.closeModal) this.dom.closeModal.addEventListener('click', () => this.closeCardSelector());
        window.addEventListener('click', (e) => {
            if (this.dom.modal && e.target === this.dom.modal) this.closeCardSelector();
        });
    },

    resetAllCards() {
        this.state.communityCards = [null, null, null, null, null];
        this.state.heroCards = [null, null];
        this.renderTable();
        this.resetStats();
    },

    changeTotalPlayers(delta) {
        let newCount = this.state.totalPlayers + delta;
        if (newCount < 2) newCount = 2;
        if (newCount > 23) newCount = 23;
        this.state.totalPlayers = newCount;

        // Active can't be > Total
        if (this.state.activePlayers > this.state.totalPlayers) {
            this.state.activePlayers = this.state.totalPlayers;
        }

        this.renderPlayerCounts();
        this.triggerSimulation();
    },

    changeActivePlayers(delta) {
        let newCount = this.state.activePlayers + delta;
        if (newCount < 2) newCount = 2;
        if (newCount > 23) newCount = 23;

        // If Active exceeds Total, bump Total up
        if (newCount > this.state.totalPlayers) {
            this.state.totalPlayers = newCount;
        }

        this.state.activePlayers = newCount;
        this.renderPlayerCounts();
        this.triggerSimulation();
    },

    renderPlayerCounts() {
        if (this.dom.displayTotal) this.dom.displayTotal.textContent = this.state.totalPlayers;
        if (this.dom.displayActive) this.dom.displayActive.textContent = this.state.activePlayers;
    },

    openCardSelector(type, index) {
        this.state.selectedSlot = { type, index };
        this.renderCardSelector();
        if (this.dom.modal) {
            this.dom.modal.classList.add('visible');
            this.dom.modal.classList.remove('hidden');
        }
    },

    closeCardSelector() {
        if (!this.dom.modal) return;
        this.dom.modal.classList.remove('visible');
        setTimeout(() => {
            if (this.dom.modal) {
                this.dom.modal.classList.add('hidden');
            }
            this.state.selectedSlot = null;
        }, 200);
    },

    buildCardSelector() {
        const suits = ['c', 'd', 'h', 's'];
        const ranks = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'];

        const container = this.dom.modalContent;
        if (!container) return;
        container.innerHTML = '';

        ranks.forEach(rank => {
            const row = document.createElement('div');
            row.className = 'suit-row';

            suits.forEach((suit, sIdx) => {
                const btn = document.createElement('button');
                btn.className = `card-select-btn ${suit === 'h' || suit === 'd' ? 'red' : 'black'}`;
                btn.textContent = `${rank}${suit}`;
                btn.dataset.card = rank + suit;
                btn.addEventListener('click', () => this.selectCard(rank + suit));
                row.appendChild(btn);
            });
            container.appendChild(row);
        });
    },

    renderCardSelector() {
        if (!this.dom.modalContent) return;

        const usedCards = new Set([
            ...this.state.communityCards,
            ...this.state.heroCards
        ].filter(c => c !== null));

        const btns = this.dom.modalContent.querySelectorAll('.card-select-btn');
        btns.forEach(btn => {
            if (usedCards.has(btn.dataset.card)) {
                btn.classList.add('disabled');
            } else {
                btn.classList.remove('disabled');
            }
        });
    },

    selectCard(cardStr) {
        if (!this.state.selectedSlot) return;
        const { type, index } = this.state.selectedSlot;

        const allCards = [...this.state.communityCards, ...this.state.heroCards];
        if (allCards.includes(cardStr)) return;

        if (type === 'community') {
            this.state.communityCards[index] = cardStr;
        } else {
            this.state.heroCards[index] = cardStr;
        }

        this.renderTable();
        this.closeCardSelector();
        this.updateStats();
    },

    clearCard(type, index) {
        if (type === 'community') {
            this.state.communityCards[index] = null;
        } else {
            this.state.heroCards[index] = null;
        }
        this.renderTable();
        this.updateStats();
    },

    renderTable() {
        const suitMap = { 'c': '♣', 'd': '♦', 'h': '♥', 's': '♠' };

        this.state.communityCards.forEach((card, i) => {
            const el = this.dom.communitySlots[i];
            this.renderCardToElement(el, card, suitMap);
        });

        this.state.heroCards.forEach((card, i) => {
            const el = this.dom.heroSlots[i];
            this.renderCardToElement(el, card, suitMap);
        });

        const cCount = this.state.communityCards.filter(c => c).length;
        let stage = 'Pre-Flop';
        if (cCount >= 3) stage = 'Flop';
        if (cCount >= 4) stage = 'Turn';
        if (cCount === 5) stage = 'River';
        if (this.dom.gameStage) this.dom.gameStage.textContent = stage;
    },

    renderCardToElement(el, cardStr, suitMap) {
        if (cardStr) {
            const rank = cardStr[0];
            const suit = cardStr[1];
            el.textContent = `${rank}${suitMap[suit]}`;
            el.className = `card-slot filled ${suit === 'h' || suit === 'd' ? 'red' : 'black'}`;
        } else {
            el.textContent = '';
            el.className = 'card-slot';
        }
    },

    updateStats() {
        this.triggerSimulation();
    },

    triggerSimulation() {
        const heroCards = this.state.heroCards.filter(c => c);
        const commCards = this.state.communityCards.filter(c => c);

        if (heroCards.length < 2) {
            this.resetStats();
            return;
        }

        if (this.dom.status) this.dom.status.textContent = "Starting...";
        this.state.isSimulating = true;

        if (this.state.useWorker && this.state.simWorker) {
            this.state.simWorker.postMessage({
                heroCardsStr: heroCards,
                commCardsStr: commCards,
                numPlayers: this.state.activePlayers, // Use Active
                numSimulations: 100000
            });
        } else {
            if (this.dom.status) this.dom.status.textContent = "Simulating (Local)...";
            setTimeout(() => {
                if (typeof PokerEngine === 'undefined') {
                    if (this.dom.status) this.dom.status.textContent = "Error: Engine missing";
                    return;
                }
                const result = PokerEngine.runSimulation(
                    heroCards,
                    commCards,
                    this.state.activePlayers, // Use Active
                    5000
                );
                this.updateStatsUI(result);
            }, 50);
        }
    },

    resetStats() {
        if (this.dom.winRate) this.dom.winRate.textContent = "--";
        if (this.dom.tieRate) this.dom.tieRate.textContent = "--";
        if (this.dom.status) this.dom.status.textContent = "Waiting...";
        if (this.dom.handDistContainer) this.dom.handDistContainer.innerHTML = '<div class="placeholder-text">Enter cards to see stats</div>';
    },

    updateStatsUI(data) {
        const winPercent = (data.wins / data.total * 100).toFixed(2);
        const tiePercent = (data.ties / data.total * 100).toFixed(2);

        if (this.dom.winRate) this.dom.winRate.textContent = winPercent + '%';
        if (this.dom.tieRate) this.dom.tieRate.textContent = tiePercent + '%';
        if (this.dom.status) this.dom.status.textContent = "Live";

        if (this.dom.handDistContainer && data.handStats) {
            this.renderHandDistribution(data.handStats, data.wins + data.ties);
        }
    },

    renderHandDistribution(stats, totalWins) {
        const HAND_NAMES = [
            'High Card', 'Pair', 'Two Pair', 'Trips', 'Straight',
            'Flush', 'Full House', 'Quads', 'Str. Flush'
        ];

        let html = '<h3>Winning Hand Composition</h3><div class="dist-bars">';

        stats.forEach((count, i) => {
            if (count === 0) return;
            const pct = totalWins > 0 ? (count / totalWins * 100).toFixed(1) : 0;

            html += `
                <div class="dist-row">
                    <span class="dist-label">${HAND_NAMES[i]}</span>
                    <div class="dist-bar-container">
                        <div class="dist-bar" style="width: ${pct}%"></div>
                    </div>
                    <span class="dist-val">${pct}%</span>
                </div>
            `;
        });
        html += '</div>';
        if (this.dom.handDistContainer) this.dom.handDistContainer.innerHTML = html;
    }
};

document.addEventListener('DOMContentLoaded', () => {
    App.init();
});
