import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import crypto from 'crypto';
import { db, type StoredNotification } from './db.ts';
import { AUTH_COOKIE_NAME, verifyAuthToken, isNonEmptyString } from './auth.ts';

let ioInstance: SocketIOServer | null = null;

// Real-time online presence tracking: userId -> Set<socketId>
const onlineUsers = new Map<string, Set<string>>();

// Per-user sliding-window message rate limiter (max 20 messages per 15 seconds)
const userRateBuckets = new Map<string, number[]>();
const RATE_WINDOW_MS = 15_000;
const RATE_MAX_MESSAGES = 20;

export function checkMessageRateLimit(userId: string): boolean {
  const now = Date.now();
  const timestamps = (userRateBuckets.get(userId) || []).filter(
    (t) => now - t < RATE_WINDOW_MS
  );
  if (timestamps.length >= RATE_MAX_MESSAGES) {
    userRateBuckets.set(userId, timestamps);
    return false;
  }
  timestamps.push(now);
  userRateBuckets.set(userId, timestamps);
  return true;
}

export function isUserOnline(userId: string): boolean {
  const sockets = onlineUsers.get(userId);
  return Boolean(sockets && sockets.size > 0);
}

export function getOnlineUserIds(): string[] {
  return [...onlineUsers.keys()].filter((uid) => isUserOnline(uid));
}

export function sanitizeAttachmentUrls(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const valid: string[] = [];
  for (const url of raw.slice(0, 4)) {
    if (typeof url !== 'string') continue;
    const trimmed = url.trim();
    if (trimmed.startsWith('/uploads/') || trimmed.startsWith('https://')) {
      valid.push(trimmed);
    }
  }
  return valid;
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

export function initSocketServer(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    path: '/socket.io',
    cors: {
      origin: (origin, callback) => {
        callback(null, origin || true);
      },
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    try {
      const authToken =
        typeof socket.handshake.auth?.token === 'string'
          ? socket.handshake.auth.token
          : undefined;
      const cookies = parseCookies(socket.handshake.headers.cookie);
      const token = authToken || cookies[AUTH_COOKIE_NAME];
      if (!token) {
        return next(new Error('Unauthorized'));
      }
      const payload = verifyAuthToken(token);
      if (!payload) {
        return next(new Error('Invalid session'));
      }
      const user = await db.findUserById(payload.userId);
      if (!user) {
        return next(new Error('User not found'));
      }
      socket.data.userId = user.id;
      socket.data.userName = user.name;
      next();
    } catch {
      next(new Error('Authentication error'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const userId = socket.data.userId as string;
    const userName = socket.data.userName as string;

    socket.join(`user:${userId}`);

    // Track presence
    const wasOnline = isUserOnline(userId);
    if (!onlineUsers.has(userId)) {
      onlineUsers.set(userId, new Set());
    }
    onlineUsers.get(userId)!.add(socket.id);

    // Send current online user IDs to newly connected client
    socket.emit('presence:sync', { onlineUserIds: getOnlineUserIds() });

    if (!wasOnline) {
      io.emit('presence:update', { userId, online: true });
    }

    socket.on('conversation:join', async (conversationId: unknown) => {
      if (typeof conversationId !== 'string') return;
      const conv = await db.findConversationById(conversationId);
      if (!conv || !conv.participantIds.includes(userId)) {
        socket.emit('socket:error', { message: 'Not authorized for this conversation.' });
        return;
      }
      socket.join(`conv:${conversationId}`);
      const readIds = await db.markMessagesRead(conversationId, userId);
      if (readIds.length > 0) {
        io.to(`conv:${conversationId}`).emit('message:read_ack', {
          conversationId,
          readerId: userId,
          messageIds: readIds,
        });
      }
    });

    socket.on('conversation:leave', (conversationId: unknown) => {
      if (typeof conversationId === 'string') {
        socket.leave(`conv:${conversationId}`);
      }
    });

    socket.on('typing:start', async (conversationId: unknown) => {
      if (typeof conversationId !== 'string') return;
      const conv = await db.findConversationById(conversationId);
      if (!conv || !conv.participantIds.includes(userId)) return;
      if (conv.status !== 'ACTIVE' || (conv.blockedBy && conv.blockedBy.length > 0)) return;
      socket.to(`conv:${conversationId}`).emit('typing:update', {
        conversationId,
        userId,
        userName,
        isTyping: true,
      });
    });

    socket.on('typing:stop', async (conversationId: unknown) => {
      if (typeof conversationId !== 'string') return;
      const conv = await db.findConversationById(conversationId);
      if (!conv || !conv.participantIds.includes(userId)) return;
      socket.to(`conv:${conversationId}`).emit('typing:update', {
        conversationId,
        userId,
        userName,
        isTyping: false,
      });
    });

    socket.on(
      'message:send',
      async (
        payload: { conversationId?: unknown; content?: unknown; attachmentUrls?: unknown },
        ack?: (res: { ok: boolean; error?: string; message?: unknown }) => void
      ) => {
        try {
          if (!payload || typeof payload.conversationId !== 'string') {
            ack?.({ ok: false, error: 'Invalid conversation.' });
            return;
          }

          if (!checkMessageRateLimit(userId)) {
            ack?.({ ok: false, error: 'Rate limit exceeded. Please wait a few seconds.' });
            return;
          }

          const attachmentUrls = sanitizeAttachmentUrls(payload.attachmentUrls);
          const hasText = isNonEmptyString(payload.content, 2000);
          if (!hasText && attachmentUrls.length === 0) {
            ack?.({ ok: false, error: 'Message text or attachment is required.' });
            return;
          }

          const conv = await db.findConversationById(payload.conversationId);
          if (!conv || !conv.participantIds.includes(userId)) {
            ack?.({ ok: false, error: 'Unauthorized conversation access.' });
            return;
          }
          if (conv.status === 'MODERATED') {
            ack?.({ ok: false, error: 'This conversation has been frozen by an administrator.' });
            return;
          }
          if (conv.status === 'BLOCKED' || (conv.blockedBy && conv.blockedBy.length > 0)) {
            ack?.({ ok: false, error: 'Messaging is disabled because this conversation is blocked.' });
            return;
          }

          const textContent = hasText ? (payload.content as string).trim() : '';
          const now = new Date().toISOString();
          const msgId = crypto.randomUUID();
          const msg = await db.createMessage({
            id: msgId,
            messageId: msgId,
            conversationId: conv.id,
            senderId: userId,
            content: textContent,
            attachmentUrls,
            readBy: [userId],
            createdAt: now,
          });

          const lastSnippet = textContent || `[${attachmentUrls.length} attachment${attachmentUrls.length > 1 ? 's' : ''}]`;
          await db.updateConversationTimestamp(conv.id, now, {
            id: msg.id,
            senderId: userId,
            content: lastSnippet,
            attachmentUrls,
            createdAt: now,
          });

          const enriched = {
            ...msg,
            messageId: msg.id,
            message: msg.content,
            attachmentUrls,
            senderName: userName,
          };

          io.to(`conv:${conv.id}`).emit('message:new', enriched);
          socket.to(`conv:${conv.id}`).emit('typing:update', {
            conversationId: conv.id,
            userId,
            userName,
            isTyping: false,
          });

          // Notify other participant(s)
          const item = await db.findItemById(conv.itemId);
          for (const pid of conv.participantIds) {
            if (pid === userId) continue;
            io.to(`user:${pid}`).emit('conversation:updated', {
              conversationId: conv.id,
              lastMessage: enriched,
            });

            const notif: StoredNotification = {
              id: crypto.randomUUID(),
              userId: pid,
              type: 'message',
              title:
                conv.conversationType === 'GROUP'
                  ? `${userName} in ${conv.title || 'Item Discussion'}`
                  : `New message from ${userName}`,
              message: item
                ? `Regarding "${item.title}": ${lastSnippet.slice(0, 80)}`
                : lastSnippet.slice(0, 80),
              linkTab: 'messages',
              linkEntityId: conv.id,
              read: false,
              createdAt: now,
            };
            await db.createNotification(notif);
            io.to(`user:${pid}`).emit('notification:new', notif);
          }

          ack?.({ ok: true, message: enriched });
        } catch {
          ack?.({ ok: false, error: 'Failed to send message.' });
        }
      }
    );

    socket.on('message:read', async (conversationId: unknown) => {
      if (typeof conversationId !== 'string') return;
      const conv = await db.findConversationById(conversationId);
      if (!conv || !conv.participantIds.includes(userId)) return;
      const readIds = await db.markMessagesRead(conversationId, userId);
      if (readIds.length > 0) {
        io.to(`conv:${conversationId}`).emit('message:read_ack', {
          conversationId,
          readerId: userId,
          messageIds: readIds,
        });
      }
    });

    socket.on('disconnect', () => {
      const set = onlineUsers.get(userId);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) {
          onlineUsers.delete(userId);
          io.emit('presence:update', { userId, online: false });
        }
      }
    });
  });

  ioInstance = io;
  return io;
}

export function emitToUser(userId: string, event: string, data: unknown) {
  ioInstance?.to(`user:${userId}`).emit(event, data);
}

export function emitToConversation(conversationId: string, event: string, data: unknown) {
  ioInstance?.to(`conv:${conversationId}`).emit(event, data);
}
