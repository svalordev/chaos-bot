import { SlashCommandBuilder, EmbedBuilder } from 'discord.js';
import { getFirestore, AggregateField } from 'firebase-admin/firestore';
import { db, CHAOSPREP_APP_ID } from '../firebase.js';

export default {
    data: new SlashCommandBuilder()
        .setName('stats')
        .setDescription('View your ChaosPrep study statistics.'),
                
    async execute(interaction) {
        await interaction.deferReply();
        
        const discordId = interaction.user.id;
        
        try {
            // Check if the user is linked
            const userMapRef = db.doc(`artifacts/${CHAOSPREP_APP_ID}/discordUsers/${discordId}`);
            const userMapDoc = await userMapRef.get();
            
            if (!userMapDoc.exists) {
                return interaction.editReply('❌ Your Discord account is not linked to ChaosPrep. Use `/link` first.');
            }
            
            const uid = userMapDoc.data().uid;
            
            // Fetch the user's public profile
            const profileRef = db.doc(`artifacts/${CHAOSPREP_APP_ID}/socialProfiles/${uid}`);
            const profileDoc = await profileRef.get();
            
            if (!profileDoc.exists) {
                return interaction.editReply('❌ Could not find your ChaosPrep profile.');
            }
            
            const profileData = profileDoc.data();
            const displayName = profileData.name || 'Student';
            
            // Calculate today's date in IST (India Standard Time) as ChaosPrep is primarily used by JEE/NEET/UPSC aspirants
            const now = new Date();
            // Get UTC time in ms
            const utc = now.getTime() + (now.getTimezoneOffset() * 60000);
            // IST is UTC + 5:30
            const istDate = new Date(utc + (3600000 * 5.5));
            // Adjust for logical study day (before 4 AM belongs to previous day)
            if (istDate.getHours() < 4) {
                istDate.setDate(istDate.getDate() - 1);
            }
            const todayStr = istDate.toISOString().split('T')[0];
            
            // Fetch today's study logs directly. 
            // Since it's only for a single day, the number of documents (reads) is extremely small (usually 1-10).
            // This avoids the need for a custom composite index required by aggregate + where.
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
            
            const embed = new EmbedBuilder()
                .setColor(0x8B5CF6)
                .setTitle(`📊 Today's Stats for ${displayName}`)
                .setThumbnail(interaction.user.displayAvatarURL())
                .addFields(
                    { name: 'Today\'s Focus', value: `⏱️ ${hours}h ${mins}m`, inline: true },
                    { name: 'Sessions Today', value: `📚 ${sessionsCompleted}`, inline: true }
                )
                .setTimestamp();
                
            if (profileData.role) {
                embed.setFooter({ text: `Current Tag: ${profileData.role}` });
            }
                
            await interaction.editReply({ embeds: [embed] });
            
        } catch (error) {
            console.error('Error fetching stats:', error);
            await interaction.editReply('❌ An error occurred while fetching your stats. Please try again later.');
        }
    },
};
