import { Client, GatewayIntentBits, Collection, REST, Routes } from 'discord.js';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initAutoRoles } from './src/features/auto-roles.js';
import { initDailyRecap } from './src/features/daily-recap.js';
import { initForumTracker, handleForumInteraction } from './src/features/forum-tracker.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.DISCORD_CLIENT_ID;
const GUILD_ID = process.env.DISCORD_GUILD_ID;

if (!TOKEN || !CLIENT_ID) {
    console.error('CRITICAL: DISCORD_TOKEN or DISCORD_CLIENT_ID is missing from .env');
    process.exit(1);
}

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
    ],
});

client.commands = new Collection();
const commandsArray = [];

const commandsPath = path.join(__dirname, 'src', 'commands');
if (fs.existsSync(commandsPath)) {
    const commandFiles = fs.readdirSync(commandsPath).filter(file => file.endsWith('.js'));

    for (const file of commandFiles) {
        const filePath = path.join(commandsPath, file);
        const commandModule = await import(`file://${filePath}`);
        const command = commandModule.default;

        if ('data' in command && 'execute' in command) {
            client.commands.set(command.data.name, command);
            commandsArray.push(command.data.toJSON());
        } else {
            console.log(`[WARNING] The command at ${filePath} is missing a required "data" or "execute" property.`);
        }
    }
}

// Deploy commands
const rest = new REST().setToken(TOKEN);

(async () => {
    try {
        console.log(`Started refreshing ${commandsArray.length} application (/) commands.`);

        if (GUILD_ID) {
            try {
                const data = await rest.put(
                    Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
                    { body: commandsArray },
                );
                console.log(`Successfully reloaded ${data.length} guild (/) commands.`);
            } catch (guildErr) {
                console.warn(`[Command Deploy] Could not deploy to guild ${GUILD_ID} (${guildErr.message}). Registering globally instead...`);
                const data = await rest.put(
                    Routes.applicationCommands(CLIENT_ID),
                    { body: commandsArray },
                );
                console.log(`Successfully reloaded ${data.length} global (/) commands.`);
            }
        } else {
            const data = await rest.put(
                Routes.applicationCommands(CLIENT_ID),
                { body: commandsArray },
            );
            console.log(`Successfully reloaded ${data.length} global (/) commands.`);
        }
    } catch (error) {
        console.error('Error deploying commands:', error.message || error);
    }
})();


client.once('clientReady', () => {
    console.log(`Ready! Logged in as ${client.user.tag}`);
    client.user.setActivity("official chaosprep.in femboy", { type: 3 }); // "Watching y'all study"

    // Initialize realtime Discord roles sync
    initAutoRoles(client);

    // Initialize automated 10:00 PM IST daily server recap
    initDailyRecap(client);

    // Initialize Forum Tracker for Bug Reports and Feature Requests
    initForumTracker(client);
});

client.on('interactionCreate', async interaction => {
    if (interaction.isChatInputCommand()) {
        const command = client.commands.get(interaction.commandName);

        if (!command) {
            console.error(`No command matching ${interaction.commandName} was found.`);
            return;
        }

        try {
            await command.execute(interaction);
        } catch (error) {
            console.error(`[Error executing ${interaction.commandName}]:`, error);
            const content = '❌ There was an error while executing this command!';
            if (interaction.replied || interaction.deferred) {
                await interaction.followUp({ content, ephemeral: true });
            } else {
                await interaction.reply({ content, ephemeral: true });
            }
        }
    } else if (interaction.isButton()) {
        const customId = interaction.customId;

        // Forum button handler
        if (customId.startsWith('forum_')) {
            try {
                await handleForumInteraction(interaction);
            } catch (err) {
                console.error('[Error handling forum button]:', err);
            }
            return;
        }

        // Forum report button handler
        if (customId.startsWith('report_')) {
            const reportCommand = client.commands.get('forum-report');
            if (reportCommand && reportCommand.handleButton) {
                await reportCommand.handleButton(interaction);
            }
            return;
        }

        // Stats refresh button handler
        if (customId.startsWith('stats_refresh_')) {
            const statsCommand = client.commands.get('stats');
            if (statsCommand && statsCommand.handleButton) {
                await statsCommand.handleButton(interaction);
            }
            return;
        }
    } else if (interaction.isStringSelectMenu()) {
        const customId = interaction.customId;
        if (customId.startsWith('forum_')) {
            try {
                await handleForumInteraction(interaction);
            } catch (err) {
                console.error('[Error handling forum select menu]:', err);
            }
            return;
        }
    } else if (interaction.isModalSubmit()) {
        const customId = interaction.customId;
        if (customId.startsWith('forum_')) {
            try {
                await handleForumInteraction(interaction);
            } catch (err) {
                console.error('[Error handling forum modal]:', err);
            }
            return;
        }
    }
});



// Process-level error handling to prevent bot crashes
process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (error) => {
    console.error('Uncaught Exception thrown:', error);
});

client.login(TOKEN);

