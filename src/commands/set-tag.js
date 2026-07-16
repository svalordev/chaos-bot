import { SlashCommandBuilder, EmbedBuilder } from 'discord.js';
import { db, CHAOSPREP_APP_ID } from '../firebase.js';
import { FieldValue } from 'firebase-admin/firestore';

export default {
    data: new SlashCommandBuilder()
        .setName('set-tag')
        .setDescription('Update or remove your tag in the ChaosPrep app.')
        .addStringOption(option => 
            option.setName('tag')
                .setDescription('The text for your tag (leave blank to remove)')
                .setRequired(false)
                .setMaxLength(6)),
                
    async execute(interaction) {
        await interaction.deferReply({ ephemeral: true });
        
        const discordId = interaction.user.id;
        const tagText = interaction.options.getString('tag');
        
        try {
            // Check if the user is linked
            const userMapRef = db.doc(`artifacts/${CHAOSPREP_APP_ID}/discordUsers/${discordId}`);
            const userMapDoc = await userMapRef.get();
            
            if (!userMapDoc.exists) {
                return interaction.editReply('❌ Your Discord account is not linked to ChaosPrep. Use `/link` first.');
            }
            
            const uid = userMapDoc.data().uid;
            const profileRef = db.doc(`artifacts/${CHAOSPREP_APP_ID}/socialProfiles/${uid}`);
            
            if (!tagText || tagText.trim() === '') {
                // Remove the tag completely
                await profileRef.set({
                    role: FieldValue.delete(),
                    roleIcon: FieldValue.delete()
                }, { merge: true });
                
                return interaction.editReply('🗑️ Your tag has been successfully removed.');
            }
            
            await profileRef.set({
                role: tagText.trim(),
                roleIcon: 'zap' // default to zap since color was removed
            }, { merge: true });
            
            const embed = new EmbedBuilder()
                .setColor(0x8B5CF6)
                .setTitle('Tag Updated! 🏷️')
                .setDescription(`Your tag has been successfully updated in the ChaosPrep app.`)
                .addFields(
                    { name: 'Tag Text', value: tagText.trim(), inline: true }
                )
                .setTimestamp();
                
            await interaction.editReply({ embeds: [embed] });
            
        } catch (error) {
            console.error('Error setting tag:', error);
            await interaction.editReply('❌ An error occurred while updating your tag. Please try again later.');
        }
    },
};
