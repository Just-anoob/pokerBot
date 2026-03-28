/**
 * Poker Worker
 * Handles Monte Carlo simulations in a background thread.
 * Optimized for speed: uses integers directly, avoids object creation in loops.
 */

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
// 0=2c, 1=2d, 2=2h, 3=2s, 4=3c...
function parseCard(str) {
    const r = RANKS.indexOf(str[0].toUpperCase());
    const s = SUITS.indexOf(str[1].toLowerCase());
    return (r << 2) | s;
}

// --- Optimized Evaluator ---
// Operates on an array of 5-7 integers.
// Returns a 32-bit integer score:
//   Bits 20-23: Hand Type (0-8)
//   Bits 0-19: Tie-breaker value (varies by hand type)
function evaluate7Cards(cards) {
    // We need rank counts and suit counts
    // Using simple stack arrays to avoid allocation
    // We only have 13 ranks and 4 suits.
    let ranks = 0; // Bitmask of present ranks
    let suits = [0, 0, 0, 0]; // Count of each suit
    let rankCounts = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; // 13 ranks

    for (let i = 0; i < cards.length; i++) {
        const c = cards[i];
        const r = c >> 2;
        const s = c & 3;
        ranks |= (1 << r);
        suits[s]++;
        rankCounts[r]++;
    }

    // 1. Check Flush
    let flushSuit = -1;
    let isFlush = false;
    for (let s = 0; s < 4; s++) {
        if (suits[s] >= 5) {
            flushSuit = s;
            isFlush = true;
            break;
        }
    }

    // 2. Check Straight Flush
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

    // 3. Check Quads
    // 4. Check Full House
    // 5. Check Trips, Two Pair, Pair
    // We can do this by checking rank counts

    let quads = -1;
    let trips = -1;
    let pairs = [];

    for (let r = 12; r >= 0; r--) {
        const count = rankCounts[r];
        if (count === 4) quads = r;
        else if (count === 3) {
            if (trips === -1) trips = r;
            else pairs.push(r); // Treat second trips as pair for FH
        }
        else if (count === 2) pairs.push(r);
    }

    if (quads !== -1) {
        // Kicker logic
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
        // Actually the logic above: if we found first trips, any subsequent trips or pairs make FH
        // If we had two trips, `trips` is the higher one, the lower one is pushed to `pairs`.
        let pair = -1;
        if (pairs.length > 0) pair = pairs[0]; // Highest pair
        return (FULL_HOUSE << 24) | (trips << 12) | pair;
    }

    // 6. Check Flush (Score)
    if (isFlush) {
        let score = 0;
        let count = 0;
        for (let r = 12; r >= 0; r--) {
            // Check if we have this rank in the flush suit
            // We need to iterate cards again or store a mask per suit?
            // Iterating cards is fine for 7 items.
            let hasRank = false;
            for (let i = 0; i < cards.length; i++) {
                if ((cards[i] & 3) === flushSuit && (cards[i] >> 2) === r) {
                    hasRank = true;
                    break;
                }
            }
            if (hasRank) {
                score |= (1 << r); // Use bitmask for score tiebreaking, simpler than base-13
                count++;
                if (count === 5) break;
            }
        }
        return (FLUSH << 24) | score;
    }

    // 7. Check Straight
    const stHigh = getStraightHigh(ranks);
    if (stHigh !== -1) {
        return (STRAIGHT << 24) | stHigh;
    }

    // 8. Trips
    if (trips !== -1) {
        let kickers = 0;
        let kCount = 0;
        for (let r = 12; r >= 0; r--) {
            if (r !== trips && rankCounts[r] > 0) {
                kickers |= (1 << r); // Use mask for score
                kCount++;
                if (kCount === 2) break;
            }
        }
        return (TRIPS << 24) | (trips << 16) | kickers;
    }

    // 9. Two Pair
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

    // 10. Pair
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

    // 11. High Card
    // Using mask of top 5 ranks as tiebreaker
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
    // Check for 5 consecutive bits
    // (mask & (mask << 1) & (mask << 2) & (mask << 3) & (mask << 4))
    // We check from top down
    // Since we only have 13 bits (0..12), strict loop is fast.
    for (let i = 8; i >= 0; i--) { // 12-4 = 8
        if (((mask >> i) & 31) === 31) return i + 4;
    }
    // Wheel check: A, 2, 3, 4, 5 -> bits 12, 0, 1, 2, 3
    // mask has bit 12 and mask&15 is 15 (1111 binary)
    if ((mask & (1 << 12)) && ((mask & 15) === 15)) return 3; // 5 high

    return -1;
}

// --- Simulation Logic ---

self.onmessage = function (e) {
    const { heroCardsStr, commCardsStr, numPlayers, numSimulations } = e.data;

    // Parse cards
    const hero = heroCardsStr.map(parseCard);
    const comm = commCardsStr.map(parseCard);

    // Create base deck (integers 0-51)
    const deadCards = new Set([...hero, ...comm]);
    const deckBase = [];
    for (let i = 0; i < 52; i++) {
        if (!deadCards.has(i)) deckBase.push(i);
    }

    let wins = 0;
    let ties = 0;
    const handStats = new Array(9).fill(0); // Count win/tie by hand type

    // Pre-allocate arrays for simulation to avoid GC
    const fullBoard = new Array(5);
    const oppCards = new Array(2);
    // Max 7 cards for eval
    const evalBuf = new Array(7);

    // Shuffle helper (Durstenfeld)
    function shuffleAndDeal(deck, count) {
        // We only shuffle the last 'count' items we need or just pick k items?
        // Standard shuffle whole array is safest for uniform distro.
        for (let i = deck.length - 1; i > 0; i--) {
            const j = (Math.random() * (i + 1)) | 0;
            const temp = deck[i];
            deck[i] = deck[j];
            deck[j] = temp;
        }
    }

    for (let sim = 0; sim < numSimulations; sim++) {
        // Copy deck? Or just shuffle deck and use index
        // We need to restore deck? No, if we shuffle fully every time it's fine.
        // But removing cards is expensive.
        // BETTER: Swap used cards to end of array and decrement "effective length"

        // Fast shuffle only the needed part? No, just full shuffle deckBase copy.
        // For max speed:
        // We need (2 * (numPlayers - 1)) + (5 - comm.length) cards.
        const cardsNeeded = (2 * (numPlayers - 1)) + (5 - comm.length);

        // Fisher-Yates just the amount we need from the back?
        // Actually, simulating a deal means we just need `cardsNeeded` random cards from `deckBase`.
        // We can do a partial shuffle.
        for (let i = 0; i < cardsNeeded; i++) {
            const r = i + Math.floor(Math.random() * (deckBase.length - i));
            // swap
            const tmp = deckBase[i];
            deckBase[i] = deckBase[r];
            deckBase[r] = tmp;
        }

        // Deal Community
        let deckIdx = 0;
        let cIdx = 0;
        // Copy existing comm
        for (let c of comm) fullBoard[cIdx++] = c;
        // Fill rest
        while (cIdx < 5) fullBoard[cIdx++] = deckBase[deckIdx++];

        // Eval Hero
        // Fill eval buffer
        evalBuf[0] = hero[0];
        evalBuf[1] = hero[1];
        for (let i = 0; i < 5; i++) evalBuf[i + 2] = fullBoard[i];

        const heroScore = evaluate7Cards(evalBuf);

        // Eval Opponents
        let maxOppScore = -1;

        for (let p = 1; p < numPlayers; p++) {
            // Opponent p
            evalBuf[0] = deckBase[deckIdx++];
            evalBuf[1] = deckBase[deckIdx++];
            // Board is already in evalBuf[2..6]

            const oppScore = evaluate7Cards(evalBuf);
            if (oppScore > maxOppScore) maxOppScore = oppScore;
        }

        // Result
        if (heroScore > maxOppScore) {
            wins++;
            handStats[heroScore >>> 24]++;
        }
        else if (heroScore === maxOppScore) {
            ties++;
            handStats[heroScore >>> 24]++; // Count ties in stats too? or partial? 
            // Usually win stats mean "Winning hand distribution". 
            // Let's count it.
        }

        // Batch report progress? (Optional, maybe every 10k sims)
        if (sim % 20000 === 0 && sim > 0) {
            self.postMessage({ type: 'progress', done: sim, total: numSimulations });
        }
    }

    self.postMessage({
        type: 'result',
        wins,
        ties,
        total: numSimulations,
        handStats
    });
};
