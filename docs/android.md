# 相册罗盘 · photos helper Android 1.11.1 测试版

适用于 Android 11 及以上。安装包内置工作台、示例和三套模型，首次使用即可离线运行。扫描系统媒体库的功能仅在 Android 应用中启用。网页版仍通过文件选择和 ZIP 导出整理副本。

## 先用样例试一次

1. 点击「智能整理相册」，授权访问样例照片。要测试撤回，请先在一台空白 Android 模拟器中准备可丢弃的样例。
2. 展开「散图来源」。相机、截图和下载默认是来源，其他已有的可写图片相册作为目标。可把任一目录改为来源或忽略，也可将 DCIM、Pictures 下有照片的目录设为目标。选择会保存在本机。部分授权时只会看到已获授权的照片。
3. 检查封面和范围，默认「保留原图」。点击「一键智能分配」，完整授权且选择 4 至 6 本目标相册、每本至少有 16 张可用照片时，每本均匀取 16 张样片，分四组交叉核对。其他情况每本最多取 4 张。程序使用离线模型和视觉特征进行比较。低相似度、两个候选难分高下的照片留在原位，可在结果页指定相册再单独分配。每批最多 30 张、24 个目标相册。
4. 若选「移动原图」，系统会在移动前请求确认。只移动 DCIM 和 Pictures 下的照片，下载及其他来源仍复制。重名时跳过移动。只扫描主存储，云端虚拟相册、收藏夹和其他应用内部的逻辑分组不在内。
5. 在「备份」查看批次、导出备份或撤回。复制模式只移除本次生成且仍能核验的副本。移动模式将未改动的照片放回原目录。发现改动、同名占位、权限变化或文件缺失时保留现场，可以恢复访问后重试。撤回后备份仍在，可手动删除。
6. 「手动」保留了参考照片、探索分组、去重、裁剪对照、草稿和 ZIP 导出。示例不会自动写入系统相册。

## 日常使用

**先检查再写入。** 在「一键智能分配」下点「先看分配建议」。只预选匹配明确的照片。点缩略图可以对照最相似的样片，点「相似，待核对」旁的加号可以选中该建议，或用下拉框改选相册。检查底部的复制、移动张数后再确认。未选中的照片保留原状态。预览不会自动写入或连续执行，翻页、返回和关闭都会丢弃本页还未执行的选择。待确认列表旁也可点「查看建议」，模型不可用时仍可直接手选。

**逐批核对散图。** 从「待确认」或「查看建议」进入。先把有合适目标的照片分配完，再点「已核对，留在原位」。看过本页剩余照片，确认都无需分配时点「本页全选」。若有下一批，可勾选「本页全部核对后，继续下一批」后再确认。「查看建议」会沿用这次核对已读取的相册样片。不会替你处理下一页。只留部分照片在原位时，确认后回到相册范围。若勾选后又取消某张，继续选项会自动清除。失败后重新读取相册，已留原位的决定仍会保留，可手动重新加入待确认。

**双模型分配。** 完整授权后，目标相册中有两本各有至少三张照片即可使用。加入小相册时也会同时核对局部细节与整体内容。只有一张样片的相册仍会参与比较，分配到该相册需手动确认。两张样片的相册需要两张都支持且不近似重复，才能自动分配。两个模型有分歧、支持不足或获选相册的样片几乎重复时，留在原位。不满足上述使用条件时保留原有的基础模型。应用显示的自动分配率是实际分配张数占本轮处理量的比例，不代表准确率。相似相册、模糊截图和按人物关系命名的分类仍可能分错。[测试和局限](model-evaluation.md#android-filing-and-preview)

**旧版待确认的照片。** 先检查散图来源，再点「重新识别」和「一键智能分配」。若只想预览，点「查看建议」。同一页多张相似照片指向同一本相册时，可点「选择整组」再逐张调整，最后确认才会写入。点组内照片下的「跳过」可以排除这张，整组重选时仍会跳过，点「恢复」只让它重新参与下次整组选取。两个候选接近且都有样片时，点缩略图可并排对照，再点「选这本」或「跳过这张」。已单独指定相册的选择不受整组选取影响。跳过只在当前页有效，不会移动照片或把它移出待确认。

相册较多时展开「散图来源」，按路径查找，也可先点「取消所有目标」，再选这次要用的相册。每次最多 24 个目标。新加的相册不会在本轮中途参与识别。目标样片损坏时需检查对应相册或把它设为忽略。

散图多于 30 张时，默认仍先处理 30 张。保留原图模式可勾选「连续整理全部」，保持应用在前台，结束后显示总数及最后一批结果。每批开始前会检查空间。复制模式另需相应的备份和目标副本空间。点击「停止整理」后，正在识别的照片可能需要几秒才能停下，正在写入的一批会先完成。移动原图需要逐批授权。

选择「待确认」可手动指定去向，无法解码的散图只标记，不会写入相册。选择「重新识别」会把当前来源中待确认的照片放回待整理列表，不会移动文件。进程重启后，重新扫描会跳过已分配且仍能匹配记录的照片。照片的文件名、路径或元数据变化后可能被重新识别。扫描通过系统媒体库完成，不枚举云端和当前未授权的内容。

### 核对后留在原相册

没有合适的相册时，点「待确认」→「已核对，留在原位」。可逐张勾选，或全选本页后取消个别照片。已选好分配去向时，先完成分配或清空选择。无法读取的图片不会出现在勾选列表里。「暂不分配」只跳过本次操作。

确认留在原位只会保存本机标记，不复制、移动或备份照片。下次整理时这些照片单独计数，不再参与自动分配，也不会被「重新识别」加入队列。想改主意时，先在「散图来源」核对范围，再点「重新加入待确认」。这会将所选来源中仍可访问的已留原位照片一起放回待确认。照片被修改后可能需要重新核对。

## 备份边界

仅备份本次将要处理的照片。每批最多 30 张，合计至多 2 GiB。分配前写入应用私有目录，逐张核对文件摘要，记录来源、去向和操作状态。系统提供的照片可能已经移除 GPS 信息，校验范围是应用读到的字节。崩溃或权限改变后请先查看批次，部分照片可能已完成。[照片与备份说明](android-privacy.md)

**整次撤回连续整理**。在「保留原图」下选择「连续整理全部」，产生两批以上的备份后，在「备份」页清空搜索，点该次记录的「撤回整次整理」。确认批数和剩余张数后保持应用打开。只有原位置仍有相同原图、目标副本未改动且可核实的项目才会撤回。备份会保留。若原图改名或被移走，先核对记录，恢复原文件和路径后可重试。也可在应用重启后继续。手动分配、移动和旧版记录仍逐批操作。

**想取消分配**，在「备份」中按文件名、相册路径或批次编号搜索，点「照片去向」核对，再选「撤回本次分配」。若目标照片已在图库中删除，可以在撤回后选「核对缺失的目标照片」。仅在拥有完整读取权限、找不到目标且原位置存在内容相同的照片时才会解除该条记录。核对本身不删除照片。

**想补回丢失的照片**，可按以下步骤操作。

1. 有本机备份时，在批次下选「找回原图」。已经卸载重装或释放备份空间时，点「从备份 ZIP 恢复照片」，在系统文件选择器中进入「下载 → PhotosHelper」。选用可信的原始备份包，勿打开来源不明的文件。校验只能发现内容不一致，不能证明来源。
2. 允许完整照片访问以比较原位置的文件。核对缩略图和路径。仅预选原位缺失的照片。内容相同的文件会跳过。有本机记录且原件仍在移动目标的照片，请直接撤回。重名冲突和不可写的目录需要手动勾选另存至 `Pictures/Photos Helper 批次编号/`。此类恢复相册默认不参与分配。
3. 确认后再次核对备份和位置，仅写入新增文件。恢复不删除目标相册里的照片，也没有自动撤回。清除数据或卸载会丢失本机撤回记录。重新导入 ZIP 不会恢复旧记录，也不会根据 ZIP 中的编号操控图库。若已重装，移动过的照片可能同时保留在两处。

原位补回只支持主存储上的 DCIM、Pictures 和 Download。需要系统能识别的 JPEG、PNG、WebP、GIF、BMP、HEIC、HEIF 或 AVIF，且格式与扩展名相符。部分机型支持的格式更少。单个本机备份文件损坏时，仍可选择其余完好的照片。外部 ZIP 必须通过整包校验。旧包过大、路径不兼容或格式不支持时，保留原件，可在电脑上核对 `batch.json` 和 `originals/`。导出的文件未加密。建议另存到可信的独立存储，避免手机丢失时一并遗失。

确认整理结果后，可点「导出备份」。在仍有已分配照片的完整批次中，再选「释放备份空间」，应用会核对导出的 ZIP 及其每张照片，然后才清理应用内的原图副本。操作清单仍会保留，撤回仍需满足文件未更改等条件。请保管好 ZIP。导出 ZIP 也会占用设备存储。若文件已丢失或损坏，重新导出后再清理。

## Daily use and recovery

In Review, choose Keep in place for photos that belong in their current folder. Finish or clear any filing choices first. Select individual photos or the readable photos on this page and confirm. Skip for now leaves a photo in review. Keeping it in place records a local decision without changing or backing up the file. Kept photos are counted separately and skipped during automatic filing and Requeue. Select the source folders and choose Return to review to bring back all accessible kept photos in those folders.

With full library access and 4–6 destination albums each containing at least 16 eligible images, the app compares four independent groups of examples. The first batch may take longer. Other selections use up to four examples per album. Full library access and at least two destination albums containing three or more photos each enable offline DINOv2 and CLIP comparison. Other albums with one or two examples still participate. In this mode a lone example can veto another album but never triggers filing by itself. With two examples, both must support the match and near-duplicate pairs are rejected. Fewer than two sufficiently populated destinations or partial access retain MobileNet. Requeue older deferrals to run them again. Review by album lets you mark similar suggestions together before confirming. The percentage on completion measures the share actually filed, not accuracy.

Preview suggestions processes just one page, even when continuous filing was selected. Tap a thumbnail to compare up to two close matches with their own examples. Choose an album or skip the photo. Skips survive repeated group selections on this page. Include makes a skipped photo eligible without selecting it. Leaving the page discards these edits. Use the plus button for a similar image, choose another album or clear the selection. Only the confirmation button backs up and files selected photos. Unselected photos retain their previous state. Choices are temporary and local to this page. Suggestions is also available beside Review. Direct manual review works without the model.

Select camera, screenshots and downloads or adjust sources by folder. Choose up to 24 destination albums. Each needs readable example photos. Keep originals is the default. Enable processing all photos for longer copy runs. Keep the app in the foreground. Each group of up to 30 has its own backup. Stop waits for any active write. Move mode requires Android permission per batch and copies photos outside DCIM and Pictures.

To reverse a continuous copy run spanning multiple backups, clear the search in Backups & undo, select Undo entire run and check the batch and photo counts. The app only removes verified unchanged copies with an intact original in its original location. Backups remain. Restarting the app preserves progress. Check protected files before retrying. Manual choices, moves and older records remain separate.

Review uncertain or unreadable photos later, even after restarting. Requeue returns them to the unfiled list. Search by name, path or batch ID. Check Show files before Undo batch. Edited or inaccessible items stay protected. Check missing files can release intact sources whose destinations were deleted. Free space requires enough temporary room to verify the exported ZIP before removing private copies.

Restore originals opens a local backup. After reinstalling, use Restore from backup ZIP and select a trusted archive in Downloads/PhotosHelper. Allow full photo access. Only missing originals are preselected. Conflicts can be saved in a separate album. Recovery adds files without undoing earlier changes or recreating records. Uninstalling removes private backups and undo records. Each archive contains unencrypted photo data and original paths. Keep a separate copy. Android may redact GPS information. Allow space for a temporary archive plus the selected files. The limit is 30 photos totaling 2 GiB per batch. Keep incompatible archives for manual extraction.

## Build and verify

Use JDK 17, Android SDK platform 36, build tools 36.0.0 and a current Android System WebView. Set ANDROID_HOME to your local SDK. The Gradle wrapper pins its distribution checksum. The Gradle build copies only the runtime, model and notices into the package.

```sh
npm ci
npm test
npm run check:offline
npx playwright install chromium
npm run test:phone
python scripts/prepare-android-model.py
cd android
./gradlew :app:assembleDebug :app:bundleRelease
```

Windows uses `gradlew.bat`. The debug APK is in `app/build/outputs/apk/debug/`. The unsigned bundle is in `app/build/outputs/bundle/release/`. Debug uses the separate application ID `io.github.sculiujiacheng.albumatlas.debug`. Its WebView can be inspected while debugging. Release builds disable this. No production key, store upload or auto-release is configured.

The preparation script downloads both pinned model files into the ignored `android/model` directory. For an offline build with cached dependencies, pass `--source PATH_TO_CLIP --dino-source PATH_TO_DINO`. Gradle verifies the hashes before packaging. See [weights, licenses and notices](../THIRD_PARTY.md).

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
