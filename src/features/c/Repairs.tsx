import { createRequestId } from '../../lib/requestId'
import { useEffect, useRef, useState } from "react";
import { StudentPageIntro } from "../../components/layout/StudentPageIntro";
import { Wrench, Search, SlidersHorizontal } from "lucide-react";
import "./student-repairs.css";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { request } from "../../lib/api";
import { RepairImageGallery } from "./RepairImageGallery";
import { studentRepairLabel, studentRepairLabels, studentRepairStage } from "./studentRepairStatus";
import { LoadState, Panel, useAction, useCData } from "./ui";
import type { PortalRole } from "./config";

export interface Repair {
  id: string;
  version: number;
  repairType: string;
  location: string;
  description: string;
  images?: {id:string;name:string;type:string;bytes:number}[];
  status: string;
  statusLabel: string;
  studentName: string;
  createdAt: string;
  claimantName: string | null;
  responseOverdue: boolean;
  claimDueAt?: string | null;
  minutesUntilClaim?: number | null;
  claimOverdue?: boolean;
  needsCoordination: boolean;
  terminal: boolean;
  result: { text: string } | null;
  feedback: { decision: string; reason: string } | null;
  response: { text: string } | null;
  coordination: {
    conclusion: string;
    followUp: string;
    owner: string;
    dueAt: string;
  } | null;
  history: { id: string; at: string; detail: string }[];
}
const send = (path: string, body: unknown) =>
  request(path, { method: "POST", body: JSON.stringify(body) });
const when = (date: string) => new Date(date).toLocaleString("zh-CN");
const repairNextSteps: Record<string, string> = {
    pending_assignment: "等待后勤在责任范围内领取，目前无需重复提交。",
    processing: "后勤正在处理，请保持联系方式畅通；有新结果会显示在这里。",
    awaiting_feedback:
      "请确认维修是否解决。若满意请确认；仍未解决可提交一次异议并说明原因。",
    objection_pending_response:
      "异议已送达后勤，等待书面说明；辅导员可以查看进度。",
    pending_coordination: "双方记录已齐备，等待辅导员核对并协调结案。",
    satisfied: "你已确认问题解决，本次报修已结束。",
    coordinated_closed:
      "辅导员已记录协调结论。如需再次现场服务，请按后续安排新建关联任务。",
};
const nextRepairStep = (status: string) =>
  repairNextSteps[status] || "请查看当前状态，有疑问可通过试用反馈联系团队。";
export function RepairList({ role }: { role: PortalRole }) {
  const resource = useCData<{ items: Repair[] }>("/repairs");
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState("");
  const rawFilter = params.get("status") || "all";
  // Bookmarks from the seven-status list still open the corresponding student group.
  const filter = role === "student"
    ? studentRepairStage(rawFilter) ?? "all"
    : rawFilter;
  const data =
    resource.data?.items.filter(
      (r) =>
        (filter === "all" || (role === "student" ? studentRepairStage(r.status) : r.status) === filter || (role === "counselor" && filter === "coordination" && r.needsCoordination)) &&
        (r.id + r.location + r.description + r.studentName + r.repairType).includes(
          query.trim(),
        ),
    ) || [];
  return (
    <div className={"c-page" + (role === "student" ? " student-repairs" : role === "counselor" ? " counselor-repair-supervision" : "")}>
      {role === "student" ? <StudentPageIntro service="repairs" title="我的报修">
        <p>查看后勤处理进度和维修结果。</p>
      </StudentPageIntro> : <h1>报修监督</h1>}
      {role === "student" && (
        <div className="c-actions">
          <Link className="c-primary" to="/student/repairs/new">提交报修</Link>
        </div>
      )}

      {(role !== "student" || (resource.data?.items.length ?? 0) > 0) && <Panel title="筛选报修">
        {role === "counselor" && <p className="repair-filter-help">查看所带学生的报修进度，筛出需要协调的事项。</p>}
        {(role!=="student" || (resource.data?.items.length ?? 0)>0) && <div className="c-actions repair-filters">
          <label>
            <span className="repair-filter-label"><Search size={16} aria-hidden="true"/>搜索报修</span>
            <input
              className="c-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={role === "student" ? "编号、地点或类型" : "编号、地点、类型或学生"}
            />
          </label>
          <label>
            <span className="repair-filter-label"><SlidersHorizontal size={16} aria-hidden="true"/>办理状态</span>
            <select
              className="c-input"
              value={filter}
              onChange={(e) => {
                const next = e.target.value;
                setParams(current => {
                  const updated = new URLSearchParams(current);
                  if (next === "all") updated.delete("status");
                  else updated.set("status", next);
                  return updated;
                }, { replace: true });
              }}
            >
              <option value="all">全部</option>
              {role === "student" ? Object.entries(studentRepairLabels).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              )) : <>
              {role === "counselor" && <option value="coordination">需要协调（含回应超时）</option>}
              <option value="pending_assignment">待后勤分配</option>
              <option value="processing">处理中</option>
              <option value="awaiting_feedback">待学生反馈</option>
              <option value="objection_pending_response">异议待回应</option>
              <option value="pending_coordination">待协调</option>
              <option value="satisfied">已确认解决</option>
              <option value="coordinated_closed">协调结案</option>
              </>}
            </select>
          </label>
        </div>}
        {role === "counselor" && <div className="repair-filter-summary" aria-live="polite"><span>{resource.loading ? "正在加载报修记录…" : resource.error ? "报修记录加载失败，请在下方重试" : `共 ${resource.data?.items.length ?? 0} 条报修，当前显示 ${data.length} 条`}</span>{(query || filter !== "all") && <button type="button" onClick={() => { setQuery(""); setParams(current => { const next = new URLSearchParams(current); next.delete("status"); return next; }, { replace: true }); }}>重置筛选</button>}</div>}
      </Panel>}
      <Panel title="报修记录">
        <LoadState resource={resource}>
          {role === "counselor" && data.length > 0 ? (
            <div className="c-table-wrap">
              <table className="c-table">
                <thead>
                  <tr>
                    <th>报修事项</th>
                    <th>学生</th>
                    <th>当前进度</th>
                    <th>提交时间</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {data.map((r) => (
                    <tr key={r.id}>
                      <td>
                        {r.repairType} · {r.location}
                      </td>
                      <td>{r.studentName}</td>
                      <td>
                        {r.statusLabel}
                        {r.responseOverdue ? " · 异议回应超时" : ""}
                      </td>
                      <td>{when(r.createdAt)}</td>
                      <td>
                        <Link to={"/counselor/repairs/" + r.id}>
                          查看详情 →
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            data.map((r) => (
              <Link
                className="c-row"
                key={r.id}
                to={"/" + role + "/repairs/" + r.id}
              >
                <span className="c-grow">
                  <strong>
                    {r.repairType} · {r.location}
                  </strong>
                  <small>
                    {role === "student" ? studentRepairLabel(r.status) : `${r.studentName} · ${r.statusLabel}`}
                    {role !== "student" && r.responseOverdue ? " · 异议回应超时" : ""} ·{" "}
                    {when(r.createdAt)}
                  </small>
                </span>
                {role === "student" && r.status === "awaiting_feedback" ? "确认结果" : "查看详情"} →
              </Link>
            ))
          )}
          {!data.length && <div className="repair-empty"><Wrench size={32} aria-hidden="true"/><h3>{query || filter!=="all" ? "没有找到匹配的报修" : "暂无报修记录"}</h3><p>{query || filter!=="all" ? "可以调整关键词或状态后再查看。" : "提交报修后，可在这里查看处理进度。"}</p></div>}
        </LoadState>
      </Panel>
    </div>
  );
}
export function RepairCreate() {
  const [images,setImages]=useState<{name:string;type:string;dataUrl:string}[]>([]),[imageError,setImageError]=useState(''),[imageBusy,setImageBusy]=useState(false)
  const imageInput=useRef<HTMLInputElement>(null)
  async function chooseImages(files:FileList|null){if(!files)return;setImageError('');const selected=Array.from(files);if(images.length+selected.length>3){setImageError('最多上传3张图片。');if(imageInput.current)imageInput.current.value='';return}
    if(selected.some(f=>!['image/jpeg','image/png','image/webp'].includes(f.type)||f.size>1024*1024||!f.size)){setImageError('请选择1MB以内的JPG、PNG或WebP图片。');if(imageInput.current)imageInput.current.value='';return}
    setImageBusy(true);try{const next=await Promise.all(selected.map(file=>new Promise<{name:string;type:string;dataUrl:string}>((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(Error('读取图片失败，请重试。'));reader.onload=()=>resolve({name:file.name,type:file.type,dataUrl:String(reader.result)});reader.readAsDataURL(file)})));setImages(current=>[...current,...next]);key.current=createRequestId()}catch(e){setImageError(e instanceof Error?e.message:'读取图片失败。')}finally{setImageBusy(false);if(imageInput.current)imageInput.current.value=''}
  }

  const meta = useCData<{
    repairTypes: string[];
    campus: string;
    claimMinutes: number;
    locations: {
      campus: string;
      buildings: { id: string; name: string; rooms: string[] }[];
    }[];
  }>(
      "/repairs/meta",
    ),
    action = useAction();
  const [type, setType] = useState(""),
    [campus, setCampus] = useState(""),
    [buildingId, setBuildingId] = useState(""),
    [room, setRoom] = useState(""),
    [location, setLocation] = useState(""),
    [description, setDescription] = useState("");
  const key = useRef(createRequestId()),
    navigate = useNavigate();
  const campusEntry = meta.data?.locations.find((item) => item.campus === campus);
  const building = campusEntry?.buildings.find((item) => item.id === buildingId);
  const structured = !!meta.data?.locations.length;
  useEffect(() => {
    if (meta.data?.locations.length && !campus) {
      setCampus(meta.data.locations[0].campus);
    }
  }, [campus, meta.data?.locations]);
  return (
    <div className="c-page student-repairs student-repair-create">
      <StudentPageIntro service="repairs" title="提交报修">
        <p>说明故障位置和情况，提交后由后勤处理。</p>
      </StudentPageIntro>
      <Panel title="故障信息">
        <LoadState resource={meta}>
          <form
            className="c-form"
            onSubmit={(e) => {
              e.preventDefault();
              void action.run(async () => {
                const result = (await send("/repairs", {
                  repairType: type,
                  ...(structured ? { campus, buildingId, room } : { location: location.trim() }),
                  description,
                  images,
                  requireCampusInLocation: !structured,
                  requestId: key.current,
                })) as { repair: Repair };
                if (!result.repair?.id) throw Error("服务响应缺少报修编号");
                navigate("/student/repairs/" + result.repair.id, { replace: true });
              }, "报修已提交");
            }}
          >

            <label>
              报修类型
              <select
                required
                value={type}
                onChange={(e) => {
                  setType(e.target.value);
                  key.current = createRequestId();
                }}
              >
                <option value="">请选择</option>
                {meta.data?.repairTypes.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            {structured ? <>
            <label>
              校区
              <select
                required
                value={campus}
                onChange={(e) => {
                  setCampus(e.target.value);
                  setBuildingId("");
                  setRoom("");
                  key.current = createRequestId();
                }}
              >
                {meta.data?.locations.map((item) => (
                  <option key={item.campus} value={item.campus}>{item.campus}</option>
                ))}
              </select>
            </label>
            <label>
              楼栋
              <select
                required
                value={buildingId}
                onChange={(e) => {
                  setBuildingId(e.target.value);
                  setRoom("");
                  key.current = createRequestId();
                }}
              >
                <option value="">请选择楼栋</option>
                {campusEntry?.buildings.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </label>
            <label>
              房间或区域
              <select
                required
                disabled={!building}
                value={room}
                onChange={(e) => {
                  setRoom(e.target.value);
                  key.current = createRequestId();
                }}
              >
                <option value="">请选择房间或区域</option>
                {building?.rooms.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </label>
            </> : <label>
              报修地点
              <input
                required
                maxLength={120}
                placeholder="填写校区、楼栋、房间或公共区域"
                pattern=".*校区.*"
                title="请在地点中填写校区和具体位置"
                value={location}
                onChange={(e) => {
                  setLocation(e.target.value);
                  key.current = createRequestId();
                }}
              />
            </label>}
            <label>
              故障描述
              <textarea
                required
                maxLength={1000}
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  key.current = createRequestId();
                }}
              />
            </label>
            <fieldset className="repair-photo-field"><legend>现场图片（选填）</legend><p>最多3张，单张不超过1MB，支持JPG、PNG、WebP。</p><input ref={imageInput} type="file" hidden multiple accept="image/jpeg,image/png,image/webp" aria-label="选择报修图片" disabled={action.busy||imageBusy} onChange={e=>void chooseImages(e.target.files)}/><div className="repair-photo-grid">{images.map((image,i)=><figure key={i}><img src={image.dataUrl} alt={image.name}/><figcaption>{image.name}</figcaption><button type="button" aria-label={'移除图片：'+image.name} disabled={action.busy||imageBusy} onClick={()=>{setImages(current=>current.filter((_,n)=>n!==i));key.current=createRequestId()}}>移除</button></figure>)}</div><button type="button" className="repair-photo-upload" disabled={images.length>=3||imageBusy||action.busy} onClick={()=>imageInput.current?.click()}>{imageBusy?'正在读取…':'上传图片'}</button>{imageError&&<p role="alert">{imageError}</p>}</fieldset>
            {action.feedback}
            <button
              className="c-primary"
              disabled={
                action.busy || imageBusy ||
                !type ||
                (structured ? !campus || !buildingId || !room : !location.trim()) ||
                !description.trim()
              }
            >
              确认提交
            </button>
          </form>
        </LoadState>
      </Panel>
    </div>
  );
}
export function RepairDetail({ role }: { role: PortalRole }) {
  const { id } = useParams();
  const resource = useCData<{ repair: Repair }>(
    "/repairs/" + encodeURIComponent(id || ""),
  );
  const action = useAction(resource.reload),
    [reason, setReason] = useState(""),
    [note, setNote] = useState("");
  const [conclusion, setConclusion] = useState(""),
    [followUp, setFollowUp] = useState(""),
    [owner, setOwner] = useState("");
  const key = useRef(createRequestId());
  const changed = () => {
    key.current = createRequestId();
  };
  const act = (path: string, body: object, message: string) =>
    void action.run(
      () =>
        send("/repairs/" + id + "/" + path, {
          ...body,
          version: resource.data!.repair.version,
          requestId: key.current,
        }),
      message,
      () => {
        changed();
      },
    );
  const r = resource.data?.repair;
  return (
    <div className="c-page">
      {role !== "student" && <Link to={"/" + role + "/repairs"}>← 返回报修列表</Link>}
      {role === "student" ? <StudentPageIntro service="repairs" title="报修进度" /> : <h1>报修进度</h1>}
      <LoadState resource={resource}>
        {r && (
          <>
            <Panel title={r.repairType + " · " + r.location}>
              <p>报修编号：{r.id}</p>
              <p>
                {role === "student" ? studentRepairLabel(r.status) : r.statusLabel}
                {role !== "student" && r.responseOverdue ? " · 异议回应已超时" : ""}
              </p>
              <div className="repair-next-step">
                <strong>{role === "student" && r.terminal ? "办理结果" : "下一步"}</strong>
                <span>{nextRepairStep(r.status)}</span>
              </div>
              {role === "student" && r.status === "pending_assignment" && (
                <p className="claim-estimate">
                  {r.claimOverdue
                    ? "已超过预计接单时间，系统已将事项保留在后勤待办中。"
                    : `预计 ${r.minutesUntilClaim ?? 30} 分钟内接单${
                        r.claimDueAt ? `，最晚约 ${new Date(r.claimDueAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}` : ""
                      }。`}
                </p>
              )}
              <p>{r.description}</p>
              <RepairImageGallery repairId={r.id} images={r.images}/>
              <p>
                提交时间：{when(r.createdAt)} · 后勤：
                {r.claimantName || (role === "student" ? "等待接单" : "待后勤分配")}
              </p>
              {r.result && <p>后勤处置结果：{r.result.text}</p>}
              {r.feedback && (
                <p>
                  学生反馈：
                  {r.feedback.decision === "satisfied"
                    ? "满意"
                    : r.feedback.reason}
                </p>
              )}
              {r.response && <p>后勤说明：{r.response.text}</p>}
              {r.coordination && (
                <p>
                  协调结论：{r.coordination.conclusion} · 后续：
                  {r.coordination.followUp} · 负责人：{r.coordination.owner} ·{" "}
                  {when(r.coordination.dueAt)}
                </p>
              )}
              <details>
                <summary>完整记录</summary>
                {r.history.map((h, i) => (
                  <p key={h.id || i}>
                    {when(h.at)}　{h.detail}
                  </p>
                ))}
              </details>
            </Panel>
            {role === "student" && r.status === "awaiting_feedback" && (
              <Panel title="确认维修结果">
                <div className="c-form">
                  <label>
                    异议原因
                    <textarea
                      maxLength={1000}
                      value={reason}
                      onChange={(e) => {
                        setReason(e.target.value);
                        changed();
                      }}
                    />
                  </label>
                  {action.feedback}
                  <div className="c-actions">
                    <button
                      className="c-primary"
                      disabled={action.busy}
                      onClick={() =>
                        act(
                          "feedback",
                          { decision: "satisfied" },
                          "已确认维修结果",
                        )
                      }
                    >
                      满意，确认解决
                    </button>
                    <button
                      disabled={action.busy || !reason.trim()}
                      onClick={() =>
                        act(
                          "feedback",
                          { decision: "objection", reason },
                          "异议已提交后勤",
                        )
                      }
                    >
                      提出一次异议
                    </button>
                  </div>
                </div>
              </Panel>
            )}
            {role === "counselor" && !r.terminal && (
              <Panel title="跟进提醒">
                <div className="c-form">
                  <label>
                    提醒说明
                    <textarea
                      value={note}
                      maxLength={1000}
                      onChange={(e) => {
                        setNote(e.target.value);
                        changed();
                      }}
                    />
                  </label>
                  {action.feedback}
                  <button
                    disabled={action.busy || !note.trim()}
                    onClick={() => act("remind", { note }, "提醒已发送")}
                  >
                    发送提醒
                  </button>
                </div>
              </Panel>
            )}
            {role === "counselor" && r.needsCoordination && (
                <Panel title="协调结案">
                  <form
                    className="c-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const submittedDate = String(new FormData(e.currentTarget).get("coordinationDueAt") || "");
                      void action.run(async () => {
                        const timestamp = Date.parse(submittedDate);
                        if (!Number.isFinite(timestamp) || timestamp <= Date.now()) {
                          throw new Error("请选择有效且晚于现在的后续时间。");
                        }
                        return send("/repairs/" + id + "/coordinate", {
                          conclusion, followUp, owner,
                          dueAt: new Date(timestamp).toISOString(),
                          version: r.version,
                          requestId: key.current,
                        });
                      },
                        "协调结案已记录",
                        changed,
                      );
                    }}
                  >
                    <label>
                      事实与协调结论
                      <textarea
                        required
                        maxLength={1000}
                        value={conclusion}
                        onChange={(e) => {
                          setConclusion(e.target.value);
                          changed();
                        }}
                      />
                    </label>
                    <label>
                      后续动作
                      <textarea
                        required
                        maxLength={1000}
                        value={followUp}
                        onChange={(e) => {
                          setFollowUp(e.target.value);
                          changed();
                        }}
                      />
                    </label>
                    <label>
                      负责人
                      <input
                        required
                        value={owner}
                        onChange={(e) => {
                          setOwner(e.target.value);
                          changed();
                        }}
                      />
                    </label>
                    <label>
                      后续时间
                      <input
                        required
                        type="datetime-local"
                        name="coordinationDueAt"
                        onChange={(e) => {
                          changed();
                        }}
                      />
                    </label>
                    <p>协调结案记录双方说明及后续安排。</p>
                    {action.feedback}
                    <button className="c-primary" disabled={action.busy}>
                      确认协调结案
                    </button>
                  </form>
                </Panel>
              )}
          </>
        )}
      </LoadState>
    </div>
  );
}
