# iPhone TT：后台播放与系统音频会话

## 4.8.8 四种路径实测

A 经典单元素、B Playback 单元素、C 2.7.5 历史布局/注册/可见性策略、D 历史 + Playback。C/D 是当前安全代码上的历史行为复刻，不是整个旧扩展回滚。切换后手动重新播放；不修改歌单、账号、音质或拾忆。逐项记录大面板、聊天页、锁屏及卡片。TT v2.5.1 的 Info.plist 与 v2.3.0 至 v2.5.0 所核对版本均未声明 audio；宿主签名安装包仍需实测。

## 4.8.5 大面板手势

用户验证 playback 模式能够正常后台播放，只有大面板拉下状态栏时停止。iOS 默认 playback（显式经典设置仍保留），隔离面板滑动与播放按钮误触，不在暂停且保留音源时释放 playback 类别，等待具体诊断和真机复验。

## 4.8.4 历史兼容路径

对照旧 V2.7.5-alpha 的 [music.js](https://github.com/ccccharity123/SillyTavern-Capricorn/blob/ecf3fb1a4499bea2b609ac86697ac119304afb29/music.js)，移动端默认恢复经典路径：单一挂载原生音频、原始远程封面、同文档 MediaSession、无强制 AudioSession 类型。新模式先注册真实元数据及媒体按键，再实际起播；诊断新增会话所有权和挂载数。用户可试验 playback 模式。下方 4.8.3 宿主限制和测试仍适用，但新版不默认设置 playback，且需真机验证经典路径是否修复。

## 已明确的宿主边界

2026-12-23 检查 TauriTavern 公开 main 源码：
- [iOS Info.plist](https://github.com/Darkatse/TauriTavern/blob/main/src-tauri/crates/tauritavern/gen/apple/tauritavern_iOS/Info.plist) 的 `UIBackgroundModes` 当前声明 `processing`，不含 `audio`。
- [iOS WKWebView 配置](https://github.com/Darkatse/TauriTavern/blob/main/src-tauri/crates/tauritavern/src/infrastructure/ios_webview.rs) 当前公开初始化逻辑没有声屿专用原生音频桥接。
- [Apple AVAudioSession.Category.playback 文档](https://developer.apple.com/documentation/avfaudio/avaudiosession/category-swift.struct/playback) 指出持续背景音乐需要 App 配置 audio 背景模式。具体安装包版本可能与 main 不同。
- [AudioSession.state 文档](https://developer.mozilla.org/en-US/docs/Web/API/AudioSession/state) 描述系统音频中断期间的暂停/恢复与 statechange 事件；部分宿主不支持此网页接口。

因此不能把浏览器的 HTMLAudioElement（原生媒体元素）等同于 App 的 AVPlayer，也不能通过 JS 定时器、静音音频或请求后台任务为现有 App 增加权限。

## 4.8.3 测试流程

1. 更新 Capricorn 4.8.3，彻底重载 TT。声屿诊断应显示 2.7.14、后台播放优先 true（iOS固定）、HTMLAudioElement；播放一首有效歌曲至少 10 秒，确保响亮且进度正常。
2. 拉下通知中心停留 10 秒；回到酒馆。重复控制中心、锁屏 30 秒、切其他不播放音频的 App 30 秒。分别记录后台是否持续、返回时是否续播、是否回原进度。
3. 主动按播放器暂停/系统媒体暂停，再重复上述操作；不得自动续播。电话或其他应用实际持有音频时，不尝试抢占。
4. 若失败，返回酒馆后不要先点击播放；复制播放器诊断中的「前后台事件」「中断恢复」「系统音频状态」「媒体暂停」「主动暂停」「音频通道」和 TT 安装包版本。不要上传登录凭据、私密聊天内容或音源链接。

## 原生改进提议（需 TT 开发方实现与签名，未修改第三方仓库）

- Apple App target 中启用 Background Modes / Audio，保留既有 processing 等模式；配置适用于用户主动选择音乐播放的 AVAudioSession playback 类别，正确处理中断通知、路由及释放。
- 如 WKWebView HTMLAudioElement 仍不能持续播放，提供明确授权和版本化的原生媒体桥接：AVPlayer 持有音源、时间轴和队列，MPNowPlayingInfoCenter / MPRemoteCommandCenter 同步元数据及播放/暂停/跳转；通过已有 Tauri IPC 与网页状态互通。播放器互斥，前后台只保留一个真实音源。
- 验收：真实签名的 iPhone 安装包上，通知/控制中心、锁屏、切 App、连续切歌、耳机及系统媒体控制；系统中断不抢占，手动暂停持续有效。后台模式只用于真实用户音乐播放，不借此运行其他后台工作。
