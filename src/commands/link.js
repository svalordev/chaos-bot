import {
    SlashCommandBuilder,
    EmbedBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ActionRowBuilder,
} from 'discord.js';
import { db, CHAOSPREP_APP_ID } from '../firebase.js';

export const LINK_MODAL_ID = 'link_account_modal';

export default {
    data: new SlashCommandBuilder()
        .setName('link')
        .setDescription('Link your ChaosPrep account to Discord.'),

    async execute(interaction) {
        const modal = new ModalBuilder()
            .setCustomId(LINK_MODAL_ID)
            .setTitle('Link ChaosPrep Account');

        const codeInput = new TextInputBuilder()
            .setCustomId('link_code')
            .setLabel('6-Digit Link Code')
            .setStyle(TextInputStyle.Short)
            .setPlaceholder('Enter the 6-digit code from ChaosPrep')
            .setMinLength(6)
            .setMaxLength(6)
            .setRequired(true);

        const row = new ActionRowBuilder().addComponents(codeInput);
        modal.addComponents(row);

        await interaction.showModal(modal);
    },

    async handleModal(interaction) {
        await interaction.deferReply({ ephemeral: true });

        const code = interaction.fields.getTextInputValue('link_code').trim();
        const discordId = interaction.user.id;

        try {
            // Path: artifacts/CHAOSPREP_APP_ID/discordLinkCodes/{code}
            const linkCodeRef = db.doc(`artifacts/${CHAOSPREP_APP_ID}/discordLinkCodes/${code}`);
            const linkCodeDoc = await linkCodeRef.get();

            if (!linkCodeDoc.exists) {
                return interaction.editReply('❌ Invalid or expired linking code. Please generate a new one in the ChaosPrep app.');
            }

            const linkData = linkCodeDoc.data();

            if (linkData.expiresAt && linkData.expiresAt.toDate() < new Date()) {
                await linkCodeRef.delete();
                return interaction.editReply('❌ Your linking code has expired. Please generate a new one.');
            }

            const uid = linkData.uid;

            // Save the mapping: discord ID -> ChaosPrep UID
            const userMapRef = db.doc(`artifacts/${CHAOSPREP_APP_ID}/discordUsers/${discordId}`);
            await userMapRef.set({
                uid: uid,
                discordId: discordId,
                linkedAt: new Date()
            }, { merge: true });

            // Delete the used code
            await linkCodeRef.delete();

            // Fetch the user's data from ChaosPrep to welcome them
            const profileRef = db.doc(`artifacts/${CHAOSPREP_APP_ID}/socialProfiles/${uid}`);
            const profileDoc = await profileRef.get();
            const profileData = profileDoc.exists ? profileDoc.data() : { name: 'Student' };
            const displayName = profileData.name || 'Student';

            const embed = new EmbedBuilder()
                .setColor(0x8B5CF6) // violet-500
                .setTitle('Account Linked Successfully! 🔗')
                .setDescription(`Welcome, **${displayName}**! Your ChaosPrep account is now linked to Discord.`)
                .addFields(
                    { name: 'What you can do now', value: 'Use `/set-tag` to update or remove your profile tag in the ChaosPrep app.' }
                )
                .setTimestamp();

            await interaction.editReply({ embeds: [embed] });

        } catch (error) {
            console.error('Error linking account:', error);
            await interaction.editReply('❌ An error occurred while linking your account. Please try again later.');
        }
    },
};
