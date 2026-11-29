/** POST /api/tickets/:id/ai-summary or ai-reply-draft. No automatic send or status change. */
export interface CounselorAssistInput { notes?: string; inputVersion?: string }
export interface AssistSource { id:string; kind:'student-statement'|'counselor-statement'|'formal-record'; text:string }
export interface CounselorAssistResult {
 currentUnderstanding:AssistUnderstanding;nextActions:AssistNextAction[];
 summary:{sourceId:string;kind:AssistSource['kind'];text:string;section:'request'|'progress'|'conflict'}[];
 focusQuestions:{sourceId:string;quote:string;text:string}[];
 questions:string[];claims:{text:string;citationIds:string[];support:{citationId:string;quote:string}[]}[];
 citations: {id:string;title?:string;source?:string;excerpt:string}[];
 draft?:string;status:string;appointments:{id:string;status:string;startsAt?:string;endsAt?:string}[];
 sources:AssistSource[];inputVersion:string;generatedAt:string;truncated:boolean;
 engine:'source-extract-fallback'|'model-source-selection';reason:string|null;urgent:boolean;requiresConfirmation:true;
}

export interface AssistUnderstanding { original:{sourceId:string;text:string}; latest:{sourceId:string;text:string}|null; needsReconciliation:boolean; verified:false }
export interface AssistNextAction { kind:'clarify'|'policy-reference'|'human-priority'; text:string; sourceIds:string[] }
