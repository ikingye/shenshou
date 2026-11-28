#!/usr/bin/env bash
# 构建并检查 GitHub Pages 产物。
# 此仓库由 aw 管理；禁止从分支工作区或任务目录绕过 aw 直接 commit/push。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

if [ -d "$ROOT/.aw" ] || [ -f "$ROOT/.aw.yaml" ]; then
  echo "此仓库由 aw 管理。"
  echo "请在 aw task 中修改 src/platformer.html，并通过 aw heavy-check run -- ... 执行构建和 verify.mjs，"
  echo "再通过 aw task submit / aw task merge 流程发布；不要绕过 task 直接提交或推送。"
  exit 1
fi

cd "$ROOT"
node tools/build-site.mjs
node tools/verify.mjs
echo "构建与校验完成。提交前请确认 index.html 已更新。"
