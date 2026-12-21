# 相册罗盘 · 照片与备份说明

适用于 Android 测试版 1.10.0。双模型和基础模型均随安装包提供，不下载模型或上传照片。双模型在设备上处理缩略图，特征向量仅供本次比较，不写入备份。

「先看分配建议」和「查看建议」在本机内存中比对散图和样片。翻页时可复用本次取样。预览本身不会分配、写入备份或改变待确认标记。手动选择仅在当前页有效。

- **读取范围**　点击「智能整理相册」才会申请照片访问权限。仅在授权范围内读取手机主存储的图片、文件名、大小、时间和相册路径。支持部分授权的系统可只选择部分照片。拒绝后仍可从「手动」使用系统选图器。
- **用途**　使用内置模型在设备上比较缩略图，按你确认的范围复制照片，或在系统同意后移动原图。应用没有联网权限，不使用广告、账号或第三方分析服务。设备上其他相册或云同步应用仍可能按其自身设置同步新文件。
- **待确认和已留原位**　应用在本机记录媒体编号、大小、时间、路径和文件名。已留原位的标记还会记录系统的修改代数，以便发现变动。标记不包含照片、缩略图或识别向量。重新识别仅清除当前来源中可见的待确认标记。「重新加入待确认」可撤销这些来源中可见的留原位选择。有限授权时未授权项目不会因本轮不可见而被清除。卸载或清除数据会移除这些标记。
- **连续整理**　应用在本机为一次连续复制生成随机编号，把同一次操作的备份批次关联起来，便于重启后整次撤回。导出的备份不含这个编号。
- **转存**　导出后可选择释放备份空间。应用会读取刚导出的 ZIP 核对内容，清理已核对的应用内备份照片，保留撤回所需的本机分配记录。导出文件请自行妥善保管。
- **恢复**　从 ZIP 恢复需要系统文件选择器选取本机文件。应用将其临时暂存到私有缓存以验证内容，每次读取结束后清理，若中断则在下次启动时重试清理。不持久保留外部 ZIP 的访问权限。找回原图和从 ZIP 恢复都要求完整照片权限，用于核对已有文件。确认后只新增所选照片，可能保存本次写入的临时路径和编号以清理中断的写入。同一安装中，仍能核实的分配副本会与补回的原件关联以避免重复分配。恢复不会从 ZIP 导入撤回记录。导出文件没有加密。
- **分配备份**　每次分配前，应用在自己的私有目录保存本批受影响的文件副本、来源与目标、文件摘要和操作状态。系统提供的文件可能不含 GPS 元数据。备份不包含整部手机的图库。可在「备份」导出 ZIP，成功撤回后可删除该批备份。
- **手动草稿**　只有点击保存，才在本机的手动工作台持久保存照片和分组。可单独删除草稿。相册选择和语言偏好也存在本机。
- **删除和卸载**　撤回会校验内容与位置，跳过遇到冲突的项目。清除应用数据或卸载会删除应用内备份、草稿、偏好及撤回记录。已写入系统相册的照片和 Download/PhotosHelper 下的导出文件仍会保留。卸载前请先撤回不想保留的更改并导出所需备份。导出的 ZIP 含照片和原路径，请妥善保存。
- **反馈**　可通过[项目问题页](https://github.com/SCUliujiacheng/album-atlas/issues)反馈。请勿附上私人照片、完整备份或包含个人信息的日志。

## photos helper for Android

Restoring requires full photo access to check existing files. The system picker selects a local ZIP. The app stages it in private cache for validation and discards that copy after use or retries cleanup at the next start. It does not persist document permission. Recovery adds only confirmed files. A temporary marker tracks incomplete writes. Verified local filing records can reference a restored original to prevent duplicate filing. No external undo records are imported. Exported ZIP files are unencrypted.

Preview and Suggestions compare thumbnails locally in memory. A scan may reuse its examples across pages. Preview alone never files photos, creates backups or changes review flags. Manual choices apply only to the current page.

The local review database stores each deferred photo’s media ID, size, timestamp, path and name. Requeue clears those flags for the selected sources. No review thumbnails or model vectors are persisted. Free space re-reads your exported ZIP to verify the backup, then removes private image copies and keeps local filing records.

Photo access is requested when you start organizing. The manual workspace can use the system picker without library access. Processing and matching are local. The app requests no internet permission and contains no advertising or analytics. Other software on your phone may synchronize files according to its own settings.

Keep in place records the media ID, file size, modification time, path, name and system modification generation on this device. It stores no photo, thumbnail or embedding. Return to review reverses this decision for accessible items in selected sources. Uninstalling or clearing app data removes these decisions.

A random identifier links the batches of one continuous copy run on this device. The identifier is omitted from exported archives.

Each filing batch saves private copies of affected files plus their names, locations, hashes and filing state. Android may redact GPS data. Export a backup to Downloads before uninstalling. Undo checks the original and destination before making changes and skips conflicts. You can delete a backup after undo. Drafts are optional and can be deleted separately. Clearing app data or uninstalling removes private backups, preferences and drafts, but leaves gallery changes and exported files in place. Report problems without sharing personal photos or archives.
