import { PermissionFlagsBits } from 'discord.js';
import dotenv from 'dotenv';

dotenv.config();

export const FORUM_CONFIG = {
    BUG_CHANNEL_ID: process.env.BUG_FORUM_CHANNEL_ID || '1500305752391290891',
    FEATURE_CHANNEL_ID: process.env.FEATURE_FORUM_CHANNEL_ID || '1500305895505133598',
    ADMIN_IDS: [
        '1492834695833194577',
        '1121460558391169186',
        ...(process.env.ADMIN_USER_IDS
            ? process.env.ADMIN_USER_IDS.split(',').map(id => id.trim()).filter(Boolean)
            : [])
    ]
};

export const STATUS_MAP = {
    under_review: {
        id: 'under_review',
        label: 'Under Review',
        color: 0xD97706, // Muted Amber
        prefix: '[Review]',
        description: 'Post is under review by the team'
    },
    in_progress: {
        id: 'in_progress',
        label: 'In Progress',
        color: 0x2563EB, // Slate Blue
        prefix: '[In Progress]',
        description: 'Currently being actively worked on'
    },
    delayed: {
        id: 'delayed',
        label: 'Delayed',
        color: 0x7C3AED, // Subdued Violet
        prefix: '[Delayed]',
        description: 'Postponed for an upcoming milestone'
    },
    needs_info: {
        id: 'needs_info',
        label: 'Needs Info',
        color: 0xDB2777, // Subdued Rose
        prefix: '[Needs Info]',
        description: 'Waiting for additional reproduction steps'
    },
    done: {
        id: 'done',
        label: 'Resolved',
        color: 0x059669, // Muted Forest Green
        prefix: '[Resolved]',
        description: 'Completed and verified'
    },
    rejected: {
        id: 'rejected',
        label: 'Closed',
        color: 0x64748B, // Muted Slate
        prefix: '[Closed]',
        description: 'Closed or not planned'
    }
};

export const PRIORITY_MAP = {
    urgent: {
        id: 'urgent',
        label: 'Urgent',
        color: 0xDC2626,
        badge: '[Urgent]'
    },
    important: {
        id: 'important',
        label: 'High',
        color: 0xEA580C,
        badge: '[High]'
    },
    normal: {
        id: 'normal',
        label: 'Normal',
        color: 0x475569,
        badge: ''
    },
    low: {
        id: 'low',
        label: 'Low',
        color: 0x64748B,
        badge: ''
    }
};

export const CATEGORIES_BY_TYPE = {
    bug: {
        ui: { id: 'ui', label: 'UI & Visual' },
        auth: { id: 'auth', label: 'Auth & Discord Link' },
        timer: { id: 'timer', label: 'Timer & Study Rooms' },
        stats: { id: 'stats', label: 'Stats & Streaks' },
        sync: { id: 'sync', label: 'Cloud Sync & Database' },
        performance: { id: 'performance', label: 'Performance & Crash' },
        other: { id: 'other', label: 'General / Other' }
    },
    feature: {
        feature: { id: 'feature', label: 'New Feature' },
        ui_ux: { id: 'ui_ux', label: 'UI / UX Improvement' },
        gamification: { id: 'gamification', label: 'Gamification & Streaks' },
        social: { id: 'social', label: 'Social & Study Group' },
        mobile: { id: 'mobile', label: 'Mobile / PWA' },
        bot: { id: 'bot', label: 'Discord Bot' },
        other: { id: 'other', label: 'General Suggestion' }
    }
};

/**
 * Check if a user or guild member has admin privileges for forum tracking
 */
export function isForumAdmin(userOrMember) {
    if (!userOrMember) return false;
    const userId = userOrMember.id || userOrMember.user?.id;
    if (userId && FORUM_CONFIG.ADMIN_IDS.includes(userId)) {
        return true;
    }
    if (userOrMember.permissions) {
        if (
            userOrMember.permissions.has(PermissionFlagsBits.Administrator) ||
            userOrMember.permissions.has(PermissionFlagsBits.ManageChannels) ||
            userOrMember.permissions.has(PermissionFlagsBits.ManageThreads)
        ) {
            return true;
        }
    }
    return false;
}

/**
 * Determine if a channel ID is one of the managed forum channels
 */
export function getForumType(channelId) {
    if (channelId === FORUM_CONFIG.BUG_CHANNEL_ID) return 'bug';
    if (channelId === FORUM_CONFIG.FEATURE_CHANNEL_ID) return 'feature';
    return null;
}

/**
 * Clean existing prefixes and format an updated thread title
 */
export function formatCleanThreadTitle(currentTitle, statusId, priorityId) {
    let clean = currentTitle
        .replace(/^(?:[🚨🔥⚡🌱📥🚧⏳⚠️✅❌]|\s|\[(?:URGENT|HIGH|IMPORTANT|NORMAL|LOW|REVIEW|IN PROGRESS|DELAYED|NEEDS INFO|RESOLVED|DECLINED|DONE|CLOSED)\])+/gi, '')
        .trim();

    if (!clean) clean = currentTitle;

    const statusObj = STATUS_MAP[statusId] || STATUS_MAP.under_review;
    const priorityObj = PRIORITY_MAP[priorityId] || PRIORITY_MAP.normal;

    const prefixes = [];
    if (priorityObj.badge) {
        prefixes.push(priorityObj.badge);
    }
    prefixes.push(statusObj.prefix);

    const prefixStr = prefixes.join(' ');
    const maxLen = 100;
    const combined = `${prefixStr} ${clean}`;

    if (combined.length <= maxLen) {
        return combined;
    }
    return combined.slice(0, maxLen - 3) + '...';
}
