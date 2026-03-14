const http = require('node:http');
const {
  ActivityType,
  Client,
  Events,
  GatewayIntentBits
} = require('discord.js');
const { config } = require('./config');
const { SettingsRepository } = require('./storage/settings-repository');
const { createMusicService } = require('./music/create-music-service');
const { createWebApp } = require('./web/create-web-app');
const { attachRealtimeServer } = require('./web/realtime-server');
const { executeCommand } = require('./bot/commands');

async function bootstrap() {
  const settingsRepository = new SettingsRepository(config.dataFilePath);
  await settingsRepository.init();

  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates]
  });

  const musicService = await createMusicService({
    client,
    config,
    settingsRepository
  });

  const readyPromise = waitForClientReady(client);

  client.on(Events.ClientReady, (readyClient) => {
    console.log(`Zalogowano jako ${readyClient.user.tag}`);
    readyClient.user.setActivity(config.botActivity, {
      type: ActivityType.Listening
    });
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) {
      return;
    }

    await executeCommand(interaction, {
      musicService,
      settingsRepository
    });
  });

  await client.login(config.discordToken);
  await readyPromise;

  const { app, sessionMiddleware } = createWebApp({
    config,
    musicService,
    settingsRepository
  });

  const server = http.createServer(app);
  attachRealtimeServer({
    server,
    sessionMiddleware,
    musicService
  });

  server.listen(config.port, () => {
    console.log(`Panel WWW dziala na porcie ${config.port}`);
  });
}

function waitForClientReady(client) {
  if (client.isReady()) {
    return Promise.resolve(client);
  }

  return new Promise((resolve) => {
    client.once(Events.ClientReady, resolve);
  });
}

bootstrap().catch((error) => {
  console.error('Start aplikacji nie powiodl sie:', error);
  process.exitCode = 1;
});
