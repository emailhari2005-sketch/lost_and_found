import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import mongoose, { Schema, Model } from 'mongoose';
import type {
  UserRole,
  ItemType,
  ItemStatus,
  ClaimStatus,
  CampusZone,
  DepartmentItem,
  CampusSettings,
  ConversationType,
  ConversationStatus,
} from '../shared/types.ts';

// Verified coordinates for Sathyabama Institute of Science and Technology, Chennai (12.8730 N, 80.2219 E)
export const SATHYABAMA_CENTER = {
  lat: 12.8730,
  lng: 80.2219,
};

export interface StoredUser {
  id: string;
  name: string;
  regNumber: string;
  email: string;
  department: string;
  academicYear: string;
  passwordHash: string;
  role: UserRole;
  createdAt: string;
}

export interface StoredItem {
  id: string;
  reportId: string;
  type: ItemType;
  title: string;
  category: string;
  description: string;
  color: string;
  brand: string;
  dateOccurred: string;
  locationName: string;
  zoneId: string;
  lat: number;
  lng: number;
  imageUrl: string;
  status: ItemStatus;
  ownerId: string;
  moderationNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredClaim {
  id: string;
  itemId: string;
  claimantId: string;
  finderId: string;
  verificationDetails: string;
  proofLocation: string;
  status: ClaimStatus;
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredLastMessage {
  id: string;
  senderId: string;
  content: string;
  attachmentUrls?: string[];
  createdAt: string;
}

export interface StoredConversation {
  id: string;
  conversationId?: string;
  itemId: string;
  itemType?: ItemType;
  conversationType: ConversationType;
  title?: string;
  participantIds: string[];
  invitedUserIds?: string[];
  allowInterestedToJoin?: boolean;
  blockedBy?: string[];
  status: ConversationStatus;
  createdBy: string;
  lastMessage?: StoredLastMessage;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredMessage {
  id: string;
  messageId?: string;
  conversationId: string;
  senderId: string;
  content: string;
  attachmentUrls?: string[];
  readBy: string[];
  createdAt: string;
}

export interface StoredConversationReport {
  id: string;
  conversationId: string;
  itemId: string;
  reportedByUserId: string;
  reason: string;
  details: string;
  status: 'Pending' | 'Reviewed' | 'Action Taken' | 'Dismissed';
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredNotification {
  id: string;
  userId: string;
  type: 'match' | 'claim' | 'message' | 'status' | 'moderation';
  title: string;
  message: string;
  linkTab: string;
  linkEntityId?: string;
  read: boolean;
  createdAt: string;
}

interface LocalDatabaseSchema {
  users: StoredUser[];
  items: StoredItem[];
  claims: StoredClaim[];
  conversations: StoredConversation[];
  messages: StoredMessage[];
  conversationReports: StoredConversationReport[];
  notifications: StoredNotification[];
  zones: CampusZone[];
  departments: DepartmentItem[];
  settings: CampusSettings;
}

// Configurable starter campus zones around verified Sathyabama coordinates (editable by Admins)
const DEFAULT_ZONES: CampusZone[] = [
  {
    id: 'zone-central',
    name: 'Central Campus Zone',
    description: 'Configurable central campus area around main quadrangle (editable by Admin)',
    lat: 12.8730,
    lng: 80.2219,
    isDefault: true,
  },
  {
    id: 'zone-north',
    name: 'North Campus Zone',
    description: 'Configurable northern academic wing area (editable by Admin)',
    lat: 12.8742,
    lng: 80.2216,
  },
  {
    id: 'zone-south',
    name: 'South Campus Zone',
    description: 'Configurable southern campus & transit area (editable by Admin)',
    lat: 12.8718,
    lng: 80.2221,
  },
  {
    id: 'zone-east',
    name: 'East Campus Zone',
    description: 'Configurable eastern block & OMR frontage area (editable by Admin)',
    lat: 12.8731,
    lng: 80.2234,
  },
  {
    id: 'zone-west',
    name: 'West Campus Zone',
    description: 'Configurable western residential & grounds area (editable by Admin)',
    lat: 12.8729,
    lng: 80.2202,
  },
];

// Configurable starter department list (editable by Admins)
const DEFAULT_DEPARTMENTS: DepartmentItem[] = [
  { id: 'dept-computing', name: 'School of Computing', code: 'COMP' },
  { id: 'dept-eee', name: 'School of Electrical & Electronics', code: 'EEE' },
  { id: 'dept-mech', name: 'School of Mechanical Engineering', code: 'MECH' },
  { id: 'dept-civil', name: 'School of Building & Environment', code: 'CIVIL' },
  { id: 'dept-bio', name: 'School of Bio & Chemical Engineering', code: 'BIO' },
  { id: 'dept-sci', name: 'School of Science & Humanities', code: 'SCI' },
  { id: 'dept-mgmt', name: 'School of Management Studies', code: 'MGMT' },
  { id: 'dept-law', name: 'School of Law', code: 'LAW' },
];

const DEFAULT_SETTINGS: CampusSettings = {
  id: 'campus_settings',
  allowedEmailDomains: [],
  requireAdminApprovalForPosts: false,
};

// Mongoose Schemas when MONGODB_URI is configured
const UserSchema = new Schema<StoredUser>({
  id: { type: String, required: true, unique: true, index: true },
  name: { type: String, required: true },
  regNumber: { type: String, required: true },
  email: { type: String, required: true, unique: true, index: true },
  department: { type: String, required: true },
  academicYear: { type: String, required: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['student', 'admin'], required: true },
  createdAt: { type: String, required: true },
});

const ItemSchema = new Schema<StoredItem>({
  id: { type: String, required: true, unique: true, index: true },
  reportId: { type: String, required: true, unique: true },
  type: { type: String, enum: ['lost', 'found'], required: true },
  title: { type: String, required: true },
  category: { type: String, required: true },
  description: { type: String, required: true },
  color: { type: String, required: true },
  brand: { type: String, default: '' },
  dateOccurred: { type: String, required: true },
  locationName: { type: String, required: true },
  zoneId: { type: String, required: true },
  lat: { type: Number, required: true },
  lng: { type: Number, required: true },
  imageUrl: { type: String, default: '' },
  status: { type: String, required: true },
  ownerId: { type: String, required: true, index: true },
  moderationNote: { type: String },
  createdAt: { type: String, required: true },
  updatedAt: { type: String, required: true },
});

const ClaimSchema = new Schema<StoredClaim>({
  id: { type: String, required: true, unique: true, index: true },
  itemId: { type: String, required: true, index: true },
  claimantId: { type: String, required: true, index: true },
  finderId: { type: String, required: true, index: true },
  verificationDetails: { type: String, required: true },
  proofLocation: { type: String, default: '' },
  status: { type: String, required: true },
  adminNote: { type: String },
  createdAt: { type: String, required: true },
  updatedAt: { type: String, required: true },
});

const ConversationSchema = new Schema<StoredConversation>({
  id: { type: String, required: true, unique: true, index: true },
  conversationId: { type: String, index: true },
  itemId: { type: String, required: true, index: true },
  itemType: { type: String, enum: ['lost', 'found'], default: 'found' },
  conversationType: { type: String, enum: ['PRIVATE', 'GROUP'], default: 'PRIVATE', index: true },
  title: { type: String },
  participantIds: { type: [String], required: true, index: true },
  invitedUserIds: { type: [String], default: [] },
  allowInterestedToJoin: { type: Boolean, default: false },
  blockedBy: { type: [String], default: [] },
  status: {
    type: String,
    enum: ['ACTIVE', 'ARCHIVED', 'BLOCKED', 'MODERATED'],
    default: 'ACTIVE',
  },
  createdBy: { type: String, default: '' },
  lastMessage: {
    id: String,
    senderId: String,
    content: String,
    attachmentUrls: [String],
    createdAt: String,
  },
  lastMessageAt: { type: String, required: true },
  createdAt: { type: String, required: true },
  updatedAt: { type: String, default: '' },
});
ConversationSchema.index({ itemId: 1, conversationType: 1, participantIds: 1 });
ConversationSchema.index({ participantIds: 1, lastMessageAt: -1 });

const MessageSchema = new Schema<StoredMessage>({
  id: { type: String, required: true, unique: true, index: true },
  messageId: { type: String, index: true },
  conversationId: { type: String, required: true, index: true },
  senderId: { type: String, required: true, index: true },
  content: { type: String, default: '' },
  attachmentUrls: { type: [String], default: [] },
  readBy: { type: [String], default: [] },
  createdAt: { type: String, required: true },
});
MessageSchema.index({ conversationId: 1, createdAt: 1 });

const ConversationReportSchema = new Schema<StoredConversationReport>({
  id: { type: String, required: true, unique: true, index: true },
  conversationId: { type: String, required: true, index: true },
  itemId: { type: String, required: true, index: true },
  reportedByUserId: { type: String, required: true },
  reason: { type: String, required: true },
  details: { type: String, default: '' },
  status: {
    type: String,
    enum: ['Pending', 'Reviewed', 'Action Taken', 'Dismissed'],
    default: 'Pending',
  },
  adminNote: { type: String },
  createdAt: { type: String, required: true },
  updatedAt: { type: String, required: true },
});

const NotificationSchema = new Schema<StoredNotification>({
  id: { type: String, required: true, unique: true, index: true },
  userId: { type: String, required: true, index: true },
  type: { type: String, required: true },
  title: { type: String, required: true },
  message: { type: String, required: true },
  linkTab: { type: String, required: true },
  linkEntityId: { type: String },
  read: { type: Boolean, default: false },
  createdAt: { type: String, required: true },
});

const ZoneSchema = new Schema<CampusZone>({
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  description: { type: String, default: '' },
  lat: { type: Number, required: true },
  lng: { type: Number, required: true },
  isDefault: { type: Boolean, default: false },
});

const DepartmentSchema = new Schema<DepartmentItem>({
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  code: { type: String, required: true },
});

const SettingsSchema = new Schema<CampusSettings>({
  id: { type: String, required: true, unique: true },
  allowedEmailDomains: { type: [String], default: [] },
  requireAdminApprovalForPosts: { type: Boolean, default: false },
});

function normalizeConversation(
  conv: StoredConversation,
  itemsMap?: Map<string, StoredItem>
): StoredConversation {
  const item = itemsMap?.get(conv.itemId);
  return {
    ...conv,
    conversationId: conv.conversationId || conv.id,
    itemType: conv.itemType || item?.type || 'found',
    conversationType: conv.conversationType || 'PRIVATE',
    invitedUserIds: Array.isArray(conv.invitedUserIds) ? conv.invitedUserIds : [],
    blockedBy: Array.isArray(conv.blockedBy) ? conv.blockedBy : [],
    status: conv.status || 'ACTIVE',
    createdBy: conv.createdBy || conv.participantIds?.[0] || '',
    updatedAt: conv.updatedAt || conv.lastMessageAt || conv.createdAt,
  };
}

function normalizeMessage(msg: StoredMessage): StoredMessage {
  return {
    ...msg,
    messageId: msg.messageId || msg.id,
    attachmentUrls: Array.isArray(msg.attachmentUrls) ? msg.attachmentUrls : [],
    readBy: Array.isArray(msg.readBy) ? msg.readBy : [],
  };
}

class DatabaseAdapter {
  private useMongo = false;
  private dataDir = path.resolve(process.cwd(), 'data');
  private dbFile = path.resolve(this.dataDir, 'campusrecover.db.json');
  private state: LocalDatabaseSchema = {
    users: [],
    items: [],
    claims: [],
    conversations: [],
    messages: [],
    conversationReports: [],
    notifications: [],
    zones: [...DEFAULT_ZONES],
    departments: [...DEFAULT_DEPARTMENTS],
    settings: { ...DEFAULT_SETTINGS },
  };
  private writeQueue: Promise<void> = Promise.resolve();

  private UserModel?: Model<StoredUser>;
  private ItemModel?: Model<StoredItem>;
  private ClaimModel?: Model<StoredClaim>;
  private ConversationModel?: Model<StoredConversation>;
  private MessageModel?: Model<StoredMessage>;
  private ConversationReportModel?: Model<StoredConversationReport>;
  private NotificationModel?: Model<StoredNotification>;
  private ZoneModel?: Model<CampusZone>;
  private DepartmentModel?: Model<DepartmentItem>;
  private SettingsModel?: Model<CampusSettings>;

  async init(): Promise<{ mode: 'mongodb' | 'local-document-store' }> {
    const mongoUri = process.env.MONGODB_URI?.trim();
    if (mongoUri) {
      try {
        await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });
        this.useMongo = true;
        this.UserModel = mongoose.models.User || mongoose.model<StoredUser>('User', UserSchema);
        this.ItemModel = mongoose.models.Item || mongoose.model<StoredItem>('Item', ItemSchema);
        this.ClaimModel = mongoose.models.Claim || mongoose.model<StoredClaim>('Claim', ClaimSchema);
        this.ConversationModel =
          mongoose.models.Conversation ||
          mongoose.model<StoredConversation>('Conversation', ConversationSchema);
        this.MessageModel =
          mongoose.models.Message || mongoose.model<StoredMessage>('Message', MessageSchema);
        this.ConversationReportModel =
          mongoose.models.ConversationReport ||
          mongoose.model<StoredConversationReport>('ConversationReport', ConversationReportSchema);
        this.NotificationModel =
          mongoose.models.Notification ||
          mongoose.model<StoredNotification>('Notification', NotificationSchema);
        this.ZoneModel =
          mongoose.models.CampusZone || mongoose.model<CampusZone>('CampusZone', ZoneSchema);
        this.DepartmentModel =
          mongoose.models.Department ||
          mongoose.model<DepartmentItem>('Department', DepartmentSchema);
        this.SettingsModel =
          mongoose.models.CampusSettings ||
          mongoose.model<CampusSettings>('CampusSettings', SettingsSchema);

        const zoneCount = await this.ZoneModel.countDocuments();
        if (zoneCount === 0) await this.ZoneModel.insertMany(DEFAULT_ZONES);
        const deptCount = await this.DepartmentModel.countDocuments();
        if (deptCount === 0) await this.DepartmentModel.insertMany(DEFAULT_DEPARTMENTS);
        const settingsDoc = await this.SettingsModel.findOne({ id: 'campus_settings' }).lean();
        if (!settingsDoc) await this.SettingsModel.create(DEFAULT_SETTINGS);

        // Safe non-destructive migration of existing conversations & messages
        await this.migrateExistingMongoRecords();
        return { mode: 'mongodb' };
      } catch (err) {
        console.warn(
          '[DB] MongoDB connection failed, falling back to local persistent document store:',
          err
        );
        this.useMongo = false;
      }
    }

    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
    if (fs.existsSync(this.dbFile)) {
      try {
        const raw = fs.readFileSync(this.dbFile, 'utf8');
        const parsed = JSON.parse(raw) as Partial<LocalDatabaseSchema>;
        const items = Array.isArray(parsed.items) ? parsed.items : [];
        const itemsMap = new Map(items.map((i) => [i.id, i]));
        const rawConvs = Array.isArray(parsed.conversations) ? parsed.conversations : [];
        const rawMsgs = Array.isArray(parsed.messages) ? parsed.messages : [];

        this.state = {
          users: Array.isArray(parsed.users) ? parsed.users : [],
          items,
          claims: Array.isArray(parsed.claims) ? parsed.claims : [],
          conversations: rawConvs.map((c) => normalizeConversation(c, itemsMap)),
          messages: rawMsgs.map((m) => normalizeMessage(m)),
          conversationReports: Array.isArray(parsed.conversationReports)
            ? parsed.conversationReports
            : [],
          notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
          zones:
            Array.isArray(parsed.zones) && parsed.zones.length > 0
              ? parsed.zones
              : [...DEFAULT_ZONES],
          departments:
            Array.isArray(parsed.departments) && parsed.departments.length > 0
              ? parsed.departments
              : [...DEFAULT_DEPARTMENTS],
          settings: parsed.settings ? parsed.settings : { ...DEFAULT_SETTINGS },
        };
        this.persistLocalSync();
      } catch {
        this.persistLocalSync();
      }
    } else {
      this.persistLocalSync();
    }
    return { mode: 'local-document-store' };
  }

  private async migrateExistingMongoRecords() {
    if (!this.ConversationModel || !this.MessageModel || !this.ItemModel) return;
    const legacyConvs = (await this.ConversationModel.find({
      $or: [
        { conversationType: { $exists: false } },
        { conversationId: { $exists: false } },
        { status: { $exists: false } },
      ],
    }).lean()) as StoredConversation[];

    if (legacyConvs.length > 0) {
      const items = (await this.ItemModel.find({}).lean()) as StoredItem[];
      const itemsMap = new Map(items.map((i) => [i.id, i]));
      for (const conv of legacyConvs) {
        const norm = normalizeConversation(conv, itemsMap);
        await this.ConversationModel.updateOne(
          { id: conv.id },
          {
            $set: {
              conversationId: norm.conversationId,
              itemType: norm.itemType,
              conversationType: norm.conversationType,
              status: norm.status,
              createdBy: norm.createdBy,
              updatedAt: norm.updatedAt,
              blockedBy: norm.blockedBy,
              invitedUserIds: norm.invitedUserIds,
            },
          }
        );
      }
    }

    await this.MessageModel.updateMany(
      { messageId: { $exists: false } },
      [{ $set: { messageId: '$id', attachmentUrls: { $ifNull: ['$attachmentUrls', []] } } }]
    ).catch(() => {
      // Older Mongo versions may not support aggregation pipeline updates; ignore cleanly
    });
  }

  private persistLocalSync() {
    const tmp = `${this.dbFile}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmp, this.dbFile);
  }

  private queuePersist(): Promise<void> {
    this.writeQueue = this.writeQueue.then(async () => {
      this.persistLocalSync();
    });
    return this.writeQueue;
  }

  getStorageMode(): 'mongodb' | 'local-document-store' {
    return this.useMongo ? 'mongodb' : 'local-document-store';
  }

  // USERS
  async getUsers(): Promise<StoredUser[]> {
    if (this.useMongo && this.UserModel) {
      return (await this.UserModel.find({}).lean()) as StoredUser[];
    }
    return [...this.state.users];
  }

  async findUserById(id: string): Promise<StoredUser | null> {
    if (this.useMongo && this.UserModel) {
      return (await this.UserModel.findOne({ id }).lean()) as StoredUser | null;
    }
    return this.state.users.find((u) => u.id === id) || null;
  }

  async findUserByEmail(email: string): Promise<StoredUser | null> {
    const normalized = email.trim().toLowerCase();
    if (this.useMongo && this.UserModel) {
      return (await this.UserModel.findOne({ email: normalized }).lean()) as StoredUser | null;
    }
    return this.state.users.find((u) => u.email.toLowerCase() === normalized) || null;
  }

  async findUserByRegNumber(regNumber: string): Promise<StoredUser | null> {
    const normalized = regNumber.trim().toUpperCase();
    if (this.useMongo && this.UserModel) {
      return (await this.UserModel.findOne({ regNumber: normalized }).lean()) as StoredUser | null;
    }
    return this.state.users.find((u) => u.regNumber.toUpperCase() === normalized) || null;
  }

  async countAdmins(): Promise<number> {
    if (this.useMongo && this.UserModel) {
      return await this.UserModel.countDocuments({ role: 'admin' });
    }
    return this.state.users.filter((u) => u.role === 'admin').length;
  }

  async createUser(user: StoredUser): Promise<StoredUser> {
    if (this.useMongo && this.UserModel) {
      await this.UserModel.create(user);
      return user;
    }
    this.state.users.push(user);
    await this.queuePersist();
    return user;
  }

  async updateUser(id: string, patch: Partial<StoredUser>): Promise<StoredUser | null> {
    if (this.useMongo && this.UserModel) {
      return (await this.UserModel.findOneAndUpdate(
        { id },
        { $set: patch },
        { new: true }
      ).lean()) as StoredUser | null;
    }
    const idx = this.state.users.findIndex((u) => u.id === id);
    if (idx === -1) return null;
    this.state.users[idx] = { ...this.state.users[idx], ...patch };
    await this.queuePersist();
    return this.state.users[idx];
  }

  // ITEMS
  async getItems(): Promise<StoredItem[]> {
    if (this.useMongo && this.ItemModel) {
      return (await this.ItemModel.find({}).sort({ createdAt: -1 }).lean()) as StoredItem[];
    }
    return [...this.state.items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async findItemById(id: string): Promise<StoredItem | null> {
    if (this.useMongo && this.ItemModel) {
      return (await this.ItemModel.findOne({ id }).lean()) as StoredItem | null;
    }
    return this.state.items.find((i) => i.id === id) || null;
  }

  async createItem(item: StoredItem): Promise<StoredItem> {
    if (this.useMongo && this.ItemModel) {
      await this.ItemModel.create(item);
      return item;
    }
    this.state.items.unshift(item);
    await this.queuePersist();
    return item;
  }

  async updateItem(id: string, patch: Partial<StoredItem>): Promise<StoredItem | null> {
    if (this.useMongo && this.ItemModel) {
      return (await this.ItemModel.findOneAndUpdate(
        { id },
        { $set: patch },
        { new: true }
      ).lean()) as StoredItem | null;
    }
    const idx = this.state.items.findIndex((i) => i.id === id);
    if (idx === -1) return null;
    this.state.items[idx] = { ...this.state.items[idx], ...patch };
    await this.queuePersist();
    return this.state.items[idx];
  }

  async deleteItem(id: string): Promise<boolean> {
    if (this.useMongo && this.ItemModel) {
      const res = await this.ItemModel.deleteOne({ id });
      return res.deletedCount > 0;
    }
    const before = this.state.items.length;
    this.state.items = this.state.items.filter((i) => i.id !== id);
    if (this.state.items.length !== before) {
      await this.queuePersist();
      return true;
    }
    return false;
  }

  // CLAIMS
  async getClaims(): Promise<StoredClaim[]> {
    if (this.useMongo && this.ClaimModel) {
      return (await this.ClaimModel.find({}).sort({ createdAt: -1 }).lean()) as StoredClaim[];
    }
    return [...this.state.claims].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async findClaimById(id: string): Promise<StoredClaim | null> {
    if (this.useMongo && this.ClaimModel) {
      return (await this.ClaimModel.findOne({ id }).lean()) as StoredClaim | null;
    }
    return this.state.claims.find((c) => c.id === id) || null;
  }

  async createClaim(claim: StoredClaim): Promise<StoredClaim> {
    if (this.useMongo && this.ClaimModel) {
      await this.ClaimModel.create(claim);
      return claim;
    }
    this.state.claims.unshift(claim);
    await this.queuePersist();
    return claim;
  }

  async updateClaim(id: string, patch: Partial<StoredClaim>): Promise<StoredClaim | null> {
    if (this.useMongo && this.ClaimModel) {
      return (await this.ClaimModel.findOneAndUpdate(
        { id },
        { $set: patch },
        { new: true }
      ).lean()) as StoredClaim | null;
    }
    const idx = this.state.claims.findIndex((c) => c.id === id);
    if (idx === -1) return null;
    this.state.claims[idx] = { ...this.state.claims[idx], ...patch };
    await this.queuePersist();
    return this.state.claims[idx];
  }

  // CONVERSATIONS & MESSAGES
  async getConversationsForUser(userId: string): Promise<StoredConversation[]> {
    if (this.useMongo && this.ConversationModel) {
      const list = (await this.ConversationModel.find({ participantIds: userId })
        .sort({ lastMessageAt: -1 })
        .lean()) as StoredConversation[];
      return list.map((c) => normalizeConversation(c));
    }
    return this.state.conversations
      .filter((c) => c.participantIds.includes(userId))
      .map((c) => normalizeConversation(c))
      .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
  }

  async getConversationsForItem(itemId: string): Promise<StoredConversation[]> {
    if (this.useMongo && this.ConversationModel) {
      const list = (await this.ConversationModel.find({ itemId })
        .sort({ lastMessageAt: -1 })
        .lean()) as StoredConversation[];
      return list.map((c) => normalizeConversation(c));
    }
    return this.state.conversations
      .filter((c) => c.itemId === itemId)
      .map((c) => normalizeConversation(c))
      .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
  }

  async findConversationById(id: string): Promise<StoredConversation | null> {
    if (this.useMongo && this.ConversationModel) {
      const doc = (await this.ConversationModel.findOne({ id }).lean()) as StoredConversation | null;
      return doc ? normalizeConversation(doc) : null;
    }
    const found = this.state.conversations.find((c) => c.id === id);
    return found ? normalizeConversation(found) : null;
  }

  async findPrivateConversationByItemAndUsers(
    itemId: string,
    userA: string,
    userB: string
  ): Promise<StoredConversation | null> {
    if (this.useMongo && this.ConversationModel) {
      const doc = (await this.ConversationModel.findOne({
        itemId,
        $or: [{ conversationType: 'PRIVATE' }, { conversationType: { $exists: false } }],
        participantIds: { $all: [userA, userB], $size: 2 },
      }).lean()) as StoredConversation | null;
      return doc ? normalizeConversation(doc) : null;
    }
    const found = this.state.conversations.find(
      (c) =>
        c.itemId === itemId &&
        (c.conversationType || 'PRIVATE') === 'PRIVATE' &&
        c.participantIds.length === 2 &&
        c.participantIds.includes(userA) &&
        c.participantIds.includes(userB)
    );
    return found ? normalizeConversation(found) : null;
  }

  async findGroupConversationByItem(itemId: string): Promise<StoredConversation | null> {
    if (this.useMongo && this.ConversationModel) {
      const doc = (await this.ConversationModel.findOne({
        itemId,
        conversationType: 'GROUP',
      }).lean()) as StoredConversation | null;
      return doc ? normalizeConversation(doc) : null;
    }
    const found = this.state.conversations.find(
      (c) => c.itemId === itemId && c.conversationType === 'GROUP'
    );
    return found ? normalizeConversation(found) : null;
  }

  async createConversation(conv: StoredConversation): Promise<StoredConversation> {
    const normalized = normalizeConversation(conv);
    if (this.useMongo && this.ConversationModel) {
      await this.ConversationModel.create(normalized);
      return normalized;
    }
    this.state.conversations.unshift(normalized);
    await this.queuePersist();
    return normalized;
  }

  async updateConversation(
    id: string,
    patch: Partial<StoredConversation>
  ): Promise<StoredConversation | null> {
    if (this.useMongo && this.ConversationModel) {
      const doc = (await this.ConversationModel.findOneAndUpdate(
        { id },
        { $set: patch },
        { new: true }
      ).lean()) as StoredConversation | null;
      return doc ? normalizeConversation(doc) : null;
    }
    const idx = this.state.conversations.findIndex((c) => c.id === id);
    if (idx === -1) return null;
    this.state.conversations[idx] = normalizeConversation({
      ...this.state.conversations[idx],
      ...patch,
    });
    await this.queuePersist();
    return this.state.conversations[idx];
  }

  async updateConversationTimestamp(
    id: string,
    lastMessageAt: string,
    lastMessage?: StoredLastMessage
  ): Promise<void> {
    const patch: Partial<StoredConversation> = {
      lastMessageAt,
      updatedAt: lastMessageAt,
    };
    if (lastMessage) {
      patch.lastMessage = lastMessage;
    }
    if (this.useMongo && this.ConversationModel) {
      await this.ConversationModel.updateOne({ id }, { $set: patch });
      return;
    }
    const conv = this.state.conversations.find((c) => c.id === id);
    if (conv) {
      conv.lastMessageAt = lastMessageAt;
      conv.updatedAt = lastMessageAt;
      if (lastMessage) conv.lastMessage = lastMessage;
      await this.queuePersist();
    }
  }

  async getMessagesByConversation(conversationId: string): Promise<StoredMessage[]> {
    if (this.useMongo && this.MessageModel) {
      const list = (await this.MessageModel.find({ conversationId })
        .sort({ createdAt: 1 })
        .lean()) as StoredMessage[];
      return list.map(normalizeMessage);
    }
    return this.state.messages
      .filter((m) => m.conversationId === conversationId)
      .map(normalizeMessage)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async createMessage(msg: StoredMessage): Promise<StoredMessage> {
    const normalized = normalizeMessage(msg);
    if (this.useMongo && this.MessageModel) {
      await this.MessageModel.create(normalized);
      return normalized;
    }
    this.state.messages.push(normalized);
    await this.queuePersist();
    return normalized;
  }

  async markMessagesRead(conversationId: string, userId: string): Promise<string[]> {
    if (this.useMongo && this.MessageModel) {
      const unread = (await this.MessageModel.find(
        { conversationId, readBy: { $ne: userId } },
        { id: 1 }
      ).lean()) as { id: string }[];
      const ids = unread.map((u) => u.id);
      if (ids.length > 0) {
        await this.MessageModel.updateMany(
          { conversationId, readBy: { $ne: userId } },
          { $addToSet: { readBy: userId } }
        );
      }
      return ids;
    }
    const updatedIds: string[] = [];
    for (const m of this.state.messages) {
      if (m.conversationId === conversationId && !m.readBy.includes(userId)) {
        m.readBy.push(userId);
        updatedIds.push(m.id);
      }
    }
    if (updatedIds.length > 0) await this.queuePersist();
    return updatedIds;
  }

  // CONVERSATION ABUSE REPORTS
  async getConversationReports(): Promise<StoredConversationReport[]> {
    if (this.useMongo && this.ConversationReportModel) {
      return (await this.ConversationReportModel.find({})
        .sort({ createdAt: -1 })
        .lean()) as StoredConversationReport[];
    }
    return [...this.state.conversationReports].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }

  async findConversationReportById(id: string): Promise<StoredConversationReport | null> {
    if (this.useMongo && this.ConversationReportModel) {
      return (await this.ConversationReportModel.findOne({
        id,
      }).lean()) as StoredConversationReport | null;
    }
    return this.state.conversationReports.find((r) => r.id === id) || null;
  }

  async createConversationReport(
    report: StoredConversationReport
  ): Promise<StoredConversationReport> {
    if (this.useMongo && this.ConversationReportModel) {
      await this.ConversationReportModel.create(report);
      return report;
    }
    this.state.conversationReports.unshift(report);
    await this.queuePersist();
    return report;
  }

  async updateConversationReport(
    id: string,
    patch: Partial<StoredConversationReport>
  ): Promise<StoredConversationReport | null> {
    if (this.useMongo && this.ConversationReportModel) {
      return (await this.ConversationReportModel.findOneAndUpdate(
        { id },
        { $set: patch },
        { new: true }
      ).lean()) as StoredConversationReport | null;
    }
    const idx = this.state.conversationReports.findIndex((r) => r.id === id);
    if (idx === -1) return null;
    this.state.conversationReports[idx] = { ...this.state.conversationReports[idx], ...patch };
    await this.queuePersist();
    return this.state.conversationReports[idx];
  }

  // NOTIFICATIONS
  async getNotificationsForUser(userId: string): Promise<StoredNotification[]> {
    if (this.useMongo && this.NotificationModel) {
      return (await this.NotificationModel.find({ userId })
        .sort({ createdAt: -1 })
        .limit(40)
        .lean()) as StoredNotification[];
    }
    return this.state.notifications
      .filter((n) => n.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 40);
  }

  async createNotification(n: StoredNotification): Promise<StoredNotification> {
    if (this.useMongo && this.NotificationModel) {
      await this.NotificationModel.create(n);
      return n;
    }
    this.state.notifications.unshift(n);
    await this.queuePersist();
    return n;
  }

  async markNotificationsRead(userId: string, notificationId?: string): Promise<void> {
    if (this.useMongo && this.NotificationModel) {
      if (notificationId) {
        await this.NotificationModel.updateOne(
          { id: notificationId, userId },
          { $set: { read: true } }
        );
      } else {
        await this.NotificationModel.updateMany({ userId, read: false }, { $set: { read: true } });
      }
      return;
    }
    let changed = false;
    for (const n of this.state.notifications) {
      if (n.userId === userId && (!notificationId || n.id === notificationId) && !n.read) {
        n.read = true;
        changed = true;
      }
    }
    if (changed) await this.queuePersist();
  }

  // ZONES
  async getZones(): Promise<CampusZone[]> {
    if (this.useMongo && this.ZoneModel) {
      return (await this.ZoneModel.find({}).lean()) as CampusZone[];
    }
    return [...this.state.zones];
  }

  async createZone(zone: CampusZone): Promise<CampusZone> {
    if (this.useMongo && this.ZoneModel) {
      await this.ZoneModel.create(zone);
      return zone;
    }
    this.state.zones.push(zone);
    await this.queuePersist();
    return zone;
  }

  async updateZone(id: string, patch: Partial<CampusZone>): Promise<CampusZone | null> {
    if (this.useMongo && this.ZoneModel) {
      return (await this.ZoneModel.findOneAndUpdate(
        { id },
        { $set: patch },
        { new: true }
      ).lean()) as CampusZone | null;
    }
    const idx = this.state.zones.findIndex((z) => z.id === id);
    if (idx === -1) return null;
    this.state.zones[idx] = { ...this.state.zones[idx], ...patch };
    await this.queuePersist();
    return this.state.zones[idx];
  }

  async deleteZone(id: string): Promise<boolean> {
    if (this.useMongo && this.ZoneModel) {
      const res = await this.ZoneModel.deleteOne({ id });
      return res.deletedCount > 0;
    }
    const before = this.state.zones.length;
    this.state.zones = this.state.zones.filter((z) => z.id !== id);
    if (this.state.zones.length !== before) {
      await this.queuePersist();
      return true;
    }
    return false;
  }

  // DEPARTMENTS
  async getDepartments(): Promise<DepartmentItem[]> {
    if (this.useMongo && this.DepartmentModel) {
      return (await this.DepartmentModel.find({}).lean()) as DepartmentItem[];
    }
    return [...this.state.departments];
  }

  async createDepartment(dept: DepartmentItem): Promise<DepartmentItem> {
    if (this.useMongo && this.DepartmentModel) {
      await this.DepartmentModel.create(dept);
      return dept;
    }
    this.state.departments.push(dept);
    await this.queuePersist();
    return dept;
  }

  async deleteDepartment(id: string): Promise<boolean> {
    if (this.useMongo && this.DepartmentModel) {
      const res = await this.DepartmentModel.deleteOne({ id });
      return res.deletedCount > 0;
    }
    const before = this.state.departments.length;
    this.state.departments = this.state.departments.filter((d) => d.id !== id);
    if (this.state.departments.length !== before) {
      await this.queuePersist();
      return true;
    }
    return false;
  }

  // SETTINGS
  async getSettings(): Promise<CampusSettings> {
    if (this.useMongo && this.SettingsModel) {
      const doc = (await this.SettingsModel.findOne({
        id: 'campus_settings',
      }).lean()) as CampusSettings | null;
      return doc || { ...DEFAULT_SETTINGS };
    }
    return { ...this.state.settings };
  }

  async updateSettings(patch: Partial<CampusSettings>): Promise<CampusSettings> {
    if (this.useMongo && this.SettingsModel) {
      const doc = (await this.SettingsModel.findOneAndUpdate(
        { id: 'campus_settings' },
        { $set: patch },
        { new: true, upsert: true }
      ).lean()) as CampusSettings;
      return doc;
    }
    this.state.settings = { ...this.state.settings, ...patch };
    await this.queuePersist();
    return { ...this.state.settings };
  }
}

export const db = new DatabaseAdapter();
