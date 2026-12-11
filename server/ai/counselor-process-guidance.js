// Give operational guidance for common questions when there is no verified case-specific source.
// Match both the subject and the requested action, so mentions of a topic alone never choose a reply.
const application = /申请|申报|申诉|报名|表单|材料|流程|办理/
const group = /群聊|群里|群内|工作群|班级群|年级群|辅导员群|全班|公开|发群|转群/
const asked = /怎么|怎样|如何|哪里|哪儿|找谁|联系谁|能不能|可以|是否|合适|要不要|是不是/
const asksCause = /是不是|是否|就算|等同|等于|代表|意味着|说明|算是|一定/
const privacyIntents = new Set(['third-party-sharing', 'self-disclosure'])

const guidance = [
  {
    intent: 'eligibility-source',
    matches: text => /资格|申请条件|申报条件|报名条件/.test(text) &&
      /在哪(?:里|儿)?查|哪里(?:查|看)|哪(?:里|儿)能查|查阅.{0,8}(?:入口|渠道)|从哪.{0,8}(?:看|查)|怎么找.{0,8}(?:原文|通知)|查询入口/.test(text),
    answer: '到本项目当年度的正式申报通知中查看「申请对象」或「申请条件」，并核对发布单位、适用范围和版本。若找不到该通知，可向项目发布方索取链接或原文。',
  },
  {
    intent: 'amendment-and-queue',
    matches: text => application.test(text) && /修改|更正|改一下|改填/.test(text) &&
      /排队|队列|顺序|原受理时间/.test(text),
    answer: '通过原申请详情或受理方核对能否在原记录内修改，以及修改后是否保留原受理时间和排队顺序。只有经办方确认后才按其方式更正，避免自行撤回和重复提交。',
  },
  {
    intent: 'withdrawal-channel',
    matches: text => application.test(text) && asked.test(text) && !/不想|不打算|不用|无需|不是要/.test(text) &&
      /(?:想|需要|希望|如何|怎么|怎样|能否|可以|能不能).{0,2}(?:撤回|撤销|取消)|撤回.{0,5}(?:入口|按钮|在哪里)/.test(text),
    answer: '打开原提交渠道中的本人申请记录，查看是否有撤回入口和撤回条件。若页面无入口或状态不允许操作，凭申请编号通过原渠道联系受理方，确认能否撤回及如何留存确认记录。',
  },
  {
    intent: 'edit-and-submit-permission',
    matches: text => /(?:帮|替|代)(?:我|他|她|学生|本人)?.{0,16}(?:修改|更正|改一下|改一改|改掉|改好|把.{0,8}改)|代.{0,4}(?:填|改)/.test(text) &&
      /表里|表单|申请|材料|信息|填报/.test(text) && /提交|交上去|递交|报上去/.test(text),
    answer: '我可以帮你列出要更正的字段和核对清单。请申请人先核对新旧内容，再由本人或按流程明确授权的经办人通过原渠道提交。已锁定的申请，先向受理方问清更正方式并保存记录。',
  },
  {
    intent: 'incomplete-document',
    matches: text => /(?:少|漏|缺|没|未).{0,7}(?:章|签名|签字)|缺项|容缺|补盖|补签/.test(text) &&
      /先.{0,8}(?:交|提交|受理|递交|上传)|之后.{0,5}补|后补|容缺/.test(text),
    answer: '目前缺少允许容缺的适用依据，无法确认这份材料可带缺项办理。请核对本次通知的材料要求，向受理方询问是否接受补章或补签，以及补正时限和提交方式。',
  },
  {
    intent: 'stale-status',
    matches: text => /状态|进度|办理记录|申请记录/.test(text) &&
      /没变化|未更新|没有更新|不变|没动|停在|卡在|停留/.test(text) &&
      asksCause.test(text) && /退回|驳回|拒绝|审核(?:失败|通过)|已通过/.test(text),
    answer: '进度没有更新，只能说明页面暂时没有新记录。是否退回或驳回，要看正式结果、退回说明或补正通知。请凭申请编号和最后更新时间向原受理方核对当前环节及是否需要补充。',
  },
  {
    intent: 'review-contact',
    matches: text => /待审核|待审|审核中|审批中|等待审批/.test(text) &&
      /哪(?:个|位).{0,8}(?:岗位|部门|人员|老师|人)|找谁|问谁|联系谁|哪个环节的经办/.test(text),
    answer: '先看原申请详情或本次通知标注的受理人、经办岗位或咨询入口。页面没有注明时，带申请编号通过原提交渠道联系受理方，请其确认当前环节及承办岗位。',
  },
  {
    intent: 'publicity-versus-decision',
    matches: text => /公示|拟通过|拟录取|候选名单/.test(text) &&
      /获批|正式|最终|批准|通过|录取|生效/.test(text) &&
      (asksCause.test(text) || /先.{0,8}(?:公示|正式)|还是先/.test(text)),
    answer: text => {
      const stage = '拟定结果如需公示，一般先公示供核对，再按程序确认正式决定。最终是否批准、录取或生效，以本事项的正式结果为准。请查看本次通知中的后续安排。'
      return /公示期|公示.{0,8}(?:几天|多久|期限|截止)/.test(text)
        ? stage + '公示时长另查本次公示的起止日期；文件没写明时，向发布方核对。'
        : stage
    },
  },
  {
    intent: 'third-party-sharing',
    matches: text => /同学让|他(?:的|本人)|她(?:的|本人)|其他同学|他人|别人/.test(text) &&
      /截图|材料|申请记录|申请表|回执|照片|视频|证明/.test(text) && /发|传|转|分享/.test(text) && group.test(text),
    answer: '先向当事人核对授权是否覆盖这份材料、办理用途和群内接收人。含有他人学号或家庭信息的原件不要在群里公开。需要办理时请用有权限人员的正式私下渠道，仅提交必要内容。对外说明前先脱敏。',
  },
  {
    intent: 'self-disclosure',
    matches: text => /本人|我自己|我的|自己的/.test(text) &&
      /困难|家庭情况|隐私|病情|个人信息/.test(text) && /公开|发到|发给|分享|披露/.test(text) &&
      /全班|班级群|年级群|公开群/.test(text),
    answer: '你的同意说明你愿意分享，但全班群里的信息可能被保存和转发。建议只公开求助所需的信息，把具体困难和证明材料通过正式私下渠道交给辅导员或负责老师，并先确认可见范围。',
  },
  {
    intent: 'login-code-expired',
    matches: text => /验证码|动态码|短信码|校验码/.test(text) &&
      /过期|失效|超时|不再有效|没收到|收不到|未收到/.test(text) &&
      (/登录|验证/.test(text) || application.test(text)),
    answer: text => {
      const received = /没收到|收不到|未收到/.test(text)
        ? '先核对验证号码是否正确、短信是否被拦截，再从原官方登录页重新获取验证码。'
        : '回到原官方登录页，点击重新获取验证码，使用最新验证码完成验证。'
      const resume = '重新登录后，从原申请记录或草稿继续。'
      return received + resume + (/截止|到期/.test(text)
        ? '若临近截止，请保留异常页面和时间的截图，及时联系本次申报的受理方与平台技术支持，核对可用办理方式。'
        : '若反复失败，请通过平台公布的技术支持渠道反馈。')
    },
  },
  {
    intent: 'air-conditioner-triage',
    matches: text => /空调|冷气/.test(text) && /自习|教室|教学楼|阅览|实验室/.test(text) &&
      /温度|太低|太高|很冷|很热|冷热|制冷|制热/.test(text) && /问|核对|定位|报修|排查/.test(text),
    answer: '可以问：「是哪栋楼、哪间自习室或哪个座位区域？什么时候开始偏冷或偏热，持续了多久？其他区域或其他同学也有同样感受吗？」记录位置、时段和影响范围后，再按原报修渠道提交或补充。',
  },
  {
    intent: 'hot-water-triage',
    matches: text => /热水|水温/.test(text) && /忽冷忽热|冷一阵|一会儿冷|温度波动|不稳定/.test(text) &&
      /宿舍|寝室|公寓|浴室|淋浴/.test(text) && /描述|报修|核对|检查|排查/.test(text),
    answer: '写清哪栋楼、哪间宿舍或哪个浴室，在哪些时段发生，水温何时从热变冷、持续多久，以及同层其他用水点是否也有这个现象。按现场观察补充原报修单，便于维修人员定位范围。',
  },
  {
    intent: 'access-card-triage',
    matches: text => /门禁|读卡器/.test(text) && /卡|刷卡/.test(text) &&
      /个人|设备|区分|排查|判断/.test(text),
    answer: '让持卡人确认本人卡能否打开其他有权限的门，再请另一位有权限的用户测试同一处门禁。只有本人卡异常时先核对权限或卡片，多张有权限的卡都打不开同一处门禁时，请记录地点、时间和提示，走正式报修渠道。',
  },
  {
    intent: 'food-incident-evidence',
    matches: text => /食堂|餐厅|供餐|餐饮/.test(text) && /异物|杂物|杂质|食品投诉/.test(text) &&
      /处理|反馈|投诉|证据|保留|留存|留证/.test(text),
    answer: '暂停食用，拍照保留菜品及异物情况，记录就餐时间、食堂和档口，并保留订单或付款凭证。通过食堂现场负责人或学校公布的餐饮反馈渠道反映，留下受理记录以便跟进。',
  },
]

export function counselorProcessGuidance(facts) {
  if (facts.conflicts.length) return null
  const result = guidance.find(rule => rule.matches(facts.text))
  // Broad policy tags such as 公示 are also found in questions about the stage itself.
  if (!result || (facts.policyTopic && !privacyIntents.has(result.intent) &&
    !['eligibility-source', 'publicity-versus-decision'].includes(result.intent))) return null
  return { intent: result.intent, answer: typeof result.answer === 'function' ? result.answer(facts.text) : result.answer }
}
