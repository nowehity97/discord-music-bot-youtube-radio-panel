const { WebSocketServer, WebSocket } = require('ws');

function attachRealtimeServer({ server, sessionMiddleware, musicService }) {
  const wss = new WebSocketServer({ noServer: true });
  const subscriptions = new Map();

  function sendJson(socket, payload) {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(payload));
    }
  }

  function hasGuildAccess(request, guildId) {
    const memberships = request.session?.user?.guildMemberships || [];
    return memberships.some((membership) => membership.guildId === guildId);
  }

  function subscribe(socket, request, guildId) {
    if (!guildId || !hasGuildAccess(request, guildId)) {
      sendJson(socket, {
        type: 'error',
        error: 'Brak dostepu do tego serwera.'
      });
      return;
    }

    subscriptions.set(socket, guildId);
    sendJson(socket, {
      type: 'state',
      guildId,
      state: musicService.getGuildState(guildId)
    });
  }

  function broadcastGuildState(guildId) {
    for (const [socket, subscribedGuildId] of subscriptions.entries()) {
      if (socket.readyState !== WebSocket.OPEN) {
        subscriptions.delete(socket);
        continue;
      }

      if (subscribedGuildId !== guildId) {
        continue;
      }

      try {
        sendJson(socket, {
          type: 'state',
          guildId,
          state: musicService.getGuildState(guildId)
        });
      } catch (error) {
        sendJson(socket, {
          type: 'error',
          error: error instanceof Error ? error.message : 'Nie udalo sie pobrac stanu serwera.'
        });
      }
    }
  }

  const disposeStateListener = musicService.onStateChange((guildId) => {
    if (guildId) {
      broadcastGuildState(guildId);
    }
  });

  server.on('upgrade', (request, socket, head) => {
    if (!request.url || !request.url.startsWith('/ws')) {
      socket.destroy();
      return;
    }

    const noopResponse = {
      getHeader() {
        return undefined;
      },
      setHeader() {},
      writeHead() {},
      end() {}
    };

    sessionMiddleware(request, noopResponse, () => {
      if (!request.session?.isAuthenticated || !request.session?.user) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    });
  });

  wss.on('connection', (socket, request) => {
    sendJson(socket, {
      type: 'ready',
      userId: request.session.user.id
    });

    socket.on('message', (rawMessage) => {
      try {
        const payload = JSON.parse(String(rawMessage || '{}'));
        if (payload.type === 'subscribe') {
          subscribe(socket, request, String(payload.guildId || ''));
          return;
        }
        if (payload.type === 'ping') {
          sendJson(socket, { type: 'pong' });
        }
      } catch {
        sendJson(socket, {
          type: 'error',
          error: 'Nieprawidlowy komunikat WebSocket.'
        });
      }
    });

    socket.on('close', () => {
      subscriptions.delete(socket);
    });

    socket.on('error', () => {
      subscriptions.delete(socket);
    });
  });

  return () => {
    disposeStateListener?.();
    wss.close();
  };
}

module.exports = {
  attachRealtimeServer
};
