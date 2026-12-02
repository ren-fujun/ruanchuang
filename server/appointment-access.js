import { isAcademicPersonActive } from './academic-relations.js'

// Legacy students may lack counselorIds. Once present, that explicit relationship
// is authoritative: a stale teacher-side list must not grant access again.
export function appointmentRelationshipActive(users, counselorId, studentId) {
  const counselor = users.find(user => user.id === counselorId && user.role === 'counselor')
  const student = users.find(user => user.id === studentId && user.role === 'student')
  return Boolean(isAcademicPersonActive(counselor) && isAcademicPersonActive(student) &&
    counselor.studentIds?.includes(studentId) &&
    (!Array.isArray(student.counselorIds) || student.counselorIds.includes(counselorId)))
}
