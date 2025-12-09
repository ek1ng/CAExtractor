# 图标文件说明

扩展需要以下图标文件（可选，如果不提供会使用Chrome默认图标）：

- `icon16.png` - 16x16像素
- `icon48.png` - 48x48像素  
- `icon128.png` - 128x128像素

## 创建图标

你可以使用任何图片编辑工具创建这些图标，或者使用在线工具：
- https://www.favicon-generator.org/
- https://realfavicongenerator.net/

## 临时解决方案

如果暂时没有图标，可以修改 `manifest.json`，移除图标相关配置：

```json
"action": {
  "default_popup": "popup.html"
},
"icons": {}
```

或者创建简单的单色PNG图标文件。

