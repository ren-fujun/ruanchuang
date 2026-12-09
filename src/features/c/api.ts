import { createRequestId } from '../../lib/requestId'
import { request, ApiError } from "../../lib/api";
import type { CaseItem } from "../b/Collaboration";

export interface BundleItem {
  ticketId: string;
  title: string;
  status: string;
  result?: string;
  studentConfirmed?: boolean;
  reopened?: boolean;
  workStatus?: string;
  returnReason?: string;
}
export interface Bundle {
  id: string;
  title: string;
  departmentId: string;
  status: string;
  version: number;
  items: BundleItem[];
  reason?: string;
}
export type AppointmentCategory = "consultation" | "signature" | "academic";
export type AppointmentBookingMode = "exclusive" | "shareable" | "quick-signing";

export interface Slot {
  id: string;
  counselorId: string;
  startsAt: string;
  endsAt: string;
  ownerName: string;
  available: boolean;
  full?: boolean;
  allowQuickSigning?: boolean;
  quickSigningAvailable?: boolean;
}
export interface Appointment {
  slotId?: string;
  slotIds?: string[];
  id: string;
  version: number;
  status: string;
  topic: string;
  minutes?: number;
  category?: AppointmentCategory;
  bookingMode?: AppointmentBookingMode;
  startsAt: string;
  endsAt: string;
  ownerName: string;
  studentName: string;
  unread: number;
  needsReply?: boolean;
  confirmDeadlineAt?: string | null;
  outcome?: string | null;
  consultationSummary?: { goal?: string; evidenceStatus?: string; studentStatement?: string; sourceTurn?: number; facts?: {text:string;sourceTurn:number}[]; materials?: {text:string;citationIds:string[]}[]; policyReferences?: { id?: string; title: string; source: string; documentId?: string; clauseId?: string; policyVersion?: string }[]; questions?: string[]; status?: string } | null;
}
export interface AcademicCase extends CaseItem {
  examCycle?: {term:string;phase:"final"|"makeup";roundId:string;needsContact:boolean;archived:boolean};
  studentName: string;
  course: string;
  result: { value: 'passed' | 'failed'; source: string; at: string } | null;
  records: { id?: string; type: string; at: string; actor: string; text?: string; summary?: string }[];
}
export async function cRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const unavailable =
    init.method && init.method !== "GET"
      ? "该服务尚未接入，当前填写内容已保留。"
      : "该服务尚未接入，请稍后重试。";
  try {
    const result = await request<T>(path, init);
    if (!result || typeof result !== "object")
      throw new ApiError(unavailable, 501);
    return result;
  } catch (error) {
    if (error instanceof ApiError && [404, 405, 501].includes(error.status)) {
      throw new ApiError(unavailable, error.status);
    }
    throw error;
  }
}
export const write = <T>(path: string, body: unknown, method = "POST") =>
  cRequest<T>(path, { method, body: JSON.stringify(body) });
export const operationId = () => createRequestId();
