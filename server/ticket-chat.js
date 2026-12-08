import { observeDraftSend } from './ai/draft-observations.js';
import crypto from 'node:crypto';
import { isAcademicPersonActive } from './academic-relations.js';
export const chatError = (status, code, message) => Object.assign(new Error(message), { status, code });
export function ticketCounselors(db, student) {
    if (student?.role !== 'student' || !isAcademicPersonActive(student))
        return [];
    return db.users.filter(user => user.role === 'counselor' && isAcademicPersonActive(user) &&
        Array.isArray(user.studentIds) && user.studentIds.includes(student.id) &&
        (Array.isArray(student.counselorIds) ? student.counselorIds.includes(user.id) : student.counselor === user.name));
}
export function resolveTicketCounselor(db, student) {
    const available = ticketCounselors(db, student);
    return available.length === 1 ? available[0].id : null;
}
export const ticketCounselorId = (db, ticket) => ticket.chatCounselorId || resolveTicketCounselor(db, db.users.find(user => user.id === ticket.studentId));
export function ticketChatState(db, ticket, user) {
    const student = db.users.find(person => person.id === ticket.studentId && person.role === 'student');
    const available = ticketCounselors(db, student);
    const counselorId = ticketCounselorId(db, ticket);
    const validCounselor = available.length === 1 && available[0].id === counselorId;
    const own = user?.role === 'student' && user.id === ticket.studentId && isAcademicPersonActive(user);
    const teacher = user?.role === 'counselor' && user.id === counselorId && validCounselor && isAcademicPersonActive(user);
    const canRead = Boolean(own || teacher);
    const canSend = canRead && validCounselor && ticket.status !== 'completed';
    return { canRead, canSend,
        reason: !canRead ? 'CHAT_FORBIDDEN' : ticket.status === 'completed' ? 'TICKET_COMPLETED' : available.length > 1 ? 'COUNSELOR_RELATION_AMBIGUOUS' : !validCounselor ? 'COUNSELOR_UNAVAILABLE' : null };
}
export function ticketChatFields(db, ticket, user) {
    const chat = ticketChatState(db, ticket, user);
    const messages = chat.canRead ? (db.ticketMessages || []).filter(message => message.ticketId === ticket.id) : [];
    const lastRead = (db.ticketMessageReads || []).find(read => read.ticketId === ticket.id && read.userId === user?.id)?.lastReadSeq || 0;
    const snapshot = chat.canRead ? (db.ticketConsultations || []).find(item => item.ticketId === ticket.id) : null;
    return { chatCounselorId: ticketCounselorId(db, ticket), chat,
        unreadMessageCount: messages.filter(message => message.senderId !== user.id && message.seq > lastRead).length,
        lastMessageAt: messages.at(-1)?.createdAt || null,
        ...(snapshot ? { consultationSnapshot: structuredClone(snapshot) } : {}),
        ...(chat.canRead ? { linkedAppointments: (db.appointments || []).filter(a => a.ticketId === ticket.id).map(a => ({ id: a.id, status: a.status, startsAt: a.startsAt || null, endsAt: a.endsAt || null, minutes: a.minutes })) } : {}) };
}
export function validateTicketAppointment(db, ticket, user, appointment) {
    const chat = ticketChatState(db, ticket, user);
    const counselorId = ticketCounselorId(db, ticket);
    if (!chat.canRead || resolveTicketCounselor(db, db.users.find(u => u.id === ticket.studentId)) !== counselorId || !counselorId)
        throw chatError(403, 'CHAT_FORBIDDEN', '无权关联此诉求的预约，请联系管理员核对唯一辅导员关系。');
    if (!appointment || appointment.studentId !== ticket.studentId || appointment.counselorId !== counselorId)
        throw chatError(400, 'APPOINTMENT_MISMATCH', '预约须属于同一学生及其辅导员。');
    if (appointment.ticketId && appointment.ticketId !== ticket.id)
        throw chatError(409, 'APPOINTMENT_ALREADY_LINKED', '预约已关联其他诉求。');
}
export function mountTicketChat(app, { db, save, requireAuth, now = Date.now }) {
    const rate = new Map();
    const wrap = handler => (req, res, next) => { try {
        handler(req, res);
    }
    catch (error) {
        if (error.status)
            res.status(error.status).json({ code: error.code, message: error.message });
        else
            next(error);
    } };
    function owned(req) {
        const ticket = db.tickets.find(item => item.id === req.params.id);
        if (!ticket || !ticketChatState(db, ticket, req.user).canRead)
            throw chatError(404, 'CHAT_NOT_FOUND', '诉求不存在或无权访问对话。');
        return ticket;
    }
    const messagesFor = id => (db.ticketMessages || []).filter(message => message.ticketId === id).sort((a, b) => a.seq - b.seq);
    function number(value, min, max = Number.MAX_SAFE_INTEGER) {
        if (typeof value !== 'string' || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < min || Number(value) > max)
            throw chatError(400, 'INVALID_CURSOR', '分页参数无效。');
        return Number(value);
    }
    app.get('/api/tickets/:id/messages', requireAuth, wrap((req, res) => {
        const ticket = owned(req), { beforeSeq, afterSeq } = req.query;
        if (beforeSeq !== undefined && afterSeq !== undefined)
            throw chatError(400, 'INVALID_CURSOR', '历史与增量查询不能同时使用。');
        const limit = req.query.limit === undefined ? 30 : number(req.query.limit, 1, 100);
        const before = beforeSeq === undefined ? undefined : number(beforeSeq, 1);
        const after = afterSeq === undefined ? undefined : number(afterSeq, 0);
        const all = messagesFor(ticket.id).filter(message => (before === undefined || message.seq < before) && (after === undefined || message.seq > after));
        const selected = after === undefined ? all.slice(-limit) : all.slice(0, limit);
        res.json({ items: selected.map(message => ({ ...message, senderName: db.users.find(user => user.id === message.senderId)?.name || '参与者' })), hasMore: all.length > selected.length,
            nextBeforeSeq: selected[0]?.seq ?? null, nextAfterSeq: selected.at(-1)?.seq ?? after ?? 0,
            lastReadSeq: (db.ticketMessageReads || []).find(read => read.ticketId === ticket.id && read.userId === req.user.id)?.lastReadSeq || 0 });
    }));
    app.post('/api/tickets/:id/messages', requireAuth, wrap((req, res) => {
        const ticket = owned(req), { text, clientMessageId } = req.body || {};
        if (typeof text !== 'string' || !text.trim() || text.length > 2000 || typeof clientMessageId !== 'string' || clientMessageId.trim().length < 8 || clientMessageId.length > 128)
            throw chatError(400, 'INVALID_MESSAGE', '请填写1至2000字和8至128字符的消息标识。');
        const existing = messagesFor(ticket.id).find(message => message.senderId === req.user.id && message.clientMessageId === clientMessageId);
        if (existing) {
            if (existing.text !== text.trim())
                throw chatError(409, 'MESSAGE_ID_CONFLICT', '同一消息标识不能用于不同内容。');
            return res.json({ item: existing });
        }
        const state = ticketChatState(db, ticket, req.user);
        if (!state.canSend)
            throw chatError(409, state.reason, state.reason === 'TICKET_COMPLETED' ? '已完成诉求暂不能发送新消息。' : '辅导员关系缺失、失效或配置了多位，请联系管理员核对。');
        for (const [actor, times] of rate)
            if (!times.some(time => time > now() - 60000))
                rate.delete(actor);
        const times = (rate.get(req.user.id) || []).filter(time => time > now() - 60000);
        if (times.length >= 30)
            throw chatError(429, 'MESSAGE_RATE_LIMIT', '发送过于频繁，请稍后重试。');
        const seq = (messagesFor(ticket.id).at(-1)?.seq || 0) + 1;
        if (!Number.isSafeInteger(seq))
            throw chatError(409, 'MESSAGE_SEQUENCE_LIMIT', '消息序号已达上限，请联系管理员。');
        const item = { id: crypto.randomUUID(), ticketId: ticket.id, seq, senderId: req.user.id, text: text.trim(), clientMessageId, createdAt: new Date(now()).toISOString() };
        ticket.chatCounselorId ||= ticketCounselorId(db, ticket);
        (db.ticketMessages ||= []).push(item);
        rate.set(req.user.id, [...times, now()]);
        const recipient = req.user.id === ticket.studentId ? ticket.chatCounselorId : ticket.studentId;
        const notifications = db.notifications ||= [];
        const note = notifications.find(n => n.userId === recipient && n.ticketId === ticket.id && n.type === 'ticket_message' && !n.read);
        if (note) {
            note.at = item.createdAt;
            note.messageSeq = seq;
        }
        else
            notifications.unshift({ id: crypto.randomUUID(), userId: recipient, ticketId: ticket.id, type: 'ticket_message', title: '诉求收到新回复', body: '请打开诉求查看回复。', tone: 'mint', at: item.createdAt, read: false, messageSeq: seq });
        observeDraftSend(db,{traceId:req.body.assistantTraceId,actor:req.user,ticket,message:item,priorSeq:seq-1,now:now()});
        save();
        res.status(201).json({ item });
    }));
    app.post('/api/tickets/:id/messages/read', requireAuth, wrap((req, res) => {
        const ticket = owned(req), seq = req.body?.lastReadSeq;
        if (!Number.isSafeInteger(seq) || seq < 0 || (seq !== 0 && !messagesFor(ticket.id).some(message => message.seq === seq)))
            throw chatError(400, 'INVALID_READ_POSITION', '已读位置必须对应可见消息。');
        const reads = db.ticketMessageReads ||= [];
        let position = reads.find(read => read.ticketId === ticket.id && read.userId === req.user.id);
        if (!position) {
            position = { ticketId: ticket.id, userId: req.user.id, lastReadSeq: 0 };
            reads.push(position);
        }
        position.lastReadSeq = Math.max(position.lastReadSeq, seq);
        save();
        res.json({ lastReadSeq: position.lastReadSeq, unreadMessageCount: ticketChatFields(db, ticket, req.user).unreadMessageCount });
    }));
    app.post('/api/tickets/:id/appointments', requireAuth, wrap((req, res) => {
        const ticket = owned(req), appointment = (db.appointments || []).find(a => a.id === req.body?.appointmentId);
        validateTicketAppointment(db, ticket, req.user, appointment);
        ticket.chatCounselorId ||= appointment.counselorId;
        appointment.ticketId = ticket.id;
        save();
        res.json({ item: { id: appointment.id, ticketId: ticket.id, status: appointment.status } });
    }));
}
