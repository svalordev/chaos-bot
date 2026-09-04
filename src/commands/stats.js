import { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { db, rtdb, CHAOSPREP_APP_ID } from '../firebase.js';
import { getUserStreak } from '../utils/streak.js';
import { getLiveUserStatus, computeIsStudying } from '../features/auto-roles.js';

async function buildStatsEmbedAndRow(discordId, userAvatarUrl, forceRefresh = false) {
    // Check if the user is linked
    const userMapRef = db.doc(`artifacts/${CHAOSPREP_APP_ID}/discordUsers/${discordId}`);
    const userMapDoc = await userMapRef.get();
    
    if (!userMapDoc.exists) {
        return { error: '❌ Your Discord account is not linked to ChaosPrep. Use `/link` first.' };
    }
    
    const uid = userMapDoc.data().uid;
    
    // Fetch the user's public profile
    const profileRef = db.doc(`artifacts/${CHAOSPREP_APP_ID}/socialProfiles/${uid}`);
    const profileDoc = await profileRef.get();
    
    if (!profileDoc.exists) {
        return { error: '❌ Could not find your ChaosPrep profile.' };
    }
    
    const profileData = profileDoc.data();
    const displayName = profileData.name || 'Student';
    const streak = await getUserStreak(uid, forceRefresh);
    
    // Check live status from RTDB / in-memory cache
    const liveStatus = getLiveUserStatus(uid) || (rtdb ? (await rtdb.ref(`status/${CHAOSPREP_APP_ID}/${uid}`).once('value')).val() : null);
    const isStudying = liveStatus ? computeIsStudying(liveStatus) : (profileData.isStudying === true);
    
    // Calculate today's date in IST (India Standard Time)
    const now = new Date();
    const utc = now.getTime() + (now.getTimezoneOffset() * 60000);
    const istDate = new Date(utc + (3600000 * 5.5));
    if (istDate.getHours() < 4) {
        istDate.setDate(istDate.getDate() - 1);
    }
    const todayStr = istDate.toISOString().split('T')[0];
    
    const logsRef = db.collection(`artifacts/${CHAOSPREP_APP_ID}/users/${uid}/studyLogs`)
                      .where('date', '==', todayStr);
                      
    const logsSnapshot = await logsRef.get();
    
    let totalMins = 0;
    const sessionsCompleted = logsSnapshot.size;
    
    logsSnapshot.forEach(doc => {
        totalMins += doc.data().durationMinutes || 0;
    });
    
    const hours = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    
    const subjectText = (isStudying && liveStatus?.studySubject) ? ` (${liveStatus.studySubject})` : '';
    const statusText = isStudying ? `🟢 Currently Studying${subjectText}` : '🔴 Offline / Break';
    
    const embed = new EmbedBuilder()
        .setColor(isStudying ? 0x10B981 : 0x8B5CF6)
        .setTitle(`📊 Study Stats: ${displayName}`)
        .setThumbnail(userAvatarUrl)
        .addFields(
            { name: 'Today\'s Focus', value: `⏱️ **${hours}h ${mins}m**`, inline: true },
            { name: 'Sessions Today', value: `📚 **${sessionsCompleted}**`, inline: true },
            { name: 'Current Streak', value: `🔥 **${streak} days**`, inline: true },
            { name: 'Current Status', value: statusText, inline: false }
        )
        .setTimestamp();
        
    if (profileData.role) {
        embed.setFooter({ text: `Tag: [ ${profileData.role} ] • ChaosPrep Accountability` });
    } else {
        embed.setFooter({ text: 'ChaosPrep Accountability' });
    }

    const refreshButton = new ButtonBuilder()
        .setCustomId(`stats_refresh_${discordId}`)
        .setLabel('Refresh Stats')
        .setEmoji('🔄')
        .setStyle(ButtonStyle.Secondary);

    const row = new ActionRowBuilder().addComponents(refreshButton);

    return { embed, row };
}

export default {
    data: new SlashCommandBuilder()
        .setName('stats')
        .setDescription('View your ChaosPrep study statistics & current streak.'),
                
    async execute(interaction) {
        await interaction.deferReply();
        
        try {
            const result = await buildStatsEmbedAndRow(interaction.user.id, interaction.user.displayAvatarURL());
            
            if (result.error) {
                return interaction.editReply(result.error);
            }
            
            await interaction.editReply({ embeds: [result.embed], components: [result.row] });
        } catch (error) {
            console.error('Error fetching stats:', error);
            await interaction.editReply('❌ An error occurred while fetching your stats. Please try again later.');
        }
    },

    async handleButton(interaction) {
        try {
            const targetDiscordId = interaction.customId.replace('stats_refresh_', '');
            
            // Allow refresh for the button clicker with forceRefresh = true
            const result = await buildStatsEmbedAndRow(interaction.user.id, interaction.user.displayAvatarURL(), true);
            
            if (result.error) {
                return interaction.reply({ content: result.error, ephemeral: true });
            }

            await interaction.update({ embeds: [result.embed], components: [result.row] });
        } catch (error) {
            console.error('Error refreshing stats button:', error);
            await interaction.reply({ content: '❌ Failed to refresh stats.', ephemeral: true });
        }
    }
};

