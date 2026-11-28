# 神兽闯关记

《大中华寻宝记》神兽同人横版闯关小游戏 —— **单文件、零依赖**，手机和电脑浏览器打开就能玩。

## 在线游玩

GitHub Pages：https://ikingye.github.io/shenshou/

当前自定义域名会跳转到：https://kingye.me/shenshou/

## 目录结构

```text
src/platformer.html   游戏源文件（改这里）
tools/build-site.mjs  生成根目录 index.html
tools/verify.mjs      无头回归与发布产物检查
tools/trace.mjs       自动闯关轨迹调试
index.html            GitHub Pages 发布产物（勿直接编辑）
.nojekyll             跳过 Jekyll 处理
```

## 玩法

- 6 只神兽任选（名字/本尊/属性/主人按公开资料考证，未臆造）：
  顶呱呱（火麒麟·火）、亮晶晶（千年白蛇·冰）、恰蓓蓓（白虎·金）、
  毛茸茸（九尾狐·光）、咚咚锵（舞狮·土）、水当当（金翅鸟·水），各有专属绝技。
- 10 关横版闯关：万里长城 → 敦煌沙海 → 桂林山水 → 西双版纳雨林 → 呼伦贝尔草原 →
  青藏雪山 → 江南水乡 → 天涯海角 → 黄土高原 → 夜上海。**选关界面随便挑关。**
- 电脑：`← →` 移动，`空格/↑` 跳（长按跳更高），`Shift` 冲刺，`P` 暂停，`M` 静音
- 手机：**横屏**游玩，左下角方向键、右下角冲刺/跳跃；点右上角 `⛶` 全屏更爽
- 进度（已通关关卡）存在浏览器本地，换设备不同步

## 构建与校验

- 普通克隆：`node tools/build-site.mjs`，再运行 `node tools/verify.mjs`
- aw 管理仓库：在 task 目录按 `.aw/ADMIN.md` 的规则通过 `aw heavy-check run -- ...` 执行构建/回归，不要把 `node` 构建直接跑在本机
- 源码入口：`src/platformer.html`；GitHub Pages 发布产物：根目录 `index.html`

本仓库由 aw 管理时，请不要在分支工作区直接改源码或提交；按 aw 流程创建 task，在 task 目录完成修改、记录证据并提交给主 agent 审查/合并。`tools/publish-pages.sh` 在 aw 工作区会拒绝绕过 task 直接提交。

## GitHub Pages

- Source：`Deploy from a branch`
- Branch：`main`
- Folder：`/ (root)`
- 发布文件：`index.html`、`.nojekyll`、`README.md`

## 说明

- 本作是《大中华寻宝记》神兽题材的**同人小游戏**，仅供学习与娱乐。
- 全部美术由代码绘制（Canvas），没有外部图片、字体或音频文件，离线也能玩。
