# 海克斯大乱斗扩展数据

这组脚本用于本地个人非商业构建。公开仓库不含扩展统计包和第三方下载缓存。请先确认来源条款允许你的使用方式。运行时只按需读取随包的扩展统计，不在选人或对局中采集下列网站。HexBuddy 自身的基础资料同步、诊断与国服统计贡献仍由程序设置控制。

## 版本和来源

| 用途 | 数据版本和范围 | 来源 |
| --- | --- | --- |
| 英雄、装备、强化字典和分段基线 | 16.24 常规海克斯，批次 29，2026-12-23 11:00 UTC+8，64,451,257 场 | [AramHex 国服数据](https://github.com/czgreat/aramhex-data) · [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) |
| 双卡、分轮、技能、伤害结构、治疗护盾、出装顺序 | 16.24，2026-12-20，49,582,740 场 | [ARAMKit](https://aramkit.cn/zh-CN) · [使用条款](https://aramkit.cn/zh-CN/terms) |
| 补充双卡、同源单卡和双卡装备组合 | 16.24，2026-12-22 | [ResG](https://resg.top/) 经 [lobby-buddy-data 公开镜像](https://github.com/XuehangXu0907/lobby-buddy-data) |
| 三卡及其同口径单卡 | 16.24.5，2026-12-24，全球客户端样本 | [ARAMGG 数据 API](https://aramgg.com/zh-CN/api) 经 [PEARLJAM HEX 的 aramgg-data 分支](https://github.com/pearljamx/league-assistant-cn/tree/aramgg-data) · [字段说明](https://data.dtodo.cn/api/v1/zh-CN/docs/cf-data-api.md) |
| 版本登场率、选取率、社区攻略索引 | 26.24，2026-12-23，部分区服，与 26.23 对比 | [Data: arammayhem.com](https://arammayhem.com/data/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

各来源覆盖范围可能重叠。不要相加场次，不用不同来源的单卡胜率计算组合增益。社区资料经过筛选、标签翻译和 ID 映射，只显示摘要和原文链接，不参与胜率评分。攻略卡片中可能含替代选项。项目的 MIT 许可证仅适用于该许可覆盖的代码。第三方统计、图标和游戏素材各有权利归属，公开发布前须核实相应条款及客户端政策。

[Riot 的模式说明](https://support.riotgames.com/en-us/league-of-legends/events/league-of-legends-aram-mayhem-game-mode) 表明本模式禁用常规局前符文设置。普通大乱斗的符文页与海克斯局内强化分开处理。这里没有把普通模式的符文数据写入海克斯推荐。

## 复现

从工程根目录运行。脚本仅使用 Python 标准库，本次用 Windows x64 和 Python 3.14 验证。基础种子应已在 `resources/seed-data/seed-bundle.json`。先选一个独立缓存目录和一个已有的构建输出目录。示例使用 PowerShell 进程级环境变量，路径可按机器调整。

```powershell
$cachePath = Join-Path $env:LOCALAPPDATA 'HexBuddy-Plus\mayhem-16.24'
$outDir = Join-Path $PWD 'out\mayhem'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$env:TEMP = $env:TMP = $env:TMPDIR = $outDir
python -B -X utf8 -m unittest discover -s scripts/mayhem -p "test_*.py"
python -B -X utf8 scripts/mayhem/pack.py --cache $cachePath --output "$outDir\mayhem.hbm" --report "$outDir\coverage.json" roster
python -B -X utf8 scripts/mayhem/community.py --cache $cachePath --output "$outDir\communityEdition.json"
Get-FileHash -Algorithm SHA256 -LiteralPath "$outDir\mayhem.hbm", "$outDir\communityEdition.json"
```

要加入 ResG，先核对使用条款和 [16.24 文件](https://github.com/XuehangXu0907/lobby-buddy-data/releases/download/data/resg-16.24.zip)。把已有的 ZIP 路径通过 `--resg "$cachePath\resg-16.24.zip"` 传给 pack.py。导入器只解码 JSON，不运行压缩包里的脚本。当前锁定 8,596,398 字节，SHA-256 为 `8ebf1c0be978923496dced7cd4e5b4d3006a257fbe4b020bd6d2eae803be4bbc`。下载地址可能滚动，内容变化后需重新审核。

上面两个导出命令默认离线。首次准备缓存时，可先用下面的命令读取公开资料。后续运行优先复用已校验的文件。若只测试少数英雄，将收集和打包的 `roster` 一并换为 `22 54 77` 并使用独立的输出路径。局部数据不能覆盖默认完整包。

```powershell
python -B -X utf8 scripts/mayhem/collect.py --cache $cachePath roster
python -B -X utf8 scripts/mayhem/community.py --cache $cachePath --fetch --output "$outDir\communityEdition.json"
```

- `collect.py` 按域名限速，ARAMKit 请求至少间隔 30 秒。遇到 403 或 429 立即停止。先检查站点规则和可用性，再按需续跑。刷新清单用 `--refresh`，社区源刷新要同时传 `--fetch --refresh`。请对新版本使用新缓存，避免替换可复现的旧清单。
- `sources.py` 使用 URL 的 SHA-256 建立 gzip 文件缓存。AramHex 分段文件和 PEARLJAM 的英雄文件额外比对来源提供的摘要，后者还核对字节数与版本。ARAMKit 的单强化装备接口只提供装备和流派字段，以版本目录及数字英雄路径定位。导入时检查 ID、数值范围、场次和三件套顺序。
- `pack.py` 不刷新基础种子。基础版本、模式或国服批次不匹配时先检查清单。清单滚动后不保证能重新下载旧版。本地生成完整包后，用 `Copy-Item "$outDir\mayhem.hbm" resources/seed-data/` 放到开发目录，再构建程序。
- 开发环境将核对过的完整包放在 `resources/seed-data/mayhem.hbm`，和基础种子同级。发行目录也保留一份外部文件，构建规则排除 ASAR 内的重复副本。社区索引由 `src/renderer/src/components/communityEdition.json` 随前端编译，仅展开对应栏目时加载。改版前逐项复核 `community.py` 的版本对应关系、各来源日期及映射，不要机械换算 16.x 和 26.x。
- [稀有度条件分布](https://aramkit.cn/zh-CN/augment-rarity) 单独保存在 `RoundOdds.tsx`，仅在版本、日期、总场次等条件一致时展示。换版须重新核对。它描述轮次间的稀有度分布，不能用于推算一次刷新出某张强化的概率。

## 本地更新与回退

设置页只比较随应用交付的核验清单。当前认可的完整包为 57,320,970 字节，SHA-256 为 `85974fe7d54dbdc313dcfe8f3581b425fa52e66d58fa8a3a9c96a094b78c64e7`。重新压缩可能改变摘要。导入时先复制、核对长度与摘要、检查模式和版本，再替换应用数据目录下的 `mayhem-local.hbm`。重启时再次校验，损坏则退回内置扩展或基础数据。移除副本保留用户原文件。只在对局外操作。新快照需要维护者核对来源、统计、版本、覆盖和完整性，再更新 `src/main/data/mayhemUpdates.ts` 的清单。

## 统计处理与文件格式

- 双卡至少 100 场，三卡至少 151 场。仅接收不同的已知强化 ID。同一组按来源分别保存。评分优先同源单卡均至少 300 场的记录，再比较场次 n 对应的 n/(n+700)（双卡）与 n/(n+1500)（三卡）。这两个系数是保守权重。三卡每位英雄的收录数量受源站限制，缺记录时不推断强弱。
- 出装保留三个不同装备的购买次序。每名英雄的总表同时保存常规与包含绑定装备的口径。指定强化单独分页，获得该强化的时点可能晚于购买时点。首页和局内优先使用每流派代表路线及热门路线，最多 12 条，顺位各最多 6 条。完整页另列已收录的顺位、出门装、鞋和后续装备。鞋子仅按相同顺序和场次的三件套匹配。
- 分段差异取同一英雄在各分段内的强化胜率减英雄胜率。四个基数均须至少 3,000 场，差距至少 2 个百分点且达到 3 倍估计标准误。该规则用于筛选描述性差异，不能证明因果。高分、娱乐和全分段的样本不可直接拼接。
- `HBM1` 后为 4 字节小端目录长度、UTF-8 JSON 目录及独立 gzip 块。各偏移相对首个数据块，目录记录压缩长度和压缩内容的 SHA-256。目录和单个压缩块上限为 256 KiB，解压单块上限 1 MiB。内容摘要用于检查损坏，无法替代可信来源或发布签名。
- 入口先读目录，战斗画像随目录提供，攻略按英雄加载。最多缓存 4 位英雄，最后一次读盘结束 5 秒后关闭句柄、释放装备页目录，只保留最近访问的 1 位。缺文件、数据损坏或版本、模式、分段不相容时退回可用的基础数据。同版本国服批次变化后隐藏旧分段差异。
- 本次完整快照为 173 英雄、22,374 个装备详情页、638 组三卡和 82,697 条分轮记录。ARAMKit 有 1,644 组双卡，ResG 补入 65,451 组，其中 888 组重合。按英雄及无序双卡 ID 去重后共有 66,207 组。另有 37,133 条双卡关联三件套，覆盖 153 名英雄，购买顺序未知。索引含 173 位英雄、233 张强化热度和 371 条社区攻略。记录数均按栏目统计。
