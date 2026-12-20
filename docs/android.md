# 相册罗盘 · photos helper Android 1.4.0 测试版

适用于 Android 11 及以上。安装包内置工作台、示例和 MobileNet 模型，首次使用即可离线运行。扫描系统媒体库的功能仅在 Android 应用中启用。网页版仍通过文件选择和 ZIP 导出整理副本。

## 先用样例试一次

1. 点击「智能整理相册」，授权访问样例照片。要测试撤回，请先在一台空白 Android 模拟器中准备可丢弃的样例。
2. 展开「散图来源」。相机、截图和下载默认是来源，其他已有的可写图片相册作为目标。可把任一目录改为来源或忽略，也可将 DCIM、Pictures 下有照片的目录设为目标。选择会保存在本机。部分授权时只会看到已获授权的照片。
3. 检查封面和范围，默认「保留原图」。点击「一键智能分配」，程序从每本目标相册最多抽取 4 张样片，使用离线模型和视觉特征进行比较。低相似度、两个候选难分高下的照片留在原位，可在结果页指定相册再单独分配。每批最多 30 张、24 个目标相册。
4. 若选「移动原图」，系统会在移动前请求确认。只移动 DCIM 和 Pictures 下的照片，下载及其他来源仍复制。重名时跳过移动。只扫描主存储，云端虚拟相册、收藏夹和其他应用内部的逻辑分组不在内。
5. 在「备份」查看批次、导出备份或撤回。复制模式只移除本次生成且仍能核验的副本。移动模式将未改动的照片放回原目录。发现改动、同名占位、权限变化或文件缺失时保留现场，可以恢复访问后重试。撤回后备份仍在，可手动删除。
6. 「手动」保留了参考照片、探索分组、去重、裁剪对照、草稿和 ZIP 导出。示例不会自动写入系统相册。

## 备份边界

每批开始前将受影响的照片复制到应用私有目录，逐个校验文件摘要并持久保存清单。Android 返回的照片数据可能已移除位置信息。校验范围是应用读到的字节。清单记录的状态可用于重启后撤回。应用崩溃或授权改变时，部分文件可能已完成，需查看批次记录。导出的备份 ZIP 包含 originals 目录和 batch.json，供手动恢复，不支持导入 ZIP 自动回滚。应用内记录随卸载丢失。[照片与备份说明](android-privacy.md)

## Build and verify

Use JDK 17, Android SDK platform 36, build tools 36.0.0 and a current Android System WebView. Set ANDROID_HOME to your local SDK. The Gradle wrapper pins its distribution checksum. The Gradle build copies only the runtime, model and notices into the package.

```sh
npm ci
npm test
npm run check:offline
npx playwright install chromium
npm run test:phone
cd android
./gradlew :app:assembleDebug :app:bundleRelease
```

Windows uses `gradlew.bat`. The debug APK is in `app/build/outputs/apk/debug/`. The unsigned bundle is in `app/build/outputs/bundle/release/`. Debug uses the separate application ID `io.github.sculiujiacheng.albumatlas.debug`. Its WebView can be inspected while debugging. Release builds disable this. No production key, store upload or auto-release is configured.

### Emulator checklist

Use a clean Android 15 x86_64 virtual device. Copy only the included demonstration images to the device, allow media scanning to finish and enable airplane mode. Do not connect a personal library.

| Target directory | Example file from assets/demo |
| --- | --- |
| Pictures/Forest | forest-01.jpg |
| Pictures/City | city-01.jpg |
| Pictures/Coast | shore-01.jpg |
| DCIM/Camera | forest-03.jpg and a renamed copy of forest-01.jpg |
| Pictures/Screenshots | city-03.jpg and a renamed copy of city-01.jpg |
| Download | shore-03.jpg and a renamed copy of shore-01.jpg |

Verify denial and retry, album scope changes, both filing modes, rejecting the Android write prompt, undo after process restart and export of a backup. Compare exported bytes with the source fixtures. Change one destination copy before undo to exercise conflict protection. The deliberately repeated photos check routing and integrity. They do not measure general model accuracy.

Before distributing a release, test more OS versions, low storage, permission changes, interrupted operations, large libraries, camera metadata and device-specific gallery behavior. Review the release identifier, signing, sample licenses, privacy disclosures and photo access declaration for the chosen store.
