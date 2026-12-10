/**
 * Ambient types shared by the client bundle (src/client/app.ts).
 *
 * This file must stay free of imports/exports: the client is a classic
 * <script> (an IIFE), so these declarations have to be global.
 */

interface PulseConfig {
  backendUrl?: string;
}

interface PulseUser {
  id?: number | string;
  username?: string;
  displayName?: string;
  nickname?: string | null;
  avatarUrl?: string | null;
  avatarColor?: string;
  frame?: string | null;
  mood?: string | null;
  birthday?: string | null;
  online?: boolean;
  lastSeen?: string | null;
  [key: string]: any;
}

interface PulseMessage {
  id: number;
  senderId?: number | string;
  body?: string;
  createdAt?: string;
  [key: string]: any;
}

interface PulseConversation {
  id: string;
  friend?: PulseUser;
  lastMessage?: PulseMessage | null;
  unread?: number;
  [key: string]: any;
}

/** An Error tagged by the API helper when the backend is cold-starting. */
interface PulseError extends Error {
  coldStart?: boolean;
}

/**
 * Shape of the app's mutable state object. Fields marked `any` hold data
 * whose server payloads are not modelled yet; tighten them as the API types
 * are adopted. Optional fields are attached lazily (after login / first use).
 */
interface PulseState {
  token: string | null;
  me: PulseUser | null;
  socket: any;
  activeTab: string;
  friends: Map<any, any>;
  conversations: Map<any, PulseConversation>;
  requests: { incoming: any[]; outgoing: any[] };
  current: any;
  messages: PulseMessage[];
  attachment: any;
  replyTo: any;
  editing: any;
  partnerLastRead: number;
  partnerLastDelivered?: number;
  peerTypingTimer: any;
  sendTypingTimer: any;
  isTypingSent: boolean;
  starredIds: Set<any>;
  showArchived: boolean;
  drafts?: Record<string, string>;
  outbox?: any[];
  pinned?: any;
  selected?: Set<any>;
  selecting?: boolean;
  statusFeed?: any[];
  privateQuote?: { name?: string; text: string } | null;
  hasMore?: boolean;
  loadingOlder?: boolean;
  attachmentViewOnce?: boolean;
}

interface Window {
  __MAINTENANCE__?: boolean;
  PULSE_CONFIG?: PulseConfig;
  __seedReels?: (data: any) => void;
  qrcode?: any;
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

/** Socket.IO and the QR library are loaded from CDNs as classic scripts. */
declare const io: any;
declare const qr: any;
