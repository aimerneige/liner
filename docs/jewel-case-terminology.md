# CD 宝石盒（Jewel Case）3D 场景术语与命名规范

本文档定义了 `liner` 项目中 CD 宝石盒（Jewel Case）的 **3D 场景层级术语**、**推荐变量 / 组件 / `data-mesh` 名称** 以及 **TypeScript 接口规范**，用于统一代码实现、场景树（Scene Graph）节点命名、材质配置与贴图字段，方便后续开发与协作对齐。

---

## 1. 塑料外壳结构（Hardware / Meshes）

| 标准术语 | 推荐变量 / Mesh 名 (`data-mesh`) | 说明 |
| :--- | :--- | :--- |
| **Jewel Case** | `jewelCase` | 整个 CD 盒的根节点 |
| **Front Lid** | `frontLid` | 透明前盖（可绕铰链旋转打开） |
| **Booklet Tabs** | `bookletTabs` | 前盖上下侧壁内侧的四个半圆卡扣，紧贴脱模孔，与前盖板之间留出放歌词本的空间 |
| **Booklet Stops** | `bookletStop` | 前盖内侧开口边的两段透明挡条，限制歌词本向外滑动 |
| **Hinge / Hinge Pivot** | `hingePivot` | 左侧铰链旋转轴心（`frontLid` 的父级旋转锚点） |
| **Flip Tray Hinge Arm** | `flipHinge` | 多碟翻盘铰链侧上下两端的小支臂，与盘面垂直，伸进凸脊的切槽里绕小销转动。翻盘的这条边是一条直边，中间没有合页 |
| **Hinge Slot / Pin** | `hingeSpine` | 托盘凸脊上容纳支臂的切槽，槽壁上有一根小销。多碟盒的凸脊朝碟片一侧是斜面 |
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
| **Flip Tray / Swing Tray** | `flipTray` | 双碟盒（2CD）中可像书页一样翻转的中间托盘，正反各放一张碟 |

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
│   ├── backInlay (.jc-insert, 贴在背板内侧)
│   ├── .jc-pane（背板的塑料表面）
│   └── obiStrip (.jc-obi-back)
├── .jc-left / .jc-right（外壳左右端面）
│   ├── spineInlay (.jc-spine-paper, 在端面内侧，前后两板之间居中)
│   ├── .jc-pane（端面的塑料表面，两侧亮边是前后两板的厚度）
│   └── obiStrip (.jc-obi-spine, 仅左端面)
├── .jc-top / .jc-bottom（底壳上下沿、承接面 .jc-hinge-seat 与轴孔 .jc-socket）
├── obiStrip (.jc-obi-front)
├── discTray (.jc-tray)
│   ├── innerInlay (.jc-tray-insert, Clear Tray 时可见)
│   ├── .jc-tray-floor（托盘塑料底面）
│   └── discWell (.jc-well)
│       ├── discDataSide (.cd-read-side, 透明双碟托盘空槽时透出对侧盘背面)
│       ├── .jc-well-wall（碟槽的圆形侧壁）
│       ├── trayRim (.jc-tray-ring)
│       ├── .jc-hub-seat（碟下支撑环）
│       ├── disc (.jc-disc)
│       │   └── discLabel (.cd-art)
│       └── centerHub (.jc-tray-hub)
├── flipTray (.jc-leaf, 绕凸脊里的小销旋转，hasFlipTray 时存在)
│   ├── flipHinge × 2（.jc-arm，上下两端的支臂，带轴孔 .jc-arm-bore）
│   └── .jc-leaf-panel（带四个贯通窗口的盘板与外沿，正反两面各有一个 discWell）
├── hingeSpine (.jc-hinge-spine，hasFlipTray 时存在)
│   ├── .jc-hinge-side（凸脊朝碟片一侧的斜面）
│   └── .jc-slot（每个支臂一个切槽，槽壁上有小销）
├── smoothSpine / ribbedSpine (.jc-hinge, 托盘的固定凸脊，取决于 trayType)
├── hingePivot (.jc-pivot)
│   └── frontLid (.jc-lid)
│       ├── .jc-lid-flange.top / .bottom（包住底壳的透明深侧壁）
│       │   ├── .jc-flange-face / .jc-flange-edge（内外表面、外沿和脱模孔内壁）
│       │   └── .jc-pin（铰链耳内侧的轴销，随前盖转动）
│       ├── .jc-lid-flange.right（开口侧的浅边）
│       ├── bookletStop × 2（.jc-booklet-stop，随前盖转动）
│       ├── .jc-lid-flange.left（前盖板在凸脊旁的断面）
│       ├── .jc-booklet（歌词本的四条侧边：fold 折边，fore 书口，head / foot 上下切口）
│       ├── frontCover (.jc-cover, 贴在前盖板内侧)
│       ├── bookletTabs (.jc-tabs, 四个立体卡扣 .jc-tab)
│       └── insideFrontCover (.jc-lid-in-paper)
└── slipcase (.jc-slip, slipcaseEnabled 时存在；背面 / 侧脊 / 正面取自同一张展开图，上面 / 下面各自一张或纯色；此时 obiStrip 移到它的三个面上)
```

### 几何对齐

- 标准盒采用 142 × 125 mm 外形。左侧托盘凸脊宽 13 mm，右侧托盘区域宽 129 mm。直径 120 mm 的光盘与 15 mm 的中心孔在托盘内居中。盘心距盒体左边 77.5 mm，距居中放置的 138 mm 背卡左边 75.5 mm。
- 塑料盒内的 120 mm 方形歌词本上下各留 2.5 mm。按专辑 ID 稳定随机选择靠左、居中或靠右，以合盖正视为准，距凸脊分别为 2.5、4.5、6.5 mm。封面、折边、书口和封底一起平移，内侧贴图的局部偏移方向相反。开盖时开口边转到观察者左侧。
- 前盖开口边采用[实物照片](https://i.ebayimg.com/images/g/f~4AAOSwI5Jn0k1a/s-l1600.jpg)和[传统盒结构图 1 的部件 22](https://patents.google.com/patent/US5697497A/en)所示的一对短挡条。模型按比例取长 20 mm、宽 1.15 mm，分别距上、下边 19 mm，中间留空方便拿取。挡条内缘距开口 2.5 mm，恰好抵住最靠右的书口。挡条高出歌词本，低于卡扣，空盒也保留。纸盒和纸套没有这组结构。
- 塑料前盖的上下侧壁沿 −Z 延伸。铰链耳最深处为盒厚的 91%，长边深度为铰链耳的 84%（标准盒分别约 9.46 mm 和 7.95 mm）。侧壁厚 1.15 mm，底壳和托盘上下各内收 1.30 mm，留下 0.15 mm 间隙。合盖总厚度仍为 10.4 mm。
- 前盖板与背板等厚，取铰链耳深度的 14%，最大 1.4 mm，也是上下侧壁起纹线的位置。标准盒约 1.32 mm。侧脊纸在两板之间居中，默认占满中间的约 7.75 mm，从侧面看两边露出同样宽的透明边。背卡宽 138 mm，盒宽 142 mm，所以折起的侧脊立在端面内侧 2 mm 处。书脊正反面和唱片柜共用显示比例，手动纸宽超出中间的空间时按该空间收窄，背卡的平面裁切模板仍使用原始纸宽。
- 前盖从外到内依次是前盖板、歌词本、卡扣，尺寸由 [album.ts](../web/src/packaging/album.ts) 的 `lidProfile` 给出。标准盒的脱模孔高约 1.61 mm，也就是歌词本的空间。卡扣厚 0.85 mm，紧贴脱模孔的内侧边，参见[带翻盘的宝石盒专利图 1](https://patents.google.com/patent/US5284243)。歌词本厚度按每张纸 0.14 mm 和页数计算（`bookletThicknessMm`），没有扫描内页时按 12 页，最厚不超过脱模孔高度的 94%。封面和封底分别是这个实体的前后两面。
- 印刷品都在塑料板的内侧，塑料表面和反光另用 `.jc-pane` 绘制。带 3D 子元素的容器自身不要画背景：Chrome 把大平面分成 512 px 的图块绘制，容器平面被其他平面切开时只剩第一块，表现为零件缺一半。
- [HingeSeat.tsx](../web/src/components/HingeSeat.tsx) 中的 `matingEdge` 定义闭合时的合缝。前盖左端斜切 2.2 mm，平直下沿延伸至轴心，再经 1.35 mm 斜面回到长边。底壳的承接面沿同一轮廓成形，开盖时留在底壳上。
- [LidFlanges.tsx](../web/src/components/LidFlanges.tsx) 使用 Three.js 的 `Shape.holes` 和 `ExtrudeGeometry` 生成侧壁。内外表面共用带孔的 SVG 路径，挤出的边沿和孔壁在同一个 CSS 3D 场景中显示。每边两个贯通孔，宽 11.2 mm，前沿紧贴光滑边框内缘，后沿紧贴卡扣。孔中心对齐距光盘轴线 ±40 mm 的卡扣。
- 前盖绕底壳上下轴孔的中心线（`--pivot-x`、`--pivot-z`）旋转。翻盘的轴在固定凸脊里面，标准盒中位于凸脊表面下 1.8 mm、内侧边缘以内 1.25 mm（`--axis-x`、`--axis-z`），与前盖的轴无关。翻盘只在上下两端各有一个支臂，穿过凸脊的切槽套在小销上，参见[翻盘与托盘凸脊的专利图 5–14](https://patents.google.com/patent/EP0923079A1/en)。多个翻盘共用一根轴，支臂沿凸脊依次向内错开，翻过去后依次叠放在凸脊上，尺寸由 `flipTrayProfile` 计算。纸盒没有托盘凸脊，翻盘自带一条窄凸脊，装在折痕旁。
- 单碟托盘上下各留一个取碟开口，四处半圆缺口对应前盖卡扣。翻盘采用连续薄边和四角的贯通窗口，纯色翻盘也能透过窗口看到下面。槽底、支撑环、光盘和卡齿的深度随盒厚压缩。
- 在 `web` 目录运行 `node e2e/cabinet-fixture.mjs` 可检查前盖和底壳在斜面和平底处的合缝、侧壁包覆间隙、脱模孔、卡扣和歌词本的前后位置，前盖轴销和翻盘支臂的轴孔在五个开合角度是否都对准固定的一侧，以及透明背卡、多碟翻盘和取放光盘的交互。
