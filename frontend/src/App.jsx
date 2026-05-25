import { useState, useEffect } from 'react';
import init, { encode, decode } from './stego.js';

function App() {
  const [wasmReady, setWasmReady] = useState(false);
  const [originalFile, setOriginalFile] = useState(null);
  const [originalUrl, setOriginalUrl] = useState(null);
  const [originalBytes, setOriginalBytes] = useState(null);
  const [message, setMessage] = useState('');
  const [password, setPassword] = useState('');
  const [resultUrl, setResultUrl] = useState(null);
  const [resultBytes, setResultBytes] = useState(null);
  const [status, setStatus] = useState(null);
  const [working, setWorking] = useState(false);
  const [decodedText, setDecodedText] = useState('');

  useEffect(() => {
    init()
      .then(() => setWasmReady(true))
      .catch((err) => setStatus({ type: 'error', text: `WASM 初始化失败: ${err}` }));
  }, []);

  const handleFile = (file) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setStatus({ type: 'error', text: '请上传图片文件' });
      return;
    }
    setOriginalFile(file);
    setOriginalUrl(URL.createObjectURL(file));
    setResultUrl(null);
    setResultBytes(null);
    setDecodedText('');
    setStatus(null);

    const reader = new FileReader();
    reader.onload = (e) => {
      setOriginalBytes(new Uint8Array(e.target.result));
    };
    reader.readAsArrayBuffer(file);
  };

  const onEncode = async () => {
    if (!originalBytes) {
      setStatus({ type: 'error', text: '请先上传图片' });
      return;
    }
    if (!message) {
      setStatus({ type: 'error', text: '请输入要隐藏的文本' });
      return;
    }
    if (!password) {
      setStatus({ type: 'error', text: '请输入密码' });
      return;
    }
    try {
      setWorking(true);
      setStatus({ type: 'info', text: '正在使用 AES-256 加密并写入 LSB...' });
      const out = encode(originalBytes, message, password);
      const blob = new Blob([out], { type: 'image/png' });
      const url = URL.createObjectURL(blob);
      setResultBytes(out);
      setResultUrl(url);
      setStatus({
        type: 'success',
        text: `编码完成！消息已用密码加密并写入图片像素最低有效位。`,
      });
    } catch (err) {
      setStatus({
        type: 'error',
        text: `编码失败: ${err.message || err}`,
      });
    } finally {
      setWorking(false);
    }
  };

  const onDecode = async () => {
    const source = resultBytes || originalBytes;
    if (!source) {
      setStatus({ type: 'error', text: '请先上传图片' });
      return;
    }
    if (!password) {
      setStatus({ type: 'error', text: '请输入密码' });
      return;
    }
    try {
      setWorking(true);
      setStatus({ type: 'info', text: '正在从 LSB 中恢复并解密...' });
      const text = decode(source, password);
      setDecodedText(text);
      setStatus({
        type: 'success',
        text: text ? `解码成功，已还原 ${text.length} 字节的隐藏消息。` : '未发现隐藏消息。',
      });
    } catch (err) {
      setStatus({
        type: 'error',
        text: `解码失败: ${err.message || err}`,
      });
    } finally {
      setWorking(false);
    }
  };

  const onDownload = () => {
    if (!resultUrl) return;
    const a = document.createElement('a');
    a.href = resultUrl;
    a.download = 'stego-output.png';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const canEncode = wasmReady && originalBytes && message && password && !working;
  const canDecode = wasmReady && (originalBytes || resultBytes) && password && !working;

  return (
    <div className="app">
      <h1>🖼️ 图像隐写 · LSB Steganography</h1>
      <p className="subtitle">
        基于 Rust (WebAssembly) + React 的 AES-256 加密图像隐写演示
      </p>

      <div className="card">
        <h2>
          1. 上传图片 <span className="badge">PNG / JPEG</span>
        </h2>
        <label
          className="uploader"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const file = e.dataTransfer.files?.[0];
            if (file) handleFile(file);
          }}
        >
          <input
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
          <p>📁 点击或拖拽图片到此处</p>
          <p className="hint">
            {originalFile
              ? `已选择：${originalFile.name} (${(originalFile.size / 1024).toFixed(
                  1
                )} KB)`
              : '图片应具有足够像素数以容纳加密后的消息'}
          </p>
        </label>

        {originalUrl && (
          <div className="preview">
            <div>
              <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 6 }}>原图</div>
              <img src={originalUrl} alt="original" />
            </div>
            {resultUrl && (
              <div>
                <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 6 }}>
                  隐写结果
                </div>
                <img src={resultUrl} alt="result" />
              </div>
            )}
          </div>
        )}
      </div>

      <div className="card">
        <h2>
          2. 输入秘密文本 &nbsp;
          <span className="badge">AES-256 加密</span>
        </h2>
        <textarea
          placeholder="在这里输入要隐藏进图片的文本..."
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          disabled={!wasmReady}
        />
        <div style={{ marginTop: 14 }}>
          <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 6 }}>
            🔑 密码（编码和解码必须使用相同密码）
          </div>
          <input
            type="password"
            placeholder="请输入密码..."
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={!wasmReady}
            style={{
              width: '100%',
              padding: '10px 12px',
              background: '#0f172a',
              border: '1px solid rgba(148, 163, 184, 0.2)',
              borderRadius: '8px',
              color: '#e2e8f0',
              fontSize: '14px',
              outline: 'none',
            }}
            onFocus={(e) => (e.target.style.borderColor = '#38bdf8')}
            onBlur={(e) => (e.target.style.borderColor = 'rgba(148, 163, 184, 0.2)')}
          />
        </div>
        <div className="row">
          <button
            className="btn-primary"
            onClick={onEncode}
            disabled={!canEncode}
          >
            {working ? '处理中...' : '🔐 编码：加密 + 写入 LSB'}
          </button>
          <button
            className="btn-secondary"
            onClick={onDecode}
            disabled={!canDecode}
          >
            🔓 解码：读取 LSB + 解密
          </button>
          <button
            className="btn-secondary"
            onClick={onDownload}
            disabled={!resultUrl}
          >
            ⬇️ 下载 PNG
          </button>
        </div>
        {status && (
          <div className={`status ${status.type}`}>{status.text}</div>
        )}
        {decodedText && (
          <div style={{ marginTop: 14 }}>
            <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 6 }}>
              隐藏的消息：
            </div>
            <textarea readOnly value={decodedText} />
          </div>
        )}
      </div>

      <footer>
        Powered by Rust → WebAssembly · AES-256-GCM · React · Go Static Server
      </footer>
    </div>
  );
}

export default App;
