const { REST, Routes } = require('discord.js');
const { config } = require('../config');
const { serializeCommandDefinitions } = require('./commands');

async function main() {
  const rest = new REST({ version: '10' }).setToken(config.discordToken);
  const body = serializeCommandDefinitions();

  if (config.discordGuildId) {
    await rest.put(
      Routes.applicationGuildCommands(config.discordClientId, config.discordGuildId),
      { body }
    );
    console.log(`Wdrożono ${body.length} komend na guild ${config.discordGuildId}.`);
    return;
  }

  await rest.put(Routes.applicationCommands(config.discordClientId), { body });
  console.log(`Wdrożono ${body.length} komend globalnie.`);
}

main().catch((error) => {
  console.error('Nie udało się wdrożyć komend:', error);
  process.exitCode = 1;
});
