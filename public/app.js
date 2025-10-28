class RealtimeAPIClient {
  constructor() {
    this.ws = null;
    this.audioContext = null;
    this.mediaStream = null;
    this.audioWorkletNode = null;
    this.isRecording = false;
    this.sentAudioChunks = 0;
    this.currentAudioSource = null;
    this.setupUI();
  }

  setupUI() {
    this.connectBtn = document.getElementById('connectBtn');
    this.disconnectBtn = document.getElementById('disconnectBtn');
    this.startRecordBtn = document.getElementById('startRecordBtn');
    this.stopRecordBtn = document.getElementById('stopRecordBtn');
    this.connectionStatus = document.getElementById('connectionStatus');
    this.logContainer = document.getElementById('logContainer');

    this.connectBtn.addEventListener('click', () => this.connect());
    this.disconnectBtn.addEventListener('click', () => this.disconnect());
    this.startRecordBtn.addEventListener('click', () => this.startRecording());
    this.stopRecordBtn.addEventListener('click', () => this.stopRecording());
  }

  addLog(message, type = 'info') {
    console.log(`[${type.toUpperCase()}] ${message}`);
    const logEntry = document.createElement('div');
    logEntry.className = `log-entry ${type}`;
    logEntry.textContent = `[${new Date().toLocaleTimeString()}] ${message}`;
    this.logContainer.appendChild(logEntry);
    this.logContainer.scrollTop = this.logContainer.scrollHeight;
  }

  updateConnectionStatus(connected) {
    if (connected) {
      this.connectionStatus.textContent = '接続中';
      this.connectionStatus.classList.add('connected');
      this.connectionStatus.classList.remove('disconnected');
      this.connectBtn.disabled = true;
      this.disconnectBtn.disabled = false;
      this.startRecordBtn.disabled = false;
    } else {
      this.connectionStatus.textContent = '未接続';
      this.connectionStatus.classList.remove('connected');
      this.connectionStatus.classList.add('disconnected');
      this.connectBtn.disabled = false;
      this.disconnectBtn.disabled = true;
      this.startRecordBtn.disabled = true;
      this.stopRecordBtn.disabled = true;
    }
  }

  connect() {
    this.addLog('接続処理を開始します...', 'info');
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}`;
    this.addLog(`WebSocket URL: ${wsUrl}`, 'info');

    this.ws = new WebSocket(wsUrl);

    this.ws.onopen = () => {
      this.addLog('WebSocketに接続しました', 'success');
      this.ws.send(JSON.stringify({ type: 'connect' }));
    };

    this.ws.onmessage = (event) => {
      this.handleMessage(JSON.parse(event.data));
    };

    this.ws.onerror = (error) => {
      this.addLog('WebSocketエラーが発生しました', 'error');
      console.error('WebSocket error:', error);
    };

    this.ws.onclose = () => {
      this.addLog('WebSocket接続が切断されました', 'warning');
      this.updateConnectionStatus(false);
    };
  }

  disconnect() {
    if (this.ws) {
      this.ws.send(JSON.stringify({ type: 'disconnect' }));
      this.ws.close();
      this.ws = null;
    }

    if (this.isRecording) {
      this.stopRecording();
    }

    this.sentAudioChunks = 0;
    this.updateConnectionStatus(false);
    this.addLog('切断しました', 'info');
  }

  handleMessage(data) {
    switch (data.type) {
      case 'connected':
        this.updateConnectionStatus(true);
        this.addLog('Realtime APIに接続しました', 'success');
        break;

      case 'disconnected':
        this.updateConnectionStatus(false);
        this.addLog('Realtime APIから切断しました', 'info');
        break;

      case 'text_response':
        // 会話ログはconversation_entryで処理する
        break;

      case 'conversation_entry':
        if (data.role === 'user') {
          this.stopAudioPlayback();
          this.addLog(`あなた: ${data.text}`, 'info');
        } else if (data.role === 'assistant') {
          this.addLog(`AI: ${data.text}`, 'success');
        } else if (data.role === 'system') {
          this.addLog(`システム: ${data.text}`, 'info');
        }
        break;

      case 'audio_response':
        this.playAudio(data.audio);
        this.addLog('音声応答を受信しました', 'success');
        break;

      case 'assistant_interrupted':
        this.stopAudioPlayback();
        this.addLog('AIの応答を中断しました', 'warning');
        break;

      case 'error':
        this.addLog(`エラー: ${data.message}`, 'error');
        break;

      default:
        console.log('Unknown message type:', data.type);
    }
  }

  stopAudioPlayback() {
    if (this.currentAudioSource) {
      try {
        this.currentAudioSource.stop();
      } catch (error) {
        console.warn('Failed to stop audio playback:', error);
      }
      this.currentAudioSource.disconnect?.();
      this.currentAudioSource = null;
    }
  }

  async startRecording() {
    try {
      this.stopAudioPlayback();
      this.addLog('マイクへのアクセスを要求中...', 'info');
      this.mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.addLog('マイクへのアクセスが許可されました', 'success');

      this.audioContext = new AudioContext({ sampleRate: 24000 });
      this.addLog(`AudioContext作成: ${this.audioContext.sampleRate}Hz`, 'info');

      this.addLog('AudioWorkletモジュールを読み込み中...', 'info');
      await this.audioContext.audioWorklet.addModule('audio-processor.js');
      this.addLog('AudioWorkletモジュール読み込み完了', 'success');

      const source = this.audioContext.createMediaStreamSource(this.mediaStream);
      this.audioWorkletNode = new AudioWorkletNode(this.audioContext, 'audio-processor');

      let audioChunkCount = 0;
      this.sentAudioChunks = 0;
      this.audioWorkletNode.port.onmessage = (event) => {
        audioChunkCount++;
        const { audioData } = event.data;
        const int16Data = this.convertFloat32ToInt16(audioData);

        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          if (int16Data.length > 0) {
            this.ws.send(JSON.stringify({
              type: 'send_audio',
              audio: Array.from(int16Data)
            }));
            this.sentAudioChunks += 1;
          }
        } else {
          console.warn('WebSocket not ready, audio data dropped');
        }
      };

      source.connect(this.audioWorkletNode);
      this.audioWorkletNode.connect(this.audioContext.destination);

      this.isRecording = true;

      this.startRecordBtn.disabled = true;
      this.stopRecordBtn.disabled = false;

      this.addLog('会話を開始しました', 'success');
    } catch (error) {
      this.addLog(`会話の開始に失敗しました: ${error.message}`, 'error');
      console.error('Failed to start recording:', error);
    }
  }

  stopRecording() {
    this.stopAudioPlayback();
    if (this.audioWorkletNode) {
      this.audioWorkletNode.disconnect();
      this.audioWorkletNode = null;
    }

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach(track => track.stop());
      this.mediaStream = null;
    }

    if (this.audioContext) {
      this.audioContext.close();
      this.audioContext = null;
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      if (this.sentAudioChunks > 0) {
        this.ws.send(JSON.stringify({ type: 'audio_end' }));
        this.addLog('音声送信を完了しました', 'info');
      } else {
        this.addLog('送信する音声が無いため応答生成をスキップしました', 'warning');
      }
    }

    this.sentAudioChunks = 0;
    this.isRecording = false;
    this.startRecordBtn.disabled = false;
    this.stopRecordBtn.disabled = true;

    this.addLog('会話を停止しました', 'info');
  }


  convertFloat32ToInt16(float32Array) {
    const int16Array = new Int16Array(float32Array.length);

    for (let i = 0; i < float32Array.length; i++) {
      const s = Math.max(-1, Math.min(1, float32Array[i]));
      int16Array[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
    }

    return int16Array;
  }

  async playAudio(audioData) {
    try {
      if (!this.audioContext || this.audioContext.state === 'closed') {
        this.audioContext = new AudioContext({ sampleRate: 24000 });
      }

      this.stopAudioPlayback();

      const uint8Array = new Uint8Array(audioData);
      const int16Array = new Int16Array(uint8Array.buffer);
      const float32Array = new Float32Array(int16Array.length);

      for (let i = 0; i < int16Array.length; i++) {
        float32Array[i] = int16Array[i] / (int16Array[i] < 0 ? 0x8000 : 0x7FFF);
      }

      const audioBuffer = this.audioContext.createBuffer(1, float32Array.length, 24000);
      audioBuffer.getChannelData(0).set(float32Array);

      const source = this.audioContext.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(this.audioContext.destination);
      source.onended = () => {
        if (this.currentAudioSource === source) {
          this.currentAudioSource = null;
        }
      };
      this.currentAudioSource = source;
      source.start();
    } catch (error) {
      this.addLog(`音声再生エラー: ${error.message}`, 'error');
      console.error('Failed to play audio:', error);
    }
  }
}

const client = new RealtimeAPIClient();
