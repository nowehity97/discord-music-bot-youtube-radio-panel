const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const DEFAULT_DATA = {
  guilds: {},
  radioPlaylists: [],
  musicPlaylists: []
};

class SettingsRepository {
  constructor(filePath) {
    this.filePath = filePath;
    this.writeChain = Promise.resolve();
  }

  async init() {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });

    try {
      await fs.access(this.filePath);
    } catch {
      await this.#write(DEFAULT_DATA);
      return;
    }

    const normalized = await this.#read();
    await this.#write(normalized);
  }

  async getSnapshot() {
    return this.#read();
  }

  async getGuildSettings(guildId) {
    const data = await this.#read();
    return data.guilds[guildId] ?? { panelChannelId: null, panelTextChannelId: null };
  }

  async setGuildSettings(guildId, patch) {
    return this.#queueWrite(async (data) => {
      data.guilds[guildId] = {
        ...(data.guilds[guildId] ?? {}),
        panelChannelId: patch.panelChannelId === undefined ? data.guilds[guildId]?.panelChannelId ?? null : patch.panelChannelId || null,
        panelTextChannelId: patch.panelTextChannelId === undefined ? data.guilds[guildId]?.panelTextChannelId ?? null : patch.panelTextChannelId || null
      };
      return structuredClone(data.guilds[guildId]);
    });
  }

  async setGuildPanelChannel(guildId, channelId) {
    return this.setGuildSettings(guildId, { panelChannelId: channelId || null });
  }

  async listRadioPlaylists() {
    const data = await this.#read();
    return sortPlaylists(data.radioPlaylists);
  }

  async getRadioPlaylist(playlistId) {
    const playlists = await this.listRadioPlaylists();
    return playlists.find((playlist) => playlist.id === playlistId) ?? null;
  }

  async saveRadioPlaylist({ id, name, description }) {
    return this.#savePlaylistCollection('radioPlaylists', { id, name, description }, normalizeRadioItems);
  }

  async deleteRadioPlaylist(playlistId) {
    return this.#deletePlaylistCollectionItem('radioPlaylists', playlistId);
  }

  async saveRadioPlaylistItem({ playlistId, id, name, url }) {
    return this.#savePlaylistItem('radioPlaylists', playlistId, { id, name, url }, normalizeRadioItems, 'Wybrana playlista radiowa nie istnieje.');
  }

  async deleteRadioPlaylistItem(playlistId, itemId) {
    return this.#deletePlaylistItem('radioPlaylists', playlistId, itemId, normalizeRadioItems, 'Wybrana playlista radiowa nie istnieje.');
  }

  async listMusicPlaylists() {
    const data = await this.#read();
    return sortPlaylists(data.musicPlaylists);
  }

  async getMusicPlaylist(playlistId) {
    const playlists = await this.listMusicPlaylists();
    return playlists.find((playlist) => playlist.id === playlistId) ?? null;
  }

  async saveMusicPlaylist({ id, name, description }) {
    return this.#savePlaylistCollection('musicPlaylists', { id, name, description }, normalizeMusicItems);
  }

  async deleteMusicPlaylist(playlistId) {
    return this.#deletePlaylistCollectionItem('musicPlaylists', playlistId);
  }

  async saveMusicPlaylistItem({ playlistId, id, name, query }) {
    return this.#savePlaylistItem('musicPlaylists', playlistId, { id, name, query }, normalizeMusicItems, 'Wybrana playlista muzyczna nie istnieje.');
  }

  async deleteMusicPlaylistItem(playlistId, itemId) {
    return this.#deletePlaylistItem('musicPlaylists', playlistId, itemId, normalizeMusicItems, 'Wybrana playlista muzyczna nie istnieje.');
  }

  async #savePlaylistCollection(collectionName, { id, name, description }, normalizeItemsFn) {
    return this.#queueWrite(async (data) => {
      const now = new Date().toISOString();
      const playlistId = id ?? crypto.randomUUID();
      const collection = Array.isArray(data[collectionName]) ? data[collectionName] : [];
      const existingIndex = collection.findIndex((playlist) => playlist.id === playlistId);
      const nextPlaylist = {
        id: playlistId,
        name,
        description: description || '',
        updatedAt: now,
        items: existingIndex >= 0 ? normalizeItemsFn(collection[existingIndex].items) : []
      };

      if (existingIndex >= 0) {
        collection[existingIndex] = nextPlaylist;
      } else {
        collection.push(nextPlaylist);
      }

      data[collectionName] = collection;
      return structuredClone(nextPlaylist);
    });
  }

  async #deletePlaylistCollectionItem(collectionName, playlistId) {
    return this.#queueWrite(async (data) => {
      const before = Array.isArray(data[collectionName]) ? data[collectionName].length : 0;
      data[collectionName] = (data[collectionName] || []).filter((playlist) => playlist.id !== playlistId);
      return before !== data[collectionName].length;
    });
  }

  async #savePlaylistItem(collectionName, playlistId, itemPatch, normalizeItemsFn, missingMessage) {
    return this.#queueWrite(async (data) => {
      const playlist = (data[collectionName] || []).find((item) => item.id === playlistId);
      if (!playlist) {
        throw new Error(missingMessage);
      }

      const now = new Date().toISOString();
      const itemId = itemPatch.id ?? crypto.randomUUID();
      const items = normalizeItemsFn(playlist.items);
      const existingIndex = items.findIndex((item) => item.id === itemId);
      const nextItem = {
        id: itemId,
        name: itemPatch.name,
        ...(itemPatch.url !== undefined ? { url: itemPatch.url } : {}),
        ...(itemPatch.query !== undefined ? { query: itemPatch.query } : {}),
        updatedAt: now
      };

      if (existingIndex >= 0) {
        items[existingIndex] = nextItem;
      } else {
        items.push(nextItem);
      }

      playlist.items = items;
      playlist.updatedAt = now;
      return structuredClone(nextItem);
    });
  }

  async #deletePlaylistItem(collectionName, playlistId, itemId, normalizeItemsFn, missingMessage) {
    return this.#queueWrite(async (data) => {
      const playlist = (data[collectionName] || []).find((item) => item.id === playlistId);
      if (!playlist) {
        throw new Error(missingMessage);
      }

      const before = normalizeItemsFn(playlist.items).length;
      playlist.items = normalizeItemsFn(playlist.items).filter((item) => item.id !== itemId);
      playlist.updatedAt = new Date().toISOString();
      return before !== playlist.items.length;
    });
  }

  async #read() {
    const raw = await fs.readFile(this.filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return normalizeData(parsed);
  }

  async #write(data) {
    const tempPath = `${this.filePath}.tmp`;
    await fs.writeFile(tempPath, JSON.stringify(data, null, 2), 'utf8');
    await fs.rename(tempPath, this.filePath);
  }

  async #queueWrite(mutator) {
    this.writeChain = this.writeChain
      .catch(() => undefined)
      .then(async () => {
        const data = await this.#read();
        const cloned = structuredClone(data);
        const result = await mutator(cloned);
        await this.#write(normalizeData(cloned));
        return result;
      });

    return this.writeChain;
  }
}

function normalizeData(parsed) {
  const guilds = normalizeGuilds(parsed?.guilds);
  let radioPlaylists = Array.isArray(parsed?.radioPlaylists) ? parsed.radioPlaylists : [];

  if (!radioPlaylists.length && Array.isArray(parsed?.stations) && parsed.stations.length) {
    radioPlaylists = [
      {
        id: 'legacy-import',
        name: 'Moje radio',
        description: 'Zaimportowane ze starszej wersji panelu.',
        updatedAt: new Date().toISOString(),
        items: parsed.stations.map((station, index) => ({
          id: station.id || `legacy-station-${index + 1}`,
          name:
            typeof station.name === 'string' && station.name.trim()
              ? station.name.trim()
              : `Stacja ${index + 1}`,
          url: typeof station.url === 'string' ? station.url.trim() : '',
          updatedAt: station.updatedAt || new Date().toISOString()
        }))
      }
    ];
  }

  return {
    guilds,
    radioPlaylists: normalizePlaylists(radioPlaylists, normalizeRadioItems),
    musicPlaylists: normalizePlaylists(parsed?.musicPlaylists, normalizeMusicItems)
  };
}

function normalizeGuilds(guilds) {
  if (!guilds || typeof guilds !== 'object' || Array.isArray(guilds)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(guilds).map(([guildId, settings]) => [
      guildId,
      {
        panelChannelId:
          typeof settings?.panelChannelId === 'string' && settings.panelChannelId.trim()
            ? settings.panelChannelId.trim()
            : null,
        panelTextChannelId:
          typeof settings?.panelTextChannelId === 'string' && settings.panelTextChannelId.trim()
            ? settings.panelTextChannelId.trim()
            : null
      }
    ])
  );
}

function normalizePlaylists(playlists, normalizeItemsFn) {
  if (!Array.isArray(playlists)) {
    return [];
  }

  return sortPlaylists(
    playlists.map((playlist, index) => ({
      id:
        typeof playlist?.id === 'string' && playlist.id.trim()
          ? playlist.id.trim()
          : `playlist-${index + 1}`,
      name:
        typeof playlist?.name === 'string' && playlist.name.trim()
          ? playlist.name.trim()
          : `Playlista ${index + 1}`,
      description: typeof playlist?.description === 'string' ? playlist.description.trim() : '',
      updatedAt: playlist?.updatedAt || new Date().toISOString(),
      items: normalizeItemsFn(playlist?.items)
    }))
  );
}

function normalizeRadioItems(items) {
  if (!Array.isArray(items)) {
    return [];
  }

  return items
    .map((item, index) => ({
      id: typeof item?.id === 'string' && item.id.trim() ? item.id.trim() : `item-${index + 1}`,
      name:
        typeof item?.name === 'string' && item.name.trim()
          ? item.name.trim()
          : `Stacja ${index + 1}`,
      url: typeof item?.url === 'string' ? item.url.trim() : '',
      updatedAt: item?.updatedAt || new Date().toISOString()
    }))
    .filter((item) => item.url);
}

function normalizeMusicItems(items) {
  if (!Array.isArray(items)) {
    return [];
  }

  return items
    .map((item, index) => ({
      id: typeof item?.id === 'string' && item.id.trim() ? item.id.trim() : `item-${index + 1}`,
      name:
        typeof item?.name === 'string' && item.name.trim()
          ? item.name.trim()
          : `Pozycja ${index + 1}`,
      query: typeof item?.query === 'string' ? item.query.trim() : '',
      updatedAt: item?.updatedAt || new Date().toISOString()
    }))
    .filter((item) => item.query);
}

function sortPlaylists(playlists) {
  return structuredClone(playlists)
    .map((playlist) => ({
      ...playlist,
      items: structuredClone(playlist.items).sort((left, right) => left.name.localeCompare(right.name, 'pl'))
    }))
    .sort((left, right) => left.name.localeCompare(right.name, 'pl'));
}

module.exports = {
  SettingsRepository
};
