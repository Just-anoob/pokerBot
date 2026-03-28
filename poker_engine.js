/**
 * Poker Engine (Optimized)
 * Can be run on main thread or imported.
 */

(function (exports) {

    // --- Constants & Tables ---
    const RANKS = "23456789TJQKA";
    const SUITS = "cdhs";

    // Hand Types
    const HIGH_CARD = 0;
    const PAIR = 1;
    const TWO_PAIR = 2;
    const TRIPS = 3;
    const STRAIGHT = 4;
    const FLUSH = 5;
    const FULL_HOUSE = 6;
    const QUADS = 7;
    const STRAIGHT_FLUSH = 8;

    // Helper to convert card string to int 0-51
    function parseCard(str) {
        if (!str) return -1;
        const r = RANKS.indexOf(str[0].toUpperCase());
        const s = SUITS.indexOf(str[1].toLowerCase());
        return (r << 2) | s;
    }

    // --- Optimized Evaluator ---
    function evaluate7Cards(cards) {
        let ranks = 0;
        let suits = [0, 0, 0, 0];
        let rankCounts = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

        for (let i = 0; i < cards.length; i++) {
            const c = cards[i];
            const r = c >> 2;
            const s = c & 3;
            ranks |= (1 << r);
            suits[s]++;
            rankCounts[r]++;
        }

        let flushSuit = -1;
        let isFlush = false;
        for (let s = 0; s < 4; s++) {
            if (suits[s] >= 5) {
                flushSuit = s;
                isFlush = true;
                break;
            }
        }

        if (isFlush) {
            let sfMask = 0;
            for (let i = 0; i < cards.length; i++) {
                if ((cards[i] & 3) === flushSuit) {
                    sfMask |= (1 << (cards[i] >> 2));
                }
            }
            const sfHigh = getStraightHigh(sfMask);
            if (sfHigh !== -1) {
                return (STRAIGHT_FLUSH << 24) | sfHigh;
            }
        }

        let quads = -1;
        let trips = -1;
        let pairs = [];

        for (let r = 12; r >= 0; r--) {
            const count = rankCounts[r];
            if (count === 4) quads = r;
            else if (count === 3) {
                if (trips === -1) trips = r;
                else pairs.push(r);
            }
            else if (count === 2) pairs.push(r);
        }

        if (quads !== -1) {
            let kicker = -1;
            for (let r = 12; r >= 0; r--) {
                if (r !== quads && rankCounts[r] > 0) {
                    kicker = r;
                    break;
                }
            }
            return (QUADS << 24) | (quads << 12) | kicker;
        }

        if (trips !== -1 && (pairs.length > 0 || rankCounts.some((c, i) => c >= 3 && i !== trips))) { // Check for second trips treated as pair
            // Re-evaluate pairs logic for full house if we have multiple trips
            // If trips found, any other pair or trips makes FH
            let pair = -1;

            // If we have two trips, the lower one is in pairs? No, loop logic:
            // r=12 (count=3) -> trips=12
            // r=5 (count=3) -> pairs.push(5)
            // So pairs has the secondary trips.
            if (pairs.length > 0) pair = pairs[0];

            return (FULL_HOUSE << 24) | (trips << 12) | pair;
        }

        if (isFlush) {
            let score = 0;
            let count = 0;
            for (let r = 12; r >= 0; r--) {
                let hasRank = false;
                for (let i = 0; i < cards.length; i++) {
                    if ((cards[i] & 3) === flushSuit && (cards[i] >> 2) === r) {
                        hasRank = true;
                        break;
                    }
                }
                if (hasRank) {
                    score |= (1 << r);
                    count++;
                    if (count === 5) break;
                }
            }
            return (FLUSH << 24) | score;
        }

        const stHigh = getStraightHigh(ranks);
        if (stHigh !== -1) {
            return (STRAIGHT << 24) | stHigh;
        }

        if (trips !== -1) {
            let kickers = 0;
            let kCount = 0;
            for (let r = 12; r >= 0; r--) {
                if (r !== trips && rankCounts[r] > 0) {
                    kickers |= (1 << r);
                    kCount++;
                    if (kCount === 2) break;
                }
            }
            return (TRIPS << 24) | (trips << 16) | kickers;
        }

        if (pairs.length >= 2) {
            const p1 = pairs[0];
            const p2 = pairs[1];
            let kicker = 0;
            for (let r = 12; r >= 0; r--) {
                if (r !== p1 && r !== p2 && rankCounts[r] > 0) {
                    kicker = r;
                    break;
                }
            }
            return (TWO_PAIR << 24) | (p1 << 16) | (p2 << 8) | kicker;
        }

        if (pairs.length === 1) {
            const p1 = pairs[0];
            let kickers = 0;
            let kCount = 0;
            for (let r = 12; r >= 0; r--) {
                if (r !== p1 && rankCounts[r] > 0) {
                    kickers |= (1 << r);
                    kCount++;
                    if (kCount === 3) break;
                }
            }
            return (PAIR << 24) | (p1 << 16) | kickers;
        }

        let score = 0;
        let count = 0;
        for (let r = 12; r >= 0; r--) {
            if (rankCounts[r] > 0) {
                score |= (1 << r);
                count++;
                if (count === 5) break;
            }
        }
        return (HIGH_CARD << 24) | score;
    }

    function getStraightHigh(mask) {
        for (let i = 8; i >= 0; i--) {
            if (((mask >> i) & 31) === 31) return i + 4;
        }
        if ((mask & (1 << 12)) && ((mask & 15) === 15)) return 3;
        return -1;
    }

    // --- Simulation Logic ---
    function runSimulation(heroCardsStr, commCardsStr, numPlayers, numSimulations = 5000) {
        const hero = heroCardsStr.map(parseCard);
        const comm = commCardsStr.map(parseCard);

        const deadCards = new Set([...hero, ...comm]);
        const deckBase = [];
        for (let i = 0; i < 52; i++) {
            if (!deadCards.has(i)) deckBase.push(i);
        }

        let wins = 0;
        let ties = 0;
        const handStats = new Array(9).fill(0);

        const fullBoard = new Array(5);
        const evalBuf = new Array(7);

        for (let sim = 0; sim < numSimulations; sim++) {
            const cardsNeeded = (2 * (numPlayers - 1)) + (5 - comm.length);
            for (let i = 0; i < cardsNeeded; i++) {
                const r = i + Math.floor(Math.random() * (deckBase.length - i));
                const tmp = deckBase[i];
                deckBase[i] = deckBase[r];
                deckBase[r] = tmp;
            }

            let deckIdx = 0;
            let cIdx = 0;
            for (let c of comm) fullBoard[cIdx++] = c;
            while (cIdx < 5) fullBoard[cIdx++] = deckBase[deckIdx++];

            evalBuf[0] = hero[0];
            evalBuf[1] = hero[1];
            for (let i = 0; i < 5; i++) evalBuf[i + 2] = fullBoard[i];

            const heroScore = evaluate7Cards(evalBuf);
            let maxOppScore = -1;

            for (let p = 1; p < numPlayers; p++) {
                evalBuf[0] = deckBase[deckIdx++];
                evalBuf[1] = deckBase[deckIdx++];
                const oppScore = evaluate7Cards(evalBuf);
                if (oppScore > maxOppScore) maxOppScore = oppScore;
            }

            if (heroScore > maxOppScore) {
                wins++;
                handStats[heroScore >>> 24]++;
            }
            else if (heroScore === maxOppScore) {
                ties++;
                handStats[heroScore >>> 24]++;
            }
        }

        return {
            wins,
            ties,
            total: numSimulations,
            handStats
        };
    }

    // Expose
    exports.PokerEngine = {
        evaluate7Cards,
        runSimulation,
        parseCard
    };

})(typeof window !== 'undefined' ? window : global);
