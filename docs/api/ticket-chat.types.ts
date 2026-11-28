/** Backend contract only; no frontend page changes. All timestamps are ISO strings. */
export type ChatReason = 'CHAT_FORBIDDEN' | 'TICKET_COMPLETED' | 'COUNSELOR_RELATION_AMBIGUOUS' | 'COUNSELOR_UNAVAILABLE' | null;
export interface ChatPermissions { canRead: boolean; canSend: boolean; reason: ChatReason }
export interface PolicyReference { id: string; title?: string; source?: string; documentId?: string; clauseId?: string; policyVersion?: string }
export interface ConsultationSnapshot {
  ticketId: string; userId: string; sourceSessionId: string; sourceTurn: number;
  studentStatement: string; policyReferences: PolicyReference[]; urgent: boolean; warning: string | null;
}
export interface TicketChatFields {
  chatCounselorId: string | null; chat: ChatPermissions; unreadMessageCount: number; lastMessageAt: string | null;
  /** Present only for the student and their authorized counselor. */
  consultationSnapshot?: ConsultationSnapshot;
  linkedAppointments?: { id: string; status: string; startsAt: string | null; endsAt: string | null; minutes: number }[];
}
export interface TicketMessage {
  id: string; ticketId: string; seq: number; senderId: string; text: string;
  clientMessageId: string; createdAt: string; senderName?: string;
}
export interface MessagePage {
  items: TicketMessage[]; hasMore: boolean; nextBeforeSeq: number | null; nextAfterSeq: number; lastReadSeq: number;
}
export interface SendMessageInput { text: string; clientMessageId: string }
export interface ReadMessageInput { lastReadSeq: number }
export interface ReadMessageResult { lastReadSeq: number; unreadMessageCount: number }
/** Add these optional fields to the existing POST /api/tickets input; do not send counselorId. */
export interface TicketCreationExtensions {
  clientRequestId?: string; consultationSessionId?: string; consultationTurn?: number; shareCitationIds?: string[];
}
export interface TicketDraft {
  title: string; description: string; sourceTurn: number; citations: PolicyReference[]; urgent: boolean; warning: string | null;
}
export interface LinkAppointmentInput { appointmentId: string }
export interface LinkAppointmentResult { item: { id: string; ticketId: string; status: string } }
/** Add to the existing POST /api/appointments input. */
export interface AppointmentCreationExtensions { ticketId?: string }
export interface ApiError { code?: string; message: string }
/** Extension to existing GET /api/tickets/:id.permissions. */
export interface DirectResolutionPermission { canResolveDirectly: boolean }
/** PATCH /api/tickets/:id/progress for a pending, unassigned consultation. */
export interface DirectResolutionInput { action: 'resolve'; result: string; expectedUpdatedAt: string }
