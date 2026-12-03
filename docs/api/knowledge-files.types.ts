export interface KnowledgeFile {
  id: string;
  title: string;
  fileName: string;
  mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  bytes: number;
  sha256: string;
  school: string;
  college: string;
  grades: string[];
  academicYear: '2025-2026';
  reviewStatus: 'pending-official-verification';
  notice: string;
  sourceUrl: string;
  downloadUrl: string; // Relative API URL; fetch with existing Bearer header.
}
export interface KnowledgeFileList { items: KnowledgeFile[] }
/** Incremental field on POST /api/ai/consult and stored consultation turn.result. */
export interface ConsultationFileFields { downloadableFiles?: KnowledgeFile[] }
export interface KnowledgeFileError {
  code: 'KNOWLEDGE_FILE_FORBIDDEN' | 'KNOWLEDGE_FILE_NOT_FOUND' | 'KNOWLEDGE_FILE_UNAVAILABLE' | 'INVALID_FILE_QUERY';
  message: string;
}
