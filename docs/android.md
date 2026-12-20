# 相册罗盘 · photos helper Android 1.6.0 测试版

适用于 Android 11 及以上。安装包内置工作台、示例和 MobileNet 模型，首次使用即可离线运行。扫描系统媒体库的功能仅在 Android 应用中启用。网页版仍通过文件选择和 ZIP 导出整理副本。

## 先用样例试一次

1. 点击「智能整理相册」，授权访问样例照片。要测试撤回，请先在一台空白 Android 模拟器中准备可丢弃的样例。
2. 展开「散图来源」。相机、截图和下载默认是来源，其他已有的可写图片相册作为目标。可把任一目录改为来源或忽略，也可将 DCIM、Pictures 下有照片的目录设为目标。选择会保存在本机。部分授权时只会看到已获授权的照片。
3. 检查封面和范围，默认「保留原图」。点击「一键智能分配」，程序从每本目标相册最多抽取 4 张样片，使用离线模型和视觉特征进行比较。低相似度、两个候选难分高下的照片留在原位，可在结果页指定相册再单独分配。每批最多 30 张、24 个目标相册。
4. 若选「移动原图」，系统会在移动前请求确认。只移动 DCIM 和 Pictures 下的照片，下载及其他来源仍复制。重名时跳过移动。只扫描主存储，云端虚拟相册、收藏夹和其他应用内部的逻辑分组不在内。
5. 在「备份」查看批次、导出备份或撤回。复制模式只移除本次生成且仍能核验的副本。移动模式将未改动的照片放回原目录。发现改动、同名占位、权限变化或文件缺失时保留现场，可以恢复访问后重试。撤回后备份仍在，可手动删除。
6. 「手动」保留了参考照片、探索分组、去重、裁剪对照、草稿和 ZIP 导出。示例不会自动写入系统相册。

## 日常使用

**先检查再写入。** 在「一键智能分配」下点「先看分配建议」。只预选匹配明确的照片。点缩略图可以对照最相似的样片，点「相似，待核对」旁的加号可以选中该建议，或用下拉框改选相册。检查底部的复制、移动张数后再确认。未选中的照片保留原状态。预览不会自动写入或连续执行，翻页、返回和关闭都会丢弃本页还未执行的选择。待确认列表旁也可点「查看建议」，模型不可用时仍可直接手选。

**一键分配的取舍。** 手机会同时比较相册整体和最近的样片。两本相册很相似、没有合适目标或现有样片不足以代表整个相册时，仍可能分错。已提高自动分配门槛，更多照片留给你决定。[四组独立样片测试](model-evaluation.md#android-filing-and-preview)

相册较多时展开「散图来源」，按路径查找，也可先点「取消所有目标」，再选这次要用的相册。每次最多 24 个目标。新加的相册不会在本轮中途参与识别。目标样片损坏时需检查对应相册或把它设为忽略。

散图多于 30 张时，默认仍先处理 30 张。保留原图模式可勾选「连续整理全部」，保持应用在前台，结束后显示总数及最后一批结果。每批开始前会检查空间。复制模式另需相应的备份和目标副本空间。点击「停止整理」后，正在识别的照片可能需要几秒才能停下，正在写入的一批会先完成。移动原图需要逐批授权。

选择「待确认」可手动指定去向，无法解码的散图只标记，不会写入相册。选择「重新识别」会把当前来源中待确认的照片放回待整理列表，不会移动文件。进程重启后，重新扫描会跳过已分配且仍能匹配记录的照片。照片的文件名、路径或元数据变化后可能被重新识别。扫描通过系统媒体库完成，不枚举云端和当前未授权的内容。

## 备份边界

每批开始前将受影响的照片复制到应用私有目录，逐个校验文件摘要并持久保存清单。Android 返回的照片数据可能已移除位置信息。校验范围是应用读到的字节。清单记录的状态可用于重启后撤回。应用崩溃或授权改变时，部分文件可能已完成，需查看批次记录。导出的备份 ZIP 包含 originals 目录和 batch.json，供手动恢复，不支持导入 ZIP 自动回滚。应用内记录随卸载丢失。[照片与备份说明](android-privacy.md)

「照片去向」列出原路径、目标路径和操作状态。若应用被系统结束，请先到「备份」检查中断的批次。点击「撤回本次分配」，未完成的写入和已撤回的照片分开计数。若已在系统图库手动删除本次副本，撤回后仍提示冲突，可选「核对已删除的副本」。仅在拥有完整读取权限、找不到副本且原图完整的情况下，才会解除该条分配记录。这个操作不删除任何照片。移动、内容变更和其他冲突请人工核对。

确认整理结果后，可点「导出备份」。在仍有已分配照片的完整批次中，再选「释放备份空间」，应用会核对导出的 ZIP 及其每张照片，然后才清理应用内的原图副本。操作清单仍会保留，撤回仍需满足文件未更改等条件。请保管好 ZIP。导出 ZIP 也会占用设备存储。若文件已丢失或损坏，重新导出后再清理。

## Daily use and recovery

Preview suggestions processes just one page, even when continuous filing was selected. Inspect a thumbnail to compare it with the closest existing example. Use the plus button for a similar image, choose another album or clear the selection. Only the confirmation button backs up and files selected photos. Unselected photos retain their previous state. Choices are temporary and local to this page. Suggestions is also available beside Review. Direct manual review works without the model.

Select camera, screenshots and downloads or adjust sources by folder. Choose up to 24 destination albums. Each needs readable example photos. Keep originals is the default. Enable processing all photos for longer copy runs. Keep the app in the foreground. Each group of up to 30 has its own backup. Stop waits for any active write. Move mode requires Android permission per batch and copies photos outside DCIM and Pictures.

Review uncertain or unreadable photos later, even after restarting. Requeue returns them to the unfiled list. Check Show files before undo. Edited or inaccessible items stay protected. If a copy was deleted outside the app, Check missing copies can release its intact source for re-filing with full photo access. Free space verifies the exported ZIP and removes private backup images while retaining the local record. Keep the archive in a safe place. Uninstalling clears records. ZIP recovery is manual and location metadata may be missing.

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

For preview, select a source with at least 31 test images. Enable continuous copy and choose Preview suggestions. Check the gallery and batch history are unchanged on both pages without confirmation. Clear the second page, assign one photo manually and confirm. Expect one new file matching the original and one backup row. Undo and compare the names and hashes of all fixture files.

For a separate multi-batch test, start an empty disposable AVD named AtlasQA, set ANDROID_SERIAL to that emulator, put adb on PATH or set ADB, and run `node tests/seed-emulator.mjs` from the repository root. It refuses non-emulator serials, unexpected AVD names or nonempty fixture folders. Wait for MediaStore to list 64 source images and 2 references. One source is deliberately broken. Enable continuous filing. Check that filed and deferred counts add up to 64, the broken image is marked unreadable, and all deferred images are still available after a process restart. Undo all writes and compare the image paths and hashes against the printed fixture directory. Repeat with an interruption during writing. In a fresh test, edit an exported ZIP before freeing space and verify that backup files are retained.

Before distributing a release, test more OS versions, low storage, permission changes, interrupted operations, large libraries, camera metadata and device-specific gallery behavior. Review the release identifier, signing, sample licenses, privacy disclosures and photo access declaration for the chosen store.
