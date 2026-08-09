import { db, CHAOSPREP_APP_ID } from '../firebase.js';

// In-memory cache to prevent repeated Firestore reads (TTL: 5 minutes)
const streakCache = new Map(); // uid -> { streak: number, expiresAt: number }
const CACHE_TTL_MS = 5 * 60 * 1000;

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

        // Fetch logs only from the last 60 days to minimize Firestore document reads
        const sixtyDaysAgo = new Date(istDate);
        sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 60);
        const sixtyDaysAgoStr = sixtyDaysAgo.toISOString().split('T')[0];

        const logsSnap = await db.collection(`artifacts/${CHAOSPREP_APP_ID}/users/${uid}/studyLogs`)
            .where('date', '>=', sixtyDaysAgoStr)
            .get();

        if (logsSnap.empty) {
            streakCache.set(uid, { streak: 0, expiresAt: nowMs + CACHE_TTL_MS });
            return 0;
        }

        const dailyTotals = {};
        logsSnap.forEach(doc => {
            const data = doc.data();
            const date = data.date;
            const duration = data.durationMinutes || 0;
            if (date && duration > 0) {
                dailyTotals[date] = (dailyTotals[date] || 0) + duration;
            }
        });

        // Unique sorted dates in descending order
        const dates = Object.keys(dailyTotals).filter(d => dailyTotals[d] > 0).sort().reverse();
        if (dates.length === 0) {
            streakCache.set(uid, { streak: 0, expiresAt: nowMs + CACHE_TTL_MS });
            return 0;
        }

        const yesterday = new Date(istDate);
        yesterday.setDate(yesterday.getDate() - 1);
        const yesterdayStr = yesterday.toISOString().split('T')[0];

        let startIndex = dates.indexOf(todayStr);
        if (startIndex === -1) startIndex = dates.indexOf(yesterdayStr);

        if (startIndex === -1) {
            streakCache.set(uid, { streak: 0, expiresAt: nowMs + CACHE_TTL_MS });
            return 0;
        }

        let streak = 1;
        let currentStr = dates[startIndex];

        for (let i = startIndex + 1; i < dates.length; i++) {
            // Subtract 1 day in UTC to prevent any timezone shift issues
            const [y, m, d] = currentStr.split('-').map(Number);
            const prevDate = new Date(Date.UTC(y, m - 1, d - 1));
            const expectedStr = prevDate.toISOString().split('T')[0];

            if (dates[i] === expectedStr) {
                streak++;
                currentStr = expectedStr;
            } else {
                break;
            }
        }

        // Cache the result for 5 minutes
        streakCache.set(uid, { streak, expiresAt: nowMs + CACHE_TTL_MS });
        return streak;
    } catch (err) {
        console.error(`Error calculating streak for UID ${uid}:`, err);
        return 0;
    }
}

