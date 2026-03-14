const $ = (id) => document.getElementById(id);

const guildSelect = $('guildSelect');
const guildCards = $('guildCards');
const channelSelect = $('channelSelect');
const textChannelSelect = $('textChannelSelect');
const saveChannelButton = $('saveChannelButton');
const saveChannelHint = $('saveChannelHint');
const guildMeta = $('guildMeta');
const roleBadge = $('roleBadge');

const playQuery = $('playQuery');
const playButton = $('playButton');
const radioTitle = $('radioTitle');
const radioUrl = $('radioUrl');
const radioButton = $('radioButton');
const refreshButton = $('refreshButton');

const nowPlaying = $('nowPlaying');
const queueList = $('queueList');
const statusBadge = $('statusBadge');
const volumeInput = $('volumeInput');
const volumeValue = $('volumeValue');
const volumeButton = $('volumeButton');

const playlistSelect = $('playlistSelect');
const playlistSummary = $('playlistSummary');
const playlistName = $('playlistName');
const playlistDescription = $('playlistDescription');
const createPlaylistButton = $('createPlaylistButton');
const deletePlaylistButton = $('deletePlaylistButton');
const playlistCountBadge = $('playlistCountBadge');
const stationItemName = $('stationItemName');
const stationItemUrl = $('stationItemUrl');
const addItemButton = $('addItemButton');
const playlistItems = $('playlistItems');

const musicPlaylistSelect = $('musicPlaylistSelect');
const musicPlaylistSummary = $('musicPlaylistSummary');
const musicPlaylistName = $('musicPlaylistName');
const musicPlaylistDescription = $('musicPlaylistDescription');
const createMusicPlaylistButton = $('createMusicPlaylistButton');
const deleteMusicPlaylistButton = $('deleteMusicPlaylistButton');
const musicPlaylistCountBadge = $('musicPlaylistCountBadge');
const musicItemName = $('musicItemName');
const musicItemQuery = $('musicItemQuery');
const addMusicItemButton = $('addMusicItemButton');
const musicPlaylistItems = $('musicPlaylistItems');

const toast = $('toast');

const initialState = window.__INITIAL_STATE__ || {};
let guilds = Array.isArray(initialState.guilds) ? initialState.guilds : [];
let radioPlaylists = Array.isArray(initialState.radioPlaylists) ? initialState.radioPlaylists : [];
let musicPlaylists = Array.isArray(initialState.musicPlaylists) ? initialState.musicPlaylists : [];
let selectedGuildId = readStoredSelection('selectedGuildId', guilds.map((g) => g.id), guilds[0]?.id || '');
let selectedPlaylistId = readStoredSelection('selectedPlaylistId', radioPlaylists.map((p) => p.id), radioPlaylists[0]?.id || '');
let selectedMusicPlaylistId = readStoredSelection('selectedMusicPlaylistId', musicPlaylists.map((p) => p.id), musicPlaylists[0]?.id || '');
let refreshIntervalId = null;
let progressIntervalId = null;
let reconnectTimeoutId = null;
let liveVolumeTimeoutId = null;
let socket = null;
let lastGuildState = null;
let playbackTickerState = null;

function init() {
  renderGuilds();
  renderRadioPlaylists();
  renderMusicPlaylists();
  bindEvents();
  connectRealtime();

  if (selectedGuildId) {
    void onGuildChange();
  } else {
    renderGuildMeta(null, null);
    renderState(null);
  }

  refreshIntervalId = window.setInterval(() => {
    if (selectedGuildId) {
      void loadState(selectedGuildId, false);
    }
  }, 10000);
}

function bindEvents() {
  guildSelect.addEventListener('change', async (event) => {
    selectedGuildId = event.target.value;
    persistSelection('selectedGuildId', selectedGuildId);
    await onGuildChange();
  });

  saveChannelButton.addEventListener('click', async () => {
    if (!selectedGuildId) return showToast('Najpierw wybierz serwer.');
    await api(`/api/guilds/${selectedGuildId}/settings`, {
      method: 'POST',
      body: JSON.stringify({
        panelChannelId: channelSelect.value || '',
        panelTextChannelId: textChannelSelect.value || ''
      })
    });
    saveChannelHint.textContent = 'Ustawienia kanalow zostaly zapisane.';
    showToast('Zapisano ustawienia kanalow.');
    await refreshGuilds();
    await loadState(selectedGuildId, false);
  });

  playButton.addEventListener('click', () => playYoutubeQuery());
  playQuery.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void playYoutubeQuery();
    }
  });

  radioButton.addEventListener('click', () => playManualRadio());
  radioUrl.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void playManualRadio();
    }
  });
  refreshButton.addEventListener('click', () => selectedGuildId ? loadState(selectedGuildId, true) : showToast('Najpierw wybierz serwer.'));

  document.querySelectorAll('[data-action]').forEach((button) => {
    button.addEventListener('click', async () => {
      if (!selectedGuildId) return showToast('Najpierw wybierz serwer.');
      await api(`/api/guilds/${selectedGuildId}/action`, {
        method: 'POST',
        body: JSON.stringify({ action: button.dataset.action })
      });
      showToast(`Wyslano akcje: ${button.dataset.action}`);
      await loadState(selectedGuildId, false);
    });
  });

  volumeInput.addEventListener('input', () => {
    volumeValue.textContent = `${volumeInput.value}%`;
    window.clearTimeout(liveVolumeTimeoutId);
    liveVolumeTimeoutId = window.setTimeout(() => {
      void syncVolume(true);
    }, 140);
  });
  volumeButton.addEventListener('click', () => syncVolume(false));

  playlistSelect.addEventListener('change', () => {
    selectedPlaylistId = playlistSelect.value || '';
    persistSelection('selectedPlaylistId', selectedPlaylistId);
    renderRadioPlaylists();
  });

  createPlaylistButton.addEventListener('click', async () => {
    const name = playlistName.value.trim();
    if (!name) return showToast('Podaj nazwe playlisty radiowej.');
    const response = await api('/api/radio-playlists', {
      method: 'POST',
      body: JSON.stringify({ name, description: playlistDescription.value.trim() })
    });
    playlistName.value = '';
    playlistDescription.value = '';
    selectedPlaylistId = response.playlist?.id || selectedPlaylistId;
    persistSelection('selectedPlaylistId', selectedPlaylistId);
    await refreshRadioPlaylists();
    showToast('Dodano playliste radiowa.');
  });

  deletePlaylistButton.addEventListener('click', async () => {
    const playlist = getSelectedRadioPlaylist();
    if (!playlist) return showToast('Nie ma playlisty do usuniecia.');
    if (!window.confirm(`Usunac playliste "${playlist.name}"?`)) return;
    await api(`/api/radio-playlists/${playlist.id}`, { method: 'DELETE' });
    selectedPlaylistId = '';
    persistSelection('selectedPlaylistId', selectedPlaylistId);
    await refreshRadioPlaylists();
    showToast('Usunieto playliste radiowa.');
  });

  addItemButton.addEventListener('click', async () => {
    const playlist = getSelectedRadioPlaylist();
    if (!playlist) return showToast('Najpierw wybierz playliste radiowa.');
    const name = stationItemName.value.trim();
    const url = stationItemUrl.value.trim();
    if (!name || !url) return showToast('Uzupelnij nazwe stacji i URL.');
    await api(`/api/radio-playlists/${playlist.id}/items`, {
      method: 'POST',
      body: JSON.stringify({ name, url })
    });
    stationItemName.value = '';
    stationItemUrl.value = '';
    await refreshRadioPlaylists();
    showToast('Dodano stacje do playlisty.');
  });

  musicPlaylistSelect.addEventListener('change', () => {
    selectedMusicPlaylistId = musicPlaylistSelect.value || '';
    persistSelection('selectedMusicPlaylistId', selectedMusicPlaylistId);
    renderMusicPlaylists();
  });

  createMusicPlaylistButton.addEventListener('click', async () => {
    const name = musicPlaylistName.value.trim();
    if (!name) return showToast('Podaj nazwe playlisty muzycznej.');
    const response = await api('/api/music-playlists', {
      method: 'POST',
      body: JSON.stringify({ name, description: musicPlaylistDescription.value.trim() })
    });
    musicPlaylistName.value = '';
    musicPlaylistDescription.value = '';
    selectedMusicPlaylistId = response.playlist?.id || selectedMusicPlaylistId;
    persistSelection('selectedMusicPlaylistId', selectedMusicPlaylistId);
    await refreshMusicPlaylists();
    showToast('Dodano playliste muzyczna.');
  });

  deleteMusicPlaylistButton.addEventListener('click', async () => {
    const playlist = getSelectedMusicPlaylist();
    if (!playlist) return showToast('Nie ma playlisty do usuniecia.');
    if (!window.confirm(`Usunac playliste "${playlist.name}"?`)) return;
    await api(`/api/music-playlists/${playlist.id}`, { method: 'DELETE' });
    selectedMusicPlaylistId = '';
    persistSelection('selectedMusicPlaylistId', selectedMusicPlaylistId);
    await refreshMusicPlaylists();
    showToast('Usunieto playliste muzyczna.');
  });

  addMusicItemButton.addEventListener('click', async () => {
    const playlist = getSelectedMusicPlaylist();
    if (!playlist) return showToast('Najpierw wybierz playliste muzyczna.');
    const name = musicItemName.value.trim();
    const query = musicItemQuery.value.trim();
    if (!name || !query) return showToast('Uzupelnij nazwe i link lub fraze.');
    await api(`/api/music-playlists/${playlist.id}/items`, {
      method: 'POST',
      body: JSON.stringify({ name, query })
    });
    musicItemName.value = '';
    musicItemQuery.value = '';
    await refreshMusicPlaylists();
    showToast('Dodano pozycje do playlisty muzycznej.');
  });
}

async function onGuildChange() {
  renderGuilds();
  subscribeRealtime(selectedGuildId);
  try {
    await loadChannels(selectedGuildId);
  } catch (error) {
    renderState(null);
    showToast(error.message || 'Nie udalo sie wczytac danych serwera.');
  }
}

function renderGuilds() {
  if (!guilds.length) {
    guildSelect.innerHTML = '<option value="">Brak wspolnych serwerow</option>';
    guildSelect.disabled = true;
    if (guildCards) {
      guildCards.innerHTML = '<div class="summary-card empty">Zalogowane konto nie ma wspolnych serwerow z botem.</div>';
    }
    channelSelect.innerHTML = '<option value="">Najpierw wybierz serwer</option>';
    textChannelSelect.innerHTML = '<option value="">Najpierw wybierz serwer</option>';
    setGuildDependentControlsDisabled(true);
    return;
  }

  guildSelect.disabled = false;
  guildSelect.innerHTML = guilds.map((guild) => `<option value="${escapeAttribute(guild.id)}">${escapeHtml(guild.name)}</option>`).join('');
  if (!guilds.some((guild) => guild.id === selectedGuildId)) {
    selectedGuildId = guilds[0]?.id || '';
    persistSelection('selectedGuildId', selectedGuildId);
  }
  guildSelect.value = selectedGuildId;

  if (guildCards) {
    guildCards.innerHTML = guilds.map((guild) => {
      const active = guild.id === selectedGuildId ? ' active' : '';
      const role = guild.access?.roleLabel || (guild.access?.isManager ? 'Manager' : 'Viewer');
      const icon = guild.iconUrl
        ? `<img src="${escapeAttribute(guild.iconUrl)}" alt="${escapeAttribute(guild.name)}" class="guild-avatar" />`
        : `<div class="guild-avatar placeholder">${escapeHtml(guild.name.slice(0, 1).toUpperCase())}</div>`;
      return `
        <button type="button" class="guild-card${active}" data-guild-id="${escapeAttribute(guild.id)}">
          ${icon}
          <span>
            <strong>${escapeHtml(guild.name)}</strong>
            <small>${escapeHtml(role)}</small>
          </span>
        </button>
      `;
    }).join('');

    guildCards.querySelectorAll('[data-guild-id]').forEach((button) => {
      button.addEventListener('click', async () => {
        selectedGuildId = button.dataset.guildId || '';
        persistSelection('selectedGuildId', selectedGuildId);
        guildSelect.value = selectedGuildId;
        await onGuildChange();
      });
    });
  }

  setGuildDependentControlsDisabled(!selectedGuildId);
}

async function refreshGuilds() {
  guilds = await api('/api/guilds');
  renderGuilds();
}

async function loadChannels(guildId) {
  if (!guildId) {
    channelSelect.innerHTML = '<option value="">Najpierw wybierz serwer</option>';
    textChannelSelect.innerHTML = '<option value="">Najpierw wybierz serwer</option>';
    renderGuildMeta(null, null);
    return;
  }

  const [channelPayload, state] = await Promise.all([
    api(`/api/guilds/${guildId}/channels`),
    api(`/api/guilds/${guildId}/state`)
  ]);

  const channels = channelPayload.voiceChannels || [];
  const textChannels = channelPayload.textChannels || [];
  channelSelect.innerHTML = ['<option value="">- wybierz kanal glosowy -</option>']
    .concat(channels.map((channel) => `<option value="${escapeAttribute(channel.id)}">${escapeHtml(channel.name)}</option>`))
    .join('');

  textChannelSelect.innerHTML = ['<option value="">- auto wybor / systemowy -</option>']
    .concat(textChannels.map((channel) => `<option value="${escapeAttribute(channel.id)}"># ${escapeHtml(channel.name)}</option>`))
    .join('');

  channelSelect.value = state.settings?.panelChannelId || '';
  textChannelSelect.value = state.settings?.panelTextChannelId || '';
  saveChannelHint.textContent = state.settings?.panelChannelId
    ? 'Kanal panelu jest juz ustawiony.'
    : 'Brak przypisanego kanalu dla panelu WWW.';
  renderState(state);
}

async function loadState(guildId, noisy) {
  try {
    if (!guildId) return renderState(null);
    const state = await api(`/api/guilds/${guildId}/state`);
    renderState(state);
    if (noisy && state.status?.message) showToast(state.status.message);
  } catch (error) {
    if (noisy) showToast(error.message || 'Nie udalo sie pobrac stanu odtwarzania.');
  }
}

function renderState(state) {
  lastGuildState = state;
  stopProgressTicker();

  if (!state) {
    playbackTickerState = null;
    statusBadge.textContent = 'Brak danych';
    roleBadge.textContent = 'Brak serwera';
    roleBadge.className = 'badge';
    nowPlaying.className = 'now-playing empty';
    nowPlaying.textContent = 'Nic teraz nie gra.';
    queueList.innerHTML = '<li class="muted">Brak kolejki.</li>';
    renderGuildMeta(null, null);
    return;
  }

  const guild = guilds.find((item) => item.id === state.guild?.id) || state.guild;
  renderGuildMeta(guild, state);
  renderRole(state.access || guild?.access || null);

  statusBadge.textContent = state.status?.message || (state.queue?.current ? 'Odtwarzanie aktywne' : 'Bot czeka');
  statusBadge.className = `status-badge ${state.queue?.current ? 'playing' : ''}`;

  if (!state.queue || !state.queue.current) {
    playbackTickerState = null;
    nowPlaying.className = 'now-playing empty';
    nowPlaying.textContent = 'Nic teraz nie gra.';
    queueList.innerHTML = '<li class="muted">Brak kolejki.</li>';
    return;
  }

  const queue = state.queue;
  syncPlaybackTickerState(queue);
  nowPlaying.className = 'now-playing';
  nowPlaying.innerHTML = renderNowPlaying(queue);
  queueList.innerHTML = queue.upcoming?.length
    ? queue.upcoming.map((song, index) => `
        <li>
          <strong>${index + 1}. ${escapeHtml(song.name)}</strong>
          <span class="muted">(${escapeHtml(song.duration)})</span>
        </li>
      `).join('')
    : '<li class="muted">Brak kolejnych pozycji.</li>';

  if (queue.volume) {
    volumeInput.value = queue.volume;
    volumeValue.textContent = `${queue.volume}%`;
  }

  startProgressTicker(queue);
}

function renderNowPlaying(queue) {
  const current = queue.current;
  const progress = computeProgress(queue);
  const totalDisplay = current.isLive ? 'LIVE' : formatMs(progress.totalMs || current.durationMs || 0);
  const currentDisplay = current.isLive ? 'LIVE' : formatMs(progress.currentMs);
  const percent = current.isLive || !progress.totalMs ? 100 : Math.min(100, Math.max(0, (progress.currentMs / progress.totalMs) * 100));
  const sourceLabel = current.source ? escapeHtml(current.source) : 'nieznane';
  const requestedBy = current.requestedBy
    ? `<div class="detail-row"><span>Dodal</span><strong>${escapeHtml(current.requestedBy)}</strong></div>`
    : '';
  const livePill = current.isLive ? '<div class="live-pill">LIVE</div>' : '';
  const progressMarkup = current.isLive
    ? `
      <div class="progress-meta"><span class="progress-label">Postep</span><strong class="progress-value" data-progress-line="true">LIVE / LIVE</strong></div>
      <div class="progress-bar is-live"><span data-progress-bar="true" style="width:100%"></span></div>
    `
    : `
      <div class="progress-meta"><span class="progress-label">Postep</span><strong class="progress-value" data-progress-line="true">${escapeHtml(currentDisplay)} / ${escapeHtml(totalDisplay)}</strong></div>
      <div class="progress-bar"><span data-progress-bar="true" style="width:${percent}%"></span></div>
    `;

  return `
    <article class="now-playing-card ${current.isLive ? 'is-live' : ''}">
      <div class="cover-slot">
        ${current.thumbnail ? `<img src="${escapeAttribute(current.thumbnail)}" alt="okladka" class="song-cover" />` : '<div class="cover-placeholder">YT</div>'}
      </div>
      <div class="now-playing-body">
        <div class="now-playing-header">
          <div class="now-playing-title-group">
            <div class="badge-row">
              <span class="source-badge">${sourceLabel}</span>
              ${livePill}
            </div>
            <h3>${escapeHtml(current.name)}</h3>
          </div>
        </div>

        <div class="track-details-grid ${requestedBy ? 'has-requested-by' : 'single-detail'}">
          <div class="detail-row"><span>Czas utworu</span><strong>${escapeHtml(current.duration || 'nieznany')}</strong></div>
          ${requestedBy}
        </div>

        <div class="progress-stack">${progressMarkup}</div>
        ${current.url ? `<p class="top-gap-sm source-link"><a href="${escapeAttribute(current.url)}" target="_blank" rel="noreferrer">Otworz zrodlo</a></p>` : ''}
      </div>
    </article>
  `;
}

function renderGuildMeta(guild, state) {
  if (!guild) {
    guildMeta.innerHTML = '<p>Wybierz serwer, aby zobaczyc szczegoly.</p>';
    return;
  }

  const configuredChannel = findOptionLabel(channelSelect, state?.settings?.panelChannelId || guild.settings?.panelChannelId);
  const configuredTextChannel = findOptionLabel(textChannelSelect, state?.settings?.panelTextChannelId || guild.settings?.panelTextChannelId);
  const activeVoiceChannel = findOptionLabel(channelSelect, state?.voiceChannelId);
  const statusText = state?.status?.message || 'Brak ostatniego komunikatu.';
  const accessLabel = state?.access?.roleLabel || guild.access?.roleLabel || 'Viewer';
  guildMeta.innerHTML = `
    <div class="meta-item"><span>Serwer</span><strong>${escapeHtml(guild.name)}</strong></div>
    <div class="meta-item"><span>Kanal panelu</span><strong>${escapeHtml(configuredChannel || 'nie ustawiono')}</strong></div>
    <div class="meta-item"><span>Kanal ogloszen</span><strong>${escapeHtml(configuredTextChannel || 'auto wybor')}</strong></div>
    <div class="meta-item"><span>Polaczony kanal</span><strong>${escapeHtml(activeVoiceChannel || 'brak polaczenia')}</strong></div>
    <div class="meta-item"><span>Twoje uprawnienia</span><strong>${escapeHtml(accessLabel)}</strong></div>
    <div class="meta-item"><span>Status</span><strong>${escapeHtml(statusText)}</strong></div>
  `;
}

function renderRole(access) {
  if (access?.isManager) {
    roleBadge.textContent = access.roleLabel || (access.isAdmin ? 'Administrator' : 'Manager');
    roleBadge.className = 'badge success';
    saveChannelButton.disabled = false;
    channelSelect.disabled = false;
    textChannelSelect.disabled = false;
  } else {
    roleBadge.textContent = 'Viewer';
    roleBadge.className = 'badge';
    saveChannelButton.disabled = true;
    channelSelect.disabled = true;
    textChannelSelect.disabled = true;
    saveChannelHint.textContent = 'Zmiana kanalu panelu wymaga uprawnienia Owner, Administrator, Manage Server albo Manage Channels.';
  }
}

function renderRadioPlaylists() {
  playlistCountBadge.textContent = radioPlaylists.length ? `${radioPlaylists.length} list` : '0 list';
  if (!radioPlaylists.length) {
    selectedPlaylistId = '';
    playlistSelect.innerHTML = '<option value="">Brak playlist</option>';
    playlistSelect.disabled = true;
    deletePlaylistButton.disabled = true;
    playlistSummary.classList.add('empty');
    playlistSummary.textContent = 'Najpierw dodaj playliste radiowa.';
    playlistItems.innerHTML = '<p class="muted">Nie masz jeszcze zadnych stacji.</p>';
    return;
  }

  if (!radioPlaylists.some((playlist) => playlist.id === selectedPlaylistId)) {
    selectedPlaylistId = radioPlaylists[0]?.id || '';
    persistSelection('selectedPlaylistId', selectedPlaylistId);
  }

  playlistSelect.disabled = false;
  deletePlaylistButton.disabled = false;
  playlistSelect.innerHTML = radioPlaylists.map((playlist) => `<option value="${escapeAttribute(playlist.id)}">${escapeHtml(playlist.name)}</option>`).join('');
  playlistSelect.value = selectedPlaylistId;

  const playlist = getSelectedRadioPlaylist();
  if (!playlist) return;

  playlistSummary.classList.remove('empty');
  playlistSummary.innerHTML = `<strong>${escapeHtml(playlist.name)}</strong><p class="muted">${escapeHtml(playlist.description || 'Brak opisu.')}</p><p class="muted small">${playlist.items.length} stacji</p>`;
  renderRadioPlaylistItems(playlist);
}

function renderRadioPlaylistItems(playlist) {
  if (!playlist.items.length) {
    playlistItems.innerHTML = '<p class="muted">Ta playlista jest pusta.</p>';
    return;
  }
  playlistItems.innerHTML = playlist.items.map((station) => `
    <article class="station-card">
      <div>
        <h3>${escapeHtml(station.name)}</h3>
        <p class="muted">${escapeHtml(station.url)}</p>
      </div>
      <div class="button-row wrap top-gap-sm">
        <button data-radio-action="play" data-id="${escapeAttribute(station.id)}" class="primary">Graj teraz</button>
        <button data-radio-action="fill" data-id="${escapeAttribute(station.id)}" class="ghost">Wstaw</button>
        <button data-radio-action="delete" data-id="${escapeAttribute(station.id)}" class="danger">Usun</button>
      </div>
    </article>`).join('');

  playlistItems.querySelectorAll('[data-radio-action]').forEach((button) => {
    button.addEventListener('click', async () => {
      const station = playlist.items.find((item) => item.id === button.dataset.id);
      if (!station) return;
      if (button.dataset.radioAction === 'play') {
        if (!selectedGuildId) return showToast('Najpierw wybierz serwer.');
        await api(`/api/guilds/${selectedGuildId}/radio`, { method: 'POST', body: JSON.stringify({ title: station.name, url: station.url }) });
        showToast(`Uruchomiono stacje: ${station.name}`);
        await loadState(selectedGuildId, false);
      }
      if (button.dataset.radioAction === 'fill') {
        radioTitle.value = station.name;
        radioUrl.value = station.url;
        showToast('Wstawiono stacje do formularza.');
      }
      if (button.dataset.radioAction === 'delete') {
        if (!window.confirm(`Usunac stacje "${station.name}"?`)) return;
        await api(`/api/radio-playlists/${playlist.id}/items/${station.id}`, { method: 'DELETE' });
        await refreshRadioPlaylists();
        showToast('Usunieto stacje.');
      }
    });
  });
}

function renderMusicPlaylists() {
  musicPlaylistCountBadge.textContent = musicPlaylists.length ? `${musicPlaylists.length} list` : '0 list';
  if (!musicPlaylists.length) {
    selectedMusicPlaylistId = '';
    musicPlaylistSelect.innerHTML = '<option value="">Brak playlist</option>';
    musicPlaylistSelect.disabled = true;
    deleteMusicPlaylistButton.disabled = true;
    musicPlaylistSummary.classList.add('empty');
    musicPlaylistSummary.textContent = 'Najpierw dodaj playliste muzyczna.';
    musicPlaylistItems.innerHTML = '<p class="muted">Nie masz jeszcze zapisanych utworow ani playlist.</p>';
    return;
  }

  if (!musicPlaylists.some((playlist) => playlist.id === selectedMusicPlaylistId)) {
    selectedMusicPlaylistId = musicPlaylists[0]?.id || '';
    persistSelection('selectedMusicPlaylistId', selectedMusicPlaylistId);
  }

  musicPlaylistSelect.disabled = false;
  deleteMusicPlaylistButton.disabled = false;
  musicPlaylistSelect.innerHTML = musicPlaylists.map((playlist) => `<option value="${escapeAttribute(playlist.id)}">${escapeHtml(playlist.name)}</option>`).join('');
  musicPlaylistSelect.value = selectedMusicPlaylistId;

  const playlist = getSelectedMusicPlaylist();
  if (!playlist) return;

  musicPlaylistSummary.classList.remove('empty');
  musicPlaylistSummary.innerHTML = `<strong>${escapeHtml(playlist.name)}</strong><p class="muted">${escapeHtml(playlist.description || 'Brak opisu.')}</p><p class="muted small">${playlist.items.length} pozycji</p>`;
  renderMusicPlaylistItems(playlist);
}

function renderMusicPlaylistItems(playlist) {
  if (!playlist.items.length) {
    musicPlaylistItems.innerHTML = '<p class="muted">Ta playlista jest pusta.</p>';
    return;
  }
  musicPlaylistItems.innerHTML = playlist.items.map((item) => `
    <article class="station-card">
      <div>
        <h3>${escapeHtml(item.name)}</h3>
        <p class="muted">${escapeHtml(item.query)}</p>
      </div>
      <div class="button-row wrap top-gap-sm">
        <button data-music-action="play" data-id="${escapeAttribute(item.id)}" class="primary">Graj teraz</button>
        <button data-music-action="fill" data-id="${escapeAttribute(item.id)}" class="ghost">Wstaw</button>
        <button data-music-action="delete" data-id="${escapeAttribute(item.id)}" class="danger">Usun</button>
      </div>
    </article>`).join('');

  musicPlaylistItems.querySelectorAll('[data-music-action]').forEach((button) => {
    button.addEventListener('click', async () => {
      const item = playlist.items.find((entry) => entry.id === button.dataset.id);
      if (!item) return;
      if (button.dataset.musicAction === 'play') {
        if (!selectedGuildId) return showToast('Najpierw wybierz serwer.');
        const response = await api(`/api/guilds/${selectedGuildId}/play`, { method: 'POST', body: JSON.stringify({ query: item.query }) });
        const result = response.result || {};
        showToast(result.isPlaylist ? `Dodano playliste: ${item.name}` : `Dodano: ${item.name}`);
        await loadState(selectedGuildId, false);
      }
      if (button.dataset.musicAction === 'fill') {
        playQuery.value = item.query;
        showToast('Wstawiono pozycje do formularza YouTube.');
      }
      if (button.dataset.musicAction === 'delete') {
        if (!window.confirm(`Usunac pozycje "${item.name}"?`)) return;
        await api(`/api/music-playlists/${playlist.id}/items/${item.id}`, { method: 'DELETE' });
        await refreshMusicPlaylists();
        showToast('Usunieto pozycje.');
      }
    });
  });
}

async function refreshRadioPlaylists() {
  radioPlaylists = await api('/api/radio-playlists');
  if (!selectedPlaylistId && radioPlaylists[0]) selectedPlaylistId = radioPlaylists[0].id;
  persistSelection('selectedPlaylistId', selectedPlaylistId);
  renderRadioPlaylists();
}

async function refreshMusicPlaylists() {
  musicPlaylists = await api('/api/music-playlists');
  if (!selectedMusicPlaylistId && musicPlaylists[0]) selectedMusicPlaylistId = musicPlaylists[0].id;
  persistSelection('selectedMusicPlaylistId', selectedMusicPlaylistId);
  renderMusicPlaylists();
}

async function playYoutubeQuery() {
  if (!selectedGuildId) return showToast('Najpierw wybierz serwer.');
  const query = playQuery.value.trim();
  if (!query) return showToast('Wpisz fraze, link do filmu albo playlisty YouTube.');
  const response = await api(`/api/guilds/${selectedGuildId}/play`, {
    method: 'POST',
    body: JSON.stringify({ query })
  });
  playQuery.value = '';
  const result = response.result || {};
  showToast(result.isPlaylist ? `Dodano playliste: ${result.playlistName || result.title}` : `Dodano: ${result.title || 'utwor'}.`);
  await loadState(selectedGuildId, false);
}

async function playManualRadio() {
  if (!selectedGuildId) return showToast('Najpierw wybierz serwer.');
  const url = radioUrl.value.trim();
  const title = radioTitle.value.trim() || 'Radio internetowe';
  if (!url) return showToast('Wpisz URL streamu radia.');
  await api(`/api/guilds/${selectedGuildId}/radio`, { method: 'POST', body: JSON.stringify({ title, url }) });
  showToast('Radio uruchomione.');
  await loadState(selectedGuildId, false);
}

async function syncVolume(silent) {
  if (!selectedGuildId) return showToast('Najpierw wybierz serwer.');
  await api(`/api/guilds/${selectedGuildId}/action`, {
    method: 'POST',
    body: JSON.stringify({ action: 'volume', value: Number(volumeInput.value) })
  });
  if (!silent) showToast('Glosnosc zaktualizowana.');
}

function connectRealtime() {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${window.location.host}${initialState.wsUrl || '/ws'}`;
  socket = new WebSocket(wsUrl);

  socket.addEventListener('open', () => {
    subscribeRealtime(selectedGuildId);
  });

  socket.addEventListener('message', (event) => {
    try {
      const payload = JSON.parse(String(event.data || '{}'));
      if (payload.type === 'state' && payload.guildId === selectedGuildId) {
        renderState(payload.state);
      }
      if (payload.type === 'error' && payload.error) {
        showToast(payload.error);
      }
    } catch {
      showToast('Blad komunikacji realtime.');
    }
  });

  socket.addEventListener('close', () => {
    socket = null;
    window.clearTimeout(reconnectTimeoutId);
    reconnectTimeoutId = window.setTimeout(connectRealtime, 2500);
  });
}

function subscribeRealtime(guildId) {
  if (!socket || socket.readyState !== WebSocket.OPEN || !guildId) return;
  socket.send(JSON.stringify({ type: 'subscribe', guildId }));
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  if (response.status === 401) {
    window.location.href = '/login';
    throw new Error('Sesja wygasla.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'Blad zadania.');
  }
  return data;
}

function startProgressTicker(queue) {
  if (!queue || !queue.current) return;
  progressIntervalId = window.setInterval(() => {
    const line = nowPlaying.querySelector('[data-progress-line="true"]');
    const bar = nowPlaying.querySelector('[data-progress-bar="true"]');
    if (!line || !bar || !lastGuildState?.queue?.current) return;
    const progress = computeProgress(lastGuildState.queue);
    const total = lastGuildState.queue.current.isLive ? 'LIVE' : formatMs(progress.totalMs || lastGuildState.queue.current.durationMs || 0);
    const current = lastGuildState.queue.current.isLive ? 'LIVE' : formatMs(progress.currentMs);
    line.textContent = `${current} / ${total}`;
    const percent = lastGuildState.queue.current.isLive || !progress.totalMs ? 100 : Math.min(100, Math.max(0, (progress.currentMs / progress.totalMs) * 100));
    bar.style.width = `${percent}%`;
  }, 1000);
}

function stopProgressTicker() {
  if (progressIntervalId) {
    window.clearInterval(progressIntervalId);
    progressIntervalId = null;
  }
}

function syncPlaybackTickerState(queue) {
  if (!queue?.current) {
    playbackTickerState = null;
    return;
  }

  const trackKey = queue.current.url || queue.current.name;
  const serverPositionMs = Math.max(0, Number(queue.currentTimeMs || 0));
  const totalMs = Math.max(0, Number(queue.totalDurationMs || queue.current.durationMs || 0));

  if (!playbackTickerState || playbackTickerState.trackKey !== trackKey) {
    playbackTickerState = {
      trackKey,
      currentMs: serverPositionMs,
      totalMs,
      paused: Boolean(queue.paused),
      isLive: Boolean(queue.current.isLive),
      anchorTs: Date.now()
    };
    return;
  }

  playbackTickerState.totalMs = totalMs || playbackTickerState.totalMs;
  playbackTickerState.isLive = Boolean(queue.current.isLive);
  playbackTickerState.paused = Boolean(queue.paused);
  if (serverPositionMs > playbackTickerState.currentMs || Math.abs(serverPositionMs - playbackTickerState.currentMs) > 4000) {
    playbackTickerState.currentMs = serverPositionMs;
  }
  playbackTickerState.anchorTs = Date.now();
}

function computeProgress(queue) {
  if (!queue?.current) return { currentMs: 0, totalMs: 0 };
  if (!playbackTickerState || playbackTickerState.trackKey !== (queue.current.url || queue.current.name)) {
    syncPlaybackTickerState(queue);
  }
  if (!playbackTickerState) {
    return { currentMs: 0, totalMs: 0 };
  }
  const totalMs = playbackTickerState.totalMs || Math.max(0, Number(queue.totalDurationMs || queue.current.durationMs || 0));
  if (playbackTickerState.isLive) {
    return { currentMs: playbackTickerState.currentMs, totalMs };
  }
  if (playbackTickerState.paused || queue.paused) {
    return { currentMs: playbackTickerState.currentMs, totalMs };
  }
  const elapsed = Math.max(0, Date.now() - playbackTickerState.anchorTs);
  const currentMs = Math.min(totalMs || playbackTickerState.currentMs + elapsed, playbackTickerState.currentMs + elapsed);
  return { currentMs, totalMs };
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.remove('hidden');
  window.clearTimeout(showToast._timeoutId);
  showToast._timeoutId = window.setTimeout(() => toast.classList.add('hidden'), 2800);
}

function getSelectedRadioPlaylist() {
  return radioPlaylists.find((playlist) => playlist.id === selectedPlaylistId) || null;
}

function getSelectedMusicPlaylist() {
  return musicPlaylists.find((playlist) => playlist.id === selectedMusicPlaylistId) || null;
}

function setGuildDependentControlsDisabled(disabled) {
  [playQuery, playButton, radioTitle, radioUrl, radioButton, refreshButton, volumeInput, volumeButton].forEach((element) => {
    element.disabled = disabled;
  });
  document.querySelectorAll('[data-action]').forEach((button) => {
    button.disabled = disabled;
  });
}

function findOptionLabel(selectElement, value) {
  if (!value) return '';
  const option = [...selectElement.options].find((item) => item.value === value);
  return option ? option.textContent.trim() : value;
}

function formatMs(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '0:00';
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function readStoredSelection(key, validValues, fallbackValue) {
  const storedValue = localStorage.getItem(key) || '';
  return validValues.includes(storedValue) ? storedValue : fallbackValue;
}

function persistSelection(key, value) {
  if (!value) localStorage.removeItem(key);
  else localStorage.setItem(key, value);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function escapeAttribute(value) {
  return escapeHtml(value);
}

init();
