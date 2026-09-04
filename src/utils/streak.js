import { db, CHAOSPREP_APP_ID } from '../firebase.js';

// In-memory cache to prevent repeated Firestore reads (TTL: 10 minutes)
const streakCache = new Map(); // uid -> { streak: number, expiresAt: number }
const CACHE_TTL_MS = 10 * 60 * 1000;

function getPreviousDateStr(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const prevDate = new Date(Date.UTC(y, m - 1, d - 1));
    return prevDate.toISOString().split('T')[0];
}

/**
 * Calculates a user's study streak using an adaptive window approach.
 * Minimizes Firestore read operations by querying recent logs first (last 60 days)
 * and only querying older chunks if the streak extends beyond the current window.
 */
export async function getUserStreak(uid, forceRefresh = false) {
    const nowMs = Date.now();

    // Check in-memory cache first
    if (!forceRefresh && streakCache.has(uid)) {
        const cached = streakCache.get(uid);
        if (cached.expiresAt > nowMs) {
            return cached.streak;
        }
    }

    try {
        // Calculate IST date with 4 AM rollover
        const now = new Date();
        const utc = now.getTime() + (now.getTimezoneOffset() * 60000);
        const istDate = new Date(utc + (3600000 * 5.5));
        if (istDate.getHours() < 4) {
            istDate.setDate(istDate.getDate() - 1);
        }
        const todayStr = istDate.toISOString().split('T')[0];

        const yesterday = new Date(istDate);
        yesterday.setDate(yesterday.getDate() - 1);
        const yesterdayStr = yesterday.toISOString().split('T')[0];

        const dailyTotals = {};

        // Helper to ingest Firestore logs into dailyTotals
        const ingestLogs = (snap) => {
            snap.forEach(doc => {
                const data = doc.data();
                const date = data.date;
                const duration = data.durationMinutes || 0;
                if (date && duration > 0) {
                    dailyTotals[date] = (dailyTotals[date] || 0) + duration;
                }
            });
        };

        // 1. Initial window: fetch last 60 days
        let windowDays = 60;
        const windowStartDate = new Date(istDate);
        windowStartDate.setDate(windowStartDate.getDate() - windowDays);
        let oldestFetchedDateStr = windowStartDate.toISOString().split('T')[0];

        const initialSnap = await db.collection(`artifacts/${CHAOSPREP_APP_ID}/users/${uid}/studyLogs`)
            .where('date', '>=', oldestFetchedDateStr)
            .get();

        if (initialSnap.empty) {
            streakCache.set(uid, { streak: 0, expiresAt: nowMs + CACHE_TTL_MS });
            return 0;
        }

        ingestLogs(initialSnap);

        // Check if user has activity today or yesterday
        let currentStr = '';
        if (dailyTotals[todayStr] > 0) {
            currentStr = todayStr;
        } else if (dailyTotals[yesterdayStr] > 0) {
            currentStr = yesterdayStr;
        } else {
            // No activity in last 2 days, streak is 0
            streakCache.set(uid, { streak: 0, expiresAt: nowMs + CACHE_TTL_MS });
            return 0;
        }

        let streak = 1;

        // Traverse backwards day-by-day
        while (true) {
            const expectedPrevStr = getPreviousDateStr(currentStr);

            // If expected previous date is beyond our fetched window, fetch the next chunk
            if (expectedPrevStr < oldestFetchedDateStr) {
                const CHUNK_DAYS = 90;
                const [y, m, d] = oldestFetchedDateStr.split('-').map(Number);
                const nextChunkStartDate = new Date(Date.UTC(y, m - 1, d - CHUNK_DAYS));
                const nextChunkStartStr = nextChunkStartDate.toISOString().split('T')[0];

                const chunkSnap = await db.collection(`artifacts/${CHAOSPREP_APP_ID}/users/${uid}/studyLogs`)
                    .where('date', '>=', nextChunkStartStr)
                    .where('date', '<', oldestFetchedDateStr)
                    .get();

                oldestFetchedDateStr = nextChunkStartStr;

                if (!chunkSnap.empty) {
                    ingestLogs(chunkSnap);
                }
            }

            // Check if user studied on expectedPrevStr
            if (dailyTotals[expectedPrevStr] && dailyTotals[expectedPrevStr] > 0) {
                streak++;
                currentStr = expectedPrevStr;
            } else {
                // Streak broken!
                break;
            }
        }

        // Cache the result
        streakCache.set(uid, { streak, expiresAt: nowMs + CACHE_TTL_MS });
        return streak;
    } catch (err) {
        console.error(`Error calculating streak for UID ${uid}:`, err);
        return 0;
    }
}


