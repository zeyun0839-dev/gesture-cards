# 手势翻页

给课堂汇报和口头练习用的微信小程序。把要讲的内容拆成提示卡，演练时对相机比出拇指手势即可翻页。卡片保存在微信本地，应用内也能手动翻页。

## 在 Windows 上运行

需要 64 位 Python 3.12、微信开发者工具。首次安装依赖和下载模型需联网。

在项目根目录打开 PowerShell，依次运行：

```powershell
powershell -ExecutionPolicy Bypass -File .\backend\setup.ps1
& .\backend\.venv\Scripts\python.exe .\backend\app.py
```

后端启动后，打开 `http://127.0.0.1:8765/api/health`，页面应显示 `{"ready":true}`。

1. 用微信开发者工具导入 `miniprogram` 文件夹。可先用测试号调试，并在本地设置中关闭域名校验。
2. 在模拟器先试手动翻页和编辑卡片。可用「选手势照片」进行单张识别，选一张清楚展示单手拇指向上或向下的 JPEG/PNG。
3. 实时模式建议使用真机调试。手机和电脑连接同一可信局域网，使用 `& .\backend\.venv\Scripts\python.exe .\backend\app.py --host 0.0.0.0` 启动后端，在小程序「连接设置」里填入 `http://电脑局域网IP:8765`。从手机浏览器访问同地址的 `/api/health` 确认网络可达，再开启小程序相机。请使用可进行真机调试的 AppID。

## 操作

- 拇指向上翻到下一张，拇指向下翻到上一张。把整只手放进画面，稍作停留，翻页后放下手再做下一次。
- 相册每选一张照片只识别一次。光线较暗、拇指被遮住、手太靠近镜头时，可以调整位置或手动翻页。
- 「新增提示卡」或「编辑」可调整文字，每套最多 20 张。进入编辑或离开页面时会释放相机。
- 开启失败时，先检查 Python 服务是否仍在运行，再核对地址、微信相机权限和本地调试域名设置。

## 文件和数据

| 路径 | 用途 |
| --- | --- |
| `miniprogram/pages/index/` | 微信页面、卡片与相机交互、手势过滤 |
| `backend/app.py` | Flask 接口、图像输入校验和 MediaPipe 推理 |
| `backend/setup.ps1` | 创建虚拟环境、安装依赖、下载官方模型 |

`GET /api/health` 验证服务已完成模型初始化。`POST /api/gesture` 接收表单字段 `photo`，也兼容原始 RGBA 帧，返回 `hand`、`label` 和 `score`。相机帧在手机端等比缩小，再使用随源码附带的 `jpeg-js` 0.4.4 编码为 JPEG。实时请求间隔至少 100 毫秒，同一时间只处理一帧。置信度达到 0.75 时单帧翻页，0.65 至 0.75 之间需连续两帧同向。图像在内存中处理，提示卡文字留在小程序本地。

模型及 API 说明见 [Google MediaPipe Gesture Recognizer](https://developers.google.com/edge/mediapipe/solutions/vision/gesture_recognizer?tab=Python)。
