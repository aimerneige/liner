# CD 宝石盒（Jewel Case）3D 场景术语与命名规范

本文档定义了 `liner` 项目中 CD 宝石盒（Jewel Case）的 **3D 场景层级术语**、**推荐变量 / 组件 / `data-mesh` 名称** 以及 **TypeScript 接口规范**，用于统一代码实现、场景树（Scene Graph）节点命名、材质配置与贴图字段，方便后续开发与协作对齐。

---

## 1. 塑料外壳结构（Hardware / Meshes）

| 标准术语 | 推荐变量 / Mesh 名 (`data-mesh`) | 说明 |
| :--- | :--- | :--- |
| **Jewel Case** | `jewelCase` | 整个 CD 盒的根节点 |
| **Front Lid** | `frontLid` | 透明前盖（可绕铰链旋转打开） |
| **Booklet Tabs** | `bookletTabs` | 前盖内侧上下边缘固定歌词本的小凸起卡扣 |
| **Hinge / Hinge Pivot** | `hingePivot` | 左侧铰链旋转轴心（`frontLid` 的父级旋转锚点） |
| **Back Base** | `backBase` | 最底层的透明硬塑料底壳 |

---

## 2. 光盘托盘与多碟结构（Tray System）

| 标准术语 | 推荐变量 / Mesh 名 (`data-mesh`) | 说明 |
| :--- | :--- | :--- |
| **Disc Tray** | `discTray` | 嵌在底壳里的塑料光盘托盘（含左侧脊一体成型） |
| **Clear Tray** | `trayType: 'clear'` | 全透明托盘（默认，透出底层背卡内页） |
| **Solid / Opaque Tray** | `trayType: 'solid'` | 纯色不透明托盘（配合 `trayColor` 控制颜色） |
| **Smooth Clear Spine** | `smoothSpine` | 透明托盘左侧的无竖纹平滑侧脊 |
| **Ribbed / Fluted Spine** | `ribbedSpine` | 不透明托盘左侧的密集竖条纹侧脊 |
| **Disc Well** | `discWell` | 托盘中间凹下去放置光盘的圆形区域 |
| **Tray Rim** | `trayRim` | 碟槽外圈的凸起边缘 |
| **Center Hub / Rosette** | `centerHub` | 中心固定光盘的菊花状弹性卡扣 |
| **Flip Tray / Swing Tray** | `flipTray` | 双碟盒（2CD）中可像书页一样翻转的中间托盘 |

---

## 3. 纸品与贴图（Inserts / Textures）

| 标准术语 | 推荐变量 / 贴图名 | 说明 |
| :--- | :--- | :--- |
| **Front Cover / Booklet** | `frontCover` / `booklet` | 封面 / 歌词本正面（合上时看到的主视觉） |
| **Inside Front Cover** | `insideFrontCover` | 翻开前盖后看到的左侧内页（歌词本背面） |
| **Back Inlay / Tray Card** | `backInlay` | 封底背卡外侧（合上后的背面，印有曲目表） |
| **Inner Inlay** | `innerInlay` | 封底背卡内侧（透过 `Clear Tray` 看到的底图） |
| **Spine Inlay** | `spineInlay` | 背卡左右折起 90° 的侧脊印刷条（印有专辑名/编号） |
| **Obi Strip**（可选） | `obiStrip` | 日版 CD 常见的左侧纸质侧标/腰封 |
| **Slipcase**（可选） | `slipcase` | 套在整个盒子外的纸质外壳，右侧开口；`slipcaseEnabled` 打开后才显示 |

---

## 4. 光盘本体（Disc）

| 标准术语 | 推荐变量 / Mesh 名 (`data-mesh`) | 说明 |
| :--- | :--- | :--- |
| **Disc** | `disc` / `discs` | 光盘网格（多碟用数组 `discs[0]`, `discs[1]`） |
| **Disc Label** | `discLabel` | 光盘正面的图案印刷面 |
| **Data Side** | `discDataSide` | 光盘背面的镭射反光读取面 |

---

## 5. TypeScript 核心接口规范

定义位置：[web/src/packaging/types.ts](../web/src/packaging/types.ts) 与 [web/src/packaging/caseArt.ts](../web/src/packaging/caseArt.ts)。

```ts
export interface JewelCaseConfig {
  trayType: 'clear' | 'solid' // 'clear' = Clear Tray + Smooth Clear Spine; 'solid' = Solid Tray + Ribbed Spine
  trayColor?: string          // 仅 trayType === 'solid' 时生效，如 '#1a1a1a'
  hasFlipTray?: boolean       // 是否为 2CD / 多碟翻页托盘
}

export interface AlbumArtwork {
  frontCover: string          // 封面 (Booklet 正面)
  insideFrontCover?: string   // 前盖内侧 (Booklet 背面)
  backInlay: string           // 封底背卡外侧 (Tray Card)
  innerInlay?: string         // 封底背卡内侧 (透明托盘底图)
  spineInlay?: string         // 侧脊印刷面
  obiStrip?: string           // 侧标/腰封 (可选)
  discLabels: string[]        // 光盘盘面贴图数组
}
```

---

## 6. 场景树（Scene Graph / DOM `data-mesh`）映射

`liner` 使用 CSS 3D 变换构建宝石盒场景树（[web/src/components/JewelCase.tsx](../web/src/components/JewelCase.tsx) 与 [web/src/components/Disc.tsx](../web/src/components/Disc.tsx)）。每个核心结构节点均标注了对应的 `data-mesh` 属性，方便调试、E2E 测试以及后续迁移或扩展：

```text
jewelCase (.jc)
├── backBase (.jc-rear)
│   ├── backInlay (.jc-insert)
│   └── obiStrip (.jc-obi-back)
├── smoothSpine / ribbedSpine (.jc-left, 取决于 trayType)
│   ├── spineInlay (.jc-spine-paper)
│   └── obiStrip (.jc-obi-spine)
├── obiStrip (.jc-obi-front)
├── discTray (.jc-tray)
│   ├── innerInlay (.jc-tray-insert, Clear Tray 时可见)
│   └── discWell
│       ├── discDataSide (.cd-read-side, 透明双碟托盘空槽时透出对侧盘背面)
│       ├── trayRim (.jc-tray-ring)
│       ├── disc (.jc-disc)
│       │   └── discLabel (.cd-art)
│       └── centerHub (.jc-tray-hub)
├── flipTray (.jc-leaf, hasFlipTray 时存在，含正反两面 discWell)
├── hingePivot (.jc-hinge)
├── frontLid (.jc-lid)
│   ├── frontCover (.jc-cover)
│   ├── bookletTabs (.jc-tabs)
│   └── insideFrontCover (.jc-lid-in-paper)
└── slipcase (.jc-slip, slipcaseEnabled 时存在；背面 / 侧脊 / 正面取自同一张展开图；此时 obiStrip 移到它的三个面上)
```
