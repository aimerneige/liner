# CD 宝石盒（Jewel Case）3D 场景术语与命名规范

本文档定义了 `liner` 项目中 CD 宝石盒（Jewel Case）的 **3D 场景层级术语**、**推荐变量 / 组件 / `data-mesh` 名称** 以及 **TypeScript 接口规范**，用于统一代码实现、场景树（Scene Graph）节点命名、材质配置与贴图字段，方便后续开发与协作对齐。

---

## 1. 塑料外壳结构（Hardware / Meshes）

| 标准术语 | 推荐变量 / Mesh 名 (`data-mesh`) | 说明 |
| :--- | :--- | :--- |
| **Jewel Case** | `jewelCase` | 整个 CD 盒的根节点 |
| **Front Lid** | `frontLid` | 透明前盖（可绕铰链旋转打开） |
| **Booklet Tabs** | `bookletTabs` | 前盖内侧上下边缘固定歌词本的小凸起卡扣 |
| **Booklet Stops** | `bookletStop` | 前盖内侧开口边的两段透明挡条，限制歌词本向外滑动 |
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
| **Front Cover / Booklet** | `frontCover` / `booklet` | 歌词本正面（合上时看到的主视觉）；未上传时用专辑封面。专辑封面另行管理 |
| **Inside Front Cover** | `insideFrontCover` | 翻开前盖后看到的左侧内页（歌词本背面） |
| **Back Inlay / Tray Card** | `backInlay` | 封底背卡外侧（合上后的背面，印有曲目表） |
| **Inner Inlay** | `innerInlay` | 封底背卡内侧（透过 `Clear Tray` 看到的底图） |
| **Spine Inlay** | `spineInlay` | 背卡左右折起 90° 的侧脊印刷条（印有专辑名/编号） |
| **Inner Spine Inlay** | `spineInsideUpload` | 侧脊印刷条的反面，朝向盒内，打开透明托盘的盒子后可见 |
| **Obi Strip**（可选） | `obiStrip` | 日版 CD 常见的左侧纸质侧标/腰封 |
| **Slipcase**（可选） | `slipcase` | 套在整个盒子外的纸质外壳，右侧开口；`slipcaseEnabled` 打开后才显示 |
| **Slipcase Top / Bottom**（可选） | `slipcaseTop` / `slipcaseBottom` | 纸质外壳的上面和下面，各一张扫描图；没有时使用 `slipcaseColor` |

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

`liner` 使用 CSS 3D 变换构建宝石盒场景树（[web/src/components/JewelCase.tsx](../web/src/components/JewelCase.tsx)、[web/src/components/TrayMoulding.tsx](../web/src/components/TrayMoulding.tsx) 与 [web/src/components/Disc.tsx](../web/src/components/Disc.tsx)）。每个核心结构节点均标注了对应的 `data-mesh` 属性，方便调试、E2E 测试以及后续迁移或扩展：

```text
jewelCase (.jc)
├── backBase (.jc-rear)
│   ├── backInlay (.jc-insert)
│   └── obiStrip (.jc-obi-back)
├── .jc-left / .jc-right（外壳左右端面）
│   ├── spineInlay (.jc-spine-paper)
│   └── obiStrip (.jc-obi-spine, 仅左端面)
├── .jc-top / .jc-bottom（底壳上下沿、承接面 .jc-hinge-seat 与轴孔 .jc-socket）
├── obiStrip (.jc-obi-front)
├── discTray (.jc-tray)
│   ├── innerInlay (.jc-tray-insert, Clear Tray 时可见)
│   └── discWell (.jc-well)
│       ├── discDataSide (.cd-read-side, 透明双碟托盘空槽时透出对侧盘背面)
│       ├── trayRim (.jc-tray-ring)
│       ├── .jc-hub-seat（碟下支撑环）
│       ├── disc (.jc-disc)
│       │   └── discLabel (.cd-art)
│       └── centerHub (.jc-tray-hub)
├── flipTray (.jc-leaf, 与前盖同轴，hasFlipTray 时存在)
│   ├── .jc-leaf-arm（上下铰链臂与轴孔 .jc-boss）
│   └── .jc-leaf-panel（正反两面各有一个 discWell）
├── smoothSpine / ribbedSpine (.jc-hinge, 托盘的固定凸脊，取决于 trayType)
├── hingePivot (.jc-pivot)
│   └── frontLid (.jc-lid)
│       ├── .jc-lid-flange.top / .bottom（包住底壳的透明深侧壁）
│       │   ├── .jc-flange-face / .jc-flange-edge（内外表面、外沿和脱模孔内壁）
│       │   └── .jc-pin（铰链耳内侧的轴销，随前盖转动）
│       ├── .jc-lid-flange.right（开口侧的浅边）
│       ├── bookletStop × 2（.jc-booklet-stop，随前盖转动）
│       ├── frontCover (.jc-cover)
│       ├── bookletTabs (.jc-tabs.tab 内侧卡扣，.jc-tabs.recess 外侧凹痕)
│       └── insideFrontCover (.jc-lid-in-paper)
└── slipcase (.jc-slip, slipcaseEnabled 时存在；背面 / 侧脊 / 正面取自同一张展开图，上面 / 下面各自一张或纯色；此时 obiStrip 移到它的三个面上)
```

### 几何对齐

- 标准盒采用 142 × 125 mm 外形。左侧托盘凸脊宽 13 mm，右侧托盘区域宽 129 mm。直径 120 mm 的光盘与 15 mm 的中心孔在托盘内居中。盘心距盒体左边 77.5 mm，距居中放置的 138 mm 背卡左边 75.5 mm。
- 塑料盒内的 120 mm 方形歌词本上下各留 2.5 mm。按专辑 ID 稳定随机选择靠左、居中或靠右，以合盖正视为准，距凸脊分别为 2.5、4.5、6.5 mm。封面、折边、书口和封底一起平移，内侧贴图的局部偏移方向相反。开盖时开口边转到观察者左侧。
- 前盖开口边采用[实物照片](https://i.ebayimg.com/images/g/f~4AAOSwI5Jn0k1a/s-l1600.jpg)和[传统盒结构图 1 的部件 22](https://patents.google.com/patent/US5697497A/en)所示的一对短挡条。模型按比例取长 20 mm、宽 1.15 mm，分别距上、下边 19 mm，中间留空方便拿取。挡条内缘距开口 2.5 mm，恰好抵住最靠右的书口。挡条高出歌词本，低于卡扣，空盒也保留。纸盒和纸套没有这组结构。
- 塑料前盖的上下侧壁沿 −Z 延伸。铰链耳最深处为盒厚的 91%，长边深度为铰链耳的 84%（标准盒分别约 9.46 mm 和 7.95 mm）。侧壁厚 1.15 mm，底壳和托盘上下各内收 1.30 mm，留下 0.15 mm 间隙。合盖总厚度仍为 10.4 mm。
- 左右端面的合缝与上下侧壁的起纹线对齐。前盖薄边宽度取铰链耳深度的 14%，最大 1.4 mm。标准盒薄边约 1.32 mm，默认书脊从背面延伸至合缝，占约 9.08 mm。厚盒前后各留一道薄边。书脊正反面和唱片柜共用显示比例，手动纸宽优先，背卡的平面裁切模板仍使用原始纸宽。歌词本、挡条和卡扣的深度独立于薄边。
- [HingeSeat.tsx](../web/src/components/HingeSeat.tsx) 中的 `matingEdge` 定义闭合时的合缝。前盖左端斜切 2.2 mm，平直下沿延伸至轴心，再经 1.35 mm 斜面回到长边。底壳的承接面沿同一轮廓成形，开盖时留在底壳上。
- [LidFlanges.tsx](../web/src/components/LidFlanges.tsx) 使用 Three.js 的 `Shape.holes` 和 `ExtrudeGeometry` 生成侧壁。内外表面共用带孔的 SVG 路径，挤出的边沿和孔壁在同一个 CSS 3D 场景中显示。每边两个 11.2 × 1.15 mm 的贯通孔，前沿紧贴光滑边框内缘。孔中心对齐距光盘轴线 ±40 mm 的卡扣。
- 透明前盖和所有可翻动的光盘托盘共用底壳上下轴孔的中心线，绕 `--pivot-x` 和 `--pivot-z` 定义的同一根轴独立旋转。多碟叠放只调整盘板的深度 `--leaf-z`，固定凸脊留在底壳上。
- 单碟托盘上下各留一个取碟开口，四处半圆缺口对应前盖卡扣。翻盘采用连续薄边和四角减料槽。槽底、支撑环、光盘和卡齿的深度随盒厚压缩。
- 在 `web` 目录运行 `node e2e/cabinet-fixture.mjs` 可检查前盖和底壳在斜面和平底处的合缝、侧壁包覆间隙、脱模孔与卡扣的对齐、轴孔和轴销在五个开合角度是否对齐，以及透明背卡、多碟翻盘和取放光盘的交互。
