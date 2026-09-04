import { db, rtdb, CHAOSPREP_APP_ID } from '../firebase.js';

const ROLE_NAME = 'Deep Work 🤫';
const ROLE_COLOR = '#8B5CF6'; // Violet brand color

// In-memory cache of live status per user UID
const liveUserStatusMap = new Map(); // uid -> statusData

/**
 * Determine whether a user is actively studying based on RTDB status data and presence.
 * Supports v2 presence (connections object) and legacy state.
 */
export function computeIsStudying(statusData) {
    if (!statusData) return false;
    const isV2 = statusData.v2 === true;
    const isOnline = isV2
        ? Boolean(statusData.connections && Object.keys(statusData.connections).length > 0)
        : (statusData.state === 'online');
    return isOnline && Boolean(statusData.isStudying);
}

/**
 * Get the cached live RTDB status for a given UID.
 */
export function getLiveUserStatus(uid) {
    return liveUserStatusMap.get(uid) || null;
}

export function initAutoRoles(client) {
    console.log('Initializing Auto-Roles feature with RTDB presence...');
    const activeListeners = new Map(); // discordId -> { ref, listener, uid }

    if (!rtdb) {
        console.error('[Auto-Roles] RTDB is not initialized! Auto-roles will not function properly.');
        return;
    }

    // Listen to linked users collection in Firestore (small collection, only changes on link/unlink)
    db.collection(`artifacts/${CHAOSPREP_APP_ID}/discordUsers`).onSnapshot(snapshot => {
        snapshot.docChanges().forEach(change => {
            const data = change.doc.data();
            const discordId = data.discordId;
            const uid = data.uid;

            if (change.type === 'added' || change.type === 'modified') {
                // Clean up previous listener if modified to prevent duplicate triggers
                if (activeListeners.has(discordId)) {
                    const prev = activeListeners.get(discordId);
                    prev.ref.off('value', prev.listener);
                    activeListeners.delete(discordId);
                }

                // Start listening to this user's real-time presence/status in RTDB
                const statusRef = rtdb.ref(`status/${CHAOSPREP_APP_ID}/${uid}`);
                const listener = (snap) => {
                    const statusData = snap.val();
                    if (statusData) {
                        liveUserStatusMap.set(uid, statusData);
                    } else {
                        liveUserStatusMap.delete(uid);
                    }
                    handleRTDBStatusChange(client, discordId, uid, statusData);
                };

                statusRef.on('value', listener);
                activeListeners.set(discordId, { ref: statusRef, listener, uid });

            } else if (change.type === 'removed') {
                // Clean up listener when user unlinks
                if (activeListeners.has(discordId)) {
                    const entry = activeListeners.get(discordId);
                    entry.ref.off('value', entry.listener);
                    liveUserStatusMap.delete(entry.uid);
                    activeListeners.delete(discordId);
                }

                // Remove the role just in case they were studying when they unlinked
                removeRoleFromUser(client, discordId);
            }
        });
    }, err => {
        console.error('[Auto-Roles] Error listening to discordUsers:', err);
    });
}

const userQueues = new Map();

async function handleRTDBStatusChange(client, discordId, uid, statusData) {
    const isStudying = computeIsStudying(statusData);
    console.log(`[Auto-Roles] RTDB Status update for UID: ${uid} | Discord: ${discordId} | isStudying: ${isStudying}`);

    if (!userQueues.has(discordId)) {
        userQueues.set(discordId, Promise.resolve());
    }

    const task = async () => {
        for (const guild of client.guilds.cache.values()) {
            try {
                // Force fetch the member to ensure cache isn't stale
                const member = await guild.members.fetch({ user: discordId, force: true }).catch(() => null);
                if (!member) continue; // User not in this guild

                // Use the Role ID provided in .env, or fallback to searching by name
                const roleId = process.env.DEEP_WORK_ROLE_ID;
                let role = null;

                if (roleId) {
                    role = guild.roles.cache.get(roleId);
                } else {
                    role = guild.roles.cache.find(r => r.name === ROLE_NAME);
                }

                // Auto-create role if missing and bot has MANAGE_ROLES permission
                if (!role && isStudying) {
                    try {
                        role = await guild.roles.create({
                            name: ROLE_NAME,
                            color: ROLE_COLOR,
                            reason: 'Auto-created for ChaosPrep Deep Work feature'
                        });
                        console.log(`[Auto-Roles] Automatically created "${ROLE_NAME}" role in guild "${guild.name}"`);
                    } catch (roleErr) {
                        console.warn(`Could not create Deep Work role in guild ${guild.name}:`, roleErr.message);
                    }
                }

                if (!role) {
                    console.warn(`Could not find or create Deep Work role in guild ${guild.name}. Please check bot permissions or set DEEP_WORK_ROLE_ID in .env`);
                    continue;
                }

                const hasRole = member.roles.cache.has(role.id);
                console.log(`[Auto-Roles] ${member.user.tag} in ${guild.name} | hasRole: ${hasRole} | action: ${isStudying ? (hasRole ? 'none' : 'add') : (hasRole ? 'remove' : 'none')}`);

                if (isStudying) {
                    // Add Role
                    if (!hasRole) {
                        await member.roles.add(role).catch(err => {
                            console.error(`Failed to add role to ${member.user.tag}. Is bot role higher than Deep Work?`, err.message);
                        });
                    }
                    // Add Nickname Prefix
                    let currentNick = member.nickname || member.user.username;
                    if (!currentNick.startsWith('⏱️ ')) {
                        // In case there are multiple accidental emojis from rapid clicks, clean them first
                        let cleanNick = currentNick.replace(/^(⏱️ )+/, '');
                        let newNick = `⏱️ ${cleanNick}`.slice(0, 32); // Max length 32
                        await member.setNickname(newNick).catch(err => {
                            console.error(`Failed to set nickname for ${member.user.tag}.`, err.message);
                        });
                    }
                } else {
                    // Remove Role
                    if (hasRole) {
                        await member.roles.remove(role).catch(err => {
                            console.error(`Failed to remove role from ${member.user.tag}.`, err.message);
                        });
                    }
                    // Remove Nickname Prefix
                    if (member.nickname && member.nickname.startsWith('⏱️ ')) {
                        let newNick = member.nickname.replace(/^(⏱️ )+/, ''); // Remove all leading emojis just in case
                        if (newNick === member.user.username) newNick = null; // Reset if it matches username
                        await member.setNickname(newNick).catch(err => {
                            console.error(`Failed to reset nickname for ${member.user.tag}.`, err.message);
                        });
                    }
                }

            } catch (error) {
                console.error(`Error managing role for ${discordId} in guild ${guild.id}:`, error);
            }
        } // End of guild loop
    };

    // Add task to queue and update pointer
    const nextTask = userQueues.get(discordId).then(task).catch(task);
    userQueues.set(discordId, nextTask);
}

async function removeRoleFromUser(client, discordId) {
    for (const guild of client.guilds.cache.values()) {
        try {
            const member = await guild.members.fetch(discordId).catch(() => null);
            if (!member) continue;

            const roleId = process.env.DEEP_WORK_ROLE_ID;
            let role = null;
            if (roleId) {
                role = guild.roles.cache.get(roleId);
            } else {
                role = guild.roles.cache.find(r => r.name === ROLE_NAME);
            }

            if (role && member.roles.cache.has(role.id)) {
                await member.roles.remove(role).catch(() => { });
            }

            // Remove Nickname Prefix
            if (member.nickname && member.nickname.startsWith('⏱️ ')) {
                let newNick = member.nickname.replace(/^(⏱️ )+/, '');
                if (newNick === member.user.username) newNick = null;
                await member.setNickname(newNick).catch(() => { });
            }
        } catch (err) {
            console.error(`Error removing role from ${discordId} in guild ${guild.id}:`, err);
        }
    }
}


