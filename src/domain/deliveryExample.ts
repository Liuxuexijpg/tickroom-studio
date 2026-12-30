import type { ItemType, Project, Task, Workspace, Milestone } from './model.ts'
import { blankWorkspace } from './seed.ts'
import { workflows } from './workflow.ts'
import { dateKey, offsetDate } from './dates.ts'

// Offsets keep the handoff to integration visible on the day the example opens.
export function deliveryExample(now = new Date()): Workspace {
  const day = (n: number) => offsetDate(n, now)
  const id = 'sample-warehouse'
  const stages = [...workflows.find((w) => w.id === 'contract')!.stages]
  const stageIds = stages.map((_, i) => 'step-' + (i + 1))
  const ends = [-81, -71, -66, -60, -49, -38, -5, 5, 17, 24, 38, 44, 74]
  const stagePlans = Object.fromEntries(
    ends.map((end, i) => [
      stageIds[i],
      {
        start: day(i ? ends[i - 1] + 1 : -84),
        end: day(end),
      },
    ]),
  )
  const node = (
    step: number,
    title: string,
    deliverable: string,
    criteria: string,
    result: Milestone['result'] = 'pending',
    record = '',
  ): Milestone => ({
    id: 'check-' + step,
    stageId: stageIds[step - 1],
    title,
    due: day(ends[step - 1]),
    deliverable,
    criteria,
    result,
    record,
  })
  const milestones = [
    node(
      4,
      '立项确认',
      '合同附件、项目计划、责任分工表',
      '双方确认范围、资源和节点款条件',
      'accepted',
      '双方项目经理签署启动纪要。',
    ),
    node(
      5,
      '需求基线评审',
      '需求规格书、条码规则、验收用例矩阵',
      '收货、上架、拣货、出库及盘点场景均有验收用例',
      'accepted',
      '仓库主管确认 26 条需求，二期需求单独登记。',
    ),
    node(
      6,
      '接口方案评审',
      '接口清单、状态流转图、数据字典',
      'ERP、仓储系统和手持终端对齐单据键及错误码',
      'accepted',
      '冻结接口规范 v1.2，保留重试联调用例。',
    ),
    node(
      7,
      '开发提测',
      '提测包、单测及代码评审记录',
      '核心模块单测通过，测试环境部署完成',
      'accepted',
      '提测版本 0.8.0 已部署，单元测试 136 项通过。',
    ),
    node(
      8,
      '联调复验',
      '端到端联调报告、回执对账表、缺陷关闭截图',
      '重复回执不重复扣减，异常重试后两端库存一致',
      'revision',
      '首轮 18 条链路通过 16 条。出库超时重发时出现二次扣减，待修复后复验。',
    ),
    node(
      9,
      '系统测试准出',
      '测试报告、回归记录、性能基线',
      '阻断和严重缺陷清零，库存对账差异为零',
    ),
    node(
      10,
      '用户阶段验收',
      'UAT 签字单、关键用户培训记录',
      '两个试点库的关键用户完成盘点和出入库验收',
    ),
    node(
      11,
      '试运行评估',
      '上线清单、运行日报、应急演练记录',
      '连续 7 天日结对账一致，无阻断故障',
    ),
    node(
      12,
      '项目终验',
      '终验报告、交付清单、运维手册',
      '合同交付物齐套，完成管理员培训及双方签字',
    ),
    node(
      13,
      '质保交接',
      '服务工单清单、运维交接记录',
      '遗留问题关闭，值守联系人和升级路径确认',
    ),
  ]
  const project: Project = {
    id,
    name: '星港仓储协同平台',
    experience: {
      alias: '某物流企业仓储协同平台',
      domain: '仓储与物流',
      role: '接口开发工程师',
      scale: '两个试点仓库',
      scope: '库存同步、异常回执处理与联调验证',
      stack: '接口幂等、链路追踪',
      challenge: '网络超时后，同一出库回执可能导致重复扣减。',
      action: '模拟超时和乱序场景，核对库存流水并复现重复扣减。',
      outcome: '已定位问题并提交复现记录，修复后的回归结果待确认。',
      evidence: '联调记录 · 出库回执',
      growth: '按业务单据核验最终库存，避免只看接口响应是否成功。',
    },
    color: '#3966dd',
    stages,
    stageIds,
    stagePlans,
    milestones,
    stage: 7,
    progress: 62,
    archived: false,
    start: day(-84),
    due: day(44),
    block: '出库回执重试会重复扣减库存，需修复后复验。',
    delivery: '生产版本与全套交付资料',
  }
  const tasks: Task[] = []
  function task(
    step: number,
    offset: number,
    title: string,
    itemType: ItemType,
    description: string,
    state: Task['status'] | 'done' = 'done',
    priority: Task['priority'] = 'medium',
    estimateMinutes = 60,
  ) {
    const done = state === 'done'
    const t: Task = {
      id: 'sample-task-' + (tasks.length + 1),
      area: 'work',
      source: id,
      stageId: stageIds[step - 1],
      milestoneId: milestones.find((m) => m.stageId === stageIds[step - 1])?.id,
      title,
      itemType,
      description,
      priority,
      estimateMinutes,
      status: done ? 'todo' : state,
      done,
      due: day(offset),
      completedOn: done ? day(offset) : undefined,
    }
    tasks.push(t)
    return t.id
  }
  task(
    1,
    -83,
    '走访两个试点仓库',
    'requirement',
    '梳理纸质拣货、库存差异与手工对账耗时。',
  )
  task(
    1,
    -81,
    '完成商机评估与投标决策',
    'bid',
    '测算实施成本、接口风险及交付周期，提交投标评审。',
  )
  task(
    2,
    -79,
    '核对招标资质和废标条款',
    'bid',
    '逐项标明强制条款、证明文件和负责人。',
  )
  task(
    2,
    -75,
    '编制技术响应矩阵与演示脚本',
    'bid',
    '覆盖扫码收货、波次拣货和库存追溯。',
  )
  task(
    2,
    -71,
    '复核分项报价和投标文件',
    'bid',
    '校对软硬件清单、工期承诺和签章页。',
  )
  task(3, -69, '递交投标文件并完成演示', 'bid', '留存递交回执和评标问答。')
  task(3, -66, '回复接口改造澄清函', 'bid', '确认 ERP 改造边界，归档中标通知。')
  task(
    4,
    -63,
    '签订合同并拆分交付节点',
    'task',
    '明确验收材料、试运行起算条件及交付责任。',
  )
  task(
    4,
    -60,
    '召开立项会并确认责任人',
    'task',
    '确定仓库、ERP 及实施团队的周会节奏。',
  )
  task(
    5,
    -57,
    '梳理收货上架和批次追溯',
    'requirement',
    '形成正常收货、拒收、拆包三类流程。',
  )
  task(
    5,
    -54,
    '确认拣货、缺货及退库规则',
    'requirement',
    '明确取消出库、批次替换和负库存处理。',
  )
  task(
    5,
    -49,
    '签署需求规格书与用例矩阵',
    'requirement',
    '对齐每条需求的验收标准并冻结一期范围。',
  )
  task(
    6,
    -46,
    '评审库存流水与库位模型',
    'task',
    '确定库区、货位、批次和库存流水的关联。',
  )
  task(
    6,
    -42,
    '对齐 ERP 接口与错误码',
    'requirement',
    '整理回执结构、超时补偿和查询接口。',
  )
  task(
    6,
    -38,
    '确认手持终端原型和接口基线',
    'task',
    '走查扫码、异常提示和弱网补传交互。',
  )
  task(
    7,
    -32,
    '实现基础资料与条码同步',
    'task',
    '按物料、仓库维度同步，记录增量游标。',
  )
  task(
    7,
    -25,
    '完成入库、移库和批次追溯',
    'task',
    '从扫码到上架生成可追溯流水。',
  )
  task(
    7,
    -16,
    '实现波次拣货和出库回传',
    'task',
    '校验库存占用、拣货数量与回执状态。',
  )
  task(
    7,
    -11,
    '开发盘点差异与对账报表',
    'task',
    '支持逐笔导出 ERP 与仓储系统之间的库存差异。',
  )
  task(
    7,
    -5,
    '完成代码评审并提交单测报告',
    'test',
    '136 条单测通过，完成提测部署。',
  )
  task(
    8,
    -4,
    '开通联调环境与 ERP 测试账套',
    'task',
    '核对环境地址、物料编码和两端仓库映射。',
  )
  const receipt = task(
    8,
    -2,
    '跑通扫码收货到库存回传',
    'test',
    '使用多批次样单核验库存流水与 ERP 回执。',
  )
  const bug = task(
    8,
    -1,
    '复现出库回执重复扣减',
    'bug',
    '模拟响应超时并重试，同一单据产生两笔扣减流水。已提交复现记录，修复和回归另行跟踪。',
  )
  const fix = task(
    8,
    0,
    '修复出库回执重复扣减',
    'fix',
    '按仓库、出库单和行号去重。重发相同回执时复用原结果，核对仅生成一条库存流水。',
    'doing',
    'high',
    120,
  )
  task(
    8,
    2,
    '等 ERP 团队补发异常样单',
    'task',
    '补充跨日重试、部分出库、回执乱序三组数据。',
    'waiting',
    'high',
    30,
  )
  tasks[tasks.length - 1].waiting = {
    contact: 'ERP 团队',
    material: '异常样单（跨日重试、部分出库和回执乱序）',
    followUp: day(1),
  }
  task(
    8,
    2,
    '验证重试与补偿链路',
    'test',
    '回放异常样单，逐笔比对出库数量、可用库存和冻结库存。',
    'todo',
    'high',
    90,
  )
  task(
    8,
    4,
    '整理联调对账表并提交复验',
    'fix',
    '补齐两条失败链路的回归证据，双方签署联调报告。',
    'todo',
    'medium',
  )
  task(
    9,
    8,
    '执行全链路系统测试',
    'test',
    '覆盖多仓调拨、盘点锁库、退库和取消。',
    'todo',
    'high',
    240,
  )
  task(
    9,
    12,
    '验证高峰并发扫码和弱网补传',
    'test',
    '记录吞吐、错误率和重试后的单据一致性。',
    'todo',
    'medium',
    120,
  )
  task(
    9,
    16,
    '完成缺陷回归与准出评审',
    'test',
    '核对阻断缺陷清零并归档测试报告。',
    'todo',
    'high',
  )
  task(
    10,
    20,
    '组织试点库关键用户验收',
    'test',
    '按实际班次覆盖收货、拣货、盘点和对账。',
    'todo',
    'high',
    180,
  )
  task(
    10,
    24,
    '确认 UAT 结论并取得签字',
    'task',
    '汇总用户反馈、遗留项和上线前置条件。',
    'todo',
  )
  task(
    11,
    26,
    '演练切换和回退方案',
    'test',
    '完成期初库存导入演练，核对备份可恢复。',
    'todo',
    'high',
    120,
  )
  task(
    11,
    30,
    '切换生产环境并开始试运行',
    'task',
    '冻结旧系统写入，导入期初库存并核对首单。',
    'todo',
    'high',
    240,
  )
  task(
    11,
    38,
    '汇总七天试运行对账结果',
    'task',
    '按日汇总库存差异和故障工单。',
    'todo',
  )
  task(
    12,
    40,
    '完成管理员培训与运维交接',
    'task',
    '移交部署手册、监控说明和应急联系人。',
    'todo',
  )
  task(
    12,
    44,
    '提交终验材料和签收清单',
    'task',
    '按合同逐项核验交付，留存双方签字件。',
    'todo',
    'high',
  )
  task(
    13,
    51,
    '进行上线后首周巡检',
    'task',
    '回访试点库主管，抽查接口失败率和库存一致性。',
    'todo',
    'low',
  )
  task(
    13,
    74,
    '关闭质保工单并完成服务移交',
    'task',
    '复核未决事项及后续技术支持渠道。',
    'todo',
    'medium',
  )
  const attach = (title: string, ids: string[]) => {
    const t = tasks.find((t) => t.title === title)!
    t.dependencyHold = 'todo'
    t.status = 'waiting'
    t.dependsOn = ids
    return t.id
  }
  const erp = tasks.find((t) => t.title === '等 ERP 团队补发异常样单')!
  const verify = attach('验证重试与补偿链路', [fix, erp.id])
  const report = attach('整理联调对账表并提交复验', [verify])
  attach('执行全链路系统测试', [report])
  const sampleNode = milestones.find((m) => m.title === '联调复验')!
  if (sampleNode)
    sampleNode.versions = [
      {
        id: 'sample-v1',
        day: day(-3),
        label: 'V1.0',
        materials: '出库接口清单.xlsx\n首轮测试记录.docx',
        criteria: '常规出库回传数量一致',
        changes: '首轮送审',
        reviewer: '试点仓负责人',
        reason: '重试时出现两笔扣减，需补充异常链路记录。',
        result: 'revision',
        final: false,
      },
      {
        id: 'sample-v2',
        day: day(0),
        label: 'V1.1 草稿',
        materials: '出库接口清单.xlsx\n重复扣减复现记录.docx\n联调对账表.xlsx',
        criteria: '同一单据跨日重发或乱序回传后，只扣减一次',
        changes: '增加重试场景、库存流水和补偿核对项。',
        reviewer: '',
        reason: '',
        result: 'pending',
        final: false,
      },
    ]
  const note = '联调记录 · 出库回执'
  const spec = 'ERP 接口清单'
  return {
    ...blankWorkspace(),
    seedDay: dateKey(now),
    projects: [project],
    insights: [
      {
        id: 'sample-idea',
        created: day(-1),
        kind: 'meeting',
        text: '接口返回成功，库存就一定正确吗？',
        background: '复查联调差异时，有一笔出库记录出现了两次。',
        principle: '用业务数据验证重试后的最终状态。',
        source: '联调评审会',
        question: '怎样设计一条能暴露重复扣减的回归用例？',
        action: '把异常重试纳入验收检查表',
        tags: '联调，幂等',
        projectId: id,
        note,
        reviewOn: day(0),
        reviews: [],
      },
    ],
    tasks,
    notes: {
      [note]:
        '# 出库回执重复扣减\n\n场景：ERP 已收货，但回执超时。模拟重发，观察到两笔库存流水。\n\n验收标准：相同单据行多次重试仍只扣减一次。\n\n参见 [[ERP 接口清单]]。',
      [spec]:
        '# ERP 接口清单 v1.2\n\n- 物料主数据增量同步\n- 收货上架回传\n- 出库确认与结果查询\n- 库存日结对账\n\n异常样单见 [[联调记录 · 出库回执]]。',
    },
    noteLinks: {
      [note]: { projectId: id, taskId: fix },
      [spec]: { projectId: id },
    },
    reports: {
      ['联调日报 · ' + day(-1)]:
        '首轮 18 条链路通过 16 条。出库回执超时重试时发生重复扣减，已确认复现条件。下一步修复并补做异常重试验证。',
    },
    sessions: [-2, -1, 0].map((offset, i) => {
      const end =
        offset === 0 ? now.getTime() : Date.parse(day(offset) + 'T16:30:00')
      return {
        start: end - (i + 1) * 25 * 60000,
        end,
        source: id,
        taskId: [receipt, bug, fix][i],
        round: true,
      }
    }),
  }
}
