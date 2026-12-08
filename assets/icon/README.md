# 知识图谱图标 · 第五版 素材包

可编辑的源文件在 `svg/` 文件夹里，其余文件夹都是由这些 SVG 渲染出来的成品。

## 可编辑源文件（svg/）

所有 SVG 都是 96 × 96 网格（工具栏符号是 24 × 24），图形按图层分组。Figma、Illustrator、Inkscape 打开后可以看到这些分组：

| 分组 id | 内容 |
|---|---|
| `tile` | 圆角底板 |
| `halo-bands` | 三圈色带光晕 |
| `edges-outward` | 伸出边界的连线、跨分支连线 |
| `edges-outer` | 中层节点到外圈节点的连线、成环的边 |
| `edges-hub` | 中心到中层节点的连线 |
| `nodes-outer` / `nodes-ring` / `node-hub` | 外圈节点 / 中层节点 / 中心节点 |

| 文件 | 用途 |
|---|---|
| `app-icon-dark-full.svg` | 主版本（蓝底），完整细节，用于 48 px 及以上 |
| `app-icon-dark-small.svg` | 蓝底小尺寸版，用于 24–40 px（外圈只留 4 个节点，线加粗） |
| `app-icon-dark-tiny.svg` | 蓝底极小版，用于 16–20 px（只留色带、中心、四个节点和成环的边） |
| `app-icon-light-*.svg` | 白底版，三种细节级别同上 |
| `app-icon-*-full-square.svg` | 方形满版（无圆角），给会自动加圆角或遮罩的平台用 |
| `toolbar-glyph.svg` | 工具栏单色符号，颜色为 `currentColor`，随 CSS 文字色变化 |
| `toolbar-glyph-black/white/blue.svg` | 同一符号的固定颜色版本 |

## 成品

| 文件夹 | 内容 |
|---|---|
| `png/app-icon-dark/`、`png/app-icon-light/` | 16、24、32、48、64、128、256、512、1024 px；每个尺寸自动选用对应细节级别的 SVG |
| `png/toolbar-glyph/` | 工具栏符号 20 px 和 24 px，各 @1x/@2x/@3x，黑、白、蓝三色 |
| `web/` | `favicon.ico`（16/32/48）、`favicon.svg`、`apple-touch-icon.png`（180，方形满版）、`icon-192.png`、`icon-512.png`、`icon-maskable-512.png`（方形满版）、`site.webmanifest`、`head-snippet.html` |
| `macos/AppIcon.iconset/` | macOS 图标集。在 Mac 上运行 `iconutil -c icns AppIcon.iconset` 生成 `.icns` |
| `windows/app.ico` | Windows 图标，内含 16–256 px |
| `preview.png` | 所有尺寸的总览 |

## 颜色

| 用途 | 蓝底版 | 白底版 |
|---|---|---|
| 底板 | `#2554C7`（SOG 主色） | `#FFFFFF` |
| 色带（外 → 内） | `#2C5CCF` `#3466D7` `#3F71DE` | `#F3F6FE` `#E8EEFD` `#DAE4FB` |
| 中心节点 | `#FFFFFF` | `#1A3E99` |
| 点题节点 | `#7FE3EC` | `#19B3C4` |

## 需要注意

- `site.webmanifest` 的 `name` 和 `short_name` 是 “Simple Ontology Canvas” 和 “Canvas”，与页面标题和顶栏一致。
- 工具栏符号在 24 px、普通分辨率屏幕上外圈细节较密，高分辨率屏幕上更清楚。
- `build.py` 是生成整套素材的脚本。改了颜色或坐标后重新运行（需要 `rsvg-convert` 和 Python 的 Pillow），所有 PNG、ICO 会一起更新。

## 网页使用的副本

网页只用到 `web/` 里的文件，副本放在 `gui/icon/`（`gui/index.html` 引用它们）；顶栏品牌图标是 `svg/toolbar-glyph.svg`，直接内嵌在 `gui/index.html` 里。重新生成素材后，把 `web/` 里的文件复制到 `gui/icon/`，并在工具栏符号有变化时更新 `gui/index.html` 里的内嵌 SVG。
