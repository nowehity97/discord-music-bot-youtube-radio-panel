const { PermissionsBitField } = require('discord.js');

function buildDiscordAuthorizeUrl(config, state) {
  const url = new URL('https://discord.com/oauth2/authorize');
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', config.discordClientId);
  url.searchParams.set('scope', config.discordOauthScopes.join(' '));
  url.searchParams.set('redirect_uri', config.discordRedirectUri);
  url.searchParams.set('state', state);
  url.searchParams.set('prompt', 'consent');
  return url.toString();
}

async function exchangeCodeForToken(config, code) {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: config.discordRedirectUri,
    client_id: config.discordClientId,
    client_secret: config.discordClientSecret
  });

  const response = await fetch(`${config.discordApiBaseUrl}/oauth2/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body
  });

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(formatDiscordApiError(payload, 'Nie udalo sie wymienic kodu OAuth2 na token.'));
  }

  if (!payload?.access_token) {
    throw new Error('Discord nie zwrocil access tokena.');
  }

  return payload;
}

async function fetchCurrentUser(config, accessToken) {
  return discordGet(config, '/users/@me', accessToken, 'Nie udalo sie pobrac profilu Discord.');
}

async function fetchCurrentUserGuilds(config, accessToken) {
  return discordGet(
    config,
    '/users/@me/guilds',
    accessToken,
    'Nie udalo sie pobrac listy serwerow uzytkownika z Discord.'
  );
}

function toSessionUser(user, guildMemberships) {
  return {
    id: user.id,
    username: user.username,
    displayName: resolveDisplayName(user),
    globalName: user.global_name ?? null,
    avatarUrl: buildUserAvatarUrl(user),
    guildMemberships: guildMemberships.map((membership) => ({
      guildId: membership.guildId,
      isOwner: Boolean(membership.isOwner),
      isAdmin: Boolean(membership.isAdmin),
      canManageGuild: Boolean(membership.canManageGuild),
      canManageChannels: Boolean(membership.canManageChannels),
      isManager: Boolean(membership.isManager),
      roleLabel: membership.roleLabel || 'Viewer'
    })),
    sharedGuildIds: guildMemberships.map((membership) => membership.guildId)
  };
}

function mapGuildMemberships(userGuilds, allowedGuildIds) {
  return (Array.isArray(userGuilds) ? userGuilds : [])
    .filter((guild) => allowedGuildIds.has(guild.id))
    .map((guild) => {
      const permissions = new PermissionsBitField(BigInt(guild.permissions || '0'));
      const isOwner = Boolean(guild.owner);
      const isAdmin = isOwner || permissions.has(PermissionsBitField.Flags.Administrator);
      const canManageGuild = isAdmin || permissions.has(PermissionsBitField.Flags.ManageGuild);
      const canManageChannels = isAdmin || permissions.has(PermissionsBitField.Flags.ManageChannels);
      const isManager = isOwner || isAdmin || canManageGuild || canManageChannels;

      return {
        guildId: guild.id,
        isOwner,
        isAdmin,
        canManageGuild,
        canManageChannels,
        isManager,
        roleLabel: resolveRoleLabel({ isOwner, isAdmin, canManageGuild, canManageChannels })
      };
    });
}

function resolveRoleLabel({ isOwner, isAdmin, canManageGuild, canManageChannels }) {
  if (isOwner) return 'Owner';
  if (isAdmin) return 'Administrator';
  if (canManageGuild) return 'Manage Server';
  if (canManageChannels) return 'Manage Channels';
  return 'Viewer';
}

function resolveDisplayName(user) {
  return user.global_name || user.username || 'Uzytkownik Discord';
}

function buildUserAvatarUrl(user) {
  if (!user?.avatar) {
    return null;
  }

  const extension = user.avatar.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${extension}?size=256`;
}

async function discordGet(config, path, accessToken, fallbackMessage) {
  const response = await fetch(`${config.discordApiBaseUrl}${path}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`
    }
  });

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(formatDiscordApiError(payload, fallbackMessage));
  }

  return payload;
}

function formatDiscordApiError(payload, fallbackMessage) {
  if (payload && typeof payload.error_description === 'string' && payload.error_description.trim()) {
    return payload.error_description.trim();
  }

  if (payload && typeof payload.message === 'string' && payload.message.trim()) {
    return payload.message.trim();
  }

  if (payload && typeof payload.error === 'string' && payload.error.trim()) {
    return payload.error.trim();
  }

  return fallbackMessage;
}

module.exports = {
  buildDiscordAuthorizeUrl,
  exchangeCodeForToken,
  fetchCurrentUser,
  fetchCurrentUserGuilds,
  mapGuildMemberships,
  toSessionUser
};
