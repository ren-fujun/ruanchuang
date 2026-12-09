# 知行桥 Android 答辩版

Android App 是五端入口，内置 WebView。手机与电脑的五端使用同一个电脑后台，演示数据跨设备同步。现场使用已生成的 APK，安装和演示都可以直接在手机上完成。

## 答辩使用

1. 在答辩电脑启动演示包里的 `Start-Demo.cmd`，把手机和电脑连到同一个可互访的网络。
2. 在手机安装 APK，打开知行桥，在「连接设置」中输入启动窗口显示的电脑 IPv4 地址。App 使用 5491 至 5495 端口。
3. 选择角色并用包内演示账号登录。手机浏览器也可以打开启动窗口显示的 5489 端口入口。

## 用 Android Studio 开发及重建

1. 在 Android Studio 中打开本 `android` 目录。Gradle 使用 JDK 17，SDK 使用 Android 15（API 35）。
2. 电脑先启动演示服务。开启手机 USB 调试并授权，选择设备，点击 Run。模拟器的 App 连接地址为 `10.0.2.2`。
3. 命令行执行 `gradlew.bat :app:assembleDebug`，产物位于 `app/build/outputs/apk/debug/app-debug.apk`。调试 APK 支持连接局域网 HTTP。
