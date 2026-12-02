import crypto from 'node:crypto';
import { chatError } from './ticket-chat.js';
function selectedSession(db, user, id, turn) {
    const session = (db.aiConsultations || []).find(item => item.id === id && item.userId === user.id);
    if (!session)
        throw chatError(404, 'CONSULTATION_NOT_FOUND', '咨询不存在或无权访问。');
    if (!Number.isSafeInteger(turn) || turn < 1)
        throw chatError(400, 'INVALID_CONSULTATION_TURN', '请指定咨询轮次。');
    if (turn !== session.turns.length || !session.turns.at(-1)?.result)
        throw chatError(409, 'CONSULTATION_STALE', '咨询内容已更新或仍在处理中，请重新核对草稿。');
    return session;
}
const warning = '当前情况需要人工优先关注，请先确保安全并联系现场应急人员或学校确认的紧急支持渠道，不要等待普通诉求队列。';
function reference(citation) {
    const fields = ['id', 'title', 'source', 'documentId', 'clauseId', 'policyVersion'];
    return Object.fromEntries(fields.filter(key => typeof citation[key] === 'string').map(key => [key, citation[key]]));
}
export function ticketDraft(db, user, id, turn) {
    const session = selectedSession(db, user, id, turn), last = session.turns.at(-1);
    const urgent = session.turns.some(item => item.result?.action === 'urgent_handoff');
    return { title: String(last.result.topic || last.text || '').slice(0, 80), description: String(last.result.studentSummary || last.text || '').slice(0, 2000),
        sourceTurn: turn, citations: (last.result.citations || []).map(reference), urgent, warning: urgent ? warning : null };
}
export function prepareTicketHandoff(db, user, body) {
    if (['citations', 'policyReferences', 'consultationSnapshot'].some(key => Object.hasOwn(body, key)))
        throw chatError(400, 'UNTRUSTED_CITATIONS', '引用必须从原咨询中选择，不能直接上传引用对象。');
    const { consultationSessionId, consultationTurn, shareCitationIds } = body;
    if (consultationSessionId === undefined) {
        if (consultationTurn !== undefined || shareCitationIds !== undefined)
            throw chatError(400, 'INVALID_CONSULTATION', '分享引用须指定咨询和轮次。');
        return null;
    }
    const draft = ticketDraft(db, user, consultationSessionId, consultationTurn);
    const ids = shareCitationIds === undefined ? [] : shareCitationIds;
    if (!Array.isArray(ids) || ids.length > 20 || ids.some(id => typeof id !== 'string') || new Set(ids).size !== ids.length || ids.some(id => !draft.citations.some(c => c.id === id)))
        throw chatError(400, 'INVALID_CITATIONS', '请选择本轮咨询中有效且不重复的引用。');
    return { userId: user.id, sourceSessionId: consultationSessionId, sourceTurn: consultationTurn,
        studentStatement: body.description.trim(), policyReferences: draft.citations.filter(c => ids.includes(c.id)), urgent: draft.urgent, warning: draft.warning };
}
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
export function createTicketCreationCoordinator({ db, save }) {
    const pending = new Map();
    return async function run(user, body, create) {
        const id = body?.clientRequestId;
        if (id === undefined)
            return create();
        if (typeof id !== 'string' || id.trim().length < 8 || id.length > 128)
            throw chatError(400, 'INVALID_REQUEST_ID', '请求标识须为8至128字符。');
        const key = JSON.stringify([user.id, id]), hash = crypto.createHash('sha256').update(JSON.stringify(canonical(body))).digest('hex');
        const old = (db.ticketCreationRequests || []).find(entry => entry.userId === user.id && entry.clientRequestId === id);
        if (old) {
            if (old.hash !== hash)
                throw chatError(409, 'REQUEST_ID_CONFLICT', '同一请求标识不能用于不同内容。');
            const ticket = db.tickets.find(item => item.id === old.ticketId && item.studentId === user.id);
            if (!ticket)
                throw chatError(409, 'REQUEST_RESULT_MISSING', '原提交记录不可用，请联系管理员核对。');
            return ticket;
        }
        const inFlight = pending.get(key);
        if (inFlight) {
            if (inFlight.hash !== hash)
                throw chatError(409, 'REQUEST_ID_CONFLICT', '同一请求标识不能用于不同内容。');
            return inFlight.promise;
        }
        const promise = Promise.resolve().then(create).then(ticket => {
            ;
            (db.ticketCreationRequests ||= []).push({ userId: user.id, clientRequestId: id, hash, ticketId: ticket.id });
            save();
            return ticket;
        }).finally(() => pending.delete(key));
        pending.set(key, { hash, promise });
        return promise;
    };
}
export function mountTicketDraft(app, { db, requireAuth }) {
    app.post('/api/ai/consult/:id/ticket-draft', requireAuth, (req, res, next) => {
        try {
            if (req.user.role !== 'student')
                throw chatError(403, 'STUDENT_REQUIRED', '仅学生可生成诉求草稿。');
            res.json({ item: ticketDraft(db, req.user, req.params.id, req.body?.turn) });
        }
        catch (error) {
            if (error.status)
                res.status(error.status).json({ code: error.code, message: error.message });
            else
                next(error);
        }
    });
}
