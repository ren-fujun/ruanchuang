export const isAcademicPersonActive = person => Boolean(person && !person.disabled && (!person.expiresAt || (Number.isFinite(Date.parse(person.expiresAt)) && Date.parse(person.expiresAt) > Date.now())))

const manages = (counselor, student) => Array.isArray(counselor?.studentIds) && counselor.studentIds.includes(student.id) &&
  (Array.isArray(student.counselorIds) ? student.counselorIds.includes(counselor.id) : student.counselor === counselor.name)

// Historical tasks remain readable after a student is disabled; new work is gated separately.
export function canAccessAcademicCase(c, user, users) {
  if (!isAcademicPersonActive(user)) return false
  const student = users.find(person => person.id === c.studentId && person.role === 'student')
  if (!student || !c.college || student.college !== c.college) return false
  if (user.role === 'academic') return Boolean(user.college === c.college && Array.isArray(user.academicStudentIds) && user.academicStudentIds.includes(c.studentId))
  if (c.correctionCancelled) return false
  if (user.role === 'mentor') return c.mentorId === user.id && user.college === c.college
  return user.role === 'counselor' && c.counselorId === user.id && manages(user, student)
}

export function canFollowAcademicCase(c, user, users) {
  const student = users.find(person => person.id === c.studentId && person.role === 'student')
  return ['mentor', 'counselor'].includes(user?.role) && canAccessAcademicCase(c, user, users) && isAcademicPersonActive(student)
}

export function academicRelationsValid(user, rows, users) {
  return rows.every(row => {
    const student=users.find(person=>person.id===row.studentId && person.role==='student')
    const mentor=users.find(person=>person.id===row.mentorId && person.role==='mentor')
    const counselor=users.find(person=>person.id===row.counselorId && person.role==='counselor')
    return Boolean(user.college && isAcademicPersonActive(student) && isAcademicPersonActive(mentor) && isAcademicPersonActive(counselor) && student.college===user.college && mentor.college===user.college && manages(counselor, student))
  })
}
