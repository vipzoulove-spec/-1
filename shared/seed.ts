// 内置价目表：按店内价目表图片录入（单位：分）。可在「设置 → 价目表」里随时修改。
import type { PriceProduct, Variant } from './types'

type Seed = Omit<PriceProduct, 'id' | 'enabled' | 'sort'>

const y = (n: number): number => Math.round(n * 100)
const v = (id: string, name: string, price: number, extra: Partial<Variant> = {}): Variant => ({
  id,
  name,
  price: y(price),
  ...extra
})
const tiers = (pairs: [number, number][]): { qty: number; total: number }[] =>
  pairs.map(([qty, total]) => ({ qty, total: y(total) }))

const base = { minCharge: 0, minArea: 0, options: [], note: '' }

export const SEED_PRODUCTS: Seed[] = [
  {
    ...base,
    name: '数码黑白打印/复印',
    category: '打印复印',
    unit: '张',
    mode: 'unit',
    note: '黑白快印量大低至 8 分/面起，更多纸张咨询店员',
    variants: [v('a4s', 'A4 单面', 1), v('a4d', 'A4 双面', 1), v('a3s', 'A3 单面', 1), v('a3d', 'A3 双面', 2)]
  },
  {
    ...base,
    name: '数码彩色打印/复印',
    category: '打印复印',
    unit: '张',
    mode: 'unit',
    note: '彩色快印量大低至 1 毛/面起，更多纸张咨询店员',
    variants: [v('a4s', 'A4 单面', 1), v('a4d', 'A4 双面', 2), v('a3s', 'A3 单面', 2), v('a3d', 'A3 双面', 4)]
  },
  {
    ...base,
    name: '图纸打印/复印/扫描',
    category: '打印复印',
    unit: '张',
    mode: 'unit',
    note: '此项价格为少量需求，量大从优',
    variants: [
      ...(['A4', 'A3', 'A2', 'A1', 'A0'] as const).flatMap((s, i) => [
        v(`white_${s}`, `PDF白图 ${s}`, [1, 2, 10, 15, 20][i]),
        v(`blue_${s}`, `PDF蓝图 ${s}`, [1, 2, 10, 15, 20][i]),
        v(`color_${s}`, `PDF彩图 ${s}`, [2, 2, 10, 20, 30][i]),
        v(`scan_${s}`, `图纸扫描 ${s}`, [1, 2, 10, 20, 30][i])
      ])
    ]
  },
  {
    ...base,
    name: '文本装订/精装',
    category: '装订',
    unit: '本',
    mode: 'unit',
    note: '部分装订价格会受厚度和数量影响，以实际报价为准，量大从优',
    variants: [
      v('pw_a4', '皮纹纸/透明无线胶装 A4', 10),
      v('pw_a3', '皮纹纸/透明无线胶装 A3', 20),
      v('tb_a4', '250g铜版纸无线胶装 A4', 15),
      v('tb_a3', '250g铜版纸无线胶装 A3', 30),
      v('dk_a4', '打孔装订(夹条/铁圈) A4', 10),
      v('dk_a3', '打孔装订(夹条/铁圈) A3', 20),
      v('sx_a4', '锁线胶装 A4', 30),
      v('sx_a3', '锁线胶装 A3', 60),
      v('gx_a4', '古线装 A4', 60),
      v('gx_a3', '古线装 A3', 80),
      v('jz_a4', '普通硬壳精装 A4', 80),
      v('jz_a3', '普通硬壳精装 A3', 120)
    ]
  },
  {
    ...base,
    name: '铜版纸/双胶纸宣传彩页',
    category: '印刷',
    unit: '张',
    mode: 'tier_total',
    note: '按数量档位整档计价',
    variants: [
      v('210x140', '210×140mm', 0, {
        tiers: tiers([[500, 200], [1000, 150], [2000, 230], [3000, 280], [5000, 400], [10000, 600]])
      }),
      v('210x280', '210×280mm(A4)', 0, {
        tiers: tiers([[500, 260], [1000, 300], [2000, 450], [3000, 550], [5000, 800], [10000, 1200]])
      })
    ]
  },
  {
    ...base,
    name: '商务名片',
    category: '名片',
    unit: '张',
    mode: 'pack',
    note: '名片最快 1 小时出货；需要自带文件，排版另计',
    variants: [
      v('special', '特种纸(布纹/冰白/荷兰白/蛋壳) 当天取', 80, { packSize: 100 }),
      v('coated', '铜版纸 隔天取', 50, { packSize: 200 })
    ]
  },
  {
    ...base,
    name: '写真喷绘',
    category: '写真喷绘',
    unit: '件',
    mode: 'area',
    minArea: 1,
    note: '不足一方按一方算，另外单价（其他材质请询问客服）',
    variants: [
      v('snbj', '室内背胶', 60),
      v('ppbj', 'PP背胶', 60),
      v('gjxz', '高精相纸', 60),
      v('bdct', '白底车贴', 80),
      v('sndp', '室内灯片', 80),
      v('bjlg', '背胶+亮光板', 80),
      v('bdbd', '550白底灯布', 40),
      v('bjad', '背胶+5MM安迪板', 120),
      v('hdbd', '550黑底灯布', 50)
    ]
  },
  {
    ...base,
    name: '横幅',
    category: '写真喷绘',
    unit: '米',
    mode: 'unit',
    note: '50cm 宽，按长度计',
    variants: [v('hf50', '横幅 50cm宽', 15)]
  },
  {
    ...base,
    name: '展架',
    category: '展架',
    unit: '套',
    mode: 'unit',
    variants: [
      v('x60', 'X展架 60款', 60),
      v('x80', 'X展架 80款', 90),
      v('x120', 'X展架 120款', 160),
      v('m60', '门型展架 60款', 110),
      v('m80', '门型展架 80款', 150),
      v('m120', '门型展架 120款', 280),
      v('sg80', '塑钢易拉宝 80款', 130),
      v('sg120', '塑钢易拉宝 120款', 260),
      v('lh80', '铝合金易拉宝 80款', 150),
      v('lh120', '铝合金易拉宝 120款', 350),
      v('fg1', '翻盖海报架 60×90 单面', 180),
      v('fg2', '翻盖海报架 60×90 双面', 200)
    ]
  },
  {
    ...base,
    name: '排版设计',
    category: '其他服务',
    unit: '项',
    mode: 'unit',
    note: '名片排版 50-100 元/项，视复杂程度',
    variants: [
      v('jy', '简易排版', 50),
      v('fz', '复杂排版', 100),
      v('hbjy', '海报简易排版', 200),
      v('hbfz', '海报复杂排版', 300),
      v('mp', '名片排版', 50)
    ]
  },
  {
    ...base,
    name: '过塑',
    category: '其他服务',
    unit: '张',
    mode: 'unit',
    variants: [
      v('a4_125', 'A4过塑(12.5C中厚)', 5),
      v('a4_25', 'A4过塑(25C超厚)', 8),
      v('a3_125', 'A3过塑(12.5C)', 10),
      v('a3_25', 'A3过塑(25C)', 16),
      v('card', '证卡过塑', 5, { minCharge: y(5) })
    ]
  },
  {
    ...base,
    name: '证件/证照',
    category: '其他服务',
    unit: '张',
    mode: 'unit',
    variants: [
      v('id_bw', '身份证类复印 黑白', 1, { minCharge: y(1) }),
      v('id_c', '身份证类复印 彩印', 2, { minCharge: y(2) }),
      v('ph_bw', '手机拍照重底色图 黑白', 1, { minCharge: y(1) }),
      v('ph_c', '手机拍照重底色图 彩印', 2, { minCharge: y(2) }),
      v('zz', '证照冲印(立等可取) /版', 30),
      v('pz', '拍照证件处理(含黑白打印)', 5)
    ]
  },
  {
    ...base,
    name: '其他服务',
    category: '其他服务',
    unit: '张',
    mode: 'unit',
    variants: [
      v('dz', '电脑打字', 30, { minCharge: y(30) }),
      v('sm', '日常扫描存档', 5, { minCharge: y(5) }),
      v('tb', '少量A4铜版纸 /面', 5),
      v('bgj', '不干胶打印+异型裁切', 20),
      v('hb1', '日常1张黑白打印', 1),
      v('cq', '简单裁切处理', 5, { minCharge: y(5) })
    ]
  }
]
