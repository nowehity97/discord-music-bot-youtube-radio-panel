const { EventEmitter } = require('node:events');
const { spawn } = require('node:child_process');
const { ChannelType, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const {
  AudioPlayerStatus,
  NoSubscriberBehavior,
  StreamType,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel
} = require('@discordjs/voice');
const { Manager, Connectors } = require('moonlink.js');
const ytpl = require('@distube/ytpl');

async function createMusicService({ client, config, settingsRepository }) {
  const moon = new Manager({
    nodes: [
      {
        identifier: config.lavalinkIdentifier,
        host: config.lavalinkHost,
        port: config.lavalinkPort,
        password: config.lavalinkPassword,
        secure: config.lavalinkSecure,
        retryAmount: 10,
        retryDelay: 10000
      }
    ],
    options: {
      autoResume: true,
      sortPlayersByRegion: false
    }
  });

  moon.use(new Connectors.DiscordJs(), client);

  const statusByGuild = new Map();
  const radioSessionsByGuild = new Map();
  const stateEvents = new EventEmitter();

  function notifyStateChange(guildId) {
    stateEvents.emit('stateChange', guildId);
  }

  function setStatus(guildId, status) {
    statusByGuild.set(guildId, {
      ...statusByGuild.get(guildId),
      ...status,
      updatedAt: new Date().toISOString()
    });
    notifyStateChange(guildId);
  }

  moon.on('nodeConnected', (node) => {
    console.log(`Moonlink: połączono z Lavalink ${node.identifier || node.host}`);
  });

  moon.on('nodeError', (node, error) => {
    console.error(`Moonlink node error (${node.identifier || node.host}):`, error);
  });

  moon.on('trackStart', (player, track) => {
    const title = getTrackTitle(track);
    setStatus(player.guildId, {
      type: 'music',
      message: `Teraz gra: ${title}`
    });
    void announceNowPlaying(player.guildId, {
      kind: 'music',
      track,
      queueSize: extractQueueTracks(player).length,
      requestedBy: track?.requestedByLabel || player?.data?.lastRequestedBy || null
    });
  });

  moon.on('queueAdd', (player, tracks) => {
    const first = Array.isArray(tracks) ? tracks[0] : tracks;
    setStatus(player.guildId, {
      type: 'music',
      message: `Dodano do kolejki: ${getTrackTitle(first)}`
    });
  });

  moon.on('queueEnd', (player) => {
    setStatus(player.guildId, {
      type: 'music',
      message: 'Kolejka zakończona.'
    });
  });

  moon.on('trackException', (player, track, exception) => {
    const message = exception?.message || exception?.cause || 'Błąd odtwarzania utworu.';
    setStatus(player.guildId, {
      type: 'music',
      message
    });
    console.error('Moonlink track exception:', track?.title, exception);
  });

  moon.on('debug', (...args) => {
    const text = args.map((item) => String(item)).join(' ');
    if (/error|warn|fail/i.test(text)) {
      console.log('Moonlink debug:', text);
    }
  });

  function getNode() {
    if (moon.nodes?.cache?.size) {
      return [...moon.nodes.cache.values()][0];
    }
    if (moon.nodes?.size) {
      return [...moon.nodes.values()][0];
    }
    return null;
  }

  function getMoonPlayer(guildId) {
    if (moon.players?.cache?.has(guildId)) {
      return moon.players.cache.get(guildId);
    }
    if (typeof moon.players?.get === 'function') {
      return moon.players.get(guildId);
    }
    return null;
  }

  function getRadioSession(guildId) {
    return radioSessionsByGuild.get(guildId) ?? null;
  }

  function extractQueueTracks(player) {
    const queue = player?.queue;
    if (!queue) return [];
    if (Array.isArray(queue)) return queue;
    if (Array.isArray(queue.tracks)) return queue.tracks;
    if (Array.isArray(queue.items)) return queue.items;
    if (Array.isArray(queue.all)) return queue.all;
    if (typeof queue.values === 'function') return [...queue.values()];
    return [];
  }

  function getTrackTitle(track) {
    return track?.title || track?.info?.title || track?.name || 'Nieznany utwór';
  }

  function getTrackUrl(track) {
    return track?.uri || track?.url || track?.info?.uri || null;
  }

  function getTrackDurationMs(track) {
    const ms = track?.duration || track?.info?.length || 0;
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
  }

  function formatDurationMs(ms) {
    if (!Number.isFinite(ms) || ms <= 0) {
      return '0:00';
    }
    const totalSeconds = Math.floor(ms / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (hours > 0) {
      return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    }
    return `${minutes}:${String(seconds).padStart(2, '0')}`;
  }

  function getTrackDuration(track) {
    const ms = getTrackDurationMs(track);
    if (!ms) {
      return track?.isStream || track?.info?.isStream ? 'LIVE' : 'nieznana';
    }
    return formatDurationMs(ms);
  }

  function serializeTrack(track) {
    return {
      name: getTrackTitle(track),
      url: getTrackUrl(track),
      duration: getTrackDuration(track),
      durationMs: getTrackDurationMs(track),
      thumbnail: track?.artworkUrl || track?.thumbnail || track?.info?.artworkUrl || null,
      source: track?.sourceName || track?.info?.sourceName || 'unknown',
      isLive: Boolean(track?.isStream || track?.info?.isStream),
      requestedBy: track?.requestedByLabel || null
    };
  }

  function getPlaybackPositionMs(player) {
    const candidates = [player?.position, player?.current?.position, player?.state?.position, player?.data?.position, player?.playerOptions?.position];
    const raw = candidates.find((value) => Number.isFinite(value) && value >= 0) ?? 0;
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  }

  function getPlaybackPosition(player) {
    return formatDurationMs(getPlaybackPositionMs(player));
  }

  async function destroyMoonPlayer(guildId) {
    const player = getMoonPlayer(guildId);
    if (!player) return;
    try {
      await player.destroy('manual-stop');
    } catch {
      try {
        await moon.players?.delete?.(guildId);
      } catch {}
    }
  }

  function disposeRadioSession(guildId, session, { disconnect = true, message } = {}) {
    if (!session || session.disposed) return;
    session.disposed = true;

    if (radioSessionsByGuild.get(guildId) === session) {
      radioSessionsByGuild.delete(guildId);
    }

    try {
      session.player?.removeAllListeners();
      session.connection?.removeAllListeners();
    } catch {}

    try {
      session.player?.stop(true);
    } catch {}

    try {
      session.ffmpeg?.stdout?.destroy();
      session.ffmpeg?.stderr?.destroy();
    } catch {}

    try {
      if (session.ffmpeg && !session.ffmpeg.killed) {
        session.ffmpeg.kill('SIGKILL');
      }
    } catch {}

    try {
      if (disconnect) {
        session.connection?.destroy();
      }
    } catch {}

    setStatus(guildId, {
      type: 'radio',
      message: message ?? 'Radio zatrzymane.'
    });
  }

  async function stopRadioSession(guildId, options = {}) {
    const session = getRadioSession(guildId);
    if (session) {
      disposeRadioSession(guildId, session, options);
    }
  }

  async function createOrMovePlayer({ guildId, voiceChannelId, textChannelId }) {
    let player = getMoonPlayer(guildId);
    if (!player) {
      player = moon.players.create({ guildId, voiceChannelId, textChannelId });
    }

    if (typeof player.setVoiceChannelId === 'function') {
      player.setVoiceChannelId(voiceChannelId);
    } else {
      player.voiceChannelId = voiceChannelId;
    }

    if (textChannelId) {
      if (typeof player.setTextChannelId === 'function') {
        player.setTextChannelId(textChannelId);
      } else {
        player.textChannelId = textChannelId;
      }
    }

    if (!player.connected) {
      await player.connect({ selfDeaf: true, selfMute: false });
    }

    return player;
  }

  function normalizeYoutubeQuery(query) {
    const value = String(query || '').trim();
    if (!value) return value;

    try {
      const url = new URL(value);
      const host = url.hostname.replace(/^www\./, '');
      const isYoutube = host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtu.be';
      if (!isYoutube) return value;

      const listId = url.searchParams.get('list');
      if (listId) {
        return `https://www.youtube.com/playlist?list=${listId}`;
      }

      return value;
    } catch {
      return value;
    }
  }


  function extractYoutubePlaylistId(query) {
    const value = String(query || '').trim();
    if (!value) return null;

    try {
      const url = new URL(value);
      const host = url.hostname.replace(/^www\./, '');
      const isYoutube = host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtu.be';
      if (!isYoutube) return null;
      return url.searchParams.get('list');
    } catch {
      return null;
    }
  }

  async function fetchYoutubePlaylistEntries(query) {
    const playlist = await ytpl(query, {
      limit: 100,
      hl: 'pl',
      gl: 'PL',
      requestOptions: {
        headers: {
          'user-agent': 'Mozilla/5.0 Discord Music Panel Bot'
        }
      }
    });

    const items = Array.isArray(playlist?.items) ? playlist.items : [];
    return {
      playlistTitle: playlist?.title || 'Playlista YouTube',
      entries: items
        .map((item) => ({
          videoId: item?.id || null,
          title: item?.title || null,
          shortUrl: item?.shortUrl || item?.url || (item?.id ? `https://www.youtube.com/watch?v=${item.id}` : null)
        }))
        .filter((item) => item.videoId && item.shortUrl)
    };
  }

  async function searchPlaylistTracksFallback(query, requestedBy) {
    const listId = extractYoutubePlaylistId(query);
    if (!listId) {
      throw new Error('To nie wygląda na prawidłowy link do playlisty YouTube.');
    }

    const { playlistTitle, entries } = await fetchYoutubePlaylistEntries(query);
    if (!entries.length) {
      throw new Error('Nie udało się odczytać publicznej playlisty YouTube. Sprawdź, czy playlista jest publiczna.');
    }

    const resolvedTracks = [];
    for (const entry of entries.slice(0, 100)) {
      try {
        const result = await moon.search({ query: entry.shortUrl });
        const firstTrack = Array.isArray(result?.tracks) ? result.tracks[0] : null;
        if (firstTrack) {
          firstTrack.requestedByLabel = requestedBy || null;
          resolvedTracks.push(firstTrack);
        }
      } catch (error) {
        console.error(`Nie udało się dodać pozycji ${entry.videoId} z playlisty fallback:`, error.message);
      }
    }

    if (!resolvedTracks.length) {
      throw new Error('Nie udało się załadować żadnej pozycji z playlisty YouTube przez fallback ytpl.');
    }

    return {
      result: {
        loadType: 'playlist-fallback',
        playlistInfo: { name: playlistTitle || 'Playlista YouTube' }
      },
      tracks: resolvedTracks
    };
  }

  async function searchTracks(query, requestedBy) {
    const normalizedQuery = normalizeYoutubeQuery(query);
    const isUrl = /^https?:\/\//i.test(normalizedQuery);
    const searchOptions = isUrl ? { query: normalizedQuery } : { query: normalizedQuery, source: 'youtube' };

    try {
      const result = await moon.search(searchOptions);
      const tracks = Array.isArray(result?.tracks) ? result.tracks : [];
      if (tracks.length) {
        return { result, tracks };
      }

      if (extractYoutubePlaylistId(normalizedQuery)) {
        return searchPlaylistTracksFallback(normalizedQuery, requestedBy);
      }

      const loadType = result?.loadType || 'unknown';
      throw new Error(`Nic nie znaleziono w YouTube przez Lavalink. LoadType: ${loadType}`);
    } catch (error) {
      if (extractYoutubePlaylistId(normalizedQuery)) {
        return searchPlaylistTracksFallback(normalizedQuery, requestedBy);
      }
      throw error;
    }
  }

  async function playTrack({ guildId, voiceChannel, textChannel, query, requestedBy }) {
    ensureVoicePermissions(voiceChannel);

    if (getRadioSession(guildId)) {
      await stopRadioSession(guildId, { message: 'Zatrzymano radio, aby odtworzyć utwór.' });
    }

    const { result, tracks } = await searchTracks(query, requestedBy);
    const player = await createOrMovePlayer({
      guildId,
      voiceChannelId: voiceChannel.id,
      textChannelId: textChannel?.id || null
    });

    const isPlaylistResult = ['playlist', 'PLAYLIST_LOADED', 'playlist-fallback'].includes(result?.loadType);
    const queueTracks = isPlaylistResult ? tracks : [tracks[0]];
    for (const track of queueTracks) {
      track.requestedByLabel = requestedBy || null;
    }

    player.data = {
      ...(player.data || {}),
      lastRequestedBy: requestedBy || null,
      lastQuery: normalizeYoutubeQuery(query),
      playlistName: result?.playlistInfo?.name || null
    };

    player.queue.add(queueTracks);

    if (config.defaultVolume && Number.isFinite(config.defaultVolume)) {
      player.setVolume(config.defaultVolume);
    }

    if (!player.playing && !player.paused) {
      await player.play();
    }

    return {
      title: getTrackTitle(queueTracks[0]),
      addedCount: queueTracks.length,
      isPlaylist: queueTracks.length > 1,
      playlistName: result?.playlistInfo?.name || null
    };
  }

  async function playRadio({ guildId, voiceChannel, url, title, requestedBy }) {
    ensureVoicePermissions(voiceChannel);
    await destroyMoonPlayer(guildId);

    if (getRadioSession(guildId)) {
      await stopRadioSession(guildId, { message: 'Poprzednie radio zostało zatrzymane.' });
    }

    const connection = joinVoiceChannel({
      channelId: voiceChannel.id,
      guildId: voiceChannel.guild.id,
      adapterCreator: voiceChannel.guild.voiceAdapterCreator,
      selfDeaf: true,
      selfMute: false
    });

    await entersState(connection, VoiceConnectionStatus.Ready, 20000);

    const ffmpeg = spawn('ffmpeg', [
      '-nostdin', '-hide_banner', '-loglevel', 'error',
      '-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5',
      '-i', url, '-vn', '-f', 's16le', '-ar', '48000', '-ac', '2', 'pipe:1'
    ], { stdio: ['ignore', 'pipe', 'pipe'] });

    let stderrOutput = '';
    ffmpeg.stderr.setEncoding('utf8');
    ffmpeg.stderr.on('data', (chunk) => {
      stderrOutput += chunk;
      if (stderrOutput.length > 4000) {
        stderrOutput = stderrOutput.slice(-4000);
      }
    });

    const resource = createAudioResource(ffmpeg.stdout, {
      inputType: StreamType.Raw,
      inlineVolume: true
    });

    const defaultVolume = Number(config.defaultVolume) || 80;
    resource.volume?.setVolume(defaultVolume / 100);

    const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });
    connection.subscribe(player);

    const session = {
      guildId,
      title,
      url,
      requestedBy,
      voiceChannelId: voiceChannel.id,
      connection,
      player,
      ffmpeg,
      resource,
      volume: defaultVolume,
      paused: false,
      startedAt: Date.now(),
      pausedAt: null,
      pausedPositionMs: 0,
      disposed: false
    };

    radioSessionsByGuild.set(guildId, session);

    player.on(AudioPlayerStatus.Playing, () => {
      if (session.pausedAt) {
        session.startedAt += Date.now() - session.pausedAt;
        session.pausedAt = null;
      }
      setStatus(guildId, { type: 'radio', message: `Radio uruchomione: ${title}` });
      void announceNowPlaying(guildId, { kind: 'radio', title, url, requestedBy });
    });

    player.on(AudioPlayerStatus.Paused, () => {
      session.paused = true;
      session.pausedAt = Date.now();
      session.pausedPositionMs = Math.max(0, Date.now() - session.startedAt);
    });

    player.on(AudioPlayerStatus.Idle, () => {
      disposeRadioSession(guildId, session, { message: 'Strumień radia zakończył się albo został przerwany.' });
    });

    player.on('error', (error) => {
      console.error('Radio player error:', error);
      disposeRadioSession(guildId, session, { message: `Błąd odtwarzania radia: ${error.message}` });
    });

    ffmpeg.on('error', (error) => {
      console.error('FFmpeg error:', error);
      disposeRadioSession(guildId, session, { message: `Nie udało się uruchomić FFmpeg: ${error.message}` });
    });

    ffmpeg.on('close', (code) => {
      if (session.disposed) return;
      const trimmedStderr = stderrOutput.trim();
      const message = code === 0 ? 'Strumień radia został zakończony.' : `FFmpeg zakończył pracę z kodem ${code}.${trimmedStderr ? ` ${trimmedStderr}` : ''}`;
      disposeRadioSession(guildId, session, { message });
    });

    player.play(resource);
    return { title };
  }

  async function stop(guildId) {
    if (getRadioSession(guildId)) {
      await stopRadioSession(guildId);
      return;
    }
    const player = getMoonPlayer(guildId);
    if (!player) throw new Error('Na tym serwerze nic teraz nie gra.');
    await player.destroy('manual-stop');
    setStatus(guildId, { type: 'music', message: 'Odtwarzanie zatrzymane.' });
  }

  async function pause(guildId) {
    const radioSession = getRadioSession(guildId);
    if (radioSession) {
      const paused = radioSession.player.pause();
      if (!paused) throw new Error('Nie udało się wstrzymać radia.');
      radioSession.paused = true;
      radioSession.pausedAt = Date.now();
      radioSession.pausedPositionMs = Math.max(0, Date.now() - radioSession.startedAt);
      setStatus(guildId, { type: 'radio', message: `Radio wstrzymane: ${radioSession.title}` });
      return;
    }
    const player = getMoonPlayer(guildId);
    if (!player) throw new Error('Na tym serwerze nic teraz nie gra.');
    await player.pause();
    setStatus(guildId, { type: 'music', message: 'Odtwarzanie wstrzymane.' });
  }

  async function resume(guildId) {
    const radioSession = getRadioSession(guildId);
    if (radioSession) {
      const resumed = radioSession.player.unpause();
      if (!resumed) throw new Error('Nie udało się wznowić radia.');
      radioSession.paused = false;
      if (radioSession.pausedAt) {
        radioSession.startedAt += Date.now() - radioSession.pausedAt;
        radioSession.pausedAt = null;
      }
      setStatus(guildId, { type: 'radio', message: `Wznowiono radio: ${radioSession.title}` });
      return;
    }
    const player = getMoonPlayer(guildId);
    if (!player) throw new Error('Na tym serwerze nic teraz nie gra.');
    await player.resume();
    setStatus(guildId, { type: 'music', message: 'Wznowiono odtwarzanie.' });
  }

  async function skip(guildId) {
    if (getRadioSession(guildId)) {
      throw new Error('Pomijanie nie działa dla radia internetowego. Zatrzymaj radio i włącz inną stację.');
    }
    const player = getMoonPlayer(guildId);
    if (!player) throw new Error('Na tym serwerze nic teraz nie gra.');
    const upcoming = extractQueueTracks(player);
    const next = upcoming[0] || null;
    await player.skip();
    setStatus(guildId, { type: 'music', message: 'Pomieto aktualny utwor.' });
    return { title: next ? getTrackTitle(next) : 'Nastepny utwor' };
  }

  async function setVolume(guildId, volume) {
    const radioSession = getRadioSession(guildId);
    if (radioSession) {
      if (!radioSession.resource.volume) throw new Error('Nie udało się zmienić głośności radia.');
      radioSession.resource.volume.setVolume(volume / 100);
      radioSession.volume = volume;
      setStatus(guildId, { type: 'radio', message: `Ustawiono głośność radia na ${volume}%.` });
      return;
    }
    const player = getMoonPlayer(guildId);
    if (!player) throw new Error('Na tym serwerze nic teraz nie gra.');
    await player.setVolume(volume);
    setStatus(guildId, { type: 'music', message: 'Ustawiono glosnosc odtwarzania.' });
  }

  function listGuilds() {
    return [...client.guilds.cache.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl')).map((guild) => ({
      id: guild.id,
      name: guild.name,
      iconUrl: guild.iconURL({ size: 128 })
    }));
  }

  function listVoiceChannels(guildId) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) throw new Error('Bot nie jest na tym serwerze.');
    return [...guild.channels.cache.values()]
      .filter((channel) => channel.type === ChannelType.GuildVoice || channel.type === ChannelType.GuildStageVoice)
      .sort((a, b) => a.rawPosition - b.rawPosition)
      .map((channel) => ({ id: channel.id, name: channel.name, type: channel.type }));
  }


  function listTextChannels(guildId) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) {
      throw new Error('Bot nie jest na tym serwerze.');
    }

    return [...guild.channels.cache.values()]
      .filter((channel) => channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildAnnouncement)
      .sort((a, b) => a.rawPosition - b.rawPosition)
      .map((channel) => ({
        id: channel.id,
        name: channel.name,
        type: channel.type
      }));
  }

  function resolvePanelVoiceChannel(guildId, fallbackChannelId) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) throw new Error('Bot nie jest na tym serwerze.');
    const channelId = fallbackChannelId;
    if (!channelId) throw new Error('Najpierw wybierz kanał głosowy dla panelu WWW.');
    const channel = guild.channels.cache.get(channelId);
    if (!channel) throw new Error('Zapisany kanał głosowy nie istnieje.');
    if (channel.type !== ChannelType.GuildVoice && channel.type !== ChannelType.GuildStageVoice) {
      throw new Error('Wybrany kanał nie jest kanałem głosowym.');
    }
    ensureVoicePermissions(channel);
    return channel;
  }

  async function playFromPanel(guildId, { query, requestedBy = 'Panel WWW' }) {
    const settings = await settingsRepository.getGuildSettings(guildId);
    const channel = resolvePanelVoiceChannel(guildId, settings.panelChannelId);
    return playTrack({ guildId, voiceChannel: channel, textChannel: null, query, requestedBy });
  }

  async function playRadioFromPanel(guildId, { url, title, requestedBy = 'Panel WWW' }) {
    const settings = await settingsRepository.getGuildSettings(guildId);
    const channel = resolvePanelVoiceChannel(guildId, settings.panelChannelId);
    return playRadio({ guildId, voiceChannel: channel, url, title, requestedBy });
  }

  async function performPanelAction(guildId, action, value) {
    switch (action) {
      case 'pause': return pause(guildId);
      case 'resume': return resume(guildId);
      case 'skip': return skip(guildId);
      case 'stop': return stop(guildId);
      case 'volume': {
        const parsedValue = Number(value);
        if (!Number.isFinite(parsedValue) || parsedValue < 1 || parsedValue > 150) {
          throw new Error('Głośność musi być liczbą z zakresu 1-150.');
        }
        return setVolume(guildId, parsedValue);
      }
      default:
        throw new Error('Nieznana akcja panelu.');
    }
  }

  function getGuildState(guildId) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) throw new Error('Bot nie jest na tym serwerze.');

    const radioSession = getRadioSession(guildId);
    const player = getMoonPlayer(guildId);
    const status = statusByGuild.get(guildId) ?? null;

    if (radioSession) {
      const currentTimeMs = radioSession.paused ? radioSession.pausedPositionMs : Math.max(0, Date.now() - radioSession.startedAt);
      return {
        guild: { id: guild.id, name: guild.name, iconUrl: guild.iconURL({ size: 128 }) },
        connected: true,
        voiceChannelId: radioSession.voiceChannelId,
        queue: {
          volume: radioSession.volume,
          paused: radioSession.paused,
          playing: !radioSession.paused,
          repeatMode: 'off',
          currentTime: 'LIVE',
          currentTimeMs,
          totalDuration: 'LIVE',
          totalDurationMs: 0,
          current: {
            name: radioSession.title,
            url: radioSession.url,
            duration: 'LIVE',
            durationMs: 0,
            thumbnail: null,
            source: 'http',
            isLive: true,
            requestedBy: radioSession.requestedBy || null
          },
          upcoming: [],
          size: 1,
          tickStartedAt: Date.now(),
          positionCapturedAt: Date.now(),
          isLive: true
        },
        status
      };
    }

    return {
      guild: { id: guild.id, name: guild.name, iconUrl: guild.iconURL({ size: 128 }) },
      connected: Boolean(player?.connected),
      voiceChannelId: player?.voiceChannelId ?? null,
      queue: player ? serializeMoonPlayer(player) : null,
      status
    };
  }

  function formatQueue(guildId) {
    const radioSession = getRadioSession(guildId);
    if (radioSession) {
      return `📻 Teraz gra radio: **${radioSession.title}**\n🔊 Głośność: **${radioSession.volume}%**`;
    }

    const player = getMoonPlayer(guildId);
    if (!player || !player.current) return 'Nic teraz nie gra.';
    const lines = [];
    const current = player.current;
    const upcoming = extractQueueTracks(player);
    lines.push(`🎶 Teraz gra: **${getTrackTitle(current)}**`);
    lines.push(`⏱️ ${getPlaybackPosition(player)} / ${getTrackDuration(current)}`);
    lines.push(`🔊 Głośność: **${player.volume || config.defaultVolume}%**`);
    if (upcoming.length) {
      lines.push('', '**Następne utwory:**');
      upcoming.slice(0, 10).forEach((track, index) => {
        lines.push(`${index + 1}. ${getTrackTitle(track)} (${getTrackDuration(track)})`);
      });
    }
    return lines.join('\n');
  }

  function serializeMoonPlayer(player) {
    const upcoming = extractQueueTracks(player).slice(0, 15).map(serializeTrack);
    const currentTimeMs = getPlaybackPositionMs(player);
    const current = player.current ? serializeTrack(player.current) : null;
    return {
      volume: player.volume || config.defaultVolume,
      paused: Boolean(player.paused),
      playing: Boolean(player.playing),
      repeatMode: player.loop || 'off',
      currentTime: formatDurationMs(currentTimeMs),
      currentTimeMs,
      totalDuration: current ? current.duration : '0:00',
      totalDurationMs: current?.durationMs || 0,
      current,
      upcoming,
      size: upcoming.length + (current ? 1 : 0),
      tickStartedAt: Date.now(),
      positionCapturedAt: Date.now(),
      isLive: Boolean(current?.isLive)
    };
  }

  async function announceNowPlaying(guildId, payload) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) return;
    const channel = await resolveAnnouncementChannel(guildId);
    if (!channel) return;

    const embed = new EmbedBuilder()
      .setColor(payload.kind === 'radio' ? 0x22c7b7 : 0x6e8dff)
      .setTimestamp(new Date())
      .setFooter({ text: guild.name });

    if (payload.kind === 'radio') {
      embed
        .setTitle(`📻 Teraz gra radio: ${payload.title}`)
        .setDescription(payload.url ? `[Otwórz stream](${payload.url})` : 'Transmisja internetowa aktywna.')
        .addFields(
          { name: 'Typ', value: 'Radio internetowe', inline: true },
          { name: 'Czas', value: 'LIVE', inline: true },
          { name: 'Włączył', value: payload.requestedBy || 'Nieznany użytkownik', inline: true }
        );
    } else {
      const track = serializeTrack(payload.track);
      embed
        .setTitle(`🎶 ${track.name}`)
        .setDescription(track.url ? `[Otwórz źródło](${track.url})` : 'Źródło utworu jest niedostępne.')
        .addFields(
          { name: 'Źródło', value: track.source || 'unknown', inline: true },
          { name: 'Czas', value: track.isLive ? 'LIVE' : track.duration || 'nieznany', inline: true },
          { name: 'Dodał', value: payload.requestedBy || track.requestedBy || 'Nieznany użytkownik', inline: true }
        );
      if (payload.queueSize) {
        embed.addFields({ name: 'W kolejce', value: String(payload.queueSize), inline: true });
      }
      if (track.thumbnail) {
        embed.setThumbnail(track.thumbnail);
      }
    }

    try {
      await channel.send({ embeds: [embed] });
    } catch (error) {
      console.error('Nie udało się wysłać wiadomości now playing:', error.message);
    }
  }

  async function resolveAnnouncementChannel(guildId) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) return null;
    const settings = await settingsRepository.getGuildSettings(guildId).catch(() => ({ panelTextChannelId: null }));
    const preferred = settings?.panelTextChannelId ? guild.channels.cache.get(settings.panelTextChannelId) : null;
    const candidates = [preferred, guild.systemChannel, ...guild.channels.cache.values()];
    const seen = new Set();

    for (const channel of candidates) {
      if (!channel || seen.has(channel.id)) continue;
      seen.add(channel.id);
      if (!channel.isTextBased?.()) continue;
      if (channel.type === ChannelType.DM || channel.type === ChannelType.GroupDM) continue;
      const permissions = channel.permissionsFor(guild.members.me);
      if (permissions?.has(PermissionFlagsBits.ViewChannel) && permissions?.has(PermissionFlagsBits.SendMessages)) {
        return channel;
      }
    }
    return null;
  }

  function ensureVoicePermissions(channel) {
    const me = channel.guild.members.me;
    if (!me) throw new Error('Bot nie widzi własnych uprawnień na tym serwerze.');
    const permissions = channel.permissionsFor(me);
    if (!permissions?.has(PermissionFlagsBits.Connect)) {
      throw new Error(`Bot nie ma uprawnienia Connect na kanale ${channel.name}.`);
    }
    if (!permissions?.has(PermissionFlagsBits.Speak)) {
      throw new Error(`Bot nie ma uprawnienia Speak na kanale ${channel.name}.`);
    }
  }

  return {
    client,
    moon,
    listGuilds,
    listVoiceChannels,
    listTextChannels,
    getGuildState,
    formatQueue,
    playTrack,
    playRadio,
    playFromPanel,
    playRadioFromPanel,
    stop,
    pause,
    resume,
    skip,
    setVolume,
    performPanelAction,
    getNode,
    onStateChange(listener) {
      stateEvents.on('stateChange', listener);
      return () => stateEvents.off('stateChange', listener);
    }
  };
}

module.exports = {
  createMusicService
};
