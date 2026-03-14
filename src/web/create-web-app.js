const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const session = require('express-session');
const {
  buildDiscordAuthorizeUrl,
  exchangeCodeForToken,
  fetchCurrentUser,
  fetchCurrentUserGuilds,
  mapGuildMemberships,
  toSessionUser
} = require('./discord-oauth');

function createWebApp({ config, musicService, settingsRepository }) {
  const app = express();
  const sessionMiddleware = session({
    name: 'discordbot.sid',
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.sessionCookieSecure,
      maxAge: 1000 * 60 * 60 * 12
    }
  });

  if (config.trustProxy) {
    app.set('trust proxy', 1);
  }

  app.set('view engine', 'ejs');
  app.set('views', path.join(process.cwd(), 'src/web/views'));
  app.use(express.urlencoded({ extended: false }));
  app.use(express.json());
  app.use('/public', express.static(path.join(process.cwd(), 'public')));
  app.use(sessionMiddleware);

  app.use((req, res, next) => {
    res.locals.currentUser = req.session.user ?? null;
    next();
  });

  app.get('/', requireAuthPage, async (req, res, next) => {
    try {
      const guilds = await enrichGuildsForSession(req);
      const radioPlaylists = await settingsRepository.listRadioPlaylists();
      const musicPlaylists = await settingsRepository.listMusicPlaylists();
      const stats = {
        guildCount: guilds.length,
        radioPlaylistCount: radioPlaylists.length,
        stationCount: radioPlaylists.reduce((sum, playlist) => sum + playlist.items.length, 0),
        musicPlaylistCount: musicPlaylists.length,
        trackPresetCount: musicPlaylists.reduce((sum, playlist) => sum + playlist.items.length, 0)
      };

      res.render('dashboard', {
        botUser: musicService.client.user,
        currentUser: req.session.user,
        guilds,
        radioPlaylists,
        musicPlaylists,
        stats,
        initialStateJson: serializeForScript({
          currentUser: req.session.user,
          guilds,
          radioPlaylists,
          musicPlaylists,
          wsUrl: '/ws'
        })
      });
    } catch (error) {
      next(error);
    }
  });

  app.get('/login', (req, res) => {
    if (req.session.isAuthenticated) {
      res.redirect('/');
      return;
    }

    renderLoginPage(res, { error: null, statusCode: 200 });
  });

  app.get('/auth/discord', (req, res, next) => {
    if (req.session.isAuthenticated) {
      res.redirect('/');
      return;
    }

    req.session.oauthState = crypto.randomUUID();
    req.session.save((error) => {
      if (error) {
        next(error);
        return;
      }

      res.redirect(buildDiscordAuthorizeUrl(config, req.session.oauthState));
    });
  });

  app.get('/auth/discord/callback', async (req, res, next) => {
    const oauthError = String(req.query.error || '').trim();
    const code = String(req.query.code || '').trim();
    const state = String(req.query.state || '').trim();

    if (oauthError) {
      renderLoginPage(res, {
        error: 'Autoryzacja przez Discord zostala anulowana albo odrzucona.',
        statusCode: 400
      });
      return;
    }

    if (!code || !state || !req.session.oauthState || state !== req.session.oauthState) {
      renderLoginPage(res, {
        error: 'Sesja logowania wygasla albo stan OAuth2 nie pasuje. Sprobuj ponownie.',
        statusCode: 400
      });
      return;
    }

    try {
      const token = await exchangeCodeForToken(config, code);
      const [user, userGuilds] = await Promise.all([
        fetchCurrentUser(config, token.access_token),
        fetchCurrentUserGuilds(config, token.access_token)
      ]);

      const botGuildIds = new Set(musicService.listGuilds().map((guild) => guild.id));
      const sharedGuildIds = Array.isArray(userGuilds)
        ? userGuilds.map((guild) => guild.id).filter((guildId) => botGuildIds.has(guildId))
        : [];

      const guildMemberships = mapGuildMemberships(userGuilds, new Set(sharedGuildIds));
      const sessionUser = toSessionUser(user, guildMemberships);
      await regenerateAuthenticatedSession(req, sessionUser);
      res.redirect('/');
    } catch (error) {
      next(error);
    }
  });

  app.post('/logout', requireAuthPage, (req, res, next) => {
    req.session.destroy((error) => {
      if (error) {
        next(error);
        return;
      }
      res.redirect('/login');
    });
  });

  app.get('/api/guilds', requireAuthApi, async (req, res, next) => {
    try {
      res.json(await enrichGuildsForSession(req));
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/guilds/:guildId/channels', requireAuthApi, async (req, res, next) => {
    try {
      assertGuildAccess(req, req.params.guildId);
      const voiceChannels = musicService.listVoiceChannels(req.params.guildId);
      const textChannels = musicService.listTextChannels(req.params.guildId);
      const settings = await settingsRepository.getGuildSettings(req.params.guildId);
      res.json({ voiceChannels, textChannels, settings });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/guilds/:guildId/state', requireAuthApi, async (req, res, next) => {
    try {
      assertGuildAccess(req, req.params.guildId);
      const state = musicService.getGuildState(req.params.guildId);
      const settings = await settingsRepository.getGuildSettings(req.params.guildId);
      res.json({ ...state, settings, access: getGuildMembership(req, req.params.guildId) });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/guilds/:guildId/settings', requireAuthApi, async (req, res, next) => {
    try {
      assertGuildManagerAccess(req, req.params.guildId);
      const panelChannelId = String(req.body.panelChannelId || '');
      const panelTextChannelId = String(req.body.panelTextChannelId || '');
      await settingsRepository.setGuildSettings(req.params.guildId, {
        panelChannelId: panelChannelId || null,
        panelTextChannelId: panelTextChannelId || null
      });
      const settings = await settingsRepository.getGuildSettings(req.params.guildId);
      res.json({ ok: true, settings });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/guilds/:guildId/play', requireAuthApi, async (req, res, next) => {
    try {
      assertGuildAccess(req, req.params.guildId);
      const query = String(req.body.query || '').trim();
      if (!query) {
        res.status(400).json({ error: 'Pole query jest wymagane.' });
        return;
      }
      const result = await musicService.playFromPanel(req.params.guildId, {
        query,
        requestedBy: buildRequestedByLabel(req)
      });
      res.json({ ok: true, result });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/guilds/:guildId/radio', requireAuthApi, async (req, res, next) => {
    try {
      assertGuildAccess(req, req.params.guildId);
      const url = String(req.body.url || '').trim();
      const title = String(req.body.title || 'Radio internetowe').trim();
      if (!url) {
        res.status(400).json({ error: 'Pole url jest wymagane.' });
        return;
      }
      const result = await musicService.playRadioFromPanel(req.params.guildId, {
        url,
        title,
        requestedBy: buildRequestedByLabel(req)
      });
      res.json({ ok: true, result });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/guilds/:guildId/action', requireAuthApi, async (req, res, next) => {
    try {
      assertGuildAccess(req, req.params.guildId);
      const action = String(req.body.action || '').trim();
      const value = req.body.value;
      await musicService.performPanelAction(req.params.guildId, action, value);
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/radio-playlists', requireAuthApi, async (req, res, next) => {
    try {
      res.json(await settingsRepository.listRadioPlaylists());
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/radio-playlists', requireAuthApi, async (req, res, next) => {
    try {
      const name = String(req.body.name || '').trim();
      const description = String(req.body.description || '').trim();
      const id = req.body.id ? String(req.body.id).trim() : undefined;
      if (!name) {
        res.status(400).json({ error: 'Pole name jest wymagane.' });
        return;
      }
      const playlist = await settingsRepository.saveRadioPlaylist({ id, name, description });
      res.json({ ok: true, playlist });
    } catch (error) {
      next(error);
    }
  });

  app.delete('/api/radio-playlists/:playlistId', requireAuthApi, async (req, res, next) => {
    try {
      const deleted = await settingsRepository.deleteRadioPlaylist(req.params.playlistId);
      res.json({ ok: deleted });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/radio-playlists/:playlistId/items', requireAuthApi, async (req, res, next) => {
    try {
      const name = String(req.body.name || '').trim();
      const url = String(req.body.url || '').trim();
      const id = req.body.id ? String(req.body.id).trim() : undefined;
      if (!name || !url) {
        res.status(400).json({ error: 'Pola name i url sa wymagane.' });
        return;
      }
      const item = await settingsRepository.saveRadioPlaylistItem({ playlistId: req.params.playlistId, id, name, url });
      res.json({ ok: true, item });
    } catch (error) {
      next(error);
    }
  });

  app.delete('/api/radio-playlists/:playlistId/items/:itemId', requireAuthApi, async (req, res, next) => {
    try {
      const deleted = await settingsRepository.deleteRadioPlaylistItem(req.params.playlistId, req.params.itemId);
      res.json({ ok: deleted });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/music-playlists', requireAuthApi, async (req, res, next) => {
    try {
      res.json(await settingsRepository.listMusicPlaylists());
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/music-playlists', requireAuthApi, async (req, res, next) => {
    try {
      const name = String(req.body.name || '').trim();
      const description = String(req.body.description || '').trim();
      const id = req.body.id ? String(req.body.id).trim() : undefined;
      if (!name) {
        res.status(400).json({ error: 'Pole name jest wymagane.' });
        return;
      }
      const playlist = await settingsRepository.saveMusicPlaylist({ id, name, description });
      res.json({ ok: true, playlist });
    } catch (error) {
      next(error);
    }
  });

  app.delete('/api/music-playlists/:playlistId', requireAuthApi, async (req, res, next) => {
    try {
      const deleted = await settingsRepository.deleteMusicPlaylist(req.params.playlistId);
      res.json({ ok: deleted });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/music-playlists/:playlistId/items', requireAuthApi, async (req, res, next) => {
    try {
      const name = String(req.body.name || '').trim();
      const query = String(req.body.query || '').trim();
      const id = req.body.id ? String(req.body.id).trim() : undefined;
      if (!name || !query) {
        res.status(400).json({ error: 'Pola name i query sa wymagane.' });
        return;
      }
      const item = await settingsRepository.saveMusicPlaylistItem({ playlistId: req.params.playlistId, id, name, query });
      res.json({ ok: true, item });
    } catch (error) {
      next(error);
    }
  });

  app.delete('/api/music-playlists/:playlistId/items/:itemId', requireAuthApi, async (req, res, next) => {
    try {
      const deleted = await settingsRepository.deleteMusicPlaylistItem(req.params.playlistId, req.params.itemId);
      res.json({ ok: deleted });
    } catch (error) {
      next(error);
    }
  });

  app.use((req, res) => {
    res.status(404).send('Nie znaleziono strony.');
  });

  app.use((error, req, res, next) => {
    const message = error instanceof Error ? error.message : 'Wystapil nieznany blad.';
    const statusCode = Number.isInteger(error?.statusCode) ? error.statusCode : 500;

    if (req.path.startsWith('/api/')) {
      res.status(statusCode).json({ error: message });
      return;
    }

    if (req.path.startsWith('/auth/') || req.path === '/login') {
      renderLoginPage(res, { error: message, statusCode });
      return;
    }

    res.status(statusCode).send(message);
  });

  async function enrichGuildsForSession(req) {
    const memberships = req.session.user?.guildMemberships || [];
    const membershipMap = new Map(memberships.map((item) => [item.guildId, item]));
    const guilds = musicService.listGuilds().filter((guild) => membershipMap.has(guild.id));

    return Promise.all(
      guilds.map(async (guild) => ({
        ...guild,
        access: membershipMap.get(guild.id),
        settings: await settingsRepository.getGuildSettings(guild.id)
      }))
    );
  }

  return {
    app,
    sessionMiddleware
  };
}

function renderLoginPage(res, { error, statusCode = 200 }) {
  res.status(statusCode).render('login', {
    error,
    authorizePath: '/auth/discord'
  });
}

function getGuildMembership(req, guildId) {
  return (req.session.user?.guildMemberships || []).find((item) => item.guildId === guildId) || null;
}

function assertGuildAccess(req, guildId) {
  if (!getGuildMembership(req, guildId)) {
    const error = new Error('To konto nie ma dostepu do wybranego serwera w panelu.');
    error.statusCode = 403;
    throw error;
  }
}

function assertGuildManagerAccess(req, guildId) {
  const membership = getGuildMembership(req, guildId);
  if (!membership) {
    const error = new Error('To konto nie ma dostepu do wybranego serwera w panelu.');
    error.statusCode = 403;
    throw error;
  }
  if (!membership.isManager) {
    const error = new Error('Zmiana kanalu panelu wymaga uprawnienia Owner, Administrator, Manage Server albo Manage Channels.');
    error.statusCode = 403;
    throw error;
  }
}

function requireAuthPage(req, res, next) {
  if (!req.session.isAuthenticated || !req.session.user) {
    res.redirect('/login');
    return;
  }
  next();
}

function requireAuthApi(req, res, next) {
  if (!req.session.isAuthenticated || !req.session.user) {
    res.status(401).json({ error: 'Brak autoryzacji.' });
    return;
  }
  next();
}

function buildRequestedByLabel(req) {
  const displayName = req.session.user?.displayName || req.session.user?.username;
  return displayName ? `${displayName} (panel)` : 'Panel WWW';
}

function serializeForScript(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

async function regenerateAuthenticatedSession(req, sessionUser) {
  await new Promise((resolve, reject) => {
    req.session.regenerate((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });

  req.session.isAuthenticated = true;
  req.session.user = sessionUser;

  await new Promise((resolve, reject) => {
    req.session.save((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

module.exports = {
  createWebApp
};
