# HexBuddy Plus · 海克斯大乱斗助手

基于 [mik-myp/hex-aram-assistant（HexBuddy 海斗军师）](https://github.com/mik-myp/hex-aram-assistant) 的非官方修改版，由 [OneB1ank](https://github.com/OneB1ank) 维护。感谢 mik-myp 和原项目贡献者。改版从 [v1.1.4 · bf99b3d](https://github.com/mik-myp/hex-aram-assistant/tree/bf99b3d546303d100cd4d52e1be88140fe6afb9c) 开始，源码在 [plus 分支](https://github.com/OneB1ank/hex-aram-assistant-plus/tree/plus)。公开版本以本仓库的发布记录为准。

**Windows 10 / 11 x64 · 26.24 数据快照 · [下载 v1.2.0](https://github.com/OneB1ank/hex-aram-assistant-plus/releases/tag/v1.2.0)**　[修改版反馈](https://github.com/OneB1ank/hex-aram-assistant-plus/issues) · [数据说明](scripts/mayhem/README.md) · [上游项目文档](https://github.com/mik-myp/hex-aram-assistant/blob/bf99b3d546303d100cd4d52e1be88140fe6afb9c/README.md)

## 已经拿了缩小引擎，下一张选什么？

在「英雄攻略 → 常见联动 → 下一张选什么」选择英雄和已拿强化。点「看第三张」继续试搭，也可以按当前品阶筛选。局内打开「设置 → HUD 外观 → 局内三选一海克斯贴标」，三选一和四选一都会根据已识别的强化更新建议。

![艾希已选缩小引擎时的候选、双卡样本与刷新建议](docs/screenshots/plus-pair.png)

**怎么看推荐**　以艾希为例，离线回放里「缩小引擎 + 大法师」同场持有 53,036 场，胜率 64.25%。这是组合的历史观测，无法推断拿取顺序或本局胜率。「单卡」标出的差值按英雄基线计算，单位为百分点。

![详细模式下第三张强化的组合、样本、出装和轮次提示](docs/screenshots/plus-trio.png)

上图为早期扩展包的离线回放。当前版本同时查找双卡和三卡，优先选择同源单卡基线完整、样本更可靠的记录。另一组仅作补充，场次和增益不会叠加。少于 500 场会标小样本。首选和备选的分差来自推荐模型，不能换算成胜率差。

## 这版改了什么

| 场景 | 改动 |
| --- | --- |
| 选人 | 按前排、开团、保护、清线和伤害结构评估队伍，结合候补给出换人建议。 |
| 选强化 | 结合已选强化、冲突、轮次、剩余刷新和装备给建议。精简与详细两档可切换，识别不全时保留提示。 |
| 泉水购买 | 回泉展开时核算金币、散件抵扣、合成缺口及背包空位。结合敌方英雄、装备、治疗和控制解释克制项。金币缺失时保留路线。 |
| 局外查询 | 英雄和强化双向查找，拆分常用概览、组合试搭、完整样本和社区参考。 |
| 资源占用 | 扩展包按英雄和装备页读取，最多缓存四位英雄，空闲后收缩缓存。没有个人推荐学习。 |

## 独立发布

开发、数据更新和 Windows 验证均以 `plus` 为主线。只有通过本仓库 Windows 检查的同一提交才能发版。发布流程仅上传至[本仓库 Releases](https://github.com/OneB1ank/hex-aram-assistant-plus/releases)，不部署网站、镜像或统计服务。

## 从源码运行

推荐 Node.js 24 LTS、pnpm 11.15.1 和 Git。原生 OCR 编译需要 Visual Studio C++ 工具链与 Windows SDK。建议在本机可写的 NTFS 目录构建。

```powershell
git clone --branch plus https://github.com/OneB1ank/hex-aram-assistant-plus.git
cd hex-aram-assistant-plus
pnpm install --frozen-lockfile
pnpm build:ocr-native
pnpm dev
```

用 `pnpm check:win` 完成提交前验证，用 `pnpm dist:win` 本地打包。已发布的安装版、便携版与校验清单见 Releases。程序只检查本仓库的 GitHub Releases，独立使用 HexBuddyPlus 安装目录、配置和自启动任务。首次使用请重新核对偏好。反馈改版问题请使用本仓库的 Issues，避免向上游提交改版诊断。

### 哪些数据开箱可用

- 已附国服基础种子和社区索引。26.24 对应内部版本 16.24，基础快照涵盖 173 位英雄和 260 张强化字典，部分强化缺少达标样本。海克斯大乱斗禁用常规局前符文页，普通模式符文不参与本模式推荐。
- **可选扩展包**　公开源码未附 `mayhem.hbm`、第三方下载缓存和腾讯 101 快照。请先核对来源条款，按[本地构建说明](scripts/mayhem/README.md)准备兼容的扩展数据。缺包时仍可使用基础推荐和机制判断。完整组合场次、分轮与额外装备明细取决于本地数据。源站更新后可能无法重建旧版快照。
- 16.24 本地完整扩展快照按英雄去重后有 66,207 组双卡，另有 638 组三卡和 37,133 条双卡关联三件套。638 组中只有 10 组达到 500 场。三件套共同持有记录不代表购买顺序。在「设置 → 攻略数据与本地缓存」检查内置核验清单、导入匹配的完整包或移除导入副本。截图来自模拟场景，未验证实战帧率。
- **联网与隐私**　默认只读同步数据。新安装或从旧配置升级时，匿名对局贡献和自动公开诊断均关闭，需要分别主动开启。启用贡献会将脱敏统计发送到所配置的统计服务。内置公开诊断仍使用上游服务，修改版问题请使用本仓库 Issues。个人战绩记录及实验性客户端写入默认关闭。改版的统计展示不构成对游戏政策或使用安全性的保证。

## 来源与许可

保留上游 [MIT 许可及版权声明](LICENSE)。代码免费开源，第三方统计、图标和游戏资料遵循各自许可。本项目与 Riot Games、腾讯及上游项目无官方合作或背书关系。

- 国服数据来自 [AramHex Data](https://github.com/czgreat/aramhex-data)，按 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 使用，经过版本筛选、聚合和字段转换。社区索引来自 [arammayhem.com](https://arammayhem.com/data/)，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 整理、翻译与映射。
- 双卡、分轮及装备参考 [ARAMKit](https://aramkit.cn/zh-CN)，三卡参考 [ARAMGG](https://aramgg.com/zh-CN/api) 经 [PEARLJAM HEX](https://github.com/pearljamx/league-assistant-cn/tree/aramgg-data) 整理的统计。口径与使用条款见[来源表](scripts/mayhem/README.md)。
- 感谢 [HexParty](https://github.com/YarronE/HexParty)、[HexKit](https://github.com/kupakupar/HexKit)、[ARAM.GG Client](https://github.com/valkia/aramgg_client)、[AramHex](https://github.com/czgreat/aramhex)、[Nyx0ra](https://github.com/Nyx0ra/lol-aram-mayhem-hextech-helper) 和[海斗小抄](https://github.com/yuejianli-z/Hextech-ARAM-Cheat-Sheet) 提供阵容、刷新取舍与界面设计参考。
