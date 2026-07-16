import { SlashCommandBuilder, EmbedBuilder } from 'discord.js';
import { db, CHAOSPREP_APP_ID } from '../firebase.js';

export default {
    data: new SlashCommandBuilder()
        .setName('link-status')
        .setDescription('Check if your Discord account is linked to ChaosPrep.'),
                
    async execute(interaction) {
        await interaction.deferReply({ ephemeral: true });
        
        const discordId = interaction.user.id;
        
        try {
            // Check if the user is linked
            const userMapRef = db.doc(`artifacts/${CHAOSPREP_APP_ID}/discordUsers/${discordId}`);
            const userMapDoc = await userMapRef.get();
            
            if (!userMapDoc.exists) {
                const embed = new EmbedBuilder()
                    .setColor(0xEF4444) // red
                    .setTitle('Not Linked ❌')
                    .setDescription('Your Discord account is not linked to ChaosPrep.')
                    .addFields(
                        { name: 'How to link', value: 'Generate a code in the ChaosPrep app settings and use `/link <code>` here.' }
                    );
                return interaction.editReply({ embeds: [embed] });
            }
            
            const uid = userMapDoc.data().uid;
            const linkedAt = userMapDoc.data().linkedAt;
            const dateStr = linkedAt ? linkedAt.toDate().toLocaleDateString() : 'Unknown date';
            
            // Fetch the user's data from ChaosPrep
            const profileRef = db.doc(`artifacts/${CHAOSPREP_APP_ID}/socialProfiles/${uid}`);
            const profileDoc = await profileRef.get();
            const profileData = profileDoc.exists ? profileDoc.data() : { name: 'Student' };
            const displayName = profileData.name || 'Student';
            
            const embed = new EmbedBuilder()
                .setColor(0x10B981) // emerald
                .setTitle('Account Linked ✅')
                .setThumbnail(interaction.user.displayAvatarURL())
                .addFields(
                    { name: 'ChaosPrep Profile', value: `**${displayName}**`, inline: true },
                    { name: 'Linked Since', value: dateStr, inline: true }
                )
                .setTimestamp();
                
            await interaction.editReply({ embeds: [embed] });
            
        } catch (error) {
            console.error('Error checking link status:', error);
            await interaction.editReply('❌ An error occurred while checking your link status. Please try again later.');
        }
    },
};
