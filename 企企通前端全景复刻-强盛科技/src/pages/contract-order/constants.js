// 合同管理与订单协同公共字典、模板库、纯辅助函数（组织选项均通过 selectOrgOptions(state) 动态派生）
import { nextDocNo, TODAY } from '../../store/srmStore';

export const TAX_OPTIONS = [
  { value: 'J13', label: 'J13 (13%增值税)', rate: 13 },
  { value: 'J9', label: 'J9 (9%增值税)', rate: 9 },
  { value: 'J6', label: 'J6 (6%服务税)', rate: 6 },
  { value: 'J0', label: 'J0 (0%免税)', rate: 0 },
];

export const PAYMENT_TERMS_OPTIONS = [
  '30 DAYS AMS',
  '45 DAYS AMS',
  '60 DAYS AMS',
  '90 DAYS AMS',
  '货到付款(COD)',
  '预付30%尾款月结',
];

export const PAYMENT_METHOD_OPTIONS = ['银行电汇', '银行承兑', '商业承兑', '信用证(L/C)'];
export const CURRENCY_OPTIONS = ['人民币', '美元', '欧元', '港币'];
export const PERFORM_MODE_OPTIONS = ['按采购订单分批履约', '按交货计划排程', '订单协同', '一次性验收履约'];
export const PO_TYPE_OPTIONS = ['标准订单', '补货订单', '退货订单', '委外订单'];
export const DELIVERY_ARRANGEMENT_OPTIONS = ['送货通知', '交货计划', '订单行'];

export const REJECT_REASON_OPTIONS = ['拒绝交期', '拒绝价格', '拒绝数量', '拒绝交货地址', '其他拒绝'];
export const RESP_PARTY_OPTIONS = ['采购方', '供应商'];

// 责任方联动过滤（彻底避免“选供应商却显示采方原因”的逻辑错配）
export const RESP_REASON_BY_PARTY = {
  采购方: [
    '采方原因：不足交货期',
    '采方原因：临时加量超月度锁产',
    '采方原因：规格变更或ECN待定',
    '采方原因：价格主数据尚未更新',
  ],
  供应商: [
    '供方原因：产线/挂具排产满载',
    '供方原因：上游晶圆/原材料短缺',
    '供方原因：设备检修需分批交付',
    '供方原因：包装/认证资料准备顺延',
  ],
};

export const CONTRACT_TEMPLATES = [
  {
    code: 'CTPL-01',
    name: '强盛科技标准采购框架合同模板',
    performMode: '按采购订单分批履约',
    clauses: [
      { itemNo: 'CL-1001', itemName: '产能保供与晶圆优先排片条款', itemType: '核心商务条款', version: 1, isChanged: '否', sourceType: '标准条款库', content: '乙方须按季度滚动预测预留核心产能，紧缺周期优先保障甲方产线齐套。' },
      { itemNo: 'CL-1002', itemName: '批次失效赔偿与8D响应时效(24H临时对策/72H根因)', itemType: '质量保证条款', version: 1, isChanged: '否', sourceType: '标准条款库', content: '来料不良须24小时提交D3围堵、72小时提交完整8D根因改善报告。' },
      { itemNo: 'CL-1003', itemName: '月结对账与数电专票开具约定', itemType: '结算条款', version: 1, isChanged: '否', sourceType: '标准条款库', content: '双方于每月25日前在强盛SRM核对收退货凭证并按约定账期结算。' },
    ],
  },
  {
    code: 'CTPL-02',
    name: '强盛科技委外加工及模具协议模板',
    performMode: '订单协同',
    clauses: [
      { itemNo: 'CL-3001', itemName: '专用夹具/模具产权归属与损耗率约定', itemType: '委外加工条款', version: 1, isChanged: '否', sourceType: '标准条款库', content: '甲方出资模具及专用挂具归甲方独有，乙方妥善保养并控制加工损耗在约定上限内。' },
      { itemNo: 'CL-3002', itemName: '首件封样与CPK制程能力保障条款', itemType: '质量保证条款', version: 1, isChanged: '否', sourceType: '标准条款库', content: '关键尺寸CPK≥1.33，外观A级面按封样限度板检验。' },
    ],
  },
  {
    code: 'CTPL-03',
    name: '强盛科技安规与环保合规专项协议模板',
    performMode: '按交货计划排程',
    clauses: [
      { itemNo: 'CL-2001', itemName: '电芯/安规件热失控零容忍与产品责任险条款', itemType: '安规红线条款', version: 1, isChanged: '否', sourceType: '标准条款库', content: '须持续保持UL/CE/3C/UN38.3及RoHS 2.0有效证书，严禁擅自变更关键BOM。' },
    ],
  },
];

export const CLAUSE_LIBRARY = [
  { itemNo: 'CL-1001', itemName: '产能保供与晶圆优先排片条款', itemType: '核心商务条款', version: 1, isChanged: '否', sourceType: '标准条款库', content: '乙方须按滚动预测预留核心产线产能，遇市场紧缺优先保障强盛科技齐套交付。' },
  { itemNo: 'CL-1002', itemName: '批次失效赔偿与8D响应时效(24H临时对策/72H根因)', itemType: '质量保证条款', version: 1, isChanged: '否', sourceType: '标准条款库', content: '批次DPPM上限150，出现不良须24H围堵、72H提交完整8D改善报告。' },
  { itemNo: 'CL-1003', itemName: '月结对账与数电专票开具约定', itemType: '结算条款', version: 1, isChanged: '否', sourceType: '标准条款库', content: '双方按SRM库存对账单结算，乙方须在确认后5个工作日内开具13%增值税专票。' },
  { itemNo: 'CL-1004', itemName: '知识产权保护与保密协议条款(NDA)', itemType: '合规保密条款', version: 1, isChanged: '否', sourceType: '标准条款库', content: '乙方对强盛科技Gerber图纸、3D结构、固件源码及价格负有永久保密义务。' },
  { itemNo: 'CL-2001', itemName: '电芯热失控零容忍与产品责任险条款', itemType: '安规红线条款', version: 1, isChanged: '否', sourceType: '标准条款库', content: '电芯出厂须全检OCV压差与内阻配组，须投保不低于5000万元产品责任险。' },
  { itemNo: 'CL-3001', itemName: '专用阳极夹具产权归属与损耗率约定', itemType: '委外加工条款', version: 1, isChanged: '否', sourceType: '标准条款库', content: '专用模具/夹具所有权归强盛科技，未经书面许可禁止用于任何第三方加工。' },
];

export function taxRateByCode(code) {
  return TAX_OPTIONS.find(t => t.value === code)?.rate ?? 13;
}

export function createBlankContract(state, actor) {
  const firstSup = (state.suppliers || []).find(s => s.stage === '合格供应商') || state.suppliers?.[0];
  const tpl = CONTRACT_TEMPLATES[0];
  return {
    id: `CON-${Date.now()}`,
    contractNo: nextDocNo('CN', (state.contracts || []).map(c => c.contractNo)),
    contractName: '',
    contractDesc: '',
    returnReason: '',
    contractType: '简式合同',
    templateCode: tpl.code,
    templateName: tpl.name,
    approvalNote: '',
    version: 1,
    performMode: tpl.performMode,
    supplierEls: firstSup?.elsAccount || '31015852',
    supplierName: firstSup?.name || '深圳纳芯微源半导体有限公司',
    status: '新建',
    approvalStatus: '未审批',
    currency: '人民币',
    totalAmount: 500000,
    isESign: '是',
    signInitiated: '否',
    signStatus: '未签署',
    companyCode: 'G01_深圳强盛科技股份有限公司',
    purchaseOrg: 'C01_强盛集团战略采购中心',
    purchaseGroup: 'Z01_IC与功率半导体组',
    signPlace: '深圳市南山区',
    signDate: TODAY,
    effectiveDate: TODAY,
    expiryDate: '2027-12-02',
    buyerOwner: actor,
    buyerPhone: '13823508802',
    buyerEmail: 'chenyp@qstech.com',
    sellerOwner: firstSup?.contactName || '赵怡',
    sellerPhone: firstSup?.regMobile || '13922801585',
    sellerEmail: firstSup?.contactEmail || 'sales@supplier.com',
    createdBy: actor,
    createdDate: `${TODAY} 10:00:00`,
    clauses: structuredClone(tpl.clauses),
    milestones: [
      { seq: 1, stageName: '首期签约备料', ratio: 30, planDate: TODAY, amount: 150000, status: '待执行', remark: '' },
      { seq: 2, stageName: '量产履约月结', ratio: 70, planDate: '2027-12-02', amount: 350000, status: '待执行', remark: '' },
    ],
    attachments: [],
    historyLogs: [],
  };
}

export function createBlankPo(state, actor) {
  const firstSup = (state.suppliers || []).find(s => s.stage === '合格供应商') || state.suppliers?.[0];
  return {
    id: `PO-${Date.now()}`,
    poNo: nextDocNo('PO', (state.purchaseOrders || []).map(p => p.poNo)),
    poDate: TODAY,
    version: 1,
    poType: '标准订单',
    title: '',
    supplierEls: firstSup?.elsAccount || '31015852',
    supplierCompanyCode: firstSup?.erpCode?.slice(-4) || 'NC01',
    supplierName: firstSup?.name || '深圳纳芯微源半导体有限公司',
    orderStatus: '新建',
    publishStatus: '未发布',
    deliveryStatus: '未交货',
    approvalStatus: '未审批',
    needApproval: '否',
    autoSend: '是',
    isUrgent: '否',
    enableBom: '否',
    frozenFlag: '未冻结',
    erpSync: '待推送ERP',
    companyCode: 'G01_深圳强盛科技股份有限公司',
    purchaseOrg: 'C01_强盛集团战略采购中心',
    purchaseGroup: 'Z01_IC与功率半导体组',
    paymentTerms: '60 DAYS AMS',
    paymentMethod: '银行电汇',
    currency: '人民币',
    baseCurrency: '人民币',
    exchangeRate: 1,
    contractNo: '',
    contractName: '',
    deliveryAddress: '东莞市塘厦镇强盛智能制造产业园A1栋1F恒温IC中心仓',
    receiver: '李峰',
    receiverPhone: '13823508803',
    buyerOwner: actor,
    sellerOwner: firstSup?.contactName || '赵怡',
    buyerRemark: '',
    sellerRemark: '',
    sourceType: 'SRM手工新建',
    items: [],
    deliveryPlans: [],
    bomItems: [],
    feeItems: [],
    attachments: [],
    changeLogs: [],
  };
}

// 动态按物料品类生成真实 MES 制造制程节点（不再千料一面写死“晶圆测试”）
export function buildMaterialMilestones(item, po) {
  const code = String(item?.materialCode || '').toUpperCase();
  const name = String(item?.materialName || '');
  const qty = Number(item?.orderQty) || 1;
  const shipped = Number(item?.shippedQty) || 0;
  const recv = Number(item?.receivedQty) || 0;
  const ratio = Math.min(100, Math.round(((recv || shipped * 0.8) / qty) * 100));

  let steps;
  if (code.startsWith('IC-') || /芯片|半导体|IC/.test(name)) {
    steps = ['晶圆划片与固晶键合', '塑封固化与电性FT测试', 'X-Ray空洞率抽检/MSL3编带', '出厂CoC签发与冷链装箱'];
  } else if (code.startsWith('BAT-') || /电芯|电池/.test(name)) {
    steps = ['极片涂布辊压与卷绕', '注液化成与高温老化', 'OCV压差/内阻全检配组', 'UN38.3防爆包装待装车'];
  } else if (code.startsWith('STR-') || /铝壳|CNC|塑胶|插脚/.test(name)) {
    steps = ['铝材挤压/模具注塑成型', '五轴CNC精加工与去毛刺', '喷砂深空灰阳极氧化', 'CMM三次元全检与吸塑装箱'];
  } else if (code.startsWith('PKG-') || /彩盒|包材/.test(name)) {
    steps = ['FSC灰板裁切与四色胶印', '局部UV覆膜与银卡击凸', 'EAN条码自动扫码等级校验', '打托防潮缠膜待发运'];
  } else {
    steps = ['备料投产与产线首件确认', '主制程加工与过程巡检', 'OQC成品功能与可靠性测试', '贴强盛QR箱唛待发运'];
  }

  return steps.map((label, idx) => {
    const threshold = (idx + 1) * 25;
    const isDone = po?.orderStatus === '已确认' && (ratio >= threshold || (idx === 0 && po?.orderStatus === '已确认'));
    const isCurrent = !isDone && (idx === 0 || ratio >= idx * 25);
    return {
      seq: idx + 1,
      label,
      status: isDone ? '已完成' : isCurrent ? '进行中' : '待开始',
      pct: isDone ? 100 : isCurrent ? Math.max(35, ratio) : 0,
    };
  });
}

// 生成可下载的干净 HTML 合同/订单归档文件（杜绝 .pdf.txt 假扩展名）
export function downloadHtmlArchive(filename, title, bodyHtml) {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;color:#262626;padding:32px;max-width:920px;margin:0 auto;line-height:1.6}
h1{font-size:20px;border-bottom:2px solid #262626;padding-bottom:10px}table{width:100%;border-collapse:collapse;margin:14px 0;font-size:12.5px}
th,td{border:1px solid #8c8c8c;padding:6px 8px;text-align:left}th{background:#f5f5f5}.num{text-align:right;font-family:monospace}
.meta{display:grid;grid-template-columns:1fr 1fr;gap:8px;background:#fafafa;border:1px solid #d9d9d9;padding:12px;margin:12px 0;font-size:13px}</style>
</head><body>${bodyHtml}</body></html>`;
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.html') ? filename : `${filename}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
