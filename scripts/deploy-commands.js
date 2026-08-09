import { REST, Routes } from 'discord.js';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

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

const commandsArray = [];
const commandsPath = path.join(__dirname, '..', 'src', 'commands');

if (fs.existsSync(commandsPath)) {
    const commandFiles = fs.readdirSync(commandsPath).filter(file => file.endsWith('.js'));

    for (const file of commandFiles) {
        const filePath = path.join(commandsPath, file);
        const commandModule = await import(`file://${filePath}`);
        const command = commandModule.default;
        
        if (command && 'data' in command && 'execute' in command) {
            commandsArray.push(command.data.toJSON());
        }
    }
}

const rest = new REST().setToken(TOKEN);

(async () => {
    try {
        console.log(`Started refreshing ${commandsArray.length} application (/) commands.`);

        if (GUILD_ID) {
            const data = await rest.put(
                Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
                { body: commandsArray },
            );
            console.log(`Successfully reloaded ${data.length} guild (/) commands for guild ${GUILD_ID}.`);
        } else {
            const data = await rest.put(
                Routes.applicationCommands(CLIENT_ID),
                { body: commandsArray },
            );
            console.log(`Successfully reloaded ${data.length} global (/) commands.`);
        }
    } catch (error) {
        console.error('Failed to deploy commands:', error);
    }
})();
