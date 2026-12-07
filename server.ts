import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import cookieParser from 'cookie-parser';
import { createServer as createViteServer } from 'vite';

import {
  db,
  SATHYABAMA_CENTER,
  type StoredItem,
  type StoredClaim,
  type StoredConversation,
  type StoredConversationReport,
  type StoredNotification,
  type StoredUser,
} from './server/db.ts';
import {
  hashPassword,
  verifyPassword,
  signAuthToken,
  sanitizeUser,
  setAuthCookie,
  clearAuthCookie,
  requireAuth,
  requireAdmin,
  isNonEmptyString,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  uploadMiddleware,
  storeUploadedImage,
  resolveSafeUploadPath,
  isCloudinaryConfigured,
} from './server/upload.ts';
import {
  toCampusItem,
  findMatchesForItem,
  findAllMatchesForUser,
  generateGeminiMatchInsight,
} from './server/matching.ts';
import {
  initSocketServer,
  emitToUser,
  emitToConversation,
  checkMessageRateLimit,
  isUserOnline,
  getOnlineUserIds,
  sanitizeAttachmentUrls,
} from './server/socket.ts';
import {
  ITEM_CATEGORIES,
  ACADEMIC_YEARS,
  type ItemStatus,
  type ClaimStatus,
  type ConversationParticipantInfo,
  type ConversationSummary,
  type DashboardSummary,
  type ItemGroupDiscussionInfo,
} from './shared/types.ts';

async function createApp() {
  const { mode: storageMode } = await db.init();
  console.log(`[CampusRecover] Storage initialized in ${storageMode} mode.`);

  const app = express();
  const server = http.createServer(app);
  initSocketServer(server);

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  // Helper to build user lookup map
  async function getUsersMap(): Promise<Map<string, StoredUser>> {
    const users = await db.getUsers();
    return new Map(users.map((u) => [u.id, u]));
  }

  async function pushNotification(
    userId: string,
    payload: Omit<StoredNotification, 'id' | 'userId' | 'read' | 'createdAt'>
  ) {
    const notif: StoredNotification = {
      id: crypto.randomUUID(),
      userId,
      read: false,
      createdAt: new Date().toISOString(),
      ...payload,
    };
    await db.createNotification(notif);
    emitToUser(userId, 'notification:new', notif);
    return notif;
  }

  // Serve locally stored uploads safely
  app.get('/uploads/:filename', (req: Request, res: Response) => {
    const raw = req.params.filename;
    if (typeof raw !== 'string') {
      res.status(400).send('Invalid file');
      return;
    }
    const resolved = resolveSafeUploadPath(raw);
    if (!resolved || !fs.existsSync(resolved)) {
      res.status(404).send('Not found');
      return;
    }
    res.sendFile(resolved);
  });

  // Public config endpoint
  app.get('/api/config/public', async (_req: Request, res: Response) => {
    try {
      const [zones, departments, settings, adminCount] = await Promise.all([
        db.getZones(),
        db.getDepartments(),
        db.getSettings(),
        db.countAdmins(),
      ]);
      res.json({
        institution: 'Sathyabama Institute of Science and Technology',
        campusCenter: SATHYABAMA_CENTER,
        zones,
        departments,
        settings: {
          allowedEmailDomains: settings.allowedEmailDomains,
          requireAdminApprovalForPosts: settings.requireAdminApprovalForPosts,
        },
        hasAdmin: adminCount > 0,
        adminPasscodeConfigured: Boolean(process.env.ADMIN_PASSCODE?.trim()),
        storageMode: db.getStorageMode(),
        cloudinaryConfigured: isCloudinaryConfigured(),
      });
    } catch {
      res.status(500).json({ error: 'Failed to load configuration.' });
    }
  });

  // --- AUTHENTICATION ---
  app.post('/api/auth/register', async (req: Request, res: Response) => {
    try {
      const { name, regNumber, email, department, academicYear, password, role, adminPasscode } =
        req.body || {};

      if (!isNonEmptyString(name, 100)) {
        res.status(400).json({ error: 'Student name is required (max 100 characters).' });
        return;
      }
      if (!isNonEmptyString(regNumber, 40)) {
        res.status(400).json({ error: 'Registration number is required.' });
        return;
      }
      if (!isNonEmptyString(email, 160) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        res.status(400).json({ error: 'A valid institutional email address is required.' });
        return;
      }
      if (!isNonEmptyString(department, 120)) {
        res.status(400).json({ error: 'Please select a department.' });
        return;
      }
      if (!isNonEmptyString(academicYear, 60) || !ACADEMIC_YEARS.includes(academicYear as any)) {
        res.status(400).json({ error: 'Please select a valid academic year.' });
        return;
      }
      if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
        res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
        return;
      }

      const normalizedEmail = email.trim().toLowerCase();
      const normalizedReg = regNumber.trim().toUpperCase();

      // Configurable email-domain check
      const settings = await db.getSettings();
      if (settings.allowedEmailDomains.length > 0 && role !== 'admin') {
        const domain = normalizedEmail.split('@')[1] || '';
        const allowed = settings.allowedEmailDomains.some(
          (d) => d.trim().toLowerCase() === domain
        );
        if (!allowed) {
          res.status(400).json({
            error: `Email domain must match an allowed campus domain (${settings.allowedEmailDomains.join(', ')}).`,
          });
          return;
        }
      }

      let assignedRole: 'student' | 'admin' = 'student';
      if (role === 'admin') {
        const configuredPasscode = process.env.ADMIN_PASSCODE?.trim();
        if (!configuredPasscode) {
          res.status(403).json({
            error: 'Admin passcode registration is disabled unless ADMIN_PASSCODE is configured.',
          });
          return;
        }
        if (typeof adminPasscode !== 'string' || adminPasscode !== configuredPasscode) {
          res.status(403).json({ error: 'Invalid administrator passcode.' });
          return;
        }
        assignedRole = 'admin';
      }

      const existingEmail = await db.findUserByEmail(normalizedEmail);
      if (existingEmail) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }
      const existingReg = await db.findUserByRegNumber(normalizedReg);
      if (existingReg) {
        res.status(409).json({ error: 'An account with this registration number already exists.' });
        return;
      }

      const user: StoredUser = {
        id: crypto.randomUUID(),
        name: name.trim(),
        regNumber: normalizedReg,
        email: normalizedEmail,
        department: department.trim(),
        academicYear,
        passwordHash: hashPassword(password),
        role: assignedRole,
        createdAt: new Date().toISOString(),
      };

      await db.createUser(user);
      const token = signAuthToken({ userId: user.id, role: user.role });
      setAuthCookie(req, res, token);

      res.status(201).json({
        token,
        user: sanitizeUser(user, true),
      });
    } catch {
      res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
  });

  // First-run inline admin setup when ADMIN_PASSCODE is unset and no admin exists yet
  app.post('/api/auth/bootstrap-admin', async (req: Request, res: Response) => {
    try {
      if (process.env.ADMIN_PASSCODE?.trim()) {
        res.status(403).json({ error: 'Use the configured administrator passcode to register.' });
        return;
      }
      const adminCount = await db.countAdmins();
      if (adminCount > 0) {
        res.status(403).json({ error: 'An administrator account has already been claimed.' });
        return;
      }

      const { name, regNumber, email, department, password } = req.body || {};
      if (!isNonEmptyString(name, 100)) {
        res.status(400).json({ error: 'Administrator name is required.' });
        return;
      }
      if (!isNonEmptyString(email, 160) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        res.status(400).json({ error: 'A valid email address is required.' });
        return;
      }
      if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
        res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
        return;
      }

      const normalizedEmail = email.trim().toLowerCase();
      if (await db.findUserByEmail(normalizedEmail)) {
        res.status(409).json({ error: 'This email is already registered.' });
        return;
      }

      const adminUser: StoredUser = {
        id: crypto.randomUUID(),
        name: name.trim(),
        regNumber: isNonEmptyString(regNumber, 40) ? regNumber.trim().toUpperCase() : 'ADMIN-001',
        email: normalizedEmail,
        department: isNonEmptyString(department, 120) ? department.trim() : 'Administration',
        academicYear: 'Faculty / Staff',
        passwordHash: hashPassword(password),
        role: 'admin',
        createdAt: new Date().toISOString(),
      };

      await db.createUser(adminUser);
      const token = signAuthToken({ userId: adminUser.id, role: 'admin' });
      setAuthCookie(req, res, token);

      res.status(201).json({
        token,
        user: sanitizeUser(adminUser, true),
      });
    } catch {
      res.status(500).json({ error: 'Failed to create initial administrator account.' });
    }
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const { email, password } = req.body || {};
      if (!isNonEmptyString(email, 160) || typeof password !== 'string' || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }
      const user = await db.findUserByEmail(email);
      if (!user || !verifyPassword(password, user.passwordHash)) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const token = signAuthToken({ userId: user.id, role: user.role });
      setAuthCookie(req, res, token);
      res.json({
        token,
        user: sanitizeUser(user, true),
      });
    } catch {
      res.status(500).json({ error: 'Sign in failed.' });
    }
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    clearAuthCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: sanitizeUser(req.authUser!, true) });
  });

  app.patch('/api/auth/profile', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { name, department, academicYear, currentPassword, newPassword } = req.body || {};
      const patch: Partial<StoredUser> = {};

      if (name !== undefined) {
        if (!isNonEmptyString(name, 100)) {
          res.status(400).json({ error: 'Name must be between 1 and 100 characters.' });
          return;
        }
        patch.name = name.trim();
      }
      if (department !== undefined) {
        if (!isNonEmptyString(department, 120)) {
          res.status(400).json({ error: 'Invalid department.' });
          return;
        }
        patch.department = department.trim();
      }
      if (academicYear !== undefined) {
        if (!isNonEmptyString(academicYear, 60) || !ACADEMIC_YEARS.includes(academicYear as any)) {
          res.status(400).json({ error: 'Invalid academic year.' });
          return;
        }
        patch.academicYear = academicYear;
      }

      if (newPassword !== undefined && newPassword !== '') {
        if (typeof currentPassword !== 'string' || !verifyPassword(currentPassword, user.passwordHash)) {
          res.status(400).json({ error: 'Current password is incorrect.' });
          return;
        }
        if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
          res.status(400).json({ error: 'New password must be 8-128 characters.' });
          return;
        }
        patch.passwordHash = hashPassword(newPassword);
      }

      const updated = await db.updateUser(user.id, patch);
      if (!updated) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      res.json({ user: sanitizeUser(updated, true) });
    } catch {
      res.status(500).json({ error: 'Failed to update profile.' });
    }
  });

  // --- IMAGE UPLOAD ---
  app.post('/api/upload', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    uploadMiddleware.single('image')(req, res, async (err) => {
      if (err) {
        res.status(400).json({ error: err.message || 'Image upload failed.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No image file provided.' });
        return;
      }
      try {
        const result = await storeUploadedImage(req.file);
        res.status(201).json(result);
      } catch (uploadErr: any) {
        res.status(400).json({ error: uploadErr?.message || 'Could not process image.' });
      }
    });
  });

  // --- DASHBOARD ---
  app.get('/api/dashboard', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const [allItems, allClaims, notifications, usersMap] = await Promise.all([
        db.getItems(),
        db.getClaims(),
        db.getNotificationsForUser(user.id),
        getUsersMap(),
      ]);

      const myItems = allItems.filter((i) => i.ownerId === user.id);
      const myLostItems = myItems.filter((i) => i.type === 'lost').length;
      const myFoundItems = myItems.filter((i) => i.type === 'found').length;

      const userMatches = findAllMatchesForUser(user.id, allItems, usersMap);
      const activeClaims = allClaims.filter(
        (c) =>
          (c.claimantId === user.id || c.finderId === user.id) &&
          c.status !== 'Recovered' &&
          c.status !== 'Rejected'
      ).length;
      const recoveredItems = allItems.filter(
        (i) =>
          i.status === 'Recovered' &&
          (i.ownerId === user.id ||
            allClaims.some((c) => c.itemId === i.id && c.claimantId === user.id && c.status === 'Recovered'))
      ).length;

      const recentActivity = allItems
        .filter((i) => i.status !== 'Closed')
        .slice(0, 6)
        .map((i) => toCampusItem(i, usersMap));

      const summary: DashboardSummary = {
        stats: {
          myLostItems,
          myFoundItems,
          potentialMatches: userMatches.length,
          activeClaims,
          recoveredItems,
        },
        recentActivity,
        recentMatches: userMatches.slice(0, 5),
        notifications: notifications.slice(0, 8),
      };

      res.json(summary);
    } catch {
      res.status(500).json({ error: 'Failed to load dashboard data.' });
    }
  });

  // --- ITEMS (LOST & FOUND) ---
  app.get('/api/items', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const [allItems, usersMap, settings] = await Promise.all([
        db.getItems(),
        getUsersMap(),
        db.getSettings(),
      ]);

      const typeFilter = typeof req.query.type === 'string' ? req.query.type : '';
      const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
      const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
      const location = typeof req.query.location === 'string' ? req.query.location.trim().toLowerCase() : '';
      const dateFilter = typeof req.query.date === 'string' ? req.query.date.trim() : '';
      const mine = req.query.mine === 'true';

      let filtered = allItems.filter((item) => {
        if (mine) {
          return item.ownerId === user.id;
        }
        // If admin approval is enforced, hide Pending items from other students
        if (settings.requireAdminApprovalForPosts && item.status === 'Pending' && item.ownerId !== user.id && user.role !== 'admin') {
          return false;
        }
        return true;
      });

      if (typeFilter === 'lost' || typeFilter === 'found') {
        filtered = filtered.filter((i) => i.type === typeFilter);
      }
      if (category && category !== 'All') {
        filtered = filtered.filter((i) => i.category === category);
      }
      if (location && location !== 'all') {
        filtered = filtered.filter(
          (i) =>
            i.zoneId.toLowerCase() === location ||
            i.locationName.toLowerCase().includes(location)
        );
      }
      if (dateFilter) {
        filtered = filtered.filter((i) => i.dateOccurred === dateFilter);
      }
      if (search) {
        filtered = filtered.filter(
          (i) =>
            i.title.toLowerCase().includes(search) ||
            i.description.toLowerCase().includes(search) ||
            i.color.toLowerCase().includes(search) ||
            i.brand.toLowerCase().includes(search) ||
            i.reportId.toLowerCase().includes(search) ||
            i.locationName.toLowerCase().includes(search)
        );
      }

      // Latest-first sorting
      filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      res.json({
        items: filtered.map((i) => toCampusItem(i, usersMap)),
      });
    } catch {
      res.status(500).json({ error: 'Failed to load items.' });
    }
  });

  async function buildConversationSummary(
    c: StoredConversation,
    viewerId: string,
    itemsMap: Map<string, StoredItem>,
    usersMap: Map<string, StoredUser>
  ): Promise<ConversationSummary> {
    const item = itemsMap.get(c.itemId);
    const msgs = await db.getMessagesByConversation(c.id);
    const lastMsg = msgs[msgs.length - 1];
    const unreadCount = msgs.filter(
      (m) => m.senderId !== viewerId && !m.readBy.includes(viewerId)
    ).length;

    const participants: ConversationParticipantInfo[] = c.participantIds.map((pid) => {
      const u = usersMap.get(pid);
      return {
        id: pid,
        name: u?.name || 'Campus Member',
        department: u?.department || 'Sathyabama Institute',
        role: u?.role || 'student',
        online: isUserOnline(pid),
      };
    });

    const otherParticipant =
      c.conversationType === 'GROUP'
        ? {
            id: c.id,
            name: c.title || `Group: ${item?.title || 'Campus Item'}`,
            department: `${participants.length} participants`,
            role: 'student' as const,
            online: participants.some((p) => p.id !== viewerId && p.online),
          }
        : participants.find((p) => p.id !== viewerId) ||
          participants[0] || {
            id: viewerId,
            name: 'Campus Member',
            department: 'Sathyabama Institute',
            role: 'student' as const,
            online: false,
          };

    const lastMsgSender = lastMsg ? usersMap.get(lastMsg.senderId) : undefined;

    return {
      id: c.id,
      conversationId: c.conversationId || c.id,
      itemId: c.itemId,
      itemTitle: item?.title || 'Campus Item',
      itemReportId: item?.reportId || '',
      itemType: c.itemType || item?.type || 'found',
      itemStatus: item?.status || 'Approved',
      itemOwnerId: item?.ownerId || '',
      conversationType: c.conversationType || 'PRIVATE',
      title: c.title,
      status: c.status || 'ACTIVE',
      createdBy: c.createdBy || c.participantIds[0] || '',
      participants,
      participantCount: participants.length,
      blockedBy: Array.isArray(c.blockedBy) ? c.blockedBy : [],
      allowInterestedToJoin: Boolean(c.allowInterestedToJoin),
      otherParticipant,
      lastMessage: lastMsg
        ? {
            id: lastMsg.id,
            content:
              lastMsg.content ||
              (lastMsg.attachmentUrls && lastMsg.attachmentUrls.length > 0
                ? `[${lastMsg.attachmentUrls.length} attachment]`
                : ''),
            senderId: lastMsg.senderId,
            senderName: lastMsgSender?.name || 'Campus Member',
            attachmentUrls: lastMsg.attachmentUrls || [],
            createdAt: lastMsg.createdAt,
          }
        : undefined,
      unreadCount,
      lastMessageAt: c.lastMessageAt,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt || c.lastMessageAt,
    };
  }

  async function isUserEligibleForItemGroup(
    userId: string,
    userRole: 'student' | 'admin',
    item: StoredItem,
    groupConv: StoredConversation,
    itemConvs: StoredConversation[],
    itemClaims: StoredClaim[]
  ): Promise<boolean> {
    if (userRole === 'admin' || item.ownerId === userId) return true;
    if (groupConv.participantIds.includes(userId)) return true;
    if ((groupConv.invitedUserIds || []).includes(userId)) return true;
    if (groupConv.allowInterestedToJoin) {
      const hasClaim = itemClaims.some((c) => c.claimantId === userId);
      const hasPrivateChat = itemConvs.some(
        (c) => (c.conversationType || 'PRIVATE') === 'PRIVATE' && c.participantIds.includes(userId)
      );
      if (hasClaim || hasPrivateChat) return true;
    }
    return false;
  }

  app.get('/api/items/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const itemId = String(req.params.id);
      const item = await db.findItemById(itemId);
      if (!item) {
        res.status(404).json({ error: 'Item report not found.' });
        return;
      }

      const [allItems, allClaims, itemConvs, usersMap] = await Promise.all([
        db.getItems(),
        db.getClaims(),
        db.getConversationsForItem(item.id),
        getUsersMap(),
      ]);

      const matches = findMatchesForItem(item, allItems, usersMap, 25);
      const itemClaims = allClaims.filter((c) => c.itemId === item.id);

      const relevantClaims = itemClaims
        .filter((c) => {
          if (user.role === 'admin' || item.ownerId === user.id || c.claimantId === user.id) {
            return true;
          }
          return false;
        })
        .map((c) => {
          const claimant = usersMap.get(c.claimantId);
          const finder = usersMap.get(c.finderId);
          return {
            ...c,
            claimantName: claimant?.name || 'Student',
            claimantDepartment: claimant?.department || 'Sathyabama Institute',
            finderName: finder?.name || 'Campus Member',
          };
        });

      const itemsMap = new Map([[item.id, item]]);
      const myItemConvs = itemConvs.filter((c) => c.participantIds.includes(user.id));
      const itemConversations = await Promise.all(
        myItemConvs.map((c) => buildConversationSummary(c, user.id, itemsMap, usersMap))
      );

      const groupConv = itemConvs.find((c) => c.conversationType === 'GROUP');
      let groupDiscussion: ItemGroupDiscussionInfo;
      if (groupConv) {
        const isParticipant = groupConv.participantIds.includes(user.id);
        const eligible = await isUserEligibleForItemGroup(
          user.id,
          user.role,
          item,
          groupConv,
          itemConvs,
          itemClaims
        );
        groupDiscussion = {
          exists: true,
          conversationId: isParticipant || eligible ? groupConv.id : undefined,
          title: groupConv.title || `Discussion: ${item.title}`,
          participantCount: groupConv.participantIds.length,
          isParticipant,
          canJoin: !isParticipant && eligible && groupConv.status === 'ACTIVE',
          canCreate: false,
        };
      } else {
        groupDiscussion = {
          exists: false,
          participantCount: 0,
          isParticipant: false,
          canJoin: false,
          canCreate: item.ownerId === user.id || user.role === 'admin',
        };
      }

      res.json({
        item: toCampusItem(item, usersMap),
        matches,
        claims: relevantClaims,
        itemConversations,
        groupDiscussion,
      });
    } catch {
      res.status(500).json({ error: 'Failed to load item details.' });
    }
  });

  app.post('/api/items', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const {
        type,
        title,
        category,
        description,
        color,
        brand,
        dateOccurred,
        locationName,
        zoneId,
        lat,
        lng,
        imageUrl,
      } = req.body || {};

      if (type !== 'lost' && type !== 'found') {
        res.status(400).json({ error: 'Report type must be "lost" or "found".' });
        return;
      }
      if (!isNonEmptyString(title, 120)) {
        res.status(400).json({ error: 'Item name is required (max 120 characters).' });
        return;
      }
      if (!isNonEmptyString(category, 80) || !ITEM_CATEGORIES.includes(category as any)) {
        res.status(400).json({ error: 'Please select a valid item category.' });
        return;
      }
      if (!isNonEmptyString(description, 1500)) {
        res.status(400).json({ error: 'Description is required (max 1500 characters).' });
        return;
      }
      if (!isNonEmptyString(color, 50)) {
        res.status(400).json({ error: 'Item color is required.' });
        return;
      }
      if (!isNonEmptyString(dateOccurred, 30)) {
        res.status(400).json({ error: 'Date is required.' });
        return;
      }
      if (!isNonEmptyString(locationName, 160)) {
        res.status(400).json({ error: 'Campus location is required.' });
        return;
      }

      const numLat = Number(lat);
      const numLng = Number(lng);
      const validLat = Number.isFinite(numLat) && numLat >= -90 && numLat <= 90 ? numLat : SATHYABAMA_CENTER.lat;
      const validLng = Number.isFinite(numLng) && numLng >= -180 && numLng <= 180 ? numLng : SATHYABAMA_CENTER.lng;

      // Validate imageUrl (must be empty, local /uploads/, or https://)
      let safeImageUrl = '';
      if (typeof imageUrl === 'string' && imageUrl.trim()) {
        const trimmedImg = imageUrl.trim();
        if (trimmedImg.startsWith('/uploads/') || trimmedImg.startsWith('https://')) {
          safeImageUrl = trimmedImg;
        } else {
          res.status(400).json({ error: 'Invalid image URL format.' });
          return;
        }
      }

      const settings = await db.getSettings();
      const initialStatus: ItemStatus = settings.requireAdminApprovalForPosts ? 'Pending' : 'Approved';
      const now = new Date().toISOString();
      const reportCode = crypto.randomBytes(3).toString('hex').toUpperCase();
      const reportId = `SCR-${type === 'lost' ? 'L' : 'F'}-${reportCode}`;

      const newItem: StoredItem = {
        id: crypto.randomUUID(),
        reportId,
        type,
        title: title.trim(),
        category,
        description: description.trim(),
        color: color.trim(),
        brand: typeof brand === 'string' ? brand.trim().slice(0, 80) : '',
        dateOccurred: dateOccurred.trim(),
        locationName: locationName.trim(),
        zoneId: typeof zoneId === 'string' && zoneId.trim() ? zoneId.trim() : 'zone-central',
        lat: validLat,
        lng: validLng,
        imageUrl: safeImageUrl,
        status: initialStatus,
        ownerId: user.id,
        createdAt: now,
        updatedAt: now,
      };

      await db.createItem(newItem);

      const [allItems, usersMap] = await Promise.all([db.getItems(), getUsersMap()]);
      const matches = findMatchesForItem(newItem, allItems, usersMap, 40);

      // Notify owners of strong matching opposite-type reports
      for (const m of matches.slice(0, 3)) {
        await pushNotification(m.oppositeItem.ownerId, {
          type: 'match',
          title: `Potential Match (${m.score}%)`,
          message: `A newly reported ${newItem.type} item "${newItem.title}" matches your report "${m.oppositeItem.title}".`,
          linkTab: 'explore',
          linkEntityId: newItem.id,
        });
      }

      res.status(201).json({
        item: toCampusItem(newItem, usersMap),
        matchesCount: matches.length,
      });
    } catch {
      res.status(500).json({ error: 'Failed to create item report.' });
    }
  });

  // MANDATORY OWNER-ONLY EDIT
  app.put('/api/items/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const itemId = String(req.params.id);
      const existing = await db.findItemById(itemId);
      if (!existing) {
        res.status(404).json({ error: 'Report not found.' });
        return;
      }
      if (existing.ownerId !== user.id) {
        res.status(403).json({ error: 'Only the creator of this report can edit it.' });
        return;
      }

      const {
        title,
        category,
        description,
        color,
        brand,
        dateOccurred,
        locationName,
        zoneId,
        lat,
        lng,
        imageUrl,
      } = req.body || {};

      if (!isNonEmptyString(title, 120)) {
        res.status(400).json({ error: 'Item name is required.' });
        return;
      }
      if (!isNonEmptyString(category, 80) || !ITEM_CATEGORIES.includes(category as any)) {
        res.status(400).json({ error: 'Invalid category.' });
        return;
      }
      if (!isNonEmptyString(description, 1500)) {
        res.status(400).json({ error: 'Description is required.' });
        return;
      }
      if (!isNonEmptyString(color, 50)) {
        res.status(400).json({ error: 'Color is required.' });
        return;
      }
      if (!isNonEmptyString(dateOccurred, 30) || !isNonEmptyString(locationName, 160)) {
        res.status(400).json({ error: 'Date and location are required.' });
        return;
      }

      let safeImageUrl = existing.imageUrl;
      if (typeof imageUrl === 'string') {
        const trimmedImg = imageUrl.trim();
        if (trimmedImg === '' || trimmedImg.startsWith('/uploads/') || trimmedImg.startsWith('https://')) {
          safeImageUrl = trimmedImg;
        }
      }

      const numLat = Number(lat);
      const numLng = Number(lng);

      const updated = await db.updateItem(existing.id, {
        title: title.trim(),
        category,
        description: description.trim(),
        color: color.trim(),
        brand: typeof brand === 'string' ? brand.trim().slice(0, 80) : '',
        dateOccurred: dateOccurred.trim(),
        locationName: locationName.trim(),
        zoneId: typeof zoneId === 'string' && zoneId.trim() ? zoneId.trim() : existing.zoneId,
        lat: Number.isFinite(numLat) ? numLat : existing.lat,
        lng: Number.isFinite(numLng) ? numLng : existing.lng,
        imageUrl: safeImageUrl,
        updatedAt: new Date().toISOString(),
      });

      const usersMap = await getUsersMap();
      res.json({ item: toCampusItem(updated!, usersMap) });
    } catch {
      res.status(500).json({ error: 'Failed to update report.' });
    }
  });

  // MANDATORY OWNER-ONLY CLOSE REPORT
  app.patch('/api/items/:id/close', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const itemId = String(req.params.id);
      const existing = await db.findItemById(itemId);
      if (!existing) {
        res.status(404).json({ error: 'Report not found.' });
        return;
      }
      if (existing.ownerId !== user.id) {
        res.status(403).json({ error: 'Only the creator of this report can close it.' });
        return;
      }
      const updated = await db.updateItem(existing.id, {
        status: 'Closed',
        updatedAt: new Date().toISOString(),
      });
      const usersMap = await getUsersMap();
      res.json({ item: toCampusItem(updated!, usersMap) });
    } catch {
      res.status(500).json({ error: 'Failed to close report.' });
    }
  });

  // MANDATORY OWNER-ONLY DELETE REPORT
  app.delete('/api/items/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const itemId = String(req.params.id);
      const existing = await db.findItemById(itemId);
      if (!existing) {
        res.status(404).json({ error: 'Report not found.' });
        return;
      }
      if (existing.ownerId !== user.id) {
        res.status(403).json({ error: 'Only the creator of this report can delete it.' });
        return;
      }
      await db.deleteItem(existing.id);
      res.json({ ok: true, id: existing.id });
    } catch {
      res.status(500).json({ error: 'Failed to delete report.' });
    }
  });

  // --- AI MATCHING ---
  app.get('/api/matches', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const [allItems, usersMap] = await Promise.all([db.getItems(), getUsersMap()]);
      const matches = findAllMatchesForUser(req.authUser!.id, allItems, usersMap);
      res.json({ matches });
    } catch {
      res.status(500).json({ error: 'Failed to compute matches.' });
    }
  });

  app.post('/api/matches/ai-analyze', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { itemId, oppositeItemId } = req.body || {};
      if (!isNonEmptyString(itemId) || !isNonEmptyString(oppositeItemId)) {
        res.status(400).json({ error: 'Both item IDs are required.' });
        return;
      }
      const [itemA, itemB] = await Promise.all([
        db.findItemById(itemId),
        db.findItemById(oppositeItemId),
      ]);
      if (!itemA || !itemB) {
        res.status(404).json({ error: 'One or both items were not found.' });
        return;
      }
      const insight = await generateGeminiMatchInsight(itemA, itemB);
      res.json({ insight });
    } catch (err: any) {
      res.status(503).json({
        error: err?.message || 'AI verification assistant is currently unavailable.',
      });
    }
  });

  // --- ITEM CLAIMS & RECOVERY WORKFLOW ---
  app.get('/api/claims', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const [allClaims, allItems, usersMap] = await Promise.all([
        db.getClaims(),
        db.getItems(),
        getUsersMap(),
      ]);
      const itemsMap = new Map(allItems.map((i) => [i.id, i]));

      const myClaims = allClaims
        .filter((c) => c.claimantId === user.id || c.finderId === user.id)
        .map((c) => {
          const item = itemsMap.get(c.itemId);
          const claimant = usersMap.get(c.claimantId);
          const finder = usersMap.get(c.finderId);
          return {
            ...c,
            itemTitle: item?.title || 'Item Report',
            itemReportId: item?.reportId || '',
            itemType: item?.type,
            claimantName: claimant?.name || 'Student',
            claimantDepartment: claimant?.department || 'Sathyabama Institute',
            finderName: finder?.name || 'Campus Member',
          };
        });

      res.json({ claims: myClaims });
    } catch {
      res.status(500).json({ error: 'Failed to load claims.' });
    }
  });

  app.post('/api/claims', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { itemId, verificationDetails, proofLocation } = req.body || {};

      if (!isNonEmptyString(itemId)) {
        res.status(400).json({ error: 'Item ID is required.' });
        return;
      }
      if (!isNonEmptyString(verificationDetails, 1200)) {
        res.status(400).json({
          error: 'Please describe identifying details (unique marks, contents, serial info) to verify ownership.',
        });
        return;
      }

      const item = await db.findItemById(itemId);
      if (!item) {
        res.status(404).json({ error: 'Item report not found.' });
        return;
      }
      if (item.ownerId === user.id) {
        res.status(400).json({ error: 'You cannot submit an ownership claim on your own report.' });
        return;
      }
      if (item.status === 'Recovered' || item.status === 'Closed') {
        res.status(400).json({ error: `This report is already marked as ${item.status}.` });
        return;
      }

      const existingClaims = await db.getClaims();
      const duplicate = existingClaims.find(
        (c) =>
          c.itemId === item.id &&
          c.claimantId === user.id &&
          c.status !== 'Rejected'
      );
      if (duplicate) {
        res.status(409).json({ error: 'You already have an active claim for this item.' });
        return;
      }

      const now = new Date().toISOString();
      const claim: StoredClaim = {
        id: crypto.randomUUID(),
        itemId: item.id,
        claimantId: user.id,
        finderId: item.ownerId,
        verificationDetails: verificationDetails.trim(),
        proofLocation: typeof proofLocation === 'string' ? proofLocation.trim().slice(0, 200) : '',
        status: 'Pending',
        createdAt: now,
        updatedAt: now,
      };

      await db.createClaim(claim);
      await db.updateItem(item.id, { status: 'Claim Requested', updatedAt: now });

      await pushNotification(item.ownerId, {
        type: 'claim',
        title: 'New Ownership Claim',
        message: `${user.name} submitted an ownership claim for "${item.title}" (${item.reportId}).`,
        linkTab: 'my-reports',
        linkEntityId: item.id,
      });

      res.status(201).json({
        claim: {
          ...claim,
          claimantName: user.name,
          claimantDepartment: user.department,
        },
      });
    } catch {
      res.status(500).json({ error: 'Failed to submit ownership claim.' });
    }
  });

  app.patch('/api/claims/:id/status', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const claimId = String(req.params.id);
      const { status, adminNote } = req.body || {};

      const validStatuses: ClaimStatus[] = [
        'Pending',
        'Under Verification',
        'Approved',
        'Rejected',
        'Recovered',
      ];
      if (!validStatuses.includes(status)) {
        res.status(400).json({ error: 'Invalid claim status.' });
        return;
      }

      const claim = await db.findClaimById(claimId);
      if (!claim) {
        res.status(404).json({ error: 'Claim not found.' });
        return;
      }

      const item = await db.findItemById(claim.itemId);
      if (!item) {
        res.status(404).json({ error: 'Associated item not found.' });
        return;
      }

      // Only the item reporter (finder/owner) or an admin can update claim workflow state
      if (item.ownerId !== user.id && user.role !== 'admin') {
        res.status(403).json({ error: 'Only the item reporter or an administrator can verify claims.' });
        return;
      }

      const now = new Date().toISOString();
      const updatedClaim = await db.updateClaim(claim.id, {
        status,
        adminNote: typeof adminNote === 'string' ? adminNote.trim().slice(0, 300) : claim.adminNote,
        updatedAt: now,
      });

      let nextItemStatus: ItemStatus = item.status;
      if (status === 'Under Verification') nextItemStatus = 'Under Verification';
      if (status === 'Approved') nextItemStatus = 'Under Verification';
      if (status === 'Recovered') nextItemStatus = 'Recovered';
      if (status === 'Rejected') nextItemStatus = 'Approved';

      await db.updateItem(item.id, { status: nextItemStatus, updatedAt: now });

      await pushNotification(claim.claimantId, {
        type: 'status',
        title: `Claim ${status}`,
        message: `Your claim for "${item.title}" (${item.reportId}) is now marked: ${status}.`,
        linkTab: 'explore',
        linkEntityId: item.id,
      });

      res.json({ claim: updatedClaim, itemStatus: nextItemStatus });
    } catch {
      res.status(500).json({ error: 'Failed to update claim status.' });
    }
  });

  // --- REAL-TIME CONVERSATIONS & MULTI-USER ITEM MESSAGING ---
  app.get('/api/conversations', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const [convs, allItems, usersMap] = await Promise.all([
        db.getConversationsForUser(user.id),
        db.getItems(),
        getUsersMap(),
      ]);
      const itemsMap = new Map(allItems.map((i) => [i.id, i]));

      let summaries = await Promise.all(
        convs.map((c) => buildConversationSummary(c, user.id, itemsMap, usersMap))
      );

      const typeFilter = typeof req.query.type === 'string' ? req.query.type.toUpperCase() : '';
      if (typeFilter === 'PRIVATE' || typeFilter === 'GROUP') {
        summaries = summaries.filter((s) => s.conversationType === typeFilter);
      }

      const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
      if (search) {
        summaries = summaries.filter(
          (s) =>
            s.itemTitle.toLowerCase().includes(search) ||
            s.itemReportId.toLowerCase().includes(search) ||
            s.otherParticipant.name.toLowerCase().includes(search) ||
            (s.title || '').toLowerCase().includes(search) ||
            (s.lastMessage?.content || '').toLowerCase().includes(search)
        );
      }

      res.json({
        conversations: summaries,
        onlineUserIds: getOnlineUserIds(),
      });
    } catch {
      res.status(500).json({ error: 'Failed to load conversations.' });
    }
  });

  // Create or open 1-to-1 PRIVATE conversation for an item (prevents duplicates per item + user pair)
  app.post('/api/conversations', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const { itemId, recipientId } = req.body || {};
      if (!isNonEmptyString(itemId)) {
        res.status(400).json({ error: 'Item ID is required.' });
        return;
      }
      const item = await db.findItemById(itemId);
      if (!item) {
        res.status(404).json({ error: 'Item report not found.' });
        return;
      }

      const targetUserId = isNonEmptyString(recipientId) ? recipientId.trim() : item.ownerId;
      if (targetUserId === user.id) {
        res.status(400).json({ error: 'You cannot start a private conversation with yourself.' });
        return;
      }

      const recipient = await db.findUserById(targetUserId);
      if (!recipient) {
        res.status(404).json({ error: 'Recipient not found.' });
        return;
      }

      let conv = await db.findPrivateConversationByItemAndUsers(item.id, user.id, targetUserId);
      let created = false;
      if (!conv) {
        const now = new Date().toISOString();
        const convId = crypto.randomUUID();
        conv = await db.createConversation({
          id: convId,
          conversationId: convId,
          itemId: item.id,
          itemType: item.type,
          conversationType: 'PRIVATE',
          participantIds: [user.id, targetUserId],
          invitedUserIds: [],
          blockedBy: [],
          status: 'ACTIVE',
          createdBy: user.id,
          lastMessageAt: now,
          createdAt: now,
          updatedAt: now,
        });
        created = true;
      }

      res.status(created ? 201 : 200).json({ conversationId: conv.id, created });
    } catch {
      res.status(500).json({ error: 'Failed to open conversation.' });
    }
  });

  // Create or get authorized GROUP discussion for an item (only item owner or admin)
  app.post(
    '/api/conversations/group',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const user = req.authUser!;
        const { itemId, title, participantIds, allowInterestedToJoin } = req.body || {};
        if (!isNonEmptyString(itemId)) {
          res.status(400).json({ error: 'Item ID is required.' });
          return;
        }
        const item = await db.findItemById(itemId);
        if (!item) {
          res.status(404).json({ error: 'Item report not found.' });
          return;
        }
        if (item.ownerId !== user.id && user.role !== 'admin') {
          res.status(403).json({
            error: 'Only the item reporter or an administrator can create an item group discussion.',
          });
          return;
        }

        const usersMap = await getUsersMap();
        const verifiedInvitees: string[] = [];
        if (Array.isArray(participantIds)) {
          for (const rawId of participantIds) {
            if (typeof rawId === 'string' && rawId !== user.id && usersMap.has(rawId)) {
              if (!verifiedInvitees.includes(rawId)) verifiedInvitees.push(rawId);
            }
          }
        }

        const existingGroup = await db.findGroupConversationByItem(item.id);
        const now = new Date().toISOString();

        if (existingGroup) {
          const mergedParticipants = Array.from(
            new Set([...existingGroup.participantIds, user.id, ...verifiedInvitees])
          );
          const mergedInvited = Array.from(
            new Set([...(existingGroup.invitedUserIds || []), ...verifiedInvitees])
          );
          await db.updateConversation(existingGroup.id, {
            participantIds: mergedParticipants,
            invitedUserIds: mergedInvited,
            allowInterestedToJoin:
              typeof allowInterestedToJoin === 'boolean'
                ? allowInterestedToJoin
                : existingGroup.allowInterestedToJoin,
            updatedAt: now,
          });
          for (const pid of verifiedInvitees) {
            if (!existingGroup.participantIds.includes(pid)) {
              emitToUser(pid, 'conversation:updated', { conversationId: existingGroup.id });
              await pushNotification(pid, {
                type: 'message',
                title: 'Added to Item Discussion',
                message: `${user.name} added you to the group discussion for "${item.title}" (${item.reportId}).`,
                linkTab: 'messages',
                linkEntityId: existingGroup.id,
              });
            }
          }
          res.status(200).json({ conversationId: existingGroup.id, created: false });
          return;
        }

        const convId = crypto.randomUUID();
        const initialParticipants = Array.from(new Set([user.id, ...verifiedInvitees]));
        const groupTitle = isNonEmptyString(title, 100)
          ? title.trim()
          : `Discussion: ${item.title}`;

        const createdGroup = await db.createConversation({
          id: convId,
          conversationId: convId,
          itemId: item.id,
          itemType: item.type,
          conversationType: 'GROUP',
          title: groupTitle,
          participantIds: initialParticipants,
          invitedUserIds: verifiedInvitees,
          allowInterestedToJoin: Boolean(allowInterestedToJoin),
          blockedBy: [],
          status: 'ACTIVE',
          createdBy: user.id,
          lastMessageAt: now,
          createdAt: now,
          updatedAt: now,
        });

        for (const pid of verifiedInvitees) {
          emitToUser(pid, 'conversation:updated', { conversationId: createdGroup.id });
          await pushNotification(pid, {
            type: 'message',
            title: 'Invited to Item Discussion',
            message: `${user.name} created a group discussion for "${item.title}" (${item.reportId}).`,
            linkTab: 'messages',
            linkEntityId: createdGroup.id,
          });
        }

        res.status(201).json({ conversationId: createdGroup.id, created: true });
      } catch {
        res.status(500).json({ error: 'Failed to create group discussion.' });
      }
    }
  );

  // Eligible contacts for an item's group discussion (interested finders/claimants/matched owners)
  app.get(
    '/api/conversations/:id/eligible-users',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const user = req.authUser!;
        const convId = String(req.params.id);
        const conv = await db.findConversationById(convId);
        if (!conv || conv.conversationType !== 'GROUP') {
          res.status(404).json({ error: 'Group conversation not found.' });
          return;
        }
        const item = await db.findItemById(conv.itemId);
        if (!item) {
          res.status(404).json({ error: 'Associated item not found.' });
          return;
        }
        if (conv.createdBy !== user.id && item.ownerId !== user.id && user.role !== 'admin') {
          res.status(403).json({ error: 'Only the group creator can view invite candidates.' });
          return;
        }

        const [itemConvs, allClaims, allItems, usersMap] = await Promise.all([
          db.getConversationsForItem(item.id),
          db.getClaims(),
          db.getItems(),
          getUsersMap(),
        ]);

        const candidateIds = new Set<string>();
        for (const c of itemConvs) {
          for (const pid of c.participantIds) candidateIds.add(pid);
        }
        for (const cl of allClaims) {
          if (cl.itemId === item.id) candidateIds.add(cl.claimantId);
        }
        const matches = findMatchesForItem(item, allItems, usersMap, 25);
        for (const m of matches) {
          candidateIds.add(m.oppositeItem.ownerId);
        }

        const eligible = [...candidateIds]
          .filter((uid) => !conv.participantIds.includes(uid) && usersMap.has(uid))
          .map((uid) => {
            const u = usersMap.get(uid)!;
            return {
              id: u.id,
              name: u.name,
              department: u.department,
              role: u.role,
            };
          });

        res.json({ eligibleUsers: eligible });
      } catch {
        res.status(500).json({ error: 'Failed to load eligible users.' });
      }
    }
  );

  // Invite eligible users to group conversation
  app.post(
    '/api/conversations/:id/invite',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const user = req.authUser!;
        const convId = String(req.params.id);
        const { userIds } = req.body || {};

        const conv = await db.findConversationById(convId);
        if (!conv || conv.conversationType !== 'GROUP') {
          res.status(404).json({ error: 'Group conversation not found.' });
          return;
        }
        const item = await db.findItemById(conv.itemId);
        if (!item) {
          res.status(404).json({ error: 'Associated item not found.' });
          return;
        }
        if (conv.createdBy !== user.id && item.ownerId !== user.id && user.role !== 'admin') {
          res.status(403).json({ error: 'Only the group creator can invite participants.' });
          return;
        }
        if (conv.status !== 'ACTIVE') {
          res.status(403).json({ error: 'Cannot invite participants to an inactive conversation.' });
          return;
        }

        const usersMap = await getUsersMap();
        const validIds = Array.isArray(userIds)
          ? userIds.filter((uid): uid is string => typeof uid === 'string' && usersMap.has(uid))
          : [];
        if (validIds.length === 0) {
          res.status(400).json({ error: 'Select at least one valid user to invite.' });
          return;
        }

        const updatedParticipants = Array.from(new Set([...conv.participantIds, ...validIds]));
        const updatedInvited = Array.from(
          new Set([...(conv.invitedUserIds || []), ...validIds])
        );
        await db.updateConversation(conv.id, {
          participantIds: updatedParticipants,
          invitedUserIds: updatedInvited,
          updatedAt: new Date().toISOString(),
        });

        for (const pid of validIds) {
          if (!conv.participantIds.includes(pid)) {
            emitToUser(pid, 'conversation:updated', { conversationId: conv.id });
            await pushNotification(pid, {
              type: 'message',
              title: 'Added to Item Discussion',
              message: `${user.name} added you to the discussion for "${item.title}" (${item.reportId}).`,
              linkTab: 'messages',
              linkEntityId: conv.id,
            });
          }
        }

        res.json({ ok: true, participantCount: updatedParticipants.length });
      } catch {
        res.status(500).json({ error: 'Failed to invite participants.' });
      }
    }
  );

  // Join an authorized item group conversation
  app.post(
    '/api/conversations/:id/join',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const user = req.authUser!;
        const convId = String(req.params.id);
        const conv = await db.findConversationById(convId);
        if (!conv || conv.conversationType !== 'GROUP') {
          res.status(404).json({ error: 'Group conversation not found.' });
          return;
        }
        if (conv.status !== 'ACTIVE') {
          res.status(403).json({ error: 'This group conversation is not active.' });
          return;
        }

        const item = await db.findItemById(conv.itemId);
        if (!item) {
          res.status(404).json({ error: 'Associated item not found.' });
          return;
        }

        const [itemConvs, allClaims] = await Promise.all([
          db.getConversationsForItem(item.id),
          db.getClaims(),
        ]);
        const itemClaims = allClaims.filter((c) => c.itemId === item.id);

        const eligible = await isUserEligibleForItemGroup(
          user.id,
          user.role,
          item,
          conv,
          itemConvs,
          itemClaims
        );
        if (!eligible) {
          res.status(403).json({
            error: 'You are not authorized to join this item discussion.',
          });
          return;
        }

        if (!conv.participantIds.includes(user.id)) {
          const updated = Array.from(new Set([...conv.participantIds, user.id]));
          await db.updateConversation(conv.id, {
            participantIds: updated,
            updatedAt: new Date().toISOString(),
          });
          for (const pid of updated) {
            emitToUser(pid, 'conversation:updated', { conversationId: conv.id });
          }
        }

        res.json({ conversationId: conv.id, joined: true });
      } catch {
        res.status(500).json({ error: 'Failed to join item discussion.' });
      }
    }
  );

  // Leave a group conversation (preserves message history)
  app.post(
    '/api/conversations/:id/leave',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const user = req.authUser!;
        const convId = String(req.params.id);
        const conv = await db.findConversationById(convId);
        if (!conv || conv.conversationType !== 'GROUP') {
          res.status(404).json({ error: 'Group conversation not found.' });
          return;
        }
        if (!conv.participantIds.includes(user.id)) {
          res.status(403).json({ error: 'You are not a participant in this group.' });
          return;
        }
        const remaining = conv.participantIds.filter((pid) => pid !== user.id);
        await db.updateConversation(conv.id, {
          participantIds: remaining,
          updatedAt: new Date().toISOString(),
        });
        for (const pid of remaining) {
          emitToUser(pid, 'conversation:updated', { conversationId: conv.id });
        }
        res.json({ ok: true });
      } catch {
        res.status(500).json({ error: 'Failed to leave group conversation.' });
      }
    }
  );

  // Block / Unblock a private conversation
  app.post(
    '/api/conversations/:id/block',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const user = req.authUser!;
        const convId = String(req.params.id);
        const conv = await db.findConversationById(convId);
        if (!conv || !conv.participantIds.includes(user.id)) {
          res.status(403).json({ error: 'Unauthorized conversation access.' });
          return;
        }
        if (conv.conversationType !== 'PRIVATE') {
          res.status(400).json({ error: 'Blocking applies to private conversations. Use Leave Group or Report Abuse for groups.' });
          return;
        }

        const currentBlocked = Array.isArray(conv.blockedBy) ? conv.blockedBy : [];
        const isAlreadyBlocked = currentBlocked.includes(user.id);
        const nextBlocked = isAlreadyBlocked
          ? currentBlocked.filter((id) => id !== user.id)
          : [...currentBlocked, user.id];

        const nextStatus =
          conv.status === 'MODERATED'
            ? 'MODERATED'
            : nextBlocked.length > 0
            ? 'BLOCKED'
            : 'ACTIVE';

        await db.updateConversation(conv.id, {
          blockedBy: nextBlocked,
          status: nextStatus,
          updatedAt: new Date().toISOString(),
        });

        for (const pid of conv.participantIds) {
          emitToUser(pid, 'conversation:updated', { conversationId: conv.id });
        }

        res.json({ blocked: !isAlreadyBlocked, status: nextStatus });
      } catch {
        res.status(500).json({ error: 'Failed to update block status.' });
      }
    }
  );

  // Report abusive conversation for admin moderation
  app.post(
    '/api/conversations/:id/report',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const user = req.authUser!;
        const convId = String(req.params.id);
        const { reason, details } = req.body || {};

        const conv = await db.findConversationById(convId);
        if (!conv || !conv.participantIds.includes(user.id)) {
          res.status(403).json({ error: 'Unauthorized conversation access.' });
          return;
        }
        if (!isNonEmptyString(reason, 120)) {
          res.status(400).json({ error: 'Please provide a reason for reporting.' });
          return;
        }

        const now = new Date().toISOString();
        const report: StoredConversationReport = {
          id: crypto.randomUUID(),
          conversationId: conv.id,
          itemId: conv.itemId,
          reportedByUserId: user.id,
          reason: reason.trim(),
          details: typeof details === 'string' ? details.trim().slice(0, 1000) : '',
          status: 'Pending',
          createdAt: now,
          updatedAt: now,
        };
        await db.createConversationReport(report);

        // Notify administrators
        const users = await db.getUsers();
        for (const u of users) {
          if (u.role === 'admin') {
            await pushNotification(u.id, {
              type: 'moderation',
              title: 'Conversation Abuse Report',
              message: `${user.name} reported a conversation for "${report.reason}".`,
              linkTab: 'admin',
              linkEntityId: report.id,
            });
          }
        }

        res.status(201).json({ report });
      } catch {
        res.status(500).json({ error: 'Failed to submit abuse report.' });
      }
    }
  );

  app.get(
    '/api/conversations/:id/messages',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const user = req.authUser!;
        const convId = String(req.params.id);
        const conv = await db.findConversationById(convId);
        if (!conv || !conv.participantIds.includes(user.id)) {
          res.status(403).json({ error: 'You do not have access to this conversation.' });
          return;
        }

        const readIds = await db.markMessagesRead(conv.id, user.id);
        if (readIds.length > 0) {
          emitToConversation(conv.id, 'message:read_ack', {
            conversationId: conv.id,
            readerId: user.id,
            messageIds: readIds,
          });
        }

        const [msgs, usersMap] = await Promise.all([
          db.getMessagesByConversation(conv.id),
          getUsersMap(),
        ]);

        const enriched = msgs.map((m) => ({
          ...m,
          messageId: m.messageId || m.id,
          message: m.content,
          attachmentUrls: Array.isArray(m.attachmentUrls) ? m.attachmentUrls : [],
          senderName: usersMap.get(m.senderId)?.name || 'Campus Member',
        }));

        res.json({ messages: enriched });
      } catch {
        res.status(500).json({ error: 'Failed to load messages.' });
      }
    }
  );

  app.post(
    '/api/conversations/:id/messages',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const user = req.authUser!;
        const convId = String(req.params.id);

        if (!checkMessageRateLimit(user.id)) {
          res.status(429).json({ error: 'Too many messages sent quickly. Please wait a moment.' });
          return;
        }

        const { content, attachmentUrls: rawAttachments } = req.body || {};
        const attachmentUrls = sanitizeAttachmentUrls(rawAttachments);
        const hasText = isNonEmptyString(content, 2000);
        if (!hasText && attachmentUrls.length === 0) {
          res.status(400).json({ error: 'Message text or attachment is required.' });
          return;
        }

        const conv = await db.findConversationById(convId);
        if (!conv || !conv.participantIds.includes(user.id)) {
          res.status(403).json({ error: 'Unauthorized conversation access.' });
          return;
        }
        if (conv.status === 'MODERATED') {
          res.status(403).json({ error: 'This conversation has been frozen by an administrator.' });
          return;
        }
        if (conv.status === 'BLOCKED' || (conv.blockedBy && conv.blockedBy.length > 0)) {
          res.status(403).json({ error: 'Messaging is disabled because this conversation is blocked.' });
          return;
        }

        const textContent = hasText ? content.trim() : '';
        const now = new Date().toISOString();
        const msgId = crypto.randomUUID();
        const msg = await db.createMessage({
          id: msgId,
          messageId: msgId,
          conversationId: conv.id,
          senderId: user.id,
          content: textContent,
          attachmentUrls,
          readBy: [user.id],
          createdAt: now,
        });

        const lastSnippet =
          textContent ||
          `[${attachmentUrls.length} attachment${attachmentUrls.length > 1 ? 's' : ''}]`;
        await db.updateConversationTimestamp(conv.id, now, {
          id: msg.id,
          senderId: user.id,
          content: lastSnippet,
          attachmentUrls,
          createdAt: now,
        });

        const enriched = {
          ...msg,
          messageId: msg.id,
          message: msg.content,
          attachmentUrls,
          senderName: user.name,
        };
        emitToConversation(conv.id, 'message:new', enriched);

        const item = await db.findItemById(conv.itemId);
        for (const pid of conv.participantIds) {
          if (pid === user.id) continue;
          emitToUser(pid, 'conversation:updated', {
            conversationId: conv.id,
            lastMessage: enriched,
          });
          await pushNotification(pid, {
            type: 'message',
            title:
              conv.conversationType === 'GROUP'
                ? `${user.name} in ${conv.title || 'Item Discussion'}`
                : `New message from ${user.name}`,
            message: item
              ? `Regarding "${item.title}": ${lastSnippet.slice(0, 80)}`
              : lastSnippet.slice(0, 80),
            linkTab: 'messages',
            linkEntityId: conv.id,
          });
        }

        res.status(201).json({ message: enriched });
      } catch {
        res.status(500).json({ error: 'Failed to send message.' });
      }
    }
  );

  // --- NOTIFICATIONS ---
  app.get('/api/notifications', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const notifications = await db.getNotificationsForUser(req.authUser!.id);
      res.json({ notifications });
    } catch {
      res.status(500).json({ error: 'Failed to load notifications.' });
    }
  });

  app.patch(
    '/api/notifications/read',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const notificationId =
          typeof req.body?.notificationId === 'string' ? req.body.notificationId : undefined;
        await db.markNotificationsRead(req.authUser!.id, notificationId);
        res.json({ ok: true });
      } catch {
        res.status(500).json({ error: 'Failed to mark notifications read.' });
      }
    }
  );

  // --- ADMIN PANEL ROUTES ---
  app.get(
    '/api/admin/overview',
    requireAuth,
    requireAdmin,
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const [users, items, claims, zones, departments, settings, conversationReports] =
          await Promise.all([
            db.getUsers(),
            db.getItems(),
            db.getClaims(),
            db.getZones(),
            db.getDepartments(),
            db.getSettings(),
            db.getConversationReports(),
          ]);

        const usersMap = new Map(users.map((u) => [u.id, u]));
        const itemsMap = new Map(items.map((i) => [i.id, i]));

        const stats = {
          totalUsers: users.length,
          lostReports: items.filter((i) => i.type === 'lost').length,
          foundReports: items.filter((i) => i.type === 'found').length,
          pendingClaims: claims.filter(
            (c) => c.status === 'Pending' || c.status === 'Under Verification'
          ).length,
          recoveredItems: items.filter((i) => i.status === 'Recovered').length,
        };

        res.json({
          stats,
          users: users.map((u) => sanitizeUser(u, true)),
          items: items.map((i) => toCampusItem(i, usersMap)),
          claims: claims.map((c) => {
            const item = itemsMap.get(c.itemId);
            const claimant = usersMap.get(c.claimantId);
            const finder = usersMap.get(c.finderId);
            return {
              ...c,
              itemTitle: item?.title || 'Deleted Item',
              itemReportId: item?.reportId || '',
              itemType: item?.type,
              claimantName: claimant?.name || 'Student',
              claimantDepartment: claimant?.department || '',
              finderName: finder?.name || 'Campus Member',
            };
          }),
          conversationReports: conversationReports.map((r) => {
            const item = itemsMap.get(r.itemId);
            const reporter = usersMap.get(r.reportedByUserId);
            return {
              ...r,
              itemTitle: item?.title || 'Campus Item',
              itemReportId: item?.reportId || '',
              reportedByName: reporter?.name || 'Student',
            };
          }),
          zones,
          departments,
          settings,
        });
      } catch {
        res.status(500).json({ error: 'Failed to load admin overview.' });
      }
    }
  );

  app.patch(
    '/api/admin/conversation-reports/:id',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const reportId = String(req.params.id);
        const { status, adminNote, freezeConversation } = req.body || {};
        const valid = ['Pending', 'Reviewed', 'Action Taken', 'Dismissed'];
        if (!valid.includes(status)) {
          res.status(400).json({ error: 'Invalid report status.' });
          return;
        }
        const report = await db.findConversationReportById(reportId);
        if (!report) {
          res.status(404).json({ error: 'Abuse report not found.' });
          return;
        }

        const now = new Date().toISOString();
        const updated = await db.updateConversationReport(report.id, {
          status,
          adminNote: typeof adminNote === 'string' ? adminNote.trim().slice(0, 300) : report.adminNote,
          updatedAt: now,
        });

        if (freezeConversation || status === 'Action Taken') {
          const conv = await db.findConversationById(report.conversationId);
          if (conv) {
            await db.updateConversation(conv.id, {
              status: 'MODERATED',
              updatedAt: now,
            });
            for (const pid of conv.participantIds) {
              emitToUser(pid, 'conversation:updated', { conversationId: conv.id });
            }
          }
        }

        await pushNotification(report.reportedByUserId, {
          type: 'moderation',
          title: `Abuse Report ${status}`,
          message: `An administrator updated your conversation report (${status}).`,
          linkTab: 'messages',
          linkEntityId: report.conversationId,
        });

        res.json({ report: updated });
      } catch {
        res.status(500).json({ error: 'Failed to update abuse report.' });
      }
    }
  );

  app.patch(
    '/api/admin/items/:id/moderate',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const itemId = String(req.params.id);
        const { status, moderationNote } = req.body || {};
        const validStatuses: ItemStatus[] = [
          'Pending',
          'Approved',
          'Claim Requested',
          'Under Verification',
          'Recovered',
          'Closed',
        ];
        if (!validStatuses.includes(status)) {
          res.status(400).json({ error: 'Invalid status.' });
          return;
        }
        const item = await db.findItemById(itemId);
        if (!item) {
          res.status(404).json({ error: 'Item not found.' });
          return;
        }

        const updated = await db.updateItem(item.id, {
          status,
          moderationNote:
            typeof moderationNote === 'string' ? moderationNote.trim().slice(0, 300) : undefined,
          updatedAt: new Date().toISOString(),
        });

        await pushNotification(item.ownerId, {
          type: 'moderation',
          title: `Report ${status} by Admin`,
          message: moderationNote
            ? `"${item.title}" (${item.reportId}): ${moderationNote}`
            : `Your report "${item.title}" (${item.reportId}) status is now ${status}.`,
          linkTab: 'my-reports',
          linkEntityId: item.id,
        });

        const usersMap = await getUsersMap();
        res.json({ item: toCampusItem(updated!, usersMap) });
      } catch {
        res.status(500).json({ error: 'Moderation update failed.' });
      }
    }
  );

  app.delete(
    '/api/admin/items/:id',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const itemId = String(req.params.id);
        const item = await db.findItemById(itemId);
        if (!item) {
          res.status(404).json({ error: 'Item not found.' });
          return;
        }
        await db.deleteItem(item.id);
        await pushNotification(item.ownerId, {
          type: 'moderation',
          title: 'Report Removed by Moderator',
          message: `Your report "${item.title}" (${item.reportId}) was removed during content moderation.`,
          linkTab: 'my-reports',
        });
        res.json({ ok: true });
      } catch {
        res.status(500).json({ error: 'Failed to remove report.' });
      }
    }
  );

  // Admin: Campus Zones
  app.post(
    '/api/admin/zones',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { name, description, lat, lng } = req.body || {};
        if (!isNonEmptyString(name, 100)) {
          res.status(400).json({ error: 'Zone name is required.' });
          return;
        }
        const numLat = Number(lat);
        const numLng = Number(lng);
        if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) {
          res.status(400).json({ error: 'Valid latitude and longitude coordinates are required.' });
          return;
        }
        const zone = await db.createZone({
          id: `zone-${crypto.randomBytes(4).toString('hex')}`,
          name: name.trim(),
          description: typeof description === 'string' ? description.trim().slice(0, 200) : '',
          lat: numLat,
          lng: numLng,
        });
        res.status(201).json({ zone });
      } catch {
        res.status(500).json({ error: 'Failed to create campus zone.' });
      }
    }
  );

  app.put(
    '/api/admin/zones/:id',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const zoneId = String(req.params.id);
        const { name, description, lat, lng } = req.body || {};
        if (!isNonEmptyString(name, 100)) {
          res.status(400).json({ error: 'Zone name is required.' });
          return;
        }
        const numLat = Number(lat);
        const numLng = Number(lng);
        if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) {
          res.status(400).json({ error: 'Valid coordinates are required.' });
          return;
        }
        const updated = await db.updateZone(zoneId, {
          name: name.trim(),
          description: typeof description === 'string' ? description.trim().slice(0, 200) : '',
          lat: numLat,
          lng: numLng,
        });
        if (!updated) {
          res.status(404).json({ error: 'Campus zone not found.' });
          return;
        }
        res.json({ zone: updated });
      } catch {
        res.status(500).json({ error: 'Failed to update campus zone.' });
      }
    }
  );

  app.delete(
    '/api/admin/zones/:id',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const zoneId = String(req.params.id);
        const zones = await db.getZones();
        if (zones.length <= 1) {
          res.status(400).json({ error: 'At least one campus zone must remain configured.' });
          return;
        }
        const deleted = await db.deleteZone(zoneId);
        if (!deleted) {
          res.status(404).json({ error: 'Zone not found.' });
          return;
        }
        res.json({ ok: true });
      } catch {
        res.status(500).json({ error: 'Failed to delete zone.' });
      }
    }
  );

  // Admin: Departments
  app.post(
    '/api/admin/departments',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { name, code } = req.body || {};
        if (!isNonEmptyString(name, 120) || !isNonEmptyString(code, 20)) {
          res.status(400).json({ error: 'Department name and code are required.' });
          return;
        }
        const dept = await db.createDepartment({
          id: `dept-${crypto.randomBytes(4).toString('hex')}`,
          name: name.trim(),
          code: code.trim().toUpperCase(),
        });
        res.status(201).json({ department: dept });
      } catch {
        res.status(500).json({ error: 'Failed to add department.' });
      }
    }
  );

  app.delete(
    '/api/admin/departments/:id',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const deptId = String(req.params.id);
        const deleted = await db.deleteDepartment(deptId);
        if (!deleted) {
          res.status(404).json({ error: 'Department not found.' });
          return;
        }
        res.json({ ok: true });
      } catch {
        res.status(500).json({ error: 'Failed to remove department.' });
      }
    }
  );

  // Admin: Settings (Email domain validation & post approval toggle)
  app.patch(
    '/api/admin/settings',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { allowedEmailDomains, requireAdminApprovalForPosts } = req.body || {};
        const patch: {
          allowedEmailDomains?: string[];
          requireAdminApprovalForPosts?: boolean;
        } = {};
        if (Array.isArray(allowedEmailDomains)) {
          patch.allowedEmailDomains = allowedEmailDomains
            .filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
            .map((d) => d.trim().toLowerCase().replace(/^@/, ''));
        }
        if (typeof requireAdminApprovalForPosts === 'boolean') {
          patch.requireAdminApprovalForPosts = requireAdminApprovalForPosts;
        }
        const updated = await db.updateSettings(patch);
        res.json({ settings: updated });
      } catch {
        res.status(500).json({ error: 'Failed to update settings.' });
      }
    }
  );

  // API 404 handler
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Error handler
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[Server Error]', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  // Vite integration in development, static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`[CampusRecover] Server running on http://0.0.0.0:${port}`);
  });
}

createApp().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
