export type UserRole = 'student' | 'admin';

export type ItemType = 'lost' | 'found';

export type ItemStatus =
  | 'Pending'
  | 'Approved'
  | 'Claim Requested'
  | 'Under Verification'
  | 'Recovered'
  | 'Closed';

export type ClaimStatus =
  | 'Pending'
  | 'Under Verification'
  | 'Approved'
  | 'Rejected'
  | 'Recovered';

export const ITEM_CATEGORIES = [
  'Electronics',
  'ID & Cards',
  'Wallets & Bags',
  'Books & Notes',
  'Keys & Accessories',
  'Clothing & Wearables',
  'Lab & Academic Gear',
  'Other',
] as const;

export const ACADEMIC_YEARS = [
  '1st Year',
  '2nd Year',
  '3rd Year',
  '4th Year',
  '5th Year',
  'Postgraduate',
  'Research Scholar',
  'Faculty / Staff',
] as const;

export interface PublicUser {
  id: string;
  name: string;
  regNumber?: string;
  email?: string;
  department: string;
  academicYear: string;
  role: UserRole;
  createdAt: string;
}

export interface CampusZone {
  id: string;
  name: string;
  description: string;
  lat: number;
  lng: number;
  isDefault?: boolean;
}

export interface DepartmentItem {
  id: string;
  name: string;
  code: string;
}

export interface CampusSettings {
  id: string;
  allowedEmailDomains: string[];
  requireAdminApprovalForPosts: boolean;
}

export interface CampusItem {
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
  ownerName: string;
  ownerDepartment: string;
  moderationNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ItemClaim {
  id: string;
  itemId: string;
  itemTitle?: string;
  itemReportId?: string;
  itemType?: ItemType;
  claimantId: string;
  claimantName: string;
  claimantDepartment: string;
  finderId: string;
  finderName?: string;
  verificationDetails: string;
  proofLocation: string;
  status: ClaimStatus;
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MatchCandidate {
  item: CampusItem;
  oppositeItem: CampusItem;
  score: number;
  reasons: string[];
}

export type ConversationType = 'PRIVATE' | 'GROUP';

export type ConversationStatus = 'ACTIVE' | 'ARCHIVED' | 'BLOCKED' | 'MODERATED';

export interface ConversationParticipantInfo {
  id: string;
  name: string;
  department: string;
  role: UserRole;
  online?: boolean;
}

export interface ConversationSummary {
  id: string;
  conversationId: string;
  itemId: string;
  itemTitle: string;
  itemReportId: string;
  itemType: ItemType;
  itemStatus: ItemStatus;
  itemOwnerId: string;
  conversationType: ConversationType;
  title?: string;
  status: ConversationStatus;
  createdBy: string;
  participants: ConversationParticipantInfo[];
  participantCount: number;
  blockedBy: string[];
  allowInterestedToJoin?: boolean;
  otherParticipant: ConversationParticipantInfo;
  lastMessage?: {
    id: string;
    content: string;
    senderId: string;
    senderName?: string;
    attachmentUrls?: string[];
    createdAt: string;
  };
  unreadCount: number;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  messageId: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  content: string;
  message: string;
  attachmentUrls: string[];
  readBy: string[];
  createdAt: string;
}

export interface ConversationAbuseReport {
  id: string;
  conversationId: string;
  itemId: string;
  itemTitle?: string;
  itemReportId?: string;
  reportedByUserId: string;
  reportedByName?: string;
  reason: string;
  details: string;
  status: 'Pending' | 'Reviewed' | 'Action Taken' | 'Dismissed';
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ItemGroupDiscussionInfo {
  exists: boolean;
  conversationId?: string;
  title?: string;
  participantCount: number;
  isParticipant: boolean;
  canJoin: boolean;
  canCreate: boolean;
}

export interface AppNotification {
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

export interface DashboardSummary {
  stats: {
    myLostItems: number;
    myFoundItems: number;
    potentialMatches: number;
    activeClaims: number;
    recoveredItems: number;
  };
  recentActivity: CampusItem[];
  recentMatches: MatchCandidate[];
  notifications: AppNotification[];
}

export interface AdminStats {
  totalUsers: number;
  lostReports: number;
  foundReports: number;
  pendingClaims: number;
  recoveredItems: number;
}
