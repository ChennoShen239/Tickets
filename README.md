# 两个人的餐券

楚楚和高老师可以给对方送一张餐券，附上一句话。想去吃的时候，用掉一张就好。[打开餐券夹](https://chennoshen239.github.io/Tickets/)

## 送券和用券

1. 首次打开时选自己的名字。这部手机会记住选择，下次直接打开自己的餐券夹。
2. 点「送餐券给对方」，选好券种，可以写一句赠言。同一人的同种券合并计数，每次赠言保存在卡片的「赠送记录」里。
3. 决定去享用美食时点「用券去吃」，余额扣一张。日历可以查看当天送出和使用的餐券，留言板保留两个人的留言和回复。

保存成功后，送券的数字会像盖章一样落下，用券时右侧票根会撕开。设备开启「减少动态效果」时，余额直接更新。

## 本地开发

先在仓库根目录启动网页服务，需要 Python 3。

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

要测试送券、用券或留言，在第二个终端从仓库根目录启动 Firebase 模拟器。需要 Node.js 18 或更高版本（含 npx）和 Java 11 或更高版本。

```sh
cd dev
npx --yes firebase-tools@13.35.1 emulators:start --only database --project demo-tickets --import=.data --export-on-exit
```

打开[本地测试页](http://127.0.0.1:8765/?emulator=1)。首次启动时余额为零。按 Ctrl+C 正常关闭模拟器会把测试数据保存到 `dev/.data/`，下次启动时恢复。

省略 `?emulator=1` 会连接线上 Firebase，共享餐券、日历和历史留言。在该模式下送券、用券或留言会更新两个人看到的实际数据。[本地页面查看共享留言](http://127.0.0.1:8765/#notes)

## 部署

GitHub Pages 从 `main` 分支的仓库根目录发布静态页面，无需构建。网页从 Firebase Realtime Database 同步数据，页面结构、样式和交互分别在 `index.html`、`tickets.css` 和 `tickets.js` 中。Firebase 连接配置也在 `tickets.js`。若线上数据库返回 HTTP 423 且提示 `has been deactivated`，项目管理员可到 [Firebase 控制台](https://console.firebase.google.com/project/tickets-91f95/database) 查看实例状态。

[MIT 许可证](LICENSE)
