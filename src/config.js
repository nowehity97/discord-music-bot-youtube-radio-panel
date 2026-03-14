const path = require('node:path');
const dotenv = require('dotenv');
const { z } = require('zod');

dotenv.config();

const optionalStringSchema = z
  .string()
  .optional()
  .or(z.literal('').transform(() => undefined));

const envSchema = z.object({
  DISCORD_TOKEN: z.string().min(1, 'DISCORD_TOKEN jest wymagany.'),
  DISCORD_CLIENT_ID: z.string().min(1, 'DISCORD_CLIENT_ID jest wymagany.'),
  DISCORD_CLIENT_SECRET: z.string().min(1, 'DISCORD_CLIENT_SECRET jest wymagany.'),
  DISCORD_REDIRECT_URI: z.string().url('DISCORD_REDIRECT_URI musi byc poprawnym URL.'),
  DISCORD_GUILD_ID: optionalStringSchema,
  SESSION_SECRET: z.string().min(8, 'SESSION_SECRET musi miec przynajmniej 8 znakow.'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  BOT_ACTIVITY: z.string().default('Muzyka z YouTube i radio internetowe'),
  DEFAULT_VOLUME: z.coerce.number().int().min(1).max(150).default(80),
  LAVALINK_HOST: z.string().default('127.0.0.1'),
  LAVALINK_PORT: z.coerce.number().int().min(1).max(65535).default(2333),
  LAVALINK_PASSWORD: z.string().default('youshallnotpass'),
  LAVALINK_IDENTIFIER: z.string().default('local-lavalink'),
  LAVALINK_SECURE: optionalStringSchema,
  TRUST_PROXY: optionalStringSchema,
  SESSION_COOKIE_SECURE: optionalStringSchema
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `- ${issue.path.join('.') || 'env'}: ${issue.message}`)
    .join('\n');
  throw new Error(`Nieprawidlowa konfiguracja srodowiska:\n${details}`);
}

const env = parsed.data;

function resolveDataPath(relativePath) {
  return path.resolve(process.cwd(), relativePath);
}

function parseBoolean(value, fallback) {
  if (value === undefined) {
    return fallback;
  }

  const normalized = String(value).trim().toLowerCase();

  if (!normalized) {
    return fallback;
  }

  if (['1', 'true', 'yes', 'on'].includes(normalized)) {
    return true;
  }

  if (['0', 'false', 'no', 'off'].includes(normalized)) {
    return false;
  }

  throw new Error(
    `Nieprawidlowa wartosc logiczna: ${value}. Uzyj true/false, 1/0, yes/no lub on/off.`
  );
}

const inferredSecureCookie = env.DISCORD_REDIRECT_URI.startsWith('https://');

module.exports = {
  config: {
    discordToken: env.DISCORD_TOKEN,
    discordClientId: env.DISCORD_CLIENT_ID,
    discordClientSecret: env.DISCORD_CLIENT_SECRET,
    discordRedirectUri: env.DISCORD_REDIRECT_URI,
    discordGuildId: env.DISCORD_GUILD_ID,
    discordApiBaseUrl: 'https://discord.com/api/v10',
    discordOauthScopes: ['identify', 'guilds'],
    sessionSecret: env.SESSION_SECRET,
    sessionCookieSecure: parseBoolean(env.SESSION_COOKIE_SECURE, inferredSecureCookie),
    trustProxy: parseBoolean(env.TRUST_PROXY, false),
    port: env.PORT,
    botActivity: env.BOT_ACTIVITY,
    defaultVolume: env.DEFAULT_VOLUME,
    lavalinkHost: env.LAVALINK_HOST,
    lavalinkPort: env.LAVALINK_PORT,
    lavalinkPassword: env.LAVALINK_PASSWORD,
    lavalinkIdentifier: env.LAVALINK_IDENTIFIER,
    lavalinkSecure: parseBoolean(env.LAVALINK_SECURE, false),
    dataFilePath: resolveDataPath('data/settings.json')
  }
};
