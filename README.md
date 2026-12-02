# 随堂测

手机端刷题应用：从题库随机抽题检测，**答对自动标入「已掌握库」，答错自动标入「未掌握库」**，两个库独立打开可单独练习。

内置英语 Unit 1–4 题库共 **200 题**（单选 25 + 填空 10 + 判断 15 × 4 个单元）。

## 功能

- **随机抽题**：可按范围（全部 / 未掌握 / 已掌握 / 错题本）和单元筛选，错得多的题出现概率更高，已掌握的题仍会低频复现防止遗忘
- **状态自动标记**：答对 → 已掌握库；答错 → 未掌握库并进错题本；已掌握的题再答错立即回退。两库互斥，一道题不会同时出现在两个库
- **三种题型**：单选（点选）、填空（输入，多答案等价匹配）、判断
- **答题流水**：每次作答永久记录，掌握状态可随时重算；支持 JSON 导出备份
- **掌握阈值可调**：默认答对 1 次即掌握，可改为连续答对 2 次，防蒙题
- **手动改判**：题目详情页可手动标记已掌握 / 未掌握
- **表情包反馈**：内置 18 张表情包分四类——普通答对、连对、普通答错、连错，按当前状态随机抽取；保留台词气泡与音效开关
- **连对 / 连错特效**：连续答对或答错时画面从轻微泛绿 / 泛红逐级加深；一组全部答对则 2 秒平滑变全绿并随机出现「牛 / 神 / King」，全部答错则变全红并出现「回家吧孩子.... / 太废物了」，点击任意处进入统计
- **离线 PWA**：`manifest.json` + `sw.js` 预缓存全部资源， iOS / Android 浏览器「添加到主屏幕」后可离线使用（安卓 APK 内不启用 SW，避免与 WebView 缓存冲突）

## 目录结构

```
app/                    网页版源码（纯静态，无依赖）
├── index.html
├── style.css
├── app.js              抽题、判分、状态机、统计
├── data.js             题库（200 题）
├── assets/             人物图、音效与四类表情包
│   └── memes/          right / hot / wrong / cold
├── icons/              PWA 图标（含 iOS apple-touch-icon）
├── manifest.json       PWA 安装配置
└── sw.js               离线缓存

android/                Android 工程（原生 WebView 壳）
├── app/src/main/       Manifest、MainActivity、资源与图标
│   └── assets/www/     构建时自动从 ../app 同步，勿直接改
├── build.sh            一键打包脚本（不依赖 Gradle/Android Studio）
└── dist/               打包产物 suitangce-1.0.apk
```

## 使用

**电脑 / 手机浏览器**：直接打开 `app/index.html` 即可（数据存浏览器本地）。

**安卓**：下载 `android/dist/suitangce-1.0.apk` 安装（minSdk 23，Android 6.0+）。

## 构建 APK

需要 JDK 17、Android SDK（platform 34 + build-tools 34.0.0）、Python 3、Git Bash。路径在 `build.sh` 顶部按本机修改：

```bash
bash android/build.sh
```

脚本流程：aapt2 编译资源 → link → javac → d8 → 合入 dex → zipalign → apksigner 签名。改完 `app/` 下的网页源码重跑即可，网页资源会自动同步进 APK。

> 注意：`resources.arsc` 必须保持未压缩（STORED），这是 Android 11+ 的强制要求，脚本里已有断言校验。

## 说明

- 题库答案为人工整理，若与你手头的标准答案不符，直接改 `app/data.js` 中对应题目的 `answer` 字段
- 学习记录保存在设备本地（网页为 localStorage，App 为 WebView 存储），卸载应用即清除，重要数据用设置页的导出功能备份
