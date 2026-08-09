import { EmbedBuilder } from 'discord.js';
import { db, CHAOSPREP_APP_ID } from '../firebase.js';
import { getUserStreak } from '../utils/streak.js';

let recapInterval = null;

export function initDailyRecap(client) {
    console.log('Initializing Daily Server Recap feature...');
    
    // Check every minute if it's 10:00 PM IST (22:00 IST)
    if (recapInterval) clearInterval(recapInterval);

    let lastTriggeredDate = '';

    recapInterval = setInterval(async () => {
        const now = new Date();
        const utc = now.getTime() + (now.getTimezoneOffset() * 60000);
        const istDate = new Date(utc + (3600000 * 5.5));

        const hours = istDate.getHours();
        const minutes = istDate.getMinutes();
        const todayStr = istDate.toISOString().split('T')[0];

        // Trigger at 22:00 IST (10:00 PM IST) once per day
        if (hours === 22 && minutes === 0 && lastTriggeredDate !== todayStr) {
            lastTriggeredDate = todayStr;
            console.log(`[Daily Recap] Triggering 10:00 PM IST daily recap for ${todayStr}...`);
            await triggerAllRecaps(client);
        }
    }, 60 * 1000);
}

export async function triggerAllRecaps(client) {
    for (const guild of client.guilds.cache.values()) {
        try {
            await triggerGuildRecap(client, guild);
        } catch (err) {
            console.error(`[Daily Recap] Error running recap for guild ${guild.id}:`, err);
        }
    }
}

export async function triggerGuildRecap(client, guild, targetChannel = null) {
    // Determine channel to post to
    let channel = targetChannel;

    if (!channel) {
        // Check .env for DAILY_RECAP_CHANNEL_ID
        const envChannelId = process.env.DAILY_RECAP_CHANNEL_ID;
        if (envChannelId) {
            channel = guild.channels.cache.get(envChannelId);
        }
    }

    if (!channel) {
        // Fallback: look for a channel named #daily-recap, #announcements, #general, or systemChannel
        channel = guild.channels.cache.find(c => c.isTextBased() && (c.name.includes('daily-recap') || c.name.includes('recap') || c.name.includes('announcements'))) 
               || guild.systemChannel 
               || guild.channels.cache.find(c => c.isTextBased() && c.permissionsFor(guild.members.me).has('SendMessages'));
    }

    if (!channel) {
        console.warn(`[Daily Recap] Could not find a suitable text channel to post recap in guild "${guild.name}"`);
        return null;
    }

    // 1. Get linked Discord users
    const discordUsersSnap = await db.collection(`artifacts/${CHAOSPREP_APP_ID}/discordUsers`).get();
    if (discordUsersSnap.empty) return null;

    const uidToDiscordId = new Map();
    discordUsersSnap.forEach(doc => {
        const data = doc.data();
        if (data.uid && data.discordId) {
            uidToDiscordId.set(data.uid, data.discordId);
        }
    });

    // 2. Get social profiles
    const profilesSnap = await db.collection(`artifacts/${CHAOSPREP_APP_ID}/socialProfiles`).get();

    let totalServerMins = 0;
    let activeStudentsCount = 0;
    let topStudent = null; // { displayName, discordId, todayMins }
    let topStreakStudent = null; // { displayName, discordId, streak }

    for (const doc of profilesSnap.docs) {
        const profile = doc.data();
        const uid = doc.id;
        const discordId = uidToDiscordId.get(uid);

        if (discordId) {
            const member = await guild.members.fetch(discordId).catch(() => null);
            if (member) {
                const todayMins = profile.focusedToday || 0;
                const streak = await getUserStreak(uid);

                if (todayMins > 0) {
                    totalServerMins += todayMins;
                    activeStudentsCount++;

                    if (!topStudent || todayMins > topStudent.todayMins) {
                        topStudent = {
                            displayName: profile.name || member.user.username,
                            discordId: member.user.id,
                            todayMins: todayMins
                        };
                    }
                }

                if (streak > 0 && (!topStreakStudent || streak > topStreakStudent.streak)) {
                    topStreakStudent = {
                        displayName: profile.name || member.user.username,
                        discordId: member.user.id,
                        streak: streak
                    };
                }
            }
        }
    }

    const totalHours = Math.floor(totalServerMins / 60);
    const totalMins = totalServerMins % 60;

    const embed = new EmbedBuilder()
        .setColor(0x8B5CF6)
        .setTitle(`📢 Daily ChaosPrep Server Recap (${guild.name})`)
        .setDescription(`Here is today's study summary for our server community!`)
        .setThumbnail(guild.iconURL() || client.user.displayAvatarURL())
        .setTimestamp();

    if (activeStudentsCount === 0) {
        embed.addFields({
            name: '😴 Quiet Day',
            value: 'No study activity logged by server members today. Tomorrow is a fresh start!'
        });
    } else {
        // Top Student Field
        const topHours = Math.floor(topStudent.todayMins / 60);
        const topMins = topStudent.todayMins % 60;
        embed.addFields({
            name: '🥇 Today\'s Top Student',
            value: `🏆 **${topStudent.displayName}** (<@${topStudent.discordId}>)\n└ ⏱️ Focused **${topHours}h ${topMins}m** today!`
        });

        // Streak Champion Field
        if (topStreakStudent) {
            embed.addFields({
                name: '🔥 Streak Champion',
                value: `⚡ **${topStreakStudent.displayName}** (<@${topStreakStudent.discordId}>)\n└ 🔥 Active streak of **${topStreakStudent.streak} days**!`
            });
        }

        // Community Total Field
        embed.addFields({
            name: '🌐 Community Total Today',
            value: `⏱️ **${totalHours}h ${totalMins}m** total focus time across **${activeStudentsCount}** active students!`
        });
    }

    embed.setFooter({ text: 'Keep grinding • ChaosPrep Daily Recap' });

    const sentMessage = await channel.send({ embeds: [embed] });
    return sentMessage;
}
