export const departments = [
  {
    id: 'dorm',
    name: '学生公寓管理中心',
    short: '宿管中心',
    icon: 'building',
    color: '#F3A987',
    soft: '#FBE9DF',
    sla: 120,
    contact: '张岚 · 公寓 3 号楼值班室',
    phone: '0571-8820 3103',
    active: 4,
    avgHours: 2.1,
    onTime: 96,
  },
  {
    id: 'logistics',
    name: '后勤保障处',
    short: '后勤保障',
    icon: 'wrench',
    color: '#88B7D9',
    soft: '#E4F0F8',
    sla: 240,
    contact: '周明 · 后勤维修调度',
    phone: '0571-8820 4120',
    active: 5,
    avgHours: 3.4,
    onTime: 91,
  },
  {
    id: 'office',
    name: '学院办公室',
    short: '院办',
    icon: 'landmark',
    color: '#B49ADB',
    soft: '#F0EAF8',
    sla: 480,
    contact: '沈清 · 学院办公室',
    phone: '0571-8820 5012',
    active: 2,
    avgHours: 5.2,
    onTime: 98,
  },
  {
    id: 'it',
    name: '信息网络中心',
    short: '信息中心',
    icon: 'wifi',
    color: '#83C5B0',
    soft: '#E3F4EE',
    sla: 180,
    contact: '陆远 · 网络运维',
    phone: '0571-8820 6088',
    active: 3,
    avgHours: 1.8,
    onTime: 94,
  },
  {
    id: 'psych',
    name: '心理健康教育中心',
    short: '心理中心',
    icon: 'heart',
    color: '#E6A4B4',
    soft: '#FAE8ED',
    sla: 120,
    contact: '顾宁 · 专职心理咨询师',
    phone: '0571-8820 8125',
    active: 2,
    avgHours: 1.4,
    onTime: 97,
  },
]

export const departmentMap = Object.assign(Object.create(null), Object.fromEntries(departments.map(department => [department.id, department])))
export const departmentCount = departments.length

const previousIds = {
  security: 'office', academic: 'office', career: 'office', library: 'office',
  clinic: 'office', grad: 'office', canteen: 'logistics', finance: 'office',
  youth: 'office', sports: 'logistics',
}

function currentIds(ids) {
  return [...new Set(ids.map(id => departmentMap[id] ? id : Object.hasOwn(previousIds, id) ? previousIds[id] : null).filter(Boolean))]
}

export function normalizeDepartmentReferences(data) {
  data.departments = departments
  for (const ticket of data.tickets) {
    const assigned = ticket.departmentIds || []
    ticket.departmentIds = currentIds(assigned)
    if (assigned[0] !== ticket.departmentIds[0]) ticket.assignee = departmentMap[ticket.departmentIds[0]]?.contact
    if (ticket.ai && Array.isArray(ticket.ai.suggestedDepartments)) {
      ticket.ai.suggestedDepartments = currentIds(ticket.ai.suggestedDepartments)
      ticket.ai.suggestedDepartmentNames = ticket.ai.suggestedDepartments.map(id => departmentMap[id].name)
    }
  }
}
