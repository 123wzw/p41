# LSB 图像隐写 · Rust WASM + React + Go

一个基于**最低有效位 (LSB)** 算法的图像隐写演示应用：

- **Rust** 核心隐写逻辑，通过 `wasm-bindgen` 编译为 WebAssembly，在浏览器中调用
- **React** 前端提供文件上传、文本输入、结果预览与下载
- **Go** 极简静态文件服务器用于部署前端构建产物

## 目录结构

```
p41/
├── stego-wasm/          Rust 隐写库 (编译为 WASM)
│   ├── Cargo.toml
│   └── src/lib.rs
├── frontend/            React 前端
│   ├── src/
│   │   ├── App.jsx
│   │   ├── index.css
│   │   ├── main.jsx
│   │   └── stego.js
│   ├── index.html
│   ├── vite.config.js
│   └── package.json
├── server/              Go 静态文件服务器
│   ├── go.mod
│   └── main.go
└── README.md
```

## 原理

LSB (Least Significant Bit) 隐写将消息的每一位替换像素 RGBA 通道中每个字节的最低位。由于仅改变 1 位，像素值最多 ±1，肉眼不可察觉。

消息格式：

```
[ 4 字节长度头 (u32 BE) ][ UTF-8 消息字节 ]
```

编码时写入所有通道（含 Alpha），解码时读取前 32 bit 得到长度，再按长度还原消息。

## 构建与运行

### 1. 构建 Rust WASM

```bash
cargo install wasm-pack
cd stego-wasm
wasm-pack build --target web --out-dir ../frontend/src/stego-wasm
```

或从前端目录执行：

```bash
cd frontend
npm run wasm
```

### 2. 启动前端开发服务器

```bash
cd frontend
npm install
npm run dev
```

浏览器打开 http://localhost:5173

### 3. 生产构建 + Go 服务器

```bash
cd frontend
npm run build

cd ../server
go run . -dir=../frontend/dist -addr=:8080
```

浏览器打开 http://localhost:8080

## 使用

1. 上传一张 PNG 或 JPEG 图片（PNG 可避免压缩损失，推荐）
2. 在文本框输入要隐藏的消息
3. 点击「编码：写入 LSB」等待 Rust WASM 完成处理
4. 预览对比原图与隐写结果，点击「下载 PNG」保存
5. 上传隐写后的图片，点击「解码：读取 LSB」可还原消息

## 限制

- JPEG 编码为 PNG 输出以避免有损压缩破坏 LSB
- 图片像素容量：`width × height × 4` 字节，其中 4 字节用于长度头
- 消息过长会被拒绝并提示
