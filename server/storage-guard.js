// JSON store has one writer process. A failed acknowledgement requires restart,
// not another client mutation against the unconfirmed in-memory snapshot.
export function storageGuard({ storageStatus, flushPending }) {
  const unavailable = res => res.status(503).json({ code: 'STORAGE_UNAVAILABLE', message: '数据保存未确认，服务已暂停。请恢复服务后查询结果再重试。', retrySafe: false })
  return (req, res, next) => {
    if (req.path === '/api/health' || !req.path.startsWith('/api/')) return next()
    if (storageStatus().quarantined) return unavailable(res)
    const json = res.json.bind(res)
    res.json = body => {
      try { flushPending() } catch {
        // Bypass our wrapper so the error itself cannot recursively try to save.
        res.json = json
        return unavailable(res)
      }
      return json(body)
    }
    next()
  }
}
