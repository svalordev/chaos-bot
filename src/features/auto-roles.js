import { db, CHAOSPREP_APP_ID } from '../firebase.js';

const ROLE_NAME = 'Deep Work 🤫';
const ROLE_COLOR = '#8B5CF6'; // Violet brand color

export function initAutoRoles(client) {
    console.log('Initializing Auto-Roles feature...');
    const activeListeners = new Map(); // discordId -> unsubscribe function

    // Listen to all linked users
    db.collection(`artifacts/${CHAOSPREP_APP_ID}/discordUsers`).onSnapshot(snapshot => {
        snapshot.docChanges().forEach(change => {
            const data = change.doc.data();
            const discordId = data.discordId;
            const uid = data.uid;

            if (change.type === 'added' || change.type === 'modified') {
                // Unsubscribe existing if modified to prevent leaks
                if (activeListeners.has(discordId)) {
                    activeListeners.get(discordId)();
                }

                // Start listening to this specific user's ChaosPrep profile
                const unsub = db.doc(`artifacts/${CHAOSPREP_APP_ID}/socialProfiles/${uid}`).onSnapshot(profileSnap => {
                    handleProfileChange(client, discordId, profileSnap);
                });

                activeListeners.set(discordId, unsub);

            } else if (change.type === 'removed') {
                // Clean up listener when user unlinks
                if (activeListeners.has(discordId)) {
                    activeListeners.get(discordId)();
                    activeListeners.delete(discordId);
                }

                // Remove the role just in case they were studying when they unlinked
                removeRoleFromUser(client, discordId);
            }
        });
    });
}

const userQueues = new Map();

async function handleProfileChange(client, discordId, profileSnap) {
    if (!profileSnap.exists) return;
    
    const data = profileSnap.data();
    const isStudying = data.isStudying === true;
    
    console.log(`[Auto-Roles] Profile changed for UID: ${data.uid || profileSnap.id} | isStudying: ${isStudying}`);
    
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

